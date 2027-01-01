using System.Diagnostics;
using System.ServiceProcess;
using System.Text.Json;
using PrintBridgeAgent;
using PrintBridgeAgent.Security;

namespace PrintBridgeTray;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        if (Environment.MachineName.Equals("SILVERTOUCH-PC", StringComparison.OrdinalIgnoreCase))
        {
            MessageBox.Show("PrintBridge must NEVER be run on SILVERTOUCH-PC.", "Safety Abort", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        using var mutex = new Mutex(true, @"Local\PrintBridgeTray_SingleInstance", out bool createdNew);
        if (!createdNew) return;

        ApplicationConfiguration.Initialize();
        bool openSetup = args.Contains("--setup");
        Application.Run(new TrayMainForm(openSetup));
    }
}

public class TrayMainForm : Form
{
    private const string ServiceName = "PrintBridgeGateway";
    private readonly SecureConfigStore _store = new();
    private readonly NotifyIcon _trayIcon;
    private readonly Label _lblServiceStatus = new() { AutoSize = true };
    private readonly Label _lblCloudStatus = new() { AutoSize = true };
    private readonly Label _lblPrinterStatus = new() { AutoSize = true };
    private readonly Label _lblLastHeartbeat = new() { AutoSize = true };
    private readonly Label _lblJobsProcessed = new() { AutoSize = true };

    private readonly TextBox _txtUrl = new() { Width = 380 };
    private readonly TextBox _txtKey = new() { Width = 380, UseSystemPasswordChar = true };
    private readonly TextBox _txtAgentId = new() { Width = 380 };
    private readonly CheckBox _chkMock = new() { Text = "Mock Printer Mode (Safe for Staging)", AutoSize = true };
    private readonly TextBox _txtPrinterUnc = new() { Width = 380 };
    private readonly Label _lblSetupMsg = new() { AutoSize = true, ForeColor = Color.DarkBlue };
    private readonly TabControl _tabs = new() { Dock = DockStyle.Fill };
    private readonly System.Windows.Forms.Timer _refreshTimer = new() { Interval = 3000 };

    public TrayMainForm(bool openSetupTab = false)
    {
        Text = "PrintBridge by DTC — Gateway Companion";
        Width = 560;
        Height = 460;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;

        var menu = new ContextMenuStrip();
        menu.Items.Add("Open Dashboard", null, (_, _) => ShowMainWindow(0));
        menu.Items.Add("Setup & Rotate Key", null, (_, _) => ShowMainWindow(1));
        menu.Items.Add("Open Print Website", null, (_, _) => OpenUrl("/"));
        menu.Items.Add("Open Admin Portal", null, (_, _) => OpenUrl("/admin"));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit Tray App", null, (_, _) => { _trayIcon!.Visible = false; Application.Exit(); });

        _trayIcon = new NotifyIcon
        {
            Icon = SystemIcons.Application,
            Text = "PrintBridge by DTC Gateway",
            ContextMenuStrip = menu,
            Visible = true
        };
        _trayIcon.DoubleClick += (_, _) => ShowMainWindow(0);

        BuildTabs();
        LoadSavedIntoForm();

        if (openSetupTab || !_store.HasSavedConfig)
        {
            _tabs.SelectedIndex = 1;
        }

        _refreshTimer.Tick += (_, _) => RefreshStatus();
        _refreshTimer.Start();
        RefreshStatus();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing)
        {
            // Closing window hides to system tray without stopping the background service
            e.Cancel = true;
            Hide();
            return;
        }
        _trayIcon.Dispose();
        base.OnFormClosing(e);
    }

    private void ShowMainWindow(int tabIndex)
    {
        _tabs.SelectedIndex = tabIndex;
        Show();
        WindowState = FormWindowState.Normal;
        Activate();
    }

    private void BuildTabs()
    {
        var tabStatus = new TabPage("Gateway Status");
        var statusPanel = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, Padding = new Padding(16), AutoScroll = true };
        statusPanel.Controls.Add(new Label { Text = "PrintBridge Background Service (PrintBridgeGateway)", Font = new Font(Font, FontStyle.Bold), AutoSize = true });
        statusPanel.Controls.Add(_lblServiceStatus);
        statusPanel.Controls.Add(_lblCloudStatus);
        statusPanel.Controls.Add(_lblPrinterStatus);
        statusPanel.Controls.Add(_lblLastHeartbeat);
        statusPanel.Controls.Add(_lblJobsProcessed);

        var btnRow = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 12, 0, 0) };
        var btnStart = new Button { Text = "Start Service", AutoSize = true };
        var btnStop = new Button { Text = "Stop Service", AutoSize = true };
        var btnRestart = new Button { Text = "Restart Service", AutoSize = true };
        var btnWeb = new Button { Text = "Open Website", AutoSize = true };
        var btnAdmin = new Button { Text = "Open Admin", AutoSize = true };
        btnStart.Click += (_, _) => ControlService("start");
        btnStop.Click += (_, _) => ControlService("stop");
        btnRestart.Click += (_, _) => ControlService("restart");
        btnWeb.Click += (_, _) => OpenUrl("/");
        btnAdmin.Click += (_, _) => OpenUrl("/admin");
        btnRow.Controls.AddRange(new Control[] { btnStart, btnStop, btnRestart, btnWeb, btnAdmin });
        statusPanel.Controls.Add(btnRow);
        tabStatus.Controls.Add(statusPanel);

        var tabSetup = new TabPage("Setup & Credentials");
        var setupPanel = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, Padding = new Padding(16), AutoScroll = true };
        setupPanel.Controls.Add(new Label { Text = "Server URL:", AutoSize = true });
        setupPanel.Controls.Add(_txtUrl);
        setupPanel.Controls.Add(new Label { Text = "Gateway API Key (encrypted via Windows DPAPI):", AutoSize = true });
        setupPanel.Controls.Add(_txtKey);
        setupPanel.Controls.Add(new Label { Text = "Gateway Agent ID:", AutoSize = true });
        setupPanel.Controls.Add(_txtAgentId);
        setupPanel.Controls.Add(_chkMock);
        setupPanel.Controls.Add(new Label { Text = "Target Printer UNC (Production only):", AutoSize = true });
        setupPanel.Controls.Add(_txtPrinterUnc);

        var saveRow = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 8, 0, 0) };
        var btnTestSave = new Button { Text = "Test Connection & Save", AutoSize = true };
        btnTestSave.Click += async (_, _) => await TestAndSaveAsync();
        saveRow.Controls.Add(btnTestSave);
        setupPanel.Controls.Add(saveRow);
        setupPanel.Controls.Add(_lblSetupMsg);
        tabSetup.Controls.Add(setupPanel);

        _tabs.TabPages.Add(tabStatus);
        _tabs.TabPages.Add(tabSetup);
        Controls.Add(_tabs);
    }

    private void LoadSavedIntoForm()
    {
        var (saved, key) = _store.Load();
        _txtUrl.Text = saved?.ApiBaseUrl ?? "https://print-bridge-api-staging.yapxyz19.workers.dev";
        _txtKey.Text = key ?? "";
        _txtAgentId.Text = saved?.AgentId ?? $"gw-{Environment.MachineName}";
        _chkMock.Checked = saved?.MockPrinter ?? true;
        _txtPrinterUnc.Text = saved?.TargetPrinterUncPath ?? @"\\SILVERTOUCH-PC\HP LaserJet Professional M1136 MFP";
    }

    private async Task TestAndSaveAsync()
    {
        _lblSetupMsg.Text = "Testing connection...";
        var url = _txtUrl.Text.Trim();
        var key = _txtKey.Text.Trim();
        var agentId = _txtAgentId.Text.Trim();
        var mock = _chkMock.Checked;
        var (ok, msg) = await SecureConfigStore.TestConnectionAsync(url, key, agentId, mock);
        if (!ok)
        {
            _lblSetupMsg.ForeColor = Color.DarkRed;
            _lblSetupMsg.Text = msg;
            return;
        }
        _store.Save(new SavedAgentSettings(url, agentId, mock ? "MockPrinter" : _txtPrinterUnc.Text.Trim(), mock, mock, 5, true), key);
        _lblSetupMsg.ForeColor = Color.DarkGreen;
        _lblSetupMsg.Text = "Connected and saved securely (Windows DPAPI).";
        RefreshStatus();
    }

    private void RefreshStatus()
    {
        string svcStatus = "Not Installed";
        try
        {
            using var sc = new ServiceController(ServiceName);
            svcStatus = sc.Status.ToString();
        }
        catch { /* Service not registered */ }
        _lblServiceStatus.Text = $"Service Status: {svcStatus}";

        string statusPath = Path.Combine(SecureConfigStore.DefaultServiceConfigDir, "status.json");
        if (File.Exists(statusPath))
        {
            try
            {
                var st = JsonSerializer.Deserialize<GatewayRuntimeStatus>(File.ReadAllText(statusPath));
                if (st != null)
                {
                    _lblCloudStatus.Text = $"Cloud Connection: {st.State} ({st.ApiBaseUrl})";
                    _lblPrinterStatus.Text = $"Printer: {(st.MockPrinter ? "Mock Mode" : "Live")} — {(st.PrinterReachable ? "Reachable" : "Offline")}";
                    _lblLastHeartbeat.Text = st.LastHeartbeatUtcMs > 0
                        ? $"Last Heartbeat: {DateTimeOffset.FromUnixTimeMilliseconds(st.LastHeartbeatUtcMs).LocalDateTime}"
                        : "Last Heartbeat: Pending";
                    _lblJobsProcessed.Text = $"Jobs Processed (session): {st.JobsProcessed}";
                    _trayIcon.Text = $"PrintBridge: {st.State}";
                    return;
                }
            }
            catch { }
        }
        _lblCloudStatus.Text = "Cloud Connection: Waiting for background service";
        _lblPrinterStatus.Text = "Printer: —";
        _lblLastHeartbeat.Text = "Last Heartbeat: —";
        _lblJobsProcessed.Text = "Jobs Processed: 0";
    }

    private void ControlService(string action)
    {
        try
        {
            using var sc = new ServiceController(ServiceName);
            if (action == "start" && sc.Status != ServiceControllerStatus.Running) sc.Start();
            else if (action == "stop" && sc.Status == ServiceControllerStatus.Running) sc.Stop();
            else if (action == "restart")
            {
                if (sc.Status == ServiceControllerStatus.Running) { sc.Stop(); sc.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(15)); }
                sc.Start();
            }
            RefreshStatus();
        }
        catch (Exception ex)
        {
            MessageBox.Show($"Service control failed (Administrator rights may be required): {ex.Message}", "PrintBridge", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private void OpenUrl(string path)
    {
        var baseUrl = _txtUrl.Text.Trim().TrimEnd('/');
        if (!string.IsNullOrEmpty(baseUrl))
        {
            Process.Start(new ProcessStartInfo(baseUrl + path) { UseShellExecute = true });
        }
    }
}

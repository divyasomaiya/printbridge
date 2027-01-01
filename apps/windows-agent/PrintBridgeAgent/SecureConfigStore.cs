using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using PrintBridgeAgent.Models;

namespace PrintBridgeAgent.Security;

public record SavedAgentSettings(
    string ApiBaseUrl,
    string AgentId,
    string TargetPrinterUncPath,
    bool MockPrinter = true,
    bool DryRun = true,
    int PollIntervalSeconds = 5,
    bool AutoStart = false
);

/// <summary>
/// Persists non-secret agent settings in JSON and protects GATEWAY_API_KEY at rest
/// using Windows DPAPI (DataProtectionScope.CurrentUser) on Windows.
/// </summary>
public class SecureConfigStore
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("PrintBridgeByDTC.GatewayKey.v1");
    private readonly string _configDir;
    private readonly string _settingsPath;
    private readonly string _keyPath;
    private readonly bool _useLocalMachine;

    public static string DefaultServiceConfigDir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
        "PrintBridge");

    public static string DefaultUserConfigDir => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "PrintBridge");

    public SecureConfigStore(string? configDir = null, bool useLocalMachine = true)
    {
        _configDir = configDir ?? DefaultServiceConfigDir;
        _useLocalMachine = useLocalMachine;
        _settingsPath = Path.Combine(_configDir, "config.json");
        _keyPath = Path.Combine(_configDir, "agent.key.dat");
    }

    public string ConfigDirectory => _configDir;
    public bool HasSavedConfig => File.Exists(_settingsPath) && File.Exists(_keyPath);

    public void Save(SavedAgentSettings settings, string apiKey)
    {
        if (string.IsNullOrWhiteSpace(settings.ApiBaseUrl))
            throw new ArgumentException("API Base URL is required.", nameof(settings));
        if (string.IsNullOrWhiteSpace(apiKey))
            throw new ArgumentException("Gateway API Key is required.", nameof(apiKey));

        Directory.CreateDirectory(_configDir);
        ApplyAdminOnlyAcl(_configDir);

        var json = JsonSerializer.Serialize(settings, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(_settingsPath, json, Encoding.UTF8);

        byte[] plainBytes = Encoding.UTF8.GetBytes(apiKey.Trim());
        byte[] storedBytes = ProtectBytes(plainBytes);
        File.WriteAllBytes(_keyPath, storedBytes);
    }

    private void ApplyAdminOnlyAcl(string dirPath)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows) || !_useLocalMachine) return;
        var dirInfo = new DirectoryInfo(dirPath);
        var security = new System.Security.AccessControl.DirectorySecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        var adminSid = new System.Security.Principal.SecurityIdentifier(System.Security.Principal.WellKnownSidType.BuiltinAdministratorsSid, null);
        var systemSid = new System.Security.Principal.SecurityIdentifier(System.Security.Principal.WellKnownSidType.LocalSystemSid, null);
        var inherit = System.Security.AccessControl.InheritanceFlags.ContainerInherit | System.Security.AccessControl.InheritanceFlags.ObjectInherit;
        security.AddAccessRule(new System.Security.AccessControl.FileSystemAccessRule(adminSid, System.Security.AccessControl.FileSystemRights.FullControl, inherit, System.Security.AccessControl.PropagationFlags.None, System.Security.AccessControl.AccessControlType.Allow));
        security.AddAccessRule(new System.Security.AccessControl.FileSystemAccessRule(systemSid, System.Security.AccessControl.FileSystemRights.FullControl, inherit, System.Security.AccessControl.PropagationFlags.None, System.Security.AccessControl.AccessControlType.Allow));
        dirInfo.SetAccessControl(security);

        // Verify effective permissions do NOT allow BuiltinUsers or World (Everyone)
        var verified = dirInfo.GetAccessControl();
        var rules = verified.GetAccessRules(true, true, typeof(System.Security.Principal.SecurityIdentifier));
        var usersSid = new System.Security.Principal.SecurityIdentifier(System.Security.Principal.WellKnownSidType.BuiltinUsersSid, null);
        var worldSid = new System.Security.Principal.SecurityIdentifier(System.Security.Principal.WellKnownSidType.WorldSid, null);
        foreach (System.Security.AccessControl.FileSystemAccessRule rule in rules)
        {
            if (rule.AccessControlType == System.Security.AccessControl.AccessControlType.Allow &&
                (rule.IdentityReference.Equals(usersSid) || rule.IdentityReference.Equals(worldSid)))
            {
                throw new UnauthorizedAccessException("CRITICAL SECURITY FAILURE: ProgramData PrintBridge directory allows ordinary user access.");
            }
        }
    }

    public (SavedAgentSettings? Settings, string? ApiKey) Load()
    {
        if (!File.Exists(_settingsPath))
            return (null, null);

        var json = File.ReadAllText(_settingsPath, Encoding.UTF8);
        var settings = JsonSerializer.Deserialize<SavedAgentSettings>(json);

        string? apiKey = null;
        if (File.Exists(_keyPath))
        {
            byte[] storedBytes = File.ReadAllBytes(_keyPath);
            byte[] plainBytes = UnprotectBytes(storedBytes);
            apiKey = Encoding.UTF8.GetString(plainBytes);
        }

        return (settings, apiKey);
    }

    public void RotateKey(string newApiKey)
    {
        if (string.IsNullOrWhiteSpace(newApiKey))
            throw new ArgumentException("New Gateway API Key cannot be empty.", nameof(newApiKey));
        Directory.CreateDirectory(_configDir);
        ApplyAdminOnlyAcl(_configDir);
        byte[] plainBytes = Encoding.UTF8.GetBytes(newApiKey.Trim());
        File.WriteAllBytes(_keyPath, ProtectBytes(plainBytes));
    }

    private byte[] ProtectBytes(byte[] plain)
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var scope = _useLocalMachine ? DataProtectionScope.LocalMachine : DataProtectionScope.CurrentUser;
            return ProtectedData.Protect(plain, Entropy, scope);
        }
        // Non-Windows CI/dev fallback: obfuscated marker so unit tests can round-trip without Windows DPAPI.
        var prefix = Encoding.UTF8.GetBytes("NONWIN:");
        var combined = new byte[prefix.Length + plain.Length];
        Buffer.BlockCopy(prefix, 0, combined, 0, prefix.Length);
        Buffer.BlockCopy(plain, 0, combined, prefix.Length, plain.Length);
        return combined;
    }

    private byte[] UnprotectBytes(byte[] stored)
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var scope = _useLocalMachine ? DataProtectionScope.LocalMachine : DataProtectionScope.CurrentUser;
            return ProtectedData.Unprotect(stored, Entropy, scope);
        }
        var prefix = Encoding.UTF8.GetBytes("NONWIN:");
        if (stored.Length >= prefix.Length && stored.AsSpan(0, prefix.Length).SequenceEqual(prefix))
        {
            return stored[prefix.Length..];
        }
        return stored;
    }

    public static async Task<(bool Ok, string Message)> TestConnectionAsync(
        string apiBaseUrl,
        string apiKey,
        string agentId,
        bool mockPrinter)
    {
        if (!Uri.TryCreate(apiBaseUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
        {
            return (false, "Server URL must be a valid https:// (or http://) URL.");
        }

        try
        {
            using var client = new HttpClient { BaseAddress = uri, Timeout = TimeSpan.FromSeconds(15) };
            client.DefaultRequestHeaders.Add("X-Agent-Key", apiKey.Trim());

            var payload = new
            {
                agentId,
                hostname = Environment.MachineName,
                osVersion = Environment.OSVersion.VersionString,
                printers = new[] { new { id = mockPrinter ? "mock-printer-test" : "hp-laserjet-m1136", isOnline = true } }
            };
            var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            var res = await client.PostAsync("/api/agent/heartbeat", content);
            if (res.IsSuccessStatusCode)
                return (true, $"Connected to {apiBaseUrl} successfully.");
            return (false, $"Server rejected connection with HTTP {(int)res.StatusCode} ({res.ReasonPhrase}). Check API URL and Gateway Key.");
        }
        catch (Exception ex)
        {
            return (false, $"Connection failed: {ex.Message}");
        }
    }
}

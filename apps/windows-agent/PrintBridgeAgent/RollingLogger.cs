using System.Text;

namespace PrintBridgeAgent.Diagnostics;

/// <summary>
/// Lightweight rotating diagnostic logger with strictly bounded disk usage
/// (max 1 MB per file, up to 3 backup files). Never log API keys or document contents.
/// </summary>
public class RollingLogger
{
    private readonly string _logDir;
    private readonly string _logPath;
    private readonly long _maxBytes;
    private readonly int _maxFiles;
    private readonly object _lock = new();

    public RollingLogger(string? logDir = null, long maxBytes = 1024 * 1024, int maxFiles = 3)
    {
        _logDir = logDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "PrintBridge",
            "logs");
        _logPath = Path.Combine(_logDir, "agent.log");
        _maxBytes = Math.Max(1024, maxBytes);
        _maxFiles = Math.Max(1, maxFiles);
    }

    public string LogPath => _logPath;

    public void Info(string message) => Write("INFO", message);
    public void Warn(string message) => Write("WARN", message);
    public void Error(string message) => Write("ERROR", message);

    private void Write(string level, string message)
    {
        lock (_lock)
        {
            Directory.CreateDirectory(_logDir);
            RotateIfNeeded();
            var line = $"[{DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ}] [{level}] {message}{Environment.NewLine}";
            File.AppendAllText(_logPath, line, Encoding.UTF8);
        }
    }

    private void RotateIfNeeded()
    {
        if (!File.Exists(_logPath)) return;
        var info = new FileInfo(_logPath);
        if (info.Length < _maxBytes) return;

        for (int i = _maxFiles; i >= 1; i--)
        {
            var src = i == 1 ? _logPath : $"{_logPath}.{i - 1}";
            var dst = $"{_logPath}.{i}";
            if (File.Exists(src))
            {
                if (File.Exists(dst)) File.Delete(dst);
                File.Move(src, dst);
            }
        }
    }
}

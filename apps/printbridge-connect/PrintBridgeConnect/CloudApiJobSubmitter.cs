using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace PrintBridgeConnect;

public sealed class CloudApiJobSubmitter : ICloudJobSubmitter
{
    private readonly HttpClient _http;
    private readonly string _serverUrl;
    private readonly string _deviceToken;
    private readonly string _employeeName;
    private readonly string _printerId;
    private readonly LocalPendingQueue? _pendingQueue;

    public CloudApiJobSubmitter(
        HttpClient http,
        string serverUrl,
        string deviceToken,
        string employeeName,
        LocalPendingQueue? pendingQueue = null,
        string printerId = "mock-printer-test")
    {
        _http = http;
        _serverUrl = serverUrl.TrimEnd('/');
        _deviceToken = deviceToken;
        _employeeName = employeeName;
        _pendingQueue = pendingQueue;
        _printerId = printerId;
    }

    public async Task<string> SubmitJobAsync(string jobName, int copies, byte[] documentBytes, CancellationToken ct = default)
    {
        var norm = DocumentNormalizer.Normalize(documentBytes, "application/pdf");
        if (!norm.Success)
        {
            throw new InvalidDataException($"Document normalization failed: {norm.ErrorMessage}");
        }

        string idempotencyKey = Convert.ToHexString(SHA256.HashData(norm.NormalizedBytes)).ToLowerInvariant()[..16];

        try
        {
            return await SendToCloudAsync(jobName, copies, norm.NormalizedBytes, idempotencyKey, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            if (_pendingQueue != null)
            {
                string localId = _pendingQueue.Enqueue(jobName, copies, norm.NormalizedBytes, idempotencyKey);
                return $"pending_offline:{localId}";
            }
            throw;
        }
    }

    public async Task<int> FlushPendingAsync(CancellationToken ct = default)
    {
        if (_pendingQueue == null) return 0;
        int flushed = 0;
        foreach (var item in _pendingQueue.ListPending())
        {
            try
            {
                await SendToCloudAsync(item.JobName, item.Copies, item.DocumentBytes, item.IdempotencyKey, ct);
                _pendingQueue.MarkCompleted(item.LocalId);
                flushed++;
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                break; // Still offline
            }
        }
        return flushed;
    }

    private async Task<string> SendToCloudAsync(string jobName, int copies, byte[] pdfBytes, string idempotencyKey, CancellationToken ct)
    {
        var payload = new
        {
            fileBase64 = Convert.ToBase64String(pdfBytes),
            filename = $"{jobName}.pdf",
            printerId = _printerId,
            guestName = _employeeName,
            settings = new
            {
                copies = Math.Max(1, copies),
                pageRange = "all",
                duplex = "simplex",
                orientation = "portrait",
                paperSize = "a4",
                colorMode = "grayscale"
            },
            idempotencyKey
        };
        string json = JsonSerializer.Serialize(payload);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{_serverUrl}/api/jobs") { Content = content };
        if (!string.IsNullOrWhiteSpace(_deviceToken))
        {
            req.Headers.Add("X-Device-Token", _deviceToken);
        }

        using var resp = await _http.SendAsync(req, ct);
        string body = await resp.Content.ReadAsStringAsync(ct);
        if (resp.StatusCode is System.Net.HttpStatusCode.Unauthorized or System.Net.HttpStatusCode.Forbidden)
        {
            throw new UnauthorizedAccessException($"Device unauthorized or revoked ({(int)resp.StatusCode}): {body}");
        }
        if (!resp.IsSuccessStatusCode)
        {
            throw new HttpRequestException($"Cloud API returned {(int)resp.StatusCode}: {body}");
        }

        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.TryGetProperty("job", out var jobObj) &&
            jobObj.ValueKind == JsonValueKind.Object &&
            jobObj.TryGetProperty("id", out var nestedId) &&
            !string.IsNullOrWhiteSpace(nestedId.GetString()))
        {
            return nestedId.GetString()!;
        }
        if (doc.RootElement.TryGetProperty("jobId", out var jid) &&
            !string.IsNullOrWhiteSpace(jid.GetString()))
        {
            return jid.GetString()!;
        }
        throw new InvalidDataException($"Cloud API did not return a confirmed server-generated job.id: {body}");
    }
}

public sealed class LocalPendingQueue
{
    private readonly string _queueDir;
    private readonly int _maxItems;
    private readonly HashSet<string> _seenKeys = new();

    public sealed record PendingItem(string LocalId, string JobName, int Copies, string IdempotencyKey, byte[] DocumentBytes);

    public LocalPendingQueue(string queueDir, int maxItems = 25)
    {
        _queueDir = queueDir;
        _maxItems = maxItems;
        Directory.CreateDirectory(_queueDir);
    }

    public string Enqueue(string jobName, int copies, byte[] pdfBytes, string idempotencyKey)
    {
        lock (_seenKeys)
        {
            if (_seenKeys.Contains(idempotencyKey))
            {
                return $"dup_{idempotencyKey}";
            }
            var existing = Directory.GetFiles(_queueDir, "*.meta.json");
            if (existing.Length >= _maxItems)
            {
                throw new InvalidOperationException("Local pending queue is full.");
            }
            string localId = $"{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{idempotencyKey}";
            string metaPath = Path.Combine(_queueDir, $"{localId}.meta.json");
            string dataPath = Path.Combine(_queueDir, $"{localId}.dat");

            byte[] protectedBytes = ProtectBytes(pdfBytes);
            File.WriteAllBytes(dataPath, protectedBytes);
            File.WriteAllText(metaPath, JsonSerializer.Serialize(new { LocalId = localId, JobName = jobName, Copies = copies, IdempotencyKey = idempotencyKey }));
            _seenKeys.Add(idempotencyKey);
            return localId;
        }
    }

    public IReadOnlyList<PendingItem> ListPending()
    {
        var list = new List<PendingItem>();
        foreach (string metaPath in Directory.GetFiles(_queueDir, "*.meta.json").OrderBy(f => f))
        {
            string localId = Path.GetFileName(metaPath).Replace(".meta.json", "");
            string dataPath = Path.Combine(_queueDir, $"{localId}.dat");
            if (!File.Exists(dataPath)) continue;
            using var doc = JsonDocument.Parse(File.ReadAllText(metaPath));
            var root = doc.RootElement;
            byte[] raw = UnprotectBytes(File.ReadAllBytes(dataPath));
            list.Add(new PendingItem(
                localId,
                root.GetProperty("JobName").GetString() ?? "Job",
                root.GetProperty("Copies").GetInt32(),
                root.GetProperty("IdempotencyKey").GetString() ?? "",
                raw));
        }
        return list;
    }

    public void MarkCompleted(string localId)
    {
        string metaPath = Path.Combine(_queueDir, $"{localId}.meta.json");
        string dataPath = Path.Combine(_queueDir, $"{localId}.dat");
        if (File.Exists(metaPath)) File.Delete(metaPath);
        if (File.Exists(dataPath)) File.Delete(dataPath);
    }

    private static byte[] ProtectBytes(byte[] raw)
    {
        if (OperatingSystem.IsWindows())
        {
            return ProtectedData.Protect(raw, null, DataProtectionScope.CurrentUser);
        }
        return raw;
    }

    private static byte[] UnprotectBytes(byte[] data)
    {
        if (OperatingSystem.IsWindows())
        {
            return ProtectedData.Unprotect(data, null, DataProtectionScope.CurrentUser);
        }
        return data;
    }
}

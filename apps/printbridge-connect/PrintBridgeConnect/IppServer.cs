using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace PrintBridgeConnect;

public interface ICloudJobSubmitter
{
    Task<string> SubmitJobAsync(string jobName, int copies, byte[] documentBytes, CancellationToken ct = default);
}

public class MockCloudJobSubmitter : ICloudJobSubmitter
{
    private readonly string? _captureDir;
    public MockCloudJobSubmitter(string? captureDir = null) => _captureDir = captureDir;

    public List<(string JobName, int Copies, byte[] Bytes)> SubmittedJobs { get; } = new();
    public Task<string> SubmitJobAsync(string jobName, int copies, byte[] documentBytes, CancellationToken ct = default)
    {
        SubmittedJobs.Add((jobName, copies, documentBytes));
        if (!string.IsNullOrEmpty(_captureDir))
        {
            Directory.CreateDirectory(_captureDir);
            string outPath = Path.Combine(_captureDir, $"captured_{SubmittedJobs.Count}_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}.bin");
            File.WriteAllBytes(outPath, documentBytes);
            Console.WriteLine($"[IPP_CAPTURE] Saved {documentBytes.Length} bytes to {outPath}");
        }
        return Task.FromResult($"cloud_job_{SubmittedJobs.Count}");
    }
}

public sealed class IppServer : IAsyncDisposable
{
    public const int DefaultPort = 16310;
    private readonly HttpListener _listener = new();
    private readonly ICloudJobSubmitter _submitter;
    private readonly string? _ippLogPath;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<int, IppJobRecord> _jobs = new();
    private int _nextJobId = 1;
    private CancellationTokenSource? _cts;
    private Task? _loopTask;

    public sealed record IppJobRecord(
        int JobId,
        string JobName,
        string CloudId,
        int JobState,
        string JobStateReasons,
        string DocumentFormat,
        int Copies);

    public int Port { get; }
    public string EndpointUrl => $"http://127.0.0.1:{Port}/ipp/dtc-office/";

    public IppServer(ICloudJobSubmitter submitter, int port = DefaultPort, string? ippLogPath = null)
    {
        _submitter = submitter;
        _ippLogPath = ippLogPath;
        Port = port == 0 ? GetFreePort() : port;
        _listener.Prefixes.Add(EndpointUrl);
    }

    private static int GetFreePort()
    {
        using var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        return ((IPEndPoint)l.LocalEndpoint).Port;
    }

    public void Start()
    {
        _listener.Start();
        _cts = new CancellationTokenSource();
        _loopTask = Task.Run(() => AcceptLoopAsync(_cts.Token));
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener.IsListening)
        {
            try
            {
                var ctx = await _listener.GetContextAsync().WaitAsync(ct);
                _ = Task.Run(() => HandleRequestAsync(ctx, ct), ct);
            }
            catch (OperationCanceledException) { break; }
            catch (HttpListenerException) { break; }
            catch { }
        }
    }

    private void LogIpp(string line)
    {
        string entry = $"[{DateTime.UtcNow:o}] {line}";
        Console.WriteLine(entry);
        if (!string.IsNullOrEmpty(_ippLogPath))
        {
            try { File.AppendAllText(_ippLogPath, entry + Environment.NewLine); } catch { }
        }
    }

    private async Task HandleRequestAsync(HttpListenerContext ctx, CancellationToken ct)
    {
        try
        {
            using var ms = new MemoryStream();
            await ctx.Request.InputStream.CopyToAsync(ms, ct);
            byte[] reqBytes = ms.ToArray();

            LogIpp($"HTTP {ctx.Request.HttpMethod} {ctx.Request.RawUrl} Content-Type={ctx.Request.ContentType} Bytes={reqBytes.Length}");
            byte[] respBytes = await ProcessIppRequest(reqBytes, ct);
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/ipp";
            ctx.Response.ContentLength64 = respBytes.Length;
            await ctx.Response.OutputStream.WriteAsync(respBytes, ct);
            ctx.Response.Close();
        }
        catch (Exception ex)
        {
            LogIpp($"HTTP_ERR {ex.Message}");
            ctx.Response.StatusCode = 400;
            ctx.Response.Close();
        }
    }

    public async Task<byte[]> ProcessIppRequest(byte[] req, CancellationToken ct = default)
    {
        if (req.Length < 8) throw new InvalidDataException("IPP request too short.");
        ushort opId = BinaryPrimitives.ReadUInt16BigEndian(req.AsSpan(2, 2));
        int reqId = BinaryPrimitives.ReadInt32BigEndian(req.AsSpan(4, 4));

        int dataOffset = Array.IndexOf(req, (byte)0x03, 8);
        if (dataOffset < 0) dataOffset = req.Length;
        else dataOffset += 1;

        var attrs = ParseIppAttributes(req, 8, dataOffset - 1);
        LogIpp($"IPP_OP op=0x{opId:X4} reqId={reqId} jobId={attrs.JobId?.ToString() ?? "-"} fmt={attrs.DocumentFormat ?? "-"} copies={attrs.Copies}");

        return opId switch
        {
            0x000B => BuildGetPrinterAttributesResponse(reqId),
            0x0004 => BuildSimpleStatusResponse(reqId, 0x0000), // Validate-Job
            0x0005 => HandleCreateJob(reqId, attrs),
            0x0006 => await HandlePrintJobAsync(reqId, attrs, req[dataOffset..], ct, isSendDocument: true),
            0x0002 => await HandlePrintJobAsync(reqId, attrs, req[dataOffset..], ct, isSendDocument: false),
            0x0008 => HandleCancelJob(reqId, attrs.JobId),
            0x0009 => HandleGetJobAttributes(reqId, attrs.JobId),
            0x000A => HandleGetJobs(reqId),
            _ => BuildSimpleStatusResponse(reqId, 0x0501) // server-error-operation-not-supported
        };
    }

    private sealed record ParsedIppAttributes(string? DocumentFormat, string? JobName, int Copies, int? JobId);

    private static (ParsedIppAttributes Attrs, int DataOffset) ParseIppAttributesAndDataOffset(byte[] req, int start)
    {
        string? docFmt = null;
        string? jobName = null;
        int copies = 1;
        int? jobId = null;

        int i = start;
        while (i < req.Length)
        {
            byte tag = req[i++];
            if (tag == 0x03) // end-of-attributes-tag
            {
                return (new ParsedIppAttributes(docFmt, jobName, copies, jobId), i);
            }
            if (tag <= 0x05) continue; // group delimiter tag (0x01, 0x02, 0x04, 0x05)
            if (i + 2 > req.Length) break;
            ushort nameLen = BinaryPrimitives.ReadUInt16BigEndian(req.AsSpan(i, 2));
            i += 2;
            if (i + nameLen + 2 > req.Length) break;
            string name = nameLen > 0 ? Encoding.ASCII.GetString(req, i, nameLen) : "";
            i += nameLen;
            ushort valLen = BinaryPrimitives.ReadUInt16BigEndian(req.AsSpan(i, 2));
            i += 2;
            if (i + valLen > req.Length) break;

            if ((tag == 0x21 || tag == 0x23) && valLen == 4)
            {
                int intVal = BinaryPrimitives.ReadInt32BigEndian(req.AsSpan(i, 4));
                if (name == "job-id") jobId = intVal;
                else if (name == "copies" && intVal > 0) copies = intVal;
            }
            else if (tag is >= 0x41 and <= 0x49)
            {
                string strVal = Encoding.UTF8.GetString(req, i, valLen);
                if (name == "document-format") docFmt = strVal;
                else if (name == "job-name") jobName = strVal;
            }
            i += valLen;
        }
        return (new ParsedIppAttributes(docFmt, jobName, copies, jobId), req.Length);
    }

    private byte[] HandleCreateJob(int reqId, ParsedIppAttributes attrs)
    {
        int jobId = Interlocked.Increment(ref _nextJobId);
        string name = string.IsNullOrWhiteSpace(attrs.JobName) ? $"IPP_Job_{jobId}" : attrs.JobName;
        _jobs[jobId] = new IppJobRecord(jobId, name, "", 4, "job-hold-until-specified", attrs.DocumentFormat ?? "application/octet-stream", attrs.Copies);
        using var ms = new MemoryStream();
        WriteHeader(ms, 0x0000, reqId);
        ms.WriteByte(0x01);
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        ms.WriteByte(0x02);
        WriteIntAttr(ms, 0x21, "job-id", jobId);
        WriteIntAttr(ms, 0x23, "job-state", 4); // pending-held
        WriteAttr(ms, 0x44, "job-state-reasons", "job-hold-until-specified");
        ms.WriteByte(0x03);
        return ms.ToArray();
    }

    private async Task<byte[]> HandlePrintJobAsync(int reqId, ParsedIppAttributes attrs, byte[] docBytes, CancellationToken ct, bool isSendDocument)
    {
        int jobId = isSendDocument && attrs.JobId.HasValue && _jobs.ContainsKey(attrs.JobId.Value)
            ? attrs.JobId.Value
            : Interlocked.Increment(ref _nextJobId);

        string name = string.IsNullOrWhiteSpace(attrs.JobName) ? $"IPP_Job_{jobId}" : attrs.JobName;
        var detected = DocumentNormalizer.DetectFormat(docBytes, attrs.DocumentFormat);
        LogIpp($"IPP_DOC jobId={jobId} bytes={docBytes.Length} detected={detected} ippFmt={attrs.DocumentFormat ?? "-"} magic={DocumentNormalizer.FormatMagicBytes(docBytes)}");

        string cloudId = await _submitter.SubmitJobAsync(name, attrs.Copies, docBytes, ct);
        _jobs[jobId] = new IppJobRecord(jobId, name, cloudId, 9, "job-completed-successfully", attrs.DocumentFormat ?? detected.ToString(), attrs.Copies);

        using var ms = new MemoryStream();
        WriteHeader(ms, 0x0000, reqId);
        ms.WriteByte(0x01); // operation-attributes-tag
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        ms.WriteByte(0x02); // job-attributes-tag
        WriteIntAttr(ms, 0x21, "job-id", jobId);
        WriteIntAttr(ms, 0x23, "job-state", 9); // completed
        WriteAttr(ms, 0x44, "job-state-reasons", "job-completed-successfully");
        ms.WriteByte(0x03); // end-of-attributes
        return ms.ToArray();
    }

    private byte[] HandleGetJobAttributes(int reqId, int? jobId)
    {
        IppJobRecord? rec = null;
        if (jobId.HasValue) _jobs.TryGetValue(jobId.Value, out rec);
        else rec = _jobs.Values.OrderByDescending(j => j.JobId).FirstOrDefault();

        if (rec == null)
        {
            return BuildSimpleStatusResponse(reqId, 0x0406); // client-error-not-found
        }

        using var ms = new MemoryStream();
        WriteHeader(ms, 0x0000, reqId);
        ms.WriteByte(0x01);
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        ms.WriteByte(0x02);
        WriteIntAttr(ms, 0x21, "job-id", rec.JobId);
        WriteIntAttr(ms, 0x23, "job-state", rec.JobState);
        WriteAttr(ms, 0x44, "job-state-reasons", rec.JobStateReasons);
        ms.WriteByte(0x03);
        return ms.ToArray();
    }

    private byte[] HandleCancelJob(int reqId, int? jobId)
    {
        if (!jobId.HasValue || !_jobs.TryGetValue(jobId.Value, out var rec))
        {
            return BuildSimpleStatusResponse(reqId, 0x0406); // client-error-not-found
        }
        if (rec.JobState >= 7)
        {
            return BuildSimpleStatusResponse(reqId, 0x0404); // client-error-not-possible (already terminal)
        }
        _jobs[rec.JobId] = rec with { JobState = 7, JobStateReasons = "job-canceled-by-user" };
        return BuildSimpleStatusResponse(reqId, 0x0000);
    }

    private byte[] HandleGetJobs(int reqId)
    {
        using var ms = new MemoryStream();
        WriteHeader(ms, 0x0000, reqId);
        ms.WriteByte(0x01);
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        foreach (var rec in _jobs.Values.OrderByDescending(j => j.JobId).Take(10))
        {
            ms.WriteByte(0x02);
            WriteIntAttr(ms, 0x21, "job-id", rec.JobId);
            WriteIntAttr(ms, 0x23, "job-state", rec.JobState);
            WriteAttr(ms, 0x44, "job-state-reasons", rec.JobStateReasons);
        }
        ms.WriteByte(0x03);
        return ms.ToArray();
    }

    private byte[] BuildGetPrinterAttributesResponse(int reqId)
    {
        using var ms = new MemoryStream();
        WriteHeader(ms, 0x0000, reqId);
        ms.WriteByte(0x01);
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        ms.WriteByte(0x04); // printer-attributes-tag
        WriteAttr(ms, 0x45, "printer-uri-supported", EndpointUrl);
        WriteAttr(ms, 0x45, "printer-uuid", "urn:uuid:8f6a9a2b-7b41-4a1e-9c35-3a8d5e110002");
        WriteAttr(ms, 0x44, "uri-authentication-supported", "none");
        WriteAttr(ms, 0x44, "uri-security-supported", "none");
        WriteAttr(ms, 0x42, "printer-name", "PrintBridge by DTC - Office Printer");
        WriteBoolAttr(ms, "printer-is-accepting-jobs", true);
        WriteIntAttr(ms, 0x21, "queued-job-count", 0);
        WriteIntAttr(ms, 0x23, "printer-state", 3); // idle
        WriteAttr(ms, 0x44, "printer-state-reasons", "none");
        WriteAttr(ms, 0x44, "ipp-versions-supported", "1.1");
        WriteAttr(ms, 0x44, "", "2.0");
        WriteAttr(ms, 0x47, "charset-configured", "utf-8");
        WriteAttr(ms, 0x47, "charset-supported", "utf-8");
        WriteAttr(ms, 0x48, "natural-language-configured", "en");
        WriteAttr(ms, 0x48, "generated-natural-language-supported", "en");
        WriteBoolAttr(ms, "color-supported", false); // HP LaserJet M1136 is monochrome
        WriteAttr(ms, 0x44, "sides-supported", "one-sided");
        WriteAttr(ms, 0x44, "media-default", "iso_a4_210x297mm");
        WriteAttr(ms, 0x44, "media-supported", "iso_a4_210x297mm");
        WriteAttr(ms, 0x44, "", "na_letter_8.5x11in");
        WriteAttr(ms, 0x49, "document-format-default", "application/pdf");
        WriteAttr(ms, 0x49, "document-format-supported", "application/pdf");
        WriteAttr(ms, 0x49, "", "image/pwg-raster");
        ms.WriteByte(0x03);
        return ms.ToArray();
    }

    private static byte[] BuildSimpleStatusResponse(int reqId, ushort statusCode)
    {
        using var ms = new MemoryStream();
        WriteHeader(ms, statusCode, reqId);
        ms.WriteByte(0x01);
        WriteAttr(ms, 0x47, "attributes-charset", "utf-8");
        WriteAttr(ms, 0x48, "attributes-natural-language", "en");
        ms.WriteByte(0x03);
        return ms.ToArray();
    }

    private static void WriteHeader(Stream s, ushort status, int reqId)
    {
        s.WriteByte(0x01); s.WriteByte(0x01); // IPP 1.1
        Span<byte> buf = stackalloc byte[6];
        BinaryPrimitives.WriteUInt16BigEndian(buf[..2], status);
        BinaryPrimitives.WriteInt32BigEndian(buf[2..], reqId);
        s.Write(buf);
    }

    private static void WriteAttr(Stream s, byte tag, string name, string value)
    {
        s.WriteByte(tag);
        Span<byte> len = stackalloc byte[2];
        byte[] nb = Encoding.UTF8.GetBytes(name);
        byte[] vb = Encoding.UTF8.GetBytes(value);
        BinaryPrimitives.WriteUInt16BigEndian(len, (ushort)nb.Length); s.Write(len); s.Write(nb);
        BinaryPrimitives.WriteUInt16BigEndian(len, (ushort)vb.Length); s.Write(len); s.Write(vb);
    }

    private static void WriteBoolAttr(Stream s, string name, bool val)
    {
        s.WriteByte(0x22);
        Span<byte> len = stackalloc byte[2];
        byte[] nb = Encoding.UTF8.GetBytes(name);
        BinaryPrimitives.WriteUInt16BigEndian(len, (ushort)nb.Length); s.Write(len); s.Write(nb);
        BinaryPrimitives.WriteUInt16BigEndian(len, 1); s.Write(len);
        s.WriteByte(val ? (byte)1 : (byte)0);
    }

    private static void WriteIntAttr(Stream s, byte tag, string name, int val)
    {
        s.WriteByte(tag);
        Span<byte> len = stackalloc byte[2];
        byte[] nb = Encoding.UTF8.GetBytes(name);
        BinaryPrimitives.WriteUInt16BigEndian(len, (ushort)nb.Length); s.Write(len); s.Write(nb);
        BinaryPrimitives.WriteUInt16BigEndian(len, 4); s.Write(len);
        Span<byte> vb = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(vb, val);
        s.Write(vb);
    }

    public async ValueTask DisposeAsync()
    {
        _cts?.Cancel();
        _listener.Stop();
        _listener.Close();
        if (_loopTask != null) await _loopTask.ConfigureAwait(false);
    }
}

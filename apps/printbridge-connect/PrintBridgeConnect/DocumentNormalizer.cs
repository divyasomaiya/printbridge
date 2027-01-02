using System.Text;

namespace PrintBridgeConnect;

public enum DetectedDocumentFormat
{
    Unknown,
    Pdf,
    XpsOrOpenXps,
    PwgRaster,
    Urf
}

public sealed record NormalizedDocumentResult(
    bool Success,
    DetectedDocumentFormat DetectedFormat,
    string MimeType,
    byte[] NormalizedBytes,
    string? ErrorMessage = null);

public static class DocumentNormalizer
{
    public const int MaxDocumentBytes = 50 * 1024 * 1024; // 50 MB

    public static DetectedDocumentFormat DetectFormat(byte[] bytes, string? ippDocumentFormat = null)
    {
        if (bytes.Length >= 5 &&
            bytes[0] == (byte)'%' && bytes[1] == (byte)'P' && bytes[2] == (byte)'D' && bytes[3] == (byte)'F' && bytes[4] == (byte)'-')
        {
            return DetectedDocumentFormat.Pdf;
        }

        if (bytes.Length >= 4 &&
            bytes[0] == (byte)'R' && bytes[1] == (byte)'a' && bytes[2] == (byte)'S' && bytes[3] == (byte)'2')
        {
            return DetectedDocumentFormat.PwgRaster;
        }

        if (bytes.Length >= 7 &&
            Encoding.ASCII.GetString(bytes, 0, 7) == "UNIRAST")
        {
            return DetectedDocumentFormat.Urf;
        }

        if (bytes.Length >= 4 &&
            bytes[0] == 0x50 && bytes[1] == 0x4B && bytes[2] == 0x03 && bytes[3] == 0x04)
        {
            return DetectedDocumentFormat.XpsOrOpenXps;
        }

        if (!string.IsNullOrWhiteSpace(ippDocumentFormat))
        {
            string fmt = ippDocumentFormat.Trim().ToLowerInvariant();
            if (fmt == "application/pdf") return DetectedDocumentFormat.Pdf;
            if (fmt == "image/pwg-raster") return DetectedDocumentFormat.PwgRaster;
            if (fmt == "image/urf") return DetectedDocumentFormat.Urf;
            if (fmt is "application/oxps" or "application/vnd.ms-xpsdocument") return DetectedDocumentFormat.XpsOrOpenXps;
        }

        return DetectedDocumentFormat.Unknown;
    }

    public static NormalizedDocumentResult Normalize(byte[] bytes, string? ippDocumentFormat = null)
    {
        if (bytes == null || bytes.Length == 0)
        {
            return new NormalizedDocumentResult(false, DetectedDocumentFormat.Unknown, "application/octet-stream", Array.Empty<byte>(), "Empty document payload.");
        }

        if (bytes.Length > MaxDocumentBytes)
        {
            return new NormalizedDocumentResult(false, DetectedDocumentFormat.Unknown, "application/octet-stream", Array.Empty<byte>(), $"Document exceeds {MaxDocumentBytes} byte limit.");
        }

        var detected = DetectFormat(bytes, ippDocumentFormat);
        return detected switch
        {
            DetectedDocumentFormat.Pdf => new NormalizedDocumentResult(true, DetectedDocumentFormat.Pdf, "application/pdf", bytes),
            DetectedDocumentFormat.PwgRaster => new NormalizedDocumentResult(false, DetectedDocumentFormat.PwgRaster, "image/pwg-raster", Array.Empty<byte>(), "PWG Raster normalization pending format inspection."),
            DetectedDocumentFormat.Urf => new NormalizedDocumentResult(false, DetectedDocumentFormat.Urf, "image/urf", Array.Empty<byte>(), "URF normalization pending format inspection."),
            DetectedDocumentFormat.XpsOrOpenXps => new NormalizedDocumentResult(false, DetectedDocumentFormat.XpsOrOpenXps, "application/oxps", Array.Empty<byte>(), "XPS/OpenXPS normalization pending format inspection."),
            _ => new NormalizedDocumentResult(false, DetectedDocumentFormat.Unknown, ippDocumentFormat ?? "application/octet-stream", Array.Empty<byte>(), "Unsupported or unrecognized document format.")
        };
    }

    public static string FormatMagicBytes(byte[] bytes, int count = 16)
    {
        int len = Math.Min(count, bytes.Length);
        if (len == 0) return "<empty>";
        string hex = BitConverter.ToString(bytes, 0, len).Replace("-", " ");
        var sb = new StringBuilder(len);
        for (int i = 0; i < len; i++)
        {
            byte b = bytes[i];
            sb.Append(b >= 32 && b < 127 ? (char)b : '.');
        }
        return $"{hex} | \"{sb}\"";
    }
}

using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using Docnet.Core;
using Docnet.Core.Models;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Spooler;

namespace PrintBridgeAgent.Rendering;

public record OffscreenRenderMetrics(int PageCount, int FirstPageWidthPx, int FirstPageHeightPx, int NonWhitePixels, int WhitePixels = 0);

/// <summary>
/// Deterministic PDFium-based Windows GDI printer (Docnet.Core, MIT License).
/// Preserves prepared PDF aspect ratio and orientation without re-applying N-up,
/// margins, or browser scaling, and composites transparent PDF backgrounds over white.
/// </summary>
public class PdfiumDocumentPrinter : IDriverPrinter
{
    private static (int nonWhite, int white) CountCompositedPixels(byte[] bgra)
    {
        int nonWhite = 0;
        int white = 0;
        for (int i = 0; i + 3 < bgra.Length; i += 4)
        {
            byte b = bgra[i];
            byte g = bgra[i + 1];
            byte r = bgra[i + 2];
            byte a = bgra[i + 3];
            int cb = (b * a + 255 * (255 - a)) / 255;
            int cg = (g * a + 255 * (255 - a)) / 255;
            int cr = (r * a + 255 * (255 - a)) / 255;
            if (cb < 245 || cg < 245 || cr < 245)
                nonWhite++;
            else
                white++;
        }
        return (nonWhite, white);
    }

    /// <summary>
    /// Offscreen PDFium rasterization helper for automated CI fidelity verification
    /// across A4, A5, Letter, portrait, landscape, mixed-orientation, and Unicode PDFs.
    /// </summary>
    public static OffscreenRenderMetrics RenderOffscreenForVerification(byte[] pdfBytes, int maxDimensionPx = 1200)
    {
        using var docReader = DocLib.Instance.GetDocReader(pdfBytes, new PageDimensions(maxDimensionPx, maxDimensionPx));
        int pageCount = docReader.GetPageCount();
        if (pageCount <= 0)
        {
            throw new InvalidOperationException("Prepared PDF contains zero pages.");
        }

        using var pageReader = docReader.GetPageReader(0);
        byte[] bgra = pageReader.GetImage();
        int width = pageReader.GetPageWidth();
        int height = pageReader.GetPageHeight();
        var (nonWhite, white) = CountCompositedPixels(bgra);
        return new OffscreenRenderMetrics(pageCount, width, height, nonWhite, white);
    }

    public static List<OffscreenRenderMetrics> RenderAllPagesOffscreenForVerification(byte[] pdfBytes, int maxDimensionPx = 1200)
    {
        using var docReader = DocLib.Instance.GetDocReader(pdfBytes, new PageDimensions(maxDimensionPx, maxDimensionPx));
        int pageCount = docReader.GetPageCount();
        if (pageCount <= 0)
        {
            throw new InvalidOperationException("Prepared PDF contains zero pages.");
        }

        var results = new List<OffscreenRenderMetrics>(pageCount);
        for (int p = 0; p < pageCount; p++)
        {
            using var pageReader = docReader.GetPageReader(p);
            byte[] bgra = pageReader.GetImage();
            int width = pageReader.GetPageWidth();
            int height = pageReader.GetPageHeight();
            var (nonWhite, white) = CountCompositedPixels(bgra);
            results.Add(new OffscreenRenderMetrics(pageCount, width, height, nonWhite, white));
        }
        return results;
    }

    public DriverPrintResult PrintDocumentViaDriver(
        string printerPath,
        string docName,
        string filePath,
        string format,
        PrintSettings settings)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            return new DriverPrintResult(false, false, "PdfiumDocumentPrinter requires Windows GDI printing.");
        }

        if (!format.Equals("pdf", StringComparison.OrdinalIgnoreCase))
        {
            return new DriverPrintResult(false, false, $"PdfiumDocumentPrinter only handles PDF format (got '{format}').");
        }

        return PrintWindowsGdi(printerPath, docName, filePath, settings);
    }

    [SupportedOSPlatform("windows")]
    private static DriverPrintResult PrintWindowsGdi(string printerPath, string docName, string filePath, PrintSettings settings)
    {
        try
        {
            byte[] pdfBytes = File.ReadAllBytes(filePath);
            // Use generous 300-DPI square bounding box so Docnet preserves each page's true aspect ratio & orientation
            using var docReader = DocLib.Instance.GetDocReader(pdfBytes, new PageDimensions(3508, 3508));
            int pageCount = docReader.GetPageCount();
            if (pageCount <= 0)
            {
                return new DriverPrintResult(false, false, "Prepared PDF contains zero pages.");
            }

            int currentPageIndex = 0;
            using var printDoc = new PrintDocument();
            printDoc.DocumentName = docName;
            printDoc.PrinterSettings.PrinterName = printerPath;
            printDoc.PrinterSettings.Copies = (short)Math.Clamp(settings.Copies, 1, 99);
            printDoc.PrinterSettings.Collate = settings.Collate;
            printDoc.OriginAtMargins = false;

            printDoc.QueryPageSettings += (_, e) =>
            {
                using var pr = docReader.GetPageReader(currentPageIndex);
                e.PageSettings.Landscape = pr.GetPageWidth() > pr.GetPageHeight();
            };

            printDoc.PrintPage += (_, e) =>
            {
                using var pageReader = docReader.GetPageReader(currentPageIndex);
                byte[] bgra = pageReader.GetImage();
                int width = pageReader.GetPageWidth();
                int height = pageReader.GetPageHeight();

                using var bmp = new Bitmap(width, height, PixelFormat.Format32bppArgb);
                var rect = new Rectangle(0, 0, width, height);
                var bmpData = bmp.LockBits(rect, ImageLockMode.WriteOnly, bmp.PixelFormat);
                try
                {
                    Marshal.Copy(bgra, 0, bmpData.Scan0, bgra.Length);
                }
                finally
                {
                    bmp.UnlockBits(bmpData);
                }

                // Clear to opaque white before drawing and preserve aspect ratio inside e.PageBounds (zero stretching or clipping)
                if (e.Graphics != null)
                {
                    e.Graphics.Clear(Color.White);
                    var bounds = e.PageBounds;
                    float scale = Math.Min((float)bounds.Width / width, (float)bounds.Height / height);
                    float drawW = width * scale;
                    float drawH = height * scale;
                    float drawX = bounds.Left + (bounds.Width - drawW) / 2f;
                    float drawY = bounds.Top + (bounds.Height - drawH) / 2f;
                    e.Graphics.DrawImage(bmp, drawX, drawY, drawW, drawH);
                }

                currentPageIndex++;
                e.HasMorePages = currentPageIndex < pageCount;
            };

            printDoc.Print();
            return new DriverPrintResult(
                true,
                false, // Physical paper discharge is only confirmed by human/hardware sensor
                $"PDFium rendered {pageCount} page(s) to Windows spooler for '{printerPath}' (copies={printDoc.PrinterSettings.Copies}).");
        }
        catch (Exception ex)
        {
            return new DriverPrintResult(false, false, $"PDFium printing error (no automatic retry to prevent duplicates): {ex.Message}");
        }
    }
}

using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Runtime.InteropServices;
using Docnet.Core;
using Docnet.Core.Models;
using PrintBridgeAgent.Models;
using PrintBridgeAgent.Spooler;

namespace PrintBridgeAgent.Rendering;

/// <summary>
/// Deterministic PDFium-based Windows GDI printer (Docnet.Core, MIT License).
/// Renders the already-prepared PDF at 300 DPI without re-applying N-up, margins,
/// or browser scaling, preserving barcode and text sharpness.
/// </summary>
public class PdfiumDocumentPrinter : IDriverPrinter
{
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

        try
        {
            byte[] pdfBytes = File.ReadAllBytes(filePath);
            using var docReader = DocLib.Instance.GetDocReader(pdfBytes, new PageDimensions(2480, 3508)); // ~300 DPI A4 bounds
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

                // Draw 1:1 into printable page bounds without double-cropping
                if (e.Graphics != null)
                {
                    e.Graphics.DrawImage(bmp, e.PageBounds);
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

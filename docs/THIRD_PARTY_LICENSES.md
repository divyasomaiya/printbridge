# Third-Party Licenses & Windows Rendering Evaluation

## Bundled Browser Libraries (`apps/web/public/vendor/`)
| Library | License | Purpose | Commercial Redistribution |
| --- | --- | --- | --- |
| `pdf-lib` (`pdf-lib.min.js`) | **MIT License** | Vector-preserving client-side PDF composition (N-up, margins, scaling, orientation, page ranges) without rasterizing text or barcodes | Permitted (include copyright & license notice) |
| `pdfjs-dist` (`pdf.min.mjs`, `pdf.worker.min.mjs`) | **Apache License 2.0** | Custom `<canvas>` PDF preview renderer (replaces native browser PDF iframe toolbar) | Permitted (include Apache-2.0 notice) |

## Windows PC4 Rendering Engine (Integrated in Phase 4.6)
| Library | License | Purpose | Commercial Redistribution |
| --- | --- | --- | --- |
| `Docnet.Core` (`2.6.0`) | **MIT License** | Managed .NET 8 wrapper bundling native PDFium (`win-x64`) | Permitted |
| `PDFium` (bundled via `Docnet.Core`) | **BSD-3-Clause** | Deterministic 300 DPI prepared-PDF rasterization (`PdfiumDocumentPrinter.cs`) | Permitted (include BSD-3-Clause notice) |
| `System.Drawing.Common` (`8.0.10`) | **MIT License** | Windows GDI `PrintDocument` spooler handoff | Permitted |
| `Microsoft.Extensions.Hosting.WindowsServices` (`8.0.1`) | **MIT License** | Native Windows Background Service host (`PrintBridgeGateway`) | Permitted |

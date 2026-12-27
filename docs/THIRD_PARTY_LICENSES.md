# Third-Party Licenses & Windows Rendering Evaluation

## Bundled Browser Libraries (`apps/web/public/vendor/`)
| Library | License | Purpose | Commercial Redistribution |
| --- | --- | --- | --- |
| `pdf-lib` (`pdf-lib.min.js`) | **MIT License** | Vector-preserving client-side PDF composition (N-up, margins, scaling, orientation, page ranges) without rasterizing text or barcodes | Permitted (include copyright & license notice) |
| `pdfjs-dist` (`pdf.min.mjs`, `pdf.worker.min.mjs`) | **Apache License 2.0** | Custom `<canvas>` PDF preview renderer (replaces native browser PDF iframe toolbar) | Permitted (include Apache-2.0 notice) |

## Windows PC4 Rendering Engine Evaluation (Not Yet Bundled)
- **Candidate**: `PDFium` (BSD-3-Clause) via a maintained x64 wrapper (e.g., `bblanchon/pdfium-binaries` + .NET GDI print wrapper).
- **License**: BSD-3-Clause — permissive for commercial redistribution with attribution.
- **Status**: Planned for PC4 physical testing phase; **not** bundled or installed yet. Until then, the browser-side `PrintComposer` outputs a single-source-of-truth prepared PDF so the Windows agent does not need to double-apply N-up, margins, scaling, or orientation.

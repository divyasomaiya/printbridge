/**
 * PrintBridge by DTC — Vector-Preserving Browser & Node.js PDF Composer
 * Single source of truth for print preview AND uploaded print-ready PDF.
 * Uses pdf-lib (MIT) embedPages() without rasterizing source text or barcodes.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('pdf-lib'));
  } else {
    root.PrintComposer = factory(root.PDFLib);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PDFLib) {
  'use strict';

  const MM_TO_PT = 72 / 25.4;

  // Standard paper sizes in points (portrait)
  const PAPER_SIZES_PT = {
    a4: { width: 595.28, height: 841.89 },
    letter: { width: 612, height: 792 },
    legal: { width: 612, height: 1008 }
  };

  // Grid layout (cols, rows) for pages per sheet (portrait default; transposed for landscape)
  const NUP_GRIDS = {
    1: [1, 1],
    2: [1, 2],
    4: [2, 2],
    6: [2, 3],
    9: [3, 3],
    16: [4, 4]
  };

  function getMarginsPt(mode, customMm) {
    if (mode === 'none') return { top: 0, right: 0, bottom: 0, left: 0 };
    if (mode === 'minimum') {
      const p = 5 * MM_TO_PT;
      return { top: p, right: p, bottom: p, left: p };
    }
    if (mode === 'custom' && customMm) {
      return {
        top: Math.max(0, Number(customMm.top) || 0) * MM_TO_PT,
        right: Math.max(0, Number(customMm.right) || 0) * MM_TO_PT,
        bottom: Math.max(0, Number(customMm.bottom) || 0) * MM_TO_PT,
        left: Math.max(0, Number(customMm.left) || 0) * MM_TO_PT
      };
    }
    // default: ~10mm
    const d = 10 * MM_TO_PT;
    return { top: d, right: d, bottom: d, left: d };
  }

  function resolvePageIndices(totalPages, rangeType, customRanges) {
    if (totalPages <= 0) return [];
    if (rangeType === 'odd') {
      const out = [];
      for (let i = 0; i < totalPages; i += 2) out.push(i);
      return out;
    }
    if (rangeType === 'even') {
      const out = [];
      for (let i = 1; i < totalPages; i += 2) out.push(i);
      return out;
    }
    if (rangeType === 'custom' && typeof customRanges === 'string' && customRanges.trim()) {
      const set = new Set();
      for (const part of customRanges.split(',')) {
        const p = part.trim();
        if (/^\d+$/.test(p)) {
          const n = parseInt(p, 10);
          if (n >= 1 && n <= totalPages) set.add(n - 1);
        } else if (/^\d+\s*-\s*\d+$/.test(p)) {
          const [a, b] = p.split('-').map(x => parseInt(x.trim(), 10));
          const lo = Math.max(1, Math.min(a, b));
          const hi = Math.min(totalPages, Math.max(a, b));
          for (let n = lo; n <= hi; n++) set.add(n - 1);
        }
      }
      const sorted = Array.from(set).sort((x, y) => x - y);
      return sorted.length > 0 ? sorted : Array.from({ length: totalPages }, (_, i) => i);
    }
    return Array.from({ length: totalPages }, (_, i) => i);
  }

  function getGrid(pagesPerSheet, orientation) {
    const base = NUP_GRIDS[pagesPerSheet] || [1, 1];
    // For landscape sheets, flip columns and rows for 2/6 so pages lay out side-by-side naturally
    if (orientation === 'landscape' && base[0] < base[1]) {
      return [base[1], base[0]];
    }
    return base;
  }

  async function sha256Hex(bytes) {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const copy = new Uint8Array(buf.byteLength);
      copy.set(buf);
      const hash = await crypto.subtle.digest('SHA-256', copy);
      return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return '';
  }

  /**
   * Composes a print-ready, vector-preserving PDF reflecting the selected settings.
   * Returns { bytes, sha256, sourcePageCount, selectedPageCount, preparedPageCount, physicalSheetCount, paperWidthPt, paperHeightPt }.
   */
  async function composePreparedPdf(sourceBytes, settings = {}) {
    if (!PDFLib || !PDFLib.PDFDocument) {
      throw new Error('pdf-lib is not loaded.');
    }

    const srcDoc = await PDFLib.PDFDocument.load(sourceBytes, { ignoreEncryption: false });
    const sourcePageCount = srcDoc.getPageCount();
    const selectedIndices = resolvePageIndices(
      sourcePageCount,
      settings.pageRangeType || 'all',
      settings.customPageRanges
    );

    const paperBase = PAPER_SIZES_PT[settings.paperSize || 'a4'] || PAPER_SIZES_PT.a4;
    const orientation = settings.orientation === 'landscape' ? 'landscape' : 'portrait';
    const sheetW = orientation === 'landscape' ? paperBase.height : paperBase.width;
    const sheetH = orientation === 'landscape' ? paperBase.width : paperBase.height;

    const margins = getMarginsPt(settings.margins || 'default', settings.customMarginsMm);
    const printableW = Math.max(10, sheetW - margins.left - margins.right);
    const printableH = Math.max(10, sheetH - margins.top - margins.bottom);

    const pagesPerSheet = NUP_GRIDS[settings.pagesPerSheet] ? settings.pagesPerSheet : 1;
    const [cols, rows] = getGrid(pagesPerSheet, orientation);
    const gutter = pagesPerSheet > 1 ? 6 : 0;
    const cellW = Math.max(10, (printableW - gutter * (cols - 1)) / cols);
    const cellH = Math.max(10, (printableH - gutter * (rows - 1)) / rows);

    const scaling = settings.scaling || 'fit';
    const customScale = (typeof settings.scalePercent === 'number' && Number.isFinite(settings.scalePercent))
      ? Math.min(400, Math.max(10, settings.scalePercent)) / 100
      : 1;

    const outDoc = await PDFLib.PDFDocument.create();
    const srcPages = selectedIndices.map(i => srcDoc.getPage(i));
    const embeddedPages = await outDoc.embedPages(srcPages);

    const preparedPageCount = Math.max(1, Math.ceil(embeddedPages.length / pagesPerSheet));
    const placements = [];

    for (let sheetIdx = 0; sheetIdx < preparedPageCount; sheetIdx++) {
      const sheetPage = outDoc.addPage([sheetW, sheetH]);
      for (let slot = 0; slot < pagesPerSheet; slot++) {
        const srcIdx = sheetIdx * pagesPerSheet + slot;
        if (srcIdx >= embeddedPages.length) break;

        const emb = embeddedPages[srcIdx];
        const col = slot % cols;
        const row = Math.floor(slot / cols);

        const cellX = margins.left + col * (cellW + gutter);
        const cellY = sheetH - margins.top - (row + 1) * cellH - row * gutter;

        const fitScale = Math.min(cellW / emb.width, cellH / emb.height);
        const scale = scaling === 'actual' ? customScale : fitScale * (settings.scalePercent && settings.scalePercent !== 100 ? customScale : 1);

        const drawW = emb.width * scale;
        const drawH = emb.height * scale;
        const drawX = cellX + (cellW - drawW) / 2;
        const drawY = cellY + (cellH - drawH) / 2;

        sheetPage.drawPage(emb, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH
        });

        placements.push({ sheetIdx, slot, drawX, drawY, drawW, drawH, scale });
      }
    }

    const bytes = await outDoc.save();
    const sha256 = await sha256Hex(bytes);
    const copies = Math.max(1, parseInt(settings.copies, 10) || 1);
    const isDuplex = settings.duplex === 'duplex_long_edge' || settings.duplex === 'duplex_short_edge' || settings.duplex === 'manual_duplex';
    const sheetsPerCopy = isDuplex ? Math.ceil(preparedPageCount / 2) : preparedPageCount;
    const physicalSheetCount = sheetsPerCopy * copies;

    return {
      bytes,
      sha256,
      sourcePageCount,
      selectedPageCount: selectedIndices.length,
      preparedPageCount,
      sheetsPerCopy,
      physicalSheetCount,
      paperWidthPt: sheetW,
      paperHeightPt: sheetH,
      placements
    };
  }

  return {
    composePreparedPdf,
    resolvePageIndices,
    getMarginsPt,
    sha256Hex,
    PAPER_SIZES_PT,
    NUP_GRIDS
  };
});

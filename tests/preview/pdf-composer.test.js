const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { composePreparedPdf, sha256Hex } = require('../../apps/web/public/print-composer.js');

async function makeSyntheticPdf(pageSizes) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageSizes.length; i++) {
    const [w, h] = pageSizes[i];
    const page = doc.addPage([w, h]);
    page.drawText(`Synthetic Test Page ${i + 1} (${w}x${h})`, { x: 40, y: h - 60, size: 16 });
  }
  return await doc.save();
}

test('Real Print Preview: 2-page PDF with 1 page per sheet produces 2 prepared pages', async () => {
  const src = await makeSyntheticPdf([[595, 842], [595, 842]]);
  const res = await composePreparedPdf(src, { pagesPerSheet: 1, paperSize: 'a4', orientation: 'portrait' });
  assert.equal(res.sourcePageCount, 2);
  assert.equal(res.preparedPageCount, 2);
  const outDoc = await PDFDocument.load(res.bytes);
  assert.equal(outDoc.getPageCount(), 2);
});

test('Real Print Preview: 2-page PDF with 2 pages per sheet produces 1 prepared page', async () => {
  const src = await makeSyntheticPdf([[595, 842], [595, 842]]);
  const res = await composePreparedPdf(src, { pagesPerSheet: 2, paperSize: 'a4', orientation: 'landscape' });
  assert.equal(res.sourcePageCount, 2);
  assert.equal(res.preparedPageCount, 1);
  assert.ok(res.paperWidthPt > res.paperHeightPt);
  const outDoc = await PDFDocument.load(res.bytes);
  assert.equal(outDoc.getPageCount(), 1);
});

test('Real Print Preview: 4-page PDF with 4 pages per sheet produces 1 prepared page', async () => {
  const src = await makeSyntheticPdf([[595, 842], [595, 842], [595, 842], [595, 842]]);
  const res = await composePreparedPdf(src, { pagesPerSheet: 4, paperSize: 'a4', orientation: 'portrait' });
  assert.equal(res.sourcePageCount, 4);
  assert.equal(res.preparedPageCount, 1);
  const outDoc = await PDFDocument.load(res.bytes);
  assert.equal(outDoc.getPageCount(), 1);
});

test('Real Print Preview: custom margins and scale visibly change placement dimensions', async () => {
  const src = await makeSyntheticPdf([[595, 842]]);
  const noneMargins = await composePreparedPdf(src, { pagesPerSheet: 1, margins: 'none', scaling: 'fit' });
  const bigMargins = await composePreparedPdf(src, {
    pagesPerSheet: 1, margins: 'custom', customMarginsMm: { top: 30, right: 30, bottom: 30, left: 30 }, scaling: 'fit'
  });
  assert.ok(bigMargins.placements[0].drawW < noneMargins.placements[0].drawW);
  assert.ok(bigMargins.placements[0].drawH < noneMargins.placements[0].drawH);

  const scale50 = await composePreparedPdf(src, { pagesPerSheet: 1, margins: 'none', scaling: 'fit', scalePercent: 50 });
  assert.ok(scale50.placements[0].drawW < noneMargins.placements[0].drawW);
});

test('Real Print Preview: portrait vs landscape updates paper boundaries', async () => {
  const src = await makeSyntheticPdf([[595, 842]]);
  const portrait = await composePreparedPdf(src, { paperSize: 'a4', orientation: 'portrait' });
  const landscape = await composePreparedPdf(src, { paperSize: 'a4', orientation: 'landscape' });
  assert.ok(portrait.paperHeightPt > portrait.paperWidthPt);
  assert.ok(landscape.paperWidthPt > landscape.paperHeightPt);
});

test('Real Print Preview: mixed-size pages fit without cropping and hash matches single source of truth', async () => {
  const src = await makeSyntheticPdf([[612, 792], [842, 595], [612, 1008]]);
  const res = await composePreparedPdf(src, { pagesPerSheet: 4, paperSize: 'a4', orientation: 'portrait', margins: 'default' });
  assert.equal(res.preparedPageCount, 1);
  // Every embedded placement must fit inside the sheet bounds
  for (const p of res.placements) {
    assert.ok(p.drawX >= -0.01 && p.drawY >= -0.01);
    assert.ok(p.drawX + p.drawW <= res.paperWidthPt + 0.01);
    assert.ok(p.drawY + p.drawH <= res.paperHeightPt + 0.01);
  }
  // SHA-256 hash matches exact bytes queued for upload
  const recomputedHash = await sha256Hex(res.bytes);
  assert.equal(res.sha256, recomputedHash);
  assert.equal(res.sha256.length, 64);
});

test('Real Print Preview: odd/even selection and physical sheet count with copies + duplex', async () => {
  const src = await makeSyntheticPdf([[595, 842], [595, 842], [595, 842], [595, 842]]);
  const odd = await composePreparedPdf(src, { pageRangeType: 'odd', copies: 3, duplex: 'manual_duplex' });
  assert.equal(odd.selectedPageCount, 2);
  assert.equal(odd.preparedPageCount, 2);
  assert.equal(odd.sheetsPerCopy, 1);
  assert.equal(odd.physicalSheetCount, 3);
});

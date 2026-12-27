import * as pdfjsLib from '/vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';

const guestNameInput = document.getElementById('guestNameInput');
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const fileInfo = document.getElementById('fileInfo');
const fileNameDisplay = document.getElementById('fileNameDisplay');
const removeFileBtn = document.getElementById('removeFileBtn');
const printerSelect = document.getElementById('printerSelect');
const printerNotice = document.getElementById('printerNotice');
const pageRangeSelect = document.getElementById('pageRangeSelect');
const customRangeGroup = document.getElementById('customRangeGroup');
const customRangeInput = document.getElementById('customRangeInput');
const copiesInput = document.getElementById('copiesInput');
const orientationSelect = document.getElementById('orientationSelect');
const colorModeSelect = document.getElementById('colorModeSelect');
const paperSizeSelect = document.getElementById('paperSizeSelect');
const pagesPerSheetSelect = document.getElementById('pagesPerSheetSelect');
const marginsSelect = document.getElementById('marginsSelect');
const scalingSelect = document.getElementById('scalingSelect');
const scalePercentInput = document.getElementById('scalePercentInput');
const duplexSelect = document.getElementById('duplexSelect');
const prioritySelect = document.getElementById('prioritySelect');
const scheduledAtInput = document.getElementById('scheduledAtInput');
const collateCheck = document.getElementById('collateCheck');
const headersFootersCheck = document.getElementById('headersFootersCheck');
const backgroundGraphicsCheck = document.getElementById('backgroundGraphicsCheck');
const moreToggle = document.getElementById('moreSettingsToggle');
const moreSection = document.getElementById('moreSettingsSection');
const moreChevron = document.getElementById('moreChevron');
const submitBtn = document.getElementById('submitJobBtn');
const disabledReason = document.getElementById('disabledReason');
const statusSection = document.getElementById('statusSection');
const statusText = document.getElementById('statusText');
const statusDetails = document.getElementById('statusDetails');

const previewSheet = document.getElementById('previewSheet');
const previewTypeLabel = document.getElementById('previewTypeLabel');
const previewMeta = document.getElementById('previewMeta');
const previewCanvas = document.getElementById('pdfPreviewCanvas');
const imagePreviewEl = document.getElementById('imagePreviewEl');
const previewPlaceholder = document.getElementById('previewPlaceholder');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageIndicator = document.getElementById('pageIndicator');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomInBtn = document.getElementById('zoomInBtn');
const fitWidthBtn = document.getElementById('fitWidthBtn');
const zoomLabel = document.getElementById('zoomLabel');

let printers = [];
let selectedFile = null;
let sourceBytes = null;
let preparedPdf = null; // { bytes, sha256, sourcePageCount, preparedPageCount, physicalSheetCount, ... }
let pdfJsDoc = null;
let currentPage = 1;
let totalPages = 0;
let zoomScale = 1.0;
let imageObjectUrl = null;
let isPreparing = false;
let composeTimer = null;

function readSettings() {
  return {
    copies: parseInt(copiesInput.value, 10) || 1,
    orientation: orientationSelect.value,
    paperSize: paperSizeSelect.value,
    pageRangeType: pageRangeSelect.value,
    customPageRanges: pageRangeSelect.value === 'custom' ? customRangeInput.value.trim() : undefined,
    duplex: duplexSelect.value,
    colorMode: colorModeSelect.value,
    scaling: scalingSelect.value,
    collate: collateCheck.checked,
    pagesPerSheet: parseInt(pagesPerSheetSelect.value, 10) || 1,
    margins: marginsSelect.value,
    scalePercent: parseInt(scalePercentInput.value, 10) || 100,
    headersFooters: headersFootersCheck.checked,
    backgroundGraphics: backgroundGraphicsCheck.checked,
    priority: prioritySelect.value,
    scheduledAt: scheduledAtInput.value ? new Date(scheduledAtInput.value).getTime() : undefined
  };
}

function updateSubmitState() {
  const hasName = guestNameInput.value.trim().length > 0;
  const hasFile = Boolean(selectedFile);
  const hasPrinter = Boolean(printerSelect.value);
  let reason = '';
  if (isPreparing) reason = 'Preparing print-ready preview...';
  else if (!hasName && !hasFile) reason = 'Enter your name and select a document to enable printing.';
  else if (!hasName) reason = 'Enter your name so staff can identify your printout.';
  else if (!hasFile) reason = 'Select a document to enable printing.';
  else if (!hasPrinter) reason = 'No destination printer is currently available.';

  submitBtn.disabled = Boolean(reason);
  disabledReason.textContent = reason || (preparedPdf?.sha256 ? `Ready (prepared SHA-256: ${preparedPdf.sha256.slice(0, 12)}…).` : 'Ready to submit to queue.');
}

function applyPrinterCapabilities() {
  const printer = printers.find(p => p.id === printerSelect.value);
  if (!printer) { printerNotice.style.display = 'none'; return; }
  const colorOpt = Array.from(colorModeSelect.options).find(o => o.value === 'color');
  if (colorOpt) {
    colorOpt.disabled = !printer.supportsColor;
    colorOpt.textContent = printer.supportsColor ? 'Color' : 'Color (not supported by this printer)';
    if (!printer.supportsColor && colorModeSelect.value === 'color') colorModeSelect.value = 'grayscale';
  }
  copiesInput.max = String(printer.maxCopies || 50);
  const notes = [];
  if (!printer.supportsColor) notes.push('Black & white only.');
  if (!printer.supportsAutoDuplex) notes.push('Manual duplex requires attendant.');
  if (notes.length) {
    printerNotice.textContent = notes.join(' ');
    printerNotice.style.display = 'block';
  } else {
    printerNotice.style.display = 'none';
  }
}

async function loadPrinters() {
  try {
    const res = await fetch('/api/printers');
    if (!res.ok) throw new Error();
    printers = await res.json();
    printerSelect.innerHTML = '';
    if (!Array.isArray(printers) || printers.length === 0) {
      const opt = document.createElement('option'); opt.value = ''; opt.textContent = 'No printers available';
      printerSelect.appendChild(opt);
    } else {
      for (const p of printers) {
        const opt = document.createElement('option'); opt.value = p.id; opt.textContent = p.name || p.id;
        printerSelect.appendChild(opt);
      }
    }
    applyPrinterCapabilities();
  } catch {
    printerSelect.innerHTML = '<option value="">Unable to load printers</option>';
  }
  updateSubmitState();
}

function updateToolbar() {
  pageIndicator.textContent = totalPages > 0 ? `${currentPage} / ${totalPages}` : '0 / 0';
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
  zoomLabel.textContent = `${Math.round(zoomScale * 100)}%`;
}

async function renderCanvasPage(pageNum) {
  if (!pdfJsDoc) return;
  const page = await pdfJsDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale: zoomScale });
  const ctx = previewCanvas.getContext('2d');
  previewCanvas.width = Math.floor(viewport.width);
  previewCanvas.height = Math.floor(viewport.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  previewCanvas.style.display = 'block';
  imagePreviewEl.style.display = 'none';
  previewPlaceholder.style.display = 'none';
  updateToolbar();
}

async function fitToWidth() {
  if (!pdfJsDoc) return;
  const page = await pdfJsDoc.getPage(currentPage);
  const baseVp = page.getViewport({ scale: 1.0 });
  const avail = Math.max(240, previewSheet.clientWidth - 28);
  zoomScale = Math.min(2.5, Math.max(0.4, avail / baseVp.width));
  await renderCanvasPage(currentPage);
}

async function recomposePreview() {
  if (!selectedFile) {
    preparedPdf = null;
    pdfJsDoc = null;
    totalPages = 0;
    currentPage = 0;
    previewCanvas.style.display = 'none';
    imagePreviewEl.style.display = 'none';
    previewPlaceholder.style.display = 'block';
    previewPlaceholder.textContent = 'Select a PDF or image to preview the prepared print output here.';
    previewMeta.textContent = 'Source: — | Prepared pages: — | Physical sheets: —';
    updateToolbar();
    updateSubmitState();
    return;
  }

  const ext = selectedFile.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf' && sourceBytes) {
    isPreparing = true;
    previewTypeLabel.textContent = 'Preparing Print Preview…';
    updateSubmitState();
    try {
      const settings = readSettings();
      preparedPdf = await globalThis.PrintComposer.composePreparedPdf(sourceBytes, settings);
      const loadingTask = pdfjsLib.getDocument({ data: preparedPdf.bytes.slice() });
      pdfJsDoc = await loadingTask.promise;
      totalPages = pdfJsDoc.numPages;
      currentPage = Math.min(Math.max(1, currentPage), totalPages);
      previewTypeLabel.textContent = 'Prepared Print Preview (PDF.js)';
      previewMeta.textContent = `Source: ${preparedPdf.sourcePageCount} pg | Prepared: ${preparedPdf.preparedPageCount} pg | Physical sheets: ${preparedPdf.physicalSheetCount}`;
      await fitToWidth();
    } catch (err) {
      preparedPdf = null;
      pdfJsDoc = null;
      totalPages = 0;
      currentPage = 0;
      previewCanvas.style.display = 'none';
      previewPlaceholder.style.display = 'block';
      previewPlaceholder.textContent = `Unable to prepare PDF preview: ${err?.message || 'Malformed PDF'}`;
      previewMeta.textContent = 'Source: error | Prepared pages: — | Physical sheets: —';
      updateToolbar();
    } finally {
      isPreparing = false;
      updateSubmitState();
    }
    return;
  }

  preparedPdf = null;
  pdfJsDoc = null;
  totalPages = 0;
  currentPage = 0;
  previewCanvas.style.display = 'none';
  if (['png', 'jpg', 'jpeg', 'bmp', 'webp'].includes(ext)) {
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    imageObjectUrl = URL.createObjectURL(selectedFile);
    imagePreviewEl.src = imageObjectUrl;
    imagePreviewEl.style.display = 'block';
    previewPlaceholder.style.display = 'none';
    previewTypeLabel.textContent = 'Source Image Preview';
    previewMeta.textContent = `Image: ${selectedFile.name} | Copies: ${copiesInput.value || 1}`;
  } else {
    imagePreviewEl.style.display = 'none';
    previewPlaceholder.style.display = 'block';
    previewPlaceholder.textContent = `Preview is not available in the browser for .${ext} files. No external conversion service is used.`;
    previewTypeLabel.textContent = 'Preview Unavailable';
    previewMeta.textContent = `File: .${ext} (source uploaded as-is)`;
  }
  updateToolbar();
  updateSubmitState();
}

function scheduleRecompose() {
  if (composeTimer) clearTimeout(composeTimer);
  composeTimer = setTimeout(recomposePreview, 120);
}

async function handleFile(file) {
  selectedFile = file || null;
  sourceBytes = null;
  preparedPdf = null;
  currentPage = 1;
  if (selectedFile) {
    fileNameDisplay.textContent = `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)`;
    fileInfo.style.display = 'flex';
    sourceBytes = new Uint8Array(await selectedFile.arrayBuffer());
  } else {
    fileInfo.style.display = 'none';
  }
  await recomposePreview();
}

moreToggle.addEventListener('click', () => {
  const open = moreSection.classList.toggle('open');
  moreChevron.textContent = open ? '▴' : '▾';
});

for (const el of [
  pageRangeSelect, customRangeInput, copiesInput, orientationSelect,
  paperSizeSelect, pagesPerSheetSelect, marginsSelect, scalingSelect,
  scalePercentInput, duplexSelect
]) {
  el.addEventListener('change', () => {
    if (el === pageRangeSelect) customRangeGroup.style.display = pageRangeSelect.value === 'custom' ? 'grid' : 'none';
    scheduleRecompose();
  });
}

guestNameInput.addEventListener('input', updateSubmitState);
printerSelect.addEventListener('change', () => { applyPrinterCapabilities(); updateSubmitState(); });
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('dragover'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  if (e.dataTransfer?.files?.length) handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => handleFile(fileInput.files?.[0] || null));
removeFileBtn.addEventListener('click', () => { fileInput.value = ''; handleFile(null); });

prevPageBtn.addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderCanvasPage(currentPage); } });
nextPageBtn.addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderCanvasPage(currentPage); } });
zoomOutBtn.addEventListener('click', () => { zoomScale = Math.max(0.4, zoomScale - 0.15); renderCanvasPage(currentPage); });
zoomInBtn.addEventListener('click', () => { zoomScale = Math.min(2.5, zoomScale + 0.15); renderCanvasPage(currentPage); });
fitWidthBtn.addEventListener('click', fitToWidth);

submitBtn.addEventListener('click', async () => {
  if (!selectedFile || !sourceBytes) return;
  submitBtn.disabled = true;
  statusSection.style.display = 'block';
  statusText.textContent = 'Submitting...';
  statusDetails.textContent = 'Uploading exact prepared document to PrintBridge queue.';
  try {
    // SINGLE SOURCE OF TRUTH: upload the exact prepared PDF shown in the custom canvas preview
    const uploadBytes = preparedPdf ? preparedPdf.bytes : sourceBytes;
    let binary = '';
    for (let i = 0; i < uploadBytes.length; i++) binary += String.fromCharCode(uploadBytes[i]);
    const fileBase64 = btoa(binary);

    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        guestName: guestNameInput.value.trim(),
        printerId: printerSelect.value,
        filename: selectedFile.name,
        fileBase64,
        settings: readSettings()
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      statusText.textContent = 'Submission blocked';
      statusDetails.textContent = json.error || 'Please check your settings and try again.';
    } else {
      statusText.textContent = 'Queued';
      const hashNote = preparedPdf?.sha256 ? ` (SHA-256: ${preparedPdf.sha256.slice(0, 12)}…)` : '';
      statusDetails.textContent = `Job ${json.job.id} submitted${hashNote}.`;
    }
  } catch {
    statusText.textContent = 'Network error';
    statusDetails.textContent = 'Unable to reach PrintBridge API. Please try again.';
  }
  updateSubmitState();
});

loadPrinters();

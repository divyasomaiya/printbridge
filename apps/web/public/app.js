(() => {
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
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomLabel = document.getElementById('zoomLabel');

  let printers = [];
  let selectedFile = null;
  let previewUrl = null;
  let zoomPercent = 100;

  function updateSubmitState() {
    const hasName = guestNameInput.value.trim().length > 0;
    const hasFile = Boolean(selectedFile);
    const hasPrinter = Boolean(printerSelect.value);
    let reason = '';
    if (!hasName && !hasFile) reason = 'Enter your name and select a document to enable printing.';
    else if (!hasName) reason = 'Enter your name so staff can identify your printout.';
    else if (!hasFile) reason = 'Select a document to enable printing.';
    else if (!hasPrinter) reason = 'No destination printer is currently available.';

    submitBtn.disabled = Boolean(reason);
    disabledReason.textContent = reason || 'Ready to submit to queue.';
  }

  function applyPrinterCapabilities() {
    const printer = printers.find(p => p.id === printerSelect.value);
    if (!printer) {
      printerNotice.style.display = 'none';
      return;
    }
    const colorOption = Array.from(colorModeSelect.options).find(o => o.value === 'color');
    if (colorOption) {
      colorOption.disabled = !printer.supportsColor;
      colorOption.textContent = printer.supportsColor ? 'Color' : 'Color (not supported by this printer)';
      if (!printer.supportsColor && colorModeSelect.value === 'color') colorModeSelect.value = 'grayscale';
    }
    copiesInput.max = String(printer.maxCopies || 50);
    const notes = [];
    if (!printer.supportsColor) notes.push('Black & white only.');
    if (!printer.supportsAutoDuplex) notes.push('Manual duplex requires attendant.');
    if (notes.length > 0) {
      printerNotice.textContent = notes.join(' ');
      printerNotice.style.display = 'block';
    } else {
      printerNotice.style.display = 'none';
    }
  }

  async function loadPrinters() {
    try {
      const res = await fetch('/api/printers');
      if (!res.ok) throw new Error('Failed to load printers');
      printers = await res.json();
      printerSelect.innerHTML = '';
      if (!Array.isArray(printers) || printers.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No printers available';
        printerSelect.appendChild(opt);
      } else {
        for (const p of printers) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.name || p.id;
          printerSelect.appendChild(opt);
        }
      }
      applyPrinterCapabilities();
    } catch {
      printerSelect.innerHTML = '<option value="">Unable to load printers</option>';
    }
    updateSubmitState();
  }

  function renderPreview() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    previewSheet.innerHTML = '';
    previewSheet.classList.toggle('landscape', orientationSelect.value === 'landscape');
    if (!selectedFile) {
      previewTypeLabel.textContent = 'Source Preview';
      const ph = document.createElement('div');
      ph.className = 'preview-placeholder';
      ph.textContent = 'Select a PDF or image to preview it here. Office previews require safe local conversion.';
      previewSheet.appendChild(ph);
      return;
    }
    const ext = selectedFile.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'pdf') {
      previewUrl = URL.createObjectURL(selectedFile);
      previewTypeLabel.textContent = 'Source PDF Preview';
      const iframe = document.createElement('iframe');
      iframe.src = previewUrl;
      previewSheet.appendChild(iframe);
    } else if (['png', 'jpg', 'jpeg', 'bmp', 'webp'].includes(ext)) {
      previewUrl = URL.createObjectURL(selectedFile);
      previewTypeLabel.textContent = 'Source Image Preview';
      const img = document.createElement('img');
      img.src = previewUrl;
      img.alt = selectedFile.name;
      previewSheet.appendChild(img);
    } else {
      previewTypeLabel.textContent = 'Preview Unavailable';
      const ph = document.createElement('div');
      ph.className = 'preview-placeholder';
      ph.textContent = `Preview is not available in the browser for .${ext} files. No external conversion service is used.`;
      previewSheet.appendChild(ph);
    }
  }

  function handleFile(file) {
    selectedFile = file || null;
    if (selectedFile) {
      fileNameDisplay.textContent = `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)`;
      fileInfo.style.display = 'flex';
    } else {
      fileInfo.style.display = 'none';
    }
    renderPreview();
    updateSubmitState();
  }

  moreToggle.addEventListener('click', () => {
    const open = moreSection.classList.toggle('open');
    moreChevron.textContent = open ? '▴' : '▾';
  });
  guestNameInput.addEventListener('input', updateSubmitState);
  printerSelect.addEventListener('change', () => { applyPrinterCapabilities(); updateSubmitState(); });
  orientationSelect.addEventListener('change', () => {
    previewSheet.classList.toggle('landscape', orientationSelect.value === 'landscape');
  });
  pageRangeSelect.addEventListener('change', () => {
    customRangeGroup.style.display = pageRangeSelect.value === 'custom' ? 'grid' : 'none';
  });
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
  zoomOutBtn.addEventListener('click', () => {
    zoomPercent = Math.max(50, zoomPercent - 10);
    zoomLabel.textContent = `${zoomPercent}%`;
    previewSheet.style.transform = `scale(${zoomPercent / 100})`;
    previewSheet.style.transformOrigin = 'top center';
  });
  zoomInBtn.addEventListener('click', () => {
    zoomPercent = Math.min(150, zoomPercent + 10);
    zoomLabel.textContent = `${zoomPercent}%`;
    previewSheet.style.transform = `scale(${zoomPercent / 100})`;
    previewSheet.style.transformOrigin = 'top center';
  });

  submitBtn.addEventListener('click', async () => {
    if (!selectedFile) return;
    submitBtn.disabled = true;
    statusSection.style.display = 'block';
    statusText.textContent = 'Submitting...';
    statusDetails.textContent = 'Uploading document securely to PrintBridge queue.';
    try {
      const buf = await selectedFile.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      const fileBase64 = btoa(binary);
      const scheduledAt = scheduledAtInput.value ? new Date(scheduledAtInput.value).getTime() : undefined;

      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestName: guestNameInput.value.trim(),
          printerId: printerSelect.value,
          filename: selectedFile.name,
          fileBase64,
          settings: {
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
            scheduledAt
          }
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        statusText.textContent = 'Submission blocked';
        statusDetails.textContent = json.error || 'Please check your settings and try again.';
      } else {
        statusText.textContent = 'Queued';
        statusDetails.textContent = `Job ${json.job.id} submitted (${json.job.status}). Receipt saved locally for tracking.`;
      }
    } catch {
      statusText.textContent = 'Network error';
      statusDetails.textContent = 'Unable to reach PrintBridge API. Please try again.';
    }
    updateSubmitState();
  });

  loadPrinters();
})();

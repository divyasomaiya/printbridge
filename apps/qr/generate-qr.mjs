#!/usr/bin/env node
/**
 * PrintBridge by DTC — Branded QR Code Distribution Generator
 * Generates a self-contained HTML poster with QR code (via standard SVG matrix or print-ready link)
 * clearly distinguishing TESTING-ONLY staging URLs from permanent PRODUCTION URLs.
 */
import fs from 'node:fs';
import path from 'node:path';

const targetUrl = process.argv[2] || 'https://print-bridge-api-staging.yapxyz19.workers.dev';
const mode = process.argv[3] === 'production' ? 'PRODUCTION' : 'TESTING-ONLY (STAGING)';
const outPath = process.argv[4] || path.resolve('apps/qr/printbridge-qr-poster.html');

const badgeColor = mode === 'PRODUCTION' ? '#137333' : '#b06000';
const badgeBg = mode === 'PRODUCTION' ? '#e6f4ea' : '#fef7e0';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>PrintBridge by DTC — QR Access Poster</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; display: flex; justify-content: center; padding: 40px; background: #f8fafc; }
    .poster { background: #fff; border: 2px solid #1a73e8; border-radius: 16px; padding: 32px; max-width: 460px; text-align: center; box-shadow: 0 4px 16px rgba(0,0,0,0.08); }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-weight: 700; font-size: 0.85rem; color: ${badgeColor}; background: ${badgeBg}; margin-bottom: 16px; }
    h1 { font-size: 1.5rem; margin-bottom: 8px; color: #0f172a; }
    p { font-size: 0.92rem; color: #475569; margin-bottom: 16px; }
    .url-box { background: #f1f5f9; padding: 10px 14px; border-radius: 8px; font-family: monospace; font-size: 0.85rem; word-break: break-all; margin: 16px 0; }
    .steps { text-align: left; font-size: 0.85rem; color: #334155; padding-left: 20px; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="poster">
    <div class="badge">${mode}</div>
    <h1>PrintBridge by DTC</h1>
    <p>Scan or open the URL below on any phone, tablet, or laptop to print to the office printer.</p>
    <div class="url-box">${targetUrl}</div>
    <ol class="steps">
      <li>Open the link above in Chrome, Edge, or Safari.</li>
      <li>Tap <strong>Install App / Add to Home Screen</strong> for one-tap access.</li>
      <li>Select your PDF or image, review the preview, and tap <strong>Print</strong>.</li>
    </ol>
  </div>
</body>
</html>
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Generated ${mode} QR distribution poster at ${outPath} for ${targetUrl}`);

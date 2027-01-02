// Mandatory integration tests for PrintBridge Connect device enrollment,
// revocation, authorization boundaries, and atomic server-side idempotency.
// Runs ONLY against an isolated local Wrangler dev Worker (never live/remote).

const BASE_URL = (process.env.PRINTBRIDGE_TEST_WORKER_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.PRINTBRIDGE_TEST_ADMIN_PASSWORD || 'ci-local-admin-pw';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function jsonReq(path, { method = 'GET', headers = {}, body } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leave null */ }
  return { status: res.status, text, json };
}

function buildValidPdfBase64(label) {
  const stream = `0.5 w 36 36 523 770 re S BT /F1 18 Tf 72 740 Td (${label}) Tj ET\n`;
  const len = Buffer.byteLength(stream, 'ascii');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${len} >>\nstream\n${stream}endstream\nendobj\n`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objects) {
    offsets.push(Buffer.byteLength(out, 'ascii'));
    out += o;
  }
  const xrefOffset = Buffer.byteLength(out, 'ascii');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, 'ascii').toString('base64');
}

async function main() {
  let passed = 0;
  const pass = (name) => { passed++; console.log(`[PASS] ${name}`); };

  // 1. Unauthorized pairing code creation must be rejected (401)
  const unauthPair = await jsonReq('/api/admin/devices/pairing-code', {
    method: 'POST',
    body: { printerId: 'mock-printer-test' },
  });
  assert(unauthPair.status === 401, `Expected 401 for unauth pairing-code, got ${unauthPair.status}`);
  pass('Unauthorized pairing code creation rejected (401)');

  // 2. Admin login
  const login = await jsonReq('/api/admin/login', {
    method: 'POST',
    body: { username: 'admin123', password: ADMIN_PASSWORD },
  });
  assert(login.status === 200 && login.json?.token, `Admin login failed: ${login.status} ${login.text}`);
  const adminHeaders = { Authorization: `Bearer ${login.json.token}` };
  pass('Admin login succeeded');

  // 3. Authorized admin creates pairing code
  const pairRes = await jsonReq('/api/admin/devices/pairing-code', {
    method: 'POST',
    headers: adminHeaders,
    body: { printerId: 'mock-printer-test', ttlSeconds: 300 },
  });
  assert(pairRes.status === 201 && pairRes.json?.pairingCode, `Pairing code creation failed: ${pairRes.status} ${pairRes.text}`);
  const { pairingCode } = pairRes.json;
  pass('Admin created single-use pairing code');

  // 4. Valid device enrollment
  const enroll1 = await jsonReq('/api/devices/enroll', {
    method: 'POST',
    body: { pairingCode, employeeName: 'Test Employee A' },
  });
  assert(enroll1.status === 201 && enroll1.json?.deviceToken && enroll1.json?.deviceId, `Enrollment failed: ${enroll1.status} ${enroll1.text}`);
  const { deviceId, deviceToken } = enroll1.json;
  const devHeaders = { 'X-Device-Token': deviceToken };
  pass('Valid device enrollment returned submission-only deviceToken');

  // 5. Reused pairing code rejected (409)
  const reuse = await jsonReq('/api/devices/enroll', {
    method: 'POST',
    body: { pairingCode, employeeName: 'Replay Attempt' },
  });
  assert(reuse.status === 409, `Expected 409 for reused pairing code, got ${reuse.status}`);
  pass('Reused pairing code rejected (409)');

  // 6. Device listing excludes sensitive tokens / hashes
  const list = await jsonReq('/api/admin/devices', { headers: adminHeaders });
  assert(list.status === 200 && Array.isArray(list.json?.devices), `Device list failed: ${list.status}`);
  const found = list.json.devices.find((d) => d.id === deviceId);
  assert(found && !('token_hash' in found) && !('deviceToken' in found), 'Device list leaked sensitive token field');
  pass('Device listing excludes sensitive token_hash/deviceToken');

  // 7. Device token cannot access admin endpoints
  const devAdmin = await jsonReq('/api/admin/devices', { headers: devHeaders });
  assert(devAdmin.status === 401 || devAdmin.status === 403, `Expected 401/403 for device calling admin API, got ${devAdmin.status}`);
  pass('Device token rejected on admin endpoint');

  // 8. Wrong printer rejected (403)
  const pdf1 = buildValidPdfBase64('Device Auth Test Doc 1');
  const wrongPrinter = await jsonReq('/api/jobs', {
    method: 'POST',
    headers: devHeaders,
    body: {
      fileBase64: pdf1,
      filename: 'wrong-printer.pdf',
      printerId: 'unauthorized-printer-xyz',
      settings: { copies: 1, pageRange: 'all', duplex: 'simplex', orientation: 'portrait', paperSize: 'a4', colorMode: 'grayscale' },
    },
  });
  assert(wrongPrinter.status === 403, `Expected 403 for wrong printer, got ${wrongPrinter.status}`);
  pass('Wrong printer rejected for enrolled device (403)');

  // 9. Valid device submission with idempotencyKey
  const idemKey = `idem_${Date.now()}_alpha`;
  const baseBody = {
    fileBase64: pdf1,
    filename: 'device-job.pdf',
    printerId: 'mock-printer-test',
    settings: { copies: 1, pageRange: 'all', duplex: 'simplex', orientation: 'portrait', paperSize: 'a4', colorMode: 'grayscale' },
    idempotencyKey: idemKey,
  };
  const sub1 = await jsonReq('/api/jobs', { method: 'POST', headers: devHeaders, body: baseBody });
  assert(sub1.status === 201 && sub1.json?.job?.id, `Device submission failed: ${sub1.status} ${sub1.text}`);
  const firstJobId = sub1.json.job.id;
  pass(`Valid device submission created job ${firstJobId}`);

  // 10. Identical retry returns same job ID (200 idempotentReplay: true)
  const subRetry = await jsonReq('/api/jobs', { method: 'POST', headers: devHeaders, body: baseBody });
  assert(subRetry.status === 200 && subRetry.json?.idempotentReplay === true && subRetry.json?.job?.id === firstJobId,
    `Idempotent retry failed: ${subRetry.status} ${subRetry.text}`);
  pass('Identical sequential retry returned original receipt (200 idempotentReplay)');

  // 11. Same key with different copies returns 409 Conflict
  const diffCopies = await jsonReq('/api/jobs', {
    method: 'POST',
    headers: devHeaders,
    body: { ...baseBody, settings: { ...baseBody.settings, copies: 2 } },
  });
  assert(diffCopies.status === 409, `Expected 409 for different copies with same key, got ${diffCopies.status}`);
  pass('Same idempotencyKey with different copies rejected (409)');

  // 12. Same key with different PDF returns 409 Conflict
  const pdf2 = buildValidPdfBase64('Device Auth Test Doc 2 - Different');
  const diffPdf = await jsonReq('/api/jobs', {
    method: 'POST',
    headers: devHeaders,
    body: { ...baseBody, fileBase64: pdf2 },
  });
  assert(diffPdf.status === 409, `Expected 409 for different PDF with same key, got ${diffPdf.status}`);
  pass('Same idempotencyKey with different PDF rejected (409)');

  // 13. Simultaneous identical submissions create exactly 1 job (201 + 409/200)
  const concKey = `idem_${Date.now()}_conc`;
  const concBody = { ...baseBody, idempotencyKey: concKey };
  const [c1, c2] = await Promise.all([
    jsonReq('/api/jobs', { method: 'POST', headers: devHeaders, body: concBody }),
    jsonReq('/api/jobs', { method: 'POST', headers: devHeaders, body: concBody }),
  ]);
  const createdCount = [c1, c2].filter((r) => r.status === 201).length;
  assert(createdCount === 1, `Expected exactly 1 created job in concurrent test, got statuses ${c1.status}, ${c2.status}`);
  pass(`Simultaneous identical submissions created exactly 1 job (${c1.status}, ${c2.status})`);

  // 14. Revoke device, verify revoked token returns 401 (no silent guest fallback)
  const rev = await jsonReq(`/api/admin/devices/${deviceId}/revoke`, {
    method: 'POST',
    headers: adminHeaders,
  });
  assert(rev.status === 200 && rev.json?.success === true, `Revoke failed: ${rev.status} ${rev.text}`);
  const afterRev = await jsonReq('/api/jobs', {
    method: 'POST',
    headers: devHeaders,
    body: { ...baseBody, idempotencyKey: `idem_${Date.now()}_rev` },
  });
  assert(afterRev.status === 401, `Expected 401 for revoked device, got ${afterRev.status}`);
  pass('Revoked device rejected (401, no silent guest fallback)');

  // 15. Invalid device token returns 401 (no silent guest fallback)
  const invalidDev = await jsonReq('/api/jobs', {
    method: 'POST',
    headers: { 'X-Device-Token': 'pbd_invalid_fake_token' },
    body: { ...baseBody, guestName: 'Should Not Fall Back', idempotencyKey: `idem_${Date.now()}_inv` },
  });
  assert(invalidDev.status === 401, `Expected 401 for invalid device token, got ${invalidDev.status}`);
  pass('Invalid device token rejected (401, no silent guest fallback)');

  // 16. Browser name-first guest printing preserved
  const guest = await jsonReq('/api/jobs', {
    method: 'POST',
    body: {
      fileBase64: pdf1,
      filename: 'guest-doc.pdf',
      printerId: 'mock-printer-test',
      guestName: 'Walk-in Guest',
      settings: { copies: 1, pageRange: 'all', duplex: 'simplex', orientation: 'portrait', paperSize: 'a4', colorMode: 'grayscale' },
    },
  });
  assert(guest.status === 201 && guest.json?.job?.id, `Guest submission failed: ${guest.status} ${guest.text}`);
  pass('Name-first browser guest printing preserved (201)');

  console.log(`\nALL_DELIVERABLE_A_TESTS_PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

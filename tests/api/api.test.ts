import test from 'node:test';
import assert from 'node:assert/strict';
import { PrintBridgeApi, default as workerHandler } from '../../apps/api/dist/index.js';
import { PrintSettings } from '../../packages/shared/dist/index.js';

const defaultSettings: PrintSettings = {
  copies: 1,
  orientation: 'portrait',
  paperSize: 'a4',
  pageRangeType: 'all',
  duplex: 'simplex',
  colorMode: 'grayscale',
  scaling: 'fit',
  collate: true
};

const TEST_AGENT_KEY = 'test-agent-key-secret-999';
const TEST_EMPLOYEE_SECRET = 'employee-bearer-token-123';
const TEST_ADMIN_PASSWORD = 'super-secret-admin-pw';

test('PrintBridgeApi lists office printers including HP LaserJet M1136', () => {
  const api = new PrintBridgeApi({ apiKey: TEST_AGENT_KEY, employeeSecret: TEST_EMPLOYEE_SECRET });
  const printers = api.getPrinters();
  assert.equal(printers.length >= 2, true);
  const hp = printers.find(p => p.id === 'hp-laserjet-m1136');
  assert.ok(hp);
  assert.equal(hp?.supportsColor, false);
});

test('Cloudflare Access RS256 JWT verification: verifies against trusted JWKS and fails closed on invalid/forged tokens', async () => {
  const TEAM_DOMAIN = 'https://testteam.cloudflareaccess.com';
  const AUD = 'aud-test-123';
  const EXPECTED_CERTS_URL = `${TEAM_DOMAIN}/cdn-cgi/access/certs`;

  const toBase64Url = (input: string | Uint8Array): string => {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  };

  const signJwt = async (header: any, payload: any, privateKey: CryptoKey): Promise<string> => {
    const headerB64 = toBase64Url(JSON.stringify(header));
    const payloadB64 = toBase64Url(JSON.stringify(payload));
    const signInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const rawSig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signInput));
    return `${headerB64}.${payloadB64}.${toBase64Url(rawSig)}`;
  };

  // Generate a trusted RSA keypair (simulates Cloudflare Access signing key)
  const trustedKeypair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    true,
    ['sign', 'verify']
  );
  const trustedPublicJwk: any = await crypto.subtle.exportKey('jwk', trustedKeypair.publicKey);
  trustedPublicJwk.kid = 'key-test-1';

  // Generate an attacker RSA keypair for forged _testJwk regression testing
  const attackerKeypair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    true,
    ['sign', 'verify']
  );
  const attackerPublicJwk: any = await crypto.subtle.exportKey('jwk', attackerKeypair.publicKey);
  attackerPublicJwk.kid = 'key-test-1';

  const originalFetch = globalThis.fetch;
  let mockJwksResponse: () => Promise<Response> = async () =>
    new Response(JSON.stringify({ keys: [trustedPublicJwk] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  let fetchedUrls: string[] = [];

  globalThis.fetch = (async (input: any) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    fetchedUrls.push(url);
    if (url !== EXPECTED_CERTS_URL) {
      throw new Error(`Unexpected JWKS fetch URL: ${url}`);
    }
    return mockJwksResponse();
  }) as typeof fetch;

  try {
    const api = new PrintBridgeApi({
      apiKey: TEST_AGENT_KEY,
      adminPassword: TEST_ADMIN_PASSWORD,
      cfAccessAud: AUD,
      cfAccessTeamDomain: TEAM_DOMAIN
    });

    const nowSec = Math.floor(Date.now() / 1000);
    const validHeader = { alg: 'RS256', typ: 'JWT', kid: 'key-test-1' };
    const validPayload = {
      email: 'sarah@office.local',
      aud: [AUD],
      iss: TEAM_DOMAIN,
      exp: nowSec + 3600,
      nbf: nowSec - 60
    };

    // 1. Valid RS256 JWT verified via mocked trusted JWKS endpoint
    const validJwt = await signJwt(validHeader, validPayload, trustedKeypair.privateKey);
    const validHeaders = new Headers({ 'Cf-Access-Jwt-Assertion': validJwt });
    const auth = await api.authenticateEmployee(validHeaders);
    assert.equal(auth.userId, 'sarah@office.local');
    assert.equal(auth.userEmail, 'sarah@office.local');
    assert.equal(fetchedUrls.includes(EXPECTED_CERTS_URL), true);

    // 2. Regression: Attacker-supplied _testJwk in payload signed with attacker key MUST be rejected
    const forgedJwkPayload = { ...validPayload, _testJwk: attackerPublicJwk };
    const forgedJwkJwt = await signJwt(validHeader, forgedJwkPayload, attackerKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': forgedJwkJwt })),
      /Invalid Cloudflare Access JWT signature/
    );

    // 3. Reject when CF_ACCESS_TEAM_DOMAIN is missing
    const apiMissingDomain = new PrintBridgeApi({
      apiKey: TEST_AGENT_KEY,
      adminPassword: TEST_ADMIN_PASSWORD,
      cfAccessAud: AUD
    });
    await assert.rejects(
      async () => await apiMissingDomain.authenticateEmployee(validHeaders),
      /CF_ACCESS_TEAM_DOMAIN is not configured/
    );

    // 4. Reject when CF_ACCESS_AUD is missing
    const apiMissingAud = new PrintBridgeApi({
      apiKey: TEST_AGENT_KEY,
      adminPassword: TEST_ADMIN_PASSWORD,
      cfAccessTeamDomain: TEAM_DOMAIN
    });
    await assert.rejects(
      async () => await apiMissingAud.authenticateEmployee(validHeaders),
      /CF_ACCESS_AUD is not configured/
    );

    // 5. Reject unsupported algorithm (e.g. HS256)
    const hsJwt = `${toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'key-test-1' }))}.${toBase64Url(JSON.stringify(validPayload))}.fake`;
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': hsJwt })),
      /Unsupported Cloudflare Access JWT algorithm/
    );

    // 6. Reject missing kid
    const noKidJwt = await signJwt({ alg: 'RS256', typ: 'JWT' }, validPayload, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': noKidJwt })),
      /missing valid kid/
    );

    // 7. Reject forged signature
    const parts = validJwt.split('.');
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': `${parts[0]}.${parts[1]}.forgedSignature` })),
      /Invalid Cloudflare Access JWT signature/
    );

    // 8. Reject expired token (exp)
    const expJwt = await signJwt(validHeader, { ...validPayload, exp: nowSec - 10 }, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': expJwt })),
      /assertion expired/
    );

    // 9. Reject not-yet-valid token (nbf)
    const nbfJwt = await signJwt(validHeader, { ...validPayload, nbf: nowSec + 300 }, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': nbfJwt })),
      /not yet valid/
    );

    // 10. Reject issuer mismatch
    const wrongIssJwt = await signJwt(validHeader, { ...validPayload, iss: 'https://evil.cloudflareaccess.com' }, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': wrongIssJwt })),
      /issuer mismatch/
    );

    // 11. Reject audience mismatch
    const wrongAudJwt = await signJwt(validHeader, { ...validPayload, aud: ['wrong-aud'] }, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': wrongAudJwt })),
      /audience mismatch/
    );

    // 12. Fail closed when JWKS does not contain token kid
    const unknownKidJwt = await signJwt({ alg: 'RS256', typ: 'JWT', kid: 'unknown-kid' }, validPayload, trustedKeypair.privateKey);
    await assert.rejects(
      async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': unknownKidJwt })),
      /public verification key not found/
    );

    // 13. Fail closed when JWKS endpoint returns error
    mockJwksResponse = async () => new Response('Service Unavailable', { status: 503 });
    await assert.rejects(
      async () => await api.authenticateEmployee(validHeaders),
      /Failed to fetch Cloudflare Access public certificates/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Admin Credential Isolation: Employee credentials cannot authenticate as administrator', async () => {
  const api = new PrintBridgeApi({
    apiKey: TEST_AGENT_KEY,
    employeeSecret: TEST_EMPLOYEE_SECRET,
    adminPassword: TEST_ADMIN_PASSWORD
  });

  // Attempting to log into admin with employee secret fails
  const empLoginAttempt = await api.adminLogin('admin123', TEST_EMPLOYEE_SECRET);
  assert.equal(empLoginAttempt.success, false);
  assert.match(empLoginAttempt.error || '', /Invalid admin password/);

  // Correct admin password succeeds
  const adminLoginSuccess = await api.adminLogin('admin123', TEST_ADMIN_PASSWORD);
  assert.equal(adminLoginSuccess.success, true);
  assert.ok(adminLoginSuccess.token);
});

test('Public Guest Workflow: Submit with name -> Unguessable Receipt -> Status Inquiry', async () => {
  const api = new PrintBridgeApi({
    apiKey: TEST_AGENT_KEY,
    adminPassword: TEST_ADMIN_PASSWORD
  });

  const guestJobRes = await api.createJob({
    tenantId: 'dtc-office',
    userId: 'guest_user',
    userEmail: 'guest@office.local',
    guestName: 'Visiting Client John',
    printerId: 'hp-laserjet-m1136',
    filename: 'contract.pdf',
    fileBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
    settings: defaultSettings
  });

  assert.equal(guestJobRes.success, true);
  assert.ok(guestJobRes.job);
  assert.ok(guestJobRes.receiptToken);
  assert.equal(guestJobRes.job.employeeName, 'Visiting Client John');
  const jobId = guestJobRes.job.id;
  const receiptToken = guestJobRes.receiptToken!;

  // Agent claims the job -> updates lease_token without altering receipt token
  const claimRes = await api.claimJob({
    agentId: 'gw-win10',
    agentVersion: '1.0.0',
    supportedPrinters: ['hp-laserjet-m1136']
  }, TEST_AGENT_KEY);
  assert.ok(claimRes.job);
  assert.equal(claimRes.job.id, jobId);

  // Guest can STILL check status with valid unguessable receipt token after agent claim
  const validStatus = await api.getJob(jobId, 'dtc-office', receiptToken);
  assert.ok(validStatus);
  assert.equal(validStatus.id, jobId);
  assert.equal(validStatus.status, 'claimed');

  // Guest checks status with WRONG receipt token -> Denied (prevents cross-guest snooping)
  const invalidStatus = await api.getJob(jobId, 'dtc-office', 'wrong-receipt-token');
  assert.equal(invalidStatus, undefined);
});

test('Strict Fail-Closed Queue Settings: Malformed values or D1 errors default queue to paused', async () => {
  const d1Settings = new Map<string, string>();

  const createStatement = (query: string, boundArgs: any[] = []) => ({
    bind(...args: any[]) { return createStatement(query, args); },
    async first() {
      if (query.includes('queue_paused')) {
        const val = d1Settings.get('queue_paused');
        return val !== undefined ? { value: val } : null;
      }
      if (query.includes('max_copies_limit')) {
        const val = d1Settings.get('max_copies_limit');
        return val !== undefined ? { value: val } : null;
      }
      return null;
    },
    async run() { return { meta: { changes: 1 } }; }
  });

  const mockD1 = { prepare(q: string) { return createStatement(q); } };
  const mockR2 = { async put() {}, async get() {}, async delete() {} };

  const api = new PrintBridgeApi({
    apiKey: TEST_AGENT_KEY,
    adminPassword: TEST_ADMIN_PASSWORD,
    db: mockD1,
    r2: mockR2,
    isProduction: true
  });

  // 1. Missing settings -> defaults to paused
  const s1 = await api.getQueueSettings();
  assert.equal(s1.queuePaused, true);

  // 2. Malformed settings (e.g. "invalid", "0", "paused") -> strictly defaults to paused
  d1Settings.set('queue_paused', 'invalid');
  const s2 = await api.getQueueSettings();
  assert.equal(s2.queuePaused, true);

  d1Settings.set('queue_paused', 'TRUE'); // not exact "false"
  const s3 = await api.getQueueSettings();
  assert.equal(s3.queuePaused, true);

  // 3. Only exact "false" unpauses
  d1Settings.set('queue_paused', 'false');
  const s4 = await api.getQueueSettings();
  assert.equal(s4.queuePaused, false);

  // 4. Malformed or excessive max_copies_limit defaults or bounds to 50
  d1Settings.set('max_copies_limit', '9999');
  const s5 = await api.getQueueSettings();
  assert.equal(s5.maxCopiesLimit, 50);

  d1Settings.set('max_copies_limit', '-5');
  const s6 = await api.getQueueSettings();
  assert.equal(s6.maxCopiesLimit, 50);
});

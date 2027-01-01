"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const index_js_1 = __importStar(require("../../apps/api/dist/index.js"));
const defaultSettings = {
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
(0, node_test_1.default)('PrintBridgeApi lists office printers including HP LaserJet M1136', () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, employeeSecret: TEST_EMPLOYEE_SECRET });
    const printers = api.getPrinters();
    strict_1.default.equal(printers.length >= 2, true);
    const hp = printers.find(p => p.id === 'hp-laserjet-m1136');
    strict_1.default.ok(hp);
    strict_1.default.equal(hp?.supportsColor, false);
});
(0, node_test_1.default)('Cloudflare Access RS256 JWT verification: verifies against trusted JWKS and fails closed on invalid/forged tokens', async () => {
    const TEAM_DOMAIN = 'https://testteam.cloudflareaccess.com';
    const AUD = 'aud-test-123';
    const EXPECTED_CERTS_URL = `${TEAM_DOMAIN}/cdn-cgi/access/certs`;
    const toBase64Url = (input) => {
        const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
        return btoa(String.fromCharCode(...bytes))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    };
    const signJwt = async (header, payload, privateKey) => {
        const headerB64 = toBase64Url(JSON.stringify(header));
        const payloadB64 = toBase64Url(JSON.stringify(payload));
        const signInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
        const rawSig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signInput));
        return `${headerB64}.${payloadB64}.${toBase64Url(rawSig)}`;
    };
    // Generate a trusted RSA keypair (simulates Cloudflare Access signing key)
    const trustedKeypair = await crypto.subtle.generateKey({
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
    }, true, ['sign', 'verify']);
    const trustedPublicJwk = await crypto.subtle.exportKey('jwk', trustedKeypair.publicKey);
    trustedPublicJwk.kid = 'key-test-1';
    // Generate an attacker RSA keypair for forged _testJwk regression testing
    const attackerKeypair = await crypto.subtle.generateKey({
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256'
    }, true, ['sign', 'verify']);
    const attackerPublicJwk = await crypto.subtle.exportKey('jwk', attackerKeypair.publicKey);
    attackerPublicJwk.kid = 'key-test-1';
    const originalFetch = globalThis.fetch;
    let mockJwksResponse = async () => new Response(JSON.stringify({ keys: [trustedPublicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
    });
    let fetchedUrls = [];
    globalThis.fetch = (async (input) => {
        const url = typeof input === 'string' ? input : input?.url || String(input);
        fetchedUrls.push(url);
        if (url !== EXPECTED_CERTS_URL) {
            throw new Error(`Unexpected JWKS fetch URL: ${url}`);
        }
        return mockJwksResponse();
    });
    try {
        const api = new index_js_1.PrintBridgeApi({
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
        strict_1.default.equal(auth.userId, 'sarah@office.local');
        strict_1.default.equal(auth.userEmail, 'sarah@office.local');
        strict_1.default.equal(fetchedUrls.includes(EXPECTED_CERTS_URL), true);
        // 2. Regression: Attacker-supplied _testJwk in payload signed with attacker key MUST be rejected
        const forgedJwkPayload = { ...validPayload, _testJwk: attackerPublicJwk };
        const forgedJwkJwt = await signJwt(validHeader, forgedJwkPayload, attackerKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': forgedJwkJwt })), /Invalid Cloudflare Access JWT signature/);
        // 3. Reject when CF_ACCESS_TEAM_DOMAIN is missing
        const apiMissingDomain = new index_js_1.PrintBridgeApi({
            apiKey: TEST_AGENT_KEY,
            adminPassword: TEST_ADMIN_PASSWORD,
            cfAccessAud: AUD
        });
        await strict_1.default.rejects(async () => await apiMissingDomain.authenticateEmployee(validHeaders), /CF_ACCESS_TEAM_DOMAIN is not configured/);
        // 4. Reject when CF_ACCESS_AUD is missing
        const apiMissingAud = new index_js_1.PrintBridgeApi({
            apiKey: TEST_AGENT_KEY,
            adminPassword: TEST_ADMIN_PASSWORD,
            cfAccessTeamDomain: TEAM_DOMAIN
        });
        await strict_1.default.rejects(async () => await apiMissingAud.authenticateEmployee(validHeaders), /CF_ACCESS_AUD is not configured/);
        // 5. Reject unsupported algorithm (e.g. HS256)
        const hsJwt = `${toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'key-test-1' }))}.${toBase64Url(JSON.stringify(validPayload))}.fake`;
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': hsJwt })), /Unsupported Cloudflare Access JWT algorithm/);
        // 6. Reject missing kid
        const noKidJwt = await signJwt({ alg: 'RS256', typ: 'JWT' }, validPayload, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': noKidJwt })), /missing valid kid/);
        // 7. Reject forged signature
        const parts = validJwt.split('.');
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': `${parts[0]}.${parts[1]}.forgedSignature` })), /Invalid Cloudflare Access JWT signature/);
        // 8. Reject expired token (exp)
        const expJwt = await signJwt(validHeader, { ...validPayload, exp: nowSec - 10 }, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': expJwt })), /assertion expired/);
        // 9. Reject not-yet-valid token (nbf)
        const nbfJwt = await signJwt(validHeader, { ...validPayload, nbf: nowSec + 300 }, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': nbfJwt })), /not yet valid/);
        // 10. Reject issuer mismatch
        const wrongIssJwt = await signJwt(validHeader, { ...validPayload, iss: 'https://evil.cloudflareaccess.com' }, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': wrongIssJwt })), /issuer mismatch/);
        // 11. Reject audience mismatch
        const wrongAudJwt = await signJwt(validHeader, { ...validPayload, aud: ['wrong-aud'] }, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': wrongAudJwt })), /audience mismatch/);
        // 12. Fail closed when JWKS does not contain token kid
        const unknownKidJwt = await signJwt({ alg: 'RS256', typ: 'JWT', kid: 'unknown-kid' }, validPayload, trustedKeypair.privateKey);
        await strict_1.default.rejects(async () => await api.authenticateEmployee(new Headers({ 'Cf-Access-Jwt-Assertion': unknownKidJwt })), /public verification key not found/);
        // 13. Fail closed when JWKS endpoint returns error
        mockJwksResponse = async () => new Response('Service Unavailable', { status: 503 });
        await strict_1.default.rejects(async () => await api.authenticateEmployee(validHeaders), /Failed to fetch Cloudflare Access public certificates/);
    }
    finally {
        globalThis.fetch = originalFetch;
    }
});
(0, node_test_1.default)('Admin Credential Isolation: Employee credentials cannot authenticate as administrator', async () => {
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        employeeSecret: TEST_EMPLOYEE_SECRET,
        adminPassword: TEST_ADMIN_PASSWORD
    });
    // Attempting to log into admin with employee secret fails
    const empLoginAttempt = await api.adminLogin('admin123', TEST_EMPLOYEE_SECRET);
    strict_1.default.equal(empLoginAttempt.success, false);
    strict_1.default.match(empLoginAttempt.error || '', /Invalid admin password/);
    // Correct admin password succeeds
    const adminLoginSuccess = await api.adminLogin('admin123', TEST_ADMIN_PASSWORD);
    strict_1.default.equal(adminLoginSuccess.success, true);
    strict_1.default.ok(adminLoginSuccess.token);
});
(0, node_test_1.default)('Public Guest Workflow: Submit with name -> Unguessable Receipt -> Status Inquiry', async () => {
    const api = new index_js_1.PrintBridgeApi({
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
    strict_1.default.equal(guestJobRes.success, true);
    strict_1.default.ok(guestJobRes.job);
    strict_1.default.ok(guestJobRes.receiptToken);
    strict_1.default.equal(guestJobRes.job.employeeName, 'Visiting Client John');
    const jobId = guestJobRes.job.id;
    const receiptToken = guestJobRes.receiptToken;
    // Agent claims the job -> updates lease_token without altering receipt token
    const claimRes = await api.claimJob({
        agentId: 'gw-win10',
        agentVersion: '1.0.0',
        supportedPrinters: ['hp-laserjet-m1136']
    }, TEST_AGENT_KEY);
    strict_1.default.ok(claimRes.job);
    strict_1.default.equal(claimRes.job.id, jobId);
    // Guest can STILL check status with valid unguessable receipt token after agent claim
    const validStatus = await api.getJob(jobId, 'dtc-office', receiptToken);
    strict_1.default.ok(validStatus);
    strict_1.default.equal(validStatus.id, jobId);
    strict_1.default.equal(validStatus.status, 'claimed');
    // Guest checks status with WRONG receipt token -> Denied (prevents cross-guest snooping)
    const invalidStatus = await api.getJob(jobId, 'dtc-office', 'wrong-receipt-token');
    strict_1.default.equal(invalidStatus, undefined);
});
(0, node_test_1.default)('Strict Fail-Closed Queue Settings: Malformed values or D1 errors default queue to paused', async () => {
    const d1Settings = new Map();
    const createStatement = (query, boundArgs = []) => ({
        bind(...args) { return createStatement(query, args); },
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
    const mockD1 = { prepare(q) { return createStatement(q); } };
    const mockR2 = { async put() { }, async get() { }, async delete() { } };
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD,
        db: mockD1,
        r2: mockR2,
        isProduction: true
    });
    // 1. Missing settings -> defaults to paused
    const s1 = await api.getQueueSettings();
    strict_1.default.equal(s1.queuePaused, true);
    // 2. Malformed settings (e.g. "invalid", "0", "paused") -> strictly defaults to paused
    d1Settings.set('queue_paused', 'invalid');
    const s2 = await api.getQueueSettings();
    strict_1.default.equal(s2.queuePaused, true);
    d1Settings.set('queue_paused', 'TRUE'); // not exact "false"
    const s3 = await api.getQueueSettings();
    strict_1.default.equal(s3.queuePaused, true);
    // 3. Only exact "false" unpauses
    d1Settings.set('queue_paused', 'false');
    const s4 = await api.getQueueSettings();
    strict_1.default.equal(s4.queuePaused, false);
    // 4. Malformed or excessive max_copies_limit defaults or bounds to 50
    d1Settings.set('max_copies_limit', '9999');
    const s5 = await api.getQueueSettings();
    strict_1.default.equal(s5.maxCopiesLimit, 50);
    d1Settings.set('max_copies_limit', '-5');
    const s6 = await api.getQueueSettings();
    strict_1.default.equal(s6.maxCopiesLimit, 50);
});
(0, node_test_1.default)('Phase 2: exchangeSession never accepts ADMIN_PASSWORD when EMPLOYEE_AUTH_SECRET is unset', async () => {
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD
    });
    const res = await api.exchangeSession(TEST_ADMIN_PASSWORD);
    strict_1.default.equal(res.success, false);
    strict_1.default.match(res.error || '', /EMPLOYEE_AUTH_SECRET missing/);
});
(0, node_test_1.default)('Phase 2: createJob sanitizes path traversal filenames and rejects unsafe names', async () => {
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD
    });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const res = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: '../../evil"name.pdf',
        fileBytes: pdfBytes,
        settings: defaultSettings
    });
    strict_1.default.equal(res.success, true);
    strict_1.default.equal(res.job?.originalFileName, 'evilname.pdf');
    strict_1.default.ok(!res.job?.r2StorageKey.includes('..'));
    const badRes = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: '../..',
        fileBytes: pdfBytes,
        settings: defaultSettings
    });
    strict_1.default.equal(badRes.success, false);
    strict_1.default.match(badRes.error || '', /unsafe filename/i);
    const floatCopies = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'doc.pdf',
        fileBytes: pdfBytes,
        settings: { ...defaultSettings, copies: 1.5 }
    });
    strict_1.default.equal(floatCopies.success, false);
});
(0, node_test_1.default)('Phase 2: D1 insert failure rolls back uploaded R2 object to prevent orphans', async () => {
    const r2Objects = new Map();
    const deletedKeys = [];
    const mockR2 = {
        async put(key, val) { r2Objects.set(key, val); },
        async get(key) { return r2Objects.get(key) ?? null; },
        async delete(key) { deletedKeys.push(key); r2Objects.delete(key); }
    };
    const failingD1 = {
        prepare(query) {
            return {
                bind() { return this; },
                async first() {
                    if (query.includes('queue_paused'))
                        return { value: 'false' };
                    if (query.includes('max_copies_limit'))
                        return { value: '50' };
                    return null;
                },
                async run() {
                    if (query.includes('INSERT INTO print_jobs')) {
                        throw new Error('D1 write failed');
                    }
                    return { meta: { changes: 1 } };
                }
            };
        }
    };
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD,
        db: failingD1,
        r2: mockR2,
        isProduction: true
    });
    await strict_1.default.rejects(async () => api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'rollback.pdf',
        fileBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
        settings: defaultSettings
    }), /D1 write failed/);
    strict_1.default.equal(r2Objects.size, 0);
    strict_1.default.equal(deletedKeys.length, 1);
});
(0, node_test_1.default)('Phase 2: updateJobStatus rejects expired lease token', async () => {
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD
    });
    const created = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'lease.pdf',
        fileBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
        settings: defaultSettings
    });
    strict_1.default.equal(created.success, true);
    const claimed = await api.claimJob({
        agentId: 'gw-win10',
        agentVersion: '1.0.0',
        supportedPrinters: ['hp-laserjet-m1136'],
        leaseDurationSeconds: -10 // already expired
    }, TEST_AGENT_KEY);
    strict_1.default.ok(claimed.job && claimed.leaseToken);
    const updateRes = await api.updateJobStatus({
        jobId: claimed.job.id,
        agentId: 'gw-win10',
        leaseToken: claimed.leaseToken,
        status: 'completed'
    }, TEST_AGENT_KEY);
    strict_1.default.equal(updateRes.success, false);
    strict_1.default.equal(updateRes.statusCode, 403);
    strict_1.default.match(updateRes.error || '', /expired/i);
});
(0, node_test_1.default)('Phase 2: public HTTP endpoints reject invalid base64 and omit r2StorageKey', async () => {
    const env = {
        ENVIRONMENT: 'development',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD
    };
    // Invalid base64 returns 400 instead of 500
    const badB64Req = new Request('https://example.com/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            guestName: 'Guest',
            printerId: 'hp-laserjet-m1136',
            filename: 'bad.pdf',
            fileBase64: '!!!not-valid-base64!!!',
            settings: defaultSettings
        })
    });
    const badB64Res = await index_js_1.default.fetch(badB64Req, env);
    strict_1.default.equal(badB64Res.status, 400);
    // Valid upload omits r2StorageKey in response
    const pdfB64 = btoa('%PDF-1.4\n');
    const okReq = new Request('https://example.com/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            guestName: 'Guest',
            printerId: 'hp-laserjet-m1136',
            filename: 'clean.pdf',
            fileBase64: pdfB64,
            settings: defaultSettings
        })
    });
    const okRes = await index_js_1.default.fetch(okReq, env);
    strict_1.default.equal(okRes.status, 201);
    const okJson = await okRes.json();
    strict_1.default.equal(okJson.job.r2StorageKey, undefined);
    // Public status lookup also omits r2StorageKey
    const statusReq = new Request(`https://example.com/api/jobs/${okJson.job.id}?receiptToken=${okJson.receiptToken}`);
    const statusRes = await index_js_1.default.fetch(statusReq, env);
    strict_1.default.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    strict_1.default.equal(statusJson.r2StorageKey, undefined);
});
(0, node_test_1.default)('Phase 2.1: staging mode fails closed on missing bindings and exposes only mock printer', async () => {
    // Missing DB or R2 fails closed in staging
    strict_1.default.throws(() => new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, isStaging: true }), /DB" is required/);
    const mockD1 = {
        prepare(query) {
            return {
                bind() { return this; },
                async first() {
                    if (query.includes('queue_paused'))
                        return { value: 'false' };
                    if (query.includes('max_copies_limit'))
                        return { value: '5' };
                    return null;
                },
                async run() { return { meta: { changes: 1 } }; }
            };
        }
    };
    const mockR2 = { async put() { }, async get() { return null; }, async delete() { } };
    const stagingApi = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD,
        tenantId: 'dtc-staging',
        db: mockD1,
        r2: mockR2,
        isStaging: true
    });
    const printers = stagingApi.getPrinters();
    strict_1.default.equal(printers.length, 1);
    strict_1.default.equal(printers[0].id, 'mock-printer-test');
    strict_1.default.equal(stagingApi.getPrinter('hp-laserjet-m1136'), undefined);
    const rejectPhysical = await stagingApi.createJob({
        tenantId: 'dtc-staging',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Staging Tester',
        printerId: 'hp-laserjet-m1136',
        filename: 'test.pdf',
        fileBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
        settings: defaultSettings
    });
    strict_1.default.equal(rejectPhysical.success, false);
    strict_1.default.match(rejectPhysical.error || '', /not found/i);
});
(0, node_test_1.default)('Phase 3.1: advanced print settings validation (pagesPerSheet, scalePercent, margins, priority)', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const badNup = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'nup.pdf',
        fileBytes: pdfBytes,
        settings: { ...defaultSettings, pagesPerSheet: 3 }
    });
    strict_1.default.equal(badNup.success, false);
    strict_1.default.match(badNup.error || '', /pages per sheet/i);
    const badScale = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'scale.pdf',
        fileBytes: pdfBytes,
        settings: { ...defaultSettings, scalePercent: 500 }
    });
    strict_1.default.equal(badScale.success, false);
    strict_1.default.match(badScale.error || '', /scale percentage/i);
    const okAdv = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Guest',
        printerId: 'hp-laserjet-m1136',
        filename: 'ok.pdf',
        fileBytes: pdfBytes,
        settings: {
            ...defaultSettings,
            pagesPerSheet: 4,
            margins: 'minimum',
            scalePercent: 90,
            headersFooters: true,
            backgroundGraphics: false,
            priority: 'high'
        }
    });
    strict_1.default.equal(okAdv.success, true);
});
(0, node_test_1.default)('Phase 3.1: PBKDF2-SHA256 salted password hashing verifies correctly and rejects wrong password', async () => {
    const { hashPasswordPbkdf2, verifyPasswordPbkdf2 } = await Promise.resolve().then(() => __importStar(require('../../apps/api/dist/index.js')));
    const { hash, salt } = await hashPasswordPbkdf2('TempPass#2026');
    strict_1.default.ok(hash && salt && hash.length === 64 && salt.length === 32);
    strict_1.default.equal(await verifyPasswordPbkdf2('TempPass#2026', hash, salt), true);
    strict_1.default.equal(await verifyPasswordPbkdf2('WrongPass#2026', hash, salt), false);
});
(0, node_test_1.default)('Phase 3.1: retention cleanup enforces 48m terminal docs, 48h pending/history, and protects active jobs', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const active = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Active User',
        printerId: 'hp-laserjet-m1136',
        filename: 'active.pdf',
        fileBytes: pdfBytes,
        settings: defaultSettings
    });
    strict_1.default.ok(active.job);
    await api.claimJob({ agentId: 'gw-win10', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    // Backdate active job beyond 48h — MUST NOT be deleted while claimed/active
    active.job.createdAt = Date.now() - 60 * 3600 * 1000;
    const doneJob = await api.createJob({
        tenantId: 'dtc-office',
        userId: 'guest_user',
        userEmail: 'guest@office.local',
        guestName: 'Done User',
        printerId: 'hp-laserjet-m1136',
        filename: 'done.pdf',
        fileBytes: pdfBytes,
        settings: defaultSettings
    });
    strict_1.default.ok(doneJob.job);
    doneJob.job.status = 'completed';
    doneJob.job.completedAt = Date.now() - 50 * 60 * 1000; // 50 min ago (>48m)
    doneJob.job.createdAt = Date.now() - 2 * 3600 * 1000; // 2h ago (<48h history)
    const res = await api.cleanupExpired();
    strict_1.default.equal(res.deletedDocumentsCount, 1); // done.pdf deleted after 48m
    strict_1.default.equal(res.cleanedJobsCount, 0); // history retained until 48h; active untouched
    strict_1.default.ok(await api.getJob(active.job.id));
    strict_1.default.ok(await api.getJob(doneJob.job.id));
    strict_1.default.equal(api.getFileBytes(doneJob.job.r2StorageKey), undefined);
    strict_1.default.ok(api.getFileBytes(active.job.r2StorageKey));
});
(0, node_test_1.default)('Phase 3.1 Batch 2: staff provisioning, privilege escalation guard, login, and password change', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    // Admin cannot create super_admin
    const esc = await api.createStaffUser({
        staffId: 'boss01',
        displayName: 'Boss',
        email: 'boss@office.local',
        role: 'super_admin',
        tempPassword: 'TempPassword#1',
        actorRole: 'admin'
    });
    strict_1.default.equal(esc.success, false);
    strict_1.default.match(esc.error || '', /Super Admin/i);
    // Admin creates staff account with temporary password
    const created = await api.createStaffUser({
        staffId: 'emp001',
        displayName: 'Priya Shah',
        email: 'priya@office.local',
        role: 'staff',
        tempPassword: 'TempPassword#1',
        actorRole: 'admin'
    });
    strict_1.default.equal(created.success, true);
    strict_1.default.equal(created.user?.mustChangePassword, true);
    strict_1.default.equal(created.user.passwordHash, undefined);
    strict_1.default.equal(created.user.passwordSalt, undefined);
    // First login succeeds and flags mustChangePassword
    const login1 = await api.staffLogin('emp001', 'TempPassword#1');
    strict_1.default.equal(login1.success, true);
    strict_1.default.equal(login1.mustChangePassword, true);
    strict_1.default.ok(login1.token);
    // Change password clears mustChangePassword
    const changed = await api.changeStaffPassword('emp001', 'TempPassword#1', 'NewStrongPass#2');
    strict_1.default.equal(changed.success, true);
    const login2 = await api.staffLogin('emp001', 'NewStrongPass#2');
    strict_1.default.equal(login2.success, true);
    strict_1.default.equal(login2.mustChangePassword, false);
    const oldLogin = await api.staffLogin('emp001', 'TempPassword#1');
    strict_1.default.equal(oldLogin.success, false);
});
(0, node_test_1.default)('Phase 3.1 Batch 2: overnight queue respects scheduledAt, priority, and never re-claims spooling', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const future = await api.createJob({
        tenantId: 'dtc-office', userId: 'g1', userEmail: 'g1@office.local', guestName: 'Future',
        printerId: 'hp-laserjet-m1136', filename: 'future.pdf', fileBytes: pdfBytes,
        settings: { ...defaultSettings, scheduledAt: Date.now() + 3600 * 1000, priority: 'high' }
    });
    const normal = await api.createJob({
        tenantId: 'dtc-office', userId: 'g2', userEmail: 'g2@office.local', guestName: 'Normal',
        printerId: 'hp-laserjet-m1136', filename: 'normal.pdf', fileBytes: pdfBytes,
        settings: { ...defaultSettings, priority: 'normal' }
    });
    const high = await api.createJob({
        tenantId: 'dtc-office', userId: 'g3', userEmail: 'g3@office.local', guestName: 'High',
        printerId: 'hp-laserjet-m1136', filename: 'high.pdf', fileBytes: pdfBytes,
        settings: { ...defaultSettings, priority: 'high' }
    });
    // High priority ready job is claimed before normal; future scheduled job is skipped
    const c1 = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    strict_1.default.equal(c1.job?.id, high.job?.id);
    // Move high job to spooling with expired lease — MUST NOT be re-claimed
    c1.job.status = 'spooling';
    c1.job.leaseExpiresAt = Date.now() - 1000;
    const c2 = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    strict_1.default.equal(c2.job?.id, normal.job?.id);
    strict_1.default.notEqual(c2.job?.id, future.job?.id);
});
(0, node_test_1.default)('Phase 3.1 Batch 2: gateway heartbeat online/offline and CSV formula-injection escaping', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    await api.recordGatewayHeartbeat({
        agentId: 'pc4', hostname: 'PC4', osVersion: 'Windows 10 22H2',
        printers: [{ id: 'mock-printer-test', isOnline: true }]
    }, TEST_AGENT_KEY);
    const g1 = await api.getGatewayStatuses();
    strict_1.default.equal(g1[0].status, 'online');
    const csv = api.exportHistoryCsv([{
            id: 'job_1', tenantId: 'dtc-office', userId: 'u1', userEmail: 'u1@office.local',
            employeeName: '=CMD|calc', printerId: 'mock-printer-test', printerName: 'Mock',
            originalFileName: 'test.pdf', fileSizeBytes: 10, fileFormat: 'pdf', mimeType: 'application/pdf',
            r2StorageKey: 'uploads/x', settings: defaultSettings, status: 'completed',
            createdAt: Date.now(), updatedAt: Date.now()
        }]);
    strict_1.default.match(csv, /"'=CMD\|calc"/);
});
(0, node_test_1.default)('Phase 3.1 Batch 3: HTTP routes enforce auth on staff, heartbeat, history, and CSV export', async () => {
    const env = {
        ENVIRONMENT: 'development',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD
    };
    // Unauthenticated admin endpoints return 401
    for (const path of ['/api/admin/staff', '/api/admin/gateway-status', '/api/admin/history', '/api/admin/history/export']) {
        const res = await index_js_1.default.fetch(new Request(`https://example.com${path}`), env);
        strict_1.default.equal(res.status, 401, `Expected 401 for unauth ${path}`);
    }
    // Admin login
    const loginRes = await index_js_1.default.fetch(new Request('https://example.com/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin123', password: TEST_ADMIN_PASSWORD })
    }), env);
    strict_1.default.equal(loginRes.status, 200);
    const { token: adminToken } = await loginRes.json();
    // Create staff via HTTP
    const createRes = await index_js_1.default.fetch(new Request('https://example.com/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ staffId: 'http_emp1', displayName: 'HTTP Staff', email: 'h@office.local', role: 'staff', tempPassword: 'TempPassword#9' })
    }), env);
    strict_1.default.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    strict_1.default.equal(createdJson.user.passwordHash, undefined);
    // Staff login via HTTP
    const staffLoginRes = await index_js_1.default.fetch(new Request('https://example.com/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId: 'http_emp1', password: 'TempPassword#9' })
    }), env);
    strict_1.default.equal(staffLoginRes.status, 200);
    const staffLoginJson = await staffLoginRes.json();
    strict_1.default.equal(staffLoginJson.mustChangePassword, true);
    // Non-admin staff token blocked from /api/admin/staff with 403
    const forbiddenRes = await index_js_1.default.fetch(new Request('https://example.com/api/admin/staff', {
        headers: { Authorization: `Bearer ${staffLoginJson.token}` }
    }), env);
    strict_1.default.equal(forbiddenRes.status, 403);
    // Gateway heartbeat via HTTP
    const badHb = await index_js_1.default.fetch(new Request('https://example.com/api/agent/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Agent-Key': 'wrong' },
        body: JSON.stringify({ agentId: 'pc4', hostname: 'PC4', osVersion: 'Win10', printers: [] })
    }), env);
    strict_1.default.equal(badHb.status, 401);
    const okHb = await index_js_1.default.fetch(new Request('https://example.com/api/agent/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Agent-Key': TEST_AGENT_KEY },
        body: JSON.stringify({ agentId: 'pc4', hostname: 'PC4', osVersion: 'Win10', printers: [{ id: 'mock-printer-test', isOnline: true }] })
    }), env);
    strict_1.default.equal(okHb.status, 200);
    // Admin CSV export returns text/csv
    const csvRes = await index_js_1.default.fetch(new Request('https://example.com/api/admin/history/export', {
        headers: { Authorization: `Bearer ${adminToken}` }
    }), env);
    strict_1.default.equal(csvRes.status, 200);
    strict_1.default.match(csvRes.headers.get('Content-Type') || '', /text\/csv/);
});
(0, node_test_1.default)('Phase 4.3: restricted CORS honors ALLOWED_ORIGINS and fails closed in production', async () => {
    const env = {
        ENVIRONMENT: 'production',
        ALLOWED_ORIGINS: 'https://print.dtc.example',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
        DB: { prepare: () => ({ bind() { return this; }, async first() { return null; }, async all() { return { results: [] }; }, async run() { return { meta: { changes: 1 } }; } }) },
        STORAGE: { async put() { }, async get() { return null; }, async delete() { } }
    };
    const allowedRes = await index_js_1.default.fetch(new Request('https://print.dtc.example/api/printers', {
        headers: { Origin: 'https://print.dtc.example' }
    }), env);
    strict_1.default.equal(allowedRes.headers.get('Access-Control-Allow-Origin'), 'https://print.dtc.example');
    const evilRes = await index_js_1.default.fetch(new Request('https://print.dtc.example/api/printers', {
        headers: { Origin: 'https://evil.example' }
    }), env);
    strict_1.default.notEqual(evilRes.headers.get('Access-Control-Allow-Origin'), 'https://evil.example');
    strict_1.default.notEqual(evilRes.headers.get('Access-Control-Allow-Origin'), '*');
});
(0, node_test_1.default)('Phase 4.3: production disables guest printing by default unless explicitly enabled', async () => {
    const mockD1 = {
        prepare: () => ({
            bind() { return this; },
            async first() { return null; },
            async all() { return { results: [] }; },
            async run() { return { meta: { changes: 1 } }; }
        })
    };
    const mockR2 = { async put() { }, async get() { return null; }, async delete() { } };
    const prodEnv = {
        ENVIRONMENT: 'production',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
        DB: mockD1,
        STORAGE: mockR2
    };
    const guestRes = await index_js_1.default.fetch(new Request('https://example.com/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            guestName: 'Guest',
            printerId: 'hp-laserjet-m1136',
            filename: 'test.pdf',
            fileBase64: btoa('%PDF-1.4\n'),
            settings: defaultSettings
        })
    }), prodEnv);
    strict_1.default.equal(guestRes.status, 403);
    const body = await guestRes.json();
    strict_1.default.match(body.error || '', /Guest printing is disabled/i);
});
(0, node_test_1.default)('Phase 4.7 P1: updateJobStatus atomic transition rejects concurrent race (409) and allows idempotent replay', async () => {
    const now = Date.now();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('lease_abc'));
    const leaseHash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    const jobRow = {
        id: 'job_atomic_1',
        tenant_id: 'dtc-office',
        user_id: 'u1',
        user_email: 'u1@office.local',
        employee_name: 'Tester',
        printer_id: 'hp-laserjet-m1136',
        printer_name: 'HP LaserJet M1136',
        original_file_name: 'doc.pdf',
        file_size_bytes: 100,
        file_format: 'pdf',
        mime_type: 'application/pdf',
        r2_storage_key: 'uploads/doc.pdf',
        settings_json: JSON.stringify(defaultSettings),
        status: 'claimed',
        claimed_by_agent_id: 'pc4',
        lease_token: leaseHash,
        lease_expires_at: now + 60000,
        created_at: now,
        updated_at: now
    };
    let simulateConcurrentRace = false;
    const mockD1 = {
        prepare: (sql) => ({
            bind: (...args) => ({
                async first() {
                    if (sql.includes('FROM print_jobs WHERE id = ?'))
                        return { ...jobRow };
                    if (sql.includes('SELECT lease_token, lease_expires_at FROM print_jobs'))
                        return { lease_token: jobRow.lease_token, lease_expires_at: jobRow.lease_expires_at };
                    return null;
                },
                async all() { return { results: [] }; },
                async run() {
                    if (sql.startsWith('\n        UPDATE print_jobs') || sql.includes('UPDATE print_jobs')) {
                        if (simulateConcurrentRace)
                            return { meta: { changes: 0 } };
                        jobRow.status = args[0];
                        return { meta: { changes: 1 } };
                    }
                    return { meta: { changes: 1 } };
                }
            })
        })
    };
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, db: mockD1 });
    // 1. Valid claimed -> spooling succeeds
    const ok1 = await api.updateJobStatus({
        jobId: 'job_atomic_1', agentId: 'pc4', leaseToken: 'lease_abc', status: 'spooling'
    }, TEST_AGENT_KEY);
    strict_1.default.equal(ok1.success, true);
    strict_1.default.equal(jobRow.status, 'spooling');
    // 2. Idempotent replay (spooling -> spooling by same agent/lease) succeeds without error
    const replay = await api.updateJobStatus({
        jobId: 'job_atomic_1', agentId: 'pc4', leaseToken: 'lease_abc', status: 'spooling'
    }, TEST_AGENT_KEY);
    strict_1.default.equal(replay.success, true);
    // 3. Concurrent race (D1 UPDATE changes === 0) returns 409 conflict
    simulateConcurrentRace = true;
    const race = await api.updateJobStatus({
        jobId: 'job_atomic_1', agentId: 'pc4', leaseToken: 'lease_abc', status: 'completed'
    }, TEST_AGENT_KEY);
    strict_1.default.equal(race.success, false);
    strict_1.default.equal(race.statusCode, 409);
});
(0, node_test_1.default)('Phase 4.7 P5: full staff lifecycle (create -> temp login -> password change -> revoke sessions -> isolation)', async () => {
    const env = {
        ENVIRONMENT: 'development',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
        EMPLOYEE_AUTH_SECRET: TEST_EMPLOYEE_SECRET
    };
    const adminLogin = await index_js_1.default.fetch(new Request('https://example.com/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin123', password: TEST_ADMIN_PASSWORD })
    }), env);
    const { token: adminToken } = await adminLogin.json();
    // Create staff
    const createRes = await index_js_1.default.fetch(new Request('https://example.com/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ staffId: 'p5_emp', displayName: 'P5 Staff', email: 'p5@office.local', role: 'staff', tempPassword: 'TempPass#47' })
    }), env);
    strict_1.default.equal(createRes.status, 201);
    const { user: createdUser } = await createRes.json();
    // Temp login
    const login1 = await index_js_1.default.fetch(new Request('https://example.com/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId: 'p5_emp', password: 'TempPass#47' })
    }), env);
    strict_1.default.equal(login1.status, 200);
    const l1Json = await login1.json();
    strict_1.default.equal(l1Json.mustChangePassword, true);
    // Change password
    const chgRes = await index_js_1.default.fetch(new Request('https://example.com/api/staff/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${l1Json.token}` },
        body: JSON.stringify({ staffId: 'p5_emp', currentPassword: 'TempPass#47', newPassword: 'StrongPass#47' })
    }), env);
    strict_1.default.equal(chgRes.status, 200);
    // Login with new password
    const login2 = await index_js_1.default.fetch(new Request('https://example.com/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId: 'p5_emp', password: 'StrongPass#47' })
    }), env);
    strict_1.default.equal(login2.status, 200);
    const l2Json = await login2.json();
    strict_1.default.equal(l2Json.mustChangePassword, false);
    // Revoke sessions
    const revRes = await index_js_1.default.fetch(new Request(`https://example.com/api/admin/staff/${createdUser.id}/revoke-sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
    }), env);
    strict_1.default.equal(revRes.status, 200);
    // Old staff token is now rejected on protected staff endpoint
    const afterRevoke = await index_js_1.default.fetch(new Request('https://example.com/api/staff/me/history', {
        headers: { Authorization: `Bearer ${l2Json.token}` }
    }), env);
    strict_1.default.equal(afterRevoke.status, 401);
});
(0, node_test_1.default)('Phase 4.7 P5: cleanupExpired handles R2 delete failure safely without deleting active jobs', async () => {
    const now = Date.now();
    const r2Deleted = [];
    const mockR2 = {
        async put() { },
        async get() { return null; },
        async delete(key) {
            if (key === 'uploads/fail_key.pdf') {
                throw new Error('Simulated R2 transient 503');
            }
            r2Deleted.push(key);
        }
    };
    const rows = [
        { id: 'j_fail_r2', r2_storage_key: 'uploads/fail_key.pdf', status: 'completed', completed_at: now - 60 * 60 * 1000, created_at: now - 2 * 3600 * 1000 },
        { id: 'j_ok_r2', r2_storage_key: 'uploads/ok_key.pdf', status: 'completed', completed_at: now - 60 * 60 * 1000, created_at: now - 2 * 3600 * 1000 }
    ];
    const clearedKeysInD1 = [];
    const mockD1 = {
        prepare: (sql) => ({
            bind: (...args) => ({
                async first() { return null; },
                async all() {
                    if (sql.includes('document_deleted_at IS NULL')) {
                        return { results: rows };
                    }
                    return { results: [] };
                },
                async run() {
                    if (sql.includes('SET document_deleted_at = ?')) {
                        clearedKeysInD1.push(args[1]);
                    }
                    return { meta: { changes: 1 } };
                }
            })
        })
    };
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, db: mockD1, r2: mockR2 });
    const res = await api.cleanupExpired();
    // Should not throw; j_ok_r2 is deleted and cleared in D1, while j_fail_r2 keeps its DB reference for retry
    strict_1.default.ok(r2Deleted.includes('uploads/ok_key.pdf'));
    strict_1.default.ok(clearedKeysInD1.includes('j_ok_r2'));
    strict_1.default.ok(!clearedKeysInD1.includes('j_fail_r2'));
    strict_1.default.equal(res.deletedDocumentsCount >= 1, true);
});
(0, node_test_1.default)('Phase 4.7.1: replay validates lease/expiry, distinguishes authorized vs replayed, and supports durable reconciliation', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const created = await api.createJob({
        tenantId: 'dtc-office', userId: 'u1', userEmail: 'u1@office.local', guestName: 'Guest',
        printerId: 'hp-laserjet-m1136', filename: 'replay.pdf', fileBytes: pdfBytes, settings: defaultSettings
    });
    const claim = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    const jobId = claim.job.id;
    const lease = claim.leaseToken;
    // 1. First spooling transition is newly authorized
    const firstAck = await api.updateJobStatus({ jobId, agentId: 'pc4', leaseToken: lease, status: 'spooling' }, TEST_AGENT_KEY);
    strict_1.default.equal(firstAck.success, true);
    strict_1.default.equal(firstAck.authorized, true);
    strict_1.default.equal(firstAck.replayed, false);
    // 2. Replayed spooling with valid lease returns authorized:false, replayed:true
    const replayAck = await api.updateJobStatus({ jobId, agentId: 'pc4', leaseToken: lease, status: 'spooling' }, TEST_AGENT_KEY);
    strict_1.default.equal(replayAck.success, true);
    strict_1.default.equal(replayAck.authorized, false);
    strict_1.default.equal(replayAck.replayed, true);
    // 3. Replay with invalid lease fails with 403 (not 200)
    const badLeaseReplay = await api.updateJobStatus({ jobId, agentId: 'pc4', leaseToken: 'wrong-lease', status: 'spooling' }, TEST_AGENT_KEY);
    strict_1.default.equal(badLeaseReplay.success, false);
    strict_1.default.equal(badLeaseReplay.statusCode, 403);
    // 4. Replay with expired lease fails with 403 (not 200)
    claim.job.leaseExpiresAt = Date.now() - 5000;
    const expiredReplay = await api.updateJobStatus({ jobId, agentId: 'pc4', leaseToken: lease, status: 'spooling' }, TEST_AGENT_KEY);
    strict_1.default.equal(expiredReplay.success, false);
    strict_1.default.equal(expiredReplay.statusCode, 403);
    // 5. Durable gateway reconciliation recovers unresolved spooling -> completed even after lease expiry
    const rec = await api.reconcileJobOutcome({ jobId, agentId: 'pc4', leaseToken: lease, outcome: 'completed', statusMessage: 'Spooler accepted' }, TEST_AGENT_KEY);
    strict_1.default.equal(rec.success, true);
    strict_1.default.equal(rec.reconciled, true);
    strict_1.default.equal((await api.getJob(jobId))?.status, 'completed');
});
(0, node_test_1.default)('Phase 4.7.1: deterministic terminal retention (47m/49m, 47h/49h, late completion, no premature delete)', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const j1 = (await api.createJob({
        tenantId: 'dtc-office', userId: 'u1', userEmail: 'u1@office.local', guestName: 'T1',
        printerId: 'hp-laserjet-m1136', filename: 't1.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const c1 = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    await api.updateJobStatus({ jobId: j1.id, agentId: 'pc4', leaseToken: c1.leaseToken, status: 'completed' }, TEST_AGENT_KEY);
    // Document MUST NOT be deleted immediately upon completion
    strict_1.default.ok(api.getFileBytes(j1.r2StorageKey), 'Terminal document must be retained for 48 minutes');
    // At 47 minutes after completion: still retained
    const now = Date.now();
    j1.completedAt = now - 47 * 60 * 1000;
    j1.createdAt = now - 2 * 3600 * 1000;
    await api.cleanupExpired();
    strict_1.default.ok(api.getFileBytes(j1.r2StorageKey), '47m terminal document must still be retained');
    // At 49 minutes after completion: document deleted, history row kept
    const key1 = j1.r2StorageKey;
    j1.completedAt = now - 49 * 60 * 1000;
    await api.cleanupExpired();
    strict_1.default.equal(api.getFileBytes(key1), undefined, '49m terminal document must be deleted');
    strict_1.default.ok(await api.getJob(j1.id), 'History row must be kept until 48h');
    // Late completion: created 48h05m ago, completed 15m ago -> MUST keep both doc and row until 48m after completion
    const jLate = (await api.createJob({
        tenantId: 'dtc-office', userId: 'u2', userEmail: 'u2@office.local', guestName: 'Late',
        printerId: 'hp-laserjet-m1136', filename: 'late.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const cLate = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    await api.updateJobStatus({ jobId: jLate.id, agentId: 'pc4', leaseToken: cLate.leaseToken, status: 'completed' }, TEST_AGENT_KEY);
    jLate.createdAt = now - (48 * 3600 * 1000 + 5 * 60 * 1000);
    jLate.completedAt = now - 15 * 60 * 1000;
    await api.cleanupExpired();
    strict_1.default.ok(api.getFileBytes(jLate.r2StorageKey), 'Late-completing job document must be retained full 48m');
    strict_1.default.ok(await api.getJob(jLate.id), 'Late-completing job history must not be bypassed before 48m');
    // Pending job at 47h (kept) vs 49h (cleaned)
    const jPend = (await api.createJob({
        tenantId: 'dtc-office', userId: 'u3', userEmail: 'u3@office.local', guestName: 'Pend',
        printerId: 'hp-laserjet-m1136', filename: 'pend.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    jPend.createdAt = now - 47 * 3600 * 1000;
    await api.cleanupExpired();
    strict_1.default.ok(await api.getJob(jPend.id), '47h pending job must still be retained');
    jPend.createdAt = now - 49 * 3600 * 1000;
    await api.cleanupExpired();
    strict_1.default.equal(await api.getJob(jPend.id), undefined, '49h pending job must be cleaned');
});
(0, node_test_1.default)('Phase 4.7.1: safe cancellation cancels pending/claimed with 48m retention and blocks spooling cancellation', async () => {
    const api = new index_js_1.PrintBridgeApi({ apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const jPending = (await api.createJob({
        tenantId: 'dtc-office', userId: 'u1', userEmail: 'u1@office.local', guestName: 'C1',
        printerId: 'hp-laserjet-m1136', filename: 'c1.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const cRes1 = await api.cancelJob(jPending.id);
    strict_1.default.equal(cRes1.success, true);
    strict_1.default.equal(jPending.status, 'cancelled');
    strict_1.default.ok(api.getFileBytes(jPending.r2StorageKey), 'Cancelled document must be retained for 48m');
    const jSpool = (await api.createJob({
        tenantId: 'dtc-office', userId: 'u2', userEmail: 'u2@office.local', guestName: 'C2',
        printerId: 'hp-laserjet-m1136', filename: 'c2.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const claim = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['hp-laserjet-m1136'] }, TEST_AGENT_KEY);
    await api.updateJobStatus({ jobId: jSpool.id, agentId: 'pc4', leaseToken: claim.leaseToken, status: 'spooling' }, TEST_AGENT_KEY);
    const cRes2 = await api.cancelJob(jSpool.id);
    strict_1.default.equal(cRes2.success, false);
    strict_1.default.equal(cRes2.code, 'TOO_LATE_TO_CANCEL');
    strict_1.default.equal(cRes2.manualReviewRequired, true);
    strict_1.default.equal(cRes2.statusCode, 409);
});
(0, node_test_1.default)('Phase 4.7.1: production keeps guest printing disabled even if D1 guest_printing_enabled=true', async () => {
    const mockD1 = {
        prepare: (sql) => ({
            async first() {
                if (sql.includes('guest_printing_enabled'))
                    return { value: 'true' };
                if (sql.includes('queue_paused'))
                    return { value: 'false' };
                return null;
            },
            bind: () => ({
                async first() {
                    if (sql.includes('guest_printing_enabled'))
                        return { value: 'true' };
                    if (sql.includes('queue_paused'))
                        return { value: 'false' };
                    return null;
                },
                async all() { return { results: [] }; },
                async run() { return { meta: { changes: 1 } }; }
            })
        })
    };
    const prodEnv = {
        ENVIRONMENT: 'production',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
        DB: mockD1,
        STORAGE: { async put() { }, async get() { return null; }, async delete() { } }
    };
    const guestRes = await index_js_1.default.fetch(new Request('https://example.com/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            guestName: 'Guest',
            printerId: 'hp-laserjet-m1136',
            filename: 'test.pdf',
            fileBase64: btoa('%PDF-1.4\n'),
            settings: defaultSettings
        })
    }), prodEnv);
    strict_1.default.equal(guestRes.status, 403);
});
(0, node_test_1.default)('Phase 4.7.2: real SQLite D1 schema executes 0001_init + 0001_staging_seed + 0002 migrations with retention, cancel, and reconcile', async () => {
    const { DatabaseSync } = await Promise.resolve().then(() => __importStar(require('node:sqlite')));
    const fs = await Promise.resolve().then(() => __importStar(require('node:fs')));
    const path = await Promise.resolve().then(() => __importStar(require('node:path')));
    const sqlite = new DatabaseSync(':memory:');
    const migDir = path.resolve(process.cwd(), 'apps/api/migrations');
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_init.sql'), 'utf8'));
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_staging_seed.sql'), 'utf8'));
    sqlite.exec(fs.readFileSync(path.join(migDir, '0002_phase3_1_staff_and_retention.sql'), 'utf8'));
    // Minimal D1 adapter over real SQLite
    const wrapStmt = (sql, bound) => ({
        bind: (...args) => wrapStmt(sql, args),
        async first() {
            return sqlite.prepare(sql).get(...bound) ?? null;
        },
        async all() {
            return { results: sqlite.prepare(sql).all(...bound) };
        },
        async run() {
            const info = sqlite.prepare(sql).run(...bound);
            return { meta: { changes: Number(info.changes ?? 0) } };
        }
    });
    const realD1 = { prepare: (sql) => wrapStmt(sql, []) };
    // Unpause staging queue in our isolated in-memory SQLite only
    sqlite.prepare("UPDATE system_settings SET value = 'false' WHERE key = 'queue_paused'").run();
    const r2Store = new Map();
    let failR2Delete = false;
    const mockR2 = {
        async put(k, v) { r2Store.set(k, v); },
        async get(k) { const v = r2Store.get(k); return v ? { arrayBuffer: async () => v.buffer } : null; },
        async delete(k) {
            if (failR2Delete)
                throw new Error('Simulated R2 outage');
            r2Store.delete(k);
        }
    };
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY,
        adminPassword: TEST_ADMIN_PASSWORD,
        tenantId: 'dtc-staging',
        db: realD1,
        r2: mockR2,
        isStaging: true
    });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    // 1. Create + claim + spooling + reconcile -> writes audit_logs against real 0001_init schema
    const j1 = (await api.createJob({
        tenantId: 'dtc-staging', userId: 'u1', userEmail: 'u1@dtc.local', guestName: 'RealSQL',
        printerId: 'mock-printer-test', filename: 'sq1.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const claim1 = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['mock-printer-test'] }, TEST_AGENT_KEY);
    const sp1 = await api.updateJobStatus({ jobId: j1.id, agentId: 'pc4', leaseToken: claim1.leaseToken, status: 'spooling' }, TEST_AGENT_KEY);
    strict_1.default.equal(sp1.authorized, true);
    const rec1 = await api.reconcileJobOutcome({ jobId: j1.id, agentId: 'pc4', leaseToken: claim1.leaseToken, outcome: 'completed' }, TEST_AGENT_KEY);
    strict_1.default.equal(rec1.reconciled, true);
    const audCount1 = sqlite.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE job_id = ?").get(j1.id);
    strict_1.default.equal(audCount1.c, 1);
    // 2. Cancel pending job in real SQLite -> retains R2 doc for 48m and writes audit_logs
    const j2 = (await api.createJob({
        tenantId: 'dtc-staging', userId: 'u2', userEmail: 'u2@dtc.local', guestName: 'RealCancel',
        printerId: 'mock-printer-test', filename: 'sq2.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    const canRes = await api.cancelJob(j2.id);
    strict_1.default.equal(canRes.success, true);
    strict_1.default.ok(r2Store.has(j2.r2StorageKey));
    // 3. Failed R2 delete leaves document_deleted_at NULL (no NOT NULL constraint error on r2_storage_key!)
    const old50m = Date.now() - 50 * 60 * 1000;
    sqlite.prepare("UPDATE print_jobs SET completed_at = ? WHERE id = ?").run(old50m, j1.id);
    failR2Delete = true;
    await api.cleanupExpired();
    const rowAfterFail = sqlite.prepare("SELECT document_deleted_at FROM print_jobs WHERE id = ?").get(j1.id);
    strict_1.default.equal(rowAfterFail.document_deleted_at, null);
    strict_1.default.ok(r2Store.has(j1.r2StorageKey));
    // 4. Retry succeeds -> sets document_deleted_at, deletes R2 object, preserves history row until 48h
    failR2Delete = false;
    await api.cleanupExpired();
    const rowAfterOk = sqlite.prepare("SELECT document_deleted_at FROM print_jobs WHERE id = ?").get(j1.id);
    strict_1.default.ok(rowAfterOk.document_deleted_at > 0);
    strict_1.default.equal(r2Store.has(j1.r2StorageKey), false);
});
(0, node_test_1.default)('Phase 4.7.2: D1-backed brute-force rate limit returns 429 after 10 failed admin login attempts', async () => {
    const { DatabaseSync } = await Promise.resolve().then(() => __importStar(require('node:sqlite')));
    const fs = await Promise.resolve().then(() => __importStar(require('node:fs')));
    const path = await Promise.resolve().then(() => __importStar(require('node:path')));
    const sqlite = new DatabaseSync(':memory:');
    const migDir = path.resolve(process.cwd(), 'apps/api/migrations');
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_init.sql'), 'utf8'));
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_staging_seed.sql'), 'utf8'));
    const wrapStmt = (sql, bound) => ({
        bind: (...args) => wrapStmt(sql, args),
        async first() { return sqlite.prepare(sql).get(...bound) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...bound) }; },
        async run() { const info = sqlite.prepare(sql).run(...bound); return { meta: { changes: Number(info.changes ?? 0) } }; }
    });
    const env = {
        ENVIRONMENT: 'staging',
        GATEWAY_API_KEY: TEST_AGENT_KEY,
        ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
        DB: { prepare: (sql) => wrapStmt(sql, []) },
        STORAGE: { async put() { }, async get() { return null; }, async delete() { } }
    };
    for (let i = 0; i < 10; i++) {
        const res = await index_js_1.default.fetch(new Request('https://example.com/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.42' },
            body: JSON.stringify({ username: 'admin123', password: 'wrong' })
        }), env);
        strict_1.default.equal(res.status, 401);
    }
    const blocked = await index_js_1.default.fetch(new Request('https://example.com/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.42' },
        body: JSON.stringify({ username: 'admin123', password: TEST_ADMIN_PASSWORD })
    }), env);
    strict_1.default.equal(blocked.status, 429);
});
(0, node_test_1.default)('Phase 4.7.3: claimJob rejects >48h pending jobs and cleanupExpired never deletes concurrently claimed jobs', async () => {
    const { DatabaseSync } = await Promise.resolve().then(() => __importStar(require('node:sqlite')));
    const fs = await Promise.resolve().then(() => __importStar(require('node:fs')));
    const path = await Promise.resolve().then(() => __importStar(require('node:path')));
    const sqlite = new DatabaseSync(':memory:');
    const migDir = path.resolve(process.cwd(), 'apps/api/migrations');
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_init.sql'), 'utf8'));
    sqlite.exec(fs.readFileSync(path.join(migDir, '0001_staging_seed.sql'), 'utf8'));
    sqlite.exec(fs.readFileSync(path.join(migDir, '0002_phase3_1_staff_and_retention.sql'), 'utf8'));
    sqlite.prepare("UPDATE system_settings SET value = 'false' WHERE key = 'queue_paused'").run();
    const wrapStmt = (sql, bound) => ({
        bind: (...args) => wrapStmt(sql, args),
        async first() { return sqlite.prepare(sql).get(...bound) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...bound) }; },
        async run() { const info = sqlite.prepare(sql).run(...bound); return { meta: { changes: Number(info.changes ?? 0) } }; }
    });
    const r2Store = new Map();
    const mockR2 = {
        async put(k, v) { r2Store.set(k, v); },
        async get(k) { const v = r2Store.get(k); return v ? { arrayBuffer: async () => v.buffer } : null; },
        async delete(k) { r2Store.delete(k); }
    };
    const api = new index_js_1.PrintBridgeApi({
        apiKey: TEST_AGENT_KEY, adminPassword: TEST_ADMIN_PASSWORD,
        tenantId: 'dtc-staging', db: { prepare: (sql) => wrapStmt(sql, []) }, r2: mockR2, isStaging: true
    });
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const jOld = (await api.createJob({
        tenantId: 'dtc-staging', userId: 'u1', userEmail: 'u1@dtc.local', guestName: 'Old',
        printerId: 'mock-printer-test', filename: 'old49.pdf', fileBytes: pdfBytes, settings: defaultSettings
    })).job;
    // Backdate pending job to 49 hours ago -> claimJob MUST NOT claim it
    sqlite.prepare("UPDATE print_jobs SET created_at = ? WHERE id = ?").run(Date.now() - 49 * 3600 * 1000, jOld.id);
    const claimAttempt = await api.claimJob({ agentId: 'pc4', agentVersion: '1.0.0', supportedPrinters: ['mock-printer-test'] }, TEST_AGENT_KEY);
    strict_1.default.equal(claimAttempt.job, null);
    // cleanupExpired transitions it to expired and deletes R2
    await api.cleanupExpired();
    strict_1.default.equal(r2Store.has(jOld.r2StorageKey), false);
});

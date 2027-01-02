import {
  PrintJob,
  PrinterCapability,
  PrintSettings,
  ClaimJobRequest,
  ClaimJobResponse,
  UpdateJobStatusRequest,
  JobStatus,
  UserRole,
  StaffUser,
  GatewayStatus,
  JobPriority,
  HP_LASERJET_M1136_CAPABILITY,
  MOCK_PRINTER_CAPABILITY,
  validatePrintSettings,
  validateUploadedFile,
  sanitizeFilename,
  MAX_FILE_SIZE_BYTES,
  LEASE_DURATION_SECONDS,
  PENDING_MAX_RETENTION_MS,
  TERMINAL_DOC_RETENTION_MS,
  HISTORY_AUDIT_RETENTION_MS
} from '@print-bridge/shared';

export interface Env {
  DB?: any;      // Cloudflare D1 database binding
  STORAGE?: any; // Cloudflare R2 bucket binding
  ASSETS?: any;  // Workers Static Assets binding
  ENVIRONMENT?: string;
  GATEWAY_API_KEY?: string;
  EMPLOYEE_AUTH_SECRET?: string;
  ADMIN_PASSWORD?: string; // Private admin password for /admin
  CF_ACCESS_AUD?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  SUPER_ADMIN_EMAILS?: string; // Comma-separated explicit allowlist for Super Admin Access emails
  ALLOWED_ORIGINS?: string; // Comma-separated CORS allowlist (defaults to same-origin when set; '*' only if unset in dev)
  TURNSTILE_SECRET_KEY?: string; // Optional Cloudflare Turnstile secret for guest upload abuse protection
  DEFAULT_TENANT_ID?: string;
}

export interface AuthContext {
  userId: string;
  userEmail: string;
  tenantId: string;
  role?: UserRole;
  isAdmin?: boolean;
  mustChangePassword?: boolean;
}

/**
 * Computes SHA-256 hash using Web Crypto API.
 */
export async function sha256Hex(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a cryptographically secure random token.
 */
export function generateSecureToken(prefix = 'tok'): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const randomHex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${randomHex}`;
}

/**
 * Helper to compute HMAC-SHA256 signature in Base64Url.
 */
async function signHmacSha256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Constant-time string comparison to reduce timing side-channel risk on secrets/HMACs.
 */
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Strips internal storage keys before returning job metadata to public/guest callers.
 */
function toPublicJobResponse(job: PrintJob): Omit<PrintJob, 'r2StorageKey'> {
  const { r2StorageKey: _omitted, ...publicJob } = job;
  return publicJob;
}

async function verifyHmacSha256(secret: string, data: string, signatureBase64Url: string): Promise<boolean> {
  const expectedSig = await signHmacSha256(secret, data);
  return timingSafeEqual(expectedSig, signatureBase64Url);
}

/**
 * Salted PBKDF2-SHA256 password hashing via Web Crypto API (Cloudflare Workers native).
 */
export async function hashPasswordPbkdf2(password: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = saltHex
    ? Uint8Array.from(saltHex.match(/.{1,2}/g) || [], b => parseInt(b, 16))
    : crypto.getRandomValues(new Uint8Array(16));
  const saltOut = Array.from(saltBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { hash: hashHex, salt: saltOut };
}

export async function verifyPasswordPbkdf2(password: string, expectedHash: string, saltHex: string): Promise<boolean> {
  if (!password || !expectedHash || !saltHex) return false;
  const { hash } = await hashPasswordPbkdf2(password, saltHex);
  return timingSafeEqual(hash, expectedHash);
}

const ALLOWED_STATUS_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  pending: ['claimed', 'cancelled'],
  claimed: ['rendering', 'spooling', 'completed', 'failed', 'cancelled'],
  rendering: ['spooling', 'completed', 'failed', 'cancelled'],
  spooling: ['completed', 'failed'],
  completed: [], // Terminal
  failed: [],    // Terminal
  cancelled: [], // Terminal
  expired: []    // Terminal
};

export class PrintBridgeApi {
  private jobs: Map<string, PrintJob> = new Map();
  private receiptTokens: Map<string, string> = new Map(); // jobId -> unguessable receiptToken
  private leaseHashes: Map<string, string> = new Map();   // jobId -> sha256(leaseToken)
  private storage: Map<string, Uint8Array> = new Map();
  private printers: Map<string, PrinterCapability> = new Map();
  private staffUsers: Map<string, StaffUser & { passwordHash: string; passwordSalt: string; tokenVersion: number; tenantId: string }> = new Map();
  private gateways: Map<string, GatewayStatus> = new Map();
  private rateLimitHits: Map<string, number[]> = new Map();
  private gatewayApiKey?: string;
  private employeeAuthSecret?: string;
  private adminPassword?: string;
  private cfAccessAud?: string;
  private cfAccessTeamDomain?: string;
  private superAdminEmails: Set<string> = new Set();
  private defaultTenantId: string = 'dtc-office';
  private db?: any;
  private r2?: any;
  private isProduction: boolean = false;
  private isStaging: boolean = false;
  private allowGuestInProduction: boolean = false;
  private queuePaused: boolean = false;
  private maxCopiesLimit: number = 99;
  private guestPrintingEnabled: boolean = true;

  constructor(options?: {
    apiKey?: string;
    employeeSecret?: string;
    adminPassword?: string;
    cfAccessAud?: string;
    cfAccessTeamDomain?: string;
    superAdminEmails?: string;
    tenantId?: string;
    db?: any;
    r2?: any;
    isProduction?: boolean;
    isStaging?: boolean;
    allowGuestInProduction?: boolean;
  }) {
    if (options?.apiKey) this.gatewayApiKey = options.apiKey;
    if (options?.employeeSecret) this.employeeAuthSecret = options.employeeSecret;
    if (options?.adminPassword) this.adminPassword = options.adminPassword;
    if (options?.cfAccessAud) this.cfAccessAud = options.cfAccessAud;
    if (options?.cfAccessTeamDomain) this.cfAccessTeamDomain = options.cfAccessTeamDomain;
    if (options?.superAdminEmails) {
      for (const e of options.superAdminEmails.split(',')) {
        const clean = e.trim().toLowerCase();
        if (clean) this.superAdminEmails.add(clean);
      }
    }
    if (options?.tenantId) this.defaultTenantId = options.tenantId;
    if (options?.db) this.db = options.db;
    if (options?.r2) this.r2 = options.r2;
    this.isProduction = options?.isProduction ?? false;
    this.isStaging = options?.isStaging ?? false;
    this.allowGuestInProduction = options?.allowGuestInProduction ?? false;

    if (this.isProduction || this.isStaging) {
      if (!this.db) {
        throw new Error('PRODUCTION MISCONFIGURATION: Cloudflare D1 database binding "DB" is required.');
      }
      if (!this.r2) {
        throw new Error('PRODUCTION MISCONFIGURATION: Cloudflare R2 bucket binding "STORAGE" is required.');
      }
    }

    if (!this.isStaging) {
      this.printers.set(HP_LASERJET_M1136_CAPABILITY.id, HP_LASERJET_M1136_CAPABILITY);
    }
    this.printers.set(MOCK_PRINTER_CAPABILITY.id, MOCK_PRINTER_CAPABILITY);
  }

  async getQueueSettings(): Promise<{ queuePaused: boolean; maxCopiesLimit: number; guestPrintingEnabled: boolean }> {
    if (this.db) {
      try {
        const pausedRow = await this.db.prepare("SELECT value FROM system_settings WHERE key = 'queue_paused'").first();
        const copiesRow = await this.db.prepare("SELECT value FROM system_settings WHERE key = 'max_copies_limit'").first();
        const guestRow = await this.db.prepare("SELECT value FROM system_settings WHERE key = 'guest_printing_enabled'").first();

        // STRICT FAIL-CLOSED SAFETY:
        // Only the exact string "false" can unpause the queue.
        // Any missing, null, malformed, or unexpected value defaults to queuePaused = true.
        const isPaused = pausedRow ? pausedRow.value !== 'false' : true;

        // Bounded max_copies_limit (must be valid positive integer <= 50)
        let maxCopies = 50;
        if (copiesRow && copiesRow.value) {
          const parsed = parseInt(copiesRow.value, 10);
          if (!isNaN(parsed) && parsed > 0 && parsed <= 50) {
            maxCopies = parsed;
          }
        }

        // In production, guest printing is disabled by default unless BOTH env GUEST_PRINTING_ENABLED === 'true' and D1 setting === 'true'
        const guestEnabled = this.isProduction
          ? (this.allowGuestInProduction && guestRow?.value === 'true')
          : (guestRow ? guestRow.value === 'true' : true);

        return { queuePaused: isPaused, maxCopiesLimit: maxCopies, guestPrintingEnabled: guestEnabled };
      } catch (dbErr) {
        // FAIL-CLOSED SAFETY:
        // Any database read failure must strictly fail closed (paused queue, guest disabled)
        console.error('Failed to read system_settings from D1, failing closed:', dbErr);
        return { queuePaused: true, maxCopiesLimit: 50, guestPrintingEnabled: false };
      }
    }
    return {
      queuePaused: this.queuePaused,
      maxCopiesLimit: this.maxCopiesLimit,
      guestPrintingEnabled: this.isProduction ? false : this.guestPrintingEnabled
    };
  }

  async setQueueSettings(settings: { queuePaused?: boolean; maxCopiesLimit?: number; guestPrintingEnabled?: boolean }): Promise<void> {
    if (typeof settings.queuePaused === 'boolean') {
      this.queuePaused = settings.queuePaused;
      if (this.db) {
        await this.db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('queue_paused', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
          .bind(settings.queuePaused ? 'true' : 'false', Date.now()).run();
      }
    }
    if (typeof settings.maxCopiesLimit === 'number') {
      this.maxCopiesLimit = settings.maxCopiesLimit;
      if (this.db) {
        await this.db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('max_copies_limit', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
          .bind(settings.maxCopiesLimit.toString(), Date.now()).run();
      }
    }
    if (typeof settings.guestPrintingEnabled === 'boolean') {
      this.guestPrintingEnabled = settings.guestPrintingEnabled;
      if (this.db) {
        await this.db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('guest_printing_enabled', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
          .bind(settings.guestPrintingEnabled ? 'true' : 'false', Date.now()).run();
      }
    }
  }

  /**
   * Generates a signed, short-lived session token (valid for 8 hours).
   */
  async createSessionToken(userId: string, email: string, isAdmin = false, tokenVersion?: number): Promise<string> {
    const signingKey = this.adminPassword || this.employeeAuthSecret;
    if (!signingKey) {
      throw new Error('Server authentication configuration missing: ADMIN_PASSWORD or EMPLOYEE_AUTH_SECRET must be configured.');
    }
    const expiry = Date.now() + 8 * 3600 * 1000;
    const basePayload = `${userId}:${email}:${expiry}:${this.defaultTenantId}:${isAdmin ? 'admin' : 'emp'}`;
    const payload = tokenVersion !== undefined ? `${basePayload}:${tokenVersion}` : basePayload;
    const sig = await signHmacSha256(signingKey, payload);
    const tokenPayload = btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `sess.${tokenPayload}.${sig}`;
  }

  /**
   * Verifies short-lived session token.
   */
  async verifySessionToken(token: string): Promise<AuthContext> {
    const signingKey = this.adminPassword || this.employeeAuthSecret;
    if (!signingKey) {
      throw new Error('Server authentication configuration missing: ADMIN_PASSWORD or EMPLOYEE_AUTH_SECRET must be configured.');
    }
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'sess') {
      throw new Error('Invalid session token format.');
    }
    const tokenPayload = parts[1];
    const signature = parts[2];

    let decodedPayload: string;
    try {
      decodedPayload = atob(tokenPayload.replace(/-/g, '+').replace(/_/g, '/'));
    } catch {
      throw new Error('Malformed session token encoding.');
    }

    const isValidSig = await verifyHmacSha256(signingKey, decodedPayload, signature);
    if (!isValidSig) {
      throw new Error('Invalid session token signature.');
    }

    const [userId, email, expiryStr, tenantId, role, tokenVersionStr] = decodedPayload.split(':');
    const expiry = parseInt(expiryStr, 10);
    if (Date.now() > expiry) {
      throw new Error('Session token has expired.');
    }

    if (tokenVersionStr !== undefined) {
      const tokenVersion = parseInt(tokenVersionStr, 10);
      if (this.db) {
        const row: any = await this.db.prepare(
          'SELECT token_version, is_active FROM staff_users WHERE staff_id = ? AND tenant_id = ?'
        ).bind(userId, tenantId || this.defaultTenantId).first();
        if (!row || !row.is_active || Number(row.token_version) !== tokenVersion) {
          throw new Error('Session has been revoked or account deactivated.');
        }
      } else {
        const rec = Array.from(this.staffUsers.values()).find(u => u.staffId === userId);
        if (!rec || !rec.isActive || rec.tokenVersion !== tokenVersion) {
          throw new Error('Session has been revoked or account deactivated.');
        }
      }
    }

    return {
      userId,
      userEmail: email,
      tenantId: tenantId || this.defaultTenantId,
      isAdmin: role === 'admin'
    };
  }

  /**
   * Admin Login: Verifies username 'admin123' and configured admin password.
   */
  async adminLogin(username: string, password: string): Promise<{ success: boolean; token?: string; error?: string }> {
    if (username !== 'admin123') {
      return { success: false, error: 'Invalid admin username.' };
    }
    // STRICT CREDENTIAL ISOLATION:
    // Only the dedicated ADMIN_PASSWORD can authenticate the administrator.
    // Employee secrets (EMPLOYEE_AUTH_SECRET) must NEVER substitute for the admin password.
    if (!this.adminPassword) {
      return { success: false, error: 'Admin password not configured on server (ADMIN_PASSWORD missing).' };
    }
    if (typeof password !== 'string' || !timingSafeEqual(password, this.adminPassword)) {
      return { success: false, error: 'Invalid admin password.' };
    }

    const token = await this.createSessionToken('admin123', 'admin@office.local', true);
    return { success: true, token };
  }

  async checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): Promise<boolean> {
    const cutoff = Date.now() - windowMs;
    if (this.db) {
      try {
        const row: any = await this.db.prepare(
          "SELECT COUNT(*) as cnt FROM audit_logs WHERE event_type = 'rate_limit' AND actor = ? AND created_at > ?"
        ).bind(bucketKey, cutoff).first();
        return Number(row?.cnt ?? 0) < maxRequests;
      } catch {
        return true;
      }
    }
    const list = (this.rateLimitHits.get(bucketKey) || []).filter(ts => ts > cutoff);
    this.rateLimitHits.set(bucketKey, list);
    return list.length < maxRequests;
  }

  async recordRateLimitHit(bucketKey: string, details: string): Promise<void> {
    const now = Date.now();
    if (this.db) {
      await this.db.prepare(
        "INSERT INTO audit_logs (id, tenant_id, event_type, job_id, actor, details, created_at) VALUES (?, ?, 'rate_limit', NULL, ?, ?, ?)"
      ).bind(`rl_${crypto.randomUUID().slice(0, 12)}`, this.defaultTenantId, bucketKey, details, now).run().catch(() => {});
      return;
    }
    const list = this.rateLimitHits.get(bucketKey) || [];
    list.push(now);
    this.rateLimitHits.set(bucketKey, list);
  }

  async authenticateEmployee(headers: Headers): Promise<AuthContext> {
    const accessJwt = headers.get('Cf-Access-Jwt-Assertion');

    if (accessJwt) {
      // Secure Cloudflare Access verification requires both CF_ACCESS_AUD and CF_ACCESS_TEAM_DOMAIN.
      // If either is not configured, or if verification fails, fail closed.
      if (!this.cfAccessAud) {
        throw new Error('Cloudflare Access authentication path is disabled: CF_ACCESS_AUD is not configured on server.');
      }
      if (!this.cfAccessTeamDomain) {
        throw new Error('Cloudflare Access authentication path is disabled: CF_ACCESS_TEAM_DOMAIN is not configured on server.');
      }

      const jwtParts = accessJwt.split('.');
      if (jwtParts.length !== 3) {
        throw new Error('Malformed Cf-Access-Jwt-Assertion.');
      }

      const [headerB64, payloadB64, signatureB64] = jwtParts;
      let header: any;
      try {
        header = JSON.parse(atob(headerB64.replace(/-/g, '+').replace(/_/g, '/')));
      } catch {
        throw new Error('Failed to parse Cf-Access-Jwt-Assertion header.');
      }

      // Cryptographic RS256 signature verification:
      // Genuine Cloudflare Access assertions use RS256 and public keys from /cdn-cgi/access/certs.
      // Reject any non-RS256 algorithm immediately.
      if (header?.alg !== 'RS256') {
        throw new Error(`Unsupported Cloudflare Access JWT algorithm: ${header?.alg}. Only RS256 is supported.`);
      }

      if (typeof header.kid !== 'string' || header.kid.trim() === '') {
        throw new Error('Cloudflare Access JWT header missing valid kid.');
      }

      let payload: any;
      try {
        const payloadJson = atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/'));
        payload = JSON.parse(payloadJson);
      } catch {
        throw new Error('Failed to parse Cf-Access-Jwt-Assertion payload.');
      }

      // Check expiration (exp) and not-before (nbf)
      const nowSec = Math.floor(Date.now() / 1000);
      if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
        throw new Error('Cloudflare Access JWT assertion expired.');
      }
      if (payload.nbf !== undefined) {
        if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec) {
          throw new Error('Cloudflare Access JWT assertion is not yet valid.');
        }
      }

      // Validate exact issuer against configured team domain
      const expectedIss = this.cfAccessTeamDomain.trim().replace(/\/+$/, '');
      if (typeof payload.iss !== 'string' || payload.iss.trim() === '') {
        throw new Error('Cloudflare Access JWT missing issuer claim.');
      }
      const actualIss = payload.iss.trim().replace(/\/+$/, '');
      if (actualIss !== expectedIss) {
        throw new Error(`Cloudflare Access JWT issuer mismatch: expected '${expectedIss}', got '${actualIss}'.`);
      }

      // Validate Audience Tag
      const audClaim = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!audClaim.includes(this.cfAccessAud)) {
        throw new Error('Cloudflare Access JWT audience mismatch.');
      }

      // RS256 signature verification strictly via the configured team domain JWKS endpoint
      const certsUrl = `${expectedIss}/cdn-cgi/access/certs`;
      let jwks: any;
      try {
        const certsRes = await fetch(certsUrl);
        if (!certsRes.ok) {
          throw new Error(`HTTP ${certsRes.status}`);
        }
        jwks = await certsRes.json();
      } catch (fetchErr: any) {
        throw new Error(`Failed to fetch Cloudflare Access public certificates: ${fetchErr.message}`);
      }

      const keyObj = Array.isArray(jwks?.keys)
        ? jwks.keys.find((k: any) => k && k.kid === header.kid && k.kty === 'RSA')
        : undefined;
      if (!keyObj) {
        throw new Error('Cloudflare Access public verification key not found for token key ID.');
      }

      let rsaKey: CryptoKey;
      try {
        rsaKey = await crypto.subtle.importKey(
          'jwk',
          keyObj,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
      } catch {
        throw new Error('Failed to import Cloudflare Access public verification key.');
      }

      // Convert Base64Url signature to binary buffer
      let sigBytes: Uint8Array<ArrayBuffer>;
      try {
        const sigBinaryStr = atob(signatureB64.replace(/-/g, '+').replace(/_/g, '/'));
        sigBytes = new Uint8Array(sigBinaryStr.length);
        for (let i = 0; i < sigBinaryStr.length; i++) {
          sigBytes[i] = sigBinaryStr.charCodeAt(i);
        }
      } catch {
        throw new Error('Malformed Cloudflare Access JWT signature encoding.');
      }
      const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

      const isValidSig = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        rsaKey,
        sigBytes,
        signedData
      );

      if (!isValidSig) {
        throw new Error('Invalid Cloudflare Access JWT signature.');
      }

      const email = payload.email;
      if (!email) {
        throw new Error('Cloudflare Access JWT contains no user email identity.');
      }

      return {
        userId: email,
        userEmail: email,
        tenantId: this.defaultTenantId
      };
    }

    const authHeader = headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new Error('Unauthorized: Missing valid session or Cloudflare Access assertion.');
    }

    const token = authHeader.substring(7).trim();
    return await this.verifySessionToken(token);
  }

  async exchangeSession(passkey: string): Promise<{ success: boolean; token?: string; error?: string }> {
    // STRICT CREDENTIAL ISOLATION:
    // Employee session exchange must NEVER accept ADMIN_PASSWORD as a fallback.
    if (!this.employeeAuthSecret) {
      return { success: false, error: 'Employee authentication secret not configured (EMPLOYEE_AUTH_SECRET missing).' };
    }
    if (typeof passkey !== 'string' || !timingSafeEqual(passkey, this.employeeAuthSecret)) {
      return { success: false, error: 'Invalid office passkey.' };
    }

    const sessionToken = await this.createSessionToken('emp_office_user', 'employee@office.local', false);
    return { success: true, token: sessionToken };
  }

  assertAgentAuthenticated(agentKey?: string | null): void {
    if (!this.gatewayApiKey) {
      throw new Error('Server authentication configuration missing: GATEWAY_API_KEY not set.');
    }
    if (!agentKey || agentKey !== this.gatewayApiKey) {
      throw new Error('Unauthorized: Invalid or missing gateway agent key.');
    }
  }

  getPrinters(): PrinterCapability[] {
    return Array.from(this.printers.values());
  }

  getPrinter(id: string): PrinterCapability | undefined {
    return this.printers.get(id);
  }

  async getAdminQueue(tenantId?: string): Promise<PrintJob[]> {
    if (this.db) {
      const rows = tenantId
        ? await this.db.prepare('SELECT * FROM print_jobs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50').bind(tenantId).all()
        : await this.db.prepare('SELECT * FROM print_jobs ORDER BY created_at DESC LIMIT 50').all();
      return (rows.results || []).map((row: any) => ({
        id: row.id,
        tenantId: row.tenant_id,
        userId: row.user_id,
        userEmail: row.user_email,
        employeeName: row.employee_name || row.guest_name,
        printerId: row.printer_id,
        printerName: row.printer_name,
        originalFileName: row.original_filename,
        fileSizeBytes: row.file_size_bytes,
        fileFormat: row.file_format,
        mimeType: row.mime_type,
        r2StorageKey: row.r2_storage_key,
        settings: JSON.parse(row.settings_json),
        status: row.status,
        statusMessage: row.status_message,
        claimedByAgentId: row.claimed_by_agent_id,
        leaseExpiresAt: row.lease_expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        completedAt: row.completed_at
      }));
    }
    const all = Array.from(this.jobs.values());
    return tenantId ? all.filter(j => j.tenantId === tenantId) : all;
  }

  async cancelJob(jobId: string): Promise<{ success: boolean; status?: string; code?: string; statusCode?: number; manualReviewRequired?: boolean; error?: string }> {
    const job = await this.getJob(jobId);
    if (!job) return { success: false, code: 'NOT_FOUND', statusCode: 404, error: 'Job not found.' };

    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'expired') {
      return { success: false, code: 'ALREADY_TERMINAL', statusCode: 409, error: `Cannot cancel job in '${job.status}' state.` };
    }

    const now = Date.now();

    if (job.status === 'spooling') {
      const reviewMsg = '[MANUAL_REVIEW_REQUIRED] Cancellation requested during spooling; physical output cannot be cancelled automatically.';
      if (this.db) {
        await this.db.prepare(`
          UPDATE print_jobs SET status_message = ?, updated_at = ?
          WHERE id = ? AND status = 'spooling'
        `).bind(reviewMsg, now, jobId).run();
        await this.db.prepare(`
          INSERT INTO audit_logs (id, tenant_id, event_type, job_id, actor, details, created_at)
          VALUES (?, ?, 'cancel_too_late_manual_review', ?, 'admin@office.local', ?, ?)
        `).bind(`aud_${crypto.randomUUID().slice(0, 12)}`, job.tenantId, jobId, 'Cancellation requested while spooling', now).run().catch(() => {});
      } else {
        job.statusMessage = reviewMsg;
        job.updatedAt = now;
      }
      return {
        success: false,
        code: 'TOO_LATE_TO_CANCEL',
        statusCode: 409,
        manualReviewRequired: true,
        error: 'Job is already spooling to the printer; physical cancellation cannot be guaranteed. Marked for manual review.'
      };
    }

    const cancelMsg = job.status === 'pending'
      ? 'Cancelled by administrator before claim'
      : 'Cancelled by administrator before spooler handoff';

    if (this.db) {
      const upd = await this.db.prepare(`
        UPDATE print_jobs
        SET status = 'cancelled', status_message = ?, lease_token = NULL, lease_expires_at = NULL, completed_at = ?, updated_at = ?
        WHERE id = ? AND status = ?
      `).bind(cancelMsg, now, now, jobId, job.status).run();
      const changed = upd?.meta?.changes ?? upd?.changes ?? 0;
      if (changed === 0) {
        return {
          success: false,
          code: 'CONCURRENT_STATE_CHANGE',
          statusCode: 409,
          error: 'Cancellation raced with agent transition; refresh job state before retrying.'
        };
      }
      await this.db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, event_type, job_id, actor, details, created_at)
        VALUES (?, ?, 'job_cancelled', ?, 'admin@office.local', ?, ?)
      `).bind(`aud_${crypto.randomUUID().slice(0, 12)}`, job.tenantId, jobId, `Cancelled from ${job.status}`, now).run().catch(() => {});
    } else {
      job.status = 'cancelled';
      job.statusMessage = cancelMsg;
      job.completedAt = now;
      job.updatedAt = now;
      this.leaseHashes.delete(jobId);
    }

    // Do NOT delete R2/storage immediately; terminal documents are retained for 48 minutes before cleanupExpired() deletes them.
    return { success: true, status: 'cancelled' };
  }

  /**
   * Creates a print job. Supports public guest submission (if guestName is supplied)
   * or authenticated employee submission.
   */
  async createJob(params: {
    tenantId: string;
    userId: string;
    userEmail: string;
    employeeName?: string;
    guestName?: string;
    printerId: string;
    filename: string;
    fileBytes: Uint8Array;
    settings: PrintSettings;
  }): Promise<{ success: boolean; job?: PrintJob; receiptToken?: string; error?: string }> {
    const queueSettings = await this.getQueueSettings();
    if (queueSettings.queuePaused) {
      return { success: false, error: 'Print queue is currently paused by the administrator.' };
    }

    if (params.settings.copies > queueSettings.maxCopiesLimit) {
      return { success: false, error: `Requested copies (${params.settings.copies}) exceeds administrator limit (${queueSettings.maxCopiesLimit}).` };
    }

    const printer = this.printers.get(params.printerId);
    if (!printer) {
      return { success: false, error: `Printer '${params.printerId}' not found.` };
    }

    const valSettings = validatePrintSettings(params.settings, printer);
    if (!valSettings.isValid) {
      return { success: false, error: valSettings.error };
    }

    const safeFilename = sanitizeFilename(params.filename);
    if (!safeFilename) {
      return { success: false, error: 'Invalid or unsafe filename.' };
    }

    const fileVal = validateUploadedFile(safeFilename, params.fileBytes.length, params.fileBytes.slice(0, 16));
    if (!fileVal.isValid || !fileVal.format) {
      return { success: false, error: fileVal.error };
    }

    const jobId = generateSecureToken('job');
    const receiptToken = generateSecureToken('rcpt');
    const storageKey = `uploads/${params.tenantId}/${jobId}/${safeFilename}`;

    const displayName = (params.guestName || params.employeeName || 'Anonymous').trim().slice(0, 120);

    const newJob: PrintJob = {
      id: jobId,
      tenantId: params.tenantId,
      userId: params.userId,
      userEmail: params.userEmail,
      employeeName: displayName,
      printerId: printer.id,
      printerName: printer.name,
      originalFileName: safeFilename,
      fileSizeBytes: params.fileBytes.length,
      fileFormat: fileVal.format,
      mimeType: 'application/octet-stream',
      r2StorageKey: storageKey,
      settings: params.settings,
      status: 'pending',
      statusMessage: valSettings.warning || 'Enqueued for office printer gateway',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    if (this.r2) {
      await this.r2.put(storageKey, params.fileBytes);
    } else {
      this.storage.set(storageKey, params.fileBytes);
    }

    if (this.db) {
      try {
        await this.db.prepare(`
          INSERT INTO print_jobs (
            id, tenant_id, user_id, user_email, employee_name, receipt_token, printer_id, printer_name,
            original_filename, file_size_bytes, file_format, mime_type,
            r2_storage_key, settings_json, status, status_message, lease_token, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          newJob.id, newJob.tenantId, newJob.userId, newJob.userEmail, displayName, receiptToken,
          newJob.printerId, newJob.printerName, newJob.originalFileName,
          newJob.fileSizeBytes, newJob.fileFormat, newJob.mimeType,
          newJob.r2StorageKey, JSON.stringify(newJob.settings),
          newJob.status, newJob.statusMessage, null, newJob.createdAt, newJob.updatedAt
        ).run();
      } catch (dbErr) {
        // Prevent orphaned R2 object if D1 insert fails
        try {
          if (this.r2) {
            await this.r2.delete(storageKey);
          } else {
            this.storage.delete(storageKey);
          }
        } catch (cleanupErr) {
          console.error('Failed to clean up orphaned storage object after D1 insert error:', cleanupErr);
        }
        throw dbErr;
      }
    } else {
      this.jobs.set(jobId, newJob);
      this.receiptTokens.set(jobId, receiptToken);
    }

    return { success: true, job: newJob, receiptToken };
  }

  async getJob(jobId: string, tenantId?: string, receiptToken?: string): Promise<PrintJob | undefined> {
    if (this.db) {
      let query = 'SELECT * FROM print_jobs WHERE id = ?';
      const params = [jobId];
      if (tenantId) {
        query += ' AND tenant_id = ?';
        params.push(tenantId);
      }
      const row = await this.db.prepare(query).bind(...params).first();
      if (!row) return undefined;

      // If receipt token is provided for guest tracking, verify match against receipt_token column
      if (receiptToken && row.receipt_token !== receiptToken) {
        return undefined;
      }

      return {
        id: row.id,
        tenantId: row.tenant_id,
        userId: row.user_id,
        userEmail: row.user_email,
        employeeName: row.employee_name,
        printerId: row.printer_id,
        printerName: row.printer_name,
        originalFileName: row.original_filename,
        fileSizeBytes: row.file_size_bytes,
        fileFormat: row.file_format,
        mimeType: row.mime_type,
        r2StorageKey: row.r2_storage_key,
        settings: JSON.parse(row.settings_json),
        status: row.status,
        statusMessage: row.status_message,
        claimedByAgentId: row.claimed_by_agent_id,
        leaseExpiresAt: row.lease_expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        completedAt: row.completed_at
      };
    }

    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    if (tenantId && job.tenantId !== tenantId) return undefined;

    if (receiptToken) {
      const storedReceipt = this.receiptTokens.get(jobId);
      if (storedReceipt !== receiptToken) return undefined;
    }

    return job;
  }

  async claimJob(req: ClaimJobRequest, agentAuthToken?: string | null): Promise<ClaimJobResponse> {
    this.assertAgentAuthenticated(agentAuthToken);

    const settings = await this.getQueueSettings();
    if (settings.queuePaused) {
      console.log('claimJob rejected: print queue is paused by administrator.');
      return { job: null };
    }

    const now = Date.now();
    const leaseDuration = (req.leaseDurationSeconds || LEASE_DURATION_SECONDS) * 1000;
    const leaseExpiresAt = now + leaseDuration;

    if (this.db) {
      const printersList = this.isStaging
        ? ['mock-printer-test']
        : (req.supportedPrinters && req.supportedPrinters.length > 0
          ? req.supportedPrinters
          : ['hp-laserjet-m1136', 'mock-printer-test']);
      const printerPlaceholders = printersList.map(() => '?').join(',');
      const minCreatedAt = now - PENDING_MAX_RETENTION_MS;
      const candidate = await this.db.prepare(`
        SELECT id FROM print_jobs
        WHERE ((status = 'pending' AND created_at >= ?) OR (status = 'claimed' AND lease_expires_at < ?))
        AND (scheduled_at IS NULL OR scheduled_at <= ?)
        AND printer_id IN (${printerPlaceholders})
        ORDER BY CASE WHEN priority = 'high' THEN 0 ELSE 1 END ASC, created_at ASC LIMIT 1
      `).bind(minCreatedAt, now, now, ...printersList).first();

      if (!candidate) {
        return { job: null };
      }

      const leaseToken = generateSecureToken('lease');
      const leaseHash = await sha256Hex(leaseToken);

      const updateRes = await this.db.prepare(`
        UPDATE print_jobs
        SET status = 'claimed',
            claimed_by_agent_id = ?,
            lease_token = ?,
            lease_expires_at = ?,
            updated_at = ?,
            status_message = ?
        WHERE id = ? AND ((status = 'pending' AND created_at >= ?) OR (status = 'claimed' AND lease_expires_at < ?))
      `).bind(
        req.agentId, leaseHash, leaseExpiresAt, now,
        `Job claimed by agent ${req.agentId}`, candidate.id, minCreatedAt, now
      ).run();

      const affected = updateRes?.meta?.changes ?? updateRes?.changes ?? 0;
      if (affected === 0) {
        return { job: null };
      }

      const job = await this.getJob(candidate.id);
      return {
        job: job ?? null,
        downloadUrl: `/api/agent/jobs/${candidate.id}/download?leaseToken=${leaseToken}`,
        leaseToken
      };
    }

    const minCreatedAt = now - PENDING_MAX_RETENTION_MS;
    const eligible = Array.from(this.jobs.values())
      .filter(job => {
        if (this.isStaging && job.printerId !== 'mock-printer-test') return false;
        if (!this.isStaging && req.supportedPrinters.length > 0 && !req.supportedPrinters.includes(job.printerId)) return false;
        const scheduled = job.scheduledAt ?? job.settings?.scheduledAt;
        if (scheduled && scheduled > now) return false;
        const isPending = job.status === 'pending' && job.createdAt >= minCreatedAt;
        const isExpiredLease = job.status === 'claimed' && !!job.leaseExpiresAt && job.leaseExpiresAt < now;
        // NEVER re-claim rendering/spooling jobs to prevent duplicate physical printing
        return isPending || isExpiredLease;
      })
      .sort((a, b) => {
        const pa = (a.priority ?? a.settings?.priority) === 'high' ? 0 : 1;
        const pb = (b.priority ?? b.settings?.priority) === 'high' ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return a.createdAt - b.createdAt;
      });

    if (eligible.length > 0) {
      const job = eligible[0];
      const leaseToken = generateSecureToken('lease');
      const leaseHash = await sha256Hex(leaseToken);

      job.status = 'claimed';
      job.claimedByAgentId = req.agentId;
      job.leaseExpiresAt = leaseExpiresAt;
      job.updatedAt = now;
      job.statusMessage = `Job claimed by Windows gateway agent ${req.agentId}`;

      this.leaseHashes.set(job.id, leaseHash);

      return {
        job,
        downloadUrl: `/api/agent/jobs/${job.id}/download?leaseToken=${leaseToken}`,
        leaseToken
      };
    }

    return { job: null };
  }

  async getDocumentPayload(jobId: string, leaseToken: string, agentAuthToken?: string | null): Promise<{
    fileBytes?: Uint8Array;
    filename?: string;
    mimeType?: string;
    error?: string;
    statusCode?: number;
  }> {
    try {
      this.assertAgentAuthenticated(agentAuthToken);
    } catch (e: any) {
      return { error: e.message, statusCode: 401 };
    }

    const job = await this.getJob(jobId);
    if (!job) {
      return { error: 'Job not found.', statusCode: 404 };
    }

    if (job.status !== 'claimed' && job.status !== 'rendering' && job.status !== 'spooling') {
      return { error: `Job is in status '${job.status}', not in a downloadable state.`, statusCode: 403 };
    }

    const now = Date.now();
    if (job.leaseExpiresAt && job.leaseExpiresAt < now) {
      return { error: 'Job lease has expired.', statusCode: 403 };
    }

    const candidateHash = await sha256Hex(leaseToken);

    if (this.db) {
      const row = await this.db.prepare('SELECT lease_token FROM print_jobs WHERE id = ?').bind(jobId).first();
      if (!row || row.lease_token !== candidateHash) {
        return { error: 'Invalid lease token.', statusCode: 403 };
      }
    } else {
      const storedHash = this.leaseHashes.get(jobId);
      if (!storedHash || storedHash !== candidateHash) {
        return { error: 'Invalid lease token.', statusCode: 403 };
      }
    }

    let fileBytes: Uint8Array | undefined;
    if (this.r2) {
      const r2Obj = await this.r2.get(job.r2StorageKey);
      if (!r2Obj) return { error: 'Storage object not found in R2.', statusCode: 404 };
      fileBytes = new Uint8Array(await r2Obj.arrayBuffer());
    } else {
      fileBytes = this.storage.get(job.r2StorageKey);
    }

    if (!fileBytes) {
      return { error: 'Storage payload missing.', statusCode: 404 };
    }

    return {
      fileBytes,
      filename: job.originalFileName,
      mimeType: job.mimeType
    };
  }

  async updateJobStatus(req: UpdateJobStatusRequest, agentAuthToken?: string | null): Promise<{
    success: boolean;
    authorized?: boolean;
    replayed?: boolean;
    jobId?: string;
    status?: string;
    error?: string;
    statusCode?: number;
  }> {
    try {
      this.assertAgentAuthenticated(agentAuthToken);
    } catch (e: any) {
      return { success: false, authorized: false, error: e.message, statusCode: 401 };
    }

    const job = await this.getJob(req.jobId);
    if (!job) {
      return { success: false, authorized: false, error: 'Job not found.', statusCode: 404 };
    }

    if (job.tenantId !== this.defaultTenantId) {
      return { success: false, authorized: false, error: 'Tenant mismatch.', statusCode: 403 };
    }

    if (!job.claimedByAgentId || job.claimedByAgentId !== req.agentId) {
      return { success: false, authorized: false, error: 'Agent ownership mismatch: job was claimed by a different agent.', statusCode: 403 };
    }

    // Validate lease token and expiry BEFORE checking idempotent replay or state transitions.
    // Invalid or expired leases must never receive a 200 acknowledgement.
    const now = Date.now();
    const candidateHash = await sha256Hex(req.leaseToken);
    if (this.db) {
      const row = await this.db.prepare('SELECT lease_token, lease_expires_at FROM print_jobs WHERE id = ?').bind(req.jobId).first();
      if (!row || !row.lease_token || row.lease_token !== candidateHash) {
        return { success: false, authorized: false, error: 'Invalid lease token.', statusCode: 403 };
      }
      if (row.lease_expires_at && row.lease_expires_at < now) {
        return { success: false, authorized: false, error: 'Job lease has expired.', statusCode: 403 };
      }
    } else {
      const storedHash = this.leaseHashes.get(req.jobId);
      if (!storedHash || storedHash !== candidateHash) {
        return { success: false, authorized: false, error: 'Invalid lease token.', statusCode: 403 };
      }
      if (job.leaseExpiresAt && job.leaseExpiresAt < now) {
        return { success: false, authorized: false, error: 'Job lease has expired.', statusCode: 403 };
      }
    }

    const validNextStates = ALLOWED_STATUS_TRANSITIONS[job.status] || [];
    if (!validNextStates.includes(req.status)) {
      // Idempotent replay: return success:true, authorized:false, replayed:true so the gateway NEVER treats a replay as fresh handoff authorization.
      if (job.status === req.status) {
        return {
          success: true,
          authorized: false,
          replayed: true,
          jobId: req.jobId,
          status: job.status
        };
      }
      return { success: false, authorized: false, error: `Invalid state transition from '${job.status}' to '${req.status}'.`, statusCode: 409 };
    }

    const isTerminal = req.status === 'completed' || req.status === 'failed';
    const completedAt = isTerminal ? now : null;

    if (this.db) {
      const upd = await this.db.prepare(`
        UPDATE print_jobs
        SET status = ?, status_message = ?, updated_at = ?, completed_at = COALESCE(?, completed_at)
        WHERE id = ? AND status = ? AND claimed_by_agent_id = ? AND lease_token = ?
      `).bind(req.status, req.statusMessage ?? null, now, completedAt, req.jobId, job.status, req.agentId, candidateHash).run();
      const changed = upd?.meta?.changes ?? upd?.changes ?? 0;
      if (changed === 0) {
        return { success: false, authorized: false, error: 'Atomic state transition failed: job state or lease changed concurrently.', statusCode: 409 };
      }
    } else {
      job.status = req.status;
      job.statusMessage = req.statusMessage;
      job.updatedAt = now;
      if (completedAt) job.completedAt = completedAt;
    }

    // Do NOT delete R2/storage immediately on terminal state; terminal documents are retained for 48 minutes before cleanupExpired() deletes them.
    return {
      success: true,
      authorized: true,
      replayed: false,
      jobId: req.jobId,
      status: req.status
    };
  }

  async reconcileJobOutcome(
    req: { jobId: string; agentId: string; leaseToken: string; outcome: 'completed' | 'failed'; statusMessage?: string },
    agentAuthToken?: string | null
  ): Promise<{ success: boolean; reconciled?: boolean; jobId?: string; status?: string; error?: string; statusCode?: number }> {
    try {
      this.assertAgentAuthenticated(agentAuthToken);
    } catch (e: any) {
      return { success: false, error: e.message, statusCode: 401 };
    }

    const job = await this.getJob(req.jobId);
    if (!job) return { success: false, error: 'Job not found.', statusCode: 404 };
    if (!job.claimedByAgentId || job.claimedByAgentId !== req.agentId) {
      return { success: false, error: 'Agent ownership mismatch.', statusCode: 403 };
    }

    const candidateHash = await sha256Hex(req.leaseToken);
    if (this.db) {
      const row = await this.db.prepare('SELECT lease_token FROM print_jobs WHERE id = ?').bind(req.jobId).first();
      if (!row || !row.lease_token || row.lease_token !== candidateHash) {
        return { success: false, error: 'Invalid lease token for reconciliation.', statusCode: 403 };
      }
    } else {
      const storedHash = this.leaseHashes.get(req.jobId);
      if (!storedHash || storedHash !== candidateHash) {
        return { success: false, error: 'Invalid lease token for reconciliation.', statusCode: 403 };
      }
    }

    if (job.status === req.outcome) {
      return { success: true, reconciled: false, jobId: req.jobId, status: job.status };
    }
    if (job.status !== 'spooling') {
      return { success: false, error: `Cannot reconcile job in '${job.status}' state.`, statusCode: 409 };
    }

    const now = Date.now();
    const reconciledMsg = `[RECONCILED_FROM_GATEWAY] ${req.statusMessage || 'Outcome reconciled after lost acknowledgement.'}`;
    if (this.db) {
      const upd = await this.db.prepare(`
        UPDATE print_jobs
        SET status = ?, status_message = ?, completed_at = ?, updated_at = ?
        WHERE id = ? AND status = 'spooling' AND claimed_by_agent_id = ? AND lease_token = ?
      `).bind(req.outcome, reconciledMsg, now, now, req.jobId, req.agentId, candidateHash).run();
      const changed = upd?.meta?.changes ?? upd?.changes ?? 0;
      if (changed === 0) {
        return { success: false, error: 'Reconciliation raced with another state transition.', statusCode: 409 };
      }
      await this.db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, event_type, job_id, actor, details, created_at)
        VALUES (?, ?, 'gateway_reconcile_outcome', ?, ?, ?, ?)
      `).bind(`aud_${crypto.randomUUID().slice(0, 12)}`, job.tenantId, req.jobId, req.agentId, `Reconciled spooling -> ${req.outcome}`, now).run().catch(() => {});
    } else {
      job.status = req.outcome;
      job.statusMessage = reconciledMsg;
      job.completedAt = now;
      job.updatedAt = now;
    }

    return { success: true, reconciled: true, jobId: req.jobId, status: req.outcome };
  }

  async cleanupExpired(maxAgeMs = PENDING_MAX_RETENTION_MS): Promise<{ cleanedJobsCount: number; deletedDocumentsCount: number }> {
    const now = Date.now();
    const pendingCutoff = now - maxAgeMs;
    const terminalDocCutoff = now - TERMINAL_DOC_RETENTION_MS;
    const historyCutoff = now - HISTORY_AUDIT_RETENTION_MS;
    let cleanedJobsCount = 0;
    let deletedDocumentsCount = 0;

    if (this.db) {
      // 1. Delete R2 documents for completed/failed/cancelled/expired jobs after 48 minutes (keep history row until 48h).
      // Set document_deleted_at ONLY after confirmed R2 deletion (r2_storage_key is NOT NULL in 0001_init.sql).
      const terminalDocs = await this.db.prepare(`
        SELECT id, r2_storage_key FROM print_jobs
        WHERE status IN ('completed', 'failed', 'cancelled', 'expired')
          AND document_deleted_at IS NULL
          AND COALESCE(completed_at, updated_at, created_at) < ?
      `).bind(terminalDocCutoff).all();

      for (const row of terminalDocs.results ?? []) {
        if (this.r2 && row.r2_storage_key) {
          try {
            await this.r2.delete(row.r2_storage_key);
            await this.db.prepare(`
              UPDATE print_jobs SET document_deleted_at = ?
              WHERE id = ? AND status IN ('completed', 'failed', 'cancelled', 'expired')
            `).bind(now, row.id).run();
            deletedDocumentsCount++;
          } catch (e) {
            console.error('R2 terminal doc cleanup error:', e);
          }
        }
      }

      // 2. Delete expired pending jobs (>48h) and old terminal history (>48h AND >=48m after terminal transition).
      // NEVER delete active (claimed/rendering/spooling) jobs, and NEVER delete a DB row if R2 deletion fails.
      const expiredJobs = await this.db.prepare(`
        SELECT id, r2_storage_key, status, document_deleted_at FROM print_jobs
        WHERE (status = 'pending' AND created_at < ?)
           OR (status IN ('completed', 'failed', 'cancelled', 'expired')
               AND created_at < ?
               AND COALESCE(completed_at, updated_at, created_at) < ?)
      `).bind(pendingCutoff, historyCutoff, terminalDocCutoff).all();

      for (const row of expiredJobs.results ?? []) {
        if (row.status === 'pending') {
          // Atomically transition pending -> expired BEFORE touching R2 so a concurrent claim wins cleanly
          const expUpd = await this.db.prepare(`
            UPDATE print_jobs SET status = 'expired', completed_at = ?, updated_at = ?
            WHERE id = ? AND status = 'pending' AND created_at < ?
          `).bind(now, now, row.id, pendingCutoff).run();
          const expChanged = expUpd?.meta?.changes ?? expUpd?.changes ?? 0;
          if (expChanged === 0) {
            continue; // Another worker claimed or cancelled this job concurrently; do NOT delete storage
          }
        }

        let storageCleared = Boolean(row.document_deleted_at) || !row.r2_storage_key;
        if (!row.document_deleted_at && this.r2 && row.r2_storage_key) {
          try {
            await this.r2.delete(row.r2_storage_key);
            deletedDocumentsCount++;
            storageCleared = true;
          } catch (e) {
            console.error('R2 expired job cleanup error:', e);
            // Job is already marked 'expired' (non-claimable) with document_deleted_at NULL for durable retry
          }
        }
        if (storageCleared) {
          const del = await this.db.prepare(`
            DELETE FROM print_jobs
            WHERE id = ? AND status IN ('completed', 'failed', 'cancelled', 'expired')
          `).bind(row.id).run();
          if ((del?.meta?.changes ?? del?.changes ?? 1) > 0) {
            cleanedJobsCount++;
          }
        }
      }

      // 3. Delete operational audit logs older than 48 hours (never deletes staff_users, printers, or system_settings)
      try {
        await this.db.prepare('DELETE FROM audit_logs WHERE created_at < ?').bind(historyCutoff).run();
      } catch (e) {
        console.error('Audit log cleanup error:', e);
      }

      return { cleanedJobsCount, deletedDocumentsCount };
    }

    for (const [id, job] of this.jobs.entries()) {
      const isActive = job.status === 'claimed' || job.status === 'rendering' || job.status === 'spooling';
      if (isActive) continue;

      const isTerminal = job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled' || job.status === 'expired';
      const terminalRefTime = job.completedAt ?? job.updatedAt ?? job.createdAt;

      if (isTerminal && job.r2StorageKey && terminalRefTime < terminalDocCutoff) {
        try {
          if (this.storage.delete(job.r2StorageKey)) {
            deletedDocumentsCount++;
          }
          job.r2StorageKey = '';
        } catch (e) {
          console.error('In-memory storage terminal cleanup error:', e);
        }
      }

      const pendingExpired = job.status === 'pending' && job.createdAt < pendingCutoff;
      const historyExpired = isTerminal && job.createdAt < historyCutoff && terminalRefTime < terminalDocCutoff;

      if (pendingExpired || historyExpired) {
        let storageCleared = !job.r2StorageKey;
        if (job.r2StorageKey) {
          try {
            if (this.storage.delete(job.r2StorageKey)) {
              deletedDocumentsCount++;
            }
            job.r2StorageKey = '';
            storageCleared = true;
          } catch (e) {
            console.error('In-memory storage expired cleanup error:', e);
            if (job.status === 'pending') {
              job.status = 'expired';
              job.completedAt = now;
              job.updatedAt = now;
            }
          }
        }
        if (storageCleared) {
          this.leaseHashes.delete(id);
          this.receiptTokens.delete(id);
          this.jobs.delete(id);
          cleanedJobsCount++;
        }
      }
    }
    return { cleanedJobsCount, deletedDocumentsCount };
  }

  // ---- Phase 3.1 Batch 2: Staff Management, Gateway Heartbeat & History ----

  private toPublicStaffUser(u: StaffUser & { passwordHash: string; passwordSalt: string; tokenVersion: number; tenantId: string }): StaffUser {
    const { passwordHash: _h, passwordSalt: _s, tokenVersion: _v, tenantId: _t, ...pub } = u;
    return pub;
  }

  async createStaffUser(params: {
    staffId: string;
    displayName: string;
    email: string;
    role: Exclude<UserRole, 'guest'>;
    tempPassword: string;
    maxCopiesLimit?: number;
    actorRole?: UserRole;
  }): Promise<{ success: boolean; user?: StaffUser; error?: string }> {
    const staffId = params.staffId?.trim();
    if (!staffId || !/^[a-zA-Z0-9._-]+$/.test(staffId)) {
      return { success: false, error: 'Invalid staff ID. Use alphanumeric characters, dots, underscores, or hyphens.' };
    }
    if (!params.tempPassword || params.tempPassword.length < 8) {
      return { success: false, error: 'Temporary password must be at least 8 characters.' };
    }
    // Prevent privilege escalation: only super_admin can create super_admin accounts
    if (params.role === 'super_admin' && params.actorRole !== 'super_admin') {
      return { success: false, error: 'Forbidden: Only a Super Admin can create Super Admin accounts.' };
    }
    const maxCopies = Math.min(Math.max(Number.isInteger(params.maxCopiesLimit) ? params.maxCopiesLimit! : 50, 1), 99);
    const { hash, salt } = await hashPasswordPbkdf2(params.tempPassword);
    const now = Date.now();
    const id = generateSecureToken('stf');

    const record: StaffUser & { passwordHash: string; passwordSalt: string; tokenVersion: number; tenantId: string } = {
      id,
      tenantId: this.defaultTenantId,
      staffId,
      displayName: (params.displayName || staffId).trim().slice(0, 120),
      email: (params.email || `${staffId}@office.local`).trim().toLowerCase(),
      role: params.role,
      passwordHash: hash,
      passwordSalt: salt,
      mustChangePassword: true,
      isActive: true,
      maxCopiesLimit: maxCopies,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    };

    if (this.db) {
      await this.db.prepare(`
        INSERT INTO staff_users (
          id, tenant_id, staff_id, display_name, email, role,
          password_hash, password_salt, must_change_password, is_active,
          max_copies_limit, token_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 1, ?, ?)
      `).bind(
        record.id, record.tenantId, record.staffId, record.displayName, record.email,
        record.role, record.passwordHash, record.passwordSalt, record.maxCopiesLimit, now, now
      ).run();
    } else {
      for (const existing of this.staffUsers.values()) {
        if (existing.staffId.toLowerCase() === staffId.toLowerCase()) {
          return { success: false, error: `Staff ID '${staffId}' already exists.` };
        }
      }
      this.staffUsers.set(id, record);
    }

    return { success: true, user: this.toPublicStaffUser(record) };
  }

  async staffLogin(staffId: string, password: string): Promise<{ success: boolean; token?: string; mustChangePassword?: boolean; user?: StaffUser; error?: string }> {
    let record: (StaffUser & { passwordHash: string; passwordSalt: string; tokenVersion: number; tenantId: string }) | undefined;
    if (this.db) {
      const row = await this.db.prepare('SELECT * FROM staff_users WHERE staff_id = ?').bind(staffId).first();
      if (row) {
        record = {
          id: row.id,
          tenantId: row.tenant_id,
          staffId: row.staff_id,
          displayName: row.display_name,
          email: row.email,
          role: row.role,
          passwordHash: row.password_hash,
          passwordSalt: row.password_salt,
          mustChangePassword: Boolean(row.must_change_password),
          isActive: Boolean(row.is_active),
          maxCopiesLimit: row.max_copies_limit,
          tokenVersion: row.token_version,
          lastLoginAt: row.last_login_at ?? undefined,
          lastActiveAt: row.last_active_at ?? undefined,
          createdAt: row.created_at,
          updatedAt: row.updated_at
        };
      }
    } else {
      record = Array.from(this.staffUsers.values()).find(u => u.staffId === staffId);
    }

    if (!record || !record.isActive) {
      return { success: false, error: 'Invalid credentials or account deactivated.' };
    }

    const ok = await verifyPasswordPbkdf2(password, record.passwordHash, record.passwordSalt);
    if (!ok) {
      return { success: false, error: 'Invalid credentials.' };
    }

    const now = Date.now();
    record.lastLoginAt = now;
    record.lastActiveAt = now;
    if (this.db) {
      await this.db.prepare('UPDATE staff_users SET last_login_at = ?, last_active_at = ?, updated_at = ? WHERE id = ?')
        .bind(now, now, now, record.id).run();
    }

    const isAdmin = record.role === 'admin' || record.role === 'super_admin';
    const token = await this.createSessionToken(record.staffId, record.email, isAdmin, record.tokenVersion);
    return {
      success: true,
      token,
      mustChangePassword: record.mustChangePassword,
      user: this.toPublicStaffUser(record)
    };
  }

  async changeStaffPassword(staffId: string, currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
    if (!newPassword || newPassword.length < 8) {
      return { success: false, error: 'New password must be at least 8 characters.' };
    }
    const loginCheck = await this.staffLogin(staffId, currentPassword);
    if (!loginCheck.success || !loginCheck.user) {
      return { success: false, error: 'Current password is incorrect.' };
    }
    const { hash, salt } = await hashPasswordPbkdf2(newPassword);
    const now = Date.now();
    if (this.db) {
      await this.db.prepare(`
        UPDATE staff_users
        SET password_hash = ?, password_salt = ?, must_change_password = 0, token_version = token_version + 1, updated_at = ?
        WHERE staff_id = ?
      `).bind(hash, salt, now, staffId).run();
    } else {
      const rec = Array.from(this.staffUsers.values()).find(u => u.staffId === staffId);
      if (rec) {
        rec.passwordHash = hash;
        rec.passwordSalt = salt;
        rec.mustChangePassword = false;
        rec.tokenVersion += 1;
        rec.updatedAt = now;
      }
    }
    return { success: true };
  }

  async revokeStaffSessions(id: string): Promise<{ success: boolean; error?: string }> {
    const now = Date.now();
    if (this.db) {
      await this.db.prepare('UPDATE staff_users SET token_version = token_version + 1, updated_at = ? WHERE id = ?')
        .bind(now, id).run();
      return { success: true };
    }
    const rec = this.staffUsers.get(id);
    if (!rec) return { success: false, error: 'Staff user not found.' };
    rec.tokenVersion += 1;
    rec.updatedAt = now;
    return { success: true };
  }

  async listStaffUsers(): Promise<StaffUser[]> {
    if (this.db) {
      const rows = await this.db.prepare('SELECT * FROM staff_users WHERE tenant_id = ? ORDER BY created_at DESC').bind(this.defaultTenantId).all();
      return (rows.results || []).map((row: any) => ({
        id: row.id,
        staffId: row.staff_id,
        displayName: row.display_name,
        email: row.email,
        role: row.role,
        mustChangePassword: Boolean(row.must_change_password),
        isActive: Boolean(row.is_active),
        maxCopiesLimit: row.max_copies_limit,
        lastLoginAt: row.last_login_at ?? undefined,
        lastActiveAt: row.last_active_at ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }));
    }
    return Array.from(this.staffUsers.values()).map(u => this.toPublicStaffUser(u));
  }

  async recordGatewayHeartbeat(params: {
    agentId: string;
    hostname: string;
    osVersion: string;
    printers: Array<{ id: string; name?: string; isOnline: boolean }>;
  }, agentAuthToken?: string | null): Promise<{ success: boolean }> {
    this.assertAgentAuthenticated(agentAuthToken);
    const now = Date.now();
    const record: GatewayStatus = {
      agentId: params.agentId,
      tenantId: this.defaultTenantId,
      hostname: params.hostname,
      osVersion: params.osVersion,
      status: 'online',
      printers: params.printers || [],
      lastSeenAt: now,
      updatedAt: now
    };
    if (this.db) {
      await this.db.prepare(`
        INSERT INTO gateway_heartbeats (agent_id, tenant_id, hostname, os_version, status, printers_json, last_seen_at, updated_at)
        VALUES (?, ?, ?, ?, 'online', ?, ?, ?)
        ON CONFLICT(agent_id) DO UPDATE SET
          hostname=excluded.hostname, os_version=excluded.os_version,
          status='online', printers_json=excluded.printers_json,
          last_seen_at=excluded.last_seen_at, updated_at=excluded.updated_at
      `).bind(record.agentId, record.tenantId, record.hostname, record.osVersion, JSON.stringify(record.printers), now, now).run();
    } else {
      this.gateways.set(record.agentId, record);
    }
    return { success: true };
  }

  async getGatewayStatuses(staleThresholdMs = 5 * 60 * 1000): Promise<GatewayStatus[]> {
    const now = Date.now();
    const markStatus = (g: GatewayStatus): GatewayStatus => ({
      ...g,
      status: now - g.lastSeenAt <= staleThresholdMs ? 'online' : 'offline'
    });
    if (this.db) {
      const rows = await this.db.prepare('SELECT * FROM gateway_heartbeats WHERE tenant_id = ?').bind(this.defaultTenantId).all();
      return (rows.results || []).map((row: any) => markStatus({
        agentId: row.agent_id,
        tenantId: row.tenant_id,
        hostname: row.hostname,
        osVersion: row.os_version,
        status: 'online',
        printers: JSON.parse(row.printers_json || '[]'),
        lastSeenAt: row.last_seen_at,
        updatedAt: row.updated_at
      }));
    }
    return Array.from(this.gateways.values()).map(markStatus);
  }

  async getPrintHistory(filters?: { status?: string; role?: string; printerId?: string; query?: string; userId?: string }): Promise<PrintJob[]> {
    const jobs = await this.getAdminQueue(this.defaultTenantId);
    const q = filters?.query?.trim().toLowerCase();
    return jobs.filter(j => {
      if (filters?.status && j.status !== filters.status) return false;
      if (filters?.role && (j.userRole || 'guest') !== filters.role) return false;
      if (filters?.printerId && j.printerId !== filters.printerId) return false;
      if (filters?.userId && j.userId !== filters.userId) return false;
      if (q) {
        const hay = `${j.id} ${j.employeeName || ''} ${j.originalFileName} ${j.printerName} ${j.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  exportHistoryCsv(jobs: PrintJob[]): string {
    // Neutralize CSV formula injection (Excel/Sheets) by prefixing leading =, +, -, @ with '
    const esc = (v: unknown): string => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['job_id', 'user_id', 'user_role', 'display_name', 'filename', 'format', 'size_bytes', 'printer_id', 'copies', 'status', 'created_at', 'completed_at'];
    const rows = jobs.map(j => [
      j.id, j.userId, j.userRole || 'guest', j.employeeName || '', j.originalFileName,
      j.fileFormat, j.fileSizeBytes, j.printerId, j.settings?.copies ?? 1, j.status,
      new Date(j.createdAt).toISOString(), j.completedAt ? new Date(j.completedAt).toISOString() : ''
    ].map(esc).join(','));
    return [header.join(','), ...rows].join('\n');
  }

  getFileBytes(storageKey: string): Uint8Array | undefined {
    return this.storage.get(storageKey);
  }
}

/**
 * Cloudflare Worker fetch & scheduled entrypoint
 */
let cachedDevApi: PrintBridgeApi | null = null;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Serve /admin route to admin.html if ASSETS binding exists
    if (url.pathname === '/admin' && env.ASSETS) {
      return await env.ASSETS.fetch(new Request(new URL('/admin.html', request.url), request));
    }

    if (!url.pathname.startsWith('/api') && env.ASSETS) {
      return await env.ASSETS.fetch(request);
    }

    const isProd = env.ENVIRONMENT === 'production';
    const isStaging = env.ENVIRONMENT === 'staging';
    let api: PrintBridgeApi;
    if (isProd || isStaging || env.DB) {
      api = new PrintBridgeApi({
        apiKey: env.GATEWAY_API_KEY,
        employeeSecret: env.EMPLOYEE_AUTH_SECRET,
        adminPassword: env.ADMIN_PASSWORD,
        cfAccessAud: env.CF_ACCESS_AUD,
        cfAccessTeamDomain: env.CF_ACCESS_TEAM_DOMAIN,
        tenantId: env.DEFAULT_TENANT_ID,
        db: env.DB,
        r2: env.STORAGE,
        isProduction: isProd,
        isStaging,
        allowGuestInProduction: (env as any).GUEST_PRINTING_ENABLED === 'true'
      });
    } else {
      if (!cachedDevApi) {
        cachedDevApi = new PrintBridgeApi({
          apiKey: env.GATEWAY_API_KEY,
          employeeSecret: env.EMPLOYEE_AUTH_SECRET,
          adminPassword: env.ADMIN_PASSWORD,
          cfAccessAud: env.CF_ACCESS_AUD,
          cfAccessTeamDomain: env.CF_ACCESS_TEAM_DOMAIN,
          tenantId: env.DEFAULT_TENANT_ID,
          isProduction: false
        });
      }
      api = cachedDevApi;
    }

    const reqOrigin = request.headers.get('Origin') || '';
    const allowedList = (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const corsOrigin = allowedList.length > 0
      ? (allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0])
      : (isProd ? 'null' : '*');

    const headers = {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': corsOrigin,
      'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Agent-Key, Cf-Access-Jwt-Assertion, Cf-Access-Authenticated-User-Email'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers });
    }

    try {
      // Admin Login: Username 'admin123' + password
      if (url.pathname === '/api/admin/login' && request.method === 'POST') {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const bucket = `admin_login:${clientIp}`;
        if (!(await api.checkRateLimit(bucket, 10, 15 * 60 * 1000))) {
          return new Response(JSON.stringify({ success: false, error: 'Too many failed login attempts. Please wait 15 minutes.' }), { status: 429, headers });
        }
        const body: any = await request.json();
        const res = await api.adminLogin(body.username, body.password);
        if (!res.success) await api.recordRateLimitHit(bucket, 'admin_login_failed');
        return new Response(JSON.stringify(res), {
          status: res.success ? 200 : 401,
          headers
        });
      }

      // Legacy/Employee session exchange with PIN
      if (url.pathname === '/api/auth/session' && request.method === 'POST') {
        const body: any = await request.json();
        const res = await api.exchangeSession(body.passkey);
        return new Response(JSON.stringify(res), {
          status: res.success ? 200 : 401,
          headers
        });
      }

      if (url.pathname === '/api/printers' && request.method === 'GET') {
        return new Response(JSON.stringify(api.getPrinters()), { headers });
      }

      // Submit print job:
      // Supports Public Guest Submission (requires only guestName) OR authenticated employee
      if (url.pathname === '/api/jobs' && request.method === 'POST') {
        const body: any = await request.json();
        if (typeof body?.fileBase64 !== 'string' || body.fileBase64.length === 0) {
          return new Response(JSON.stringify({ error: 'Missing file payload.' }), { status: 400, headers });
        }
        // Reject oversized base64 payloads before decoding (base64 is ~4/3 of binary size)
        const maxBase64Len = Math.ceil(MAX_FILE_SIZE_BYTES * 4 / 3) + 16;
        if (body.fileBase64.length > maxBase64Len) {
          return new Response(JSON.stringify({ error: `File size exceeds maximum allowed limit (${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB).` }), { status: 413, headers });
        }
        let fileBytes: Uint8Array;
        try {
          const decoded = atob(body.fileBase64);
          fileBytes = Uint8Array.from(decoded, c => c.charCodeAt(0));
        } catch {
          return new Response(JSON.stringify({ error: 'Invalid base64 file payload.' }), { status: 400, headers });
        }

        let tenantId = env.DEFAULT_TENANT_ID || 'dtc-office';
        let userId = 'guest_user';
        let userEmail = 'guest@office.local';
        let guestName = typeof body.guestName === 'string' ? body.guestName.trim() : '';
        let isAuthenticated = false;

        const deviceToken = request.headers.get('X-Device-Token')?.trim();
        if (deviceToken) {
          if (!env.DB) {
            return new Response(JSON.stringify({ error: 'Device authentication unavailable.' }), { status: 503, headers });
          }
          const tokenHash = await sha256Hex(deviceToken);
          const devRow: any = await env.DB.prepare(
            'SELECT id, tenant_id, employee_name, printer_id, is_revoked FROM enrolled_devices WHERE token_hash = ?'
          ).bind(tokenHash).first();
          if (!devRow || Number(devRow.is_revoked) === 1) {
            return new Response(JSON.stringify({ error: 'Invalid or revoked device credential.' }), { status: 401, headers });
          }
          if (body.printerId && body.printerId !== devRow.printer_id) {
            return new Response(JSON.stringify({ error: 'Device is not authorized for this printer.' }), { status: 403, headers });
          }
          tenantId = devRow.tenant_id;
          userId = `device_${devRow.id}`;
          userEmail = `device-${devRow.id}@connect.local`;
          guestName = devRow.employee_name;
          body.printerId = devRow.printer_id;
          isAuthenticated = true;
        } else {
          // Check if caller provided employee session / Access token
          try {
            const auth = await api.authenticateEmployee(request.headers);
            userId = auth.userId;
            userEmail = auth.userEmail;
            tenantId = auth.tenantId;
            isAuthenticated = true;
            if (!guestName) guestName = auth.userId;
          } catch {
            // Public Guest Printing: name is required to identify print job
            if (!guestName) {
              return new Response(JSON.stringify({ error: 'Name is required to submit a print job.' }), {
                status: 400,
                headers
              });
            }
          }
        }

        if (!isAuthenticated) {
          const qSettings = await api.getQueueSettings();
          if (!qSettings.guestPrintingEnabled) {
            return new Response(JSON.stringify({ error: 'Guest printing is disabled. Please sign in with your Staff ID.' }), {
              status: 403,
              headers
            });
          }
        }

        // Optional Cloudflare Turnstile bot protection for public guest uploads
        if (!isAuthenticated && env.TURNSTILE_SECRET_KEY) {
          const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
          if (!turnstileToken) {
            return new Response(JSON.stringify({ error: 'Verification challenge required.' }), { status: 403, headers });
          }
          try {
            const formData = new URLSearchParams();
            formData.append('secret', env.TURNSTILE_SECRET_KEY);
            formData.append('response', turnstileToken);
            const remoteIp = request.headers.get('CF-Connecting-IP');
            if (remoteIp) formData.append('remoteip', remoteIp);
            const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
              method: 'POST',
              body: formData
            });
            const verifyJson: any = verifyRes.ok ? await verifyRes.json() : null;
            if (!verifyJson?.success) {
              return new Response(JSON.stringify({ error: 'Verification challenge failed.' }), { status: 403, headers });
            }
          } catch {
            return new Response(JSON.stringify({ error: 'Verification service unavailable.' }), { status: 503, headers });
          }
        }

        const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
        let requestFingerprint = '';
        let reservedIdempotency = false;
        if (idempotencyKey && env.DB) {
          const normSettings = body.settings ? JSON.stringify({
            copies: Number(body.settings.copies) || 1,
            pageRange: String(body.settings.pageRange || 'all'),
            duplex: String(body.settings.duplex || 'simplex'),
            orientation: String(body.settings.orientation || 'portrait'),
            paperSize: String(body.settings.paperSize || 'a4'),
            colorMode: String(body.settings.colorMode || 'grayscale')
          }) : '{}';
          requestFingerprint = await sha256Hex(`${userId}|${body.printerId || ''}|${normSettings}|${body.fileBase64}`);
          const nowSec = Math.floor(Date.now() / 1000);
          const reserveRes = await env.DB.prepare(
            "INSERT OR IGNORE INTO job_idempotency_keys (tenant_id, idempotency_key, payload_sha256, job_id, created_at) VALUES (?, ?, ?, 'reserved', ?)"
          ).bind(tenantId, idempotencyKey, requestFingerprint, nowSec).run();

          if ((reserveRes.meta?.changes ?? 0) === 1) {
            reservedIdempotency = true;
          } else {
            const existingIdem: any = await env.DB.prepare(
              'SELECT payload_sha256, job_id FROM job_idempotency_keys WHERE tenant_id = ? AND idempotency_key = ?'
            ).bind(tenantId, idempotencyKey).first();
            if (!existingIdem) {
              return new Response(JSON.stringify({ error: 'Idempotency conflict; please retry.' }), { status: 409, headers });
            }
            if (existingIdem.payload_sha256 !== requestFingerprint) {
              return new Response(JSON.stringify({ error: 'Idempotency key reused with different document or print settings.' }), {
                status: 409,
                headers
              });
            }
            if (existingIdem.job_id === 'reserved') {
              return new Response(JSON.stringify({ error: 'Identical submission already in progress; please retry shortly.' }), {
                status: 409,
                headers
              });
            }
            const existingJob: any = await env.DB.prepare(
              'SELECT id, status, original_filename, printer_id, tenant_id FROM print_jobs WHERE id = ?'
            ).bind(existingIdem.job_id).first();
            return new Response(JSON.stringify({
              success: true,
              idempotentReplay: true,
              job: existingJob
                ? { id: existingJob.id, status: existingJob.status, filename: existingJob.original_filename, printerId: existingJob.printer_id, tenantId: existingJob.tenant_id }
                : { id: existingIdem.job_id }
            }), { status: 200, headers });
          }
        }

        let res: any;
        try {
          res = await api.createJob({
            tenantId,
            userId,
            userEmail,
            guestName,
            printerId: body.printerId,
            filename: body.filename,
            fileBytes,
            settings: body.settings
          });
        } catch (err) {
          if (reservedIdempotency && env.DB) {
            await env.DB.prepare('DELETE FROM job_idempotency_keys WHERE tenant_id = ? AND idempotency_key = ? AND job_id = ?')
              .bind(tenantId, idempotencyKey, 'reserved').run();
          }
          throw err;
        }

        if (reservedIdempotency && env.DB) {
          if (res.success && res.job) {
            await env.DB.prepare(
              'UPDATE job_idempotency_keys SET job_id = ? WHERE tenant_id = ? AND idempotency_key = ?'
            ).bind(res.job.id, tenantId, idempotencyKey).run();
          } else {
            await env.DB.prepare(
              'DELETE FROM job_idempotency_keys WHERE tenant_id = ? AND idempotency_key = ? AND job_id = ?'
            ).bind(tenantId, idempotencyKey, 'reserved').run();
          }
        }

        const responsePayload = res.job
          ? { ...res, job: toPublicJobResponse(res.job) }
          : res;

        return new Response(JSON.stringify(responsePayload), {
          status: res.success ? 201 : 400,
          headers
        });
      }

      // PrintBridge Connect — Device Enrollment, Listing & Revocation (Milestone 3)
      if (url.pathname === '/api/admin/devices/pairing-code' && request.method === 'POST') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        if (!env.DB) return new Response(JSON.stringify({ error: 'Database unavailable.' }), { status: 503, headers });
        const body: any = await request.json().catch(() => ({}));
        const printerId = typeof body.printerId === 'string' && body.printerId.trim() ? body.printerId.trim() : 'mock-printer-test';
        const ttlSeconds = Math.min(Math.max(Number(body.ttlSeconds) || 900, 60), 86400);
        const pairingCode = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
        const codeHash = await sha256Hex(pairingCode);
        const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
        await env.DB.prepare(
          'INSERT INTO device_pairing_codes (code_hash, tenant_id, printer_id, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)'
        ).bind(codeHash, authContext.tenantId, printerId, expiresAt).run();
        return new Response(JSON.stringify({
          success: true,
          pairingCode,
          tenantId: authContext.tenantId,
          printerId,
          expiresAt
        }), { status: 201, headers });
      }

      if (url.pathname === '/api/devices/enroll' && request.method === 'POST') {
        if (!env.DB) return new Response(JSON.stringify({ error: 'Database unavailable.' }), { status: 503, headers });
        const body: any = await request.json().catch(() => ({}));
        const pairingCode = typeof body.pairingCode === 'string' ? body.pairingCode.trim().toUpperCase() : '';
        const employeeName = typeof body.employeeName === 'string' ? body.employeeName.trim() : '';
        if (!pairingCode || !employeeName) {
          return new Response(JSON.stringify({ error: 'pairingCode and employeeName are required.' }), { status: 400, headers });
        }
        const now = Math.floor(Date.now() / 1000);
        const codeHash = await sha256Hex(pairingCode);
        const row: any = await env.DB.prepare(
          'SELECT code_hash, tenant_id, printer_id, expires_at, used_at FROM device_pairing_codes WHERE code_hash = ?'
        ).bind(codeHash).first();
        if (!row) return new Response(JSON.stringify({ error: 'Invalid pairing code.' }), { status: 401, headers });
        if (row.used_at !== null) return new Response(JSON.stringify({ error: 'Pairing code already used.' }), { status: 409, headers });
        if (Number(row.expires_at) <= now) return new Response(JSON.stringify({ error: 'Pairing code expired.' }), { status: 401, headers });

        const markRes = await env.DB.prepare(
          'UPDATE device_pairing_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?'
        ).bind(now, codeHash, now).run();
        if ((markRes.meta?.changes ?? 0) === 0) {
          return new Response(JSON.stringify({ error: 'Pairing code expired or already used.' }), { status: 409, headers });
        }

        const deviceId = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const deviceToken = `pbd_${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`;
        const tokenHash = await sha256Hex(deviceToken);
        await env.DB.prepare(
          'INSERT INTO enrolled_devices (id, tenant_id, employee_name, printer_id, token_hash, is_revoked, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)'
        ).bind(deviceId, row.tenant_id, employeeName, row.printer_id, tokenHash, now).run();

        return new Response(JSON.stringify({
          success: true,
          deviceId,
          deviceToken,
          employeeName,
          tenantId: row.tenant_id,
          printerId: row.printer_id
        }), { status: 201, headers });
      }

      if (url.pathname === '/api/admin/devices' && request.method === 'GET') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        if (!env.DB) return new Response(JSON.stringify({ error: 'Database unavailable.' }), { status: 503, headers });
        const listRes = await env.DB.prepare(
          'SELECT id, tenant_id, employee_name, printer_id, is_revoked, created_at, revoked_at FROM enrolled_devices WHERE tenant_id = ? ORDER BY created_at DESC'
        ).bind(authContext.tenantId).all();
        return new Response(JSON.stringify({ devices: listRes.results || [] }), { headers });
      }

      if (url.pathname.startsWith('/api/admin/devices/') && url.pathname.endsWith('/revoke') && request.method === 'POST') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        if (!env.DB) return new Response(JSON.stringify({ error: 'Database unavailable.' }), { status: 503, headers });
        const deviceId = url.pathname.replace('/api/admin/devices/', '').replace('/revoke', '');
        const now = Math.floor(Date.now() / 1000);
        await env.DB.prepare(
          'UPDATE enrolled_devices SET is_revoked = 1, revoked_at = ? WHERE id = ? AND tenant_id = ?'
        ).bind(now, deviceId, authContext.tenantId).run();
        return new Response(JSON.stringify({ success: true, deviceId, revokedAt: now }), { headers });
      }

      // Administrative Queue Management endpoints (Protected strictly with Admin Role check)
      if (url.pathname === '/api/admin/queue' && request.method === 'GET') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const queue = await api.getAdminQueue(authContext.tenantId);
        return new Response(JSON.stringify(queue), { headers });
      }

      if (url.pathname.startsWith('/api/admin/queue/') && url.pathname.endsWith('/cancel') && request.method === 'POST') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const jobId = url.pathname.replace('/api/admin/queue/', '').replace('/cancel', '');
        const res = await api.cancelJob(jobId);
        return new Response(JSON.stringify(res), { status: res.success ? 200 : (res.statusCode || 400), headers });
      }

      if (url.pathname === '/api/admin/settings' && request.method === 'GET') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const settings = await api.getQueueSettings();
        return new Response(JSON.stringify(settings), { headers });
      }

      if (url.pathname === '/api/admin/settings' && request.method === 'POST') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const body: any = await request.json();
        await api.setQueueSettings(body);
        const settings = await api.getQueueSettings();
        return new Response(JSON.stringify({ success: true, settings }), { headers });
      }

      // ---- Phase 3.1 Batch 3: Staff, Heartbeat, History & CSV Export HTTP Routes ----

      if (url.pathname === '/api/staff/login' && request.method === 'POST') {
        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
        const bucket = `staff_login:${clientIp}`;
        if (!(await api.checkRateLimit(bucket, 15, 15 * 60 * 1000))) {
          return new Response(JSON.stringify({ success: false, error: 'Too many failed login attempts. Please wait 15 minutes.' }), { status: 429, headers });
        }
        const body: any = await request.json();
        const res = await api.staffLogin(body.staffId, body.password);
        if (!res.success) await api.recordRateLimitHit(bucket, 'staff_login_failed');
        return new Response(JSON.stringify(res), { status: res.success ? 200 : 401, headers });
      }

      if (url.pathname === '/api/staff/change-password' && request.method === 'POST') {
        const body: any = await request.json();
        const res = await api.changeStaffPassword(body.staffId, body.currentPassword, body.newPassword);
        return new Response(JSON.stringify(res), { status: res.success ? 200 : 400, headers });
      }

      if (url.pathname === '/api/staff/me/history' && request.method === 'GET') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const jobs = await api.getPrintHistory({ userId: authContext.userId });
        return new Response(JSON.stringify(jobs.map(toPublicJobResponse)), { headers });
      }

      if (url.pathname === '/api/admin/staff' && request.method === 'GET') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const staff = await api.listStaffUsers();
        return new Response(JSON.stringify(staff), { headers });
      }

      if (url.pathname === '/api/admin/staff' && request.method === 'POST') {
        let authContext: AuthContext;
        try {
          authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const body: any = await request.json();
        const res = await api.createStaffUser({
          staffId: body.staffId,
          displayName: body.displayName,
          email: body.email,
          role: body.role || 'staff',
          tempPassword: body.tempPassword,
          maxCopiesLimit: body.maxCopiesLimit,
          actorRole: authContext.role || 'admin'
        });
        return new Response(JSON.stringify(res), { status: res.success ? 201 : 400, headers });
      }

      if (url.pathname.startsWith('/api/admin/staff/') && url.pathname.endsWith('/revoke-sessions') && request.method === 'POST') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const id = url.pathname.replace('/api/admin/staff/', '').replace('/revoke-sessions', '');
        const res = await api.revokeStaffSessions(id);
        return new Response(JSON.stringify(res), { status: res.success ? 200 : 404, headers });
      }

      if (url.pathname === '/api/agent/heartbeat' && request.method === 'POST') {
        const agentKey = request.headers.get('X-Agent-Key');
        const body: any = await request.json();
        try {
          const res = await api.recordGatewayHeartbeat({
            agentId: body.agentId,
            hostname: body.hostname || body.agentId,
            osVersion: body.osVersion || 'unknown',
            printers: Array.isArray(body.printers) ? body.printers : []
          }, agentKey);
          return new Response(JSON.stringify(res), { headers });
        } catch (e: any) {
          return new Response(JSON.stringify({ error: e.message }), { status: 401, headers });
        }
      }

      if (url.pathname === '/api/admin/gateway-status' && request.method === 'GET') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const statuses = await api.getGatewayStatuses();
        return new Response(JSON.stringify(statuses), { headers });
      }

      if (url.pathname === '/api/admin/history' && request.method === 'GET') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const jobs = await api.getPrintHistory({
          status: url.searchParams.get('status') || undefined,
          role: url.searchParams.get('role') || undefined,
          printerId: url.searchParams.get('printerId') || undefined,
          query: url.searchParams.get('q') || undefined
        });
        return new Response(JSON.stringify(jobs.map(toPublicJobResponse)), { headers });
      }

      if (url.pathname === '/api/admin/history/export' && request.method === 'GET') {
        try {
          const authContext = await api.authenticateEmployee(request.headers);
          if (!authContext.isAdmin) {
            return new Response(JSON.stringify({ error: 'Forbidden: Administrator privileges required.' }), { status: 403, headers });
          }
        } catch (authErr: any) {
          return new Response(JSON.stringify({ error: authErr.message }), { status: 401, headers });
        }
        const jobs = await api.getPrintHistory({
          status: url.searchParams.get('status') || undefined,
          role: url.searchParams.get('role') || undefined,
          printerId: url.searchParams.get('printerId') || undefined,
          query: url.searchParams.get('q') || undefined
        });
        const csv = api.exportHistoryCsv(jobs);
        return new Response(csv, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="printbridge-history.csv"'
          }
        });
      }

      // Query job status:
      // Authorized via either unguessable receiptToken query param (guest receipt) OR employee auth header
      if (url.pathname.startsWith('/api/jobs/') && request.method === 'GET') {
        const jobId = url.pathname.replace('/api/jobs/', '');
        const receiptToken = url.searchParams.get('receiptToken');

        let isAuth = false;
        let tenantId = 'dtc-office';

        if (receiptToken) {
          isAuth = true;
        } else {
          try {
            const auth = await api.authenticateEmployee(request.headers);
            tenantId = auth.tenantId;
            isAuth = true;
          } catch {
            isAuth = false;
          }
        }

        if (!isAuth) {
          return new Response(JSON.stringify({ error: 'Unauthorized: Missing valid receipt token or session.' }), {
            status: 401,
            headers
          });
        }

        const job = await api.getJob(jobId, tenantId, receiptToken || undefined);
        if (!job) {
          return new Response(JSON.stringify({ error: 'Job not found or invalid receipt token.' }), {
            status: 404,
            headers
          });
        }
        return new Response(JSON.stringify(toPublicJobResponse(job)), { headers });
      }

      // Agent claim endpoint
      if (url.pathname === '/api/agent/claim' && request.method === 'POST') {
        const agentKey = request.headers.get('X-Agent-Key');
        const body = (await request.json()) as ClaimJobRequest;
        const res = await api.claimJob(body, agentKey);
        return new Response(JSON.stringify(res), { headers });
      }

      // Agent authenticated document download endpoint
      if (url.pathname.startsWith('/api/agent/jobs/') && url.pathname.endsWith('/download') && request.method === 'GET') {
        const parts = url.pathname.split('/');
        const jobId = parts[parts.length - 2];
        const leaseToken = url.searchParams.get('leaseToken') || '';
        const agentKey = request.headers.get('X-Agent-Key');

        const dlRes = await api.getDocumentPayload(jobId, leaseToken, agentKey);
        if (dlRes.error || !dlRes.fileBytes) {
          return new Response(JSON.stringify({ error: dlRes.error }), {
            status: dlRes.statusCode || 400,
            headers
          });
        }

        const safeDlName = sanitizeFilename(dlRes.filename || 'document') || 'document';
        return new Response(dlRes.fileBytes.buffer as ArrayBuffer, {
          status: 200,
          headers: {
            'Content-Type': dlRes.mimeType || 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${safeDlName}"`
          }
        });
      }

      // Agent update status endpoint
      if (url.pathname === '/api/agent/status' && request.method === 'POST') {
        const agentKey = request.headers.get('X-Agent-Key');
        const body = (await request.json()) as UpdateJobStatusRequest;
        const res = await api.updateJobStatus(body, agentKey);
        return new Response(JSON.stringify(res), {
          status: res.success ? 200 : (res.statusCode || 400),
          headers
        });
      }

      // Agent durable reconciliation endpoint for unresolved post-handoff outcomes
      if (url.pathname === '/api/agent/reconcile' && request.method === 'POST') {
        const agentKey = request.headers.get('X-Agent-Key');
        const body = (await request.json()) as {
          jobId: string;
          agentId: string;
          leaseToken: string;
          outcome: 'completed' | 'failed';
          statusMessage?: string;
        };
        const res = await api.reconcileJobOutcome(body, agentKey);
        return new Response(JSON.stringify(res), {
          status: res.success ? 200 : (res.statusCode || 400),
          headers
        });
      }

      return new Response(JSON.stringify({ error: 'Endpoint not found.' }), { status: 404, headers });
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message }), { status: 500, headers });
    }
  },

  async scheduled(event: any, env: Env, ctx: any): Promise<void> {
    const isProd = env.ENVIRONMENT === 'production';
    const isStaging = env.ENVIRONMENT === 'staging';
    const api = new PrintBridgeApi({
      apiKey: env.GATEWAY_API_KEY,
      db: env.DB,
      r2: env.STORAGE,
      isProduction: isProd,
      isStaging
    });
    const res = await api.cleanupExpired();
    console.log(`[RETENTION_CRON] Cleaned up ${res.cleanedJobsCount} expired print jobs and temporary R2 documents.`);
  }
};

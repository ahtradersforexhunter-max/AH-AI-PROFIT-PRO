import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

const DATA_DIR = path.resolve(process.env.AH_DATA_DIR || path.resolve(process.cwd(), '.data'));
const SECRET_PATH = path.join(DATA_DIR, '.session_secret');
const PIN_STATE_PATH = path.join(DATA_DIR, '.pin_state.json');

function resolveStableSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  try {
    if (fs.existsSync(SECRET_PATH)) {
      const stored = fs.readFileSync(SECRET_PATH, 'utf8').trim();
      if (stored.length >= 32) return stored;
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveStableSessionSecret();
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface SaltedHash {
  salt: string;
  hash: string;
}

function hashSecret(secret: string): SaltedHash {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash };
}

function verifySecret(secret: string, stored: SaltedHash): boolean {
  const derived = crypto.scryptSync(secret, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Initial access PIN defaults to 1100 as required by specification, hashed on server with scrypt.
const initialPin = (process.env.ACCESS_PIN || '1100').trim();
let activePinHash: SaltedHash = hashSecret(initialPin);
let pinConfiguredAt = new Date().toISOString();

try {
  if (!process.env.ACCESS_PIN && fs.existsSync(PIN_STATE_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(PIN_STATE_PATH, 'utf8')) as {
      activePinHash?: SaltedHash;
      pinConfiguredAt?: string;
    };
    if (parsed.activePinHash?.salt && parsed.activePinHash?.hash) {
      activePinHash = parsed.activePinHash;
      if (parsed.pinConfiguredAt) pinConfiguredAt = parsed.pinConfiguredAt;
    }
  }
} catch {
  // Fall back to default PIN if state file unreadable
}

// Admin passcode locked on server (defaults to ADMIN_PASSCODE env or pre-configured AH100+ passcode, hashed with scrypt).
const initialAdminPasscode = (process.env.ADMIN_PASSCODE || 'AH100+').trim();
const activeAdminHash: SaltedHash = hashSecret(initialAdminPasscode);

export function getPinConfiguredAt(): string {
  return pinConfiguredAt;
}

export function updateAccessPin(newPin: string): void {
  activePinHash = hashSecret(newPin);
  pinConfiguredAt = new Date().toISOString();
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      PIN_STATE_PATH,
      JSON.stringify({ activePinHash, pinConfiguredAt }),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // Ignore persistence error
  }
}

export function verifyAccessPin(candidate: string): boolean {
  return verifySecret(candidate, activePinHash);
}

export function isAdminSetupRequired(): boolean {
  return false;
}

export function claimAdminPasscode(_passcode: string): { ok: boolean; error?: string } {
  return { ok: false, error: 'Admin console is passcode-locked on server.' };
}

export function verifyAdminPasscode(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(envPass);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return verifySecret(candidate, activeAdminHash);
}

// Rate limiter for PIN and Admin login attempts
interface RateEntry {
  failures: number;
  lockedUntil: number;
  windowStart: number;
}
const rateMap = new Map<string, RateEntry>();
const MAX_FAILURES = 5;
const LOCK_DURATION_MS = 60 * 1000;

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateMap.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (now - entry.windowStart > 10 * 60 * 1000) {
    rateMap.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordAuthFailure(key: string): { locked: boolean; remaining: number } {
  const now = Date.now();
  const existing = rateMap.get(key);
  if (!existing || now - existing.windowStart > 10 * 60 * 1000) {
    rateMap.set(key, { failures: 1, lockedUntil: 0, windowStart: now });
    return { locked: false, remaining: MAX_FAILURES - 1 };
  }
  existing.failures += 1;
  if (existing.failures >= MAX_FAILURES) {
    existing.lockedUntil = now + LOCK_DURATION_MS;
    return { locked: true, remaining: 0 };
  }
  return { locked: false, remaining: MAX_FAILURES - existing.failures };
}

export function clearAuthFailures(key: string): void {
  rateMap.delete(key);
}

export interface SessionPayload {
  sub: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
  iat: number;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'iat' | 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  session?: SessionPayload;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice('Bearer '.length).trim();
}

const SLIDING_REFRESH_AFTER_MS = 30 * 60 * 1000; // Refresh token every 30 min of active use

export function requireSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid', code: 'SESSION_EXPIRED' });
    return;
  }
  if (Date.now() - session.iat > SLIDING_REFRESH_AFTER_MS) {
    const refreshed = signSessionToken({
      sub: session.sub,
      role: session.role,
      displayName: session.displayName,
    });
    res.setHeader('X-Session-Token', refreshed);
  }
  req.session = session;
  next();
}

export function requireAdminSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireSession(req, res, () => {
    if (req.session?.role !== 'ADMIN') {
      res.status(403).json({ error: 'Admin privileges required' });
      return;
    }
    next();
  });
}

export const REMEMBER_COOKIE_NAME = 'ah_remember';
export const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function generateRememberToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRememberToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return false;
}

export function setRememberCookie(
  req: Request,
  res: Response,
  rawToken: string,
  ttlMs = REMEMBER_TTL_MS
): void {
  const maxAgeSec = Math.max(60, Math.floor(ttlMs / 1000));
  const parts = [
    `${REMEMBER_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearRememberCookie(req: Request, res: Response): void {
  const parts = [
    `${REMEMBER_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

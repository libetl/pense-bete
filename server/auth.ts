import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { one, query } from './db';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;

// scrypt cost parameters (OWASP-recommended baseline: N=2^17 needs 128 MB; 2^15 keeps functions lean)
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [algo, n, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/* ---------- sessions ---------- */

export const SESSION_COOKIE = 'pb_session';
/** Readable by the app (not HttpOnly): only the household name of a guest's previous visit. */
export const LAST_GUEST_COOKIE = 'pb_last_guest';
const RESIDENT_SESSION_DAYS = 90;
/** Guests get a browser-session cookie; the server copy still expires to bound its lifetime. */
const GUEST_SESSION_HOURS = 12;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function createSession(memberId: string, persistent: boolean) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const ttl = persistent ? RESIDENT_SESSION_DAYS * 864e5 : GUEST_SESSION_HOURS * 3600e3;
  await query('INSERT INTO sessions (token_hash, member_id, persistent, created_at, expires_at) VALUES ($1,$2,$3,$4,$5)',
    [sha256(token), memberId, persistent, now, now + ttl]);
  // Opportunistic cleanup of expired sessions
  await query('DELETE FROM sessions WHERE expires_at < $1', [now]);
  return { token, maxAge: persistent ? RESIDENT_SESSION_DAYS * 86400 : null };
}

export type SessionMember = {
  id: string; household_id: string; display_name: string; role: 'resident' | 'guest'; last_read_at: number;
};

export async function sessionMember(token: string | undefined): Promise<SessionMember | null> {
  if (!token) return null;
  return one<SessionMember>(
    `SELECT m.id, m.household_id, m.display_name, m.role, m.last_read_at
       FROM sessions s JOIN members m ON m.id = s.member_id
      WHERE s.token_hash = $1 AND s.expires_at > $2`,
    [sha256(token), Date.now()]);
}

export const deleteSession = (token: string) => query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);

/** Session token from an `Authorization: Bearer <token>` header (native apps), or null. */
export function bearerToken(header: string | null) {
  const m = header?.match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/);
  return m ? m[1] : null;
}

/* ---------- cookies ---------- */

export function parseCookies(header: string | null) {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookie(name: string, value: string, opts: { maxAge?: number | null; httpOnly?: boolean } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax', 'Secure'];
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  if (opts.maxAge != null) parts.push(`Max-Age=${opts.maxAge}`);
  return parts.join('; ');
}

export const clearCookie = (name: string, httpOnly = true) =>
  `${name}=; Path=/; SameSite=Lax; Secure; Max-Age=0${httpOnly ? '; HttpOnly' : ''}`;

/* ---------- brute-force protection ---------- */

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 5;

export async function registerFailure(memberId: string) {
  await query(
    `UPDATE members SET failed_attempts = failed_attempts + 1,
       locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN $3 ELSE locked_until END
     WHERE id = $1`,
    [memberId, MAX_FAILED_ATTEMPTS, Date.now() + LOCK_MINUTES * 60e3]);
}

export const clearFailures = (memberId: string) =>
  query('UPDATE members SET failed_attempts = 0, locked_until = 0 WHERE id = $1', [memberId]);

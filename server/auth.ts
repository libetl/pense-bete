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
/**
 * Resident somewhere: signed in "forever". Browsers cap cookies at 400 days, so the session slides:
 * it is pushed back to 400 days (at most once a day) whenever the app loads its state.
 */
export const RESIDENT_SESSION_DAYS = 400;
/** Guest everywhere: browser-session cookie; the server copy still expires to bound its lifetime. */
const GUEST_SESSION_HOURS = 12;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function createSession(accountId: string, memberId: string, persistent: boolean) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const ttl = persistent ? RESIDENT_SESSION_DAYS * 864e5 : GUEST_SESSION_HOURS * 3600e3;
  await query('INSERT INTO sessions (token_hash, account_id, member_id, persistent, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [sha256(token), accountId, memberId, persistent, now, now + ttl]);
  // Opportunistic cleanup of expired sessions
  await query('DELETE FROM sessions WHERE expires_at < $1', [now]);
  return { token, maxAge: persistent ? RESIDENT_SESSION_DAYS * 86400 : null };
}

/** The signed-in account, through its membership in the household currently selected on this device. */
export type SessionMember = {
  id: string; account_id: string; household_id: string; display_name: string; role: 'resident' | 'guest'; last_read_at: number;
  /** Persistent session pushed back by this request: the cookie must be re-issued. */
  renewed: boolean;
};

type SessionRow = { account_id: string; member_id: string | null; persistent: boolean; expires_at: number };

/** Most recently selected membership of an account, or null when it belongs to no household any more. */
const latestMembership = (accountId: string) =>
  one<{ id: string }>('SELECT id FROM members WHERE account_id=$1 ORDER BY selected_at DESC, id LIMIT 1', [accountId]);

export async function sessionMember(token: string | undefined, { renew = false } = {}): Promise<SessionMember | null> {
  if (!token) return null;
  const hash = sha256(token);
  const now = Date.now();
  const s = await one<SessionRow>(
    'SELECT account_id, member_id, persistent, expires_at FROM sessions WHERE token_hash=$1 AND expires_at > $2', [hash, now]);
  if (!s) return null;

  // The selected household was deleted, or this member was removed from it: fall back to another one
  let memberId = s.member_id;
  if (!memberId) {
    memberId = (await latestMembership(s.account_id))?.id ?? null;
    if (!memberId) return null;
    await query('UPDATE sessions SET member_id=$1 WHERE token_hash=$2', [memberId, hash]);
  }

  const ttl = RESIDENT_SESSION_DAYS * 864e5;
  const renewed = renew && s.persistent && s.expires_at < now + ttl - 864e5;
  if (renewed) await query('UPDATE sessions SET expires_at=$1 WHERE token_hash=$2', [now + ttl, hash]);

  const m = await one<Omit<SessionMember, 'renewed'>>(
    'SELECT id, account_id, household_id, display_name, role, last_read_at FROM members WHERE id=$1', [memberId]);
  return m && { ...m, renewed };
}

/** Points the session to another membership of the same account (switching households leaves none). */
export async function selectMembership(token: string, memberId: string) {
  await query('UPDATE sessions SET member_id=$1 WHERE token_hash=$2', [memberId, sha256(token)]);
  await query('UPDATE members SET selected_at=$1 WHERE id=$2', [Date.now(), memberId]);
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

export async function registerFailure(accountId: string) {
  await query(
    `UPDATE accounts SET failed_attempts = failed_attempts + 1,
       locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN $3 ELSE locked_until END
     WHERE id = $1`,
    [accountId, MAX_FAILED_ATTEMPTS, Date.now() + LOCK_MINUTES * 60e3]);
}

export const clearFailures = (accountId: string) =>
  query('UPDATE accounts SET failed_attempts = 0, locked_until = 0 WHERE id = $1', [accountId]);

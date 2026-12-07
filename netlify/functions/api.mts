import { randomInt } from 'node:crypto';
import { purgeCache } from '@netlify/cache';
import {
  CATEGORY_IDS, DOUBLE_DEADLINE_DAYS, MAX_HOUSEHOLD_NAME_LENGTH, MAX_MESSAGE_LENGTH, MAX_NAME_LENGTH,
  MAX_TILE_NAME_LENGTH, MIN_PASSWORD_LENGTH, PRESETS, SEED_PRESET_IDS, addDays, computeTap, dayInZone,
  MAX_INVITE_CODE_LENGTH, daysBetween, invitePrefix, nameKey, normalizeInviteCode,
  type AppState, type Household, type HouseholdChoice, type JoinResult, type Member, type Message, type Provision,
  type SignInResult, type TapStat,
} from '../../shared/model';
import {
  LAST_GUEST_COOKIE, RESIDENT_SESSION_DAYS, SESSION_COOKIE, clearCookie, clearFailures, cookie, createSession, deleteSession,
  bearerToken, hashPassword, parseCookies, registerFailure, selectMembership, sessionMember, verifyPassword, type SessionMember,
} from '../../server/auth';
import { one, query, tx } from '../../server/db';
import { deleteSubscription, notifyHousehold, saveSubscription, vapidPublicKey, type PushPayload } from '../../server/push';

/** Minimal shape of the Netlify Functions v2 context we rely on. */
type Context = { deploy?: { context?: string }; ip?: string; waitUntil?: (p: Promise<unknown>) => void };

/** Photos are stored as data URIs: cap them (the app compresses to ~50–150 KB). */
const MAX_PHOTO_CHARS = 1_500_000;

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

/* ---------- helpers ---------- */

function str(v: unknown, field: string, max: number, { allowEmpty = false } = {}) {
  if (typeof v !== 'string') throw new HttpError(400, `Champ « ${field} » invalide.`);
  const s = v.trim();
  if (!allowEmpty && !s) throw new HttpError(400, `Champ « ${field} » vide.`);
  if (s.length > max) throw new HttpError(400, `Champ « ${field} » trop long.`);
  return s;
}

function optStr(v: unknown, field: string, max: number) {
  if (v === null || v === undefined || v === '') return null;
  return str(v, field, max);
}

function validTimeZone(tz: unknown) {
  if (typeof tz !== 'string' || tz.length > 64) return 'Europe/Paris';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'Europe/Paris';
  }
}

/** Day offset simulated by the dev-only "+1j" button: ignored on the production deploy. */
function dayOffset(req: Request, ctx: Context) {
  if (ctx.deploy?.context === 'production') return 0;
  const n = Number(req.headers.get('x-day-offset') ?? 0);
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : 0;
}

type Clock = { now: number; today: (tz: string) => string };
const clockFor = (offset: number): Clock => {
  const now = Date.now() + offset * 864e5;
  return { now, today: tz => dayInZone(now, tz) };
};

async function householdOf(me: SessionMember) {
  const h = await one<Household & { timezone: string }>('SELECT id, name, invite_code, timezone FROM households WHERE id=$1', [me.household_id]);
  if (!h) throw new HttpError(401, 'Foyer introuvable.');
  // Households created before long codes get a new, unguessable code the first time they are opened
  if (!STRONG_INVITE_CODE.test(h.invite_code)) {
    h.invite_code = await newInviteCode(h.name);
    await query('UPDATE households SET invite_code=$1 WHERE id=$2', [h.invite_code, h.id]);
  }
  return h;
}

function requireResident(me: SessionMember) {
  if (me.role !== 'resident') throw new HttpError(403, 'Réservé aux habitants.');
}

async function provisionOf(me: SessionMember, id: string) {
  const p = await one<Provision>('SELECT * FROM provisions WHERE id=$1 AND household_id=$2', [id, me.household_id]);
  if (!p) throw new HttpError(404, 'Tuile introuvable.');
  return p;
}

/** No 0/O, 1/I/L: codes are read aloud and typed by hand. 31^8 ≈ 8.5e11 combinations after the prefix. */
const INVITE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const STRONG_INVITE_CODE = /^[A-Z]+-[2-9A-Z]{4}-[2-9A-Z]{4}$/;

const inviteGroup = () => Array.from({ length: 4 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');

async function newInviteCode(name: string) {
  for (let i = 0; i < 20; i++) {
    const code = `${invitePrefix(name)}-${inviteGroup()}-${inviteGroup()}`;
    if (!(await one('SELECT 1 FROM households WHERE invite_code=$1', [code]))) return code;
  }
  throw new HttpError(500, 'Impossible de générer un code d’invitation.');
}

/* ---------- invite code brute-force protection (per client IP) ---------- */

const INVITE_MAX_FAILURES = 10;
const INVITE_WINDOW_MS = 3600_000;

async function inviteBlocked(ip: string) {
  const r = await one<{ failures: number; window_start: string }>('SELECT failures, window_start FROM invite_failures WHERE ip=$1', [ip]);
  return !!r && Number(r.window_start) > Date.now() - INVITE_WINDOW_MS && r.failures >= INVITE_MAX_FAILURES;
}

async function registerInviteFailure(ip: string) {
  const now = Date.now();
  // A failure outside the current window starts a new one
  await query(
    `INSERT INTO invite_failures (ip, failures, window_start) VALUES ($1, 1, $2)
     ON CONFLICT (ip) DO UPDATE SET
       failures = CASE WHEN invite_failures.window_start < $3 THEN 1 ELSE invite_failures.failures + 1 END,
       window_start = CASE WHEN invite_failures.window_start < $3 THEN $2 ELSE invite_failures.window_start END`,
    [ip, now, now - INVITE_WINDOW_MS]);
}

/** Household matching a typed invite code; codes from before long codes are never accepted. */
async function householdByInvite(typed: string) {
  const h = await one<{ id: string; name: string; invite_code: string }>(
    "SELECT id, name, invite_code FROM households WHERE REPLACE(invite_code, '-', '') = $1", [normalizeInviteCode(typed)]);
  return h && STRONG_INVITE_CODE.test(h.invite_code) ? h : null;
}

/** Turns overdue "before tomorrow evening" tiles into emergencies, dated from the missed deadline. */
async function escalateOverdue(hid: string, today: string, now: number) {
  const doubles = await query<Provision>("SELECT * FROM provisions WHERE household_id=$1 AND status='double' AND status_since IS NOT NULL", [hid]);
  const overdue = doubles.filter(p => (daysBetween(p.status_since, today) ?? 0) >= DOUBLE_DEADLINE_DAYS);
  for (const p of overdue) {
    await query(
      "UPDATE provisions SET status='urgent', consecutive_days=0, status_since=$1, double_tap_date=$2, updated_at=$3 WHERE id=$4 AND status='double'",
      [addDays(p.status_since!, DOUBLE_DEADLINE_DAYS), p.status_since, now, p.id]);
  }
  return overdue.map(p => p.name);
}

/* ---------- change notification through the CDN cache ---------- */

const versionTag = (hid: string) => `hh-${hid}`;

/**
 * Household "version", served from Netlify's durable CDN cache: polling clients are answered by the CDN
 * without invoking this function or touching the database. A write purges the household's tag, so the next
 * poll reaches the function once and caches a new value. The value carries no data: any change of it means
 * "something changed, reload /state". It needs no session, which would wake the database.
 */
function versionResponse(hid: string) {
  console.log(`[version] cache miss for ${versionTag(hid)}`);
  return json({ v: Date.now() }, 200, {
    'cache-control': 'no-cache',
    'netlify-cdn-cache-control': 'public, durable, s-maxage=31536000',
    'netlify-cache-tag': versionTag(hid),
  });
}

/**
 * Tells polling clients that the household changed. The purge (~400 ms) runs after the response is sent,
 * so the write is not slowed down, and it never fails the write that triggered it.
 */
function bumpVersion(ctx: Context, hid: string) {
  const purge = purgeCache({ tags: [versionTag(hid)] })
    .then(() => console.log(`[version] purged ${versionTag(hid)}`))
    .catch((e: unknown) => console.error('[version] purge failed', e));
  if (ctx.waitUntil) ctx.waitUntil(purge);
}

/** Sends a Web Push to the household's other members after the response, without ever failing the write. */
function notify(ctx: Context, hid: string, exceptMemberId: string, payload: PushPayload) {
  const send = notifyHousehold(hid, exceptMemberId, payload).catch((e: unknown) => console.error('[push] notify failed', e));
  if (ctx.waitUntil) ctx.waitUntil(send);
}

const listOf = (names: string[], max = 5) =>
  names.length > max ? `${names.slice(0, max).join(', ')} et ${names.length - max} autre(s)` : names.join(', ');

const RESTOCK = "status='ok', consecutive_days=0, last_tap_date=NULL, status_since=NULL, tapped_by=NULL, double_tap_date=NULL";

/* ---------- route handlers ---------- */

/** Who gets a session after a successful sign-in; the router decides how to hand it over (cookie or token). */
type Grant = { accountId: string; memberId: string; persistent: boolean; householdName: string };
type SignInOutcome = { result: SignInResult; grant?: Grant };

type Q = <R extends Record<string, unknown>>(text: string, params?: unknown[]) => Promise<R[]>;

/** New household whose first resident is the given account, seeded with the default tiles. Returns the membership id. */
async function createHousehold(q: Q, accountId: string, displayName: string, timezone: string) {
  const householdName = `Foyer de ${displayName}`;
  const code = await newInviteCode(householdName);
  const now = Date.now();
  const [h] = await q<{ id: string }>('INSERT INTO households (name, invite_code, timezone, created_at) VALUES ($1,$2,$3,$4) RETURNING id',
    [householdName, code, timezone, now]);
  const [me] = await q<{ id: string }>(
    "INSERT INTO members (household_id, account_id, display_name, role, selected_at) VALUES ($1,$2,$3,'resident',$4) RETURNING id",
    [h.id, accountId, displayName, now]);
  for (const p of PRESETS.filter(x => SEED_PRESET_IDS.includes(x.id))) {
    await q('INSERT INTO provisions (household_id, name, category, icon_emoji, updated_at) VALUES ($1,$2,$3,$4,$5)',
      [h.id, p.name, p.category, p.emoji, now]);
  }
  return { memberId: me.id, householdName };
}

/** Makes the account a guest of the household (a resident can move them in later); keeps an existing membership as is. */
async function joinAsGuest(accountId: string, displayName: string, householdId: string) {
  const inserted = await query<{ id: string }>(
    `INSERT INTO members (household_id, account_id, display_name, role, selected_at) VALUES ($1,$2,$3,'guest',$4)
     ON CONFLICT (account_id, household_id) DO NOTHING RETURNING id`,
    [householdId, accountId, displayName, Date.now()]);
  if (inserted.length) return { memberId: inserted[0].id, already: false };
  const m = await one<{ id: string }>('SELECT id FROM members WHERE account_id=$1 AND household_id=$2', [accountId, householdId]);
  return { memberId: m!.id, already: true };
}

/** Resident of at least one household: signed in "forever"; guest everywhere: until the browser closes. */
async function isResidentSomewhere(accountId: string) {
  return !!(await one("SELECT 1 FROM members WHERE account_id=$1 AND role='resident' LIMIT 1", [accountId]));
}

type InviteCheck = { house: { id: string; name: string } } | { error: string };

/** Invite code typed by a person, with the per-IP brute-force protection. */
async function checkInvite(invite: string, ip: string): Promise<InviteCheck> {
  if (await inviteBlocked(ip)) return { error: 'Trop de codes d’invitation erronés. Réessayez dans une heure.' };
  const house = await householdByInvite(invite);
  if (house) return { house };
  await registerInviteFailure(ip);
  return { error: 'Code d’invitation inconnu. Vérifiez-le auprès d’un habitant du foyer.' };
}

async function signIn(body: Record<string, unknown>, ip: string, changed: Set<string>): Promise<SignInOutcome> {
  const name = str(body.name, 'Prénom', MAX_NAME_LENGTH);
  // Optional: joining an existing household instead of (or on top of) the account's own ones
  const invite = optStr(body.invite, 'Code d’invitation', MAX_INVITE_CODE_LENGTH);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return { result: { ok: false, error: `Le mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.` } };
  }
  const key = nameKey(name);
  const timezone = validTimeZone(body.timezone);
  const acc = await one<{ id: string; display_name: string; password_hash: string; locked_until: number }>(
    'SELECT id, display_name, password_hash, locked_until FROM accounts WHERE name_key=$1', [key]);

  if (!acc && invite) {
    // Unknown first name + invite code: new account, guest of that household
    const check = await checkInvite(invite, ip);
    if ('error' in check) return { result: { ok: false, error: check.error } };
    const hash = await hashPassword(password);
    const ids = await tx(async q => {
      const [a] = await q<{ id: string }>('INSERT INTO accounts (display_name, name_key, password_hash) VALUES ($1,$2,$3) RETURNING id', [name, key, hash]);
      const [m] = await q<{ id: string }>(
        "INSERT INTO members (household_id, account_id, display_name, role, selected_at) VALUES ($1,$2,$3,'guest',$4) RETURNING id",
        [check.house.id, a.id, name, Date.now()]);
      return { accountId: a.id, memberId: m.id };
    });
    changed.add(check.house.id);
    return {
      result: { ok: true, kind: 'joined', householdName: check.house.name },
      grant: { ...ids, persistent: false, householdName: check.house.name },
    };
  }

  if (!acc) {
    // Unknown first name: create the account and a household whose first resident it is
    const hash = await hashPassword(password);
    const created = await tx(async q => {
      const [a] = await q<{ id: string }>('INSERT INTO accounts (display_name, name_key, password_hash) VALUES ($1,$2,$3) RETURNING id', [name, key, hash]);
      return { accountId: a.id, ...(await createHousehold(q, a.id, name, timezone)) };
    });
    return {
      result: { ok: true, kind: 'created', householdName: created.householdName },
      grant: { accountId: created.accountId, memberId: created.memberId, persistent: true, householdName: created.householdName },
    };
  }

  if (acc.locked_until > Date.now()) {
    return { result: { ok: false, error: 'Trop d’essais ratés. Réessayez dans quelques minutes.' } };
  }
  if (!(await verifyPassword(password, acc.password_hash))) {
    await registerFailure(acc.id);
    // First names are unique across all households: a newcomer may simply have picked a taken one
    const error = invite
      ? `Le prénom « ${name} » est déjà utilisé (ou mot de passe incorrect). Essayez une variante, ex. « ${name} B. ».`
      : 'Mot de passe incorrect.';
    return { result: { ok: false, error } };
  }
  await clearFailures(acc.id);

  let kind: 'signed_in' | 'created' | 'joined' = 'signed_in';
  let membership: { memberId: string; householdName: string } | null = null;
  if (invite) {
    // Existing account + invite code: one more household, the account's other ones are kept
    const check = await checkInvite(invite, ip);
    if ('error' in check) return { result: { ok: false, error: check.error } };
    const joined = await joinAsGuest(acc.id, acc.display_name, check.house.id);
    if (!joined.already) {
      kind = 'joined';
      changed.add(check.house.id);
    }
    membership = { memberId: joined.memberId, householdName: check.house.name };
  } else {
    // Back to the household selected last
    const m = await one<{ id: string; name: string }>(
      `SELECT m.id, h.name FROM members m JOIN households h ON h.id = m.household_id
        WHERE m.account_id=$1 ORDER BY m.selected_at DESC, m.id LIMIT 1`, [acc.id]);
    if (m) membership = { memberId: m.id, householdName: m.name };
  }
  if (!membership) {
    // Every household of this account was deleted (or it was removed from all of them): start a new one
    membership = await tx(q => createHousehold(q, acc.id, acc.display_name, timezone));
    kind = 'created';
  }
  await query('UPDATE members SET selected_at=$1 WHERE id=$2', [Date.now(), membership.memberId]);
  return {
    result: { ok: true, kind, householdName: membership.householdName },
    grant: { accountId: acc.id, ...membership, persistent: await isResidentSomewhere(acc.id) },
  };
}

/**
 * Hands a new session over. An account resident somewhere stays signed in across launches; a guest-only
 * account's session lasts for the browser session (web) or the app process (native), and the server copy
 * expires to bound it.
 * - Web (default): HttpOnly cookie, never readable by scripts.
 * - Native apps and other non-web clients send `x-auth-mode: token`: the token comes back in the JSON body,
 *   to be sent as `Authorization: Bearer <token>`. No cookie is set.
 */
async function signInResponse({ result, grant }: SignInOutcome, tokenMode: boolean) {
  if (!grant) return json(result, result.ok ? 200 : 401);
  const s = await createSession(grant.accountId, grant.memberId, grant.persistent);
  if (tokenMode) return json({ ...result, token: s.token, persistent: grant.persistent });
  const res = json(result);
  res.headers.append('set-cookie', cookie(SESSION_COOKIE, s.token, { maxAge: s.maxAge }));
  res.headers.append('set-cookie', grant.persistent
    ? clearCookie(LAST_GUEST_COOKIE, false)
    : cookie(LAST_GUEST_COOKIE, JSON.stringify({ household: grant.householdName }), { maxAge: 365 * 86400, httpOnly: false }));
  return res;
}



async function state(me: SessionMember, clock: Clock, changed: Set<string>): Promise<AppState> {
  const h = await householdOf(me);
  const escalated = await escalateOverdue(h.id, clock.today(h.timezone), clock.now);
  if (escalated.length) changed.add(h.id);
  const [members, provisions, messages, fresh, households] = await Promise.all([
    query<Member>('SELECT id, household_id, display_name, role, last_read_at FROM members WHERE household_id=$1 ORDER BY display_name', [h.id]),
    query<Provision>('SELECT * FROM provisions WHERE household_id=$1 ORDER BY name', [h.id]),
    query<Message>('SELECT id, sender_name, sender_role, content, created_at FROM messages WHERE household_id=$1 ORDER BY created_at', [h.id]),
    one<Member>('SELECT id, household_id, display_name, role, last_read_at FROM members WHERE id=$1', [me.id]),
    query<HouseholdChoice>(
      `SELECT h.id, h.name, m.role FROM members m JOIN households h ON h.id = m.household_id
        WHERE m.account_id=$1 ORDER BY lower(h.name), h.id`, [me.account_id]),
  ]);
  return {
    household: { id: h.id, name: h.name, invite_code: h.invite_code }, households, members, provisions, messages, me: fresh, escalated,
  };
}

function provisionInput(body: Record<string, unknown>) {
  const category = str(body.category, 'Catégorie', 20);
  if (!CATEGORY_IDS.has(category)) throw new HttpError(400, 'Catégorie inconnue.');
  const photo = optStr(body.photo, 'Photo', MAX_PHOTO_CHARS);
  if (photo && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo)) throw new HttpError(400, 'Photo invalide.');
  return {
    name: str(body.name, 'Nom', MAX_TILE_NAME_LENGTH),
    category,
    emoji: optStr(body.emoji, 'Emoji', 16),
    photo,
  };
}

/* ---------- router ---------- */

/** Routes the request; households whose data it changed are added to `changed`. */
async function route(req: Request, ctx: Context, changed: Set<string>): Promise<Response> {
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/(\.netlify\/functions\/api|api)/, '') || '/';
    const method = req.method.toUpperCase();

    // CSRF: state-changing requests must come from this site and carry JSON
    if (method !== 'GET') {
      const origin = req.headers.get('origin');
      if (origin && new URL(origin).host !== url.host) throw new HttpError(403, 'Origine refusée.');
      if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) throw new HttpError(415, 'JSON attendu.');
    }
    const body = method === 'GET' ? {} : ((await req.json().catch(() => ({}))) as Record<string, unknown>);
    const cookies = parseCookies(req.headers.get('cookie'));
    // Native apps send their session as a bearer token, browsers as a cookie
    const sessionToken = bearerToken(req.headers.get('authorization')) ?? cookies[SESSION_COOKIE];
    const clock = clockFor(dayOffset(req, ctx));

    // Public routes
    const version = method === 'GET' ? path.match(/^\/version\/([0-9a-f-]{36})$/) : null;
    if (version) return versionResponse(version[1]);
    // Public VAPID key for the browser's push subscription (no session, no database)
    if (method === 'GET' && path === '/push/key') return json({ key: vapidPublicKey() });
    if (method === 'POST' && path === '/auth/signin') {
      const ip = ctx.ip ?? req.headers.get('x-nf-client-connection-ip') ?? 'unknown';
      return signInResponse(await signIn(body, ip, changed), req.headers.get('x-auth-mode') === 'token');
    }
    if (method === 'POST' && path === '/auth/signout') {
      if (sessionToken) await deleteSession(sessionToken);
      const res = json({ ok: true });
      res.headers.append('set-cookie', clearCookie(SESSION_COOKIE));
      res.headers.append('set-cookie', clearCookie(LAST_GUEST_COOKIE, false));
      return res;
    }

    // Everything else needs a session
    const isState = method === 'GET' && path === '/state';
    const me = await sessionMember(sessionToken, { renew: isState });
    if (!me || !sessionToken) {
      if (isState) {
        return json({ household: null, households: [], members: [], provisions: [], messages: [], me: null, escalated: [] } satisfies AppState);
      }
      throw new HttpError(401, 'Session expirée, reconnectez-vous.');
    }
    const hid = me.household_id;
    // Every authenticated write changes the current household, except selecting another one on this device
    if (method !== 'GET' && path !== '/session/household' && !path.startsWith('/push/')) changed.add(hid);
    let m: RegExpMatchArray | null;

    if (isState) {
      const res = json(await state(me, clock, changed));
      // Sliding "forever" session: browsers get a fresh 400-day cookie (native apps keep their stored token)
      if (me.renewed && !bearerToken(req.headers.get('authorization'))) {
        res.headers.append('set-cookie', cookie(SESSION_COOKIE, sessionToken, { maxAge: RESIDENT_SESSION_DAYS * 86400 }));
      }
      return res;
    }

    // Household switcher: selecting another household of the same account leaves none
    if (method === 'POST' && path === '/session/household') {
      const target = typeof body.id === 'string' ? body.id : '';
      const t = /^[0-9a-f-]{36}$/.test(target)
        ? await one<{ id: string }>('SELECT id FROM members WHERE account_id=$1 AND household_id=$2', [me.account_id, target])
        : null;
      if (!t) throw new HttpError(404, 'Foyer introuvable.');
      await selectMembership(sessionToken, t.id);
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/households/join') {
      const ip = ctx.ip ?? req.headers.get('x-nf-client-connection-ip') ?? 'unknown';
      const check = await checkInvite(str(body.invite, 'Code d’invitation', MAX_INVITE_CODE_LENGTH), ip);
      if ('error' in check) return json({ ok: false, error: check.error } satisfies JoinResult);
      const joined = await joinAsGuest(me.account_id, me.display_name, check.house.id);
      if (!joined.already) changed.add(check.house.id);
      await selectMembership(sessionToken, joined.memberId);
      return json({ ok: true, householdName: check.house.name, already: joined.already } satisfies JoinResult);
    }

    // Web Push subscriptions of this device
    if (method === 'POST' && path === '/push/subscribe') {
      if (!(await saveSubscription(me.id, body.subscription))) throw new HttpError(400, 'Abonnement aux notifications invalide.');
      return json({ ok: true });
    }
    if (method === 'DELETE' && path === '/push/subscribe') {
      await deleteSubscription(me.id, body.endpoint);
      return json({ ok: true });
    }

    // Household
    if (method === 'PUT' && path === '/household') {
      requireResident(me);
      await query('UPDATE households SET name=$1 WHERE id=$2', [str(body.name, 'Nom du foyer', MAX_HOUSEHOLD_NAME_LENGTH), hid]);
      return json({ ok: true });
    }
    if (method === 'DELETE' && path === '/household') {
      // The session survives: it falls back to another household of the account, if any
      requireResident(me);
      await query('DELETE FROM households WHERE id=$1', [hid]);
      return json({ ok: true });
    }

    // Members
    if (method === 'POST' && path === '/members/read') {
      const latest = Number(body.latest) || 0;
      await query('UPDATE members SET last_read_at=$1 WHERE id=$2', [Math.max(clock.now, latest), me.id]);
      return json({ ok: true });
    }
    if (method === 'GET' && (m = path.match(/^\/members\/total$/))) {
      const name = url.searchParams.get('name') ?? '';
      const r = await one<{ n: number | null }>(
        `SELECT SUM(t.taps)::bigint AS n FROM tap_log t JOIN provisions p ON p.id = t.provision_id
          WHERE p.household_id=$1 AND t.member_name=$2`, [hid, name]);
      return json({ total: r?.n ?? 0 });
    }
    if (method === 'PUT' && (m = path.match(/^\/members\/([0-9a-f-]{36})\/role$/))) {
      // Residents move guests in (e.g. after joining with the invite code), or turn residents back into guests
      requireResident(me);
      if (m[1] === me.id) throw new HttpError(400, 'Vous ne pouvez pas changer votre propre rôle.');
      if (body.role !== 'resident' && body.role !== 'guest') throw new HttpError(400, 'Rôle inconnu.');
      const r = await query('UPDATE members SET role=$1 WHERE id=$2 AND household_id=$3 RETURNING id', [body.role, m[1], hid]);
      if (!r.length) throw new HttpError(404, 'Membre introuvable dans ce foyer.');
      return json({ ok: true });
    }
    if (method === 'DELETE' && (m = path.match(/^\/members\/([0-9a-f-]{36})$/))) {
      requireResident(me);
      if (m[1] === me.id) throw new HttpError(400, 'Vous ne pouvez pas vous retirer vous-même.');
      await query('DELETE FROM members WHERE id=$1 AND household_id=$2', [m[1], hid]);
      return json({ ok: true });
    }

    // Provisions
    if (method === 'POST' && path === '/provisions') {
      requireResident(me);
      const p = provisionInput(body);
      await query('INSERT INTO provisions (household_id, name, category, icon_emoji, custom_image_uri, updated_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [hid, p.name, p.category, p.emoji, p.photo, Date.now()]);
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/provisions/reset-urgent') {
      requireResident(me);
      const done = await query<{ name: string }>(
        `UPDATE provisions SET ${RESTOCK}, restocked_at=$1 WHERE household_id=$2 AND status='urgent' RETURNING name`, [clock.now, hid]);
      if (done.length) notify(ctx, hid, me.id, { title: '✅ Urgences réglées', body: `${me.display_name} a racheté : ${listOf(done.map(d => d.name))}`, tag: 'bought' });
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/provisions/bought') {
      requireResident(me);
      const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];
      const done = await query<{ name: string }>(
        `UPDATE provisions SET ${RESTOCK}, restocked_at=$1 WHERE household_id=$2 AND id = ANY($3::uuid[]) RETURNING name`, [clock.now, hid, ids]);
      if (done.length) notify(ctx, hid, me.id, { title: '🛒 Courses faites', body: `${me.display_name} a acheté : ${listOf(done.map(d => d.name))}`, tag: 'bought' });
      return json({ ok: true });
    }
    if ((m = path.match(/^\/provisions\/([0-9a-f-]{36})(\/[a-z]+)?$/))) {
      const [, id, action = ''] = m;
      const p = await provisionOf(me, id);
      if (method === 'GET' && action === '/stats') {
        const stats = await query<TapStat>(
          `SELECT member_name, SUM(taps)::bigint AS presses, MAX(created_at) AS last_at FROM tap_log
            WHERE provision_id=$1 GROUP BY member_name ORDER BY presses DESC, member_name`, [id]);
        return json(stats);
      }
      requireResident(me);
      if (method === 'PUT' && !action) {
        const input = provisionInput(body);
        await query('UPDATE provisions SET name=$1, category=$2, icon_emoji=$3, custom_image_uri=$4, updated_at=$5 WHERE id=$6',
          [input.name, input.category, input.emoji, input.photo, Date.now(), id]);
        return json({ ok: true });
      }
      if (method === 'DELETE' && !action) {
        await query('DELETE FROM provisions WHERE id=$1', [id]);
        return json({ ok: true });
      }
      if (method === 'POST' && action === '/tap') {
        const count = Math.min(Math.max(Number(body.count) || 1, 1), 3);
        const h = await householdOf(me);
        const o = computeTap(p, count, me.display_name, clock.today(h.timezone));
        await tx(async q => {
          await q('INSERT INTO tap_log (provision_id, member_name, taps, created_at) VALUES ($1,$2,$3,$4)', [id, me.display_name, count, clock.now]);
          await q(
            `UPDATE provisions SET status=$1, consecutive_days=$2, last_tap_date=$3, status_since=$4, tapped_by=$5,
               double_tap_date=$6, updated_at=$7 WHERE id=$8`,
            [o.status, o.consecutive_days, o.last_tap_date, o.status_since, o.tapped_by, o.double_tap_date, Date.now(), id]);
        });
        if (o.status === 'urgent' && p.status !== 'urgent') {
          notify(ctx, hid, me.id, { title: `🚨 ${p.name} : urgent !`, body: `${me.display_name} signale qu’il n’y en a plus.`, tag: `urgent-${id}` });
        }
        return json({ status: o.status });
      }
      if (method === 'POST' && action === '/reset') {
        await query(`UPDATE provisions SET ${RESTOCK}, restocked_at=$1 WHERE id=$2`, [clock.now, id]);
        return json({ ok: true });
      }
    }

    // Messages
    if (method === 'POST' && path === '/messages') {
      const content = str(body.content, 'Message', MAX_MESSAGE_LENGTH);
      await query('INSERT INTO messages (household_id, sender_name, sender_role, content, created_at) VALUES ($1,$2,$3,$4,$5)',
        [hid, me.display_name, me.role, content, clock.now]);
      notify(ctx, hid, me.id, {
        title: `💬 ${me.display_name}`, body: content.length > 140 ? `${content.slice(0, 139)}…` : content, tag: `msg-${hid}`,
      });
      return json({ ok: true });
    }
    if (method === 'DELETE' && path === '/messages') {
      requireResident(me);
      await query('DELETE FROM messages WHERE household_id=$1', [hid]);
      return json({ ok: true });
    }

    throw new HttpError(404, 'Route inconnue.');
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Erreur serveur.' }, 500);
  }
}

export default async (req: Request, ctx: Context) => {
  const changed = new Set<string>();
  const res = await route(req, ctx, changed);
  // Successful writes (and escalations done while reading) wake up the other members' polling clients
  if (res.status < 400) for (const hid of changed) bumpVersion(ctx, hid);
  return res;
};

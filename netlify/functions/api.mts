import { randomInt } from 'node:crypto';
import {
  CATEGORY_IDS, DOUBLE_DEADLINE_DAYS, MAX_HOUSEHOLD_NAME_LENGTH, MAX_MESSAGE_LENGTH, MAX_NAME_LENGTH,
  MAX_TILE_NAME_LENGTH, MIN_PASSWORD_LENGTH, PRESETS, SEED_PRESET_IDS, addDays, computeTap, dayInZone,
  MAX_INVITE_CODE_LENGTH, daysBetween, invitePrefix, nameKey, normalizeInviteCode,
  type AppState, type Household, type Member, type Message, type Provision, type SignInResult, type TapStat,
} from '../../shared/model';
import {
  LAST_GUEST_COOKIE, SESSION_COOKIE, clearCookie, clearFailures, cookie, createSession, deleteSession,
  bearerToken, hashPassword, parseCookies, registerFailure, sessionMember, verifyPassword, type SessionMember,
} from '../../server/auth';
import { one, query, tx } from '../../server/db';

/** Minimal shape of the Netlify Functions v2 context we rely on. */
type Context = { deploy?: { context?: string }; ip?: string };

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

const RESTOCK = "status='ok', consecutive_days=0, last_tap_date=NULL, status_since=NULL, tapped_by=NULL, double_tap_date=NULL";

/* ---------- route handlers ---------- */

/** Who gets a session after a successful sign-in; the router decides how to hand it over (cookie or token). */
type Grant = { memberId: string; resident: boolean; householdName: string };
type SignInOutcome = { result: SignInResult; grant?: Grant };

async function signIn(body: Record<string, unknown>, ip: string): Promise<SignInOutcome> {
  const name = str(body.name, 'Prénom', MAX_NAME_LENGTH);
  // Optional: joining an existing household instead of creating one
  const invite = optStr(body.invite, 'Code d’invitation', MAX_INVITE_CODE_LENGTH);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return { result: { ok: false, error: `Le mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.` } };
  }
  const key = nameKey(name);
  const m = await one<{ id: string; household_id: string; role: 'resident' | 'guest'; password_hash: string; locked_until: number }>(
    'SELECT id, household_id, role, password_hash, locked_until FROM members WHERE name_key=$1', [key]);

  if (!m && invite) {
    // Unknown first name + invite code: join that household as a guest (a resident can move them in later)
    if (await inviteBlocked(ip)) {
      return { result: { ok: false, error: 'Trop de codes d’invitation erronés. Réessayez dans une heure.' } };
    }
    const house = await householdByInvite(invite);
    if (!house) {
      await registerInviteFailure(ip);
      return { result: { ok: false, error: 'Code d’invitation inconnu. Vérifiez-le auprès d’un habitant du foyer.' } };
    }
    const [me] = await query<{ id: string }>(
      "INSERT INTO members (household_id, display_name, name_key, role, password_hash) VALUES ($1,$2,$3,'guest',$4) RETURNING id",
      [house.id, name, key, await hashPassword(password)]);
    return { result: { ok: true, kind: 'joined', householdName: house.name }, grant: { memberId: me.id, resident: false, householdName: house.name } };
  }

  if (!m) {
    // Unknown first name: create the account and a household whose first resident it is
    const householdName = `Foyer de ${name}`;
    const timezone = validTimeZone(body.timezone);
    const hash = await hashPassword(password);
    const code = await newInviteCode(householdName);
    const now = Date.now();
    const memberId = await tx(async q => {
      const [h] = await q<{ id: string }>('INSERT INTO households (name, invite_code, timezone, created_at) VALUES ($1,$2,$3,$4) RETURNING id',
        [householdName, code, timezone, now]);
      const [me] = await q<{ id: string }>(
        "INSERT INTO members (household_id, display_name, name_key, role, password_hash) VALUES ($1,$2,$3,'resident',$4) RETURNING id",
        [h.id, name, key, hash]);
      for (const p of PRESETS.filter(x => SEED_PRESET_IDS.includes(x.id))) {
        await q('INSERT INTO provisions (household_id, name, category, icon_emoji, updated_at) VALUES ($1,$2,$3,$4,$5)',
          [h.id, p.name, p.category, p.emoji, now]);
      }
      return me.id;
    });
    return { result: { ok: true, kind: 'created', householdName }, grant: { memberId, resident: true, householdName } };
  }

  if (m.locked_until > Date.now()) {
    return { result: { ok: false, error: 'Trop d’essais ratés. Réessayez dans quelques minutes.' } };
  }
  if (!(await verifyPassword(password, m.password_hash))) {
    await registerFailure(m.id);
    // First names are unique across all households: a newcomer may simply have picked a taken one
    const error = invite
      ? `Le prénom « ${name} » est déjà utilisé (ou mot de passe incorrect). Essayez une variante, ex. « ${name} B. ».`
      : 'Mot de passe incorrect.';
    return { result: { ok: false, error } };
  }
  await clearFailures(m.id);
  const house = await one<{ name: string; invite_code: string }>('SELECT name, invite_code FROM households WHERE id=$1', [m.household_id]);
  if (invite && house && normalizeInviteCode(house.invite_code) !== normalizeInviteCode(invite)) {
    return {
      result: { ok: false, error: `Vous avez déjà un compte dans « ${house.name} ». Décochez « J’ai une invitation » pour vous y connecter.` },
    };
  }
  const householdName = house?.name ?? '';
  return { result: { ok: true, kind: 'signed_in', householdName }, grant: { memberId: m.id, resident: m.role === 'resident', householdName } };
}

/**
 * Hands a new session over. Residents stay signed in across launches; a guest's session lasts for the
 * browser session (web) or the app process (native), and the server copy expires to bound it.
 * - Web (default): HttpOnly cookie, never readable by scripts.
 * - Native apps and other non-web clients send `x-auth-mode: token`: the token comes back in the JSON body,
 *   to be sent as `Authorization: Bearer <token>`. No cookie is set.
 */
async function signInResponse({ result, grant }: SignInOutcome, tokenMode: boolean) {
  if (!grant) return json(result, result.ok ? 200 : 401);
  const s = await createSession(grant.memberId, grant.resident);
  if (tokenMode) return json({ ...result, token: s.token, persistent: grant.resident });
  const res = json(result);
  res.headers.append('set-cookie', cookie(SESSION_COOKIE, s.token, { maxAge: s.maxAge }));
  res.headers.append('set-cookie', grant.resident
    ? clearCookie(LAST_GUEST_COOKIE, false)
    : cookie(LAST_GUEST_COOKIE, JSON.stringify({ household: grant.householdName }), { maxAge: 365 * 86400, httpOnly: false }));
  return res;
}



async function state(me: SessionMember, clock: Clock): Promise<AppState> {
  const h = await householdOf(me);
  const escalated = await escalateOverdue(h.id, clock.today(h.timezone), clock.now);
  const [members, provisions, messages, fresh] = await Promise.all([
    query<Member>('SELECT id, household_id, display_name, role, last_read_at FROM members WHERE household_id=$1 ORDER BY display_name', [h.id]),
    query<Provision>('SELECT * FROM provisions WHERE household_id=$1 ORDER BY name', [h.id]),
    query<Message>('SELECT id, sender_name, sender_role, content, created_at FROM messages WHERE household_id=$1 ORDER BY created_at', [h.id]),
    one<Member>('SELECT id, household_id, display_name, role, last_read_at FROM members WHERE id=$1', [me.id]),
  ]);
  return { household: { id: h.id, name: h.name, invite_code: h.invite_code }, members, provisions, messages, me: fresh, escalated };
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

export default async (req: Request, ctx: Context) => {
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
    if (method === 'POST' && path === '/auth/signin') {
      const ip = ctx.ip ?? req.headers.get('x-nf-client-connection-ip') ?? 'unknown';
      return signInResponse(await signIn(body, ip), req.headers.get('x-auth-mode') === 'token');
    }
    if (method === 'POST' && path === '/auth/signout') {
      if (sessionToken) await deleteSession(sessionToken);
      const res = json({ ok: true });
      res.headers.append('set-cookie', clearCookie(SESSION_COOKIE));
      res.headers.append('set-cookie', clearCookie(LAST_GUEST_COOKIE, false));
      return res;
    }

    // Everything else needs a session
    const me = await sessionMember(sessionToken);
    if (!me) {
      if (method === 'GET' && path === '/state') {
        return json({ household: null, members: [], provisions: [], messages: [], me: null, escalated: [] } satisfies AppState);
      }
      throw new HttpError(401, 'Session expirée, reconnectez-vous.');
    }
    const hid = me.household_id;
    let m: RegExpMatchArray | null;

    if (method === 'GET' && path === '/state') return json(await state(me, clock));

    // Household
    if (method === 'PUT' && path === '/household') {
      requireResident(me);
      await query('UPDATE households SET name=$1 WHERE id=$2', [str(body.name, 'Nom du foyer', MAX_HOUSEHOLD_NAME_LENGTH), hid]);
      return json({ ok: true });
    }
    if (method === 'DELETE' && path === '/household') {
      requireResident(me);
      await query('DELETE FROM households WHERE id=$1', [hid]);
      const res = json({ ok: true });
      res.headers.append('set-cookie', clearCookie(SESSION_COOKIE));
      return res;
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
      await query(`UPDATE provisions SET ${RESTOCK}, restocked_at=$1 WHERE household_id=$2 AND status='urgent'`, [clock.now, hid]);
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/provisions/bought') {
      requireResident(me);
      const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 500) : [];
      await query(`UPDATE provisions SET ${RESTOCK}, restocked_at=$1 WHERE household_id=$2 AND id = ANY($3::uuid[])`, [clock.now, hid, ids]);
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
};

/**
 * Domain model and business rules shared by the app (src/) and the API (netlify/functions/).
 * Pure TypeScript only: no React Native, no Node APIs.
 */

export type Role = 'resident' | 'guest';
export type Status = 'ok' | 'pink1' | 'pink2' | 'pink3' | 'double' | 'urgent';

/** A member as exposed by the API (never includes credentials). */
export type Member = {
  id: string;
  household_id: string;
  display_name: string;
  role: Role;
  /** Timestamp (ms) of this member's last visit to the messages tab; 0 = never. */
  last_read_at: number;
};

export type Provision = {
  id: string;
  household_id: string;
  name: string;
  category: string;
  icon_emoji: string | null;
  /** Data URI, so the same value works on web, Android and iOS. */
  custom_image_uri: string | null;
  status: Status;
  consecutive_days: number;
  last_tap_date: string | null;
  /** Day (YYYY-MM-DD) the tile entered its current status; null when in stock. */
  status_since: string | null;
  /** JSON array of first names who tapped the tile since it left "in stock" (first tap first). */
  tapped_by: string | null;
  /** Day of the double tap an emergency comes from (missed "before tomorrow evening"); null otherwise. */
  double_tap_date: string | null;
  /** Timestamp (ms) of the last return to "in stock" (tile reset, emergencies reset, checklist). */
  restocked_at: number | null;
};

export type Message = { id: string; sender_name: string; sender_role: Role; content: string; created_at: number };
export type Household = { id: string; name: string; invite_code: string };
export type TapStat = { member_name: string; presses: number; last_at: number };

/** A household the signed-in account belongs to, with its role there (for the household switcher). */
export type HouseholdChoice = { id: string; name: string; role: Role };

export type AppState = {
  household: Household | null;
  /** Every household of the signed-in account, current one included, sorted by name. */
  households: HouseholdChoice[];
  members: Member[];
  provisions: Provision[];
  messages: Message[];
  me: Member | null;
  /** Names of tiles that just turned into emergencies because a double-tap deadline passed. */
  escalated: string[];
};

export type ProvisionInput = { name: string; category: string; emoji: string | null; photo: string | null };

export type SignInResult =
  | {
      ok: true; kind: 'signed_in' | 'created' | 'joined'; householdName: string;
      /** Token mode only (`x-auth-mode: token`, native apps): session token and whether to keep it across launches. */
      token?: string; persistent?: boolean;
    }
  | { ok: false; error: string };

/** Answer to "+ ajouter un code d'invitation" from the household switcher. */
export type JoinResult =
  | { ok: true; householdName: string; /** Already a member: the household is only selected. */ already: boolean }
  | { ok: false; error: string };

export const CATEGORIES = [
  { id: 'all', label: 'Tout', emoji: '🏠' },
  { id: 'hygiene', label: 'Hygiène', emoji: '🧼' },
  { id: 'frais', label: 'Frais', emoji: '🥛' },
  { id: 'epicerie', label: 'Épicerie', emoji: '🍝' },
  { id: 'boissons', label: 'Boissons', emoji: '🧃' },
  { id: 'entretien', label: 'Entretien', emoji: '🧽' },
  { id: 'animaux', label: 'Animaux', emoji: '🐾' },
  { id: 'divers', label: 'Divers', emoji: '📦' },
];
export const CATEGORY_IDS = new Set(CATEGORIES.slice(1).map(c => c.id));

export const PRESETS = [
  { id: 'tp', name: 'Papier toilette', emoji: '🧻', category: 'hygiene' },
  { id: 'soap', name: 'Savon', emoji: '🧼', category: 'hygiene' },
  { id: 'liquidsoap', name: 'Savon liquide', emoji: '🧴', category: 'hygiene' },
  { id: 'mayo', name: 'Mayonnaise', emoji: '🫙', category: 'epicerie' },
  { id: 'oj', name: "Jus d'orange", emoji: '🧃', category: 'boissons' },
  { id: 'coffee', name: 'Café', emoji: '☕', category: 'epicerie' },
  { id: 'milk', name: 'Lait', emoji: '🥛', category: 'frais' },
  { id: 'sponge', name: 'Éponges', emoji: '🧽', category: 'entretien' },
  { id: 'dishsoap', name: 'Liquide vaisselle', emoji: '🫧', category: 'entretien' },
  { id: 'pasta', name: 'Pâtes', emoji: '🍝', category: 'epicerie' },
  { id: 'butter', name: 'Beurre', emoji: '🧈', category: 'frais' },
  { id: 'toothpaste', name: 'Dentifrice', emoji: '🪥', category: 'hygiene' },
  { id: 'trashbag', name: 'Sacs poubelle', emoji: '🗑️', category: 'entretien' },
  { id: 'water', name: 'Eau minérale', emoji: '💧', category: 'boissons' },
  { id: 'kibble', name: 'Croquettes', emoji: '🦴', category: 'animaux' },
];

/** Tiles a new household starts with, all in stock. */
export const SEED_PRESET_IDS = ['tp', 'soap', 'mayo', 'oj', 'coffee', 'milk', 'sponge', 'pasta'];

export const MIN_PASSWORD_LENGTH = 4;
export const MAX_NAME_LENGTH = 30;
export const MAX_TILE_NAME_LENGTH = 40;
export const MAX_HOUSEHOLD_NAME_LENGTH = 40;
export const MAX_MESSAGE_LENGTH = 500;

/** A double tap on day J means "before coming home on J+1 evening": from J+2 the deadline is missed. */
export const DOUBLE_DEADLINE_DAYS = 2;

/* ---------- calendar days (YYYY-MM-DD strings, compared as calendar dates) ---------- */

const toUtc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Whole calendar days from `date` to `today` (null if no date). */
export function daysBetween(date: string | null, today: string): number | null {
  if (!date) return null;
  return Math.round((toUtc(today) - toUtc(date)) / 864e5);
}

export function addDays(date: string, n: number) {
  const t = new Date(toUtc(date) + n * 864e5);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

/** YYYY-MM-DD of an instant in a given IANA time zone (e.g. Europe/Paris). */
export function dayInZone(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/* ---------- tile rules ---------- */

/** A reinforced reminder pinned since yesterday or earlier: one more single tap escalates it. */
export const isStalePinOn = (p: Provision, today: string) =>
  p.status === 'pink3' && (daysBetween(p.status_since, today) ?? 0) >= 1;

/** Parsed list of first names who tapped the tile (tolerates missing or malformed data). */
export function tappers(p: Pick<Provision, 'tapped_by'>): string[] {
  if (!p.tapped_by) return [];
  try {
    const v = JSON.parse(p.tapped_by);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export type TapOutcome = Pick<Provision, 'status' | 'consecutive_days' | 'status_since' | 'double_tap_date' | 'last_tap_date' | 'tapped_by'>;

/**
 * 1 tap: pink (1, 2 or 3 consecutive days), or emergency on a reinforced reminder pinned since
 * yesterday or earlier · 2 taps: before tomorrow evening · 3 taps: emergency.
 * A higher level is never downgraded by a lighter tap.
 */
export function computeTap(p: Provision, count: number, tapper: string, today: string): TapOutcome {
  let status: Status = p.status;
  let days = p.consecutive_days;
  if (count >= 3) {
    status = 'urgent';
    days = 0;
  } else if (count === 2) {
    if (p.status !== 'urgent') status = 'double';
    days = 0;
  } else if (isStalePinOn(p, today)) {
    status = 'urgent';
    days = 0;
  } else if (p.status !== 'double' && p.status !== 'urgent') {
    const since = daysBetween(p.last_tap_date, today);
    if (since === 0 && days > 0) {
      /* already counted today */
    } else if (since === 1 && days > 0) days = Math.min(days + 1, 3);
    else days = 1;
    status = days === 1 ? 'pink1' : days === 2 ? 'pink2' : 'pink3';
  }
  // The "comes from a double tap" origin survives lighter taps on the emergency; a triple tap drops it
  const doubleTapDate = status === 'urgent' && p.status === 'urgent' && count < 3 ? p.double_tap_date : null;
  const names = tappers(p);
  if (!names.includes(tapper)) names.push(tapper);
  return {
    status,
    consecutive_days: days,
    last_tap_date: today,
    status_since: status === p.status && p.status_since ? p.status_since : today,
    double_tap_date: doubleTapDate,
    tapped_by: JSON.stringify(names),
  };
}

/** Messages from other members posted after this member's last visit. */
export const unreadCount = (msgs: Message[], me: Member) =>
  msgs.filter(m => m.created_at > (me.last_read_at ?? 0) && !(m.sender_name === me.display_name && m.sender_role === me.role)).length;

/** First names are unique, ignoring case and accents ("Léa" = "lea"). */
export const nameKey = (name: string) => name.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Max length accepted for a typed invite code (prefix + two groups of 4, with some slack). */
export const MAX_INVITE_CODE_LENGTH = 24;

/** Invite codes as typed by people: case, spaces and dashes are ignored ("thome ab3k-9xq2" -> "THOMEAB3K9XQ2"). */
export const normalizeInviteCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Short human-friendly invite code prefix, e.g. "THOME" for "Foyer de Thomery". */
export function invitePrefix(name: string) {
  const core = name.replace(/^\s*foyer\s+(de\s+la|des|du|de|d['’])?\s*/i, '');
  return core.normalize('NFD').replace(/[^a-zA-Z]/g, '').slice(0, 5).toUpperCase() || 'FOYER';
}

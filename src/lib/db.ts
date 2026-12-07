/**
 * Client data layer: talks to the Pense-Bête API (Netlify Functions + Postgres).
 * Keeps the function names the screens already use; business rules live in shared/model.ts
 * and are enforced by the server.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  daysBetween, isStalePinOn,
  type AppState, type JoinResult, type Provision, type ProvisionInput, type Role, type SignInResult, type Status, type TapStat,
} from '../../shared/model';

export * from '../../shared/model';

/** Same origin on web; native builds point to the deployed site (EXPO_PUBLIC_API_URL). */
const API_BASE = `${process.env.EXPO_PUBLIC_API_URL ?? ''}/api`;

/*
 * Native apps can't rely on browser cookies: they sign in in token mode and send the session as a
 * bearer token. A resident's token is kept encrypted (Android Keystore / iOS Keychain) across launches;
 * a guest's only lives in memory until the app is closed, like a browser-session cookie.
 */
const NATIVE = Platform.OS !== 'web';
const TOKEN_KEY = 'pb_session_token';
let sessionToken: string | null = null;
let tokenLoaded: Promise<void> | null = null;

function loadToken() {
  tokenLoaded ??= NATIVE
    ? SecureStore.getItemAsync(TOKEN_KEY).then(t => { sessionToken ??= t; }, () => undefined)
    : Promise.resolve();
  return tokenLoaded;
}

async function setToken(token: string | null, persistent = false) {
  sessionToken = token;
  if (!NATIVE) return;
  await (token && persistent ? SecureStore.setItemAsync(TOKEN_KEY, token) : SecureStore.deleteItemAsync(TOKEN_KEY)).catch(() => undefined);
}

// Simulated day offset, dev builds only (the "+1j" button). Sent to the API, which ignores it in production.
let offset = 0;
export const getOffset = () => offset;
export function setDayOffset(n: number) {
  if (__DEV__) offset = n;
}

/** Local YYYY-MM-DD of a timestamp. */
export const dateOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Local date as YYYY-MM-DD, shifted by the simulated offset plus `o` days. */
export const dayStr = (o = 0) => dateOf(Date.now() + (offset + o) * 864e5);

/** Whole days elapsed between a YYYY-MM-DD date and today (null if no date). */
export const daysSince = (date: string | null) => daysBetween(date, dayStr());

export const isStalePin = (p: Provision) => isStalePinOn(p, dayStr());

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type ApiErrorListener = (e: ApiError) => void;
const errorListeners = new Set<ApiErrorListener>();
/** Lets the app react to API failures (toast, back to sign-in on 401). Returns an unsubscribe function. */
export function onApiError(fn: ApiErrorListener) {
  errorListeners.add(fn);
  return () => { errorListeners.delete(fn); };
}

async function api<T = { ok: true }>(method: string, path: string, body?: unknown): Promise<T> {
  // Background refreshes (GET /state after a change elsewhere) stay silent: only the user's own actions report errors
  const notify = (err: ApiError) => { if (!(method === 'GET' && path === '/state')) errorListeners.forEach(l => l(err)); };
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['content-type'] = 'application/json';
  if (NATIVE) {
    await loadToken();
    headers['x-auth-mode'] = 'token';
    if (sessionToken) headers.authorization = `Bearer ${sessionToken}`;
  }
  if (offset) headers['x-day-offset'] = String(offset);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      // Browsers carry the session cookie; native apps use the bearer token only
      credentials: NATIVE ? 'omit' : 'include',
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    const err = new ApiError(0, 'Pas de connexion au serveur. Vérifiez votre réseau.');
    notify(err);
    throw err;
  }
  // Anything but JSON means we didn't reach the API (e.g. the bare Expo dev server answering with HTML)
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) {
    const err = new ApiError(502, 'API injoignable : lancez l’app avec « netlify dev » (http://localhost:8888).');
    notify(err);
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  // A refused sign-in is an expected answer ({ ok: false, error }), not an exception
  if (!res.ok && !(path === '/auth/signin' && res.status === 401)) {
    // Expired or revoked session: forget the stored token so the next launch starts at sign-in
    if (res.status === 401 && sessionToken) await setToken(null);
    const err = new ApiError(res.status, (data as { error?: string }).error ?? `Erreur ${res.status}`);
    notify(err);
    throw err;
  }
  return data as T;
}

/* ---------- session ---------- */

/* Sessions: an HttpOnly cookie on the web, a bearer token on native apps (see setToken). Residents stay
   signed in (90 days); a guest's session ends with the browser session or the app process. */

export const loadAll = () => api<AppState>('GET', '/state');

/* ---------- Web Push ---------- */

export const pushKey = async () => (await api<{ key: string | null }>('GET', '/push/key')).key;
export const savePushSubscription = (subscription: unknown) => api('POST', '/push/subscribe', { subscription });
export const deletePushSubscription = (endpoint: string) => api('DELETE', '/push/subscribe', { endpoint });

/**
 * Change marker of a household, answered by the CDN cache (no function, no database): a different value
 * than last time means another member changed something. Sends no session and reports no error toast.
 */
export async function householdVersion(householdId: string): Promise<number> {
  // No `cache` option and no query string: "no-store"/"reload" add no-cache request headers and a query
  // changes the CDN cache key, either of which could make every poll invoke the function.
  const res = await fetch(`${API_BASE}/version/${householdId}`, { credentials: 'omit' });
  if (!res.ok) throw new ApiError(res.status, `Erreur ${res.status}`);
  return ((await res.json()) as { v: number }).v;
}

/** Signs in, or creates an account: in a new household, or as a guest of the one matching `invite`. */
export async function signIn(name: string, password: string, invite?: string) {
  const r = await api<SignInResult>('POST', '/auth/signin', {
    name,
    password,
    invite: invite?.trim() || undefined,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (r.ok && r.token) await setToken(r.token, r.persistent);
  return r;
}

export async function signOut() {
  try {
    await api('POST', '/auth/signout');
  } finally {
    await setToken(null);
  }
}

/** What the sign-in screen says about a guest's previous visit (readable cookie set by the API). */
export type GuestVisit = { household: string };

export async function lastGuestVisit(): Promise<GuestVisit | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const raw = document.cookie
    .split('; ')
    .find(c => c.startsWith('pb_last_guest='))
    ?.slice('pb_last_guest='.length);
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as GuestVisit;
  } catch {
    return null;
  }
}

/* ---------- household & members ---------- */

/** Shows another household of the account on this device; no household is left. */
export const switchHousehold = (householdId: string) => api('POST', '/session/household', { id: householdId });
/** Joins one more household with its invite code (as a guest) and selects it. */
export const joinHousehold = (invite: string) => api<JoinResult>('POST', '/households/join', { invite: invite.trim() });

export const renameHousehold = (_hid: string, name: string) => api('PUT', '/household', { name });
export const resetHousehold = (_hid: string) => api('DELETE', '/household');

export const removeMember = (id: string) => api('DELETE', `/members/${id}`);
/** Makes another member a resident or a guest of the household (residents only). */
export const setMemberRole = (id: string, role: Role) => api('PUT', `/members/${id}/role`, { role });
export const markMessagesRead = (_memberId: string, latest = 0) => api('POST', '/members/read', { latest });
export async function memberTotal(name: string) {
  return (await api<{ total: number }>('GET', `/members/total?name=${encodeURIComponent(name)}`)).total;
}

/* ---------- provisions ---------- */

export const addProvision = (_hid: string, p: ProvisionInput) => api('POST', '/provisions', p);
export const updateProvision = (id: string, p: ProvisionInput) => api('PUT', `/provisions/${id}`, p);
export const deleteProvision = (id: string) => api('DELETE', `/provisions/${id}`);
export async function applyTap(p: Provision, count: number): Promise<Status> {
  return (await api<{ status: Status }>('POST', `/provisions/${p.id}/tap`, { count })).status;
}
export const resetProvision = (id: string) => api('POST', `/provisions/${id}/reset`);
export const resetUrgencies = () => api('POST', '/provisions/reset-urgent');
export const markBought = (ids: string[]) => api('POST', '/provisions/bought', { ids });
export const tileStats = (provisionId: string) => api<TapStat[]>('GET', `/provisions/${provisionId}/stats`);

/* ---------- messages ---------- */

export const sendMessage = (_hid: string, _name: string, _role: Role, content: string) => api('POST', '/messages', { content });
export const clearMessages = (_hid: string) => api('DELETE', '/messages');

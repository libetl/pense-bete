import { WebPushError, sendNotification } from 'web-push';
import { query } from './db';

/**
 * Push notifications, two channels:
 * - Web Push (PWA, browsers). VAPID keys come from the environment: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
 *   (generated once with `npx web-push generate-vapid-keys`) and VAPID_SUBJECT (contact URL).
 * - Expo Push Service (native Android app): free HTTP API in front of FCM, addressed with Expo push tokens.
 * Without VAPID keys, Web Push is simply disabled; the app keeps working with the version polling.
 */
function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { subject: process.env.VAPID_SUBJECT ?? 'https://pense-bete-foyer.netlify.app', publicKey, privateKey };
}

export const vapidPublicKey = () => vapid()?.publicKey ?? null;

export type PushPayload = { title: string; body: string; tag: string };

type Kind = 'web' | 'expo';
type SubscriptionRow = { endpoint: string; kind: Kind; p256dh: string | null; auth: string | null; badge: number };

/**
 * Web Push endpoints must belong to a browser push service: the server POSTs to them, so any other URL would
 * let a member make the function call arbitrary hosts (SSRF).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const isPushEndpoint = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(h => h.test(u.hostname));
  } catch {
    return false;
  }
};

/** Expo push tokens look like ExponentPushToken[xxxxxxxx]; they are only ever sent to exp.host. */
const EXPO_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/;

/**
 * Stores (or moves to this member) the push registration of one device: a Web Push subscription
 * ({ endpoint, keys }) or a native Expo push token ({ expoToken }). Returns false if it is malformed.
 */
export async function saveSubscription(memberId: string, sub: unknown) {
  const s = sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; expoToken?: unknown } | null;
  let row: { endpoint: string; kind: Kind; p256dh: string | null; auth: string | null };
  if (typeof s?.expoToken === 'string') {
    if (!EXPO_TOKEN.test(s.expoToken)) return false;
    row = { endpoint: s.expoToken, kind: 'expo', p256dh: null, auth: null };
  } else {
    const endpoint = s?.endpoint, p256dh = s?.keys?.p256dh, auth = s?.keys?.auth;
    if (typeof endpoint !== 'string' || endpoint.length > 1000 || !isPushEndpoint(endpoint)) return false;
    if (typeof p256dh !== 'string' || p256dh.length > 200 || typeof auth !== 'string' || auth.length > 100) return false;
    row = { endpoint, kind: 'web', p256dh, auth };
  }
  // One device = one endpoint/token: it follows the household currently selected on that device
  await query(
    `INSERT INTO push_subscriptions (endpoint, member_id, kind, p256dh, auth, created_at) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (endpoint) DO UPDATE SET member_id=EXCLUDED.member_id, kind=EXCLUDED.kind, p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth`,
    [row.endpoint, memberId, row.kind, row.p256dh, row.auth, Date.now()]);
  return true;
}

export async function deleteSubscription(memberId: string, endpoint: unknown) {
  if (typeof endpoint !== 'string') return;
  await query('DELETE FROM push_subscriptions WHERE endpoint=$1 AND member_id=$2', [endpoint, memberId]);
}

const forget = (endpoint: string) => query('DELETE FROM push_subscriptions WHERE endpoint=$1', [endpoint]);

async function sendWeb(keys: NonNullable<ReturnType<typeof vapid>>, s: SubscriptionRow, payload: PushPayload) {
  try {
    await sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh ?? '', auth: s.auth ?? '' } },
      JSON.stringify({ ...payload, badge: s.badge }),
      {
        vapidDetails: keys,
        TTL: 12 * 3600, // a shopping reminder older than half a day is not worth delivering
        urgency: 'high',
        topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
      });
  } catch (e) {
    if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) await forget(s.endpoint);
    else console.error('[push] web send failed', e instanceof WebPushError ? e.statusCode : e);
  }
}

type ExpoTicket = { status: 'ok' | 'error'; details?: { error?: string } };

/** Expo Push Service: up to 100 messages per request; tickets come back in the same order. */
async function sendExpo(subs: SubscriptionRow[], payload: PushPayload) {
  for (let i = 0; i < subs.length; i += 100) {
    const batch = subs.slice(i, i + 100);
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(batch.map(s => ({
          to: s.endpoint, title: payload.title, body: payload.body, channelId: 'default', priority: 'high',
          ttl: 12 * 3600, badge: s.badge, data: { type: 'pb-changed', badge: s.badge },
        }))),
      });
      const tickets = ((await res.json()) as { data?: ExpoTicket[] }).data ?? [];
      await Promise.all(tickets.map((t, j) =>
        t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? forget(batch[j].endpoint) : null));
      if (!res.ok) console.error('[push] expo send failed', res.status);
    } catch (e) {
      console.error('[push] expo send failed', e);
    }
  }
}

/**
 * Notifies every registered device of the household's other members, with each recipient's badge count
 * (emergencies of the household + messages that member hasn't read). Registrations reported as gone are
 * deleted; other failures are only logged, never surfaced to the writer.
 */
export async function notifyHousehold(householdId: string, exceptMemberId: string, payload: PushPayload) {
  const subs = await query<SubscriptionRow>(
    `SELECT s.endpoint, s.kind, s.p256dh, s.auth,
            ((SELECT count(*) FROM provisions p WHERE p.household_id = m.household_id AND p.status = 'urgent')
           + (SELECT count(*) FROM messages g WHERE g.household_id = m.household_id AND g.created_at > m.last_read_at
                AND NOT (g.sender_name = m.display_name AND g.sender_role = m.role)))::int AS badge
       FROM push_subscriptions s JOIN members m ON m.id = s.member_id
      WHERE m.household_id=$1 AND m.id<>$2`, [householdId, exceptMemberId]);
  const keys = vapid();
  await Promise.all([
    ...(keys ? subs.filter(s => s.kind === 'web').map(s => sendWeb(keys, s, payload)) : []),
    sendExpo(subs.filter(s => s.kind === 'expo'), payload),
  ]);
}

import { StyleSheet } from 'react-native';
import { IS_TV } from './tv';
import { dateOf, daysSince } from './db';
import type { Provision, Status } from './db';

export const C = {
  bg: '#F8FAFC',
  card: '#FFFFFF',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#1E293B',
  muted: '#64748B',
  faint: '#94A3B8',
  pink: '#DB2777',
  red: '#DC2626',
};

/** Tile look per status (colors from the prototype). */
export const TILE: Record<Status, { bg: string; border: string; fg: string; badgeBg: string; badgeFg: string; badge: string; sub: string }> = {
  ok: { bg: '#FFFFFF', border: '#E2E8F0', fg: '#1E293B', badgeBg: '#F1F5F9', badgeFg: '#64748B', badge: 'En stock', sub: '1x rose · 2x soir · 3x urgence' },
  pink1: { bg: '#FDF2F8', border: '#FBCFE8', fg: '#500724', badgeBg: '#FBCFE8', badgeFg: '#831843', badge: 'Jour 1 · À penser', sub: 'Appuyé 1 fois' },
  pink2: { bg: '#F9C6DF', border: '#F472B6', fg: '#500724', badgeBg: '#DB2777', badgeFg: '#fff', badge: '2 jours de suite', sub: "J'ai oublié, j'y penserai demain" },
  pink3: { bg: '#E8458B', border: '#BE185D', fg: '#fff', badgeBg: '#fff', badgeFg: '#BE185D', badge: '3j · Pense-bête renforcé', sub: 'Épinglé en accueil' },
  double: { bg: '#FEF3C7', border: '#FBBF24', fg: '#451A03', badgeBg: '#F59E0B', badgeFg: '#fff', badge: 'Double tap ⏰', sub: 'Avant de rentrer demain soir' },
  urgent: { bg: '#DC2626', border: '#991B1B', fg: '#fff', badgeBg: '#fff', badgeFg: '#B91C1C', badge: '🚨 URGENCE', sub: 'Provision indispensable manquante !' },
};

export const PRIORITY: Record<Status, number> = { urgent: 0, pink3: 1, double: 2, pink2: 3, pink1: 4, ok: 5 };

export function toastFor(s: Status, name: string): [string, string] {
  const map: Record<Status, [string, string]> = {
    urgent: [`🚨 TRIPLE TAP : ${name}`, 'Alerte : provision indispensable manquante !'],
    double: [`⏰ DOUBLE TAP : ${name}`, '« Zut, faut que je le fasse avant de rentrer demain soir »'],
    pink1: [`🌸 SIMPLE TAP : ${name}`, 'Tuile rosée : à garder en tête.'],
    pink2: [`💗 2 JOURS D'AFFILÉE : ${name}`, "« J'ai oublié et j'y penserai demain »"],
    pink3: [`📌 3 JOURS D'AFFILÉE : ${name}`, "Épinglé dans le pense-bête renforcé de l'accueil !"],
    ok: [name, ''],
  };
  return map[s];
}

export const ui = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  wrap: { flex: 1, width: '100%', maxWidth: IS_TV ? 1100 : 640, alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: C.text },
  h2: { fontSize: 15, fontWeight: '700', color: C.text, marginVertical: 10 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.borderStrong, borderRadius: 12, padding: 12, marginBottom: 12, fontSize: 16 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: '#fff', marginRight: 6, marginBottom: 6 },
  chipOn: { backgroundColor: C.pink, borderColor: C.pink },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 16 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  checkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderColor: C.border },
  empty: { color: C.muted, marginVertical: 24, textAlign: 'center' },
  hint: { color: C.muted, fontSize: 12, marginVertical: 12 },
});

/** "aujourd'hui" / "hier" / "5 jours", for "depuis …" phrases. */
export function sinceLabel(n: number | null): string {
  if (n === null || n <= 0) return 'aujourd’hui';
  return n === 1 ? 'hier' : `${n} jours`;
}

/** Sentence describing how long the tile has been in its current status. */
export function statusAge(item: Provision): string {
  if (item.status === 'ok') {
    if (!item.restocked_at) return 'En stock';
    const d = new Date(item.restocked_at);
    const when = `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    return `En stock · réinitialisé le ${when}`;
  }
  const n = daysSince(item.status_since);
  return n === null || n <= 0 ? 'Dans cet état depuis aujourd’hui' : `Dans cet état depuis ${sinceLabel(n)}`;
}

/** Tile sub-line derived from the tap dates (streaks, deadlines, age); static text otherwise. */
export function tileSub(item: Provision): string {
  const age = daysSince(item.status_since);
  if (item.status === 'urgent') {
    if (item.double_tap_date) {
      const n = daysSince(item.double_tap_date) ?? 0;
      return `⏰ Double tap d’il y a ${n} j · échéance dépassée`;
    }
    return age && age > 0 ? `Indispensable manquant depuis ${sinceLabel(age)} !` : TILE.urgent.sub;
  }
  if (item.status === 'double') {
    // Double tap on day D means "before coming home on day D+1"
    if (!age || age <= 0) return TILE.double.sub;
    return 'À faire avant de rentrer ce soir ! Sinon 🚨 demain';
  }
  if (item.status === 'pink3') {
    const pinned = daysSince(item.status_since);
    if (pinned !== null && pinned >= 1) return `Épinglé depuis ${sinceLabel(pinned)} · 1 tap = 🚨`;
  }
  if (item.status === 'ok' && item.restocked_at) {
    const n = daysSince(dateOf(item.restocked_at)) ?? 0;
    const label = n <= 0 ? 'aujourd’hui' : n === 1 ? 'hier'
      : `le ${new Date(item.restocked_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
    return `↺ Réinitialisé ${label}`;
  }
  const isPink = item.status === 'pink1' || item.status === 'pink2' || item.status === 'pink3';
  const since = daysSince(item.last_tap_date);
  if (!isPink || since === null) return TILE[item.status].sub;
  if (since <= 0) return item.status === 'pink3' ? 'Épinglé en accueil · tapé aujourd’hui' : 'Tapé aujourd’hui';
  if (since === 1) {
    if (item.consecutive_days >= 3) return 'Épinglé en accueil · tapé hier';
    return `Tapé hier · re-tape pour ${item.consecutive_days + 1} j d’affilée`;
  }
  return `Série interrompue (dernier tap il y a ${since} j)`;
}

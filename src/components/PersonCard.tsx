import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colorFor, initialOf } from '../lib/avatar';
import * as db from '../lib/db';
import type { Member, Provision, TapStat } from '../lib/db';
import { C } from '../lib/theme';
import { Focusable } from './Focusable';
import { MemberBadge } from './MemberBadge';

type Props = {
  /**
   * Tile to show, and the person whose badge was pressed on it; null = hidden.
   * Without a person (opened from the tile menu), the card lists everyone who pressed the tile.
   */
  target: { name: string | null; item: Provision } | null;
  members: Member[];
  onClose: () => void;
};

const roleLabel = (name: string, members: Member[]) => {
  const m = members.find(x => x.display_name === name);
  if (!m) return 'Ancien membre';
  return m.role === 'resident' ? 'Habitant' : 'Invité';
};

function formatWhen(ts: number) {
  const d = new Date(ts);
  const date = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `le ${date} à ${time}`;
}

/** Short form for lists: "4 déc. à 18:42". */
function formatShort(ts: number) {
  const d = new Date(ts);
  const date = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return `${date} à ${time}`;
}

/** Tile statistics: per-person presses, focused on one person when their badge was pressed. */
export function PersonCard({ target, members, onClose }: Props) {
  const [stats, setStats] = useState<TapStat[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!target) return;
    let alive = true;
    Promise.all([db.tileStats(target.item.id), target.name ? db.memberTotal(target.name) : 0]).then(([st, n]) => {
      if (!alive) return;
      setStats(st);
      setTotal(n);
    });
    return () => {
      alive = false;
      setStats(null);
    };
  }, [target]);

  const mine = stats?.find(st => st.member_name === target?.name);
  const max = Math.max(1, ...(stats ?? []).map(st => st.presses));

  return (
    <Modal visible={!!target} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose} accessibilityLabel="Fermer" focusable={false}>
        <Pressable style={s.card} onPress={() => {}} focusable={false}>
          {target && (
            <>
              {target.name ? (
                <>
                  <View style={s.head}>
                    <View style={[s.avatar, { backgroundColor: colorFor(target.name) }]}>
                      <Text style={s.avatarTxt}>{initialOf(target.name)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{target.name}</Text>
                      <Text style={{ color: C.muted }}>{roleLabel(target.name, members)}</Text>
                    </View>
                  </View>

                  <Text style={s.line}>
                    {mine
                      ? <>A appuyé sur <Text style={s.bold}>{target.item.icon_emoji ?? '📦'} {target.item.name}</Text> pour la dernière fois {formatWhen(mine.last_at)}.</>
                      : stats
                        ? 'Dernier appui sur cette tuile antérieur à l’historique.'
                        : '…'}
                  </Text>
                </>
              ) : (
                <View style={s.head}>
                  <Text style={{ fontSize: 40 }}>{target.item.icon_emoji ?? '📦'}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{target.item.name}</Text>
                    <Text style={{ color: C.muted }}>
                      {stats ? `${stats.length} personne${stats.length > 1 ? 's ont' : ' a'} appuyé` : '…'}
                    </Text>
                  </View>
                </View>
              )}

              <Text style={s.h2}>Statistiques sur {target.item.name} depuis le début</Text>
              {stats?.map(st => (
                <View key={st.member_name} style={s.statRow}>
                  <View style={s.statWho}>
                    <MemberBadge name={st.member_name} />
                    <Text style={[s.statName, st.member_name === target.name && s.bold]} numberOfLines={1}>
                      {st.member_name}
                    </Text>
                  </View>
                  <View style={s.barTrack}>
                    <View style={[s.bar, { width: `${(st.presses / max) * 100}%`, backgroundColor: colorFor(st.member_name) }]} />
                  </View>
                  <View style={s.statRight}>
                    <Text style={[s.statCount, st.member_name === target.name && s.bold]}>
                      {st.presses} appui{st.presses > 1 ? 's' : ''}
                    </Text>
                    {/* Whole-tile view: when each person last pressed */}
                    {!target.name && <Text style={s.statWhen}>{formatShort(st.last_at)}</Text>}
                  </View>
                </View>
              ))}
              {stats && !stats.length && <Text style={{ color: C.muted }}>Pas encore d’historique pour cette tuile.</Text>}

              {target.name && (
                <Text style={[s.line, { marginTop: 14, color: C.muted }]}>
                  Au total, {target.name} a appuyé {total} fois sur les tuiles du foyer.
                </Text>
              )}

              <Focusable style={s.close} onPress={onClose} accessibilityRole="button" hasTVPreferredFocus>
                <Text style={{ fontWeight: '700', color: C.text }}>Fermer</Text>
              </Focusable>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 20, width: '100%', maxWidth: 480, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { color: '#fff', fontSize: 24, fontWeight: '800' },
  name: { fontSize: 20, fontWeight: '800', color: C.text },
  line: { color: '#334155', lineHeight: 21 },
  bold: { fontWeight: '800', color: C.text },
  h2: { fontSize: 14, fontWeight: '700', color: C.text, marginTop: 16, marginBottom: 8 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  statWho: { width: 110, flexDirection: 'row', alignItems: 'center', gap: 6 },
  statName: { flex: 1, color: '#334155' },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: '#F1F5F9', overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  statRight: { width: 96, alignItems: 'flex-end' },
  statCount: { textAlign: 'right', color: '#334155' },
  statWhen: { fontSize: 11, color: C.muted, marginTop: 1 },
  close: { alignSelf: 'flex-end', marginTop: 16, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.borderStrong },
});

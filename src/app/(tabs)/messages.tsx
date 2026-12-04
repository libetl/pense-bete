import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../../components/Btn';
import { ScreenHeader } from '../../components/ScreenHeader';
import * as db from '../../lib/db';
import { useConfirm } from '../../components/ConfirmDialog';
import { useStore } from '../../lib/store';
import { C, ui } from '../../lib/theme';

/** Local calendar day key of a timestamp, used to detect day changes between messages. */
const dayKey = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** "Aujourd'hui", "Hier", or e.g. "lundi 1 décembre" (year added when not the current one). */
function dayLabel(ts: number) {
  const now = Date.now();
  if (dayKey(ts) === dayKey(now)) return 'Aujourd’hui';
  if (dayKey(ts) === dayKey(now - 864e5)) return 'Hier';
  const d = new Date(ts);
  const label = d.toLocaleDateString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long',
    ...(d.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }),
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default function MessagesScreen() {
  const { house, me, msgs, reload } = useStore();
  const confirm = useConfirm();
  const [text, setText] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);
  const meId = me?.id;
  const lastRead = me?.last_read_at ?? 0;
  const latest = msgs.length ? msgs[msgs.length - 1].created_at : 0;

  // Snapshot of the previous visit date, taken when the tab gains focus: the stored date is moved
  // forward right away, but the "Nouveaux messages" line must stay until the member leaves the tab.
  const lastReadRef = useRef(lastRead);
  useEffect(() => { lastReadRef.current = lastRead; }, [lastRead]);
  const [unreadFrom, setUnreadFrom] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!meId) return; // re-snapshot when the signed-in member changes (dev member switch)
      setUnreadFrom(lastReadRef.current);
      return () => setUnreadFrom(null);
    }, [meId]),
  );

  // While this tab is visible, move the member's "last visit" date forward whenever newer messages exist
  useFocusEffect(
    useCallback(() => {
      if (!meId || latest <= lastRead) return;
      db.markMessagesRead(meId, latest).then(reload);
    }, [meId, latest, lastRead, reload]),
  );

  if (!house || !me) return null;

  const isMine = (m: (typeof msgs)[number]) => m.sender_name === me.display_name && m.sender_role === me.role;
  // First message from someone else posted after the previous visit
  const firstUnreadId = unreadFrom === null ? null : msgs.find(m => m.created_at > unreadFrom && !isMine(m))?.id;

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    await db.sendMessage(house.id, me.display_name, me.role, t);
    await reload();
  };

  const clear = async () => {
    if (await confirm('Effacer les messages ?', 'Tous les messages du foyer seront supprimés.', 'Effacer')) {
      await db.clearMessages(house.id);
      await reload();
    }
  };

  return (
    <SafeAreaView style={ui.root} edges={['top']}>
      <KeyboardAvoidingView style={ui.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScreenHeader />
        <ScrollView
          ref={scroll}
          contentContainerStyle={{ padding: 16 }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          {msgs.map((m, i) => {
            const mine = isMine(m);
            const newDay = i === 0 || dayKey(m.created_at) !== dayKey(msgs[i - 1].created_at);
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <View style={s.dayRow} accessibilityRole="header">
                    <View style={s.dayLine} />
                    <Text style={s.dayTxt}>{dayLabel(m.created_at)}</Text>
                    <View style={s.dayLine} />
                  </View>
                )}
                {m.id === firstUnreadId && (
                  <View style={s.dayRow} accessibilityRole="header" accessibilityLabel="Nouveaux messages">
                    <View style={[s.dayLine, s.newLine]} />
                    <Text style={[s.dayTxt, { color: C.pink }]}>Nouveaux messages</Text>
                    <View style={[s.dayLine, s.newLine]} />
                  </View>
                )}
                <View style={[s.msg, m.sender_role === 'resident' && s.res, mine && { alignSelf: 'flex-end' }]}>
                  <Text style={s.who}>
                    {m.sender_name} ({m.sender_role === 'resident' ? 'Habitant' : 'Invité'}) ·{' '}
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Text style={{ color: C.text }}>{m.content}</Text>
                </View>
              </Fragment>
            );
          })}
          {!msgs.length && <Text style={ui.empty}>Aucun message.</Text>}
          {me.role === 'resident' && msgs.length > 0 && (
            <Text style={[ui.hint, { textAlign: 'center' }]} onPress={clear}>🗑️ Effacer la conversation</Text>
          )}
        </ScrollView>
        <View style={s.composer}>
          <TextInput
            style={[ui.input, { flex: 1, marginBottom: 0 }]}
            placeholder={me.role === 'guest' ? 'Dire aux habitants ce qui manque…' : 'Écrire un message…'}
            value={text}
            onChangeText={setText}
            onSubmitEditing={send}
            maxLength={500}
            returnKeyType="send"
          />
          <Btn primary label="Envoyer" onPress={send} disabled={!text.trim()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  msg: { backgroundColor: '#fff', borderRadius: 14, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: C.border, maxWidth: '88%', alignSelf: 'flex-start' },
  res: { backgroundColor: '#FCE7F3', borderColor: '#FBCFE8' },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 12 },
  dayLine: { flex: 1, height: 1, backgroundColor: C.border },
  newLine: { backgroundColor: C.pink },
  dayTxt: { fontSize: 12, fontWeight: '700', color: C.muted },
  who: { fontSize: 12, color: C.muted, marginBottom: 4 },
  composer: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderTopWidth: 1, borderColor: C.border, backgroundColor: C.bg },
});

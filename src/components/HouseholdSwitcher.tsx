import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as db from '../lib/db';
import { useStore } from '../lib/store';
import { C, ui } from '../lib/theme';
import { FOCUS_RING } from '../lib/tv';
import { Btn } from './Btn';
import { Focusable } from './Focusable';

const ROLE_LABEL = { resident: 'Habitant', guest: 'Invité' } as const;

/**
 * Household title that doubles as a select: lists every household of the account (resident or guest),
 * switches between them (a pure selection, no household is left), and joins one more with an invite code.
 * @param focusDownTo TV: native tag the remote focus goes to when pressing down from the title.
 */
export function HouseholdSwitcher({ focusDownTo }: { focusDownTo?: number | null }) {
  const { house, households, reload, showToast } = useStore();
  const [open, setOpen] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!house) return null;

  const close = () => {
    setOpen(false);
    setJoining(false);
    setCode('');
    setError(null);
  };

  const select = async (id: string, name: string) => {
    if (id === house.id) return close();
    setBusy(true);
    try {
      await db.switchHousehold(id);
      await reload();
      close();
      showToast(`🏠 Bienvenue chez ${name}`);
    } catch {
      /* the API error toast is already shown */
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await db.joinHousehold(code);
      if (!r.ok) return setError(r.error);
      await reload();
      close();
      if (r.already) showToast(`🏠 Bienvenue chez ${r.householdName}`);
      else showToast(`👋 Bienvenue chez ${r.householdName}`, 'Vous êtes invité·e : un habitant peut vous faire emménager.');
    } catch {
      /* the API error toast is already shown */
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Focusable
        style={s.trigger}
        nextFocusDown={focusDownTo ?? undefined}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Foyer : ${house.name}. Changer de foyer`}
      >
        <Text style={[ui.title, s.title]} numberOfLines={1}>{house.name}</Text>
        <Text style={s.caret}>▾</Text>
      </Focusable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        {/* The backdrop closes on touch, but is not a D-pad focus target */}
        <Pressable style={s.overlay} onPress={close} focusable={false}>
          <Pressable style={s.menu} onPress={() => {}} focusable={false}>
            <Text style={s.menuTitle}>Mes foyers</Text>
            <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
              {households.map(h => {
                const current = h.id === house.id;
                return (
                  <Focusable
                    key={h.id}
                    style={({ pressed }) => [s.row, current && s.rowOn, pressed && s.rowPressed]}
                    focusStyle={s.rowFocus}
                    onPress={() => select(h.id, h.name)}
                    disabled={busy}
                    hasTVPreferredFocus={current}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: current }}
                    accessibilityLabel={`${h.name}, ${ROLE_LABEL[h.role]}`}
                  >
                    <Text style={s.check}>{current ? '✓' : ''}</Text>
                    <Text style={s.rowName} numberOfLines={1}>{h.name}</Text>
                    <Text style={[s.role, h.role === 'resident' ? s.roleResident : s.roleGuest]}>{ROLE_LABEL[h.role]}</Text>
                  </Focusable>
                );
              })}

              <View style={s.separator} />
              {joining ? (
                <View style={s.joinBox}>
                  <TextInput
                    style={[ui.input, { marginBottom: 8 }]}
                    placeholder="Code, ex. THOME-AB3K-9XQ2"
                    value={code}
                    onChangeText={t => { setCode(t); setError(null); }}
                    maxLength={db.MAX_INVITE_CODE_LENGTH}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    autoFocus
                    accessibilityLabel="Code d’invitation"
                    returnKeyType="go"
                    onSubmitEditing={join}
                  />
                  {error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
                  <View style={s.joinActions}>
                    <Btn label="Annuler" onPress={() => { setJoining(false); setError(null); }} />
                    <Btn primary label={busy ? 'Un instant…' : 'Rejoindre'} onPress={join} disabled={!code.trim() || busy} />
                  </View>
                </View>
              ) : (
                <Focusable
                  style={({ pressed }) => [s.row, pressed && s.rowPressed]}
                  focusStyle={s.rowFocus}
                  onPress={() => setJoining(true)}
                  disabled={busy}
                  accessibilityRole="button"
                >
                  <Text style={s.check}>＋</Text>
                  <Text style={[s.rowName, { color: C.pink }]}>Ajouter un code d’invitation</Text>
                </Focusable>
              )}
            </ScrollView>
            {busy && !joining && <ActivityIndicator color={C.pink} style={{ marginTop: 8 }} />}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  // Same look as the former plain title; the caret is the only hint that it opens a list
  trigger: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', gap: 6, borderRadius: 10 },
  title: { flexShrink: 1 },
  caret: { fontSize: 16, color: C.muted, marginTop: 4 },
  overlay: { flex: 1, backgroundColor: '#0006', paddingTop: 64, paddingHorizontal: 16 },
  menu: {
    backgroundColor: '#fff', borderRadius: 16, padding: 8, width: '100%', maxWidth: 420, alignSelf: 'center',
    shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  menuTitle: { fontSize: 13, fontWeight: '700', color: C.muted, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 2, borderColor: 'transparent',
  },
  rowOn: { backgroundColor: '#FCE7F3' },
  rowPressed: { backgroundColor: '#F1F5F9' },
  rowFocus: { ...FOCUS_RING, borderWidth: 2 },
  check: { width: 20, textAlign: 'center', fontWeight: '800', color: C.pink, fontSize: 16 },
  rowName: { flex: 1, fontSize: 16, fontWeight: '600', color: C.text },
  role: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  roleResident: { backgroundColor: '#DCFCE7', color: '#166534' },
  roleGuest: { backgroundColor: '#F1F5F9', color: C.muted },
  separator: { height: 1, backgroundColor: C.border, marginVertical: 6, marginHorizontal: 8 },
  joinBox: { padding: 8 },
  joinActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  error: { color: C.red, fontWeight: '600', marginBottom: 8 },
});

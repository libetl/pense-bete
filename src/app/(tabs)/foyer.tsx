import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState, type ComponentRef } from 'react';
import { findNodeHandle, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../../components/Btn';
import { Focusable } from '../../components/Focusable';
import { MemberBadge } from '../../components/MemberBadge';
import { ScreenHeader } from '../../components/ScreenHeader';
import * as db from '../../lib/db';
import * as push from '../../lib/push';
import type { Member, Role } from '../../lib/db';
import { useConfirm } from '../../components/ConfirmDialog';
import { useStore } from '../../lib/store';
import { C, ui } from '../../lib/theme';
import { FOCUS_RING, IS_TV } from '../../lib/tv';

type FocusNode = ComponentRef<typeof Pressable>;
/** Native tag of a node on TV, where D-pad links need it (findNodeHandle throws on the web). */
const tvTag = (node: FocusNode | null) => (IS_TV && node && findNodeHandle(node)) || null;

export default function FoyerScreen() {
  const { house, members, me, reload, showToast } = useStore();
  const confirm = useConfirm();
  // TV: down from the invite code goes straight to "☐ Habitant" of the first editable member (the geometric
  // focus search would land on whatever sits below the right end of the wide code box), and back up again
  const [codeTag, setCodeTag] = useState<number | null>(null);
  const [firstRoleTag, setFirstRoleTag] = useState<number | null>(null);
  const codeRef = useCallback((node: FocusNode | null) => setCodeTag(tvTag(node)), []);
  const firstRoleRef = useCallback((node: FocusNode | null) => setFirstRoleTag(tvTag(node)), []);
  const [houseName, setHouseName] = useState(house?.name ?? '');
  // Resync the field when another household is shown (React's "adjust state during render" pattern)
  const [shownHouseId, setShownHouseId] = useState(house?.id);
  if (house && house.id !== shownHouseId) {
    setShownHouseId(house.id);
    setHouseName(house.name);
  }
  if (!house || !me) return null;
  const renamed = houseName.trim() && houseName.trim() !== house.name;
  const resident = me.role === 'resident';
  const firstEditableId = resident ? members.find(m => m.id !== me.id)?.id : undefined;

  const copyCode = async () => {
    await Clipboard.setStringAsync(house.invite_code);
    showToast('📋 Code copié', `${house.invite_code} est dans le presse-papiers.`);
  };

  const rename = async () => {
    const n = houseName.trim();
    if (!n || n === house.name) return;
    await db.renameHousehold(house.id, n);
    await reload();
    showToast('🏠 Foyer renommé', `Il s’appelle désormais « ${n} ».`);
  };

  const signOut = async () => {
    // This device must stop receiving the household's notifications (needs the session, so before signing out)
    await push.disablePush().catch(() => {});
    await db.signOut();
    await reload();
  };

  const remove = async (m: Member) => {
    if (m.id === me.id) return showToast('Impossible', 'Vous ne pouvez pas vous retirer vous-même.');
    if (await confirm(`Retirer ${m.display_name} ?`, 'Ce membre n’aura plus accès au foyer.', 'Retirer')) {
      await db.removeMember(m.id);
      await reload();
    }
  };

  const changeRole = async (m: Member, role: Role) => {
    if (m.role === role) return;
    try {
      await db.setMemberRole(m.id, role);
    } catch (e) {
      return showToast('Changement impossible', e instanceof Error ? e.message : String(e));
    }
    await reload();
    showToast(
      role === 'resident' ? `🏠 ${m.display_name} a emménagé` : `👋 ${m.display_name} est désormais invité·e`,
      role === 'resident' ? 'Il ou elle peut taper les tuiles et gérer le foyer.' : 'Lecture seule et messages uniquement.',
    );
  };

  const resetAll = async () => {
    if (await confirm('Supprimer le foyer ?', 'Toutes les provisions, membres et messages seront effacés. Action irréversible.')) {
      await db.resetHousehold(house.id);
      await reload();
    }
  };

  return (
    <SafeAreaView style={ui.root} edges={['top']}>
      <View style={ui.wrap}>
        <ScreenHeader />
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
          <Text style={ui.h2}>Nom du foyer</Text>
          {resident ? (
            <View style={s.renameRow}>
              <TextInput
                style={[ui.input, { flex: 1, marginBottom: 0 }]}
                value={houseName}
                onChangeText={setHouseName}
                onSubmitEditing={rename}
                maxLength={40}
                accessibilityLabel="Nom du foyer"
              />
              <Btn primary label="Renommer" onPress={rename} disabled={!renamed} />
            </View>
          ) : (
            <Text style={{ color: C.text, fontSize: 16 }}>{house.name}</Text>
          )}

          <Text style={ui.h2}>Code d’invitation</Text>
          <Focusable
            ref={codeRef}
            style={s.codeBox}
            focusStyle={s.codeBoxFocus}
            onPress={copyCode}
            nextFocusDown={firstRoleTag ?? undefined}
            accessibilityRole="button"
            accessibilityLabel="Copier le code d'invitation"
          >
            <Text style={s.code}>{house.invite_code}</Text>
            <Text style={{ color: C.muted }}>📋 Copier</Text>
          </Focusable>
          <Text style={s.codeHint}>
            À la connexion, la personne coche « J’ai une invitation » et saisit ce code. Déjà connectée ailleurs, elle
            touche le nom de son foyer en haut puis « ＋ Ajouter un code d’invitation ». Elle rejoint le foyer en invitée
            sans quitter les siens, puis un habitant peut la faire passer habitante dans la liste des membres.
          </Text>

          <Text style={ui.h2}>Membres</Text>
          {members.map(m => (
            <Pressable
              key={m.id}
              style={ui.checkRow}
              onLongPress={resident ? () => remove(m) : undefined}
              // TV: the row itself is only a long-press target, its buttons carry the D-pad focus
              focusable={!IS_TV}
            >
              <View style={s.badge}><MemberBadge name={m.display_name} /></View>
              {resident && m.id !== me.id ? (
                <>
                  <Text style={{ flex: 1, color: C.text }}>{m.display_name}</Text>
                  {ROLES.map(x => (
                    <Focusable
                      key={x}
                      ref={m.id === firstEditableId && x === ROLES[0] ? firstRoleRef : undefined}
                      nextFocusUp={m.id === firstEditableId ? codeTag ?? undefined : undefined}
                      style={s.roleCheck}
                      focusStyle={s.smallFocus}
                      onPress={() => changeRole(m, x)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: m.role === x }}
                      accessibilityLabel={`${m.display_name} : ${ROLE_LABEL[x]}`}
                      hitSlop={6}
                    >
                      <Text style={s.checkBox}>{m.role === x ? '☑' : '☐'}</Text>
                      <Text style={{ color: C.text }}>{ROLE_LABEL[x]}</Text>
                    </Focusable>
                  ))}
                  <Focusable style={s.removeBtn} focusStyle={s.smallFocus} onPress={() => remove(m)} accessibilityRole="button" accessibilityLabel={`Retirer ${m.display_name}`}>
                    <Text style={{ color: C.red }}>Retirer</Text>
                  </Focusable>
                </>
              ) : (
                <Text style={{ flex: 1, color: C.text }}>
                  {m.display_name}{m.id === me.id ? ' (vous)' : ''} — {ROLE_LABEL[m.role]}
                </Text>
              )}
            </Pressable>
          ))}

          {!IS_TV && <NotificationsSection />}

          {resident && (
            <>
              <Text style={[ui.h2, { marginTop: 32 }]}>Zone sensible</Text>
              <Btn danger label="Supprimer le foyer" onPress={resetAll} />
            </>
          )}

          <View style={{ marginTop: 32 }}>
            <Btn label={`↩ Se déconnecter (${me.display_name})`} onPress={signOut} />
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const PUSH_HINT: Record<push.PushState, string> = {
  on: 'Cet appareil est prévenu des urgences, des courses faites et des nouveaux messages.',
  off: 'Soyez prévenu des urgences, des courses faites et des nouveaux messages, même app fermée.',
  denied: 'Notifications bloquées : autorisez-les pour ce site dans les réglages du navigateur.',
  'install-first': 'Sur iPhone : touchez Partager ▸ « Sur l’écran d’accueil », puis ouvrez Pense-Bête depuis l’icône.',
  unsupported: 'Ce navigateur ne gère pas les notifications web.',
};

/** Push notifications opt-in of this device (Web Push on the web, Expo push on Android). */
function NotificationsSection() {
  const { showToast } = useStore();
  const [state, setState] = useState<push.PushState | null>(null);
  useEffect(() => { push.pushState().then(setState, () => setState('unsupported')); }, []);
  if (!state) return null;

  const toggle = async () => {
    try {
      const next = state === 'on' ? await push.disablePush() : await push.enablePush();
      setState(next);
      if (next === 'on') showToast('🔔 Notifications activées', 'Vous serez prévenu même quand l’app est fermée.');
      if (next === 'denied') showToast('🔕 Notifications refusées', PUSH_HINT.denied);
    } catch (e) {
      showToast('⚠️ Oups', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <Text style={[ui.h2, { marginTop: 32 }]}>Notifications</Text>
      <Text style={[s.codeHint, { marginBottom: 10 }]}>{PUSH_HINT[state]}</Text>
      {(state === 'on' || state === 'off') && (
        <Btn label={state === 'on' ? '🔕 Désactiver sur cet appareil' : '🔔 Activer les notifications'} onPress={toggle} />
      )}
    </>
  );
}

const ROLES: Role[] = ['resident', 'guest'];
const ROLE_LABEL: Record<Role, string> = { resident: 'Habitant', guest: 'Invité' };

const s = StyleSheet.create({
  badge: { marginRight: 10 },
  // Small targets: transparent border always there, so the focus ring doesn't shift the row
  roleCheck: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 8,
    paddingHorizontal: 6, paddingVertical: 4, borderRadius: 10, borderWidth: 2, borderColor: 'transparent',
  },
  removeBtn: { paddingHorizontal: 6, paddingVertical: 4, borderRadius: 10, borderWidth: 2, borderColor: 'transparent' },
  smallFocus: { ...FOCUS_RING, borderWidth: 2, transform: [{ scale: 1.08 }] },
  codeBoxFocus: { ...FOCUS_RING, borderWidth: 3, padding: 12, transform: [{ scale: 1.02 }] },
  checkBox: { fontSize: 20, color: C.pink },
  codeHint: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 6 },
  codeBox: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff',
    borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 14,
  },
  renameRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  code: { fontSize: 22, fontWeight: '800', color: C.pink, letterSpacing: 1 },
});

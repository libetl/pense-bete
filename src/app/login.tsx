import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../components/Btn';
import * as db from '../lib/db';
import { useStore } from '../lib/store';
import { C, ui } from '../lib/theme';

/** Sign-in or sign-up with first name + password, optionally joining an existing household with its invite code. */
export default function Login() {
  const { reload, showToast } = useStore();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hasInvite, setHasInvite] = useState(false);
  const [invite, setInvite] = useState('');
  const [guestVisit, setGuestVisit] = useState<db.GuestVisit | null>(null);
  useEffect(() => {
    db.lastGuestVisit().then(setGuestVisit);
  }, []);
  const valid = !!name.trim() && password.length > 0 && (!hasInvite || !!invite.trim());

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      let r: Awaited<ReturnType<typeof db.signIn>>;
      try {
        r = await db.signIn(name, password, hasInvite ? invite : undefined);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Connexion impossible. Vérifiez votre réseau.');
        return;
      }
      if (!r.ok) {
        setError(r.error);
        return;
      }
      await reload();
      if (r.kind === 'created') {
        showToast(`🏠 Bienvenue ! « ${r.householdName} » est créé`, 'Vous pouvez le renommer dans l’onglet Foyer.');
      } else if (r.kind === 'joined') {
        showToast(`👋 Bienvenue dans « ${r.householdName} » !`, 'Vous êtes invité·e : un habitant peut vous faire emménager depuis l’onglet Foyer.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={ui.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[ui.wrap, { padding: 24, justifyContent: 'center' }]}>
          <Text style={{ fontSize: 56, textAlign: 'center' }}>🧻🌸🚨</Text>
          <Text style={[ui.title, { textAlign: 'center', marginVertical: 8 }]}>Pense-Bête</Text>
          <Text style={{ color: C.muted, textAlign: 'center', marginBottom: 24, lineHeight: 21 }}>
            Entrez un mot de passe pour vous connecter ou créer votre compte. Si vous n’avez pas de compte,
            un foyer dont vous serez le premier habitant sera créé, sauf si vous avez un code d’invitation
            pour rejoindre un foyer existant.
          </Text>
          {guestVisit && (
            <Text style={s.guestNote} accessibilityLiveRegion="polite">
              Vous étiez connecté·e en tant qu’invité·e à « {guestVisit.household} » la fois précédente.
            </Text>
          )}
          <TextInput
            style={ui.input}
            placeholder="Prénom"
            value={name}
            onChangeText={t => { setName(t); setError(null); }}
            maxLength={30}
            autoCapitalize="words"
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
          />
          <TextInput
            style={ui.input}
            placeholder="Mot de passe"
            value={password}
            onChangeText={t => { setPassword(t); setError(null); }}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          <View style={s.inviteRow}>
            <Pressable
              style={s.inviteCheck}
              onPress={() => { setHasInvite(v => !v); setError(null); }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: hasInvite }}
              hitSlop={8}
            >
              <Text style={s.checkBox}>{hasInvite ? '☑' : '☐'}</Text>
              <Text style={s.checkLabel}>J’ai une invitation</Text>
            </Pressable>
            {hasInvite && (
              <TextInput
                style={[ui.input, s.inviteInput]}
                placeholder="Code, ex. THOME-AB3K-9XQ2"
                value={invite}
                onChangeText={t => { setInvite(t); setError(null); }}
                maxLength={db.MAX_INVITE_CODE_LENGTH}
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus
                accessibilityLabel="Code d’invitation"
                returnKeyType="go"
                onSubmitEditing={submit}
              />
            )}
          </View>
          {error && (
            <Text style={{ color: C.red, marginBottom: 12, fontWeight: '600' }} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
          <Btn primary label={busy ? 'Connexion…' : 'Continuer'} onPress={submit} disabled={!valid || busy} />
          {Platform.OS === 'web' && !!APK_URL && (
            <View style={s.apk}>
              <Text style={s.apkLink} onPress={() => Linking.openURL(APK_URL!)} accessibilityRole="link">
                📱 Télécharger l’appli Android (téléphone et Google TV)
              </Text>
              <Text style={s.apkHint}>
                À l’installation, Android demande d’autoriser les applis de cette source : c’est normal, elle ne vient pas du Play Store.
              </Text>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Signed Android APK (EAS build artifact), set at web build time; the link is hidden until then. */
const APK_URL = process.env.EXPO_PUBLIC_APK_URL;

const s = StyleSheet.create({
  // Fixed height so the row does not jump when the code field appears
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginBottom: 12 },
  inviteCheck: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  checkBox: { fontSize: 22, color: C.pink },
  checkLabel: { color: C.text, fontWeight: '600' },
  inviteInput: { flex: 1, marginBottom: 0 },
  apk: { marginTop: 28, alignItems: 'center' },
  apkLink: { color: C.pink, fontWeight: '700', textAlign: 'center' },
  apkHint: { color: C.muted, fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 17 },
  guestNote: {
    backgroundColor: '#FCE7F3', borderColor: '#FBCFE8', borderWidth: 1, borderRadius: 12,
    padding: 12, marginBottom: 14, color: '#831843', lineHeight: 20,
  },
});

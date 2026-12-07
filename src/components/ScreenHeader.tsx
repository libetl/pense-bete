import { useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { APK_URL, isAndroidBrowser } from '../lib/apk';
import * as db from '../lib/db';
import { IS_TV } from '../lib/tv';
import { Btn } from './Btn';
import { Focusable } from './Focusable';
import { HouseholdSwitcher } from './HouseholdSwitcher';
import { MemberBadge } from './MemberBadge';
import { useStore } from '../lib/store';
import { C, ui } from '../lib/theme';

/** Household title, signed-in member, help and (dev only) simulated "+1 day", shared by every tab. */
/**
 * @param focusDownTo TV: native tag of the element the remote focus goes to when pressing down from the
 *   header buttons (e.g. the selected category), instead of whatever element is geometrically closest.
 */
export function ScreenHeader({ focusDownTo }: { focusDownTo?: number | null } = {}) {
  const { house, me, items, today, reload, showToast } = useStore();
  const [help, setHelp] = useState(false);
  if (!house || !me) return null;
  const missing = items.filter(i => i.status !== 'ok').length;
  const apkUrl = isAndroidBrowser() ? APK_URL : undefined;

  const [y, m, d] = today.split('-').map(Number);
  const dateLabel = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // Dev-only: shifts the clock by one day to test streaks without waiting until tomorrow.
  const nextDay = async () => {
    db.setDayOffset(db.getOffset() + 1);
    // Shown before reloading, so an automatic-escalation toast raised by the reload wins
    showToast(`🧪 Simulation : ${db.dayStr()}`, 'Décalage en mémoire uniquement, remis à zéro au redémarrage.');
    await reload();
  };


  return (
    <View>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <HouseholdSwitcher focusDownTo={focusDownTo} />
          <View style={s.subRow}>
            <Text style={s.sub}>
              {missing ? `${missing} à acheter` : 'Tout est en stock'} · {dateLabel}{db.getOffset() ? ' 🧪' : ''} ·
            </Text>
            {/* Badge and name stay together when the line wraps */}
            <View style={s.meRow}>
              <MemberBadge name={me.display_name} />
              <Text style={s.sub}>{me.display_name} ({me.role === 'resident' ? 'Habitant' : 'Invité'})</Text>
            </View>
          </View>
        </View>
        <Focusable style={s.round} nextFocusDown={focusDownTo ?? undefined} onPress={() => setHelp(true)} accessibilityRole="button" accessibilityLabel="Aide">
          <Text style={s.roundTxt}>?</Text>
        </Focusable>
        {/* Android phone / Google TV browsing the web app: offer the native app */}
        {apkUrl && (
          <Focusable
            style={s.round}
            nextFocusDown={focusDownTo ?? undefined}
            onPress={() => Linking.openURL(apkUrl)}
            accessibilityRole="link"
            accessibilityLabel="Télécharger l’appli Android"
          >
            <Text style={s.roundIcon}>📦</Text>
          </Focusable>
        )}
        {__DEV__ && (
          <Focusable style={s.round} nextFocusDown={focusDownTo ?? undefined} onPress={nextDay} accessibilityRole="button" accessibilityLabel="Simuler le jour suivant (dev)">
            <Text style={s.roundTxt}>+1j</Text>
          </Focusable>
        )}
      </View>

      <Modal visible={help} transparent animationType="fade" onRequestClose={() => setHelp(false)}>
        {/* The backdrop closes on touch, but is not a D-pad focus target */}
        <Pressable style={s.overlay} onPress={() => setHelp(false)} focusable={false}>
          <View style={s.sheet}>
            <Text style={ui.title}>Comment ça marche</Text>
            <Text style={s.help}>
              🌸 1 tap : il manque quelque chose.{'\n'}
              💗 1 tap deux jours de suite : « j’ai oublié, j’y penserai demain ».{'\n'}
              📌 1 tap trois jours de suite : pense-bête renforcé sur l’accueil.{'\n'}
              🚨 1 tap sur un pense-bête renforcé depuis la veille : urgence.{'\n'}
              ⏰ Double tap : à faire avant de rentrer demain soir, sinon urgence le surlendemain.{'\n'}
              🚨 Triple tap : urgence, provision indispensable manquante.{'\n'}
              ✏️ {IS_TV ? 'Appui long sur OK, ou bouton « ⋯ » de la barre du bas' : 'Appui long'} : statistiques, éditer, réinitialiser ou supprimer la tuile.{'\n\n'}
              Les jours d’affilée se calculent tout seuls d’après la date de vos derniers taps.
            </Text>
            <View style={s.helpClose}>
              <Btn label="Fermer" onPress={() => setHelp(false)} preferredFocus />
            </View>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 14 },
  subRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2, marginTop: 2 },
  meRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sub: { color: C.muted },
  round: {
    minWidth: 40, height: 40, borderRadius: 20, paddingHorizontal: 8, backgroundColor: '#fff',
    borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center',
  },
  roundTxt: { fontWeight: '700', color: '#475569' },
  roundIcon: { fontSize: 18 },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: '#fff', borderRadius: 18, padding: 20, maxWidth: 560, width: '100%', alignSelf: 'center' },
  help: { marginTop: 12, lineHeight: 24, color: '#334155' },
  helpClose: { alignItems: 'flex-end', marginTop: 16 },
});

import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../components/Btn';
import * as db from '../lib/db';
import { closeModal } from '../lib/nav';
import { useStore } from '../lib/store';
import { PRIORITY, TILE, ui } from '../lib/theme';

/** Approximate native modal dismiss duration. */
const MODAL_CLOSE_MS = 350;

export default function ChecklistScreen() {
  const { items, reload, showToast } = useStore();
  const [sel, setSel] = useState<string[]>([]);
  const missing = items.filter(i => i.status !== 'ok').sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status]);
  const toggle = (id: string) => setSel(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]));

  const done = async () => {
    // Close first so the tiles are visible while they glide to their new place
    closeModal();
    if (!sel.length) return;
    await db.markBought(sel);
    await new Promise(r => setTimeout(r, Platform.OS === 'web' ? 0 : MODAL_CLOSE_MS));
    await reload();
    showToast(`🛍️ ${sel.length} provision(s) remise(s) en stock`, 'Les tuiles correspondantes sont repassées en blanc.');
  };

  return (
    <SafeAreaView style={ui.root}>
      <View style={ui.wrap}>
        <Text style={[ui.title, { padding: 16 }]}>Qu’avez-vous acheté ?</Text>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {missing.length > 0 && (
            <Text
              style={[ui.hint, { marginTop: 0 }]}
              onPress={() => setSel(sel.length === missing.length ? [] : missing.map(i => i.id))}
            >
              {sel.length === missing.length ? '☐ Tout désélectionner' : '☑ Tout sélectionner'}
            </Text>
          )}
          {missing.map(i => (
            <Pressable key={i.id} style={ui.checkRow} onPress={() => toggle(i.id)} accessibilityRole="checkbox" accessibilityState={{ checked: sel.includes(i.id) }}>
              <Text style={{ fontSize: 22, marginRight: 10 }}>{sel.includes(i.id) ? '☑' : '☐'}</Text>
              <Text style={{ fontSize: 16, flex: 1 }}>{i.icon_emoji ?? '📦'} {i.name}</Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: TILE[i.status].badgeFg, backgroundColor: TILE[i.status].badgeBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' }}>
                {TILE[i.status].badge}
              </Text>
            </Pressable>
          ))}
          {!missing.length && <Text style={ui.empty}>Tout est en stock 🎉</Text>}
        </ScrollView>
        <View style={[ui.row, { padding: 16, marginTop: 0 }]}>
          <Btn label="Annuler" onPress={closeModal} />
          <Btn primary label={`Valider (${sel.length})`} onPress={done} />
        </View>
      </View>
    </SafeAreaView>
  );
}

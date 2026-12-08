import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Focusable } from './Focusable';
import { C } from '../lib/theme';
import { tv } from '../lib/tv';

/** Curated tile icons with the most logical product name, grouped like the provision categories. */
const GROUPS: { id: string; label: string; items: [emoji: string, name: string | null][] }[] = [
  { id: 'hygiene', label: '🧼 Hygiène', items: [
    ['🧻', 'Papier toilette'], ['🧼', 'Savon'], ['🧴', 'Savon liquide'], ['🪥', 'Dentifrice'], ['🪒', 'Rasoirs'],
    ['🧽', 'Éponges'], ['🩹', 'Pansements'], ['💊', 'Médicaments'], ['🧷', 'Épingles'], ['💄', 'Maquillage'],
    ['🪮', 'Peigne'], ['🛁', 'Gel douche'],
  ] },
  { id: 'frais', label: '🥛 Frais', items: [
    ['🥛', 'Lait'], ['🧈', 'Beurre'], ['🧀', 'Fromage'], ['🥚', 'Œufs'], ['🥩', 'Viande'], ['🍗', 'Poulet'],
    ['🐟', 'Poisson'], ['🥗', 'Salade'], ['🍎', 'Pommes'], ['🍌', 'Bananes'], ['🥕', 'Carottes'], ['🍅', 'Tomates'],
    ['🥦', 'Brocolis'], ['🍋', 'Citrons'],
  ] },
  { id: 'epicerie', label: '🍝 Épicerie', items: [
    ['🍝', 'Pâtes'], ['🍚', 'Riz'], ['🥫', 'Conserves'], ['🫙', 'Mayonnaise'], ['☕', 'Café'], ['🍵', 'Thé'],
    ['🍪', 'Biscuits'], ['🍫', 'Chocolat'], ['🥖', 'Baguette'], ['🍞', 'Pain de mie'], ['🧂', 'Sel'],
    ['🫒', 'Huile d’olive'], ['🍯', 'Miel'], ['🥣', 'Céréales'], ['🌾', 'Farine'], ['🛒', null],
  ] },
  { id: 'boissons', label: '🧃 Boissons', items: [
    ['💧', 'Eau minérale'], ['🧃', 'Jus d’orange'], ['🥤', 'Soda'], ['🍷', 'Vin'], ['🍺', 'Bière'],
    ['🧋', 'Thé glacé'], ['🍾', 'Champagne'], ['🧉', 'Maté'],
  ] },
  { id: 'entretien', label: '🧽 Entretien', items: [
    ['🫧', 'Liquide vaisselle'], ['🧽', 'Éponges'], ['🧹', 'Balai'], ['🧺', 'Lessive'], ['🗑️', 'Sacs poubelle'],
    ['🪣', 'Produit ménager'], ['🧤', 'Gants'], ['💡', 'Ampoules'], ['🔋', 'Piles'], ['🕯️', 'Bougies'],
  ] },
  { id: 'animaux', label: '🐶 Animaux', items: [
    ['🦴', 'Croquettes'], ['🐶', 'Nourriture chien'], ['🐱', 'Nourriture chat'], ['🐟', 'Nourriture poisson'],
    ['🥩', 'Pâtée'], ['🐾', 'Litière'],
  ] },
  { id: 'divers', label: '📦 Divers', items: [
    ['📦', null], ['🎁', 'Cadeau'], ['✉️', 'Timbres'], ['🖊️', 'Stylos'], ['🧸', 'Jouet'], ['🌱', 'Terreau'],
    ['💐', 'Fleurs'], ['⭐', null],
  ] },
];

/** Provision category each emoji group maps to: picking an emoji always sets its category. */
const GROUP_CATEGORY: Record<string, string | null> = {
  hygiene: 'hygiene', frais: 'frais', epicerie: 'epicerie', boissons: 'boissons', entretien: 'entretien',
  animaux: 'animaux', divers: 'divers',
};

/** What the picked cell suggests for the rest of the form. */
export type EmojiSuggestion = { name: string | null; category: string | null };

type Props = { value: string | null; onChange: (emoji: string, suggestion: EmojiSuggestion) => void; category?: string };

/** Emoji "select": a button showing the current icon, opening a grid of curated emojis. */
export function EmojiSelect({ value, onChange, category }: Props) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  // The provision's own category first, so the relevant icons are right at hand
  const groups = [...GROUPS].sort((a, b) => Number(b.id === category) - Number(a.id === category));
  // TV: the remote focus starts on the current icon (its first occurrence), else on the first cell
  const startGroup = groups.find(g => g.items.some(([e]) => e === value)) ?? groups[0];
  const startEmoji = startGroup.items.some(([e]) => e === value) ? value : startGroup.items[0][0];

  const pick = (e: string, name: string | null, groupId: string) => {
    onChange(e, { name, category: GROUP_CATEGORY[groupId] ?? null });
    setOpen(false);
  };

  return (
    <>
      <Focusable
        style={s.trigger}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Emoji de la tuile : ${value ?? 'aucun'}. Changer`}
      >
        <Text style={s.current}>{value ?? '📦'}</Text>
        <Text style={s.caret}>Changer ▾</Text>
      </Focusable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        {/* The backdrop and the sheet only react to touch: on TV they must not take the D-pad focus,
            otherwise OK lands on the sheet's no-op handler instead of an emoji */}
        <Pressable style={s.overlay} onPress={() => setOpen(false)} accessibilityLabel="Fermer" focusable={false}>
          <Pressable style={[s.sheet, { paddingBottom: 12 + insets.bottom }]} onPress={() => {}} focusable={false}>
            <Text style={s.title}>Choisir une image</Text>
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingBottom: 8 }}>
              {groups.map(g => (
                <View key={g.id}>
                  <Text style={s.group}>{g.label}</Text>
                  <View style={s.grid}>
                    {g.items.map(([e, name]) => (
                      <Focusable
                        key={`${g.id}-${e}`}
                        onPress={() => pick(e, name, g.id)}
                        hasTVPreferredFocus={g.id === startGroup.id && e === startEmoji}
                        style={({ pressed }) => [s.cell, e === value && s.cellOn, pressed && { backgroundColor: '#F1F5F9' }]}
                        focusStyle={s.cellFocus}
                        accessibilityRole="button"
                        accessibilityLabel={name ? `${e} ${name}` : e}
                        accessibilityState={{ selected: e === value }}
                      >
                        <Text style={s.emoji}>{e}</Text>
                      </Focusable>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
            <Focusable style={s.close} onPress={() => setOpen(false)} accessibilityRole="button">
              <Text style={{ fontWeight: '700', color: C.text, fontSize: tv(14) }}>Fermer</Text>
            </Focusable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  trigger: {
    flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', marginBottom: 12,
    paddingVertical: 8, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: '#fff',
  },
  current: { fontSize: tv(28) },
  caret: { fontWeight: '700', color: '#475569', fontSize: tv(14) },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16,
    width: '100%', maxWidth: tv(640), alignSelf: 'center',
  },
  title: { fontSize: tv(18), fontWeight: '800', color: C.text, marginBottom: 4 },
  group: { fontSize: tv(13), fontWeight: '700', color: C.muted, marginTop: 12, marginBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: tv(46), height: tv(46), borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  cellOn: { borderColor: C.pink, backgroundColor: '#FCE7F3' },
  // Same width as the idle border, so the focused cell doesn't push its neighbours
  cellFocus: { borderColor: '#2563EB', backgroundColor: '#DBEAFE', transform: [{ scale: 1.2 }], elevation: 8 },
  emoji: { fontSize: tv(26) },
  close: { alignSelf: 'flex-end', marginTop: 8, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.borderStrong },
});

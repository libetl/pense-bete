import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../components/Btn';
import { EmojiSelect, EmojiSuggestion } from '../components/EmojiSelect';
import { Focusable } from '../components/Focusable';
import * as db from '../lib/db';
import { CATEGORIES } from '../lib/db';
import { useConfirm } from '../components/ConfirmDialog';
import { closeModal } from '../lib/nav';
import { useStore } from '../lib/store';
import { ui } from '../lib/theme';
import { FOCUS_RING, IS_TV, tv } from '../lib/tv';

/** Add a provision, or edit/delete it when opened with `?id=`. */
export default function ProvisionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { house, items, reload, showToast } = useStore();
  const confirm = useConfirm();
  const existing = id ? items.find(i => i.id === id) : undefined;

  const [name, setName] = useState(existing?.name ?? '');
  const [cat, setCat] = useState(existing?.category ?? 'epicerie');
  const [emoji, setEmoji] = useState<string | null>(existing?.icon_emoji ?? '🛒');
  // A photo set earlier is kept until an emoji is picked; new photos can no longer be added.
  const [photo, setPhoto] = useState<string | null>(existing?.custom_image_uri ?? null);
  const [autoName, setAutoName] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);

  if (!house) return null;

  // Picking an icon always moves the category along, and pre-fills the name when it is empty or still
  // the previous suggestion (a name typed by hand is never overwritten).
  const pickEmoji = (e: string, suggestion: EmojiSuggestion) => {
    setEmoji(e);
    setPhoto(null);
    const untouched = !name.trim() || (autoName !== null && name === autoName);
    if (untouched && suggestion.name) {
      setName(suggestion.name);
      setAutoName(suggestion.name);
    }
    if (suggestion.category) setCat(suggestion.category);
  };

  const save = async () => {
    const n = name.trim();
    if (!n) return showToast('Nom manquant', 'Donnez un nom à la provision.');
    const input = { name: n, category: cat, emoji: photo ? null : emoji, photo };
    if (existing) await db.updateProvision(existing.id, input);
    else await db.addProvision(house.id, input);
    await reload();
    showToast(existing ? `✏️ ${n} modifié` : `✅ ${n} ajouté`);
    closeModal();
  };

  const remove = async () => {
    if (!existing) return;
    if (await confirm(`Supprimer ${existing.name} ?`, 'La tuile disparaîtra du foyer.')) {
      await db.deleteProvision(existing.id);
      await reload();
      showToast(`🗑️ ${existing.name} supprimé`);
      closeModal();
    }
  };

  return (
    <SafeAreaView style={ui.root}>
      {/* Scrollable form above a fixed footer, so the buttons stay reachable on small screens */}
      <View style={ui.wrap}>
        <Text style={[ui.title, { padding: 16, paddingBottom: 0 }]}>
          {existing ? 'Modifier la provision' : 'Ajouter une provision'}
        </Text>

        <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
          <Text style={ui.h2}>Icône</Text>
          <EmojiSelect value={emoji} category={cat} onChange={pickEmoji} />

          <Text style={ui.h2}>Nom</Text>
          <TextInput
            style={[ui.input, IS_TV && s.inputTv, IS_TV && nameFocused && s.inputFocus]}
            placeholder="Nom"
            value={name}
            onChangeText={setName}
            onFocus={() => setNameFocused(true)}
            onBlur={() => setNameFocused(false)}
            maxLength={40}
          />

          <Text style={ui.h2}>Catégorie</Text>
          <View style={ui.wrapRow}>
            {CATEGORIES.slice(1).map(x => (
              <Focusable
                key={x.id}
                onPress={() => setCat(x.id)}
                style={[ui.chip, cat === x.id && ui.chipOn]}
                focusStyle={s.chipFocus}
                accessibilityRole="button"
                accessibilityState={{ selected: cat === x.id }}
              >
                <Text style={{ color: cat === x.id ? '#fff' : '#475569', fontSize: tv(14) }}>{x.emoji} {x.label}</Text>
              </Focusable>
            ))}
          </View>
        </ScrollView>

        <View style={[ui.row, { padding: 16, marginTop: 0 }]}>
          <Btn label="Annuler" onPress={closeModal} />
          <Btn primary label="Enregistrer" onPress={save} />
          {existing && <Btn danger label="🗑️ Supprimer" onPress={remove} />}
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  // Thick border from the start, so gaining the focus only changes its colour (no layout jump)
  inputTv: { fontSize: tv(16), borderWidth: 3 },
  inputFocus: { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
  // Same as the home screen chips: thicker border with padding reduced by the same amount, so the chip keeps
  // its size and the neighbours don't move; the blue ring stays visible on the pink selected chip too
  chipFocus: {
    ...FOCUS_RING, borderWidth: 3, paddingVertical: 6, paddingHorizontal: 12, transform: [{ scale: 1.1 }], zIndex: 1,
  },
});

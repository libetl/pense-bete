import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn } from '../components/Btn';
import { EmojiSelect, EmojiSuggestion } from '../components/EmojiSelect';
import * as db from '../lib/db';
import { CATEGORIES, PRESETS } from '../lib/db';
import { useConfirm } from '../components/ConfirmDialog';
import { closeModal } from '../lib/nav';
import { useStore } from '../lib/store';
import { C, ui } from '../lib/theme';

/** Add a provision, or edit/delete it when opened with `?id=`. */
export default function ProvisionScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { house, items, reload, showToast } = useStore();
  const confirm = useConfirm();
  const existing = id ? items.find(i => i.id === id) : undefined;

  const [name, setName] = useState(existing?.name ?? '');
  const [cat, setCat] = useState(existing?.category ?? 'epicerie');
  const [emoji, setEmoji] = useState<string | null>(existing?.icon_emoji ?? '🛒');
  const [photo, setPhoto] = useState<string | null>(existing?.custom_image_uri ?? null);
  const [autoName, setAutoName] = useState<string | null>(null);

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

  const pick = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.4, base64: true,
    });
    const asset = r.canceled ? undefined : r.assets[0];
    if (asset?.base64) setPhoto(`data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}`);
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
      <ScrollView contentContainerStyle={[ui.wrap, { padding: 16 }]}>
        <Text style={ui.title}>{existing ? 'Modifier la provision' : 'Ajouter une provision'}</Text>

        {!existing && (
          <>
            <Text style={ui.h2}>Images standard</Text>
            <View style={ui.wrapRow}>
              {PRESETS.map(p => (
                <Pressable
                  key={p.id}
                  style={[s.preset, name === p.name && { borderColor: C.pink }]}
                  onPress={() => { setName(p.name); setCat(p.category); setEmoji(p.emoji); setPhoto(null); }}
                >
                  <Text style={{ fontSize: 26 }}>{p.emoji}</Text>
                  <Text style={{ fontSize: 11 }} numberOfLines={1}>{p.name}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={ui.h2}>Ou personnalisée</Text>
          </>
        )}

        <TextInput style={ui.input} placeholder="Nom" value={name} onChangeText={setName} maxLength={40} />
        <View style={ui.wrapRow}>
          {CATEGORIES.slice(1).map(x => (
            <Pressable key={x.id} onPress={() => setCat(x.id)} style={[ui.chip, cat === x.id && ui.chipOn]}>
              <Text style={{ color: cat === x.id ? '#fff' : '#475569' }}>{x.emoji} {x.label}</Text>
            </Pressable>
          ))}
        </View>
        <EmojiSelect value={emoji} category={cat} onChange={pickEmoji} />

        <View style={[ui.row, { marginTop: 12 }]}>
          <Btn label={photo ? 'Changer ma photo' : '📷 Utiliser ma photo'} onPress={pick} />
          {photo && <Btn label="Retirer la photo" onPress={() => setPhoto(null)} />}
          {photo
            ? <Image source={{ uri: photo }} style={{ width: 56, height: 56, borderRadius: 10 }} />
            : <Text style={{ fontSize: 34 }}>{emoji ?? '📦'}</Text>}
        </View>

        <View style={[ui.row, { marginTop: 24 }]}>
          <Btn label="Annuler" onPress={closeModal} />
          <Btn primary label="Enregistrer" onPress={save} />
          {existing && <Btn danger label="🗑️ Supprimer" onPress={remove} />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  preset: { width: 78, alignItems: 'center', padding: 8, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff' },
});

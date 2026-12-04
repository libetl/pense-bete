import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Collapsible } from '../../components/Collapsible';
import { PersonCard } from '../../components/PersonCard';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Tile } from '../../components/Tile';
import { TileGrid } from '../../components/TileGrid';
import { TileMenu } from '../../components/TileMenu';
import { Toolbar } from '../../components/Toolbar';
import { TvScrollArrows } from '../../components/TvScrollArrows';
import { useGridFormat } from '../../lib/layout';
import { IS_TV } from '../../lib/tv';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useConfirm } from '../../components/ConfirmDialog';
import * as db from '../../lib/db';
import { CATEGORIES, Provision } from '../../lib/db';
import { useStore } from '../../lib/store';
import { PRIORITY, toastFor, ui } from '../../lib/theme';

const buzz = (count: number) => {
  if (Platform.OS === 'web') return;
  if (count >= 3) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  else Haptics.impactAsync(count === 2 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
};

export default function TilesScreen() {
  const { me, members, items, reload, showToast } = useStore();
  const confirm = useConfirm();
  const format = useGridFormat();
  const wide = format.name === 'wide';
  const [cat, setCat] = useState('all');
  const [menuItem, setMenuItem] = useState<Provision | null>(null);
  // TV scroll indicators: where we are in the list, and how much there is
  const [scroll, setScroll] = useState({ y: 0, viewH: 0, contentH: 0 });
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    setScroll({ y: contentOffset.y, viewH: layoutMeasurement.height, contentH: contentSize.height });
  };

  // Tile statistics card: focused on one person (badge pressed) or the whole tile (name null, from the menu)
  const [person, setPerson] = useState<{ name: string | null; item: Provision } | null>(null);
  const resident = me?.role === 'resident';

  const missing = useMemo(() => items.filter(i => i.status !== 'ok'), [items]);
  const urgent = items.filter(i => i.status === 'urgent');
  const pinned = items.filter(i => i.status === 'pink3');
  const shown = useMemo(() => {
    let list = resident ? items : missing;
    if (cat !== 'all') list = list.filter(i => i.category === cat);
    return [...list].sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status]);
  }, [items, missing, resident, cat]);

  const onTaps = async (item: Provision, count: number) => {
    if (!resident) {
      return showToast('Mode invité (lecture seule)', 'Seuls les habitants peuvent appuyer sur les tuiles. Envoyez-leur un message !');
    }
    buzz(count);
    const escalated = count === 1 && db.isStalePin(item);
    const st = await db.applyTap(item, count);
    await reload();
    const [title, sub] = escalated
      ? [`📌➜🚨 PENSE-BÊTE IGNORÉ : ${item.name}`, 'Épinglé depuis la veille et toujours pas acheté : passage en urgence !']
      : toastFor(st, item.name);
    showToast(title, sub);
  };

  const resetTile = async (item: Provision) => {
    await db.resetProvision(item.id);
    await reload();
    showToast(`↺ ${item.name} réinitialisé`, 'La tuile est repassée en blanc, les autres sont inchangées.');
  };

  const deleteTile = async (item: Provision) => {
    if (!(await confirm(`Supprimer ${item.name} ?`, 'La tuile disparaîtra complètement du foyer.'))) return;
    await db.deleteProvision(item.id);
    await reload();
    showToast(`🗑️ ${item.name} supprimé`);
  };

  const resetUrgencies = async () => {
    if (!urgent.length) return showToast('Aucune urgence', 'Il n’y a aucune alerte rouge à réinitialiser.');
    await db.resetUrgencies();
    await reload();
    showToast(`✅ ${urgent.length} urgence(s) réinitialisée(s)`, 'Les roses et les « avant demain soir » sont conservés.');
  };

  return (
    <SafeAreaView style={ui.root} edges={['top']}>
      <View style={[ui.wrap, { maxWidth: format.maxWidth }]}>
        <ScreenHeader />
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 32, paddingRight: IS_TV ? 120 : 16 }}
          onScroll={onScroll}
          scrollEventThrottle={64}
          onLayout={e => { const h = e.nativeEvent.layout.height; setScroll(s => ({ ...s, viewH: h })); }}
          onContentSizeChange={(_w, h) => setScroll(s => ({ ...s, contentH: h }))}
        >
          <Collapsible open={urgent.length > 0}>
            <View style={s.alertBox}>
              <Text style={s.alertTitle}>🚨 Provision indispensable manquante</Text>
              <Text style={s.alertTxt}>{urgent.map(i => `${i.icon_emoji ?? '📦'} ${i.name}`).join('   ')}</Text>
            </View>
          </Collapsible>
          <Collapsible open={pinned.length > 0}>
            <View style={s.pinBox}>
              <Text style={s.pinTitle}>📌 Pense-bête renforcé</Text>
              <Text style={s.pinTxt}>{pinned.map(i => `${i.icon_emoji ?? '📦'} ${i.name}`).join('   ')}</Text>
            </View>
          </Collapsible>

          <CategoryChips value={cat} onChange={setCat} wide={wide} />

          <TileGrid
            items={shown}
            renderTile={(i, width) => (
              <Tile
                item={i}
                width={width}
                onTaps={k => onTaps(i, k)}
                onLongPress={resident ? () => setMenuItem(i) : undefined}
                onBadgePress={name => setPerson({ name, item: i })}
              />
            )}
          />
          {!shown.length && (
            <Text style={ui.empty}>{resident ? 'Aucune tuile dans cette catégorie.' : 'Rien ne manque pour le moment 🎉'}</Text>
          )}
        </ScrollView>
        {IS_TV && (
          <TvScrollArrows
            canUp={scroll.y > 4}
            canDown={scroll.y + scroll.viewH < scroll.contentH - 4}
          />
        )}
        {resident && (
          <Toolbar
            actions={[
              {
                icon: '↺', label: urgent.length ? `Urgences (${urgent.length})` : 'Urgences',
                accessibilityLabel: 'Réinitialiser les urgences', disabled: !urgent.length, onPress: resetUrgencies,
              },
              {
                icon: '🛍️', label: missing.length ? `Courses (${missing.length})` : 'Courses',
                accessibilityLabel: 'Check-list des courses', primary: true, disabled: !missing.length,
                onPress: () => router.push('/checklist'),
              },
              { icon: '＋', label: 'Ajouter', accessibilityLabel: 'Ajouter une provision', onPress: () => router.push('/provision') },
            ]}
          />
        )}
      </View>
      <PersonCard target={person} members={members} onClose={() => setPerson(null)} />
      <TileMenu
        item={menuItem}
        onClose={() => setMenuItem(null)}
        onEdit={i => router.push({ pathname: '/provision', params: { id: i.id } })}
        onReset={resetTile}
        onDelete={deleteTile}
        onStats={i => setPerson({ name: null, item: i })}
      />
    </SafeAreaView>
  );
}

/** Category filters: one scrollable row on mobile / TV; wrapped, centered and roomier on wide screens. */
function CategoryChips({ value, onChange, wide }: { value: string; onChange: (id: string) => void; wide: boolean }) {
  const chips = CATEGORIES.map(c => (
    <Pressable key={c.id} onPress={() => onChange(c.id)} style={[ui.chip, wide && s.chipWide, value === c.id && ui.chipOn]}>
      <Text style={[s.chipTxt, wide && s.chipWideTxt, value === c.id && { color: '#fff' }]}>
        {c.emoji} {c.label}
      </Text>
    </Pressable>
  ));
  if (wide) return <View style={s.chipsWide}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12, flexGrow: 0 }}>
      {chips}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  chipTxt: { color: '#475569', fontWeight: '600' },
  chipsWide: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: 4, marginBottom: 20 },
  chipWide: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 24, marginRight: 0, marginBottom: 0 },
  chipWideTxt: { fontSize: 16 },
  alertBox: { backgroundColor: '#FEE2E2', borderColor: '#DC2626', borderWidth: 2, borderRadius: 16, padding: 12, marginBottom: 12 },
  alertTitle: { color: '#B91C1C', fontWeight: '800', fontSize: 16 },
  alertTxt: { color: '#7F1D1D', marginTop: 4, fontSize: 15 },
  pinBox: { backgroundColor: '#FCE7F3', borderColor: '#EC4899', borderWidth: 2, borderRadius: 16, padding: 12, marginBottom: 12 },
  pinTitle: { color: '#BE185D', fontWeight: '800', fontSize: 15 },
  pinTxt: { color: '#831843', marginTop: 4, fontSize: 15 },
});

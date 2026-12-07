import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useCallback, useMemo, useState, type ComponentRef, type Ref } from 'react';
import { findNodeHandle, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { FOCUS_RING, IS_TV, useFocusRing } from '../../lib/tv';
import { useTvLongSelect } from '../../lib/tvRemote';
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
  const { me, members, items, reload, patchItem, showToast } = useStore();
  const confirm = useConfirm();
  const format = useGridFormat();
  const wide = format.name === 'wide';
  const [cat, setCat] = useState('all');
  const [menuItem, setMenuItem] = useState<Provision | null>(null);
  // TV: the toolbar "⋯" opens the menu of the last tile the focus was on; a long press on OK opens the
  // menu of the tile that has the focus right now (none while the focus is on chips, header or toolbar)
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [focusNowId, setFocusNowId] = useState<string | null>(null);
  // TV: pressing down from the header lands on the selected category, not the geometrically closest one
  const [selectedChipTag, setSelectedChipTag] = useState<number | null>(null);
  // (native tags only exist on Android/iOS: findNodeHandle throws on the web, where it is not needed anyway)
  const selectedChipRef = useCallback(
    (node: ChipNode | null) => setSelectedChipTag((IS_TV && node && findNodeHandle(node)) || null),
    [],
  );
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
  const focusedTile = items.find(i => i.id === focusedId) ?? null;
  useTvLongSelect(() => {
    const tile = resident ? items.find(i => i.id === focusNowId) : undefined;
    if (tile) setMenuItem(tile);
  });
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
    // Same rule as the server (shared/model.ts): show the outcome at once, then let the server confirm it
    const local = db.computeTap(item, count, me!.display_name, db.dayStr());
    patchItem(item.id, local);
    const [title, sub] = escalated
      ? [`📌➜🚨 PENSE-BÊTE IGNORÉ : ${item.name}`, 'Épinglé depuis la veille et toujours pas acheté : passage en urgence !']
      : toastFor(local.status, item.name);
    showToast(title, sub);
    // A refused tap already shows the API error toast; the reload then puts the tile back as the server has it
    await db.applyTap(item, count).catch(() => {});
    await reload().catch(() => {});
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
        <ScreenHeader focusDownTo={selectedChipTag} />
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

          <CategoryChips value={cat} onChange={setCat} wide={wide} selectedRef={selectedChipRef} />

          <TileGrid
            items={shown}
            renderTile={(i, width) => (
              <Tile
                item={i}
                width={width}
                onTaps={k => onTaps(i, k)}
                onLongPress={resident ? () => setMenuItem(i) : undefined}
                onBadgePress={name => setPerson({ name, item: i })}
                onFocus={() => { setFocusedId(i.id); setFocusNowId(i.id); }}
                onBlur={() => setFocusNowId(id => (id === i.id ? null : id))}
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
              ...(IS_TV
                ? [{
                    icon: '⋯', label: focusedTile?.name ?? 'Tuile',
                    accessibilityLabel: focusedTile ? `Menu de la tuile ${focusedTile.name}` : 'Menu de la tuile',
                    disabled: !focusedTile, onPress: () => focusedTile && setMenuItem(focusedTile),
                  }]
                : []),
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
type ChipNode = ComponentRef<typeof Pressable>;
type ChipsProps = { value: string; onChange: (id: string) => void; wide: boolean; selectedRef?: Ref<ChipNode> };

function CategoryChips({ value, onChange, wide, selectedRef }: ChipsProps) {
  const chips = CATEGORIES.map(c => (
    <CategoryChip
      key={c.id}
      category={c}
      selected={value === c.id}
      wide={wide}
      onPress={() => onChange(c.id)}
      chipRef={value === c.id ? selectedRef : undefined}
    />
  ));
  if (wide) return <View style={s.chipsWide}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12, flexGrow: 0 }}>
      {chips}
    </ScrollView>
  );
}

type ChipProps = {
  category: (typeof CATEGORIES)[number]; selected: boolean; wide: boolean; onPress: () => void; chipRef?: Ref<ChipNode>;
};

/** One category filter; shows the D-pad focus ring on TV, like the tiles. */
function CategoryChip({ category: c, selected, wide, onPress, chipRef }: ChipProps) {
  const { focused, focusProps } = useFocusRing();
  return (
    <Pressable
      ref={chipRef}
      onPress={onPress}
      {...focusProps}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[ui.chip, wide && s.chipWide, selected && ui.chipOn, focused && s.chipFocus, focused && wide && s.chipWideFocus]}
    >
      <Text style={[s.chipTxt, wide && s.chipWideTxt, selected && { color: '#fff' }]}>
        {c.emoji} {c.label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  // Thicker border with padding reduced by the same amount: the chip keeps its size, neighbours don't move
  chipFocus: {
    ...FOCUS_RING, borderWidth: 3, paddingVertical: 6, paddingHorizontal: 12, transform: [{ scale: 1.1 }], zIndex: 1,
  },
  chipWideFocus: { paddingVertical: 8, paddingHorizontal: 18 },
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

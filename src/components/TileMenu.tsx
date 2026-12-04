import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Provision } from '../lib/db';
import { C, TILE, statusAge } from '../lib/theme';

type Props = {
  item: Provision | null;
  onClose: () => void;
  onEdit: (item: Provision) => void;
  onReset: (item: Provision) => void;
  onDelete: (item: Provision) => void;
  onStats: (item: Provision) => void;
};

/** Bottom action sheet opened by a long press on a tile. */
export function TileMenu({ item, onClose, onEdit, onReset, onDelete, onStats }: Props) {
  const insets = useSafeAreaInsets();
  const act = (fn: (i: Provision) => void) => () => {
    if (!item) return;
    onClose();
    fn(item);
  };

  return (
    <Modal visible={!!item} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose} accessibilityLabel="Fermer le menu">
        {/* Inner Pressable swallows taps so they don't close the sheet */}
        <Pressable style={[s.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => {}}>
          {item && (
            <>
              <View style={s.head}>
                <Text style={{ fontSize: 34 }}>{item.icon_emoji ?? '📦'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={{ color: C.muted }}>{TILE[item.status].badge}</Text>
                  <Text style={{ color: C.muted, fontSize: 12 }}>{statusAge(item)}</Text>
                </View>
              </View>
              {/* Same statistics as the tappers' badges, but reachable without aiming at a tiny badge (big fingers, TV remote) */}
              <Row icon="📊" label="Statistiques de la tuile" hint="Qui a appuyé, combien de fois et quand" onPress={act(onStats)} />
              <Row icon="✏️" label="Éditer la tuile" onPress={act(onEdit)} />
              <Row
                icon="↺"
                label="Réinitialiser uniquement cette tuile"
                hint={item.status === 'ok' ? 'Déjà en stock' : 'Repasse en blanc et remet la série à zéro'}
                disabled={item.status === 'ok'}
                onPress={act(onReset)}
              />
              <Row icon="🗑️" label="Supprimer complètement la tuile" danger onPress={act(onDelete)} />
              <Row icon="✕" label="Annuler" onPress={onClose} />
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

type RowProps = { icon: string; label: string; hint?: string; danger?: boolean; disabled?: boolean; onPress: () => void };

function Row({ icon, label, hint, danger, disabled, onPress }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: '#F1F5F9' }, disabled && { opacity: 0.4 }]}
    >
      <Text style={s.icon}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[s.label, danger && { color: C.red }]}>{label}</Text>
        {!!hint && <Text style={s.hint}>{hint}</Text>}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8,
    width: '100%', maxWidth: 640, alignSelf: 'center',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderBottomWidth: 1, borderColor: C.border },
  name: { fontSize: 18, fontWeight: '800', color: C.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 20 },
  icon: { fontSize: 20, width: 28, textAlign: 'center' },
  label: { fontSize: 16, fontWeight: '600', color: C.text },
  hint: { fontSize: 12, color: C.muted, marginTop: 2 },
});

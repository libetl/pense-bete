import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colorFor, haloFor, initialOf } from '../lib/avatar';
import { tv } from '../lib/tv';

const SIZE = tv(22);
const MAX_VISIBLE = 3;

type Props = { names: string[]; tileBg: string; onPress?: (name: string) => void };

/**
 * Overlapping initial badges of the people who tapped a tile, in the tile's top-right corner.
 * Pressing a badge opens the person's details; it never counts as a tap on the tile.
 */
export function TapperBadges({ names, tileBg, onPress }: Props) {
  if (!names.length) return null;
  const visible = names.slice(0, MAX_VISIBLE);
  const extra = names.length - visible.length;

  return (
    <View style={s.stack} pointerEvents="box-none">
      {visible.map((name, i) => {
        const bg = colorFor(name);
        const halo = haloFor(bg, tileBg);
        return (
          <Pressable
            key={name}
            onPress={() => onPress?.(name)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Détails sur ${name}`}
            style={[
              s.badge,
              { backgroundColor: bg, borderColor: halo ?? tileBg, marginLeft: i ? -6 : 0, zIndex: MAX_VISIBLE - i },
              halo && { shadowColor: halo, shadowOpacity: 0.9, shadowRadius: 4, shadowOffset: { width: 0, height: 0 }, elevation: 3 },
            ]}
          >
            <Text style={s.letter}>{initialOf(name)}</Text>
          </Pressable>
        );
      })}
      {extra > 0 && (
        <Pressable
          onPress={() => onPress?.(names[MAX_VISIBLE])}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${extra} autre(s) personne(s)`}
          style={[s.badge, s.extra, { borderColor: tileBg, marginLeft: -6 }]}
        >
          <Text style={[s.letter, { color: '#1E293B', fontSize: 10 }]}>+{extra}</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  stack: { position: 'absolute', top: 8, right: 8, flexDirection: 'row', alignItems: 'center' },
  badge: {
    width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  extra: { backgroundColor: '#E2E8F0' },
  letter: { color: '#fff', fontSize: tv(11), fontWeight: '800' },
});

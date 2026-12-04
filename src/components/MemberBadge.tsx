import { StyleSheet, Text, View } from 'react-native';
import { colorFor, initialOf } from '../lib/avatar';
import { tv } from '../lib/tv';

const SIZE = tv(22);

/** A member's initial badge, same color and look as on the tiles they tapped, so people recognize themselves. */
export function MemberBadge({ name }: { name: string }) {
  return (
    <View style={[s.badge, { backgroundColor: colorFor(name) }]} accessibilityElementsHidden importantForAccessibility="no">
      <Text style={s.letter}>{initialOf(name)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  badge: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  letter: { color: '#fff', fontSize: tv(11), fontWeight: '800' },
});

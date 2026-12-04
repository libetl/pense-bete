import { StyleSheet, Text, View } from 'react-native';

type Props = { canUp: boolean; canDown: boolean };

/**
 * TV only: HUD-style indicators on the right edge showing there is more content above/below.
 * They never take focus — the D-pad moves between tiles and the list scrolls to follow it.
 */
export function TvScrollArrows({ canUp, canDown }: Props) {
  return (
    <View style={s.rail} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <View style={s.slot}>{canUp && <HudArrow glyph="▲" />}</View>
      <View style={s.slot}>{canDown && <HudArrow glyph="▼" />}</View>
    </View>
  );
}

function HudArrow({ glyph }: { glyph: string }) {
  return (
    <View style={s.btn} focusable={false}>
      {/* targeting-reticle corners */}
      <View style={[s.corner, s.tl]} />
      <View style={[s.corner, s.tr]} />
      <View style={[s.corner, s.bl]} />
      <View style={[s.corner, s.br]} />
      <Text style={s.glyph}>{glyph}</Text>
    </View>
  );
}

const CYAN = '#22D3EE';
const SIZE = 84;

const s = StyleSheet.create({
  rail: { position: 'absolute', right: 18, top: 0, bottom: 0, justifyContent: 'center', gap: 28 },
  slot: { width: SIZE, height: SIZE },
  btn: {
    width: SIZE, height: SIZE, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(8, 20, 40, 0.72)', borderWidth: 2, borderColor: 'rgba(34, 211, 238, 0.55)',
    shadowColor: CYAN, shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6,
  },
  glyph: {
    color: CYAN, fontSize: 34, fontWeight: '900',
    textShadowColor: CYAN, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 },
  },
  corner: { position: 'absolute', width: 16, height: 16, borderColor: CYAN },
  tl: { top: 6, left: 6, borderTopWidth: 3, borderLeftWidth: 3 },
  tr: { top: 6, right: 6, borderTopWidth: 3, borderRightWidth: 3 },
  bl: { bottom: 6, left: 6, borderBottomWidth: 3, borderLeftWidth: 3 },
  br: { bottom: 6, right: 6, borderBottomWidth: 3, borderRightWidth: 3 },
});

import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { tappers } from '../lib/db';
import type { Provision } from '../lib/db';
import { TapperBadges } from './TapperBadges';
import { FOCUS_RING, tv, useFocusRing } from '../lib/tv';
import { isLongSelectRelease } from '../lib/tvRemote';
import { TILE, tileSub } from '../lib/theme';

/** Delay used to tell a single tap from a double/triple tap. */
const MULTI_TAP_MS = 310;

function Pulse() {
  const [a] = useState(() => new Animated.Value(0.15));
  useEffect(() => {
    const nd = Platform.OS !== 'web';
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: nd }),
        Animated.timing(a, { toValue: 0.15, duration: 700, useNativeDriver: nd }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [a]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.pulse, { opacity: a }]} />;
}

type Props = {
  item: Provision;
  width: number;
  onTaps: (count: number) => void;
  onLongPress?: () => void;
  onBadgePress?: (name: string) => void;
  /** TV: the remote focus landed on this tile (its menu is then reachable from the toolbar). */
  onFocus?: () => void;
  /** TV: the remote focus left this tile. */
  onBlur?: () => void;
};

export function Tile({ item, width, onTaps, onLongPress, onBadgePress, onFocus, onBlur }: Props) {
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const v = TILE[item.status];
  const names = tappers(item);
  const { focused, focusProps } = useFocusRing();

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const press = () => {
    // TV: releasing OK after a long press (menu opened) is not a tap
    if (isLongSelectRelease()) return;
    count.current += 1;
    if (timer.current) clearTimeout(timer.current);
    const fire = () => {
      const k = count.current;
      count.current = 0;
      onTaps(k);
    };
    if (count.current >= 3) fire();
    else timer.current = setTimeout(fire, MULTI_TAP_MS);
  };

  // Web only: right click opens the same menu as a long press, instead of the browser menu.
  // react-native-web supports onContextMenu on Pressable, but RN's types don't declare it.
  const webProps =
    Platform.OS === 'web' && onLongPress
      ? {
          onContextMenu: (e: { preventDefault: () => void }) => {
            e.preventDefault();
            if (timer.current) clearTimeout(timer.current);
            count.current = 0;
            onLongPress();
          },
        }
      : {};

  // Badges are a sibling layer on top of the tile (not children): nested buttons are invalid HTML
  // on web, and a badge press must never reach the tile's tap handler.
  return (
    <View style={{ width, height: '100%' }}>
      <Pressable
        {...webProps}
        onPress={press}
        {...focusProps}
        onFocus={() => { focusProps.onFocus(); onFocus?.(); }}
        onBlur={() => { focusProps.onBlur(); onBlur?.(); }}
        // Android: ripple from the touch point, still spreading while the finger is held (long press feedback)
        android_ripple={{ color: v.fg + '33', foreground: true }}
        onLongPress={onLongPress}
        delayLongPress={450}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${v.badge}${names.length ? `, tapé par ${names.join(', ')}` : ''}`}
        accessibilityHint="1 appui : rose, 2 appuis : avant demain soir, 3 appuis : urgence. Appui long : menu de la tuile."
        style={[s.tile, { width, backgroundColor: v.bg, borderColor: v.border }, focused && FOCUS_RING]}
      >
        {item.status === 'urgent' && <Pulse />}
        {item.custom_image_uri ? (
          <Image source={{ uri: item.custom_image_uri }} style={s.photo} />
        ) : (
          <Text style={s.emoji}>{item.icon_emoji ?? '📦'}</Text>
        )}
        <Text style={[s.name, { color: v.fg }]} numberOfLines={1}>
          {item.name}
        </Text>
        <View style={[s.badge, { backgroundColor: v.badgeBg }]}>
          <Text style={[s.badgeTxt, { color: v.badgeFg }]}>{v.badge}</Text>
        </View>
        <Text style={[s.sub, { color: v.fg }]} numberOfLines={2}>
          {tileSub(item)}
        </Text>
      </Pressable>
      <TapperBadges names={names} tileBg={v.bg} onPress={onBadgePress} />
    </View>
  );
}

const s = StyleSheet.create({
  tile: {
    borderRadius: 18,
    borderWidth: 2,
    padding: 12,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pulse: { borderRadius: 18, borderWidth: 4, borderColor: '#FECACA' },
  emoji: { fontSize: tv(44) },
  photo: { width: tv(64), height: tv(64), borderRadius: 12 },
  name: { fontSize: tv(15), fontWeight: '700', marginTop: 6 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginTop: 6 },
  badgeTxt: { fontSize: tv(11), fontWeight: '700' },
  sub: { fontSize: tv(11), marginTop: 6, textAlign: 'center', opacity: 0.85 },
});

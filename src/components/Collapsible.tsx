import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';

const DURATION_MS = 300;

/**
 * Smoothly expands/collapses its content (height + opacity) instead of popping in and out,
 * so the content below glides instead of jumping. While collapsing, the last visible content
 * is kept on screen, because the caller usually has nothing left to render at that point.
 */
export function Collapsible({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [shown, setShown] = useState(children);
  // Keep the latest content while open (React's "adjust state during render" pattern)
  if (open && shown !== children) setShown(children);

  const [contentH, setContentH] = useState<number | null>(null);
  const [anim] = useState(() => new Animated.Value(open ? 1 : 0));

  useEffect(() => {
    const a = Animated.timing(anim, {
      toValue: open ? 1 : 0,
      duration: DURATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // height cannot use the native driver
    });
    a.start();
    return () => a.stop();
  }, [anim, open]);

  return (
    <Animated.View
      style={{
        overflow: 'hidden',
        opacity: anim,
        // Natural height until measured, then interpolated between 0 and the measured height
        height: contentH === null ? undefined : anim.interpolate({ inputRange: [0, 1], outputRange: [0, contentH] }),
      }}
      pointerEvents={open ? 'auto' : 'none'}
    >
      <View onLayout={e => setContentH(e.nativeEvent.layout.height)}>{shown}</View>
    </Animated.View>
  );
}

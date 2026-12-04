import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import type { Provision } from '../lib/db';

import { useGridFormat } from '../lib/layout';
import { IS_TV } from '../lib/tv';

const MOVE_MS = 420;

type Props = {
  items: Provision[];
  renderTile: (item: Provision, width: number) => React.ReactNode;
};

/**
 * Grid with deterministic positions (slot index -> column/row), so every tile can
 * glide from its previous slot to its new one when the order changes (reset, checklist, taps…).
 * Works the same on web and native: no layout measuring of individual tiles is needed.
 * Columns, tile height and gap come from the predetermined format (mobile, Google TV, wide).
 */
export function TileGrid({ items, renderTile }: Props) {
  // Measured grid width (window width is unreliable on web because of the scrollbar)
  const [width, setWidth] = useState(0);
  const { cols, tileHeight, gap } = useGridFormat();
  const colW = Math.floor((width - gap * (cols - 1)) / cols);
  const rows = Math.ceil(items.length / cols);
  const height = rows ? rows * tileHeight + (rows - 1) * gap : 0;

  return (
    <View style={{ height, position: 'relative' }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && items.map((item, index) => (
        <Slot
          key={item.id}
          x={(index % cols) * (colW + gap)}
          y={Math.floor(index / cols) * (tileHeight + gap)}
          width={colW}
          height={tileHeight}
        >
          {renderTile(item, colW)}
        </Slot>
      ))}
    </View>
  );
}

type SlotProps = { x: number; y: number; width: number; height: number; children: React.ReactNode };

function Slot({ x, y, width, height, children }: SlotProps) {
  // Starts at its target, so newly added tiles appear in place; later target changes animate.
  const [pos] = useState(() => new Animated.ValueXY({ x, y }));

  useEffect(() => {
    const anim = Animated.timing(pos, {
      toValue: { x, y },
      duration: MOVE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    anim.start();
    return () => anim.stop();
  }, [pos, x, y]);

  // TV: real layout positions (no transform) so the D-pad focus search moves between neighbours
  if (IS_TV) {
    return <View style={{ position: 'absolute', left: x, top: y, width, height }}>{children}</View>;
  }
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width,
        height,
        transform: [{ translateX: pos.x }, { translateY: pos.y }],
      }}
    >
      {children}
    </Animated.View>
  );
}

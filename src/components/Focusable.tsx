import type { ComponentRef, Ref } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { FOCUS_RING, useFocusRing } from '../lib/tv';

type Props = PressableProps & {
  /** Style applied while the TV remote (D-pad) focus is on the element; defaults to the blue focus ring. */
  focusStyle?: StyleProp<ViewStyle>;
  /** Native node, e.g. to get its tag for `nextFocusDown` / `nextFocusUp` on TV. */
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

/** A Pressable that shows where the TV remote focus is (no visual change on touch devices). */
export function Focusable({ style, focusStyle, onFocus, onBlur, ref, ...rest }: Props) {
  const { focused, focusProps } = useFocusRing();
  return (
    <Pressable
      ref={ref}
      {...rest}
      onFocus={e => { focusProps.onFocus(); onFocus?.(e); }}
      onBlur={e => { focusProps.onBlur(); onBlur?.(e); }}
      style={state => [typeof style === 'function' ? style(state) : style, focused && (focusStyle ?? FOCUS_RING)]}
    />
  );
}

import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { FOCUS_RING, useFocusRing } from '../lib/tv';

type Props = PressableProps & {
  /** Style applied while the TV remote (D-pad) focus is on the element; defaults to the blue focus ring. */
  focusStyle?: StyleProp<ViewStyle>;
};

/** A Pressable that shows where the TV remote focus is (no visual change on touch devices). */
export function Focusable({ style, focusStyle, onFocus, onBlur, ...rest }: Props) {
  const { focused, focusProps } = useFocusRing();
  return (
    <Pressable
      {...rest}
      onFocus={e => { focusProps.onFocus(); onFocus?.(e); }}
      onBlur={e => { focusProps.onBlur(); onBlur?.(e); }}
      style={state => [typeof style === 'function' ? style(state) : style, focused && (focusStyle ?? FOCUS_RING)]}
    />
  );
}

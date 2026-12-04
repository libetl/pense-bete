import { useState } from 'react';
import { Platform, type ViewStyle } from 'react-native';

/** Google TV / Android TV (remote control, viewed from the sofa). */
export const IS_TV = Platform.isTV;

/** Scale for text and icons on TV. */
export const TV_SCALE = IS_TV ? 1.5 : 1;
export const tv = (n: number) => Math.round(n * TV_SCALE);

/** Visible focus for remote-control (D-pad) navigation; a no-op on touch devices. */
export const FOCUS_RING: ViewStyle = {
  borderColor: '#2563EB',
  borderWidth: 4,
  transform: [{ scale: 1.04 }],
  shadowColor: '#2563EB',
  shadowOpacity: 0.6,
  shadowRadius: 10,
  elevation: 8,
};

/** Tracks D-pad focus on a Pressable: spread `focusProps` on it and apply FOCUS_RING when `focused`. */
export function useFocusRing() {
  const [focused, setFocused] = useState(false);
  return {
    focused: IS_TV && focused,
    focusProps: { onFocus: () => setFocused(true), onBlur: () => setFocused(false) },
  };
}

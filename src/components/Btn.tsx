import { Pressable, StyleSheet, Text } from 'react-native';
import { C } from '../lib/theme';
import { FOCUS_RING, tv, useFocusRing } from '../lib/tv';

type Props = {
  label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean;
  /** TV: the remote focus starts on this button when it appears (e.g. in a modal). */
  preferredFocus?: boolean;
};

export function Btn({ label, onPress, primary, danger, disabled, preferredFocus }: Props) {
  const { focused, focusProps } = useFocusRing();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      {...focusProps}
      hasTVPreferredFocus={preferredFocus}
      accessibilityRole="button"
      style={({ pressed }) => [s.btn, primary && s.primary, danger && s.danger, (pressed || disabled) && { opacity: 0.6 }, focused && FOCUS_RING]}
    >
      <Text style={[s.txt, (primary || danger) && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  btn: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: '#fff' },
  primary: { backgroundColor: C.pink, borderColor: C.pink },
  danger: { backgroundColor: C.red, borderColor: C.red },
  txt: { fontWeight: '700', color: C.text, fontSize: tv(14) },
});

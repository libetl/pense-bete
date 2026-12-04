import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../lib/theme';
import { FOCUS_RING, tv, useFocusRing } from '../lib/tv';

export type ToolbarAction = {
  icon: string;
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/** Fixed action bar pinned above the tab bar, so the main actions never require scrolling. */
export function Toolbar({ actions }: { actions: ToolbarAction[] }) {
  return (
    <View style={s.bar} accessibilityRole="toolbar">
      {/* Keyed by icon: labels can change (e.g. the TV tile menu shows the focused tile's name) */}
      {actions.map(a => <ToolbarButton key={a.icon} action={a} />)}
    </View>
  );
}

function ToolbarButton({ action: a }: { action: ToolbarAction }) {
  const { focused, focusProps } = useFocusRing();
  return (
    <Pressable
      onPress={a.onPress}
      disabled={a.disabled}
      {...focusProps}
      accessibilityRole="button"
      accessibilityLabel={a.accessibilityLabel ?? a.label}
      accessibilityState={{ disabled: a.disabled }}
      style={({ pressed }) => [
        s.btn, a.primary && s.primary,
        (pressed || a.disabled) && { opacity: a.disabled ? 0.45 : 0.7 },
        focused && FOCUS_RING,
      ]}
    >
      <Text style={s.icon}>{a.icon}</Text>
      <Text style={[s.label, a.primary && { color: '#fff' }]} numberOfLines={1}>{a.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: tv(8),
    backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.border,
  },
  btn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: tv(10), borderRadius: 12, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: '#fff',
  },
  primary: { backgroundColor: C.pink, borderColor: C.pink },
  icon: { fontSize: tv(16) },
  label: { fontWeight: '700', color: C.text, fontSize: tv(13) },
});

import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../lib/store';
import { C } from '../lib/theme';

export function Toast() {
  const { toast } = useStore();
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  return (
    <View style={[s.toast, { top: insets.top + 12 }]} pointerEvents="none" accessibilityLiveRegion="polite">
      <Text style={s.title}>{toast.title}</Text>
      {!!toast.sub && <Text style={s.sub}>{toast.sub}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  toast: {
    position: 'absolute', left: 16, right: 16, maxWidth: 608, alignSelf: 'center',
    backgroundColor: C.text, borderRadius: 14, padding: 14, zIndex: 100, elevation: 10,
  },
  title: { color: '#fff', fontWeight: '800' },
  sub: { color: '#CBD5E1', marginTop: 3, fontSize: 13 },
});

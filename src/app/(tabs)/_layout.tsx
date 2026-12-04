import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { unreadCount } from '../../lib/db';
import { useStore } from '../../lib/store';
import { C } from '../../lib/theme';

const icon = (emoji: string) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{emoji}</Text>;
  };

export default function TabsLayout() {
  const { msgs, items, me } = useStore();
  const unread = me ? unreadCount(msgs, me) : 0;
  const urgent = items.filter(i => i.status === 'urgent').length;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.pink,
        tabBarInactiveTintColor: C.faint,
        tabBarLabelStyle: { fontWeight: '700' },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Tuiles', tabBarIcon: icon('🏠'), tabBarBadge: urgent || undefined }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages', tabBarIcon: icon('💬'), tabBarBadge: unread || undefined }} />
      <Tabs.Screen name="foyer" options={{ title: 'Foyer', tabBarIcon: icon('👥') }} />
    </Tabs>
  );
}

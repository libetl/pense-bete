import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ConfirmProvider } from '../components/ConfirmDialog';
import { Toast } from '../components/Toast';
import { StoreProvider, useStore } from '../lib/store';
import { C } from '../lib/theme';

function RootStack() {
  const { ready, house, me } = useStore();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.pink} />
      </View>
    );
  }
  const hasHouse = !!house && !!me;
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Protected guard={hasHouse}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="provision" options={{ presentation: 'modal' }} />
          <Stack.Screen name="checklist" options={{ presentation: 'modal' }} />
        </Stack.Protected>
        <Stack.Protected guard={!hasHouse}>
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
      <Toast />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StoreProvider>
        <ConfirmProvider>
          <StatusBar style="dark" />
          <RootStack />
        </ConfirmProvider>
      </StoreProvider>
    </SafeAreaProvider>
  );
}

import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, useFonts } from '@expo-google-fonts/inter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimatedSplash } from '../components/AnimatedSplash';
import { ToastHost } from '../components/states';
import { Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { isConfigured } from '../lib/env';
import { useSession } from '../stores/session';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import { motion, space } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: 24 * 60 * 60_000, retry: 2, retryDelay: (n) => Math.min(1000 * 2 ** n, 8000) },
    mutations: { retry: 0 },
  },
});
// Only answered-question history is kept offline; everything else refetches.
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'nk-query-cache' });

function Navigator() {
  const { c, scheme } = useTheme();
  const { ready, session, profile, init } = useSession();
  useEffect(() => init(), [init]);
  useEffect(() => { SystemUI.setBackgroundColorAsync(c.bg).catch(() => {}); }, [c.bg]);

  const signedIn = !!session;
  const setupDone = !!profile?.age_confirmed_at;
  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !setupDone}>
          <Stack.Screen name="setup" options={{ animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && setupDone}>
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="question/[id]" />
          <Stack.Screen name="confessions" />
          <Stack.Screen name="settings/privacy" />
          <Stack.Screen name="settings/preferences" />
        </Stack.Protected>
        <Stack.Screen name="auth-callback" />
      </Stack>
    </>
  );
}

function MissingConfig() {
  return (
    <Screen>
      <T variant="title">Supabase isn’t configured</T>
      <T tone="muted">Copy .env.example to .env, fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY from your Supabase project (Settings → API), then restart the dev server.</T>
      <T tone="faint" variant="caption" style={{ marginTop: space.sm }}>Never put the service role key in the app.</T>
    </Screen>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold });
  const [splash, setSplash] = useState(true);
  const loaded = fontsLoaded || !!fontError;

  useEffect(() => {
    if (!loaded) return;
    SplashScreen.hideAsync().catch(() => {});
    track('app_opened');
    const t = setTimeout(() => setSplash(false), motion.splash);
    return () => clearTimeout(t);
  }, [loaded]);

  if (!loaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <PersistQueryClientProvider client={queryClient}
            persistOptions={{ persister, maxAge: 7 * 24 * 60 * 60_000, dehydrateOptions: { shouldDehydrateQuery: (q) => q.queryKey[0] === 'history' && q.state.status === 'success' } }}>
            {isConfigured ? <Navigator /> : <MissingConfig />}
            <ToastHost />
            {splash && <AnimatedSplash />}
          </PersistQueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

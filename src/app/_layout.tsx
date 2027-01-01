import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, useFonts } from '@expo-google-fonts/inter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import * as Linking from 'expo-linking';
import { router, Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimatedSplash } from '../components/AnimatedSplash';
import { toast, ToastHost } from '../components/states';
import { Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { isConfigured } from '../lib/env';
import { flushOutbox, loadOutbox, useOutbox } from '../lib/outbox';
import { useSession } from '../stores/session';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import { motion } from '../theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: 24 * 60 * 60_000, retry: 2, retryDelay: (n) => Math.min(1000 * 2 ** n, 8000) },
    mutations: { retry: 0 },
  },
});
// Questions, results and history you've already loaded stay readable offline for a week.
const OFFLINE_KEYS = new Set(['history', 'daily', 'question', 'results', 'categories', 'stats', 'surprising']);
const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'nk-query-cache' });

function Navigator() {
  const { c, scheme } = useTheme();
  const { ready, session, profile, init } = useSession();
  useEffect(() => init(), [init]);
  useEffect(() => { SystemUI.setBackgroundColorAsync(c.bg).catch(() => {}); }, [c.bg]);

  const signedIn = !!session;
  const setupDone = !!profile?.age_confirmed_at;
  const pathname = usePathname();

  // Someone opened an "ask me" link before signing up: take them there once they're in.
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);
  useEffect(() => {
    Linking.getInitialURL().then((url) => {
      const m = /(?:^|\/)ask\/([A-Za-z0-9]{12})/.exec(url ? Linking.parse(url).path ?? '' : '');
      if (m) setPendingAsk(m[1]);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!pendingAsk || !signedIn || !setupDone) return;
    if (!pathname.startsWith('/ask/')) router.push(`/ask/${pendingAsk}`);
    setPendingAsk(null);
  }, [pendingAsk, signedIn, setupDone, pathname]);

  // Offline answers: send them whenever the app comes back to the foreground or every minute while any are waiting.
  const queued = useOutbox((s) => s.items.length);
  useEffect(() => { loadOutbox(); }, []);
  useEffect(() => {
    if (!signedIn || !setupDone || queued === 0) return;
    const run = () => flushOutbox().then((n) => {
      if (n > 0) { toast.success(n === 1 ? 'Your saved answer was sent.' : `${n} saved answers were sent.`); queryClient.invalidateQueries(); }
    }).catch(() => {});
    run();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    const t = setInterval(run, 60_000);
    return () => { sub.remove(); clearInterval(t); };
  }, [signedIn, setupDone, queued]);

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
          <Stack.Screen name="inbox" />
          <Stack.Screen name="ask/[id]" />
          <Stack.Screen name="u/[handle]" />
          <Stack.Screen name="social/edit" />
          <Stack.Screen name="social/list" />
          <Stack.Screen name="chats/index" />
          <Stack.Screen name="chats/[pid]" />
          <Stack.Screen name="anon/[iid]/[sid]" />
          <Stack.Screen name="settings/privacy" />
          <Stack.Screen name="settings/preferences" />
          <Stack.Screen name="settings/after-dark" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

function MissingConfig() {
  return (
    <Screen>
      <T variant="title">Firebase isn’t configured</T>
      <T tone="muted">Copy .env.example to .env and fill in the EXPO_PUBLIC_FIREBASE_* values from the Firebase console (Project settings → Your apps), then restart the dev server.</T>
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
            persistOptions={{ persister, maxAge: 7 * 24 * 60 * 60_000, dehydrateOptions: { shouldDehydrateQuery: (q) => OFFLINE_KEYS.has(String(q.queryKey[0])) && q.state.status === 'success' } }}>
            {isConfigured ? <Navigator /> : <MissingConfig />}
            <ToastHost />
            {splash && <AnimatedSplash />}
          </PersistQueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

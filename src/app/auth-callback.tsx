import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '../stores/session';
import { useTheme } from '../theme/ThemeProvider';

// OAuth lands here. supabase-js exchanges the PKCE code (web) / sign-in.tsx does it (native).
export default function AuthCallback() {
  const { c } = useTheme();
  const session = useSession((s) => s.session);
  if (session) return <Redirect href="/" />;
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}><ActivityIndicator color={c.accent} /></View>;
}

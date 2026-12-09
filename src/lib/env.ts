// Only public values belong here. The service role key must never be in the app.
export const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  shareBaseUrl: process.env.EXPO_PUBLIC_SHARE_BASE_URL ?? '',
  posthogKey: process.env.EXPO_PUBLIC_POSTHOG_KEY ?? '',
  posthogHost: process.env.EXPO_PUBLIC_POSTHOG_HOST ?? 'https://eu.i.posthog.com',
};

export const isConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);

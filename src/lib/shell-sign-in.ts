// The Android app's own Google sign-in (android-wrappers/shared/signin); null on the web and in older apps.
const CLIENT_ID = '649205795156-up7svm7qan80v0ddbi079205287oj6dc.apps.googleusercontent.com';
type ShellAuth = { signIn(o: { clientId: string; auto?: boolean; returningOnly?: boolean }): Promise<{ idToken: string | null }>; signOut(): Promise<void> };

function shell(): ShellAuth | null {
  const c = (globalThis as { Capacitor?: { isNativePlatform?(): boolean; Plugins?: { BaniantreeSignIn?: ShellAuth } } }).Capacitor;
  return (c?.isNativePlatform?.() && c.Plugins?.BaniantreeSignIn) || null;
}

export const hasShellSignIn = () => !!shell();

/** The "Continue with Google" button inside the app. Null when the person closed it. */
export const askShell = async () => (await shell()?.signIn({ clientId: CLIENT_ID }))?.idToken ?? null;

/** Someone who signed in with Google here before (also before a reinstall), without asking. New people are never prompted. */
export async function returningGoogleUser() {
  try { return (await shell()?.signIn({ clientId: CLIENT_ID, auto: true, returningOnly: true }))?.idToken ?? null; } catch { return null; }
}

export async function shellSignedOut() {
  try { await shell()?.signOut(); } catch { /* the app's own sign-out still happens */ }
}

import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import {
  createUserWithEmailAndPassword, GoogleAuthProvider, sendPasswordResetEmail, signInAnonymously,
  signInWithCredential, signInWithEmailAndPassword, signInWithPopup,
} from 'firebase/auth';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Wordmark } from '../components/brand';
import { LangSlot } from '../components/lang-slot';
import { Sheet, toast } from '../components/states';
import { Button, Field, Icon, Row, Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { env } from '../lib/env';
import { errorMessage } from '../lib/errors';
import { auth } from '../lib/firebase';
import { askShell, hasShellSignIn, returningGoogleUser } from '../lib/shell-sign-in';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';

WebBrowser.maybeCompleteAuthSession();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const googleNative = Platform.OS !== 'web' && !!env.googleAndroidClientId && !!env.googleWebClientId;

function GoogleNativeButton({ busy, setBusy }: { busy: boolean; setBusy: (b: boolean) => void }) {
  const [, response, prompt] = Google.useIdTokenAuthRequest({ webClientId: env.googleWebClientId, androidClientId: env.googleAndroidClientId });
  useEffect(() => {
    if (response?.type !== 'success') { if (response) setBusy(false); return; }
    const idToken = response.params.id_token;
    signInWithCredential(auth, GoogleAuthProvider.credential(idToken))
      .then(() => track('signup_completed', { method: 'google' }))
      .catch(() => toast.error('Google sign-in didn’t finish. Please try again.'))
      .finally(() => setBusy(false));
  }, [response, setBusy]);
  return <Button label="Continue with Google" icon="logo-google" kind="secondary" loading={busy} onPress={() => { setBusy(true); prompt().catch(() => setBusy(false)); }} />;
}

export default function SignIn() {
  const { c } = useTheme();
  const [busy, setBusy] = useState<'google' | 'guest' | 'email' | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [mode, setMode] = useState<'signin' | 'create'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void returningGoogleUser().then((idToken) => {
      if (idToken && !auth.currentUser) return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    }).catch(() => {}); // the buttons are still there
  }, []);

  const googleWeb = async () => {
    setBusy('google');
    try {
      if (hasShellSignIn()) {
        const idToken = await askShell();
        if (!idToken) return;
        await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
      } else await signInWithPopup(auth, new GoogleAuthProvider());
      track('signup_completed', { method: 'google' });
    } catch (e) {
      if ((e as { code?: string }).code !== 'auth/popup-closed-by-user') toast.error(errorMessage(e));
    } finally { setBusy(null); }
  };

  const guest = async () => {
    setBusy('guest');
    try { await signInAnonymously(auth); track('signup_completed', { method: 'guest' }); }
    catch (e) { toast.error((e as { code?: string }).code === 'auth/network-request-failed' ? 'Couldn’t start a guest session. Check your connection.' : errorMessage(e)); }
    finally { setBusy(null); }
  };

  const submitEmail = async () => {
    setErr(null);
    if (!EMAIL_RE.test(email.trim())) return setErr('Enter a valid email address.');
    if (password.length < 8) return setErr('Use at least 8 characters for your password.');
    setBusy('email');
    try {
      if (mode === 'create') await createUserWithEmailAndPassword(auth, email.trim(), password);
      else await signInWithEmailAndPassword(auth, email.trim(), password);
      track('signup_completed', { method: 'email' });
      setEmailOpen(false);
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(null); }
  };

  const reset = async () => {
    if (!EMAIL_RE.test(email.trim())) return setErr('Enter your email first.');
    await sendPasswordResetEmail(auth, email.trim()).catch(() => {});
    toast.info('If that email has an account, a reset link is on its way.');
  };

  return (
    <Screen edges={['top', 'bottom']} contentStyle={{ minHeight: '100%', justifyContent: 'space-between' }}>
      <View style={{ gap: space.xl, paddingTop: space.xxxl }}>
        <Row style={{ justifyContent: 'space-between' }}><Wordmark size={18} /><LangSlot /></Row>
        <T variant="display">Be honest.{'\n'}Stay anonymous.</T>
        <T tone="muted" variant="headline">No real names. Nobody sees who answered what.</T>
      </View>
      <View style={{ gap: space.md, marginTop: space.huge }}>
        {Platform.OS === 'web'
          ? <Button label="Continue with Google" icon="logo-google" kind="secondary" loading={busy === 'google'} onPress={googleWeb} />
          : googleNative ? <GoogleNativeButton busy={busy === 'google'} setBusy={(b) => setBusy(b ? 'google' : null)} /> : null}
        <Button label="Continue with email" icon="mail-outline" kind="secondary" onPress={() => setEmailOpen(true)} />
        <Button label="Continue as guest" icon="person-outline" loading={busy === 'guest'} onPress={guest} />
        <View style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: c.card }}>
          <Icon name="information-circle-outline" size={16} color={c.textFaint} />
          <T variant="caption" tone="faint" style={{ flex: 1 }}>Guest accounts live on this device. Add an email later in Profile to keep your history. 18+ only.</T>
        </View>
      </View>

      <Sheet visible={emailOpen} onClose={() => setEmailOpen(false)} title={mode === 'create' ? 'Create an account' : 'Sign in with email'}>
        <View style={{ gap: space.md }}>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@example.com" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
            placeholder="At least 8 characters" error={err} onSubmitEditing={submitEmail} />
          <T variant="caption" tone="faint">Your email is only used to sign you in. It’s never shown to anyone.</T>
          <Button label={mode === 'create' ? 'Create account' : 'Sign in'} loading={busy === 'email'} onPress={submitEmail} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Button kind="ghost" small full={false} label={mode === 'create' ? 'I have an account' : 'Create account'} onPress={() => { setErr(null); setMode(mode === 'create' ? 'signin' : 'create'); }} />
            {mode === 'signin' && <Button kind="ghost" small full={false} label="Forgot password?" onPress={reset} />}
          </Row>
        </View>
      </Sheet>
    </Screen>
  );
}

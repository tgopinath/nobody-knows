import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Wordmark } from '../components/brand';
import { Sheet, toast } from '../components/states';
import { Button, Field, Icon, Row, Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { supabase } from '../lib/supabase';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';

WebBrowser.maybeCompleteAuthSession();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function SignIn() {
  const { c } = useTheme();
  const [busy, setBusy] = useState<'google' | 'guest' | 'email' | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const google = async () => {
    setBusy('google');
    try {
      const redirectTo = makeRedirectUri({ scheme: 'nobodyknows', path: 'auth-callback' });
      const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: Platform.OS !== 'web' } });
      if (error) throw error;
      if (Platform.OS !== 'web' && data.url) {
        const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
        if (res.type === 'success') {
          const authCode = new URL(res.url).searchParams.get('code');
          if (!authCode) throw new Error('missing_code');
          const { error: exErr } = await supabase.auth.exchangeCodeForSession(authCode);
          if (exErr) throw exErr;
          track('signup_completed', { method: 'google' });
        }
      }
    } catch {
      toast.error('Google sign-in didn’t finish. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const guest = async () => {
    setBusy('guest');
    const { error } = await supabase.auth.signInAnonymously();
    setBusy(null);
    if (error) toast.error('Couldn’t start a guest session. Check your connection.');
    else track('signup_completed', { method: 'guest' });
  };

  const sendCode = async () => {
    setErr(null);
    if (!EMAIL_RE.test(email.trim())) return setErr('Enter a valid email address.');
    setBusy('email');
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } });
    setBusy(null);
    if (error) setErr(error.message.includes('rate') ? 'Too many attempts. Wait a minute and try again.' : 'Couldn’t send the code. Try again.');
    else setSent(true);
  };

  const verify = async () => {
    setErr(null);
    if (!/^\d{6}$/.test(code.trim())) return setErr('Enter the 6-digit code from the email.');
    setBusy('email');
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(null);
    if (error) setErr('That code didn’t work. Check it or request a new one.');
    else { setEmailOpen(false); track('signup_completed', { method: 'email' }); }
  };

  return (
    <Screen edges={['top', 'bottom']} contentStyle={{ minHeight: '100%', justifyContent: 'space-between' }}>
      <View style={{ gap: space.xl, paddingTop: space.xxxl }}>
        <Wordmark size={18} />
        <T variant="display">Be honest.{'\n'}Stay anonymous.</T>
        <T tone="muted" variant="headline">No real names. Nobody sees who answered what.</T>
      </View>
      <View style={{ gap: space.md, marginTop: space.huge }}>
        <Button label="Continue with Google" icon="logo-google" kind="secondary" loading={busy === 'google'} onPress={google} />
        <Button label="Continue with email" icon="mail-outline" kind="secondary" onPress={() => setEmailOpen(true)} />
        <Button label="Continue as guest" icon="person-outline" loading={busy === 'guest'} onPress={guest} />
        <View style={{ flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: c.card }}>
          <Icon name="information-circle-outline" size={16} color={c.textFaint} />
          <T variant="caption" tone="faint" style={{ flex: 1 }}>Guest accounts live on this device. Add an email later in Profile to keep your history. 18+ only.</T>
        </View>
      </View>

      <Sheet visible={emailOpen} onClose={() => setEmailOpen(false)} title={sent ? 'Check your inbox' : 'Continue with email'}>
        <View style={{ gap: space.md }}>
          {!sent ? (
            <>
              <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@example.com" error={err} onSubmitEditing={sendCode} />
              <T variant="caption" tone="faint">We only use your email to sign you in. It’s never shown to anyone.</T>
              <Button label="Send code" loading={busy === 'email'} onPress={sendCode} />
            </>
          ) : (
            <>
              <T tone="muted">We sent a 6-digit code to {email.trim()}.</T>
              <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" placeholder="123456" error={err} onSubmitEditing={verify} />
              <Button label="Verify" loading={busy === 'email'} onPress={verify} />
              <Row style={{ justifyContent: 'center' }}><Button kind="ghost" small full={false} label="Use a different email" onPress={() => { setSent(false); setCode(''); }} /></Row>
            </>
          )}
        </View>
      </Sheet>
    </Screen>
  );
}

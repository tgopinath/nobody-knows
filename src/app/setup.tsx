import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { toast } from '../components/states';
import { Button, Chip, Field, Icon, Row, Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { COUNTRIES, LANGUAGES } from '../lib/locales';
import { useSession } from '../stores/session';
import { useTheme } from '../theme/ThemeProvider';
import { radius, space } from '../theme/tokens';

const NICK_RE = /^[A-Za-z0-9 _.-]{2,24}$/;

export default function Setup() {
  const { c } = useTheme();
  const refreshProfile = useSession((s) => s.refreshProfile);
  const signOut = useSession((s) => s.signOut);
  const [adult, setAdult] = useState(false);
  const [country, setCountry] = useState('IN');
  const [language, setLanguage] = useState('en');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const nickError = nickname && !NICK_RE.test(nickname.trim()) ? '2–24 letters, numbers, spaces, dots or dashes.' : null;

  const save = async () => {
    if (!adult || nickError) return;
    setBusy(true);
    try {
      await api.completeOnboarding({ ageConfirmed: true, country, language, nickname: nickname.trim() || null });
      await refreshProfile();
      track('onboarding_completed', { country, language, nickname: !!nickname });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <T variant="display">A few quick things</T>
      <T tone="muted">No real name needed. This is never shown next to your answers.</T>

      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: adult }} onPress={() => setAdult(!adult)}
        style={{ flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderColor: adult ? c.accent : c.border, backgroundColor: adult ? c.accentSoft : c.card }}>
        <Icon name={adult ? 'checkbox' : 'square-outline'} size={22} color={adult ? c.accent : c.textMuted} />
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="bodyStrong">I’m 18 or older</T>
          <T variant="caption" tone="muted">Nobody Knows deals with personal and mature topics, so it’s for adults only.</T>
        </View>
      </Pressable>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Country</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {COUNTRIES.map((x) => <Chip key={x.code} label={x.name} active={country === x.code} onPress={() => setCountry(x.code)} />)}
        </Row>
      </View>

      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Preferred language</T>
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {LANGUAGES.map((x) => <Chip key={x.code} label={x.name} active={language === x.code} onPress={() => setLanguage(x.code)} />)}
        </Row>
      </View>

      <Field label="Nickname (optional)" value={nickname} onChangeText={setNickname} placeholder="e.g. midnight_owl" maxLength={24}
        error={nickError} hint="Only you and members of private groups you join can see it." autoCapitalize="none" />

      <Button label="Start answering" icon="arrow-forward" disabled={!adult || !!nickError} loading={busy} onPress={save} />
      {!adult && <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>Under 18? Nobody Knows isn’t available for you yet.</T>}
      <Button kind="ghost" label="Sign out" small onPress={signOut} />
    </Screen>
  );
}

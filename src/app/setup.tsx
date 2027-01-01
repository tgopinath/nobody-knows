import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { toast } from '../components/states';
import { LangSlot } from '../components/lang-slot';
import { Button, Chip, Field, Icon, Row, Screen, T } from '../components/ui';
import { track } from '../lib/analytics';
import { AGE_LOCK_KEY, checkAge, lockActive } from '../lib/age';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { COUNTRIES, LANGUAGES } from '../lib/locales';
import { useSession } from '../stores/session';
import { space } from '../theme/tokens';

const NICK_RE = /^[A-Za-z0-9 _.-]{2,24}$/;

export default function Setup() {
  const refreshProfile = useSession((s) => s.refreshProfile);
  const signOut = useSession((s) => s.signOut);
  // Neutral age screen: ask for the birth date without hinting at the cut-off. The date is
  // checked here and thrown away; only "age confirmed" is saved (and enforced by the rules).
  const [dd, setDd] = useState('');
  const [mm, setMm] = useState('');
  const [yyyy, setYyyy] = useState('');
  const [locked, setLocked] = useState(false);
  useEffect(() => { AsyncStorage.getItem(AGE_LOCK_KEY).then((v) => setLocked(lockActive(v))).catch(() => {}); }, []);
  const age = checkAge(dd, mm, yyyy);
  const adult = age === 'ok' && !locked;
  const dobComplete = dd.length > 0 && mm.length > 0 && yyyy.length === 4;
  const [country, setCountry] = useState('IN');
  const [language, setLanguage] = useState('en');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const nickError = nickname && !NICK_RE.test(nickname.trim()) ? '2–24 letters, numbers, spaces, dots or dashes.' : null;

  const save = async () => {
    if (age === 'under') {
      await AsyncStorage.setItem(AGE_LOCK_KEY, String(Date.now())).catch(() => {});
      setLocked(true);
      track('age_gate_blocked');
      return;
    }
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
      <Row style={{ justifyContent: 'space-between' }}><View style={{ flexShrink: 1 }}><T variant="display">A few quick things</T></View><LangSlot /></Row>
      <T tone="muted">No real name needed. This is never shown next to your answers.</T>

      <View style={{ gap: space.sm }}>
        <T variant="bodyStrong">Your date of birth</T>
        <Row gap={space.sm}>
          <View style={{ flex: 1 }}><Field label="Day" value={dd} onChangeText={(v) => setDd(v.replace(/\D/g, '').slice(0, 2))} placeholder="DD" keyboardType="number-pad" maxLength={2} editable={!locked} /></View>
          <View style={{ flex: 1 }}><Field label="Month" value={mm} onChangeText={(v) => setMm(v.replace(/\D/g, '').slice(0, 2))} placeholder="MM" keyboardType="number-pad" maxLength={2} editable={!locked} /></View>
          <View style={{ flex: 1.4 }}><Field label="Year" value={yyyy} onChangeText={(v) => setYyyy(v.replace(/\D/g, '').slice(0, 4))} placeholder="YYYY" keyboardType="number-pad" maxLength={4} editable={!locked} /></View>
        </Row>
        <T variant="caption" tone="muted">{dobComplete && age === 'invalid' ? 'That date doesn’t look right.' : 'Only used to check your age on this device. It’s never saved or shared.'}</T>
      </View>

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

      {locked ? (
        <T variant="bodyStrong" style={{ textAlign: 'center' }}>Nobody Knows is only for adults (18+), so it isn’t available for you yet.</T>
      ) : (
        <Button label="Start answering" icon="arrow-forward" disabled={age === 'invalid' || !!nickError} loading={busy} onPress={save} />
      )}
      <Button kind="ghost" label="Sign out" small onPress={signOut} />
    </Screen>
  );
}

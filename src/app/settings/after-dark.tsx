import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Moon, NIGHT } from '../../components/after-dark';
import { toast } from '../../components/states';
import { LangSlot } from '../../components/lang-slot';
import { Button, Card, Chip, Field, Icon, IconButton, Pill, Row, Screen, SectionHeader, T } from '../../components/ui';
import { AFTER_DARK_RULES, AFTER_DARK_THEMES, pickPrompts, type AfterDarkTheme } from '../../lib/after-dark';
import { checkAge } from '../../lib/age';
import { track } from '../../lib/analytics';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useSession } from '../../stores/session';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';

function Tick({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}
      style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start', paddingVertical: space.xs, minHeight: 44 }}>
      <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
        {on && <Icon name="checkmark" size={16} color="#fff" />}
      </View>
      <T style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

export default function AfterDarkScreen() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const profile = useSession((s) => s.profile)!;
  const refresh = useSession((s) => s.refreshProfile);
  const on = profile.after_dark;
  const [dd, setDd] = useState('');
  const [mm, setMm] = useState('');
  const [yyyy, setYyyy] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<AfterDarkTheme>('flirty');
  const [seed, setSeed] = useState(0);
  const age = checkAge(dd, mm, yyyy);
  const dobComplete = dd.length > 0 && mm.length > 0 && yyyy.length === 4;

  const toggle = async (next: boolean) => {
    if (next && age !== 'ok') return toast.error(age === 'under' ? 'After dark is for adults only (18+).' : 'Enter your date of birth.');
    if (next && !agree) return toast.error('Tick the box to confirm.');
    setBusy(true);
    try {
      await api.setAfterDark(next);
      await refresh();
      qc.invalidateQueries({ queryKey: ['explore'] });
      qc.invalidateQueries({ queryKey: ['inbox'] });
      track(next ? 'after_dark_on' : 'after_dark_off');
      toast.success(next ? 'After dark is on. Look for the moon.' : 'After dark is off. Bolder polls and links are hidden again.');
      setDd(''); setMm(''); setYyyy(''); setAgree(false);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Row gap={space.md}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings/preferences'))} />
        <View style={{ flex: 1 }}><T variant="title">After dark</T></View>
        <LangSlot />
      </Row>

      <LinearGradient colors={[NIGHT.from, NIGHT.mid, NIGHT.to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ borderRadius: radius.xl, padding: space.xl, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Moon />
          <Pill label={on ? 'On' : 'Off'} tone={on ? 'success' : 'muted'} icon={on ? 'moon' : 'moon-outline'} />
        </Row>
        <T variant="title" style={{ color: '#fff' }}>A bolder side, only if you want it</T>
        <T style={{ color: NIGHT.text }}>Flirty questions, confessions, relationship dilemmas and awkward truths. Polls and Ask-me links marked After dark are only shown to people who turn this on.</T>
      </LinearGradient>

      <SectionHeader title="Content note" />
      <Card style={{ gap: space.md }}>
        <View style={{ gap: space.xs }}>
          <Row gap={space.sm}><Icon name="checkmark-circle" size={18} color={c.success} /><T variant="bodyStrong">What you’ll see</T></Row>
          {AFTER_DARK_RULES.allowed.map((x) => <Row key={x} gap={space.sm}><T tone="muted">•</T><T tone="muted" style={{ flex: 1 }}>{x}</T></Row>)}
          <T variant="caption" tone="faint">Suggestive at most, never explicit.</T>
        </View>
        <View style={{ gap: space.xs }}>
          <Row gap={space.sm}><Icon name="close-circle" size={18} color={c.danger} /><T variant="bodyStrong">Never allowed</T></Row>
          {AFTER_DARK_RULES.never.map((x) => <Row key={x} gap={space.sm}><T tone="muted">•</T><T tone="muted" style={{ flex: 1 }}>{x}</T></Row>)}
        </View>
        <T variant="caption" tone="faint">Anything that breaks these goes to our moderators: use Report on a poll or question. Three reports take a poll down until a moderator decides. Public After-dark polls are reviewed before they go live.</T>
      </Card>

      {on ? (
        <>
          <SectionHeader title="Try a prompt" />
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {AFTER_DARK_THEMES.map((t) => <Chip key={t.key} label={t.label} icon={t.icon} active={theme === t.key} onPress={() => setTheme(t.key)} />)}
          </Row>
          {pickPrompts('poll', 3, seed, theme).map((p) => (
            <Card key={p.id} onPress={() => router.push({ pathname: '/create', params: { dark: '1', prompt: p.id } })} accessibilityLabel={p.text} style={{ gap: space.sm }}>
              <Row gap={space.sm}><Icon name="moon" size={14} color={NIGHT.glow} /><T variant="micro" style={{ color: NIGHT.glow }}>After dark</T></Row>
              <T variant="headline">{p.text}</T>
              <T variant="caption" tone="accent">Make this a poll</T>
            </Card>
          ))}
          <Button kind="ghost" small full={false} icon="shuffle" label="More prompts" onPress={() => setSeed(seed + 3)} />
          <Row gap={space.sm}>
            <Button style={{ flex: 1 }} kind="secondary" icon="compass-outline" label="After-dark polls" onPress={() => router.push({ pathname: '/explore', params: { dark: '1' } })} />
            <Button style={{ flex: 1 }} kind="secondary" icon="link-outline" label="After-dark link" onPress={() => router.push('/inbox')} />
          </Row>
          <Button kind="ghost" label="Turn off After dark" icon="moon-outline" loading={busy} onPress={() => toggle(false)} />
          <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>Turning it off hides After-dark content straight away and pauses your After-dark links.</T>
        </>
      ) : (
        <>
          <SectionHeader title="Confirm your age again" />
          <T variant="caption" tone="muted">Only used on this device to check you’re 18 or over. It’s never saved or shared.</T>
          <Row gap={space.sm}>
            <View style={{ flex: 1 }}><Field label="Day" value={dd} onChangeText={(v) => setDd(v.replace(/\D/g, '').slice(0, 2))} placeholder="DD" keyboardType="number-pad" maxLength={2} /></View>
            <View style={{ flex: 1 }}><Field label="Month" value={mm} onChangeText={(v) => setMm(v.replace(/\D/g, '').slice(0, 2))} placeholder="MM" keyboardType="number-pad" maxLength={2} /></View>
            <View style={{ flex: 1.4 }}><Field label="Year" value={yyyy} onChangeText={(v) => setYyyy(v.replace(/\D/g, '').slice(0, 4))} placeholder="YYYY" keyboardType="number-pad" maxLength={4} /></View>
          </Row>
          {dobComplete && age === 'invalid' ? <T variant="caption" tone="danger">That date doesn’t look right.</T> : null}
          {age === 'under' ? <T variant="caption" tone="danger">After dark is for adults only (18+).</T> : null}
          <Tick on={agree} onPress={() => setAgree(!agree)} label="I’m 18 or over, I’ve read the content note, and I choose to see bolder content." />
          <Button label="Turn on After dark" icon="moon" loading={busy} disabled={age !== 'ok' || !agree} onPress={() => toggle(true)} />
          <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>You can turn it off any time here.</T>
        </>
      )}
    </Screen>
  );
}

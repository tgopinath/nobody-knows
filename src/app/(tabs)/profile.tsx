import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar } from '../../components/brand';
import { Sheet, Skeleton, toast } from '../../components/states';
import { Button, Card, Divider, Field, Icon, ListItem, Pill, Row, Screen, SectionHeader, T, type IconName } from '../../components/ui';
import { useStats } from '../../lib/queries';
import { supabase } from '../../lib/supabase';
import { useSession } from '../../stores/session';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <T variant="title">{value}</T>
      <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>{label}</T>
    </View>
  );
}

function SaveAccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const refresh = useSession((s) => s.refreshProfile);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setErr('Enter a valid email address.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ email: email.trim() });
    setBusy(false);
    if (error) setErr(error.message.includes('already') ? 'That email already has an account. Sign out and sign in with it instead.' : 'Couldn’t send the code. Try again.');
    else setSent(true);
  };
  const verify = async () => {
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email_change' });
    setBusy(false);
    if (error) return setErr('That code didn’t work.');
    await refresh();
    toast.success('Account saved. Your history is safe.');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Keep your history">
      <View style={{ gap: space.md }}>
        <T tone="muted">Add an email so you can sign in on another phone. Your answers stay anonymous to everyone else.</T>
        {!sent ? (
          <>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" error={err} />
            <Button label="Send code" loading={busy} onPress={send} />
          </>
        ) : (
          <>
            <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} error={err} />
            <Button label="Verify" loading={busy} onPress={verify} />
          </>
        )}
      </View>
    </Sheet>
  );
}

export default function Profile() {
  const { c } = useTheme();
  const profile = useSession((s) => s.profile);
  const signOut = useSession((s) => s.signOut);
  const stats = useStats();
  const allBadges = useQuery({
    queryKey: ['badges'],
    queryFn: async () => {
      const { data, error } = await supabase.from('badges').select('slug, name, description, icon, is_premium').order('is_premium');
      if (error) throw error;
      return data as { slug: string; name: string; description: string; icon: string; is_premium: boolean }[];
    },
    staleTime: Infinity,
  });
  const [save, setSave] = useState(false);
  const earned = new Set(stats.data?.badges.map((b) => b.slug));
  const isGuest = profile?.account_type === 'guest';

  return (
    <Screen>
      <T variant="display">Profile</T>
      <Card style={{ gap: space.lg }}>
        <Row gap={space.lg}>
          <Avatar seed={profile?.avatar_seed ?? 'nk'} size={64} />
          <View style={{ flex: 1, gap: 4 }}>
            <T variant="title">{profile?.nickname || 'Anonymous'}</T>
            <Row gap={space.sm}>
              <Pill label={isGuest ? 'Guest' : profile?.account_type === 'google' ? 'Google' : 'Email'} tone="muted" icon={isGuest ? 'person-outline' : 'shield-checkmark'} />
              {stats.data?.is_premium && <Pill label="Premium" tone="accent2" icon="diamond" />}
            </Row>
          </View>
        </Row>
        <Divider />
        {stats.isPending ? <Skeleton height={44} /> : (
          <Row>
            <Stat value={stats.data?.answered ?? 0} label="Answered" />
            <Stat value={stats.data?.current_streak ?? 0} label="Day streak" />
            <Stat value={stats.data?.longest_streak ?? 0} label="Best streak" />
            <Stat value={stats.data?.polls_created ?? 0} label="Polls" />
          </Row>
        )}
      </Card>

      {isGuest && (
        <Card style={{ gap: space.sm, borderColor: c.accent }}>
          <Row gap={space.sm}><Icon name="cloud-upload-outline" size={18} color={c.accent} /><T variant="headline">Don’t lose your streak</T></Row>
          <T variant="caption" tone="muted">Guest accounts live on this phone only. Add an email to keep your history.</T>
          <Button label="Save my account" small onPress={() => setSave(true)} />
        </Card>
      )}

      <SectionHeader title="Badges" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {(allBadges.data ?? []).map((b) => {
          const got = earned.has(b.slug);
          return (
            <View key={b.slug} accessibilityLabel={`${b.name}: ${b.description}${got ? ', earned' : ', not earned yet'}`}
              style={{ width: '31.5%', alignItems: 'center', gap: 6, padding: space.md, borderRadius: radius.lg, borderWidth: 1,
                borderColor: got ? c.accent : c.border, backgroundColor: got ? c.accentSoft : c.card, opacity: got ? 1 : 0.55 }}>
              <Icon name={(got ? b.icon : 'lock-closed-outline') as IconName} size={22} color={got ? c.accent : c.textFaint} />
              <T variant="caption" style={{ textAlign: 'center' }} numberOfLines={2}>{b.name}</T>
            </View>
          );
        })}
      </View>

      <Card style={{ gap: space.sm }}>
        <Row gap={space.sm}><Icon name="diamond-outline" size={18} color={c.accent2} /><T variant="headline">Premium</T><Pill label="Coming soon" tone="muted" /></Row>
        <T variant="caption" tone="muted">Exclusive question packs, private group experiments, deeper aggregate insights and custom themes. Daily questions and results stay free forever.</T>
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem icon="options-outline" label="Preferences" detail="Theme, language, notifications, hidden topics" onPress={() => router.push('/settings/preferences')} />
        <Divider />
        <ListItem icon="shield-checkmark-outline" label="Privacy & your data" detail="How anonymity works, export, delete account" onPress={() => router.push('/settings/privacy')} />
        <Divider />
        <ListItem icon="chatbubbles-outline" label="Confessions" onPress={() => router.push('/confessions')} />
        <Divider />
        <ListItem icon="log-out-outline" label="Sign out" detail={isGuest ? 'A guest account can’t be recovered after signing out' : undefined} onPress={signOut} danger={isGuest} />
      </Card>
      <SaveAccountSheet visible={save} onClose={() => setSave(false)} />
    </Screen>
  );
}

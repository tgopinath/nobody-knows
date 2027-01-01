import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar } from '../../components/brand';
import { Sheet, Skeleton, toast } from '../../components/states';
import { LangSlot } from '../../components/lang-slot';
import { Button, Card, Divider, Field, Icon, ListItem, Pill, Row, Screen, SectionHeader, T, type IconName } from '../../components/ui';
import { useStats } from '../../lib/queries';
import { EmailAuthProvider, linkWithCredential } from 'firebase/auth';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { auth } from '../../lib/firebase';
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
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setErr('Enter a valid email address.');
    if (password.length < 8) return setErr('Use at least 8 characters for your password.');
    setBusy(true);
    try {
      // Same account id, so answers, streak and badges carry over.
      await linkWithCredential(auth.currentUser!, EmailAuthProvider.credential(email.trim(), password));
      await api.updateProfile({ account_type: 'email' });
      await refresh();
      toast.success('Account saved. Your history is safe.');
      onClose();
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Keep your history">
      <View style={{ gap: space.md }}>
        <T tone="muted">Add an email and password so you can sign in on another phone. Your answers stay anonymous to everyone else.</T>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" error={err} />
        <Button label="Save my account" loading={busy} onPress={save} />
      </View>
    </Sheet>
  );
}

export default function Profile() {
  const { c } = useTheme();
  const profile = useSession((s) => s.profile);
  const signOut = useSession((s) => s.signOut);
  const stats = useStats();
  const allBadges = useQuery({ queryKey: ['badges'], queryFn: api.badges, staleTime: Infinity });
  const [save, setSave] = useState(false);
  const earned = new Set(stats.data?.badges.map((b) => b.slug));
  const isGuest = profile?.account_type === 'guest';

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}><T variant="display">Profile</T><LangSlot /></Row>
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
        <ListItem icon="mail-unread-outline" label="Ask me anything link" detail="Get anonymous questions from friends" onPress={() => router.push('/inbox')} />
        <Divider />
        <ListItem icon="chatbubbles-outline" label="Confessions" onPress={() => router.push('/confessions')} />
        <Divider />
        <ListItem icon="log-out-outline" label="Sign out" detail={isGuest ? 'A guest account can’t be recovered after signing out' : undefined} onPress={signOut} danger={isGuest} />
      </Card>
      <SaveAccountSheet visible={save} onClose={() => setSave(false)} />
    </Screen>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { Avatar } from '../../components/brand';
import { PersonRow, TopBar } from '../../components/social';
import { EmptyState, Skeleton, toast } from '../../components/states';
import { Button, Card, Field, Icon, Row, Screen, SectionHeader, T } from '../../components/ui';
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { inboxApi } from '../../lib/inbox';
import { useSession } from '../../stores/session';
import { AVATAR_SEEDS, BIO_MAX, checkProfile, socialApi, type PublicProfile } from '../../lib/social';
import { socialKeys, useMyProfile } from '../../lib/social-queries';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

const suggestHandle = (nick: string | null | undefined) => {
  const base = (nick ?? '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 14);
  return base.length >= 3 ? base : '';
};

function BlockedList() {
  const qc = useQueryClient();
  const blocked = useQuery({
    queryKey: socialKeys.blocked,
    queryFn: async () => (await Promise.all((await socialApi.blocked()).map(async (pid) => ({ pid, p: await socialApi.byPid(pid) })))),
  });
  if (blocked.isPending) return <Skeleton height={56} />;
  if (!blocked.data?.length) return <T variant="caption" tone="faint">You haven’t blocked anyone.</T>;
  return (
    <Card style={{ padding: space.xs }}>
      {blocked.data.map(({ pid, p }) => {
        const shown: PublicProfile = p ?? { pid, handle: 'deleted', name: 'Deleted profile', avatar_seed: pid.slice(0, 8), bio: '', ask_link_id: null, private: false };
        return (
          <PersonRow key={pid} p={shown} right={
            <Button small full={false} kind="secondary" label="Unblock"
              onPress={async () => { await socialApi.unblock(pid).catch((e) => toast.error(errorMessage(e))); qc.invalidateQueries({ queryKey: ['social'] }); }} />
          } />
        );
      })}
    </Card>
  );
}

export default function EditProfile() {
  const me = useMyProfile();
  const nickname = useSession((s) => s.profile?.nickname);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/friends'));
  if (me.isPending) return <Screen><TopBar title="Profile" onBack={back} /><Skeleton height={300} r={22} /></Screen>;
  if (me.isError) return <Screen><TopBar title="Profile" onBack={back} /><EmptyState icon="construct-outline" title="Coming soon" body={errorMessage(me.error)} /></Screen>;
  return <ProfileForm current={me.data ?? null} nickname={nickname ?? null} onBack={back} />;
}

function ProfileForm({ current, nickname, onBack }: { current: PublicProfile | null; nickname: string | null; onBack: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const inbox = useQuery({ queryKey: ['inbox'], queryFn: inboxApi.mine, retry: false });
  const [handle, setHandle] = useState(current?.handle ?? suggestHandle(nickname));
  const [name, setName] = useState(current?.name ?? (nickname || ''));
  const [bio, setBio] = useState(current?.bio ?? '');
  const [avatar, setAvatar] = useState(current?.avatar_seed ?? AVATAR_SEEDS[0]);
  const [priv, setPriv] = useState(current?.private ?? false);
  const [showLink, setShowLink] = useState(!!current?.ask_link_id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const me = { data: current };

  const linkId = inbox.data?.open ? inbox.data.id : null;

  const save = async () => {
    const h = handle.trim().toLowerCase();
    const e = checkProfile({ handle: h, name, bio });
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (h !== me.data?.handle && !(await socialApi.handleFree(h))) { setErrors({ handle: 'That username is taken.' }); return; }
      await socialApi.save({ handle: h, name, bio, avatar_seed: avatar, private: priv, ask_link_id: showLink ? linkId : null }, me.data ?? null);
      track('profile_saved', { private: priv, new: !me.data });
      await qc.invalidateQueries({ queryKey: ['social'] });
      toast.success(me.data ? 'Profile saved.' : 'Your profile is live. Share your username with friends.');
      onBack();
    } catch (err) { toast.error(errorMessage(err)); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <TopBar title={me.data ? 'Edit profile' : 'Create your profile'} onBack={onBack} />
        <>
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <Avatar seed={avatar} size={88} />
            <T variant="caption" tone="faint">Pick an avatar</T>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }} accessibilityRole="radiogroup">
            {AVATAR_SEEDS.map((s, i) => (
              <Pressable key={s} accessibilityRole="radio" accessibilityLabel={`Avatar ${i + 1}`} accessibilityState={{ selected: s === avatar }}
                onPress={() => setAvatar(s)}
                style={{ padding: 3, borderRadius: 30, borderWidth: 2, borderColor: s === avatar ? c.accent : 'transparent' }}>
                <Avatar seed={s} size={44} />
              </Pressable>
            ))}
          </View>

          <Field label="Display name" value={name} onChangeText={setName} maxLength={24} error={errors.name} placeholder="Night Owl" />
          <Field label="Username" value={handle} onChangeText={(v) => setHandle(v.toLowerCase().replace(/[^a-z0-9_]/g, ''))} maxLength={20}
            autoCapitalize="none" autoCorrect={false} error={errors.handle} hint="Friends find you by this. Letters, numbers and _." placeholder="night_owl" />
          <Field label="Bio (optional)" value={bio} onChangeText={setBio} multiline counter={BIO_MAX} maxLength={BIO_MAX} error={errors.bio}
            placeholder="Here for the honest answers" />

          <Card style={{ gap: space.md }}>
            <Row gap={space.md}>
              <Icon name="lock-closed-outline" size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}>
                <T variant="bodyStrong">Private profile</T>
                <T variant="caption" tone="muted">You approve every follower. Others only see your name, avatar and bio.</T>
              </View>
              <Switch value={priv} onValueChange={setPriv} accessibilityLabel="Private profile" trackColor={{ true: c.accent, false: c.border }} />
            </Row>
            <Row gap={space.md}>
              <Icon name="mail-unread-outline" size={20} color={c.textMuted} />
              <View style={{ flex: 1 }}>
                <T variant="bodyStrong">Show my Ask me link</T>
                <T variant="caption" tone="muted">{linkId ? 'Visitors can send you anonymous questions from your profile.' : 'Make an Ask me anything link first (Profile → Ask me anything link).'}</T>
              </View>
              <Switch value={showLink && !!linkId} disabled={!linkId} onValueChange={setShowLink} accessibilityLabel="Show my Ask me link" trackColor={{ true: c.accent, false: c.border }} />
            </Row>
          </Card>

          <Card style={{ gap: space.xs }}>
            <Row gap={space.sm}><Icon name="shield-checkmark-outline" size={16} color={c.success} /><T variant="bodyStrong">What stays anonymous</T></Row>
            <T variant="caption" tone="muted">
              Your votes, confessions and polls are never shown on your profile unless you post a poll yourself. Questions you send to
              Ask me links stay anonymous: the profile uses a separate id, so nobody can match it to what you sent.
            </T>
          </Card>

          <Button label={me.data ? 'Save profile' : 'Create profile'} icon="checkmark" loading={busy} onPress={save} />

          {me.data && (
            <>
              <SectionHeader title="Blocked people" />
              <BlockedList />
            </>
          )}
        </>
    </Screen>
  );
}

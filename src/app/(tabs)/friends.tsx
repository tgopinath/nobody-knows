import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Avatar } from '../../components/brand';
import { Count } from '../../components/social';
import { EmptyState, ErrorState, Sheet, Skeleton, toast } from '../../components/states';
import { Button, Card, Field, Icon, IconButton, Pill, Row, Screen, SectionHeader, T } from '../../components/ui';
import { api } from '../../lib/api';
import { errorCode, errorMessage } from '../../lib/errors';
import { keys } from '../../lib/queries';
import { socialApi } from '../../lib/social';
import { socialKeys, useConversations, useMyProfile } from '../../lib/social-queries';
import { timeAgo } from '../../lib/time';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

function FindPerson() {
  const { c } = useTheme();
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const find = async () => {
    setErr(null);
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!h) return;
    setBusy(true);
    try {
      const p = await socialApi.byHandle(h);
      if (!p) setErr('Nobody with that username.');
      else { setHandle(''); router.push(`/u/${p.handle}`); }
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card style={{ gap: space.sm }}>
      <Row gap={space.sm}><Icon name="search" size={16} color={c.accent} /><T variant="bodyStrong">Find a friend</T></Row>
      <Row gap={space.sm} style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Field label="Their username" value={handle} onChangeText={setHandle} autoCapitalize="none" autoCorrect={false}
            placeholder="username" onSubmitEditing={find} returnKeyType="search" error={err} />
        </View>
        <Button full={false} label="Go" loading={busy} onPress={find} style={{ marginTop: 22 }} />
      </Row>
      <T variant="caption" tone="faint">Profiles can’t be browsed, only found by username or a shared link.</T>
    </Card>
  );
}

function PostPollSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const polls = useQuery({ queryKey: keys.polls, queryFn: api.myPolls, enabled: visible });
  // After-dark polls never go on a profile: everyone can see profiles (the rules refuse them too)
  const live = (polls.data ?? []).filter((p) => p.status === 'published' && p.visibility !== 'group' && !p.after_dark);
  const [busy, setBusy] = useState<string | null>(null);
  const post = async (id: string, title: string) => {
    setBusy(id);
    try {
      await socialApi.postPoll(id, title);
      toast.success('On your profile. Your followers will see it in their feed.');
      qc.invalidateQueries({ queryKey: ['social'] });
      onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Put a poll on your profile">
      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">Polls are anonymous by default. Posting one here shows your followers that you made it. Votes stay anonymous.</T>
        {polls.isPending ? <Skeleton height={52} /> : live.length === 0 ? (
          <T tone="muted">No live polls yet. Make one in Create. Public polls show up here once a moderator approves them.</T>
        ) : live.slice(0, 6).map((p) => (
          <Button key={p.id} kind="secondary" label={p.title.length > 48 ? `${p.title.slice(0, 46)}…` : p.title} loading={busy === p.id} onPress={() => post(p.id, p.title)} />
        ))}
      </View>
    </Sheet>
  );
}

export default function Friends() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const me = useMyProfile();
  const has = !!me.data;
  const counts = useQuery({ queryKey: socialKeys.counts(me.data?.pid ?? ''), queryFn: () => socialApi.counts(me.data!.pid), enabled: has });
  const requests = useQuery({ queryKey: socialKeys.list(me.data?.pid ?? '', 'requests'), queryFn: () => socialApi.list(me.data!.pid, 'requests'), enabled: has && !!me.data?.private });
  const feed = useQuery({ queryKey: socialKeys.feed, queryFn: socialApi.feed, enabled: has });
  const { unread } = useConversations(has);
  const [refreshing, setRefreshing] = useState(false);
  const [posting, setPosting] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await qc.invalidateQueries({ queryKey: ['social'] });
    setRefreshing(false);
  };

  const unavailable = me.isError && errorCode(me.error) === 'social_unavailable';

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="display">Friends</T>
        {has && <IconButton icon="chatbubbles-outline" label={unread ? `Chats, ${unread} unread` : 'Chats'} badge={unread > 0} onPress={() => router.push('/chats')} />}
      </Row>

      {me.isPending ? <Skeleton height={180} r={22} /> :
        unavailable ? <EmptyState icon="construct-outline" title="Coming soon" body="Profiles, follows and private chats are built but not switched on yet. Check back after the next update." /> :
        me.isError ? <ErrorState message={errorMessage(me.error)} onRetry={() => me.refetch()} /> :
        !me.data ? (
          <Card style={{ gap: space.md, borderColor: c.accent }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="people" size={26} color={c.accent} />
            </View>
            <T variant="title">Make a public profile</T>
            <T tone="muted">Pick a username and an avatar, follow friends, see their new polls and chat one-to-one when you follow each other.</T>
            <View style={{ gap: space.xs }}>
              {['Your votes, confessions and anonymous questions are never linked to it.', 'Make it private to approve every follower.', 'Block or report anyone, any time.'].map((t) => (
                <Row key={t} gap={space.sm} style={{ alignItems: 'flex-start' }}><Icon name="checkmark-circle" size={16} color={c.success} style={{ marginTop: 3 }} /><T variant="caption" tone="muted" style={{ flex: 1 }}>{t}</T></Row>
              ))}
            </View>
            <Button label="Create my profile" icon="sparkles" onPress={() => router.push('/social/edit')} />
          </Card>
        ) : (
          <>
            <Card onPress={() => router.push(`/u/${me.data!.handle}`)} accessibilityLabel="Your profile" style={{ gap: space.md }}>
              <Row gap={space.md}>
                <Avatar seed={me.data.avatar_seed} size={56} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="title" numberOfLines={1}>{me.data.name}</T>
                  <Row gap={space.sm}>
                    <T variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>@{me.data.handle}</T>
                    {me.data.private && <Pill label="Private" tone="muted" icon="lock-closed" />}
                  </Row>
                </View>
                <Icon name="chevron-forward" size={18} color={c.textFaint} />
              </Row>
              <Row>
                <Count value={counts.data?.followers ?? '–'} label="Followers" onPress={() => router.push({ pathname: '/social/list', params: { pid: me.data!.pid, kind: 'followers' } })} />
                <Count value={counts.data?.following ?? '–'} label="Following" onPress={() => router.push({ pathname: '/social/list', params: { pid: me.data!.pid, kind: 'following' } })} />
              </Row>
            </Card>

            {(requests.data?.length ?? 0) > 0 && (
              <Card onPress={() => router.push({ pathname: '/social/list', params: { pid: me.data!.pid, kind: 'requests' } })} accessibilityLabel="Follow requests" style={{ borderColor: c.accent2 }}>
                <Row gap={space.md}>
                  <Icon name="person-add" size={20} color={c.accent2} />
                  <T variant="bodyStrong" style={{ flex: 1 }}>{requests.data!.length} follow request{requests.data!.length === 1 ? '' : 's'}</T>
                  <Icon name="chevron-forward" size={18} color={c.textFaint} />
                </Row>
              </Card>
            )}

            <Row gap={space.sm}>
              <Button style={{ flex: 1 }} kind="secondary" small icon="megaphone-outline" label="Post a poll" onPress={() => setPosting(true)} />
              <Button style={{ flex: 1 }} kind="secondary" small icon="create-outline" label="Edit profile" onPress={() => router.push('/social/edit')} />
            </Row>

            <FindPerson />

            <SectionHeader title="From people you follow" />
            {feed.isPending ? <Skeleton height={90} r={22} /> :
              feed.isError ? <ErrorState message={errorMessage(feed.error)} onRetry={() => feed.refetch()} /> :
              (feed.data?.length ?? 0) === 0 ? (
                <EmptyState icon="newspaper-outline" title="Nothing new yet" body="When people you follow post a poll or open an Ask me link, it shows up here." />
              ) : feed.data!.map((f) => (
                <Card key={`${f.author.pid}/${f.id}`} accessibilityLabel={`${f.author.name}: ${f.title}`}
                  onPress={() => router.push(f.kind === 'poll' ? `/question/${f.ref}` : `/ask/${f.ref}`)} style={{ gap: space.sm }}>
                  <Row gap={space.sm}>
                    <Avatar seed={f.author.avatar_seed} size={28} />
                    <T variant="caption" style={{ flex: 1 }} numberOfLines={1}>{f.author.name} <T variant="caption" tone="faint">@{f.author.handle}</T></T>
                    <T variant="caption" tone="faint">{timeAgo(f.created_at)}</T>
                  </Row>
                  <T variant="headline">{f.kind === 'ask' ? 'Ask me anything, anonymously' : f.title}</T>
                  <Row gap={space.sm}>
                    <Pill label={f.kind === 'ask' ? 'Ask link' : 'New poll'} tone={f.kind === 'ask' ? 'accent2' : 'accent'} icon={f.kind === 'ask' ? 'mail-unread-outline' : 'stats-chart'} />
                    <T variant="caption" tone="accent">{f.kind === 'ask' ? 'Send a question' : 'Answer'}</T>
                  </Row>
                </Card>
              ))}
          </>
        )}
      <PostPollSheet visible={posting} onClose={() => setPosting(false)} />
    </Screen>
  );
}

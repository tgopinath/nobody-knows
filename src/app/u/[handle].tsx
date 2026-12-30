import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar } from '../../components/brand';
import { REPORT_REASONS } from '../../components/report';
import { Count, MenuRow, TopBar } from '../../components/social';
import { EmptyState, ErrorState, Sheet, Skeleton, toast } from '../../components/states';
import { Button, Card, Divider, Icon, IconButton, Pill, Row, Screen, SectionHeader, T } from '../../components/ui';
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { inboxApi } from '../../lib/inbox';
import { profileLink } from '../../lib/links';
import { socialApi } from '../../lib/social';
import { socialKeys, useMyPid } from '../../lib/social-queries';
import { timeAgo } from '../../lib/time';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

export default function ProfileScreen() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const myPid = useMyPid();
  const profile = useQuery({ queryKey: socialKeys.profile(handle), queryFn: () => socialApi.byHandle(handle), enabled: !!handle });
  const p = profile.data;
  const own = !!p && p.pid === myPid.data;
  const rel = useQuery({ queryKey: socialKeys.rel(p?.pid ?? ''), queryFn: () => socialApi.relationship(p!.pid), enabled: !!p && !own });
  const counts = useQuery({ queryKey: socialKeys.counts(p?.pid ?? ''), queryFn: () => socialApi.counts(p!.pid), enabled: !!p });
  const canSee = !!p && (own || !p.private || rel.data?.following === 'accepted');
  const posts = useQuery({ queryKey: socialKeys.posts(p?.pid ?? ''), queryFn: () => socialApi.posts(p!.pid), enabled: canSee });
  const askLink = useQuery({ queryKey: ['ask', p?.ask_link_id], queryFn: () => inboxApi.get(p!.ask_link_id!), enabled: !!p?.ask_link_id, retry: false });
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/friends'));
  const refresh = () => qc.invalidateQueries({ queryKey: ['social'] });
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const following = rel.data?.following ?? 'none';
  const mutual = following === 'accepted' && rel.data?.followsMe === 'accepted';

  if (profile.isPending) return <Screen><TopBar title="Profile" onBack={back} /><Skeleton height={260} r={22} /></Screen>;
  if (profile.isError) return <Screen><TopBar title="Profile" onBack={back} /><ErrorState message={errorMessage(profile.error)} onRetry={() => profile.refetch()} /></Screen>;
  if (!p) {
    return (
      <Screen>
        <TopBar title="Profile" onBack={back} />
        <EmptyState icon="person-remove-outline" title="Profile not available" body="This username doesn’t exist, or this person isn’t available to you." />
      </Screen>
    );
  }

  return (
    <Screen>
      <TopBar title={p.name} sub={`@${p.handle}`} onBack={back}
        right={<IconButton icon="ellipsis-horizontal" label="More options" onPress={() => setMenu(true)} />} />

      <Card style={{ gap: space.lg, alignItems: 'center' }}>
        <Avatar seed={p.avatar_seed} size={96} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <T variant="title" style={{ textAlign: 'center' }}>{p.name}</T>
          <Row gap={space.sm}>
            <T variant="caption" tone="faint">@{p.handle}</T>
            {p.private && <Pill label="Private" tone="muted" icon="lock-closed" />}
            {!own && rel.data?.followsMe === 'accepted' && <Pill label="Follows you" tone="muted" />}
          </Row>
        </View>
        {p.bio ? <T tone="muted" style={{ textAlign: 'center' }}>{p.bio}</T> : null}
        <Divider />
        <Row style={{ alignSelf: 'stretch' }}>
          <Count value={counts.data?.followers ?? '–'} label="Followers"
            onPress={counts.data ? () => router.push({ pathname: '/social/list', params: { pid: p.pid, kind: 'followers' } }) : undefined} />
          <Count value={counts.data?.following ?? '–'} label="Following"
            onPress={counts.data ? () => router.push({ pathname: '/social/list', params: { pid: p.pid, kind: 'following' } }) : undefined} />
          <Count value={posts.data?.length ?? '–'} label="Posts" />
        </Row>
        {own ? (
          <Button label="Edit profile" kind="secondary" icon="create-outline" onPress={() => router.push('/social/edit')} />
        ) : rel.data?.blockedByMe ? (
          <Button label="Unblock" kind="secondary" icon="hand-left-outline" loading={busy} onPress={() => run(() => socialApi.unblock(p.pid), 'Unblocked.')} />
        ) : (
          <Row gap={space.sm} style={{ alignSelf: 'stretch' }}>
            {following === 'none' ? (
              <Button style={{ flex: 1 }} label={p.private ? 'Request to follow' : 'Follow'} icon="person-add" loading={busy || rel.isPending}
                onPress={() => run(async () => { const s = await socialApi.follow(p); track('followed', { private: p.private }); return s; }, p.private ? 'Request sent.' : undefined)} />
            ) : (
              <Button style={{ flex: 1 }} kind="secondary" label={following === 'pending' ? 'Requested' : 'Following'} icon={following === 'pending' ? 'time-outline' : 'checkmark'}
                loading={busy} onPress={() => run(() => socialApi.unfollow(p.pid), following === 'pending' ? 'Request cancelled.' : 'Unfollowed.')} />
            )}
            <Button style={{ flex: 1 }} kind={mutual ? 'primary' : 'secondary'} label="Message" icon="chatbubble-outline" disabled={!mutual}
              onPress={() => router.push(`/chats/${p.pid}`)} />
          </Row>
        )}
        {!own && !mutual && !rel.data?.blockedByMe && (
          <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>You can message each other once you both follow each other.</T>
        )}
      </Card>

      {p.ask_link_id && askLink.data?.open && (
        <Card onPress={() => router.push(`/ask/${p.ask_link_id}`)} accessibilityLabel={`Ask ${p.name} anything anonymously`} style={{ borderColor: c.accent2 }}>
          <Row gap={space.md}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent2Soft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="eye-off" size={20} color={c.accent2} />
            </View>
            <View style={{ flex: 1 }}>
              <T variant="headline" numberOfLines={2}>{askLink.data.prompt || 'Ask me anything'}</T>
              <T variant="caption" tone="muted">{own ? 'Your open question link' : 'Send an anonymous question. They’ll never know it was you.'}</T>
            </View>
            <Icon name="chevron-forward" size={18} color={c.textFaint} />
          </Row>
        </Card>
      )}

      <SectionHeader title="Posts" />
      {!canSee ? (
        <EmptyState icon="lock-closed-outline" title="This profile is private" body={following === 'pending' ? 'Your request is waiting for approval.' : 'Follow to see their polls and lists.'} />
      ) : posts.isPending ? <Skeleton height={80} r={22} /> : (posts.data?.length ?? 0) === 0 ? (
        <EmptyState icon="newspaper-outline" title="No posts yet" body={own ? 'Post one of your polls from the Friends tab.' : 'New polls they share will show up here.'} />
      ) : posts.data!.map((x) => (
        <Card key={x.id} onPress={() => router.push(x.kind === 'poll' ? `/question/${x.ref}` : `/ask/${x.ref}`)} accessibilityLabel={x.title} style={{ gap: space.sm }}>
          <T variant="headline">{x.kind === 'ask' ? 'Ask me anything, anonymously' : x.title}</T>
          <Row style={{ justifyContent: 'space-between' }}>
            <Pill label={x.kind === 'ask' ? 'Ask link' : 'Poll'} tone={x.kind === 'ask' ? 'accent2' : 'accent'} />
            <Row gap={space.md}>
              <T variant="caption" tone="faint">{timeAgo(x.created_at)}</T>
              {own && <T variant="caption" tone="danger" onPress={() => run(() => socialApi.removePost(x.id), 'Removed from your profile.')}>Remove</T>}
            </Row>
          </Row>
        </Card>
      ))}

      <Sheet visible={menu} onClose={() => setMenu(false)} title={`@${p.handle}`}>
        <View style={{ gap: space.sm }}>
          <MenuRow icon="link-outline" label="Copy profile link" onPress={async () => { setMenu(false); await Clipboard.setStringAsync(profileLink(p.handle)); toast.success('Link copied'); }} />
          {!own && rel.data?.followsMe !== 'none' && (
            <MenuRow icon="person-remove-outline" label="Remove follower" onPress={() => { setMenu(false); run(() => socialApi.removeFollower(p.pid), 'Removed.'); }} />
          )}
          {!own && <MenuRow icon="flag-outline" label="Report" onPress={() => { setMenu(false); setReporting(true); }} />}
          {!own && !rel.data?.blockedByMe && (
            <MenuRow icon="hand-left-outline" label="Block" danger onPress={() => {
              setMenu(false);
              run(() => socialApi.block(p.pid), 'Blocked. They can’t see your profile, follow you or message you.');
            }} />
          )}
        </View>
      </Sheet>
      <Sheet visible={reporting} onClose={() => setReporting(false)} title="Report profile">
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">A moderator will review it. You can also block them.</T>
          {REPORT_REASONS.map((r) => (
            <Button key={r.id} kind="secondary" label={r.label} onPress={() => { setReporting(false); run(() => socialApi.report('profile', p.pid, r.id), 'Reported. Thanks.'); }} />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, View } from 'react-native';
import { Avatar } from '../../components/brand';
import { PersonRow, TopBar } from '../../components/social';
import { EmptyState, ErrorState, Sheet, Skeleton } from '../../components/states';
import { Card, Icon, IconButton, Row, Screen, SectionHeader, T } from '../../components/ui';
import { errorMessage } from '../../lib/errors';
import { socialApi, type AnonThread, type Chat } from '../../lib/social';
import { useConversations, useMyPid } from '../../lib/social-queries';
import { timeAgo } from '../../lib/time';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, space } from '../../theme/tokens';

function Unread() {
  const { c } = useTheme();
  return <View accessibilityLabel="Unread" style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent2 }} />;
}

function ChatRow({ chat, me }: { chat: Chat; me: string }) {
  const { c } = useTheme();
  const other = useQuery({ queryKey: ['social', 'byPid', chat.other], queryFn: () => socialApi.byPid(chat.other), staleTime: 5 * 60_000 });
  const p = other.data;
  const preview = chat.last_from == null ? 'Say hi' : chat.last_from === me ? 'You sent a message' : chat.unread ? 'New message' : 'Sent you a message';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Chat with ${p?.name ?? 'someone'}${chat.unread ? ', unread' : ''}`}
      onPress={() => router.push(`/chats/${chat.other}`)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: pressed ? c.cardPressed : 'transparent' })}>
      <Avatar seed={p?.avatar_seed ?? chat.other.slice(0, 8)} size={48} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{p?.name ?? (other.isPending ? ' ' : 'Unavailable')}</T>
        <T variant="caption" tone={chat.unread ? 'accent2' : 'faint'} numberOfLines={1}>{preview}</T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <T variant="caption" tone="faint">{timeAgo(chat.last_at)}</T>
        {chat.unread ? <Unread /> : <View style={{ height: 10 }} />}
      </View>
    </Pressable>
  );
}

function ThreadRow({ t }: { t: AnonThread }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Anonymous private chat${t.unread ? ', unread' : ''}`}
      onPress={() => router.push(`/anon/${t.iid}/${t.sid}`)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: pressed ? c.cardPressed : 'transparent' })}>
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.accent2Soft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="eye-off" size={22} color={c.accent2} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{t.role === 'owner' ? 'Anonymous' : 'Reply to your question'}</T>
        <T variant="caption" tone={t.unread ? 'accent2' : 'faint'} numberOfLines={1}>“{t.quote}”</T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <T variant="caption" tone="faint">{t.open ? timeAgo(t.last_at) : 'Closed'}</T>
        {t.unread ? <Unread /> : <View style={{ height: 10 }} />}
      </View>
    </Pressable>
  );
}

function NewChatSheet({ visible, onClose, me }: { visible: boolean; onClose: () => void; me: string }) {
  const mutuals = useQuery({
    queryKey: ['social', 'mutuals'],
    enabled: visible && !!me,
    queryFn: async () => {
      const [followers, following] = await Promise.all([socialApi.list(me, 'followers'), socialApi.list(me, 'following')]);
      const back = new Set(followers.map((p) => p.pid));
      return following.filter((p) => back.has(p.pid));
    },
  });
  return (
    <Sheet visible={visible} onClose={onClose} title="New message">
      <View style={{ gap: space.sm }}>
        <T variant="caption" tone="muted">You can message people who follow you back.</T>
        {mutuals.isPending ? <Skeleton height={60} r={16} /> : (mutuals.data?.length ?? 0) === 0 ? (
          <T tone="muted">Nobody yet. Follow friends and ask them to follow you back.</T>
        ) : mutuals.data!.slice(0, 8).map((p) => (
          <PersonRow key={p.pid} p={p} onPress={() => { onClose(); router.push(`/chats/${p.pid}`); }} />
        ))}
      </View>
    </Sheet>
  );
}

export default function Chats() {
  const { c } = useTheme();
  const me = useMyPid();
  const { chats, threads } = useConversations(true);
  const [composing, setComposing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => { setRefreshing(true); await Promise.all([chats.refetch(), threads.refetch()]); setRefreshing(false); };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <TopBar title="Chats" onBack={() => (router.canGoBack() ? router.back() : router.replace('/friends'))}
        right={<IconButton icon="create-outline" label="New message" onPress={() => setComposing(true)} />} />
      {chats.isPending ? <Skeleton height={140} r={22} /> :
        chats.isError ? <ErrorState message={errorMessage(chats.error)} onRetry={() => chats.refetch()} /> :
        (chats.data?.length ?? 0) === 0 ? (
          <EmptyState icon="chatbubbles-outline" title="No chats yet" body="Chats are one-to-one and only between people who follow each other." action="Start one" onAction={() => setComposing(true)} />
        ) : (
          <Card style={{ padding: space.xs }}>
            {chats.data!.map((x) => <ChatRow key={x.id} chat={x} me={me.data ?? ''} />)}
          </Card>
        )}

      {(threads.data?.length ?? 0) > 0 && (
        <>
          <SectionHeader title="Anonymous" />
          <Card style={{ padding: space.xs }}>
            {threads.data!.map((t) => <ThreadRow key={`${t.iid}/${t.sid}`} t={t} />)}
          </Card>
          <Row gap={space.sm} style={{ alignItems: 'flex-start' }}>
            <Icon name="shield-checkmark-outline" size={14} color={c.success} style={{ marginTop: 2 }} />
            <T variant="caption" tone="faint" style={{ flex: 1 }}>Private replies to anonymous questions. The person who asked stays anonymous, even here.</T>
          </Row>
        </>
      )}
      <NewChatSheet visible={composing} onClose={() => setComposing(false)} me={me.data ?? ''} />
    </Screen>
  );
}

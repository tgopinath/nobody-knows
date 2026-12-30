import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { collection, doc, limit as qLimit, onSnapshot, orderBy, query, Timestamp } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { REPORT_REASONS } from '../../components/report';
import { Bubble, ChatShell, Composer, MenuRow, TopBar } from '../../components/social';
import { EmptyState, Sheet, Skeleton, toast } from '../../components/states';
import { IconButton, Screen, T } from '../../components/ui';
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { C, db } from '../../lib/firebase';
import { CHAT_MAX, chatIdFor, socialApi, toChatMessage, type ChatMessage } from '../../lib/social';
import { socialKeys, useMyPid } from '../../lib/social-queries';
import { timeAgo } from '../../lib/time';
import { space } from '../../theme/tokens';

type ChatDoc = { read?: Record<string, Timestamp>; cleared?: Record<string, Timestamp> };

export default function ChatScreen() {
  const qc = useQueryClient();
  const { pid: other } = useLocalSearchParams<{ pid: string }>();
  const me = useMyPid();
  const cid = me.data && other ? chatIdFor(me.data, other) : null;
  const profile = useQuery({ queryKey: ['social', 'byPid', other], queryFn: () => socialApi.byPid(other), enabled: !!other });
  const rel = useQuery({ queryKey: socialKeys.rel(other), queryFn: () => socialApi.relationship(other), enabled: !!other });
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [chat, setChat] = useState<ChatDoc | null>(null);
  const [ended, setEnded] = useState(false);
  const [menu, setMenu] = useState(false);
  const [picked, setPicked] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  useEffect(() => {
    if (!cid || !me.data) return;
    const offChat = onSnapshot(doc(db, C.chats, cid), (s) => setChat((s.data() as ChatDoc) ?? null), () => setEnded(true));
    const offMsgs = onSnapshot(query(collection(db, C.chats, cid, 'messages'), orderBy('createdAt', 'desc'), qLimit(200)),
      (s) => setMessages(s.docs.map((d) => toChatMessage(me.data!, d))),
      () => { setEnded(true); setMessages([]); });
    return () => { offChat(); offMsgs(); };
  }, [cid, me.data]);

  // mark as read whenever something new arrives while you're looking
  const newest = messages?.[0];
  useEffect(() => {
    if (cid && newest && newest.from !== me.data) {
      socialApi.markRead(cid).then(() => qc.invalidateQueries({ queryKey: socialKeys.chats }));
    }
  }, [cid, newest?.id, newest?.from, me.data, qc]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearedAt = me.data ? chat?.cleared?.[me.data]?.toMillis?.() ?? 0 : 0;
  const visible = useMemo(
    () => (messages ?? []).filter((m) => !m.hidden && new Date(m.created_at).getTime() > clearedAt),
    [messages, clearedAt],
  );
  const otherReadAt = chat?.read?.[other]?.toMillis?.() ?? 0;
  const lastMine = visible.find((m) => m.from === me.data);
  const mutual = rel.data?.following === 'accepted' && rel.data?.followsMe === 'accepted';
  const blocked = rel.data?.blockedByMe || ended;
  const p = profile.data;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/chats'));

  const send = async (text: string) => {
    try {
      await socialApi.send(other, text);
      track('chat_message_sent');
      qc.invalidateQueries({ queryKey: socialKeys.chats });
    } catch (e) { toast.error(errorMessage(e)); throw e; }
  };

  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: ['social'] }); after?.(); } catch (e) { toast.error(errorMessage(e)); }
  };

  const note = blocked ? 'This chat has ended.' : rel.isPending ? undefined : !mutual ? 'You can send messages while you both follow each other.' : undefined;

  return (
    <ChatShell>
      <Screen scroll={false} contentStyle={{ flex: 1 }}>
        <TopBar title={p?.name ?? (profile.isPending ? ' ' : 'Unavailable')} sub={p ? `@${p.handle}` : undefined} avatar={p?.avatar_seed}
          onBack={back} onTitle={p ? () => router.push(`/u/${p.handle}`) : undefined}
          right={<IconButton icon="ellipsis-horizontal" label="Chat options" onPress={() => setMenu(true)} />} />
        {messages === null ? (
          <View style={{ gap: space.sm }}><Skeleton height={44} width="60%" r={20} /><Skeleton height={44} width="45%" r={20} /></View>
        ) : visible.length === 0 ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <EmptyState icon="chatbubbles-outline" title={ended ? 'Chat ended' : 'Say hi'} body={ended ? 'You can’t message each other any more.' : 'Only the two of you can read this chat.'} />
          </View>
        ) : (
          <FlatList inverted data={visible} keyExtractor={(m) => m.id} style={{ flex: 1, marginHorizontal: -space.lg }}
            contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingVertical: space.sm }}
            keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
            renderItem={({ item, index }) => {
              const mine = item.from === me.data;
              const older = visible[index + 1];
              const gap = !older || new Date(item.created_at).getTime() - new Date(older.created_at).getTime() > 15 * 60_000;
              const seen = mine && item.id === lastMine?.id && otherReadAt >= new Date(item.created_at).getTime();
              return (
                <View style={{ gap: space.xs }}>
                  {gap && <T variant="caption" tone="faint" style={{ textAlign: 'center', marginVertical: space.xs }}>{timeAgo(item.created_at)}</T>}
                  <Bubble text={item.text} mine={mine} meta={seen ? 'Seen' : undefined} onLongPress={() => setPicked(item)} />
                </View>
              );
            }} />
        )}
      </Screen>
      <Composer onSend={send} max={CHAT_MAX} placeholder="Message" disabled={blocked || !mutual} note={note} />

      <Sheet visible={!!picked} onClose={() => setPicked(null)} title="Message">
        <View style={{ gap: space.sm }}>
          <MenuRow icon="copy-outline" label="Copy" onPress={async () => { const m = picked!; setPicked(null); await Clipboard.setStringAsync(m.text); toast.success('Copied'); }} />
          <MenuRow icon="trash-outline" label="Delete for me" onPress={() => { const m = picked!; setPicked(null); run(() => socialApi.hideMessage(cid!, m.id), 'Deleted for you. They can still see it.'); }} />
          {picked && picked.from !== me.data && (
            <MenuRow icon="flag-outline" label="Report message" onPress={() => { const m = picked!; setPicked(null); setReporting(`${cid}~${m.id}`); }} />
          )}
        </View>
      </Sheet>
      <Sheet visible={menu} onClose={() => setMenu(false)} title="Chat options">
        <View style={{ gap: space.sm }}>
          {p && <MenuRow icon="person-circle-outline" label="View profile" onPress={() => { setMenu(false); router.push(`/u/${p.handle}`); }} />}
          <MenuRow icon="trash-outline" label="Delete chat for me" onPress={() => { setMenu(false); run(() => socialApi.clearChat(cid!), 'Chat deleted for you.', back); }} />
          <MenuRow icon="flag-outline" label="Report" onPress={() => { setMenu(false); setReporting(cid); }} />
          {!rel.data?.blockedByMe && (
            <MenuRow icon="hand-left-outline" label="Block" danger onPress={() => { setMenu(false); run(() => socialApi.block(other), 'Blocked. The chat has ended.'); }} />
          )}
        </View>
      </Sheet>
      <Sheet visible={!!reporting} onClose={() => setReporting(null)} title="Report">
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">A moderator will review it. You can also block them.</T>
          {REPORT_REASONS.map((r) => (
            <MenuRow key={r.id} icon="flag-outline" label={r.label} onPress={() => { const t = reporting!; setReporting(null); run(() => socialApi.report('chat', t, r.id), 'Reported. Thanks.'); }} />
          ))}
        </View>
      </Sheet>
    </ChatShell>
  );
}

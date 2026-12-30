import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { collection, doc, limit as qLimit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { REPORT_REASONS } from '../../../components/report';
import { Bubble, ChatShell, Composer, MenuRow, TopBar } from '../../../components/social';
import { EmptyState, Sheet, Skeleton, toast } from '../../../components/states';
import { Card, Icon, IconButton, Row, Screen, T } from '../../../components/ui';
import { track } from '../../../lib/analytics';
import { errorMessage } from '../../../lib/errors';
import { C, db } from '../../../lib/firebase';
import { inboxApi } from '../../../lib/inbox';
import { markThreadSeen, socialApi, THREAD_MAX, toThreadMessage, type ThreadMessage } from '../../../lib/social';
import { socialKeys } from '../../../lib/social-queries';
import { useTheme } from '../../../theme/ThemeProvider';
import { space } from '../../../theme/tokens';

type Thread = { open: boolean; quote: string };

export default function AnonThreadScreen() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const { iid, sid } = useLocalSearchParams<{ iid: string; sid: string }>();
  const mine = useQuery({ queryKey: ['inbox'], queryFn: inboxApi.mine, retry: false });
  const role: 'owner' | 'sender' | null = mine.isPending ? null : mine.data?.id === iid ? 'owner' : 'sender';
  const link = useQuery({ queryKey: ['ask', iid], queryFn: () => inboxApi.get(iid), enabled: role === 'sender', retry: false });
  const [thread, setThread] = useState<Thread | null | undefined>(undefined);
  const [messages, setMessages] = useState<ThreadMessage[] | null>(null);
  const [ended, setEnded] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    if (!iid || !sid) return;
    const offT = onSnapshot(doc(db, C.inboxes, iid, 'threads', sid), (s) => setThread(s.exists() ? (s.data() as Thread) : null), () => { setEnded(true); setThread(null); });
    const offM = onSnapshot(query(collection(db, C.inboxes, iid, 'threads', sid, 'messages'), orderBy('createdAt', 'desc'), qLimit(200)),
      (s) => { setMessages(s.docs.map(toThreadMessage)); markThreadSeen(iid, sid).then(() => qc.invalidateQueries({ queryKey: socialKeys.threads })); },
      () => { setEnded(true); setMessages([]); });
    return () => { offT(); offM(); };
  }, [iid, sid, qc]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/chats'));
  const open = !!thread?.open && !ended;
  const send = async (text: string) => {
    try {
      await socialApi.threadReply(iid, sid, role!, text);
      track('private_reply_sent', { role: role ?? 'unknown' });
    } catch (e) { toast.error(errorMessage(e)); throw e; }
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); qc.invalidateQueries({ queryKey: socialKeys.threads }); } catch (e) { toast.error(errorMessage(e)); }
  };

  const title = role === 'owner' ? 'Anonymous' : 'Private reply';
  const sub = role === 'owner' ? 'They stay anonymous. You never see who it is.' : link.data?.prompt ? `To your question on “${link.data.prompt}”` : 'They still don’t know it was you';

  return (
    <ChatShell>
      <Screen scroll={false} contentStyle={{ flex: 1 }}>
        <TopBar title={title} sub={role ? sub : undefined} onBack={back}
          right={<IconButton icon="ellipsis-horizontal" label="Options" onPress={() => setMenu(true)} />} />
        {thread?.quote ? (
          <Card style={{ gap: space.xs, paddingVertical: space.md }}>
            <Row gap={space.sm}><Icon name="eye-off-outline" size={14} color={c.accent2} /><T variant="micro" tone="accent2">The anonymous question</T></Row>
            <T variant="bodyStrong">{thread.quote}</T>
          </Card>
        ) : null}
        {messages === null || role === null ? (
          <View style={{ gap: space.sm }}><Skeleton height={44} width="60%" r={20} /><Skeleton height={44} width="45%" r={20} /></View>
        ) : thread === null || messages.length === 0 ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <EmptyState icon="lock-closed-outline" title="Not available" body="This private chat was removed, or you can’t see it any more." />
          </View>
        ) : (
          <FlatList inverted data={messages} keyExtractor={(m) => m.id} style={{ flex: 1, marginHorizontal: -space.lg }}
            contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingVertical: space.sm }}
            showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => <Bubble text={item.text} mine={item.from === role} tone={role === 'sender' ? 'accent2' : 'accent'} />} />
        )}
      </Screen>
      <Composer onSend={send} max={THREAD_MAX} placeholder={role === 'sender' ? 'Reply anonymously' : 'Reply privately'} disabled={!open || !role}
        note={!open && thread !== undefined ? 'This private chat is closed.' : role === 'sender' ? 'You’re still anonymous. Don’t share names, numbers or @handles.' : undefined} />

      <Sheet visible={menu} onClose={() => setMenu(false)} title="Options">
        <View style={{ gap: space.sm }}>
          {open && <MenuRow icon="close-circle-outline" label="Close this chat for both of you" onPress={() => { setMenu(false); run(() => socialApi.closeThread(iid, sid), 'Closed. No more messages can be sent.'); }} />}
          {role === 'owner' && (
            <MenuRow icon="hand-left-outline" label="Block this sender" danger onPress={() => {
              setMenu(false);
              run(() => inboxApi.block(iid, sid, []), 'Blocked. They can’t send you questions or messages on this link.');
            }} />
          )}
          <MenuRow icon="flag-outline" label="Report" onPress={() => { setMenu(false); setReporting(true); }} />
        </View>
      </Sheet>
      <Sheet visible={reporting} onClose={() => setReporting(false)} title="Report">
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">A moderator will review this chat.</T>
          {REPORT_REASONS.map((r) => (
            <MenuRow key={r.id} icon="flag-outline" label={r.label} onPress={() => { setReporting(false); run(() => socialApi.report('thread', `${iid}~${sid}`, r.id), 'Reported. Thanks.'); }} />
          ))}
        </View>
      </Sheet>
    </ChatShell>
  );
}

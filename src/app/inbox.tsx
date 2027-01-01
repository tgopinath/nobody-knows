import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { AfterDarkTag, NIGHT, PromptIdeas } from '../components/after-dark';
import { ReplySheet } from '../components/ask-share';
import { REPORT_REASONS } from '../components/report';
import { EmptyState, ErrorState, Sheet, Skeleton, toast } from '../components/states';
import { Button, Card, Chip, Field, Icon, IconButton, Pill, Row, Screen, SectionHeader, T } from '../components/ui';
import { track } from '../lib/analytics';
import { errorCode, errorMessage } from '../lib/errors';
import { inboxApi, INBOX_LIMITS, type InboxMessage } from '../lib/inbox';
import { socialApi, THREAD_MAX } from '../lib/social';
import { askLink } from '../lib/links';
import { timeAgo } from '../lib/time';
import { useSession } from '../stores/session';
import { useTheme } from '../theme/ThemeProvider';
import { space } from '../theme/tokens';

const KEY = ['inbox'] as const;

function MessageCard({ m, onReply, onPrivate, onDelete, onReport, onBlock }: {
  m: InboxMessage; onReply: () => void; onPrivate: () => void; onDelete: () => void; onReport: () => void; onBlock: () => void;
}) {
  const { c } = useTheme();
  const [reveal, setReveal] = useState(m.status !== 'held');
  return (
    <Card style={{ gap: space.md }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={space.sm}>
          <Icon name="eye-off-outline" size={14} color={c.accent2} />
          <T variant="micro" tone="accent2">Anonymous</T>
          {m.status === 'new' && <Pill label="New" tone="accent" />}
          {m.status === 'answered' && <Pill label="Shared" tone="success" icon="checkmark" />}
        </Row>
        <T variant="caption" tone="faint">{timeAgo(m.created_at)}</T>
      </Row>
      {reveal ? <T variant="headline" style={{ lineHeight: 24 }}>{m.text}</T> : (
        <View style={{ gap: space.sm }}>
          <T tone="muted">This one might be upsetting. It was held because of its wording.</T>
          <Button kind="secondary" small label="Show it anyway" onPress={() => setReveal(true)} />
        </View>
      )}
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        <Button small full={false} label="Reply & share" icon="share-social-outline" onPress={onReply} />
        <Button small full={false} kind="secondary" label="Reply privately" icon="chatbubble-ellipses-outline" onPress={onPrivate} />
        <Button small full={false} kind="secondary" label="Delete" icon="trash-outline" onPress={onDelete} />
        <Button small full={false} kind="secondary" label="Block" icon="hand-left-outline" onPress={onBlock} />
        <Button small full={false} kind="ghost" label="Report" icon="flag-outline" onPress={onReport} />
      </Row>
    </Card>
  );
}

export default function InboxScreen() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const inbox = useQuery({ queryKey: KEY, queryFn: inboxApi.mine, retry: (n, e) => errorCode(e) !== 'inbox_unavailable' && n < 2 });
  const id = inbox.data?.id;
  const messages = useQuery({ queryKey: [...KEY, id], queryFn: () => inboxApi.messages(id!), enabled: !!id });
  const visible = (messages.data ?? []).filter((m) => m.status !== 'reported');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [replying, setReplying] = useState<InboxMessage | null>(null);
  const [reporting, setReporting] = useState<InboxMessage | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [privately, setPrivately] = useState<InboxMessage | null>(null);
  const [privateText, setPrivateText] = useState('');
  const afterDarkOn = useSession((s) => s.profile?.after_dark === true);
  const [darkPicked, setDark] = useState(false);
  const dark = darkPicked && afterDarkOn;

  const refresh = () => qc.invalidateQueries({ queryKey: KEY });
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  const create = (previous?: string | null) => run(async () => {
    const asDark = dark;
    const keepPrompt = previous && !!inbox.data?.after_dark === asDark ? inbox.data?.prompt : null;
    await inboxApi.create(prompt || keepPrompt || 'Ask me anything, anonymously', previous, asDark);
    track('inbox_created', { reset: !!previous, after_dark: asDark });
    setConfirmReset(false);
  }, previous ? 'New link ready. The old one no longer works.' : 'Your link is ready. Share it anywhere.');

  const shareLink = async () => {
    const link = askLink(id!);
    const text = `${inbox.data?.prompt || 'Ask me anything'} 👀 I’ll never know it was you: ${link}`;
    try {
      if (Platform.OS === 'web') {
        const nav = globalThis.navigator as Navigator | undefined;
        if (nav?.share) await nav.share({ text });
        else { await Clipboard.setStringAsync(text); toast.success('Copied — paste it in your bio or story.'); }
      } else await Share.share({ message: text });
      track('inbox_link_shared');
    } catch { /* dismissed */ }
  };

  return (
    <Screen>
      <Row gap={space.md}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />
        <T variant="title">Ask me anything</T>
      </Row>
      <T tone="muted">Share your link. People send you questions anonymously and only you can read them. Reply by sharing a card to your story.</T>

      {inbox.isPending ? <Skeleton height={160} r={22} /> :
        inbox.isError ? (errorCode(inbox.error) === 'inbox_unavailable'
          ? <EmptyState icon="construct-outline" title="Coming soon" body="Anonymous links are built but not switched on yet. Check back after the next update." />
          : <ErrorState message={errorMessage(inbox.error)} onRetry={() => inbox.refetch()} />) :
        !inbox.data ? (
          <Card style={{ gap: space.md }}>
            <Row gap={space.sm}><Icon name="link-outline" size={18} color={c.accent} /><T variant="headline">Make your link</T></Row>
            {afterDarkOn && (
              <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                <Chip label="Everyone" icon="people-outline" active={!dark} onPress={() => setDark(false)} />
                <Chip label="After dark" icon={dark ? 'moon' : 'moon-outline'} active={dark} onPress={() => setDark(true)} />
              </Row>
            )}
            <Field label="Your prompt (optional)" value={prompt} onChangeText={setPrompt} maxLength={INBOX_LIMITS.promptLength} counter={INBOX_LIMITS.promptLength} placeholder="Ask me anything, anonymously" />
            {dark && (
              <>
                <T variant="caption" tone="faint">Only people who turned After dark on can open this link and send you questions. It can’t go on your profile.</T>
                <PromptIdeas kind="ask" count={3} onPick={(text) => setPrompt(text.slice(0, INBOX_LIMITS.promptLength))} />
              </>
            )}
            <Button label="Create my link" icon="sparkles" loading={busy} onPress={() => create()} />
          </Card>
        ) : (
          <Card style={{ gap: space.md, borderColor: inbox.data.after_dark ? NIGHT.glow : inbox.data.open ? c.accent : c.border }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T variant="headline" style={{ flex: 1 }}>{inbox.data.prompt || 'Ask me anything'}</T>
              <Row gap={space.xs}>
                {inbox.data.after_dark ? <AfterDarkTag /> : null}
                <Pill label={inbox.data.open ? 'Open' : 'Paused'} tone={inbox.data.open ? 'success' : 'muted'} />
              </Row>
            </Row>
            <T variant="caption" tone="faint" selectable numberOfLines={1}>{askLink(inbox.data.id)}</T>
            <Row gap={space.sm}>
              <Button style={{ flex: 1 }} label="Share link" icon="share-social" onPress={shareLink} disabled={!inbox.data.open} />
              <Button style={{ flex: 1 }} kind="secondary" label="Copy" icon="copy-outline"
                onPress={async () => { await Clipboard.setStringAsync(askLink(inbox.data!.id)); toast.success('Link copied'); }} />
            </Row>
            <Row gap={space.sm}>
              <Button style={{ flex: 1 }} kind="secondary" small label={inbox.data.open ? 'Pause link' : 'Reopen link'} icon={inbox.data.open ? 'pause-outline' : 'play-outline'}
                loading={busy} onPress={() => run(() => inboxApi.update(inbox.data!.id, { open: !inbox.data!.open }), inbox.data!.open ? 'Paused. Nobody can send until you reopen it.' : 'Open again.')} />
              <Button style={{ flex: 1 }} kind="ghost" small label="New link" icon="refresh-outline" onPress={() => { setDark(!!inbox.data?.after_dark); setPrompt(''); setConfirmReset(true); }} />
            </Row>
          </Card>
        )}

      {id && (
        <>
          <SectionHeader title={visible.length ? `Questions (${visible.length})` : 'Questions'} action="Refresh" onAction={() => messages.refetch()} />
          <Button kind="ghost" small full={false} icon="chatbubbles-outline" label="Private replies" onPress={() => router.push('/chats')} />
          {messages.isPending ? <Skeleton height={120} r={22} /> :
            messages.isError ? <ErrorState message={errorMessage(messages.error)} onRetry={() => messages.refetch()} /> :
            visible.length === 0 ? <EmptyState icon="mail-open-outline" title="Nothing yet" body="Share your link in your bio or story. New questions land here." /> :
            visible.map((m) => (
              <MessageCard key={m.id} m={m}
                onReply={() => { setReplying(m); if (m.status === 'new') inboxApi.setStatus(id, m.id, 'read').catch(() => {}); }}
                onPrivate={() => { setPrivately(m); setPrivateText(''); }}
                onDelete={() => run(() => inboxApi.remove(id, m.id), 'Deleted.')}
                onBlock={() => run(() => inboxApi.block(id, m.sender, visible), 'Blocked. They can’t send you anything on this link, and their questions are gone.')}
                onReport={() => setReporting(m)} />
            ))}
          <Card style={{ gap: space.xs }}>
            <Row gap={space.sm}><Icon name="shield-checkmark-outline" size={16} color={c.success} /><T variant="bodyStrong">Staying safe</T></Row>
            <T variant="caption" tone="muted">
              Nobody can see who sent a question, including you, us or anyone who pays. Questions with phone numbers, emails, links or @handles are blocked,
              and each person can send one every 30 seconds, up to {INBOX_LIMITS.perLinkPerDay} a day. Block or report anything nasty, or pause your link.
            </T>
          </Card>
        </>
      )}

      {replying && id && (
        <ReplySheet visible onClose={() => setReplying(null)} question={replying.text} inboxId={id}
          onShared={() => inboxApi.setStatus(id, replying.id, 'answered').then(refresh).catch(() => {})} />
      )}
      <Sheet visible={!!reporting} onClose={() => setReporting(null)} title="Report and block">
        <View style={{ gap: space.sm }}>
          <T variant="caption" tone="muted">A moderator will review it. The sender is blocked from this link straight away.</T>
          {REPORT_REASONS.map((r) => (
            <Button key={r.id} kind="secondary" label={r.label} loading={busy}
              onPress={() => { const m = reporting!; setReporting(null); run(() => inboxApi.report(id!, m, r.id), 'Reported and blocked. Thanks.'); }} />
          ))}
        </View>
      </Sheet>
      <Sheet visible={!!privately} onClose={() => setPrivately(null)} title="Reply privately">
        <View style={{ gap: space.md }}>
          <T variant="caption" tone="muted">
            Starts a private chat with whoever sent this. They stay anonymous: you’ll never see who they are, and only they can read your reply.
            Either of you can close it, and blocking them ends it.
          </T>
          <Card style={{ paddingVertical: space.md }}><T variant="bodyStrong" numberOfLines={3}>{privately?.text}</T></Card>
          <Field label="Your reply" value={privateText} onChangeText={setPrivateText} multiline counter={THREAD_MAX} maxLength={THREAD_MAX} />
          <Button label="Send privately" icon="paper-plane" loading={busy} disabled={!privateText.trim()} onPress={() => {
            const m = privately!;
            run(async () => {
              await socialApi.openThread(id!, m, privateText);
              if (m.status === 'new') await inboxApi.setStatus(id!, m.id, 'read').catch(() => {});
              setPrivately(null);
              router.push(`/anon/${id}/${m.sender}`);
            });
          }} />
        </View>
      </Sheet>
      <Sheet visible={confirmReset} onClose={() => setConfirmReset(false)} title="Make a new link?">
        <View style={{ gap: space.md }}>
          <T tone="muted">Your current link stops working straight away. Use this if your link ended up somewhere you didn’t want it.</T>
          {afterDarkOn && (
            <>
              <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
                <Chip label="Everyone" icon="people-outline" active={!dark} onPress={() => setDark(false)} />
                <Chip label="After dark" icon={dark ? 'moon' : 'moon-outline'} active={dark} onPress={() => setDark(true)} />
              </Row>
              <Field label="New prompt (optional)" value={prompt} onChangeText={setPrompt} maxLength={INBOX_LIMITS.promptLength} counter={INBOX_LIMITS.promptLength} placeholder={inbox.data?.prompt || 'Ask me anything, anonymously'} />
              {dark && <PromptIdeas kind="ask" count={3} onPick={(text) => setPrompt(text.slice(0, INBOX_LIMITS.promptLength))} />}
            </>
          )}
          <Button label="Make a new link" icon="refresh" loading={busy} onPress={() => create(id)} />
        </View>
      </Sheet>
    </Screen>
  );
}

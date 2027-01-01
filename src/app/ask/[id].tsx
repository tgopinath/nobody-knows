import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AfterDarkTag } from '../../components/after-dark';
import { EmptyState, ErrorState, Skeleton } from '../../components/states';
import { Button, Card, Field, haptic, Icon, IconButton, Row, Screen, T } from '../../components/ui';
import { track } from '../../lib/analytics';
import { errorCode, errorMessage } from '../../lib/errors';
import { checkQuestion, inboxApi, INBOX_LIMITS } from '../../lib/inbox';
import { rememberAskedLink } from '../../lib/social';
import { useSession } from '../../stores/session';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

export default function Ask() {
  const { c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const inbox = useQuery({ queryKey: ['ask', id], queryFn: () => inboxApi.get(id), enabled: !!id, retry: (n, e) => errorCode(e) !== 'inbox_unavailable' && n < 2 });
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | 'new' | 'held'>(null);
  const afterDarkOn = useSession((s) => s.profile?.after_dark === true);

  const send = async () => {
    setErr(null);
    const bad = checkQuestion(text);
    if (bad) return setErr(errorMessage(new Error(bad)));
    setBusy(true);
    try {
      const r = await inboxApi.send(id, text);
      rememberAskedLink(id); // on this phone only, so you can find a private reply later
      haptic.success();
      track('inbox_question_sent', { held: r.status === 'held' });
      setSent(r.status); setText('');
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Row gap={space.md}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <T variant="title">Ask anonymously</T>
      </Row>
      {inbox.isPending ? <Skeleton height={200} r={22} /> :
        inbox.isError ? (errorCode(inbox.error) === 'inbox_unavailable'
          ? (afterDarkOn
            ? <EmptyState icon="construct-outline" title="Coming soon" body="Anonymous links aren’t switched on yet." />
            // the rules hide After-dark links from people who haven't turned the mode on; we can't tell which it is
            : <EmptyState icon="moon-outline" title="This link can’t be opened" body="It may be an After-dark link. Those open only for adults who turned on After dark in Preferences." action="About After dark" onAction={() => router.push('/settings/after-dark')} />)
          : <ErrorState message={errorMessage(inbox.error)} onRetry={() => inbox.refetch()} />) :
        !inbox.data || !inbox.data.open ? (
          <EmptyState icon="lock-closed-outline" title="This link isn’t taking questions" body="It may be paused or replaced by a new one." action="Make your own link" onAction={() => router.replace('/inbox')} />
        ) : sent ? (
          <Card style={{ gap: space.md, alignItems: 'center', padding: space.xl }}>
            <Icon name="checkmark-circle" size={40} color={c.success} />
            <T variant="title">Sent</T>
            <T tone="muted" style={{ textAlign: 'center' }}>{sent === 'held'
              ? 'It’s been delivered, hidden behind a warning because of its wording.'
              : 'They’ll never know it was you.'}</T>
            <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>If they reply privately, it shows up in Friends → Chats. You stay anonymous there too.</T>
            <Button kind="secondary" label="Ask something else" onPress={() => setSent(null)} />
            <Button label="Get your own link" icon="link" onPress={() => router.replace('/inbox')} />
          </Card>
        ) : (
          <Card style={{ gap: space.md }}>
            {inbox.data.after_dark ? <AfterDarkTag /> : null}
            <T variant="question">{inbox.data.prompt || 'Ask me anything'}</T>
            <Field label="Your question" value={text} onChangeText={setText} multiline counter={INBOX_LIMITS.maxLength} maxLength={INBOX_LIMITS.maxLength} error={err}
              placeholder="What’s something you’ve never told anyone?" />
            <View style={{ gap: space.xs }}>
              <Row gap={space.sm}><Icon name="eye-off-outline" size={14} color={c.textFaint} /><T variant="caption" tone="faint">Your name and account are never shown. Not even to the owner.</T></Row>
              <Row gap={space.sm}><Icon name="hand-left-outline" size={14} color={c.textFaint} /><T variant="caption" tone="faint">Be kind. No names, numbers or @handles. The owner can block and report you.</T></Row>
            </View>
            <Button label="Send anonymously" icon="paper-plane" loading={busy} onPress={send} />
          </Card>
        )}
    </Screen>
  );
}

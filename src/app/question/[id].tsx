import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { QuestionExperience } from '../../components/question';
import { ReportSheet } from '../../components/report';
import { CardSkeleton, EmptyState, ErrorState } from '../../components/states';
import { IconButton, Row, Screen, T } from '../../components/ui';
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { useQuestion } from '../../lib/queries';
import { useSession } from '../../stores/session';

export default function QuestionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuestion(id);
  const [report, setReport] = useState(false);
  const afterDarkOn = useSession((s) => s.profile?.after_dark === true);
  useEffect(() => { if (q.data) track('question_viewed', { category: q.data.category_slug }); }, [q.data]);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Question' }} />
      <Row style={{ justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        {q.data && <IconButton icon="flag-outline" label="Report question" onPress={() => setReport(true)} />}
      </Row>
      {q.isPending ? <CardSkeleton /> :
        q.isError ? <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} /> :
        !q.data ? (afterDarkOn
          ? <EmptyState icon="help-circle-outline" title="Question not found" body="It may have been removed or is private." action="Go to Discover" onAction={() => router.replace('/')} />
          : <EmptyState icon="help-circle-outline" title="Question not found" body="It may have been removed, be private, or be an After-dark poll. Those open only for adults who turned on After dark in Preferences." action="Go to Discover" onAction={() => router.replace('/')} />) :
        <QuestionExperience question={q.data} />}
      {q.data && <T variant="caption" tone="faint" style={{ textAlign: 'center' }}>Answers are anonymous and locked once submitted. Results appear only after enough people answer.</T>}
      {q.data && <ReportSheet visible={report} onClose={() => setReport(false)} type="question" id={q.data.id} />}
    </Screen>
  );
}

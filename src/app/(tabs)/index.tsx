import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { StreakIndicator, Wordmark } from '../../components/brand';
import { MiniQuestionCard, QuestionExperience } from '../../components/question';
import { CardSkeleton, EmptyState, ErrorState, Skeleton } from '../../components/states';
import { Card, Icon, IconButton, Row, Screen, SectionHeader, T } from '../../components/ui';
import { errorMessage } from '../../lib/errors';
import { compactCount } from '../../lib/insight';
import { useDaily, useExplore, useStats, useSurprising } from '../../lib/queries';
import { formatCountdown, msUntilNextDaily } from '../../lib/time';
import { useTheme } from '../../theme/ThemeProvider';
import { space } from '../../theme/tokens';

function Countdown() {
  const { c } = useTheme();
  const [ms, setMs] = useState(msUntilNextDaily());
  useEffect(() => { const t = setInterval(() => setMs(msUntilNextDaily()), 1000); return () => clearInterval(t); }, []);
  return (
    <Row gap={6}>
      <Icon name="time-outline" size={14} color={c.textFaint} />
      <T variant="caption" tone="faint">Next question in {formatCountdown(ms)}</T>
    </Row>
  );
}

export default function Discover() {
  const daily = useDaily();
  const stats = useStats();
  const more = useExplore('trending', null, '', 10);
  const surprising = useSurprising();
  const [refreshing, setRefreshing] = useState(false);

  const waiting = (more.data?.pages.flat() ?? []).filter((q) => !q.has_answered && q.id !== daily.data?.id).slice(0, 8);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([daily.refetch(), stats.refetch(), more.refetch(), surprising.refetch()]);
    setRefreshing(false);
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Wordmark size={16} />
        <Row gap={space.sm}>
          <StreakIndicator days={stats.data?.current_streak ?? 0} today={!!stats.data?.answered_today} />
          <IconButton icon="chatbubbles-outline" label="Anonymous confessions" onPress={() => router.push('/confessions')} />
        </Row>
      </Row>

      <View style={{ gap: space.xs }}>
        <T variant="micro" tone="accent2">Today’s question</T>
        <Countdown />
      </View>

      {daily.isPending ? <CardSkeleton /> :
        daily.isError ? <ErrorState message={errorMessage(daily.error)} onRetry={() => daily.refetch()} /> :
        daily.data ? <QuestionExperience question={daily.data} hero /> :
        <EmptyState icon="moon-outline" title="No question today… yet" body="Check back soon — or explore hundreds waiting for you." action="Explore" onAction={() => router.push('/explore')} />}

      <SectionHeader title="More questions waiting for you" action="See all" onAction={() => router.push('/explore')} />
      {more.isPending ? (
        <Row gap={space.md}><Skeleton height={170} width={220} r={22} /><Skeleton height={170} width={220} r={22} /></Row>
      ) : more.isError ? (
        <ErrorState message={errorMessage(more.error)} onRetry={() => more.refetch()} />
      ) : waiting.length === 0 ? (
        <EmptyState icon="checkmark-done-outline" title="You’ve answered everything trending" body="Try another category in Explore." />
      ) : (
        <FlatList horizontal data={waiting} keyExtractor={(q) => q.id} showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}
          renderItem={({ item }) => <MiniQuestionCard q={item} width={230} />} />
      )}

      <SectionHeader title="Surprising truths" />
      {surprising.isPending ? <Skeleton height={80} r={22} /> :
        (surprising.data?.length ?? 0) === 0 ? (
          <Card><T tone="muted">Real numbers appear here once questions get enough answers. Nothing is made up — share a question to get there.</T></Card>
        ) : surprising.data!.map((s) => (
          <Card key={s.question_id} onPress={() => router.push(`/question/${s.question_id}`)} accessibilityLabel={s.title}>
            <Row gap={space.lg}>
              <T variant="title" tone="accent" style={{ fontSize: 28, lineHeight: 32 }}>{Math.round(s.pct)}%</T>
              <View style={{ flex: 1 }}>
                <T variant="bodyStrong" numberOfLines={2}>{s.title}</T>
                <T variant="caption" tone="faint">said “{s.option_label}” · {compactCount(s.total)} answers</T>
              </View>
            </Row>
          </Card>
        ))}
    </Screen>
  );
}

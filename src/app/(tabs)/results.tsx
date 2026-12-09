import { router } from 'expo-router';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState, ErrorState, Skeleton } from '../../components/states';
import { Card, Icon, Pill, Row, T, type IconName } from '../../components/ui';
import { errorMessage } from '../../lib/errors';
import { compactCount } from '../../lib/insight';
import { useHistory } from '../../lib/queries';
import { timeAgo } from '../../lib/time';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, space } from '../../theme/tokens';

export default function ResultsHistory() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const h = useHistory();
  const items = h.data?.pages.flat() ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={items}
        keyExtractor={(x) => x.question_id}
        contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: space.xxxl, gap: space.md, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}
        ListHeaderComponent={
          <View style={{ gap: space.xs, marginBottom: space.sm }}>
            <T variant="display">Your results</T>
            <Row gap={6}><Icon name="lock-closed" size={13} color={c.textFaint} /><T variant="caption" tone="faint">Only you can see this list. Saved on this device for offline viewing.</T></Row>
          </View>
        }
        renderItem={({ item }) => (
          <Card onPress={() => router.push(`/question/${item.question_id}`)} accessibilityLabel={item.title} style={{ gap: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={6}><Icon name={item.category_icon as IconName} size={13} color={c.accent} /><T variant="micro" tone="accent">{item.category_name}</T></Row>
              <T variant="caption" tone="faint">{timeAgo(item.answered_at)}</T>
            </Row>
            <T variant="headline">{item.title}</T>
            <Row style={{ justifyContent: 'space-between' }}>
              <Pill label={`You: ${item.my_option_label ?? item.my_option}`} tone="accent" />
              {item.suppressed
                ? <T variant="caption" tone="faint">Results locked · {item.total} answers so far</T>
                : <T variant="caption" tone="muted"><T variant="bodyStrong" tone="text">{item.my_option_pct}%</T> agreed · {compactCount(item.total)}</T>}
            </Row>
          </Card>
        )}
        onEndReachedThreshold={0.4}
        onEndReached={() => h.hasNextPage && !h.isFetchingNextPage && h.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={h.isRefetching && !h.isFetchingNextPage} onRefresh={() => { h.refetch(); }} />}
        ListEmptyComponent={
          h.isPending ? <View style={{ gap: space.md }}><Skeleton height={110} r={22} /><Skeleton height={110} r={22} /></View> :
          h.isError && items.length === 0 ? <ErrorState message={errorMessage(h.error)} onRetry={() => h.refetch()} /> :
          <EmptyState icon="stats-chart-outline" title="No answers yet" body="Answer a question and your results will live here." action="Answer today’s question" onAction={() => router.push('/')} />
        }
        ListFooterComponent={h.isFetchingNextPage ? <ActivityIndicator color={c.accent} /> : undefined}
      />
    </View>
  );
}

import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MiniQuestionCard } from '../../components/question';
import { CardSkeleton, EmptyState, ErrorState } from '../../components/states';
import { Chip, Icon, Row, T, type IconName } from '../../components/ui';
import { errorMessage } from '../../lib/errors';
import { useSession } from '../../stores/session';
import { useCategories, useExplore } from '../../lib/queries';
import type { SortKey } from '../../lib/types';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, radius, space, type as typo } from '../../theme/tokens';

const SORTS: { key: SortKey; label: string; icon: IconName }[] = [
  { key: 'trending', label: 'Trending', icon: 'trending-up' },
  { key: 'newest', label: 'Newest', icon: 'time-outline' },
  { key: 'most_answered', label: 'Most answered', icon: 'people-outline' },
  { key: 'most_surprising', label: 'Most surprising', icon: 'flash-outline' },
];

function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export default function Explore() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; sort?: SortKey; dark?: string }>();
  const afterDarkOn = useSession((s) => s.profile?.after_dark === true);
  const [darkPicked, setDark] = useState(params.dark === '1');
  const dark = darkPicked && afterDarkOn; // never the After dark feed unless the mode is on
  const [sort, setSort] = useState<SortKey>(params.sort ?? 'trending');
  const [category, setCategory] = useState<string | null>(params.category ?? null);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  // links into this tab (?category=…&sort=…&dark=1) apply once per change, during render rather than in an effect
  const paramKey = `${params.category ?? ''}|${params.sort ?? ''}|${params.dark ?? ''}`;
  const [seenParams, setSeenParams] = useState(paramKey);
  if (paramKey !== seenParams) {
    setSeenParams(paramKey);
    if (params.category) setCategory(params.category);
    if (params.sort) setSort(params.sort);
    if (params.dark === '1') setDark(true);
  }

  const cats = useCategories();
  const feed = useExplore(sort, category, q, 20, dark);
  const items = useMemo(() => feed.data?.pages.flat() ?? [], [feed.data]);
  const activeCat = cats.data?.find((x) => x.id === category);

  const header = (
    <View style={{ gap: space.lg, paddingBottom: space.md }}>
      <T variant="display">Explore</T>
      <Row gap={space.sm} style={{ backgroundColor: c.bgElevated, borderColor: c.border, borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.md, minHeight: 48 }}>
        <Icon name="search" size={18} color={c.textFaint} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search questions" placeholderTextColor={c.textFaint}
          accessibilityLabel="Search questions" returnKeyType="search" style={[typo.body, { flex: 1, color: c.text, fontSize: 16, minHeight: 46 }]} />
        {search ? <Icon name="close-circle" size={18} color={c.textFaint} onPress={() => setSearch('')} /> : null}
      </Row>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {afterDarkOn && <Chip label="After dark" icon={dark ? 'moon' : 'moon-outline'} active={dark} onPress={() => setDark(!dark)} />}
        {SORTS.map((s) => <Chip key={s.key} label={s.label} icon={s.icon} active={sort === s.key} onPress={() => setSort(s.key)} />)}
      </ScrollView>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {(cats.data ?? []).map((cat) => (
          <View key={cat.id} style={{ width: '48.5%' }}>
            <Chip label={`${cat.name} · ${cat.question_count}`} icon={cat.icon as IconName} active={category === cat.id}
              onPress={() => setCategory(category === cat.id ? null : cat.id)} />
          </View>
        ))}
      </View>
      {sort === 'most_surprising' && <T variant="caption" tone="faint">Questions with the strongest real majority. Only questions past their privacy threshold appear.</T>}
      {dark && <T variant="caption" tone="faint">After-dark polls: only people who turned After dark on can see these. Report anything that crosses the line.</T>}
      {activeCat && <T variant="title">{activeCat.name}</T>}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => <View style={{ marginBottom: space.md }}><MiniQuestionCard q={item} /></View>}
        contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: space.xxxl, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}
        onEndReachedThreshold={0.4}
        onEndReached={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={feed.isRefetching && !feed.isFetchingNextPage} onRefresh={() => { feed.refetch(); }} />}
        ListEmptyComponent={
          feed.isPending ? <View style={{ gap: space.md }}><CardSkeleton lines={0} /><CardSkeleton lines={0} /></View> :
          feed.isError ? <ErrorState message={errorMessage(feed.error)} onRetry={() => feed.refetch()} /> :
          <EmptyState icon="search-outline" title={q ? 'No questions match that' : 'Nothing here yet'} body={q ? 'Try different words.' : sort === 'most_surprising' ? 'No question has enough answers yet.' : 'Try another category.'} />
        }
        ListFooterComponent={feed.isFetchingNextPage ? <ActivityIndicator color={c.accent} style={{ marginVertical: space.lg }} /> : undefined}
      />
    </View>
  );
}

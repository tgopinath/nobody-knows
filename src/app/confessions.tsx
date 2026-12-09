import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReportSheet } from '../components/report';
import { EmptyState, ErrorState, Sheet, Skeleton, toast } from '../components/states';
import { Button, Card, Chip, Field, haptic, Icon, IconButton, Row, T, type IconName } from '../components/ui';
import { track } from '../lib/analytics';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { keys, useCategories } from '../lib/queries';
import { timeAgo } from '../lib/time';
import type { Confession, ReactionType } from '../lib/types';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_CONTENT_WIDTH, radius, space } from '../theme/tokens';

const REACTIONS: { key: ReactionType; label: string; icon: IconName }[] = [
  { key: 'relate', label: 'I relate', icon: 'hand-left-outline' },
  { key: 'surprised', label: 'Surprised', icon: 'alert-outline' },
  { key: 'deep', label: 'That’s deep', icon: 'water-outline' },
  { key: 'unexpected', label: 'Didn’t expect that', icon: 'flash-outline' },
];

function ConfessionCard({ item, onReport }: { item: Confession; onReport: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const react = async (r: ReactionType) => {
    haptic.tap();
    try {
      const res = await api.react(item.id, item.my_reaction === r ? null : r);
      qc.setQueryData<InfiniteData<{ items: Confession[]; cursor: unknown }>>(keys.confessions, (d) => d && {
        ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((x) => (x.id === item.id ? { ...x, reaction_counts: res.counts, my_reaction: res.mine } : x)) })),
      });
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <Card style={{ gap: space.md }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="micro" tone="accent2">{item.category_name ?? 'Confession'}</T>
        <Row gap={space.sm}>
          <T variant="caption" tone="faint">{timeAgo(item.created_at)}</T>
          <Icon name="ellipsis-horizontal" size={18} color={c.textFaint} onPress={onReport} accessibilityLabel="Report confession" />
        </Row>
      </Row>
      <T variant="headline" style={{ lineHeight: 24 }}>“{item.content}”</T>
      <Row gap={space.xs} style={{ flexWrap: 'wrap' }}>
        {REACTIONS.map((r) => {
          const on = item.my_reaction === r.key;
          const n = item.reaction_counts?.[r.key] ?? 0;
          return (
            <Pressable key={r.key} onPress={() => react(r.key)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${r.label}, ${n}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: 1,
                borderColor: on ? c.accent2 : c.border, backgroundColor: on ? c.accent2Soft : 'transparent' }}>
              <Icon name={r.icon} size={14} color={on ? c.accent2 : c.textMuted} />
              <T variant="caption" style={{ color: on ? c.accent2 : c.textMuted }}>{r.label}{n ? ` · ${n}` : ''}</T>
            </Pressable>
          );
        })}
      </Row>
    </Card>
  );
}

export default function Confessions() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const cats = useCategories();
  const feed = useInfiniteQuery({
    queryKey: keys.confessions,
    initialPageParam: null as Awaited<ReturnType<typeof api.confessions>>['cursor'],
    queryFn: ({ pageParam }) => api.confessions(pageParam),
    getNextPageParam: (last) => last.cursor ?? undefined,
  });
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  const [compose, setCompose] = useState(false);
  const [text, setText] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  const submit = async () => {
    setErr(null);
    const t = text.trim();
    if (t.length < 10) return setErr('Write at least 10 characters.');
    if (t.length > 500) return setErr('Keep it under 500 characters.');
    setBusy(true);
    try {
      const r = await api.submitConfession(t, cat);
      track('confession_submitted', { status: r.status });
      setText(''); setCompose(false);
      toast.success(r.status === 'approved' ? 'Posted anonymously.' : 'Sent to a moderator — it’ll appear once reviewed.');
      qc.invalidateQueries({ queryKey: keys.confessions });
    } catch (e) { setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, paddingBottom: insets.bottom + 110, gap: space.md, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}
        ListHeaderComponent={
          <View style={{ gap: space.md, marginBottom: space.sm }}>
            <Row gap={space.md}><IconButton icon="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} /><T variant="title">Confessions</T></Row>
            <T tone="muted">Things people have never said out loud. No names, no replies, no DMs.</T>
          </View>
        }
        renderItem={({ item }) => <ConfessionCard item={item} onReport={() => setReporting(item.id)} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={feed.isRefetching && !feed.isFetchingNextPage} onRefresh={() => { feed.refetch(); }} />}
        ListEmptyComponent={
          feed.isPending ? <View style={{ gap: space.md }}><Skeleton height={140} r={22} /><Skeleton height={140} r={22} /></View> :
          feed.isError ? <ErrorState message={errorMessage(feed.error)} onRetry={() => feed.refetch()} /> :
          <EmptyState icon="chatbubble-ellipses-outline" title="No confessions yet" body="Be the first. Nobody will know it was you." />
        }
        ListFooterComponent={feed.isFetchingNextPage ? <ActivityIndicator color={c.accent} /> : undefined}
      />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + space.lg, paddingHorizontal: space.lg, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: MAX_CONTENT_WIDTH }}><Button label="Confess something" icon="create-outline" onPress={() => setCompose(true)} /></View>
      </View>

      <Sheet visible={compose} onClose={() => setCompose(false)} title="Your confession">
        <View style={{ gap: space.md }}>
          <Field label="Say it" value={text} onChangeText={setText} multiline counter={500} error={err} placeholder="I sometimes pretend to be busy because I don’t want to talk to anyone." />
          <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
            {(cats.data ?? []).slice(0, 12).map((x) => <Chip key={x.id} label={x.name} active={cat === x.id} onPress={() => setCat(cat === x.id ? null : x.id)} />)}
          </Row>
          <T variant="caption" tone="faint">No names, phone numbers, @handles or accusations about real people. Threats, hate and sexual content are removed.</T>
          <Button label="Post anonymously" icon="eye-off" loading={busy} onPress={submit} />
        </View>
      </Sheet>
      {reporting && <ReportSheet visible onClose={() => setReporting(null)} type="confession" id={reporting} />}
    </View>
  );
}

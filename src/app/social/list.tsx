import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { PersonRow, TopBar } from '../../components/social';
import { EmptyState, ErrorState, Skeleton, toast } from '../../components/states';
import { Button, Card, Chip, Row, Screen } from '../../components/ui';
import { errorMessage } from '../../lib/errors';
import { socialApi } from '../../lib/social';
import { socialKeys, useMyPid } from '../../lib/social-queries';
import { space } from '../../theme/tokens';

type Kind = 'followers' | 'following' | 'requests';
const TITLES: Record<Kind, string> = { followers: 'Followers', following: 'Following', requests: 'Follow requests' };

export default function PeopleList() {
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ pid: string; kind: Kind }>();
  const [kind, setKind] = useState<Kind>(params.kind ?? 'followers');
  const pid = params.pid;
  const myPid = useMyPid();
  const own = pid === myPid.data;
  const list = useQuery({ queryKey: socialKeys.list(pid, kind), queryFn: () => socialApi.list(pid, kind), enabled: !!pid });
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(id);
    try { await fn(); toast.success(ok); await qc.invalidateQueries({ queryKey: ['social'] }); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };

  const tabs: Kind[] = own ? ['followers', 'following', 'requests'] : ['followers', 'following'];

  return (
    <Screen>
      <TopBar title={TITLES[kind]} onBack={() => (router.canGoBack() ? router.back() : router.replace('/friends'))} />
      <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
        {tabs.map((k) => <Chip key={k} label={TITLES[k]} active={k === kind} onPress={() => setKind(k)} />)}
      </Row>
      {list.isPending ? (
        <View style={{ gap: space.sm }}>{[0, 1, 2].map((i) => <Skeleton key={i} height={60} r={16} />)}</View>
      ) : list.isError ? (
        <ErrorState message={(list.error as { code?: string })?.code === 'permission-denied' ? 'This list is private.' : errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : (list.data?.length ?? 0) === 0 ? (
        <EmptyState icon="people-outline" title={kind === 'requests' ? 'No requests' : 'Nobody here yet'}
          body={kind === 'requests' ? 'When someone asks to follow your private profile, approve them here.' : undefined} />
      ) : (
        <Card style={{ padding: space.xs }}>
          {list.data!.map((p) => (
            <PersonRow key={p.pid} p={p} onPress={() => router.push(`/u/${p.handle}`)} right={
              own && kind === 'requests' ? (
                <Row gap={space.xs}>
                  <Button small full={false} label="Accept" loading={busy === p.pid} onPress={() => act(p.pid, () => socialApi.accept(p.pid), `@${p.handle} can now see your profile.`)} />
                  <Button small full={false} kind="ghost" label="Decline" onPress={() => act(p.pid, () => socialApi.removeFollower(p.pid), 'Declined.')} />
                </Row>
              ) : own && kind === 'followers' ? (
                <Button small full={false} kind="secondary" label="Remove" loading={busy === p.pid} onPress={() => act(p.pid, () => socialApi.removeFollower(p.pid), 'Removed.')} />
              ) : undefined
            } />
          ))}
        </Card>
      )}
    </Screen>
  );
}

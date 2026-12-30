import { useQuery } from '@tanstack/react-query';
import { errorCode } from './errors';
import { inboxApi } from './inbox';
import { myPid, socialApi } from './social';

export const socialKeys = {
  me: ['social', 'me'] as const,
  pid: ['social', 'pid'] as const,
  profile: (handle: string) => ['social', 'profile', handle] as const,
  rel: (pid: string) => ['social', 'rel', pid] as const,
  counts: (pid: string) => ['social', 'counts', pid] as const,
  posts: (pid: string) => ['social', 'posts', pid] as const,
  list: (pid: string, kind: string) => ['social', 'list', pid, kind] as const,
  feed: ['social', 'feed'] as const,
  chats: ['social', 'chats'] as const,
  threads: ['social', 'threads'] as const,
  blocked: ['social', 'blocked'] as const,
};

export const useMyPid = () => useQuery({ queryKey: socialKeys.pid, queryFn: myPid, staleTime: Infinity });
export const useMyProfile = () =>
  useQuery({ queryKey: socialKeys.me, queryFn: socialApi.mine, retry: (n, e) => errorCode(e) !== 'social_unavailable' && n < 2 });

/** Chats plus anonymous reply threads, refreshed every 20 s while the app is open. */
export function useConversations(enabled = true) {
  const chats = useQuery({ queryKey: socialKeys.chats, queryFn: socialApi.chats, refetchInterval: 20_000, enabled, retry: 1 });
  const threads = useQuery({
    queryKey: socialKeys.threads,
    queryFn: async () => socialApi.threads((await inboxApi.mine().catch(() => null))?.id ?? null),
    refetchInterval: 20_000, enabled, retry: 1,
  });
  const unread = (chats.data ?? []).filter((c) => c.unread).length + (threads.data ?? []).filter((t) => t.unread).length;
  return { chats, threads, unread };
}

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { track } from './analytics';
import { isOfflineError, queueAnswer } from './outbox';
import type { QuestionCard, QuestionResults, SortKey } from './types';

export const keys = {
  daily: ['daily'] as const,
  question: (id: string) => ['question', id] as const,
  results: (id: string) => ['results', id] as const,
  explore: (sort: SortKey, category: string | null, search: string, afterDark = false) => ['explore', sort, category, search, afterDark] as const,
  categories: ['categories'] as const,
  stats: ['stats'] as const,
  surprising: ['surprising'] as const,
  history: ['history'] as const,
  confessions: ['confessions'] as const,
  polls: ['polls'] as const,
};

export const useDaily = () => useQuery({ queryKey: keys.daily, queryFn: api.dailyQuestion });
export const useQuestion = (id: string) => useQuery({ queryKey: keys.question(id), queryFn: () => api.question(id) });
export const useCategories = () => useQuery({ queryKey: keys.categories, queryFn: api.categories, staleTime: 10 * 60_000 });
export const useStats = () => useQuery({ queryKey: keys.stats, queryFn: api.stats });
export const useSurprising = () => useQuery({ queryKey: keys.surprising, queryFn: () => api.surprisingStats(10), staleTime: 5 * 60_000 });

export function useResults(q: Pick<QuestionCard, 'id' | 'has_answered'> | null | undefined) {
  return useQuery({
    queryKey: keys.results(q?.id ?? ''),
    queryFn: () => api.results(q!.id),
    enabled: !!q?.id && q.has_answered,
  });
}

export function useExplore(sort: SortKey, category: string | null, search: string, pageSize = 20, afterDark = false) {
  type Page = Awaited<ReturnType<typeof api.explore>>;
  return useInfiniteQuery({
    queryKey: keys.explore(sort, category, search, afterDark),
    initialPageParam: null as Page | null,
    queryFn: ({ pageParam }) => api.explore({ sort, category, search: search || null, limit: pageSize, cursor: pageParam?.cursor ?? null, fill: pageParam?.fill, afterDark }),
    getNextPageParam: (last) => (last.cursor ? last : undefined),
    select: (d) => ({ ...d, pages: d.pages.map((p) => p.items) }),
  });
}

export function useHistory(pageSize = 20) {
  type Page = Awaited<ReturnType<typeof api.history>>;
  return useInfiniteQuery({
    queryKey: keys.history,
    initialPageParam: null as Page['cursor'],
    queryFn: ({ pageParam }) => api.history(pageSize, pageParam),
    getNextPageParam: (last) => last.cursor ?? undefined,
    select: (d) => ({ ...d, pages: d.pages.map((p) => p.items) }),
  });
}

/** Submit → results come back in the same round trip; caches are patched so every list updates. */
export function useSubmitAnswer(question: QuestionCard) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (option: string) => {
      try {
        return await api.submitAnswer(question.id, option);
      } catch (e) {
        if (!isOfflineError(e)) throw e;
        await queueAnswer(question.id, option);
        throw new Error('saved_offline');
      }
    },
    onSuccess: (results: QuestionResults) => {
      qc.setQueryData(keys.results(question.id), results);
      const patch = (q: QuestionCard | null | undefined) =>
        q && q.id === question.id ? { ...q, has_answered: true, total: results.total } : q;
      qc.setQueryData(keys.daily, patch);
      qc.setQueryData(keys.question(question.id), patch);
      qc.invalidateQueries({ queryKey: ['explore'] });
      qc.invalidateQueries({ queryKey: keys.history });
      qc.invalidateQueries({ queryKey: keys.stats });
      track('answer_submitted', { category: question.category_slug, type: question.question_type, daily: question.is_daily });
    },
  });
}

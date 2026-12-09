import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { track } from './analytics';
import type { QuestionCard, QuestionResults, SortKey } from './types';

export const keys = {
  daily: ['daily'] as const,
  question: (id: string) => ['question', id] as const,
  results: (id: string) => ['results', id] as const,
  explore: (sort: SortKey, category: string | null, search: string) => ['explore', sort, category, search] as const,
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

export function useExplore(sort: SortKey, category: string | null, search: string, pageSize = 20) {
  return useInfiniteQuery({
    queryKey: keys.explore(sort, category, search),
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.explore({ sort, category, search: search || null, limit: pageSize, offset: pageParam }),
    getNextPageParam: (last, all) => (last.length < pageSize ? undefined : all.length * pageSize),
  });
}

export function useHistory(pageSize = 20) {
  return useInfiniteQuery({
    queryKey: keys.history,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.history(pageSize, pageParam),
    getNextPageParam: (last, all) => (last.length < pageSize ? undefined : all.length * pageSize),
  });
}

/** Submit → results come back in the same round trip; caches are patched so every list updates. */
export function useSubmitAnswer(question: QuestionCard) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (option: string) => api.submitAnswer(question.id, option),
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

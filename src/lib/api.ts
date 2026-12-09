import { supabase } from './supabase';
import type {
  Category, Confession, HistoryItem, MyPoll, Profile, ProfileStats, QuestionCard,
  QuestionResults, QuestionType, ReactionType, SortKey, SurprisingStat, Visibility,
} from './types';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const PROFILE_COLUMNS =
  'id, nickname, avatar_seed, country, language, account_type, age_confirmed_at, onboarding_completed_at, notification_prefs, blocked_category_ids';

export const api = {
  // questions
  dailyQuestion: async () => (await rpc<QuestionCard[]>('get_daily_question'))[0] ?? null,
  question: async (id: string) => (await rpc<QuestionCard[]>('get_question', { p_question: id }))[0] ?? null,
  explore: (p: { sort: SortKey; category?: string | null; search?: string | null; limit?: number; offset?: number }) =>
    rpc<QuestionCard[]>('explore_questions', {
      p_sort: p.sort,
      p_category: p.category ?? null,
      p_search: p.search ?? null,
      p_limit: p.limit ?? 20,
      p_offset: p.offset ?? 0,
    }),
  categories: () => rpc<Category[]>('category_overview'),
  submitAnswer: (questionId: string, option: string) =>
    rpc<QuestionResults>('submit_answer', { p_question: questionId, p_option: option }),
  results: (questionId: string) => rpc<QuestionResults>('get_question_results', { p_question: questionId }),
  surprisingStats: (limit = 10) => rpc<SurprisingStat[]>('surprising_stats', { p_limit: limit }),
  history: (limit = 20, offset = 0) => rpc<HistoryItem[]>('my_history', { p_limit: limit, p_offset: offset }),
  recordShare: (questionId: string, channel: string) => rpc<void>('record_share', { p_question: questionId, p_channel: channel }),

  // polls
  createPoll: (p: {
    title: string; description: string; categoryId: string; type: QuestionType; options: string[];
    expiresHours: number; visibility: Visibility; groupId?: string | null;
  }) =>
    rpc<string>('create_poll', {
      p_title: p.title, p_description: p.description, p_category: p.categoryId, p_type: p.type,
      p_options: p.options, p_expires_hours: p.expiresHours, p_visibility: p.visibility, p_group: p.groupId ?? null,
    }),
  myPolls: () => rpc<MyPoll[]>('my_polls'),

  // confessions
  confessions: (before?: string | null) => rpc<Confession[]>('confession_feed', { p_limit: 20, p_before: before ?? null }),
  submitConfession: (content: string, categoryId: string | null) =>
    rpc<{ id: string; status: 'approved' | 'pending' }>('submit_confession', { p_content: content, p_category: categoryId }),
  react: (confessionId: string, reaction: ReactionType | null) =>
    rpc<{ counts: Record<ReactionType, number>; mine: ReactionType | null }>('react_to_confession', { p_confession: confessionId, p_reaction: reaction }),
  report: (type: 'question' | 'confession' | 'group', id: string, reason: string, details?: string) =>
    rpc<void>('report_content', { p_type: type, p_id: id, p_reason: reason, p_details: details ?? null }),

  // profile
  profile: async (): Promise<Profile | null> => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { data, error } = await supabase.from('users').select(PROFILE_COLUMNS).eq('id', auth.user.id).maybeSingle();
    if (error) throw new Error(error.message);
    return data as Profile | null;
  },
  updateProfile: async (patch: Partial<Pick<Profile, 'nickname' | 'country' | 'language' | 'notification_prefs' | 'blocked_category_ids'>>) => {
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('users').update(patch).eq('id', auth.user!.id);
    if (error) throw new Error(error.message);
  },
  completeOnboarding: (p: { ageConfirmed: boolean; country: string; language: string; nickname: string | null }) =>
    rpc<Profile>('complete_onboarding', {
      p_age_confirmed: p.ageConfirmed, p_country: p.country, p_language: p.language, p_nickname: p.nickname,
    }),
  stats: () => rpc<ProfileStats>('my_profile_stats'),
  exportData: () => rpc<Record<string, unknown>>('export_my_data'),
  deleteAccount: async () => {
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) throw new Error(error.message);
    await supabase.auth.signOut();
  },
};

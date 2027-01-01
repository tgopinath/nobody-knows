export type QuestionType = 'yes_no' | 'multiple_choice' | 'rating' | 'agree_disagree' | 'frequency' | 'custom';
/** 'after_dark' = the After dark feed: listed only for people who turned After dark on. */
export type Visibility = 'public' | 'group' | 'invite_only' | 'after_dark';
export type AnswerOption = { id: string; label: string };

export type QuestionCard = {
  id: string;
  number: number;
  title: string;
  description: string | null;
  category_id: string;
  category_slug: string;
  category_name: string;
  category_icon: string;
  question_type: QuestionType;
  answer_options: AnswerOption[];
  is_daily: boolean;
  daily_date: string | null;
  is_premium: boolean;
  visibility: Visibility;
  /** After-dark poll: seen only by people who turned After dark on */
  after_dark: boolean;
  total: number;
  has_answered: boolean;
  published_at: string | null;
  expires_at: string | null;
  score: number;
};

export type ResultOption = AnswerOption & { votes?: number; pct?: number };

export type QuestionResults = {
  question_id: string;
  total: number;
  threshold: number;
  suppressed: boolean;
  my_option: string | null;
  can_edit: boolean;
  insight_template: string | null;
  options: ResultOption[];
};

export type Category = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string;
  question_count: number;
};

export type HistoryItem = {
  question_id: string;
  title: string;
  category_name: string;
  category_icon: string;
  my_option: string;
  my_option_label: string | null;
  my_option_pct: number | null;
  total: number;
  suppressed: boolean;
  answered_at: string;
};

export type SurprisingStat = { question_id: string; title: string; option_label: string; pct: number; total: number };

export type Badge = { slug: string; name: string; description: string; icon: string; earned_at: string };

export type ProfileStats = {
  answered: number;
  current_streak: number;
  longest_streak: number;
  answered_today: boolean;
  polls_created: number;
  confessions: number;
  is_premium: boolean;
  badges: Badge[];
};

export type Profile = {
  id: string;
  nickname: string | null;
  avatar_seed: string;
  country: string | null;
  language: string;
  account_type: 'guest' | 'email' | 'google';
  age_confirmed_at: string | null;
  onboarding_completed_at: string | null;
  notification_prefs: { daily: boolean; trending: boolean; challenge: boolean; poll: boolean; max_per_day: number };
  blocked_category_ids: string[];
  /** opted in to After dark */
  after_dark: boolean;
  after_dark_at: string | null;
};

export type ReactionType = 'relate' | 'surprised' | 'deep' | 'unexpected';
export type Confession = {
  id: string;
  category_id?: string | null;
  content: string;
  category_name: string | null;
  reaction_counts: Record<ReactionType, number>;
  my_reaction: ReactionType | null;
  created_at: string;
};

export type MyPoll = { id: string; title: string; status: string; visibility: Visibility; after_dark: boolean; total: number; created_at: string; expires_at: string | null };

export type SortKey = 'trending' | 'newest' | 'most_answered' | 'most_surprising';

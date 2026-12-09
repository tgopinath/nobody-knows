-- Nobody Knows — core schema
-- Privacy model: individual answers live in `answers` and are never readable
-- by anyone but their owner. Everyone else only ever sees `answer_tallies`
-- through security-definer functions that enforce minimum-count thresholds.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type account_type as enum ('guest', 'email', 'google');
create type question_type as enum ('yes_no', 'multiple_choice', 'rating', 'agree_disagree', 'frequency', 'custom');
create type question_status as enum ('draft', 'pending_review', 'scheduled', 'published', 'rejected', 'removed', 'expired');
create type question_visibility as enum ('public', 'group', 'invite_only');
create type moderation_status as enum ('pending', 'approved', 'under_review', 'rejected', 'removed');
create type reaction_type as enum ('relate', 'surprised', 'deep', 'unexpected');
create type group_privacy as enum ('private', 'invite_only');
create type group_role as enum ('owner', 'member');
create type report_content_type as enum ('question', 'confession', 'group');
create type report_status as enum ('open', 'actioned', 'dismissed');
create type subscription_status as enum ('active', 'grace', 'cancelled', 'expired');
create type admin_role as enum ('super_admin', 'content_manager', 'moderator', 'analyst');

-- ---------------------------------------------------------------------------
-- Users (1:1 with auth.users). No real names, no email copy, no IP/device ids.
-- ---------------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text check (nickname is null or char_length(nickname) between 2 and 24),
  avatar_url text,
  avatar_seed text not null default encode(gen_random_bytes(6), 'hex'),
  country text check (country is null or char_length(country) = 2),
  language text not null default 'en',
  account_type account_type not null default 'guest',
  age_confirmed_at timestamptz,
  onboarding_completed_at timestamptz,
  notification_prefs jsonb not null default '{"daily": true, "trending": false, "challenge": true, "poll": true, "max_per_day": 2}',
  blocked_category_ids uuid[] not null default '{}',
  is_suspended boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.admin_roles (
  user_id uuid not null references public.users (id) on delete cascade,
  role admin_role not null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- Remotely configurable values (pricing, limits, thresholds).
create table public.app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  icon text not null,
  sort_order int not null default 0,
  status text not null default 'active' check (status in ('active', 'hidden')),
  created_at timestamptz not null default now()
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  number serial unique,
  title text not null check (char_length(title) between 8 and 200),
  description text check (description is null or char_length(description) <= 500),
  category_id uuid not null references public.categories (id),
  question_type question_type not null,
  -- [{ "id": "yes", "label": "Yes, definitely" }, ...]
  answer_options jsonb not null check (jsonb_typeof(answer_options) = 'array' and jsonb_array_length(answer_options) between 2 and 6),
  status question_status not null default 'draft',
  visibility question_visibility not null default 'public',
  created_by uuid references public.users (id) on delete set null,
  is_official boolean not null default false,
  is_premium boolean not null default false,
  is_daily boolean not null default false,
  daily_date date unique,
  allow_answer_edit boolean not null default false,
  minimum_result_count int not null default 20 check (minimum_result_count >= 5),
  insight_template text, -- e.g. '{pct}% admitted it. You''re definitely not alone.'
  share_count int not null default 0,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  expires_at timestamptz,
  check (not is_daily or daily_date is not null)
);
create index questions_feed_idx on public.questions (status, visibility, published_at desc);
create index questions_category_idx on public.questions (category_id, status);
create index questions_created_by_idx on public.questions (created_by, created_at desc);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  -- set null on account deletion: the anonymous vote stays in the aggregate,
  -- nothing links it to a person anymore.
  user_id uuid references public.users (id) on delete set null,
  selected_option text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  -- CRITICAL: one answer per user per question (NULLs from deleted users don't collide)
  constraint answers_one_per_user unique (question_id, user_id)
);
create index answers_user_idx on public.answers (user_id, created_at desc);
create index answers_recent_idx on public.answers (question_id, created_at desc);

-- Aggregates, maintained by trigger. Never written by clients.
create table public.answer_tallies (
  question_id uuid not null references public.questions (id) on delete cascade,
  option_id text not null,
  votes int not null default 0 check (votes >= 0),
  primary key (question_id, option_id)
);

create table public.question_counters (
  question_id uuid primary key references public.questions (id) on delete cascade,
  total int not null default 0 check (total >= 0)
);

create table public.share_events (
  id bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  channel text not null default 'native',
  created_at timestamptz not null default now()
);
create index share_events_q_idx on public.share_events (question_id, created_at desc);

-- Confessions: the author lives in a separate table nobody can read.
create table public.confessions (
  id uuid primary key default gen_random_uuid(),
  content text not null check (char_length(content) between 10 and 500),
  category_id uuid references public.categories (id),
  moderation_status moderation_status not null default 'pending',
  moderation_flags text[] not null default '{}',
  reaction_counts jsonb not null default '{"relate":0,"surprised":0,"deep":0,"unexpected":0}',
  report_count int not null default 0,
  created_at timestamptz not null default now()
);
create index confessions_feed_idx on public.confessions (moderation_status, created_at desc);

create table public.confession_authors (
  confession_id uuid primary key references public.confessions (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null
);
create index confession_authors_user_idx on public.confession_authors (user_id);

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  confession_id uuid not null references public.confessions (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  reaction_type reaction_type not null,
  created_at timestamptz not null default now(),
  unique (confession_id, user_id)
);

-- Groups
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 40),
  image_url text,
  owner_id uuid references public.users (id) on delete set null,
  invite_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  privacy group_privacy not null default 'private',
  minimum_result_count int not null default 5 check (minimum_result_count >= 5),
  created_at timestamptz not null default now()
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role group_role not null default 'member',
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.group_questions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  question_id uuid not null references public.questions (id) on delete cascade,
  unique (group_id, question_id),
  unique (question_id) -- a group question belongs to exactly one group
);

-- Engagement
create table public.user_streaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete cascade,
  current_streak int not null default 0,
  longest_streak int not null default 0,
  total_answered int not null default 0,
  last_activity_date date
);

create table public.badges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null,
  icon text not null,
  is_premium boolean not null default false
);

create table public.user_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  badge_id uuid not null references public.badges (id) on delete cascade,
  earned_at timestamptz not null default now(),
  unique (user_id, badge_id)
);

-- Safety
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.users (id) on delete set null,
  content_type report_content_type not null,
  content_id uuid not null,
  reason text not null check (reason in ('personal_info', 'harassment', 'threat', 'hate', 'sexual', 'accusation', 'spam', 'other')),
  details text check (details is null or char_length(details) <= 300),
  status report_status not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (reporter_id, content_type, content_id)
);
create index reports_open_idx on public.reports (status, created_at);

create table public.moderation_logs (
  id bigint generated always as identity primary key,
  admin_id uuid references public.users (id) on delete set null,
  action text not null,
  content_type text not null,
  content_id uuid not null,
  note text,
  created_at timestamptz not null default now()
);

-- Billing (written only by the verify-purchase Edge Function with service role)
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  status subscription_status not null,
  purchase_token_hash text unique,
  expiry_date timestamptz not null,
  created_at timestamptz not null default now()
);
create index subscriptions_user_idx on public.subscriptions (user_id, expiry_date desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  title text not null,
  message text not null,
  notification_type text not null check (notification_type in ('daily', 'trending', 'challenge', 'poll', 'system')),
  question_id uuid references public.questions (id) on delete cascade,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.push_tokens (
  user_id uuid not null references public.users (id) on delete cascade,
  token text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, token)
);

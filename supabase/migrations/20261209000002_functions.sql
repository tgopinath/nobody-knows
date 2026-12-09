-- Nobody Knows — server-side logic.
-- Every write that matters (votes, polls, confessions, reactions, reports,
-- groups) goes through a SECURITY DEFINER function so the rules below can't be
-- bypassed from the client. All functions pin search_path.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.cfg(p_key text, p_default jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_config where key = p_key), p_default);
$$;

create or replace function public.cfg_int(p_key text, p_default int)
returns int language sql stable security definer set search_path = public as $$
  select (public.cfg(p_key, to_jsonb(p_default)))::text::int;
$$;

create or replace function public.local_today()
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone (public.cfg('daily_timezone', '"Asia/Kolkata"') #>> '{}'))::date;
$$;

create or replace function public.is_admin(p_roles admin_role[] default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admin_roles
    where user_id = auth.uid()
      and (p_roles is null or role = any (p_roles) or role = 'super_admin')
  );
$$;

create or replace function public.is_premium(p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where user_id = p_user and status in ('active', 'grace') and expiry_date > now()
  );
$$;

create or replace function public.is_group_member(p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = p_group and user_id = auth.uid());
$$;

create or replace function public.question_group(p_question uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select group_id from group_questions where question_id = p_question;
$$;

-- Can the current user see this question at all?
create or replace function public.can_view_question(p_question uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from questions q
    where q.id = p_question
      and (
        (q.status in ('published', 'expired') and q.visibility in ('public', 'invite_only'))
        or (q.status in ('published', 'expired') and q.visibility = 'group'
            and public.is_group_member(public.question_group(q.id)))
        or q.created_by = auth.uid()
        or public.is_admin(array['content_manager', 'moderator', 'analyst']::admin_role[])
      )
  );
$$;

-- Effective privacy threshold for a question (never below the global floor).
create or replace function public.result_threshold(p_question uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(
    q.minimum_result_count,
    coalesce((select g.minimum_result_count from group_questions gq join groups g on g.id = gq.group_id where gq.question_id = q.id), 0),
    public.cfg_int('global_minimum_result_count', 5)
  )
  from questions q where q.id = p_question;
$$;

create or replace function public.assert_active_user()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_user users;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into v_user from users where id = v_uid;
  if not found then raise exception 'profile_missing' using errcode = 'P0001'; end if;
  if v_user.is_suspended then raise exception 'account_suspended' using errcode = 'P0001'; end if;
  if v_user.age_confirmed_at is null then raise exception 'age_not_confirmed' using errcode = 'P0001'; end if;
  return v_uid;
end $$;

-- ---------------------------------------------------------------------------
-- New auth user → profile row + streak row
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into users (id, account_type)
  values (
    new.id,
    case
      when coalesce((to_jsonb(new) ->> 'is_anonymous')::boolean, false) then 'guest'
      when new.raw_app_meta_data ->> 'provider' = 'google' then 'google'
      when new.raw_app_meta_data ->> 'provider' = 'email' then 'email'
      else 'guest'
    end::account_type
  )
  on conflict (id) do nothing;
  insert into user_streaks (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Guest → email/google upgrade keeps the same id; refresh account_type.
create or replace function public.handle_user_updated()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce((to_jsonb(new) ->> 'is_anonymous')::boolean, false) = false
     and coalesce((to_jsonb(old) ->> 'is_anonymous')::boolean, false) = true then
    update users set account_type =
      case when new.raw_app_meta_data ->> 'provider' = 'google' then 'google' else 'email' end::account_type
    where id = new.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_updated after update on auth.users
  for each row execute function public.handle_user_updated();

-- ---------------------------------------------------------------------------
-- Tallies: the only aggregate source. Maintained here, never by clients.
-- ---------------------------------------------------------------------------
create or replace function public.maintain_tallies()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into answer_tallies (question_id, option_id, votes) values (new.question_id, new.selected_option, 1)
      on conflict (question_id, option_id) do update set votes = answer_tallies.votes + 1;
    insert into question_counters (question_id, total) values (new.question_id, 1)
      on conflict (question_id) do update set total = question_counters.total + 1;
  elsif tg_op = 'UPDATE' and new.selected_option is distinct from old.selected_option then
    update answer_tallies set votes = votes - 1 where question_id = old.question_id and option_id = old.selected_option;
    insert into answer_tallies (question_id, option_id, votes) values (new.question_id, new.selected_option, 1)
      on conflict (question_id, option_id) do update set votes = answer_tallies.votes + 1;
  elsif tg_op = 'DELETE' then
    update answer_tallies set votes = votes - 1 where question_id = old.question_id and option_id = old.selected_option;
    update question_counters set total = total - 1 where question_id = old.question_id;
  end if;
  return null;
end $$;

create trigger answers_tally after insert or update or delete on public.answers
  for each row execute function public.maintain_tallies();

-- ---------------------------------------------------------------------------
-- Results — aggregated, threshold-protected, only after you've answered.
-- ---------------------------------------------------------------------------
create or replace function public.get_question_results(p_question uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_q questions;
  v_mine text;
  v_total int;
  v_threshold int;
  v_options jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not public.can_view_question(p_question) then raise exception 'question_not_found' using errcode = 'P0002'; end if;
  select * into v_q from questions where id = p_question;

  select selected_option into v_mine from answers where question_id = p_question and user_id = v_uid;
  if v_mine is null and not public.is_admin(array['analyst', 'content_manager']::admin_role[]) then
    raise exception 'answer_required' using errcode = 'P0001';
  end if;

  select coalesce(total, 0) into v_total from question_counters where question_id = p_question;
  v_total := coalesce(v_total, 0);
  v_threshold := public.result_threshold(p_question);

  if v_total < v_threshold then
    select jsonb_agg(jsonb_build_object('id', o ->> 'id', 'label', o ->> 'label') order by ord)
      into v_options
      from jsonb_array_elements(v_q.answer_options) with ordinality as t(o, ord);
  else
    select jsonb_agg(jsonb_build_object(
             'id', o ->> 'id',
             'label', o ->> 'label',
             'votes', coalesce(t.votes, 0),
             'pct', round(coalesce(t.votes, 0) * 100.0 / v_total, 1)
           ) order by ord)
      into v_options
      from jsonb_array_elements(v_q.answer_options) with ordinality as e(o, ord)
      left join answer_tallies t on t.question_id = p_question and t.option_id = e.o ->> 'id';
  end if;

  return jsonb_build_object(
    'question_id', p_question,
    'total', v_total,
    'threshold', v_threshold,
    'suppressed', v_total < v_threshold,
    'my_option', v_mine,
    'can_edit', v_q.allow_answer_edit and (v_q.expires_at is null or v_q.expires_at > now()),
    'insight_template', v_q.insight_template,
    'options', v_options
  );
end $$;

-- ---------------------------------------------------------------------------
-- Voting — the critical path.
-- ---------------------------------------------------------------------------
create or replace function public.award_badge(p_user uuid, p_slug text)
returns void language sql security definer set search_path = public as $$
  insert into user_badges (user_id, badge_id)
  select p_user, id from badges where slug = p_slug
  on conflict (user_id, badge_id) do nothing;
$$;

create or replace function public.bump_streak(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_s user_streaks; v_today date := public.local_today(); v_cur int;
begin
  select * into v_s from user_streaks where user_id = p_user for update;
  if not found then
    insert into user_streaks (user_id) values (p_user) returning * into v_s;
  end if;
  -- Gentle streaks: one missed day is forgiven (no punitive loss for a single slip).
  v_cur := case
    when v_s.last_activity_date is null then 1
    when v_s.last_activity_date = v_today then v_s.current_streak
    when v_today - v_s.last_activity_date <= 2 then v_s.current_streak + 1
    else 1
  end;
  update user_streaks set
    current_streak = v_cur,
    longest_streak = greatest(longest_streak, v_cur),
    total_answered = total_answered + 1,
    last_activity_date = v_today
  where user_id = p_user
  returning * into v_s;

  perform public.award_badge(p_user, 'first_answer');
  if v_s.current_streak >= 3 then perform public.award_badge(p_user, 'streak_3'); end if;
  if v_s.current_streak >= 7 then perform public.award_badge(p_user, 'streak_7'); end if;
  if v_s.current_streak >= 30 then perform public.award_badge(p_user, 'streak_30'); end if;
  if v_s.total_answered >= 10 then perform public.award_badge(p_user, 'answers_10'); end if;
  if v_s.total_answered >= 100 then perform public.award_badge(p_user, 'answers_100'); end if;
end $$;

create or replace function public.submit_answer(p_question uuid, p_option text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := public.assert_active_user();
  v_q questions;
  v_existing answers;
  v_recent int;
begin
  if not public.can_view_question(p_question) then raise exception 'question_not_found' using errcode = 'P0002'; end if;
  select * into v_q from questions where id = p_question for share;
  if v_q.status <> 'published' then raise exception 'question_closed' using errcode = 'P0001'; end if;
  if v_q.expires_at is not null and v_q.expires_at <= now() then raise exception 'question_expired' using errcode = 'P0001'; end if;
  if v_q.is_premium and not public.is_premium(v_uid) then raise exception 'premium_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from jsonb_array_elements(v_q.answer_options) o where o ->> 'id' = p_option) then
    raise exception 'invalid_option' using errcode = '22023';
  end if;

  -- Rate limit: bots answering hundreds of questions a minute.
  select count(*) into v_recent from answers where user_id = v_uid and created_at > now() - interval '1 minute';
  if v_recent >= public.cfg_int('answers_per_minute_limit', 30) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  select * into v_existing from answers where question_id = p_question and user_id = v_uid for update;
  if found then
    if v_existing.selected_option = p_option then
      return public.get_question_results(p_question);
    end if;
    if not v_q.allow_answer_edit then raise exception 'already_answered' using errcode = '23505'; end if;
    update answers set selected_option = p_option, updated_at = now() where id = v_existing.id;
  else
    -- The unique constraint is the final guard against races.
    insert into answers (question_id, user_id, selected_option) values (p_question, v_uid, p_option);
    perform public.bump_streak(v_uid);
  end if;

  return public.get_question_results(p_question);
end $$;

-- ---------------------------------------------------------------------------
-- Feeds
-- ---------------------------------------------------------------------------
create type public.question_card as (
  id uuid, number int, title text, description text,
  category_id uuid, category_slug text, category_name text, category_icon text,
  question_type question_type, answer_options jsonb,
  is_daily boolean, daily_date date, is_premium boolean, visibility question_visibility,
  total int, has_answered boolean, published_at timestamptz, expires_at timestamptz, score numeric
);

create or replace function public.explore_questions(
  p_sort text default 'trending',
  p_category uuid default null,
  p_search text default null,
  p_limit int default 20,
  p_offset int default 0
) returns setof public.question_card
language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_blocked uuid[];
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select blocked_category_ids into v_blocked from users where id = v_uid;
  p_limit := least(greatest(p_limit, 1), 50);

  return query
  with base as (
    select q.*, c.slug as c_slug, c.name as c_name, c.icon as c_icon,
           coalesce(qc.total, 0) as total
    from questions q
    join categories c on c.id = q.category_id and c.status = 'active'
    left join question_counters qc on qc.question_id = q.id
    where q.status = 'published'
      and q.visibility = 'public'
      and (q.expires_at is null or q.expires_at > now())
      and (q.daily_date is null or q.daily_date <= public.local_today())
      and (p_category is null or q.category_id = p_category)
      and not (q.category_id = any (coalesce(v_blocked, '{}')))
      and (p_search is null or p_search = '' or q.title ilike '%' || replace(replace(p_search, '%', ''), '_', '') || '%')
  ),
  scored as (
    select b.*,
      case p_sort
        when 'newest' then extract(epoch from coalesce(b.published_at, b.created_at))::numeric
        when 'most_answered' then b.total::numeric
        when 'most_surprising' then
          -- strongest real majority among questions that have cleared their privacy threshold
          case when b.total >= public.result_threshold(b.id)
            then (select max(t.votes) * 100.0 / b.total from answer_tallies t where t.question_id = b.id)
            else -1 end
        else -- trending: recent votes, growth vs previous day, shares
          (select count(*) from answers a where a.question_id = b.id and a.created_at > now() - interval '24 hours')::numeric
          + 3 * (select count(*) from share_events s where s.question_id = b.id and s.created_at > now() - interval '24 hours')
          + 2 * greatest(0,
              (select count(*) from answers a where a.question_id = b.id and a.created_at > now() - interval '24 hours')
              - (select count(*) from answers a where a.question_id = b.id and a.created_at between now() - interval '48 hours' and now() - interval '24 hours'))
          + ln(1 + b.total)::numeric
      end::numeric as score
    from base b
  )
  select s.id, s.number, s.title, s.description, s.category_id, s.c_slug, s.c_name, s.c_icon,
         s.question_type, s.answer_options, s.is_daily, s.daily_date, s.is_premium, s.visibility,
         s.total,
         exists (select 1 from answers a where a.question_id = s.id and a.user_id = v_uid),
         s.published_at, s.expires_at, s.score
  from scored s
  where p_sort <> 'most_surprising' or s.score >= 0
  order by s.score desc nulls last, s.published_at desc
  limit p_limit offset greatest(p_offset, 0);
end $$;

create or replace function public.get_question(p_question uuid)
returns setof public.question_card
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_question(p_question) then return; end if;
  return query
  select q.id, q.number, q.title, q.description, q.category_id, c.slug, c.name, c.icon,
         q.question_type, q.answer_options, q.is_daily, q.daily_date, q.is_premium, q.visibility,
         coalesce(qc.total, 0),
         exists (select 1 from answers a where a.question_id = q.id and a.user_id = auth.uid()),
         q.published_at, q.expires_at, 0::numeric
  from questions q
  join categories c on c.id = q.category_id
  left join question_counters qc on qc.question_id = q.id
  where q.id = p_question;
end $$;

create or replace function public.get_daily_question()
returns setof public.question_card
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from questions
  where is_daily and status = 'published' and daily_date <= public.local_today()
  order by daily_date desc limit 1;
  if v_id is null then return; end if;
  return query select * from public.get_question(v_id);
end $$;

-- Real, threshold-cleared numbers only.
create or replace function public.surprising_stats(p_limit int default 10)
returns table (question_id uuid, title text, option_label text, pct numeric, total int)
language sql stable security definer set search_path = public as $$
  select q.id, q.title, o ->> 'label', round(t.votes * 100.0 / qc.total), qc.total
  from questions q
  join question_counters qc on qc.question_id = q.id
  join lateral (
    select option_id, votes from answer_tallies where question_id = q.id order by votes desc limit 1
  ) t on true
  join lateral jsonb_array_elements(q.answer_options) o on o ->> 'id' = t.option_id
  where q.status = 'published' and q.visibility = 'public'
    and qc.total >= public.result_threshold(q.id)
    and t.votes * 100.0 / qc.total >= 60
  order by t.votes * 1.0 / qc.total desc, qc.total desc
  limit least(greatest(p_limit, 1), 30);
$$;

create or replace function public.my_history(p_limit int default 20, p_offset int default 0)
returns table (
  question_id uuid, title text, category_name text, category_icon text,
  my_option text, my_option_label text, my_option_pct numeric, total int, suppressed boolean, answered_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select q.id, q.title, c.name, c.icon,
         a.selected_option,
         (select o ->> 'label' from jsonb_array_elements(q.answer_options) o where o ->> 'id' = a.selected_option),
         case when coalesce(qc.total, 0) >= public.result_threshold(q.id)
           then round(coalesce(t.votes, 0) * 100.0 / qc.total) end,
         coalesce(qc.total, 0),
         coalesce(qc.total, 0) < public.result_threshold(q.id),
         a.created_at
  from answers a
  join questions q on q.id = a.question_id
  join categories c on c.id = q.category_id
  left join question_counters qc on qc.question_id = q.id
  left join answer_tallies t on t.question_id = q.id and t.option_id = a.selected_option
  where a.user_id = auth.uid()
  order by a.created_at desc
  limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0);
$$;

create or replace function public.category_overview()
returns table (id uuid, slug text, name text, description text, icon text, question_count int)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, c.description, c.icon,
         (select count(*)::int from questions q where q.category_id = c.id and q.status = 'published' and q.visibility = 'public')
  from categories c where c.status = 'active' order by c.sort_order, c.name;
$$;

create or replace function public.record_share(p_question uuid, p_channel text default 'native')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.can_view_question(p_question) then return; end if;
  insert into share_events (question_id, channel) values (p_question, left(coalesce(p_channel, 'native'), 20));
  update questions set share_count = share_count + 1 where id = p_question;
end $$;

-- ---------------------------------------------------------------------------
-- Onboarding / profile / privacy
-- ---------------------------------------------------------------------------
create or replace function public.complete_onboarding(p_age_confirmed boolean, p_country text, p_language text, p_nickname text default null)
returns users language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_row users;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not p_age_confirmed then raise exception 'age_requirement_not_met' using errcode = 'P0001'; end if;
  if p_nickname is not null and p_nickname !~ '^[A-Za-z0-9 _.-]{2,24}$' then
    raise exception 'invalid_nickname' using errcode = '22023';
  end if;
  update users set
    age_confirmed_at = coalesce(age_confirmed_at, now()),
    onboarding_completed_at = now(),
    country = upper(nullif(p_country, '')),
    language = coalesce(nullif(p_language, ''), 'en'),
    nickname = nullif(trim(p_nickname), '')
  where id = v_uid returning * into v_row;
  return v_row;
end $$;

create or replace function public.my_profile_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'answered', coalesce(s.total_answered, 0),
    'current_streak', case when s.last_activity_date >= public.local_today() - 2 then s.current_streak else 0 end,
    'longest_streak', coalesce(s.longest_streak, 0),
    'answered_today', s.last_activity_date = public.local_today(),
    'polls_created', (select count(*) from questions where created_by = auth.uid()),
    'confessions', (select count(*) from confession_authors where user_id = auth.uid()),
    'is_premium', public.is_premium(auth.uid()),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object('slug', b.slug, 'name', b.name, 'description', b.description, 'icon', b.icon, 'earned_at', ub.earned_at) order by ub.earned_at)
      from user_badges ub join badges b on b.id = ub.badge_id where ub.user_id = auth.uid()
    ), '[]')
  )
  from (select auth.uid() as uid) me
  left join user_streaks s on s.user_id = me.uid;
$$;

create or replace function public.export_my_data()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(u) - 'avatar_seed' from users u where id = auth.uid()),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('question', q.title, 'answer', a.selected_option, 'answered_at', a.created_at))
                         from answers a join questions q on q.id = a.question_id where a.user_id = auth.uid()), '[]'),
    'polls', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'status', status, 'created_at', created_at))
                       from questions where created_by = auth.uid()), '[]'),
    'confessions', coalesce((select jsonb_agg(jsonb_build_object('content', c.content, 'status', c.moderation_status, 'created_at', c.created_at))
                             from confession_authors ca join confessions c on c.id = ca.confession_id where ca.user_id = auth.uid()), '[]'),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'role', gm.role, 'joined_at', gm.joined_at))
                        from group_members gm join groups g on g.id = gm.group_id where gm.user_id = auth.uid()), '[]'),
    'streak', (select to_jsonb(s) - 'id' - 'user_id' from user_streaks s where user_id = auth.uid()),
    'badges', coalesce((select jsonb_agg(b.name) from user_badges ub join badges b on b.id = ub.badge_id where ub.user_id = auth.uid()), '[]')
  );
$$;

-- ---------------------------------------------------------------------------
-- User-created polls
-- ---------------------------------------------------------------------------
create or replace function public.create_poll(
  p_title text, p_description text, p_category uuid, p_type question_type,
  p_options jsonb, p_expires_hours int, p_visibility question_visibility, p_group uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public.assert_active_user();
  v_today_count int;
  v_limit int;
  v_id uuid;
  v_opts jsonb;
  v_status question_status;
begin
  p_title := trim(p_title);
  if char_length(p_title) < 8 or char_length(p_title) > 200 then raise exception 'invalid_title' using errcode = '22023'; end if;
  if p_title ~* '(https?://|www\.|@[a-z0-9_]{3,}|\d[\d\s-]{8,}\d)' then raise exception 'contains_personal_info' using errcode = '22023'; end if;
  if jsonb_typeof(p_options) <> 'array' or jsonb_array_length(p_options) not between 2 and 6 then
    raise exception 'invalid_options' using errcode = '22023';
  end if;
  if p_visibility = 'group' and (p_group is null or not public.is_group_member(p_group)) then
    raise exception 'not_group_member' using errcode = '42501';
  end if;
  if p_visibility = 'group' and not public.is_premium(v_uid) and public.cfg('groups_require_premium', 'false') = 'true' then
    raise exception 'premium_required' using errcode = 'P0001';
  end if;

  -- normalise options to [{id,label}] with stable ids
  select jsonb_agg(jsonb_build_object('id', 'o' || ord, 'label', left(trim(o #>> '{}'), 60)) order by ord) into v_opts
  from jsonb_array_elements(p_options) with ordinality as t(o, ord)
  where trim(o #>> '{}') <> '';
  if v_opts is null or jsonb_array_length(v_opts) < 2 then raise exception 'invalid_options' using errcode = '22023'; end if;
  if (select count(distinct lower(o ->> 'label')) from jsonb_array_elements(v_opts) o) <> jsonb_array_length(v_opts) then
    raise exception 'duplicate_options' using errcode = '22023';
  end if;

  if p_visibility = 'public' then
    select count(*) into v_today_count from questions
    where created_by = v_uid and visibility = 'public' and created_at > now() - interval '24 hours';
    v_limit := case when public.is_premium(v_uid) then public.cfg_int('premium_public_polls_per_day', 10)
                    else public.cfg_int('free_public_polls_per_day', 2) end;
    if v_today_count >= v_limit then raise exception 'poll_limit_reached' using errcode = 'P0001'; end if;
  end if;

  -- public polls are reviewed by a moderator before anyone sees them
  v_status := case when p_visibility = 'public' then 'pending_review' else 'published' end;

  insert into questions (title, description, category_id, question_type, answer_options, status, visibility,
                         created_by, minimum_result_count, published_at, expires_at)
  values (p_title, nullif(trim(p_description), ''), p_category, p_type, v_opts, v_status, p_visibility,
          v_uid,
          case when p_visibility = 'group' then 5 else 20 end,
          case when v_status = 'published' then now() end,
          now() + make_interval(hours => least(greatest(coalesce(p_expires_hours, 168), 1), 24 * 30)))
  returning id into v_id;

  if p_visibility = 'group' then insert into group_questions (group_id, question_id) values (p_group, v_id); end if;
  perform public.award_badge(v_uid, 'first_poll');
  return v_id;
end $$;

create or replace function public.my_polls()
returns table (id uuid, title text, status question_status, visibility question_visibility, total int, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select q.id, q.title, q.status, q.visibility, coalesce(qc.total, 0), q.created_at, q.expires_at
  from questions q left join question_counters qc on qc.question_id = q.id
  where q.created_by = auth.uid() order by q.created_at desc limit 100;
$$;

-- ---------------------------------------------------------------------------
-- Confessions
-- ---------------------------------------------------------------------------
create or replace function public.submit_confession(p_content text, p_category uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public.assert_active_user();
  v_flags text[] := '{}';
  v_status moderation_status := 'approved';
  v_id uuid;
begin
  p_content := trim(p_content);
  if char_length(p_content) < 10 or char_length(p_content) > 500 then raise exception 'invalid_length' using errcode = '22023'; end if;
  if (select count(*) from confession_authors ca join confessions c on c.id = ca.confession_id
      where ca.user_id = v_uid and c.created_at > now() - interval '24 hours') >= public.cfg_int('confessions_per_day', 5) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  -- Automated first pass. Personal info is rejected outright; risky language goes to humans.
  if p_content ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then v_flags := array_append(v_flags, 'email'); end if;
  if p_content ~ '\+?\d[\d\s().-]{8,}\d' then v_flags := array_append(v_flags, 'phone'); end if;
  if p_content ~* '(https?://|www\.)' then v_flags := array_append(v_flags, 'link'); end if;
  if p_content ~* '(^|\s)@[a-z0-9_.]{3,}' then v_flags := array_append(v_flags, 'handle'); end if;
  if array_length(v_flags, 1) > 0 then raise exception 'contains_personal_info' using errcode = '22023'; end if;

  if p_content ~* '\m(kill|murder|shoot|stab|bomb|rape|suicide|die|hate (all|every)|slut|whore)\M' then
    v_flags := array_append(v_flags, 'risky_language'); v_status := 'pending';
  end if;
  -- Accusations naming someone ("my boss Ravi", "Priya from accounts") → human review
  if p_content ~ '\m(my|our) (boss|manager|teacher|friend|ex|neighbou?r|colleague) [A-Z][a-z]{2,}' then
    v_flags := array_append(v_flags, 'possible_identification'); v_status := 'pending';
  end if;

  insert into confessions (content, category_id, moderation_status, moderation_flags)
  values (p_content, p_category, v_status, v_flags) returning id into v_id;
  insert into confession_authors (confession_id, user_id) values (v_id, v_uid);
  perform public.award_badge(v_uid, 'first_confession');
  return jsonb_build_object('id', v_id, 'status', v_status);
end $$;

create or replace function public.react_to_confession(p_confession uuid, p_reaction reaction_type)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.assert_active_user(); v_old reaction_type; v_counts jsonb;
begin
  if not exists (select 1 from confessions where id = p_confession and moderation_status = 'approved') then
    raise exception 'confession_not_found' using errcode = 'P0002';
  end if;
  select reaction_type into v_old from reactions where confession_id = p_confession and user_id = v_uid;
  if v_old is not null then
    delete from reactions where confession_id = p_confession and user_id = v_uid;
    update confessions set reaction_counts = jsonb_set(reaction_counts, array[v_old::text],
      to_jsonb(greatest((reaction_counts ->> v_old::text)::int - 1, 0))) where id = p_confession;
  end if;
  if p_reaction is not null and p_reaction is distinct from v_old then
    insert into reactions (confession_id, user_id, reaction_type) values (p_confession, v_uid, p_reaction);
    update confessions set reaction_counts = jsonb_set(reaction_counts, array[p_reaction::text],
      to_jsonb((reaction_counts ->> p_reaction::text)::int + 1)) where id = p_confession;
  end if;
  select reaction_counts into v_counts from confessions where id = p_confession;
  return jsonb_build_object('counts', v_counts, 'mine', (select reaction_type from reactions where confession_id = p_confession and user_id = v_uid));
end $$;

create or replace function public.confession_feed(p_limit int default 20, p_before timestamptz default null)
returns table (id uuid, content text, category_name text, reaction_counts jsonb, my_reaction reaction_type, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.content, cat.name, c.reaction_counts,
         (select r.reaction_type from reactions r where r.confession_id = c.id and r.user_id = auth.uid()),
         c.created_at
  from confessions c left join categories cat on cat.id = c.category_id
  where c.moderation_status = 'approved'
    and (p_before is null or c.created_at < p_before)
    and (c.category_id is null or not (c.category_id = any (coalesce((select blocked_category_ids from users where id = auth.uid()), '{}'))))
  order by c.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
create or replace function public.report_content(p_type report_content_type, p_id uuid, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_count int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  insert into reports (reporter_id, content_type, content_id, reason, details)
  values (v_uid, p_type, p_id, p_reason, nullif(trim(p_details), ''))
  on conflict (reporter_id, content_type, content_id) do nothing;

  select count(*) into v_count from reports where content_type = p_type and content_id = p_id and status = 'open';
  -- enough independent reports pull content out of public view until a human decides
  if v_count >= public.cfg_int('auto_hide_report_count', 3) then
    if p_type = 'confession' then
      update confessions set moderation_status = 'under_review', report_count = v_count where id = p_id and moderation_status = 'approved';
    elsif p_type = 'question' then
      update questions set status = 'pending_review' where id = p_id and status = 'published' and not is_official;
    end if;
  elsif p_type = 'confession' then
    update confessions set report_count = v_count where id = p_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Groups
-- ---------------------------------------------------------------------------
create or replace function public.create_group(p_name text, p_image_url text default null)
returns groups language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.assert_active_user(); v_g groups;
begin
  if (select count(*) from groups where owner_id = v_uid) >= (case when public.is_premium(v_uid) then 20 else 3 end) then
    raise exception 'group_limit_reached' using errcode = 'P0001';
  end if;
  insert into groups (name, image_url, owner_id) values (trim(p_name), p_image_url, v_uid) returning * into v_g;
  insert into group_members (group_id, user_id, role) values (v_g.id, v_uid, 'owner');
  return v_g;
end $$;

create or replace function public.join_group(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.assert_active_user(); v_gid uuid;
begin
  select id into v_gid from groups where invite_code = upper(trim(p_code));
  if v_gid is null then raise exception 'invalid_code' using errcode = 'P0002'; end if;
  if (select count(*) from group_members where group_id = v_gid) >= public.cfg_int('group_member_limit', 200) then
    raise exception 'group_full' using errcode = 'P0001';
  end if;
  insert into group_members (group_id, user_id) values (v_gid, v_uid) on conflict do nothing;
  return v_gid;
end $$;

create or replace function public.leave_group(p_group uuid)
returns void language sql security definer set search_path = public as $$
  delete from group_members where group_id = p_group and user_id = auth.uid() and role <> 'owner';
$$;

create or replace function public.group_detail(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_group_member(p_group) then raise exception 'not_group_member' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'image_url', g.image_url, 'invite_code', g.invite_code,
      'minimum_result_count', g.minimum_result_count,
      'is_owner', g.owner_id = auth.uid(),
      'members', (select jsonb_agg(jsonb_build_object('nickname', coalesce(u.nickname, 'Anonymous'), 'avatar_seed', u.avatar_seed, 'role', gm.role) order by gm.joined_at)
                  from group_members gm join users u on u.id = gm.user_id where gm.group_id = g.id),
      'questions', coalesce((select jsonb_agg(jsonb_build_object(
                      'id', q.id, 'title', q.title, 'total', coalesce(qc.total, 0),
                      'has_answered', exists (select 1 from answers a where a.question_id = q.id and a.user_id = auth.uid()),
                      'expires_at', q.expires_at) order by q.created_at desc)
                    from group_questions gq join questions q on q.id = gq.question_id
                    left join question_counters qc on qc.question_id = q.id
                    where gq.group_id = g.id and q.status in ('published', 'expired')), '[]')
    ) from groups g where g.id = p_group
  );
end $$;

create or replace function public.my_groups()
returns table (id uuid, name text, image_url text, member_count int, is_owner boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.image_url,
         (select count(*)::int from group_members x where x.group_id = g.id),
         g.owner_id = auth.uid()
  from groups g join group_members gm on gm.group_id = g.id and gm.user_id = auth.uid()
  order by gm.joined_at desc;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin(array['analyst', 'content_manager', 'moderator']::admin_role[]) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from users),
    'dau', (select count(distinct user_id) from answers where created_at > now() - interval '1 day'),
    'mau', (select count(distinct user_id) from answers where created_at > now() - interval '30 days'),
    'questions', (select count(*) from questions),
    'answers', (select coalesce(sum(total), 0) from question_counters),
    'confessions', (select count(*) from confessions),
    'premium', (select count(distinct user_id) from subscriptions where status in ('active', 'grace') and expiry_date > now()),
    'open_reports', (select count(*) from reports where status = 'open'),
    'pending_polls', (select count(*) from questions where status = 'pending_review'),
    'pending_confessions', (select count(*) from confessions where moderation_status in ('pending', 'under_review'))
  );
end $$;

create or replace function public.admin_moderate(p_type text, p_id uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin(array['moderator', 'content_manager']::admin_role[]) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_type = 'confession' then
    update confessions set moderation_status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'removed' end::moderation_status
    where id = p_id;
  elsif p_type = 'question' then
    update questions set
      status = case p_action when 'approve' then 'published' when 'reject' then 'rejected' else 'removed' end::question_status,
      published_at = case when p_action = 'approve' then coalesce(published_at, now()) else published_at end
    where id = p_id;
  elsif p_type = 'user' and p_action in ('suspend', 'unsuspend') then
    update users set is_suspended = (p_action = 'suspend') where id = p_id;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  update reports set status = case when p_action = 'approve' then 'dismissed' else 'actioned' end::report_status, resolved_at = now()
  where content_id = p_id and status = 'open';
  insert into moderation_logs (admin_id, action, content_type, content_id, note) values (auth.uid(), p_action, p_type, p_id, p_note);
end $$;

-- ---------------------------------------------------------------------------
-- Retention (schedule daily with pg_cron: select cron.schedule('retention', '15 3 * * *', 'select public.run_retention()'))
-- ---------------------------------------------------------------------------
create or replace function public.run_retention()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from notifications where created_at < now() - interval '90 days';
  delete from share_events where created_at < now() - interval '180 days';
  delete from reports where status <> 'open' and resolved_at < now() - interval '180 days';
  delete from push_tokens where updated_at < now() - interval '120 days';
  update questions set status = 'expired' where status = 'published' and expires_at is not null and expires_at <= now();
  -- rejected/removed confessions keep no text after 30 days
  delete from confessions where moderation_status in ('rejected', 'removed') and created_at < now() - interval '30 days';
end $$;

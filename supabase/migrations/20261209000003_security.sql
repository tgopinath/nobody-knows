-- Nobody Knows — Row Level Security and privileges.
-- Default stance: clients can read almost nothing directly and write nothing
-- directly. Reads that are safe go through RLS; everything else is an RPC.

-- Supabase grants ALL on public tables to anon/authenticated by default. Undo that.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

alter table public.users enable row level security;
alter table public.admin_roles enable row level security;
alter table public.app_config enable row level security;
alter table public.categories enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
alter table public.answer_tallies enable row level security;
alter table public.question_counters enable row level security;
alter table public.share_events enable row level security;
alter table public.confessions enable row level security;
alter table public.confession_authors enable row level security;
alter table public.reactions enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_questions enable row level security;
alter table public.user_streaks enable row level security;
alter table public.badges enable row level security;
alter table public.user_badges enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_logs enable row level security;
alter table public.subscriptions enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens enable row level security;

-- users: own row only; only harmless columns are updatable.
grant select on public.users to authenticated;
grant update (nickname, avatar_url, country, language, notification_prefs, blocked_category_ids) on public.users to authenticated;
create policy users_select_own on public.users for select to authenticated using (id = auth.uid());
create policy users_update_own on public.users for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

grant select on public.admin_roles to authenticated;
create policy admin_roles_own on public.admin_roles for select to authenticated using (user_id = auth.uid());

grant select on public.app_config to anon, authenticated;
grant insert, update on public.app_config to authenticated;
create policy app_config_read on public.app_config for select to anon, authenticated using (true);
create policy app_config_admin on public.app_config for all to authenticated
  using (public.is_admin(array['super_admin']::admin_role[])) with check (public.is_admin(array['super_admin']::admin_role[]));

grant select on public.categories to anon, authenticated;
grant insert, update on public.categories to authenticated;
create policy categories_read on public.categories for select to anon, authenticated
  using (status = 'active' or public.is_admin(array['content_manager']::admin_role[]));
create policy categories_admin on public.categories for all to authenticated
  using (public.is_admin(array['content_manager']::admin_role[])) with check (public.is_admin(array['content_manager']::admin_role[]));

-- questions: everything except created_by is readable when the question is viewable.
grant select (id, number, title, description, category_id, question_type, answer_options, status, visibility,
              is_official, is_premium, is_daily, daily_date, allow_answer_edit, minimum_result_count,
              insight_template, share_count, created_at, published_at, expires_at)
  on public.questions to authenticated;
grant insert, update, delete on public.questions to authenticated;
create policy questions_read on public.questions for select to authenticated using (public.can_view_question(id));
create policy questions_admin_write on public.questions for all to authenticated
  using (public.is_admin(array['content_manager']::admin_role[]))
  with check (public.is_admin(array['content_manager']::admin_role[]));

-- answers: owner may read their own; nobody writes except submit_answer().
grant select on public.answers to authenticated;
create policy answers_own on public.answers for select to authenticated using (user_id = auth.uid());

-- tallies: no direct access at all (get_question_results applies thresholds).
-- counters: totals are visible for questions you can see.
grant select on public.question_counters to authenticated;
create policy counters_read on public.question_counters for select to authenticated using (public.can_view_question(question_id));

-- confessions: approved only; author lives in confession_authors (no policy = no access).
grant select (id, content, category_id, reaction_counts, created_at, moderation_status) on public.confessions to authenticated;
create policy confessions_read on public.confessions for select to authenticated
  using (moderation_status = 'approved' or public.is_admin(array['moderator']::admin_role[]));

grant select on public.reactions to authenticated;
create policy reactions_own on public.reactions for select to authenticated using (user_id = auth.uid());

grant select on public.groups to authenticated;
create policy groups_member on public.groups for select to authenticated using (public.is_group_member(id));
grant select on public.group_members to authenticated;
create policy group_members_self on public.group_members for select to authenticated using (user_id = auth.uid());
grant select on public.group_questions to authenticated;
create policy group_questions_member on public.group_questions for select to authenticated using (public.is_group_member(group_id));

grant select on public.user_streaks to authenticated;
create policy streaks_own on public.user_streaks for select to authenticated using (user_id = auth.uid());
grant select on public.badges to anon, authenticated;
create policy badges_read on public.badges for select to anon, authenticated using (true);
grant select on public.user_badges to authenticated;
create policy user_badges_own on public.user_badges for select to authenticated using (user_id = auth.uid());

grant select on public.reports to authenticated;
create policy reports_own on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin(array['moderator']::admin_role[]));

grant select on public.moderation_logs to authenticated;
create policy modlog_admin on public.moderation_logs for select to authenticated
  using (public.is_admin(array['moderator', 'content_manager']::admin_role[]));

grant select on public.subscriptions to authenticated;
create policy subscriptions_own on public.subscriptions for select to authenticated using (user_id = auth.uid());

grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, delete on public.push_tokens to authenticated;
create policy push_tokens_own on public.push_tokens for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- RPCs callable by signed-in users (guests are signed-in anonymous users).
grant execute on function
  public.get_question_results(uuid),
  public.submit_answer(uuid, text),
  public.explore_questions(text, uuid, text, int, int),
  public.get_question(uuid),
  public.get_daily_question(),
  public.surprising_stats(int),
  public.my_history(int, int),
  public.category_overview(),
  public.record_share(uuid, text),
  public.complete_onboarding(boolean, text, text, text),
  public.my_profile_stats(),
  public.export_my_data(),
  public.create_poll(text, text, uuid, question_type, jsonb, int, question_visibility, uuid),
  public.my_polls(),
  public.submit_confession(text, uuid),
  public.react_to_confession(uuid, reaction_type),
  public.confession_feed(int, timestamptz),
  public.report_content(report_content_type, uuid, text, text),
  public.create_group(text, text),
  public.join_group(text),
  public.leave_group(uuid),
  public.group_detail(uuid),
  public.my_groups(),
  public.admin_dashboard_stats(),
  public.admin_moderate(text, uuid, text, text),
  public.local_today()
to authenticated;

-- Helpers used inside RLS policies must be executable by the policy's role.
grant execute on function public.can_view_question(uuid), public.is_admin(admin_role[]), public.is_group_member(uuid) to authenticated;
grant execute on function public.is_admin(admin_role[]) to anon;

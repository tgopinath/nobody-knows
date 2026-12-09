-- Nobody Knows — seed content (safe for every environment).
-- Contains config, categories, badges and official questions ONLY.
-- It never inserts answers: every number users see comes from real votes.

insert into public.app_config (key, value) values
  ('daily_timezone', '"Asia/Kolkata"'),
  ('global_minimum_result_count', '5'),
  ('free_public_polls_per_day', '2'),
  ('premium_public_polls_per_day', '10'),
  ('confessions_per_day', '5'),
  ('answers_per_minute_limit', '30'),
  ('auto_hide_report_count', '3'),
  ('group_member_limit', '200'),
  ('groups_require_premium', 'false'),
  ('pricing_in', '{"monthly": {"amount": 99, "currency": "INR", "sku": "nk_premium_monthly"}, "yearly": {"amount": 699, "currency": "INR", "sku": "nk_premium_yearly"}}'),
  ('minimum_age', '18')
on conflict (key) do update set value = excluded.value, updated_at = now();

insert into public.categories (slug, name, description, icon, sort_order) values
  ('relationships', 'Relationships', 'Love, dating and everything in between', 'heart', 1),
  ('friendship', 'Friendship', 'The people we choose', 'people', 2),
  ('secrets', 'Secrets', 'Things nobody says out loud', 'lock-closed', 3),
  ('psychology', 'Psychology', 'How our minds really work', 'bulb', 4),
  ('workplace', 'Workplace', 'Desks, bosses and meetings', 'briefcase', 5),
  ('money', 'Money', 'Spending, saving, pretending', 'wallet', 6),
  ('family', 'Family', 'The people we didn''t choose', 'home', 7),
  ('personal-life', 'Personal Life', 'Habits, routines, quirks', 'person', 8),
  ('social-behaviour', 'Social Behaviour', 'What we do around others', 'chatbubbles', 9),
  ('funny-random', 'Funny & Random', 'Weird little truths', 'happy', 10),
  ('controversial', 'Controversial Opinions', 'Say it. Nobody knows it''s you.', 'flame', 11),
  ('deep', 'Deep Questions', 'The 2 a.m. ones', 'moon', 12)
on conflict (slug) do update set name = excluded.name, description = excluded.description, icon = excluded.icon, sort_order = excluded.sort_order;

insert into public.badges (slug, name, description, icon, is_premium) values
  ('first_answer', 'First Truth', 'Answered your first question', 'sparkles', false),
  ('streak_3', 'Warming Up', '3-day participation streak', 'flame', false),
  ('streak_7', 'Honest Week', '7-day participation streak', 'calendar', false),
  ('streak_30', 'Truth Teller', '30-day participation streak', 'trophy', false),
  ('answers_10', 'Curious Mind', 'Answered 10 questions', 'eye', false),
  ('answers_100', 'Open Book', 'Answered 100 questions', 'book', false),
  ('first_poll', 'Question Master', 'Created your first poll', 'create', false),
  ('first_confession', 'Unburdened', 'Shared your first confession', 'chatbubble-ellipses', false),
  ('premium_supporter', 'Insider', 'Supports Nobody Knows with Premium', 'diamond', true)
on conflict (slug) do update set name = excluded.name, description = excluded.description, icon = excluded.icon;

-- Option sets
create or replace function pg_temp.opts(p_kind text) returns jsonb language sql immutable as $$
  select case p_kind
    when 'yn' then '[{"id":"yes","label":"Yes"},{"id":"no","label":"No"}]'
    when 'ymn' then '[{"id":"yes","label":"Yes, definitely"},{"id":"maybe","label":"Maybe"},{"id":"never","label":"Never"}]'
    when 'freq' then '[{"id":"never","label":"Never"},{"id":"sometimes","label":"Sometimes"},{"id":"often","label":"Often"}]'
    when 'agree' then '[{"id":"agree","label":"Agree"},{"id":"neutral","label":"Not sure"},{"id":"disagree","label":"Disagree"}]'
    when 'rate' then '[{"id":"1","label":"1"},{"id":"2","label":"2"},{"id":"3","label":"3"},{"id":"4","label":"4"},{"id":"5","label":"5"}]'
  end::jsonb;
$$;

create or replace function pg_temp.q(p_cat text, p_type question_type, p_opts jsonb, p_title text, p_desc text, p_insight text, p_daily int default null)
returns void language sql as $$
  insert into public.questions (title, description, category_id, question_type, answer_options, status, visibility,
                                is_official, is_daily, daily_date, minimum_result_count, insight_template, published_at)
  select p_title, p_desc, c.id, p_type, p_opts, 'published', 'public', true,
         p_daily is not null,
         case when p_daily is not null then public.local_today() + p_daily end,
         20, p_insight, now()
  from public.categories c where c.slug = p_cat
    and not exists (select 1 from public.questions where title = p_title);
$$;

-- {pct} = share who picked the first option; {label} = its label. The app only
-- renders the insight once a question clears its privacy threshold.
select pg_temp.q('friendship', 'yes_no', pg_temp.opts('yn'), 'Have you ever lied to your best friend?', 'Small lies count too.', '{pct}% admitted it. You''re definitely not alone.', 0);
select pg_temp.q('friendship', 'multiple_choice', pg_temp.opts('ymn'), 'Have you ever secretly judged your best friend?', 'Their choices, their partner, their outfit — anything.', '{pct}% of people admitted doing this.', 1);
select pg_temp.q('secrets', 'yes_no', pg_temp.opts('yn'), 'Have you ever secretly disliked someone everyone else loves?', null, '{pct}% keep this one to themselves.', 2);
select pg_temp.q('psychology', 'yes_no', pg_temp.opts('yn'), 'Have you ever pretended to understand something you didn''t?', 'In a meeting, a class, a conversation.', '{pct}% have nodded along without a clue.', 3);
select pg_temp.q('social-behaviour', 'frequency', pg_temp.opts('freq'), 'Do you ignore messages on purpose?', 'Seen. Not replying. Not yet.', 'Only {pct}% say they never do this.', 4);
select pg_temp.q('friendship', 'yes_no', pg_temp.opts('yn'), 'Have you ever been jealous of your closest friend?', null, '{pct}% have felt it.', 5);
select pg_temp.q('personal-life', 'multiple_choice', '[{"id":"alone","label":"Alone"},{"id":"people","label":"With people"},{"id":"depends","label":"It depends"}]', 'Are you happier alone or with people?', null, '{pct}% are happiest alone.', 6);
select pg_temp.q('social-behaviour', 'yes_no', pg_temp.opts('yn'), 'Have you ever judged someone based on their appearance?', null, '{pct}% admitted it.', 7);
select pg_temp.q('family', 'yes_no', pg_temp.opts('yn'), 'Is there something you would never tell your parents?', null, '{pct}% are keeping something from their parents.', 8);
select pg_temp.q('secrets', 'yes_no', pg_temp.opts('yn'), 'Have you ever pretended to like a gift?', null, '{pct}% have faked a smile over a present.', 9);
select pg_temp.q('social-behaviour', 'yes_no', pg_temp.opts('yn'), 'Have you ever ignored someone intentionally in public?', 'Pretended not to see them.', '{pct}% have pulled the invisible move.', 10);
select pg_temp.q('funny-random', 'frequency', pg_temp.opts('freq'), 'Do you talk to yourself?', 'Out loud counts.', '{pct}% say never — the rest of us are chatting away.', 11);
select pg_temp.q('relationships', 'yes_no', pg_temp.opts('yn'), 'Have you ever checked an ex''s profile after the breakup?', null, '{pct}% have taken a look.', 12);
select pg_temp.q('workplace', 'yes_no', pg_temp.opts('yn'), 'Have you ever pretended to be busy at work?', null, '{pct}% have performed productivity.', 13);
select pg_temp.q('money', 'yes_no', pg_temp.opts('yn'), 'Have you ever lied about how much something cost?', 'Higher or lower.', '{pct}% have fudged a price tag.', 14);

select pg_temp.q('relationships', 'yes_no', pg_temp.opts('yn'), 'Have you ever stayed in a relationship longer than you wanted to?', null, '{pct}% have.', null);
select pg_temp.q('relationships', 'agree_disagree', pg_temp.opts('agree'), 'It''s okay to read your partner''s messages if you suspect something.', null, '{pct}% agree.', null);
select pg_temp.q('relationships', 'yes_no', pg_temp.opts('yn'), 'Have you ever said "I love you" without meaning it?', null, '{pct}% have said it without meaning it.', null);
select pg_temp.q('relationships', 'rating', pg_temp.opts('rate'), 'How much do you trust your partner (or would you trust one)?', '1 = not at all, 5 = completely.', null, null);
select pg_temp.q('friendship', 'yes_no', pg_temp.opts('yn'), 'Do you have a friend you secretly wish you weren''t friends with?', null, '{pct}% do.', null);
select pg_temp.q('friendship', 'frequency', pg_temp.opts('freq'), 'Do you cancel plans and feel relieved?', null, 'Only {pct}% never feel that relief.', null);
select pg_temp.q('friendship', 'yes_no', pg_temp.opts('yn'), 'Have you ever told a friend''s secret to someone else?', null, '{pct}% have let one slip.', null);
select pg_temp.q('secrets', 'yes_no', pg_temp.opts('yn'), 'Do you have a secret that only you know?', null, '{pct}% carry one.', null);
select pg_temp.q('secrets', 'yes_no', pg_temp.opts('yn'), 'Have you ever read someone''s diary or private messages?', null, '{pct}% have peeked.', null);
select pg_temp.q('secrets', 'yes_no', pg_temp.opts('yn'), 'Have you ever taken credit for something you didn''t do?', null, '{pct}% have.', null);
select pg_temp.q('psychology', 'agree_disagree', pg_temp.opts('agree'), 'Most people are only nice because they want something.', null, '{pct}% agree.', null);
select pg_temp.q('psychology', 'yes_no', pg_temp.opts('yn'), 'Do you rehearse conversations in your head before having them?', null, '{pct}% rehearse.', null);
select pg_temp.q('psychology', 'frequency', pg_temp.opts('freq'), 'Do you replay embarrassing moments from years ago?', null, 'Only {pct}% never do.', null);
select pg_temp.q('psychology', 'rating', pg_temp.opts('rate'), 'How well do people really know you?', '1 = not at all, 5 = completely.', null, null);
select pg_temp.q('workplace', 'yes_no', pg_temp.opts('yn'), 'Have you ever called in sick when you weren''t?', null, '{pct}% have taken a "sick" day.', null);
select pg_temp.q('workplace', 'agree_disagree', pg_temp.opts('agree'), 'Most meetings could have been a message.', null, '{pct}% agree.', null);
select pg_temp.q('workplace', 'yes_no', pg_temp.opts('yn'), 'Have you ever disliked a colleague everyone else likes?', null, '{pct}% have.', null);
select pg_temp.q('workplace', 'yes_no', pg_temp.opts('yn'), 'Would you take a job you hate for double the salary?', null, '{pct}% would.', null);
select pg_temp.q('money', 'yes_no', pg_temp.opts('yn'), 'Have you ever hidden a purchase from your family or partner?', null, '{pct}% have hidden one.', null);
select pg_temp.q('money', 'agree_disagree', pg_temp.opts('agree'), 'Money can buy happiness.', null, '{pct}% agree.', null);
select pg_temp.q('money', 'yes_no', pg_temp.opts('yn'), 'Have you ever pretended to have less money to avoid paying?', null, '{pct}% have.', null);
select pg_temp.q('money', 'multiple_choice', '[{"id":"lt1","label":"Under a month"},{"id":"1to6","label":"1–6 months"},{"id":"gt6","label":"Over 6 months"},{"id":"none","label":"I''d be stuck right away"}]', 'If your income stopped today, how long could you last?', null, null, null);
select pg_temp.q('family', 'yes_no', pg_temp.opts('yn'), 'Do you have a favourite parent?', null, '{pct}% do.', null);
select pg_temp.q('family', 'yes_no', pg_temp.opts('yn'), 'Have you ever felt like the least favourite sibling?', null, '{pct}% have.', null);
select pg_temp.q('family', 'frequency', pg_temp.opts('freq'), 'Do you pretend to be fine when family asks how you are?', null, 'Only {pct}% never pretend.', null);
select pg_temp.q('personal-life', 'yes_no', pg_temp.opts('yn'), 'Have you ever re-worn clothes because you were too lazy to do laundry?', null, '{pct}% have.', null);
select pg_temp.q('personal-life', 'frequency', pg_temp.opts('freq'), 'Do you check your phone within five minutes of waking up?', null, 'Only {pct}% never do.', null);
select pg_temp.q('personal-life', 'yes_no', pg_temp.opts('yn'), 'Have you ever lied about having read a book or watched a film?', null, '{pct}% have.', null);
select pg_temp.q('social-behaviour', 'yes_no', pg_temp.opts('yn'), 'Have you ever stalked someone''s profile you just met?', null, '{pct}% have done some research.', null);
select pg_temp.q('social-behaviour', 'yes_no', pg_temp.opts('yn'), 'Have you ever faked a phone call to avoid someone?', null, '{pct}% have.', null);
select pg_temp.q('social-behaviour', 'frequency', pg_temp.opts('freq'), 'Do you pretend to be busy so you don''t have to talk to anyone?', null, 'Only {pct}% never do this.', null);
select pg_temp.q('funny-random', 'yes_no', pg_temp.opts('yn'), 'Have you ever waved back at someone who wasn''t waving at you?', null, '{pct}% have lived this.', null);
select pg_temp.q('funny-random', 'yes_no', pg_temp.opts('yn'), 'Have you ever laughed at a joke you didn''t get?', null, '{pct}% have.', null);
select pg_temp.q('funny-random', 'yes_no', pg_temp.opts('yn'), 'Have you ever eaten food that fell on the floor?', null, '{pct}% believe in the five-second rule.', null);
select pg_temp.q('funny-random', 'yes_no', pg_temp.opts('yn'), 'Do you sing in the shower?', null, '{pct}% do.', null);
select pg_temp.q('controversial', 'agree_disagree', pg_temp.opts('agree'), 'Pineapple belongs on pizza.', null, '{pct}% agree.', null);
select pg_temp.q('controversial', 'agree_disagree', pg_temp.opts('agree'), 'It''s fine to not want children.', null, '{pct}% agree.', null);
select pg_temp.q('controversial', 'agree_disagree', pg_temp.opts('agree'), 'Social media does more harm than good.', null, '{pct}% agree.', null);
select pg_temp.q('controversial', 'agree_disagree', pg_temp.opts('agree'), 'Arranged marriages can work better than love marriages.', null, '{pct}% agree.', null);
select pg_temp.q('deep', 'yes_no', pg_temp.opts('yn'), 'Are you living the life you imagined at 15?', null, '{pct}% say yes.', null);
select pg_temp.q('deep', 'yes_no', pg_temp.opts('yn'), 'Is there someone you never got to say sorry to?', null, '{pct}% have someone.', null);
select pg_temp.q('deep', 'frequency', pg_temp.opts('freq'), 'Do you feel lonely even when you''re around people?', null, 'Only {pct}% never feel this.', null);
select pg_temp.q('deep', 'yes_no', pg_temp.opts('yn'), 'If you could restart your life, would you?', null, '{pct}% would.', null);
select pg_temp.q('deep', 'rating', pg_temp.opts('rate'), 'How happy are you, honestly?', '1 = not at all, 5 = very.', null, null);

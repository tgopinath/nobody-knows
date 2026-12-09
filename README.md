# Nobody Knows

Anonymous social experiment app for Android (Expo + Supabase).
Core loop: **question → honest answer → unexpected result → share**.

## Status

| Phase | State |
|---|---|
| 1 Foundation — Expo/TS, router, design system, Supabase schema, auth | ✅ built |
| 2 Core — Discover, daily question, detail, answer, results, Explore, history | ✅ built |
| 3 Social — confessions ✅, user polls (public / invite-only) ✅, share cards ✅, private groups (DB + RPCs ✅, screens ⏳) | partial |
| 4 Engagement — streaks + badges ✅ (server), notifications ⏳, daily challenges ⏳ | partial |
| 5 Monetization — Play Billing, AdMob | ⏳ (pricing config only) |
| 6 Admin dashboard | ⏳ (DB functions `admin_dashboard_stats`, `admin_moderate` exist) |
| 7 Release — Sentry, device testing, Play listing | ⏳ |

Not yet run end-to-end against a real Supabase project (needs your project keys).

## Privacy model (enforced in Postgres, not the app)

- `answers` is readable only by its owner (RLS). Nobody else — group owners included — can read a single vote.
- Clients have **no** insert/update/delete on answers; votes go through `submit_answer()`, which validates the option, question state, age gate and rate limit.
- `unique (question_id, user_id)` is the final guard against duplicate votes.
- Results come only from `get_question_results()`: you must have answered, and percentages stay hidden until the question passes its threshold (20 public, ≥5 in groups).
- Poll authors (`questions.created_by`) and confession authors (`confession_authors`) are not readable by clients.
- No real names, no IP/device ids. Analytics use a random install id. Account deletion keeps votes only as anonymous counts.
- 18+ only (age confirmation required before any vote or post).

## Setup

1. Create a Supabase project. In **Auth → Providers** enable Email, Anonymous sign-ins and Google. Make the email template include `{{ .Token }}` (6-digit code sign-in). Add `nobodyknows://auth-callback` to redirect URLs.
2. Apply the database:
   ```bash
   npx supabase link --project-ref <ref>
   npx supabase db push
   npx supabase db seed   # or run supabase/seed.sql in the SQL editor
   npx supabase functions deploy delete-account
   ```
3. `cp .env.example .env` and fill in the URL and anon key. **Never** put the service role key in the app.
4. Run: `npm run web` (browser) or a dev build on a phone: `npx eas-cli@latest build -p android --profile development`.
5. Make an admin: `insert into admin_roles (user_id, role) values ('<uuid>', 'super_admin');`
6. Schedule retention: `select cron.schedule('retention', '15 3 * * *', 'select public.run_retention()');`

## Tests

```bash
npm test          # DB integrity/privacy (embedded Postgres) + unit tests
npm run typecheck
```

The DB tests run every migration and the seed in PGlite with a small Supabase auth stub
(`supabase/tests/supabase-stub.sql`) and check: one vote per user, no direct writes,
no reading others' answers, threshold suppression, hidden authors, group privacy,
confession moderation, report auto-hide, poll limits, streaks.

## Layout

```
src/app/            routes (Expo Router): onboarding, sign-in, setup, (tabs)/…, question/[id], confessions, settings/*
src/components/     design system: ui, states (empty/error/skeleton/toast/sheet), brand, question, share, report
src/lib/            supabase client, typed api, queries, insight maths, analytics, errors
src/theme/          tokens (color, type, spacing, radius, shadow, motion, breakpoints)
supabase/           migrations, seed, edge function, tests
```

Seed data contains questions only — never answers. Every number shown comes from real votes.

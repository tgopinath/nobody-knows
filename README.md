# Nobody Knows

Anonymous social experiment app (Expo, Android-first, also runs on the web).
Core loop: **question → honest answer → unexpected result → share**.

Backend: Firebase (project `gopinath-apps`) — Auth (guest / email / Google) and the
default Firestore database, in `nk_*` collections. There is no server code: every
privacy and integrity rule is enforced by Firestore security rules (`firebase/nk.rules`).

## Privacy model (enforced by the rules, not the app)

- One vote per person per question: the answer doc id is `questionId_userId`, create-only. Answers can't be edited or deleted.
- A vote must bump the question total and that option's tally by exactly 1 in the same batch, or it's rejected.
- Nobody can read anyone else's answers. Per-option tallies are readable only after you answered **and** the question has 20 answers (5 in private groups).
- Poll and confession authors are stored in separate docs only the author can read.
- Confessions with emails, phone numbers, links or @handles are rejected; risky wording is forced into moderator review. Three reports hide content.
- Public "X% said Y" stats are re-checked against the real tallies by the rules. Seed data never contains votes.
- 18+ only; no real names, IPs or device ids. Analytics use a random install id.

## Shared rules — read before deploying

The Firestore rules in gopinath-apps are shared with other apps. Never deploy a hand-edited file:

```bash
npm run deploy:rules   # fetches the LIVE rules, swaps only the NOBODY KNOWS block, deploys
```

`firebase/firestore.live-backup.rules` holds the live rules from just before the last merge.

## Setup

```bash
npm install
cp .env.example .env          # Firebase web app "Nobody Knows" config
npm run firestore:setup       # indexes + seed (idempotent)
npm run web                   # or an Android dev build via EAS
```

Make yourself admin (moderation): create `nk_admins/<your uid>` in the Firebase console.

Google sign-in on Android needs `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`
(the button is hidden without them). Email sign-in needs the Email/Password provider switched on.

## Tests

```bash
npm test             # unit tests
npm run test:rules   # 23 rules tests in the Firestore emulator (Java 21; uses ~/.local/jdk-21 if present)
npm run typecheck
```

## Status

Done: onboarding, sign-in, setup, Discover, daily question, question detail, voting, results, Explore
(4 sorts, categories, search), results history, profile, preferences, privacy & data export/delete,
confessions, polls, share cards, streaks and badges.
Not yet: group screens (rules ready), notifications, Play Billing/AdMob, admin dashboard, Sentry, app icon.
Search scans the newest 200 questions (Firestore has no full-text search).

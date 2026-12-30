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
- "Ask me anything" links: only the link owner reads the questions. A sender is known only by a per-link
  SHA-256 hash of their account id that the rules compute, so owners can block without learning who it was.
  1 question per 30 s and 10 a day per sender per link, 40 a day overall, 3 new links a day. Personal details are
  rejected, risky wording is held behind a warning, and owners can report (moderators see it), block, pause or replace a link.
  There are no paid hints and no way to reveal a sender — by design.
- 18+ only, for the whole app (there is no separate "adult mode"): setup asks for a date of birth on a neutral
  screen, checks it on the device and throws it away; only `ageConfirmedAt` is saved, and the rules refuse every
  answer, poll, confession and question from an account without it. An under-18 date locks the age screen on that
  device for 24 h. No real names, IPs or device ids. Analytics use a random install id.
- Sharing to Instagram / Snapchat stories: results and inbox answers render a 1080×1920 story card and open the
  system share sheet (Android/iOS, and mobile browsers via Web Share with files; desktop browsers download the PNG).
  The link is copied for a link sticker. Not built: Instagram's direct "add to story" hook (needs a Facebook App
  ID) and Snapchat Creative Kit (needs a Snap Kit client ID and native SDK).
- Public profiles, follows and private chats (opt-in): profiles are keyed by a public id the rules derive from the
  account id with a one-way hash (`sha256("<uid>/nk-profile")`), so no account id appears in any social doc and an
  "Ask me" link owner can't match followers against the anonymous sender hashes. Follower counts are counted from the
  follow docs (never stored). A follow is two mirrored docs written in one batch; private profiles get requests only
  the owner can approve. Profiles can't be browsed, only opened by username. Block hides your profile, removes both
  follows and ends any chat; profiles, chats and private replies can be reported.
- Chats are 1:1, text only, between mutual followers. Only the two members (and moderators, for reports) can read
  them. Read state, unread badges and "delete for me" (per message, or the whole chat on your side) are supported.
- "Reply privately" to an anonymous question opens a thread keyed by the sender's per-link hash: the owner never
  learns who the sender is, the rules decide who the sender is, either side can close it and blocking ends it.
  Senders find replies through a list of links they asked on, kept on their own device only.
- Not built, by the owner's decision: paid hints about who sent a message and an AI clone that answers for you.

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
# local emulators instead: EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=127.0.0.1 (auth 9099, firestore 8180)
```

Make yourself admin (moderation): create `nk_admins/<your uid>` in the Firebase console.

Google sign-in on Android needs `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`
(the button is hidden without them). Email sign-in needs the Email/Password provider switched on.

### Pending rules change (not deployed)

Profiles, follows, feed posts, blocks and chats (`nk_profiles`, `nk_handles`, `nk_chats`, `nk_inboxes/*/threads`) and the
`profile` / `chat` / `thread` report types are in `firebase/nk.rules` but not live. Until `npm run deploy:rules` is
run, the Friends tab shows “Coming soon”. No new indexes are needed (lists are sorted on the device).

The `nk_inboxes` / `nk_inboxOwners` block, the new `nk_users` counter fields (`inboxDay`, `inboxCount`, `askDay`,
`askCount`) and the `message` report type are in `firebase/nk.rules` but not live yet. Until `npm run deploy:rules`
is run, the Ask-me screens show “Coming soon” and the rest of the app is unaffected.
`npm run rules:local` splices `nk.rules` into the local `firebase/firestore.rules` for the tests only.

## Offline

Questions, results, history and stats you've loaded stay readable offline for a week. An answer locked in with no
connection is saved on the phone and sent automatically when you're back online (results unlock then).

## Tests

```bash
npm test             # unit tests
npm run test:rules   # 59 rules tests in the Firestore emulator (Java 21; uses ~/.local/jdk-21 if present)
npm run typecheck
```

## Status

Done: onboarding, sign-in, setup, Discover, daily question, question detail, voting, results, Explore
(4 sorts, categories, search), results history, profile, preferences, privacy & data export/delete,
confessions, polls, share cards, streaks and badges, “Ask me anything” links with reply story cards, offline answers.
Done too: public profiles, follow / requests / followers lists, friends feed, blocks and reports, 1:1 chats between
mutual followers, private replies to anonymous questions.
Not planned: paid sender hints, AI auto-replies (they'd break anonymity or need a server).
Not yet: group screens (rules ready), notifications, Play Billing/AdMob, admin dashboard, Sentry, app icon.
Search scans the newest 200 questions (Firestore has no full-text search).

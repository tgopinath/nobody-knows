/**
 * Rules tests for the opt-in "After dark" mode: the per-user flag, after-dark polls
 * (feed and invite-only), after-dark Ask-me links, keeping them off profiles and the
 * feed, and reports going to the usual moderation flow. Run with `npm run test:rules`.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  arrayUnion, collection, doc, getDoc, getDocs, increment, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const pidOf = (uid: string) => sha(`${uid}/nk-profile`);
const today = () => Math.floor((Date.now() + 19_800_000) / 86_400_000);
const yn = [{ id: 'o1', label: 'Yes' }, { id: 'o2', label: 'No' }];

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nobody-knows',
    firestore: { rules: readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8180 },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'nk_categories', 'love'), { name: 'Love', icon: 'heart', sort: 1 });
  });
});

/** A signed-in adult. `dark` = already opted in to After dark. */
async function userDb(uid: string, opts: { dark?: boolean; ready?: boolean; suspended?: boolean } = {}): Promise<Firestore> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'nk_users', uid), {
      avatarSeed: 'x', language: 'en', accountType: 'guest', ageConfirmedAt: opts.ready === false ? null : Timestamp.now(),
      createdAt: Timestamp.now(), streak: { current: 0, longest: 0, lastDay: null, total: 0 }, badges: [],
      ...(opts.dark ? { afterDark: true, afterDarkAt: Timestamp.now() } : {}),
      ...(opts.suspended ? { suspended: true } : {}),
    });
  });
  return env.authenticatedContext(uid).firestore() as unknown as Firestore;
}

async function seedQuestion(id: string, over: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'nk_questions', id), {
      title: 'Have you ever texted an ex at 2am?', titleLower: 'x', categoryId: 'love', categoryName: 'Love', categoryIcon: 'heart',
      type: 'yes_no', options: yn, optionIds: ['o1', 'o2'], status: 'published', visibility: 'after_dark', afterDark: true, groupId: null,
      isOfficial: false, isPremium: false, isDaily: false, dailyDate: null, minResults: 20, insightTemplate: null,
      total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 0, createdAt: Timestamp.now(), publishedAt: Timestamp.now(), expiresAt: null,
      ...over,
    });
    await setDoc(doc(db, 'nk_tallies', id), { counts: {} });
  });
}

function voteBatch(db: Firestore, uid: string, qid: string, option = 'o1') {
  const b = writeBatch(db);
  b.set(doc(db, 'nk_answers', `${qid}_${uid}`), { qid, uid, option, createdAt: serverTimestamp() });
  b.update(doc(db, 'nk_questions', qid), { total: increment(1), trendDay: today(), trendCount: 1 });
  b.update(doc(db, 'nk_tallies', qid), { [`counts.${option}`]: increment(1) });
  b.update(doc(db, 'nk_users', uid), { streak: { current: 1, longest: 1, lastDay: today(), total: 1 }, badges: arrayUnion('first_answer') });
  return b.commit();
}

function createPoll(db: Firestore, uid: string, visibility: string, afterDark: boolean | undefined, pollCount = 1) {
  const isFeed = visibility === 'public' || visibility === 'after_dark';
  const b = writeBatch(db);
  const ref = doc(collection(db, 'nk_questions'));
  b.set(ref, {
    title: 'Have you ever had a crush on a friend’s sibling?', titleLower: 'have you ever had a crush on a friend’s sibling?', description: null,
    categoryId: 'love', categoryName: 'Love', categoryIcon: 'heart', type: 'yes_no', options: yn, optionIds: ['o1', 'o2'],
    status: isFeed ? 'pending_review' : 'published', visibility, groupId: null,
    isOfficial: false, isPremium: false, isDaily: false, dailyDate: null, minResults: 20, insightTemplate: null,
    total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 0,
    createdAt: serverTimestamp(), publishedAt: isFeed ? null : serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
    ...(afterDark === undefined ? {} : { afterDark }),
  });
  b.set(doc(db, 'nk_tallies', ref.id), { counts: {} });
  b.set(doc(db, 'nk_pollAuthors', ref.id), { uid, title: 't', createdAt: serverTimestamp() });
  b.update(doc(db, 'nk_users', uid), isFeed ? { pollDay: today(), pollCount, badges: arrayUnion('first_poll') } : { badges: arrayUnion('first_poll') });
  return b.commit().then(() => ref.id);
}

describe('the After dark switch', () => {
  it('is off for new profiles and can’t be created switched on', async () => {
    const db = env.authenticatedContext('newbie').firestore() as unknown as Firestore;
    const base = {
      nickname: null, avatarSeed: 'abc', country: null, language: 'en', accountType: 'guest', ageConfirmedAt: null, onboardedAt: null,
      notificationPrefs: { daily: true }, blockedCategoryIds: [], badges: [], streak: { current: 0, longest: 0, lastDay: null, total: 0 },
    };
    await assertFails(setDoc(doc(db, 'nk_users', 'newbie'), { ...base, afterDark: true, afterDarkAt: serverTimestamp(), createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, 'nk_users', 'newbie'), { ...base, createdAt: serverTimestamp() }));
  });

  it('turns on only with a fresh server-time stamp, after the 18+ check', async () => {
    const alice = await userDb('alice');
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: true })); // no stamp
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: true, afterDarkAt: Timestamp.fromMillis(Date.now() - 86_400_000) }));
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: 'yes', afterDarkAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: true, afterDarkAt: serverTimestamp() }));

    const kid = await userDb('kid', { ready: false });
    await assertFails(updateDoc(doc(kid, 'nk_users', 'kid'), { afterDark: true, afterDarkAt: serverTimestamp() }));
  });

  it('turns off by clearing the stamp, and the stamp can’t be edited on its own', async () => {
    const alice = await userDb('alice', { dark: true });
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDarkAt: Timestamp.fromMillis(0) }));
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: false }));
    await assertSucceeds(updateDoc(doc(alice, 'nk_users', 'alice'), { afterDark: false, afterDarkAt: null }));
    // other profile edits still work without touching it
    await assertSucceeds(updateDoc(doc(alice, 'nk_users', 'alice'), { nickname: 'Night Owl' }));
  });
});

describe('after-dark polls', () => {
  it('are hidden from people who haven’t turned it on', async () => {
    await seedQuestion('ad1');
    await seedQuestion('inv1', { visibility: 'invite_only', afterDark: true });
    const plain = await userDb('plain');
    await assertFails(getDoc(doc(plain, 'nk_questions', 'ad1')));
    await assertFails(getDoc(doc(plain, 'nk_questions', 'inv1')));
    await assertFails(getDocs(query(collection(plain, 'nk_questions'), where('status', '==', 'published'), where('visibility', '==', 'after_dark'))));
    await assertFails(voteBatch(plain, 'plain', 'ad1'));
    await assertFails(voteBatch(plain, 'plain', 'inv1'));
    // the normal feed still works for them, and never includes after-dark polls
    await seedQuestion('pub1', { visibility: 'public', afterDark: false, isOfficial: true });
    await assertSucceeds(getDocs(query(collection(plain, 'nk_questions'), where('status', '==', 'published'), where('visibility', '==', 'public'))));
  });

  it('are readable, listable and answerable once it’s on', async () => {
    await seedQuestion('ad1');
    await seedQuestion('inv1', { visibility: 'invite_only', afterDark: true });
    const dark = await userDb('dark', { dark: true });
    await assertSucceeds(getDoc(doc(dark, 'nk_questions', 'ad1')));
    await assertSucceeds(getDoc(doc(dark, 'nk_questions', 'inv1')));
    await assertSucceeds(getDocs(query(collection(dark, 'nk_questions'), where('status', '==', 'published'), where('visibility', '==', 'after_dark'))));
    await assertSucceeds(voteBatch(dark, 'dark', 'ad1'));
    await assertSucceeds(voteBatch(dark, 'dark', 'inv1', 'o2'));
  });

  it('lock again when you turn it off, results included', async () => {
    await seedQuestion('ad1');
    const dark = await userDb('dark', { dark: true });
    await voteBatch(dark, 'dark', 'ad1');
    await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), 'nk_questions', 'ad1'), { total: 25 }); });
    await assertSucceeds(getDoc(doc(dark, 'nk_tallies', 'ad1')));
    await updateDoc(doc(dark, 'nk_users', 'dark'), { afterDark: false, afterDarkAt: null });
    await assertFails(getDoc(doc(dark, 'nk_questions', 'ad1')));
    await assertFails(getDoc(doc(dark, 'nk_tallies', 'ad1')));
  });

  it('a suspended account loses access even with the switch on', async () => {
    await seedQuestion('ad1');
    const s = await userDb('sus', { dark: true, suspended: true });
    await assertFails(getDoc(doc(s, 'nk_questions', 'ad1')));
  });

  it('can be made only by people who have it on, and feed ones go to review', async () => {
    const plain = await userDb('plain');
    await assertFails(createPoll(plain, 'plain', 'after_dark', true));
    await assertFails(createPoll(plain, 'plain', 'invite_only', true));
    await assertSucceeds(createPoll(plain, 'plain', 'invite_only', false)); // ordinary polls unchanged
    await assertSucceeds(createPoll(plain, 'plain', 'invite_only', undefined)); // older app versions

    const dark = await userDb('dark', { dark: true });
    await assertSucceeds(createPoll(dark, 'dark', 'after_dark', true, 1));
    await assertSucceeds(createPoll(dark, 'dark', 'invite_only', true));
    await assertFails(createPoll(dark, 'dark', 'after_dark', false, 2)); // the feed kind must carry the tag
    await assertFails(createPoll(dark, 'dark', 'public', true, 2)); // the everyone feed can't carry after-dark polls
    await assertSucceeds(createPoll(dark, 'dark', 'after_dark', true, 2));
    await assertFails(createPoll(dark, 'dark', 'after_dark', true, 3)); // shares the 2-a-day public limit
  });

  it('feed polls must start in review (status can’t be set to published)', async () => {
    const dark = await userDb('dark', { dark: true });
    const b = writeBatch(dark);
    const ref = doc(collection(dark, 'nk_questions'));
    b.set(ref, {
      title: 'Have you ever had a crush on a friend’s sibling?', titleLower: 'have you ever had a crush on a friend’s sibling?', description: null,
      categoryId: 'love', categoryName: 'Love', categoryIcon: 'heart', type: 'yes_no', options: yn, optionIds: ['o1', 'o2'],
      status: 'published', visibility: 'after_dark', afterDark: true, groupId: null,
      isOfficial: false, isPremium: false, isDaily: false, dailyDate: null, minResults: 20, insightTemplate: null,
      total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 0,
      createdAt: serverTimestamp(), publishedAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
    });
    b.set(doc(dark, 'nk_tallies', ref.id), { counts: {} });
    b.set(doc(dark, 'nk_pollAuthors', ref.id), { uid: 'dark', title: 't', createdAt: serverTimestamp() });
    b.update(doc(dark, 'nk_users', 'dark'), { pollDay: today(), pollCount: 1 });
    await assertFails(b.commit());
  });

  it('reports go to the normal moderation queue, and three pull the poll into review', async () => {
    await seedQuestion('ad1');
    for (let i = 1; i <= 3; i++) {
      const uid = `r${i}`;
      const db = await userDb(uid, { dark: true });
      const b = writeBatch(db);
      b.set(doc(db, 'nk_reports', `question_ad1_${uid}`), { uid, type: 'question', targetId: 'ad1', reason: 'sexual', status: 'open', createdAt: serverTimestamp() });
      b.update(doc(db, 'nk_questions', 'ad1'), i === 3 ? { reportCount: 3, status: 'pending_review' } : { reportCount: i });
      await assertSucceeds(b.commit());
    }
    await assertFails(getDoc(doc(await userDb('viewer', { dark: true }), 'nk_questions', 'ad1')));
    await env.withSecurityRulesDisabled(async (ctx) => {
      const r = await getDocs(query(collection(ctx.firestore(), 'nk_reports'), where('targetId', '==', 'ad1')));
      if (r.size !== 3) throw new Error(`expected 3 reports, got ${r.size}`);
    });
  });
});

describe('after-dark Ask-me links', () => {
  const IID = 'darkLINK1234';
  function makeInbox(db: Firestore, uid: string, afterDark?: boolean, iid = IID, count = 1) {
    const b = writeBatch(db);
    b.set(doc(db, 'nk_inboxes', iid), { open: true, prompt: 'What’s your boldest guess about me?', createdAt: serverTimestamp(), ...(afterDark === undefined ? {} : { afterDark }) });
    b.set(doc(db, 'nk_inboxOwners', iid), { uid, createdAt: serverTimestamp() });
    b.update(doc(db, 'nk_users', uid), { inboxDay: today(), inboxCount: count });
    return b.commit();
  }
  function send(db: Firestore, uid: string, text = 'Who was your first kiss?') {
    const sender = sha(`${uid}/${IID}`);
    const b = writeBatch(db);
    b.set(doc(db, 'nk_inboxes', IID, 'messages', `${sender}_${today()}_1`), { text, sender, status: 'new', createdAt: serverTimestamp() });
    b.set(doc(db, 'nk_inboxes', IID, 'senders', sender), { last: serverTimestamp(), day: today(), count: 1 });
    b.update(doc(db, 'nk_users', uid), { askDay: today(), askCount: 1 });
    return b.commit();
  }

  it('can be made only with After dark on', async () => {
    await assertFails(makeInbox(await userDb('plain'), 'plain', true));
    await assertSucceeds(makeInbox(await userDb('dark', { dark: true }), 'dark', true));
  });

  it('opens and takes questions only for people who have it on; the owner always sees it', async () => {
    const owner = await userDb('owner', { dark: true });
    await makeInbox(owner, 'owner', true);
    const plain = await userDb('plain');
    await assertFails(getDoc(doc(plain, 'nk_inboxes', IID)));
    await assertFails(send(plain, 'plain'));
    const dark = await userDb('dark', { dark: true });
    await assertSucceeds(getDoc(doc(dark, 'nk_inboxes', IID)));
    await assertSucceeds(send(dark, 'dark'));
    // owner turns it off: still their own link, so they can read and pause it
    await updateDoc(doc(owner, 'nk_users', 'owner'), { afterDark: false, afterDarkAt: null });
    await assertSucceeds(getDoc(doc(owner, 'nk_inboxes', IID)));
    await assertSucceeds(updateDoc(doc(owner, 'nk_inboxes', IID), { open: false }));
  });

  it('the tag can’t be changed after the link is made', async () => {
    const owner = await userDb('owner', { dark: true });
    await makeInbox(owner, 'owner', true);
    await assertFails(updateDoc(doc(owner, 'nk_inboxes', IID), { afterDark: false }));
    await makeInbox(owner, 'owner', false, 'plainLINK123', 2);
    await assertFails(updateDoc(doc(owner, 'nk_inboxes', 'plainLINK123'), { afterDark: true }));
  });

  it('ordinary links work as before for everyone', async () => {
    const owner = await userDb('owner');
    await makeInbox(owner, 'owner');
    const plain = await userDb('plain');
    await assertSucceeds(getDoc(doc(plain, 'nk_inboxes', IID)));
    await assertSucceeds(send(plain, 'plain'));
  });
});

describe('profiles and the feed stay After-dark free', () => {
  async function profile(db: Firestore, uid: string, askLinkId: string | null = null) {
    const b = writeBatch(db);
    b.set(doc(db, 'nk_profiles', pidOf(uid)), { handle: uid, name: 'Night Owl', avatarSeed: 'a1', bio: '', askLinkId, private: false, createdAt: serverTimestamp() });
    b.set(doc(db, 'nk_handles', uid), { pid: pidOf(uid) });
    return b.commit();
  }

  it('an after-dark poll or link can’t be posted to a profile or put in the bio', async () => {
    const dark = await userDb('dark', { dark: true });
    await profile(dark, 'dark');
    const inv = await createPoll(dark, 'dark', 'invite_only', true);
    await assertFails(setDoc(doc(dark, 'nk_profiles', pidOf('dark'), 'posts', inv), { kind: 'poll', title: 'Have you ever had a crush on a friend’s sibling?', ref: inv, createdAt: serverTimestamp() }));
    const plainPoll = await createPoll(dark, 'dark', 'invite_only', false);
    await assertSucceeds(setDoc(doc(dark, 'nk_profiles', pidOf('dark'), 'posts', plainPoll), { kind: 'poll', title: 'Have you ever had a crush on a friend’s sibling?', ref: plainPoll, createdAt: serverTimestamp() }));

    const b = writeBatch(dark);
    b.set(doc(dark, 'nk_inboxes', 'darkLINK1234'), { open: true, prompt: 'Confess something', afterDark: true, createdAt: serverTimestamp() });
    b.set(doc(dark, 'nk_inboxOwners', 'darkLINK1234'), { uid: 'dark', createdAt: serverTimestamp() });
    b.update(doc(dark, 'nk_users', 'dark'), { inboxDay: today(), inboxCount: 1 });
    await b.commit();
    await assertFails(setDoc(doc(dark, 'nk_profiles', pidOf('dark'), 'posts', 'ask_darkLINK1234'), { kind: 'ask', title: 'Opened an Ask me anything link', ref: 'darkLINK1234', createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(dark, 'nk_profiles', pidOf('dark')), { askLinkId: 'darkLINK1234' }));
  });
});

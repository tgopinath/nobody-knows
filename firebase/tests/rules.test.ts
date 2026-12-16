/**
 * Voting-integrity and privacy tests for the nk_* Firestore rules.
 * Run with `npm run test:rules` (starts the Firestore emulator; needs Java 11+).
 * The rules under test are the merged file that gets deployed.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  arrayUnion, doc, getDoc, getDocs, collection, increment, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
const today = () => Math.floor((Date.now() + 19_800_000) / 86_400_000);
const yn = [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }];

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nobody-knows',
    firestore: { rules: readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8180 },
  });
});
afterAll(async () => { await env?.cleanup(); });

async function seedQuestion(id: string, over: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'nk_categories', 'secrets'), { name: 'Secrets', icon: 'lock-closed', sort: 1 });
    await setDoc(doc(db, 'nk_questions', id), {
      title: 'Have you ever lied to your best friend?', titleLower: 'x', categoryId: 'secrets', categoryName: 'Secrets', categoryIcon: 'lock-closed',
      type: 'yes_no', options: yn, optionIds: ['yes', 'no'], status: 'published', visibility: 'public', groupId: null,
      isOfficial: true, isPremium: false, isDaily: false, dailyDate: null, minResults: 20, insightTemplate: null,
      total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 1, createdAt: Timestamp.now(), publishedAt: Timestamp.now(), expiresAt: null,
      ...over,
    });
    await setDoc(doc(db, 'nk_tallies', id), { counts: {} });
  });
}

async function userDb(uid: string, ready = true): Promise<Firestore> {
  const db = env.authenticatedContext(uid).firestore() as unknown as Firestore;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'nk_users', uid), {
      avatarSeed: 'x', language: 'en', accountType: 'guest', ageConfirmedAt: ready ? Timestamp.now() : null,
      createdAt: Timestamp.now(), streak: { current: 0, longest: 0, lastDay: null, total: 0 }, badges: [],
    });
  });
  return db;
}

function voteBatch(db: Firestore, uid: string, qid: string, option: string, trendSameDay = false) {
  const b = writeBatch(db);
  b.set(doc(db, 'nk_answers', `${qid}_${uid}`), { qid, uid, option, createdAt: serverTimestamp() });
  b.update(doc(db, 'nk_questions', qid), { total: increment(1), trendDay: today(), trendCount: trendSameDay ? increment(1) : 1 });
  b.update(doc(db, 'nk_tallies', qid), { [`counts.${option}`]: increment(1) });
  b.update(doc(db, 'nk_users', uid), { streak: { current: 1, longest: 1, lastDay: today(), total: 1 }, badges: arrayUnion('first_answer') });
  return b.commit();
}

async function seedVotes(qid: string, n: number, option = 'yes') {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (let i = 0; i < n; i++) await setDoc(doc(db, 'nk_answers', `${qid}_bot${i}`), { qid, uid: `bot${i}`, option, createdAt: Timestamp.now() });
    await updateDoc(doc(db, 'nk_questions', qid), { total: increment(n) });
    await updateDoc(doc(db, 'nk_tallies', qid), { [`counts.${option}`]: increment(n) });
  });
}

beforeEach(async () => { await env.clearFirestore(); });

describe('voting integrity', () => {
  it('accepts a well-formed vote', async () => {
    await seedQuestion('q1');
    await assertSucceeds(voteBatch(await userDb('alice'), 'alice', 'q1', 'yes'));
  });

  it('blocks a second vote, even for the same option', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    await voteBatch(db, 'alice', 'q1', 'yes');
    await assertFails(voteBatch(db, 'alice', 'q1', 'no'));
    await assertFails(voteBatch(db, 'alice', 'q1', 'yes', true));
  });

  it('answers cannot be edited or deleted', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    await voteBatch(db, 'alice', 'q1', 'yes');
    await assertFails(updateDoc(doc(db, 'nk_answers', 'q1_alice'), { option: 'no' }));
    await assertFails(writeBatch(db).delete(doc(db, 'nk_answers', 'q1_alice')).commit());
  });

  it('rejects a vote that does not bump the counts by exactly one', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    const b = writeBatch(db);
    b.set(doc(db, 'nk_answers', 'q1_alice'), { qid: 'q1', uid: 'alice', option: 'yes', createdAt: serverTimestamp() });
    b.update(doc(db, 'nk_questions', 'q1'), { total: increment(5), trendDay: today(), trendCount: 1 });
    b.update(doc(db, 'nk_tallies', 'q1'), { 'counts.yes': increment(5) });
    await assertFails(b.commit());
  });

  it('rejects inflating counts without casting a vote', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    await assertFails(updateDoc(doc(db, 'nk_questions', 'q1'), { total: increment(1), trendDay: today(), trendCount: 1 }));
    await assertFails(updateDoc(doc(db, 'nk_tallies', 'q1'), { 'counts.yes': increment(1) }));
  });

  it('rejects a vote counted on a different option than the answer', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    const b = writeBatch(db);
    b.set(doc(db, 'nk_answers', 'q1_alice'), { qid: 'q1', uid: 'alice', option: 'yes', createdAt: serverTimestamp() });
    b.update(doc(db, 'nk_questions', 'q1'), { total: increment(1), trendDay: today(), trendCount: 1 });
    b.update(doc(db, 'nk_tallies', 'q1'), { 'counts.no': increment(1) });
    await assertFails(b.commit());
  });

  it('rejects options that are not on the question', async () => {
    await seedQuestion('q1');
    await assertFails(voteBatch(await userDb('alice'), 'alice', 'q1', 'hacked'));
  });

  it('rejects voting as someone else', async () => {
    await seedQuestion('q1');
    const db = await userDb('alice');
    await userDb('bob');
    await assertFails(voteBatch(db, 'bob', 'q1', 'yes'));
  });

  it('requires age confirmation', async () => {
    await seedQuestion('q1');
    await assertFails(voteBatch(await userDb('kid', false), 'kid', 'q1', 'yes'));
  });

  it('rejects votes on expired or unpublished questions', async () => {
    await seedQuestion('q1', { expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    await seedQuestion('q2', { status: 'pending_review' });
    const db = await userDb('alice');
    await assertFails(voteBatch(db, 'alice', 'q1', 'yes'));
    await assertFails(voteBatch(db, 'alice', 'q2', 'yes'));
  });
});

describe('privacy', () => {
  it('nobody can read another user’s answer', async () => {
    await seedQuestion('q1');
    const alice = await userDb('alice');
    const bob = await userDb('bob');
    await voteBatch(alice, 'alice', 'q1', 'yes');
    await assertSucceeds(getDoc(doc(alice, 'nk_answers', 'q1_alice')));
    await assertFails(getDoc(doc(bob, 'nk_answers', 'q1_alice')));
    await assertFails(getDocs(query(collection(bob, 'nk_answers'), where('qid', '==', 'q1'))));
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore() as unknown as Firestore, 'nk_answers')));
  });

  it('you can check for your own answer before it exists, but not someone else’s', async () => {
    await seedQuestion('q1');
    const bob = await userDb('bob');
    await assertSucceeds(getDoc(doc(bob, 'nk_answers', 'q1_bob')));
    await assertFails(getDoc(doc(bob, 'nk_answers', 'q1_alice')));
    await assertFails(getDoc(doc(bob, 'nk_answers', 'q1_bobby')));
    await assertSucceeds(getDoc(doc(bob, 'nk_reactions', 'c1_bob')));
    await assertFails(getDoc(doc(bob, 'nk_reactions', 'c1_alice')));
  });

  it('tallies are locked until you answer', async () => {
    await seedQuestion('q1');
    await seedVotes('q1', 25);
    const bob = await userDb('bob');
    await assertFails(getDoc(doc(bob, 'nk_tallies', 'q1')));
    await voteBatch(bob, 'bob', 'q1', 'no');
    await assertSucceeds(getDoc(doc(bob, 'nk_tallies', 'q1')));
  });

  it('tallies stay hidden below the privacy threshold, even after answering', async () => {
    await seedQuestion('q1');
    await seedVotes('q1', 10);
    const bob = await userDb('bob');
    await voteBatch(bob, 'bob', 'q1', 'no');
    await assertFails(getDoc(doc(bob, 'nk_tallies', 'q1')));
  });

  it('poll and confession authors are private', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_pollAuthors', 'p1'), { uid: 'alice', title: 't', createdAt: Timestamp.now() });
      await setDoc(doc(ctx.firestore(), 'nk_confessionAuthors', 'c1'), { uid: 'alice', createdAt: Timestamp.now() });
    });
    const bob = await userDb('bob');
    await assertFails(getDoc(doc(bob, 'nk_pollAuthors', 'p1')));
    await assertFails(getDoc(doc(bob, 'nk_confessionAuthors', 'c1')));
    await assertSucceeds(getDoc(doc(await userDb('alice'), 'nk_pollAuthors', 'p1')));
  });

  it('profiles are private and suspension can’t be self-cleared', async () => {
    const alice = await userDb('alice');
    const bob = await userDb('bob');
    await assertFails(getDoc(doc(bob, 'nk_users', 'alice')));
    await assertFails(updateDoc(doc(alice, 'nk_users', 'alice'), { suspended: false }));
  });

  it('the public top stat must match the real tallies', async () => {
    await seedQuestion('q1');
    await seedVotes('q1', 15, 'yes');
    await seedVotes('q1', 5, 'no');
    const bob = await userDb('bob');
    await voteBatch(bob, 'bob', 'q1', 'no'); // 15 yes / 6 no = 21
    await assertFails(updateDoc(doc(bob, 'nk_questions', 'q1'), { topOption: 'no', topPct: 29, statTotal: 21 }));
    await assertFails(updateDoc(doc(bob, 'nk_questions', 'q1'), { topOption: 'yes', topPct: 99, statTotal: 21 }));
    await assertSucceeds(updateDoc(doc(bob, 'nk_questions', 'q1'), { topOption: 'yes', topPct: 71, statTotal: 21 }));
  });
});

describe('groups', () => {
  it('group questions are invisible to non-members', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_groups', 'g1'), { name: 'Flat', code: 'ABCDEFGH', ownerUid: 'alice', minResults: 5, memberCount: 1, createdAt: Timestamp.now() });
      await setDoc(doc(ctx.firestore(), 'nk_groups', 'g1', 'members', 'alice'), { role: 'owner', joinedAt: Timestamp.now(), code: 'ABCDEFGH', nickname: null, avatarSeed: 'x' });
    });
    await seedQuestion('gq', { visibility: 'group', groupId: 'g1', isOfficial: false, minResults: 5 });
    const outsider = await userDb('eve');
    await assertFails(getDoc(doc(outsider, 'nk_questions', 'gq')));
    await assertFails(voteBatch(outsider, 'eve', 'gq', 'yes'));
    await assertSucceeds(voteBatch(await userDb('alice'), 'alice', 'gq', 'yes'));
  });
});

describe('content rules', () => {
  async function confess(db: Firestore, uid: string, content: string, status: string) {
    const b = writeBatch(db);
    const ref = doc(collection(db, 'nk_confessions'));
    b.set(ref, { content, categoryId: null, categoryName: null, status, reactions: { relate: 0, surprised: 0, deep: 0, unexpected: 0 }, reportCount: 0, createdAt: serverTimestamp() });
    b.set(doc(db, 'nk_confessionAuthors', ref.id), { uid, createdAt: serverTimestamp() });
    b.update(doc(db, 'nk_users', uid), { confDay: today(), confCount: 1 });
    await b.commit();
    return ref.id;
  }

  it('rejects confessions with phone numbers, emails or handles', async () => {
    const db = await userDb('alice');
    await assertFails(confess(db, 'alice', 'call me on 98765 43210 tonight', 'approved'));
    await assertFails(confess(db, 'alice', 'email me at someone@example.com please', 'approved'));
    await assertFails(confess(db, 'alice', 'follow @someone_real for the tea', 'approved'));
  });

  it('forces risky confessions into review', async () => {
    const db = await userDb('alice');
    await assertFails(confess(db, 'alice', 'Sometimes I want to kill my alarm clock', 'approved'));
    await assertSucceeds(confess(db, 'alice', 'Sometimes I want to kill my alarm clock', 'pending'));
    await assertSucceeds(confess(await userDb('bob'), 'bob', 'I pretend to be busy so I can stay home.', 'approved'));
  });

  it('reactions keep counts honest', async () => {
    const author = await userDb('alice');
    const cid = await confess(author, 'alice', 'I have never read the terms and conditions.', 'approved');
    const bob = await userDb('bob');
    const b = writeBatch(bob);
    b.set(doc(bob, 'nk_reactions', `${cid}_bob`), { cid, uid: 'bob', type: 'relate' });
    b.update(doc(bob, 'nk_confessions', cid), { 'reactions.relate': increment(1) });
    await assertSucceeds(b.commit());
    await assertFails(updateDoc(doc(bob, 'nk_confessions', cid), { 'reactions.relate': increment(10) }));
  });

  it('three reports pull a confession from view', async () => {
    const author = await userDb('alice');
    const cid = await confess(author, 'alice', 'I have never read the terms and conditions.', 'approved');
    for (let i = 1; i <= 3; i++) {
      const uid = `r${i}`;
      const db = await userDb(uid);
      const b = writeBatch(db);
      b.set(doc(db, 'nk_reports', `confession_${cid}_${uid}`), { uid, type: 'confession', targetId: cid, reason: 'spam', status: 'open', createdAt: serverTimestamp() });
      b.update(doc(db, 'nk_confessions', cid), i === 3 ? { reportCount: 3, status: 'under_review' } : { reportCount: i });
      await assertSucceeds(b.commit());
    }
    await assertFails(getDoc(doc(await userDb('viewer'), 'nk_confessions', cid)));
  });

  it('limits free users to two public polls a day and keeps them in review', async () => {
    await seedQuestion('seed');
    const db = await userDb('alice');
    const make = async (n: number) => {
      const b = writeBatch(db);
      const ref = doc(collection(db, 'nk_questions'));
      b.set(ref, {
        title: `Do you sniff new books when you open them ${n}?`, titleLower: `do you sniff new books when you open them ${n}?`, description: null,
        categoryId: 'secrets', categoryName: 'Secrets', categoryIcon: 'lock-closed', type: 'yes_no',
        options: [{ id: 'o1', label: 'Yes' }, { id: 'o2', label: 'No' }], optionIds: ['o1', 'o2'], status: 'pending_review', visibility: 'public', groupId: null,
        isOfficial: false, isPremium: false, isDaily: false, dailyDate: null, minResults: 20, insightTemplate: null,
        total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 0,
        createdAt: serverTimestamp(), publishedAt: null, expiresAt: Timestamp.fromMillis(Date.now() + 86_400_000),
      });
      b.set(doc(db, 'nk_tallies', ref.id), { counts: {} });
      b.set(doc(db, 'nk_pollAuthors', ref.id), { uid: 'alice', title: 't', createdAt: serverTimestamp() });
      b.update(doc(db, 'nk_users', 'alice'), { pollDay: today(), pollCount: n });
      await b.commit();
      return ref.id;
    };
    const id = await make(1);
    await assertSucceeds(make(2));
    await assertFails(make(3));
    await assertFails(getDoc(doc(await userDb('bob'), 'nk_questions', id))); // pending review: hidden from others
  });
});

describe('anonymous question links', () => {
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  const IID = 'abcDEF123456';

  async function makeInbox(db: Firestore, uid: string, iid = IID) {
    const b = writeBatch(db);
    b.set(doc(db, 'nk_inboxes', iid), { open: true, prompt: 'Ask me anything', createdAt: serverTimestamp() });
    b.set(doc(db, 'nk_inboxOwners', iid), { uid, createdAt: serverTimestamp() });
    b.update(doc(db, 'nk_users', uid), { inboxDay: today(), inboxCount: 1 });
    return b.commit();
  }

  async function send(db: Firestore, uid: string, text: string, opts: { count?: number; status?: string; sender?: string; askCount?: number } = {}) {
    const sender = opts.sender ?? sha(`${uid}/${IID}`);
    const count = opts.count ?? 1;
    const b = writeBatch(db);
    b.set(doc(db, 'nk_inboxes', IID, 'messages', `${sender}_${today()}_${count}`), { text, sender, status: opts.status ?? 'new', createdAt: serverTimestamp() });
    b.set(doc(db, 'nk_inboxes', IID, 'senders', sender), { last: serverTimestamp(), day: today(), count });
    b.update(doc(db, 'nk_users', uid), { askDay: today(), askCount: opts.askCount ?? 1 });
    return b.commit();
  }

  /** Pretend the sender's last message was a minute ago. */
  async function ageSender(uid: string, count: number) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_inboxes', IID, 'senders', sha(`${uid}/${IID}`)), { last: Timestamp.fromMillis(Date.now() - 60_000), day: today(), count });
    });
  }

  it('lets the owner create a link and keeps the owner private', async () => {
    const alice = await userDb('alice');
    await assertSucceeds(makeInbox(alice, 'alice'));
    const bob = await userDb('bob');
    await assertSucceeds(getDoc(doc(bob, 'nk_inboxes', IID)));
    await assertFails(getDoc(doc(bob, 'nk_inboxOwners', IID)));
    await assertFails(getDocs(collection(bob, 'nk_inboxes')));
  });

  it('delivers a message only to the owner', async () => {
    await makeInbox(await userDb('alice'), 'alice');
    const bob = await userDb('bob');
    await assertSucceeds(send(bob, 'bob', 'What is your guilty pleasure song?'));
    const alice = env.authenticatedContext('alice').firestore() as unknown as Firestore;
    await assertSucceeds(getDocs(collection(alice, 'nk_inboxes', IID, 'messages')));
    await assertFails(getDocs(collection(bob, 'nk_inboxes', IID, 'messages')));
    await assertFails(getDocs(collection(await userDb('carol'), 'nk_inboxes', IID, 'messages')));
  });

  it('rate-limits a sender and rejects a forged sender id', async () => {
    await makeInbox(await userDb('alice'), 'alice');
    const bob = await userDb('bob');
    await assertSucceeds(send(bob, 'bob', 'First question for you'));
    await assertFails(send(bob, 'bob', 'Second question straight away', { count: 2, askCount: 2 }));
    await ageSender('bob', 1);
    await assertSucceeds(send(bob, 'bob', 'Second question a minute later', { count: 2, askCount: 2 }));
    await ageSender('bob', 10);
    await assertFails(send(bob, 'bob', 'Eleventh question today', { count: 11, askCount: 3 }));
    const carol = await userDb('carol');
    await assertFails(send(carol, 'carol', 'Pretending to be someone else', { sender: sha(`dave/${IID}`) }));
  });

  it('blocks personal details, holds risky wording, honours blocks and closed links', async () => {
    const aliceDb = await userDb('alice');
    await makeInbox(aliceDb, 'alice');
    const bob = await userDb('bob');
    await assertFails(send(bob, 'bob', 'text me on 98765 43210'));
    await assertFails(send(bob, 'bob', 'I want to kill my alarm clock'));
    await assertSucceeds(send(bob, 'bob', 'I want to kill my alarm clock', { status: 'held' }));
    await assertSucceeds(setDoc(doc(aliceDb, 'nk_inboxes', IID, 'blocked', sha(`bob/${IID}`)), { createdAt: serverTimestamp() }));
    await ageSender('bob', 1);
    await assertFails(send(bob, 'bob', 'Can you still hear me?', { count: 2, askCount: 2 }));
    await assertSucceeds(updateDoc(doc(aliceDb, 'nk_inboxes', IID), { open: false }));
    await assertFails(send(await userDb('carol'), 'carol', 'Is anyone there?'));
  });

  it('lets the owner report a message', async () => {
    await makeInbox(await userDb('alice'), 'alice');
    const bob = await userDb('bob');
    await send(bob, 'bob', 'Something nasty here');
    const alice = env.authenticatedContext('alice').firestore() as unknown as Firestore;
    const mid = `${sha(`bob/${IID}`)}_${today()}_1`;
    const b = writeBatch(alice);
    b.set(doc(alice, 'nk_reports', `message_${IID}~${mid}_alice`), { uid: 'alice', type: 'message', targetId: `${IID}~${mid}`, reason: 'harassment', status: 'open', createdAt: serverTimestamp() });
    b.update(doc(alice, 'nk_inboxes', IID, 'messages', mid), { status: 'reported' });
    await assertSucceeds(b.commit());
  });
});

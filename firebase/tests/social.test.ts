/**
 * Rules tests for public profiles, follows, the feed, blocks, private chats and
 * anonymous "reply privately" threads. Run with `npm run test:rules`.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
  arrayUnion, type Firestore,
} from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const pidOf = (uid: string) => sha(`${uid}/nk-profile`);
const today = () => Math.floor((Date.now() + 19_800_000) / 86_400_000);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nobody-knows',
    firestore: { rules: readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8180 },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

async function userDb(uid: string, ready = true): Promise<Firestore> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'nk_users', uid), {
      avatarSeed: 'x', language: 'en', accountType: 'guest', ageConfirmedAt: ready ? Timestamp.now() : null,
      createdAt: Timestamp.now(), streak: { current: 0, longest: 0, lastDay: null, total: 0 }, badges: [],
    });
  });
  return env.authenticatedContext(uid).firestore() as unknown as Firestore;
}

type ProfileOver = Partial<{ private: boolean; bio: string; askLinkId: string | null; name: string; extra: Record<string, unknown> }>;
function makeProfile(db: Firestore, uid: string, handle: string, over: ProfileOver = {}, asPid = pidOf(uid)) {
  const b = writeBatch(db);
  b.set(doc(db, 'nk_profiles', asPid), {
    handle, name: over.name ?? 'Night Owl', avatarSeed: 'a1', bio: over.bio ?? 'Here for the honest answers', askLinkId: over.askLinkId ?? null,
    private: over.private ?? false, createdAt: serverTimestamp(), ...(over.extra ?? {}),
  });
  b.set(doc(db, 'nk_handles', handle), { pid: asPid });
  return b.commit();
}

async function person(uid: string, opts: ProfileOver = {}) {
  const db = await userDb(uid);
  await makeProfile(db, uid, uid, opts);
  return db;
}

function follow(db: Firestore, from: string, to: string, status: 'accepted' | 'pending' = 'accepted', halves: 'both' | 'followers' | 'following' = 'both') {
  const b = writeBatch(db);
  if (halves !== 'following') b.set(doc(db, 'nk_profiles', pidOf(to), 'followers', pidOf(from)), { status, createdAt: serverTimestamp() });
  if (halves !== 'followers') b.set(doc(db, 'nk_profiles', pidOf(from), 'following', pidOf(to)), { status, createdAt: serverTimestamp() });
  return b.commit();
}
function accept(db: Firestore, owner: string, follower: string) {
  const b = writeBatch(db);
  b.update(doc(db, 'nk_profiles', pidOf(owner), 'followers', pidOf(follower)), { status: 'accepted' });
  b.update(doc(db, 'nk_profiles', pidOf(follower), 'following', pidOf(owner)), { status: 'accepted' });
  return b.commit();
}
function unfollow(db: Firestore, from: string, to: string) {
  const b = writeBatch(db);
  b.delete(doc(db, 'nk_profiles', pidOf(to), 'followers', pidOf(from)));
  b.delete(doc(db, 'nk_profiles', pidOf(from), 'following', pidOf(to)));
  return b.commit();
}
function block(db: Firestore, a: string, b: string) {
  const w = writeBatch(db);
  w.set(doc(db, 'nk_profiles', pidOf(a), 'blocked', pidOf(b)), { createdAt: serverTimestamp() });
  w.delete(doc(db, 'nk_profiles', pidOf(a), 'followers', pidOf(b)));
  w.delete(doc(db, 'nk_profiles', pidOf(b), 'following', pidOf(a)));
  w.delete(doc(db, 'nk_profiles', pidOf(b), 'followers', pidOf(a)));
  w.delete(doc(db, 'nk_profiles', pidOf(a), 'following', pidOf(b)));
  return w.commit();
}
async function mutual(a: string, b: string) {
  const [da, db] = [await person(a), await person(b)];
  await follow(da, a, b);
  await follow(db, b, a);
  return [da, db] as const;
}

const chatId = (a: string, b: string) => [pidOf(a), pidOf(b)].sort().join('_');
let n = 0;
function sendChat(db: Firestore, from: string, to: string, text: string, create = false, mid = `m${++n}`) {
  const cid = chatId(from, to);
  const w = writeBatch(db);
  if (create) {
    w.set(doc(db, 'nk_chats', cid), {
      members: [pidOf(from), pidOf(to)].sort(), createdAt: serverTimestamp(), lastAt: serverTimestamp(),
      lastFrom: pidOf(from), lastId: mid, read: {}, cleared: {},
    });
  } else {
    w.update(doc(db, 'nk_chats', cid), { lastAt: serverTimestamp(), lastFrom: pidOf(from), lastId: mid });
  }
  w.set(doc(db, 'nk_chats', cid, 'messages', mid), { from: pidOf(from), text, createdAt: serverTimestamp(), hiddenFor: [] });
  return w.commit().then(() => mid);
}

describe('profiles', () => {
  it('creates your own profile with a unique handle', async () => {
    const alice = await userDb('alice');
    await assertSucceeds(makeProfile(alice, 'alice', 'alice'));
    const bob = await userDb('bob');
    await assertFails(makeProfile(bob, 'bob', 'alice')); // handle taken
    await assertSucceeds(makeProfile(bob, 'bob', 'bob_2'));
    await assertSucceeds(getDoc(doc(bob, 'nk_handles', 'alice')));
    await assertSucceeds(getDoc(doc(bob, 'nk_profiles', pidOf('alice'))));
  });

  it('can’t create a profile for someone else, or without a handle claim, or before the age check', async () => {
    const alice = await userDb('alice');
    await assertFails(makeProfile(alice, 'alice', 'bobby', {}, pidOf('bob')));
    await assertFails(setDoc(doc(alice, 'nk_profiles', pidOf('alice')), {
      handle: 'alice', name: 'Alice', avatarSeed: 'a1', bio: '', askLinkId: null, private: false, createdAt: serverTimestamp(),
    }));
    await assertFails(makeProfile(await userDb('kid', false), 'kid', 'kiddo'));
  });

  it('rejects personal details in the bio, stored counts and unknown fields', async () => {
    const alice = await userDb('alice');
    await assertFails(makeProfile(alice, 'alice', 'alice', { bio: 'dm me @alice_real' }));
    await assertFails(makeProfile(alice, 'alice', 'alice', { bio: 'call 98765 43210' }));
    await assertFails(makeProfile(alice, 'alice', 'alice', { extra: { followerCount: 10000 } }));
    await assertFails(makeProfile(alice, 'alice', 'alice', { extra: { uid: 'alice' } }));
  });

  it('only shows an ask link you own', async () => {
    const alice = await userDb('alice');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_inboxes', 'aliceLink001'), { open: true, prompt: 'Ask me', createdAt: Timestamp.now() });
      await setDoc(doc(ctx.firestore(), 'nk_inboxOwners', 'aliceLink001'), { uid: 'alice', createdAt: Timestamp.now() });
    });
    const bob = await userDb('bob');
    await assertFails(makeProfile(bob, 'bob', 'bob', { askLinkId: 'aliceLink001' }));
    await assertSucceeds(makeProfile(alice, 'alice', 'alice', { askLinkId: 'aliceLink001' }));
  });

  it('changing your handle frees the old one; nobody else can edit your profile', async () => {
    const alice = await person('alice');
    const b = writeBatch(alice);
    b.update(doc(alice, 'nk_profiles', pidOf('alice')), { handle: 'alice_new' });
    b.set(doc(alice, 'nk_handles', 'alice_new'), { pid: pidOf('alice') });
    b.delete(doc(alice, 'nk_handles', 'alice'));
    await assertSucceeds(b.commit());
    const bob = await userDb('bob');
    await assertSucceeds(makeProfile(bob, 'bob', 'alice'));
    await assertFails(updateDoc(doc(bob, 'nk_profiles', pidOf('alice')), { bio: 'hacked' }));
    await assertFails(deleteDoc(doc(bob, 'nk_handles', 'alice_new')));
  });

  it('profiles can’t be browsed or listed, only opened by handle', async () => {
    await person('alice');
    const bob = await person('bob');
    await assertFails(getDocs(collection(bob, 'nk_profiles')));
    await assertFails(getDocs(collection(bob, 'nk_handles')));
  });

  it('no social doc carries an account id', async () => {
    const alice = await userDb('alice');
    const bob = await userDb('bob');
    await makeProfile(alice, 'alice', 'night_owl');
    await makeProfile(bob, 'bob', 'early_bird');
    await follow(alice, 'alice', 'bob');
    await follow(bob, 'bob', 'alice');
    await sendChat(alice, 'alice', 'bob', 'hi', true);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const fs = ctx.firestore();
      const docs = [
        await getDoc(doc(fs, 'nk_profiles', pidOf('alice'))),
        await getDoc(doc(fs, 'nk_handles', 'night_owl')),
        await getDoc(doc(fs, 'nk_profiles', pidOf('bob'), 'followers', pidOf('alice'))),
        await getDoc(doc(fs, 'nk_chats', chatId('alice', 'bob'))),
      ];
      for (const d of docs) expect(JSON.stringify({ id: d.ref.path, ...d.data() })).not.toMatch(/alice"|bob"|\/alice|\/bob|_alice|_bob/);
    });
  });
});

describe('follows', () => {
  it('following a public profile is accepted straight away and needs both halves', async () => {
    const alice = await person('alice');
    await person('bob');
    await assertFails(follow(alice, 'alice', 'bob', 'accepted', 'followers'));
    await assertFails(follow(alice, 'alice', 'bob', 'accepted', 'following'));
    await assertFails(follow(alice, 'alice', 'bob', 'pending'));
    await assertSucceeds(follow(alice, 'alice', 'bob'));
  });

  it('a private profile gets a request that only its owner can approve', async () => {
    const alice = await person('alice');
    const bob = await person('bob', { private: true });
    await assertFails(follow(alice, 'alice', 'bob', 'accepted'));
    await assertSucceeds(follow(alice, 'alice', 'bob', 'pending'));
    await assertFails(accept(alice, 'bob', 'alice')); // can't approve yourself
    await assertSucceeds(accept(bob, 'bob', 'alice'));
  });

  it('you can’t follow on someone else’s behalf or edit their follow docs', async () => {
    const alice = await person('alice');
    await person('bob');
    const carol = await person('carol');
    await assertFails(follow(carol, 'alice', 'bob'));
    await follow(alice, 'alice', 'bob');
    await assertFails(updateDoc(doc(carol, 'nk_profiles', pidOf('bob'), 'followers', pidOf('alice')), { status: 'pending' }));
    await assertFails(unfollow(carol, 'alice', 'bob'));
    await assertFails(setDoc(doc(carol, 'nk_profiles', pidOf('bob'), 'followers', pidOf('ghost1')), { status: 'accepted', createdAt: serverTimestamp() }));
  });

  it('unfollow and remove-follower must remove both halves', async () => {
    const alice = await person('alice');
    const bob = await person('bob');
    await follow(alice, 'alice', 'bob');
    await assertFails(deleteDoc(doc(alice, 'nk_profiles', pidOf('bob'), 'followers', pidOf('alice'))));
    await assertSucceeds(unfollow(alice, 'alice', 'bob'));
    await follow(alice, 'alice', 'bob');
    await assertSucceeds(unfollow(bob, 'alice', 'bob')); // bob removes a follower
  });

  it('counts come from the docs and match what was really written', async () => {
    const bob = await person('bob');
    for (const u of ['fan1', 'fan2', 'fan3']) await follow(await person(u), u, 'bob');
    const viewer = await person('viewer');
    const c = await getCountFromServer(query(collection(viewer, 'nk_profiles', pidOf('bob'), 'followers'), where('status', '==', 'accepted')));
    expect(c.data().count).toBe(3);
    await assertFails(updateDoc(doc(bob, 'nk_profiles', pidOf('bob')), { followerCount: 5000 }));
  });

  it('private profiles hide their lists and posts from everyone but approved followers', async () => {
    const bob = await person('bob', { private: true });
    const alice = await person('alice');
    const outsider = await person('eve');
    await follow(alice, 'alice', 'bob', 'pending');
    const followers = query(collection(outsider, 'nk_profiles', pidOf('bob'), 'followers'), where('status', '==', 'accepted'));
    await assertFails(getDocs(followers));
    await assertFails(getDocs(collection(outsider, 'nk_profiles', pidOf('bob'), 'posts')));
    const asAlice = query(collection(alice, 'nk_profiles', pidOf('bob'), 'following'), where('status', '==', 'accepted'));
    await assertFails(getDocs(asAlice)); // still pending
    await accept(bob, 'bob', 'alice');
    await assertSucceeds(getDocs(asAlice));
    await assertSucceeds(getDocs(collection(alice, 'nk_profiles', pidOf('bob'), 'posts')));
    // the owner sees pending requests; nobody else does
    await follow(outsider, 'eve', 'bob', 'pending');
    await assertSucceeds(getDocs(query(collection(bob, 'nk_profiles', pidOf('bob'), 'followers'), where('status', '==', 'pending'))));
    await assertFails(getDocs(query(collection(alice, 'nk_profiles', pidOf('bob'), 'followers'), where('status', '==', 'pending'))));
  });
});

describe('blocks', () => {
  it('a blocked person can’t see the profile, follow, or read lists', async () => {
    const alice = await person('alice');
    const bob = await person('bob');
    await follow(bob, 'bob', 'alice');
    await assertSucceeds(block(alice, 'alice', 'bob'));
    await assertFails(getDoc(doc(bob, 'nk_profiles', pidOf('alice'))));
    await assertFails(follow(bob, 'bob', 'alice'));
    await assertFails(follow(alice, 'alice', 'bob')); // the blocker can't follow either
    await assertFails(getDocs(query(collection(bob, 'nk_profiles', pidOf('alice'), 'followers'), where('status', '==', 'accepted'))));
    await assertSucceeds(getDoc(doc(await person('carol'), 'nk_profiles', pidOf('alice'))));
  });

  it('block lists are private to their owner', async () => {
    const alice = await person('alice');
    const bob = await person('bob');
    await block(alice, 'alice', 'bob');
    await assertSucceeds(getDocs(collection(alice, 'nk_profiles', pidOf('alice'), 'blocked')));
    await assertFails(getDoc(doc(bob, 'nk_profiles', pidOf('alice'), 'blocked', pidOf('bob'))));
    await assertFails(setDoc(doc(bob, 'nk_profiles', pidOf('alice'), 'blocked', pidOf('carol')), { createdAt: serverTimestamp() }));
  });

  it('profiles can be reported', async () => {
    await person('alice');
    const bob = await person('bob');
    const target = pidOf('alice');
    await assertSucceeds(setDoc(doc(bob, 'nk_reports', `profile_${target}_bob`), { uid: 'bob', type: 'profile', targetId: target, reason: 'harassment', status: 'open', createdAt: serverTimestamp() }));
    await assertFails(getDoc(doc(await person('carol'), 'nk_reports', `profile_${target}_bob`)));
  });
});

describe('feed posts', () => {
  async function seedPoll(id: string, author: string, status = 'published') {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_questions', id), { title: 'Do you reread old texts?', status, visibility: 'invite_only', minResults: 20, total: 0 });
      await setDoc(doc(ctx.firestore(), 'nk_pollAuthors', id), { uid: author, title: 'x', createdAt: Timestamp.now() });
    });
  }
  const post = (db: Firestore, uid: string, id: string, title = 'Do you reread old texts?') =>
    setDoc(doc(db, 'nk_profiles', pidOf(uid), 'posts', id), { kind: 'poll', title, ref: id, createdAt: serverTimestamp() });

  it('only the poll’s author can put it on their profile, with its real title', async () => {
    const alice = await person('alice');
    const bob = await person('bob');
    await seedPoll('p1', 'alice');
    await seedPoll('p2', 'alice', 'pending_review');
    await assertFails(post(bob, 'bob', 'p1')); // not bob's poll
    await assertFails(post(alice, 'alice', 'p1', 'Something else entirely'));
    await assertFails(post(alice, 'alice', 'p2', 'Do you reread old texts?')); // not live yet
    await assertSucceeds(post(alice, 'alice', 'p1'));
    await assertSucceeds(getDocs(collection(bob, 'nk_profiles', pidOf('alice'), 'posts'))); // public profile
  });

  it('ask-link posts need a link you own', async () => {
    const alice = await person('alice');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'nk_inboxOwners', 'aliceLink001'), { uid: 'alice', createdAt: Timestamp.now() });
    });
    const bob = await person('bob');
    const ask = (db: Firestore, uid: string) =>
      setDoc(doc(db, 'nk_profiles', pidOf(uid), 'posts', 'ask_aliceLink001'), { kind: 'ask', title: 'Ask me anything', ref: 'aliceLink001', createdAt: serverTimestamp() });
    await assertFails(ask(bob, 'bob'));
    await assertSucceeds(ask(alice, 'alice'));
  });
});

describe('private chats', () => {
  it('mutual followers can start a chat and only they can read it', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    await assertSucceeds(sendChat(alice, 'alice', 'bob', 'hey you', true));
    await assertSucceeds(sendChat(bob, 'bob', 'alice', 'hey back'));
    const cid = chatId('alice', 'bob');
    await assertSucceeds(getDocs(collection(bob, 'nk_chats', cid, 'messages')));
    await assertSucceeds(getDocs(query(collection(alice, 'nk_chats'), where('members', 'array-contains', pidOf('alice')))));
    const eve = await person('eve');
    await assertFails(getDoc(doc(eve, 'nk_chats', cid)));
    await assertFails(getDocs(collection(eve, 'nk_chats', cid, 'messages')));
    await assertFails(getDocs(query(collection(eve, 'nk_chats'), where('members', 'array-contains', pidOf('alice')))));
  });

  it('a one-way follow or a pending request is not enough', async () => {
    const alice = await person('alice');
    const bob = await person('bob', { private: true });
    await follow(alice, 'alice', 'bob', 'pending');
    await follow(bob, 'bob', 'alice');
    await assertFails(sendChat(alice, 'alice', 'bob', 'let me in', true));
    await assertFails(sendChat(bob, 'bob', 'alice', 'hi', true));
    const carol = await person('carol');
    await follow(carol, 'carol', 'alice');
    await assertFails(sendChat(carol, 'carol', 'alice', 'one way', true));
  });

  it('outsiders can’t post or forge the sender, and messages can’t be edited or deleted', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    const mid = await sendChat(alice, 'alice', 'bob', 'first', true);
    const eve = await person('eve');
    await assertFails(sendChat(eve, 'eve', 'alice', 'sneaky'));
    const cid = chatId('alice', 'bob');
    const w = writeBatch(bob);
    w.update(doc(bob, 'nk_chats', cid), { lastAt: serverTimestamp(), lastFrom: pidOf('alice'), lastId: 'forged' });
    w.set(doc(bob, 'nk_chats', cid, 'messages', 'forged'), { from: pidOf('alice'), text: 'I never said this', createdAt: serverTimestamp(), hiddenFor: [] });
    await assertFails(w.commit());
    await assertFails(updateDoc(doc(bob, 'nk_chats', cid, 'messages', mid), { text: 'edited' }));
    await assertFails(deleteDoc(doc(bob, 'nk_chats', cid, 'messages', mid)));
  });

  it('read state: you can only mark your own side as read', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    await sendChat(alice, 'alice', 'bob', 'ping', true);
    const cid = chatId('alice', 'bob');
    await assertSucceeds(updateDoc(doc(bob, 'nk_chats', cid), { [`read.${pidOf('bob')}`]: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'nk_chats', cid), { [`read.${pidOf('alice')}`]: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob, 'nk_chats', cid), { [`read.${pidOf('bob')}`]: Timestamp.fromMillis(Date.now() + 86_400_000) }));
    await assertFails(updateDoc(doc(bob, 'nk_chats', cid), { members: [pidOf('bob'), pidOf('eve')].sort() }));
  });

  it('delete for me hides a message for you only', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    const mid = await sendChat(alice, 'alice', 'bob', 'oops', true);
    const cid = chatId('alice', 'bob');
    await assertFails(updateDoc(doc(bob, 'nk_chats', cid, 'messages', mid), { hiddenFor: arrayUnion(pidOf('alice')) }));
    await assertSucceeds(updateDoc(doc(bob, 'nk_chats', cid, 'messages', mid), { hiddenFor: arrayUnion(pidOf('bob')) }));
    await assertSucceeds(updateDoc(doc(alice, 'nk_chats', cid), { [`cleared.${pidOf('alice')}`]: serverTimestamp() }));
  });

  it('a block ends the chat for both sides', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    await sendChat(alice, 'alice', 'bob', 'hi', true);
    // follow docs stay in place here, so the block alone has to stop the chat
    await setDoc(doc(alice, 'nk_profiles', pidOf('alice'), 'blocked', pidOf('bob')), { createdAt: serverTimestamp() });
    await assertFails(sendChat(bob, 'bob', 'alice', 'why?'));
    await assertFails(sendChat(alice, 'alice', 'bob', 'bye'));
    await assertFails(getDocs(collection(bob, 'nk_chats', chatId('alice', 'bob'), 'messages')));
    await assertFails(getDoc(doc(bob, 'nk_chats', chatId('alice', 'bob'))));
  });

  it('unfollowing stops new messages', async () => {
    const [alice, bob] = await mutual('alice', 'bob');
    await sendChat(alice, 'alice', 'bob', 'hi', true);
    await unfollow(bob, 'bob', 'alice');
    await assertFails(sendChat(alice, 'alice', 'bob', 'still there?'));
  });

  it('chat ids must be the two sorted members', async () => {
    const [alice] = await mutual('alice', 'bob');
    await person('eve');
    const w = writeBatch(alice);
    w.set(doc(alice, 'nk_chats', `${pidOf('alice')}_${pidOf('eve')}`), {
      members: [pidOf('alice'), pidOf('bob')].sort(), createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastFrom: null, lastId: null, read: {}, cleared: {},
    });
    await assertFails(w.commit());
  });
});

describe('reply privately to an anonymous question', () => {
  const IID = 'abcDEF123456';
  const S = (uid: string) => sha(`${uid}/${IID}`);

  async function setup() {
    const owner = await userDb('olive');
    const sender = await userDb('sam');
    await env.withSecurityRulesDisabled(async (ctx) => {
      const fs = ctx.firestore();
      await setDoc(doc(fs, 'nk_inboxes', IID), { open: true, prompt: 'Ask me', createdAt: Timestamp.now() });
      await setDoc(doc(fs, 'nk_inboxOwners', IID), { uid: 'olive', createdAt: Timestamp.now() });
      await setDoc(doc(fs, 'nk_inboxes', IID, 'messages', `${S('sam')}_${today()}_1`), { text: 'What do you regret?', sender: S('sam'), status: 'new', createdAt: Timestamp.now() });
    });
    return { owner, sender, sid: S('sam'), source: `${S('sam')}_${today()}_1` };
  }
  let k = 0;
  function open(db: Firestore, sid: string, source: string, quote = 'What do you regret?') {
    const mid = `t${++k}`;
    const w = writeBatch(db);
    w.set(doc(db, 'nk_inboxes', IID, 'threads', sid), { open: true, quote, source, createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastFrom: 'owner', lastId: mid });
    w.set(doc(db, 'nk_inboxes', IID, 'threads', sid, 'messages', mid), { from: 'owner', text: 'Honestly? Not much.', createdAt: serverTimestamp() });
    return w.commit();
  }
  function reply(db: Firestore, sid: string, from: 'owner' | 'sender', text: string) {
    const mid = `t${++k}`;
    const w = writeBatch(db);
    w.update(doc(db, 'nk_inboxes', IID, 'threads', sid), { lastAt: serverTimestamp(), lastFrom: from, lastId: mid });
    w.set(doc(db, 'nk_inboxes', IID, 'threads', sid, 'messages', mid), { from, text, createdAt: serverTimestamp() });
    return w.commit();
  }

  it('the owner opens a thread; only the real sender can read and reply', async () => {
    const { owner, sender, sid, source } = await setup();
    await assertSucceeds(open(owner, sid, source));
    await assertSucceeds(getDoc(doc(sender, 'nk_inboxes', IID, 'threads', sid)));
    await assertSucceeds(getDocs(collection(sender, 'nk_inboxes', IID, 'threads', sid, 'messages')));
    await assertSucceeds(reply(sender, sid, 'sender', 'Fair enough!'));
    await assertSucceeds(reply(owner, sid, 'owner', 'Thanks for asking'));
    const eve = await userDb('eve');
    await assertFails(getDoc(doc(eve, 'nk_inboxes', IID, 'threads', sid)));
    await assertFails(getDocs(collection(eve, 'nk_inboxes', IID, 'threads', sid, 'messages')));
    await assertFails(reply(eve, sid, 'sender', 'pretending'));
    await assertFails(getDocs(collection(sender, 'nk_inboxes', IID, 'threads'))); // senders can't browse threads
  });

  it('only the owner can open one, only about a question that sender sent, quoted exactly', async () => {
    const { owner, sender, sid, source } = await setup();
    await assertFails(open(sender, sid, source));
    await assertFails(open(owner, S('someone'), source));
    await assertFails(open(owner, sid, source, 'Edited quote'));
    await assertFails(open(owner, sid, `${sid}_${today()}_9`)); // no such question
  });

  it('the sender can’t impersonate the owner; personal details are blocked from the sender', async () => {
    const { owner, sender, sid, source } = await setup();
    await open(owner, sid, source);
    await assertFails(reply(sender, sid, 'owner', 'I am the owner now'));
    await assertFails(reply(sender, sid, 'sender', 'add me @sam_real'));
  });

  it('closing or blocking ends the thread', async () => {
    const { owner, sender, sid, source } = await setup();
    await open(owner, sid, source);
    await assertSucceeds(updateDoc(doc(sender, 'nk_inboxes', IID, 'threads', sid), { open: false }));
    await assertFails(reply(owner, sid, 'owner', 'hello?'));
    await assertFails(updateDoc(doc(owner, 'nk_inboxes', IID, 'threads', sid), { open: true }));

    await env.clearFirestore();
    const again = await setup();
    await open(again.owner, again.sid, again.source);
    await setDoc(doc(again.owner, 'nk_inboxes', IID, 'blocked', again.sid), { createdAt: serverTimestamp() });
    await assertFails(reply(again.sender, again.sid, 'sender', 'still here'));
    await assertFails(getDocs(collection(again.sender, 'nk_inboxes', IID, 'threads', again.sid, 'messages')));
  });

  it('a blocked sender can’t be pulled into a new thread', async () => {
    const { owner, sid, source } = await setup();
    await setDoc(doc(owner, 'nk_inboxes', IID, 'blocked', sid), { createdAt: serverTimestamp() });
    await assertFails(open(owner, sid, source));
  });
});

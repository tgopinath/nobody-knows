/**
 * Public profiles, follows, the friends feed, blocks and private chats.
 *
 * Every social doc is keyed by a public profile id (pid) = sha256("<uid>/nk-profile"),
 * which the Firestore rules compute too. The account id never appears in any of
 * them, so nobody can match a follower against the anonymous sender hashes on an
 * "Ask me" link. Follower counts are counted from the docs, never stored.
 * firebase/nk.rules enforces everything here again.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import {
  arrayUnion, collection, doc, getCountFromServer, getDoc, getDocs, limit as qLimit, orderBy, query, serverTimestamp,
  Timestamp, where, writeBatch, type DocumentData, type DocumentSnapshot,
} from 'firebase/firestore';
import { auth, C, db } from './firebase';
import { senderId } from './inbox';
import { hasPII } from './rules-mirror';

export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
export const NAME_RE = /^[A-Za-z0-9 _.-]{2,24}$/;
export const BIO_MAX = 150;
export const CHAT_MAX = 1000;
export const THREAD_MAX = 500;

/** Avatars people can pick: the app's existing gradient-and-icon avatars, no faces. */
export const AVATAR_SEEDS = (() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; out.length < 10 && i < 2000; i++) {
    const seed = `av${i.toString(36)}`;
    const n = [...seed].reduce((a, ch) => a + ch.charCodeAt(0), 0);
    const key = `${n % 6}-${(n >> 2) % 6}`;
    if (!seen.has(key)) { seen.add(key); out.push(seed); }
  }
  return out;
})();

export type PublicProfile = {
  pid: string; handle: string; name: string; avatar_seed: string; bio: string; ask_link_id: string | null; private: boolean;
};
export type FollowState = 'none' | 'pending' | 'accepted';
export type Relationship = { following: FollowState; followsMe: FollowState; blockedByMe: boolean };
export type FeedItem = { id: string; kind: 'poll' | 'ask'; title: string; ref: string; created_at: string; author: PublicProfile };
export type Chat = { id: string; other: string; last_at: string; last_from: string | null; unread: boolean; cleared_at: string | null; read_by_other_at: string | null };
export type ChatMessage = { id: string; from: string; text: string; created_at: string; hidden: boolean };
export type AnonThread = {
  iid: string; sid: string; role: 'owner' | 'sender'; open: boolean; quote: string; last_at: string; last_from: 'owner' | 'sender'; unread: boolean;
};
export type ThreadMessage = { id: string; from: 'owner' | 'sender'; text: string; created_at: string };

const iso = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : new Date().toISOString());
const isoOrNull = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : null);
const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';
const uid = () => {
  const u = auth.currentUser;
  if (!u) throw new Error('not_authenticated');
  return u.uid;
};

let pidCache: { uid: string; pid: string } | null = null;
/** Same value the rules compute: sha256("<uid>/nk-profile") in lower-case hex. */
export async function myPid(): Promise<string> {
  const u = uid();
  if (pidCache?.uid === u) return pidCache.pid;
  const pid = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${u}/nk-profile`)).toLowerCase();
  pidCache = { uid: u, pid };
  return pid;
}

const profileRef = (pid: string) => doc(db, C.profiles, pid);
const sub = (pid: string, name: 'followers' | 'following' | 'blocked' | 'posts', id: string) => doc(db, C.profiles, pid, name, id);
export const chatIdFor = (a: string, b: string) => [a, b].sort().join('_');

function toProfile(s: DocumentSnapshot<DocumentData>): PublicProfile | null {
  const d = s.data();
  if (!d) return null;
  return { pid: s.id, handle: d.handle, name: d.name, avatar_seed: d.avatarSeed, bio: d.bio ?? '', ask_link_id: d.askLinkId ?? null, private: !!d.private };
}

export function checkProfile(p: { handle: string; name: string; bio: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!HANDLE_RE.test(p.handle)) e.handle = '3–20 lower-case letters, numbers or underscores.';
  if (!NAME_RE.test(p.name.trim())) e.name = '2–24 letters, numbers, spaces, dots or dashes.';
  if (p.bio.length > BIO_MAX) e.bio = `Keep it under ${BIO_MAX} characters.`;
  else if (hasPII(p.bio)) e.bio = 'No phone numbers, emails, links or @handles — keep it anonymous.';
  return e;
}

// ---- seen markers for anonymous threads (kept on this device only, so the other side learns nothing) ----
const SEEN_KEY = 'nk-thread-seen';
const ASKED_KEY = 'nk-asked-links';
async function seenMap(): Promise<Record<string, number>> {
  try { return JSON.parse((await AsyncStorage.getItem(SEEN_KEY)) ?? '{}'); } catch { return {}; }
}
export async function markThreadSeen(iid: string, sid: string) {
  const m = await seenMap();
  m[`${iid}/${sid}`] = Date.now();
  await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(m)).catch(() => {});
}
/** Links you've asked a question on (this device only), so you can find private replies. */
export async function rememberAskedLink(iid: string) {
  try {
    const list: string[] = JSON.parse((await AsyncStorage.getItem(ASKED_KEY)) ?? '[]');
    if (!list.includes(iid)) await AsyncStorage.setItem(ASKED_KEY, JSON.stringify([iid, ...list].slice(0, 50)));
  } catch { /* best effort */ }
}
async function askedLinks(): Promise<string[]> {
  try { return JSON.parse((await AsyncStorage.getItem(ASKED_KEY)) ?? '[]'); } catch { return []; }
}

export const socialApi = {
  // ---- profiles -------------------------------------------------------------
  mine: async (): Promise<PublicProfile | null> => {
    try {
      return toProfile(await getDoc(profileRef(await myPid())));
    } catch (e) {
      if (isDenied(e)) throw new Error('social_unavailable');
      throw e;
    }
  },

  byHandle: async (handle: string): Promise<PublicProfile | null> => {
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!HANDLE_RE.test(h)) return null;
    try {
      const ref = await getDoc(doc(db, C.handles, h));
      if (!ref.exists()) return null;
      return toProfile(await getDoc(profileRef(ref.data().pid)));
    } catch (e) {
      if (isDenied(e)) return null; // blocked, or not switched on yet
      throw e;
    }
  },

  byPid: async (pid: string): Promise<PublicProfile | null> => {
    try { return toProfile(await getDoc(profileRef(pid))); } catch (e) { if (isDenied(e)) return null; throw e; }
  },

  handleFree: async (handle: string) => !(await getDoc(doc(db, C.handles, handle))).exists(),

  save: async (p: { handle: string; name: string; avatar_seed: string; bio: string; ask_link_id: string | null; private: boolean }, current: PublicProfile | null) => {
    const bad = checkProfile(p);
    if (Object.keys(bad).length) throw new Error(bad.bio ? 'contains_personal_info' : 'invalid_profile');
    const pid = await myPid();
    const b = writeBatch(db);
    const data = { handle: p.handle, name: p.name.trim(), avatarSeed: p.avatar_seed, bio: p.bio.trim(), askLinkId: p.ask_link_id, private: p.private };
    if (!current) {
      b.set(profileRef(pid), { ...data, createdAt: serverTimestamp() });
      b.set(doc(db, C.handles, p.handle), { pid });
    } else {
      b.update(profileRef(pid), data);
      if (current.handle !== p.handle) {
        b.set(doc(db, C.handles, p.handle), { pid });
        b.delete(doc(db, C.handles, current.handle));
      }
    }
    if (p.ask_link_id && p.ask_link_id !== current?.ask_link_id) {
      b.set(sub(pid, 'posts', `ask_${p.ask_link_id}`), { kind: 'ask', title: 'Opened an Ask me anything link', ref: p.ask_link_id, createdAt: serverTimestamp() });
    }
    try { await b.commit(); } catch (e) {
      if (isDenied(e)) throw new Error(current?.handle === p.handle ? 'profile_rejected' : 'handle_taken');
      throw e;
    }
  },

  counts: async (pid: string): Promise<{ followers: number; following: number } | null> => {
    try {
      const [a, b] = await Promise.all([
        getCountFromServer(query(collection(db, C.profiles, pid, 'followers'), where('status', '==', 'accepted'))),
        getCountFromServer(query(collection(db, C.profiles, pid, 'following'), where('status', '==', 'accepted'))),
      ]);
      return { followers: a.data().count, following: b.data().count };
    } catch (e) {
      if (isDenied(e)) return null; // private profile
      throw e;
    }
  },

  relationship: async (pid: string): Promise<Relationship> => {
    const me = await myPid();
    const [out, inn, blk] = await Promise.all([
      getDoc(sub(pid, 'followers', me)).catch(() => null),
      getDoc(sub(me, 'followers', pid)).catch(() => null),
      getDoc(sub(me, 'blocked', pid)).catch(() => null),
    ]);
    return {
      following: (out?.data()?.status as FollowState) ?? 'none',
      followsMe: (inn?.data()?.status as FollowState) ?? 'none',
      blockedByMe: !!blk?.exists(),
    };
  },

  /** Followers / following / pending requests, newest first, with their profiles. */
  list: async (pid: string, kind: 'followers' | 'following' | 'requests'): Promise<PublicProfile[]> => {
    const coll = kind === 'following' ? 'following' : 'followers';
    const status = kind === 'requests' ? 'pending' : 'accepted';
    const snap = await getDocs(query(collection(db, C.profiles, pid, coll), where('status', '==', status), qLimit(200)));
    const rows = snap.docs.sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0));
    const profiles = await Promise.all(rows.map((r) => socialApi.byPid(r.id)));
    return profiles.filter((p): p is PublicProfile => !!p);
  },

  follow: async (target: PublicProfile) => {
    const me = await myPid();
    const status = target.private ? 'pending' : 'accepted';
    const b = writeBatch(db);
    b.set(sub(target.pid, 'followers', me), { status, createdAt: serverTimestamp() });
    b.set(sub(me, 'following', target.pid), { status, createdAt: serverTimestamp() });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('follow_rejected'); throw e; }
    return status as FollowState;
  },

  /** Unfollow, or cancel a request you sent. */
  unfollow: async (pid: string) => {
    const me = await myPid();
    await writeBatch(db).delete(sub(pid, 'followers', me)).delete(sub(me, 'following', pid)).commit();
  },

  accept: async (follower: string) => {
    const me = await myPid();
    await writeBatch(db).update(sub(me, 'followers', follower), { status: 'accepted' }).update(sub(follower, 'following', me), { status: 'accepted' }).commit();
  },

  /** Decline a request, or remove someone who follows you. */
  removeFollower: async (follower: string) => {
    const me = await myPid();
    await writeBatch(db).delete(sub(me, 'followers', follower)).delete(sub(follower, 'following', me)).commit();
  },

  /** Blocks someone: they can't see your profile, follow you or message you, and both follows are removed. */
  block: async (pid: string) => {
    const me = await myPid();
    const b = writeBatch(db);
    b.set(sub(me, 'blocked', pid), { createdAt: serverTimestamp() });
    b.delete(sub(me, 'followers', pid)); b.delete(sub(pid, 'following', me));
    b.delete(sub(pid, 'followers', me)); b.delete(sub(me, 'following', pid));
    await b.commit();
  },

  unblock: async (pid: string) => {
    await writeBatch(db).delete(sub(await myPid(), 'blocked', pid)).commit();
  },

  blocked: async (): Promise<string[]> => {
    const snap = await getDocs(collection(db, C.profiles, await myPid(), 'blocked'));
    return snap.docs.map((d) => d.id);
  },

  report: async (kind: 'profile' | 'chat' | 'thread', targetId: string, reason: string) => {
    const u = uid();
    await writeBatch(db).set(doc(db, C.reports, `${kind}_${targetId}_${u}`), { uid: u, type: kind, targetId, reason, status: 'open', createdAt: serverTimestamp() }).commit();
  },

  // ---- feed -------------------------------------------------------------------
  posts: async (pid: string, n = 20) => {
    const snap = await getDocs(query(collection(db, C.profiles, pid, 'posts'), orderBy('createdAt', 'desc'), qLimit(n)));
    return snap.docs.map((d) => ({ id: d.id, kind: d.data().kind as 'poll' | 'ask', title: d.data().title as string, ref: d.data().ref as string, created_at: iso(d.data().createdAt) }));
  },

  /** New polls and ask links from people you follow (newest 5 each, up to 100 people). */
  feed: async (): Promise<FeedItem[]> => {
    const me = await myPid();
    const following = await getDocs(query(collection(db, C.profiles, me, 'following'), where('status', '==', 'accepted'), qLimit(100)));
    const per = await Promise.all(following.docs.map(async (f) => {
      try {
        const [author, posts] = await Promise.all([socialApi.byPid(f.id), socialApi.posts(f.id, 5)]);
        return author ? posts.map((p) => ({ ...p, author })) : [];
      } catch { return []; }
    }));
    return per.flat().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 60);
  },

  postPoll: async (qid: string, title: string) => {
    const pid = await myPid();
    try {
      await writeBatch(db).set(sub(pid, 'posts', qid), { kind: 'poll', title, ref: qid, createdAt: serverTimestamp() }).commit();
    } catch (e) { if (isDenied(e)) throw new Error('post_rejected'); throw e; }
  },

  removePost: async (postId: string) => {
    await writeBatch(db).delete(sub(await myPid(), 'posts', postId)).commit();
  },

  // ---- private chats -------------------------------------------------------------
  chats: async (): Promise<Chat[]> => {
    const me = await myPid();
    const snap = await getDocs(query(collection(db, C.chats), where('members', 'array-contains', me), qLimit(100)));
    return snap.docs.map((d) => {
      const x = d.data();
      const other = (x.members as string[]).find((m) => m !== me) ?? me;
      const lastAt = (x.lastAt as Timestamp | null)?.toMillis?.() ?? 0;
      const readAt = (x.read?.[me] as Timestamp | undefined)?.toMillis?.() ?? 0;
      const clearedAt = (x.cleared?.[me] as Timestamp | undefined)?.toMillis?.() ?? 0;
      return {
        id: d.id, other, last_at: iso(x.lastAt), last_from: x.lastFrom ?? null,
        unread: !!x.lastFrom && x.lastFrom !== me && lastAt > readAt && lastAt > clearedAt,
        cleared_at: isoOrNull(x.cleared?.[me]), read_by_other_at: isoOrNull(x.read?.[other]),
      };
    }).filter((c) => !c.cleared_at || c.last_at > c.cleared_at)
      .sort((a, b) => b.last_at.localeCompare(a.last_at));
  },

  chat: async (cid: string) => {
    const snap = await getDoc(doc(db, C.chats, cid));
    return snap.exists() ? snap.data() : null;
  },

  /** Sends a message, starting the chat if needed. Both people must follow each other. */
  send: async (other: string, text: string) => {
    const t = text.trim();
    if (!t || t.length > CHAT_MAX) throw new Error('invalid_length');
    const me = await myPid();
    const cid = chatIdFor(me, other);
    const chatRef = doc(db, C.chats, cid);
    const exists = await getDoc(chatRef).then((s) => s.exists()).catch(() => false);
    const msgRef = doc(collection(db, C.chats, cid, 'messages'));
    const b = writeBatch(db);
    if (exists) b.update(chatRef, { lastAt: serverTimestamp(), lastFrom: me, lastId: msgRef.id, [`read.${me}`]: serverTimestamp() });
    else b.set(chatRef, { members: [me, other].sort(), createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastFrom: me, lastId: msgRef.id, read: {}, cleared: {} });
    b.set(msgRef, { from: me, text: t, createdAt: serverTimestamp(), hiddenFor: [] });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('chat_rejected'); throw e; }
    return cid;
  },

  markRead: async (cid: string) => {
    const me = await myPid();
    await writeBatch(db).update(doc(db, C.chats, cid), { [`read.${me}`]: serverTimestamp() }).commit().catch(() => {});
  },

  hideMessage: async (cid: string, mid: string) => {
    const me = await myPid();
    await writeBatch(db).update(doc(db, C.chats, cid, 'messages', mid), { hiddenFor: arrayUnion(me) }).commit();
  },

  /** Delete the conversation for you: older messages disappear on your side only. */
  clearChat: async (cid: string) => {
    const me = await myPid();
    await writeBatch(db).update(doc(db, C.chats, cid), { [`cleared.${me}`]: serverTimestamp() }).commit();
  },

  // ---- anonymous "reply privately" threads ------------------------------------------
  /** Owner: start a private thread with the anonymous sender of one of your questions. */
  openThread: async (iid: string, source: { id: string; sender: string; text: string }, text: string) => {
    const t = text.trim();
    if (!t || t.length > THREAD_MAX) throw new Error('invalid_length');
    const threadRef = doc(db, C.inboxes, iid, 'threads', source.sender);
    const existing = await getDoc(threadRef);
    const msgRef = doc(collection(db, C.inboxes, iid, 'threads', source.sender, 'messages'));
    const b = writeBatch(db);
    if (existing.exists()) {
      if (!existing.data().open) throw new Error('thread_closed');
      b.update(threadRef, { lastAt: serverTimestamp(), lastFrom: 'owner', lastId: msgRef.id });
    } else {
      b.set(threadRef, { open: true, quote: source.text, source: source.id, createdAt: serverTimestamp(), lastAt: serverTimestamp(), lastFrom: 'owner', lastId: msgRef.id });
    }
    b.set(msgRef, { from: 'owner', text: t, createdAt: serverTimestamp() });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('thread_rejected'); throw e; }
    await markThreadSeen(iid, source.sender);
  },

  threadReply: async (iid: string, sid: string, role: 'owner' | 'sender', text: string) => {
    const t = text.trim();
    if (!t || t.length > THREAD_MAX) throw new Error('invalid_length');
    if (role === 'sender' && hasPII(t)) throw new Error('contains_personal_info');
    const msgRef = doc(collection(db, C.inboxes, iid, 'threads', sid, 'messages'));
    const b = writeBatch(db);
    b.update(doc(db, C.inboxes, iid, 'threads', sid), { lastAt: serverTimestamp(), lastFrom: role, lastId: msgRef.id });
    b.set(msgRef, { from: role, text: t, createdAt: serverTimestamp() });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('thread_rejected'); throw e; }
    await markThreadSeen(iid, sid);
  },

  closeThread: async (iid: string, sid: string) => {
    await writeBatch(db).update(doc(db, C.inboxes, iid, 'threads', sid), { open: false }).commit();
  },

  /** Threads on your own link (you're the owner) and on links you asked on (you're the anonymous sender). */
  threads: async (ownedLink: string | null): Promise<AnonThread[]> => {
    const seen = await seenMap();
    const toThread = (iid: string, sid: string, x: DocumentData, role: 'owner' | 'sender'): AnonThread => {
      const lastAt = (x.lastAt as Timestamp | null)?.toMillis?.() ?? 0;
      return {
        iid, sid, role, open: !!x.open, quote: x.quote ?? '', last_at: iso(x.lastAt), last_from: x.lastFrom,
        unread: x.lastFrom !== role && lastAt > (seen[`${iid}/${sid}`] ?? 0),
      };
    };
    const out: AnonThread[] = [];
    if (ownedLink) {
      const snap = await getDocs(query(collection(db, C.inboxes, ownedLink, 'threads'), qLimit(100))).catch(() => null);
      for (const d of snap?.docs ?? []) out.push(toThread(ownedLink, d.id, d.data(), 'owner'));
    }
    const u = uid();
    await Promise.all((await askedLinks()).filter((iid) => iid !== ownedLink).map(async (iid) => {
      const sid = await senderId(u, iid);
      const s = await getDoc(doc(db, C.inboxes, iid, 'threads', sid)).catch(() => null);
      if (s?.exists()) out.push(toThread(iid, sid, s.data(), 'sender'));
    }));
    return out.sort((a, b) => b.last_at.localeCompare(a.last_at));
  },

  // ---- account ------------------------------------------------------------------
  /** Account deletion: remove your profile, handle, follows, posts and block list. Chats stay for the other person. */
  deleteAll: async () => {
    const pid = await myPid();
    const prof = await getDoc(profileRef(pid)).catch(() => null);
    if (!prof?.exists()) return;
    const [followers, following, posts, blocked] = await Promise.all(
      (['followers', 'following', 'posts', 'blocked'] as const).map((s) => getDocs(collection(db, C.profiles, pid, s)).catch(() => null)),
    );
    for (const f of followers?.docs ?? []) await writeBatch(db).delete(f.ref).delete(sub(f.id, 'following', pid)).commit().catch(() => {});
    for (const f of following?.docs ?? []) await writeBatch(db).delete(f.ref).delete(sub(f.id, 'followers', pid)).commit().catch(() => {});
    for (const d of [...(posts?.docs ?? []), ...(blocked?.docs ?? [])]) await writeBatch(db).delete(d.ref).commit().catch(() => {});
    await writeBatch(db).delete(doc(db, C.handles, prof.data().handle)).delete(prof.ref).commit().catch(() => {});
  },

  exportAll: async () => {
    const pid = await myPid();
    const prof = await getDoc(profileRef(pid)).catch(() => null);
    if (!prof?.exists()) return null;
    const [followers, following] = await Promise.all([
      getDocs(collection(db, C.profiles, pid, 'followers')).catch(() => null),
      getDocs(collection(db, C.profiles, pid, 'following')).catch(() => null),
    ]);
    return {
      profile: prof.data(),
      followers: (followers?.docs ?? []).map((d) => ({ profile_id: d.id, status: d.data().status })),
      following: (following?.docs ?? []).map((d) => ({ profile_id: d.id, status: d.data().status })),
    };
  },
};

export const toChatMessage = (me: string, d: DocumentSnapshot<DocumentData>): ChatMessage => {
  const x = d.data()!;
  return { id: d.id, from: x.from, text: x.text, created_at: iso(x.createdAt), hidden: ((x.hiddenFor as string[]) ?? []).includes(me) };
};
export const toThreadMessage = (d: DocumentSnapshot<DocumentData>): ThreadMessage => {
  const x = d.data()!;
  return { id: d.id, from: x.from, text: x.text, created_at: iso(x.createdAt) };
};

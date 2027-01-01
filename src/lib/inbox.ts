/**
 * "Ask me anything" links: anyone with your link can send you an anonymous
 * question. Only you can read them. Senders are known only by a per-link hash
 * that the Firestore rules compute, so you can block someone without learning
 * who they are. All limits below are enforced again by firebase/nk.rules.
 */
import * as Crypto from 'expo-crypto';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit as qLimit, orderBy, query, serverTimestamp, Timestamp, where, writeBatch,
} from 'firebase/firestore';
import { auth, C, db } from './firebase';
import { hasPII, istDay, isRisky } from './rules-mirror';

export const INBOX_LIMITS = { gapMs: 30_000, perLinkPerDay: 10, perDay: 40, newLinksPerDay: 3, maxLength: 300, promptLength: 80 };

/** after_dark: an After-dark link. Only people who turned After dark on can open it. */
export type Inbox = { id: string; open: boolean; prompt: string; after_dark: boolean };
export type InboxMessage = { id: string; text: string; sender: string; status: 'new' | 'read' | 'held' | 'answered' | 'reported'; created_at: string };

const me = () => {
  const u = auth.currentUser;
  if (!u) throw new Error('not_authenticated');
  return u.uid;
};
const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';
const ts = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : new Date().toISOString());
const inboxRef = (iid: string) => doc(db, C.inboxes, iid);
const toInbox = (id: string, d: Record<string, unknown>): Inbox => ({ id, open: !!d.open, prompt: (d.prompt as string) ?? '', after_dark: d.afterDark === true });

/** Same value the rules compute: sha256("<uid>/<inbox id>") in lower-case hex. */
export async function senderId(uid: string, iid: string) {
  return (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${uid}/${iid}`)).toLowerCase();
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function newInboxId() {
  const bytes = Crypto.getRandomBytes(12);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Message ids carry the sender's daily count, so one batch can only ever add one message. */
export const messageId = (sender: string, day: number, count: number) => `${sender}_${day}_${count}`;

export function checkQuestion(text: string): string | null {
  const t = text.trim();
  if (t.length < 3 || t.length > INBOX_LIMITS.maxLength) return 'invalid_length';
  if (hasPII(t)) return 'contains_personal_info';
  return null;
}

export const inboxApi = {
  /**
   * Your newest link, or null. With After dark off, after-dark links are skipped, so the
   * screen never shows them. Throws inbox_unavailable until the rules are deployed.
   */
  mine: async (): Promise<Inbox | null> => {
    try {
      const [owned, user] = await Promise.all([
        getDocs(query(collection(db, C.inboxOwners), where('uid', '==', me()))),
        getDoc(doc(db, C.users, me())),
      ]);
      const includeAfterDark = user.data()?.afterDark === true;
      const sorted = owned.docs.sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0));
      for (const o of sorted.slice(0, 10)) {
        const snap = await getDoc(inboxRef(o.id));
        if (!snap.exists()) continue;
        const box = toInbox(snap.id, snap.data());
        if (box.after_dark && !includeAfterDark) continue;
        return box;
      }
      return null;
    } catch (e) {
      if (isDenied(e)) throw new Error('inbox_unavailable');
      throw e;
    }
  },

  /** Creates a new link. Any older link of yours is closed, so a leaked link can be retired. */
  create: async (prompt: string, previous?: string | null, afterDark = false): Promise<Inbox> => {
    const uid = me();
    const p = prompt.trim().slice(0, INBOX_LIMITS.promptLength);
    if (hasPII(p)) throw new Error('contains_personal_info');
    const u = (await getDoc(doc(db, C.users, uid))).data() ?? {};
    const today = istDay();
    const count = u.inboxDay === today ? u.inboxCount ?? 0 : 0;
    if (count >= INBOX_LIMITS.newLinksPerDay) throw new Error('inbox_link_limit');
    if (afterDark && !u.afterDark) throw new Error('after_dark_off');
    const id = newInboxId();
    const b = writeBatch(db);
    // afterDark is written only when set, so ordinary links stay valid under older rules
    b.set(inboxRef(id), { open: true, prompt: p, createdAt: serverTimestamp(), ...(afterDark ? { afterDark: true } : {}) });
    b.set(doc(db, C.inboxOwners, id), { uid, createdAt: serverTimestamp() });
    b.update(doc(db, C.users, uid), { inboxDay: today, inboxCount: count + 1 });
    if (previous) b.update(inboxRef(previous), { open: false });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('inbox_unavailable'); throw e; }
    return { id, open: true, prompt: p, after_dark: afterDark };
  },

  /** After dark turned off: pause every open after-dark link you own. */
  pauseAfterDark: async (uid: string) => {
    const owned = await getDocs(query(collection(db, C.inboxOwners), where('uid', '==', uid)));
    for (const o of owned.docs) {
      const snap = await getDoc(inboxRef(o.id)).catch(() => null);
      if (snap?.data()?.afterDark === true && snap.data()?.open) await writeBatch(db).update(inboxRef(o.id), { open: false }).commit().catch(() => {});
    }
  },

  update: async (iid: string, patch: { open?: boolean; prompt?: string }) => {
    if (patch.prompt != null && hasPII(patch.prompt)) throw new Error('contains_personal_info');
    await writeBatch(db).update(inboxRef(iid), patch).commit();
  },

  messages: async (iid: string): Promise<InboxMessage[]> => {
    const snap = await getDocs(query(collection(db, C.inboxes, iid, 'messages'), orderBy('createdAt', 'desc'), qLimit(100)));
    return snap.docs.map((m) => ({ id: m.id, text: m.data().text, sender: m.data().sender, status: m.data().status, created_at: ts(m.data().createdAt) }));
  },

  setStatus: (iid: string, mid: string, status: InboxMessage['status']) =>
    writeBatch(db).update(doc(db, C.inboxes, iid, 'messages', mid), { status }).commit(),

  remove: (iid: string, mid: string) => deleteDoc(doc(db, C.inboxes, iid, 'messages', mid)),

  /** Blocks the sender from this link and removes everything they sent. */
  block: async (iid: string, sender: string, messages: InboxMessage[]) => {
    const b = writeBatch(db);
    b.set(doc(db, C.inboxes, iid, 'blocked', sender), { createdAt: serverTimestamp() });
    for (const m of messages.filter((x) => x.sender === sender && x.status !== 'reported').slice(0, 400)) {
      b.delete(doc(db, C.inboxes, iid, 'messages', m.id));
    }
    await b.commit();
  },

  /** Report keeps the message (hidden from you) so a moderator can see it, and blocks the sender. */
  report: async (iid: string, m: InboxMessage, reason: string) => {
    const uid = me();
    const targetId = `${iid}~${m.id}`;
    const b = writeBatch(db);
    b.set(doc(db, C.reports, `message_${targetId}_${uid}`), { uid, type: 'message', targetId, reason, status: 'open', createdAt: serverTimestamp() });
    b.update(doc(db, C.inboxes, iid, 'messages', m.id), { status: 'reported' });
    b.set(doc(db, C.inboxes, iid, 'blocked', m.sender), { createdAt: serverTimestamp() });
    await b.commit();
  },

  /** Public view of a link for the person sending a question. */
  get: async (iid: string): Promise<Inbox | null> => {
    try {
      const snap = await getDoc(inboxRef(iid));
      return snap.exists() ? toInbox(snap.id, snap.data()) : null;
    } catch (e) {
      if (isDenied(e)) throw new Error('inbox_unavailable');
      throw e;
    }
  },

  send: async (iid: string, text: string): Promise<{ status: 'new' | 'held' }> => {
    const uid = me();
    const t = text.trim();
    const bad = checkQuestion(t);
    if (bad) throw new Error(bad);
    const sender = await senderId(uid, iid);
    const today = istDay();
    const [counter, user] = await Promise.all([
      getDoc(doc(db, C.inboxes, iid, 'senders', sender)).catch(() => null),
      getDoc(doc(db, C.users, uid)),
    ]);
    const prev = counter?.data();
    if (prev?.last && Date.now() - (prev.last as Timestamp).toMillis() < INBOX_LIMITS.gapMs) throw new Error('rate_limited');
    const count = prev?.day === today ? (prev.count ?? 0) + 1 : 1;
    if (count > INBOX_LIMITS.perLinkPerDay) throw new Error('inbox_sender_limit');
    const u = user.data() ?? {};
    const askCount = u.askDay === today ? (u.askCount ?? 0) + 1 : 1;
    if (askCount > INBOX_LIMITS.perDay) throw new Error('inbox_sender_limit');
    const status = isRisky(t) ? 'held' : 'new';
    const b = writeBatch(db);
    b.set(doc(db, C.inboxes, iid, 'messages', messageId(sender, today, count)), { text: t, sender, status, createdAt: serverTimestamp() });
    b.set(doc(db, C.inboxes, iid, 'senders', sender), { last: serverTimestamp(), day: today, count });
    b.update(doc(db, C.users, uid), { askDay: today, askCount });
    try { await b.commit(); } catch (e) { if (isDenied(e)) throw new Error('message_rejected'); throw e; }
    return { status };
  },

  /** Account deletion: close your links and remove everything sent to them. */
  deleteAll: async (uid: string) => {
    const owned = await getDocs(query(collection(db, C.inboxOwners), where('uid', '==', uid))).catch(() => null);
    for (const o of owned?.docs ?? []) {
      const msgs = await getDocs(query(collection(db, C.inboxes, o.id, 'messages'), qLimit(450))).catch(() => null);
      const b = writeBatch(db);
      for (const m of msgs?.docs ?? []) b.delete(m.ref);
      b.update(inboxRef(o.id), { open: false });
      await b.commit().catch(() => {});
      await deleteDoc(o.ref).catch(() => {});
    }
  },

  /** For the data export. */
  exportAll: async (uid: string) => {
    const owned = await getDocs(query(collection(db, C.inboxOwners), where('uid', '==', uid))).catch(() => null);
    return Promise.all((owned?.docs ?? []).map(async (o) => {
      const msgs = await getDocs(collection(db, C.inboxes, o.id, 'messages')).catch(() => null);
      return { link_id: o.id, created_at: ts(o.data().createdAt), messages: (msgs?.docs ?? []).map((m) => ({ text: m.data().text, received_at: ts(m.data().createdAt) })) };
    }));
  },
};

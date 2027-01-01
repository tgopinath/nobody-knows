import { deleteUser } from 'firebase/auth';
import {
  arrayUnion, collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, increment, limit as qLimit,
  orderBy, query, serverTimestamp, startAfter, Timestamp, where, writeBatch,
  type DocumentData, type DocumentSnapshot, type QueryConstraint,
} from 'firebase/firestore';
import { auth, C, db } from './firebase';
import { inboxApi } from './inbox';
import { socialApi } from './social';
import { hasPII, istDate, istDay, isRisky } from './rules-mirror';
import type {
  AnswerOption, Category, Confession, HistoryItem, MyPoll, Profile, ProfileStats, QuestionCard,
  QuestionResults, QuestionType, ReactionType, SortKey, SurprisingStat, Visibility,
} from './types';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const me = () => {
  const u = auth.currentUser;
  if (!u) throw new Error('not_authenticated');
  return u.uid;
};
const ts = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : null);
const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

/** Firestore rules say "permission-denied" for every broken rule; translate the likely cause. */
function fail(e: unknown, likely: string): never {
  if (isDenied(e)) throw new Error(likely);
  throw e;
}

function toCard(snap: DocumentSnapshot<DocumentData>, answered: Set<string>): QuestionCard {
  const d = snap.data()!;
  return {
    id: snap.id,
    number: d.number ?? 0,
    title: d.title,
    description: d.description ?? null,
    category_id: d.categoryId,
    category_slug: d.categoryId,
    category_name: d.categoryName,
    category_icon: d.categoryIcon,
    question_type: d.type,
    answer_options: d.options as AnswerOption[],
    is_daily: !!d.isDaily,
    daily_date: d.dailyDate ?? null,
    is_premium: !!d.isPremium,
    visibility: d.visibility,
    after_dark: d.afterDark === true || d.visibility === 'after_dark',
    total: d.total ?? 0,
    has_answered: answered.has(snap.id),
    published_at: ts(d.publishedAt),
    expires_at: ts(d.expiresAt),
    score: 0,
  };
}

const visible = (q: QuestionCard, blocked: string[]) =>
  (!q.expires_at || new Date(q.expires_at) > new Date())
  && (!q.daily_date || q.daily_date <= istDate())
  && !blocked.includes(q.category_id);

// Answered question ids (own answers only — the rules allow nothing else).
let answeredCache: { uid: string; ids: Set<string> } | null = null;
async function answeredIds(): Promise<Set<string>> {
  const uid = me();
  if (answeredCache?.uid === uid) return answeredCache.ids;
  const snap = await getDocs(query(collection(db, C.answers), where('uid', '==', uid), orderBy('createdAt', 'desc'), qLimit(1000)));
  answeredCache = { uid, ids: new Set(snap.docs.map((d) => d.data().qid as string)) };
  return answeredCache.ids;
}
export const resetAnsweredCache = () => { answeredCache = null; };

async function blockedCategories(): Promise<string[]> {
  const u = await getDoc(doc(db, C.users, me()));
  return (u.data()?.blockedCategoryIds as string[]) ?? [];
}

const publicQ = (...extra: QueryConstraint[]) =>
  query(collection(db, C.questions), where('status', '==', 'published'), where('visibility', '==', 'public'), ...extra);
/** The After dark feed. The rules only allow this query for people who turned After dark on. */
const darkQ = (...extra: QueryConstraint[]) =>
  query(collection(db, C.questions), where('status', '==', 'published'), where('visibility', '==', 'after_dark'), ...extra);

// ---------------------------------------------------------------------------
// results
// ---------------------------------------------------------------------------
async function readResults(qid: string): Promise<QuestionResults> {
  const uid = me();
  const [qSnap, aSnap] = await Promise.all([getDoc(doc(db, C.questions, qid)), getDoc(doc(db, C.answers, `${qid}_${uid}`))]);
  if (!qSnap.exists()) throw new Error('question_not_found');
  if (!aSnap.exists()) throw new Error('answer_required');
  const q = qSnap.data();
  const total: number = q.total ?? 0;
  const threshold: number = q.minResults ?? 20;
  let counts: Record<string, number> | null = null;
  if (total >= threshold) {
    try {
      counts = ((await getDoc(doc(db, C.tallies, qid))).data()?.counts as Record<string, number>) ?? {};
    } catch (e) {
      if (!isDenied(e)) throw e; // a concurrent change can briefly deny; treat as locked
    }
  }
  const options = (q.options as AnswerOption[]).map((o) => counts
    ? { ...o, votes: counts[o.id] ?? 0, pct: total ? Math.round(((counts[o.id] ?? 0) * 1000) / total) / 10 : 0 }
    : { ...o });
  return {
    question_id: qid, total, threshold, suppressed: !counts,
    my_option: aSnap.data().option, can_edit: false,
    insight_template: q.insightTemplate ?? null, options,
  };
}

/** Publishes the real "X% said Y" stat. The rules re-check it against the tallies. */
async function publishTopStat(qid: string, r: QuestionResults) {
  if (r.suppressed) return;
  const top = r.options.reduce((a, b) => ((b.votes ?? 0) > (a.votes ?? 0) ? b : a));
  const b = writeBatch(db);
  b.update(doc(db, C.questions, qid), { topOption: top.id, topPct: Math.round(((top.votes ?? 0) * 100) / r.total), statTotal: r.total });
  await b.commit().catch(() => {}); // someone else voted in between — harmless, next voter refreshes it
}

const BADGES_BY_TOTAL: [number, string][] = [[1, 'first_answer'], [10, 'answers_10'], [100, 'answers_100']];
const BADGES_BY_STREAK: [number, string][] = [[3, 'streak_3'], [7, 'streak_7'], [30, 'streak_30']];

async function vote(qid: string, option: string, dayOffset = 0) {
  const uid = me();
  const today = istDay() + dayOffset;
  const [qSnap, uSnap] = await Promise.all([getDoc(doc(db, C.questions, qid)), getDoc(doc(db, C.users, uid))]);
  if (!qSnap.exists()) throw new Error('question_not_found');
  const q = qSnap.data();
  if (q.status !== 'published') throw new Error('question_closed');
  if (q.expiresAt && (q.expiresAt as Timestamp).toMillis() <= Date.now()) throw new Error('question_expired');
  if (!(q.optionIds as string[]).includes(option)) throw new Error('invalid_option');
  const u = uSnap.data() ?? {};
  if (!u.ageConfirmedAt) throw new Error('age_not_confirmed');
  if (u.suspended) throw new Error('account_suspended');

  // Gentle streaks: one missed day is forgiven.
  const s = u.streak ?? { current: 0, longest: 0, lastDay: null, total: 0 };
  const current = s.lastDay == null ? 1 : s.lastDay === today ? s.current : today - s.lastDay <= 2 ? s.current + 1 : 1;
  const total = (s.total ?? 0) + 1;
  const earned = [
    ...BADGES_BY_TOTAL.filter(([n]) => total >= n).map(([, b]) => b),
    ...BADGES_BY_STREAK.filter(([n]) => current >= n).map(([, b]) => b),
  ];

  const b = writeBatch(db);
  b.set(doc(db, C.answers, `${qid}_${uid}`), { qid, uid, option, createdAt: serverTimestamp() });
  b.update(doc(db, C.questions, qid), {
    total: increment(1),
    trendDay: today,
    trendCount: q.trendDay === today ? increment(1) : 1,
  });
  b.update(doc(db, C.tallies, qid), { [`counts.${option}`]: increment(1) });
  b.update(doc(db, C.users, uid), {
    streak: { current, longest: Math.max(s.longest ?? 0, current), lastDay: today, total },
    badges: arrayUnion(...earned),
  });
  await b.commit();
}

// ---------------------------------------------------------------------------
// public API — same shape the screens were written against
// ---------------------------------------------------------------------------
export const api = {
  dailyQuestion: async (): Promise<QuestionCard | null> => {
    const [snap, answered] = await Promise.all([
      getDocs(publicQ(where('isDaily', '==', true), where('dailyDate', '<=', istDate()), orderBy('dailyDate', 'desc'), qLimit(1))),
      answeredIds(),
    ]);
    return snap.empty ? null : toCard(snap.docs[0], answered);
  },

  question: async (id: string): Promise<QuestionCard | null> => {
    try {
      const [snap, answered] = await Promise.all([getDoc(doc(db, C.questions, id)), answeredIds()]);
      return snap.exists() ? toCard(snap, answered) : null;
    } catch (e) {
      if (isDenied(e)) return null; // private, pending or removed
      throw e;
    }
  },

  explore: async (p: { sort: SortKey; category?: string | null; search?: string | null; limit?: number; cursor?: DocumentSnapshot | null; fill?: boolean; afterDark?: boolean }) => {
    const size = p.limit ?? 20;
    const feedQ = p.afterDark ? darkQ : publicQ;
    const [answered, blocked] = await Promise.all([answeredIds(), blockedCategories()]);
    const cat = p.category ? [where('categoryId', '==', p.category)] : [];

    if (p.search) {
      // Firestore has no full-text search: scan the newest 200 and match locally.
      const snap = await getDocs(feedQ(...cat, orderBy('publishedAt', 'desc'), qLimit(200)));
      const needle = p.search.toLowerCase();
      const items = snap.docs.map((d) => toCard(d, answered)).filter((q) => q.title.toLowerCase().includes(needle) && visible(q, blocked));
      return { items, cursor: null as DocumentSnapshot | null, fill: false };
    }

    const order: Record<Exclude<SortKey, 'trending'>, QueryConstraint[]> = {
      newest: [orderBy('publishedAt', 'desc')],
      most_answered: [orderBy('total', 'desc')],
      most_surprising: [orderBy('topPct', 'desc')],
    };
    // Trending = most votes today; once today's list runs out, continue with most answered.
    const trendingPhase = p.sort === 'trending' && !p.fill;
    const constraints = trendingPhase
      ? [where('trendDay', '==', istDay()), orderBy('trendCount', 'desc')]
      : order[p.sort === 'trending' ? 'most_answered' : p.sort];
    const snap = await getDocs(feedQ(...cat, ...constraints, ...(p.cursor ? [startAfter(p.cursor)] : []), qLimit(size)));
    let items = snap.docs.map((d) => toCard(d, answered));
    let cursor: DocumentSnapshot | null = snap.docs.length === size ? snap.docs[snap.docs.length - 1] : null;
    let fill = !!p.fill;
    if (trendingPhase && !cursor) {
      const seen = new Set(items.map((q) => q.id));
      const more = await getDocs(feedQ(...cat, orderBy('total', 'desc'), qLimit(size)));
      items = items.concat(more.docs.map((d) => toCard(d, answered)).filter((q) => !seen.has(q.id)));
      cursor = more.docs.length === size ? more.docs[more.docs.length - 1] : null;
      fill = true;
    }
    return { items: items.filter((q) => visible(q, blocked)), cursor, fill };
  },

  categories: async (): Promise<Category[]> => {
    const snap = await getDocs(query(collection(db, C.categories), orderBy('sort')));
    return snap.docs.filter((d) => d.data().status !== 'hidden').map((d) => ({
      id: d.id, slug: d.id, name: d.data().name, description: d.data().description ?? null, icon: d.data().icon, question_count: d.data().questionCount ?? 0,
    }));
  },

  submitAnswer: async (questionId: string, option: string): Promise<QuestionResults> => {
    const uid = me();
    const existing = await getDoc(doc(db, C.answers, `${questionId}_${uid}`));
    if (existing.exists()) {
      if (existing.data().option !== option) throw new Error('already_answered');
      return readResults(questionId);
    }
    try {
      await vote(questionId, option);
    } catch (e) {
      if (!isDenied(e)) throw e;
      // The only clock-dependent rule is the IST day; retry once if this device's clock is off by a day boundary.
      const again = await getDoc(doc(db, C.answers, `${questionId}_${uid}`));
      if (again.exists()) throw new Error('already_answered');
      try { await vote(questionId, option, istDay(Date.now() + 60_000) !== istDay() ? 1 : -1); }
      catch (e2) { fail(e2, 'vote_rejected'); }
    }
    answeredCache?.ids.add(questionId);
    const r = await readResults(questionId);
    publishTopStat(questionId, r);
    return r;
  },

  results: (questionId: string) => readResults(questionId),

  surprisingStats: async (n = 10): Promise<SurprisingStat[]> => {
    const blocked = await blockedCategories();
    const snap = await getDocs(publicQ(where('topPct', '>=', 60), orderBy('topPct', 'desc'), qLimit(n * 2)));
    return snap.docs
      .map((d) => ({ d: d.data(), id: d.id }))
      .filter(({ d }) => (d.statTotal ?? 0) >= (d.minResults ?? 20) && !blocked.includes(d.categoryId))
      .slice(0, n)
      .map(({ d, id }) => ({
        question_id: id, title: d.title, pct: d.topPct, total: d.statTotal,
        option_label: (d.options as AnswerOption[]).find((o) => o.id === d.topOption)?.label ?? '',
      }));
  },

  history: async (n = 20, cursor?: DocumentSnapshot | null): Promise<{ items: HistoryItem[]; cursor: DocumentSnapshot | null }> => {
    const uid = me();
    const snap = await getDocs(query(collection(db, C.answers), where('uid', '==', uid), orderBy('createdAt', 'desc'),
      ...(cursor ? [startAfter(cursor)] : []), qLimit(n)));
    const items = await Promise.all(snap.docs.map(async (a): Promise<HistoryItem | null> => {
      const ad = a.data();
      try {
        const r = await readResults(ad.qid);
        const q = (await getDoc(doc(db, C.questions, ad.qid))).data()!;
        const mine = r.options.find((o) => o.id === ad.option);
        return {
          question_id: ad.qid, title: q.title, category_name: q.categoryName, category_icon: q.categoryIcon,
          my_option: ad.option, my_option_label: mine?.label ?? null,
          my_option_pct: r.suppressed ? null : Math.round(mine?.pct ?? 0),
          total: r.total, suppressed: r.suppressed, answered_at: ts(ad.createdAt) ?? new Date().toISOString(),
        };
      } catch {
        return null; // question since removed
      }
    }));
    return { items: items.filter((x): x is HistoryItem => !!x), cursor: snap.docs.length === n ? snap.docs[snap.docs.length - 1] : null };
  },

  recordShare: async (questionId: string, _channel: string) => {
    await writeBatch(db).update(doc(db, C.questions, questionId), { shareCount: increment(1) }).commit().catch(() => {});
  },

  // ---- polls ---------------------------------------------------------------
  createPoll: async (p: {
    title: string; description: string; categoryId: string; type: QuestionType; options: string[];
    expiresHours: number; visibility: Visibility; groupId?: string | null;
    /** After dark: 'public' goes to the After dark feed, invite-only links are tagged */
    afterDark?: boolean;
  }): Promise<string> => {
    const uid = me();
    const title = p.title.trim();
    if (title.length < 8 || title.length > 200) throw new Error('invalid_title');
    if (hasPII(title) || hasPII(p.description)) throw new Error('contains_personal_info');
    const labels = p.options.map((o) => o.trim()).filter(Boolean);
    if (labels.length < 2 || labels.length > 6) throw new Error('invalid_options');
    if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) throw new Error('duplicate_options');
    const cat = await getDoc(doc(db, C.categories, p.categoryId));
    const u = (await getDoc(doc(db, C.users, uid))).data() ?? {};
    const today = istDay();
    if (p.afterDark && !u.afterDark) throw new Error('after_dark_off');
    const visibility: Visibility = p.afterDark && p.visibility === 'public' ? 'after_dark' : p.visibility;
    const isPublic = visibility === 'public' || visibility === 'after_dark';
    const todayCount = u.pollDay === today ? u.pollCount ?? 0 : 0;
    if (isPublic && todayCount >= 2) throw new Error('poll_limit_reached');

    const options = labels.map((label, i) => ({ id: `o${i + 1}`, label }));
    const ref = doc(collection(db, C.questions));
    const status = isPublic ? 'pending_review' : 'published';
    const b = writeBatch(db);
    b.set(ref, {
      title, titleLower: title.toLowerCase(), description: p.description.trim() || null,
      categoryId: p.categoryId, categoryName: cat.data()?.name ?? '', categoryIcon: cat.data()?.icon ?? 'help',
      type: p.type, options, optionIds: options.map((o) => o.id), status, visibility,
      groupId: visibility === 'group' ? p.groupId ?? null : null,
      // only written when set, so ordinary polls stay valid under rules that predate After dark
      ...(p.afterDark ? { afterDark: true } : {}),
      isOfficial: false, isPremium: false, isDaily: false, dailyDate: null,
      minResults: visibility === 'group' ? 5 : 20, insightTemplate: null,
      total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0, number: 0,
      createdAt: serverTimestamp(), publishedAt: status === 'published' ? serverTimestamp() : null,
      expiresAt: Timestamp.fromMillis(Date.now() + Math.min(Math.max(p.expiresHours, 1), 24 * 30) * 3_600_000),
    });
    b.set(doc(db, C.tallies, ref.id), { counts: {} });
    b.set(doc(db, C.pollAuthors, ref.id), { uid, title, createdAt: serverTimestamp() });
    const userPatch: Record<string, unknown> = { badges: arrayUnion('first_poll') };
    if (isPublic) Object.assign(userPatch, { pollDay: today, pollCount: todayCount + 1 });
    b.update(doc(db, C.users, uid), userPatch);
    try { await b.commit(); } catch (e) { fail(e, 'poll_rejected'); }
    return ref.id;
  },

  myPolls: async (): Promise<MyPoll[]> => {
    const snap = await getDocs(query(collection(db, C.pollAuthors), where('uid', '==', me()), orderBy('createdAt', 'desc'), qLimit(100)));
    const out = await Promise.all(snap.docs.map(async (a) => {
      try {
        const q = await getDoc(doc(db, C.questions, a.id));
        const d = q.data();
        if (!d) return null;
        return { id: a.id, title: d.title, status: d.status, visibility: d.visibility, after_dark: d.afterDark === true || d.visibility === 'after_dark', total: d.total ?? 0, created_at: ts(d.createdAt) ?? '', expires_at: ts(d.expiresAt) };
      } catch { return null; }
    }));
    return out.filter((x): x is MyPoll => !!x);
  },

  // ---- confessions --------------------------------------------------------
  confessions: async (cursor?: DocumentSnapshot | null): Promise<{ items: Confession[]; cursor: DocumentSnapshot | null }> => {
    const uid = me();
    const blocked = await blockedCategories();
    const snap = await getDocs(query(collection(db, C.confessions), where('status', '==', 'approved'), orderBy('createdAt', 'desc'),
      ...(cursor ? [startAfter(cursor)] : []), qLimit(20)));
    const items = await Promise.all(snap.docs.map(async (c) => {
      const d = c.data();
      const mine = await getDoc(doc(db, C.reactions, `${c.id}_${uid}`)).catch(() => null);
      return {
        id: c.id, content: d.content, category_name: d.categoryName ?? null, category_id: d.categoryId ?? null,
        reaction_counts: d.reactions, my_reaction: (mine?.data()?.type as ReactionType) ?? null,
        created_at: ts(d.createdAt) ?? new Date().toISOString(),
      };
    }));
    return {
      items: items.filter((c) => !c.category_id || !blocked.includes(c.category_id)),
      cursor: snap.docs.length === 20 ? snap.docs[snap.docs.length - 1] : null,
    };
  },

  submitConfession: async (content: string, categoryId: string | null) => {
    const uid = me();
    const text = content.trim();
    if (text.length < 10 || text.length > 500) throw new Error('invalid_length');
    if (hasPII(text)) throw new Error('contains_personal_info');
    const u = (await getDoc(doc(db, C.users, uid))).data() ?? {};
    const today = istDay();
    const count = u.confDay === today ? u.confCount ?? 0 : 0;
    if (count >= 5) throw new Error('rate_limited');
    const cat = categoryId ? (await getDoc(doc(db, C.categories, categoryId))).data() : null;
    const status = isRisky(text) ? 'pending' : 'approved';
    const ref = doc(collection(db, C.confessions));
    const b = writeBatch(db);
    b.set(ref, {
      content: text, categoryId, categoryName: cat?.name ?? null, status,
      reactions: { relate: 0, surprised: 0, deep: 0, unexpected: 0 }, reportCount: 0, createdAt: serverTimestamp(),
    });
    b.set(doc(db, C.confessionAuthors, ref.id), { uid, createdAt: serverTimestamp() });
    b.update(doc(db, C.users, uid), { confDay: today, confCount: count + 1, badges: arrayUnion('first_confession') });
    try { await b.commit(); } catch (e) { fail(e, 'confession_rejected'); }
    return { id: ref.id, status: status as 'approved' | 'pending' };
  },

  react: async (confessionId: string, reaction: ReactionType | null) => {
    const uid = me();
    const rRef = doc(db, C.reactions, `${confessionId}_${uid}`);
    const cRef = doc(db, C.confessions, confessionId);
    const prev = (await getDoc(rRef)).data()?.type as ReactionType | undefined;
    if ((prev ?? null) === reaction) return { counts: (await getDoc(cRef)).data()!.reactions, mine: reaction };
    const b = writeBatch(db);
    const patch: Record<string, unknown> = {};
    if (prev) patch[`reactions.${prev}`] = increment(-1);
    if (reaction) patch[`reactions.${reaction}`] = increment(1);
    b.update(cRef, patch);
    if (!reaction) b.delete(rRef);
    else if (prev) b.update(rRef, { type: reaction });
    else b.set(rRef, { cid: confessionId, uid, type: reaction });
    await b.commit();
    return { counts: (await getDoc(cRef)).data()!.reactions as Record<ReactionType, number>, mine: reaction };
  },

  report: async (type: 'question' | 'confession' | 'group', id: string, reason: string, _details?: string) => {
    if (type === 'group') return;
    const uid = me();
    const rRef = doc(db, C.reports, `${type}_${id}_${uid}`);
    if ((await getDoc(rRef).catch(() => null))?.exists()) return; // already reported
    const tRef = doc(db, type === 'question' ? C.questions : C.confessions, id);
    const t = (await getDoc(tRef)).data()!;
    const next = (t.reportCount ?? 0) + 1;
    const b = writeBatch(db);
    b.set(rRef, { uid, type, targetId: id, reason, status: 'open', createdAt: serverTimestamp() });
    const patch: Record<string, unknown> = { reportCount: next };
    // three independent reports pull it from public view until a moderator decides
    if (next >= 3 && type === 'confession' && t.status === 'approved') patch.status = 'under_review';
    if (next >= 3 && type === 'question' && t.status === 'published' && !t.isOfficial) patch.status = 'pending_review';
    b.update(tRef, patch);
    await b.commit();
  },

  // ---- profile ------------------------------------------------------------
  profile: async (): Promise<Profile | null> => {
    const u = auth.currentUser;
    if (!u) return null;
    const ref = doc(db, C.users, u.uid);
    let snap = await getDoc(ref);
    if (!snap.exists()) {
      const accountType = u.isAnonymous ? 'guest' : u.providerData.some((p) => p.providerId === 'google.com') ? 'google' : 'email';
      await writeBatch(db).set(ref, {
        nickname: null, avatarSeed: Math.random().toString(16).slice(2, 14), country: null, language: 'en', accountType,
        ageConfirmedAt: null, onboardedAt: null,
        notificationPrefs: { daily: true, trending: false, challenge: true, poll: true, max_per_day: 2 },
        blockedCategoryIds: [], badges: [], streak: { current: 0, longest: 0, lastDay: null, total: 0 },
        createdAt: serverTimestamp(),
      }).commit();
      snap = await getDoc(ref);
    }
    const d = snap.data()!;
    return {
      id: u.uid, nickname: d.nickname ?? null, avatar_seed: d.avatarSeed, country: d.country ?? null, language: d.language ?? 'en',
      account_type: d.accountType, age_confirmed_at: ts(d.ageConfirmedAt), onboarding_completed_at: ts(d.onboardedAt),
      notification_prefs: d.notificationPrefs, blocked_category_ids: d.blockedCategoryIds ?? [],
      after_dark: d.afterDark === true, after_dark_at: ts(d.afterDarkAt),
    };
  },

  updateProfile: async (patch: Partial<Pick<Profile, 'nickname' | 'country' | 'language' | 'notification_prefs' | 'blocked_category_ids' | 'account_type'>>) => {
    const map: Record<string, unknown> = {};
    if ('nickname' in patch) map.nickname = patch.nickname;
    if ('country' in patch) map.country = patch.country;
    if ('language' in patch) map.language = patch.language;
    if ('notification_prefs' in patch) map.notificationPrefs = patch.notification_prefs;
    if ('blocked_category_ids' in patch) map.blockedCategoryIds = patch.blocked_category_ids;
    if ('account_type' in patch) map.accountType = patch.account_type;
    await writeBatch(db).update(doc(db, C.users, me()), map).commit();
  },

  /**
   * Turns After dark on or off. On: the screen has just re-checked the birth date and shown the
   * content note; the rules accept it only with a fresh server-time stamp. Off: your own
   * after-dark links are paused so nobody can keep sending to them.
   */
  setAfterDark: async (on: boolean) => {
    const uid = me();
    const ref = doc(db, C.users, uid);
    try {
      await writeBatch(db).update(ref, on ? { afterDark: true, afterDarkAt: serverTimestamp() } : { afterDark: false, afterDarkAt: null }).commit();
    } catch (e) { fail(e, 'after_dark_unavailable'); }
    if (!on) await inboxApi.pauseAfterDark(uid).catch(() => {});
  },

  completeOnboarding: async (p: { ageConfirmed: boolean; country: string; language: string; nickname: string | null }) => {
    if (!p.ageConfirmed) throw new Error('age_requirement_not_met');
    if (p.nickname && !/^[A-Za-z0-9 _.-]{2,24}$/.test(p.nickname)) throw new Error('invalid_nickname');
    await api.profile(); // make sure the doc exists
    await writeBatch(db).update(doc(db, C.users, me()), {
      ageConfirmedAt: serverTimestamp(), onboardedAt: serverTimestamp(),
      country: p.country === 'ZZ' ? null : p.country, language: p.language, nickname: p.nickname,
    }).commit();
  },

  stats: async (): Promise<ProfileStats> => {
    const uid = me();
    const [u, polls, confs, premium, badgeDocs] = await Promise.all([
      getDoc(doc(db, C.users, uid)),
      getCountFromServer(query(collection(db, C.pollAuthors), where('uid', '==', uid))),
      getCountFromServer(query(collection(db, C.confessionAuthors), where('uid', '==', uid))),
      getDoc(doc(db, C.premium, uid)).catch(() => null),
      getDocs(collection(db, C.badges)),
    ]);
    const d = u.data() ?? {};
    const s = d.streak ?? { current: 0, longest: 0, lastDay: null, total: 0 };
    const today = istDay();
    const alive = s.lastDay != null && today - s.lastDay <= 2;
    const earned = new Set<string>(d.badges ?? []);
    return {
      answered: s.total ?? 0,
      current_streak: alive ? s.current : 0,
      longest_streak: s.longest ?? 0,
      answered_today: s.lastDay === today,
      polls_created: polls.data().count,
      confessions: confs.data().count,
      is_premium: !!premium?.exists(),
      badges: badgeDocs.docs.filter((b) => earned.has(b.id)).map((b) => ({ slug: b.id, name: b.data().name, description: b.data().description, icon: b.data().icon, earned_at: '' })),
    };
  },

  badges: async () => {
    const snap = await getDocs(query(collection(db, C.badges), orderBy('sort')));
    return snap.docs.map((b) => ({ slug: b.id, name: b.data().name, description: b.data().description, icon: b.data().icon, is_premium: !!b.data().isPremium }));
  },

  exportData: async () => {
    const uid = me();
    const [u, answers, polls, confs, links] = await Promise.all([
      getDoc(doc(db, C.users, uid)),
      getDocs(query(collection(db, C.answers), where('uid', '==', uid))),
      getDocs(query(collection(db, C.pollAuthors), where('uid', '==', uid))),
      getDocs(query(collection(db, C.confessionAuthors), where('uid', '==', uid))),
      inboxApi.exportAll(uid),
    ]);
    const social = await socialApi.exportAll().catch(() => null);
    return {
      exported_at: new Date().toISOString(),
      profile: u.data() ?? null,
      answers: answers.docs.map((a) => ({ question_id: a.data().qid, answer: a.data().option, answered_at: ts(a.data().createdAt) })),
      polls: polls.docs.map((p) => ({ question_id: p.id, title: p.data().title, created_at: ts(p.data().createdAt) })),
      confessions: confs.docs.map((c) => ({ confession_id: c.id, created_at: ts(c.data().createdAt) })),
      anonymous_question_links: links,
      public_profile: social,
    };
  },

  /**
   * Removes the profile and the links to your polls and confessions, then the
   * sign-in account. Votes remain as anonymous counts: their ids contain a random
   * account id that no longer belongs to anyone.
   */
  deleteAccount: async () => {
    const u = auth.currentUser;
    if (!u) throw new Error('not_authenticated');
    const uid = u.uid;
    const [polls, confs, reactions] = await Promise.all([
      getDocs(query(collection(db, C.pollAuthors), where('uid', '==', uid))),
      getDocs(query(collection(db, C.confessionAuthors), where('uid', '==', uid))),
      getDocs(query(collection(db, C.reactions), where('uid', '==', uid))),
    ]);
    for (const d of [...polls.docs, ...confs.docs]) await deleteDoc(d.ref);
    await inboxApi.deleteAll(uid);
    await socialApi.deleteAll().catch(() => {});
    for (const r of reactions.docs) {
      const cRef = doc(db, C.confessions, r.data().cid);
      await writeBatch(db).delete(r.ref).update(cRef, { [`reactions.${r.data().type}`]: increment(-1) }).commit().catch(() => {});
    }
    await deleteDoc(doc(db, C.users, uid));
    try {
      await deleteUser(u);
    } catch (e) {
      if ((e as { code?: string }).code === 'auth/requires-recent-login') throw new Error('requires_recent_login');
      throw e;
    }
    resetAnsweredCache();
  },
};

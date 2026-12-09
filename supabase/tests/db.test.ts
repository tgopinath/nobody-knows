/**
 * Voting-integrity and privacy tests. Runs every migration + seed against an
 * embedded Postgres (PGlite) with a tiny Supabase auth stub, then exercises the
 * database exactly as a signed-in client would (role `authenticated`, RLS on).
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
let db: PGlite;

async function asUser<T = any>(uid: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  try {
    const res = await db.query<T>(sql, params);
    return res.rows;
  } finally {
    await db.exec('reset role');
  }
}

async function rpcError(uid: string, sql: string, params: unknown[] = []): Promise<string> {
  try {
    await asUser(uid, sql, params);
  } catch (e: any) {
    return String(e.message);
  }
  return 'NO_ERROR';
}

async function newUser(opts: { onboard?: boolean } = {}) {
  const id = randomUUID();
  await db.query(`insert into auth.users (id, is_anonymous) values ($1, true)`, [id]);
  if (opts.onboard !== false) {
    await asUser(id, `select public.complete_onboarding(true, 'IN', 'en', null)`);
  }
  return id;
}

async function dailyQuestion(): Promise<{ id: string; answer_options: { id: string }[] }> {
  const [q] = await asUser<any>(await newUser(), `select * from public.get_daily_question()`);
  return q;
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(readFileSync(join(root, 'tests/supabase-stub.sql'), 'utf8'));
  for (const f of readdirSync(join(root, 'migrations')).sort()) {
    await db.exec(readFileSync(join(root, 'migrations', f), 'utf8'));
  }
  await db.exec(readFileSync(join(root, 'seed.sql'), 'utf8'));
});

describe('seed', () => {
  it('loads categories, badges and questions but no answers', async () => {
    const [{ c }] = (await db.query<any>(`select count(*)::int c from categories`)).rows;
    const [{ q }] = (await db.query<any>(`select count(*)::int q from questions where status = 'published'`)).rows;
    const [{ a }] = (await db.query<any>(`select count(*)::int a from answers`)).rows;
    expect(c).toBe(12);
    expect(q).toBeGreaterThan(50);
    expect(a).toBe(0);
  });

  it('has a daily question for today', async () => {
    const q = await dailyQuestion();
    expect(q?.id).toBeTruthy();
  });
});

describe('voting integrity', () => {
  it('one answer per user: a second, different vote is rejected', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    await asUser(u, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[0].id]);
    const err = await rpcError(u, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[1].id]);
    expect(err).toContain('already_answered');
    // resubmitting the same option is idempotent, not a second vote
    await asUser(u, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[0].id]);
    const [{ n }] = (await db.query<any>(`select count(*)::int n from answers where question_id = $1 and user_id = $2`, [q.id, u])).rows;
    expect(n).toBe(1);
  });

  it('the database constraint blocks duplicates even when the function is bypassed', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    await db.query(`insert into answers (question_id, user_id, selected_option) values ($1, $2, 'yes')`, [q.id, u]);
    await expect(
      db.query(`insert into answers (question_id, user_id, selected_option) values ($1, $2, 'no')`, [q.id, u]),
    ).rejects.toThrow(/answers_one_per_user/);
  });

  it('clients cannot insert, update or delete answers directly', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    expect(await rpcError(u, `insert into answers (question_id, user_id, selected_option) values ($1, $2, 'yes')`, [q.id, u])).toMatch(/permission denied/);
    expect(await rpcError(u, `update answers set selected_option = 'no'`)).toMatch(/permission denied/);
    expect(await rpcError(u, `delete from answers`)).toMatch(/permission denied/);
  });

  it('clients cannot touch tallies or counters', async () => {
    const u = await newUser();
    expect(await rpcError(u, `select * from answer_tallies`)).toMatch(/permission denied/);
    expect(await rpcError(u, `update question_counters set total = total + 1000`)).toMatch(/permission denied/);
    expect(await rpcError(u, `select public.maintain_tallies()`)).toMatch(/permission denied/);
  });

  it('rejects options that are not part of the question', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    expect(await rpcError(u, `select public.submit_answer($1, 'hacked')`, [q.id])).toContain('invalid_option');
  });

  it('requires age confirmation before voting', async () => {
    const q = await dailyQuestion();
    const u = await newUser({ onboard: false });
    expect(await rpcError(u, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[0].id])).toContain('age_not_confirmed');
    expect(await rpcError(u, `select public.complete_onboarding(false, 'IN', 'en', null)`)).toContain('age_requirement_not_met');
  });

  it('counts a vote exactly once in the aggregate', async () => {
    const [q] = await asUser<any>(await newUser(), `select * from public.explore_questions('newest', null, 'laughed at a joke', 1, 0)`);
    const before = (await db.query<any>(`select coalesce((select total from question_counters where question_id = $1), 0) t`, [q.id])).rows[0].t;
    const u = await newUser();
    await asUser(u, `select public.submit_answer($1, 'yes')`, [q.id]);
    await rpcError(u, `select public.submit_answer($1, 'no')`, [q.id]);
    const after = (await db.query<any>(`select total t from question_counters where question_id = $1`, [q.id])).rows[0].t;
    expect(after - before).toBe(1);
  });
});

describe('privacy', () => {
  it('users can read only their own answers', async () => {
    const q = await dailyQuestion();
    const a = await newUser();
    const b = await newUser();
    await asUser(a, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[0].id]);
    const mine = await asUser(a, `select * from answers`);
    const theirs = await asUser(b, `select * from answers where user_id = $1`, [a]);
    expect(mine.length).toBe(1);
    expect(theirs.length).toBe(0);
  });

  it('results are locked until you answer', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    expect(await rpcError(u, `select public.get_question_results($1)`, [q.id])).toContain('answer_required');
  });

  it('suppresses percentages below the minimum threshold and reveals them after', async () => {
    const [q] = await asUser<any>(await newUser(), `select * from public.explore_questions('newest', null, 'sing in the shower', 1, 0)`);
    const first = await newUser();
    const [{ r }] = await asUser<any>(first, `select public.submit_answer($1, 'yes') r`, [q.id]);
    expect(r.suppressed).toBe(true);
    expect(r.options[0].votes).toBeUndefined();
    expect(r.options[0].pct).toBeUndefined();

    // 19 more real votes: 14 yes, 5 no → 15/20 = 75%
    for (let i = 0; i < 19; i++) {
      await asUser(await newUser(), `select public.submit_answer($1, $2)`, [q.id, i < 14 ? 'yes' : 'no']);
    }
    const [{ r: res }] = await asUser<any>(first, `select public.get_question_results($1) r`, [q.id]);
    expect(res.suppressed).toBe(false);
    expect(res.total).toBe(20);
    expect(res.my_option).toBe('yes');
    const yes = res.options.find((o: any) => o.id === 'yes');
    expect(Number(yes.pct)).toBe(75);
    expect(res.options.reduce((s: number, o: any) => s + o.votes, 0)).toBe(20);
  });

  it('never exposes who created a poll or wrote a confession', async () => {
    const u = await newUser();
    expect(await rpcError(u, `select created_by from questions limit 1`)).toMatch(/permission denied/);
    expect(await rpcError(u, `select * from confession_authors`)).toMatch(/permission denied/);
    const rows = await asUser(u, `select id, content from confessions`);
    expect(Array.isArray(rows)).toBe(true);
  });

  it('a user cannot read another user’s profile', async () => {
    const a = await newUser();
    const b = await newUser();
    expect((await asUser(b, `select * from users where id = $1`, [a])).length).toBe(0);
    expect(await rpcError(b, `update users set is_suspended = true where id = $1`, [b])).toMatch(/permission denied/);
  });
});

describe('groups', () => {
  it('hides group questions from non-members and keeps answers secret from the owner', async () => {
    const owner = await newUser();
    const [{ g: groupId }] = await asUser<any>(owner, `select (public.create_group('Flatmates')).id as g`);
    const [{ code }] = (await db.query<any>(`select invite_code code from groups where id = $1`, [groupId])).rows;
    const [{ qid }] = await asUser<any>(owner,
      `select public.create_poll('Who here has eaten someone else''s food?', null, (select id from categories limit 1), 'yes_no', '["Yes","No"]'::jsonb, 48, 'group', $1) qid`,
      [groupId]);

    const outsider = await newUser();
    expect((await asUser(outsider, `select * from public.get_question($1)`, [qid])).length).toBe(0);
    expect(await rpcError(outsider, `select public.submit_answer($1, 'o1')`, [qid])).toContain('question_not_found');

    const members = [await newUser(), await newUser(), await newUser()];
    for (const m of members) {
      await asUser(m, `select public.join_group($1)`, [code]);
      await asUser(m, `select public.submit_answer($1, 'o1')`, [qid]);
    }
    // 3 votes < group minimum of 5 → suppressed even for the owner
    await asUser(owner, `select public.submit_answer($1, 'o2')`, [qid]);
    const [{ r }] = await asUser<any>(owner, `select public.get_question_results($1) r`, [qid]);
    expect(r.suppressed).toBe(true);
    expect((await asUser(owner, `select * from answers where question_id = $1`, [qid])).length).toBe(1); // only their own
  });
});

describe('content rules', () => {
  it('rejects confessions with personal info and sends risky ones to review', async () => {
    const u = await newUser();
    expect(await rpcError(u, `select public.submit_confession('call me on 98765 43210 tonight', null)`)).toContain('contains_personal_info');
    const [{ r }] = await asUser<any>(u, `select public.submit_confession('I sometimes pretend to be busy so I don''t have to talk to anyone.', null) r`);
    expect(r.status).toBe('approved');
    const [{ r: risky }] = await asUser<any>(u, `select public.submit_confession('Sometimes I want to kill my alarm clock honestly', null) r`);
    expect(risky.status).toBe('pending');
  });

  it('hides a confession after three reports', async () => {
    const author = await newUser();
    const [{ r }] = await asUser<any>(author, `select public.submit_confession('I have never once read the terms and conditions.', null) r`);
    for (let i = 0; i < 3; i++) {
      await asUser(await newUser(), `select public.report_content('confession', $1, 'spam', null)`, [r.id]);
    }
    const viewer = await newUser();
    expect((await asUser(viewer, `select id from confessions where id = $1`, [r.id])).length).toBe(0);
  });

  it('limits free users to two public polls a day and holds them for review', async () => {
    const u = await newUser();
    const create = `select public.create_poll($1, null, (select id from categories limit 1), 'yes_no', '["Yes","No"]'::jsonb, 24, 'public', null) id`;
    const [{ id }] = await asUser<any>(u, create, ['Do you sniff new books when you open them?']);
    await asUser(u, create, ['Do you clap when the plane lands safely?']);
    expect(await rpcError(u, create, ['Do you keep a spare phone charger in every room?'])).toContain('poll_limit_reached');
    const other = await newUser();
    expect((await asUser(other, `select * from public.get_question($1)`, [id])).length).toBe(0);
  });
});

describe('streaks', () => {
  it('starts a streak and awards the first badge', async () => {
    const q = await dailyQuestion();
    const u = await newUser();
    await asUser(u, `select public.submit_answer($1, $2)`, [q.id, q.answer_options[0].id]);
    const [{ s }] = await asUser<any>(u, `select public.my_profile_stats() s`);
    expect(s.current_streak).toBe(1);
    expect(s.answered).toBe(1);
    expect(s.badges.map((b: any) => b.slug)).toContain('first_answer');
  });
});

// One-time (idempotent) setup for the Nobody Knows collections in the shared
// gopinath-apps Firestore database: composite indexes + seed content.
// Uses the signed-in Firebase CLI through its MCP server. Never writes answers:
// every number in the app comes from real votes.
//
//   node scripts/setup-firestore.mjs            # indexes + seed
//   node scripts/setup-firestore.mjs --indexes  # indexes only
//   node scripts/setup-firestore.mjs --seed     # seed only
import { readFileSync } from 'node:fs';
import { withFirebaseMcp } from './firebase-mcp.mjs';

const PROJECT = 'gopinath-apps';
const DB = `projects/${PROJECT}/databases/(default)`;
const only = process.argv[2];
const seed = JSON.parse(readFileSync(new URL('../firebase/seed.json', import.meta.url), 'utf8'));
const indexes = JSON.parse(readFileSync(new URL('../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;

function value(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
}
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, value(v)]));

const istDate = (offsetDays = 0) => new Date(Date.now() + 19_800_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

await withFirebaseMcp(async (call) => {
  if (only !== '--seed') {
    const existing = await call('firestore_list_indexes', { parent: `${DB}/collectionGroups/-` }).catch(() => '');
    for (const ix of indexes) {
      const sig = ix.fields.map((f) => `${f.fieldPath}`).join(',');
      try {
        await call('firestore_create_index', {
          parent: `${DB}/collectionGroups/${ix.collectionGroup}`,
          index: { queryScope: ix.queryScope, fields: ix.fields.map((f) => ({ fieldPath: f.fieldPath, order: f.order })) },
        });
        console.log('index requested:', ix.collectionGroup, sig);
      } catch (e) {
        const msg = String(e.message);
        if (/already exists|ALREADY_EXISTS/i.test(msg)) console.log('index exists:', ix.collectionGroup, sig);
        else console.log('index FAILED:', ix.collectionGroup, sig, msg.slice(0, 200));
      }
    }
    void existing;
  }
  if (only === '--indexes') return;

  const add = async (collectionId, documentId, data) => {
    try {
      await call('firestore_add_document', { parent: `${DB}/documents`, collectionId, documentId, document: { fields: fields(data) } });
      return 'added';
    } catch (e) {
      if (/already exists|ALREADY_EXISTS/i.test(String(e.message))) return 'exists';
      throw e;
    }
  };

  console.log('config:', await add('nk_config', 'app', seed.config));
  const catById = Object.fromEntries(seed.categories.map((c) => [c.id, c]));
  const counts = {};
  for (const q of seed.questions) counts[q.cat] = (counts[q.cat] ?? 0) + 1;
  for (const c of seed.categories) await add('nk_categories', c.id, { ...c, status: 'active', questionCount: counts[c.id] ?? 0 });
  console.log('categories:', seed.categories.length);
  for (const b of seed.badges) await add('nk_badges', b.id, b);
  console.log('badges:', seed.badges.length);

  const now = new Date();
  let n = 0;
  for (const q of seed.questions) {
    n += 1;
    const id = `q${String(n).padStart(4, '0')}`;
    const cat = catById[q.cat];
    const r = await add('nk_questions', id, {
      number: n,
      title: q.title, titleLower: q.title.toLowerCase(), description: q.description,
      categoryId: cat.id, categoryName: cat.name, categoryIcon: cat.icon,
      type: q.type, options: q.options, optionIds: q.options.map((o) => o.id),
      status: 'published', visibility: 'public', groupId: null,
      isOfficial: true, isPremium: false, isDaily: q.dailyOffset !== null, dailyDate: q.dailyOffset !== null ? istDate(q.dailyOffset) : null,
      minResults: 20, insightTemplate: q.insight,
      total: 0, trendDay: 0, trendCount: 0, shareCount: 0, reportCount: 0,
      createdAt: now, publishedAt: now, expiresAt: null,
    });
    await add('nk_tallies', id, { counts: {} });
    if (n % 10 === 0 || n === seed.questions.length) console.log(`questions: ${n}/${seed.questions.length} (${r})`);
  }
});

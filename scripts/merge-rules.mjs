// Firestore rules in gopinath-apps are shared by several apps. This fetches the
// LIVE rules, replaces only the NOBODY KNOWS block, and writes firebase/firestore.rules.
// Always run this right before `npm run deploy:rules`.
import { readFileSync, writeFileSync } from 'node:fs';
import { withFirebaseMcp } from './firebase-mcp.mjs';

const BEGIN = '    // ── NOBODY KNOWS (begin)';
const END = '    // ── NOBODY KNOWS (end)';
const block = readFileSync(new URL('../firebase/nk.rules', import.meta.url), 'utf8').trimEnd();

const live = await withFirebaseMcp((call) => call('firebase_get_security_rules', { type: 'firestore' }));
if (!live.includes("service cloud.firestore")) throw new Error('Could not read live rules:\n' + live);

let merged;
if (live.includes(BEGIN)) {
  const a = live.indexOf(BEGIN);
  const b = live.indexOf(END) + END.length;
  merged = live.slice(0, a) + block + live.slice(b);
} else {
  // insert before the first catch-all / shared users block, keeping every other app's rules verbatim
  const anchor = live.indexOf('    match /users/{uid}/{rest=**}') >= 0 ? live.indexOf('    match /users/{uid}/{rest=**}') : live.indexOf('    match /{document=**}');
  if (anchor < 0) throw new Error('No anchor found in live rules');
  merged = live.slice(0, anchor) + block + '\n\n\n' + live.slice(anchor);
}
writeFileSync(new URL('../firebase/firestore.rules', import.meta.url), merged);
writeFileSync(new URL('../firebase/firestore.live-backup.rules', import.meta.url), live);
console.log('Wrote firebase/firestore.rules (live backup in firebase/firestore.live-backup.rules)');

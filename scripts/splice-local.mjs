// Splices firebase/nk.rules into the local firebase/firestore.rules so the rules
// tests run against the current block. Does not touch the live rules — deploying
// still goes through `npm run deploy:rules`, which re-fetches the live file first.
import { readFileSync, writeFileSync } from 'node:fs';

const BEGIN = '    // ── NOBODY KNOWS (begin)';
const END = '    // ── NOBODY KNOWS (end)';
const file = new URL('../firebase/firestore.rules', import.meta.url);
const block = readFileSync(new URL('../firebase/nk.rules', import.meta.url), 'utf8').trimEnd();
const local = readFileSync(file, 'utf8');
const a = local.indexOf(BEGIN);
const b = local.indexOf(END);
if (a < 0 || b < 0) throw new Error('NOBODY KNOWS block not found in firebase/firestore.rules');
writeFileSync(file, local.slice(0, a) + block + local.slice(b + END.length));
console.log('Spliced firebase/nk.rules into firebase/firestore.rules (local only)');

import { readFileSync } from 'node:fs';
import { withFirebaseMcp } from './firebase-mcp.mjs';
const src = readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8');
console.log(await withFirebaseMcp((call) => call('firebase_validate_security_rules', { type: 'firestore', source: src })));

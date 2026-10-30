/** TASK-P2-108d (QA): redact token-bearing URLs/fields in captured logs/evidence, in place. Usage: redact-evidence.ts <file|dir>... */
import { redactPathInPlace } from './lib/redact.ts';
let n = 0; for (const p of process.argv.slice(2)) n += redactPathInPlace(p);
console.log(`redact-evidence: ${n} file(s) rewritten in ${process.argv.slice(2).join(' ')}`);

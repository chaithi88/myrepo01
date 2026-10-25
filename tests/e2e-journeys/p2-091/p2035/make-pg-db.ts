/** P2-091 (QA): fresh TCP-pg DB for one p2-035 run: create, strict migrate.mjs, seed. Prints the URL on the last line. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJourneyDb } from '../lib/pgdb.ts';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const [name, migrateLog] = process.argv.slice(2);
if (!name?.startsWith('rg_qa_p2091_')) { console.error('usage: make-pg-db.ts rg_qa_p2091_<x> <migrate.txt>'); process.exit(2); }
const db = await createJourneyDb(process.env.RG_QA_PG_ADMIN_URL!, name, { repoRoot: REPO, migrateLog });
console.error(`created ${db.redacted}; migrate exit ${db.migrate.exitCode}; applied ${db.migrate.applied.length}`);
console.log(db.url);

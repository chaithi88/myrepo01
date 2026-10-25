import { dropJourneyDb } from '../lib/pgdb.ts';
const name = process.argv[2];
if (!name?.startsWith('rg_qa_p2091_')) process.exit(2);
await dropJourneyDb(process.env.RG_QA_PG_ADMIN_URL!, name); console.error(`dropped ${name}`);

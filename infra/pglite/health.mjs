#!/usr/bin/env node
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { CLOUD_DATA, EDGE_DATA, PLACEHOLDER_URLS } from './paths.mjs';

async function check(dataDir, label) {
  if (!fs.existsSync(dataDir)) {
    console.error(`[health] FAIL ${label}: data dir missing (${dataDir}). Run: npm run start`);
    return false;
  }
  const db = await PGlite.create(dataDir);
  try {
    const v = await db.query('select version() as v');
    const tables = await db.query(`
      SELECT count(*)::int AS n
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    const tenant = await db.query(`SELECT count(*)::int AS n FROM tenant`).catch(() => ({ rows: [{ n: -1 }] }));
    console.log(`[health] OK ${label}`);
    console.log(`  version: ${v.rows[0].v}`);
    console.log(`  public_tables: ${tables.rows[0].n}`);
    console.log(`  tenant_rows: ${tenant.rows[0].n}`);
    return tables.rows[0].n > 0;
  } finally {
    await db.close();
  }
}

console.log('[health] placeholders:');
console.log(`  PGlite cloud: ${PLACEHOLDER_URLS.CLOUD_DATABASE_URL}`);
console.log(`  PGlite edge:  ${PLACEHOLDER_URLS.EDGE_DATABASE_URL}`);
console.log(`  TCP cloud:    ${PLACEHOLDER_URLS.CLOUD_DATABASE_URL_TCP}`);
console.log(`  TCP edge:     ${PLACEHOLDER_URLS.EDGE_DATABASE_URL_TCP}`);

const okCloud = await check(CLOUD_DATA, 'rideguard_cloud');
const okEdge = await check(EDGE_DATA, 'rideguard_edge');
if (!okCloud || !okEdge) {
  process.exitCode = 1;
  console.error('[health] FAILED');
} else {
  console.log('[health] PASSED');
}

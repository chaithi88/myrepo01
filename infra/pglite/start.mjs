#!/usr/bin/env node
/**
 * Provision disposable PGlite data dirs for cloud + edge planes.
 * PGlite is in-process WASM Postgres — no TCP listen on :5432.
 */
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { CLOUD_DATA, EDGE_DATA, DATA_ROOT, PLACEHOLDER_URLS } from './paths.mjs';

async function ensureDb(dataDir, label) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = await PGlite.create(dataDir);
  const v = await db.query('select version() as v');
  console.log(`[start] ${label}: ready`);
  console.log(`  dataDir: ${dataDir}`);
  console.log(`  version: ${v.rows[0].v}`);
  await db.close();
}

fs.mkdirSync(DATA_ROOT, { recursive: true });
await ensureDb(CLOUD_DATA, 'rideguard_cloud');
await ensureDb(EDGE_DATA, 'rideguard_edge');

const marker = `${DATA_ROOT}/.started`;
fs.writeFileSync(
  marker,
  JSON.stringify(
    {
      startedAt: new Date().toISOString(),
      cloudData: CLOUD_DATA,
      edgeData: EDGE_DATA,
      placeholders: PLACEHOLDER_URLS,
      note: 'PGlite is not a TCP server; Backend wires via @electric-sql/pglite or uses GHA/real Postgres URLs',
    },
    null,
    2,
  ) + '\n',
);
console.log(`[start] marker written: ${marker}`);
console.log('[start] TCP placeholders (for real Postgres / GHA):');
console.log(`  CLOUD_DATABASE_URL=${PLACEHOLDER_URLS.CLOUD_DATABASE_URL_TCP}`);
console.log(`  EDGE_DATABASE_URL=${PLACEHOLDER_URLS.EDGE_DATABASE_URL_TCP}`);
console.log('[start] PGlite placeholders:');
console.log(`  CLOUD_DATABASE_URL=${PLACEHOLDER_URLS.CLOUD_DATABASE_URL}`);
console.log(`  EDGE_DATABASE_URL=${PLACEHOLDER_URLS.EDGE_DATABASE_URL}`);

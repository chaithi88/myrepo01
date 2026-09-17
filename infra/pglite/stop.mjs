#!/usr/bin/env node
/**
 * Stop / dispose local PGlite data (destructive reset of disposable DBs).
 * Pass --keep to only remove markers without deleting data dirs.
 */
import fs from 'node:fs';
import { DATA_ROOT, CLOUD_DATA, EDGE_DATA } from './paths.mjs';

const keep = process.argv.includes('--keep');

function rmrf(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

if (keep) {
  for (const f of ['.started', '.migrated']) {
    const p = `${DATA_ROOT}/${f}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  console.log('[stop] markers removed; data dirs kept');
} else {
  rmrf(CLOUD_DATA);
  rmrf(EDGE_DATA);
  rmrf(DATA_ROOT);
  console.log('[stop] removed disposable PGlite data under infra/pglite/data/');
}

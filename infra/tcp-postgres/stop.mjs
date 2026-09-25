#!/usr/bin/env node
/**
 * Stop TCP Postgres cluster.
 * Default: stop only (PRESERVE data).
 * Wipe data only with --reset or RESET=1.
 */
import fs from 'node:fs';
import {
  CLUSTER_DATA,
  DATA_ROOT,
  STATE_FILE,
  wantReset,
} from './paths.mjs';
import { stopCluster, statusCluster } from './pgctl.mjs';

const reset = wantReset();
const st = await statusCluster();
if (st.running) {
  await stopCluster();
  console.log('[stop] postmaster stopped');
} else {
  console.log('[stop] not running');
}

if (reset) {
  if (fs.existsSync(DATA_ROOT)) {
    fs.rmSync(DATA_ROOT, { recursive: true, force: true });
    console.log(`[stop] wiped ${DATA_ROOT}`);
  }
} else {
  if (fs.existsSync(STATE_FILE)) {
    try {
      fs.unlinkSync(STATE_FILE);
    } catch {
      /* ignore */
    }
  }
  console.log(`[stop] data preserved under ${CLUSTER_DATA} (pass --reset to wipe)`);
}

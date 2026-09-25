#!/usr/bin/env node
import fs from 'node:fs';
import {
  STATE_FILE,
  CLUSTER_DATA,
  CLOUD_DATABASE_URL,
  EDGE_DATABASE_URL,
  PG_HOST,
  PG_PORT,
} from './paths.mjs';
import { statusCluster } from './pgctl.mjs';

const st = await statusCluster();
console.log(JSON.stringify({
  running: st.running,
  detail: st.detail,
  host: PG_HOST,
  port: PG_PORT,
  clusterData: CLUSTER_DATA,
  stateFile: fs.existsSync(STATE_FILE) ? STATE_FILE : null,
  CLOUD_DATABASE_URL,
  EDGE_DATABASE_URL,
}, null, 2));
process.exit(st.running ? 0 : 1);

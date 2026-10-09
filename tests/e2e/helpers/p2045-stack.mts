/**
 * TASK-P2-045 browser stack: real cloud-api (buildApp) on 127.0.0.1:${P2045_API_PORT:-4070}
 * over a FRESH sql.js file (never the 4000/4100 demo, never 5432 Postgres), plus a QA-only
 * fixture side port 127.0.0.1:${P2045_FIXTURE_PORT:-4074} that is NOT part of the product.
 *
 * Fixture port operations (documented in SUMMARY):
 *   POST /qa/visits-exited {sessionId}  — the ONLY state write: marks session visits exited and
 *        batches closed. No cloud-api route performs this (exit is observed by edge), and A2 close
 *        needs it (RG016:33).
 *   POST /qa/read {sql, params}         — read-only SELECT for backend-state assertions.
 * Everything else (cases, holds, proposals, approvals, close, reopen) goes through the API.
 *
 * Run: AUTH_MODE=signed-synthetic npx tsx tests/e2e/helpers/p2045-stack.mts
 */
import http from 'node:http';
import path from 'node:path';
import { startHarness } from '../../acceptance/p2-045/harness.ts';

const EVID = process.env.P2045_EVIDENCE_DIR ?? path.resolve('evidence/test-runs/2026-10-09-p2-045');
const API_PORT = Number(process.env.P2045_API_PORT ?? 4070);
const FIX_PORT = Number(process.env.P2045_FIXTURE_PORT ?? 4074);
const DB = process.env.P2045_DB ?? path.join(EVID, 'db', 'qa-rcc-ui.sqlite');

const h = await startHarness({ port: API_PORT, dbPath: DB });

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => resolve(s ? JSON.parse(s) : {}));
  });
}

const fx = http.createServer(async (req, res) => {
  try {
    const body = await readBody(req);
    let out: unknown;
    if (req.method === 'POST' && req.url === '/qa/visits-exited') {
      await h.db.run(`UPDATE vehicle_visit SET state = 'exited' WHERE session_id = ? AND state NOT IN ('exited', 'cancelled')`, [body.sessionId]);
      await h.db.run(`UPDATE batch SET state = 'closed' WHERE session_id = ? AND state <> 'closed'`, [body.sessionId]);
      out = { ok: true };
    } else if (req.method === 'POST' && req.url === '/qa/read') {
      const sql = String(body.sql ?? '');
      if (!/^\s*select\b/i.test(sql) || sql.includes(';')) throw new Error('read-only SELECT only');
      out = await h.db.all(sql, body.params ?? []);
    } else {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  } catch (e) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e) }));
  }
});
fx.listen(FIX_PORT, '127.0.0.1');
console.log(`P2-045 stack: API ${h.baseUrl} (sqljs ${DB}); QA fixture side port 127.0.0.1:${FIX_PORT}`);
const stop = async () => {
  fx.close();
  await h.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

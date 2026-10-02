/**
 * Independent SEC-010 re-check probe (TASK-P2-027c).
 * Synthetic/local only. Does not rubber-stamp the Backend suite.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openCloudDb, type DbClient } from '/workspace/rideguard-wt-security-p2027c/services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '/workspace/rideguard-wt-security-p2027c/services/cloud-api/src/db/seed.ts';
import { IDS } from '/workspace/rideguard-wt-security-p2027c/services/cloud-api/src/db/ids.ts';
import { buildApp } from '/workspace/rideguard-wt-security-p2027c/services/cloud-api/src/app.ts';
import { authHeaders } from '/workspace/rideguard-wt-security-p2027c/services/cloud-api/test/helpers/authHeaders.ts';
import type { FastifyInstance } from 'fastify';

const ROOT = '/workspace/rideguard-wt-security-p2027c';
const FETCHABLE = /^(https?:|data:|blob:|\/\/)/i;
const MEDIA_PATH = /\/(media|photos?|files|objects|uploads|signed-urls?|avatars?|thumbnails?|presign)(\/|$)/i;
const MEDIA_KEY = /(photo|mediaUrl|signedUrl|imageUrl|avatar|thumbnail|presign|evidencePointer)/i;

const passes: string[] = [];
function pass(name: string) {
  passes.push(name);
  console.log(`PASS ${passes.length} ${name}`);
}

function read(rel: string) {
  return readFileSync(`${ROOT}/${rel}`, 'utf8');
}

function collectLeaks(value: unknown, path: string, hits: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectLeaks(item, `${path}[${index}]`, hits));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (MEDIA_KEY.test(key)) hits.push(`${path}.${key}`);
      if (typeof child === 'string' && /^(https?:|data:|blob:|\/\/|sim:\/\/)/i.test(child.trim())) {
        hits.push(`${path}.${key}=${child.slice(0, 80)}`);
      }
      collectLeaks(child, `${path}.${key}`, hits);
    }
  }
}

async function main() {
  const register = read('services/cloud-api/src/routes/register.ts');
  const routeLiterals = [...register.matchAll(/app\.(get|post|put|patch|delete)<[\s\S]*?>\(\s*'([^']+)'/g)].map((m) => m[2]);
  const routeLiterals2 = [...register.matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)].map((m) => m[2]);
  const routes = [...new Set([...routeLiterals, ...routeLiterals2])];
  const mediaRoutes = routes.filter((r) => MEDIA_PATH.test(r));
  assert.deepEqual(mediaRoutes, [], `media routes in register.ts: ${mediaRoutes.join(',')}`);
  assert.equal(routes.some((r) => r.includes('/observations')), true);
  assert.equal(/@fastify\/static|fastify-static/.test(register), false);
  pass(`register.ts route literals (${routes.length}) have no photo/media/object fetch path`);

  const openapi = read('packages/contracts/openapi/openapi.yaml');
  const openapiPaths = [...openapi.matchAll(/^  (\/[^:]+):/gm)].map((m) => m[1]);
  const mediaOpenapi = openapiPaths.filter((p) => MEDIA_PATH.test(p));
  assert.deepEqual(mediaOpenapi, []);
  pass(`openapi paths (${openapiPaths.length}) have no photo/media fetch path`);

  const schema = read('database/schema.sql');
  const sqlite = read('database/sqlite/schema.sqlite.sql');
  for (const [label, sql] of [['pg', schema], ['sqlite', sqlite]] as const) {
    assert.equal(/CREATE TABLE (media_object|student_photo)\b/i.test(sql), false, label);
    const student = sql.match(/CREATE TABLE(?: IF NOT EXISTS)? student \([\s\S]*?\);/);
    assert.ok(student, label);
    assert.equal(/photo|media|image|url/i.test(student[0]), false, student[0]);
  }
  pass('student table has no photo/media/url column; no media_object table');

  const db: DbClient = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  const app: FastifyInstance = await buildApp(db);
  await app.ready();
  try {
    const printed = app.printRoutes();
    assert.equal(MEDIA_PATH.test(printed), false, printed);
    pass('runtime printRoutes has no photo/media/object fetch path');

    const columns = await db.all<{ name: string }>(`PRAGMA table_info(student)`);
    const names = columns.map((c) => c.name);
    assert.ok(names.includes('display_name'));
    assert.ok(names.every((n) => !/photo|media|image|url/i.test(n)), names.join(','));
    const tables = await db.all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('media_object', 'student_photo')`,
    );
    assert.deepEqual(tables, []);
    pass('live sqlite student columns and tables match the absence inventory');

    async function inject(method: string, url: string, actorId: string, schoolId: string, body?: unknown, extra?: Record<string, string>) {
      return app.inject({
        method,
        url,
        headers: authHeaders(actorId, schoolId, extra?.idem, extra?.sessionId ? { 'x-session-id': extra.sessionId } : undefined),
        payload: body as object | undefined,
      });
    }

    async function startSession(schoolDate: string, prefix: string) {
      const create = await inject('POST', '/v1/sessions', IDS.userOakRcc, IDS.schoolOak, {
        schoolId: IDS.schoolOak,
        schoolDate,
        mode: 'STANDARD',
        policyRevision: 1,
      }, { idem: `${prefix}-create` });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, IDS.userOakRcc, IDS.schoolOak, { expectedVersion: 1 }, { idem: `${prefix}-start` });
      assert.equal(start.statusCode, 200, start.body);
      return sessionId;
    }

    const sessionId = await startSession('2026-10-12', 'p2027c-read');
    const reads = [
      await inject('GET', '/v1/parent/today?schoolDate=2026-10-12', IDS.userOakGuardianAvery, IDS.schoolOak),
      await inject('GET', '/v1/pickup-plans?schoolDate=2026-10-12', IDS.userOakGuardianAvery, IDS.schoolOak),
      await inject('GET', `/v1/sessions/${sessionId}/snapshot`, IDS.userOakRcc, IDS.schoolOak),
    ];
    const hits: string[] = [];
    for (const res of reads) {
      assert.equal(res.statusCode, 200, res.body);
      collectLeaks(res.json(), 'body', hits);
    }
    assert.deepEqual(hits, []);
    pass('guardian today, pickup plans, and staff snapshot leak no media URL or evidencePointer');

    const forbidden = [
      'https://cdn.example/schools/oak/students/avery.jpg?sig=raw-capability',
      'http://127.0.0.1/photo.png',
      'HTTPS://CDN.EXAMPLE/Student.JPG',
      '  https://cdn.example/trim.jpg',
      '\nhttp://cdn.example/newline.jpg',
      'data:image/png;base64,AAAA',
      'Data:text/plain,hello',
      'blob:http://localhost/photo',
      'BLOB:null/uuid',
      '//cdn.example/student.jpg',
      '  //cdn.example/padded.jpg',
    ];
    const denySession = await startSession('2026-10-13', 'p2027c-deny');
    for (const [index, evidencePointer] of forbidden.entries()) {
      const res = await inject('POST', '/v1/observations', IDS.userOakRcc, IDS.schoolOak, {
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 700 + index,
        observedAt: '2026-10-13T21:00:00.000Z',
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
        evidencePointer,
      }, { idem: `p2027c-deny-${index}`, sessionId: denySession });
      assert.equal(res.statusCode, 400, `${evidencePointer} -> ${res.body}`);
      const json = res.json() as { code?: string; message?: string };
      assert.equal(json.code, 'EVIDENCE_URL_FORBIDDEN');
      const serialized = JSON.stringify(json);
      assert.equal(serialized.includes('cdn.example'), false, serialized);
      assert.equal(serialized.includes('127.0.0.1'), false, serialized);
      assert.equal(serialized.includes('base64'), false, serialized);
      assert.equal(/https?:|data:|blob:|\/\//i.test(json.message ?? ''), false, json.message);
    }
    const storedForbidden = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM observation WHERE session_id = ? AND evidence_pointer IS NOT NULL`,
      [denySession],
    );
    assert.equal(Number(storedForbidden?.n ?? 0), 0);
    pass(`fetchable http/https/data/blob/protocol-relative pointers rejected 400 (${forbidden.length}) and not stored or echoed`);

    const batchRes = await inject('POST', '/v1/observations/batch', IDS.userOakRcc, IDS.schoolOak, {
      sessionId: denySession,
      observations: [{
        deviceId: 'sim-lpr-p1p2',
        deviceSequence: 880,
        observedAt: '2026-10-13T21:05:00.000Z',
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
        evidencePointer: 'https://cdn.example/batch-photo.jpg',
      }],
    }, { idem: 'p2027c-batch-deny' });
    assert.equal(batchRes.statusCode, 400, batchRes.body);
    assert.equal(batchRes.json().code, 'EVIDENCE_URL_FORBIDDEN');
    assert.equal(JSON.stringify(batchRes.json()).includes('cdn.example'), false);
    const storedBatch = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM observation WHERE session_id = ? AND device_sequence = 880`,
      [denySession],
    );
    assert.equal(Number(storedBatch?.n ?? 0), 0);
    pass('batch ingest uses the same guard (400, pointer not stored, URL not echoed)');

    const simSession = await startSession('2026-10-14', 'p2027c-sim');
    const simPointer = 'sim://lpr/sim-lpr-p1p2/SYN001';
    const sim = await inject('POST', '/v1/observations', IDS.userOakRcc, IDS.schoolOak, {
      deviceId: 'sim-lpr-p1p2',
      deviceSequence: 42,
      observedAt: '2026-10-14T21:00:00.000Z',
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      simulationMode: true,
      evidencePointer: simPointer,
    }, { idem: 'p2027c-sim', sessionId: simSession });
    assert.equal(sim.statusCode, 202, sim.body);
    const simBody = sim.json() as Record<string, unknown>;
    assert.equal(JSON.stringify(simBody).includes('sim://'), false);
    assert.equal(simBody.evidencePointer, undefined);
    const row = await db.get<{ evidence_pointer: string }>(
      `SELECT evidence_pointer FROM observation WHERE id = ?`,
      [simBody.receiptId],
    );
    assert.equal(row?.evidence_pointer, simPointer);
    const afterReads = [
      await inject('GET', `/v1/sessions/${simSession}/snapshot`, IDS.userOakRcc, IDS.schoolOak),
      await inject('GET', '/v1/parent/today?schoolDate=2026-10-14', IDS.userOakGuardianAvery, IDS.schoolOak),
    ];
    for (const res of afterReads) {
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.body.includes('sim://'), false);
      assert.equal(res.body.includes(simPointer), false);
    }
    pass('sim:// accepted, stored, and not echoed on receipt or later reads');

    // Residuals recorded, not treated as claimed-control failures.
    const zwsp = `\u200Bhttps://cdn.example/zwsp.jpg`;
    const zwspRes = await inject('POST', '/v1/observations', IDS.userOakRcc, IDS.schoolOak, {
      deviceId: 'sim-lpr-p1p2',
      deviceSequence: 901,
      observedAt: '2026-10-14T21:10:00.000Z',
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      simulationMode: true,
      evidencePointer: zwsp,
    }, { idem: 'p2027c-zwsp', sessionId: simSession });
    const zwspStored = await db.get<{ evidence_pointer: string | null }>(
      `SELECT evidence_pointer FROM observation WHERE session_id = ? AND device_sequence = 901`,
      [simSession],
    );
    console.log(`NOTE zwsp-prefix status=${zwspRes.statusCode} code=${zwspRes.json()?.code ?? ''} stored=${zwspStored?.evidence_pointer ? 'yes' : 'no'} echoed=${JSON.stringify(zwspRes.json()).includes('cdn.example')}`);
    assert.equal(JSON.stringify(zwspRes.json()).includes('cdn.example'), false);

    const fileRes = await inject('POST', '/v1/observations', IDS.userOakRcc, IDS.schoolOak, {
      deviceId: 'sim-lpr-p1p2',
      deviceSequence: 902,
      observedAt: '2026-10-14T21:11:00.000Z',
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      simulationMode: true,
      evidencePointer: 'file:///tmp/student.jpg',
    }, { idem: 'p2027c-file', sessionId: simSession });
    console.log(`NOTE file-scheme status=${fileRes.statusCode} code=${fileRes.json()?.code ?? ''} echoed=${fileRes.body.includes('student.jpg')}`);
    assert.equal(fileRes.body.includes('/tmp/student.jpg'), false);

    const raw = await inject('POST', '/v1/observations', IDS.userOakRcc, IDS.schoolOak, {
      deviceId: 'sim-lpr-p1p2',
      deviceSequence: 903,
      observedAt: '2026-10-14T21:12:00.000Z',
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      simulationMode: true,
      evidencePointer: 'sim://lpr/ok',
      rawPayload: { photoUrl: 'https://cdn.example/raw-payload.jpg' },
    }, { idem: 'p2027c-raw', sessionId: simSession });
    assert.equal(raw.statusCode, 202, raw.body);
    assert.equal(raw.body.includes('raw-payload'), false);
    const snap = await inject('GET', `/v1/sessions/${simSession}/snapshot`, IDS.userOakRcc, IDS.schoolOak);
    assert.equal(snap.body.includes('raw-payload'), false);
    const meta = await db.get<{ metadata_json: string }>(
      `SELECT metadata_json FROM observation WHERE session_id = ? AND device_sequence = 903`,
      [simSession],
    );
    assert.equal((meta?.metadata_json ?? '').includes('raw-payload.jpg'), true);
    console.log('NOTE rawPayload https URL is stored in metadata_json and not returned on receipt or snapshot');
    pass('residual probes: error/read bodies do not echo rejected or stored URL strings');

    void FETCHABLE;
    console.log(`SUMMARY passes=${passes.length} fail=0`);
  } finally {
    await app.close();
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

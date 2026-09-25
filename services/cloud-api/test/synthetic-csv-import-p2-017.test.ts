/**
 * TASK-P2-017 / SEC-005 — Synthetic CSV roster/guardian import.
 * Happy path + malicious privilege/unknown columns + cross-school + idempotent commit.
 * Synthetic only. Does NOT close SEC-005. No G1.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, '../fixtures/imports');

let db: DbClient;
let app: FastifyInstance;

function headers(actorId: string, schoolId: string, idem?: string) {
  const h: Record<string, string> = {
    authorization: `Bearer ${actorId}`,
    'x-school-id': schoolId,
    'content-type': 'application/json',
  };
  if (idem) h['idempotency-key'] = idem;
  return h;
}

async function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: headers(opts.actorId, opts.schoolId, opts.idem),
    payload: opts.body as object | undefined,
  });
}

function loadCsv(name: string): string {
  return readFileSync(path.join(FIX, name), 'utf8');
}

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-017 / SEC-005 synthetic CSV import', () => {
  it('rejects malicious privilege column (role=school_admin)', async () => {
    const res = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-malicious-role',
      body: { csv: loadCsv('malicious-import.csv'), filename: 'malicious-import.csv' },
    });
    assert.equal(res.statusCode, 400, res.body);
    assert.equal(res.json().code, 'IMPORT_PRIVILEGE_COLUMN_REJECTED');
  });

  it('rejects unknown privilege column (is_admin)', async () => {
    const res = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-malicious-is-admin',
      body: {
        csv: loadCsv('malicious-unknown-privilege-column.csv'),
        filename: 'malicious-unknown-privilege-column.csv',
      },
    });
    assert.equal(res.statusCode, 400, res.body);
    assert.equal(res.json().code, 'IMPORT_PRIVILEGE_COLUMN_REJECTED');
  });

  it('rejects permission escalation value school_admin', async () => {
    const res = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-malicious-perm',
      body: {
        csv: loadCsv('malicious-permission-escalation.csv'),
        filename: 'malicious-permission-escalation.csv',
      },
    });
    assert.equal(res.statusCode, 400, res.body);
    assert.equal(res.json().code, 'IMPORT_PERMISSION_INVALID');
  });

  it('role-gates: guardian cannot create import', async () => {
    const res = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakGuardianAvery,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-guardian-denied',
      body: { csv: loadCsv('happy-path.csv') },
    });
    assert.equal(res.statusCode, 403, res.body);
  });

  it('happy path: validate → preview → commit; relationship review pending; no auto guardianship', async () => {
    const create = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-happy-create',
      body: { csv: loadCsv('happy-path.csv'), filename: 'happy-path.csv' },
    });
    assert.equal(create.statusCode, 201, create.body);
    const job = create.json();
    assert.equal(job.status, 'validated');
    assert.ok(job.checksumSha256);
    assert.ok(job.importerVersion);
    assert.ok(job.preview.studentCreates >= 1);
    assert.ok(job.preview.missingRowsAreNotDeletions === true);

    const preview = await inject('GET', `/v1/imports/${job.importId}/preview`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
    });
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().preview.missingRowsAreNotDeletions, true);

    const beforeRels = await db.all<{ id: string }>(
      `SELECT id FROM guardian_student_relationship WHERE school_id = ?`,
      [IDS.schoolOak],
    );

    const commit = await inject('POST', `/v1/imports/${job.importId}/commit`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-happy-commit',
      body: {},
    });
    assert.equal(commit.statusCode, 200, commit.body);
    const committed = commit.json();
    assert.equal(committed.status, 'committed');
    assert.ok(committed.commitResult.studentCreates >= 1);
    assert.ok(committed.commitResult.missingRowsAreNotDeletions === true);

    // New student exists
    const nova = await db.get<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM student WHERE school_id = ? AND external_id = ?`,
      [IDS.schoolOak, 'SYN-OAK-NEW1'],
    );
    assert.ok(nova);
    assert.equal(nova!.display_name, 'Nova Synthetic');

    // Alice display updated
    const alice = await db.get<{ display_name: string }>(
      `SELECT display_name FROM student WHERE id = ?`,
      [IDS.studentAlice],
    );
    assert.equal(alice!.display_name, 'Alice Synthetic Updated');

    // Relationship reviews created invitations; relationship table not silently expanded for Nova
    assert.ok(committed.commitResult.relationshipReviewsCreated >= 1);
    assert.ok((committed.commitResult.invitationIds as string[]).length >= 1);

    const pending = await db.get<{ state: string }>(
      `SELECT state FROM guardian_invitation WHERE id = ?`,
      [committed.commitResult.invitationIds[0]],
    );
    assert.equal(pending!.state, 'pending_school_approval');

    const novaRel = await db.get<{ id: string }>(
      `SELECT id FROM guardian_student_relationship
       WHERE school_id = ? AND student_id = ?`,
      [IDS.schoolOak, nova!.id],
    );
    assert.equal(novaRel, undefined, 'must not auto-activate guardianship on commit');

    // Pre-existing relationships still present (partial import ≠ delete)
    const afterRels = await db.all<{ id: string }>(
      `SELECT id FROM guardian_student_relationship WHERE school_id = ?`,
      [IDS.schoolOak],
    );
    assert.ok(afterRels.length >= beforeRels.length);
  });

  it('cross-school external id is conflict (not stolen)', async () => {
    const create = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-cross-school',
      body: { csv: loadCsv('cross-school-abuse.csv'), filename: 'cross-school-abuse.csv' },
    });
    assert.equal(create.statusCode, 201, create.body);
    assert.ok(create.json().preview.conflicts >= 1);

    const commit = await inject('POST', `/v1/imports/${create.json().importId}/commit`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-cross-school-commit',
      body: {},
    });
    assert.equal(commit.statusCode, 200, commit.body);
    assert.ok(commit.json().commitResult.conflicts >= 1);

    const stolen = await db.get<{ id: string }>(
      `SELECT id FROM student WHERE school_id = ? AND external_id = ?`,
      [IDS.schoolOak, 'SYN-PINE-C1'],
    );
    assert.equal(stolen, undefined);

    const pineStill = await db.get<{ school_id: string }>(
      `SELECT school_id FROM student WHERE external_id = ?`,
      ['SYN-PINE-C1'],
    );
    assert.equal(pineStill!.school_id, IDS.schoolPine);
  });

  it('commit is idempotent by checksum+school', async () => {
    const csv =
      'student_external_id,student_display_name,classroom_id\nSYN-OAK-IDEM1,Idempotent Kid,room-101\n';
    const a = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-idem-a',
      body: { csv, filename: 'idem.csv' },
    });
    assert.equal(a.statusCode, 201, a.body);
    const commit1 = await inject('POST', `/v1/imports/${a.json().importId}/commit`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-idem-commit-1',
      body: {},
    });
    assert.equal(commit1.statusCode, 200, commit1.body);

    const b = await inject('POST', '/v1/imports', {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-idem-b',
      body: { csv, filename: 'idem.csv' },
    });
    assert.equal(b.statusCode, 201, b.body);
    const commit2 = await inject('POST', `/v1/imports/${b.json().importId}/commit`, {
      actorId: IDS.userOakAdmin,
      schoolId: IDS.schoolOak,
      idem: 'p2-017-idem-commit-2',
      body: {},
    });
    assert.equal(commit2.statusCode, 200, commit2.body);
    assert.equal(commit2.json().idempotentReplay, true);

    const kids = await db.all<{ id: string }>(
      `SELECT id FROM student WHERE school_id = ? AND external_id = ?`,
      [IDS.schoolOak, 'SYN-OAK-IDEM1'],
    );
    assert.equal(kids.length, 1, 'idempotent commit must not duplicate student');
  });
});

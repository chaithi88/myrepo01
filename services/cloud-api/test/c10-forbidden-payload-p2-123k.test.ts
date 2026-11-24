/**
 * P2-123k-b C10: runtime forbiddenPayloadKeys in insertSuccessAuditEvent must
 * match Architect's catalogs (including email, phone, address, nonce hash,
 * QR payload, claim id, and the pre-existing denylist keys), with casing and
 * snake_case/camelCase variants, including nested objects and arrays.
 * A forbidden key is rejected and no audit_event row is written.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { insertSuccessAuditEvent } from '../src/util/auditEvent.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

const catalog = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../packages/contracts/audit/audit-events.p2-120g.json'),
    'utf8',
  ),
) as { forbiddenPayloadKeys: string[] };

const CATALOG_KEYS = catalog.forbiddenPayloadKeys;
const ADDED = [
  'email', 'phone', 'address', 'nonceHash', 'nonce_hash', 'qrPayload',
  'claimId', 'claim_id', 'acceptTokenHash', 'delegateDisplayName',
];

function variants(key: string): string[] {
  const snake = key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
  return [...new Set([key, key.toUpperCase(), snake])];
}

async function countAudits(db: DbClient, entityId: string) {
  return Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [entityId]))?.c ?? 0);
}

async function emit(
  db: DbClient,
  entityId: string,
  beforeState: Record<string, unknown> | null,
  afterState: Record<string, unknown> | null,
) {
  await insertSuccessAuditEvent(db, {
    tenantId: IDS.tenant,
    schoolId: IDS.schoolOak,
    actorId: IDS.userOakAdmin,
    action: 'c10.probe',
    entityType: 'probe',
    entityId,
    reason: 'c10_probe',
    stateVersion: 1,
    beforeState,
    afterState,
  });
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-123k-b C10 runtime forbiddenPayloadKeys (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    before(async () => {
      db = await openTestDb(driver);
    });
    after(async () => {
      await db.close();
    });

    it('catalog includes the C10 additions and a legal payload is stored', async () => {
      for (const k of ADDED) assert.equal(CATALOG_KEYS.includes(k), true, `catalog missing ${k}`);
      const id = `c10-ok-${driver}`;
      const before = await countAudits(db, id);
      await emit(db, id, { status: 'draft', version: 1 }, {
        status: 'active',
        version: 2,
        schoolDate: '2028-07-01', // KEEP: legal audit payload field, not a POST /v1/sessions schoolDate
        mode: 'STANDARD',
        policyRevision: 1,
        actorRole: 'school_admin',
      });
      assert.equal(await countAudits(db, id), before + 1);
    });

    it('each catalog key, case/snake variants, and nested forms are rejected and write no row', async () => {
      const cases: { label: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[] = [];
      for (const key of CATALOG_KEYS) {
        for (const form of variants(key)) {
          cases.push({ label: `after.${form}`, before: { state: 'ok', version: 1 }, after: { [form]: 'synthetic-secret' } });
          cases.push({ label: `before.${form}`, before: { [form]: 'synthetic-secret' }, after: { state: 'ok', version: 1 } });
          cases.push({
            label: `nested ${form}`,
            before: null,
            after: { safe: [{ wrapper: { [form]: 'synthetic-secret' } }] },
          });
        }
      }
      for (const c of cases) {
        const id = `c10-bad-${driver}-${c.label}`.slice(0, 80);
        const n0 = await countAudits(db, id);
        await assert.rejects(
          () => emit(db, id, c.before, c.after),
          (err: unknown) => {
            assert.ok(err instanceof Error, `${c.label} did not throw`);
            const msg = String((err as Error).message);
            assert.equal(msg.includes('synthetic-secret'), false, `${c.label} echoed the value`);
            return true;
          },
        );
        assert.equal(await countAudits(db, id), n0, `${c.label} wrote a row`);
      }
    });
  });
}

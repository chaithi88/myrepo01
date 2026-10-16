/**
 * P2-085 (QA-owned) G-RC fixtures. phase "api" (API running on E2E_API_URL): Standard session via POST /v1/sessions
 * as Oak admin + start; Avery creates Jordan delegations (Standard + Enhanced) via POST /v1/delegations.
 * phase "db" (API STOPPED; CLOUD_SQLITE_PATH must be a /tmp/p2085-db throwaway): QR presentation + fresh visit per
 * mode, then restriction_ref on Avery->Jordan relationship 99999999-...901. Prints export lines.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { mintSyntheticToken } from '@rideguard/api-client';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';
const AVERY = '33333333-3333-4333-8333-333333333306';
const STATE = '/tmp/p2085-db/rc-state.json';
const phase = process.argv[2];
async function api(method: string, path: string, actor: string, body?: unknown) {
  const tok = await (mintSyntheticToken as any)(actor);
  const r = await fetch(`${process.env.E2E_API_URL}${path}`, { method, headers: { authorization: `Bearer ${tok}`, 'x-school-id': IDS.schoolOak,
    'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); console.error(method, path, r.status, JSON.stringify(j).slice(0, 200)); return { status: r.status, body: j as any };
}
async function main() {
  if (phase === 'api') {
    const d = new Date(SEED_SCHOOL_DATE + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); const stdDate = d.toISOString().slice(0, 10);
    const s = await api('POST', '/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: stdDate, mode: 'STANDARD', policyRevision: 1 });
    if (s.status !== 201) throw new Error('session create failed');
    const sid = s.body.sessionId ?? s.body.id ?? s.body.session?.sessionId;
    await api('POST', `/v1/sessions/${sid}/start`, IDS.userOakAdmin, { expectedVersion: s.body.version ?? s.body.session?.version ?? 1 });
    const mk = async (date: string) => (await api('POST', '/v1/delegations', AVERY, { studentId: IDS.studentJordan, delegateName: 'P2085 RC Delegate',
      delegateContact: '+15555550885', schoolDate: date, windowStart: `${date}T00:00:00.000Z`, windowEnd: `${date}T23:59:00.000Z`, consentAcknowledged: true }));
    const ds = await mk(stdDate); const de = await mk(SEED_SCHOOL_DATE);
    const id = (x: any) => x.body.delegationId ?? x.body.id ?? x.body.delegation?.delegationId;
    writeFileSync(STATE, JSON.stringify({ STD: { session: sid, delegation: id(ds), status: ds.status }, ENH: { session: IDS.sessionOakEnhanced, delegation: id(de), status: de.status } }));
    console.log(readFileSync(STATE, 'utf8'));
  } else if (phase === 'db') {
    const p = process.env.CLOUD_SQLITE_PATH ?? ''; if (!p.startsWith('/tmp/p2085-db/')) throw new Error('refusing non-throwaway DB');
    const st = JSON.parse(readFileSync(STATE, 'utf8'));
    const db = await openCloudDb({ driver: 'sqljs', filePath: p } as any);
    const out: string[] = [];
    for (const m of ['STD', 'ENH'] as const) {
      const { session, delegation } = st[m]; if (!delegation) { console.error(m, 'no delegation'); continue; }
      const dl = await db.get<any>(`SELECT state, version, school_date FROM delegation WHERE id = ?`, [delegation]);
      console.error(m, 'delegation as created by Avery', JSON.stringify(dl));
      if (dl?.state !== 'active') { await db.run(`UPDATE delegation SET state = 'active' WHERE id = ?`, [delegation]); console.error(m, 'QA: delegation set active (stands in for delegate approve-access)'); }
      const token = `p2085-rc-${m}-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), delegation, createHash('sha256').update(token).digest('hex')]);
      const visit = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [visit, IDS.tenant, IDS.schoolOak, session]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, IDS.studentJordan]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [visit, session, IDS.studentJordan]);
      const dis = await db.get(`SELECT id, state FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [session, IDS.studentJordan]);
      console.error(m, 'dismissal', JSON.stringify(dis ?? null));
      out.push(`export E2E_P2085_RC_${m}_DELEGATION=${delegation} E2E_P2085_RC_${m}_QR=${token} E2E_P2085_RC_${m}_VISIT=${visit} E2E_P2085_RC_${m}_SESSION=${session}`);
    }
    await db.run(`UPDATE guardian_student_relationship SET restriction_ref = 'synthetic-restricted-visibility' WHERE id = '99999999-9999-4999-8999-999999999901'`);
    await db.close(); out.push('export E2E_P2085_RC_READY=1'); console.log(out.join('\n'));
  } else throw new Error('phase api|db');
}
main().catch((e) => { console.error(e); process.exit(1); });

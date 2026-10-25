/**
 * TASK-P2-091 (QA-owned): shared journey helpers. Synthetic data only.
 * Fixture IDs come from the product synthetic seed id table (fixture data, not oracle logic).
 * Oracles live in the journeys and cite docs/source-package specs, the OpenAPI and proposals.
 */
import { randomUUID } from 'node:crypto';
import { IDS } from '../../../../services/cloud-api/src/db/ids.js';
import type { DbClient } from '../../../../services/cloud-api/src/db/client.js';
import { http, type Res } from './http.ts';
import { check, expectStatus } from './runner.ts';

export { IDS, randomUUID };
export const OAK = IDS.schoolOak;
export const PINE = IDS.schoolPine;
export const LANE = 'L1';
export const ACT = {
  rcc: IDS.userOakRcc,            // rcc_operator + pickup_staff (never elevated)
  teacher: IDS.userOakTeacher,    // classroom_staff
  admin: IDS.userOakAdmin,        // school_admin
  verifier: IDS.userOakVerifier,  // enhanced_verifier (+ exception_operator granted in J4 via API)
  pickup: IDS.userOakExceptionCover, // pickup_staff only
  avery: IDS.userOakGuardianAvery,
  casey: IDS.userOakGuardianCasey, // seeded restricted on Jordan
  pineRcc: IDS.userPineRcc,
  pineGuardian: IDS.userPineGuardian,
};

/** School "today" in America/Chicago (the seed's SEED_SCHOOL_DATE is computed the same way per specs/04 school-local date). */
export function ctDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function ctBoundary(date: string, hhmm: string): number {
  for (const off of ['-05:00', '-06:00']) {
    const t = Date.parse(`${date}T${hhmm}:00${off}`);
    const back = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));
    if (back.startsWith(date) && back.endsWith(hhmm)) return t;
  }
  return Date.parse(`${date}T${hhmm}:00-05:00`);
}
/** Delegation window inside today's CT school date that contains "now". */
export function delegationWindow(): { schoolDate: string; windowStart: string; windowEnd: string } {
  const schoolDate = ctDate();
  const start = Math.max(Date.now() - 30 * 60000, ctBoundary(schoolDate, '00:01'));
  const end = Math.min(Date.now() + 4 * 3600000, ctBoundary(schoolDate, '23:58'));
  return { schoolDate, windowStart: new Date(start).toISOString(), windowEnd: new Date(end).toISOString() };
}

export const get = (path: string, actor: string, school = OAK, label?: string) => http('GET', path, { actor, school, label });
export const post = (path: string, actor: string, body: unknown, opts: { school?: string; idem?: string; label?: string } = {}) =>
  http('POST', path, { actor, school: opts.school ?? OAK, body, idem: opts.idem, label: opts.label });

/** Depth-first search for objects matching a predicate inside any JSON body. */
export function findAll(body: unknown, pred: (o: any) => boolean, acc: any[] = []): any[] {
  if (Array.isArray(body)) body.forEach((x) => findAll(x, pred, acc));
  else if (body && typeof body === 'object') { if (pred(body)) acc.push(body); Object.values(body).forEach((v) => findAll(v, pred, acc)); }
  return acc;
}
const dismissalOf = (studentId: string) => (o: any) => o.studentId === studentId && typeof o.state === 'string' && ('dismissalId' in o || 'id' in o);

export interface DismissalView { state: string; version?: number; releaseCommitId?: string | null; dismissalId?: string }
export async function teacherDismissal(sessionId: string, studentId: string): Promise<{ list?: DismissalView; snap?: DismissalView; r1: Res; r2: Res }> {
  const r1 = await get(`/v1/dismissals?sessionId=${sessionId}`, ACT.teacher, OAK, 'teacher dismissals');
  const r2 = await get(`/v1/sessions/${sessionId}/snapshot`, ACT.teacher, OAK, 'teacher snapshot');
  return { list: findAll(r1.body, dismissalOf(studentId))[0], snap: findAll(r2.body, dismissalOf(studentId))[0], r1, r2 };
}
export async function rccDismissal(sessionId: string, studentId: string): Promise<{ snap?: DismissalView; r: Res; visits: Res }> {
  const r = await get(`/v1/sessions/${sessionId}/snapshot`, ACT.rcc, OAK, 'rcc snapshot');
  const visits = await get(`/v1/visits?sessionId=${sessionId}`, ACT.rcc, OAK, 'rcc visits');
  return { snap: findAll(r.body, dismissalOf(studentId))[0], r, visits };
}
export async function parentChild(guardian: string, studentId: string, schoolDate?: string): Promise<{ child?: any; r: Res }> {
  const r = await get(`/v1/parent/today${schoolDate ? `?schoolDate=${schoolDate}` : ''}`, guardian, OAK, 'parent today');
  return { child: findAll(r.body, (o) => o.studentId === studentId && ('dismissalState' in o || 'broadStatus' in o))[0], r };
}
export async function rccDismissalRow(sessionId: string, dismissalId: string): Promise<any> {
  const r = await get(`/v1/dismissals?sessionId=${sessionId}`, ACT.rcc, OAK, 'rcc dismissals');
  expectStatus(r, 200, undefined, 'GET /v1/dismissals');
  const row = findAll(r.body, (o) => (o.dismissalId ?? o.id) === dismissalId && typeof o.state === 'string')[0];
  check(row, `dismissal ${dismissalId} not in RCC list`);
  return row;
}
export async function visitRow(sessionId: string, visitId: string): Promise<any> {
  const r = await get(`/v1/visits?sessionId=${sessionId}`, ACT.rcc, OAK, 'rcc visits');
  expectStatus(r, 200, undefined, 'GET /v1/visits');
  const row = findAll(r.body, (o) => (o.visitId ?? o.id) === visitId && 'version' in o)[0];
  check(row, `visit ${visitId} not in RCC visits`);
  return row;
}
export async function auditActions(params: string): Promise<{ r: Res; rows: any[] }> {
  const r = await get(`/v1/audit-events?${params}`, ACT.admin, OAK, 'audit events');
  return { r, rows: findAll(r.body, (o) => typeof o.action === 'string' && ('auditId' in o || 'id' in o)) };
}

// ---------------- fixtures that have NO product API (documented harness limitation) ----------------
/** Restrict Avery->Jordan exactly like the seeded Casey->Jordan row (restriction_ref + permissions). */
export async function restrictAveryJordan(db: DbClient): Promise<void> {
  const casey = await db.get<{ p: unknown; r: string | null }>(`SELECT permissions AS p, restriction_ref AS r FROM guardian_student_relationship WHERE id = ?`, [IDS.relCaseyJordan]);
  check(casey && casey.r, 'seeded Casey restriction row missing');
  await db.run(`UPDATE guardian_student_relationship SET permissions = ?, restriction_ref = ? WHERE id = ?`,
    [typeof casey.p === 'string' ? casey.p : JSON.stringify(casey.p), casey.r, IDS.relAveryJordan]);
}

/**
 * authorized_driver fixture (OpenAPI authorizeHandoff, P2-097b "Authorized-driver row (Enhanced, as built)":
 * "no API writes it (seed only)"). Ensures exactly one ACTIVE row for the student at Oak; returns the row id.
 */
export async function ensureAuthorizedDriver(db: DbClient, studentId: string, personRef: string): Promise<string> {
  const rows = await db.all<{ id: string; status: string }>(`SELECT id, status FROM authorized_driver WHERE student_id = ? AND school_id = ?`, [studentId, OAK]);
  const active = rows.find((r) => r.status === 'active');
  if (active) return active.id;
  const id = randomUUID();
  await db.run(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status, version) VALUES (?, ?, ?, ?, ?, 'active', 1)`,
    [id, IDS.tenant, OAK, personRef, studentId]);
  return id;
}
export async function activeAuthorizedDrivers(db: DbClient, studentId: string): Promise<number> {
  const r = await db.get<{ n: string | number }>(`SELECT COUNT(*) AS n FROM authorized_driver WHERE student_id = ? AND school_id = ? AND status = 'active'`, [studentId, OAK]);
  return Number(r?.n ?? 0);
}
/** Toggle ALL of the student's Oak authorized_driver rows (fixture only; used for the "no active row" negative). */
export async function setAuthorizedDriverStatus(db: DbClient, studentId: string, status: 'active' | 'inactive'): Promise<void> {
  await db.run(`UPDATE authorized_driver SET status = ? WHERE student_id = ? AND school_id = ?`, [status, studentId, OAK]);
}

// ---------------- reusable product-API flows ----------------
/** The seeded driver verification(s) on a visit (read-only; P2-101: recorded at seed time, i.e. BEFORE any party). */
export async function seededVerifications(db: { all: (sql: string, args: unknown[]) => Promise<any[]> }, visitId: string): Promise<string[]> {
  return (await db.all(`SELECT id FROM driver_verification WHERE visit_id = ?`, [visitId])).map((r: any) => String(r.id));
}
export async function verify(visitId: string, sessionId: string, person = 'p2091-synthetic-driver', authorizationRevision = 1): Promise<Res> {
  const v = await visitRow(sessionId, visitId);
  return post(`/v1/visits/${visitId}/driver-verifications`, ACT.verifier,
    { expectedVersion: Number(v.version), driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision }, { label: 'driver verification' });
}
export async function handoff(sessionId: string, dismissalId: string, body: Record<string, unknown>, actor = ACT.pickup): Promise<Res> {
  const d = await rccDismissalRow(sessionId, dismissalId);
  return post(`/v1/dismissals/${dismissalId}/handoff`, actor, { expectedVersion: Number(d.version), ...body }, { label: 'handoff' });
}
export async function physical(sessionId: string, dismissalId: string, releaseCommitId: string | null, actor = ACT.pickup): Promise<Res> {
  const d = await rccDismissalRow(sessionId, dismissalId);
  const body: Record<string, unknown> = { expectedVersion: Number(d.version) };
  if (releaseCommitId) body.releaseCommitId = releaseCommitId;
  return post(`/v1/dismissals/${dismissalId}/confirm-physical-handoff`, actor, body, { label: 'physical handoff' });
}

/** Stage a NEW visit for `studentId` through the public RCC/Teacher APIs up to ready_for_pickup. */
export async function stageToReady(sessionId: string, studentId: string, vehicleId: string | null = IDS.vehicleOak): Promise<{ visitId: string; dismissalId: string; batchId: string }> {
  const v = await post('/v1/visits', ACT.rcc, { sessionId, laneId: LANE, ...(vehicleId ? { vehicleId } : {}), studentIds: [studentId], queueImmediately: true }, { label: 'create visit' });
  expectStatus(v, 201, undefined, 'POST /v1/visits');
  const visitId = v.body.visitId ?? v.body.visit?.visitId; check(visitId, 'visitId missing');
  const b = await post('/v1/batches', ACT.rcc, { sessionId, laneId: LANE, visitIds: [visitId] }, { label: 'create batch' });
  check(b.status === 201 || b.status === 200, `POST /v1/batches ${b.status} ${b.text.slice(0, 300)}`);
  const batchId = b.body.batchId ?? b.body.batch?.batchId; check(batchId, 'batchId missing');
  const l = await post(`/v1/batches/${batchId}/lock`, ACT.rcc, { expectedVersion: Number(b.body.version ?? b.body.batch?.version ?? 1), physicalOrderConfirmed: true }, { label: 'lock batch' });
  expectStatus(l, 200, undefined, 'lock batch');
  const s = await post(`/v1/batches/${batchId}/stage`, ACT.rcc, { expectedVersion: Number(l.body.version ?? l.body.batch?.version), studentIds: [studentId] }, { label: 'stage batch' });
  expectStatus(s, 200, undefined, 'stage batch');
  const list = await get(`/v1/dismissals?sessionId=${sessionId}`, ACT.rcc);
  const d = findAll(list.body, (o) => o.studentId === studentId && typeof o.state === 'string' && (o.visitId === visitId || o.visitId == null))[0];
  check(d, 'dismissal for staged student missing');
  const dismissalId = d.dismissalId ?? d.id;
  const a = await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, ACT.teacher, { expectedVersion: Number(d.version) }, { label: 'teacher acknowledge staging' });
  expectStatus(a, 200, undefined, 'acknowledge-staging');
  const d2 = await rccDismissalRow(sessionId, dismissalId);
  const r = await post(`/v1/dismissals/${dismissalId}/ready`, ACT.teacher, { expectedVersion: Number(d2.version) }, { label: 'teacher ready' });
  expectStatus(r, 200, undefined, 'ready');
  const d3 = await rccDismissalRow(sessionId, dismissalId);
  check(d3.state === 'ready_for_pickup', `expected ready_for_pickup, got ${d3.state}`);
  return { visitId, dismissalId, batchId };
}

/** Parent-created delegation -> claim -> approve -> presentation. Returns ids + opaque token (never logged raw). */
export async function delegateQr(studentId: string, guardian = ACT.avery): Promise<{ delegationId: string; claimToken: string; opaqueToken: string; create: Res }> {
  const w = delegationWindow();
  const create = await post('/v1/delegations', guardian, { studentId, delegateName: 'P2-091 Synthetic Delegate', delegateContact: 'synthetic-delegate@example.invalid', ...w, consentAcknowledged: true }, { label: 'create delegation' });
  expectStatus(create, 201, undefined, 'POST /v1/delegations');
  const delegationId = create.body.delegationId; const claimToken = create.body.claimToken;
  check(delegationId && claimToken, 'delegationId/claimToken missing (synthetic claim link)');
  const ap = await http('POST', `/v1/claims/${claimToken}/approve-access`, { body: {}, label: 'claim approve-access' });
  expectStatus(ap, 200, undefined, 'approve-access');
  const pr = await http('POST', `/v1/claims/${claimToken}/presentations`, { body: {}, label: 'claim mint presentation' });
  expectStatus(pr, 200, undefined, 'mint presentation');
  const opaqueToken = pr.body?.presentation?.opaqueToken ?? pr.body?.opaqueToken; check(opaqueToken, 'opaqueToken missing');
  return { delegationId, claimToken, opaqueToken, create };
}

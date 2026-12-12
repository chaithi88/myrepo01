// P2-131p5: observe Backend c4 terminal-visit guard on a Standard session (future school date 2026-12-14, so today's Parent view is untouched).
// Product routes only, synthetic admin/RCC/teacher tokens (/tmp/p131p5/t-*, never printed). Mirrors Backend c4 test setup stdCancelWindow. Observation only.
import fs from 'node:fs';
const API = 'http://127.0.0.1:4201', SCHOOL = '22222222-2222-4222-8222-222222222201';
const tok = Object.fromEntries(['TE', 'AD', 'RCC'].map((k) => [k, fs.readFileSync(`/tmp/p131p5/t-${k}`, 'utf8').trim()]));
const J = '44444444-4444-4444-8444-444444444404', VEH = '66666666-6666-4666-8666-666666666601';
let n = 0; const out = { steps: [] };
async function call(method, path, token, body) {
  const headers = { authorization: `Bearer ${token}`, 'x-school-id': SCHOOL, 'content-type': 'application/json' };
  if (method !== 'GET') headers['idempotency-key'] = `p131p5c4-${Date.now()}-${n++}`;
  const r = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const brief = (r) => ({ status: r.status, code: r.body?.code ?? null, message: r.body?.message ?? null, state: r.body?.state, version: r.body?.version });
const log = (name, r, extra) => { const e = { name, http: brief(r), ...extra }; out.steps.push(e); console.log(name, JSON.stringify(e.http), extra ? JSON.stringify(extra) : ''); return r; };
const dis = async (sid) => { const s = (await call('GET', `/v1/sessions/${sid}/snapshot`, tok.TE)).body; const d = s.dismissals.find((x) => x.studentId === J); return { d, visits: s.visits.map((v) => ({ id: v.visitId, state: v.state, version: v.version })) }; };

async function run(mode, date) {
  const tag = `${mode} ${date}`;
  const c = log(`[${tag}] create session`, await call('POST', '/v1/sessions', tok.AD, { schoolId: SCHOOL, schoolDate: date, mode, policyRevision: 1 }));
  const sid = c.body.sessionId;
  log(`[${tag}] start session`, await call('POST', `/v1/sessions/${sid}/start`, tok.AD, { expectedVersion: 1 }));
  const v = log(`[${tag}] create Jordan car visit`, await call('POST', '/v1/visits', tok.RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: VEH, studentIds: [J], queueImmediately: true }));
  const vid = v.body?.visitId;
  let { d } = await dis(sid);
  log(`[${tag}] Teacher mark-absent Jordan`, await call('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, tok.TE, { expectedVersion: d.version }));
  let st = await dis(sid);
  const vv = st.visits.find((x) => x.id === vid);
  log(`[${tag}] RCC cancel Jordan visit (all_students_non_car)`, await call('POST', `/v1/visits/${vid}/cancel`, tok.RCC, { expectedVersion: vv.version, reasonCode: 'all_students_non_car' }));
  st = await dis(sid); d = st.d;
  log(`[${tag}] school_admin Q2 revert Jordan`, await call('POST', `/v1/dismissals/${d.dismissalId}/revert`, tok.AD, { expectedVersion: d.version, reasonCode: 'recorded_in_error' }), { visits: st.visits.map((x) => x.state) });
  st = await dis(sid); d = st.d;
  log(`[${tag}] Teacher mark-absent Jordan again (NF-33 window)`, await call('POST', `/v1/dismissals/${d.dismissalId}/mark-absent`, tok.TE, { expectedVersion: d.version }));
  st = await dis(sid); d = st.d;
  log(`[${tag}] RCC HANDOFF on cancelled visit (expect c4 409 INVALID_TRANSITION)`, await call('POST', `/v1/dismissals/${d.dismissalId}/handoff`, tok.RCC, { expectedVersion: d.version, visitId: vid }), { dismissalState: d.state, visits: st.visits.map((x) => x.state) });
  log(`[${tag}] RCC confirm-physical-handoff (random commit id) on cancelled visit`, await call('POST', `/v1/dismissals/${d.dismissalId}/confirm-physical-handoff`, tok.RCC, { expectedVersion: d.version, releaseCommitId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' }));
  st = await dis(sid);
  out.steps.push({ name: `[${tag}] after refusals`, rows: [{ dismissal: st.d.state, version: st.d.version, visits: st.visits.map((x) => x.state) }] });
  console.log(`[${tag}] after refusals`, JSON.stringify(st.d.state), st.d.version, JSON.stringify(st.visits.map((x) => x.state)));
}
await run('STANDARD', '2026-12-14');
await run('ENHANCED_SECURITY', '2026-12-15');
fs.writeFileSync(new URL('./c4-terminal-probe.json', import.meta.url).pathname, JSON.stringify(out, null, 1));

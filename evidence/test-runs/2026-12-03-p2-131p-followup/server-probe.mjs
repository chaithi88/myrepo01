// P2-131p follow-up: record real dispositions via Backend P2-131b routes (tip 1902b424, throwaway TCP pg :55496, API :4199)
// with synthetic Teacher (classroom_staff) tokens, then probe server behaviour for plan-change and car visit (STUDENT_UNAVAILABLE).
// Env: API, AV (guardian Avery token), TE (teacher token), RCC (rcc token), SCHOOL. Tokens are never printed.
const API = process.env.API, SCHOOL = process.env.SCHOOL;
const IDS = { alice: '44444444-4444-4444-8444-444444444401', bob: '44444444-4444-4444-8444-444444444402', jordan: '44444444-4444-4444-8444-444444444404', riley: '44444444-4444-4444-8444-444444444405' };
let n = 0;
async function call(method, path, token, body, idem) {
  const headers = { authorization: `Bearer ${token}`, 'x-school-id': SCHOOL, 'content-type': 'application/json' };
  if (method !== 'GET') headers['idempotency-key'] = idem ?? `p131p-probe-${Date.now()}-${n++}`;
  const r = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  return { status: r.status, body: j };
}
const brief = (r) => ({ status: r.status, code: r.body?.code ?? null, message: r.body?.message ?? null, state: r.body?.state ?? undefined, otherMethod: r.body?.otherMethod, requestStatus: r.body?.changeRequest?.disposition ?? undefined });
const today = async () => (await call('GET', '/v1/parent/today', process.env.AV)).body;
const out = { steps: [] };
const log = (name, v) => out.steps.push({ name, ...v });
const sess = (await call('GET', '/v1/sessions?schoolDate=2026-12-03', process.env.RCC)).body;
const snap = (await call('GET', '/v1/sessions/bbbb2222-2222-4222-8222-222222222201/snapshot', process.env.TE)).body;
const row = (sid) => snap.dismissals.find((d) => d.studentId === sid);
log('teacher snapshot dismissals (before)', { rows: snap.dismissals.map((d) => ({ s: d.studentId.slice(-2), state: d.state, version: d.version })) });
const t0 = await today();
log('parent today BEFORE', { fieldKeys: Object.keys(t0.children[0]).sort(), children: t0.children.map((c) => [c.displayName, c.pickupMethod, c.dismissalState, c.otherMethod]) });

const rec = [
  ['Alice absent', IDS.alice, 'mark-absent', null],
  ['Bob bus', IDS.bob, 'dismiss-other-method', 'bus'],
  ['Riley walker', IDS.riley, 'dismiss-other-method', 'walker'],
];
for (const [name, sid, route, method] of rec) {
  const d = row(sid);
  const r = await call('POST', `/v1/dismissals/${d.dismissalId}/${route}`, process.env.TE, method ? { expectedVersion: d.version, method } : { expectedVersion: d.version });
  log(`record ${name} (Teacher)`, { http: brief(r), responseKeys: r.body ? Object.keys(r.body).sort() : null });
}
// refusals worth recording
const jd = row(IDS.jordan);
log('Jordan (ready_for_pickup) absent refused', { http: brief(await call('POST', `/v1/dismissals/${jd.dismissalId}/mark-absent`, process.env.TE, { expectedVersion: jd.version })) });
log('Parent token cannot record (ROLE_DENIED)', { http: brief(await call('POST', `/v1/dismissals/${row(IDS.alice).dismissalId}/mark-absent`, process.env.AV, { expectedVersion: 2 })) });

const t1 = await today();
out.parentTodayAfter = t1;
log('parent today AFTER', { children: t1.children.map((c) => [c.displayName, c.pickupMethod, c.broadStatus, c.dismissalState, c.otherMethod]) });

// Server behaviour per disposition: car visit (what Self-report arrival would be blocked by) and plan-change route.
for (const [name, sid] of [['Alice(absent)', IDS.alice], ['Bob(bus)', IDS.bob], ['Riley(walker)', IDS.riley]]) {
  const v = await call('POST', '/v1/visits', process.env.RCC, { sessionId: 'bbbb2222-2222-4222-8222-222222222201', laneId: 'L1', vehicleId: '66666666-6666-4666-8666-666666666601', studentIds: [sid], queueImmediately: true });
  log(`car visit for ${name}`, { http: brief(v) });
}
const toMethod = { alice: 'car', bob: 'car', riley: 'car', jordan: 'walker' };
for (const [name, sid, k] of [['Alice(absent,no plan)', IDS.alice, 'alice'], ['Bob(bus)', IDS.bob, 'bob'], ['Riley(walker)', IDS.riley, 'riley'], ['Jordan(undecided, car)', IDS.jordan, 'jordan']]) {
  const r = await call('POST', `/v1/pickup-plans/${sid}/change-requests`, process.env.AV, { toMethod: toMethod[k], schoolDate: '2026-12-03', reason: 'p131p probe (synthetic)' });
  log(`plan-change ${name} → ${toMethod[k]}`, { http: brief(r), keys: r.body ? Object.keys(r.body).sort() : null, planAfter: r.body?.plan ? { method: r.body.plan.method, version: r.body.plan.version } : null });
}
log('pickup-plan read exposes eligibility?', { plans: (await call('GET', '/v1/pickup-plans?schoolDate=2026-12-03', process.env.AV)).body });
const t2 = await today();
log('parent today after probes', { children: t2.children.map((c) => [c.displayName, c.pickupMethod, c.dismissalState, c.otherMethod]) });
out.staffLeakCheck = (() => { const s = JSON.stringify(t1); return { hasTeacherUserId: s.includes('33333333-3333-4333-8333-333333333302'), keys: [...new Set(t1.children.flatMap((c) => Object.keys(c)))].sort() }; })();
console.log(JSON.stringify(out, null, 1));

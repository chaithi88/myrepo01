/**
 * P2-068 regression: PickupPlanPanel must do a bounded number of GETs per load.
 * DevOps (P2-063) observed ~668 GETs/load: loadPlans depended on `children`,
 * a fresh array each render, so effect → GET → setState → render → new
 * loadPlans → effect … looped. No DOM test runner is installed, so this test
 * (a) replays React's dependency-compare effect semantics against a counting
 * fake API using the real PickupPlanLoadGate, and (b) guards the component
 * source against reintroducing unstable deps.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PickupPlanLoadGate } from '../src/lib/pickupPlanLoadGate.ts';

function countingApi() {
  const calls = { plans: 0, requests: 0 };
  return {
    calls,
    listPickupPlans: () => {
      calls.plans++;
      return { plans: [{ studentId: 'stu-jordan-oak' }] };
    },
    listPlanChangeRequests: (_s: string) => {
      calls.requests++;
      return { changeRequests: [] };
    },
  };
}

const depsChanged = (a: unknown[] | null, b: unknown[]) =>
  !a || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

/** Simulates mount + re-renders. Each GET resolves with a setState → re-render. */
function simulate(mode: 'legacy' | 'fixed', maxRenders = 1000) {
  const api = countingApi();
  const gate = new PickupPlanLoadGate();
  const schoolDate = '2026-10-15';
  let selected = '';
  let prevPlanDeps: unknown[] | null = null;
  let prevReqDeps: unknown[] | null = null;
  let pendingRenders = 1;
  let renders = 0;
  while (pendingRenders > 0 && renders < maxRenders) {
    pendingRenders--;
    renders++;
    const children = [{ studentId: 'stu-jordan-oak' }]; // fresh every render
    // legacy: useCallback(loadPlans,[api,schoolDate,children,focus]) → new identity each render
    const planDeps = mode === 'legacy' ? [api, schoolDate, children, null] : [api, schoolDate];
    if (depsChanged(prevPlanDeps, planDeps)) {
      prevPlanDeps = planDeps;
      if (mode === 'legacy' || gate.claimPlans(api, schoolDate)) {
        const res = api.listPickupPlans();
        selected = selected || res.plans[0]!.studentId;
        pendingRenders++; // setBusy/setPlans re-render
      }
    }
    const reqDeps = [selected, api, schoolDate];
    if (selected && depsChanged(prevReqDeps, reqDeps)) {
      prevReqDeps = reqDeps;
      if (mode === 'legacy' || gate.claimRequests(api, schoolDate, selected)) {
        api.listPlanChangeRequests(selected);
        pendingRenders++;
      }
    }
  }
  return { ...api.calls, total: api.calls.plans + api.calls.requests, renders };
}

test('legacy deps reproduce unbounded GET loop (documents the bug)', () => {
  const r = simulate('legacy');
  assert.ok(r.total >= 500, `expected runaway GETs, got ${r.total}`);
});

test('fixed PickupPlanPanel load does exactly 1 plans GET + 1 requests GET', () => {
  const r = simulate('fixed');
  assert.equal(r.plans, 1);
  assert.equal(r.requests, 1);
  assert.ok(r.total <= 2);
});

test('gate: same key is not refetched; force and key change do refetch', () => {
  const g = new PickupPlanLoadGate();
  const api = {};
  assert.equal(g.claimPlans(api, 'd1'), true);
  assert.equal(g.claimPlans(api, 'd1'), false);
  assert.equal(g.claimPlans(api, 'd1', true), true); // Refresh / after submit / after cancel
  assert.equal(g.claimPlans(api, 'd2'), true);
  assert.equal(g.claimPlans({}, 'd2'), true); // rebuilt api after Today refresh
  assert.equal(g.claimRequests(api, 'd1', 's1'), true);
  assert.equal(g.claimRequests(api, 'd1', 's1'), false);
  assert.equal(g.claimRequests(api, 'd1', 's2'), true);
  assert.equal(g.claimRequests(api, 'd1', ''), false);
  assert.equal(g.claimRequests(null, 'd1', 's1'), false);
});

test('source guard: loadPlans deps stay stable; cancel path forces API reload, no client plan mutation', () => {
  const src = readFileSync(new URL('../src/components/PickupPlanPanel.tsx', import.meta.url), 'utf8');
  assert.match(src, /\}, \[api, schoolDate\]\);/);
  assert.doesNotMatch(src, /\[api, schoolDate, children/);
  const cancel = src.slice(src.indexOf('async function onCancelRequest'), src.indexOf('const history ='));
  assert.match(cancel, /cancelPlanChangeRequest\(changeRequestId/);
  assert.match(cancel, /loadPlans\(\{ force: true \}\)/);
  assert.match(cancel, /loadRequests\(selectedStudentId, \{ force: true \}\)/);
  assert.doesNotMatch(cancel, /setPlans\(/);
});

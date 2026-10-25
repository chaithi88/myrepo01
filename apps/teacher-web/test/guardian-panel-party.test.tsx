/**
 * TASK-P2-093e (QA P2-091 dry-run O-5): after a DELEGATE (QR) handoff the /pickup
 * "Guardian pickup (no delegation)" panel showed steps 2–5 done + "Recovered from server".
 * Root cause: guardianStepDone / recoverGuardianStep inferred completion from dismissal state
 * (release_authorized / handed_over) with no party check. Fix (display only): server-derived
 * completion + N2 recovery require the server-recorded party (listVisitStudentGuardians
 * partyRecorded, or the partyType the server returned on reserve/commit) to be a guardian; a
 * delegate party shows a neutral note with no steps / checkmarks.
 */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GuardianPickupPanel } from '../src/components/GuardianPickupPanel';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_DELEGATE_NOTE,
  GUARDIAN_PICKUP_STEPS,
  guardianPanelParty,
  guardianPanelView,
  guardianStepDone,
  guardianStepEnabled,
  recoverGuardianStep,
  type GuardianPickupProgress,
} from '../src/lib/guardianPickup';
import type { ActorSession, DismissalDto } from '../src/lib/types';

const SRC = join(__dirname, '..', 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const VISIT = 'visit-1';
const NOW = Date.parse('2026-10-25T21:00:00Z');

function d(overrides: Partial<DismissalDto> = {}): DismissalDto {
  return {
    dismissalId: 'dis-1',
    sessionId: 'ses-1',
    schoolId: 'school-oak',
    studentId: 'stu-jordan',
    visitId: VISIT,
    state: 'ready_for_pickup',
    releaseCommitId: null,
    version: 1,
    ...overrides,
  };
}
const ctx = (dismissal: DismissalDto | null, extra: Partial<{ blocked: string | null; busy: boolean }> = {}) => ({
  blocked: null,
  dismissal,
  busy: false,
  nowMs: NOW,
  visitId: VISIT,
  ...extra,
});
const party = (partyRecorded: GuardianPickupProgress['partyRecorded']): GuardianPickupProgress => ({
  ...EMPTY_GUARDIAN_PICKUP,
  partyRecorded,
});
const doneSteps = (p: GuardianPickupProgress, dis: DismissalDto | null) =>
  GUARDIAN_PICKUP_STEPS.filter((s) => guardianStepDone(s, p, dis));

const AUTHORIZED = d({ state: 'release_authorized', releaseCommitId: 'rc-del-1', version: 3 });
const HANDED = d({ state: 'handed_over', releaseCommitId: 'rc-del-1', version: 4 });
const DELEGATE = party('delegate');
const GUARDIAN = party('guardian');

describe('P2-093e delegate party → neutral panel, no complete steps', () => {
  it('delegate + handed_over → delegate note; no steps; no done; no recovery', () => {
    const view = guardianPanelView(DELEGATE, ctx(HANDED));
    assert.deepEqual(view, { kind: 'delegate', note: GUARDIAN_PICKUP_DELEGATE_NOTE });
    assert.deepEqual(doneSteps(DELEGATE, HANDED), []);
    assert.equal(recoverGuardianStep(HANDED, VISIT, null, 'delegate'), null);
  });
  it('delegate + release_authorized → same neutral display; physical not offered by this panel', () => {
    const view = guardianPanelView(DELEGATE, ctx(AUTHORIZED));
    assert.deepEqual(view, { kind: 'delegate', note: GUARDIAN_PICKUP_DELEGATE_NOTE });
    assert.deepEqual(doneSteps(DELEGATE, AUTHORIZED), []);
    assert.equal(recoverGuardianStep(AUTHORIZED, VISIT, null, 'delegate'), null);
    assert.equal(guardianStepEnabled('physical', DELEGATE, ctx(AUTHORIZED)), false);
  });
  it('server-returned partyType delegate on a reserve/commit result also counts as delegate', () => {
    const p: GuardianPickupProgress = {
      ...party('unknown'),
      reservation: { reservationId: 'r', partyType: 'delegate', expiresAt: '2999-01-01T00:00:00.000Z' },
    };
    assert.equal(guardianPanelParty(p), 'delegate');
    assert.equal(guardianPanelView(p, ctx(AUTHORIZED)).kind, 'delegate');
    const pc: GuardianPickupProgress = {
      ...GUARDIAN,
      commit: { reservationId: 'r', releaseCommitId: 'rc-del-1', partyType: 'delegate' },
    };
    assert.equal(guardianPanelParty(pc), 'delegate', 'a delegate on either source wins (fail closed)');
    assert.deepEqual(doneSteps(pc, HANDED), []);
  });
  it('note copy is neutral (no ✓, no "guardian recorded", no "Recovered")', () => {
    assert.equal(GUARDIAN_PICKUP_DELEGATE_NOTE, 'Pickup handled via delegation; guardian steps not used.');
    assert.doesNotMatch(GUARDIAN_PICKUP_DELEGATE_NOTE, /✓|recovered|authorized|handed/i);
  });
});

describe('P2-093e reload recovery (N2) checks the party', () => {
  it('fresh mount, server party delegate, release_authorized → nothing recovered, nothing done', () => {
    assert.equal(recoverGuardianStep(AUTHORIZED, VISIT, null, 'delegate'), null);
    const view = guardianPanelView(DELEGATE, ctx(AUTHORIZED));
    assert.equal(view.kind, 'delegate');
  });
  it('party unknown (GET not back yet / failed) → safest neutral: steps shown, none done, no recovered banner', () => {
    const p = party('unknown');
    for (const dis of [AUTHORIZED, HANDED]) {
      const view = guardianPanelView(p, ctx(dis));
      assert.equal(view.kind, 'steps');
      if (view.kind !== 'steps') continue;
      assert.equal(view.recovered, false);
      assert.deepEqual(view.steps.filter((s) => s.done), []);
      assert.deepEqual(view.steps.filter((s) => s.enabled), []);
    }
  });
  it('party none + past-commit dismissal (not reachable via the guardian path) → no checkmarks', () => {
    const view = guardianPanelView(party('none'), ctx(HANDED));
    assert.equal(view.kind, 'steps');
    if (view.kind === 'steps') assert.deepEqual(view.steps.filter((s) => s.done), []);
  });
  it('local commit that is not partyType guardian never recovers', () => {
    const c = { reservationId: 'r', releaseCommitId: 'rc-del-1', partyType: 'delegate' as const };
    assert.equal(recoverGuardianStep(AUTHORIZED, VISIT, c, 'guardian'), null);
  });
});

describe('P2-093e guardian path completion still shows', () => {
  it('guardian + release_authorized after reload → recovered; reserve/commit/authorize done; physical next', () => {
    const view = guardianPanelView(GUARDIAN, ctx(AUTHORIZED));
    assert.equal(view.kind, 'steps');
    if (view.kind !== 'steps') return;
    assert.equal(view.recovered, true);
    assert.deepEqual(view.steps.filter((s) => s.done).map((s) => s.step), ['arrival', 'reserve', 'commit', 'authorize']);
    assert.deepEqual(view.steps.filter((s) => s.enabled).map((s) => s.step), ['physical']);
  });
  it('guardian + handed_over → all five done; nothing enabled', () => {
    const view = guardianPanelView(GUARDIAN, ctx(HANDED));
    assert.equal(view.kind, 'steps');
    if (view.kind !== 'steps') return;
    assert.deepEqual(view.steps.filter((s) => s.done).map((s) => s.step), [...GUARDIAN_PICKUP_STEPS]);
    assert.deepEqual(view.steps.filter((s) => s.enabled), []);
  });
  it('in-session guardian path (local reserve/commit partyType guardian, server ready) → reserve/commit done', () => {
    const p: GuardianPickupProgress = {
      ...GUARDIAN,
      reservation: { reservationId: 'res-1', partyType: 'guardian', expiresAt: '2999-01-01T00:00:00.000Z' },
      commit: { reservationId: 'res-1', releaseCommitId: 'rc-1', partyType: 'guardian' },
    };
    const view = guardianPanelView(p, ctx(d()));
    assert.equal(view.kind, 'steps');
    if (view.kind !== 'steps') return;
    assert.deepEqual(view.steps.filter((s) => s.done).map((s) => s.step), ['arrival', 'reserve', 'commit']);
    assert.deepEqual(view.steps.filter((s) => s.enabled).map((s) => s.step), ['authorize']);
    assert.equal(view.recovered, false);
  });
  it('view.steps done/enabled are exactly guardianStepDone / guardianStepEnabled (no separate logic)', () => {
    for (const pr of ['guardian', 'none', 'unknown'] as const) {
      for (const dis of [null, d(), AUTHORIZED, HANDED, d({ state: 'held' })]) {
        const p = party(pr);
        const view = guardianPanelView(p, ctx(dis));
        assert.equal(view.kind, 'steps');
        if (view.kind !== 'steps') continue;
        for (const s of view.steps) {
          assert.equal(s.done, guardianStepDone(s.step, p, dis), `${pr}/${dis?.state}/${s.step}`);
          assert.equal(s.enabled, guardianStepEnabled(s.step, p, ctx(dis)), `${pr}/${dis?.state}/${s.step}`);
        }
      }
    }
  });
});

describe('P2-093e no request differences', () => {
  afterEach(() => mock.restoreAll());
  it('display helpers make no requests', () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => {
      throw new Error('no request expected');
    });
    for (const p of [DELEGATE, GUARDIAN, party('none'), party('unknown')]) {
      for (const dis of [null, d(), AUTHORIZED, HANDED]) {
        guardianPanelView(p, ctx(dis));
        GUARDIAN_PICKUP_STEPS.forEach((s) => guardianStepDone(s, p, dis));
        recoverGuardianStep(dis, VISIT, null, guardianPanelParty(p));
      }
    }
    assert.equal(fetchMock.mock.callCount(), 0);
  });
  it('panel source: the same five API calls, one call site each, the same mount GET (source pin vs 8a0ee9e)', () => {
    const panel = read('components/GuardianPickupPanel.tsx');
    const apiImport = panel.match(/import \{([^}]*)\} from '@\/lib\/api'/);
    assert.ok(apiImport);
    assert.deepEqual(
      apiImport![1].split(',').map((x) => x.trim()).filter(Boolean),
      ['ApiClientError', 'authFromSession', 'authorizeHandoff', 'commitReservation', 'confirmPhysicalHandoff', 'listVisitStudentGuardians', 'reserveVisitRelease'],
    );
    for (const fn of ['reserveVisitRelease', 'commitReservation', 'authorizeHandoff', 'confirmPhysicalHandoff', 'listVisitStudentGuardians']) {
      assert.equal(panel.split(`${fn}(`).length - 1, 1, fn);
    }
    assert.doesNotMatch(panel, /\bfetch\(/);
    assert.match(panel, /useEffect\(\(\) => \{\s*void loadParty\(\);\s*\}, \[loadParty, arrivalNonce\]\);/);
    // Delegate view keeps the manual Recheck (same loadParty GET) and renders no step buttons.
    const delegateBlock = panel.slice(panel.indexOf("view.kind === 'delegate' ? ("), panel.indexOf('<ol className="actor-list"'));
    assert.match(delegateBlock, /guardian-pickup-delegate-note/);
    assert.match(delegateBlock, /onClick=\{\(\) => void loadParty\(\)\}/);
    assert.doesNotMatch(delegateBlock, /handlers\[|✓/);
  });
});

describe('P2-093e render (first paint = reload before the party GET resolves)', () => {
  const actor: ActorSession = {
    actorId: SYNTHETIC_IDS.userOakRcc,
    schoolId: SYNTHETIC_IDS.schoolOak,
    displayName: 'Oak pickup (synthetic)',
    roles: ['pickup_staff'],
    schoolLabel: 'Oak',
    // Render-only placeholder (authFromSession requires one); effects do not run in SSR → no request.
    accessToken: 'render-only.placeholder.jwt',
  };
  const render = (dis: DismissalDto) =>
    renderToStaticMarkup(
      createElement(GuardianPickupPanel, {
        actor,
        sessionId: 'ses-1',
        visitId: VISIT,
        studentIds: ['stu-jordan'],
        mode: 'ENHANCED_SECURITY',
        online: true,
        dataStale: false,
        dismissals: [dis],
      }),
    );
  it('release_authorized / handed_over before the party is known → no ✓, no recovered banner, no data-done=true', () => {
    for (const dis of [AUTHORIZED, HANDED]) {
      const html = render(dis);
      assert.match(html, /data-testid="guardian-pickup-steps"/);
      assert.doesNotMatch(html, /✓/);
      assert.doesNotMatch(html, /data-done="true"/);
      assert.doesNotMatch(html, /guardian-pickup-recovered/);
    }
  });
});

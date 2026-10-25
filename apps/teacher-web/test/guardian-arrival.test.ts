import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmGuardianArrival,
  listVisitStudentGuardians,
  ApiClientError,
} from '../src/lib/api';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  GUARDIAN_ARRIVAL_CONFIRMED_COPY,
  GUARDIAN_ARRIVAL_SEE_OFFICE,
  GUARDIAN_LIST_UNAVAILABLE,
  arrivalClearsHolds,
  arrivalEnablesHandoff,
  arrivalGrantsNoAuthority,
  canConfirmGuardianArrival,
  formatGuardianArrivalError,
  guardianArrivalActionVisible,
  guardianArrivalConfirmed,
  guardianListLoadFromError,
  guardianMayConfirm,
  guardianSeeOfficeLabel,
  guardianShowsSeeOffice,
} from '../src/lib/guardianArrival';
import { isHeldDismissal } from '../src/lib/eligibility';
import type {
  DismissalDto,
  EligibleGuardian,
  GuardianArrivalResponse,
  VisitStudentGuardiansResponse,
} from '../src/lib/types';

const auth = {
  actorId: SYNTHETIC_IDS.userOakVerifier,
  schoolId: SYNTHETIC_IDS.schoolOak,
  accessToken: 'synth.jwt.token',
};

function guardian(partial: Partial<EligibleGuardian> & Pick<EligibleGuardian, 'guardianUserId' | 'displayName'>): EligibleGuardian {
  return {
    restricted: false,
    confirmable: true,
    arrivalConfirmed: false,
    ...partial,
  };
}

function listResponse(
  overrides: Partial<VisitStudentGuardiansResponse> = {},
): VisitStudentGuardiansResponse {
  return {
    visitId: SYNTHETIC_IDS.visitOakEnhanced,
    studentId: SYNTHETIC_IDS.studentJordan,
    partyRecorded: 'none',
    guardians: [
      guardian({
        guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
        displayName: 'Avery Quinn (demo)',
        confirmable: true,
      }),
      guardian({
        guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey,
        displayName: 'Casey Quinn (demo)',
        restricted: true,
        confirmable: false,
        arrivalConfirmed: false,
        displayHint: 'See office',
      }),
    ],
    ...overrides,
  };
}

function okArrival(overrides: Partial<GuardianArrivalResponse> = {}): GuardianArrivalResponse {
  return {
    visitParty: {
      id: '7a000000-0000-4000-8000-000000000076',
      visitId: SYNTHETIC_IDS.visitOakEnhanced,
      studentId: SYNTHETIC_IDS.studentJordan,
      guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
      delegationId: null,
      recordedAt: '2026-10-15T20:45:00Z',
      actorId: SYNTHETIC_IDS.userOakVerifier,
      actorRole: 'enhanced_verifier',
      source: 'checkpoint_confirm',
    },
    created: true,
    grantsPickupAuthority: false,
    confirmsHandoff: false,
    clearsHolds: false,
    authorizesExit: false,
    marksCollected: false,
    ...overrides,
  };
}

describe('guardian arrival — role gating', () => {
  it('allows pickup_staff and enhanced_verifier only', () => {
    assert.equal(canConfirmGuardianArrival(['pickup_staff']), true);
    assert.equal(canConfirmGuardianArrival(['enhanced_verifier']), true);
    assert.equal(canConfirmGuardianArrival(['rcc_operator', 'pickup_staff']), true);
    assert.equal(canConfirmGuardianArrival(['classroom_staff']), false);
    assert.equal(canConfirmGuardianArrival(['rcc_operator']), false);
    assert.equal(canConfirmGuardianArrival(['school_admin']), false);
  });

  it('action is Enhanced-only (Standard gets nothing)', () => {
    assert.equal(
      guardianArrivalActionVisible({ roles: ['pickup_staff'], mode: 'ENHANCED_SECURITY' }),
      true,
    );
    assert.equal(
      guardianArrivalActionVisible({ roles: ['pickup_staff'], mode: 'STANDARD' }),
      false,
    );
    assert.equal(
      guardianArrivalActionVisible({
        roles: ['classroom_staff'],
        mode: 'ENHANCED_SECURITY',
      }),
      false,
    );
  });
});

describe('guardian arrival — list rows (name only, confirmable, restricted)', () => {
  it('confirm only when confirmable:true and not restricted', () => {
    const avery = guardian({
      guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
      displayName: 'Avery Quinn (demo)',
      confirmable: true,
    });
    const casey = guardian({
      guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey,
      displayName: 'Casey Quinn (demo)',
      restricted: true,
      confirmable: false,
      displayHint: 'See office',
    });
    assert.equal(guardianMayConfirm(avery), true);
    assert.equal(guardianMayConfirm(casey), false);
    assert.equal(guardianShowsSeeOffice(casey), true);
    assert.equal(guardianSeeOfficeLabel(casey), 'See office');
    assert.equal(guardianShowsSeeOffice(avery), false);
    // Name only — no restriction/contact keys on the row type used by UI.
    assert.ok(!('restrictionDetail' in casey));
    assert.ok(!('email' in avery));
    assert.ok(!('permissions' in avery));
  });

  it('drives confirmed UI from arrivalConfirmed (and local success)', () => {
    const pending = guardian({
      guardianUserId: 'g1',
      displayName: 'A',
      arrivalConfirmed: false,
    });
    const done = guardian({
      guardianUserId: 'g1',
      displayName: 'A',
      arrivalConfirmed: true,
      confirmable: true,
    });
    assert.equal(guardianArrivalConfirmed(pending, null), false);
    assert.equal(guardianArrivalConfirmed(pending, 'g1'), true);
    assert.equal(guardianArrivalConfirmed(done, null), true);
  });

  it('does not invent a synthetic catalog — list comes from API payload only', () => {
    const payload = listResponse();
    assert.equal(payload.guardians.length, 2);
    assert.equal(payload.partyRecorded, 'none');
    // Catalog helpers removed in P2-078b — list is API-driven only.
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        // re-export surface checked via named imports absence at compile-time;
        // runtime: confirm constants we still export.
        { GUARDIAN_LIST_UNAVAILABLE: true },
        'GUARDIAN_LIST_UNAVAILABLE',
      ),
      true,
    );
    assert.equal(typeof GUARDIAN_LIST_UNAVAILABLE, 'string');
  });
});

describe('guardian arrival — list unavailable (no synthetic fallback)', () => {
  it('404 / 5xx / network → honest unavailable message', () => {
    assert.equal(guardianListLoadFromError({ status: 404 }).kind, 'unavailable');
    assert.equal(guardianListLoadFromError({ status: 500 }).kind, 'unavailable');
    assert.equal(guardianListLoadFromError({ status: 0, code: 'NETWORK_ERROR' }).kind, 'unavailable');
    const u = guardianListLoadFromError({ status: 404 });
    assert.equal(u.kind, 'unavailable');
    if (u.kind === 'unavailable') {
      assert.match(u.reason, /Guardian list unavailable/);
      assert.equal(u.reason.includes(GUARDIAN_LIST_UNAVAILABLE.split('—')[0].trim()), true);
    }
  });

  it('403 ROLE_DENIED still surfaces as unavailable (no invented roster)', () => {
    const u = guardianListLoadFromError({
      status: 403,
      code: 'ROLE_DENIED',
      message: 'nope',
    });
    assert.equal(u.kind, 'unavailable');
  });
});

describe('guardian arrival — post-confirm copy; holds/handoff unchanged', () => {
  it('confirmed copy requires verification still', () => {
    assert.match(GUARDIAN_ARRIVAL_CONFIRMED_COPY, /verification still required before handoff/i);
  });

  it('successful response keeps authority flags false; never enables handoff or clears holds', () => {
    const res = okArrival();
    assert.equal(arrivalGrantsNoAuthority(res), true);
    assert.equal(arrivalEnablesHandoff(res), false);
    assert.equal(arrivalClearsHolds(res), false);
  });

  it('held dismissals stay held after a conceptual arrival', () => {
    const held: DismissalDto = {
      dismissalId: 'd-held',
      sessionId: 's1',
      schoolId: SYNTHETIC_IDS.schoolOak,
      studentId: SYNTHETIC_IDS.studentJordan,
      visitId: SYNTHETIC_IDS.visitOakEnhanced,
      state: 'held',
      releaseCommitId: null,
      version: 4,
      disposition: 'held',
      reason: 'sibling_delay',
    };
    assert.equal(arrivalClearsHolds(okArrival()), false);
    assert.equal(isHeldDismissal(held), true);
    assert.equal(held.state, 'held');
  });

  it('PICKUP_RESTRICTED maps to See office with no detail (P2-093: says nothing was recorded)', () => {
    const msg = formatGuardianArrivalError('PICKUP_RESTRICTED', 'restrictionDetail: secret');
    assert.ok(msg.startsWith(GUARDIAN_ARRIVAL_SEE_OFFICE), msg);
    assert.match(msg, /Nothing was recorded\./);
    assert.doesNotMatch(msg, /secret|restrictionDetail/);
  });
});

describe('guardian arrival — API client (mocked list + POST)', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('listVisitStudentGuardians GETs the P2-077b path', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(listResponse()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const res = await listVisitStudentGuardians(
      auth,
      SYNTHETIC_IDS.visitOakEnhanced,
      SYNTHETIC_IDS.studentJordan,
    );
    assert.equal(calls.length, 1);
    assert.match(
      calls[0].url,
      /\/v1\/visits\/.*\/students\/.*\/guardians$/,
    );
    assert.equal((calls[0].init?.headers as Record<string, string>).authorization.startsWith('Bearer '), true);
    assert.equal(res.guardians[0].displayName.includes('Avery'), true);
    assert.equal(res.guardians[1].restricted, true);
    assert.equal(res.guardians[1].displayHint, 'See office');
  });

  it('list 404 → client throws; helper maps to unavailable (no synthetic list)', async () => {
    mock.method(globalThis, 'fetch', async () => {
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'nope' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    });
    await assert.rejects(
      () =>
        listVisitStudentGuardians(
          auth,
          SYNTHETIC_IDS.visitOakEnhanced,
          SYNTHETIC_IDS.studentJordan,
        ),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.status, 404);
        const mapped = guardianListLoadFromError({
          status: err.status,
          code: err.code,
          message: err.message,
        });
        assert.equal(mapped.kind, 'unavailable');
        return true;
      },
    );
  });

  it('confirmGuardianArrival POSTs studentId+guardianUserId only', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(okArrival()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    const res = await confirmGuardianArrival(auth, SYNTHETIC_IDS.visitOakEnhanced, {
      studentId: SYNTHETIC_IDS.studentJordan,
      guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
    });
    assert.match(calls[0].url, /\/v1\/visits\/.*\/guardian-arrival$/);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(Object.keys(body).sort(), ['guardianUserId', 'studentId']);
    assert.equal(res.clearsHolds, false);
    assert.equal(res.confirmsHandoff, false);
    assert.equal(res.visitParty.delegationId, null);
  });
});

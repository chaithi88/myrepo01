import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmGuardianArrival,
  ApiClientError,
} from '../src/lib/api';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  GUARDIAN_ARRIVAL_CONFIRMED_COPY,
  GUARDIAN_ARRIVAL_SEE_OFFICE,
  SYNTHETIC_LINKED_GUARDIANS,
  arrivalClearsHolds,
  arrivalEnablesHandoff,
  arrivalGrantsNoAuthority,
  canConfirmGuardianArrival,
  formatGuardianArrivalError,
  guardianArrivalActionVisible,
  guardianShowsSeeOffice,
  linkedActiveGuardiansForStudent,
} from '../src/lib/guardianArrival';
import { isHeldDismissal } from '../src/lib/eligibility';
import type { DismissalDto, GuardianArrivalResponse } from '../src/lib/types';

const auth = {
  actorId: SYNTHETIC_IDS.userOakVerifier,
  schoolId: SYNTHETIC_IDS.schoolOak,
  accessToken: 'synth.jwt.token',
};

function okResponse(overrides: Partial<GuardianArrivalResponse> = {}): GuardianArrivalResponse {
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
    assert.equal(canConfirmGuardianArrival([]), false);
  });

  it('action is Enhanced-only (Standard gets nothing)', () => {
    assert.equal(
      guardianArrivalActionVisible({
        roles: ['pickup_staff'],
        mode: 'ENHANCED_SECURITY',
      }),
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

describe('guardian arrival — linked list (name only, active only)', () => {
  it('lists Avery + Casey for Jordan; Avery for Riley; name only', () => {
    const jordan = linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentJordan);
    assert.equal(jordan.length, 2);
    assert.deepEqual(
      jordan.map((g) => g.displayName).sort(),
      ['Avery Quinn', 'Casey Quinn'],
    );
    for (const g of jordan) {
      assert.equal(typeof g.displayName, 'string');
      assert.ok(!('restrictionDetail' in g));
      assert.ok(!('permissions' in g));
      assert.ok(!('custodyNarrative' in g));
    }
    const riley = linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentRiley);
    assert.equal(riley.length, 1);
    assert.equal(riley[0].displayName, 'Avery Quinn');
    assert.equal(linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentAlice).length, 0);
  });

  it('omits inactive catalog rows', () => {
    const withInactive = [
      ...SYNTHETIC_LINKED_GUARDIANS,
      {
        guardianUserId: '00000000-0000-4000-8000-000000000099',
        displayName: 'Inactive Guardian',
        studentId: SYNTHETIC_IDS.studentJordan,
        active: false,
        pickupRestricted: false,
      },
    ];
    const list = linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentJordan, withInactive);
    assert.equal(list.some((g) => g.displayName === 'Inactive Guardian'), false);
  });
});

describe('guardian arrival — restricted See office', () => {
  it('Casey→Jordan is restricted: See office, no confirm affordance flag', () => {
    const casey = linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentJordan).find(
      (g) => g.guardianUserId === SYNTHETIC_IDS.userOakGuardianCasey,
    );
    assert.ok(casey);
    assert.equal(guardianShowsSeeOffice(casey!), true);
    assert.equal(GUARDIAN_ARRIVAL_SEE_OFFICE, 'See office');
    assert.equal(formatGuardianArrivalError('PICKUP_RESTRICTED', 'secret restrictionDetail: xyz'), 'See office');
  });

  it('Avery is confirmable (not See office)', () => {
    const avery = linkedActiveGuardiansForStudent(SYNTHETIC_IDS.studentJordan).find(
      (g) => g.guardianUserId === SYNTHETIC_IDS.userOakGuardianAvery,
    );
    assert.ok(avery);
    assert.equal(guardianShowsSeeOffice(avery!), false);
  });
});

describe('guardian arrival — post-confirm copy and authority flags', () => {
  it('confirmed copy requires verification still', () => {
    assert.match(GUARDIAN_ARRIVAL_CONFIRMED_COPY, /verification still required before handoff/i);
    assert.match(GUARDIAN_ARRIVAL_CONFIRMED_COPY, /Guardian arrival confirmed/i);
  });

  it('successful response must keep all authority flags false', () => {
    const res = okResponse();
    assert.equal(arrivalGrantsNoAuthority(res), true);
    assert.equal(arrivalEnablesHandoff(res), false);
    assert.equal(arrivalClearsHolds(res), false);
  });
});

describe('guardian arrival — holds unaffected; handoff not enabled', () => {
  it('held dismissals stay held after a conceptual arrival (no clear)', () => {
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
    const res = okResponse();
    assert.equal(arrivalClearsHolds(res), false);
    assert.equal(isHeldDismissal(held), true);
    // Arrival does not mutate dismissal state in the client model.
    assert.equal(held.state, 'held');
  });

  it('arrival never flips handoff enablement', () => {
    assert.equal(arrivalEnablesHandoff(okResponse()), false);
    assert.equal(arrivalEnablesHandoff(null), false);
  });
});

describe('guardian arrival — API client (mocked; P2-077 not on main)', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('POSTs studentId+guardianUserId with Idempotency-Key; no authority fields in body', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(okResponse()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const res = await confirmGuardianArrival(
      auth,
      SYNTHETIC_IDS.visitOakEnhanced,
      {
        studentId: SYNTHETIC_IDS.studentJordan,
        guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
      },
      'guardian-arrival-test-1',
    );

    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/v1\/visits\/.*\/guardian-arrival$/);
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers['idempotency-key'], 'guardian-arrival-test-1');
    assert.match(headers.authorization, /^Bearer /);
    assert.equal(headers['x-school-id'], SYNTHETIC_IDS.schoolOak);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(Object.keys(body).sort(), ['guardianUserId', 'studentId']);
    assert.equal(body.studentId, SYNTHETIC_IDS.studentJordan);
    assert.equal(body.guardianUserId, SYNTHETIC_IDS.userOakGuardianAvery);
    assert.equal(res.created, true);
    assert.equal(res.grantsPickupAuthority, false);
    assert.equal(res.confirmsHandoff, false);
    assert.equal(res.clearsHolds, false);
    assert.equal(res.visitParty.delegationId, null);
  });

  it('surfaces PICKUP_RESTRICTED as See office (no restriction detail)', async () => {
    mock.method(globalThis, 'fetch', async () => {
      return new Response(
        JSON.stringify({
          code: 'PICKUP_RESTRICTED',
          message: 'Pickup for this student needs the office. See the exception flow.',
          requestId: 'req_synth',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      );
    });
    await assert.rejects(
      () =>
        confirmGuardianArrival(
          auth,
          SYNTHETIC_IDS.visitOakEnhanced,
          {
            studentId: SYNTHETIC_IDS.studentJordan,
            guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey,
          },
          'guardian-arrival-restricted',
        ),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.code, 'PICKUP_RESTRICTED');
        assert.equal(formatGuardianArrivalError(err.code, err.message), GUARDIAN_ARRIVAL_SEE_OFFICE);
        assert.equal(/restrictionDetail/i.test(err.message), false);
        return true;
      },
    );
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SyntheticGuardianApi } from '../src/api/syntheticAdapter';
import { SEED_IDS } from '../src/api/demoActors';
import { GuardianApiError } from '../src/api/errors';
import { resolveTodayContent } from '../src/lib/todayViewModel';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday';
import type { ParentTodayResponse } from '../src/api/types';

describe('denied (wrong guardian / no relationship)', () => {
  it('Pine→Oak throws CROSS_SCHOOL_DENIED in synthetic fallback', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SEED_IDS.guardianPine,
        schoolId: SEED_IDS.schoolOak,
      },
      0,
    );
    await assert.rejects(
      () => api.getToday(SEED_IDS.schoolOak),
      (err: unknown) => {
        assert.ok(err instanceof GuardianApiError);
        assert.equal(err.status, 403);
        assert.equal(err.code, 'CROSS_SCHOOL_DENIED');
        return true;
      },
    );
  });

  it('wrong role ROLE_DENIED', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SEED_IDS.userOakRcc,
        schoolId: SEED_IDS.schoolOak,
      },
      0,
    );
    await assert.rejects(() => api.getToday(SEED_IDS.schoolOak), (err: unknown) => {
      assert.ok(err instanceof GuardianApiError);
      assert.equal(err.code, 'ROLE_DENIED');
      return true;
    });
  });
});

describe('empty / pending-link', () => {
  it('Casey synthetic shows Riley pending-school-approval', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SEED_IDS.guardianCasey,
        schoolId: SEED_IDS.schoolOak,
        schoolDate: SEED_IDS.seedSchoolDate,
      },
      0,
    );
    const today = await api.getToday(SEED_IDS.schoolOak);
    assert.ok(today);
    const riley = today!.children.find((c) => c.studentId === SEED_IDS.studentRiley);
    assert.ok(riley);
    assert.equal(riley!.relationshipStatus, 'pending-school-approval');
  });

  it('non-seed schoolDate yields empty-day for Avery', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SEED_IDS.guardianAvery,
        schoolId: SEED_IDS.schoolOak,
        schoolDate: '2099-01-01',
      },
      0,
    );
    const today = await api.getToday(SEED_IDS.schoolOak, { schoolDate: '2099-01-01' });
    assert.equal(today!.emptyDay, true);
    assert.equal(
      resolveTodayContent({ screenState: 'normal', snapshot: today }),
      'empty-day',
    );
  });
});

describe('mapParentTodayToSnapshot (live DTO)', () => {
  it('maps Avery-shaped cloud payload', () => {
    const dto: ParentTodayResponse = {
      generatedAt: '2026-09-17T19:00:00.000Z',
      schoolId: SEED_IDS.schoolOak,
      schoolName: 'Oakridge Elementary (synthetic)',
      timezone: 'America/Chicago',
      schoolDate: SEED_IDS.seedSchoolDate,
      guardian: { userId: SEED_IDS.guardianAvery, displayName: 'Avery Quinn (demo)' },
      children: [
        {
          studentId: SEED_IDS.studentJordan,
          displayName: 'Jordan Quinn',
          relationshipStatus: 'active',
          permissions: ['view_today', 'request_plan_change'],
          pickupMethod: 'car',
          broadStatus: 'expected',
          dismissalState: null,
          familyId: null,
        },
        {
          studentId: SEED_IDS.studentRiley,
          displayName: 'Riley Quinn',
          relationshipStatus: 'active',
          permissions: ['view_today'],
          pickupMethod: 'car',
          broadStatus: 'expected',
          dismissalState: null,
          familyId: null,
        },
      ],
      privacyNote: 'Fictional — synthetic demo data',
    };
    const snap = mapParentTodayToSnapshot(dto);
    assert.equal(snap.dataSource, 'cloud-api');
    assert.equal(snap.children.length, 2);
    assert.equal(snap.emptyDay, false);
    assert.equal(resolveTodayContent({ screenState: 'normal', snapshot: snap }), 'children');
  });

  it('maps empty children to pending-link', () => {
    const dto: ParentTodayResponse = {
      generatedAt: '2026-09-17T19:00:00.000Z',
      schoolId: SEED_IDS.schoolOak,
      schoolName: 'Oakridge Elementary (synthetic)',
      timezone: 'America/Chicago',
      schoolDate: SEED_IDS.seedSchoolDate,
      guardian: { userId: SEED_IDS.guardianAvery, displayName: 'Avery Quinn (demo)' },
      children: [],
      privacyNote: 'Fictional — synthetic demo data',
    };
    const snap = mapParentTodayToSnapshot(dto);
    assert.equal(snap.pendingLink, true);
    assert.equal(resolveTodayContent({ screenState: 'normal', snapshot: snap }), 'pending-link');
  });
});

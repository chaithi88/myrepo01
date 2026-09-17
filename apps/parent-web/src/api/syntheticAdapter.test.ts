import { describe, expect, it } from 'vitest';
import { GuardianApiError } from './errors.js';
import { SyntheticGuardianApi } from './syntheticAdapter.js';
import { SYNTHETIC_IDS } from './syntheticSeed.js';

describe('SyntheticGuardianApi — denied (wrong guardian / no relationship)', () => {
  it('throws RELATIONSHIP_DENIED for unrelated actor', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianDenied,
        schoolId: SYNTHETIC_IDS.schoolHarbor,
      },
      { latencyMs: 0 },
    );

    const me = await api.getMe();
    expect(me.schools).toEqual([]);

    await expect(api.getToday(SYNTHETIC_IDS.schoolHarbor)).rejects.toMatchObject({
      status: 403,
      code: 'RELATIONSHIP_DENIED',
    });
  });

  it('denies wrong school scope even for Avery', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianAvery,
        schoolId: '22222222-2222-4222-8222-222222222299',
      },
      { latencyMs: 0 },
    );

    await expect(api.getToday('22222222-2222-4222-8222-222222222299')).rejects.toBeInstanceOf(
      GuardianApiError,
    );
  });
});

describe('SyntheticGuardianApi — empty / pending-link', () => {
  it('returns pendingLink with no children for pending guardian', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianPending,
        schoolId: SYNTHETIC_IDS.schoolHarbor,
      },
      { latencyMs: 0 },
    );

    const today = await api.getToday(SYNTHETIC_IDS.schoolHarbor);
    expect(today).not.toBeNull();
    expect(today!.pendingLink).toBe(true);
    expect(today!.children).toEqual([]);
    expect(today!.synthetic).toBe(true);
  });

  it('returns emptyDay for linked guardian with no pickup plan', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianEmptyDay,
        schoolId: SYNTHETIC_IDS.schoolHarbor,
      },
      { latencyMs: 0 },
    );

    const today = await api.getToday(SYNTHETIC_IDS.schoolHarbor);
    expect(today!.emptyDay).toBe(true);
    expect(today!.children.every((c) => c.broadStatus === 'no_plan')).toBe(true);
  });
});

describe('SyntheticGuardianApi — Avery authorized children only', () => {
  it('returns only Jordan and Riley Quinn', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianAvery,
        schoolId: SYNTHETIC_IDS.schoolHarbor,
      },
      { latencyMs: 0 },
    );

    const today = await api.getToday(SYNTHETIC_IDS.schoolHarbor);
    expect(today!.children.map((c) => c.displayName)).toEqual(['Jordan Quinn', 'Riley Quinn']);
    expect(today!.schoolName).toContain('Harborview');
    expect(today!.synthetic).toBe(true);
  });

  it('returns null on matching etag (304 semantics)', async () => {
    const api = new SyntheticGuardianApi(
      {
        baseUrl: 'synthetic://local',
        actorId: SYNTHETIC_IDS.guardianAvery,
        schoolId: SYNTHETIC_IDS.schoolHarbor,
      },
      { latencyMs: 0 },
    );
    const first = await api.getToday(SYNTHETIC_IDS.schoolHarbor);
    const second = await api.getToday(SYNTHETIC_IDS.schoolHarbor, { etag: first!.etag });
    expect(second).toBeNull();
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapMeResponse } from '../src/api/cloudClient.ts';
import { mapParentTodayToSnapshot } from '../src/api/mapParentToday.ts';
import {
  formatSchoolDateTime,
  resolveSchoolTimeZone,
  TIME_ZONE_UNAVAILABLE,
} from '../src/lib/dateDisplay.ts';
import type { ParentTodayResponse } from '../src/api/types.ts';

const OAK = '22222222-2222-4222-8222-222222222201';
const ISO = '2026-10-15T20:05:00.000Z';

function withTz<T>(tz: string, fn: () => T): T {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

test('P2-095: /v1/me without a timezone → null (no hard-coded America/Chicago)', () => {
  const me = mapMeResponse({ actorId: 'a', displayName: 'A', memberships: [{ schoolId: OAK, roles: ['guardian'] }] }, OAK);
  assert.equal(me.schools[0]!.timezone, null);
  assert.equal(formatSchoolDateTime(ISO, me.schools[0]!.timezone), TIME_ZONE_UNAVAILABLE);
});

test('P2-095: /v1/me server timezone is used when present; invalid → null', () => {
  const ny = mapMeResponse(
    { actorId: 'a', displayName: 'A', memberships: [{ schoolId: OAK, roles: [], timezone: 'America/New_York' }] },
    OAK,
  );
  assert.equal(ny.schools[0]!.timezone, 'America/New_York');
  const bad = mapMeResponse(
    { actorId: 'a', displayName: 'A', memberships: [{ schoolId: OAK, roles: [], timezone: 'Mars/Base' }] },
    OAK,
  );
  assert.equal(bad.schools[0]!.timezone, null);
});

test('P2-095: non-Chicago school (America/Los_Angeles, America/New_York) formats in that zone', () => {
  for (const [tz, expected] of [
    ['America/Los_Angeles', 'Oct 15, 2026, 1:05 PM PDT'],
    ['America/New_York', 'Oct 15, 2026, 4:05 PM EDT'],
  ] as const) {
    const dto = {
      generatedAt: ISO,
      schoolId: OAK,
      schoolName: 'Synthetic school',
      timezone: tz,
      schoolDate: '2026-10-15',
      guardian: { userId: 'g', displayName: 'G' },
      children: [],
      privacyNote: 'synthetic',
    } as ParentTodayResponse;
    const snap = mapParentTodayToSnapshot(dto);
    assert.equal(snap.timezone, tz);
    // Same resolution the PickupPlanPanel / DelegationPanel use: Today tz, then list tz.
    const resolved = resolveSchoolTimeZone(snap.timezone, 'America/Chicago');
    assert.equal(resolved.timeZone, tz);
    // Device zone is irrelevant.
    assert.equal(withTz('America/Chicago', () => formatSchoolDateTime(ISO, resolved.timeZone)), expected);
    assert.equal(withTz('Asia/Tokyo', () => formatSchoolDateTime(ISO, resolved.timeZone)), expected);
  }
});

test('P2-095: both dateDisplay copies have no device-time fallback and stay in sync', () => {
  const pw = readFileSync(new URL('../src/lib/dateDisplay.ts', import.meta.url), 'utf8');
  const dw = readFileSync(new URL('../../delegate-web/src/lib/dateDisplay.ts', import.meta.url), 'utf8');
  const strip = (s: string) => s.replace(/^\/\* Copy of .*\*\/\n/, '');
  assert.equal(strip(dw), pw, 'delegate-web copy must match parent-web');
  for (const src of [pw, dw]) {
    // every Intl formatter of an instant is guarded by the unavailable check
    const guards = src.match(/return TIME_ZONE_UNAVAILABLE;/g) ?? [];
    assert.equal(guards.length, 3);
    assert.doesNotMatch(src, /safeZone|toLocale|device zone, labelled/);
  }
  // runtime proof
  assert.equal(withTz('Asia/Tokyo', () => formatSchoolDateTime(ISO, undefined)), TIME_ZONE_UNAVAILABLE);
});

test('P2-095: /v1/me binds the SELECTED membership timezone (New York formats in NY; tz-less membership → unavailable)', () => {
  const PINE = '22222222-2222-4222-8222-222222222202';
  const raw = {
    actorId: 'a',
    displayName: 'A',
    memberships: [
      { schoolId: OAK, roles: ['guardian'] },
      { schoolId: PINE, roles: ['guardian'], timezone: 'America/New_York' },
    ],
  };
  withTz('Asia/Tokyo', () => {
    const pine = mapMeResponse(raw, PINE);
    assert.equal(pine.schools[0]!.schoolId, PINE);
    assert.equal(pine.schools[0]!.timezone, 'America/New_York');
    assert.equal(formatSchoolDateTime(ISO, pine.schools[0]!.timezone), 'Oct 15, 2026, 4:05 PM EDT');

    const oak = mapMeResponse(raw, OAK);
    assert.equal(oak.schools[0]!.schoolId, OAK);
    assert.equal(oak.schools[0]!.timezone, null);
    assert.equal(formatSchoolDateTime(ISO, oak.schools[0]!.timezone), TIME_ZONE_UNAVAILABLE);
    // the other membership keeps its own zone
    assert.equal(oak.schools.find((s) => s.schoolId === PINE)!.timezone, 'America/New_York');
  });
  for (const tz of [null, '', 'Not/AZone']) {
    const m = mapMeResponse({ actorId: 'a', displayName: 'A', memberships: [{ schoolId: OAK, roles: [], timezone: tz }] }, OAK);
    assert.equal(m.schools[0]!.timezone, null, String(tz));
  }
});

test('P2-095: cloudClient /v1/me source has no hard-coded America/Chicago', () => {
  const src = readFileSync(new URL('../src/api/cloudClient.ts', import.meta.url), 'utf8');
  assert.equal(src.includes("'America/Chicago'"), false);
});

/** P2-095: bind /v1/me mapping to main's contract fixtures (eb15169, P2-097 Part 5). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapMeResponse } from '../src/api/cloudClient.ts';
import { formatSchoolDateTime, TIME_ZONE_UNAVAILABLE } from '../src/lib/dateDisplay.ts';
import type { MeResponse } from '../src/api/types.ts';

const FIX = new URL('../../../packages/contracts/fixtures/responses/', import.meta.url);
const load = (f: string) => JSON.parse(readFileSync(new URL(f, FIX), 'utf8')) as MeResponse;
const ISO = '2026-10-26T19:45:00.000Z';

test('contract me.with-timezone → membership timezone used', () => {
  const raw = load('me.with-timezone.response.json');
  const me = mapMeResponse(raw, raw.memberships[0]!.schoolId);
  assert.equal(me.schools[0]!.timezone, 'America/Chicago');
  assert.equal(formatSchoolDateTime(ISO, me.schools[0]!.timezone), 'Oct 26, 2026, 2:45 PM CDT');
});

test('contract me.with-timezone with a non-Chicago zone (America/New_York) formats in NY', () => {
  const raw = load('me.with-timezone.response.json');
  raw.memberships[0]!.timezone = 'America/New_York';
  const me = mapMeResponse(raw, raw.memberships[0]!.schoolId);
  assert.equal(formatSchoolDateTime(ISO, me.schools[0]!.timezone), 'Oct 26, 2026, 3:45 PM EDT');
});

for (const f of ['me.null-timezone.response.json', 'me.legacy-no-timezone.response.json', 'me.empty-timezone.invalid.json']) {
  test(`contract ${f} → Time zone unavailable (no Chicago / device fallback)`, () => {
    const raw = load(f);
    const me = mapMeResponse(raw, raw.memberships[0]!.schoolId);
    assert.equal(me.schools[0]!.timezone, null);
    assert.equal(formatSchoolDateTime(ISO, me.schools[0]!.timezone), TIME_ZONE_UNAVAILABLE);
  });
}

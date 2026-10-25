/** P2-095: bind DelegatePassSnapshot mapping to main's contract fixtures (P2-097, eb15169). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapCloudSnapshot } from '../src/api/cloudClaimClient.ts';
import { passTimes, TIME_ZONE_UNAVAILABLE } from '../src/lib/passTimes.ts';

const FIX = new URL('../../../packages/contracts/fixtures/responses/', import.meta.url);
const load = (f: string) => JSON.parse(readFileSync(new URL(f, FIX), 'utf8'));

test('contract with-timezone → school-zone window + day; server windowLabel not displayed', () => {
  const t = passTimes(mapCloudSnapshot(load('delegate-pass-snapshot.with-timezone.response.json')));
  assert.equal(t.timeZoneAvailable, true);
  assert.equal(t.timeZone, 'America/Chicago');
  assert.equal(t.windowLabel, '2:45 PM – 3:30 PM CDT');
  assert.match(t.dayLabel, /Oct 26, 2026/);
});

for (const f of ['delegate-pass-snapshot.school-unknown.null-timezone.response.json', 'delegate-pass-snapshot.legacy-no-timezone.response.json', 'delegate-pass-snapshot.empty-timezone.invalid.json']) {
  test(`contract ${f} → Time zone unavailable`, () => {
    const t = passTimes(mapCloudSnapshot(load(f)));
    assert.equal(t.timeZoneAvailable, false);
    assert.equal(t.windowLabel, TIME_ZONE_UNAVAILABLE);
  });
}

test('contract invalid-token null-dates → nothing formatted, outcome invalid', () => {
  const s = mapCloudSnapshot(load('delegate-pass-snapshot.invalid-token.null-dates.response.json'));
  assert.equal(s.outcome, 'invalid');
  assert.equal(s.schoolDate, null);
  const t = passTimes(s);
  assert.equal(t.dayLabel, '—');
  assert.equal(t.expiresLabel, '—');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passTimes, TIME_ZONE_UNAVAILABLE } from '../src/lib/passTimes.ts';
import { mapCloudSnapshot } from '../src/api/cloudClaimClient.ts';

const base = {
  schoolDate: '2026-10-15',
  windowStart: '2026-10-15T20:00:00.000Z',
  windowEnd: '2026-10-15T20:40:00.000Z',
  presentation: { expiresAt: '2026-10-15T20:05:00.000Z' },
};

test('P2-095: pass window + expiry render in the school timezone when provided', () => {
  const t = passTimes({ ...base, timezone: 'America/Chicago' });
  assert.equal(t.timeZoneAvailable, true);
  assert.equal(t.dayLabel, 'Thu, Oct 15, 2026');
  assert.equal(t.windowLabel, '3:00 PM – 3:40 PM CDT');
  assert.equal(t.expiresLabel, '3:05 PM CDT');
});

test('P2-095: a non-Chicago school gets its own wall clock', () => {
  const t = passTimes({ ...base, timezone: 'America/Los_Angeles' });
  assert.equal(t.windowLabel, '1:00 PM – 1:40 PM PDT');
  assert.equal(t.expiresLabel, '1:05 PM PDT');
});

test('P2-095: no pass timezone → explicit unavailable state, never device time', () => {
  const prev = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    for (const tz of [undefined, null, '', 'Bogus/Zone']) {
      const t = passTimes({ ...base, timezone: tz as string | null | undefined });
      assert.equal(t.timeZoneAvailable, false);
      assert.equal(t.timeZone, null);
      assert.equal(t.windowLabel, TIME_ZONE_UNAVAILABLE);
      assert.equal(t.expiresLabel, TIME_ZONE_UNAVAILABLE);
      // calendar day needs no tz
      assert.equal(t.dayLabel, 'Thu, Oct 15, 2026');
      assert.doesNotMatch(`${t.windowLabel} ${t.expiresLabel}`, /\d:\d\d/);
    }
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
});

test('P2-095: no presentation → em dash expiry', () => {
  const t = passTimes({ ...base, presentation: null, timezone: 'America/Chicago' });
  assert.equal(t.expiresLabel, '—');
});

test('P2-095: cloud DTO without timezone (current contract) maps to null → unavailable', () => {
  const snap = mapCloudSnapshot({
    outcome: 'eligible',
    schoolDate: base.schoolDate,
    windowStart: base.windowStart,
    windowEnd: base.windowEnd,
    windowLabel: 'Thu, Oct 15, 2026, 3:00 PM – Thu, Oct 15, 2026, 3:40 PM CT',
  });
  assert.equal(snap.timezone, null);
  assert.equal(passTimes(snap).windowLabel, TIME_ZONE_UNAVAILABLE);
});

test('P2-095: cloud DTO timezone (P2-097 field) is consumed as-is', () => {
  assert.equal(mapCloudSnapshot({ outcome: 'eligible', timezone: 'America/Denver' }).timezone, 'America/Denver');
  assert.equal(mapCloudSnapshot({ outcome: 'unavailable', timezone: null }).timezone, null);
});

test('P2-095: invalid-token snapshot with null schoolDate/windowStart/windowEnd renders cleanly', () => {
  const dto = {
    outcome: 'invalid',
    schoolName: 'School',
    schoolDate: null,
    windowStart: null,
    windowEnd: null,
    windowLabel: null,
    timezone: null,
    presentation: null,
  };
  const snap = mapCloudSnapshot(dto);
  assert.equal(snap.outcome, 'invalid');
  assert.equal(snap.schoolDate, null);
  assert.equal(snap.windowStart, null);
  assert.equal(snap.windowEnd, null);
  const t = passTimes(snap);
  assert.equal(t.dayLabel, '—');
  assert.equal(t.windowLabel, '—');
  assert.equal(t.expiresLabel, '—');
  const all = JSON.stringify(t);
  assert.doesNotMatch(all, /Invalid Date|NaN|undefined/);
  // Same with tz present, and with legacy "" placeholders.
  const t2 = passTimes({ ...snap, timezone: 'America/Chicago' });
  assert.equal(t2.windowLabel, '—');
  const t3 = passTimes(mapCloudSnapshot({ ...dto, schoolDate: '', windowStart: '', windowEnd: '' }));
  assert.deepEqual([t3.dayLabel, t3.windowLabel], ['—', '—']);
});

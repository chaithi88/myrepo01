/**
 * TASK-P2-095b — multi-day / DST-spanning delegate-pass windows must not collapse into
 * "2:24 PM – 2:24 PM CST" (found live: seed synth-claim-jordan, Oct 25 CDT → Nov 1 CST).
 * All output is in the school zone; device zone is irrelevant (run with any TZ).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSchoolWindow } from '../src/lib/dateDisplay.ts';
import { passTimes } from '../src/lib/passTimes.ts';

const SEED_START = '2026-10-25T19:24:48.989Z';
const SEED_END = '2026-11-01T20:24:48.989Z';

test('multi-day window shows the end day and both zone abbreviations (Chicago, across DST end)', () => {
  assert.equal(
    formatSchoolWindow(SEED_START, SEED_END, 'America/Chicago'),
    '2:24 PM CDT – Sun, Nov 1, 2026, 2:24 PM CST',
  );
});

test('multi-day window follows a non-Chicago school zone (Pacific/Kiritimati)', () => {
  assert.equal(
    formatSchoolWindow(SEED_START, SEED_END, 'Pacific/Kiritimati'),
    '9:24 AM GMT+14 – Mon, Nov 2, 2026, 10:24 AM GMT+14',
  );
});

test('window that crosses school-zone midnight is multi-day even if < 24h', () => {
  assert.equal(
    formatSchoolWindow('2026-10-16T04:30:00Z', '2026-10-16T05:30:00Z', 'America/Chicago'),
    '11:30 PM CDT – Fri, Oct 16, 2026, 12:30 AM CDT',
  );
});

test('same-day DST transition shows both abbreviations', () => {
  // 2026-11-01 01:30 CDT (06:30Z) → 01:30 CST (07:30Z)
  assert.equal(
    formatSchoolWindow('2026-11-01T06:30:00Z', '2026-11-01T07:30:00Z', 'America/Chicago'),
    '1:30 AM CDT – 1:30 AM CST',
  );
});

test('same-day window unchanged: "3:00 PM – 3:30 PM CDT"', () => {
  assert.equal(formatSchoolWindow('2026-10-15T20:00:00Z', '2026-10-15T20:30:00Z', 'America/Chicago'), '3:00 PM – 3:30 PM CDT');
});

test('passTimes on the seed-shaped snapshot: day + multi-day window, null tz still unavailable', () => {
  const base = { schoolDate: '2026-10-25', windowStart: SEED_START, windowEnd: SEED_END, presentation: null };
  const t = passTimes({ ...base, timezone: 'America/Chicago' } as never);
  assert.equal(t.dayLabel, 'Sun, Oct 25, 2026');
  assert.equal(t.windowLabel, '2:24 PM CDT – Sun, Nov 1, 2026, 2:24 PM CST');
  const u = passTimes({ ...base, timezone: null } as never);
  assert.equal(u.timeZoneAvailable, false);
  assert.equal(u.windowLabel, 'Time zone unavailable');
});

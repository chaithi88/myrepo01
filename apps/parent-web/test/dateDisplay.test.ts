import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSchoolDateTime,
  formatSchoolDay,
  formatSchoolTime,
  formatSchoolWindow,
  resolveSchoolTimeZone,
  TIME_ZONE_UNAVAILABLE,
} from '../src/lib/dateDisplay.ts';

const ISO = '2026-10-15T20:05:00.000Z';

test('formats UTC instant in school timezone (America/Chicago, CDT)', () => {
  assert.equal(formatSchoolDateTime(ISO, 'America/Chicago'), 'Oct 15, 2026, 3:05 PM CDT');
  assert.equal(formatSchoolTime(ISO, 'America/Chicago'), '3:05 PM CDT');
});

test('different school tz gives different wall clock (not browser guess)', () => {
  assert.equal(formatSchoolDateTime(ISO, 'America/New_York'), 'Oct 15, 2026, 4:05 PM EDT');
  assert.equal(formatSchoolDateTime('2026-12-01T03:30:00Z', 'America/Chicago'), 'Nov 30, 2026, 9:30 PM CST');
});

test('never emits raw Date.toString / ISO dumps', () => {
  const out = formatSchoolDateTime(ISO, 'America/Chicago');
  assert.doesNotMatch(out, /GMT|T\d\d:|Z$|Standard Time|Daylight Time/);
});

test('invalid/missing instants render an em dash', () => {
  assert.equal(formatSchoolDateTime(undefined, 'America/Chicago'), '—');
  assert.equal(formatSchoolDateTime('not-a-date', 'America/Chicago'), '—');
  assert.equal(formatSchoolTime(null), '—');
});

test('school day is calendar-only, no tz shift', () => {
  assert.equal(formatSchoolDay('2026-10-15'), 'Thu, Oct 15, 2026');
  assert.equal(formatSchoolDay('2026-01-01'), 'Thu, Jan 1, 2026');
  assert.equal(formatSchoolDay(''), '—');
});

test('resolveSchoolTimeZone prefers first valid API tz, flags unavailable', () => {
  assert.deepEqual(resolveSchoolTimeZone(undefined, 'America/Chicago'), {
    timeZone: 'America/Chicago',
    fromSchool: true,
  });
  assert.deepEqual(resolveSchoolTimeZone('Not/AZone', null), { timeZone: undefined, fromSchool: false });
  assert.deepEqual(resolveSchoolTimeZone(), { timeZone: undefined, fromSchool: false });
});

test('P2-095: no device-time fallback — missing/invalid tz renders explicit unavailable state', () => {
  assert.equal(TIME_ZONE_UNAVAILABLE, 'Time zone unavailable');
  for (const tz of [undefined, null, '', 'Not/AZone']) {
    assert.equal(formatSchoolDateTime(ISO, tz), TIME_ZONE_UNAVAILABLE);
    assert.equal(formatSchoolTime(ISO, tz), TIME_ZONE_UNAVAILABLE);
    assert.equal(formatSchoolWindow(ISO, '2026-10-15T20:35:00Z', tz), TIME_ZONE_UNAVAILABLE);
  }
  // Even under a different process TZ the output is the unavailable label, never a wall clock.
  const prev = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    assert.equal(formatSchoolTime(ISO, undefined), TIME_ZONE_UNAVAILABLE);
    assert.doesNotMatch(formatSchoolDateTime(ISO, undefined), /\d:\d\d/);
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
});

test('P2-095: invalid instant still wins over tz state (em dash)', () => {
  assert.equal(formatSchoolDateTime('nope', undefined), '—');
  assert.equal(formatSchoolWindow(null, ISO, 'America/Chicago'), '—');
});

test('P2-095: window formats in school tz, independent of process TZ', () => {
  const prev = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    assert.equal(
      formatSchoolWindow('2026-10-15T20:00:00Z', '2026-10-15T20:30:00Z', 'America/Chicago'),
      '3:00 PM – 3:30 PM CDT',
    );
    assert.equal(
      formatSchoolWindow('2026-10-15T20:00:00Z', '2026-10-15T20:30:00Z', 'America/Denver'),
      '2:00 PM – 2:30 PM MDT',
    );
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
});

test('P2-095: null / empty / malformed school day and instants never yield Invalid Date', () => {
  for (const v of [null, undefined, '', 'nope', '2026-13-99x']) {
    const out = [
      formatSchoolDay(v as string | null | undefined),
      formatSchoolDateTime(v as string | null | undefined, 'America/Chicago'),
      formatSchoolTime(v as string | null | undefined, 'America/Chicago'),
      formatSchoolWindow(v as string | null | undefined, v as string | null | undefined, 'America/Chicago'),
    ];
    for (const o of out) {
      assert.equal(o, '—');
      assert.doesNotMatch(o, /Invalid Date|NaN/);
    }
  }
});

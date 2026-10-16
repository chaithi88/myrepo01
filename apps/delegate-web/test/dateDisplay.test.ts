import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSchoolDateTime,
  formatSchoolDay,
  formatSchoolTime,
  resolveSchoolTimeZone,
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

test('resolveSchoolTimeZone prefers first valid API tz, flags fallback', () => {
  assert.deepEqual(resolveSchoolTimeZone(undefined, 'America/Chicago'), {
    timeZone: 'America/Chicago',
    fromSchool: true,
  });
  assert.deepEqual(resolveSchoolTimeZone('Not/AZone', null), { timeZone: undefined, fromSchool: false });
  // fallback still labels the zone
  assert.match(formatSchoolDateTime(ISO, undefined), /[A-Z]{2,5}|GMT[+-]\d/);
});

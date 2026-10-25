/**
 * P2-095 addition — Parent date defaults to today in the school time zone (no 2026-09-17,
 * no env/seed default, no device-zone guess), injectable clock.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSchoolDate, schoolDateInTimeZone, isValidSchoolDate } from '../src/lib/schoolDate.ts';
import { loadTodayForSchoolDate } from '../src/lib/todayLoad.ts';
import { SyntheticGuardianApi } from '../src/api/syntheticAdapter.ts';
import { CloudGuardianApi, defaultCloudConfigFromEnv } from '../src/api/cloudClient.ts';
import { SEED_IDS } from '../src/api/demoActors.ts';
import type { TodaySnapshot } from '../src/api/types.ts';

const fixed = (iso: string) => () => new Date(iso);
const CLOCK = fixed('2026-10-25T04:30:00Z');

describe('schoolDateInTimeZone (fixed clock 2026-10-25T04:30Z)', () => {
  it('Chicago → 2026-10-24, New York → 2026-10-25, Los Angeles → 2026-10-24', () => {
    assert.equal(schoolDateInTimeZone('America/Chicago', CLOCK), '2026-10-24');
    assert.equal(schoolDateInTimeZone('America/New_York', CLOCK), '2026-10-25');
    assert.equal(schoolDateInTimeZone('America/Los_Angeles', CLOCK), '2026-10-24');
    assert.equal(schoolDateInTimeZone('Asia/Tokyo', CLOCK), '2026-10-25');
  });
  it('missing / invalid zone → null (no device-zone guess)', () => {
    const prev = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    try {
      assert.equal(schoolDateInTimeZone(null, CLOCK), null);
      assert.equal(schoolDateInTimeZone(undefined, CLOCK), null);
      assert.equal(schoolDateInTimeZone('', CLOCK), null);
      assert.equal(schoolDateInTimeZone('Mars/Olympus', CLOCK), null);
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
  it('isValidSchoolDate', () => {
    assert.equal(isValidSchoolDate('2026-10-25'), true);
    assert.equal(isValidSchoolDate('2026-02-30'), false);
    assert.equal(isValidSchoolDate(''), false);
    assert.equal(isValidSchoolDate(null), false);
  });
});

describe('resolveSchoolDate', () => {
  it('guardian-picked date wins', () => {
    assert.deepEqual(
      resolveSchoolDate({ selected: '2026-11-02', timeZones: ['America/Chicago'], clock: CLOCK }),
      { schoolDate: '2026-11-02', source: 'selected', timeZone: null },
    );
  });
  it('first valid school zone, else unavailable — never 2026-09-17', () => {
    assert.equal(resolveSchoolDate({ timeZones: [null, 'America/New_York'], clock: CLOCK }).schoolDate, '2026-10-25');
    const none = resolveSchoolDate({ selected: 'garbage', timeZones: [null, 'Bad/Zone'], clock: CLOCK });
    assert.deepEqual(none, { schoolDate: null, source: 'unavailable', timeZone: null });
  });
});

function fakeApi(serverTz: string | null, serverToday: string) {
  const calls: Array<string | null | undefined> = [];
  return {
    calls,
    async getToday(_s: string, o?: { schoolDate?: string | null }) {
      calls.push(o?.schoolDate);
      return { schoolDate: o?.schoolDate ?? serverToday, timezone: serverTz, etag: 'e' } as unknown as TodaySnapshot;
    },
  };
}

describe('loadTodayForSchoolDate', () => {
  it('/v1/me tz known (New York): requests today in NY directly, 1 request', async () => {
    const api = fakeApi('America/New_York', '2026-10-25');
    const r = await loadTodayForSchoolDate({ api, schoolId: 's', meTimeZone: 'America/New_York', selectedDate: null, etag: null, clock: CLOCK });
    assert.deepEqual(api.calls, ['2026-10-25']);
    assert.equal(r.schoolDate, '2026-10-25');
    assert.equal(r.source, 'school-tz');
  });
  it('/v1/me has no tz (main today): asks server without a date, confirms with Today tz (Chicago → Oct 24)', async () => {
    const api = fakeApi('America/Chicago', '2026-10-24');
    const r = await loadTodayForSchoolDate({ api, schoolId: 's', meTimeZone: null, selectedDate: null, etag: null, clock: CLOCK });
    assert.deepEqual(api.calls, [null]);
    assert.equal(r.schoolDate, '2026-10-24');
    assert.equal(r.requests, 1);
  });
  it('server answered a different day than the client clock in the school tz → one corrective request', async () => {
    const api = fakeApi('America/New_York', '2026-10-24');
    const r = await loadTodayForSchoolDate({ api, schoolId: 's', meTimeZone: null, selectedDate: null, etag: null, clock: CLOCK });
    assert.deepEqual(api.calls, [null, '2026-10-25']);
    assert.equal(r.schoolDate, '2026-10-25');
    assert.equal(r.requests, 2);
  });
  it('no tz anywhere → schoolDate null / unavailable (no guess, no seed date)', async () => {
    const api = fakeApi(null, '2026-09-17');
    const r = await loadTodayForSchoolDate({ api, schoolId: 's', meTimeZone: null, selectedDate: null, etag: null, clock: CLOCK });
    assert.equal(r.schoolDate, null);
    assert.equal(r.source, 'unavailable');
  });
  it('picked date is sent as-is', async () => {
    const api = fakeApi('America/Chicago', 'x');
    const r = await loadTodayForSchoolDate({ api, schoolId: 's', meTimeZone: null, selectedDate: '2026-12-01', etag: null, clock: CLOCK });
    assert.deepEqual(api.calls, ['2026-12-01']);
    assert.equal(r.source, 'selected');
  });
});

describe('no fixed default date in Parent-owned code', () => {
  it('SEED_IDS has no seedSchoolDate; cloud env config has schoolDate null', () => {
    assert.equal('seedSchoolDate' in SEED_IDS, false);
    const prev = process.env.NEXT_PUBLIC_SCHOOL_DATE;
    process.env.NEXT_PUBLIC_SCHOOL_DATE = '2026-09-17';
    try {
      assert.equal(defaultCloudConfigFromEnv().schoolDate, null);
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SCHOOL_DATE;
      else process.env.NEXT_PUBLIC_SCHOOL_DATE = prev;
    }
  });
  it('src contains no 2026-09-17 literal and the hook does not read NEXT_PUBLIC_SCHOOL_DATE', () => {
    const root = join(import.meta.dirname, '..', 'src');
    for (const f of ['hooks/useTodayView.ts', 'api/cloudClient.ts', 'api/demoActors.ts', 'api/syntheticAdapter.ts', 'lib/sessionStore.ts']) {
      const src = readFileSync(join(root, f), 'utf8');
      assert.equal(src.includes('2026-09-17'), false, f);
      assert.equal(/process\.env\.NEXT_PUBLIC_SCHOOL_DATE/.test(src), false, f);
    }
  });
  it('cloud getToday without a date omits ?schoolDate (server resolves school-tz today)', async () => {
    const urls: string[] = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify({
        generatedAt: '2026-10-25T04:30:00Z', schoolId: SEED_IDS.schoolOak, schoolName: 'Oak (synthetic)',
        timezone: 'America/Chicago', schoolDate: '2026-10-24',
        guardian: { userId: SEED_IDS.guardianAvery, displayName: 'Avery (demo)' }, children: [], privacyNote: 'synthetic',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const api = new CloudGuardianApi({ baseUrl: 'http://127.0.0.1:1', actorId: SEED_IDS.guardianAvery, schoolId: SEED_IDS.schoolOak, schoolDate: null, bearerToken: 'synthetic-test' });
      const snap = await api.getToday(SEED_IDS.schoolOak, { schoolDate: null });
      assert.equal(snap?.schoolDate, '2026-10-24');
      assert.ok(urls[0].endsWith('/v1/parent/today'), urls[0]);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
  it('synthetic mock "today" follows its injectable clock (Chicago school), not a fixed date', async () => {
    const api = new SyntheticGuardianApi({ baseUrl: 'synthetic://local', actorId: SEED_IDS.guardianAvery, schoolId: SEED_IDS.schoolOak, schoolDate: null, clock: CLOCK }, 0);
    const snap = await api.getToday(SEED_IDS.schoolOak);
    assert.equal(snap?.schoolDate, '2026-10-24');
    assert.equal(snap?.emptyDay, false);
  });
});

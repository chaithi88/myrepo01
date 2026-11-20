/** P2-127u: seed-derived live-suite school dates (fixture helper). Synthetic only. */
import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { maxDate, nextUnusedSchoolDate } from './liveSchoolDate';

const auth = { actorId: 'a', schoolId: 's', accessToken: 'eyJ.test.x' };
const sessions = (dates: string[]) => async () =>
  new Response(JSON.stringify({ sessions: dates.map((d, i) => ({ sessionId: `s${i}`, schoolId: 's', schoolDate: d, mode: 'STANDARD', status: 'active', version: 1, policyRevision: 1 })) }), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('P2-127u nextUnusedSchoolDate', () => {
  afterEach(() => mock.restoreAll());
  it('maxDate ignores junk and takes the latest YYYY-MM-DD', () => {
    assert.equal(maxDate(['2026-11-20', '', 'x', '2026-11-19T00:00:00Z']), '2026-11-20');
    assert.equal(maxDate([]), '');
  });
  it('returns a date after every existing session and never repeats', async () => {
    mock.method(globalThis, 'fetch', sessions(['2026-11-20', '2026-11-18']));
    const a = await nextUnusedSchoolDate(auth);
    const b = await nextUnusedSchoolDate(auth);
    assert.ok(a > '2026-11-20');
    assert.ok(b > a);
  });
  it('crosses month/year boundaries', async () => {
    mock.method(globalThis, 'fetch', sessions(['2099-12-31']));
    assert.equal(await nextUnusedSchoolDate(auth), '2100-01-01');
  });
});

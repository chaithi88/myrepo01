import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFreshness,
  collectScopeViolations,
  findForbiddenDisplayKeys,
  parseSse,
  probeConnection,
  rowKeys,
  studentIdsIn,
} from './scope';

const A = { schoolId: 'oak', sessionId: 'sess-A' };
const scoped = {
  session: { sessionId: 'sess-A', schoolId: 'oak' },
  visits: [{ visitId: 'v1', sessionId: 'sess-A', schoolId: 'oak', studentIds: ['alice'] }],
  batches: [{ batchId: 'b1', sessionId: 'sess-A', schoolId: 'oak' }],
  dismissals: [{ dismissalId: 'd1', sessionId: 'sess-A', schoolId: 'oak', studentId: 'alice', state: 'staging_requested' }],
};

describe('P2-098 scope checker (proves the live assertion is not vacuous)', () => {
  it('a payload scoped to A has no violations', () => {
    assert.deepEqual(collectScopeViolations(scoped, A), []);
  });
  it('flags a session-B row', () => {
    const leak = { ...scoped, dismissals: [...scoped.dismissals, { sessionId: 'sess-B', schoolId: 'oak', studentId: 'bob' }] };
    assert.deepEqual(collectScopeViolations(leak, A), ['dismissals[1].sessionId=sess-B']);
  });
  it('flags a Pine row and a wrong session header', () => {
    const leak = { ...scoped, session: { sessionId: 'sess-A', schoolId: 'pine' }, visits: [{ sessionId: 'sess-A', schoolId: 'pine' }] };
    assert.deepEqual(collectScopeViolations(leak, A), ['session.schoolId=pine', 'visits[0].schoolId=pine']);
  });
  it('missing session header is a violation', () => {
    assert.deepEqual(collectScopeViolations({ dismissals: [] }, A), ['session: missing']);
  });
  it('studentIdsIn collects dismissals + visit rosters', () => {
    assert.deepEqual([...studentIdsIn(scoped)].sort(), ['alice']);
  });
});

describe('P2-098 forbidden display keys (PII)', () => {
  it('ids/state/freshness are allowed', () => {
    assert.deepEqual(findForbiddenDisplayKeys(scoped), []);
  });
  it('names, photos, contact, guardian, custody, plate are flagged at any depth', () => {
    const bad = {
      dismissals: [{ studentId: 's', displayName: 'X', photoUrl: 'u', nested: { guardianUserId: 'g', email: 'e' } }],
      visits: [{ phoneE164: '+1', restrictionDetail: 'r', plateText: 'ABC', firstName: 'F' }],
    };
    assert.deepEqual(findForbiddenDisplayKeys(bad).sort(), [
      '$.dismissals[0].displayName',
      '$.dismissals[0].nested.email',
      '$.dismissals[0].nested.guardianUserId',
      '$.dismissals[0].photoUrl',
      '$.visits[0].firstName',
      '$.visits[0].phoneE164',
      '$.visits[0].plateText',
      '$.visits[0].restrictionDetail',
    ]);
  });
  it('rowKeys unions keys', () => {
    assert.deepEqual(rowKeys([{ a: 1 }, { b: 2, a: 3 }]), ['a', 'b']);
  });
});

describe('P2-098 stale / disconnected classification', () => {
  const gen = '2026-10-25T19:00:00.000Z';
  const t = Date.parse(gen);
  it('fresh within recommendedStaleAfterMs, stale beyond it', () => {
    const p = { generatedAt: gen, recommendedStaleAfterMs: 10_000 };
    assert.equal(classifyFreshness(p, t + 9_999), 'fresh');
    assert.equal(classifyFreshness(p, t + 10_001), 'stale');
  });
  it('missing freshness fields → unknown (never fresh)', () => {
    assert.equal(classifyFreshness({}, t), 'unknown');
    assert.equal(classifyFreshness({ generatedAt: 'x', recommendedStaleAfterMs: 1 }, t), 'unknown');
  });
  it('a rejected fetch is disconnected; a response is connected', async () => {
    assert.equal(await probeConnection(() => Promise.reject(new TypeError('fetch failed'))), 'disconnected');
    assert.equal(await probeConnection(async () => new Response('{}')), 'connected');
  });
  it('parseSse reads event/data blocks', () => {
    const ev = parseSse('event: hello\ndata: {"a":1}\n\nevent: ping\ndata: {"t":2}\n\n');
    assert.deepEqual(ev, [
      { event: 'hello', data: { a: 1 } },
      { event: 'ping', data: { t: 2 } },
    ]);
  });
});

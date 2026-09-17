import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRANT_OUTCOME_KEYS,
  isTerminalNoQr,
  outcomeCopy,
} from '../src/lib/outcomes';

describe('delegate grant outcomes', () => {
  it('includes exact spec-09 vocabulary keys', () => {
    for (const key of [
      'expired',
      'revoked',
      'consumed',
      'wrong-window',
      'unavailable',
      'already-in-progress',
    ] as const) {
      assert.ok(GRANT_OUTCOME_KEYS.includes(key), key);
      const copy = outcomeCopy(key);
      assert.equal(copy.showQr, false, key);
      assert.ok(copy.title.length > 0);
    }
  });

  it('eligible shows QR; terminals do not', () => {
    assert.equal(outcomeCopy('eligible').showQr, true);
    assert.equal(isTerminalNoQr('eligible'), false);
    assert.equal(isTerminalNoQr('consumed'), true);
    assert.equal(isTerminalNoQr('denied'), true);
  });

  it('uses required copy fragments', () => {
    assert.match(outcomeCopy('expired').title, /expired/i);
    assert.match(outcomeCopy('revoked').title, /revoked/i);
    assert.match(outcomeCopy('consumed').title, /already used/i);
    assert.match(outcomeCopy('wrong-window').title, /pickup window/i);
    assert.match(outcomeCopy('unavailable').title, /unavailable/i);
    assert.match(outcomeCopy('already-in-progress').title, /already in progress/i);
  });
});

/**
 * P2-112t (Architect findings on enhanced-verification.ts):
 * (1) WRONG_SCOPE copy is neutral ("Not valid for this visit"); since P2-111 it
 *     also covers "pass student not on this visit", so no "school scope" wording.
 * (2) Unknown validate reason codes fail closed ('blocked', never 'pending').
 * Contract: ValidateQrResult in openapi.yaml (P2-097p). Synthetic only.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  authzConsequenceLabel,
  formatEnhancedDenial,
  mapValidateReasonToConsequence,
} from '../src/lib/enhanced-verification';

describe('P2-112t WRONG_SCOPE neutral copy', () => {
  it('WRONG_SCOPE → "Not valid for this visit", nothing recorded, no school-scope wording', () => {
    for (const msg of ['Pass is not for a student on this visit', 'Visit not found in school scope', '', undefined]) {
      const s = formatEnhancedDenial('WRONG_SCOPE', msg);
      assert.match(s, /^Not valid for this visit — not verified, nothing recorded/);
      assert.doesNotMatch(s, /Out of school scope/i);
      assert.doesNotMatch(s.split(' — ').slice(0, 2).join(' — '), /school/i);
      assert.doesNotMatch(s, /success|released/i);
    }
  });
  it('contract example studentNotOnVisit renders the neutral copy', () => {
    assert.equal(
      formatEnhancedDenial('WRONG_SCOPE', 'Pass is not for a student on this visit'),
      'Not valid for this visit — not verified, nothing recorded — Pass is not for a student on this visit',
    );
  });
});

describe('P2-112t validate reason → consequence (fail closed)', () => {
  // As-built codes listed in ValidateQrResult (openapi.yaml P2-097p); mappings unchanged.
  const documented: Array<[string, string]> = [
    ['WRONG_SCOPE', 'blocked'],
    ['QR_UNKNOWN', 'blocked'],
    ['QR_EXPIRED', 'expired'],
    ['GRANT_REVOKED', 'revoked'],
    ['GRANT_EXPIRED', 'expired'],
    ['ALREADY_CONSUMED', 'consumed'],
    ['GRANT_NOT_ACTIVE', 'blocked'],
  ];
  for (const [code, expected] of documented) {
    it(`documented ${code} → ${expected} (unchanged)`, () => {
      assert.equal(mapValidateReasonToConsequence(code, false, false), expected);
    });
  }
  it('unknown/novel code SOME_FUTURE_CODE → blocked, not pending', () => {
    const c = mapValidateReasonToConsequence('SOME_FUTURE_CODE', false, false);
    assert.equal(c, 'blocked');
    assert.notEqual(c, 'pending');
    assert.equal(authzConsequenceLabel(c), 'Release blocked');
  });
  it('invalid with null/undefined/empty/lowercase code → blocked', () => {
    for (const code of [null, undefined, '', 'wrong_scope']) {
      assert.equal(mapValidateReasonToConsequence(code, false, false), 'blocked');
    }
  });
  it('valid and consumed precedence unchanged', () => {
    assert.equal(mapValidateReasonToConsequence(null, true, false), 'verified');
    assert.equal(mapValidateReasonToConsequence('SOME_FUTURE_CODE', false, true), 'consumed');
    assert.equal(mapValidateReasonToConsequence('SOME_FUTURE_CODE', true, false), 'verified');
  });
  it('unknown code denial copy is not success wording', () => {
    const s = formatEnhancedDenial('SOME_FUTURE_CODE', 'x');
    assert.equal(s, 'SOME_FUTURE_CODE: x');
    assert.doesNotMatch(s, /verified|success|released/i);
  });
});

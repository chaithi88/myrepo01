/**
 * P2-112t (Architect findings on enhanced-verification.ts):
 * (1) WRONG_SCOPE copy is neutral ("Not valid for this visit"); since P2-111 it
 *     also covers "pass student not on this visit", so no "school scope" wording.
 * (2) Unknown validate reason codes fail closed ('blocked', never 'pending').
 * P2-112t2: WRONG_SCOPE shows only the fixed copy; the server message (P2-112b:
 *     'Visit not found in school scope') is never appended.
 * Contract: ValidateQrResult in openapi.yaml (P2-097p). Synthetic only.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WRONG_SCOPE_COPY,
  authzConsequenceLabel,
  formatEnhancedDenial,
  mapValidateReasonToConsequence,
} from '../src/lib/enhanced-verification';

describe('P2-112t / P2-112t2 WRONG_SCOPE neutral copy (no server message)', () => {
  const EXACT = 'Not valid for this visit — not verified, nothing recorded';
  it('WRONG_SCOPE_COPY is the exact neutral copy', () => {
    assert.equal(WRONG_SCOPE_COPY, EXACT);
  });
  it('WRONG_SCOPE → exact copy for any server message (P2-112b neutral message included)', () => {
    for (const msg of [
      'Visit not found in school scope',
      'Pass is not for a student on this visit',
      '  Visit not found in school scope  ',
      'leak-me 00000000-0000-4000-8000-0000000097b1',
      '',
      undefined,
    ]) {
      const s = formatEnhancedDenial('WRONG_SCOPE', msg);
      assert.equal(s, EXACT);
      assert.doesNotMatch(s, /school scope/i);
      assert.doesNotMatch(s, /Visit not found|leak-me|Pass is not/);
      assert.doesNotMatch(s, /success|released/i);
      if (msg && msg.trim()) assert.ok(!s.includes(msg.trim()), 'server message must not be appended');
    }
  });
  it('contract examples (studentNotOnVisit, P2-112b neutral) render the exact copy', () => {
    assert.equal(formatEnhancedDenial('WRONG_SCOPE', 'Pass is not for a student on this visit'), EXACT);
    assert.equal(formatEnhancedDenial('WRONG_SCOPE', 'Visit not found in school scope'), EXACT);
  });
  it('other codes keep appending the server message (unchanged)', () => {
    assert.equal(formatEnhancedDenial('GRANT_REVOKED', 'r'), 'Revoked — r');
    assert.equal(formatEnhancedDenial('QR_EXPIRED', 'e'), 'Expired — e');
    assert.equal(formatEnhancedDenial('ROLE_DENIED', 'x'), 'Role denied — x');
    assert.equal(formatEnhancedDenial('SOME_FUTURE_CODE', 'x'), 'SOME_FUTURE_CODE: x');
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

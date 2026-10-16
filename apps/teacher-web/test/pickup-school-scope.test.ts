import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { formatEnhancedDenial } from '../src/lib/enhanced-verification';
import {
  enhancedDemoDefaultsForSchool,
  pickEnhancedVisitId,
  qrPrefillForSchool,
  studentIdsForVisit,
  visitsForSchool,
} from '../src/lib/pickupSchoolScope';
import type { VisitDto } from '../src/lib/types';

const OAK = SYNTHETIC_IDS.schoolOak;
const PINE = SYNTHETIC_IDS.schoolPine;
const v = (visitId: string, schoolId: string, studentIds: string[]): VisitDto => ({
  visitId, sessionId: 's', schoolId, laneId: 'l', vehicleId: null, state: 'queued', version: 1, studentIds,
});
const oakJordan = v(SYNTHETIC_IDS.visitOakEnhanced, OAK, [SYNTHETIC_IDS.studentJordan]);
const oakOther = v('oak-other', OAK, ['s-oak']);
const pineVisit = v('pine-1', PINE, ['s-pine']);

describe('P2-085t pickup school scope — Pine actor', () => {
  it('no Oak demo defaults / QR prefill', () => {
    assert.equal(enhancedDemoDefaultsForSchool(PINE), null);
    assert.equal(qrPrefillForSchool(PINE), '');
    assert.notEqual(qrPrefillForSchool(PINE), SYNTHETIC_IDS.qrOpaqueTokenJordan);
  });
  it('empty state when only Oak visits are present (no Oak fallback)', () => {
    assert.equal(pickEnhancedVisitId([oakJordan, oakOther], PINE), '');
    assert.deepEqual(visitsForSchool([oakJordan, oakOther], PINE), []);
    assert.deepEqual(studentIdsForVisit([oakJordan], SYNTHETIC_IDS.visitOakEnhanced, PINE), []);
    assert.equal(pickEnhancedVisitId([], PINE), '');
  });
  it('picks own-school visit, never Jordan, even when Oak listed first', () => {
    assert.equal(pickEnhancedVisitId([oakJordan, pineVisit], PINE), 'pine-1');
    assert.deepEqual(studentIdsForVisit([oakJordan, pineVisit], 'pine-1', PINE), ['s-pine']);
  });
  it('no school → nothing', () => {
    assert.equal(pickEnhancedVisitId([oakJordan], null), '');
    assert.equal(qrPrefillForSchool(undefined), '');
  });
  it('CROSS_SCHOOL_DENIED copy is honest (no success wording)', () => {
    const s = formatEnhancedDenial('CROSS_SCHOOL_DENIED', 'x');
    assert.match(s, /Cross-school denied/);
    assert.match(s, /Nothing was recorded/);
    assert.doesNotMatch(s, /success|verified|released/i);
    const w = formatEnhancedDenial('WRONG_SCOPE', 'Visit not found in school scope');
    assert.match(w, /Out of school scope — not verified, nothing recorded/);
  });
});

describe('P2-085t pickup school scope — Oak actor unchanged', () => {
  it('Oak keeps Jordan demo visit + QR prefill', () => {
    assert.equal(qrPrefillForSchool(OAK), SYNTHETIC_IDS.qrOpaqueTokenJordan);
    assert.equal(pickEnhancedVisitId([oakOther, oakJordan], OAK), SYNTHETIC_IDS.visitOakEnhanced);
    assert.deepEqual(studentIdsForVisit([oakJordan], SYNTHETIC_IDS.visitOakEnhanced, OAK), [SYNTHETIC_IDS.studentJordan]);
    assert.equal(enhancedDemoDefaultsForSchool(OAK)?.sessionId, SYNTHETIC_IDS.sessionOakEnhanced);
  });
  it('Oak falls back to first Oak visit when Jordan absent; ignores Pine rows', () => {
    assert.equal(pickEnhancedVisitId([pineVisit, oakOther], OAK), 'oak-other');
  });
});

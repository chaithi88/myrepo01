import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { formatEnhancedDenial } from '../src/lib/enhanced-verification';
import {
  enhancedDemoDefaultsForSchool,
  pickEnhancedVisitId,
  studentIdsForVisit,
  visitsForSchool,
} from '../src/lib/pickupSchoolScope';
import type { VisitDto } from '../src/lib/types';
import * as scope from '../src/lib/pickupSchoolScope';
import { devDemoQrToken } from '../src/lib/demoHelpers';
import { SEED_QR_OPAQUE_TOKEN_JORDAN } from './fixtures/seedQr';

const OAK = SYNTHETIC_IDS.schoolOak;
const PINE = SYNTHETIC_IDS.schoolPine;
const v = (visitId: string, schoolId: string, studentIds: string[]): VisitDto => ({
  visitId, sessionId: 's', schoolId, laneId: 'l', vehicleId: null, state: 'queued', version: 1, studentIds,
});
const oakJordan = v(SYNTHETIC_IDS.visitOakEnhanced, OAK, [SYNTHETIC_IDS.studentJordan]);
const oakOther = v('oak-other', OAK, ['s-oak']);
const pineVisit = v('pine-1', PINE, ['s-pine']);

describe('P2-085t pickup school scope — Pine actor', () => {
  it('no Oak demo defaults / QR prefill (P2-093c: no prefill API at all)', () => {
    assert.equal(enhancedDemoDefaultsForSchool(PINE), null);
    assert.equal('qrPrefillForSchool' in scope, false);
    assert.equal(devDemoQrToken(PINE), '');
    assert.notEqual(devDemoQrToken(PINE), SEED_QR_OPAQUE_TOKEN_JORDAN);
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
    assert.equal(devDemoQrToken(undefined), '');
  });
  it('CROSS_SCHOOL_DENIED copy is honest (no success wording)', () => {
    const s = formatEnhancedDenial('CROSS_SCHOOL_DENIED', 'x');
    // P2-093c: N1 wording (was "Cross-school denied — this visit or pass belongs to another school").
    assert.match(s, /not a member of the selected school \(X-School-Id\)/);
    assert.doesNotMatch(s, /another school/);
    assert.match(s, /Nothing was recorded/);
    assert.doesNotMatch(s, /success|verified|released/i);
    const w = formatEnhancedDenial('WRONG_SCOPE', 'Visit not found in school scope');
    // P2-112t: neutral WRONG_SCOPE copy (also covers pass student not on this visit, P2-111).
    // P2-112t2: exact copy, no server-message suffix.
    assert.equal(w, 'Not valid for this visit — not verified, nothing recorded');
    assert.doesNotMatch(w, /school scope|Out of school/i);
  });
});

describe('P2-085t pickup school scope — Oak actor unchanged', () => {
  it('Oak keeps Jordan demo visit preference; P2-093c: NO QR prefill (product path)', () => {
    assert.equal(devDemoQrToken(OAK), ''); // test env: no NODE_ENV=development + flag
    assert.equal(JSON.stringify(enhancedDemoDefaultsForSchool(OAK)).includes(SEED_QR_OPAQUE_TOKEN_JORDAN), false);
    assert.equal(pickEnhancedVisitId([oakOther, oakJordan], OAK), SYNTHETIC_IDS.visitOakEnhanced);
    assert.deepEqual(studentIdsForVisit([oakJordan], SYNTHETIC_IDS.visitOakEnhanced, OAK), [SYNTHETIC_IDS.studentJordan]);
    assert.equal(enhancedDemoDefaultsForSchool(OAK)?.sessionId, SYNTHETIC_IDS.sessionOakEnhanced);
  });
  it('Oak falls back to first Oak visit when Jordan absent; ignores Pine rows', () => {
    assert.equal(pickEnhancedVisitId([pineVisit, oakOther], OAK), 'oak-other');
  });
});

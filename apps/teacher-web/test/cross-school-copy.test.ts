/**
 * TASK-P2-093c: one CROSS_SCHOOL_DENIED wording across teacher-web (N1 from P2-097 Part 2).
 * CROSS_SCHOOL_DENIED = the X-School-Id membership check (user is not a member of the selected
 * school). Another school's records are an opaque 404 — that copy is unchanged.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CROSS_SCHOOL_DENIED_NOT_MEMBER_COPY, formatEnhancedDenial } from '../src/lib/enhanced-verification';
import { CROSS_SCHOOL_DENIED_COPY } from '../src/lib/pickupSchoolScope';
import {
  GUARDIAN_PICKUP_NOT_FOUND,
  GUARDIAN_PICKUP_NOT_MEMBER,
  NOTHING_RECORDED,
  formatGuardianPickupRefusal,
} from '../src/lib/guardianPickup';

const EXPECTED =
  'Not a member of this school — you are not a member of the selected school (X-School-Id). Switch to a school you belong to. Nothing was recorded.';

describe('P2-093c CROSS_SCHOOL_DENIED copy (N1 wording everywhere)', () => {
  it('enhanced-verification formatEnhancedDenial uses the N1 wording', () => {
    assert.equal(formatEnhancedDenial('CROSS_SCHOOL_DENIED', 'server detail'), EXPECTED);
    assert.equal(formatEnhancedDenial('CROSS_SCHOOL_DENIED'), EXPECTED);
    assert.equal(CROSS_SCHOOL_DENIED_NOT_MEMBER_COPY, EXPECTED);
  });
  it('pickupSchoolScope CROSS_SCHOOL_DENIED_COPY uses the N1 wording', () => {
    assert.equal(CROSS_SCHOOL_DENIED_COPY, EXPECTED);
  });
  it('identical to guardianPickup (P2-093b N1)', () => {
    assert.equal(formatGuardianPickupRefusal(403, 'CROSS_SCHOOL_DENIED'), EXPECTED);
    assert.equal(`${GUARDIAN_PICKUP_NOT_MEMBER} ${NOTHING_RECORDED}`, EXPECTED);
  });
  it('none of the copies says "another school" or echoes server detail', () => {
    for (const s of [CROSS_SCHOOL_DENIED_COPY, formatEnhancedDenial('CROSS_SCHOOL_DENIED', 'leak-me'), formatGuardianPickupRefusal(403, 'CROSS_SCHOOL_DENIED')]) {
      assert.doesNotMatch(s, /another school/i);
      assert.doesNotMatch(s, /leak-me/);
      assert.match(s, /X-School-Id/);
    }
  });
  it('404 copy is unchanged: "Not found or unavailable for this school."', () => {
    assert.equal(GUARDIAN_PICKUP_NOT_FOUND, 'Not found or unavailable for this school.');
    for (const code of ['NOT_FOUND', 'VISIT_NOT_FOUND', 'DISMISSAL_NOT_FOUND', 'CROSS_SCHOOL_DENIED']) {
      assert.equal(formatGuardianPickupRefusal(404, code), 'Not found or unavailable for this school. Nothing was recorded.');
    }
  });
  it('no teacher-web source still carries the old "belongs to another school" copy', () => {
    const root = join(__dirname, '..', 'src');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && /belongs to another school/i.test(readFileSync(p, 'utf8'))) hits.push(p);
      }
    };
    walk(root);
    assert.deepEqual(hits, []);
  });
});

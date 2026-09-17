/**
 * P2-007 / RG Security — Parent/delegate relationship isolation & token opacity
 * executable model (synthetic only). Not cloud-api / not Parent app stack.
 *
 * Fail closed on: cross-family, sibling over-scope, wrong school, unlinked
 * delegation, PII-in-claim, presentation replay after rotate, revoked grant,
 * self-link without school review.
 *
 * Run: node --test tests/security/parent-delegate-authz.mjs
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/** @typedef {{ guardianId: string, studentId: string, schoolId: string, state: 'pending_school_review' | 'active' | 'revoked' }} Relationship */
/** @typedef {{ grantId: string, studentId: string, schoolId: string, guardianId: string, state: 'active' | 'revoked' | 'consumed' | 'expired', presentationHash: string | null, presentationGeneration: number }} Grant */
/** @typedef {{ claimId: string, grantId: string, token: string, expiresAtMs: number, redeemed: boolean }} Claim */

/**
 * @param {number} [clockMs]
 */
function createStore(clockMs = 1_000_000) {
  return {
    clockMs,
    /** @type {Map<string, Relationship>} */
    relationships: new Map(),
    /** @type {Map<string, Grant>} */
    grants: new Map(),
    /** @type {Map<string, Claim>} */
    claims: new Map(),
  };
}

/** @param {string} guardianId @param {string} studentId @param {string} schoolId */
function relKey(guardianId, studentId, schoolId) {
  return `${guardianId}|${studentId}|${schoolId}`;
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {Relationship} rel
 */
function putRelationship(store, rel) {
  store.relationships.set(relKey(rel.guardianId, rel.studentId, rel.schoolId), rel);
}

/**
 * Active relationship check — fail closed.
 * @param {ReturnType<typeof createStore>} store
 * @param {{ guardianId: string, studentId: string, schoolId: string }} q
 */
function assertRelationship(store, q) {
  const rel = store.relationships.get(relKey(q.guardianId, q.studentId, q.schoolId));
  if (!rel || rel.state !== 'active') {
    return { ok: false, code: 'RELATIONSHIP_DENIED', message: 'No active guardian relationship for student/school' };
  }
  return { ok: true, value: rel };
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ guardianId: string, studentId: string, schoolId: string }} q
 */
function readLinkedStudent(store, q) {
  return assertRelationship(store, q);
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ guardianId: string, studentId: string, schoolId: string, delegateName: string }} req
 */
function createDelegation(store, req) {
  const rel = assertRelationship(store, req);
  if (!rel.ok) return rel;
  const grantId = `grant-${store.grants.size + 1}`;
  /** @type {Grant} */
  const grant = {
    grantId,
    studentId: req.studentId,
    schoolId: req.schoolId,
    guardianId: req.guardianId,
    state: 'active',
    presentationHash: null,
    presentationGeneration: 0,
  };
  store.grants.set(grantId, grant);
  return { ok: true, value: grant };
}

/**
 * School-reviewed linking only — self-asserted phone/email alone must fail.
 * @param {ReturnType<typeof createStore>} store
 * @param {{ guardianId: string, studentId: string, schoolId: string, schoolReviewed: boolean }} req
 */
function linkGuardian(store, req) {
  if (!req.schoolReviewed) {
    return {
      ok: false,
      code: 'LINK_REVIEW_REQUIRED',
      message: 'Verified channel is not guardianship; school review required',
    };
  }
  /** @type {Relationship} */
  const rel = {
    guardianId: req.guardianId,
    studentId: req.studentId,
    schoolId: req.schoolId,
    state: 'active',
  };
  putRelationship(store, rel);
  return { ok: true, value: rel };
}

/**
 * Opaque claim: reject if token embeds obvious PII / grant payload markers.
 * @param {string} token
 * @param {{ studentDisplayName?: string, dateOfBirth?: string, grantId?: string }} forbidden
 */
function assertClaimOpaque(token, forbidden = {}) {
  const lower = token.toLowerCase();
  const needles = [
    forbidden.studentDisplayName?.toLowerCase(),
    forbidden.dateOfBirth,
    forbidden.grantId?.toLowerCase(),
    'dob=',
    'studentname=',
    'fullname=',
  ].filter(Boolean);
  for (const n of needles) {
    if (n && lower.includes(String(n).toLowerCase())) {
      return {
        ok: false,
        code: 'CLAIM_NOT_OPAQUE',
        message: 'Claim token must not embed student PII or raw grant identifiers',
      };
    }
  }
  // Minimum entropy proxy for synthetic fixtures (not a crypto proof).
  if (token.length < 22) {
    return { ok: false, code: 'CLAIM_NOT_OPAQUE', message: 'Claim token entropy too low' };
  }
  return { ok: true, value: true };
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ grantId: string, token: string, ttlMs?: number }} req
 */
function mintClaim(store, req) {
  const grant = store.grants.get(req.grantId);
  if (!grant || grant.state !== 'active') {
    return { ok: false, code: 'GRANT_REVOKED', message: 'Cannot mint claim for non-active grant' };
  }
  const opaque = assertClaimOpaque(req.token, {
    studentDisplayName: 'alice oak',
    dateOfBirth: '2014-05-01',
    grantId: grant.grantId,
  });
  if (!opaque.ok) return opaque;
  const claimId = `claim-${store.claims.size + 1}`;
  /** @type {Claim} */
  const claim = {
    claimId,
    grantId: grant.grantId,
    token: req.token,
    expiresAtMs: store.clockMs + (req.ttlMs ?? 3_600_000),
    redeemed: false,
  };
  store.claims.set(claimId, claim);
  return { ok: true, value: claim };
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ grantId: string }} req
 */
function mintPresentation(store, req) {
  const grant = store.grants.get(req.grantId);
  if (!grant) {
    return { ok: false, code: 'GRANT_NOT_FOUND', message: 'Unknown grant' };
  }
  if (grant.state === 'revoked') {
    return { ok: false, code: 'GRANT_REVOKED', message: 'Revoked grant cannot present' };
  }
  if (grant.state !== 'active') {
    return { ok: false, code: 'GRANT_INELIGIBLE', message: `Grant state ${grant.state} cannot present` };
  }
  grant.presentationGeneration += 1;
  const hash = `pres-${grant.grantId}-g${grant.presentationGeneration}`;
  grant.presentationHash = hash;
  return { ok: true, value: { hash, generation: grant.presentationGeneration } };
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ grantId: string, presentationHash: string }} req
 */
function validatePresentation(store, req) {
  const grant = store.grants.get(req.grantId);
  if (!grant) {
    return { ok: false, code: 'GRANT_NOT_FOUND', message: 'Unknown grant' };
  }
  if (grant.state === 'revoked') {
    return { ok: false, code: 'GRANT_REVOKED', message: 'Revoked' };
  }
  if (grant.presentationHash !== req.presentationHash) {
    return {
      ok: false,
      code: 'PRESENTATION_STALE',
      message: 'Presentation hash not current (rotated or never minted)',
    };
  }
  // Validation ≠ consumption
  return { ok: true, value: { grantId: grant.grantId, state: grant.state } };
}

/**
 * @param {ReturnType<typeof createStore>} store
 * @param {{ grantId: string }} req
 */
function revokeGrant(store, req) {
  const grant = store.grants.get(req.grantId);
  if (!grant) {
    return { ok: false, code: 'GRANT_NOT_FOUND', message: 'Unknown grant' };
  }
  grant.state = 'revoked';
  grant.presentationHash = null;
  return { ok: true, value: grant };
}

// --- Fixtures ---

describe('AB-PD-01 cross-family relationship isolation', () => {
  it('denies guardian read of unlinked student', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const denied = readLinkedStudent(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-charlie-other-family',
      schoolId: 'school-oak',
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, 'RELATIONSHIP_DENIED');
  });
});

describe('AB-PD-02 sibling over-scope', () => {
  it('linked to Alice does not grant Bob', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    // Bob is a sibling in narrative only — no relationship row
    const bob = readLinkedStudent(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-bob-sibling',
      schoolId: 'school-oak',
    });
    assert.equal(bob.ok, false);
    if (!bob.ok) assert.equal(bob.code, 'RELATIONSHIP_DENIED');
    const alice = readLinkedStudent(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
    });
    assert.equal(alice.ok, true);
  });
});

describe('AB-PD-03 wrong-school relationship', () => {
  it('Oak link does not authorize Pine schoolId', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-multi',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const pine = readLinkedStudent(store, {
      guardianId: 'g-multi',
      studentId: 'student-alice',
      schoolId: 'school-pine',
    });
    assert.equal(pine.ok, false);
    if (!pine.ok) assert.equal(pine.code, 'RELATIONSHIP_DENIED');
  });
});

describe('AB-PD-04 delegation without active link', () => {
  it('createDelegation fails for unlinked student', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const bad = createDelegation(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-bob-sibling',
      schoolId: 'school-oak',
      delegateName: 'Pat Delegate',
    });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, 'RELATIONSHIP_DENIED');
    const good = createDelegation(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      delegateName: 'Pat Delegate',
    });
    assert.equal(good.ok, true);
  });
});

describe('AB-PD-05 claim token opacity', () => {
  it('rejects tokens embedding student display name or DOB markers', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const g = createDelegation(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      delegateName: 'Pat',
    });
    assert.equal(g.ok, true);
    if (!g.ok) return;
    const leaky = mintClaim(store, {
      grantId: g.value.grantId,
      token: 'claim-alice-oak-2014-05-01-xxxxxxxx',
    });
    assert.equal(leaky.ok, false);
    if (!leaky.ok) assert.equal(leaky.code, 'CLAIM_NOT_OPAQUE');
    const opaque = mintClaim(store, {
      grantId: g.value.grantId,
      token: 'clm_7f3a9c2e1b0d4e5f8a6c9b1d2e3f4a5b',
    });
    assert.equal(opaque.ok, true);
  });
});

describe('AB-PD-06 presentation rotate / replay', () => {
  it('old presentation hash invalid after renew; validate ≠ consume', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const g = createDelegation(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      delegateName: 'Pat',
    });
    assert.equal(g.ok, true);
    if (!g.ok) return;
    const p1 = mintPresentation(store, { grantId: g.value.grantId });
    assert.equal(p1.ok, true);
    if (!p1.ok) return;
    const p2 = mintPresentation(store, { grantId: g.value.grantId });
    assert.equal(p2.ok, true);
    if (!p2.ok) return;
    const stale = validatePresentation(store, {
      grantId: g.value.grantId,
      presentationHash: p1.value.hash,
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, 'PRESENTATION_STALE');
    const current = validatePresentation(store, {
      grantId: g.value.grantId,
      presentationHash: p2.value.hash,
    });
    assert.equal(current.ok, true);
    // Still active — validation does not consume (SEC-002 consume remains separate/open)
    assert.equal(store.grants.get(g.value.grantId).state, 'active');
  });
});

describe('AB-PD-07 revoked grant cannot present', () => {
  it('revoke then mintPresentation → GRANT_REVOKED', () => {
    const store = createStore();
    putRelationship(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      state: 'active',
    });
    const g = createDelegation(store, {
      guardianId: 'g-oak-1',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      delegateName: 'Pat',
    });
    assert.equal(g.ok, true);
    if (!g.ok) return;
    revokeGrant(store, { grantId: g.value.grantId });
    const present = mintPresentation(store, { grantId: g.value.grantId });
    assert.equal(present.ok, false);
    if (!present.ok) assert.equal(present.code, 'GRANT_REVOKED');
  });
});

describe('AB-PD-08 self-link without school review', () => {
  it('linkGuardian without schoolReviewed → LINK_REVIEW_REQUIRED', () => {
    const store = createStore();
    const denied = linkGuardian(store, {
      guardianId: 'g-attacker',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      schoolReviewed: false,
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, 'LINK_REVIEW_REQUIRED');
    const ok = linkGuardian(store, {
      guardianId: 'g-attacker',
      studentId: 'student-alice',
      schoolId: 'school-oak',
      schoolReviewed: true,
    });
    assert.equal(ok.ok, true);
  });
});

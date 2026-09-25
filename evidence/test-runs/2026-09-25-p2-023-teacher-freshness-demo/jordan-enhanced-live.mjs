import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../../../apps/teacher-web/src/lib/actors.ts';
import {
  authFromSession,
  authorizeHandoff,
  commitConsumption,
  confirmPhysicalHandoff,
  getSessionSnapshot,
  listDismissals,
  reserveRelease,
  validateQrPresentation,
} from '../../../apps/teacher-web/src/lib/api.ts';
import { mintDemoToken } from '../../../apps/teacher-web/src/lib/mintDemoToken.ts';
import { newIdempotencyKey } from '../../../apps/teacher-web/src/lib/idempotency.ts';
import {
  mapDismissalToBroad,
  broadStatusLabel,
  domainOutcomeLabel,
  formatSharedDemoOutcome,
} from '../../../apps/teacher-web/src/lib/dismissalOutcome.ts';

const schoolId = SYNTHETIC_IDS.schoolOak;
const sessionId = SYNTHETIC_IDS.sessionOakEnhanced;
const visitId = SYNTHETIC_IDS.visitOakEnhanced;
const delegationId = SYNTHETIC_IDS.delegationJordanActive;
const opaqueToken = SYNTHETIC_IDS.qrOpaqueTokenJordan;

async function authFor(actorId) {
  const accessToken = await mintDemoToken(actorId);
  return authFromSession({ actorId, schoolId, accessToken });
}

const pickup = await authFor(SYNTHETIC_IDS.userOakRcc);
const verifier = await authFor(SYNTHETIC_IDS.userOakVerifier);

const snap = await getSessionSnapshot(pickup, sessionId, { etag: null });
assert.ok(snap?.generatedAt, 'snapshot.generatedAt');
assert.equal(typeof snap.recommendedStaleAfterMs, 'number');
assert.ok(snap.etag);
console.log('SNAPSHOT_OK', {
  generatedAt: snap.generatedAt,
  serverTime: snap.serverTime,
  recommendedStaleAfterMs: snap.recommendedStaleAfterMs,
  etag: snap.etag,
});

const v1 = await validateQrPresentation(
  pickup,
  { opaqueToken, visitId },
  newIdempotencyKey('ev-val-1'),
);
assert.equal(v1.valid, true, JSON.stringify(v1));
assert.equal(v1.consumed, false);
const v2 = await validateQrPresentation(
  verifier,
  { opaqueToken, visitId },
  newIdempotencyKey('ev-val-2'),
);
assert.equal(v2.valid, true);
assert.equal(v2.consumed, false);
console.log('VALIDATE_OK', { twice: true, consumedStillFalse: v2.consumed === false });

const reserved = await reserveRelease(
  pickup,
  delegationId,
  {
    studentId: SYNTHETIC_IDS.studentJordan,
    sessionId,
    authorizationRevision: v1.authorizationRevision ?? 1,
    edgeEpoch: 1,
    visitId,
  },
  newIdempotencyKey('ev-res'),
);
assert.ok(reserved.reservationId);
assert.equal(reserved.releaseCommitId ?? null, null);

const committed = await commitConsumption(
  pickup,
  delegationId,
  { reservationId: reserved.reservationId },
  newIdempotencyKey('ev-commit'),
);
assert.ok(committed.releaseCommitId);
console.log('CONSUME_OK', {
  releaseCommitId: committed.releaseCommitId,
  delegationState: committed.delegationState,
});

const listed = await listDismissals(pickup, sessionId);
let jordan = listed.dismissals.find(
  (d) =>
    d.studentId === SYNTHETIC_IDS.studentJordan &&
    (d.state === 'ready_for_pickup' || d.state === 'release_authorized'),
);
assert.ok(jordan, 'expected Jordan ready_for_pickup/release_authorized dismissal');

if (jordan.state === 'ready_for_pickup') {
  jordan = await authorizeHandoff(
    pickup,
    jordan.dismissalId,
    { expectedVersion: jordan.version, visitId: jordan.visitId ?? visitId },
    newIdempotencyKey('ev-hand'),
  );
}
assert.equal(jordan.state, 'release_authorized');
console.log('RELEASE_AUTHORIZED', {
  state: jordan.state,
  domain: domainOutcomeLabel(jordan.state),
  broad: broadStatusLabel(mapDismissalToBroad(jordan.state)),
  dismissalReleaseCommitId: jordan.releaseCommitId,
  consumeReleaseCommitId: committed.releaseCommitId,
  distinct: jordan.releaseCommitId !== committed.releaseCommitId,
});

const physical = await confirmPhysicalHandoff(
  pickup,
  jordan.dismissalId,
  { expectedVersion: jordan.version, releaseCommitId: jordan.releaseCommitId },
  newIdempotencyKey('ev-phys'),
);
assert.equal(physical.state, 'handed_over');
const summary = formatSharedDemoOutcome({
  state: physical.state,
  consumeCommitId: committed.releaseCommitId,
  dismissalReleaseCommitId: physical.releaseCommitId,
});
console.log('HANDED_OVER', {
  state: physical.state,
  domain: domainOutcomeLabel(physical.state),
  broad: broadStatusLabel(mapDismissalToBroad(physical.state)),
  summary,
});
console.log('SHARED_OUTCOME_MATCH_POINT', summary);

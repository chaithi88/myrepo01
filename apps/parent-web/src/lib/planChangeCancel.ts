/**
 * Guardian cancel eligibility and request body for TASK-P2-029b.
 * The client never writes pickup-plan fields. The server owns plan state.
 */

export function guardianCanCancelPlanChange(
  request: { disposition: string; requestedByUserId: string; version: number },
  actorId: string,
): boolean {
  const actor = actorId.trim();
  return (
    actor !== '' &&
    request.requestedByUserId === actor &&
    request.disposition === 'pending_school_review' &&
    Number.isInteger(request.version) &&
    request.version >= 1
  );
}

/** Body for POST .../cancel. No plan method, version, or disposition fields. */
export function cancelPlanChangeBody(input: {
  expectedVersion: number;
  reason?: string;
}): { expectedVersion: number; reason?: string } {
  const body: { expectedVersion: number; reason?: string } = {
    expectedVersion: input.expectedVersion,
  };
  const reason = input.reason?.trim();
  if (reason) body.reason = reason;
  return body;
}

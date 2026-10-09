/**
 * POST /v1/dismissals/{dismissalId}/hold body (P2-042). responsibleStaffId is optional and
 * omitted unless a uuid is supplied. No narrative field. The server checks the person is
 * active staff at this school (422 RESPONSIBLE_STAFF_INVALID); the client does not widen roles.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface DismissalHoldBody {
  expectedVersion: number;
  reason?: string;
  responsibleStaffId?: string;
}

export function buildDismissalHoldBody(input: {
  expectedVersion: number;
  reason?: string;
  responsibleStaffId?: string | null;
}): { ok: true; body: DismissalHoldBody } | { ok: false; code: 'RESPONSIBLE_STAFF_INVALID'; message: string } {
  const body: DismissalHoldBody = { expectedVersion: input.expectedVersion };
  if (input.reason !== undefined) body.reason = input.reason;
  const staff = input.responsibleStaffId?.trim() ?? '';
  if (staff) {
    if (!UUID_RE.test(staff)) {
      return {
        ok: false,
        code: 'RESPONSIBLE_STAFF_INVALID',
        message: 'RESPONSIBLE_STAFF_INVALID: responsible staff must be a staff user id. No request will be sent.',
      };
    }
    body.responsibleStaffId = staff;
  }
  return { ok: true, body };
}

/**
 * TASK-P2-127t: Enhanced driver verification request + step runner (EnhancedVerifierPanel).
 *
 * Contract (packages/contracts/openapi/openapi.yaml, recordDriverVerification +
 * DriverVerificationRequest.driverPersonId, P2-120c / as built Backend P2-123b `0c01df3d`):
 * `driverPersonId` must be the server-recorded pickup person on this visit — the
 * **guardian user id** for a guardian party, or the **actual delegation id** for a delegate
 * party (services/cloud-api pickupPersonBinding.pickupPersonId). Anything else is
 * 422 DRIVER_PERSON_MISMATCH; a matched but ineligible party is 403 AUTHORIZATION_INVALID.
 *
 * The verifier panel's driver step follows a QR validate, i.e. the DELEGATE party: the
 * recorded person is the validated grant, ValidateQrResult.delegationId (the QR-validated
 * delegate is what the server records as visit_party.delegation_id). There is no placeholder
 * or fallback id: when the id is missing the step fails closed and nothing is posted.
 */
import { ApiClientError, type QrValidateResponse } from './api';
import { formatEnhancedDenial } from './enhanced-verification';

export const DRIVER_APPROVED_METHOD = 'staff_visual_id_check';
export const DRIVER_EVIDENCE_REFERENCE = 'synth-enhanced-verifier-panel';

/** Shown (and nothing is posted) when no recorded delegate id is available. */
export const DRIVER_PERSON_MISSING_COPY =
  'Driver verification unavailable — no recorded delegate on this pass (validate a valid QR first). Not verified, nothing recorded.';

export interface DriverVerificationBody {
  driverPersonId: string;
  approvedMethod: string;
  authorizationRevision?: number;
  evidenceReference?: string | null;
}

export type DriverVerificationRequestResult =
  | { ok: true; body: DriverVerificationBody }
  | { ok: false; message: string };

const INT32_MAX = 2147483647;

/**
 * P2-127t / Security P2-120f: the authorization revision the server gave us, or undefined.
 * Never defaulted (no `?? 1`), never null: only a contract-valid integer 1..2147483647.
 */
export function knownAuthorizationRevision(
  validateResult: Pick<QrValidateResponse, 'authorizationRevision'> | null | undefined,
): number | undefined {
  const rev = validateResult?.authorizationRevision;
  return typeof rev === 'number' && Number.isInteger(rev) && rev >= 1 && rev <= INT32_MAX
    ? rev
    : undefined;
}

/** Reserve requires authorizationRevision (ReserveReleaseRequest); unknown → fail closed. */
export const RESERVE_REVISION_UNKNOWN_COPY =
  'Cannot reserve — the pass did not report an authorization revision. Validate the QR again. Nothing recorded.';

/**
 * Build the recordDriverVerification body from a QR validate result. Fail closed: only a
 * valid result with a non-empty delegationId yields a request. authorizationRevision is
 * optional in the contract (server defaults to the grant's); it is sent only when the
 * validate result carried a contract-valid integer, never invented.
 */
export function buildDriverVerificationRequest(
  validateResult: QrValidateResponse | null | undefined,
): DriverVerificationRequestResult {
  const delegationId =
    validateResult?.valid === true && typeof validateResult.delegationId === 'string'
      ? validateResult.delegationId.trim()
      : '';
  if (!delegationId) return { ok: false, message: DRIVER_PERSON_MISSING_COPY };
  const body: DriverVerificationBody = {
    driverPersonId: delegationId,
    approvedMethod: DRIVER_APPROVED_METHOD,
    evidenceReference: DRIVER_EVIDENCE_REFERENCE,
  };
  const rev = knownAuthorizationRevision(validateResult);
  if (rev !== undefined) body.authorizationRevision = rev;
  return { ok: true, body };
}

export type DriverVerificationOutcome = 'verified' | 'refused' | 'failed' | 'missing';

export interface DriverVerificationUi {
  setBusy: (busy: string | null) => void;
  setError: (error: string | null) => void;
  setDriverVerified: (verified: boolean) => void;
}

/**
 * Run the driver step. Always settles: busy is cleared on every path (success, 4xx such as
 * 422 DRIVER_PERSON_MISMATCH / 403 AUTHORIZATION_INVALID, network error, missing id), and
 * "Driver verified" is set only after a server 201.
 */
export async function runDriverVerificationStep(
  validateResult: QrValidateResponse | null | undefined,
  post: (body: DriverVerificationBody) => Promise<unknown>,
  ui: DriverVerificationUi,
): Promise<DriverVerificationOutcome> {
  const req = buildDriverVerificationRequest(validateResult);
  if (!req.ok) {
    ui.setDriverVerified(false);
    ui.setError(req.message);
    return 'missing';
  }
  ui.setBusy('driver');
  ui.setError(null);
  try {
    await post(req.body);
    ui.setDriverVerified(true);
    return 'verified';
  } catch (e) {
    ui.setDriverVerified(false);
    if (e instanceof ApiClientError) {
      ui.setError(formatEnhancedDenial(e.code, e.message));
      return 'refused';
    }
    ui.setError('Driver verification failed — not verified, nothing recorded. Unknown outcome; retry.');
    return 'failed';
  } finally {
    ui.setBusy(null);
  }
}

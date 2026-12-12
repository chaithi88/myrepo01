/**
 * P2-131r (contract P2-131a3 / P2-131a4 / P2-131a4b at main d3c97391): closed blocker codes and the
 * optional RECONCILIATION_INCOMPLETE details, read from the structured `details` only (the message is
 * never parsed). A body that does not match the closed schema is ignored (generic copy shows instead),
 * so an unknown code is never guessed at.
 */

/** VisitCancelBlockerCode, enum order (P2-131a3 / a4 / a5: batch_held is batch-level, no studentId). */
export const VISIT_CANCEL_BLOCKER_CODES = [
  'student_held',
  'batch_held',
  'physical_handoff_recorded',
  'release_committed',
  'release_reservation_live',
  'staging_in_progress',
  'student_not_non_car',
  'student_not_expected',
  'not_disassociated',
] as const;
export type VisitCancelBlockerCode = (typeof VISIT_CANCEL_BLOCKER_CODES)[number];

/** DismissalRevertBlockerCode, enum order (P2-131a4b, Q-A13 / Q-A15; P2-131a6 adds visit_party_on_cancelled_visit). */
export const REVERT_BLOCKER_CODES = [
  'student_held',
  'physical_handoff_recorded',
  'release_committed',
  'release_reservation_exists',
  'qr_presentation_validated',
  'visit_party_on_cancelled_visit',
  'already_released_on_date',
  'visit_binding_live',
] as const;
export type RevertBlockerCode = (typeof REVERT_BLOCKER_CODES)[number];

/** Plain words per blocker code. None says a release happened by this action, or offers an override. */
export const BLOCKER_WORDS: Record<string, string> = {
  student_held: 'a student is held (the hold stays; retain is the only way out of held)',
  batch_held: 'the visit is in a held batch (a held batch has no terminal path; the hold must be resolved first)',
  physical_handoff_recorded: 'a physical handoff is already recorded for a student',
  release_committed: 'a release commit exists for a student',
  release_reservation_live: 'a student has a live release reservation',
  release_reservation_exists: 'a release reservation exists for the student on this school date (any status)',
  staging_in_progress: 'a student is in staging (staging requested, acknowledged, or ready for pickup)',
  student_not_non_car: 'a student on the visit is not absent, bus or walker (still a car student)',
  student_not_expected: 'a student on the visit is no longer expected (false detection needs every student still expected; no partial unbind)',
  not_disassociated: 'the visit has no recorded disassociation (false detection needs one)',
  qr_presentation_validated: 'a QR presentation was validated for the student on this school date',
  visit_party_on_cancelled_visit:
    'a visit party record (for example a guardian-arrival confirmation) remains on a cancelled visit for this student on this school date',
  already_released_on_date: 'the student already has a release on this school date',
  visit_binding_live: 'the student is still bound to a live visit (cancel that visit first, or it must have exited)',
};

export type Blocker = { code: string; studentId?: string };

/** details.blockers for 409 INVALID_STATE on cancel / revert; null unless every entry is a closed code. */
export function blockersFromError(
  code: string,
  details: unknown,
  allowed: readonly string[],
): Blocker[] | null {
  if (code !== 'INVALID_STATE' || !details || typeof details !== 'object') return null;
  const d = details as Record<string, unknown>;
  if (Object.keys(d).some((k) => k !== 'blockers')) return null;
  const list = d.blockers;
  if (!Array.isArray(list) || list.length === 0) return null;
  const out: Blocker[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') return null;
    const b = item as Record<string, unknown>;
    if (Object.keys(b).some((k) => k !== 'code' && k !== 'studentId')) return null;
    if (typeof b.code !== 'string' || !allowed.includes(b.code)) return null;
    if (b.studentId !== undefined && typeof b.studentId !== 'string') return null;
    out.push(b.studentId === undefined ? { code: b.code } : { code: b.code, studentId: b.studentId });
  }
  return out;
}

export function blockerWords(blockers: readonly Blocker[], label: (studentId: string) => string): string {
  return blockers
    .map((b) => `${b.code}: ${BLOCKER_WORDS[b.code] ?? b.code}${b.studentId ? ` (${label(b.studentId)})` : ''}`)
    .join('; ');
}

// ---- RECONCILIATION_INCOMPLETE details (ReconciliationIncompleteError, optional) ----

export const RECON_VISIT_BLOCKING_CODES = ['hold_resolution_required', 'exit_required', 'cancel_or_complete_required'] as const;
export const RECON_BATCH_BLOCKING_CODES = ['begin_clearing_required', 'close_required', 'discard_or_complete_required', 'hold_resolution_required'] as const;
const RECON_VISIT_STATES = ['detected', 'needs_resolution', 'queued', 'assigned_to_batch', 'loading', 'pickup_resolved'];
const RECON_BATCH_STATES = ['forming', 'locked', 'staging', 'loading', 'release_ready', 'exit_authorized', 'clearing', 'held'];

export const RECON_BLOCKING_WORDS: Record<string, string> = {
  hold_resolution_required: 'in a held batch; the hold must be resolved (cancel, exit and discard are refused; no force-close)',
  exit_required: 'pickup resolved; exit the visit',
  cancel_or_complete_required: 'not resolved; complete the pickup flow, or cancel the visit when it is cancellable',
  begin_clearing_required: 'exit authorized; begin clearing',
  close_required: 'clearing; close the batch after its visits exit',
  discard_or_complete_required: 'not exit authorized; complete it, or discard it once every visit in it is cancelled',
};

export type ReconRemainingVisit = { visitId: string; state: string; version: number; batchId: string | null; blockingCode: string };
export type ReconRemainingBatch = { batchId: string; state: string; version: number; blockingCode: string };
export type ReconDetails = { remainingCount: number; remainingVisits: ReconRemainingVisit[]; remainingBatches: ReconRemainingBatch[] };

const isVersion = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const onlyKeys = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

/** Structured details on 409 RECONCILIATION_INCOMPLETE; null when absent (legacy body) or off-schema. */
export function reconDetailsFromError(code: string, details: unknown): ReconDetails | null {
  if (code !== 'RECONCILIATION_INCOMPLETE' || !details || typeof details !== 'object') return null;
  const d = details as Record<string, unknown>;
  if (!onlyKeys(d, ['remainingCount', 'remainingVisits', 'remainingBatches'])) return null;
  if (!isVersion(d.remainingCount) || !Array.isArray(d.remainingVisits) || !Array.isArray(d.remainingBatches)) return null;
  const visits: ReconRemainingVisit[] = [];
  for (const raw of d.remainingVisits) {
    if (!raw || typeof raw !== 'object') return null;
    const v = raw as Record<string, unknown>;
    if (!onlyKeys(v, ['visitId', 'state', 'version', 'batchId', 'blockingCode'])) return null;
    if (typeof v.visitId !== 'string' || typeof v.state !== 'string' || !RECON_VISIT_STATES.includes(v.state)) return null;
    if (!isVersion(v.version) || !(v.batchId === null || typeof v.batchId === 'string')) return null;
    if (typeof v.blockingCode !== 'string' || !(RECON_VISIT_BLOCKING_CODES as readonly string[]).includes(v.blockingCode)) return null;
    visits.push({ visitId: v.visitId, state: v.state, version: v.version, batchId: v.batchId as string | null, blockingCode: v.blockingCode });
  }
  const batches: ReconRemainingBatch[] = [];
  for (const raw of d.remainingBatches) {
    if (!raw || typeof raw !== 'object') return null;
    const b = raw as Record<string, unknown>;
    if (!onlyKeys(b, ['batchId', 'state', 'version', 'blockingCode'])) return null;
    if (typeof b.batchId !== 'string' || typeof b.state !== 'string' || !RECON_BATCH_STATES.includes(b.state)) return null;
    if (!isVersion(b.version)) return null;
    if (typeof b.blockingCode !== 'string' || !(RECON_BATCH_BLOCKING_CODES as readonly string[]).includes(b.blockingCode)) return null;
    batches.push({ batchId: b.batchId, state: b.state, version: b.version, blockingCode: b.blockingCode });
  }
  if (d.remainingCount !== visits.length + batches.length) return null;
  return { remainingCount: d.remainingCount, remainingVisits: visits, remainingBatches: batches };
}

export function reconDetailsWords(d: ReconDetails): string {
  const parts = [
    ...d.remainingVisits.map((v) => `visit ${v.visitId.slice(0, 8)} (${v.state}): ${v.blockingCode} — ${RECON_BLOCKING_WORDS[v.blockingCode]}`),
    ...d.remainingBatches.map((b) => `batch ${b.batchId.slice(0, 8)} (${b.state}): ${b.blockingCode} — ${RECON_BLOCKING_WORDS[b.blockingCode]}`),
  ];
  return `${d.remainingCount} item(s) still open: ${parts.join('; ')}.`;
}

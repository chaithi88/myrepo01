import { useState } from 'react';
import type { BatchDto, DismissalDto, VisitDto } from '../api/types.js';
import {
  BATCH_CLOSE_EFFECT_NOTE,
  RECON_SNAPSHOT_NOTE,
  VISIT_EXIT_EFFECT_NOTE,
  batchNextStep,
  canClearBatches,
  canExitVisits,
  planBatchBeginClearing,
  planBatchClose,
  planVisitExit,
  orderedCloseBlockers,
  summarizeReconciliation,
} from '../lib/reconciliation.js';
import {
  DISPOSITION_NOT_RELEASE_NOTE,
  canRecordDispositionInRcc,
  canRevertDispositionInRcc,
} from '../lib/dispositions.js';
import {
  DISPOSITION_REASON_CODES,
  DISPOSITION_REASON_WORDS,
  RECORD_EFFECT_NOTE,
  REVERT_EFFECT_NOTE,
  REVERT_REASON_CODES,
  REVERT_REASON_WORDS,
  isRecordSource,
  isRevertSource,
  planRecordDisposition,
  planRevertDisposition,
  type RecordKind,
} from '../lib/dispositionActions.js';
import {
  BATCH_DISCARD_EFFECT_NOTE,
  VISIT_CANCEL_EFFECT_NOTE,
  VISIT_CANCEL_REASON_CODES,
  VISIT_CANCEL_REASON_WORDS,
  canCancelVisits,
  canDiscardBatches,
  planBatchDiscard,
  planVisitCancel,
  suggestCancelReason,
} from '../lib/visitCancel.js';
import { blockerWords, reconDetailsWords, RECON_BLOCKING_WORDS, type ReconDetails } from '../lib/reconBlockers.js';
import type {
  BatchDiscardBody,
  DismissalRevertBody,
  DismissOtherMethodBody,
  MarkAbsentBody,
  VisitCancelBody,
} from '../api/types.js';
import { rosterRowWords, studentLabel } from './RosterDispositions.js';

export interface ReconSnapshot {
  visits: readonly VisitDto[];
  batches: readonly BatchDto[];
  dismissals: readonly DismissalDto[];
}

export type VisitExitRequest = { visitId: string; body: { expectedVersion: number; physicalExitConfirmed: true } };
export type BatchBeginClearingRequest = { batchId: string; body: { expectedVersion: number } };
export type BatchCloseRequest = { batchId: string; body: { expectedVersion: number; physicalExitConfirmed: true } };
/** P2-131a4 record from RCC (school_admin). */
export type RecordDispositionRequest =
  | { dismissalId: string; route: 'mark-absent'; body: MarkAbsentBody }
  | { dismissalId: string; route: 'dismiss-other-method'; body: DismissOtherMethodBody };
/** P2-131a4b revert (school_admin). */
export type RevertDispositionRequest = { dismissalId: string; body: DismissalRevertBody };
/** P2-131a3 visit cancel / batch discard (rcc_operator). */
export type VisitCancelRequest = { visitId: string; body: VisitCancelBody };
export type BatchDiscardRequest = { batchId: string; body: BatchDiscardBody };

/**
 * P2-131r: reconciliation before session close, inside the EXISTING SessionClosePanel (no second
 * close UI). Everyone who sees the panel sees the read-only summary; the visit-exit and batch
 * begin-clearing / close controls render for rcc_operator only (P2-131a: rcc_operator only).
 * Session close itself stays the panel's school_admin-only button.
 */
export function ReconciliationSection(props: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  snapshot: ReconSnapshot;
  disabled?: boolean;
  offline?: boolean;
  result?: string | null;
  onExitVisit?: (request: VisitExitRequest) => void;
  onBeginClearing?: (request: BatchBeginClearingRequest) => void;
  onCloseBatch?: (request: BatchCloseRequest) => void;
  onRecordDisposition?: (request: RecordDispositionRequest) => void;
  onRevertDisposition?: (request: RevertDispositionRequest) => void;
  onCancelVisit?: (request: VisitCancelRequest) => void;
  onDiscardBatch?: (request: BatchDiscardRequest) => void;
  /** Structured RECONCILIATION_INCOMPLETE details from the last refused close (session or batch). */
  reconDetails?: ReconDetails | null;
  /** Unresolved exception cases (each needs an owner and one acknowledgement at close; checked last). */
  unresolvedCaseCount?: number;
}) {
  const { visits, batches, dismissals } = props.snapshot;
  const summary = summarizeReconciliation({ visits, batches, dismissals });
  const [exitConfirmed, setExitConfirmed] = useState<Record<string, boolean>>({});
  const [closeConfirmed, setCloseConfirmed] = useState<Record<string, boolean>>({});
  const showVisitControls = canExitVisits(props.roles);
  const showBatchControls = canClearBatches(props.roles);
  const showRecord = canRecordDispositionInRcc(props.roles);
  const showRevert = canRevertDispositionInRcc(props.roles);
  const showCancel = canCancelVisits(props.roles);
  const showDiscard = canDiscardBatches(props.roles);
  const [recordReason, setRecordReason] = useState<Record<string, string>>({});
  const [revertReason, setRevertReason] = useState<Record<string, string>>({});
  const [cancelReason, setCancelReason] = useState<Record<string, string>>({});
  const d = summary.dispositions;
  const closeOrder = orderedCloseBlockers(summary, props.unresolvedCaseCount ?? 0);

  function recordControls(row: DismissalDto) {
    const reason = recordReason[row.dismissalId] ?? '';
    const plan = (kind: RecordKind) =>
      planRecordDisposition({ roles: props.roles, sessionStatus: props.sessionStatus, row, kind, reasonCode: reason || null, offline: props.offline });
    const kinds: RecordKind[] = ['absent', 'bus', 'walker'];
    return (
      <span data-testid={`record-controls-${row.dismissalId}`}>
        {' '}
        <select
          aria-label="Reason"
          data-testid={`record-reason-${row.dismissalId}`}
          value={reason}
          onChange={(e) => setRecordReason((p) => ({ ...p, [row.dismissalId]: e.target.value }))}
        >
          <option value="">Pick a reason</option>
          {DISPOSITION_REASON_CODES.map((c) => (
            <option key={c} value={c}>
              {DISPOSITION_REASON_WORDS[c]}
            </option>
          ))}
        </select>
        {kinds.map((kind) => {
          const p = plan(kind);
          return (
            <button
              key={kind}
              type="button"
              data-testid={`record-${kind}-${row.dismissalId}`}
              disabled={!p.send || props.disabled}
              title={p.message}
              onClick={() => {
                if (p.send && !props.disabled) {
                  props.onRecordDisposition?.(
                    p.route === 'mark-absent'
                      ? { dismissalId: row.dismissalId, route: p.route, body: p.body }
                      : { dismissalId: row.dismissalId, route: p.route, body: p.body },
                  );
                }
              }}
            >
              {kind === 'absent' ? 'Record absent' : kind === 'bus' ? 'Record bus' : 'Record walker'}
            </button>
          );
        })}
        {(() => {
          const p = plan('absent');
          return !p.send && p.code !== 'VALIDATION' ? (
            <span className="prereq" data-testid={`record-block-${row.dismissalId}`}>
              {' '}
              {p.message}
            </span>
          ) : null;
        })()}
      </span>
    );
  }

  function revertControls(row: DismissalDto) {
    const reason = revertReason[row.dismissalId] ?? '';
    const p = planRevertDisposition({ roles: props.roles, sessionStatus: props.sessionStatus, row, visits, reasonCode: reason || null, offline: props.offline });
    // Show the control only when the contract preconditions visible to the RCC hold.
    const pre = planRevertDisposition({ roles: props.roles, sessionStatus: props.sessionStatus, row, visits, reasonCode: 'recorded_in_error', offline: props.offline });
    if (!pre.send) {
      return (
        <span className="prereq" data-testid={`revert-block-${row.dismissalId}`}>
          {' '}
          Revert not available — {pre.message}
        </span>
      );
    }
    return (
      <span data-testid={`revert-controls-${row.dismissalId}`}>
        {' '}
        <select
          aria-label="Revert reason"
          data-testid={`revert-reason-${row.dismissalId}`}
          value={reason}
          onChange={(e) => setRevertReason((q) => ({ ...q, [row.dismissalId]: e.target.value }))}
        >
          <option value="">Pick a revert reason</option>
          {REVERT_REASON_CODES.map((c) => (
            <option key={c} value={c}>
              {REVERT_REASON_WORDS[c]}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid={`revert-${row.dismissalId}`}
          disabled={!p.send || props.disabled}
          title={p.message}
          onClick={() => {
            if (p.send && !props.disabled) props.onRevertDisposition?.({ dismissalId: row.dismissalId, body: p.body });
          }}
        >
          Revert to expected
        </button>
      </span>
    );
  }

  function cancelControls(v: VisitDto) {
    const reason = cancelReason[v.visitId] ?? suggestCancelReason(v, dismissals, batches) ?? '';
    const p = planVisitCancel({ roles: props.roles, sessionStatus: props.sessionStatus, visit: v, batches, dismissals, reasonCode: reason || null, offline: props.offline });
    return (
      <span data-testid={`visit-cancel-controls-${v.visitId}`}>
        {' '}
        <select
          aria-label="Cancel reason"
          data-testid={`visit-cancel-reason-${v.visitId}`}
          value={reason}
          onChange={(e) => setCancelReason((q) => ({ ...q, [v.visitId]: e.target.value }))}
        >
          <option value="">Pick a cancel reason</option>
          {VISIT_CANCEL_REASON_CODES.map((c) => (
            <option key={c} value={c}>
              {VISIT_CANCEL_REASON_WORDS[c]}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid={`visit-cancel-${v.visitId}`}
          disabled={!p.send || props.disabled}
          title={p.message}
          onClick={() => {
            if (p.send && !props.disabled) props.onCancelVisit?.({ visitId: v.visitId, body: p.body });
          }}
        >
          Cancel visit
        </button>
        {!p.send ? (
          <span className="prereq" data-testid={`visit-cancel-block-${v.visitId}`}>
            {' '}
            {p.message}
            {p.blockers ? ` Blocked by: ${blockerWords(p.blockers, studentLabel)}.` : ''}
          </span>
        ) : null}
      </span>
    );
  }

  function discardControls(b: BatchDto) {
    const p = planBatchDiscard({ roles: props.roles, sessionStatus: props.sessionStatus, batch: b, visits, offline: props.offline });
    return (
      <span data-testid={`batch-discard-controls-${b.batchId}`}>
        {' '}
        <button
          type="button"
          data-testid={`batch-discard-${b.batchId}`}
          disabled={!p.send || props.disabled}
          title={p.message}
          onClick={() => {
            if (p.send && !props.disabled) props.onDiscardBatch?.({ batchId: b.batchId, body: p.body });
          }}
        >
          Discard batch
        </button>
        {!p.send ? (
          <span className="prereq" data-testid={`batch-discard-block-${b.batchId}`}>
            {' '}
            {p.message}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <div data-testid="reconciliation" aria-label="Reconciliation before close">
      <h4>Reconciliation before close</h4>
      <p className="hint" data-testid="recon-snapshot-note">
        {RECON_SNAPSHOT_NOTE}
      </p>
      <p data-testid="recon-counts">
        {summary.dismissalCount} student row(s): {summary.vehiclePickupReleases} vehicle pickup release(s) (handed
        over); dispositions — absent {d.absent}, bus {d.bus}, walker {d.walker}, retained {d.retained}
        {d.otherUnspecified ? `, dismissed another way (no method) ${d.otherUnspecified}` : ''}; held {summary.held}.
      </p>
      <p className="hint" data-testid="recon-disposition-note">
        {DISPOSITION_NOT_RELEASE_NOTE}
      </p>
      {showRecord ? (
        <p className="hint" data-testid="recon-record-note">
          {RECORD_EFFECT_NOTE}
        </p>
      ) : null}
      {showRevert ? (
        <p className="hint" data-testid="recon-revert-note">
          {REVERT_EFFECT_NOTE}
        </p>
      ) : null}
      <p data-testid="recon-status" role="status">
        {summary.looksReconciled
          ? 'Nothing in the loaded snapshot blocks session close. The school admin closes the session; the server decides.'
          : 'Session close would be refused until the items below are done.'}
      </p>

      <h5>What stops close, in the server's order</h5>
      <ol data-testid="recon-close-order">
        {closeOrder.map((b) => (
          <li key={b.code} data-close-step={b.code} data-close-blocking={b.blocking ? 'yes' : 'no'}>
            {b.code}: {b.words}
          </li>
        ))}
      </ol>

      <h5>Students</h5>
      <ul data-testid="recon-students">
        {dismissals.map((row) => (
          <li
            key={row.dismissalId}
            data-testid={`recon-student-${row.dismissalId}`}
            data-dismissal-state={row.state}
            data-needs-disposition={summary.needingDisposition.includes(row) ? 'yes' : 'no'}
          >
            {studentLabel(row.studentId)}: {rosterRowWords(row)}
            {showRecord && isRecordSource(row) ? recordControls(row) : null}
            {showRevert && isRevertSource(row) ? revertControls(row) : null}
          </li>
        ))}
      </ul>
      {summary.needingDisposition.length ? (
        <p className="prereq" data-testid="recon-needs-disposition">
          DISPOSITION_INCOMPLETE: {summary.needingDisposition.length} student(s) still need a final disposition (handed
          over, absent, bus, walker, retained, or held with named staff). Classroom staff record absent, bus or walker from
          Teacher; in the RCC only a school admin can record them (with a reason).
        </p>
      ) : null}
      {summary.heldWithoutStaff.length ? (
        <p className="prereq" data-testid="recon-held-staff">
          HELD_STAFF_REQUIRED: {summary.heldWithoutStaff.length} held student(s) have no named responsible staff.
        </p>
      ) : null}

      <h5>Visits not exited or cancelled ({summary.openVisits.length})</h5>
      <p className="hint">{VISIT_EXIT_EFFECT_NOTE}</p>
      {showCancel ? <p className="hint">{VISIT_CANCEL_EFFECT_NOTE}</p> : null}
      <ul data-testid="recon-visits">
        {summary.openVisits.map((v) => {
          const plan = planVisitExit({
            roles: props.roles,
            sessionStatus: props.sessionStatus,
            visit: v,
            batches,
            dismissals,
            physicalExitConfirmed: exitConfirmed[v.visitId] === true,
            offline: props.offline,
          });
          return (
            <li key={v.visitId} data-testid={`recon-visit-${v.visitId}`} data-visit-state={v.state}>
              Visit {v.visitId.slice(0, 8)} · {v.state} · v{v.version}
              {showVisitControls ? (
                <span data-testid={`visit-exit-controls-${v.visitId}`}>
                  {' '}
                  <label>
                    <input
                      type="checkbox"
                      data-testid={`visit-exit-confirm-${v.visitId}`}
                      checked={exitConfirmed[v.visitId] === true}
                      disabled={v.state !== 'pickup_resolved'}
                      onChange={(e) => setExitConfirmed((p) => ({ ...p, [v.visitId]: e.target.checked }))}
                    />{' '}
                    I confirm this vehicle physically left
                  </label>{' '}
                  <button
                    type="button"
                    data-testid={`visit-exit-${v.visitId}`}
                    disabled={!plan.send || props.disabled}
                    title={plan.message}
                    onClick={() => {
                      if (plan.send && !props.disabled) props.onExitVisit?.({ visitId: v.visitId, body: plan.body });
                    }}
                  >
                    Exit visit
                  </button>
                  {!plan.send ? (
                    <span className="prereq" data-testid={`visit-exit-block-${v.visitId}`}>
                      {' '}
                      {plan.message}
                    </span>
                  ) : null}
                </span>
              ) : null}
              {showCancel && v.state !== 'pickup_resolved' ? cancelControls(v) : null}
            </li>
          );
        })}
      </ul>

      <h5>Batches not closed ({summary.openBatches.length})</h5>
      <p className="hint">{BATCH_CLOSE_EFFECT_NOTE}</p>
      {showDiscard ? <p className="hint">{BATCH_DISCARD_EFFECT_NOTE}</p> : null}
      <ul data-testid="recon-batches">
        {summary.openBatches.map((b) => {
          const clearPlan = planBatchBeginClearing({
            roles: props.roles,
            sessionStatus: props.sessionStatus,
            batch: b,
            visits,
            offline: props.offline,
          });
          const closePlan = planBatchClose({
            roles: props.roles,
            sessionStatus: props.sessionStatus,
            batch: b,
            visits,
            physicalExitConfirmed: closeConfirmed[b.batchId] === true,
            offline: props.offline,
          });
          return (
            <li key={b.batchId} data-testid={`recon-batch-${b.batchId}`} data-batch-state={b.state}>
              Batch {b.batchId.slice(0, 8)} · {b.state} · v{b.version} · {batchNextStep(b)}
              {showBatchControls ? (
                <span data-testid={`batch-recon-controls-${b.batchId}`}>
                  {' '}
                  <button
                    type="button"
                    data-testid={`batch-begin-clearing-${b.batchId}`}
                    disabled={!clearPlan.send || props.disabled}
                    title={clearPlan.message}
                    onClick={() => {
                      if (clearPlan.send && !props.disabled) props.onBeginClearing?.({ batchId: b.batchId, body: clearPlan.body });
                    }}
                  >
                    Begin clearing
                  </button>{' '}
                  <label>
                    <input
                      type="checkbox"
                      data-testid={`batch-close-confirm-${b.batchId}`}
                      checked={closeConfirmed[b.batchId] === true}
                      disabled={b.state !== 'clearing'}
                      onChange={(e) => setCloseConfirmed((p) => ({ ...p, [b.batchId]: e.target.checked }))}
                    />{' '}
                    I confirm this batch physically cleared
                  </label>{' '}
                  <button
                    type="button"
                    data-testid={`batch-close-${b.batchId}`}
                    disabled={!closePlan.send || props.disabled}
                    title={closePlan.message}
                    onClick={() => {
                      if (closePlan.send && !props.disabled) props.onCloseBatch?.({ batchId: b.batchId, body: closePlan.body });
                    }}
                  >
                    Close batch
                  </button>
                  {b.state === 'exit_authorized' && !clearPlan.send ? (
                    <span className="prereq" data-testid={`batch-clearing-block-${b.batchId}`}>
                      {' '}
                      {clearPlan.message}
                    </span>
                  ) : null}
                  {b.state !== 'exit_authorized' && !closePlan.send ? (
                    <span className="prereq" data-testid={`batch-close-block-${b.batchId}`}>
                      {' '}
                      {closePlan.message}
                    </span>
                  ) : null}
                </span>
              ) : null}
              {showDiscard && b.state === 'held' ? (
                <span className="prereq" data-testid={`batch-held-block-${b.batchId}`}>
                  {' '}
                  hold_resolution_required: {RECON_BLOCKING_WORDS.hold_resolution_required}.
                </span>
              ) : null}
              {showDiscard && b.state !== 'exit_authorized' && b.state !== 'clearing' && b.state !== 'held' ? discardControls(b) : null}
            </li>
          );
        })}
      </ul>
      {props.reconDetails ? (
        <div className="prereq" data-testid="recon-incomplete-details">
          <p>RECONCILIATION_INCOMPLETE: {reconDetailsWords(props.reconDetails)}</p>
          <ul>
            {props.reconDetails.remainingVisits.map((rv) => (
              <li key={rv.visitId} data-testid={`recon-incomplete-visit-${rv.visitId}`} data-blocking-code={rv.blockingCode}>
                Visit {rv.visitId.slice(0, 8)} · {rv.state} · v{rv.version}
                {rv.batchId ? ` · batch ${rv.batchId.slice(0, 8)}` : ' · no batch'} — {rv.blockingCode}: {RECON_BLOCKING_WORDS[rv.blockingCode]}
              </li>
            ))}
            {props.reconDetails.remainingBatches.map((rb) => (
              <li key={rb.batchId} data-testid={`recon-incomplete-batch-${rb.batchId}`} data-blocking-code={rb.blockingCode}>
                Batch {rb.batchId.slice(0, 8)} · {rb.state} · v{rb.version} — {rb.blockingCode}: {RECON_BLOCKING_WORDS[rb.blockingCode]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!showVisitControls ? (
        <p className="hint" data-testid="recon-ops-role-note">
          Visit exit, visit cancel, begin clearing, batch close and batch discard are rcc_operator only. They are not
          shown for this role.
        </p>
      ) : null}
      {props.result ? (
        <p data-testid="recon-result" role="status">
          {props.result}
        </p>
      ) : null}
    </div>
  );
}

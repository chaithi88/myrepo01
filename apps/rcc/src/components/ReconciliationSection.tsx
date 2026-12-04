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
  summarizeReconciliation,
} from '../lib/reconciliation.js';
import { DISPOSITION_NOT_RELEASE_NOTE } from '../lib/dispositions.js';
import { rosterRowWords, studentLabel } from './RosterDispositions.js';

export interface ReconSnapshot {
  visits: readonly VisitDto[];
  batches: readonly BatchDto[];
  dismissals: readonly DismissalDto[];
}

export type VisitExitRequest = { visitId: string; body: { expectedVersion: number; physicalExitConfirmed: true } };
export type BatchBeginClearingRequest = { batchId: string; body: { expectedVersion: number } };
export type BatchCloseRequest = { batchId: string; body: { expectedVersion: number; physicalExitConfirmed: true } };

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
}) {
  const { visits, batches, dismissals } = props.snapshot;
  const summary = summarizeReconciliation({ visits, batches, dismissals });
  const [exitConfirmed, setExitConfirmed] = useState<Record<string, boolean>>({});
  const [closeConfirmed, setCloseConfirmed] = useState<Record<string, boolean>>({});
  const showVisitControls = canExitVisits(props.roles);
  const showBatchControls = canClearBatches(props.roles);
  const d = summary.dispositions;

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
      <p data-testid="recon-status" role="status">
        {summary.looksReconciled
          ? 'Nothing in the loaded snapshot blocks session close. The school admin closes the session; the server decides.'
          : 'Session close would be refused until the items below are done.'}
      </p>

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
          </li>
        ))}
      </ul>
      {summary.needingDisposition.length ? (
        <p className="prereq" data-testid="recon-needs-disposition">
          DISPOSITION_INCOMPLETE: {summary.needingDisposition.length} student(s) still need a final disposition (handed
          over, absent, bus, walker, retained, or held with named staff). The RCC does not record absent, bus or walker;
          classroom staff do.
        </p>
      ) : null}
      {summary.heldWithoutStaff.length ? (
        <p className="prereq" data-testid="recon-held-staff">
          HELD_STAFF_REQUIRED: {summary.heldWithoutStaff.length} held student(s) have no named responsible staff.
        </p>
      ) : null}

      <h5>Visits not exited or cancelled ({summary.openVisits.length})</h5>
      <p className="hint">{VISIT_EXIT_EFFECT_NOTE}</p>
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
            </li>
          );
        })}
      </ul>

      <h5>Batches not closed ({summary.openBatches.length})</h5>
      <p className="hint">{BATCH_CLOSE_EFFECT_NOTE}</p>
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
            </li>
          );
        })}
      </ul>
      {!showVisitControls ? (
        <p className="hint" data-testid="recon-ops-role-note">
          Visit exit, begin clearing and batch close are rcc_operator only. They are not shown for this role.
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

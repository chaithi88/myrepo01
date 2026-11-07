import { useState } from 'react';
import type { ActionPhase, BatchDto, DismissalDto, VisitDto } from '../api/types.js';
import {
  batchCanAuthorizeExit,
  batchCanHold,
  batchCanStage,
  dismissalCanHold,
  dismissalCanRetain,
  isHeldDismissal,
} from '../lib/eligibility.js';
import { holdView } from '../lib/holdVisibility.js';
import { planStageBatch } from '../lib/stageBatch.js';
import { dismissalOutcomeView } from '../lib/dismissalOutcome.js';
import {
  isAvailableForCarPickup,
  isNonReleaseDisposition,
} from '../lib/releaseAccounting.js';
import {
  SAFE_DISPOSITION_EXAMPLES,
  buildRetainDismissalBody,
} from '../lib/retainBody.js';
import {
  RETURN_TO_CLASS_AFTER_NOTE,
  RETURN_TO_CLASS_PENDING_NOTE,
  isReturnToClassCandidate,
  planReturnToClass,
} from '../lib/returnToClass.js';
import { ActionChip } from './ActionChip.js';
import { SAME_SCHOOL_STAFF_OPTIONS, STUDENT_LABELS } from '../api/oakridge.js';
import { isAlreadyConsumedBlock } from '../lib/serverCodes.js';
import { handoffBlockText } from '../lib/handoffBlock.js';

function toneClass(tone: ReturnType<typeof dismissalOutcomeView>['tone']): string {
  switch (tone) {
    case 'ok':
      return 'badge badge--ok';
    case 'done':
      return 'badge badge--outcome-done';
    case 'progress':
      return 'badge badge--outcome-progress';
    case 'held':
      return 'badge badge--bad';
    default:
      return 'badge badge--standard';
  }
}

export type RetainDismissalRequest = {
  dismissal: DismissalDto;
  reason: string;
  responsibleStaffId: string;
  safeDisposition: string;
};

export function BatchCard(props: {
  batch: BatchDto;
  visits: VisitDto[];
  dismissals: DismissalDto[];
  actionPhase: ActionPhase;
  highImpactDisabled: boolean;
  onStage: () => void;
  onAuthorizeExit: () => void;
  onHoldBatch: () => void;
  onHoldDismissal: (d: DismissalDto) => void;
  /** P2-124: Retain collects reason + staff + safe disposition (not hardcoded). */
  onRetainDismissal: (request: RetainDismissalRequest) => void;
  /** P2-124 / P2-120a: return-to-class (contracted; Backend P2-123d implements). */
  onReturnToClass?: (request: {
    dismissal: DismissalDto;
    reason: string;
    responsibleStaffId: string;
  }) => void;
  onAdvanceDismissal: (d: DismissalDto, visitId: string) => void;
  onDemoStale: () => void;
  /** dismissalId → server 409 VISIT_DISASSOCIATED handoff refusal text. */
  handoffBlocks?: Record<string, string>;
}) {
  const { batch } = props;
  const stageElig = batchCanStage(batch);
  // P2-096f: never send an empty studentIds; the reason is shown, not hidden.
  const stagePlan = planStageBatch(batch, props.visits);
  const stageNoStudents = stageElig.ok && !stagePlan.send;
  const exitElig = batchCanAuthorizeExit(batch, props.dismissals);
  const holdElig = batchCanHold(batch);
  const relatedDismissals = props.dismissals.filter(
    (d) => d.visitId && batch.visitIds.includes(d.visitId),
  );
  const held = relatedDismissals.filter(isHeldDismissal);
  // P2-124: absent vs retained/dismissed-another-way are dispositions, not releases — separate tags.
  const retained = relatedDismissals.filter(
    (d) => d.state === 'dismissed_other_method' || d.disposition === 'retained',
  );
  const absent = relatedDismissals.filter((d) => d.state === 'absent');

  const [retainFor, setRetainFor] = useState<string | null>(null);
  const [retainReason, setRetainReason] = useState('');
  const [retainStaff, setRetainStaff] = useState('');
  const [retainSafe, setRetainSafe] = useState('');
  const [returnFor, setReturnFor] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnStaff, setReturnStaff] = useState('');

  return (
    <article className="card" data-testid={`batch-${batch.batchId}`}>
      <div className="card__title">
        Batch {batch.batchId.slice(0, 8)}… · {batch.state} · v{batch.version}
      </div>
      <div className="card__row">
        <span>Lane {batch.laneId}</span>
        <span>{batch.visitIds.length} visit(s)</span>
        <span>Locked membership immutable once locked</span>
      </div>
      {held.length || retained.length || absent.length ? (
        <div className="card__row">
          {held.map((d) => (
            <span key={d.dismissalId} className="tag-held" data-testid={`batch-hold-${d.dismissalId}`}>
              Hold: {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · {holdView(d)?.text}
            </span>
          ))}
          {retained.map((d) => (
            <span
              key={`r-${d.dismissalId}`}
              className="tag-retained"
              data-testid={`batch-disposition-retained-${d.dismissalId}`}
            >
              Disposition — dismissed another way (not a release):{' '}
              {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)}
              {d.safeDisposition ? ` ({d.safeDisposition})` : ''}
            </span>
          ))}
          {absent.map((d) => (
            <span
              key={`a-${d.dismissalId}`}
              className="tag-retained"
              data-testid={`batch-disposition-absent-${d.dismissalId}`}
            >
              Disposition — absent (not a vehicle pickup release):{' '}
              {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)}
            </span>
          ))}
        </div>
      ) : (
        <p className="hint">
          No held students or non-release dispositions. Use Hold / Retain below (server-authoritative). Hold
          and Retain never read as collected.
        </p>
      )}

      {stageNoStudents && !stagePlan.send ? (
        <p className="hint" data-testid={`stage-blocked-${batch.batchId}`}>
          {stagePlan.code}: {stagePlan.message}
        </p>
      ) : null}
      <div className="actions">
        <ActionChip
          label="Request staging"
          phase={props.actionPhase === 'pending' ? 'pending' : 'idle'}
          disabled={props.highImpactDisabled || !stageElig.ok || !stagePlan.send}
          title={stageElig.reason ?? (stagePlan.send ? undefined : stagePlan.message)}
          onClick={props.onStage}
        />
        <ActionChip
          label="Hold batch"
          phase={props.actionPhase === 'pending' ? 'pending' : 'idle'}
          disabled={props.highImpactDisabled || !holdElig.ok}
          title={holdElig.reason ?? 'POST /v1/batches/:id/hold'}
          onClick={props.onHoldBatch}
        />
        <ActionChip
          label="Authorize exit (simulated)"
          primary
          phase={props.actionPhase === 'pending' ? 'pending' : 'idle'}
          disabled={props.highImpactDisabled || !exitElig.ok}
          title={exitElig.reason}
          onClick={props.onAuthorizeExit}
        />
        <ActionChip
          label="Demo stale conflict"
          disabled={props.highImpactDisabled}
          onClick={props.onDemoStale}
          title="POST lock with expectedVersion=0"
        />
      </div>
      {!stageElig.ok ? <div className="prereq">Staging: {stageElig.reason}</div> : null}
      {!exitElig.ok ? <div className="prereq">Exit: {exitElig.reason}</div> : null}

      <h3 className="hint">Student outcomes (Parent-aligned)</h3>
      {relatedDismissals.length === 0 ? (
        <p className="hint">No dismissals yet — stage to request classroom staging.</p>
      ) : (
        relatedDismissals.map((d) => {
          const canHold = dismissalCanHold(d);
          const canRetain = dismissalCanRetain(d);
          const outcome = dismissalOutcomeView(d);
          const visit = d.visitId ? props.visits.find((v) => v.visitId === d.visitId) : undefined;
          const handoffBlocked = handoffBlockText(visit, props.handoffBlocks?.[d.dismissalId]);
          const handoffNext = d.state === 'ready_for_pickup';
          const advanceBlocked = Boolean(
            handoffBlocked && (handoffNext || isAlreadyConsumedBlock(props.handoffBlocks?.[d.dismissalId])),
          );
          // P2-124: absent / dismissed_other are not available for car pickup; never offer Advance.
          const carPickupOk = isAvailableForCarPickup(d.state);
          const showAdvance =
            Boolean(d.visitId) &&
            carPickupOk &&
            d.state !== 'handed_over' &&
            d.state !== 'held' &&
            !isNonReleaseDisposition(d.state);
          const returnCandidate = isReturnToClassCandidate(d);
          const returnPlan = planReturnToClass({
            dismissal: d,
            reason: returnFor === d.dismissalId ? returnReason : '',
            responsibleStaffId: returnFor === d.dismissalId ? returnStaff : '',
          });
          // roles omitted here: BatchCard is Live (rcc_operator+pickup_staff); Live hook enforces.
          const retainOpen = retainFor === d.dismissalId;
          const retainPlan = retainOpen
            ? buildRetainDismissalBody({
                expectedVersion: d.version,
                reason: retainReason,
                responsibleStaffId: retainStaff,
                safeDisposition: retainSafe,
              })
            : null;

          return (
            <div
              key={d.dismissalId}
              className="card__row"
              data-testid={`batch-outcome-${d.dismissalId}`}
              data-dismissal-state={d.state}
              data-broad-status={outcome.broad ?? ''}
              data-car-pickup={carPickupOk ? 'available' : 'unavailable'}
              data-counts-as-release={d.state === 'handed_over' ? 'yes' : 'no'}
            >
              <span>
                {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · v{d.version}
              </span>
              <span className={toneClass(outcome.tone)} title={outcome.domainLabel}>
                {outcome.state}
              </span>
              <span className="hint">{outcome.domainLabel}</span>
              <span className="badge badge--ok">{outcome.broadLabel}</span>
              {showAdvance ? (
                <ActionChip
                  label="Advance handoff (sim)"
                  disabled={props.highImpactDisabled || advanceBlocked}
                  onClick={() => props.onAdvanceDismissal(d, d.visitId!)}
                  title={
                    advanceBlocked && handoffBlocked
                      ? handoffBlocked
                      : 'Ack → ready → handoff → physical (same school actor for M1 demo)'
                  }
                />
              ) : null}
              {handoffBlocked ? (
                <span className="prereq" role="status" data-testid={`handoff-blocked-${d.dismissalId}`}>
                  {handoffBlocked}
                </span>
              ) : null}
              <ActionChip
                label="Hold student"
                disabled={props.highImpactDisabled || !canHold.ok}
                title={canHold.reason ?? 'POST /v1/dismissals/:id/hold — Hold is not collected'}
                onClick={() => props.onHoldDismissal(d)}
              />
              <ActionChip
                label="Retain (not collected)"
                disabled={props.highImpactDisabled || !canRetain.ok}
                title={canRetain.reason ?? 'Collect reason, staff, and safe disposition — Retain is not collected'}
                onClick={() => {
                  setRetainFor(d.dismissalId);
                  setRetainReason('');
                  setRetainStaff('');
                  setRetainSafe('');
                  setReturnFor(null);
                }}
              />
              {returnCandidate || d.state === 'handed_over' ? (
                <span data-testid={`return-to-class-${d.dismissalId}`}>
                  <ActionChip
                    label="Return to class"
                    disabled={d.state === 'handed_over' || props.highImpactDisabled}
                    title={
                      d.state === 'handed_over'
                        ? 'Never offered for a handed-over student'
                        : 'POST /v1/dismissals/:id/return-to-class (P2-120a); Backend P2-123d'
                    }
                    onClick={() => {
                      if (d.state === 'handed_over') return;
                      setReturnFor(d.dismissalId);
                      setReturnReason('');
                      setReturnStaff('');
                      setRetainFor(null);
                    }}
                  />
                </span>
              ) : null}
              {returnCandidate ? (
                <span className="hint" data-testid={`return-to-class-gap-${d.dismissalId}`}>
                  {RETURN_TO_CLASS_PENDING_NOTE} {RETURN_TO_CLASS_AFTER_NOTE}
                </span>
              ) : null}
              {retainOpen ? (
                <div data-testid={`retain-form-${d.dismissalId}`} className="card__row">
                  <label>
                    Retain reason{' '}
                    <input
                      data-testid={`retain-reason-${d.dismissalId}`}
                      value={retainReason}
                      onChange={(e) => setRetainReason(e.target.value)}
                    />
                  </label>
                  <label>
                    Responsible staff{' '}
                    <select
                      data-testid={`retain-staff-${d.dismissalId}`}
                      value={retainStaff}
                      onChange={(e) => setRetainStaff(e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {SAME_SCHOOL_STAFF_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Safe disposition{' '}
                    <input
                      list={`safe-disp-${d.dismissalId}`}
                      data-testid={`retain-safe-${d.dismissalId}`}
                      value={retainSafe}
                      onChange={(e) => setRetainSafe(e.target.value)}
                    />
                    <datalist id={`safe-disp-${d.dismissalId}`}>
                      {SAFE_DISPOSITION_EXAMPLES.map((v) => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </label>
                  {retainPlan && !retainPlan.ok ? (
                    <p data-testid={`retain-block-${d.dismissalId}`}>{retainPlan.message}</p>
                  ) : null}
                  <ActionChip
                    label="Submit retain"
                    disabled={props.highImpactDisabled || !retainPlan?.ok}
                    title={retainPlan?.ok ? 'POST /v1/dismissals/:id/retain' : retainPlan?.message}
                    onClick={() => {
                      if (!retainPlan?.ok) return;
                      props.onRetainDismissal({
                        dismissal: d,
                        reason: retainPlan.body.reason,
                        responsibleStaffId: retainPlan.body.responsibleStaffId,
                        safeDisposition: retainPlan.body.safeDisposition,
                      });
                      setRetainFor(null);
                    }}
                  />
                  <ActionChip label="Cancel" onClick={() => setRetainFor(null)} />
                </div>
              ) : null}
              {returnFor === d.dismissalId ? (
                <div data-testid={`return-form-${d.dismissalId}`} className="card__row">
                  <p className="hint">{returnPlan.message}</p>
                  <label>
                    Reason{' '}
                    <input
                      data-testid={`return-reason-${d.dismissalId}`}
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                    />
                  </label>
                  <label>
                    Responsible staff{' '}
                    <select
                      data-testid={`return-staff-${d.dismissalId}`}
                      value={returnStaff}
                      onChange={(e) => setReturnStaff(e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {SAME_SCHOOL_STAFF_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!returnPlan.send ? (
                    <p data-testid={`return-block-${d.dismissalId}`}>{returnPlan.message}</p>
                  ) : null}
                  <ActionChip
                    label="Submit return to class"
                    disabled={props.highImpactDisabled || !returnPlan.send || !props.onReturnToClass}
                    title={
                      returnPlan.send
                        ? 'POST /v1/dismissals/:id/return-to-class'
                        : returnPlan.message
                    }
                    onClick={() => {
                      if (!returnPlan.send || !props.onReturnToClass) return;
                      props.onReturnToClass({
                        dismissal: d,
                        reason: returnPlan.body.reason,
                        responsibleStaffId: returnPlan.body.responsibleStaffId,
                      });
                      setReturnFor(null);
                    }}
                  />
                  <ActionChip label="Cancel" onClick={() => setReturnFor(null)} />
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </article>
  );
}

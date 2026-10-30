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
import { ActionChip } from './ActionChip.js';
import { STUDENT_LABELS } from '../api/oakridge.js';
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
  onRetainDismissal: (d: DismissalDto) => void;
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
  const retained = relatedDismissals.filter(
    (d) => d.state === 'dismissed_other_method' || d.state === 'absent' || d.disposition === 'retained',
  );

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
      {held.length || retained.length ? (
        <div className="card__row">
          {held.map((d) => (
            <span key={d.dismissalId} className="tag-held" data-testid={`batch-hold-${d.dismissalId}`}>
              Hold: {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · {holdView(d)?.text}
            </span>
          ))}
          {retained.map((d) => (
            <span key={`r-${d.dismissalId}`} className="tag-retained">
              Retained: {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)}
              {d.safeDisposition ? ` (${d.safeDisposition})` : ''}
            </span>
          ))}
        </div>
      ) : (
        <p className="hint">No held/retained students. Use Hold / Retain actions below (server-authoritative).</p>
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
          // Next step is the handoff itself: do not offer it for a known-disassociated visit.
          const handoffNext = d.state === 'ready_for_pickup';
          // P2-118r2 (F1): an ALREADY_CONSUMED refusal blocks Advance on this row in ANY state
          // (also release_authorized → confirm-physical), since a retry gets the same 409. F3: the
          // disabled control carries the refusal text as its tooltip.
          const advanceBlocked = Boolean(
            handoffBlocked && (handoffNext || isAlreadyConsumedBlock(props.handoffBlocks?.[d.dismissalId])),
          );
          return (
            <div
              key={d.dismissalId}
              className="card__row"
              data-testid={`batch-outcome-${d.dismissalId}`}
              data-dismissal-state={d.state}
              data-broad-status={outcome.broad ?? ''}
            >
              <span>
                {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · v{d.version}
              </span>
              <span className={toneClass(outcome.tone)} title={outcome.domainLabel}>
                {outcome.state}
              </span>
              <span className="hint">{outcome.domainLabel}</span>
              <span className="badge badge--ok">{outcome.broadLabel}</span>
              {d.visitId &&
              d.state !== 'handed_over' &&
              d.state !== 'held' &&
              d.state !== 'dismissed_other_method' ? (
                <ActionChip
                  label="Advance handoff (sim)"
                  disabled={props.highImpactDisabled || advanceBlocked}
                  onClick={() => props.onAdvanceDismissal(d, d.visitId!)}
                  title={advanceBlocked && handoffBlocked ? handoffBlocked : 'Ack → ready → handoff → physical (same school actor for M1 demo)'}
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
                title={canHold.reason ?? 'POST /v1/dismissals/:id/hold'}
                onClick={() => props.onHoldDismissal(d)}
              />
              <ActionChip
                label="Retain (not collected)"
                disabled={props.highImpactDisabled || !canRetain.ok}
                title={canRetain.reason ?? 'POST /v1/dismissals/:id/retain'}
                onClick={() => props.onRetainDismissal(d)}
              />
            </div>
          );
        })
      )}
    </article>
  );
}

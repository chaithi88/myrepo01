import type { ActionPhase, BatchDto, DismissalDto, VisitDto } from '../api/types.js';
import {
  batchCanAuthorizeExit,
  batchCanHold,
  batchCanStage,
  dismissalCanHold,
  dismissalCanRetain,
  isHeldDismissal,
} from '../lib/eligibility.js';
import { ActionChip } from './ActionChip.js';
import { STUDENT_LABELS } from '../api/oakridge.js';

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
}) {
  const { batch } = props;
  const stageElig = batchCanStage(batch);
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
            <span key={d.dismissalId} className="tag-held">
              Hold: {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)}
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

      <div className="actions">
        <ActionChip
          label="Request staging"
          phase={props.actionPhase === 'pending' ? 'pending' : 'idle'}
          disabled={props.highImpactDisabled || !stageElig.ok}
          title={stageElig.reason}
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

      <h3 className="hint">Student outcomes</h3>
      {relatedDismissals.length === 0 ? (
        <p className="hint">No dismissals yet — stage to request classroom staging.</p>
      ) : (
        relatedDismissals.map((d) => {
          const canHold = dismissalCanHold(d);
          const canRetain = dismissalCanRetain(d);
          return (
            <div key={d.dismissalId} className="card__row">
              <span>
                {STUDENT_LABELS[d.studentId] ?? d.studentId.slice(0, 8)} · {d.state} · v{d.version}
              </span>
              {d.visitId &&
              d.state !== 'handed_over' &&
              d.state !== 'held' &&
              d.state !== 'dismissed_other_method' ? (
                <ActionChip
                  label="Advance handoff (sim)"
                  disabled={props.highImpactDisabled}
                  onClick={() => props.onAdvanceDismissal(d, d.visitId!)}
                  title="Ack → ready → handoff → physical (same school actor for M1 demo)"
                />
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

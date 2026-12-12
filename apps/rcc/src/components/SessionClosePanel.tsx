import { useState } from 'react';
import { remainingStateWords, remainingSummaryText, type RemainingStudents } from '../lib/remainingStudents.js';
import type { SessionDto } from '../api/types.js';
import { ACKNOWLEDGEMENT_COPY } from '../lib/c3Actions.js';
import type { ExceptionCaseView } from '../lib/exceptions.js';
import {
  ACK_TEXT_HELP,
  ACK_TEXT_MAX_LENGTH,
  CLOSE_DOES_NOT,
  RECONCILIATION_REFERENCE_COPY,
  REOPEN_DOES_NOT,
  REOPEN_OTHER_HELP,
  REOPEN_REASON_CHOICES,
  REOPEN_REASON_OTHER,
  ackTextLength,
  ackTextOverLimit,
  ackTooLongMessage,
  planSessionClose,
  planSessionReopen,
  type SessionCloseAck,
} from '../lib/sessionClose.js';
import {
  ReconciliationSection,
  type BatchBeginClearingRequest,
  type BatchCloseRequest,
  type BatchDiscardRequest,
  type ReconSnapshot,
  type RecordDispositionRequest,
  type RevertDispositionRequest,
  type VisitCancelRequest,
  type VisitExitRequest,
} from './ReconciliationSection.js';
import type { ReconDetails } from '../lib/reconBlockers.js';
import { firstCloseBlocker, orderedCloseBlockers, summarizeReconciliation } from '../lib/reconciliation.js';

export interface SessionCloseRequest {
  sessionId: string;
  body: {
    expectedVersion: number;
    reconciliationReportId: string;
    unresolvedCaseAcknowledgements: SessionCloseAck[];
  };
}

export interface SessionReopenRequest {
  sessionId: string;
  body: { expectedVersion: number; reason: string; reasonExplanation?: string };
}

/** Unresolved server cases that need an acknowledgement at close. */
export function unresolvedServerCases(cases: readonly ExceptionCaseView[]): ExceptionCaseView[] {
  return cases.filter((item) => item.source === 'exception_api' && item.status !== 'resolved');
}

/**
 * POST /v1/sessions/{id}/close and /reopen. school_admin only. Reopen reasons are the fixed list
 * plus Other (P2-124); Other requires a meaningful explanation. Close acknowledgements are free
 * text per the contract, capped at 500 by the RCC (P2-070).
 * No maxLength attribute: the user sees the overflow and a message instead of typing silently stopping.
 * expectedVersion comes from the server session row; nothing is sent without it.
 */
export function SessionClosePanel(props: {
  roles: readonly string[];
  session?: SessionDto | null;
  cases?: readonly ExceptionCaseView[];
  disabled?: boolean;
  offline?: boolean;
  result?: string | null;
  /** PRD-009.2: remaining students from a 409 DISPOSITION_INCOMPLETE `details` (server order). */
  remaining?: RemainingStudents | null;
  onClose?: (request: SessionCloseRequest) => void;
  onReopen?: (request: SessionReopenRequest) => void;
  /**
   * P2-131r: the loaded snapshot rows. When present, the panel shows what blocks close and, for
   * rcc_operator only, the visit-exit and batch begin-clearing / close controls (P2-131a). Close and
   * reopen stay school_admin only and unchanged.
   */
  recon?: ReconSnapshot | null;
  reconResult?: string | null;
  onExitVisit?: (request: VisitExitRequest) => void;
  onBeginClearing?: (request: BatchBeginClearingRequest) => void;
  onCloseBatch?: (request: BatchCloseRequest) => void;
  /** P2-131a4 (school_admin): record absent / bus / walker with a reason; revert to expected. */
  onRecordDisposition?: (request: RecordDispositionRequest) => void;
  onRevertDisposition?: (request: RevertDispositionRequest) => void;
  /** P2-131a3 (rcc_operator): visit cancel and batch discard. */
  onCancelVisit?: (request: VisitCancelRequest) => void;
  onDiscardBatch?: (request: BatchDiscardRequest) => void;
  /** Structured RECONCILIATION_INCOMPLETE details from the last refused close / discard. */
  reconDetails?: ReconDetails | null;
}) {
  const session = props.session ?? null;
  const unresolved = unresolvedServerCases(props.cases ?? []);
  const [recon, setRecon] = useState('');
  const [acks, setAcks] = useState<Record<string, { reason: string; followUp: string }>>({});
  const [reopenReason, setReopenReason] = useState('');
  const [reopenOther, setReopenOther] = useState('');
  const isAdmin = props.roles.includes('school_admin');

  const closeSteps = props.recon
    ? orderedCloseBlockers(summarizeReconciliation(props.recon), unresolved.length)
    : [];
  const earliest = firstCloseBlocker(closeSteps);
  const earlierBlocker =
    earliest && earliest.code !== 'ACKNOWLEDGEMENT_INCOMPLETE'
      ? { code: earliest.code, words: `${earliest.count} item(s): ${earliest.words}` }
      : null;
  const closePlan = planSessionClose({
    earlierBlocker,
    roles: props.roles,
    sessionId: session?.sessionId ?? null,
    sessionStatus: session?.status ?? null,
    serverVersion: session?.version ?? null,
    reconciliationReportId: recon,
    unresolvedCaseIds: unresolved.map((item) => item.exceptionId),
    acknowledgements: unresolved.map((item) => ({
      caseId: item.exceptionId,
      reasonForRemainingOpen: acks[item.exceptionId]?.reason ?? '',
      nextFollowUp: acks[item.exceptionId]?.followUp ?? '',
    })),
    offline: props.offline,
  });
  const reopenPlan = planSessionReopen({
    roles: props.roles,
    sessionId: session?.sessionId ?? null,
    sessionStatus: session?.status ?? null,
    serverVersion: session?.version ?? null,
    reason: reopenReason,
    otherExplanation: reopenOther,
    offline: props.offline,
  });
  const canClose = closePlan.send && !props.disabled;
  const canReopen = reopenPlan.send && !props.disabled;

  const setAck = (caseId: string, key: 'reason' | 'followUp', value: string) =>
    setAcks((prev) => ({
      ...prev,
      [caseId]: { reason: prev[caseId]?.reason ?? '', followUp: prev[caseId]?.followUp ?? '', [key]: value },
    }));

  return (
    <section data-testid="session-close-panel" aria-label="Session close and reopen">
      <h3>Session close and reopen</h3>
      <p data-testid="session-ack">{ACKNOWLEDGEMENT_COPY}</p>
      <p className="hint" data-testid="session-version">
        {session
          ? `Session ${session.status} · server version ${session.version}`
          : 'No session loaded. Nothing will be sent.'}
      </p>
      {isAdmin ? (
        <div data-testid="session-close-form">
          <p className="hint" data-testid="reconciliation-note">
            {RECONCILIATION_REFERENCE_COPY}
          </p>
          <label>
            Closure report reference id (uuid, stored only){' '}
            <input
              data-testid="recon-id"
              value={recon}
              inputMode="text"
              pattern="[0-9a-fA-F-]{36}"
              maxLength={36}
              onChange={(event) => setRecon(event.target.value)}
            />
          </label>
          {unresolved.length ? (
            <p className="hint" data-testid="ack-help">
              {ACK_TEXT_HELP}
            </p>
          ) : null}
          {unresolved.length ? (
            <ul data-testid="close-acks">
              {unresolved.map((item) => (
                <li key={item.exceptionId}>
                  <span>
                    Case {item.exceptionId} stays open ({item.type})
                  </span>{' '}
                  <AckField
                    testId={`ack-reason-${item.exceptionId}`}
                    label="Reason it remains open"
                    field="reasonForRemainingOpen"
                    value={acks[item.exceptionId]?.reason ?? ''}
                    onChange={(value) => setAck(item.exceptionId, 'reason', value)}
                  />{' '}
                  <AckField
                    testId={`ack-followup-${item.exceptionId}`}
                    label="Next follow-up"
                    field="nextFollowUp"
                    value={acks[item.exceptionId]?.followUp ?? ''}
                    onChange={(value) => setAck(item.exceptionId, 'followUp', value)}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {props.recon ? (
        <ReconciliationSection
          unresolvedCaseCount={unresolved.length}
          roles={props.roles}
          sessionStatus={session?.status ?? null}
          snapshot={props.recon}
          disabled={props.disabled}
          offline={props.offline}
          result={props.reconResult}
          onExitVisit={props.onExitVisit}
          onBeginClearing={props.onBeginClearing}
          onCloseBatch={props.onCloseBatch}
          onRecordDisposition={props.onRecordDisposition}
          onRevertDisposition={props.onRevertDisposition}
          onCancelVisit={props.onCancelVisit}
          onDiscardBatch={props.onDiscardBatch}
          reconDetails={props.reconDetails}
        />
      ) : null}
      <p className="hint">{CLOSE_DOES_NOT}</p>
      {!closePlan.send ? <p data-testid="session-close-block">{closePlan.message}</p> : null}
      <button
        type="button"
        data-testid="close-session"
        disabled={!canClose}
        onClick={() => {
          if (canClose && closePlan.send && session) {
            props.onClose?.({ sessionId: session.sessionId, body: closePlan.body });
          }
        }}
      >
        Close session
      </button>
      {isAdmin ? (
        <div data-testid="session-reopen-form">
          <label>
            Reopen reason{' '}
            <select
              data-testid="reopen-reason"
              value={reopenReason}
              onChange={(event) => setReopenReason(event.target.value)}
            >
              <option value="">Choose…</option>
              {REOPEN_REASON_CHOICES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {reopenReason === REOPEN_REASON_OTHER ? (
            <label>
              Other explanation{' '}
              <input
                type="text"
                data-testid="reopen-other-explanation"
                value={reopenOther}
                aria-describedby="reopen-other-help"
                onChange={(event) => setReopenOther(event.target.value)}
              />
              <span className="hint" id="reopen-other-help" data-testid="reopen-other-help">
                {REOPEN_OTHER_HELP} {ackTextLength(reopenOther)} / {ACK_TEXT_MAX_LENGTH}
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
      <p className="hint">{REOPEN_DOES_NOT}</p>
      {!reopenPlan.send ? <p data-testid="session-reopen-block">{reopenPlan.message}</p> : null}
      <button
        type="button"
        data-testid="reopen-session"
        disabled={!canReopen}
        onClick={() => {
          if (canReopen && reopenPlan.send && session) {
            props.onReopen?.({ sessionId: session.sessionId, body: reopenPlan.body });
          }
        }}
      >
        Reopen session
      </button>
      {isAdmin && props.remaining ? (
        <div data-testid="remaining-students" role="status">
          <p data-testid="remaining-count">{remainingSummaryText(props.remaining)}</p>
          <ol>
            {props.remaining.remainingStudents.map((r) => (
              <li key={r.dismissalId} data-testid="remaining-student" data-state={r.state}>
                {r.displayName}: {remainingStateWords(r.state)}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {props.result ? (
        <p data-testid="session-result" role="status">
          {props.result}
        </p>
      ) : null}
    </section>
  );
}

/** One free-text acknowledgement field. Shows the live count; never truncates (no maxLength). */
function AckField(props: {
  testId: string;
  label: string;
  field: 'reasonForRemainingOpen' | 'nextFollowUp';
  value: string;
  onChange: (value: string) => void;
}) {
  const over = ackTextOverLimit(props.value);
  return (
    <span>
      <label>
        {props.label}{' '}
        <input
          type="text"
          data-testid={props.testId}
          value={props.value}
          aria-invalid={over}
          onChange={(event) => props.onChange(event.target.value)}
        />
      </label>{' '}
      <span className="hint" data-testid={`${props.testId}-count`}>
        {ackTextLength(props.value)} / {ACK_TEXT_MAX_LENGTH}
      </span>
      {over ? (
        <span role="alert" data-testid={`${props.testId}-over`}>
          {' '}
          {ackTooLongMessage(props.field, props.value)}
        </span>
      ) : null}
    </span>
  );
}

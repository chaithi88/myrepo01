import { useState } from 'react';
import type { SessionDto } from '../api/types.js';
import { ACKNOWLEDGEMENT_COPY } from '../lib/c3Actions.js';
import type { ExceptionCaseView } from '../lib/exceptions.js';
import {
  CLOSE_DOES_NOT,
  NEXT_FOLLOW_UPS,
  RECONCILIATION_REFERENCE_COPY,
  REMAINING_OPEN_REASONS,
  REOPEN_DOES_NOT,
  REOPEN_REASONS,
  planSessionClose,
  planSessionReopen,
  type SessionCloseAck,
} from '../lib/sessionClose.js';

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
  body: { expectedVersion: number; reason: string };
}

/** Unresolved server cases that need an acknowledgement at close. */
export function unresolvedServerCases(cases: readonly ExceptionCaseView[]): ExceptionCaseView[] {
  return cases.filter((item) => item.source === 'exception_api' && item.status !== 'resolved');
}

/**
 * POST /v1/sessions/{id}/close and /reopen. school_admin only. Fixed-choice reasons only.
 * expectedVersion comes from the server session row; nothing is sent without it.
 */
export function SessionClosePanel(props: {
  roles: readonly string[];
  session?: SessionDto | null;
  cases?: readonly ExceptionCaseView[];
  disabled?: boolean;
  offline?: boolean;
  result?: string | null;
  onClose?: (request: SessionCloseRequest) => void;
  onReopen?: (request: SessionReopenRequest) => void;
}) {
  const session = props.session ?? null;
  const unresolved = unresolvedServerCases(props.cases ?? []);
  const [recon, setRecon] = useState('');
  const [acks, setAcks] = useState<Record<string, { reason: string; followUp: string }>>({});
  const [reopenReason, setReopenReason] = useState('');
  const isAdmin = props.roles.includes('school_admin');

  const closePlan = planSessionClose({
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
            <ul data-testid="close-acks">
              {unresolved.map((item) => (
                <li key={item.exceptionId}>
                  <span>
                    Case {item.exceptionId} stays open ({item.type})
                  </span>{' '}
                  <select
                    data-testid={`ack-reason-${item.exceptionId}`}
                    value={acks[item.exceptionId]?.reason ?? ''}
                    onChange={(event) => setAck(item.exceptionId, 'reason', event.target.value)}
                  >
                    <option value="">Reason it remains open…</option>
                    {REMAINING_OPEN_REASONS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>{' '}
                  <select
                    data-testid={`ack-followup-${item.exceptionId}`}
                    value={acks[item.exceptionId]?.followUp ?? ''}
                    onChange={(event) => setAck(item.exceptionId, 'followUp', event.target.value)}
                  >
                    <option value="">Next follow-up…</option>
                    {NEXT_FOLLOW_UPS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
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
        <label>
          Reopen reason{' '}
          <select
            data-testid="reopen-reason"
            value={reopenReason}
            onChange={(event) => setReopenReason(event.target.value)}
          >
            <option value="">Choose…</option>
            {REOPEN_REASONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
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
      {props.result ? (
        <p data-testid="session-result" role="status">
          {props.result}
        </p>
      ) : null}
    </section>
  );
}

import { useMemo, useState } from 'react';
import { LiveHeader } from './LiveHeader.js';
import { ScreenStateBanner } from './ScreenStateBanner.js';
import type { useOpsWorkspace } from '../hooks/useOpsWorkspace.js';
import {
  EXCEPTION_TYPE_LABEL,
  RESOLUTION_LABEL,
  ageLabel,
  caseStatusLabel,
  filterExceptions,
  unresolvedCount,
  type ExceptionCaseView,
  type ExceptionFilter,
  type ExceptionSeverity,
  type ExceptionType,
  type SpecResolution,
} from '../lib/exceptions.js';
import { canResolveExceptions } from '../lib/rccRoles.js';
import { AuditStrip } from './AuditStrip.js';

type Ops = ReturnType<typeof useOpsWorkspace>;

export function ExceptionsWorkspace(props: { ops: Ops }) {
  const { ops } = props;
  const [filter, setFilter] = useState<ExceptionFilter>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<SpecResolution | ''>('');
  const [reason, setReason] = useState('');
  const nowMs = Date.now();
  const visible = useMemo(
    () => filterExceptions(ops.cases, filter),
    [ops.cases, filter],
  );
  const selected = visible.find((item) => item.exceptionId === selectedId) ?? visible[0] ?? null;
  const filtersActive = Boolean(
    (filter.severity && filter.severity !== 'all') ||
      (filter.type && filter.type !== 'all') ||
      (filter.laneId && filter.laneId !== 'all') ||
      (filter.owner && filter.owner !== 'all') ||
      (filter.minAgeMinutes && filter.minAgeMinutes > 0),
  );
  const unresolved = unresolvedCount(ops.cases);
  const canResolve = canResolveExceptions(ops.roles);
  const highImpactDisabled = ops.offline || ops.screenState === 'stale' || ops.screenState === 'denied';

  return (
    <div data-testid="rcc-exceptions">
      <LiveHeader
        schoolName={ops.schoolName}
        session={ops.session}
        me={ops.me}
        healthOk={ops.healthOk}
        offline={ops.offline}
        modeChoice={ops.session?.mode ?? 'STANDARD'}
        onModeChoice={() => undefined}
      />
      <ScreenStateBanner state={ops.screenState} detail={ops.error} onRefresh={() => void ops.refresh()} />
      {ops.conflict ? (
        <div className="banner banner--error" role="alert" data-testid="exception-conflict">
          <span>Conflict · Reload. {ops.conflict} This page will not replay the resolve.</span>
          <button type="button" onClick={() => void ops.refresh()}>
            Reload case
          </button>
        </div>
      ) : null}
      {ops.exceptionApi === 'not_found' ? (
        <p className="banner banner--error" role="alert" data-testid="exception-not-found">
          {ops.notFoundNote ?? 'Not found.'} Held and retained snapshot rows are not a substitute
          for a successful exception list. A 404 does not clear the queue.
        </p>
      ) : null}
      {unresolved > 0 ? (
        <p className="banner banner--denied" data-testid="unresolved-close-banner">
          {unresolved} unresolved case{unresolved === 1 ? '' : 's'} block a clean close. There is
          no force-close control here.
        </p>
      ) : null}
      <div className="ops-layout">
        <section className="panel" aria-label="Exception filters and list">
          <h2>Exceptions</h2>
          <div className="filter-row">
            <label>
              Severity{' '}
              <select
                aria-label="Severity"
                value={filter.severity ?? 'all'}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    severity: e.target.value as ExceptionSeverity | 'all',
                  }))
                }
              >
                <option value="all">All</option>
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="medium">medium</option>
                <option value="low">low</option>
              </select>
            </label>
            <label>
              Type{' '}
              <select
                aria-label="Type"
                value={filter.type ?? 'all'}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, type: e.target.value as ExceptionType | 'all' }))
                }
              >
                <option value="all">All</option>
                {Object.entries(EXCEPTION_TYPE_LABEL).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Lane{' '}
              <select
                aria-label="Lane"
                value={filter.laneId ?? 'all'}
                onChange={(e) => setFilter((prev) => ({ ...prev, laneId: e.target.value }))}
              >
                <option value="all">All</option>
                <option value="lane-1">lane-1</option>
              </select>
            </label>
            <label>
              Owner{' '}
              <select
                aria-label="Owner"
                value={filter.owner ?? 'all'}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    owner: e.target.value as ExceptionFilter['owner'],
                  }))
                }
              >
                <option value="all">All</option>
                <option value="assigned">Assigned</option>
                <option value="unassigned">Unassigned</option>
              </select>
            </label>
            <label>
              Min age (min){' '}
              <input
                aria-label="Minimum age minutes"
                type="number"
                min={0}
                value={filter.minAgeMinutes ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    minAgeMinutes: e.target.value === '' ? null : Number(e.target.value),
                    nowMs,
                  }))
                }
              />
            </label>
            {filtersActive ? (
              <button type="button" onClick={() => setFilter({})}>
                Clear filters
              </button>
            ) : null}
          </div>
          {ops.screenState === 'loading' ? (
            <p className="hint">Loading</p>
          ) : visible.length === 0 ? (
            <p className="hint" data-testid="exceptions-empty">
              {filtersActive ? 'No matches for these filters' : 'No open exceptions'}
            </p>
          ) : (
            <ul className="case-list">
              {visible.map((item) => (
                <li key={item.exceptionId}>
                  <button
                    type="button"
                    className="case-row"
                    aria-pressed={selected?.exceptionId === item.exceptionId}
                    onClick={() => setSelectedId(item.exceptionId)}
                  >
                    <span className="badge">{severityGlyph(item.severity)} {item.severity}</span>
                    <span>{EXCEPTION_TYPE_LABEL[item.type]}</span>
                    <span>{caseStatusLabel(item.status)}</span>
                    <span>{ageLabel(item.openedAt, nowMs)}</span>
                    <span>{item.ownerName ?? 'Unassigned'}</span>
                    <span>{item.laneId ?? item.familyLabel ?? 'Lane n/a'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="panel" aria-label="Exception detail">
          {selected ? (
            <CaseDetail
              item={selected}
              canResolve={canResolve}
              disabled={highImpactDisabled || ops.action.phase === 'pending'}
              disabledReason={
                ops.offline
                  ? 'Offline. Resolutions are not queued.'
                  : !canResolve
                    ? 'Resolve requires exception_operator. Signed role cannot mutate.'
                    : selected.secondaryReviewerRequired && !selected.secondaryReviewerName
                      ? 'Secondary reviewer is required and none is named.'
                      : selected.allowedResolutions.length === 0
                        ? 'Server has not listed an allowed resolution. Custody overrides are not offered.'
                        : undefined
              }
              resolution={resolution}
              reason={reason}
              onResolution={setResolution}
              onReason={setReason}
              phase={ops.action.phase}
              detail={ops.action.label === 'resolve' ? ops.action.detail : undefined}
              onSubmit={() => void ops.resolveCase(selected, resolution, reason)}
            />
          ) : (
            <p className="hint">Select a case. Nothing is resolved from an empty list.</p>
          )}
        </section>
      </div>
      <section className="panel" aria-label="Exception audit">
        <h3>Audit</h3>
        <p className="hint">
          A resolve stays uncommitted until GET /v1/audit-events or the resolve response shows a
          success audit. Oak rcc_operator does not send POST resolve.
        </p>
        <AuditStrip rows={ops.audit} />
      </section>
    </div>
  );
}

function severityGlyph(severity: string): string {
  if (severity === 'critical') return '●●';
  if (severity === 'high') return '●';
  if (severity === 'medium') return '◐';
  return '○';
}

function CaseDetail(props: {
  item: ExceptionCaseView;
  canResolve: boolean;
  disabled: boolean;
  disabledReason?: string;
  resolution: SpecResolution | '';
  reason: string;
  onResolution: (value: SpecResolution | '') => void;
  onReason: (value: string) => void;
  phase: string;
  detail?: string;
  onSubmit: () => void;
}) {
  const item = props.item;
  return (
    <div data-testid="exception-detail">
      <h2>{EXCEPTION_TYPE_LABEL[item.type]}</h2>
      <p>
        <strong>{item.displayReason}</strong>
      </p>
      <p className="hint">
        Owner: {item.ownerName ?? 'Unassigned'} · {caseStatusLabel(item.status)} · source {item.source}
      </p>
      <h3>Evidence</h3>
      <p>{item.evidenceSummary}</p>
      <h3>Current policy</h3>
      <p>{item.policySummary}</p>
      <h3>Prior actions</h3>
      {item.priorActions.length === 0 ? (
        <p className="hint">No prior actions on this read model.</p>
      ) : (
        <ul>
          {item.priorActions.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ul>
      )}
      <h3>Allowed resolutions</h3>
      {item.allowedResolutions.length === 0 ? (
        <p className="hint">None from the server. This client will not invent one.</p>
      ) : (
        <ul>
          {item.allowedResolutions.map((id) => (
            <li key={id}>{RESOLUTION_LABEL[id]}</li>
          ))}
        </ul>
      )}
      {item.secondaryReviewerRequired ? (
        <p>
          Secondary reviewer:{' '}
          {item.secondaryReviewerName ?? 'required, not named — resolve stays disabled'}
        </p>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <label>
          Resolution{' '}
          <select
            aria-label="Resolution"
            value={props.resolution}
            onChange={(e) => props.onResolution(e.target.value as SpecResolution | '')}
            disabled={props.disabled || item.allowedResolutions.length === 0}
          >
            <option value="">Select</option>
            {item.allowedResolutions.map((id) => (
              <option key={id} value={id}>
                {RESOLUTION_LABEL[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason{' '}
          <input
            aria-label="Resolution reason"
            value={props.reason}
            onChange={(e) => props.onReason(e.target.value)}
            disabled={props.disabled}
          />
        </label>
        <button
          type="submit"
          data-testid="resolve-exception"
          disabled={props.disabled || !props.canResolve || item.allowedResolutions.length === 0}
          title={props.disabledReason}
        >
          Resolve
        </button>
        {props.disabledReason ? <p className="hint">{props.disabledReason}</p> : null}
        {props.phase !== 'idle' && props.detail ? (
          <p className="hint" data-testid="resolve-phase">
            {props.phase}: {props.detail}
          </p>
        ) : null}
      </form>
    </div>
  );
}

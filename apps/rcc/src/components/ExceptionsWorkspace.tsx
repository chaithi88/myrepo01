import { useEffect, useMemo, useRef, useState } from 'react';
import { LiveHeader } from './LiveHeader.js';
import { ScreenStateBanner } from './ScreenStateBanner.js';
import type { useOpsWorkspace } from '../hooks/useOpsWorkspace.js';
import {
  EXCEPTION_TYPE_LABEL,
  ageLabel,
  caseStatusLabel,
  filterExceptions,
  unresolvedCount,
  type ExceptionFilter,
  type ExceptionSeverity,
  type ExceptionType,
} from '../lib/exceptions.js';
import { AuditStrip } from './AuditStrip.js';
import { ExceptionCaseDetail } from './ExceptionCaseDetail.js';

type Ops = ReturnType<typeof useOpsWorkspace>;

export function ExceptionsWorkspace(props: { ops: Ops }) {
  const { ops } = props;
  const [filter, setFilter] = useState<ExceptionFilter>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const nowMs = Date.now();
  const visible = useMemo(
    () => filterExceptions(ops.cases, filter),
    [ops.cases, filter],
  );
  const selected = visible.find((item) => item.exceptionId === selectedId) ?? visible[0] ?? null;
  // P2-048h: read eligible owners for the selected server case (school_admin / exception_operator
  // only; the hook's gate stops rcc_operator and others from calling the route).
  const opsRef = useRef(ops);
  opsRef.current = ops;
  const selectedKey = selected ? `${selected.exceptionId}|${selected.source}` : '';
  const rolesKey = ops.roles.join(',');
  useEffect(() => {
    const current = opsRef.current;
    const item = current.cases.find((c) => `${c.exceptionId}|${c.source}` === selectedKey);
    if (item) void current.loadEligibleOwners(item);
  }, [selectedKey, rolesKey]);
  const filtersActive = Boolean(
    (filter.severity && filter.severity !== 'all') ||
      (filter.type && filter.type !== 'all') ||
      (filter.laneId && filter.laneId !== 'all') ||
      (filter.owner && filter.owner !== 'all') ||
      (filter.minAgeMinutes && filter.minAgeMinutes > 0),
  );
  const unresolved = unresolvedCount(ops.cases);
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
            <ExceptionCaseDetail
              item={selected}
              roles={ops.roles}
              actorId={ops.me?.actorId ?? ''}
              disabled={highImpactDisabled || ops.action.phase === 'pending'}
              phase={ops.action.phase}
              detail={
                ops.action.label === 'resolve' ||
                ops.action.label === 'visit resolve' ||
                ops.action.label === 'secondary approval' ||
                ops.action.label === 'resolution proposal'
                  ? ops.action.detail
                  : undefined
              }
              onDisassociate={() => void ops.disassociateFalseObservation(selected)}
              review={ops.reviews[selected.exceptionId]?.review ?? null}
              reviewError={ops.reviews[selected.exceptionId]?.error ?? null}
              onPropose={(resolution) => void ops.proposeResolution(selected, resolution)}
              onApprove={() => void ops.approveSecondary(selected)}
              ownerChoices={ops.eligibleOwners[selected.exceptionId]?.choices ?? null}
              ownerEligibleError={ops.eligibleOwners[selected.exceptionId]?.error ?? null}
              ownerResult={ops.ownerResults[selected.exceptionId] ?? null}
              offline={ops.offline}
              onAssignOwner={(ownerUserId, reason) => void ops.assignOwner(selected, ownerUserId, reason)}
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

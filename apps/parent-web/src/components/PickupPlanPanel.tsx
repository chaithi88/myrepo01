'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { GuardianApiError } from '../api/errors';
import type {
  GuardianTodayApi,
  PickupPlanChangeRequestDto,
  PickupPlanDto,
  TodaySnapshot,
} from '../api/types';
import { guardianCanCancelPlanChange } from '../lib/planChangeCancel';
import { PickupPlanLoadGate } from '../lib/pickupPlanLoadGate';
import {
  formatSchoolDateTime,
  formatSchoolDay,
  resolveSchoolTimeZone,
  TIME_ZONE_UNAVAILABLE,
} from '../lib/dateDisplay';
import { summarizePlanChangeHistory, sortPlanChangeHistory } from '../lib/planChangeHistory';
import { Panel, StatusChip } from './StatusChip';

function dispositionChip(
  d: string,
): { tone: 'ok' | 'pending' | 'failed' | 'warn' | 'info'; label: string } {
  switch (d) {
    case 'applied':
      return { tone: 'ok', label: 'Applied' };
    case 'approved':
      return { tone: 'ok', label: 'School approved' };
    case 'pending_school_review':
      return { tone: 'warn', label: 'In school review' };
    case 'rejected':
      return { tone: 'failed', label: 'School rejected' };
    case 'cancelled':
      return { tone: 'info', label: 'Cancelled' };
    default:
      return { tone: 'info', label: d };
  }
}

export function PickupPlanPanel(props: {
  api: GuardianTodayApi | null;
  snapshot: TodaySnapshot | null;
  schoolDate: string;
  actionsDisabled: boolean;
  /** Set when Today "Request plan change" deep-links into this tab. */
  focusStudentId?: string | null;
  /** Signed-in guardian. Cancel is offered only for this actor's own pending requests. */
  actorId: string;
  onRefreshToday: () => void;
}) {
  const { api, snapshot, schoolDate, actionsDisabled } = props;
  const [plans, setPlans] = useState<PickupPlanDto[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [requests, setRequests] = useState<PickupPlanChangeRequestDto[]>([]);
  const [toMethod, setToMethod] = useState<'car' | 'bus' | 'walker'>('walker');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [apiTimeZone, setApiTimeZone] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (props.focusStudentId) setSelectedStudentId(props.focusStudentId);
  }, [props.focusStudentId]);

  const children = snapshot?.children.filter((c) => c.relationshipStatus === 'active') ?? [];
  // P2-068: `children` is a fresh array every render. Read it (and focus) via refs so
  // loadPlans keeps a stable identity; depending on it caused a render/GET loop.
  const childrenRef = useRef(children);
  childrenRef.current = children;
  const focusRef = useRef(props.focusStudentId);
  focusRef.current = props.focusStudentId;
  const gateRef = useRef<PickupPlanLoadGate | null>(null);
  if (!gateRef.current) gateRef.current = new PickupPlanLoadGate();

  const loadPlans = useCallback(async (opts?: { force?: boolean }) => {
    if (!api?.listPickupPlans) {
      setError('Pickup-plan APIs unavailable (cloud-api P2-020a required).');
      return;
    }
    if (!gateRef.current!.claimPlans(api, schoolDate, opts?.force)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.listPickupPlans({ schoolDate });
      setPlans(res.plans);
      if (res.timezone) setApiTimeZone(res.timezone);
      const fallback =
        focusRef.current || res.plans[0]?.studentId || childrenRef.current[0]?.studentId || '';
      if (fallback) {
        setSelectedStudentId((cur) => cur || fallback);
      }
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Failed to load pickup plans');
    } finally {
      setBusy(false);
    }
  }, [api, schoolDate]);

  const loadRequests = useCallback(
    async (studentId: string, opts?: { force?: boolean }) => {
      if (!api?.listPlanChangeRequests || !studentId) return;
      if (!gateRef.current!.claimRequests(api, schoolDate, studentId, opts?.force)) return;
      try {
        const res = await api.listPlanChangeRequests(studentId, { schoolDate });
        setRequests(res.changeRequests);
        if (res.timezone) setApiTimeZone(res.timezone);
      } catch (err) {
        setError(err instanceof GuardianApiError ? err.message : 'Failed to load change requests');
      }
    },
    [api, schoolDate],
  );

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    if (selectedStudentId) void loadRequests(selectedStudentId);
  }, [selectedStudentId, loadRequests]);

  const selectedPlan = plans.find((p) => p.studentId === selectedStudentId) ?? null;
  const childName =
    children.find((c) => c.studentId === selectedStudentId)?.displayName ?? selectedStudentId;

  async function onSubmitChange() {
    if (!api?.createPlanChangeRequest || !selectedStudentId || actionsDisabled) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.createPlanChangeRequest(selectedStudentId, {
        toMethod,
        schoolDate,
        reason: 'Parent demo change request (synthetic)',
      });
      setInfo(res.policyNote || `Disposition: ${res.changeRequest.disposition}`);
      await loadPlans({ force: true });
      await loadRequests(selectedStudentId, { force: true });
      props.onRefreshToday();
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Change request failed');
    } finally {
      setBusy(false);
    }
  }

  async function onCancelRequest(changeRequestId: string, expectedVersion: number) {
    if (!api?.cancelPlanChangeRequest || !selectedStudentId || actionsDisabled) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.cancelPlanChangeRequest(changeRequestId, {
        expectedVersion,
        reason: 'Guardian withdrew pending request (synthetic demo)',
      });
      // Do not copy res.plan into local plan state. Refresh from the API.
      setInfo(
        res.policyNote ||
          'Pending change request was withdrawn. The live pickup method was not changed.',
      );
      await loadPlans({ force: true });
      await loadRequests(selectedStudentId, { force: true });
      props.onRefreshToday();
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Cancel failed');
    } finally {
      setBusy(false);
    }
  }

  const tz = resolveSchoolTimeZone(snapshot?.timezone, apiTimeZone);
  const history = sortPlanChangeHistory(requests);
  const historySummary = summarizePlanChangeHistory(history);

  return (
    <Panel title="Pickup plan" testId="pickup-plan-panel">
      <p className="hint">
        Design P2-020b view + change. Live P2-020a /v1/pickup-plans*. Within cutoff, car/walker may
        apply immediately; bus or past cutoff → school review (no silent live mutation). No bay UI.
      </p>
      {error ? (
        <div className="banner banner--error" role="alert">
          {error}
        </div>
      ) : null}
      {info ? (
        <div className="banner banner--stale" role="status">
          {info}
        </div>
      ) : null}

      <label className="hint">
        Child{' '}
        <select
          value={selectedStudentId}
          onChange={(e) => setSelectedStudentId(e.target.value)}
          data-testid="plan-student"
        >
          <option value="">Select…</option>
          {children.map((c) => (
            <option key={c.studentId} value={c.studentId}>
              {c.displayName}
            </option>
          ))}
        </select>
      </label>

      {!selectedStudentId ? (
        <p className="hint">Select a linked child to view today&apos;s plan.</p>
      ) : !selectedPlan ? (
        <div className="card" data-testid="plan-empty">
          <div className="card__title">{childName}</div>
          <StatusChip tone="info" label="No plan for this school date" />
          <p className="hint">Empty day — not an error, not denied (view V7).</p>
        </div>
      ) : (
        <div className="card" data-testid="plan-current">
          <div className="card__title">{childName}</div>
          <div className="card__row">
            <span>
              Current method: <strong>{selectedPlan.method}</strong>
            </span>
            <span className="hint">{formatSchoolDay(selectedPlan.planDate)}</span>
          </div>
          <StatusChip tone="ok" label="Current plan (authoritative)" />
        </div>
      )}

      <div className="card">
        <div className="card__title">Request method change</div>
        <label className="hint">
          New method{' '}
          <select
            value={toMethod}
            onChange={(e) => setToMethod(e.target.value as 'car' | 'bus' | 'walker')}
            data-testid="plan-to-method"
          >
            <option value="car">car</option>
            <option value="walker">walker</option>
            <option value="bus">bus (demo → school review)</option>
          </select>
        </label>
        <div className="actions">
          <button
            type="button"
            className="chip chip--primary"
            disabled={busy || actionsDisabled || !selectedStudentId || !api?.createPlanChangeRequest}
            onClick={() => void onSubmitChange()}
            data-testid="plan-change-submit"
          >
            Submit change request
          </button>
          <button type="button" className="chip" disabled={busy} onClick={() => {
              void loadPlans({ force: true });
              if (selectedStudentId) void loadRequests(selectedStudentId, { force: true });
            }}>
            Refresh
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card__title">Change request history</div>
        {!tz.fromSchool && requests.length > 0 ? (
          <p className="hint" data-testid="plan-tz-unavailable">
            {TIME_ZONE_UNAVAILABLE} — the school timezone was not provided, so request times are not
            shown.
          </p>
        ) : null}
        {requests.length === 0 ? (
          <p className="hint">No change requests yet.</p>
        ) : (
          <>
            <p className="hint" data-testid="plan-change-summary">
              {historySummary.total} request{historySummary.total === 1 ? '' : 's'}
              {Object.entries(historySummary.byDisposition)
                .map(([k, n]) => ` · ${k} ${n}`)
                .join('')}
              {' '}
              (newest first)
            </p>
            <ul className="list" data-testid="plan-change-list">
              {history.map((r) => {
                const chip = dispositionChip(String(r.disposition));
                return (
                  <li key={r.changeRequestId} className="list__item" data-testid="plan-change-item">
                    <div className="card__row">
                      <span>
                        {r.fromMethod ?? '—'} → {r.toMethod}
                      </span>
                      <StatusChip tone={chip.tone} label={chip.label} />
                    </div>
                    <div className="hint">
                      {formatSchoolDay(r.planDate)} · cutoff={r.cutoffClass} · requested{' '}
                      {formatSchoolDateTime(r.createdAt, tz.timeZone)}
                      {r.decidedAt ? ` · decided ${formatSchoolDateTime(r.decidedAt, tz.timeZone)}` : ''}
                    </div>
                    {r.reason ? <div className="hint">Reason: {r.reason}</div> : null}
                    {r.cancelReason ? <div className="hint">Cancel note: {r.cancelReason}</div> : null}
                    {guardianCanCancelPlanChange(r, props.actorId) && api?.cancelPlanChangeRequest ? (
                      <div className="actions">
                        <button
                          type="button"
                          className="chip"
                          disabled={busy || actionsDisabled}
                          data-testid="plan-change-cancel"
                          onClick={() => void onCancelRequest(r.changeRequestId, r.version)}
                        >
                          Cancel request
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Panel>
  );
}

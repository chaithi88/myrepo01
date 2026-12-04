'use client';

import { useCallback, useEffect, useState } from 'react';
import { SEED_IDS } from '../api/demoActors';
import { GuardianApiError } from '../api/errors';
import { refusalNotice } from '../lib/serverRefusal';
import type {
  CreateDelegationInput,
  DelegationDto,
  GuardianTodayApi,
  TodaySnapshot,
} from '../api/types';
import { delegationChip, delegatePassPath } from '../lib/delegationChips';
import { Panel, StatusChip } from './StatusChip';
import { formatSchoolDateTime, resolveSchoolTimeZone } from '../lib/dateDisplay';
import { delegationOutcomeNote } from '../lib/pickupOutcome';
import { claimLinkFromCreate, CLAIM_ISSUED_INFO, CLAIM_NOT_RETURNED_INFO, type CreateClaimLink } from '../lib/claimLink';

export function DelegationPanel(props: {
  api: GuardianTodayApi | null;
  snapshot: TodaySnapshot | null;
  schoolDate: string;
  actionsDisabled: boolean;
  onRefreshToday: () => void;
}) {
  const { api, snapshot, schoolDate, actionsDisabled } = props;
  const [items, setItems] = useState<DelegationDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [delegateName, setDelegateName] = useState('Pat Delegate (demo)');
  const [delegateContact, setDelegateContact] = useState('+15555550100');
  const [studentId, setStudentId] = useState<string>(SEED_IDS.studentJordan);
  const [lastClaim, setLastClaim] = useState<CreateClaimLink | null>(null);

  const children = snapshot?.children.filter((c) => c.relationshipStatus === 'active') ?? [];

  const load = useCallback(async () => {
    if (!api?.listDelegations) {
      setError('Delegation APIs unavailable in this mode.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.listDelegations({ schoolDate });
      setItems(res.delegations);
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Failed to list delegations');
    } finally {
      setBusy(false);
    }
  }, [api, schoolDate]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate() {
    if (!api?.createDelegation || actionsDisabled) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setLastClaim(null);
    try {
      const now = Date.now();
      const input: CreateDelegationInput = {
        studentId,
        schoolDate,
        windowStart: new Date(now - 60 * 60 * 1000).toISOString(),
        windowEnd: new Date(now + 4 * 60 * 60 * 1000).toISOString(),
        delegateName,
        delegateContact,
        consentAcknowledged: true,
      };
      const created = await api.createDelegation(input);
      // P2-105b: the claim token exists only on the first 201; a replay omits it. Never fall back.
      const link = claimLinkFromCreate(created);
      setLastClaim(link);
      setInfo(link.kind === 'issued' ? CLAIM_ISSUED_INFO : CLAIM_NOT_RETURNED_INFO);
      await load();
      props.onRefreshToday();
    } catch (err) {
      setError(refusalNotice(err, 'Create failed'));
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(d: DelegationDto) {
    if (!api?.revokeDelegation || actionsDisabled) return;
    if (!window.confirm(`Revoke delegation for ${d.delegateName}?`)) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.revokeDelegation(d.delegationId, {
        expectedVersion: d.version,
        reason: 'Guardian revoked from ParentView (synthetic demo)',
      });
      if (res.revocationStatus === 'already_committed' || res.alreadyCommittedRelease) {
        setInfo(
          'Release already committed — show committed outcome + staff alert. Do not claim pickup was prevented.',
        );
      } else {
        setInfo('Revocation confirmed.');
      }
      await load();
      props.onRefreshToday();
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Revoke failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Delegations (Enhanced)" testId="delegation-panel">
      <p className="hint">
        P2-020b lifecycle: pending / failed / expired / revoked / completed(=consumed) + active.
        Create returns claimToken once, on the first 201 only (P2-020a / P2-105b). No live SMS. No bay UI.
      </p>
      {snapshot?.operatingMode === 'ENHANCED_SECURITY' ? (
        <StatusChip tone="ok" label="Enhanced Security Mode" />
      ) : (
        <StatusChip tone="warn" label="Standard session — temporary QR delegation may be unavailable" />
      )}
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

      <div className="card">
        <div className="card__title">Create temporary delegation</div>
        <label className="hint">
          Child{' '}
          <select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            data-testid="deleg-student"
          >
            {(children.length
              ? children
              : [{ studentId: SEED_IDS.studentJordan, displayName: 'Jordan (seed)' }]
            ).map((c) => (
              <option key={c.studentId} value={c.studentId}>
                {c.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="hint">
          Delegate name{' '}
          <input
            value={delegateName}
            onChange={(e) => setDelegateName(e.target.value)}
            data-testid="deleg-name"
          />
        </label>
        <label className="hint">
          Delegate contact{' '}
          <input
            value={delegateContact}
            onChange={(e) => setDelegateContact(e.target.value)}
            data-testid="deleg-contact"
          />
        </label>
        <div className="actions">
          <button
            type="button"
            className="chip chip--primary"
            disabled={busy || actionsDisabled || !api?.createDelegation}
            onClick={() => void onCreate()}
            data-testid="deleg-create"
          >
            Create delegation
          </button>
          <button type="button" className="chip" disabled={busy} onClick={() => void load()}>
            Refresh list
          </button>
        </div>
        {lastClaim?.kind === 'issued' ? (
          <p className="hint" data-testid="deleg-claim-link">
            Delegate pass (opaque): <code>{lastClaim.path}</code>
          </p>
        ) : null}
        {lastClaim?.kind === 'not-returned' ? (
          <p className="hint" data-testid="deleg-claim-unavailable">
            Claim link not shown again — issued only on the first create response.
          </p>
        ) : null}
      </div>

      <div className="card">
        <div className="card__title">Track / revoke</div>
        {items.length === 0 ? (
          <p className="hint">No delegations for this school date.</p>
        ) : (
          <ul className="list" data-testid="deleg-list">
            {items.map((d) => {
              const chip = delegationChip(d);
              const claim = d.claimToken ?? d.demoClaimToken;
              const exp = d.claimExpiresAt ?? d.expiresAt ?? d.windowEnd;
              const note = delegationOutcomeNote(d, children, schoolDate);
              return (
                <li key={d.delegationId} className="list__item">
                  <div className="card__row">
                    <strong>{d.delegateName}</strong>
                    <StatusChip tone={chip.tone} label={chip.label} testId={`deleg-chip-${chip.shorthand}`} />
                  </div>
                  <div className="hint">
                    state={d.state} · parentStatus={d.parentStatus ?? '—'} · ends{' '}
                    {formatSchoolDateTime(exp, resolveSchoolTimeZone(snapshot?.timezone).timeZone)}
                  </div>
                  {note ? (
                    <div className="hint" data-testid="deleg-outcome-note">
                      {note}
                    </div>
                  ) : null}
                  {claim ? (
                    <div className="hint">
                      Pass path: <code>{delegatePassPath(claim)}</code>
                    </div>
                  ) : null}
                  <div className="actions">
                    <button
                      type="button"
                      className="chip"
                      disabled={
                        busy ||
                        actionsDisabled ||
                        d.state === 'revoked' ||
                        d.state === 'expired' ||
                        d.state === 'consumed'
                      }
                      onClick={() => void onRevoke(d)}
                    >
                      Revoke
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Panel>
  );
}

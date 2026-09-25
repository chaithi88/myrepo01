'use client';

import { useCallback, useEffect, useState } from 'react';
import { SEED_IDS } from '../api/demoActors';
import { GuardianApiError } from '../api/errors';
import type { GuardianTodayApi, InvitationDto, TodaySnapshot } from '../api/types';
import { Panel, StatusChip } from './StatusChip';

type Phase =
  | 'demo-harness'
  | 'invite-deep-link'
  | 'auth-in-flight'
  | 'link-request'
  | 'school-rejected'
  | 'first-run'
  | 'zero-links'
  | 'pending-school';

export function OnboardingPanel(props: {
  api: GuardianTodayApi | null;
  snapshot: TodaySnapshot | null;
  actionsDisabled: boolean;
  onRefreshToday: () => void;
}) {
  const { api, snapshot } = props;
  const [phase, setPhase] = useState<Phase>('demo-harness');
  const [inviteToken, setInviteToken] = useState<string>(SEED_IDS.inviteAcceptTokenCaseyRiley);
  const [invites, setInvites] = useState<InvitationDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hasActiveLink = Boolean(snapshot?.children.some((c) => c.relationshipStatus === 'active'));
  const pendingOnly = Boolean(snapshot?.pendingLink);

  const loadInvites = useCallback(async () => {
    if (!api?.listInvitations) return;
    try {
      const res = await api.listInvitations();
      setInvites(res.invitations);
    } catch (err) {
      setError(err instanceof GuardianApiError ? err.message : 'Failed to list invitations');
    }
  }, [api]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  useEffect(() => {
    if (pendingOnly) setPhase('pending-school');
    else if (hasActiveLink) setPhase('first-run');
    else if (!hasActiveLink && invites.length === 0) setPhase('zero-links');
  }, [pendingOnly, hasActiveLink, invites.length]);

  async function onAcceptInvite() {
    if (!api?.acceptInvitation) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setPhase('auth-in-flight');
    try {
      const res = await api.acceptInvitation(inviteToken.trim());
      setInfo(
        res.accessGranted
          ? 'Invite accepted with access — unexpected until school approval on tip.'
          : 'Invite accepted — still pending school approval (SEC-013: accept ≠ access).',
      );
      setPhase('pending-school');
      await loadInvites();
      props.onRefreshToday();
    } catch (err) {
      const msg = err instanceof GuardianApiError ? err.message : 'Accept failed';
      setError(msg);
      if (err instanceof GuardianApiError && (err.status === 403 || err.status === 404)) {
        setPhase('school-rejected');
      }
    } finally {
      setBusy(false);
    }
  }

  async function onSelfLink() {
    if (!api?.requestSelfLink) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    setPhase('link-request');
    try {
      await api.requestSelfLink({
        studentId: SEED_IDS.studentJordan,
        verifiedEmail: 'avery.demo@example.invalid',
      });
      setInfo('Unexpected success — tip should require school review.');
    } catch (err) {
      const msg = err instanceof GuardianApiError ? err.message : 'Self-link denied';
      setInfo(
        `${msg} — verified channel ≠ guardianship (SEC-013). Ask school for an invitation.`,
      );
      setPhase('link-request');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Onboarding & linking" testId="onboarding-panel">
      <p className="hint">
        Design P2-020b G–M: product onboarding is school-issued invite / school-reviewed link — not
        the local demo actor picker (Sign-in stays labeled local-demo only).
      </p>
      <div className="actions" style={{ flexWrap: 'wrap' }}>
        <StatusChip tone="warn" label="Local demo actor picker ≠ product onboarding" />
        {phase === 'pending-school' ? <StatusChip tone="pending" label="Pending school approval" /> : null}
        {phase === 'first-run' && hasActiveLink ? (
          <StatusChip tone="ok" label="Approved link — use Today" />
        ) : null}
        {phase === 'zero-links' ? (
          <StatusChip tone="info" label="Signed in — zero invites / zero approved links" />
        ) : null}
        {phase === 'school-rejected' ? (
          <StatusChip tone="failed" label="School rejected / invite terminal" />
        ) : null}
        {phase === 'auth-in-flight' ? <StatusChip tone="pending" label="Auth channel in flight…" /> : null}
      </div>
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
        <div className="card__title">G. Invite deep-link accept (synthetic)</div>
        <label className="hint">
          Invite accept token{' '}
          <input
            value={inviteToken}
            onChange={(e) => setInviteToken(e.target.value)}
            aria-label="Invite accept token"
            data-testid="invite-token"
          />
        </label>
        <div className="actions">
          <button
            type="button"
            className="chip chip--primary"
            disabled={busy || props.actionsDisabled || !api?.acceptInvitation}
            onClick={() => void onAcceptInvite()}
            data-testid="invite-accept"
          >
            Accept invite
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card__title">I. School link request (no invite)</div>
        <p className="hint">Directory match alone never unlocks students.</p>
        <button
          type="button"
          className="chip"
          disabled={busy || !api?.requestSelfLink}
          onClick={() => void onSelfLink()}
          data-testid="self-link"
        >
          Request school-reviewed link
        </button>
      </div>

      <div className="card">
        <div className="card__title">Invitations (guardian-scoped)</div>
        {invites.length === 0 ? (
          <p className="hint">No invitations for this guardian.</p>
        ) : (
          <ul className="list">
            {invites.map((inv) => (
              <li key={inv.invitationId} className="list__item">
                <span>{inv.studentDisplayName ?? inv.studentId}</span>{' '}
                <StatusChip tone="pending" label={String(inv.state)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

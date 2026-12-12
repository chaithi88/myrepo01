import { useState } from 'react';
import { LiveHeader } from './LiveHeader.js';
import { ScreenStateBanner } from './ScreenStateBanner.js';
import type { useOpsWorkspace } from '../hooks/useOpsWorkspace.js';
import { ADMIN_SECTIONS, livePolicyLocked, type AdminSection } from '../lib/adminSections.js';
import { canAssignRoles } from '../lib/rccRoles.js';
import { AuditStrip } from './AuditStrip.js';
import { SYNTHETIC_EXCEPTION_COVER_USER_ID } from '../lib/exceptionAssign.js';
import { OAKRIDGE } from '../api/oakridge.js';
import { SessionClosePanel } from './SessionClosePanel.js';

type Ops = ReturnType<typeof useOpsWorkspace>;

export function AdminWorkspace(props: { ops: Ops }) {
  const { ops } = props;
  const [sectionId, setSectionId] = useState('roles');
  const section = ADMIN_SECTIONS.find((item) => item.id === sectionId) ?? ADMIN_SECTIONS[0]!;
  const locked = section.liveRestricted && livePolicyLocked(ops.session?.status);
  const canAssign = canAssignRoles(ops.roles);

  return (
    <div data-testid="rcc-admin">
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
        <div className="banner banner--error" role="alert">
          <span>Conflict · Reload. Configuration was not merged and the save will not replay.</span>
          <button type="button" onClick={() => void ops.refresh()}>
            Reload
          </button>
        </div>
      ) : null}
      <div className="ops-layout">
        <nav className="panel" aria-label="Admin sections">
          <h2>Admin</h2>
          <ul className="case-list">
            {ADMIN_SECTIONS.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="case-row"
                  aria-current={item.id === section.id ? 'true' : undefined}
                  onClick={() => setSectionId(item.id)}
                >
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section className="panel" aria-label={section.title}>
          <h2>{section.title}</h2>
          <p>{section.summary}</p>
          {locked ? (
            <p className="banner banner--denied" data-testid="live-policy-lock">
              Live session — pause and reconcile before changing this policy. This slice does not
              send a mode, custody, or capacity write. There is no one-click downgrade.
            </p>
          ) : null}
          <SectionBody section={section} ops={ops} canAssign={canAssign} locked={locked} />
          <h3>Preview and activation</h3>
          <p className="hint" data-testid="admin-preview">
            No configuration revision is activated from this slice. Activation time: not scheduled.
            Preview matches the read-only text above. Synthetic Oakridge only.
          </p>
          <h3>Audit strip</h3>
          {ops.auditApi === 'not_found' ? (
            <p className="banner banner--error" role="alert" data-testid="audit-not-found">
              {ops.serverAuditNote}
            </p>
          ) : ops.auditApi === 'denied' ? (
            <p className="banner banner--denied" role="alert" data-testid="audit-denied">
              {ops.serverAuditNote}
            </p>
          ) : ops.auditApi === 'ok' ? (
            <p className="hint">Server audit events loaded from GET /v1/audit-events.</p>
          ) : ops.serverAuditNote ? (
            <p className="hint">{ops.serverAuditNote}</p>
          ) : null}
          {ops.auditApi === 'not_found' ? null : <AuditStrip rows={ops.audit} />}
          <p className="hint">
            Application append-only audit is not tamper-proof against database administrators.
          </p>
          <SessionClosePanel
            roles={ops.roles}
            session={ops.session}
            cases={ops.cases}
            offline={ops.offline}
            disabled={ops.action.phase === 'pending' || ops.screenState === 'denied'}
            result={ops.sessionResult}
            remaining={ops.sessionRemaining}
            recon={ops.reconSnapshot}
            reconResult={ops.reconResult}
            onExitVisit={(request) => void ops.exitVisit(request)}
            onBeginClearing={(request) => void ops.beginBatchClearing(request)}
            onCloseBatch={(request) => void ops.closeBatch(request)}
            onRecordDisposition={(request) => void ops.recordDisposition(request)}
            onRevertDisposition={(request) => void ops.revertDisposition(request)}
            onCancelVisit={(request) => void ops.cancelVisit(request)}
            onDiscardBatch={(request) => void ops.discardBatch(request)}
            reconDetails={ops.reconDetails}
            onClose={(request) => void ops.closeSession(request)}
            onReopen={(request) => void ops.reopenSession(request)}
          />
          {ops.action.phase !== 'idle' ? (
            <p className="hint" data-testid="admin-action">
              {ops.action.phase}: {ops.action.label}
              {ops.action.detail ? ` — ${ops.action.detail}` : ''}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function SectionBody(props: {
  section: AdminSection;
  ops: Ops;
  canAssign: boolean;
  locked: boolean;
}) {
  if (props.section.id === 'roles') return <RolesSection ops={props.ops} canAssign={props.canAssign} />;
  if (props.section.id === 'timezone') {
    return (
      <p data-testid="timezone-gap">
        School timezone was not returned by /v1/me. This screen will not save the browser timezone
        as the school timezone.
      </p>
    );
  }
  if (props.section.id === 'future_mode') {
    const mode =
      props.ops.session?.mode === 'ENHANCED_SECURITY' ? 'Enhanced Security Mode' : 'Standard Mode';
    return (
      <p>
        Pinned mode (read-only): <strong>{props.ops.session ? mode : 'No session'}</strong>. Future
        mode edits are not sent.
      </p>
    );
  }
  if (props.section.id === 'edge') {
    return (
      <p data-testid="edge-no-actuation">
        No control to enable live signals. SIGNAL_ACTUATION_ENABLED stays false in this
        uncommissioned demo. Controller epoch is not editable.
      </p>
    );
  }
  if (props.section.id === 'relationships') {
    return (
      <p>Unaudited custody edits are not offered{props.locked ? ' while the session is live' : ''}.</p>
    );
  }
  if (props.section.id === 'devices' || props.section.id === 'vehicles' || props.section.id === 'templates' || props.section.id === 'jobs') {
    return <p className="hint">No rows (synthetic). The list API for this section is not in the first slice.</p>;
  }
  if (props.section.id === 'audit') {
    return <p>Use the audit strip. Export jobs are not implemented; nothing is downloaded.</p>;
  }
  return <p className="hint">Read-only placeholder. No save control for this section in the first slice.</p>;
}

function RolesSection(props: { ops: Ops; canAssign: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <div data-testid="admin-roles">
      <p>
        Signed actor {props.ops.me?.displayName ?? '…'} ({props.ops.me?.actorId ?? 'unknown'})
      </p>
      <p>
        Roles at this school:{' '}
        <strong data-testid="signed-roles">
          {props.ops.roles.length ? props.ops.roles.join(', ') : 'none'}
        </strong>
      </p>
      <p className="hint">
        Seeded Oakridge RCC ({OAKRIDGE.actorRcc}) stays rcc_operator and
        pickup_staff. This screen does not offer a local role switcher and does not grant
        exception_operator to that actor.
      </p>
      <p data-testid="assignment-target">
        Separate operator: <strong>{SYNTHETIC_EXCEPTION_COVER_USER_ID}</strong>. expectedVersion is
        that membership&apos;s version on GET /v1/me. It is not invented and it is not the Oak RCC id.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void props.ops.assignRole('exception_operator', reason);
        }}
      >
        <label>
          Reason for assigning exception_operator to the separate operator{' '}
          <input
            aria-label="Role assignment reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button type="submit" data-testid="assign-role" disabled={!props.canAssign} title={
          props.canAssign
            ? 'Posts /v1/memberships. Success requires a server audit.'
            : 'Only school_admin may assign roles. No request will be sent.'
        }>
          Assign exception_operator
        </button>
        {!props.canAssign ? (
          <p className="hint">Only school_admin may assign roles. No request will be sent.</p>
        ) : (
          <p className="hint">
            POST /v1/memberships. A 404 means the user or membership was not found at this
            school and leaves roles unchanged. It is not a successful assignment.
          </p>
        )}
      </form>
    </div>
  );
}

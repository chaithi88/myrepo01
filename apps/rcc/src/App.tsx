import { useEffect, useMemo, useState } from 'react';
import { SchoolDateNotice } from './components/SchoolDateNotice.js';
import { canOpenSession } from './lib/schoolDate.js';
import { AdminWorkspace } from './components/AdminWorkspace.js';
import { ExceptionsWorkspace } from './components/ExceptionsWorkspace.js';
import { WorkspaceNav } from './components/WorkspaceNav.js';
import { BatchCard } from './components/BatchCard.js';
import { ActionChip } from './components/ActionChip.js';
import { LiveHeader } from './components/LiveHeader.js';
import { ScreenStateBanner } from './components/ScreenStateBanner.js';
import { SignalPanel } from './components/SignalPanel.js';
import { VisitCard } from './components/VisitCard.js';
import { RosterDispositions } from './components/RosterDispositions.js';
import { useLiveWorkspace } from './hooks/useLiveWorkspace.js';
import type { LiveScreenState } from './lib/screenState.js';
import { visitQueueable } from './lib/eligibility.js';
import { useOpsWorkspace } from './hooks/useOpsWorkspace.js';
import { hashForWorkspace, workspaceFromHash, type WorkspaceId } from './lib/workspace.js';

function LiveWorkspace() {
  const live = useLiveWorkspace();
  const [selectedVisitIds, setSelectedVisitIds] = useState<string[]>([]);

  const queued = useMemo(() => live.visits.filter(visitQueueable), [live.visits]);
  const enhanced = live.session?.mode === 'ENHANCED_SECURITY';
  const muted = live.screenState === 'stale' || live.screenState === 'offline';

  const toggleVisit = (id: string) => {
    setSelectedVisitIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div data-testid="rcc-live">
      <LiveHeader
        schoolName={live.schoolName}
        session={live.session}
        me={live.me}
        healthOk={live.healthOk}
        offline={live.offline}
        modeChoice={live.modeChoice}
        onModeChoice={live.setModeChoice}
      />

      <ScreenStateBanner
        state={live.screenState}
        detail={live.error}
        onRefresh={() => void live.refresh()}
      />

      <div className="toolbar" style={{ padding: '0.75rem 1.25rem 0' }}>
        <ActionChip
          label="Open / start session"
          primary
          phase={live.action.label === 'open session' ? live.action.phase : 'idle'}
          onClick={() => void live.openAndStartSession()}
          disabled={!canOpenSession({ offline: live.offline, screenState: live.screenState, schoolDate: live.schoolDate })}
          title={live.schoolDate.ok ? `School date ${live.schoolDate.schoolDate} (${live.schoolDate.timeZone})` : live.schoolDate.message}
        />
        <SchoolDateNotice result={live.schoolDate} />
        <ActionChip
          label="Queue Oak Family A visit"
          phase={live.action.label === 'queue visit' ? live.action.phase : 'idle'}
          onClick={() => void live.queueSyntheticVisit()}
          disabled={!live.session || live.session.status !== 'active' || live.highImpactDisabled}
          title={
            !live.session || live.session.status !== 'active'
              ? 'Start an active session first'
              : undefined
          }
        />
        <ActionChip
          label="Create + lock batch"
          phase={live.action.label === 'create+lock batch' ? live.action.phase : 'idle'}
          onClick={() => void live.createAndLockBatch(selectedVisitIds)}
          disabled={live.highImpactDisabled || selectedVisitIds.length === 0 || !live.session}
          title={selectedVisitIds.length === 0 ? 'Select queued visit(s)' : undefined}
        />
        <ActionChip label="Refresh" onClick={() => void live.refresh()} />
        <ActionChip label="Demo denied (cross-school)" onClick={() => void live.demoDenied()} />
        <label className="hint">
          Force UI state:{' '}
          <select
            value={live.forced ?? ''}
            onChange={(e) => {
              const v = e.target.value as LiveScreenState | '';
              live.setForced(v === '' ? null : v);
            }}
            aria-label="Force screen state for demo"
          >
            <option value="">(auto)</option>
            <option value="normal">normal</option>
            <option value="stale">stale</option>
            <option value="error">error</option>
            <option value="denied">denied</option>
            <option value="offline">offline</option>
            <option value="loading">loading</option>
          </select>
        </label>
        {live.snapshotEtag ? (
          <span className="hint" title={live.snapshotEtag}>
            Snapshot etag set
          </span>
        ) : null}
        <span className="hint" data-testid="live-transport" title={live.generatedAt ?? ''}>
          Live: {live.liveTransport}
          {live.generatedAt ? ' · freshness clock set' : ''}
        </span>
        {live.action.phase !== 'idle' ? (
          <span className="hint">
            Last action: {live.action.label} → {live.action.phase}
            {live.action.detail ? ` (${live.action.detail})` : ''}
          </span>
        ) : null}
      </div>

      <main className={`live-body ${muted ? 'panel--muted' : ''}`}>
        <section className={`panel ${muted ? 'panel--muted' : ''}`}>
          <h2>Lane queue · {OAK_LANE}</h2>
          {live.screenState === 'loading' ? (
            <>
              <div className="skeleton" aria-hidden />
              <div className="skeleton" aria-hidden />
              <span className="hint">Loading</span>
            </>
          ) : queued.length === 0 && live.visits.length === 0 ? (
            <p className="hint">
              No visits yet. Queue a synthetic Oakridge visit after session start.
            </p>
          ) : (
            live.visits.map((v) => (
              <VisitCard
                key={v.visitId}
                visit={v}
                enhanced={enhanced}
                selected={selectedVisitIds.includes(v.visitId)}
                onToggle={() => toggleVisit(v.visitId)}
                dismissals={live.dismissals}
              />
            ))
          )}
        </section>

        <section className={`panel ${muted ? 'panel--muted' : ''}`}>
          <h2>Batches</h2>
          {live.screenState === 'loading' ? (
            <div className="skeleton" aria-hidden />
          ) : live.batches.length === 0 ? (
            <p className="hint">
              No batches for this session yet. Create + lock from selected queued visits.
              Batches load from <code>GET /v1/batches</code> / session snapshot (server-authoritative).
            </p>
          ) : (
            live.batches.map((b) => (
              <BatchCard
                key={b.batchId}
                batch={b}
                visits={live.visits}
                dismissals={live.dismissals}
                handoffBlocks={live.handoffBlocks}
                actionPhase={live.action.phase}
                highImpactDisabled={live.highImpactDisabled}
                onStage={() => void live.stageBatch(b)}
                onAuthorizeExit={() => void live.authorizeExit(b)}
                onHoldBatch={() => void live.holdBatch(b)}
                onHoldDismissal={(d) => void live.holdDismissal(d)}
                onRetainDismissal={(request) => void live.retainDismissal(request)}
                onReturnToClass={(request) => void live.returnToClass(request)}
                onAdvanceDismissal={(d, visitId) =>
                  void live.advanceDismissalToHandover(d, visitId)
                }
                onDemoStale={() => void live.demoStaleConflict(b)}
              />
            ))
          )}

          {live.screenState === 'loading' ? null : <RosterDispositions dismissals={live.dismissals} />}

          <SignalPanel
            requested={live.signalRequested}
            observed={live.signalObserved}
            lastCommand={live.lastSignal}
          />
        </section>
      </main>
    </div>
  );
}

const OAK_LANE = 'lane-1';


export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceId>(() =>
    typeof window === 'undefined' ? 'live' : workspaceFromHash(window.location.hash),
  );
  const ops = useOpsWorkspace();

  useEffect(() => {
    const onHash = () => setWorkspace(workspaceFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const select = (id: WorkspaceId) => {
    const next = hashForWorkspace(id);
    if (window.location.hash !== next) window.location.hash = next;
    setWorkspace(id);
  };

  return (
    <div className="app">
      <WorkspaceNav current={workspace} onSelect={select} />
      {workspace === 'live' ? <LiveWorkspace /> : null}
      {workspace === 'exceptions' ? <ExceptionsWorkspace ops={ops} /> : null}
      {workspace === 'admin' ? <AdminWorkspace ops={ops} /> : null}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudApiClient, CloudApiError, defaultConfigFromEnv } from '../api/client.js';
import { OAKRIDGE } from '../api/oakridge.js';
import type {
  ActionPhase,
  BatchDto,
  DismissalDto,
  MeResponse,
  OperatingMode,
  SessionDto,
  SignalCommandDto,
  VisitDto,
} from '../api/types.js';
import { forcedStateFromSearch, resolveScreenState, type LiveScreenState } from '../lib/screenState.js';

function todaySchoolDate(): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

export interface ActionStatus {
  phase: ActionPhase;
  label: string;
  detail?: string;
}

export function useLiveWorkspace() {
  const client = useMemo(() => new CloudApiClient(defaultConfigFromEnv()), []);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [healthOk, setHealthOk] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [session, setSession] = useState<SessionDto | null>(null);
  const [visits, setVisits] = useState<VisitDto[]>([]);
  const [batches, setBatches] = useState<BatchDto[]>([]);
  const [dismissals, setDismissals] = useState<DismissalDto[]>([]);
  const [snapshotEtag, setSnapshotEtag] = useState<string | null>(null);
  const [signalRequested, setSignalRequested] = useState<string | null>(null);
  const [signalObserved, setSignalObserved] = useState<string | null>(null);
  const [lastSignal, setLastSignal] = useState<SignalCommandDto | null>(null);
  const [action, setAction] = useState<ActionStatus>({ phase: 'idle', label: '' });
  const [modeChoice, setModeChoice] = useState<OperatingMode>('STANDARD');
  const [forced, setForced] = useState<LiveScreenState | null>(null);
  const hydrateGen = useRef(0);
  const etagRef = useRef<string | null>(null);

  useEffect(() => {
    setForced(forcedStateFromSearch(window.location.search));
  }, []);

  const screenState = resolveScreenState({
    loading,
    offline,
    denied,
    error: Boolean(error),
    stale,
    forced,
  });

  const highImpactDisabled = stale || offline || screenState === 'denied';

  const applyError = useCallback((err: unknown) => {
    if (err instanceof CloudApiError) {
      if (err.code === 'OFFLINE' || err.status === 0) {
        setOffline(true);
        setError(err.message);
        return;
      }
      if (err.isDenied) {
        setDenied(true);
        setError(`${err.code}: ${err.message}`);
        return;
      }
      if (err.isConflict) {
        setStale(true);
        setError(`Conflict ${err.code}: ${err.message}. Refresh before retrying.`);
        setAction({ phase: 'failed', label: 'version conflict', detail: err.message });
        return;
      }
      setError(`${err.code}: ${err.message}${err.retryable ? ' (retryable)' : ' (non-retryable)'}`);
      setAction({ phase: 'failed', label: err.code, detail: err.message });
      return;
    }
    setError(err instanceof Error ? err.message : 'Unknown error');
    setAction({ phase: 'failed', label: 'error' });
  }, []);

  const applySnapshot = useCallback(
    (snap: {
      session: SessionDto;
      visits: VisitDto[];
      batches: BatchDto[];
      dismissals: DismissalDto[];
      etag: string;
    }) => {
      setSession(snap.session);
      setVisits(snap.visits);
      setBatches(snap.batches);
      setDismissals(snap.dismissals);
      setSnapshotEtag(snap.etag);
      etagRef.current = snap.etag;
    },
    [],
  );

  /** Full hydrate: health + me + sessions; active session via snapshot (or empty). */
  const refresh = useCallback(async () => {
    const gen = ++hydrateGen.current;
    setLoading(true);
    setError(null);
    setDenied(false);
    setOffline(false);
    try {
      const health = await client.health();
      if (gen !== hydrateGen.current) return;
      setHealthOk(Boolean(health.ok));

      const meRes = await client.me();
      if (gen !== hydrateGen.current) return;
      setMe(meRes);

      const { sessions } = await client.listSessions();
      if (gen !== hydrateGen.current) return;
      const active =
        sessions.find((s) => s.status === 'active') ??
        sessions.find((s) => s.status === 'draft') ??
        sessions[0] ??
        null;

      if (active) {
        // Force full reconstruct (no If-None-Match) so Refresh always rebuilds committed state.
        const snap = await client.getSessionSnapshot(active.sessionId, null);
        if (gen !== hydrateGen.current) return;
        if (snap) {
          applySnapshot(snap);
        } else {
          setSession(active);
          setVisits([]);
          setBatches([]);
          setDismissals([]);
          setSnapshotEtag(null);
          etagRef.current = null;
        }
      } else {
        setSession(null);
        setVisits([]);
        setDismissals([]);
        setBatches([]);
        setSnapshotEtag(null);
        etagRef.current = null;
      }
      setStale(false);
      setSignalObserved(null);
      // Refresh reconstructs committed state; never replay mutations.
    } catch (err) {
      applyError(err);
    } finally {
      if (gen === hydrateGen.current) setLoading(false);
    }
  }, [applyError, applySnapshot, client]);

  /** Soft poll: If-None-Match; 304 keeps local; 200 with new etag marks stale (do not auto-apply). */
  const pollSnapshot = useCallback(async () => {
    const sid = session?.sessionId;
    if (!sid || loading || offline) return;
    try {
      const snap = await client.getSessionSnapshot(sid, etagRef.current);
      if (snap === null) {
        // 304 — view still current
        return;
      }
      if (etagRef.current && snap.etag !== etagRef.current) {
        setStale(true);
        setError(
          'View may be out of date (snapshot etag changed). Refresh before high-impact commits.',
        );
        // Keep last-known cards visible until Refresh reconstructs committed state.
        return;
      }
      // First etag capture (e.g. after open) without prior local tag
      applySnapshot(snap);
    } catch (err) {
      if (err instanceof CloudApiError && (err.code === 'OFFLINE' || err.isDenied)) {
        applyError(err);
      }
    }
  }, [applyError, applySnapshot, client, loading, offline, session?.sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll snapshot every 8s for etag / stale detection (SSE deferred).
  useEffect(() => {
    if (!session?.sessionId) return;
    const id = window.setInterval(() => {
      void pollSnapshot();
    }, 8000);
    return () => window.clearInterval(id);
  }, [pollSnapshot, session?.sessionId]);

  const runAction = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setAction({ phase: 'pending', label });
      setError(null);
      try {
        await fn();
        setAction({ phase: 'committed', label });
      } catch (err) {
        applyError(err);
      }
    },
    [applyError],
  );

  const reloadSessionLists = useCallback(
    async (sessionId: string) => {
      const snap = await client.getSessionSnapshot(sessionId, null);
      if (snap) applySnapshot(snap);
    },
    [applySnapshot, client],
  );

  const openAndStartSession = useCallback(async () => {
    await runAction('open session', async () => {
      const created = await client.createSession({
        schoolId: OAKRIDGE.schoolId,
        schoolDate: todaySchoolDate(),
        mode: modeChoice,
        policyRevision: 1,
      });
      const started = await client.startSession(created.sessionId, created.version);
      setSession(started);
      setBatches([]);
      setVisits([]);
      setDismissals([]);
      setSnapshotEtag(null);
      etagRef.current = null;
      await refresh();
    });
  }, [client, modeChoice, refresh, runAction]);

  const queueSyntheticVisit = useCallback(async () => {
    if (!session) return;
    await runAction('queue visit', async () => {
      await client.createVisit({
        sessionId: session.sessionId,
        laneId: OAKRIDGE.laneId,
        vehicleId: OAKRIDGE.vehicleId,
        studentIds: [OAKRIDGE.studentAlice],
        queueImmediately: true,
      });
      await reloadSessionLists(session.sessionId);
    });
  }, [client, reloadSessionLists, runAction, session]);

  const createAndLockBatch = useCallback(
    async (visitIds: string[]) => {
      if (!session || highImpactDisabled) return;
      await runAction('create+lock batch', async () => {
        const batch = await client.createBatch({
          sessionId: session.sessionId,
          laneId: OAKRIDGE.laneId,
          visitIds,
        });
        await client.lockBatch(batch.batchId, {
          expectedVersion: batch.version,
          physicalOrderConfirmed: true,
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const stageBatch = useCallback(
    async (batch: BatchDto, studentIds: string[]) => {
      if (!session || highImpactDisabled) return;
      await runAction('stage batch', async () => {
        await client.stageBatch(batch.batchId, {
          expectedVersion: batch.version,
          studentIds,
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const holdBatch = useCallback(
    async (batch: BatchDto, reason?: string) => {
      if (!session || highImpactDisabled) return;
      await runAction('hold batch', async () => {
        await client.holdBatch(batch.batchId, {
          expectedVersion: batch.version,
          reason: reason ?? 'RCC operator hold',
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const holdDismissal = useCallback(
    async (dismissal: DismissalDto, reason?: string) => {
      if (!session || highImpactDisabled) return;
      await runAction('hold student', async () => {
        await client.holdDismissal(dismissal.dismissalId, {
          expectedVersion: dismissal.version,
          reason: reason ?? 'RCC operator hold',
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const retainDismissal = useCallback(
    async (dismissal: DismissalDto) => {
      if (!session || highImpactDisabled) return;
      await runAction('retain student', async () => {
        await client.retainDismissal(dismissal.dismissalId, {
          expectedVersion: dismissal.version,
          reason: 'RCC retain — not collected via lane',
          responsibleStaffId: OAKRIDGE.actorRcc,
          safeDisposition: 'office_supervised',
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const advanceDismissalToHandover = useCallback(
    async (dismissal: DismissalDto, visitId: string) => {
      if (highImpactDisabled) return;
      await runAction('student handoff path', async () => {
        let d = dismissal;
        if (d.state === 'staging_requested') {
          d = await client.acknowledgeStaging(d.dismissalId, d.version);
        }
        if (d.state === 'staging_acknowledged') {
          d = await client.markReady(d.dismissalId, d.version);
        }
        if (d.state === 'ready_for_pickup') {
          d = await client.handoff(d.dismissalId, {
            expectedVersion: d.version,
            visitId,
          });
        }
        if (d.state === 'release_authorized' && d.releaseCommitId) {
          d = await client.confirmPhysicalHandoff(d.dismissalId, {
            expectedVersion: d.version,
            releaseCommitId: d.releaseCommitId,
          });
        }
        if (!session) return;
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const authorizeExit = useCallback(
    async (batch: BatchDto) => {
      if (!session || highImpactDisabled) return;
      await runAction('authorize exit', async () => {
        setSignalRequested('authorize_exit / exit_authorized');
        const res = await client.authorizeExit(batch.batchId, {
          expectedVersion: batch.version,
          staffMovementConfirmation: true,
        });
        setLastSignal(res.signalCommand);
        setSignalObserved(
          res.signalCommand.state === 'observed' ? 'exit_authorized' : 'unknown (no edge ack)',
        );
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  /** Demo: force stale by attempting mutation with wrong expectedVersion */
  const demoStaleConflict = useCallback(
    async (batch: BatchDto) => {
      await runAction('stale conflict demo', async () => {
        await client.lockBatch(batch.batchId, {
          expectedVersion: 0,
          physicalOrderConfirmed: true,
        });
      });
    },
    [client, runAction],
  );

  const demoDenied = useCallback(async () => {
    await runAction('denied demo', async () => {
      const bad = new CloudApiClient({
        baseUrl: client.baseUrl,
        actorId: OAKRIDGE.actorRcc,
        schoolId: '22222222-2222-4222-8222-222222222202',
      });
      await bad.me();
    });
  }, [client.baseUrl, runAction]);

  return {
    client,
    screenState,
    forced,
    setForced,
    loading,
    offline,
    denied,
    error,
    stale,
    healthOk,
    me,
    session,
    visits,
    batches,
    dismissals,
    snapshotEtag,
    signalRequested,
    signalObserved,
    lastSignal,
    action,
    modeChoice,
    setModeChoice,
    highImpactDisabled,
    refresh,
    pollSnapshot,
    openAndStartSession,
    queueSyntheticVisit,
    createAndLockBatch,
    stageBatch,
    holdBatch,
    holdDismissal,
    retainDismissal,
    advanceDismissalToHandover,
    authorizeExit,
    demoStaleConflict,
    demoDenied,
    schoolName: OAKRIDGE.schoolName,
  };
}

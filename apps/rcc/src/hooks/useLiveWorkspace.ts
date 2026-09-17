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

const BATCH_STORAGE_KEY = 'rg-rcc-batches-v1';

function todaySchoolDate(): string {
  // America/Chicago local date for synthetic session
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

function loadStoredBatches(sessionId: string | null): BatchDto[] {
  if (!sessionId || typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(BATCH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, BatchDto[]>;
    return parsed[sessionId] ?? [];
  } catch {
    return [];
  }
}

function storeBatches(sessionId: string, batches: BatchDto[]) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const raw = sessionStorage.getItem(BATCH_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, BatchDto[]>) : {};
    parsed[sessionId] = batches;
    sessionStorage.setItem(BATCH_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    /* ignore quota */
  }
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
  const [signalRequested, setSignalRequested] = useState<string | null>(null);
  const [signalObserved, setSignalObserved] = useState<string | null>(null);
  const [lastSignal, setLastSignal] = useState<SignalCommandDto | null>(null);
  const [action, setAction] = useState<ActionStatus>({ phase: 'idle', label: '' });
  const [modeChoice, setModeChoice] = useState<OperatingMode>('STANDARD');
  const [forced, setForced] = useState<LiveScreenState | null>(null);
  const hydrateGen = useRef(0);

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
      setSession(active);

      if (active) {
        const [v, d] = await Promise.all([
          client.listVisits(active.sessionId),
          client.listDismissals(active.sessionId),
        ]);
        if (gen !== hydrateGen.current) return;
        setVisits(v.visits);
        setDismissals(d.dismissals);
        const stored = loadStoredBatches(active.sessionId);
        setBatches(stored);
      } else {
        setVisits([]);
        setDismissals([]);
        setBatches([]);
      }
      setStale(false);
      setSignalObserved(null);
      // Refresh reconstructs committed state; never replay mutations.
    } catch (err) {
      applyError(err);
    } finally {
      if (gen === hydrateGen.current) setLoading(false);
    }
  }, [applyError, client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateBatches = useCallback((sessionId: string, next: BatchDto[]) => {
    setBatches(next);
    storeBatches(sessionId, next);
  }, []);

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
      updateBatches(started.sessionId, []);
      await refresh();
    });
  }, [client, modeChoice, refresh, runAction, updateBatches]);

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
      const v = await client.listVisits(session.sessionId);
      setVisits(v.visits);
      const d = await client.listDismissals(session.sessionId);
      setDismissals(d.dismissals);
    });
  }, [client, runAction, session]);

  const createAndLockBatch = useCallback(
    async (visitIds: string[]) => {
      if (!session || highImpactDisabled) return;
      await runAction('create+lock batch', async () => {
        const batch = await client.createBatch({
          sessionId: session.sessionId,
          laneId: OAKRIDGE.laneId,
          visitIds,
        });
        const locked = await client.lockBatch(batch.batchId, {
          expectedVersion: batch.version,
          physicalOrderConfirmed: true,
        });
        const next = [...batches.filter((b) => b.batchId !== locked.batchId), locked];
        updateBatches(session.sessionId, next);
        const v = await client.listVisits(session.sessionId);
        setVisits(v.visits);
      });
    },
    [batches, client, highImpactDisabled, runAction, session, updateBatches],
  );

  const stageBatch = useCallback(
    async (batch: BatchDto, studentIds: string[]) => {
      if (!session || highImpactDisabled) return;
      await runAction('stage batch', async () => {
        const res = await client.stageBatch(batch.batchId, {
          expectedVersion: batch.version,
          studentIds,
        });
        const next = batches.map((b) => (b.batchId === res.batch.batchId ? res.batch : b));
        updateBatches(session.sessionId, next);
        const d = await client.listDismissals(session.sessionId);
        setDismissals(d.dismissals);
      });
    },
    [batches, client, highImpactDisabled, runAction, session, updateBatches],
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
        const list = await client.listDismissals(session.sessionId);
        setDismissals(list.dismissals);
      });
    },
    [client, highImpactDisabled, runAction, session],
  );

  const authorizeExit = useCallback(
    async (batch: BatchDto) => {
      if (!session || highImpactDisabled) return;
      await runAction('authorize exit', async () => {
        setSignalRequested('authorize_exit / exit_authorized');
        // UI never writes observed signal — only shows API proposed command + local observed placeholder
        const res = await client.authorizeExit(batch.batchId, {
          expectedVersion: batch.version,
          staffMovementConfirmation: true,
        });
        const next = batches.map((b) => (b.batchId === res.batch.batchId ? res.batch : b));
        updateBatches(session.sessionId, next);
        setLastSignal(res.signalCommand);
        // Observed remains unknown until edge feedback; show mismatch vs requested intentionally
        setSignalObserved(res.signalCommand.state === 'observed' ? 'exit_authorized' : 'unknown (no edge ack)');
      });
    },
    [batches, client, highImpactDisabled, runAction, session, updateBatches],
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
        schoolId: '22222222-2222-4222-8222-222222222202', // Pine — cross-school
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
    signalRequested,
    signalObserved,
    lastSignal,
    action,
    modeChoice,
    setModeChoice,
    highImpactDisabled,
    refresh,
    openAndStartSession,
    queueSyntheticVisit,
    createAndLockBatch,
    stageBatch,
    advanceDismissalToHandover,
    authorizeExit,
    demoStaleConflict,
    demoDenied,
    schoolName: OAKRIDGE.schoolName,
  };
}

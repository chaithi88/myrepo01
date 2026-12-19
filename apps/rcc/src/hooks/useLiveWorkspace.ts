import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildDismissalHoldBody } from '../lib/holdBody.js';
import { buildRetainDismissalBody } from '../lib/retainBody.js';
import { explainCompetingSessionRefusal, isSessionStartRefusal } from '../lib/sessionStartRefusal.js';
import { planReturnToClass } from '../lib/returnToClass.js';
import { explainAlreadyConsumed, explainNetworkFailure, explainServerCode, isAlreadyConsumed, isAnswered409Refusal } from '../lib/serverCodes.js';
import { classifyLiveError } from '../lib/liveErrorClass.js';
import { resolveSchoolDate, schoolTimezoneFromServer } from '../lib/schoolDate.js';
import { explainStageError, isStageValidationError, planStageBatch } from '../lib/stageBatch.js';
import { HandoffVisitDisassociatedError, handoffOrBlock } from '../lib/handoffBlock.js';
import { CloudApiClient, CloudApiError, defaultConfigFromEnv } from '../api/client.js';
import { OAKRIDGE } from '../api/oakridge.js';
import type {
  ActionPhase,
  BatchDto,
  DismissalDto,
  MeResponse,
  OperatingMode,
  SessionDto,
  SessionSnapshotDto,
  SignalCommandDto,
  VisitDto,
} from '../api/types.js';
import {
  DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  shouldShowStaleBanner,
} from '../lib/freshness.js';
import { forcedStateFromSearch, liveHighImpactDisabled, resolveScreenState, type LiveScreenState } from '../lib/screenState.js';

export type LiveTransport = 'sse' | 'poll' | 'none';

export interface ActionStatus {
  phase: ActionPhase;
  label: string;
  detail?: string;
}

const SSE_RECONNECT_MAX = 3;
const POLL_FALLBACK_MS = 8_000;
const FRESHNESS_TICK_MS = 1_000;
const DEFAULT_HEARTBEAT_MS = 15_000;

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
  /** dismissalId → visible VISIT_DISASSOCIATED handoff refusal (P2-048c). */
  const [handoffBlocks, setHandoffBlocks] = useState<Record<string, string>>({});
  const [batches, setBatches] = useState<BatchDto[]>([]);
  const [dismissals, setDismissals] = useState<DismissalDto[]>([]);
  const [snapshotEtag, setSnapshotEtag] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [recommendedStaleAfterMs, setRecommendedStaleAfterMs] = useState(
    DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  );
  const [liveTransport, setLiveTransport] = useState<LiveTransport>('none');
  const [signalRequested, setSignalRequested] = useState<string | null>(null);
  const [signalObserved, setSignalObserved] = useState<string | null>(null);
  const [lastSignal, setLastSignal] = useState<SignalCommandDto | null>(null);
  const [action, setAction] = useState<ActionStatus>({ phase: 'idle', label: '' });
  const [modeChoice, setModeChoice] = useState<OperatingMode>('STANDARD');
  const [forced, setForced] = useState<LiveScreenState | null>(null);
  const hydrateGen = useRef(0);
  const etagRef = useRef<string | null>(null);
  const generatedAtRef = useRef<string | null>(null);
  const recommendedStaleRef = useRef(DEFAULT_RECOMMENDED_STALE_AFTER_MS);
  const heartbeatMsRef = useRef(DEFAULT_HEARTBEAT_MS);
  const lastSseActivityRef = useRef<number | null>(null);
  const sseDisconnectedRef = useRef(true);
  const [sseDisconnected, setSseDisconnected] = useState(true);
  const liveTransportRef = useRef<LiveTransport>('none');

  useEffect(() => {
    setForced(forcedStateFromSearch(window.location.search));
  }, []);

  const screenState = resolveScreenState({
    loading,
    offline,
    denied,
    error: Boolean(error) && !stale,
    stale,
    forced,
  });

  const highImpactDisabled = liveHighImpactDisabled({ stale, offline, screenState });

  const applyError = useCallback((err: unknown) => {
    // P2-096: one shared, tested classification (src/lib/liveErrorClass.ts).
    const kind = classifyLiveError(err);
    if (kind === 'handoff_disassociated' && err instanceof HandoffVisitDisassociatedError) {
      // Visit-observation disassociation at handoff (P2-048b). Not an exception resolution and
      // not a version conflict; no re-link workflow exists, so nothing is retried or offered.
      setError(err.message);
      setAction({ phase: 'failed', label: 'VISIT_DISASSOCIATED (handoff)', detail: err.message });
      return;
    }
    if (err instanceof CloudApiError) {
      if (kind === 'offline') {
        setOffline(true);
        setError(err.message);
        return;
      }
      if (kind === 'refusal') {
        // e.g. 409 VISIT_DISASSOCIATED from POST /v1/batches, /stage, /authorize-exit (P2-042d), or
        // P2-096: 403 AUTHORIZATION_INVALID / DRIVER_VERIFICATION_REQUIRED from the Enhanced handoff.
        // A refusal of one request, not a role denial: the screen does not switch to "denied".
        setError(explainServerCode(err.code, err.message));
        setAction({ phase: 'failed', label: err.code, detail: explainServerCode(err.code) });
        return;
      }
      if (kind === 'denied') {
        setDenied(true);
        setError(`${err.code}: ${err.message}`);
        return;
      }
      if (kind === 'conflict') {
        setStale(true);
        setError(
          `Conflict ${err.code}: ${err.message}. Refresh before retrying.`,
        );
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

  const applySnapshot = useCallback((snap: SessionSnapshotDto) => {
    setSession(snap.session);
    setVisits(snap.visits);
    setBatches(snap.batches);
    setDismissals(snap.dismissals);
    setSnapshotEtag(snap.etag);
    etagRef.current = snap.etag;
    setGeneratedAt(snap.generatedAt);
    generatedAtRef.current = snap.generatedAt;
    if (
      typeof snap.recommendedStaleAfterMs === 'number' &&
      Number.isFinite(snap.recommendedStaleAfterMs) &&
      snap.recommendedStaleAfterMs > 0
    ) {
      setRecommendedStaleAfterMs(snap.recommendedStaleAfterMs);
      recommendedStaleRef.current = snap.recommendedStaleAfterMs;
    }
  }, []);

  const markSseActivity = useCallback(() => {
    lastSseActivityRef.current = Date.now();
  }, []);

  const recomputeStale = useCallback(() => {
    const onSse = liveTransportRef.current === 'sse';
    const next = shouldShowStaleBanner({
      generatedAt: generatedAtRef.current,
      recommendedStaleAfterMs: recommendedStaleRef.current,
      // Poll fallback: age-only (graceful degrade). SSE path: disconnect / missed ping too.
      sseDisconnected: onSse && sseDisconnectedRef.current,
      lastSseActivityAtMs: onSse ? lastSseActivityRef.current : null,
      heartbeatIntervalMs: heartbeatMsRef.current,
    });
    setStale(next);
    if (next && onSse && sseDisconnectedRef.current) {
      setError((prev) =>
        prev?.includes('out of date') || prev?.includes('SSE')
          ? prev
          : 'View may be out of date (live stream disconnected or stale). Refresh before high-impact commits.',
      );
    }
  }, []);

  /** Full hydrate: health + me + sessions; active session via snapshot (force, no If-None-Match). */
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
          setGeneratedAt(null);
          generatedAtRef.current = null;
        }
      } else {
        setSession(null);
        setVisits([]);
        setDismissals([]);
        setBatches([]);
        setSnapshotEtag(null);
        etagRef.current = null;
        setGeneratedAt(null);
        generatedAtRef.current = null;
      }
      // Refresh reconstructs committed state; never replay mutations.
      // Optimistic: clear disconnect so age window covers SSE reconnect.
      sseDisconnectedRef.current = false;
      setSseDisconnected(false);
      setStale(false);
      setSignalObserved(null);
    } catch (err) {
      applyError(err);
    } finally {
      if (gen === hydrateGen.current) setLoading(false);
    }
  }, [applyError, applySnapshot, client]);

  /** Poll fallback: If-None-Match; 304 keeps local; 200 applies aggregate (graceful live degrade). */
  const pollSnapshot = useCallback(async () => {
    const sid = session?.sessionId;
    if (!sid || loading || offline) return;
    try {
      const snap = await client.getSessionSnapshot(sid, etagRef.current);
      if (snap === null) {
        // 304 — still current; bump activity so age alone is the freshness clock
        return;
      }
      applySnapshot(snap);
      // Poll path is not SSE; keep disconnected flag so age/disconnect stale still applies
      // but a fresh snapshot clears age-stale until recommended window elapses again.
      recomputeStale();
    } catch (err) {
      if (err instanceof CloudApiError && (err.code === 'OFFLINE' || err.isDenied)) {
        applyError(err);
      }
    }
  }, [applyError, applySnapshot, client, loading, offline, recomputeStale, session?.sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Freshness ticker: age of generatedAt + missed heartbeats / disconnect.
  useEffect(() => {
    const id = window.setInterval(() => {
      recomputeStale();
    }, FRESHNESS_TICK_MS);
    return () => window.clearInterval(id);
  }, [recomputeStale]);

  // Primary: SSE live stream; degrade to 8s snapshot poll after reconnect budget.
  useEffect(() => {
    const sessionId = session?.sessionId;
    if (!sessionId || loading) return;

    let cancelled = false;
    let currentAc: AbortController | null = null;
    let pollId: number | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;

    const stopPoll = () => {
      if (pollId != null) {
        window.clearInterval(pollId);
        pollId = null;
      }
    };

    const startPollFallback = () => {
      if (cancelled || pollId != null) return;
      liveTransportRef.current = 'poll';
      setLiveTransport('poll');
      sseDisconnectedRef.current = true;
      setSseDisconnected(true);
      recomputeStale();
      pollId = window.setInterval(() => {
        void pollSnapshot();
      }, POLL_FALLBACK_MS);
      void pollSnapshot();
    };

    const handleSseEvent = (event: string, data: string) => {
      markSseActivity();
      if (event === 'hello') {
        try {
          const hello = JSON.parse(data) as {
            recommendedStaleAfterMs?: number;
            heartbeatIntervalMs?: number;
          };
          if (
            typeof hello.recommendedStaleAfterMs === 'number' &&
            hello.recommendedStaleAfterMs > 0
          ) {
            recommendedStaleRef.current = hello.recommendedStaleAfterMs;
            setRecommendedStaleAfterMs(hello.recommendedStaleAfterMs);
          }
          if (typeof hello.heartbeatIntervalMs === 'number' && hello.heartbeatIntervalMs > 0) {
            heartbeatMsRef.current = hello.heartbeatIntervalMs;
          }
        } catch {
          /* ignore malformed hello */
        }
        return;
      }
      if (event === 'snapshot') {
        try {
          const snap = JSON.parse(data) as SessionSnapshotDto;
          applySnapshot(snap);
          sseDisconnectedRef.current = false;
          setSseDisconnected(false);
          setError(null);
          recomputeStale();
        } catch {
          /* ignore malformed snapshot */
        }
        return;
      }
      if (event === 'ping') {
        try {
          const ping = JSON.parse(data) as { recommendedStaleAfterMs?: number };
          if (
            typeof ping.recommendedStaleAfterMs === 'number' &&
            ping.recommendedStaleAfterMs > 0
          ) {
            recommendedStaleRef.current = ping.recommendedStaleAfterMs;
            setRecommendedStaleAfterMs(ping.recommendedStaleAfterMs);
          }
        } catch {
          /* ignore */
        }
        recomputeStale();
      }
    };

    const connect = async () => {
      if (cancelled) return;
      currentAc?.abort();
      currentAc = new AbortController();
      const signal = currentAc.signal;
      liveTransportRef.current = 'sse';
      setLiveTransport('sse');
      stopPoll();
      try {
        await client.openSessionEvents(sessionId, {
          signal,
          handlers: {
            onOpen: () => {
              reconnectAttempt = 0;
              markSseActivity();
              sseDisconnectedRef.current = false;
              setSseDisconnected(false);
            },
            onEvent: handleSseEvent,
          },
        });
        // Stream ended (server close / maxDuration / network)
        if (!cancelled && !signal.aborted) {
          sseDisconnectedRef.current = true;
          setSseDisconnected(true);
          recomputeStale();
          scheduleReconnect();
        }
      } catch {
        if (!cancelled && !signal.aborted) {
          sseDisconnectedRef.current = true;
          setSseDisconnected(true);
          recomputeStale();
          scheduleReconnect();
        }
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      if (reconnectAttempt >= SSE_RECONNECT_MAX) {
        startPollFallback();
        return;
      }
      const delay = Math.min(1_000 * 2 ** reconnectAttempt, 8_000);
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };

    void connect();

    return () => {
      cancelled = true;
      currentAc?.abort();
      stopPoll();
      if (reconnectTimer != null) window.clearTimeout(reconnectTimer);
      liveTransportRef.current = 'none';
      setLiveTransport('none');
      sseDisconnectedRef.current = true;
      setSseDisconnected(true);
    };
  }, [
    applySnapshot,
    client,
    loading,
    markSseActivity,
    pollSnapshot,
    recomputeStale,
    session?.sessionId,
  ]);

  /**
   * P2-118r2 (F2): a Live action that set "pending" always ends. applyError handles the screen
   * (offline banner, refusal, conflict, …); a network failure or aborted fetch (status 0 / OFFLINE),
   * which applyError reports only as "offline", also closes the action as failed with a readable
   * reason instead of leaving it pending. Call right after applyError(err).
   */
  const closeActionOnNetworkFailure = useCallback((label: string, err: unknown) => {
    if (classifyLiveError(err) === 'offline') {
      setAction({ phase: 'failed', label, detail: explainNetworkFailure(err instanceof Error ? err.message : undefined) });
    }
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
        closeActionOnNetworkFailure(label, err);
      }
    },
    [applyError, closeActionOnNetworkFailure],
  );

  const reloadSessionLists = useCallback(
    async (sessionId: string) => {
      const snap = await client.getSessionSnapshot(sessionId, null);
      if (snap) applySnapshot(snap);
    },
    [applySnapshot, client],
  );

  const openAndStartSession = useCallback(async () => {
    // P2-096: the school date comes from the server-reported school timezone only. Unknown
    // timezone ⇒ explicit unavailable state and nothing is sent (no guessed date).
    const today = resolveSchoolDate(schoolTimezoneFromServer(me, client.schoolId));
    if (!today.ok) {
      setError(`${today.code}: ${today.message}`);
      setAction({ phase: 'failed', label: 'open session', detail: today.message });
      return;
    }
    await runAction('open session', async () => {
      try {
        const created = await client.createSession({
          // Same school as the X-School-Id whose membership timezone produced schoolDate.
          schoolId: client.schoolId,
          schoolDate: today.schoolDate,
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
        setGeneratedAt(null);
        generatedAtRef.current = null;
        await refresh();
      } catch (err) {
        // P2-124: competing same-date session start refused (Backend P2-123d). Show refusal in
        // plain words and point to audited reopen — never offer a replacement session.
        if (
          err instanceof CloudApiError &&
          isSessionStartRefusal(err.status, err.code)
        ) {
          const text = explainCompetingSessionRefusal(err.code, err.serverMessage);
          setError(text);
          setAction({ phase: 'failed', label: err.code, detail: text });
          return;
        }
        throw err;
      }
    });
  }, [client, me, modeChoice, refresh, runAction, session]);

  const queueSyntheticVisit = useCallback(async () => {
    // P2-096: no write on stale/offline/denied data (the button is also disabled).
    if (!session || highImpactDisabled) return;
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
  }, [client, highImpactDisabled, reloadSessionLists, runAction, session]);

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
    async (batch: BatchDto) => {
      if (!session || highImpactDisabled) return;
      // P2-096f: students from the batch's visits, de-duplicated; an empty list is never sent.
      const plan = planStageBatch(batch, visits);
      if (!plan.send) {
        setError(`${plan.code}: ${plan.message}`);
        setAction({ phase: 'failed', label: 'stage batch', detail: plan.message });
        return;
      }
      setAction({ phase: 'pending', label: 'stage batch' });
      setError(null);
      try {
        await client.stageBatch(batch.batchId, plan.body);
        await reloadSessionLists(session.sessionId);
        setAction({ phase: 'committed', label: 'stage batch' });
      } catch (err) {
        if (err instanceof CloudApiError && isStageValidationError(err)) {
          // 422 VALIDATION (P2-103): a body refusal, not a role denial or a version conflict.
          const text = explainStageError(err);
          setError(text);
          setAction({ phase: 'failed', label: 'VALIDATION', detail: text });
          return;
        }
        applyError(err);
        closeActionOnNetworkFailure('stage batch', err);
      }
    },
    [applyError, client, closeActionOnNetworkFailure, highImpactDisabled, reloadSessionLists, session, visits],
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
    async (dismissal: DismissalDto, reason?: string, responsibleStaffId?: string | null) => {
      if (!session || highImpactDisabled) return;
      await runAction('hold student', async () => {
        const built = buildDismissalHoldBody({
          expectedVersion: dismissal.version,
          reason: reason ?? 'RCC operator hold',
          responsibleStaffId,
        });
        if (!built.ok) throw new Error(built.message);
        await client.holdDismissal(dismissal.dismissalId, built.body);
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const retainDismissal = useCallback(
    async (request: {
      dismissal: DismissalDto;
      reason: string;
      responsibleStaffId: string;
      safeDisposition: string;
    }) => {
      if (!session || highImpactDisabled) return;
      const built = buildRetainDismissalBody({
        expectedVersion: request.dismissal.version,
        reason: request.reason,
        responsibleStaffId: request.responsibleStaffId,
        safeDisposition: request.safeDisposition,
      });
      if (!built.ok) {
        setError(built.message);
        setAction({ phase: 'failed', label: 'retain student', detail: built.message });
        return;
      }
      await runAction('retain student', async () => {
        await client.retainDismissal(request.dismissal.dismissalId, built.body);
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, reloadSessionLists, runAction, session],
  );

  const returnToClass = useCallback(
    async (request: {
      dismissal: DismissalDto;
      reason: string;
      responsibleStaffId: string;
    }) => {
      if (!session || highImpactDisabled) return;
      const meRoles =
        me?.memberships.find((m) => m.schoolId === client.schoolId)?.roles ?? [];
      const plan = planReturnToClass({
        dismissal: request.dismissal,
        reason: request.reason,
        responsibleStaffId: request.responsibleStaffId,
        roles: meRoles,
      });
      if (!plan.send) {
        setError(plan.message);
        setAction({ phase: 'failed', label: 'return to class', detail: plan.message });
        return;
      }
      await runAction('return to class', async () => {
        const res = await client.returnToClass(request.dismissal.dismissalId, plan.body);
        // After success: prior release permission is invalid (contract).
        setError(null);
        setAction({
          phase: 'committed',
          label: 'return to class',
          detail: `releasePermissionInvalidated=${res.releasePermissionInvalidated}; state=${res.state}`,
        });
        await reloadSessionLists(session.sessionId);
      });
    },
    [client, highImpactDisabled, me, reloadSessionLists, runAction, session],
  );

  const advanceDismissalToHandover = useCallback(
    async (dismissal: DismissalDto, visitId: string) => {
      if (highImpactDisabled) return;
      await runAction('student handoff path', async () => {
        let d = dismissal;
        try {
          if (d.state === 'staging_requested') {
            d = await client.acknowledgeStaging(d.dismissalId, d.version);
          }
          if (d.state === 'staging_acknowledged') {
            d = await client.markReady(d.dismissalId, d.version);
          }
          if (d.state === 'ready_for_pickup') {
            // Enhanced Jordan seed: pass seeded verificationId when known; API also
            // accepts any visit verification. Consume ≠ this handoff mint.
            const verificationId =
              visitId === OAKRIDGE.visitOakEnhanced
                ? OAKRIDGE.verificationJordanEnhanced
                : undefined;
            try {
              d = await handoffOrBlock(client, d, visitId, verificationId);
            } catch (err) {
              if (err instanceof HandoffVisitDisassociatedError) {
                setHandoffBlocks((prev) => ({ ...prev, [err.dismissalId]: err.message }));
              }
              throw err;
            }
          }
          if (d.state === 'release_authorized' && d.releaseCommitId) {
            d = await client.confirmPhysicalHandoff(d.dismissalId, {
              expectedVersion: d.version,
              releaseCommitId: d.releaseCommitId,
            });
          }
        } catch (err) {
          // P2-118r: 409 ALREADY_CONSUMED (handoff or confirm-physical-handoff) is shown beside this
          // student as well as in the banner; applyError classifies it as a refusal (not a conflict).
          if (err instanceof CloudApiError && isAlreadyConsumed(err)) {
            setHandoffBlocks((prev) => ({ ...prev, [dismissal.dismissalId]: explainAlreadyConsumed(err.serverMessage) }));
          }
          // After a 409 refusal (e.g. INVALID_TRANSITION on a terminal visit) re-read the server state so
          // the screen shows what the server has now, next to the refusal. Read only: nothing is resent.
          if (isAnswered409Refusal(err) && session) {
            await reloadSessionLists(session.sessionId).catch(() => undefined);
          }
          throw err;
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
      // P2-096: no write on stale/offline/denied data (the button is also disabled).
      if (highImpactDisabled) return;
      await runAction('stale conflict demo', async () => {
        await client.lockBatch(batch.batchId, {
          expectedVersion: 0,
          physicalOrderConfirmed: true,
        });
      });
    },
    [client, highImpactDisabled, runAction],
  );

  const demoDenied = useCallback(async () => {
    await runAction('denied demo', async () => {
      const bad = new CloudApiClient({
        baseUrl: client.baseUrl,
        actorId: OAKRIDGE.actorRcc,
        schoolId: '22222222-2222-4222-8222-222222222202',
        // Reuse minted JWT; wrong school still yields 403 membership denial.
        accessToken: await client.getAccessToken(),
      });
      await bad.me();
    });
  }, [client, runAction]);

  return {
    handoffBlocks,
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
    generatedAt,
    recommendedStaleAfterMs,
    liveTransport,
    sseDisconnected,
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
    schoolDate: resolveSchoolDate(schoolTimezoneFromServer(me, client.schoolId)),
    queueSyntheticVisit,
    createAndLockBatch,
    stageBatch,
    holdBatch,
    holdDismissal,
    retainDismissal,
    returnToClass,
    advanceDismissalToHandover,
    authorizeExit,
    demoStaleConflict,
    demoDenied,
    schoolName: OAKRIDGE.schoolName,
  };
}

/**
 * Classroom / pickup live board: prefer SSE …/events, fall back to snapshot poll.
 * Freshness (data age / disconnect) is separate from VERSION_CONFLICT.
 * Session/actor changes clear the board before the next snapshot (no stale union).
 * Classroom assignment filtering is applied by the classroom page on this list.
 * When classroomId is set, snapshot, dismissal list, and SSE include that query
 * so a room switch replaces the payload instead of reading an unscoped union.
 * loadBoard false clears the list and does not query (CLASSROOM_REQUIRED / DENIED).
 * P2-050: explicit refresh() replaces rows outright; live poll/SSE snapshots use
 * reconcileDismissals so an older-version snapshot cannot regress a just-held row.
 * Hold reason / disposition are never cached client-side (see lib/holdDisplay).
 */
'use client';

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  authFromSession,
  ApiClientError,
  getSessionSnapshot,
  listDismissals,
  listVisits,
  openSessionEvents,
} from '@/lib/api';
import { applyActionDismissal, reconcileDismissals } from '@/lib/holdDisplay';
import {
  DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  shouldShowStaleBanner,
} from '@/lib/freshness';
import type {
  ActorSession,
  DismissalDto,
  LiveTransport,
  SessionSnapshotDto,
  VisitDto,
} from '@/lib/types';

const SSE_RECONNECT_MAX = 3;
const POLL_FALLBACK_MS = 8_000;
const FRESHNESS_TICK_MS = 1_000;
const DEFAULT_HEARTBEAT_MS = 15_000;

export type UseLiveBoardOptions = {
  actor: ActorSession | null;
  sessionId: string | null | undefined;
  /** When true, also load visits (pickup). */
  includeVisits?: boolean;
  online?: boolean;
  /** Authorized classroom query. Pickup omits this. */
  classroomId?: string | null;
  /** False: clear the board and skip snapshot/SSE (choice required or denied). */
  loadBoard?: boolean;
};

export type UseLiveBoardResult = {
  dismissals: DismissalDto[];
  visits: VisitDto[];
  loading: boolean;
  boardError: string | null;
  /** Live data freshness stale (age / SSE disconnect) — NOT VERSION_CONFLICT. */
  dataStale: boolean;
  liveTransport: LiveTransport;
  generatedAt: string | null;
  recommendedStaleAfterMs: number;
  lastSyncedAt: string | null;
  etag: string | null;
  refresh: () => Promise<void>;
  applyDismissal: (d: DismissalDto) => void;
  setDismissals: Dispatch<SetStateAction<DismissalDto[]>>;
  setBoardError: Dispatch<SetStateAction<string | null>>;
};

export function useLiveBoard(opts: UseLiveBoardOptions): UseLiveBoardResult {
  const { actor, sessionId, includeVisits = false, online = true } = opts;
  const classroomId = opts.classroomId?.trim() || null;
  const loadBoard = opts.loadBoard !== false;

  const [dismissals, setDismissals] = useState<DismissalDto[]>([]);
  const [visits, setVisits] = useState<VisitDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [dataStale, setDataStale] = useState(false);
  const [liveTransport, setLiveTransport] = useState<LiveTransport>('none');
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [recommendedStaleAfterMs, setRecommendedStaleAfterMs] = useState(
    DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [etag, setEtag] = useState<string | null>(null);

  const etagRef = useRef<string | null>(null);
  const generatedAtRef = useRef<string | null>(null);
  const recommendedStaleRef = useRef(DEFAULT_RECOMMENDED_STALE_AFTER_MS);
  const heartbeatMsRef = useRef(DEFAULT_HEARTBEAT_MS);
  const lastSseActivityRef = useRef<number | null>(null);
  const sseDisconnectedRef = useRef(true);
  const liveTransportRef = useRef<LiveTransport>('none');
  const hydrateGen = useRef(0);

  const applySnapshot = useCallback((snap: SessionSnapshotDto, live = false) => {
    const incoming = snap.dismissals ?? [];
    if (live) setDismissals((cur) => reconcileDismissals(cur, incoming));
    else setDismissals(incoming);
    if (includeVisits) setVisits(snap.visits ?? []);
    setEtag(snap.etag);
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
    setLastSyncedAt(new Date().toISOString());
  }, [includeVisits]);

  const recomputeStale = useCallback(() => {
    const onSse = liveTransportRef.current === 'sse';
    const next = shouldShowStaleBanner({
      generatedAt: generatedAtRef.current,
      recommendedStaleAfterMs: recommendedStaleRef.current,
      // Poll fallback: age-only. SSE path: disconnect / missed ping too.
      sseDisconnected: onSse && sseDisconnectedRef.current,
      lastSseActivityAtMs: onSse ? lastSseActivityRef.current : null,
      heartbeatIntervalMs: heartbeatMsRef.current,
    });
    setDataStale(next);
  }, []);

  const refresh = useCallback(async () => {
    if (!actor || !sessionId || !loadBoard) {
      setDismissals([]);
      setVisits([]);
      setLoading(false);
      if (!loadBoard) setBoardError(null);
      return;
    }
    const gen = ++hydrateGen.current;
    setLoading(true);
    setBoardError(null);
    try {
      const auth = authFromSession(actor);
      try {
        const snap = await getSessionSnapshot(auth, sessionId, { etag: null, classroomId });
        if (gen !== hydrateGen.current) return;
        if (snap) {
          applySnapshot(snap);
        } else {
          const dRes = await listDismissals(auth, sessionId, undefined, classroomId);
          if (gen !== hydrateGen.current) return;
          setDismissals(dRes.dismissals);
          if (includeVisits) {
            const vRes = await listVisits(auth, sessionId);
            if (gen !== hydrateGen.current) return;
            setVisits(vRes.visits);
          }
          const now = new Date().toISOString();
          setGeneratedAt(now);
          generatedAtRef.current = now;
          setLastSyncedAt(now);
        }
      } catch (snapErr) {
        if (snapErr instanceof ApiClientError && snapErr.status === 404) {
          const dRes = await listDismissals(auth, sessionId, undefined, classroomId);
          if (gen !== hydrateGen.current) return;
          setDismissals(dRes.dismissals);
          if (includeVisits) {
            const vRes = await listVisits(auth, sessionId);
            if (gen !== hydrateGen.current) return;
            setVisits(vRes.visits);
          }
          const now = new Date().toISOString();
          setGeneratedAt(now);
          generatedAtRef.current = now;
          setLastSyncedAt(now);
        } else {
          throw snapErr;
        }
      }
      sseDisconnectedRef.current = false;
      setDataStale(false);
    } catch (e) {
      const msg =
        e instanceof ApiClientError ? `${e.code}: ${e.message}` : 'Failed to load board';
      if (
        e instanceof ApiClientError &&
        (e.code === 'CLASSROOM_REQUIRED' || e.code === 'CLASSROOM_DENIED')
      ) {
        setDismissals([]);
        setVisits([]);
      }
      setBoardError(
        e instanceof ApiClientError && e.status === 403 ? `Denied — ${msg}` : msg,
      );
    } finally {
      if (gen === hydrateGen.current) setLoading(false);
    }
  }, [actor, sessionId, applySnapshot, includeVisits, classroomId, loadBoard]);

  const pollSnapshot = useCallback(async () => {
    if (!actor || !sessionId || !online || !loadBoard) return;
    try {
      const auth = authFromSession(actor);
      const snap = await getSessionSnapshot(auth, sessionId, {
        etag: etagRef.current,
        classroomId,
      });
      if (snap === null) return; // 304
      applySnapshot(snap, true);
      recomputeStale();
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 0 || err.status === 403)) {
        setBoardError(`${err.code}: ${err.message}`);
      }
    }
  }, [actor, sessionId, online, applySnapshot, recomputeStale, classroomId]);

  // Drop the previous session/actor board immediately so a reconnect or
  // session switch cannot paint stale rows while the next snapshot is in flight.
  useEffect(() => {
    setDismissals([]);
    setVisits([]);
    setGeneratedAt(null);
    generatedAtRef.current = null;
    setEtag(null);
    etagRef.current = null;
    setLoading(Boolean(actor && sessionId));
    void refresh();
  }, [refresh, actor, sessionId, classroomId, loadBoard]);

  useEffect(() => {
    const id = window.setInterval(() => recomputeStale(), FRESHNESS_TICK_MS);
    return () => window.clearInterval(id);
  }, [recomputeStale]);

  useEffect(() => {
    if (!actor || !sessionId || !online || !loadBoard) return;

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
      recomputeStale();
      pollId = window.setInterval(() => {
        void pollSnapshot();
      }, POLL_FALLBACK_MS);
      void pollSnapshot();
    };

    const markSseActivity = () => {
      lastSseActivityRef.current = Date.now();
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
          /* ignore */
        }
        return;
      }
      if (event === 'snapshot') {
        try {
          const snap = JSON.parse(data) as SessionSnapshotDto;
          applySnapshot(snap, true);
          sseDisconnectedRef.current = false;
          setBoardError(null);
          recomputeStale();
        } catch {
          /* ignore */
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

    const connect = async () => {
      if (cancelled) return;
      currentAc?.abort();
      currentAc = new AbortController();
      const signal = currentAc.signal;
      liveTransportRef.current = 'sse';
      setLiveTransport('sse');
      stopPoll();
      try {
        const auth = authFromSession(actor);
        await openSessionEvents(auth, sessionId, {
          signal,
          query: classroomId ? { classroomId } : undefined,
          handlers: {
            onOpen: () => {
              reconnectAttempt = 0;
              markSseActivity();
              sseDisconnectedRef.current = false;
            },
            onEvent: handleSseEvent,
          },
        });
        if (!cancelled && !signal.aborted) {
          sseDisconnectedRef.current = true;
          recomputeStale();
          scheduleReconnect();
        }
      } catch {
        if (!cancelled && !signal.aborted) {
          sseDisconnectedRef.current = true;
          recomputeStale();
          scheduleReconnect();
        }
      }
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
    };
  }, [actor, sessionId, online, applySnapshot, pollSnapshot, recomputeStale, classroomId, loadBoard]);

  const applyDismissal = useCallback((updated: DismissalDto) => {
    setDismissals((list) => applyActionDismissal(list, updated));
  }, []);

  return {
    dismissals,
    visits,
    loading,
    boardError,
    dataStale,
    liveTransport,
    generatedAt,
    recommendedStaleAfterMs,
    lastSyncedAt,
    etag,
    refresh,
    applyDismissal,
    setDismissals,
    setBoardError,
  };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createGuardianApi, type ApiMode } from '../api/client.js';
import { GuardianApiError } from '../api/errors.js';
import { SYNTHETIC_IDS } from '../api/syntheticSeed.js';
import type { GuardianMe, GuardianTodayApi, TodaySnapshot } from '../api/types.js';
import {
  consequentialActionsDisabled,
  forcedStateFromSearch,
  resolveScreenState,
  type ParentScreenState,
} from '../lib/screenState.js';
import { resolveTodayContent } from '../lib/todayViewModel.js';

const STALE_AFTER_MS = 45_000;

export function useTodayView() {
  const [apiMode, setApiMode] = useState<ApiMode>(
    () => (import.meta.env.VITE_API_MODE === 'cloud' ? 'cloud' : 'synthetic'),
  );
  const [actorId, setActorId] = useState(
    () => import.meta.env.VITE_ACTOR_ID ?? SYNTHETIC_IDS.guardianAvery,
  );
  const [schoolId, setSchoolId] = useState(
    () => import.meta.env.VITE_SCHOOL_ID ?? SYNTHETIC_IDS.schoolHarbor,
  );
  const [signedIn, setSignedIn] = useState(false);
  const [me, setMe] = useState<GuardianMe | null>(null);
  const [snapshot, setSnapshot] = useState<TodaySnapshot | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [forced, setForced] = useState<ParentScreenState | null>(() =>
    typeof window !== 'undefined' ? forcedStateFromSearch(window.location.search) : null,
  );
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const apiRef = useRef<GuardianTodayApi | null>(null);

  const rebuildApi = useCallback(() => {
    apiRef.current = createGuardianApi({
      mode: apiMode,
      config: { actorId, schoolId },
    });
  }, [apiMode, actorId, schoolId]);

  useEffect(() => {
    rebuildApi();
  }, [rebuildApi]);

  const hydrate = useCallback(
    async (opts?: { force?: boolean }) => {
      if (!apiRef.current) rebuildApi();
      const api = apiRef.current;
      if (!api) return;

      setLoading(true);
      setError(null);
      setDenied(false);
      setOffline(false);

      try {
        const nextMe = await api.getMe();
        setMe(nextMe);

        const preferredSchool =
          nextMe.schools.find((s) => s.schoolId === schoolId)?.schoolId ??
          nextMe.schools[0]?.schoolId ??
          schoolId;

        if (preferredSchool !== schoolId) {
          setSchoolId(preferredSchool);
        }

        if (nextMe.schools.length === 0) {
          setDenied(true);
          setSnapshot(null);
          setEtag(null);
          setSignedIn(true);
          setLoading(false);
          return;
        }

        const snap = await api.getToday(preferredSchool, {
          etag: opts?.force ? null : etag,
        });
        if (snap) {
          setSnapshot(snap);
          setEtag(snap.etag);
          setLastFetchedAt(Date.now());
          setStale(false);
        }
        setSignedIn(true);
      } catch (err) {
        if (err instanceof GuardianApiError) {
          if (err.isOffline) {
            setOffline(true);
            setError(err.message);
          } else if (err.isDenied) {
            setDenied(true);
            setSnapshot(null);
            setError(err.message);
            setSignedIn(true);
          } else {
            setError(err.message);
          }
        } else {
          setError(err instanceof Error ? err.message : 'Unknown error');
        }
      } finally {
        setLoading(false);
      }
    },
    [etag, rebuildApi, schoolId],
  );

  const signIn = useCallback(async () => {
    setSignedIn(false);
    setSnapshot(null);
    setEtag(null);
    setMe(null);
    await hydrate({ force: true });
  }, [hydrate]);

  const signOut = useCallback(() => {
    setSignedIn(false);
    setMe(null);
    setSnapshot(null);
    setEtag(null);
    setDenied(false);
    setError(null);
    setStale(false);
    setOffline(false);
  }, []);

  const refresh = useCallback(async () => {
    await hydrate({ force: true });
  }, [hydrate]);

  // Stale timer: mark stale if snapshot ages past threshold (demo freshness).
  useEffect(() => {
    if (!lastFetchedAt || !signedIn) return;
    const id = window.setInterval(() => {
      if (Date.now() - lastFetchedAt > STALE_AFTER_MS) {
        setStale(true);
      }
    }, 5_000);
    return () => window.clearInterval(id);
  }, [lastFetchedAt, signedIn]);

  // Demo: allow marking stale immediately.
  const markStale = useCallback(() => setStale(true), []);

  const screenState = useMemo(
    () =>
      resolveScreenState({
        loading,
        offline,
        denied,
        error: Boolean(error) && !denied && !offline,
        stale,
        forced,
      }),
    [loading, offline, denied, error, stale, forced],
  );

  const contentKind = useMemo(
    () => resolveTodayContent({ screenState, snapshot }),
    [screenState, snapshot],
  );

  const highImpactDisabled = consequentialActionsDisabled(screenState);

  return {
    apiMode,
    setApiMode,
    actorId,
    setActorId,
    schoolId,
    setSchoolId,
    signedIn,
    me,
    snapshot,
    screenState,
    contentKind,
    error,
    forced,
    setForced,
    highImpactDisabled,
    signIn,
    signOut,
    refresh,
    markStale,
    lastFetchedAt,
  };
}

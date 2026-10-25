'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createGuardianApi, type ApiMode } from '../api/client';
import { SEED_IDS } from '../api/demoActors';
import { GuardianApiError } from '../api/errors';
import type { GuardianMe, GuardianTodayApi, TodaySnapshot } from '../api/types';
import {
  clearLocalDemoSession,
  loadLocalDemoSession,
  saveLocalDemoSession,
} from '../lib/sessionStore';
import {
  consequentialActionsDisabled,
  forcedStateFromSearch,
  resolveScreenState,
  type ParentScreenState,
} from '../lib/screenState';
import { resolveTodayContent } from '../lib/todayViewModel';
import { systemClock, type Clock, type SchoolDateSource } from '../lib/schoolDate';
import { loadTodayForSchoolDate } from '../lib/todayLoad';

const STALE_AFTER_MS = 45_000;

export function useTodayView(opts?: { clock?: Clock }) {
  // P2-095: injectable clock (tests); production uses the system clock.
  const clockRef = useRef<Clock>(opts?.clock ?? systemClock);
  const [apiMode, setApiMode] = useState<ApiMode>(() => {
    const raw = process.env.NEXT_PUBLIC_API_MODE;
    if (raw === 'cloud' || raw === 'synthetic') return raw;
    return 'auto';
  });
  const [actorId, setActorId] = useState(
    () => process.env.NEXT_PUBLIC_ACTOR_ID ?? SEED_IDS.guardianAvery,
  );
  const [schoolId, setSchoolId] = useState(
    () => process.env.NEXT_PUBLIC_SCHOOL_ID ?? SEED_IDS.schoolOak,
  );
  // P2-095: no seeded / env / fixed default. `selectedDate` is only what the guardian picks;
  // `schoolDate` is resolved per load (today in the school time zone) or null = unavailable.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [schoolDate, setResolvedSchoolDate] = useState<string | null>(null);
  const [schoolDateSource, setSchoolDateSource] = useState<SchoolDateSource>('unavailable');
  const [signedIn, setSignedIn] = useState(false);
  const [me, setMe] = useState<GuardianMe | null>(null);
  const [snapshot, setSnapshot] = useState<TodaySnapshot | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [forced, setForced] = useState<ParentScreenState | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [resolvedMode, setResolvedMode] = useState<'cloud' | 'synthetic'>('cloud');
  const [autoFellBack, setAutoFellBack] = useState(false);
  const apiRef = useRef<GuardianTodayApi | null>(null);
  const [api, setApi] = useState<GuardianTodayApi | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setForced(forcedStateFromSearch(window.location.search));
    const saved = loadLocalDemoSession();
    if (saved) {
      setActorId(saved.actorId);
      setSchoolId(saved.schoolId);
    }
  }, []);

  const rebuildApi = useCallback(async () => {
    const { api, resolvedMode: rm, autoFellBack: fb } = await createGuardianApi({
      mode: apiMode,
      config: { actorId, schoolId, schoolDate: null, clock: clockRef.current },
    });
    apiRef.current = api;
    setApi(api);
    setResolvedMode(rm);
    setAutoFellBack(fb);
    return api;
  }, [apiMode, actorId, schoolId]);

  const hydrate = useCallback(
    async (opts?: { force?: boolean }) => {
      setLoading(true);
      setError(null);
      setDenied(false);
      setOffline(false);

      try {
        const api = await rebuildApi();
        const nextMe = await api.getMe();
        setMe(nextMe);

        const preferredSchool =
          nextMe.schools.find((s) => s.schoolId === schoolId)?.schoolId ??
          nextMe.schools[0]?.schoolId ??
          schoolId;

        if (nextMe.schools.length === 0) {
          setDenied(true);
          setSnapshot(null);
          setEtag(null);
          setSignedIn(true);
          saveLocalDemoSession({ actorId, schoolId });
          return;
        }

        if (preferredSchool !== schoolId) {
          setSchoolId(preferredSchool);
        }

        const meTz =
          nextMe.schools.find((s) => s.schoolId === preferredSchool)?.timezone ?? null;
        const loaded = await loadTodayForSchoolDate({
          api,
          schoolId: preferredSchool,
          meTimeZone: meTz,
          selectedDate,
          etag: opts?.force ? null : etag,
          clock: clockRef.current,
        });
        const snap = loaded.snapshot;
        if (snap || loaded.source !== 'unavailable') {
          setResolvedSchoolDate(loaded.schoolDate);
          setSchoolDateSource(loaded.source);
        }
        if (snap) {
          setSnapshot(snap);
          setEtag(snap.etag);
          setLastFetchedAt(Date.now());
          setStale(false);
        }
        setSignedIn(true);
        saveLocalDemoSession({ actorId, schoolId: preferredSchool });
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
            saveLocalDemoSession({ actorId, schoolId });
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
    [actorId, etag, rebuildApi, selectedDate, schoolId],
  );

  const signIn = useCallback(async () => {
    setSignedIn(false);
    setSnapshot(null);
    setEtag(null);
    setMe(null);
    await hydrate({ force: true });
  }, [hydrate]);

  const signOut = useCallback(() => {
    clearLocalDemoSession();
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

  useEffect(() => {
    if (!lastFetchedAt || !signedIn) return;
    const id = window.setInterval(() => {
      if (Date.now() - lastFetchedAt > STALE_AFTER_MS) setStale(true);
    }, 5_000);
    return () => window.clearInterval(id);
  }, [lastFetchedAt, signedIn]);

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

  return {
    api,
    apiMode,
    setApiMode,
    resolvedMode,
    autoFellBack,
    actorId,
    setActorId,
    schoolId,
    setSchoolId,
    schoolDate,
    schoolDateSource,
    selectedDate,
    setSchoolDate: (d: string) => setSelectedDate(d || null),
    signedIn,
    me,
    snapshot,
    screenState,
    contentKind,
    error,
    forced,
    setForced,
    highImpactDisabled: consequentialActionsDisabled(screenState),
    signIn,
    signOut,
    refresh,
    markStale,
  };
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createDelegateApi, readApiMode, readConfigFromEnv } from '../api/client';
import { DelegateApiError } from '../api/errors';
import type { DelegatePassApi, DelegatePassSnapshot } from '../api/types';
import { renewDelayMs } from '../lib/presentationSchedule';
import { resolveScreenState, type DelegateScreenState } from '../lib/screenState';

export function useDelegatePass(claimToken: string) {
  const [snapshot, setSnapshot] = useState<DelegatePassSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [modeBanner, setModeBanner] = useState<string | null>(null);
  const [resolvedMode, setResolvedMode] = useState<'cloud' | 'synthetic' | null>(null);
  const apiRef = useRef<DelegatePassApi | null>(null);
  const tokenRef = useRef(claimToken);

  tokenRef.current = claimToken;

  const screenState: DelegateScreenState = resolveScreenState({
    loading,
    offline,
    error: Boolean(error),
    stale,
    outcome: snapshot?.outcome ?? null,
  });

  const ensureApi = useCallback(async () => {
    if (apiRef.current) return apiRef.current;
    const created = await createDelegateApi(readApiMode(), readConfigFromEnv());
    apiRef.current = created.api;
    setResolvedMode(created.resolvedMode);
    setModeBanner(created.banner);
    return created.api;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOffline(false);
    try {
      const api = await ensureApi();
      const snap = await api.resolveClaim(tokenRef.current);
      if (tokenRef.current !== claimToken) return;
      setSnapshot(snap);
      setStale(false);
    } catch (err) {
      if (err instanceof DelegateApiError && (err.code === 'OFFLINE' || err.status === 0)) {
        setOffline(true);
        setError(err.message);
      } else if (err instanceof DelegateApiError && err.code === 'RATE_LIMITED') {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load pass');
      }
    } finally {
      setLoading(false);
    }
  }, [claimToken, ensureApi]);

  const renew = useCallback(async () => {
    if (!snapshot?.presentation || snapshot.outcome !== 'eligible') return;
    try {
      const api = await ensureApi();
      const snap = await api.renewPresentation(
        tokenRef.current,
        snapshot.presentation.opaqueToken,
      );
      setSnapshot(snap);
      setStale(false);
      setError(null);
      setOffline(false);
    } catch (err) {
      if (err instanceof DelegateApiError && (err.code === 'OFFLINE' || err.status === 0)) {
        setOffline(true);
      } else if (err instanceof DelegateApiError && err.code === 'ACCESS_NOT_APPROVED') {
        // Drive UI back to approve-before-mint — do not silently keep a dead QR.
        setError(err.message);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                presentation: null,
                accessApproved: false,
                childLabel: null,
              }
            : prev,
        );
      } else if (err instanceof DelegateApiError && err.code === 'RATE_LIMITED') {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Renew failed');
        // Do not keep a dead QR looking live
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                presentation: null,
                outcome: prev.outcome === 'eligible' ? 'unavailable' : prev.outcome,
              }
            : prev,
        );
      }
    }
  }, [ensureApi, snapshot]);

  const approveAccess = useCallback(async () => {
    try {
      setError(null);
      const api = await ensureApi();
      const snap = await api.approveAccessStep(tokenRef.current);
      setSnapshot(snap);
    } catch (err) {
      if (err instanceof DelegateApiError && err.code === 'RATE_LIMITED') {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Access step failed');
      }
    }
  }, [ensureApi]);

  const markStale = useCallback(() => setStale(true), []);

  useEffect(() => {
    void load();
  }, [load]);

  // Visibility: mark stale when returning after long background
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') markStale();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [markStale]);

  // Auto-renew while eligible with a live presentation
  useEffect(() => {
    if (offline || stale) return;
    if (!snapshot?.presentation || snapshot.outcome !== 'eligible') return;
    const delay = renewDelayMs(snapshot.presentation.expiresAt);
    const id = window.setTimeout(() => {
      void renew();
    }, delay);
    return () => window.clearTimeout(id);
  }, [snapshot, renew, offline, stale]);

  return {
    snapshot,
    loading,
    offline,
    error,
    stale,
    screenState,
    modeBanner,
    resolvedMode,
    refresh: load,
    renew,
    approveAccess,
    markStale,
  };
}

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { rolesToWorkspaces } from '@/lib/actors';
import { authFromSession, getHealth, getMe, listSessions } from '@/lib/api';
import { assignmentsFromMembership } from '@/lib/classroom-assignments';
import { mintDemoToken } from '@/lib/mintDemoToken';
import {
  clearStaffSession,
  loadActiveSessionId,
  loadActor,
  loadWorkspace,
  saveActiveSessionId,
  saveActor,
  saveWorkspace,
} from '@/lib/session-store';
import type {
  ActorSession,
  ConnectionStatus,
  OperatingMode,
  SessionDto,
  WorkspaceRole,
} from '@/lib/types';

interface StaffContextValue {
  actor: ActorSession | null;
  setActor: (a: ActorSession | null) => void;
  workspace: WorkspaceRole | null;
  setWorkspace: (w: WorkspaceRole) => void;
  workspaces: WorkspaceRole[];
  sessions: SessionDto[];
  activeSession: SessionDto | null;
  setActiveSessionId: (id: string | null) => void;
  mode: OperatingMode | null;
  connection: ConnectionStatus;
  lastSyncedAt: string | null;
  refreshSessions: () => Promise<void>;
  signOut: () => void;
  loading: boolean;
  error: string | null;
}

const StaffContext = createContext<StaffContextValue | null>(null);

export function StaffProvider({ children }: { children: ReactNode }) {
  const [actor, setActorState] = useState<ActorSession | null>(null);
  const [workspace, setWorkspaceState] = useState<WorkspaceRole | null>(null);
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [activeSessionId, setActiveSessionIdState] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>('unknown');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = loadActor();
      if (stored && !stored.accessToken) {
        // Legacy session without JWT — remint LOCAL DEMO token so restore works post P2-018.
        try {
          stored.accessToken = await mintDemoToken(stored.actorId);
          saveActor(stored);
        } catch {
          clearStaffSession();
          if (!cancelled) {
            setActorState(null);
            setWorkspaceState(null);
            setActiveSessionIdState(null);
            setLoading(false);
          }
          return;
        }
      }
      if (stored?.accessToken && !Array.isArray(stored.classroomAssignments)) {
        try {
          const me = await getMe(authFromSession(stored));
          const membership =
            me.memberships.find((m) => m.schoolId === stored.schoolId) ?? me.memberships[0];
          stored.classroomAssignments = assignmentsFromMembership(membership).map((a) => ({
            classroomId: a.classroomId,
          }));
          saveActor(stored);
        } catch {
          // Fail closed: do not invent a seed roster. Classroom board stays hidden.
        }
      }
      if (!cancelled) {
        setActorState(stored);
        setWorkspaceState(loadWorkspace());
        setActiveSessionIdState(loadActiveSessionId());
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const workspaces = useMemo(
    () => (actor ? rolesToWorkspaces(actor.roles) : []),
    [actor],
  );

  const setActor = useCallback((a: ActorSession | null) => {
    saveActor(a);
    setActorState(a);
    if (a) {
      const ws = rolesToWorkspaces(a.roles);
      const next = ws[0] ?? null;
      saveWorkspace(next);
      setWorkspaceState(next);
    } else {
      saveWorkspace(null);
      setWorkspaceState(null);
    }
  }, []);

  const setWorkspace = useCallback((w: WorkspaceRole) => {
    saveWorkspace(w);
    setWorkspaceState(w);
  }, []);

  const setActiveSessionId = useCallback((id: string | null) => {
    saveActiveSessionId(id);
    setActiveSessionIdState(id);
  }, []);

  const signOut = useCallback(() => {
    clearStaffSession();
    setActorState(null);
    setWorkspaceState(null);
    setActiveSessionIdState(null);
    setSessions([]);
  }, []);

  const refreshSessions = useCallback(async () => {
    if (!actor) {
      setSessions([]);
      return;
    }
    try {
      await getHealth();
      setConnection('online');
      const res = await listSessions(authFromSession(actor));
      setSessions(res.sessions);
      setLastSyncedAt(new Date().toISOString());
      setError(null);
      if (activeSessionId && !res.sessions.some((s) => s.sessionId === activeSessionId)) {
        // keep id; board will show empty until user picks another
      } else if (!activeSessionId) {
        const active = res.sessions.find((s) => s.status === 'active') ?? res.sessions[0];
        if (active) setActiveSessionId(active.sessionId);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to load sessions';
      if (msg.toLowerCase().includes('network') || msg.includes('Failed to fetch')) {
        setConnection('offline');
      } else {
        setConnection('online');
        setError(msg);
      }
    }
  }, [actor, activeSessionId, setActiveSessionId]);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  useEffect(() => {
    const onOnline = () => {
      setConnection('online');
      void refreshSessions();
    };
    const onOffline = () => setConnection('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (typeof navigator !== 'undefined' && !navigator.onLine) setConnection('offline');
    const t = setInterval(() => {
      void getHealth()
        .then(() => setConnection('online'))
        .catch(() => setConnection('offline'));
    }, 15000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(t);
    };
  }, [refreshSessions]);

  const activeSession = sessions.find((s) => s.sessionId === activeSessionId) ?? null;

  const value: StaffContextValue = {
    actor,
    setActor,
    workspace,
    setWorkspace,
    workspaces,
    sessions,
    activeSession,
    setActiveSessionId,
    mode: activeSession?.mode ?? null,
    connection,
    lastSyncedAt,
    refreshSessions,
    signOut,
    loading,
    error,
  };

  return <StaffContext.Provider value={value}>{children}</StaffContext.Provider>;
}

export function useStaff(): StaffContextValue {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error('useStaff requires StaffProvider');
  return ctx;
}

import type { ActorSession, WorkspaceRole } from './types';

const ACTOR_KEY = 'rg.teacher.actor';
const WORKSPACE_KEY = 'rg.teacher.workspace';
const SESSION_KEY = 'rg.teacher.activeSessionId';

export function loadActor(): ActorSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(ACTOR_KEY);
    return raw ? (JSON.parse(raw) as ActorSession) : null;
  } catch {
    return null;
  }
}

export function saveActor(actor: ActorSession | null): void {
  if (typeof window === 'undefined') return;
  if (!actor) sessionStorage.removeItem(ACTOR_KEY);
  else sessionStorage.setItem(ACTOR_KEY, JSON.stringify(actor));
}

export function loadWorkspace(): WorkspaceRole | null {
  if (typeof window === 'undefined') return null;
  const v = sessionStorage.getItem(WORKSPACE_KEY);
  return v === 'classroom' || v === 'pickup' ? v : null;
}

export function saveWorkspace(w: WorkspaceRole | null): void {
  if (typeof window === 'undefined') return;
  if (!w) sessionStorage.removeItem(WORKSPACE_KEY);
  else sessionStorage.setItem(WORKSPACE_KEY, w);
}

export function loadActiveSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  return sessionStorage.getItem(SESSION_KEY);
}

export function saveActiveSessionId(id: string | null): void {
  if (typeof window === 'undefined') return;
  if (!id) sessionStorage.removeItem(SESSION_KEY);
  else sessionStorage.setItem(SESSION_KEY, id);
}

export function clearStaffSession(): void {
  saveActor(null);
  saveWorkspace(null);
  saveActiveSessionId(null);
}

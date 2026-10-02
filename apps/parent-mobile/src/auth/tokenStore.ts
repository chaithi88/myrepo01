/**
 * Local-demo session storage (SEC-016 / TASK-P2-025).
 *
 * Persists synthetic actor id + school id only — same shape as parent-web
 * sessionStore. Signed synthetic Bearer is minted per HTTP request
 * (`resolveLocalSyntheticBearer` in api/client) and is NEVER written here.
 *
 * Legacy key `rideguard.parent.localDemoBearer` (P2-009 raw user-id Bearer)
 * is deleted on set/clear so a previous demo install cannot keep a secret.
 *
 * - Native: expo-secure-store for actor/school ids (not a credential)
 * - Web / Node tests: in-memory fallback (never claim OS secure storage)
 * Local-demo only — not production IdP / OIDC.
 */

/** P2-009 key. Must not be written. Cleared so old installs drop the raw token. */
export const LEGACY_BEARER_KEY = 'rideguard.parent.localDemoBearer';
export const ACTOR_KEY = 'rideguard.parent.localDemoActorId';
export const SCHOOL_KEY = 'rideguard.parent.localDemoSchoolId';

export const SESSION_LABEL = 'local-demo-signed-synthetic' as const;

export type TokenStoreBackend = 'secure-store' | 'memory';

export interface TokenSession {
  /** Synthetic app_user.id. Not a Bearer secret. */
  actorId: string;
  schoolId: string;
  /** Always labeled for operators / audits */
  label: typeof SESSION_LABEL;
  storedAtIso: string;
}

export interface TokenStore {
  readonly backend: TokenStoreBackend;
  getSession(): Promise<TokenSession | null>;
  setSession(actorId: string, schoolId: string): Promise<TokenSession>;
  clearSession(): Promise<void>;
}

function buildSession(actorId: string, schoolId: string): TokenSession {
  const actor = actorId.trim();
  const school = schoolId.trim();
  if (!actor || !school) {
    throw new Error('actorId and schoolId are required');
  }
  return {
    actorId: actor,
    schoolId: school,
    label: SESSION_LABEL,
    storedAtIso: new Date().toISOString(),
  };
}

/** In-memory store for web preview and Node unit tests. No bearer field. */
export class MemoryTokenStore implements TokenStore {
  readonly backend = 'memory' as const;
  private session: TokenSession | null = null;

  async getSession(): Promise<TokenSession | null> {
    return this.session;
  }

  async setSession(actorId: string, schoolId: string): Promise<TokenSession> {
    this.session = buildSession(actorId, schoolId);
    return this.session;
  }

  async clearSession(): Promise<void> {
    this.session = null;
  }
}

type SecureStoreLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

/**
 * SecureStore-backed implementation. Stores actor + school only.
 * Callers should use createTokenStore(), which falls back to memory when
 * SecureStore is unavailable.
 */
export class SecureStoreTokenStore implements TokenStore {
  readonly backend = 'secure-store' as const;

  constructor(private readonly secureStore: SecureStoreLike) {}

  async getSession(): Promise<TokenSession | null> {
    const actorId = await this.secureStore.getItemAsync(ACTOR_KEY);
    const schoolId = await this.secureStore.getItemAsync(SCHOOL_KEY);
    if (!actorId || !schoolId) return null;
    return {
      actorId,
      schoolId,
      label: SESSION_LABEL,
      storedAtIso: new Date().toISOString(),
    };
  }

  async setSession(actorId: string, schoolId: string): Promise<TokenSession> {
    const session = buildSession(actorId, schoolId);
    await this.secureStore.deleteItemAsync(LEGACY_BEARER_KEY);
    await this.secureStore.setItemAsync(ACTOR_KEY, session.actorId);
    await this.secureStore.setItemAsync(SCHOOL_KEY, session.schoolId);
    return session;
  }

  async clearSession(): Promise<void> {
    await this.secureStore.deleteItemAsync(LEGACY_BEARER_KEY);
    await this.secureStore.deleteItemAsync(ACTOR_KEY);
    await this.secureStore.deleteItemAsync(SCHOOL_KEY);
  }
}

let singleton: TokenStore | null = null;

function tryLoadSecureStore(): SecureStoreLike | null {
  try {
    // Synchronous require so tsc does not need dynamic-import module settings.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as SecureStoreLike;
    if (typeof mod?.getItemAsync === 'function') return mod;
  } catch {
    // Module missing (Node unit tests) or unavailable.
  }
  return null;
}

/**
 * Prefer SecureStore when the native module loads; otherwise memory fallback.
 * Web Expo preview and Node tests always get memory when probe fails.
 */
export async function createTokenStore(): Promise<TokenStore> {
  const SecureStore = tryLoadSecureStore();
  if (SecureStore) {
    try {
      await SecureStore.getItemAsync('rideguard.parent.probe');
      return new SecureStoreTokenStore(SecureStore);
    } catch {
      return new MemoryTokenStore();
    }
  }
  return new MemoryTokenStore();
}

/** Test helper: reset process singleton. */
export function resetTokenStoreSingleton(): void {
  singleton = null;
}

export async function getSharedTokenStore(): Promise<TokenStore> {
  if (!singleton) {
    singleton = await createTokenStore();
  }
  return singleton;
}

/** Redact bearer for error UI / logs (SEC-015). */
export function redactBearer(message: string): string {
  return message.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]');
}

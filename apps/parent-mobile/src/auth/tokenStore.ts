/**
 * Secure token storage stub (SEC-016 / TASK-P2-009).
 * - Native: prefers expo-secure-store (Keychain / Keystore)
 * - Web / Node tests: in-memory fallback (never claim OS secure storage)
 * Local-demo synthetic Bearer only — not production IdP.
 */

export const TOKEN_KEY = 'rideguard.parent.localDemoBearer';
export const SCHOOL_KEY = 'rideguard.parent.localDemoSchoolId';

export type TokenStoreBackend = 'secure-store' | 'memory';

export interface TokenSession {
  /** Synthetic app_user.id used as Bearer for local cloud-api demo */
  bearerToken: string;
  schoolId: string;
  /** Always labeled for operators / audits */
  label: 'local-demo-synthetic-bearer';
  storedAtIso: string;
}

export interface TokenStore {
  readonly backend: TokenStoreBackend;
  getSession(): Promise<TokenSession | null>;
  setSession(bearerToken: string, schoolId: string): Promise<TokenSession>;
  clearSession(): Promise<void>;
}

/** In-memory store for web preview and Node unit tests. */
export class MemoryTokenStore implements TokenStore {
  readonly backend = 'memory' as const;
  private session: TokenSession | null = null;

  async getSession(): Promise<TokenSession | null> {
    return this.session;
  }

  async setSession(bearerToken: string, schoolId: string): Promise<TokenSession> {
    if (!bearerToken?.trim() || !schoolId?.trim()) {
      throw new Error('bearerToken and schoolId are required');
    }
    this.session = {
      bearerToken: bearerToken.trim(),
      schoolId: schoolId.trim(),
      label: 'local-demo-synthetic-bearer',
      storedAtIso: new Date().toISOString(),
    };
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
 * SecureStore-backed implementation. Callers should use createTokenStore()
 * which falls back to memory when SecureStore is unavailable.
 */
export class SecureStoreTokenStore implements TokenStore {
  readonly backend = 'secure-store' as const;

  constructor(private readonly secureStore: SecureStoreLike) {}

  async getSession(): Promise<TokenSession | null> {
    const bearerToken = await this.secureStore.getItemAsync(TOKEN_KEY);
    const schoolId = await this.secureStore.getItemAsync(SCHOOL_KEY);
    if (!bearerToken || !schoolId) return null;
    return {
      bearerToken,
      schoolId,
      label: 'local-demo-synthetic-bearer',
      storedAtIso: new Date().toISOString(),
    };
  }

  async setSession(bearerToken: string, schoolId: string): Promise<TokenSession> {
    if (!bearerToken?.trim() || !schoolId?.trim()) {
      throw new Error('bearerToken and schoolId are required');
    }
    const session: TokenSession = {
      bearerToken: bearerToken.trim(),
      schoolId: schoolId.trim(),
      label: 'local-demo-synthetic-bearer',
      storedAtIso: new Date().toISOString(),
    };
    await this.secureStore.setItemAsync(TOKEN_KEY, session.bearerToken);
    await this.secureStore.setItemAsync(SCHOOL_KEY, session.schoolId);
    return session;
  }

  async clearSession(): Promise<void> {
    await this.secureStore.deleteItemAsync(TOKEN_KEY);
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

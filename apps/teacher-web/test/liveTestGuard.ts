/**
 * TASK-P2-085u live-test guard — logic now shared in src/lib/apiTargetGuard.ts (P2-085v).
 */
import { ApiTargetGuardError, FORBIDDEN_DEMO_PORTS, resolveApiTarget } from '../src/lib/apiTargetGuard';

export const FORBIDDEN_LIVE_PORTS = FORBIDDEN_DEMO_PORTS;
export const LiveTestGuardError = ApiTargetGuardError;

export function resolveLiveApiBase(raw: string | undefined | null): string {
  return resolveApiTarget(raw, {
    label: 'P2-085u live-test guard',
    unsetHint:
      'NEXT_PUBLIC_API_BASE_URL is unset or empty. Start a temp cloud-api on a free port with an isolated DB and set NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:<port>. Refusing to fall back to :4000.',
  });
}

/**
 * TASK-P2-093c: demo conveniences are dev-only and explicit.
 *
 * Product UI never prefills (or resets to) a seed QR token. With BOTH
 * NODE_ENV=development AND NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS=1, /pickup shows a visible
 * "Fill demo token" button (operator must click it) and the Oak/Jordan shared-outcome
 * banner. Otherwise neither renders. The token itself is NOT in source: it comes from
 * NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN (set it to the seed token in a local dev shell), so the
 * seed string never appears in src/ or in the .next build output (JS or source maps).
 */
import { SYNTHETIC_IDS } from './actors';

export function demoHelpersEnabled(): boolean {
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS === '1'
  );
}

/** Seed token for the explicit dev-only button; '' unless dev + flag + Oak actor. */
export function devDemoQrToken(schoolId: string | null | undefined): string {
  if (process.env.NODE_ENV !== 'development') return '';
  if (process.env.NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS !== '1') return '';
  if (schoolId !== SYNTHETIC_IDS.schoolOak) return '';
  return (process.env.NEXT_PUBLIC_RIDEGUARD_DEMO_QR_TOKEN ?? '').trim();
}

import Link from 'next/link';
import { DEMO_CLAIM_TOKENS } from '../api/seedIds';

/**
 * Landing — documents that SMS delivery is simulated.
 * Real product: expiring SMS opens /d/{opaqueClaimToken} directly.
 */
export default function HomePage() {
  const demos: { token: string; label: string }[] = [
    { token: DEMO_CLAIM_TOKENS.jordanLive, label: 'Eligible (synth-claim-jordan · approve then live mint P2-012)' },
    { token: DEMO_CLAIM_TOKENS.active, label: 'Eligible (SYNTHETIC mock-only token)' },
    { token: DEMO_CLAIM_TOKENS.expired, label: 'Expired (mock)' },
    { token: DEMO_CLAIM_TOKENS.revoked, label: 'Revoked (mock)' },
    { token: DEMO_CLAIM_TOKENS.consumed, label: 'Consumed (mock)' },
    { token: DEMO_CLAIM_TOKENS.wrongWindow, label: 'Wrong-window (mock)' },
    { token: DEMO_CLAIM_TOKENS.unavailable, label: 'Unavailable (mock)' },
    { token: DEMO_CLAIM_TOKENS.alreadyInProgress, label: 'Already-in-progress (mock)' },
    { token: DEMO_CLAIM_TOKENS.invalid, label: 'Invalid / denied (mock)' },
  ];

  return (
    <main className="home">
      <h1>RideGuard Delegate Web</h1>
      <p>
        <strong>Simulated SMS link:</strong> product delivery is an expiring opaque claim URL via
        SMS. This local demo has no real SMS — open a sample path below.
      </p>
      <p>
        Default <code>NEXT_PUBLIC_API_MODE=auto</code> prefers live claim APIs when cloud-api is
        up. Resolve does not mint; confirm possession then mint (P2-012). SYNTHETIC mock is
        an explicit fallback only (
        <code>synthetic</code> mode or offline).
      </p>
      <p>
        Port <code>3004</code>. Token routes forbid service workers, set{' '}
        <code>Referrer-Policy: no-referrer</code>, and load no ads/analytics scripts.
      </p>
      <h2>Sample opaque claim paths</h2>
      <ul>
        {demos.map((d) => (
          <li key={d.token}>
            <Link href={`/d/${d.token}`}>{d.label}</Link>
            <div>
              <code>/d/{d.token}</code>
            </div>
          </li>
        ))}
      </ul>
      <p className="hint">
        Fictional demo only. Minimize student info until the approved access step. Not G1 / Enhanced
        readiness.
      </p>
    </main>
  );
}

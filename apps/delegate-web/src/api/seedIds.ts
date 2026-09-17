/** Synthetic fixture IDs aligned with cloud-api seed (P2-004). Never real students. */
export const SEED_IDS = {
  schoolOak: '22222222-2222-4222-8222-222222222201',
  userOakGuardianAvery: '33333333-3333-4333-8333-333333333306',
  userOakVerifier: '33333333-3333-4333-8333-333333333305',
  studentJordan: '44444444-4444-4444-8444-444444444404',
  sessionOakEnhanced: 'bbbb2222-2222-4222-8222-222222222201',
  visitOakEnhanced: 'bbbb2222-2222-4222-8222-222222222211',
  delegationJordanActive: 'cccc3333-3333-4333-8333-333333333301',
  /** Known opaque presentation plaintext — DB stores hash only */
  qrOpaqueTokenJordan: 'synth-qr-opaque-jordan-2026-09-17',
} as const;

/** Simulated SMS claim tokens (opaque; no student PII in path). */
export const DEMO_CLAIM_TOKENS = {
  active: 'demo-claim-active',
  expired: 'demo-claim-expired',
  revoked: 'demo-claim-revoked',
  consumed: 'demo-claim-consumed',
  wrongWindow: 'demo-claim-wrong-window',
  unavailable: 'demo-claim-unavailable',
  alreadyInProgress: 'demo-claim-already-in-progress',
  invalid: 'demo-claim-invalid',
  /** Maps to live P2-004 Jordan seed grant + seed presentation (no server mint). */
  jordanLive: 'synth-claim-jordan',
} as const;

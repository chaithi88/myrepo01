import type { GrantOutcome } from '../api/types';

export type OutcomeCopy = {
  title: string;
  body: string;
  showQr: boolean;
  tone: 'ok' | 'warn' | 'bad' | 'neutral';
};

const COPY: Record<Exclude<GrantOutcome, 'eligible'>, OutcomeCopy> = {
  expired: {
    title: 'This pickup pass has expired.',
    body: 'Contact the guardian or school for a new pass. Do not forward old links.',
    showQr: false,
    tone: 'bad',
  },
  revoked: {
    title: 'This pickup pass was revoked.',
    body: 'The guardian or school revoked this grant. No live QR is shown.',
    showQr: false,
    tone: 'bad',
  },
  consumed: {
    title: 'This pickup pass was already used.',
    body: 'One-time grant already consumed. A second device cannot mint a new secret.',
    showQr: false,
    tone: 'bad',
  },
  'wrong-window': {
    title: 'Not valid for this pickup window.',
    body: 'Current time is outside the permitted pickup window for this pass.',
    showQr: false,
    tone: 'warn',
  },
  unavailable: {
    title: 'Pass unavailable',
    body: 'This pass cannot be displayed. Contact school staff for instructions.',
    showQr: false,
    tone: 'neutral',
  },
  'already-in-progress': {
    title: 'Validation already in progress — see pickup staff.',
    body: 'Another staff device may be validating. Wait for staff; do not show a competing success QR.',
    showQr: false,
    tone: 'warn',
  },
  invalid: {
    title: 'Pass unavailable',
    body: 'This link is not valid. Contact the guardian or school.',
    showQr: false,
    tone: 'neutral',
  },
  denied: {
    title: 'Pass unavailable',
    body: 'This link is not authorized. Contact the guardian or school.',
    showQr: false,
    tone: 'neutral',
  },
};

export const ELIGIBLE_COPY: OutcomeCopy = {
  title: 'Pickup pass ready',
  body: 'Show this QR to pickup staff. The code renews automatically while eligible.',
  showQr: true,
  tone: 'ok',
};

export function outcomeCopy(outcome: GrantOutcome): OutcomeCopy {
  if (outcome === 'eligible') return ELIGIBLE_COPY;
  return COPY[outcome];
}

/** Outcomes that must never show a live QR. */
export function isTerminalNoQr(outcome: GrantOutcome): boolean {
  return outcome !== 'eligible';
}

export const GRANT_OUTCOME_KEYS: GrantOutcome[] = [
  'eligible',
  'expired',
  'revoked',
  'consumed',
  'wrong-window',
  'unavailable',
  'already-in-progress',
  'invalid',
  'denied',
];

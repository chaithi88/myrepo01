import type { ReactNode } from 'react';

export type StatusChipTone =
  | 'pending'
  | 'failed'
  | 'expired'
  | 'revoked'
  | 'completed'
  | 'active'
  | 'info'
  | 'warn'
  | 'ok';

const TONE_CLASS: Record<StatusChipTone, string> = {
  pending: 'status-chip status-chip--pending',
  failed: 'status-chip status-chip--failed',
  expired: 'status-chip status-chip--expired',
  revoked: 'status-chip status-chip--revoked',
  completed: 'status-chip status-chip--completed',
  active: 'status-chip status-chip--active',
  info: 'status-chip status-chip--info',
  warn: 'status-chip status-chip--warn',
  ok: 'status-chip status-chip--ok',
};

/** Design status-chips.md family E2 — text + icon, never color-only. */
export function StatusChip(props: {
  tone: StatusChipTone;
  label: string;
  testId?: string;
}) {
  return (
    <span
      className={TONE_CLASS[props.tone]}
      data-testid={props.testId ?? 'status-chip'}
      data-tone={props.tone}
      role="status"
    >
      <span className="status-chip__icon" aria-hidden>
        {iconFor(props.tone)}
      </span>
      <span className="status-chip__label">{props.label}</span>
    </span>
  );
}

function iconFor(tone: StatusChipTone): string {
  switch (tone) {
    case 'pending':
      return '…';
    case 'failed':
      return '✕';
    case 'expired':
      return '⌛';
    case 'revoked':
      return '⊘';
    case 'completed':
    case 'ok':
      return '✓';
    case 'active':
      return '●';
    case 'warn':
      return '!';
    default:
      return 'i';
  }
}

export function Panel(props: {
  title: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="panel" data-testid={props.testId}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  );
}

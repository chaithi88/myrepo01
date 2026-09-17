import type { ActionPhase } from '../api/types.js';

export function ActionChip(props: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  phase?: ActionPhase;
  primary?: boolean;
  title?: string;
}) {
  const phase = props.phase ?? 'idle';
  const className = [
    'chip',
    props.primary ? 'chip--primary' : '',
    phase === 'pending' ? 'chip--pending' : '',
    phase === 'committed' ? 'chip--committed' : '',
    phase === 'failed' ? 'chip--failed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const suffix =
    phase === 'pending'
      ? '…'
      : phase === 'committed'
        ? ' ✓'
        : phase === 'failed'
          ? ' ✗'
          : '';

  return (
    <button
      type="button"
      className={className}
      onClick={props.onClick}
      disabled={props.disabled || phase === 'pending'}
      title={props.title}
      aria-busy={phase === 'pending'}
    >
      {props.label}
      {suffix}
    </button>
  );
}

/**
 * TASK-P2-067 — read-only active Hold status on pickup (visibility only).
 * No create / clear / override hold controls.
 */
'use client';

import {
  PICKUP_HOLD_STALE_MESSAGE,
  pickupHoldStatusMayBeStale,
  pickupHoldStatusView,
  type HoldDetailValue,
} from '@/lib/pickupHoldVisibility';
import { studentDisplay } from '@/lib/synthetic-roster';
import type { DismissalDto } from '@/lib/types';

function DetailLine({
  label,
  value,
  testId,
}: {
  label: string;
  value: HoldDetailValue;
  testId: string;
}) {
  return (
    <div
      className={value.kind === 'known' ? 'muted' : 'muted detail-unavailable'}
      data-testid={testId}
      data-detail-kind={value.kind}
    >
      {value.kind === 'known' ? `${label}: ${value.text}` : value.text}
    </div>
  );
}

export function PickupHoldStatusList({
  held,
  dataStale,
  online,
}: {
  held: readonly DismissalDto[];
  dataStale: boolean;
  online: boolean;
}) {
  const mayBeStale = pickupHoldStatusMayBeStale({ dataStale, online });

  return (
    <section
      className="panel"
      data-testid="pickup-hold-visibility"
      data-hold-visibility="readonly"
      aria-label="Active holds — visibility only"
    >
      <h3 style={{ marginTop: 0 }}>Active holds (visibility only — not collected)</h3>
      <p className="muted">
        Operational Hold status from the live board for pickup_staff / rcc_operator. No create,
        clear, or override hold on pickup. Authorize release stays blocked while held.
      </p>
      {mayBeStale ? (
        <div
          className="banner stale"
          role="status"
          data-testid="pickup-hold-stale"
          aria-live="polite"
        >
          {PICKUP_HOLD_STALE_MESSAGE}
        </div>
      ) : null}
      {held.length === 0 ? (
        <p className="muted" data-testid="pickup-hold-empty">
          No active holds on this board
        </p>
      ) : (
        <ul className="pickup-hold-list" data-testid="pickup-hold-list">
          {held.map((d) => {
            const view = pickupHoldStatusView(d);
            if (view.kind !== 'held') return null;
            const name = studentDisplay(d.studentId).displayName;
            return (
              <li
                key={d.dismissalId}
                data-testid="pickup-hold-row"
                data-dismissal-id={d.dismissalId}
                data-state={d.state}
              >
                <div>
                  <strong>{name}</strong>{' '}
                  <span className="sim-label">Synthetic</span>{' '}
                  <span className="chip held" data-testid="pickup-hold-status">
                    {view.statusLabel}
                  </span>{' '}
                  <span className="chip">v{d.version}</span>
                </div>
                <DetailLine label="Reason" value={view.reason} testId="pickup-hold-reason" />
                <DetailLine
                  label="Responsible staff"
                  value={view.responsibleStaffId}
                  testId="pickup-hold-staff"
                />
                <DetailLine label="Timing" value={view.timing} testId="pickup-hold-timing" />
                {/* Visibility only — intentionally no hold / clear / override / handoff controls */}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

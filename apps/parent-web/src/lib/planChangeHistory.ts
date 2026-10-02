/**
 * Pickup-plan change history helpers (TASK-P2-026 polish).
 * Presentation only — dispositions stay server-authoritative.
 */

import type { PickupPlanChangeRequestDto } from '../api/types';

export function sortPlanChangeHistory(
  requests: readonly PickupPlanChangeRequestDto[],
): PickupPlanChangeRequestDto[] {
  return [...requests].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    const na = Number.isFinite(ta) ? ta : 0;
    const nb = Number.isFinite(tb) ? tb : 0;
    if (nb !== na) return nb - na;
    return b.changeRequestId.localeCompare(a.changeRequestId);
  });
}

export function summarizePlanChangeHistory(
  requests: readonly PickupPlanChangeRequestDto[],
): { total: number; byDisposition: Record<string, number> } {
  const byDisposition: Record<string, number> = {};
  for (const r of requests) {
    const key = String(r.disposition || 'unknown');
    byDisposition[key] = (byDisposition[key] ?? 0) + 1;
  }
  return { total: requests.length, byDisposition };
}

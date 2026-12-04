import type {
  BroadPickupStatus,
  ParentTodayResponse,
  PickupMethod,
  TodayChildCard,
  TodaySnapshot,
} from './types';
import { parentViewDismissalLabel, suggestsEnhancedMode } from '../lib/dismissalLabels';
import { broadFromDismissal } from '../lib/pickupOutcome';
import { childDisposition, pickDispositionSource } from '../lib/dispositionStatus';

function mapMethod(raw: string | null): PickupMethod {
  if (!raw) return 'none';
  if (raw === 'car' || raw === 'car_pickup') return 'car_pickup';
  if (raw === 'walker' || raw === 'bus' || raw === 'other') return raw;
  return 'other';
}

function mapBroad(
  raw: string | null,
  hasPlan: boolean,
  dismissalState: string | null = null,
): BroadPickupStatus {
  // P2-095(3): a dismissal state (e.g. guardian Enhanced handed_over) wins over "no plan".
  if (!raw) return broadFromDismissal(dismissalState) ?? (hasPlan ? 'expected' : 'no_plan');
  if (raw === 'in-progress') return 'in_progress';
  if (raw === 'other') return 'other_method';
  if (
    raw === 'expected' ||
    raw === 'in_progress' ||
    raw === 'completed' ||
    raw === 'held' ||
    raw === 'other_method' ||
    raw === 'no_plan'
  ) {
    return raw;
  }
  return 'other_method';
}

export function mapParentTodayToSnapshot(
  dto: ParentTodayResponse,
  opts?: { operatingMode?: 'STANDARD' | 'ENHANCED_SECURITY'; synthetic?: boolean },
): TodaySnapshot {
  const children: TodayChildCard[] = dto.children.map((c) => {
    const method = mapMethod(c.pickupMethod);
    const hasPlan = Boolean(c.pickupMethod);
    const dismissalState = c.dismissalState ?? null;
    return {
      studentId: c.studentId,
      displayName: c.displayName,
      relationshipStatus: c.relationshipStatus,
      pickupMethod: method,
      broadStatus: mapBroad(c.broadStatus, hasPlan, dismissalState),
      planChangeStatus: 'none',
      permissions: c.permissions,
      dismissalState,
      dismissalLabel: parentViewDismissalLabel(dismissalState),
      // P2-131p: additive, read-only; built only from state + otherMethod (extra payload keys are never copied).
      disposition: childDisposition(
        pickDispositionSource({
          relationshipStatus: c.relationshipStatus,
          dismissalState,
          otherMethod: c.otherMethod,
        }),
      ),
      delegationChip:
        c.relationshipStatus === 'pending-school-approval' ? 'pending-school-approval' : null,
    };
  });

  const active = children.filter((c) => c.relationshipStatus === 'active');
  const pendingOnly = children.length > 0 && active.length === 0;
  const emptyDay =
    active.length > 0 &&
    active.every(
      (c) =>
        // P2-095(3): a child with a dismissal outcome today is never an "empty day".
        !c.dismissalState &&
        (c.broadStatus === 'no_plan' || !c.pickupMethod || c.pickupMethod === 'none'),
    );

  const operatingMode =
    opts?.operatingMode ??
    (children.some((c) => suggestsEnhancedMode(c.dismissalState))
      ? 'ENHANCED_SECURITY'
      : 'STANDARD');

  return {
    schoolId: dto.schoolId,
    schoolName: dto.schoolName,
    schoolDate: dto.schoolDate,
    timezone: dto.timezone,
    operatingMode,
    guardianDisplayName: dto.guardian.displayName,
    etag: `parent-today-${dto.generatedAt}`,
    generatedAt: dto.generatedAt,
    children,
    emptyDay,
    pendingLink: pendingOnly || children.length === 0,
    synthetic: Boolean(opts?.synthetic),
    privacyNote: dto.privacyNote,
    dataSource: opts?.synthetic ? 'synthetic-mock' : 'cloud-api',
  };
}

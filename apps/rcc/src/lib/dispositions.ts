/**
 * P2-131r (contract P2-131a / ADR-014, Chandra t529u + decision 15): absent / bus / walker
 * dispositions as the RCC shows them.
 *
 * Contract facts this binds to (no invented fields):
 * - `absent` is a DismissalRow state.
 * - Bus / walker reuse `dismissed_other_method` plus DismissalRow.otherMethod = `bus` | `walker`
 *   (ADR-014 R1). A retained row is also `dismissed_other_method`, with `disposition: retained` and
 *   otherMethod null. The two are mutually exclusive.
 * - INV-DISP-1: recording a disposition never releases a student, clears holds, resolves cases or
 *   grants guardian authority. INV-DISP-2: absent / dismissed_other_method block car pickup for the
 *   school date (409 STUDENT_UNAVAILABLE); they are not vehicle pickup releases.
 *
 * Recording (P2-131a4, Q1 approved by Chandra 2026-12-03 7:47 PM CT, as reported by RG Coordinator):
 * the contract's recording roles are classroom_staff (assigned classroom only; reasonCode optional)
 * and school_admin (own school; closed reasonCode required). rcc_operator stays 403 ROLE_DENIED.
 * The RCC surface (Architect §10.3 item 1) records for school_admin only; classroom_staff record from
 * Teacher. canRecordDispositionInRcc() is the single gate for the RCC control.
 */
import type { DismissalDto } from '../api/types.js';
import { hasAnyRole } from './rccRoles.js';

export const OTHER_METHODS = ['bus', 'walker'] as const;
export type OtherMethod = (typeof OTHER_METHODS)[number];

export type DispositionKind =
  | 'absent'
  | 'bus'
  | 'walker'
  | 'retained'
  /** dismissed_other_method with neither a method tag nor a retained disposition (older rows). */
  | 'other_method_unspecified'
  /** dismissed_other_method with an otherMethod value the contract does not define; shown raw. */
  | 'other_method_unrecognized';

type DispositionInput = Pick<DismissalDto, 'state'> & Partial<Pick<DismissalDto, 'otherMethod' | 'disposition'>>;

export function isOtherMethod(value: unknown): value is OtherMethod {
  return value === 'bus' || value === 'walker';
}

/** The bus/walker tag, only on a dismissed_other_method row (the contract allows it nowhere else). */
export function otherMethodOf(d: DispositionInput): OtherMethod | null {
  return d.state === 'dismissed_other_method' && isOtherMethod(d.otherMethod) ? d.otherMethod : null;
}

export function dispositionKind(d: DispositionInput): DispositionKind | null {
  if (d.state === 'absent') return 'absent';
  if (d.state !== 'dismissed_other_method') return null;
  const method = otherMethodOf(d);
  if (method) return method;
  if (d.otherMethod != null && d.otherMethod !== '') return 'other_method_unrecognized';
  if (d.disposition === 'retained') return 'retained';
  return 'other_method_unspecified';
}

/** Short name of the disposition (Teacher-aligned wording from the P2-131a status table). */
export function dispositionShortName(d: DispositionInput): string | null {
  switch (dispositionKind(d)) {
    case 'absent':
      return 'Absent';
    case 'bus':
      return 'Bus';
    case 'walker':
      return 'Walker';
    case 'retained':
      return 'Retained';
    case 'other_method_unspecified':
      return 'Dismissed another way';
    case 'other_method_unrecognized':
      return `Dismissed another way (method "${String(d.otherMethod)}" not recognized)`;
    default:
      return null;
  }
}

/**
 * RCC label (P2-131a §7 `dispositionTagLabel` column). Wording states what the row is NOT; nothing
 * implies a release, a cleared hold, or any authority.
 */
export function dispositionLabel(d: DispositionInput): string | null {
  const kind = dispositionKind(d);
  switch (kind) {
    case 'absent':
      return 'Absent (disposition; not a vehicle pickup release)';
    case 'bus':
      return 'Bus (disposition; not a vehicle pickup release; not collected)';
    case 'walker':
      return 'Walker (disposition; not a vehicle pickup release; not collected)';
    case 'retained':
    case 'other_method_unspecified':
      // Unchanged since P2-124: a retained row is never collected.
      return 'Dismissed another way (disposition; not a vehicle pickup release; not collected)';
    case 'other_method_unrecognized':
      return `${dispositionShortName(d)} (disposition; not a vehicle pickup release; not collected)`;
    default:
      return null;
  }
}

/** Shown once beside any list of dispositions. */
export const DISPOSITION_NOT_RELEASE_NOTE =
  'Absent, bus and walker are dispositions, not releases. They are not counted as vehicle pickups, car pickup is not available for that student today, and they do not clear holds or give anyone pickup authority.';

/** Contract recording roles (MarkAbsentRequest / DismissOtherMethodRequest, Q1 approved). */
export const DISPOSITION_RECORD_ROLES: readonly string[] = ['classroom_staff', 'school_admin'];

/**
 * Roles that get the RCC recording control: school_admin only (Architect P2-131a §10.3 item 1;
 * classroom_staff record from Teacher; rcc_operator is denied by the contract, §10.3 item 5).
 */
export const RCC_DISPOSITION_RECORD_ROLES: readonly string[] = ['school_admin'];

/** Contract revert role (POST /dismissals/{dismissalId}/revert, Q2 approved): school_admin only. */
export const DISPOSITION_REVERT_ROLES: readonly string[] = ['school_admin'];

/** Q1 is approved; the RCC renders the school_admin recording control from P2-131a4. */
export const RCC_RENDERS_DISPOSITION_RECORDING = true;

/** The one gate for the RCC recording control: school_admin (whatever other roles the user holds). */
export function canRecordDispositionInRcc(roles: readonly string[]): boolean {
  return RCC_RENDERS_DISPOSITION_RECORDING && hasAnyRole(roles, RCC_DISPOSITION_RECORD_ROLES);
}

/** The one gate for the RCC revert control: school_admin only. */
export function canRevertDispositionInRcc(roles: readonly string[]): boolean {
  return hasAnyRole(roles, DISPOSITION_REVERT_ROLES);
}

export type DispositionCounts = {
  absent: number;
  bus: number;
  walker: number;
  retained: number;
  otherUnspecified: number;
};

export function countDispositions(rows: readonly DispositionInput[]): DispositionCounts {
  const c: DispositionCounts = { absent: 0, bus: 0, walker: 0, retained: 0, otherUnspecified: 0 };
  for (const d of rows) {
    const k = dispositionKind(d);
    if (k === 'absent') c.absent += 1;
    else if (k === 'bus') c.bus += 1;
    else if (k === 'walker') c.walker += 1;
    else if (k === 'retained') c.retained += 1;
    else if (k) c.otherUnspecified += 1;
  }
  return c;
}

import type { DelegationDto } from '../api/types';
import type { StatusChipTone } from '../components/StatusChip';

export function delegationChip(
  d: DelegationDto,
): { tone: StatusChipTone; label: string; shorthand: string } {
  const state = String(d.state);
  const parent = String(d.parentStatus ?? '');
  if (state === 'active') return { tone: 'active', label: 'Active', shorthand: 'active' };
  if (state === 'consumed') return { tone: 'completed', label: 'Completed (used)', shorthand: 'completed' };
  if (state === 'revoked' || parent === 'revoked') return { tone: 'revoked', label: 'Revoked', shorthand: 'revoked' };
  if (state === 'expired' || parent === 'expired') return { tone: 'expired', label: 'Expired', shorthand: 'expired' };
  if (
    state === 'proposed' ||
    state === 'pending_guardian_approval' ||
    state === 'pending_school_approval' ||
    parent === 'pending'
  ) {
    const label =
      state === 'pending_school_approval'
        ? 'School approval needed'
        : state === 'pending_guardian_approval'
          ? 'Guardian approval needed'
          : 'Pending';
    return { tone: 'pending', label, shorthand: 'pending' };
  }
  if (parent === 'failed') return { tone: 'failed', label: 'Failed', shorthand: 'failed' };
  return { tone: 'info', label: state || 'Unknown', shorthand: 'failed' };
}

export function delegatePassPath(claimToken: string): string {
  return `/d/${encodeURIComponent(claimToken)}`;
}

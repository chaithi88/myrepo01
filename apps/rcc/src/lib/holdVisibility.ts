/**
 * TASK-P2-096: read-only Hold visibility on RCC Live.
 *
 * A held dismissal is shown from the server read model only (state `held`, plus the P2-050b hold
 * detail `reason` / `responsibleStaffId` when the server stored them). This text is display only:
 * there is no clear, override, or edit-hold control and rendering it sends nothing. There is no
 * hold timing on the read model, so none is shown. Hold reasons are operational text as stored by
 * the server; the RCC adds no custody narrative.
 */
import type { DismissalDto } from '../api/types.js';

export const HOLD_READ_ONLY_NOTE =
  'Read-only: the RCC has no control to clear, override, or edit a hold.';

export type HoldView = {
  held: true;
  reasonText: string;
  staffText: string;
  text: string;
};

export function holdView(
  d: Pick<DismissalDto, 'state' | 'reason' | 'responsibleStaffId' | 'disposition'>,
): HoldView | null {
  if (d.state !== 'held') return null;
  const reason = typeof d.reason === 'string' && d.reason.trim() !== '' ? d.reason : null;
  const staff =
    typeof d.responsibleStaffId === 'string' && d.responsibleStaffId !== '' ? d.responsibleStaffId : null;
  const reasonText = reason ? `Reason: ${reason}` : 'Reason: not recorded on the server';
  const staffText = staff ? `Responsible staff: ${staff}` : 'Responsible staff: none named';
  return {
    held: true,
    reasonText,
    staffText,
    text: `Held · ${reasonText} · ${staffText}. ${HOLD_READ_ONLY_NOTE}`,
  };
}

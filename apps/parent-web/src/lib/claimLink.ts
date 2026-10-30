/**
 * TASK-P2-095d — claim link from a delegation create response.
 *
 * Backend P2-105b (NF-15): the plaintext claimToken is returned ONLY on the first 201 of
 * POST /v1/delegations. A replay (same Idempotency-Key) returns the delegation WITHOUT it.
 * Parent-web therefore takes the token only from the create response it received, never
 * from a fallback (no seeded token, no derived/fabricated value), and shows an explicit
 * "not shown again" state instead of an empty or broken link.
 */
import type { DelegationDto } from '../api/types';
import { delegatePassPath } from './delegationChips';

export type CreateClaimLink =
  | { kind: 'issued'; claimToken: string; path: string }
  | { kind: 'not-returned' };

export const CLAIM_ISSUED_INFO =
  'Delegation created. Claim link issued for delegate-web (opaque path; no student PII). It is shown only once — copy it now.';

export const CLAIM_NOT_RETURNED_INFO =
  'Delegation saved, but this response did not include a claim link. The link is issued only once, on the first create response (a retried request does not return it). It cannot be shown again; if the delegate did not receive it, revoke this delegation and create a new one.';

/** Only a non-empty `claimToken` on THIS create response counts. */
export function claimLinkFromCreate(created: Pick<DelegationDto, 'claimToken'> | null | undefined): CreateClaimLink {
  const raw = created?.claimToken;
  if (typeof raw !== 'string' || raw.trim() === '') return { kind: 'not-returned' };
  return { kind: 'issued', claimToken: raw, path: delegatePassPath(raw) };
}

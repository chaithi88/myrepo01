/**
 * Hold/retain UI role gate — mirrors cloud-api DISMISSAL_HOLD_RETAIN_ROLES
 * (services/cloud-api/src/auth/roles.ts): pickup_staff | rcc_operator.
 * Roles come from GET /v1/me membership (ActorSession.roles). Do not invent a
 * client-side mode or grant classroom_staff hold/retain in the UI.
 */

/** Same strings as cloud-api DISMISSAL_HOLD_RETAIN_ROLES. */
export const DISMISSAL_HOLD_RETAIN_ROLES: readonly string[] = [
  'pickup_staff',
  'rcc_operator',
];

/** True when /v1/me roles include pickup_staff or rcc_operator. */
export function canUseHoldRetainControls(roles: readonly string[]): boolean {
  return roles.some((r) => DISMISSAL_HOLD_RETAIN_ROLES.includes(r));
}

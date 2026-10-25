/**
 * TASK-P2-091 (QA-owned): the ONLY place the J1B browser step knows Teacher UI structure.
 * P2-093b (split Enhanced ready-card into separate authorize / physical steps) should only need edits here:
 * `readyCard` now targets the P2-093b split dialog (0b03ebd). The journey asserts each step separately through these handles.
 * Names follow the documented UI (evidence/handoffs/TASK-P2-093.md: four separate buttons
 * Reserve / Commit / Authorize release / Confirm physical handoff; arrival is status only).
 */
import type { Page, Locator } from 'playwright';

export const signIn = {
  /** Synthetic actor picker on '/': the seeded Oak pickup_staff (+rcc_operator) actor. Not elevated. */
  pickupActor: (p: Page): Locator => p.getByRole('button', { name: /Oak RCC Operator \/ Pickup Staff/ }),
};
export const pickup = {
  sessionSelect: (p: Page): Locator => p.locator('select#sess-p'),
  refresh: (p: Page): Locator => p.getByRole('button', { name: 'Refresh', exact: true }),
};
export type GuardianStep = 'reserve' | 'commit' | 'authorize' | 'physical';
export const guardianPanel = {
  root: (p: Page): Locator => p.getByTestId('guardian-pickup-panel'),
  denied: (p: Page): Locator => p.getByTestId('guardian-pickup-denied'),
  arrivalStatus: (p: Page): Locator => p.getByTestId('guardian-pickup-step-arrival'),
  recheckArrival: (p: Page): Locator => p.getByTestId('guardian-pickup-step-arrival').getByRole('button', { name: 'Recheck' }),
  step: (p: Page, s: GuardianStep): Locator => p.getByTestId(`guardian-pickup-step-${s}`),
  /** Step completion marker (data-done on the <li>), not button text. */
  stepItem: (p: Page, s: GuardianStep): Locator => p.getByTestId('guardian-pickup-steps').locator(`li[data-step="${s}"]`),
  party: (p: Page): Locator => p.getByTestId('guardian-pickup-party'),
  notice: (p: Page): Locator => p.getByTestId('guardian-pickup-notice'),
  error: (p: Page): Locator => p.getByTestId('guardian-pickup-error'),
  blocked: (p: Page): Locator => p.getByTestId('guardian-pickup-blocked'),
};
/** Guardian arrival checkpoint (GuardianArrivalPanel inside the Enhanced verifier panel, P2-078b / P2-093). */
export const arrivalPanel = {
  root: (p: Page): Locator => p.getByTestId('guardian-arrival-panel'),
  list: (p: Page): Locator => p.getByTestId('guardian-arrival-list'),
  options: (p: Page): Locator => p.getByTestId('guardian-arrival-option'),
  option: (p: Page, name: RegExp): Locator => p.getByTestId('guardian-arrival-option').filter({ has: p.getByTestId('guardian-arrival-name').filter({ hasText: name }) }),
  confirm: (o: Locator): Locator => o.getByTestId('guardian-arrival-confirm'),
  confirmed: (o: Locator): Locator => o.getByTestId('guardian-arrival-confirmed'),
  error: (p: Page): Locator => p.getByTestId('guardian-arrival-error'),
};
/** P2-093b split Enhanced ready-card: opened from a ready student card; "1. Authorize release" / "2. Confirm physical handoff". */
export const readyCard = {
  splitAvailable: true as boolean,
  /** Ready-list card for a student (DismissalCard <article>), matched by synthetic display name. */
  card: (p: Page, studentName: RegExp): Locator => p.locator('article').filter({ hasText: studentName }).filter({ has: p.getByTestId('handoff-control') }),
  open: (card: Locator): Locator => card.getByTestId('handoff-control'),
  root: (p: Page): Locator => p.getByTestId('enhanced-ready-card'),
  /** data-step on the dialog: which step the server state allows next. */
  stepAttr: async (p: Page): Promise<string | null> => p.getByTestId('enhanced-ready-card').getAttribute('data-step'),
  authorize: (p: Page): Locator => p.getByTestId('enhanced-ready-authorize'),
  physical: (p: Page): Locator => p.getByTestId('enhanced-ready-physical'),
  notice: (p: Page): Locator => p.getByTestId('enhanced-ready-notice'),
  error: (p: Page): Locator => p.getByTestId('enhanced-ready-error'),
  blocked: (p: Page): Locator => p.getByTestId('enhanced-ready-blocked'),
  close: (p: Page): Locator => p.getByTestId('enhanced-ready-card').getByRole('button', { name: 'Close', exact: true }),
};
/** Enhanced verifier panel (QR validate / reserve / commit consumption). Scoped to the panel: the guardian panel has its own "2. Reserve release". */
export const verifierPanel = {
  root: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }),
  visitLine: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }).locator('p.muted').filter({ hasText: /^Visit: \S/ }),
  token: (p: Page): Locator => p.locator('#qr-token'),
  validate: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /Validate QR \(does not consume\)/ }),
  reserve: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /^Reserve release$/ }),
  commit: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /^Commit consumption$/ }),
  continuePhysical: (p: Page): Locator => p.getByRole('region', { name: 'Enhanced verifier panel' }).getByRole('button', { name: /Continue to physical handoff confirm/ }),
  text: async (p: Page): Promise<string> => (await p.getByRole('region', { name: 'Enhanced verifier panel' }).innerText()).replace(/\s+/g, ' '),
};
export const signInVerifier = (p: Page): Locator => p.getByRole('button', { name: /Oak Enhanced Verifier/ });

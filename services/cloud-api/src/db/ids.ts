/** Fixed synthetic fixture IDs — never real students. */
export const IDS = {
  tenant: '11111111-1111-4111-8111-111111111111',
  schoolOak: '22222222-2222-4222-8222-222222222201',
  schoolPine: '22222222-2222-4222-8222-222222222202',
  userOakRcc: '33333333-3333-4333-8333-333333333301',
  userOakTeacher: '33333333-3333-4333-8333-333333333302',
  userPineRcc: '33333333-3333-4333-8333-333333333303',
  /** Oak school_admin — session create/start/close positive path */
  userOakAdmin: '33333333-3333-4333-8333-333333333304',
  /** Oak enhanced_verifier — verification write only (not pickup by default) */
  userOakVerifier: '33333333-3333-4333-8333-333333333305',
  /** Oak primary guardian — Quinn family (synthetic) */
  userOakGuardianAvery: '33333333-3333-4333-8333-333333333306',
  /** Oak secondary guardian — different perms (synthetic) */
  userOakGuardianCasey: '33333333-3333-4333-8333-333333333307',
  /** Pine guardian — cross-family denial fixture */
  userPineGuardian: '33333333-3333-4333-8333-333333333308',
  /**
   * P2-131b: separate Oak guardian linked to Alice + Bob only.
   * Not Avery Quinn — existing Avery/Casey visibility and QA p2-108
   * Avery→Bob invitation tests must stay unchanged.
   */
  userOakGuardianAverySynth: '33333333-3333-4333-8333-333333333309',
  /**
   * Oak staff the RCC client uses as the exception-cover target.
   * Seeded as pickup_staff only. exception_operator is not on this row.
   */
  userOakExceptionCover: '33333333-3333-4333-8333-3333333333a6',
  studentAlice: '44444444-4444-4444-8444-444444444401',
  studentBob: '44444444-4444-4444-8444-444444444402',
  studentCarol: '44444444-4444-4444-8444-444444444403',
  /** Quinn children (Oakridge synthetic ParentView family) */
  studentJordan: '44444444-4444-4444-8444-444444444404',
  studentRiley: '44444444-4444-4444-8444-444444444405',
  familyOak: '55555555-5555-4555-8555-555555555501',
  familyPine: '55555555-5555-4555-8555-555555555502',
  vehicleOak: '66666666-6666-4666-8666-666666666601',
  vehiclePine: '66666666-6666-4666-8666-666666666602',
  driverAlice: '77777777-7777-4777-8777-777777777701',
  credentialOak: '88888888-8888-4888-8888-888888888801',
  /** Seed relationship / invitation IDs */
  relAveryJordan: '99999999-9999-4999-8999-999999999901',
  relAveryRiley: '99999999-9999-4999-8999-999999999902',
  relCaseyJordan: '99999999-9999-4999-8999-999999999903',
  relPineCarol: '99999999-9999-4999-8999-999999999904',
  relAverySynthAlice: '99999999-9999-4999-8999-999999999905',
  relAverySynthBob: '99999999-9999-4999-8999-999999999906',
  inviteCaseyRileyPending: '99999999-9999-4999-8999-999999999911',
  /** Known opaque invitation accept plaintext — tests only; DB stores hash (SEC-013) */
  inviteAcceptTokenCaseyRiley: 'inv_synth_casey_riley_accept_7f3a9c2e1b0d4e5f',
  planJordan: 'aaaa1111-1111-4111-8111-111111111101',
  planRiley: 'aaaa1111-1111-4111-8111-111111111102',
  /** P2-131b: Bob bus plan so Teacher/QA can record a matching bus disposition. */
  planBob: 'aaaa1111-1111-4111-8111-111111111103',
  /** P2-004 Enhanced session + active delegation + QR presentation (synthetic) */
  sessionOakEnhanced: 'bbbb2222-2222-4222-8222-222222222201',
  visitOakEnhanced: 'bbbb2222-2222-4222-8222-222222222211',
  delegationJordanActive: 'cccc3333-3333-4333-8333-333333333301',
  qrPresentationJordan: 'cccc3333-3333-4333-8333-333333333311',
  /** Known opaque presentation plaintext — synthetic tests only; DB stores hash */
  qrOpaqueTokenJordan: 'synth-qr-opaque-jordan-2026-09-17',
  /** P2-010 / SEC-014: public claim row for Jordan (hash stored; plaintext for tests only) */
  claimJordanLive: 'dddd4444-4444-4444-8444-444444444401',
  /** Compatible with Parent demo DEMO_CLAIM_TOKENS.jordanLive */
  claimTokenJordanLive: 'synth-claim-jordan',
  /** P2-015: Jordan dismissal ready on Enhanced session (physical-after-consume) */
  dismissalJordanEnhanced: 'bbbb2222-2222-4222-8222-222222222221',
  /** Active authorized driver for Jordan (Enhanced authorize-release after consume) */
  driverJordan: '77777777-7777-4777-8777-777777777702',
  /** Seeded staff verification on Enhanced visit (driverVerified for authorize-release) */
  verificationJordanEnhanced: 'eeee5555-5555-4555-8555-555555555501',
} as const;

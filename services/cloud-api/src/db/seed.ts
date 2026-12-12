import { IDS } from './ids.js';
import type { DbClient } from './types.js';
import { sha256 } from '../util/hash.js';
import { provisionExpectedDismissals } from '../services/rosterProvisioning.js';

/**
 * Chicago calendar date for synthetic Oakridge demos.
 * Computed at module load (and callable) so Parent Today / session dates do not rot on fixed anchors.
 */
export function computeSeedSchoolDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Same-process school date for seed inserts + Parent Today tests (never a fixed past anchor). */
export const SEED_SCHOOL_DATE = computeSeedSchoolDate();

/**
 * Wipe app rows so `seedSyntheticFixture` can re-run (local / disposable TCP reseeds).
 * Does **not** drop schema or run migrations — DevOps owns migrate for TCP.
 * - pg / pglite: TRUNCATE public base tables CASCADE
 * - sqljs: DELETE FROM all user tables (FK off)
 */
export async function resetSyntheticData(db: DbClient): Promise<void> {
  if (db.driver === 'sqljs') {
    const tables = await db.all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
    );
    await db.exec('PRAGMA foreign_keys = OFF');
    try {
      for (const t of tables) {
        // Identifiers come from sqlite_master only (not user input).
        await db.exec(`DELETE FROM "${t.name.replace(/"/g, '""')}"`);
      }
    } finally {
      await db.exec('PRAGMA foreign_keys = ON');
    }
    return;
  }

  const rows = await db.all<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const list = rows
    .map((r) => `"${String(r.tablename).replace(/"/g, '""')}"`)
    .join(', ');
  await db.exec(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

/** Two-school synthetic fixture (Oakridge + Pinecrest). No real PII.
 *  @returns true when fixture was inserted; false when skipped (tenant already present).
 */
async function upsertSeedPickupPlan(
  db: DbClient,
  id: string,
  studentId: string,
  method: 'car' | 'bus' | 'walker',
  schoolId: string = IDS.schoolOak,
): Promise<void> {
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM pickup_plan WHERE school_id = ? AND student_id = ? AND plan_date = ?`,
    [schoolId, studentId, SEED_SCHOOL_DATE],
  );
  if (existing) return;
  await db.run(
    `INSERT INTO pickup_plan (id, tenant_id, school_id, student_id, plan_date, method, version)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, IDS.tenant, schoolId, studentId, SEED_SCHOOL_DATE, method, 1],
  );
}

/** Idempotent Alice/Bob guardian so Parent can see their dispositions without
 *  changing Avery Quinn or Casey visibility. */
async function upsertSeedAverySyntheticGuardian(
  db: DbClient,
  rolesCol: string,
  permsCol: string,
  roleVal: (roles: string[]) => string | string[],
  permVal: (perms: string[]) => string | string[],
): Promise<void> {
  const userId = IDS.userOakGuardianAverySynth;
  const existingUser = await db.get<{ id: string }>(`SELECT id FROM app_user WHERE id = ?`, [userId]);
  if (!existingUser) {
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
      userId,
      'Avery Synthetic',
      'avery.synthetic@synthetic.invalid',
    ]);
  }
  const existingMem = await db.get<{ id: string }>(
    `SELECT id FROM membership WHERE school_id = ? AND user_id = ?`,
    [IDS.schoolOak, userId],
  );
  if (!existingMem) {
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab10', IDS.tenant, IDS.schoolOak, userId, roleVal(['guardian'])],
    );
  }
  const fullPerms = ['view_today', 'request_plan_change', 'create_delegation'];
  const effectiveFrom = '2026-09-01T00:00:00.000Z';
  for (const [relId, studentId] of [
    [IDS.relAverySynthAlice, IDS.studentAlice],
    [IDS.relAverySynthBob, IDS.studentBob],
  ] as const) {
    const existing = await db.get<{ id: string }>(
      `SELECT id FROM guardian_student_relationship WHERE guardian_user_id = ? AND student_id = ?`,
      [userId, studentId],
    );
    if (existing) continue;
    await db.run(
      `INSERT INTO guardian_student_relationship
        (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [relId, IDS.tenant, IDS.schoolOak, userId, studentId, 'school_roster', permVal(fullPerms), effectiveFrom],
    );
  }
}

export async function seedSyntheticFixture(db: DbClient): Promise<boolean> {
  const existing = await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM tenant');
  if (existing && Number(existing.c) > 0) return false;

  const rolesCol = db.driver === 'sqljs' ? 'roles_json' : 'roles';
  const permsCol = db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
  const roleVal = (roles: string[]) =>
    db.driver === 'sqljs' ? JSON.stringify(roles) : roles;
  const permVal = (perms: string[]) =>
    db.driver === 'sqljs' ? JSON.stringify(perms) : perms;

  await db.transaction(async () => {
    await db.run(`INSERT INTO tenant (id, name) VALUES (?, ?)`, [IDS.tenant, 'Synthetic District Alpha']);

    await db.run(
      `INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, ?, ?, ?)`,
      [IDS.schoolOak, IDS.tenant, 'Oakridge Elementary (synthetic)', 'America/Chicago', 1],
    );
    await db.run(
      `INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, ?, ?, ?)`,
      [IDS.schoolPine, IDS.tenant, 'Pinecrest Elementary (synthetic)', 'America/Chicago', 1],
    );

    const users: Array<[string, string, string]> = [
      [IDS.userOakRcc, 'Oak RCC Operator', 'oak-rcc@synthetic.invalid'],
      [IDS.userOakTeacher, 'Oak Classroom Staff', 'oak-teacher@synthetic.invalid'],
      [IDS.userPineRcc, 'Pine RCC Operator', 'pine-rcc@synthetic.invalid'],
      [IDS.userOakAdmin, 'Oak School Admin', 'oak-admin@synthetic.invalid'],
      [IDS.userOakVerifier, 'Oak Enhanced Verifier', 'oak-verifier@synthetic.invalid'],
      [IDS.userOakGuardianAvery, 'Avery Quinn (demo)', 'avery.quinn@synthetic.invalid'],
      [IDS.userOakGuardianCasey, 'Casey Quinn (demo)', 'casey.quinn@synthetic.invalid'],
      [IDS.userPineGuardian, 'Pine Guardian (demo)', 'pine.guardian@synthetic.invalid'],
      [IDS.userOakExceptionCover, 'Oak Pickup Staff (exception cover)', 'oak-exception-cover@synthetic.invalid'],
    ];
    for (const [id, name, email] of users) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, email]);
    }

    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', IDS.tenant, IDS.schoolOak, IDS.userOakRcc, roleVal(['rcc_operator', 'pickup_staff'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakTeacher,
        roleVal(['classroom_staff']),
      ],
    );
    // Existing authorized-assignment rule (specs/08, specs/18): Oak classroom staff
    // is assigned only to room-101, matching seeded Oak student.classroom_id.
    // No second classroom — switch/union is not granted by this seed.
    await db.run(
      `INSERT INTO staff_classroom_assignment (id, tenant_id, school_id, user_id, classroom_id) VALUES (?, ?, ?, ?, ?)`,
      [
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb101',
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakTeacher,
        'room-101',
      ],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', IDS.tenant, IDS.schoolPine, IDS.userPineRcc, roleVal(['rcc_operator', 'pickup_staff'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', IDS.tenant, IDS.schoolOak, IDS.userOakAdmin, roleVal(['school_admin'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', IDS.tenant, IDS.schoolOak, IDS.userOakVerifier, roleVal(['enhanced_verifier'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6', IDS.tenant, IDS.schoolOak, IDS.userOakGuardianAvery, roleVal(['guardian'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7', IDS.tenant, IDS.schoolOak, IDS.userOakGuardianCasey, roleVal(['guardian'])],
    );
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}) VALUES (?, ?, ?, ?, ?)`,
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8', IDS.tenant, IDS.schoolPine, IDS.userPineGuardian, roleVal(['guardian'])],
    );
    // P2-036b: RCC exception-cover target. pickup_staff only so GET /v1/me
    // returns membership.version. exception_operator is not seeded.
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol}, version) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakExceptionCover,
        roleVal(['pickup_staff']),
        1,
      ],
    );

    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentAlice, IDS.tenant, IDS.schoolOak, 'SYN-OAK-A1', 'Alice Synthetic', 'room-101'],
    );
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentBob, IDS.tenant, IDS.schoolOak, 'SYN-OAK-B2', 'Bob Synthetic', 'room-101'],
    );
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentCarol, IDS.tenant, IDS.schoolPine, 'SYN-PINE-C1', 'Carol Synthetic', 'room-202'],
    );
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentJordan, IDS.tenant, IDS.schoolOak, 'SYN-OAK-J1', 'Jordan Quinn', 'room-101'],
    );
    await db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentRiley, IDS.tenant, IDS.schoolOak, 'SYN-OAK-R1', 'Riley Quinn', 'room-101'],
    );

    await db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyOak,
      IDS.tenant,
      IDS.schoolOak,
      'Quinn Family (synthetic)',
    ]);
    await db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyPine,
      IDS.tenant,
      IDS.schoolPine,
      'Pine Family A',
    ]);

    const effectiveFrom = '2026-09-01T00:00:00.000Z';
    const fullPerms = ['view_today', 'request_plan_change', 'create_delegation'];
    const restrictedPerms = ['view_today'];

    await db.run(
      `INSERT INTO guardian_student_relationship
        (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.relAveryJordan,
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakGuardianAvery,
        IDS.studentJordan,
        'school_roster',
        permVal(fullPerms),
        effectiveFrom,
      ],
    );
    await db.run(
      `INSERT INTO guardian_student_relationship
        (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.relAveryRiley,
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakGuardianAvery,
        IDS.studentRiley,
        'school_roster',
        permVal(fullPerms),
        effectiveFrom,
      ],
    );
    await db.run(
      `INSERT INTO guardian_student_relationship
        (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from, restriction_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.relCaseyJordan,
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakGuardianCasey,
        IDS.studentJordan,
        'school_roster',
        permVal(restrictedPerms),
        effectiveFrom,
        'synthetic-restricted-visibility',
      ],
    );
    await db.run(
      `INSERT INTO guardian_student_relationship
        (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.relPineCarol,
        IDS.tenant,
        IDS.schoolPine,
        IDS.userPineGuardian,
        IDS.studentCarol,
        'school_roster',
        permVal(fullPerms),
        effectiveFrom,
      ],
    );

    // Casey → Riley awaiting school approval (school-issued invitation + accept token hash)
    const inviteExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await db.run(
      `INSERT INTO guardian_invitation
        (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol}, note, accept_token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.inviteCaseyRileyPending,
        IDS.tenant,
        IDS.schoolOak,
        IDS.familyOak,
        IDS.userOakGuardianCasey,
        IDS.studentRiley,
        IDS.userOakAdmin,
        'pending_school_approval',
        permVal(restrictedPerms),
        'Synthetic pending school approval link',
        sha256(IDS.inviteAcceptTokenCaseyRiley),
        inviteExpires,
      ],
    );

    // P2-131b: date-independent SEED_SCHOOL_DATE plans so Teacher/QA can exercise
    // bus and walker success as well as METHOD_MISMATCH (no plan / wrong method).
    //   Alice  — no plan (refusal)
    //   Bob    — bus
    //   Jordan — car (unchanged)
    //   Riley  — walker (was car; car remains on Jordan)
    await upsertSeedPickupPlan(db, IDS.planJordan, IDS.studentJordan, 'car');
    await upsertSeedPickupPlan(db, IDS.planRiley, IDS.studentRiley, 'walker');
    await upsertSeedPickupPlan(db, IDS.planBob, IDS.studentBob, 'bus');
    await upsertSeedAverySyntheticGuardian(db, rolesCol, permsCol, roleVal, permVal);

    await db.run(
      `INSERT INTO vehicle (id, tenant_id, school_id, plate_jurisdiction, plate_normalized, family_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.vehicleOak, IDS.tenant, IDS.schoolOak, 'TX', 'SYN001', IDS.familyOak],
    );
    await db.run(
      `INSERT INTO vehicle (id, tenant_id, school_id, plate_jurisdiction, plate_normalized, family_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.vehiclePine, IDS.tenant, IDS.schoolPine, 'TX', 'SYN002', IDS.familyPine],
    );

    await db.run(
      `INSERT INTO rfid_credential (id, tenant_id, school_id, identifier, status, vehicle_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.credentialOak, IDS.tenant, IDS.schoolOak, 'TAG-OAK-001', 'active', IDS.vehicleOak],
    );
    // Synthetic PAIR: convention used by Edge fixtures / conflict detector
    await db.run(
      `INSERT INTO rfid_credential (id, tenant_id, school_id, identifier, status, vehicle_id) VALUES (?, ?, ?, ?, ?, ?)`,
      ['88888888-8888-4888-8888-888888888802', IDS.tenant, IDS.schoolOak, 'PAIR:SYN001', 'active', IDS.vehicleOak],
    );

    await db.run(
      `INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.driverAlice, IDS.tenant, IDS.schoolOak, 'driver-alice-parent', IDS.studentAlice, 'active'],
    );
    await db.run(
      `INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.driverJordan, IDS.tenant, IDS.schoolOak, 'driver-jordan-delegate-pat', IDS.studentJordan, 'active'],
    );

    await db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolOak, 1]);
    await db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolPine, 1]);

    // P2-004 / RG-011: Enhanced session + active Jordan delegation + QR presentation (synthetic)
    await db.run(
      `INSERT INTO dismissal_session
        (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.sessionOakEnhanced,
        IDS.tenant,
        IDS.schoolOak,
        SEED_SCHOOL_DATE,
        'ENHANCED_SECURITY',
        1,
        'active',
        1,
      ],
    );
    await db.run(
      `INSERT INTO lane (id, school_id, session_id, capacity) VALUES (?, ?, ?, ?)`,
      ['L1', IDS.schoolOak, IDS.sessionOakEnhanced, 6],
    );
    await db.run(
      `INSERT INTO vehicle_visit
        (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.visitOakEnhanced,
        IDS.tenant,
        IDS.schoolOak,
        IDS.sessionOakEnhanced,
        'L1',
        IDS.vehicleOak,
        IDS.familyOak,
        'queued',
        1,
      ],
    );
    await db.run(
      `INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`,
      [IDS.visitOakEnhanced, IDS.studentJordan],
    );
    // P2-015: Jordan ready_for_pickup on Enhanced visit — physical-after-consume live path.
    // Consume (reserve→commit) stays separate; staff then authorize-release → confirm-physical.
    await db.run(
      `INSERT INTO student_dismissal
        (id, tenant_id, school_id, session_id, student_id, visit_id, state, release_commit_id, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.dismissalJordanEnhanced,
        IDS.tenant,
        IDS.schoolOak,
        IDS.sessionOakEnhanced,
        IDS.studentJordan,
        IDS.visitOakEnhanced,
        'ready_for_pickup',
        null,
        1,
      ],
    );
    // P2-131b R2: seed inserts this session as already-active (bypasses startSession),
    // so provision expected rows for the other active Oak students. Jordan already has
    // a row and is skipped (NOT EXISTS / unique).
    await provisionExpectedDismissals(db, {
      id: IDS.sessionOakEnhanced,
      tenant_id: IDS.tenant,
      school_id: IDS.schoolOak,
    });
    await db.run(
      `INSERT INTO driver_verification
        (id, visit_id, verifier_user_id, method, person_ref, authorization_revision)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        IDS.verificationJordanEnhanced,
        IDS.visitOakEnhanced,
        IDS.userOakVerifier,
        'staff_visual_id_check',
        'delegate-pat-synthetic',
        1,
      ],
    );
    // Relative pickup window + claim TTL — never absolute calendar anchors that expire on wall clock.
    const nowMs = Date.now();
    const windowStart = new Date(nowMs - 60 * 60 * 1000).toISOString(); // now - 1h
    const windowEnd = new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString(); // now + 7d
    await db.run(
      `INSERT INTO delegation
        (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
         school_date, window_start, window_end, creator_user_id,
         authorization_revision, state, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        IDS.delegationJordanActive,
        IDS.tenant,
        IDS.schoolOak,
        IDS.studentJordan,
        'Pat Delegate (synthetic)',
        '+15555550100',
        SEED_SCHOOL_DATE,
        windowStart,
        windowEnd,
        IDS.userOakGuardianAvery,
        1,
        'active',
        1,
      ],
    );
    // Presentation far-future TTL for local tests (not a live claim; avoids wall-clock rot).
    const presentationExpires = '2099-01-01T00:00:00.000Z';
    await db.run(
      `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version)
       VALUES (?, ?, ?, ?, ?)`,
      [
        IDS.qrPresentationJordan,
        IDS.delegationJordanActive,
        sha256(IDS.qrOpaqueTokenJordan),
        presentationExpires,
        1,
      ],
    );
    // P2-010 / SEC-014: opaque claim token for Oakridge Jordan (Parent synth-claim-jordan).
    // Claim link expiry = window end (relative now+7d). Hash only in DB.
    await db.run(
      `INSERT INTO delegation_claim
        (id, tenant_id, school_id, delegation_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        IDS.claimJordanLive,
        IDS.tenant,
        IDS.schoolOak,
        IDS.delegationJordanActive,
        sha256(IDS.claimTokenJordanLive),
        windowEnd,
      ],
    );
  });
  return true;
}

import { IDS } from './ids.js';
import type { DbClient } from './types.js';

/** Two-school synthetic fixture (Oakridge + Pinecrest). No real PII. */
export async function seedSyntheticFixture(db: DbClient): Promise<void> {
  const existing = await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM tenant');
  if (existing && Number(existing.c) > 0) return;

  const rolesCol = db.driver === 'sqljs' ? 'roles_json' : 'roles';
  const roleVal = (roles: string[]) =>
    db.driver === 'sqljs' ? JSON.stringify(roles) : roles;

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

    await db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyOak,
      IDS.tenant,
      IDS.schoolOak,
      'Oak Family A',
    ]);
    await db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyPine,
      IDS.tenant,
      IDS.schoolPine,
      'Pine Family A',
    ]);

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

    await db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolOak, 1]);
    await db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolPine, 1]);
  });
}

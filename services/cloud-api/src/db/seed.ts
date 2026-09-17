import { IDS } from './ids.js';
import type { SqliteDb } from './client.js';

/** Two-school synthetic fixture (Oakridge + Pinecrest). No real PII. */
export function seedSyntheticFixture(db: SqliteDb): void {
  const existing = db.get<{ c: number }>('SELECT COUNT(*) AS c FROM tenant');
  if (existing && Number(existing.c) > 0) return;

  db.transaction(() => {
    db.run(`INSERT INTO tenant (id, name) VALUES (?, ?)`, [IDS.tenant, 'Synthetic District Alpha']);

    db.run(
      `INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, ?, ?, ?)`,
      [IDS.schoolOak, IDS.tenant, 'Oakridge Elementary (synthetic)', 'America/Chicago', 1],
    );
    db.run(
      `INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, ?, ?, ?)`,
      [IDS.schoolPine, IDS.tenant, 'Pinecrest Elementary (synthetic)', 'America/Chicago', 1],
    );

    const users: Array<[string, string, string]> = [
      [IDS.userOakRcc, 'Oak RCC Operator', 'oak-rcc@synthetic.invalid'],
      [IDS.userOakTeacher, 'Oak Classroom Staff', 'oak-teacher@synthetic.invalid'],
      [IDS.userPineRcc, 'Pine RCC Operator', 'pine-rcc@synthetic.invalid'],
    ];
    for (const [id, name, email] of users) {
      db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, email]);
    }

    db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json) VALUES (?, ?, ?, ?, ?)`,
      ['m-oak-rcc', IDS.tenant, IDS.schoolOak, IDS.userOakRcc, JSON.stringify(['rcc_operator', 'pickup_staff'])],
    );
    db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json) VALUES (?, ?, ?, ?, ?)`,
      [
        'm-oak-teacher',
        IDS.tenant,
        IDS.schoolOak,
        IDS.userOakTeacher,
        JSON.stringify(['classroom_staff']),
      ],
    );
    db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json) VALUES (?, ?, ?, ?, ?)`,
      ['m-pine-rcc', IDS.tenant, IDS.schoolPine, IDS.userPineRcc, JSON.stringify(['rcc_operator', 'pickup_staff'])],
    );

    db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentAlice, IDS.tenant, IDS.schoolOak, 'SYN-OAK-A1', 'Alice Synthetic', 'room-101'],
    );
    db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentBob, IDS.tenant, IDS.schoolOak, 'SYN-OAK-B2', 'Bob Synthetic', 'room-101'],
    );
    db.run(
      `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.studentCarol, IDS.tenant, IDS.schoolPine, 'SYN-PINE-C1', 'Carol Synthetic', 'room-202'],
    );

    db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyOak,
      IDS.tenant,
      IDS.schoolOak,
      'Oak Family A',
    ]);
    db.run(`INSERT INTO family (id, tenant_id, school_id, label) VALUES (?, ?, ?, ?)`, [
      IDS.familyPine,
      IDS.tenant,
      IDS.schoolPine,
      'Pine Family A',
    ]);

    db.run(
      `INSERT INTO vehicle (id, tenant_id, school_id, plate_jurisdiction, plate_normalized, family_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.vehicleOak, IDS.tenant, IDS.schoolOak, 'TX', 'SYN001', IDS.familyOak],
    );
    db.run(
      `INSERT INTO vehicle (id, tenant_id, school_id, plate_jurisdiction, plate_normalized, family_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.vehiclePine, IDS.tenant, IDS.schoolPine, 'TX', 'SYN002', IDS.familyPine],
    );


    db.run(
      `INSERT INTO rfid_credential (id, tenant_id, school_id, identifier, status, vehicle_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.credentialOak, IDS.tenant, IDS.schoolOak, 'TAG-OAK-001', 'active', IDS.vehicleOak],
    );
    // Synthetic PAIR: convention used by Edge fixtures / conflict detector
    db.run(
      `INSERT INTO rfid_credential (id, tenant_id, school_id, identifier, status, vehicle_id) VALUES (?, ?, ?, ?, ?, ?)`,
      ['88888888-8888-4888-8888-888888888802', IDS.tenant, IDS.schoolOak, 'PAIR:SYN001', 'active', IDS.vehicleOak],
    );

    db.run(
      `INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status) VALUES (?, ?, ?, ?, ?, ?)`,
      [IDS.driverAlice, IDS.tenant, IDS.schoolOak, 'driver-alice-parent', IDS.studentAlice, 'active'],
    );

    db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolOak, 1]);
    db.run(`INSERT INTO edge_controller_epoch (school_id, epoch) VALUES (?, ?)`, [IDS.schoolPine, 1]);
  });
}

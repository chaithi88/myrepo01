/** P2-106s diag: concurrent decideInvitation('approve') x3 on one invitation, capture the raw errors behind 500 INTERNAL. Synthetic only. */
import { randomUUID } from 'node:crypto';
const R = process.env.PROBE_ROOT ?? '/workspace/rideguard-wt-security-p2108s/services/cloud-api';
const { seedSyntheticFixture } = await import(`${R}/src/db/seed.ts`);
const { IDS } = await import(`${R}/src/db/ids.ts`);
const svc = await import(`${R}/src/services/guardianService.ts`);
const { openProbeDb, probeDrop } = await import('./probe-db.mts');
const DRIVER = process.env.PROBE_DRIVER ?? 'pg';
const db: any = await openProbeDb(R, DRIVER, seedSyntheticFixture);
const actor = (id: string) => ({ actorId: id, tenantId: IDS.tenant, schoolId: IDS.schoolOak, roles: ['school_admin'] });
const errs: Record<string, number> = {};
for (let i = 0; i < 8; i++) {
  const g = randomUUID();
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-106s diag', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
  await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]);
  const inv = await svc.createInvitation(db, actor(IDS.userOakAdmin), { guardianUserId: g, studentId: IDS.studentAlice });
  const rs = await Promise.allSettled([1, 2, 3].map(() => svc.decideInvitation(db, actor(IDS.userOakAdmin) as any, inv.invitationId, 'approve', { expectedVersion: 1 })));
  for (const r of rs) { const k = r.status === 'fulfilled' ? 'ok' : `${(r.reason as any)?.code ?? ''} ${(r.reason as any)?.constraint ?? ''} ${String((r.reason as any)?.message).slice(0, 140)}`; errs[k] = (errs[k] ?? 0) + 1; }
}
console.log(`DIAG[${DRIVER}] concurrent approve x3, 8 rounds: ${JSON.stringify(errs, null, 1)}`);
await db.close(); await probeDrop();

const pg=require(process.env.PG_MODULE);
const q=`SELECT
 to_regclass('session_closure_report') IS NOT NULL m0013_closure, to_regclass('exception_secondary_approval') IS NOT NULL m0013_approval, to_regclass('visit_disassociation') IS NOT NULL m0013_disassoc,
 to_regclass('exception_resolution_proposal') IS NOT NULL m0014_proposal,
 EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='student_dismissal' AND column_name='hold_reason') m0015_hold_reason,
 EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='student_dismissal' AND column_name='retain_responsible_staff_id') m0015_retain_staff,
 to_regclass('visit_party') IS NOT NULL m0016_visit_party,
 EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='idempotency_record' AND column_name='response_status') m0012_resp_status,
 to_regclass('rg_lock_probe') IS NOT NULL rg_lock_probe,
 (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public') tables`;
(async()=>{const out={at:new Date().toISOString()};for(const db of ['rideguard_cloud','rideguard_edge']){const c=new pg.Client({host:'127.0.0.1',port:5432,user:'rideguard',password:'rideguard',database:db});await c.connect();out[db]=(await c.query(q)).rows[0];await c.end();}console.log(JSON.stringify(out,null,1));})();

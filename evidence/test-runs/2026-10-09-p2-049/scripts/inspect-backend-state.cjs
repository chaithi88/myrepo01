const pg = require(require('path').resolve(__dirname, '../../../../node_modules/pg'));
const fs = require('fs');
const base = process.env.RG_QA_PG_BASE_URL; // e.g. postgresql://rg_qa_p2049:<throwaway-pw>@127.0.0.1:55449/
(async () => {
  const guards = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse);
  for (const g of guards) {
    const c = new pg.Client({ connectionString: base + g.current_database });
    await c.connect();
    const q = async (s, p=[]) => (await c.query(s, p)).rows;
    console.log(`== ${g.current_database} (${g.file.split('/').pop()})`);
    console.log(JSON.stringify((await q(`SELECT inet_server_addr()::text a, inet_server_port() p, current_database() d`))[0]));
    console.log('delegations inserted by suite (eeee*):', JSON.stringify(await q(`SELECT id, state, consumption_release_commit_id IS NOT NULL AS consumed FROM delegation WHERE id::text NOT IN (SELECT id::text FROM delegation ORDER BY created_at LIMIT 0) AND id::text ~ '^(eeee|aaaa|bbbb|cccc|dddd|ffff)' ORDER BY id::text`)));
    console.log('qr_presentation rows:', (await q(`SELECT count(*)::int n FROM qr_presentation`))[0].n);
    console.log('edge_controller_epoch:', JSON.stringify(await q(`SELECT school_id, epoch FROM edge_controller_epoch ORDER BY school_id`)));
    for (const t of ['release_reservation','release_commit','idempotency_record','audit_event']) {
      try { console.log(`${t}:`, (await q(`SELECT count(*)::int n FROM ${t}`))[0].n); } catch (e) { console.log(`${t}: n/a (${e.message.split('\n')[0]})`); }
    }
    console.log('pg_stat_database xact_commit:', (await q(`SELECT xact_commit::int n FROM pg_stat_database WHERE datname=current_database()`))[0].n);
    await c.end();
  }
})().catch(e => { console.error(e); process.exit(1); });

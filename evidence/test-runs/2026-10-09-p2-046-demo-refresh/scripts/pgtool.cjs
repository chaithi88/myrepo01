// P2-046 DevOps helper: backup (JSON row dump), counts, apply-sql. node-pg only (no pg_dump on box).
const path = require('path'); const fs = require('fs');
const pg = require(process.env.PG_MODULE || 'pg');
const cfg = (db) => ({ host: '127.0.0.1', port: 5432, user: 'rideguard', password: 'rideguard', database: db });
async function tables(c) { return (await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1`)).rows.map(r => r.table_name); }
async function counts(db) { const c = new pg.Client(cfg(db)); await c.connect(); const out = {}; for (const t of await tables(c)) out[t] = (await c.query(`SELECT count(*)::int n FROM "${t}"`)).rows[0].n; await c.end(); return out; }
(async () => {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === 'counts') { const r = { at: new Date().toISOString() }; for (const db of a) r[db] = await counts(db); console.log(JSON.stringify(r, null, 2)); }
  else if (cmd === 'backup') { const dir = a[0]; const man = { at: new Date().toISOString(), dbs: {} };
    for (const db of a.slice(1)) { const c = new pg.Client(cfg(db)); await c.connect(); const d = path.join(dir, db); fs.mkdirSync(d, { recursive: true });
      const cols = (await c.query(`SELECT table_name, column_name, data_type, is_nullable, column_default, ordinal_position FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position`)).rows;
      fs.writeFileSync(path.join(d, '_columns.json'), JSON.stringify(cols, null, 1));
      man.dbs[db] = { tables: {} };
      for (const t of await tables(c)) { const rows = (await c.query(`SELECT * FROM "${t}"`)).rows; fs.writeFileSync(path.join(d, t + '.json'), JSON.stringify(rows, null, 1)); man.dbs[db].tables[t] = rows.length; }
      await c.end(); }
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(man, null, 2)); console.log(JSON.stringify(man, null, 2)); }
  else if (cmd === 'apply') { const [db, file] = a; const c = new pg.Client(cfg(db)); await c.connect(); await c.query('BEGIN'); try { await c.query(fs.readFileSync(file, 'utf8')); await c.query('COMMIT'); console.log(`applied ${path.basename(file)} to ${db} (single transaction)`); } catch (e) { await c.query('ROLLBACK'); console.error('ROLLBACK', e.message); process.exitCode = 1; } await c.end(); }
  else if (cmd === 'q') { const c = new pg.Client(cfg(a[0])); await c.connect(); const r = await c.query(a[1], a.slice(2)); console.log(JSON.stringify(r.rows, null, 2)); await c.end(); }
})().catch(e => { console.error(e); process.exit(1); });

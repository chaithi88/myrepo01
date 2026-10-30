// read-only helper: node sqlfile.mjs <db> <file.sql>  -> prints rows as TSV
import fs from 'node:fs';
import pg from '/workspace/rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/pg/lib/index.js';
const [db,f]=process.argv.slice(2); const c=new pg.Client({host:'127.0.0.1',port:5432,user:'rideguard',password:'rideguard',database:db}); await c.connect();
await c.query('SET default_transaction_read_only = on');
const r=await c.query(fs.readFileSync(f,'utf8')); console.log(r.fields.map(x=>x.name).join('\t')); for(const row of r.rows) console.log(Object.values(row).join('\t')); await c.end();

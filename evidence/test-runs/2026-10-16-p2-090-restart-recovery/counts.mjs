import pg from '/workspace/rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/pg/lib/index.js';
const db=process.argv[2]; const c=new pg.Client({host:'127.0.0.1',port:5432,user:'rideguard',password:'rideguard',database:db}); await c.connect();
const t=(await c.query("select tablename from pg_tables where schemaname='public' order by 1")).rows;
for(const {tablename} of t){const r=await c.query(`select count(*)::int n from "${tablename}"`);console.log(`${tablename}=${r.rows[0].n}`);} await c.end();

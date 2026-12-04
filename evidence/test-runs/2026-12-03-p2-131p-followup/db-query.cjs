const {Client}=require('/workspace/rideguard-wt-parent-p131p-api/infra/tcp-postgres/node_modules/pg');
(async()=>{const c=new Client({connectionString:'postgresql://rideguard:rideguard@127.0.0.1:55496/rideguard_cloud'});await c.connect();
for (const q of process.argv.slice(2)){const r=await c.query(q);console.log(JSON.stringify(r.rows));}
await c.end()})()

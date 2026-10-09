// P2-054s re-run of the P2-042g sql-prep audit against a505fec (path re-pointed). Static, no DB.
import fs from 'node:fs'; import path from 'node:path';
const R = '/workspace/rideguard-wt-security-p2054s/services/cloud-api';
const { rewriteSqliteSqlForPg } = await import(`${R}/src/db/sql-prep.ts`);
const old = (sql: string) => { let o = sql; if (/^\s*SELECT\b/i.test(o)) { o = o.replace(/\broles_json\b/g, 'roles AS roles_json'); o = o.replace(/\bpermissions_json\b/g, 'permissions AS permissions_json'); } else { o = o.replace(/\broles_json\b/g, 'roles'); o = o.replace(/\bpermissions_json\b/g, 'permissions'); } o = o.replace(/\bactive\s*=\s*1\b/gi, 'active = TRUE').replace(/\bactive\s*=\s*0\b/gi, 'active = FALSE'); return o; };
const files: string[] = []; const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && files.push(p); } }; walk(`${R}/src`);
let n = 0, changed = 0, whereHits = 0;
for (const f of files) { const src = fs.readFileSync(f, 'utf8'); for (const m of src.matchAll(/roles_json|permissions_json/g)) {
  const st = src.lastIndexOf('`', m.index!); const en = src.indexOf('`', m.index!); if (st < 0 || en < 0) continue;
  let sql = src.slice(st + 1, en).replace(/\$\{permsCol\(db\)\}/g, 'permissions').replace(/\$\{rolesCol\(db\)\}/g, 'roles').replace(/\$\{[^}]*\}/g, 'X');
  if (!/^\s*(SELECT|INSERT|UPDATE|WITH|DELETE)\b/i.test(sql)) continue; n++;
  const a = old(sql), b = rewriteSqliteSqlForPg(sql);
  const where = sql.split(/\bWHERE\b/i).slice(1).join(' ');
  if (/roles_json|permissions_json/.test(where)) { whereHits++; console.log(`WHERE-USE ${path.relative(R, f)}: ${sql.replace(/\s+/g, ' ').slice(0, 200)}`); }
  if (a !== b) { changed++; console.log(`CHANGED ${path.relative(R, f)}\n  in : ${sql.replace(/\s+/g, ' ').slice(0, 220)}\n  old: ${a.replace(/\s+/g, ' ').slice(0, 220)}\n  new: ${b.replace(/\s+/g, ' ').slice(0, 220)}`); }
} }
console.log(`statements=${n} changed=${changed} whereUses=${whereHits}`);
const edge = ['SELECT roles_json FROM membership WHERE roles_json LIKE ?', 'SELECT m.roles_json AS r FROM membership m', 'SELECT x FROM t ORDER BY roles_json ASC', 'SELECT roles_json as roles_json FROM m', 'WITH a AS (SELECT roles_json FROM membership) SELECT * FROM a', 'SELECT ROLES_JSON FROM m', 'SELECT id FROM membership WHERE school_id = ? AND user_id = ? AND roles_json IS NOT NULL'];
for (const e of edge) console.log(`EDGE ${e}\n  old: ${old(e)}\n  new: ${rewriteSqliteSqlForPg(e)}`);

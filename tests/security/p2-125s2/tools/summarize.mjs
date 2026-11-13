// usage: node summarize.mjs <evidence-dir>  -> per-leg verdict counts from the probe JSON (BAD + FINDING are NOT test failures of the harness: exit 1/3 is the findings convention)
import fs from 'node:fs'; import path from 'node:path';
const d = process.argv[2]; const rows = [];
for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); const c = {};
  for (const k of Object.keys(j.rec)) for (const s of j.rec[k].steps ?? []) c[s.verdict] = (c[s.verdict] ?? 0) + 1;
  rows.push(`${f.padEnd(52)} driver=${j.driver} expect=${j.expect} BAD=${j.bad.length} ${Object.entries(c).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
console.log(rows.join('\n'));

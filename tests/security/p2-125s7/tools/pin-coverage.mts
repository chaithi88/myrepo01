/** P2-125s7 R-RAW-2: compare every RAW_AUDIT_EMITTER_ALLOWED_KEYS entry with live emitted payloads collected by the env-gated audit dump
 * (tests/security/p2-125s5/audit-dump.mts, PROBE_AUDIT_DUMP_DIR) across many probes. usage: node --import tsx pin-coverage.mts <dumpDir> <cloud-api root>
 * Per pin entry: rows seen, emitted top-level keys, VIOLATION = emitted key not in the pin, OVERPIN (Info) = pinned key never emitted. Values never read. */
import fs from 'node:fs'; import path from 'node:path';
const [dir, root] = process.argv.slice(2);
const RA = await import(path.join(root, 'src/util/rawAudit.ts')); const PIN: Record<string, readonly string[]> = RA.RAW_AUDIT_EMITTER_ALLOWED_KEYS;
const seen: Record<string, { rows: number; keys: Set<string>; probes: Set<string> }> = {};
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const ev of Object.values<any>(j.events ?? {})) {
    if (!ev.keys) continue;
    const cols = ev.table === 'outbox_event' ? ['payload'] : ['before_state', 'after_state'];
    for (const col of cols) {
      const top = new Set<string>(); let any = false;
      for (const p of Object.keys(ev.keys)) { if (!p.startsWith(col)) continue; const rest = p.slice(col.length); if (!rest.startsWith('.')) continue; any = true; top.add(rest.slice(1).split(/[.[]/)[0]); }
      const pk = `${ev.kind}.${col}`; if (!(pk in PIN)) continue;
      const s = (seen[pk] ??= { rows: 0, keys: new Set(), probes: new Set() }); s.rows += ev.rows; s.probes.add(f); top.forEach((k) => s.keys.add(k)); void any;
    }
    if (ev.table === 'audit_event') for (const col of ['before_state', 'after_state']) { const pk = `${ev.kind}.${col}`; if (pk in PIN) (seen[pk] ??= { rows: 0, keys: new Set(), probes: new Set() }).rows += 0; }
  }
}
let viol = 0, covered = 0; const lines: string[] = [];
for (const [pk, pin] of Object.entries(PIN)) {
  const s = seen[pk]; if (!s) { lines.push(`NOT-EXERCISED ${pk} pin=[${pin.join(',')}]`); continue; }
  covered++; const extra = [...s.keys].filter((k) => !pin.includes(k)); const over = pin.filter((k) => !s.keys.has(k)); if (extra.length) viol++;
  lines.push(`${extra.length ? 'VIOLATION' : 'OK'} ${pk} rows=${s.rows} probes=${s.probes.size} emitted=[${[...s.keys].sort().join(',')}]${extra.length ? ` UNPINNED=[${extra.join(',')}]` : ''}${over.length ? ` overpin(Info)=[${over.join(',')}]` : ''}`);
}
console.log(`# pin entries=${Object.keys(PIN).length} exercised=${covered} violations=${viol} dumps=${fs.readdirSync(dir).filter((x) => x.endsWith('.json')).length}`);
for (const l of lines.sort()) console.log(l);
process.exitCode = viol ? 1 : 0;

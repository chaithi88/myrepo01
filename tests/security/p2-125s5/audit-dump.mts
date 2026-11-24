/** P2-125s5 k-b (RG Security, Mon 2026-11-23 CT): env-gated audit/outbox payload inventory, called from closeCtx before the probe db is dropped.
 * PROBE_AUDIT_DUMP_DIR=<dir> -> <dir>/<probe>-<driver>.json : per action/event_type: rows, key paths (deep), value classes found per key path
 * (email, phone, sha256-hex, long opaque token, synthetic marker), reason-column stats. Values are never written, only classes and key paths.
 * Local synthetic only. No product code. */
import fs from 'node:fs'; import path from 'node:path';
const CLASSES: [string, RegExp][] = [
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
  ['phone', /\+?\d[\d\s().-]{8,}\d/],
  ['sha256hex', /\b[0-9a-f]{64}\b/i],
  ['opaqueToken', /\b(?![0-9a-f]{8}-[0-9a-f]{4}-)[A-Za-z0-9_-]{32,}\b/],
  ['syntheticMarker', /synthetic\.invalid|S5AU3|S5RAW/],
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const parse = (v: any) => { if (v == null) return null; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };
function walk(v: any, p: string, out: Map<string, Set<string>>) {
  if (Array.isArray(v)) { v.forEach((x) => walk(x, `${p}[]`, out)); if (!v.length) (out.get(p) ?? out.set(p, new Set()).get(p)!); return; }
  if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, p ? `${p}.${k}` : k, out); return; }
  const s = out.get(p) ?? out.set(p, new Set()).get(p)!;
  if (v == null) { s.add('null'); return; }
  const str = String(v); s.add(typeof v);
  if (typeof v === 'string' && UUID.test(str)) { s.add('uuid'); return; }
  for (const [n, re] of CLASSES) if (re.test(str)) s.add(`HIT:${n}`);
}
export async function auditDump(db: any, driver: string) {
  const dir = process.env.PROBE_AUDIT_DUMP_DIR; if (!dir || !db) return;
  const probe = path.basename(process.argv.find((a) => /\.test\.m?ts$/.test(a)) ?? 'unknown').replace(/\.test\.m?ts$/, '');
  const agg: Record<string, any> = {};
  const add = (table: string, kind: string, entity: string, cols: Record<string, any>, reason: any) => {
    const k = `${table}:${kind}`; const a = (agg[k] ??= { table, kind, entityTypes: new Set(), rows: 0, keys: new Map(), reason: { nonNull: 0, distinct: new Set(), classes: new Set() } });
    a.rows++; a.entityTypes.add(entity);
    for (const [c, v] of Object.entries(cols)) { const pv = parse(v); walk(pv, c, a.keys); }
    if (reason != null) { a.reason.nonNull++; a.reason.distinct.add(String(reason)); for (const [n, re] of CLASSES) if (re.test(String(reason))) a.reason.classes.add(n); }
  };
  try {
    for (const r of await db.all(`SELECT action, entity_type, reason, before_state, after_state FROM audit_event`)) add('audit_event', String(r.action), String(r.entity_type), { before_state: r.before_state, after_state: r.after_state }, r.reason);
  } catch (e: any) { agg['audit_event:ERROR'] = { error: String(e?.message ?? e) }; }
  let ob: any[] = [];
  try { ob = await db.all(`SELECT event_type, aggregate_id, payload AS p FROM outbox_event`); } catch { try { ob = await db.all(`SELECT event_type, aggregate_id, payload_json AS p FROM outbox_event`); } catch (e: any) { agg['outbox_event:ERROR'] = { error: String(e?.message ?? e) }; } }
  for (const r of ob) add('outbox_event', String(r.event_type), 'aggregate', { payload: r.p }, null);
  const out = Object.fromEntries(Object.entries(agg).map(([k, a]: any) => [k, a.error ? a : {
    table: a.table, kind: a.kind, rows: a.rows, entityTypes: [...a.entityTypes],
    keys: Object.fromEntries([...a.keys.entries()].sort().map(([p, s]: any) => [p, [...s].sort()])),
    reason: { nonNull: a.reason.nonNull, distinctCount: a.reason.distinct.size, classes: [...a.reason.classes], constant: a.reason.distinct.size <= 1 },
  }]));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${probe}-${driver}.json`), JSON.stringify({ probe, driver, at: new Date().toISOString(), events: out }, null, 1));
}

// P2-099 throwaway-port probe helper (default 127.0.0.1:4900, refuses demo ports) (from P2-046/P2-089; GET only used in P2-092): node req.mjs <label> <actorId> <METHOD> <path> [jsonBody] [idemKey]
// Mints the documented local signed-synthetic token in-process; never prints it.
import fs from 'node:fs';
import { mintSyntheticToken } from '/workspace/rideguard-wt-devops-p2089/packages/api-client/dist/index.js';
const [label, actor, method, p, body, idem] = process.argv.slice(2);
const BASE = process.env.BASE || 'http://127.0.0.1:4900';
if (/:(4000|4100|3002|3003|5173)\b/.test(BASE)) { console.error('refusing demo port'); process.exit(2); }
const school = process.env.SCHOOL || '22222222-2222-4222-8222-222222222201';
const headers = { Authorization: `Bearer ${mintSyntheticToken(actor)}`, 'X-School-Id': school };
if (body) headers['content-type'] = 'application/json';
if (idem) headers['Idempotency-Key'] = idem;
const res = await fetch(`${BASE}${p}`, { method, headers, body: body || undefined });
const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
const rec = { label, at: new Date().toISOString(), actor, method, path: p, requestBody: body ? JSON.parse(body) : undefined, idempotencyKey: idem, status: res.status, code: json?.code ?? null, body: json };
const dir = new URL('../probes/', import.meta.url); fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL(`${label}.json`, dir), JSON.stringify(rec, null, 2));
console.log(`${label}: ${res.status} ${json?.code ?? ''}`); if (process.env.SHOW) console.log(JSON.stringify(json, null, 2).slice(0, Number(process.env.SHOW)));

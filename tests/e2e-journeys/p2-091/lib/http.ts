/**
 * TASK-P2-091 (QA-owned): real-HTTP client for the QA cloud-api (fetch over TCP to 127.0.0.1:4185).
 * Auth: AUTH_MODE=signed-synthetic HS256 Bearer minted with the product test helper mintSyntheticToken
 * (same as tests/acceptance/helpers.ts). Every request/response is appended to http-bodies.jsonl.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mintSyntheticToken } from '../../../../services/cloud-api/src/auth/syntheticToken.js';
import { API_BASE } from './stack.ts';

export interface Res { status: number; body: any; text: string; ms: number }
let bodiesFile: string | undefined;
let ctxLabel = { journey: '', step: '' };
export function setBodiesFile(f: string) { bodiesFile = f; }
export function setCtx(journey: string, step: string) { ctxLabel = { journey, step }; }

const REDACT_KEYS = /token|opaque|claim/i;
function redactBody(b: unknown): unknown {
  if (b === null || typeof b !== 'object') return b;
  if (Array.isArray(b)) return b.map(redactBody);
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) o[k] = typeof v === 'string' && REDACT_KEYS.test(k) && v.length > 12 ? `${v.slice(0, 6)}…(redacted)` : redactBody(v);
  return o;
}

export async function http(method: string, path: string, opts: { actor?: string; school?: string; body?: unknown; idem?: string | false; label?: string; headers?: Record<string, string> } = {}): Promise<Res> {
  const h: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.actor) h.authorization = `Bearer ${mintSyntheticToken(opts.actor)}`;
  if (opts.school) h['x-school-id'] = opts.school;
  if (opts.body !== undefined) h['content-type'] = 'application/json';
  if (method !== 'GET' && opts.idem !== false) h['idempotency-key'] = opts.idem || randomUUID();
  const t0 = Date.now();
  const startedAt = new Date().toISOString();
  let status = 0; let text = '';
  try {
    const r = await fetch(`${API_BASE}${path}`, { method, headers: h, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: AbortSignal.timeout(20000) });
    status = r.status; text = await r.text();
  } catch (e) { text = `FETCH_ERROR ${(e as Error).message}`; }
  const ms = Date.now() - t0;
  let body: any = undefined;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
  if (bodiesFile) {
    fs.appendFileSync(bodiesFile, JSON.stringify({ at: startedAt, ms, journey: ctxLabel.journey, step: ctxLabel.step, label: opts.label ?? null,
      method, path, actor: opts.actor ?? null, school: opts.school ?? null, idempotencyKey: h['idempotency-key'] ?? null,
      request: redactBody(opts.body) ?? null, status, response: redactBody(body) ?? null }) + '\n');
  }
  return { status, body, text, ms };
}

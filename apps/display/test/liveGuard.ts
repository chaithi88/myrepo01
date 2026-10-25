/** TASK-P2-098 — live display tests target only a throwaway API: never unset, never :4000/:3002. */
const DEMO_PORTS = new Set(['4000', '3002']);
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', '0.0.0.0']);

export function resolveDisplayLiveBase(raw: string | undefined): string {
  const v = (raw ?? '').trim();
  if (!v) throw new Error('DISPLAY_LIVE_API_BASE_URL is unset/empty — refusing (no default; demo ports are never targeted).');
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error(`DISPLAY_LIVE_API_BASE_URL is not a URL: ${v}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`unsupported protocol ${u.protocol}`);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  if (LOOPBACK.has(u.hostname) && DEMO_PORTS.has(port)) {
    throw new Error(`refusing demo port ${port} on ${u.hostname}`);
  }
  return `${u.protocol}//${u.host}`;
}

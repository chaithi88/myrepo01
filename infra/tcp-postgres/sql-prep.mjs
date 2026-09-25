/**
 * Prepare Backend-owned SQL for apply via node-pg (no psql meta-commands).
 * Does not rewrite Backend schema ownership — strips only client meta.
 */
export function prepareSqlForTcp(raw, { sourceLabel = 'sql' } = {}) {
  const notes = [];
  const lines = raw.split(/\r?\n/);
  const out = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('\\')) {
      notes.push(`skip psql meta in ${sourceLabel}: ${trimmed.slice(0, 60)}`);
      continue;
    }
    out.push(line);
  }
  return { sql: out.join('\n'), notes };
}

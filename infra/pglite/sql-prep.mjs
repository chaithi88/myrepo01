/**
 * Prepare Backend-owned Postgres DDL for PGlite apply.
 * Does not rewrite Backend ownership — only strips psql meta and unavailable extensions.
 */
export function prepareSqlForPglite(sql, { sourceLabel = 'sql' } = {}) {
  const lines = sql.split(/\r?\n/);
  const out = [];
  const notes = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // psql meta-commands (\i, \echo, etc.)
    if (trimmed.startsWith('\\')) {
      notes.push(`skipped psql meta: ${trimmed.slice(0, 80)}`);
      continue;
    }
    // pgcrypto not shipped in PGlite WASM; gen_random_uuid() is built-in on PG16+
    if (/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"?pgcrypto"?/i.test(trimmed)) {
      notes.push('skipped CREATE EXTENSION pgcrypto (gen_random_uuid is built-in)');
      continue;
    }
    out.push(line);
  }
  return { sql: out.join('\n'), notes, sourceLabel };
}

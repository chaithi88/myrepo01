/**
 * Mirror of infra/pglite/sql-prep.mjs — Backend applies the same prep rules when
 * opening PGlite in-process. Schema file ownership stays under database/.
 */
export function prepareSqlForPglite(sql: string, { sourceLabel = 'sql' } = {}): {
  sql: string;
  notes: string[];
  sourceLabel: string;
} {
  const lines = sql.split(/\r?\n/);
  const out: string[] = [];
  const notes: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('\\')) {
      notes.push(`skipped psql meta: ${trimmed.slice(0, 80)}`);
      continue;
    }
    if (/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"?pgcrypto"?/i.test(trimmed)) {
      notes.push('skipped CREATE EXTENSION pgcrypto (gen_random_uuid is built-in)');
      continue;
    }
    out.push(line);
  }
  return { sql: out.join('\n'), notes, sourceLabel };
}

/** Convert sql.js `?` placeholders to Postgres `$1..$n`. */
export function qmarkToPgParams(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

/**
 * P2-042g: SELECT-list rewrite of a sqlite `<col>_json` column to the PG array column `<col>`.
 * - `x.roles_json`                 → `x.roles AS roles_json`
 * - `x.roles_json AS alias`        → `x.roles AS alias`   (no double alias)
 * - `... AS roles_json` (alias)    → unchanged
 * Before P2-042g, `m.roles_json AS roles_json` became `m.roles AS roles_json AS roles AS roles_json`
 * (PG syntax error → 500) and `permissions AS permissions_json` became `permissions AS permissions AS ...`.
 */
function aliasJsonArrayColumn(sql: string, col: 'roles' | 'permissions'): string {
  const json = `${col}_json`;
  const re = new RegExp(`(\\bAS\\s+)?\\b((?:\\w+\\.)?)${json}\\b(\\s+AS\\s+\\w+)?`, 'gi');
  return sql.replace(re, (match: string, asPrefix: string | undefined, qual: string, aliasSuffix: string | undefined) => {
    if (asPrefix) return match;
    if (aliasSuffix) return `${qual}${col}${aliasSuffix}`;
    return `${qual}${col} AS ${json}`;
  });
}

/**
 * Light SQLite→Postgres rewrites for the existing service SQL surface.
 * Does not rewrite Backend schema ownership files.
 */
export function rewriteSqliteSqlForPg(sql: string): string {
  let out = sql;
  // SELECT list: keep app-facing alias roles_json / permissions_json
  if (/^\s*SELECT\b/i.test(out)) {
    out = aliasJsonArrayColumn(out, 'roles');
    out = aliasJsonArrayColumn(out, 'permissions');
  } else {
    out = out.replace(/\broles_json\b/g, 'roles');
    out = out.replace(/\bpermissions_json\b/g, 'permissions');
  }
  out = out.replace(/\bactive\s*=\s*1\b/gi, 'active = TRUE');
  out = out.replace(/\bactive\s*=\s*0\b/gi, 'active = FALSE');
  return out;
}

/** Coerce params for PG: JSON role/permission arrays, etc. */
export function coerceParamsForPg(sql: string, params: unknown[]): unknown[] {
  const usesArrayCol =
    (/\broles\b/i.test(sql) || /\bpermissions\b/i.test(sql)) &&
    (/^\s*INSERT\b/i.test(sql) || /^\s*UPDATE\b/i.test(sql));
  if (!usesArrayCol) return params;
  return params.map((p) => {
    if (typeof p === 'string' && p.startsWith('[') && p.endsWith(']')) {
      try {
        const parsed = JSON.parse(p);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        /* keep string */
      }
    }
    return p;
  });
}

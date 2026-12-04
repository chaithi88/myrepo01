/** P2-131s probe SKELETON (not run, not a test: file name has no `.test.`). Plan: docs/security/P2-131s-recheck-plan.md.
 * Each entry = probe id -> area -> drivers -> expected. Implement as node:test files on tests/security/r2-lib.mts
 * (PROBE_DRIVER=sqljs|pglite|pg, PROBE_EXPECT=fixed|baseline). Running this file fails loudly on purpose. */
export const PROBES: Array<{ id: string; area: string; drivers: string; expect: string }> = [
  { id: 'S1-MATRIX', area: 'role x 7 routes from access-matrix.csv', drivers: '3', expect: 'only classroom_staff(assigned)/rcc_operator 2xx; others 403; 0 writes on denial' },
  { id: 'S1-IDOR', area: 'other-school / malformed / UPPER ids', drivers: '3', expect: '404/422 indistinguishable; 0 5xx' },
  { id: 'S2-FIELDS', area: 'vehicle/plate/free-text keys on all 7 routes', drivers: '3', expect: '422; hash unchanged; no echo' },
  { id: 'S2-UNAVAILABLE', area: 'use-point sweep after absent/bus/walker', drivers: '3', expect: '409 STUDENT_UNAVAILABLE; handed_over=0' },
  { id: 'C-D1..D6,C-V1..V3,C-B1..B3,C-S1..S3', area: 'pg races', drivers: 'pg', expect: '0 5xx, 0 40P01, 1 winner, no dup audit' },
  { id: 'C-X1..X10', area: 'cancel/discard races (TOCTOU, late binding)', drivers: 'pg', expect: 'coherent end state; C-VC2/C-VC3' },
  { id: 'C-LOCK', area: '180-round mixed lock stress incl. new routes', drivers: 'pg', expect: '0 5xx / 0 40P01' },
  { id: 'S4-*', area: 'holds/restrictions byte-identical on refusal', drivers: '3', expect: 'row hash unchanged' },
  { id: 'S5-*', area: 'audit 1+1, tx, changes==1, no refusal/replay, C10/R-RAW pins', drivers: '3(+pg kill)', expect: 'see plan s5' },
  { id: 'S6-*', area: 'enum-only reason codes, PII sentinel', drivers: '3', expect: 'sentinel absent everywhere' },
  { id: 'S7-WRITESET', area: 'table-hash write-set oracle + source-walk', drivers: '3', expect: 'only allowed tables/cols change' },
  { id: 'S8-MIG0020 A-G', area: 'throwaway pg/PGlite/sql.js migration legs + preapply', drivers: 'pg,pglite,sqljs', expect: 'additive, atomic, CHECK enforced' },
  { id: 'S9-*', area: 'start-time roster rows', drivers: '3', expect: 'exact set, once, atomic, school-scoped' },
  { id: 'S12-CUSTODY / C-VC1', area: 'false_detection must not hide an expected student', drivers: '3', expect: 'roster/snapshot/unresolved/close use student_dismissal' },
  { id: 'S12-FALSEDET(c) / C-VC2', area: 'non-expected bound student => whole cancel refused', drivers: '3+pg', expect: '409 INVALID_STATE; nothing written' },
  { id: 'S12-DISCARD-GUARD / C-VC3', area: 'in-tx all-members-cancelled re-check', drivers: '3+pg', expect: 'live member never discarded' },
];
throw new Error('P2-131s skeleton: NOT IMPLEMENTED — plan only, do not run');

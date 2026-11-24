/**
 * P2-123h remainder clock-proof. Uses computeSeedSchoolDate only (no product change, no system clock change).
 * Shows old hard-coded schoolDate literals collide when the seed lands on those dates, while
 * SEED-relative UTC date-only offsets never equal the seed (year wrap and leap day included).
 */
import { writeFileSync } from 'node:fs';
import { computeSeedSchoolDate } from '../../../services/cloud-api/src/db/seed.js';

function schoolDateOffset(seed: string, days: number): string {
  const [y, m, d] = seed.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Every live session/schoolDate literal this remainder replaced. */
const OLD_LITERALS = [
  '2026-11-30',
  '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-20',
  '2026-11-02', '2026-11-03', '2026-11-05', '2026-11-09', '2026-11-10', '2026-11-20',
  ...Array.from({ length: 14 }, (_, i) => `2026-09-${String(17 + i).padStart(2, '0')}`), // 09-17..30
  ...Array.from({ length: 17 }, (_, i) => `2026-10-${String(1 + i).padStart(2, '0')}`), // 10-01..17
  '2027-11-03', '2027-05-17', '2027-03-04', '2027-03-05', '2027-03-06',
  // month templates: first-of-month through a generous day count (dateSeq/day starts at 1)
  ...['2027-01', '2027-03', '2027-04', '2027-05', '2027-08', '2027-10', '2027-12', '2028-01', '2028-08']
    .flatMap((ym) => Array.from({ length: 28 }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)),
];

/** Offsets used after the fix (1..18 covers 123d Dec 1..6 + Jan race 7..18; month templates use 1+). */
const DERIVED_OFFSETS = Array.from({ length: 31 }, (_, i) => i + 1);

/** KEEP leap-day session create (session-date-validation-p2-066). May collide when the seed is that day. */
const KEEP_LEAP = '2028-02-29';

function ctNoon(isoDate: string): Date {
  // Midday America/Chicago: CST = UTC-6, CDT = UTC-5. 18:00Z is always still that calendar date in Chicago.
  return new Date(`${isoDate}T18:00:00.000Z`);
}

const SIMULATED: { label: string; now: Date }[] = [];
const add = (label: string, iso: string) => SIMULATED.push({ label, now: ctNoon(iso) });

// Today (module-load seed) plus each distinct old literal's calendar day.
add('today-real-clock-proxy', computeSeedSchoolDate());
for (const d of new Set(OLD_LITERALS)) add(`old-literal ${d}`, d);
// Year wrap
add('year-wrap-2026-12-31', '2026-12-31');
add('year-wrap-2027-01-01', '2027-01-01');
add('year-wrap-2027-12-31', '2027-12-31');
add('year-wrap-2028-01-01', '2028-01-01');
// Leap window
add('leap-eve-2028-02-28', '2028-02-28');
add('leap-day-2028-02-29', '2028-02-29');
add('leap-next-2028-03-01', '2028-03-01');
// DST spring-forward (offsets must still be unique)
add('dst-spring-2027-03-14', '2027-03-14');

const rows = SIMULATED.map(({ label, now }) => {
  const seed = computeSeedSchoolDate(now);
  const oldHits = OLD_LITERALS.filter((d) => d === seed);
  const newDerived = DERIVED_OFFSETS.map((n) => schoolDateOffset(seed, n));
  const newHits = newDerived.filter((d) => d === seed);
  return {
    label,
    simulatedNowISO: now.toISOString(),
    seedSchoolDate: seed,
    oldCollides: oldHits.length > 0,
    oldHits: [...new Set(oldHits)],
    newDerivedSample: newDerived.slice(0, 3),
    yearWrapOffset1: schoolDateOffset(seed, 1),
    newCollides: newHits.length > 0,
    derivedDistinct: new Set(newDerived).size === newDerived.length,
    keepLeapEqualsSeed: seed === KEEP_LEAP,
  };
});

const allNewNeverCollide = rows.every((r) => !r.newCollides && r.derivedDistinct);
const anyOldCollides = rows.some((r) => r.oldCollides);
const leapRow = rows.find((r) => r.label === 'leap-day-2028-02-29');
const wrapRows = rows.filter((r) => r.label.startsWith('year-wrap-') || r.label.startsWith('leap-'));
const wrapOk = wrapRows.every((r) => r.yearWrapOffset1 !== r.seedSchoolDate && !r.newCollides);

const out = {
  ranAtSeed: computeSeedSchoolDate(),
  ranAtISO: new Date().toISOString(),
  allNewNeverCollide,
  anyOldCollides,
  yearWrapAndLeapDerivedNeverCollide: wrapOk,
  keepLeapDayCollidesOnlyWhenSeedIsLeapDay: leapRow?.keepLeapEqualsSeed === true && leapRow.oldCollides === false,
  // 2028-02-29 is not an "old replaced literal"; it is a KEEP control. When the seed is that day the
  // leap-day session create would share the seed date (documented, left unchanged).
  keepLeapSeed: leapRow?.seedSchoolDate,
  keepLeapEqualsSeed: leapRow?.keepLeapEqualsSeed ?? false,
  derivedOnLeapDayOffset1: leapRow?.yearWrapOffset1,
  rows,
};

const dest = new URL('./clock-robustness.json', import.meta.url);
writeFileSync(dest, JSON.stringify(out, null, 2) + '\n');
if (!allNewNeverCollide || !anyOldCollides || !wrapOk) {
  console.error('CLOCK PROOF FAILED', { allNewNeverCollide, anyOldCollides, wrapOk });
  process.exit(1);
}
console.log(JSON.stringify({
  ranAtSeed: out.ranAtSeed,
  allNewNeverCollide,
  anyOldCollides,
  yearWrapAndLeapDerivedNeverCollide: wrapOk,
  keepLeapEqualsSeed: out.keepLeapEqualsSeed,
  derivedOnLeapDayOffset1: out.derivedOnLeapDayOffset1,
  rowCount: rows.length,
  oldCollisionRows: rows.filter((r) => r.oldCollides).length,
}, null, 2));

/**
 * Build `scripts/data/iaDomCountyEntities.mjs` from the publisher's own files.
 *
 * NO SHEBANG — kept importable (a test imports `buildCountyEntities`).
 *
 * Usage:
 *   node scripts/fetchIaDomCounty.mjs && node scripts/buildIaDomCountyEntities.mjs
 *
 * ── ⚠⚠⚠ WHY THE REGISTRY KEYS ON `county_fips_code` ───────────────────────
 *
 * Loaders establish entity identity BY PUBLISHED NAME. When a publisher changes
 * the name it prints, the lookup misses, a SECOND entity is created, and every
 * later year lands on the new row — severing the county's history. Both halves
 * carry honest data and every total ties, so nothing fails.
 *
 * Iowa's county files drift in FOUR separate ways, all measured 2026-12-02 over
 * the full archives:
 *
 *   1. CASING FLIPS BY YEAR.  936 prints Title case in FY2018-FY2021 and UPPER
 *      everywhere else; 937 prints Title case in FY2026 only; 938 and 939 never.
 *   2. AN APOSTROPHE COMES AND GOES.  O'Brien County is published as `O'BRIEN`,
 *      `OBRIEN` and `Obrien` — 936 and 938 use one form, 939 the other, and 937
 *      uses BOTH across its years. Four raw spellings, one county.
 *   3. A STRAY TITLE-CASE INSIDE ONE YEAR.  `Dubuque` sits among uppercase
 *      neighbours in 936 FY2019.
 *   4. `county_number` IS NOT STABLE EITHER.  938 FY2012 prints counties 1-9
 *      unpadded ("1" not "01") — 108 distinct values for 99 counties, and
 *      939 calls the column `state_county_code` instead.
 *
 * Against that, `county_fips_code` is present in all four files under that
 * exact name and measures: 99 distinct values, ZERO FIPS carrying more than one
 * county, ZERO names carrying more than one FIPS. It is also already the
 * 5-digit GEOID `treasury.municipalities.geoid` stores, so nothing derives it.
 *
 * The canonical `name` is the spelling from the MOST RECENT fiscal year — what
 * the publisher calls the county today — because casing rules cannot recover an
 * apostrophe: `titleCaseCounty('OBRIEN')` is `Obrien`, which is wrong. Every
 * other spelling is kept in `aliases` so `treasury.municipality_aliases` can
 * absorb a historical lookup.
 *
 * Deterministic: sorted by FIPS, so a rebuild with unchanged input produces an
 * unchanged file and a real publisher change shows up as a reviewable diff.
 */

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readZippedCsv } from './lib/iaDom.mjs';
import { COUNTY_IDS } from './lib/iaDomCounty.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'scripts/data/iaDomCountyEntities.mjs');
export const DEFAULT_DIR = path.join(ROOT, '_acfr-work/ia-dom-county');

/**
 * Title-case a county name, capitalising after an apostrophe as well as after
 * a space or hyphen.
 *
 * ⚠ This CANNOT invent an apostrophe: `OBRIEN` becomes `Obrien`, not
 * `O'Brien`. That is exactly why the canonical spelling is chosen by fiscal
 * year rather than derived from any single spelling.
 *
 * @param {string} raw
 * @returns {string}
 */
export function titleCaseCounty(raw) {
  return String(raw).trim().toLowerCase()
    .replace(/(^|['\s-])([a-z])/g, (_m, pre, ch) => pre + ch.toUpperCase());
}

/**
 * @param {string} [dir]
 * @returns {{fips: string, name: string, geoid: string, aliases: string[],
 *            countyNumber: string, countyNumberAliases: string[]}[]}
 */
export function buildCountyEntities(dir = DEFAULT_DIR) {
  /** @type {Map<string, {fy: number, dataset: number, raw: string,
   *                      spellings: Set<string>, numbers: Set<string>}>} */
  const byFips = new Map();

  for (const id of COUNTY_IDS) {
    for (const row of readZippedCsv(path.join(dir, `${id}.zip`))) {
      const fips = String(row.county_fips_code ?? '').trim();
      const raw = String(row.county_name ?? '').trim();
      const fy = Number(row.fiscal_year);
      // ⚠ 939 names the column `state_county_code`; reading only one name
      // drops a quarter of the evidence for the number aliases.
      const number = String(row.county_number ?? row.state_county_code ?? '').trim();
      if (!fips || !raw) continue;

      let entry = byFips.get(fips);
      if (!entry) {
        entry = { fy: -1, dataset: Infinity, raw: '', spellings: new Set(), numbers: new Set() };
        byFips.set(fips, entry);
      }
      entry.spellings.add(raw);
      if (number) entry.numbers.add(number);

      // Canonical = most recent fiscal year; ties broken by lowest dataset id
      // so the choice is deterministic rather than file-order dependent.
      if (fy > entry.fy || (fy === entry.fy && id < entry.dataset)) {
        entry.fy = fy;
        entry.dataset = id;
        entry.raw = raw;
      }
    }
  }

  return [...byFips.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fips, e]) => {
      const name = `${titleCaseCounty(e.raw)} County`;
      // The padded form is canonical; anything else is an alias.
      const padded = [...e.numbers].find((n) => n.length === 2 && n.startsWith('0'))
        ?? [...e.numbers].sort()[0];
      return {
        fips,
        name,
        geoid: fips,
        aliases: [...e.spellings].sort(),
        countyNumber: padded,
        countyNumberAliases: [...e.numbers].filter((n) => n !== padded).sort(),
      };
    });
}

function main() {
  const entities = buildCountyEntities();
  const body = entities.map((e) => `  ${JSON.stringify(e)},`).join('\n');
  writeFileSync(OUT, `${HEADER}\n${body}\n]);\n${FOOTER}`, 'utf8');
  process.stdout.write(`Wrote ${entities.length} counties to ${OUT}\n`);
}

const HEADER = `/**
 * Iowa DOM county registry — GENERATED by scripts/buildIaDomCountyEntities.mjs.
 * Do not hand-edit; re-run the builder after re-fetching.
 *
 * 99 counties, keyed on the publisher's stable \`county_fips_code\`, which is
 * already the 5-digit GEOID.
 *
 * ⚠⚠ EVERY county is published under more than one spelling, and O'Brien under
 * FOUR (\`O'BRIEN\`, \`OBRIEN\`, \`Obrien\`). Keying a load on the NAME would sever
 * histories mid-series, and every total would still tie. See the builder's
 * header for the four measured drifts.
 */

export const IA_COUNTY_STATE = 'IA';

export const IA_COUNTY_ENTITIES = Object.freeze([`;

const FOOTER = `
const BY_FIPS = new Map(IA_COUNTY_ENTITIES.map((e) => [e.fips, e]));

/**
 * ⚠ EXACT, TRIMMED STRING ONLY. This deliberately does not trim or coerce for
 * the caller: a lookup that guesses is how a whole county lands in \`skipped\`
 * while the run still reports success.
 *
 * @param {string} fips
 * @returns {typeof IA_COUNTY_ENTITIES[0] | undefined}
 */
export function iaEntityByFips(fips) {
  return typeof fips === 'string' ? BY_FIPS.get(fips) : undefined;
}
`;

if (import.meta.url === `file://${process.argv[1]}`.replace(/\\\\/g, '/')
  || process.argv[1]?.endsWith('buildIaDomCountyEntities.mjs')) {
  main();
}

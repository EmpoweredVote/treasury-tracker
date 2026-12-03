/**
 * Iowa DOM county — the gates.
 *
 * NO SHEBANG — imported by tests.
 *
 * Spec: docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md §9
 */

import { COUNTY_COUNT, money } from './iaDomCounty.mjs';

/** Rounding tolerance, in dollars. */
export const TIE_TOLERANCE = 1.0;

/**
 * ⚠⚠ THE TWELVE ROWS WHERE THE PUBLISHER'S OWN ARITHMETIC DOES NOT ADD UP.
 *
 * Measured 2026-12-02 over the full files. All twelve are in the ACTUAL
 * datasets; 937 and 939 are arithmetically perfect across all 3,960 rows.
 *
 * These are LOADED UNREPAIRED and recorded here (spec §5.4). Silently
 * repairing them would invent data; dropping them would hide a real filing.
 * The gate reports them and blocks nothing; a THIRTEENTH failure blocks.
 */
export const KNOWN_TIE_FAILURES = Object.freeze([
  // dataset 936 — County Actual Revenues by Type
  Object.freeze({ dataset: 936, county: 'GUTHRIE', fy: 2017, parent: 'net_current_property_taxes' }),    // +207,270
  Object.freeze({ dataset: 936, county: 'MONTGOMERY', fy: 2012, parent: 'net_current_property_taxes' }), // -365,951
  Object.freeze({ dataset: 936, county: 'MARSHALL', fy: 2015, parent: 'subtotal_revenues' }),            //   -1,831
  Object.freeze({ dataset: 936, county: 'MONTGOMERY', fy: 2012, parent: 'subtotal_revenues' }),          //  -34,739
  Object.freeze({ dataset: 936, county: 'WAYNE', fy: 2011, parent: 'subtotal_revenues' }),               //   +4,533
  Object.freeze({ dataset: 936, county: 'MONTGOMERY', fy: 2012, parent: 'total_revenues_other_sources' }), // +400,690
  Object.freeze({ dataset: 936, county: 'WINNEBAGO', fy: 2012, parent: 'total_revenues_other_sources' }),  // -255,979
  Object.freeze({ dataset: 936, county: 'WAYNE', fy: 2011, parent: 'total_revenues_other_sources' }),      //  -11,896
  // dataset 938 — County Actual Expenditures by Service Area
  Object.freeze({ dataset: 938, county: 'LUCAS', fy: 2014, parent: 'subtotal_expenditures' }),              //   +9,988
  Object.freeze({ dataset: 938, county: 'LUCAS', fy: 2014, parent: 'total_expenditures_other_uses' }),      //  +13,070
  Object.freeze({ dataset: 938, county: 'WINNEBAGO', fy: 2012, parent: 'total_expenditures_other_uses' }),  // -150,000
  Object.freeze({ dataset: 938, county: 'WAYNE', fy: 2011, parent: 'total_expenditures_other_uses' }),      // -162,381
]);

const knownKey = (f) => `${f.dataset}|${f.county.trim().toUpperCase()}|${f.fy}|${f.parent}`;
const KNOWN_SET = new Set(KNOWN_TIE_FAILURES.map(knownKey));

/**
 * Check every parent of every row against the sum of its children.
 *
 * ⚠⚠⚠ THIS GATE NEVER SKIPS A CHECK. A blank cell is 0 (939 publishes
 * `refunded_debt_escrow` blank for all 99 counties in FY2005-2007), not a
 * reason to pass over the row. The prototype that preceded this gate skipped
 * any row with a blank and reported "100% clean" over 297 checks it never
 * performed — the shortfall was invisible until someone divided 4,257 by
 * 2,277. `checked` is returned so a caller can assert `rows x parents`.
 *
 * @param {Record<string, string>[]} rows
 * @param {object} descriptor  one entry of COUNTY_DATASETS
 * @returns {{checked: number, failures: {dataset: number, county: string, fy: number,
 *            parent: string, delta: number}[]}}
 */
export function tieGate(rows, descriptor) {
  const { parents, contra, id } = descriptor;
  const failures = [];
  let checked = 0;

  for (const row of rows) {
    for (const [parent, kids] of Object.entries(parents)) {
      checked += 1;
      const stated = money(row[parent]);
      const summed = kids.reduce(
        (acc, k) => acc + (contra.includes(k) ? -money(row[k]) : money(row[k])),
        0,
      );
      const delta = summed - stated;
      if (Math.abs(delta) >= TIE_TOLERANCE) {
        failures.push({
          dataset: id,
          county: row.county_name,
          fy: Number(row.fiscal_year),
          parent,
          delta,
        });
      }
    }
  }

  return { checked, failures };
}

/**
 * The failures that must stop a load: everything not on the known list.
 *
 * ⚠ Matching is on (dataset, county, year, LEVEL). A known county-year that
 * starts failing at a NEW level is a new finding, not an absolved one.
 *
 * @param {{dataset: number, county: string, fy: number, parent: string}[]} failures
 */
export function blockingTieFailures(failures) {
  return failures.filter((f) => !KNOWN_SET.has(knownKey(f)));
}

/**
 * Every fiscal year must hold exactly 99 counties.
 *
 * ⚠ MORE than 99 is a failure too. The city loader had no completion marker
 * and lost four partial years silently; a duplicate is the mirror image, and
 * "at least 99" would wave it through.
 *
 * @param {Record<string|number, number>} byFy  fiscal year -> county count
 * @returns {{fy: number, count: number}[]}
 */
export function coverageGate(byFy) {
  return Object.entries(byFy)
    .filter(([, count]) => count !== COUNTY_COUNT)
    .map(([fy, count]) => ({ fy: Number(fy), count }));
}

/**
 * No two writes may land on the same entity, and the count must be the roster.
 *
 * @param {string[]} writtenFips
 * @returns {{duplicates: string[], count: number}}
 */
/**
 * Identity, asked the way it must be asked: PER FISCAL YEAR.
 *
 * ⚠⚠ RUNNING `identityGate` ACROSS A WHOLE DATASET IS A BUG, NOT A STRICTER
 * CHECK. Every county appears once in each of 16-23 years, so a dataset-wide
 * run reports all 99 as duplicates on a perfectly healthy file. That mistake
 * fired once during this load and would have blocked every complete dataset.
 *
 * The fork this guards is two writes landing on ONE entity in ONE year. The
 * same county once per year is the load working.
 *
 * @param {Record<string, string>[]} rows
 * @param {object} descriptor
 * @returns {{distinctCounties: number, years: number,
 *            duplicates: {fy: number, fips: string}[]}}
 */
export function perYearIdentity(rows, descriptor) {
  const byFy = new Map();
  const all = new Set();
  const duplicates = [];

  for (const row of rows) {
    const fips = String(row[descriptor.keyCol] ?? '').trim();
    const fy = Number(row.fiscal_year);
    all.add(fips);
    let seen = byFy.get(fy);
    if (!seen) { seen = new Set(); byFy.set(fy, seen); }
    if (seen.has(fips)) duplicates.push({ fy, fips });
    seen.add(fips);
  }

  return { distinctCounties: all.size, years: byFy.size, duplicates };
}

export function identityGate(writtenFips) {
  const seen = new Set();
  const duplicates = new Set();
  for (const f of writtenFips) {
    const key = String(f).trim();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return { duplicates: [...duplicates], count: seen.size };
}

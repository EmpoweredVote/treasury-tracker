/**
 * Iowa Department of Management city filings — parsing, exclusions and gates.
 *
 * NO SHEBANG — kept importable. A `#!` on any module a test imports breaks
 * `npm test` on Windows.
 *
 * Design: docs/superpowers/specs/2026-11-30-iowa-dom-statewide-design.md
 *
 * ── ⚠⚠ WHY dedupRows EXISTS ────────────────────────────────────────────────
 *
 * The publisher's FY2018 expenditure export carries 18,071 rows for 941 cities
 * — 19.2 per city, against exactly 10.00 in every other year. 8,661 record_ids
 * appear twice. Summing by (city, function) without deduping DOUBLES FY2018 for
 * roughly 866 of 941 Iowa cities, and every tree still ties, because the tree
 * sums its own doubled leaves.
 *
 * ⭐ Deduping is provably lossless HERE: measured over both files, the number of
 * duplicated record_ids carrying conflicting budget/actual values is ZERO. They
 * are byte-identical copies.
 *
 * ⚠⚠ That is a fact about today's file, not a property of the source. So this
 * REFUSES a conflict rather than picking a winner. "Keep the first" would pass
 * silently on today's data and publish one arbitrary value the day the
 * publisher ships a real restatement.
 */

/**
 * Collapse rows sharing a `record_id`.
 *
 * @param {object[]} rows  parsed CSV rows, each carrying record_id/budget/actual
 * @returns {object[]} one row per record_id, in first-seen order
 * @throws {Error} naming the record_id when two copies disagree on a money column
 */
export function dedupRows(rows) {
  const byId = new Map();
  for (const row of rows) {
    const id = row.record_id;
    const seen = byId.get(id);
    if (seen === undefined) {
      byId.set(id, row);
      continue;
    }
    if (seen.budget !== row.budget || seen.actual !== row.actual) {
      throw new Error(
        `Iowa DOM: record_id ${id} appears more than once with DIFFERENT values `
        + `(budget ${seen.budget} vs ${row.budget}, actual ${seen.actual} vs ${row.actual}). `
        + 'Deduping is only safe while duplicate copies are identical; this is a '
        + 'restatement and must be resolved against the publisher, not silently halved.',
      );
    }
  }
  return [...byId.values()];
}

/**
 * The leaf column each dataset keys its categories on.
 *
 * ⚠ They differ: the expenditure file names it `function`, the revenue file
 * `revenue_type`. A shared constant here would silently classify every revenue
 * row as unlabelled.
 */
export const LEAF_KEY = Object.freeze({
  operating: 'function',
  revenue: 'revenue_type',
});

/**
 * Leaves dropped before a tree is built — internal transfers on both sides, and
 * financing INFLOWS on the revenue side.
 *
 * ⭐ WHY, measured 2026-11-30:
 *
 * * Transfers are an internal wash. `Transfers Out Total` equals
 *   `Total Transfers In` TO THE DOLLAR in 908 of 940 cities (Des Moines FY2023:
 *   $275,206,974 both ways, 30% of its apparent $917.5M spend).
 * * Debt and asset-sale proceeds are financing, which PA and MI already exclude
 *   as "financing sources and uses". FY2023 statewide they are $1,043,814,729 of
 *   $8,456,197,145 — 12.3% of Money In — and dropping them moves
 *   revenue ÷ expenditure from 1.082 to 1.023 across 938 cities. Money In and
 *   Money Out balancing to 2.3% is evidence the two files describe the same
 *   operating activity, not merely consistency with Pennsylvania.
 *
 * ⚠ `Capital Projects` and `Debt Service` STAY on the expenditure side. They are
 * real outflows, not financing uses.
 */
export const EXCLUDED_LEAVES = Object.freeze({
  operating: new Set(['Transfers Out Total']),
  revenue: new Set([
    'Total Transfers In',
    'Proceeds of Debt',
    'Proceeds of Capital Asset Sales',
  ]),
});

/**
 * Leaves a complete city-year carries, after the exclusions above.
 *
 * ⭐ It is 9 on BOTH sides — 10 functions less 1, and 12 revenue types less 3 —
 * and that symmetry is itself a check: the revenue file measures exactly 9.00
 * leaves per budget row across all 17 years, the expenditure file 8.51, and the
 * whole shortfall is the FY2013-16 vintage this loader refuses.
 */
export const LEAF_COUNT = 9;

/**
 * Decide whether a city-year is loadable, and return the leaves that would be
 * written.
 *
 * ⚠⚠ A SHORT TREE IS NEVER WRITTEN. In FY2013-FY2016 the publisher omits up to 6
 * of 9 functions for up to 940 of 946 cities — about $6.4B — and a tree built
 * from what survives TIES PERFECTLY while understating the city by a third. Two
 * independent corroboration legs confirmed the money is absent, not relocated.
 *
 * ⚠ An ALL-ZERO city-year is skipped too. A zero filing and a non-filing are
 * indistinguishable here, and PA's rule applies: neither is ever written as $0.
 *
 * @param {object[]} rows     deduped rows for ONE (city, fiscal year)
 * @param {'operating'|'revenue'} dataset
 * @returns {{status: 'ok'|'short'|'all_zero', leaves: object[]}}
 */
export function classifyCityYear(rows, dataset) {
  const key = LEAF_KEY[dataset];
  if (!key) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
  const excluded = EXCLUDED_LEAVES[dataset];

  const leaves = rows.filter((r) => !excluded.has(r[key]));
  if (leaves.length !== LEAF_COUNT) return { status: 'short', leaves };
  if (leaves.every((r) => Number(r.actual) === 0)) return { status: 'all_zero', leaves };
  return { status: 'ok', leaves };
}

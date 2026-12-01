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

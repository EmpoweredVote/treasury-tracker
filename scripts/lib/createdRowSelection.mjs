/**
 * Choose which unregistered rows a milestone is claiming.
 *
 * NO SHEBANG — a test imports this module.
 *
 * ⚠⚠ WHY THIS IS A SEPARATE MODULE. It used to live inside
 * `registerCreatedRows.mjs`'s `main()`, reading `process.argv` and a live
 * database, so the one piece of arithmetic that decides whether the frozen
 * invariant keeps reconciling had no test at all. It is pure here, and tested
 * without a database.
 *
 * ── THE THREE SELECTORS ─────────────────────────────────────────────────────
 *
 *   --match   a substring of `name, state :: data_source`. Enough for a new
 *             entity or a new source, where the string itself is new.
 *
 *   --ids     exact row ids, for when no substring can isolate the rows.
 *
 *   --fy      NARROWS every --match to one or more fiscal years.
 *
 * ⭐⭐ WHY `--fy` EXISTS. `--match` carries no fiscal year, so it cannot express
 * a load that EXTENDS an existing series by a year: the entity and the source
 * are already there for every prior year. Measured on the live database while
 * sizing the CA FY2025 fleet load (2026-10-31):
 *
 *     CA State Controller - Expenditures          10,453 rows,  10,425 FROZEN
 *     CA State Controller - Revenues              10,453 rows,  10,437 FROZEN
 *     CA State Controller - County Expenditures    1,188 rows,   1,188 FROZEN
 *     CA State Controller - County Revenues        1,188 rows,   1,188 FROZEN
 *
 * `--match "CA State Controller - Expenditures"` therefore selects ~10,900
 * rows against a deficit of ~1,080 and refuses, correctly. The alternative was
 * `--ids` with 1,080 ids — about 39 KB of argv — from a loader that does not
 * emit ids at all: `treasury_sync_city_budget` returns `rows_inserted`, never
 * the row id.
 *
 * ⚠ `--fy` ONLY EVER NARROWS. It is a filter applied to matches, so it cannot
 * select a row that no match already selected, and the reconciliation guard in
 * the caller — the union must equal the deficit exactly — is untouched.
 */

/** The string `--match` substrings are tested against. */
export function rowKey(r) {
  return `${r.name}, ${r.state} :: ${r.data_source}`;
}

/**
 * ⚠⚠ A ROW WITH NO FISCAL YEAR IS NOT A ROW OF EVERY YEAR. The four Virginia
 * APA rows that blocked the LA registration on 2026-10-31 carried NULL on
 * their own axes, and a filter that waved those through would file somebody
 * else's rows under your milestone — the exact warning this tool prints.
 *
 * ⚠ The column is numeric and argv gives a string. Comparing them with ===
 * selects nothing, which looks precisely like "the load wrote no rows".
 */
function inYears(row, years) {
  if (years.length === 0) return true;
  if (row.fiscal_year === null || row.fiscal_year === undefined) return false;
  return years.some((y) => Number(y) === Number(row.fiscal_year));
}

/**
 * @param {{rows: object[], matches: string[], ids: string[], fiscalYears: (string|number)[]}} args
 *   `rows` is the UNREGISTERED set — rows in no exclusion file.
 * @returns {{selected: object[], perMatch: {match: string, count: number}[],
 *            unknownIds: string[], overlap: number}}
 */
export function selectCreatedRows({ rows, matches = [], ids = [], fiscalYears = [] }) {
  const seen = new Map();
  const perMatch = [];

  for (const m of matches) {
    // ⚠ The count reported is the POST-FILTER width, not what the substring
    // hit. Reporting the wider number would hide an over-broad match inside a
    // total that happens to reconcile.
    const hits = rows.filter((r) => rowKey(r).includes(m) && inYears(r, fiscalYears));
    perMatch.push({ match: m, count: hits.length });
    for (const r of hits) seen.set(r.id, r);
  }

  // ⚠⚠ THE YEAR FILTER DOES NOT APPLY TO IDS. An id names a row exactly;
  // dropping one for being out of year would select fewer rows than the
  // operator named, which is the failure `--ids` was added to remove.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const unknownIds = ids.filter((id) => !byId.has(id));
  for (const id of ids) {
    const r = byId.get(id);
    if (r) seen.set(id, r);
  }

  const selected = [...seen.values()];
  const overlap = perMatch.reduce((n, p) => n + p.count, 0) + ids.length - selected.length;
  return { selected, perMatch, unknownIds, overlap };
}

/**
 * Append every row's id to `target`, in order, whatever the length.
 *
 * ⛔⛔ NEVER `target.push(...rows.map((r) => r.id))`. A spread call passes ONE
 * ARGUMENT PER ELEMENT; V8 throws `RangeError: Maximum call stack size
 * exceeded` above roughly 125k, and the exact ceiling moves with the depth of
 * the frame you are in, so it is not a number you can design around.
 *
 * This bit on 2026-12-02 registering the Iowa DOM by-fund load: ~138,300 rows
 * (4 datasets x 3 fund scopes x ~940 cities x 49 year-slots). Family A's
 * 18,884 rows had always cleared it. The throw landed AFTER the script printed
 * its full group listing, so the output read as a success until the last lines.
 *
 * A plain loop has a constant frame and no ceiling.
 */
export function appendIds(target, rows) {
  for (const r of rows) target.push(r.id);
  return target;
}

/**
 * What `--ids` is about to register, as a few reviewable lines.
 *
 * ⚠⚠ WHY NOT ONE LINE PER ID. The caller used to print every selected id,
 * resolving each with `Array.find` inside the loop. At the Iowa by-fund load's
 * ~138,300 ids that is ~1.9e10 comparisons and a wall of output nobody reads.
 * Both failures are the same mistake: output sized by the data.
 *
 * ⚠ The LOOK-BEFORE-WRITING CHECK IS NOT OPTIONAL — registering a count
 * without seeing what it holds is how rows get filed under the wrong
 * milestone. So this keeps the check and changes only its resolution:
 * per-source row count, DISTINCT ENTITY count and fiscal-year span, which is
 * what an operator can actually verify against the load they just ran.
 *
 * `data_source` is truncated at the em dash, matching the groupings the caller
 * already prints, so the per-year detail suffix does not split one source into
 * dozens of rows.
 *
 * ⚠ A NULL fiscal year stays null. Reporting it as a number would invent a
 * span, and a row with no year on its own axes is exactly the kind that
 * belongs to somebody else's milestone.
 */
export function summarizeIdSelection({ ids, rows }) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groups = new Map();
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) continue;
    const source = (r.data_source ?? '(null)').split('—')[0].trim();
    let g = groups.get(source);
    if (!g) {
      g = { source, count: 0, entities: new Set(), minFy: null, maxFy: null };
      groups.set(source, g);
    }
    g.count += 1;
    g.entities.add(`${r.name ?? '(unknown)'}, ${r.state ?? ''}`);
    const fy = r.fiscal_year;
    if (fy !== null && fy !== undefined) {
      g.minFy = g.minFy === null ? Number(fy) : Math.min(g.minFy, Number(fy));
      g.maxFy = g.maxFy === null ? Number(fy) : Math.max(g.maxFy, Number(fy));
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, entities: g.entities.size }))
    .sort((a, b) => a.source.localeCompare(b.source));
}

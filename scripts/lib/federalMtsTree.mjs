/**
 * Monthly Treasury Statement Table 9 → the two federal trees it can carry.
 *
 * ⛔⛔⛔ THE TWO FEDERAL PUBLISHERS DO NOT KEEP THE SAME CALENDAR, AND THAT IS
 * WHY THIS FILE EXISTS. OMB publishes the account-level Public Budget Database
 * once a year, with the President's Budget; the edition on the OMB site in
 * December 2026 is the FY2027 one, whose last ACTUAL year is FY2025. Treasury
 * publishes a closed fiscal year within weeks of it closing — FY2026 ended
 * 2026-09-30 and was readable here in October.
 *
 * So between those two dates the newest federal year exists at Treasury and
 * nowhere else, and reading it means accepting Treasury's SHAPE:
 *
 *     OMB   Function → Subfunction → Account     (three levels)
 *     MTS   Function                             (one level)
 *
 * ⚠⚠ THAT IS A FACT ABOUT THE PUBLISHERS, NOT A DEFECT, AND IT MUST NEVER BE
 * PAPERED OVER. The classification is identical — the same budget functions,
 * the same net amounts — so the year is comparable at the top and simply does
 * not open underneath. `data/federal-comparability.json` says so to the reader,
 * and tests/federalMtsTree.test.mjs fails if a tree ever comes out of here with
 * children, so a deeper MTS cannot ship unnoticed and unexplained.
 *
 * ⛔ DO NOT "FILL IN" THE MISSING DEPTH from another source to make the years
 * match. USASpending's account rows are built on a different basis and would
 * sum to a different number under the same function heading; a tree that
 * LOOKED like FY2025's while meaning something else is the one outcome worse
 * than a shallow tree that says it is shallow. When OMB publishes the FY2028
 * edition, FY2026 is re-loaded from it at full depth, and this path goes back
 * to being the way the next unpublished year gets read.
 *
 * ⚠ `buildReceiptsTree` was LIFTED VERBATIM out of loadFederalMTS.js when this
 * file was created. It is the function that produced the FY2025 receipts figure
 * live in production today, and the test that pins it to 5,234,616,386,315.43
 * is what proves the move changed nothing.
 */

/** Section markers: the two level-1 rows Table 9 is divided by. */
const RECEIPTS_MARKER = 'Receipts';
const OUTLAYS_MARKER = 'Net Outlays';

/**
 * The last day of a federal fiscal year, which is the MTS `record_date` whose
 * fiscal-year-to-date column holds the full-year actuals.
 *
 * ⛔ IT THROWS ON A BAD YEAR ON PURPOSE. The Fiscal Data API answers an
 * unparseable or unfiled `record_date` with HTTP 200 and `{"data":[]}` — the
 * SAME answer it gives for a year that genuinely has no statement. A loader
 * that let a bad year through would print "0 rows" and read as a finding about
 * the publisher rather than a typo in an argument.
 */
export function fyEndDate(fy) {
  if (!Number.isInteger(fy) || fy < 1000 || fy > 9999) {
    throw new Error(`fyEndDate: expected a four-digit fiscal year, got ${JSON.stringify(fy)}`);
  }
  return `${fy}-09-30`;
}

const amt = (r, f = 'current_fytd_rcpt_outly_amt') =>
  r[f] === 'null' || r[f] == null ? null : Number(r[f]);

/** Table 9 sorted by its own print order, which is the only ordering that nests. */
function sortedRows(rows) {
  return [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
}

/** The rows between one level-1 marker and the next (or the end of the table). */
function section(rows, startMarker, endMarker) {
  const sorted = sortedRows(rows);
  const isMarker = (r, name) => r.sequence_level_nbr === '1' && r.classification_desc === name;
  const start = sorted.findIndex((r) => isMarker(r, startMarker));
  if (start === -1) throw new Error(`T9 section marker '${startMarker}' not found`);
  const end = endMarker ? sorted.findIndex((r) => isMarker(r, endMarker)) : sorted.length;
  if (endMarker && end === -1) throw new Error(`T9 section marker '${endMarker}' not found`);
  return sorted.slice(start + 1, end === -1 ? sorted.length : end);
}

/**
 * Receipts by source: two levels, because Social Insurance and Retirement
 * Receipts is printed as a header with its own children and everything else is
 * printed flat.
 *
 * Returns the visual tree (positive lines only), its total, the section total
 * INCLUDING any non-positive lines, and those lines for disclosure.
 */
export function buildReceiptsTree(rows) {
  const lines = section(rows, RECEIPTS_MARKER, OUTLAYS_MARKER)
    .filter((r) => r.classification_desc !== 'Total');

  const tree = [];
  const excluded = [];
  let parent = null;
  let mtsTotal = 0;

  for (const r of lines) {
    const name = r.classification_desc.replace(/:$/, '').trim();
    const value = amt(r);
    const level = r.sequence_level_nbr;

    if (level === '2' && value === null) {
      // Parent header (e.g. 'Social Insurance and Retirement Receipts:')
      parent = { n: name, a: 0, c: [] };
      tree.push(parent);
      continue;
    }
    if (value === null) continue;
    mtsTotal += value;

    if (value <= 0) {
      excluded.push({ name, value });
      continue;
    }
    const node = { n: name, a: value, i: [{ d: name, a: value, aa: null, f: null, e: null }] };
    if (level === '3' && parent) { parent.c.push(node); parent.a += value; }
    else { parent = null; tree.push(node); }
  }

  const cleanTree = tree.filter((n) => n.a > 0);
  const total = cleanTree.reduce((s, n) => s + n.a, 0);
  return { tree: cleanTree, total, mtsTotal, excluded };
}

/**
 * Outlays by budget function: ONE level, which is all Table 9 prints.
 *
 * ⚠⚠ NET OUTLAYS INCLUDE THE NEGATIVE FUNCTIONS, SO THE BARS ALONE CANNOT TIE
 * TO THE PUBLISHED TOTAL. Undistributed Offsetting Receipts is always negative
 * (it is the government collecting from itself) and Commerce and Housing Credit
 * goes negative in a year loan repayments beat disbursements. A caller
 * reconciling `total` against the statement's own 'Total' row — rather than
 * `total + dropped` — will see a gap of a hundred billion dollars and have no
 * idea it is arithmetic rather than a parse failure.
 *
 * The same rule the OMB loaders already follow: a negative line never becomes a
 * bar, and never silently disappears either. It is returned for disclosure.
 */
export function buildOutlayFunctionTree(rows) {
  const lines = section(rows, OUTLAYS_MARKER, null)
    .filter((r) => r.classification_desc !== 'Total');

  const tree = [];
  const dropped = [];
  let mtsTotal = 0;

  for (const r of lines) {
    const name = r.classification_desc.replace(/:$/, '').trim();
    const value = amt(r);
    if (value === null) continue;
    mtsTotal += value;

    if (value <= 0) { dropped.push({ name, value }); continue; }
    // ⛔ No `c` key at all, not an empty one: the icicle treats a present-but-
    // empty children array as "opens to nothing" rather than as a leaf.
    tree.push({ n: name, a: value, i: [{ d: name, a: value, aa: null, f: null, e: null }] });
  }

  tree.sort((a, b) => b.a - a.a);
  const total = tree.reduce((s, n) => s + n.a, 0);
  return { tree, total, mtsTotal, dropped };
}

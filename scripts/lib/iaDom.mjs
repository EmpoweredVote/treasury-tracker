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

import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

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
 * @returns {{status: 'ok'|'short'|'malformed'|'all_zero', leaves: object[]}}
 */
export function classifyCityYear(rows, dataset) {
  const key = LEAF_KEY[dataset];
  if (!key) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
  const excluded = EXCLUDED_LEAVES[dataset];

  const leaves = rows.filter((r) => !excluded.has(r[key]));
  // ⚠⚠ TOO MANY IS A DIFFERENT DEFECT FROM TOO FEW, and collapsing them hides
  // the worse one. If the publisher adds a category, or ships a duplicate leaf
  // under a fresh record_id, EVERY city in that year becomes `short`, the run
  // writes nothing, and `0 written, 941 skipped` reads as a success. `short`
  // is an expected, per-city condition; `malformed` means the file changed
  // shape and a human must look.
  if (leaves.length > LEAF_COUNT) return { status: 'malformed', leaves };
  if (leaves.length !== LEAF_COUNT) return { status: 'short', leaves };
  if (leaves.every((r) => Number(r.actual) === 0)) return { status: 'all_zero', leaves };
  return { status: 'ok', leaves };
}

/** Tolerance for the root-vs-leaves tie, in dollars. */
const TIE_TOLERANCE = 0.5;

/**
 * Build the flat one-level tree TT writes for an Iowa city-year.
 *
 * ⚠ Iowa publishes 9 sibling categories and no hierarchy. Grouping them under
 * invented parents ("Public Services" over Public Safety + Public Works) would
 * be structure the publisher does not publish, so the tree stays flat and a leaf
 * click dims to empty, as with Ohio AOS. That is a known limitation of the
 * source, not a defect to design around.
 *
 * Labels are the publisher's own strings, verbatim, sorted for a stable reading
 * order. They are never re-titled.
 *
 * @param {object[]} leaves  the `leaves` from classifyCityYear
 * @param {'operating'|'revenue'} dataset
 * @returns {{total: number, children: {name: string, amount: number}[]}}
 */
export function buildTree(leaves, dataset) {
  const key = LEAF_KEY[dataset];
  if (!key) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
  const children = leaves
    .map((r) => ({ name: r[key], amount: Number(r.actual) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const total = children.reduce((sum, c) => sum + c.amount, 0);
  return { total, children };
}

/**
 * Refuse a tree that must not be written.
 *
 * ⭐ The tie is NOT tautological here. `buildTree` sums the leaves, but the
 * caller re-derives the root from the publisher's rows LESS the excluded leaves,
 * so the two arrive by different paths. A DB-side `total = Σ items` check would
 * prove nothing; this one can fail.
 *
 * @param {{total: number, children: {name: string, amount: number}[]}} tree
 * @param {'operating'|'revenue'} dataset
 * @throws {Error} when an excluded leaf is present, the leaf count is wrong, or
 *                 the root does not equal the sum of its children
 */
export function checkTree(tree, dataset) {
  const excluded = EXCLUDED_LEAVES[dataset];
  if (!excluded) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);

  for (const child of tree.children) {
    if (excluded.has(child.name)) {
      throw new Error(
        `Iowa DOM: tree carries the excluded leaf "${child.name}". `
        + 'Transfers and financing inflows are a wash between funds; writing one '
        + 'inflates this city by roughly 30% against every other state.',
      );
    }
  }

  if (tree.children.length !== LEAF_COUNT) {
    throw new Error(
      `Iowa DOM: tree carries ${tree.children.length} leaves, expected ${LEAF_COUNT}. `
      + 'A short tree ties perfectly while understating the city.',
    );
  }

  const sum = tree.children.reduce((acc, c) => acc + c.amount, 0);
  if (Math.abs(sum - tree.total) > TIE_TOLERANCE) {
    throw new Error(
      `Iowa DOM: root ${tree.total} does not tie to the sum of its leaves ${sum} `
      + `(difference ${tree.total - sum}).`,
    );
  }
}

/**
 * The fiscal years each dataset may load — DELIBERATELY TWO SEPARATE ARRAYS.
 *
 * ⚠⚠ DO NOT COLLAPSE THESE INTO ONE CONSTANT. They differ on purpose, and a
 * shared window would quietly re-admit FY2013-FY2016 expenditure, which is the
 * single defect this loader exists to keep out.
 *
 * `operating` omits FY2013-FY2016: the publisher's expenditure export is missing
 * up to 6 of 9 functions for up to 940 of 946 cities there — about $6.4B. Two
 * independent legs corroborated it. The raw-files leg ran the reappearance check
 * four ways (another function, an adjacent year, the other file, the transfers
 * identity) and found the money absent, not relocated; the external leg, from the
 * U.S. Census of Governments and never touching Iowa DOM, has Iowa municipal
 * spending FLAT at +2.8% across FY2012-FY2017 — no collapse, no rebound.
 * See the spec, sections 7.2.2 and 8.1.
 *
 * ⚠⚠⚠ CORRECTED 2026-12-01 — THE CLAIM THIS COMMENT USED TO MAKE WAS WRONG.
 * It said 923/924 are "a DIFFERENT MEASUREMENT — FY2023 differs 4.5% statewide
 * and only 2 of 939 cities tie", and that extending this window would put an
 * artificial 3-4% step at FY2019. That was measured on FY2023 ALONE, which is
 * the one corrupted year in 923 (its slot holds FY2024's dollars). The actuals
 * overlap is FY2019-FY2023, five years, and the other four tie:
 *
 *   FY2019  940/941 cities exact   FY2021  940/940 exact
 *   FY2020  939/941 exact          FY2022  937/940 exact
 *
 * — statewide to within 0.06%. **923 is the SAME filings at finer granularity.**
 * There is no step at FY2019.
 *
 * ⚠⚠ FY2019-FY2022 STILL BELONG TO FAMILY B, for the opposite reason to the one
 * this comment used to give: loading them here as well would publish IDENTICAL
 * numbers under two `data_source` strings — a FORK, not a splice.
 *
 * ⭐ FY2023 IS THE ONE EXCEPTION, added 2026-12-01. Family B has no usable
 * FY2023 expenditure detail, so 925's clean flat FY2023 ($7,924,602,718 excl.
 * transfers) fills the hole at lower granularity. ⚠ It must NOT become a
 * precedent for FY2019-2022.
 *
 * ⚠ The REVENUE window does not take FY2023: only the expenditure side has a
 * hole, and 924's FY2023 revenue is loaded by family B at three scopes.
 *
 * ⚠ Neither includes FY2024/FY2025: `actual` is blank on 100% of rows in 925
 * and 928 there. (923/924 DO carry those years, and family B loads them.)
 */
export const FY_WINDOW = Object.freeze({
  operating: Object.freeze([2007, 2008, 2009, 2010, 2011, 2012, 2017, 2018, 2023]),
  revenue: Object.freeze([
    2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018,
  ]),
});

/**
 * @param {number} fy
 * @param {'operating'|'revenue'} dataset
 * @returns {boolean}
 */
export function inWindow(fy, dataset) {
  const window = FY_WINDOW[dataset];
  if (!window) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
  return window.includes(Number(fy));
}

/**
 * Minimal RFC-4180 CSV reader.
 *
 * ⚠ The repo carries no CSV dependency, and a bare `split(',')` is wrong here:
 * publisher city and county strings may contain a comma inside quotes, which
 * would shift every later column by one and file a city's money under the wrong
 * heading. Quoted fields and doubled quotes are handled; everything else is a
 * plain scan.
 *
 * @param {string} text
 * @returns {object[]}
 */
export function parseCsv(text) {
  const rows = [];
  let field = '';
  let record = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { record.push(field); field = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') { record.push(field); rows.push(record); field = ''; record = []; continue; }
    field += ch;
  }
  if (field !== '' || record.length > 0) { record.push(field); rows.push(record); }

  const [header, ...body] = rows;
  if (!header) return [];
  return body
    .filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''))
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

/**
 * Read the single CSV out of a publisher ZIP.
 *
 * ⚠ Entry sizes are read from the CENTRAL DIRECTORY, never the local header:
 * the publisher streams these files, so the local header carries 0xFFFFFFFF
 * placeholders and the real sizes live in a trailing data descriptor.
 *
 * ⚠ Today every entry is STORED (method 0), but deflate is handled too rather
 * than assumed away.
 *
 * @param {string} zipPath
 * @returns {object[]} parsed rows
 */
export function readZippedCsv(zipPath) {
  const buf = readFileSync(zipPath);
  let found = null;
  for (let i = 0; i + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const method = buf.readUInt16LE(i + 10);
    const compressedSize = buf.readUInt32LE(i + 20);
    const nameLen = buf.readUInt16LE(i + 28);
    const extraLen = buf.readUInt16LE(i + 30);
    const commentLen = buf.readUInt16LE(i + 32);
    const localOffset = buf.readUInt32LE(i + 42);
    const name = buf.toString('utf8', i + 46, i + 46 + nameLen);
    // ⚠⚠ ZIP64 SENTINEL. 0xFFFFFFFF means the real size lives in the ZIP64
    // extra field, not here. Using it as a length makes `subarray` clamp
    // SILENTLY to the end of the buffer, so the archive's own central
    // directory and EOCD bytes get appended to the CSV and parsed as rows.
    // Fail loudly instead; these files are ~35 MB today and nowhere near it.
    if (name.toLowerCase().endsWith('.csv')
      && (compressedSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF)) {
      throw new Error(
        `Iowa DOM: ${zipPath} uses ZIP64 for "${name}" — this reader cannot size it. `
        + 'Reading it anyway would append the archive\'s own trailer to the CSV.',
      );
    }
    if (name.toLowerCase().endsWith('.csv')) {
      if (found) throw new Error(`Iowa DOM: ${zipPath} holds more than one CSV`);
      found = { method, compressedSize, localOffset, name };
    }
    i += 46 + nameLen + extraLen + commentLen - 1;
  }
  if (!found) throw new Error(`Iowa DOM: ${zipPath} holds no CSV`);

  const lhNameLen = buf.readUInt16LE(found.localOffset + 26);
  const lhExtraLen = buf.readUInt16LE(found.localOffset + 28);
  const start = found.localOffset + 30 + lhNameLen + lhExtraLen;
  const raw = buf.subarray(start, start + found.compressedSize);
  const text = found.method === 0
    ? raw.toString('utf8')
    : inflateRawSync(raw).toString('utf8');
  return parseCsv(text.replace(/^\uFEFF/, ''));
}

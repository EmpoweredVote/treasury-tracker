/**
 * Iowa DOM statewide loader — family A: flat, all-funds ACTUAL filings for every
 * Iowa city, FY2007-2012 and FY2017-2018.
 *
 * NO SHEBANG — kept importable; tests import `sourceNameFor`, `planYear`, `AXES`.
 *
 * Usage:
 *   node scripts/loadIaStatewide.mjs --year 2018 --dataset operating --dry-run
 *   node --env-file=.env scripts/loadIaStatewide.mjs --year 2018 --dataset operating --commit
 *
 * Design: docs/superpowers/specs/2026-11-30-iowa-dom-statewide-design.md
 * Plan:   docs/superpowers/plans/2026-11-30-iowa-dom-family-a.md
 *
 * ── WHAT IS CHECKED BEFORE A ROW IS WRITTEN ────────────────────────────────
 *
 *   1. DEDUP      record_id collapses; a VALUE CONFLICT is a hard failure.
 *   2. WINDOW     the year must be in this dataset's own window. The two
 *                 windows are separate arrays precisely so FY2013-16 cannot
 *                 creep back into `operating`.
 *   3. COMPLETE   all 9 leaves present, or the city-year is skipped. A short
 *                 tree TIES PERFECTLY while understating the city.
 *   4. NON-ZERO   an all-zero city-year is skipped, never written as $0.
 *   5. TIE        the built tree must equal its own leaves, and must not carry
 *                 an excluded leaf.
 *   6. REGISTRY   the city_code must be a city iaDomEntities knows.
 *   7. NO-OP      a run in which zero checks ran FAILS; it does not pass.
 */

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  dedupRows, readZippedCsv, parseCsv, classifyCityYear, buildTree, checkTree, inWindow, LEAF_KEY, EXCLUDED_LEAVES,
} from './lib/iaDom.mjs';
import { DATASET_IDS, LANDING_URL, DEFAULT_DIR } from './fetchIowaDom.mjs';
import { iaEntityByCityCode, IA_STATE } from './data/iaDomEntities.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
void ROOT;

/** The publisher's own form titles, for the source string. */
const FORM_TITLE = Object.freeze({
  operating: 'Iowa DOM City Budget and Actual Expenditures',
  revenue: 'Iowa DOM City Budget and Actual Revenue',
});

/** What the tree cuts the money by. */
const CUT = Object.freeze({
  operating: 'Expenditure by Function',
  revenue: 'Revenue by Source',
});

/**
 * The axis values every family-A row carries.
 *
 * ⚠⚠ `audit_grade` and `accounting_basis` are `unknown` ON PURPOSE. Iowa Code
 * ch. 11 does split audits by population (annual audit at 2,000+, examinations
 * below), but THIS filing goes to the Department of Management while the audit
 * goes to the Auditor of State — a different agency — and nothing yet shows DOM
 * compiles from or reconciles against it. `unknown` means nobody has looked, and
 * it is the correct outcome rather than a gap to be filled by guessing. A row
 * wrongly stamped `audited_gaap` is a false public claim about a government's
 * books.
 *
 * ⚠ `derivation` is `derived`, not `published`: the root is the publisher's rows
 * LESS the excluded leaves, so TT computed it even though every leaf is verbatim.
 */
export const AXES = Object.freeze({
  basis: 'actual',
  fund_scope: 'all_funds',
  derivation: 'derived',
  fiscal_year_start_month: 7,
  reporting_entity: 'unknown',
  accounting_basis: 'unknown',
  audit_grade: 'unknown',
});

/**
 * @param {{dataset: 'operating'|'revenue', fiscalYear: number}} arg
 * @returns {string}
 */
export function sourceNameFor({ dataset, fiscalYear }) {
  const title = FORM_TITLE[dataset];
  if (!title) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
  return `${title} — ${CUT[dataset]} (FY${fiscalYear} actual, all funds, `
    + 'excl. transfers and financing sources)';
}

/**
 * Read the publisher's `lastUpdated` for a dataset, cached by the fetcher.
 *
 * ⚠ NEVER substitute `new Date()`. `source_date` describes when the PUBLISHER
 * last revised the data; a run-time date would re-date every row on every run
 * and quietly claim freshness the publisher never asserted.
 *
 * @param {string} dir
 * @param {'operating'|'revenue'} dataset
 * @returns {string} YYYY-MM-DD
 */
export function sourceDateFor(dir, dataset) {
  const metaPath = path.join(dir, `${DATASET_IDS[dataset]}.meta.json`);
  if (!existsSync(metaPath)) {
    throw new Error(
      `Iowa DOM: ${metaPath} is missing. Run scripts/fetchIowaDom.mjs first — `
      + 'source_date comes from the publisher, never from the clock.',
    );
  }
  const { lastUpdated } = JSON.parse(readFileSync(metaPath, 'utf8'));
  if (!lastUpdated) throw new Error(`Iowa DOM: ${metaPath} carries no lastUpdated`);
  return String(lastUpdated).slice(0, 10);
}

/**
 * Read a dataset's rows from `dir` — the fetched ZIP, or a fixture CSV named
 * `<dataset>-fy<year>.csv` when the ZIP is absent.
 *
 * @param {string} dir @param {number} year @param {'operating'|'revenue'} dataset
 * @returns {object[]}
 */
function readRows(dir, year, dataset) {
  const zip = path.join(dir, `${DATASET_IDS[dataset]}.zip`);
  if (existsSync(zip)) return readZippedCsv(zip);
  const fixture = path.join(dir, `${dataset}-fy${year}.csv`);
  if (existsSync(fixture)) return parseCsv(readFileSync(fixture, 'utf8'));
  throw new Error(`Iowa DOM: no data for ${dataset} in ${dir} (looked for ${zip} and ${fixture})`);
}

/**
 * Re-derive a city-year's total straight off the publisher's rows.
 *
 * ⚠⚠ THIS IS A WEAK ORACLE, AND SAYING SO MATTERS. Iowa publishes NO total row
 * in 925/928 — which is why family A is safe from the publisher-total doubling
 * trap, and also why there is nothing here to check the tree against from
 * outside. This sums `actual` off the raw rows, filtered by the exclusion set;
 * `buildTree` sums the mapped leaf objects. Different paths over the same
 * numbers, so it catches a mis-mapped column or a leaf dropped between
 * classification and tree-building — and it CANNOT catch a city whose filing is
 * wrong, or the FY2013-16 shape defect, which ties perfectly while understating
 * the city by a third. Completeness, not the tie, is what guards that.
 *
 * ⚠ `DB total = Σ items` would be fully tautological. Do not swap this for one.
 *
 * @param {object[]} cityRows  every published row for one (city, fiscal year)
 * @param {'operating'|'revenue'} dataset
 * @returns {number}
 */
export function oracleTotal(cityRows, dataset) {
  const key = LEAF_KEY[dataset];
  const excluded = EXCLUDED_LEAVES[dataset];
  return cityRows
    .filter((r) => r[key] && !excluded.has(r[key]))
    .reduce((sum, r) => sum + Number(r.actual), 0);
}

/**
 * Plan one (year, dataset) without touching the database.
 *
 * @param {string} dir
 * @param {number} year
 * @param {'operating'|'revenue'} dataset
 * @returns {Promise<{rows: object[], skipped: {cityCode: string, reason: string}[], checksRun: number}>}
 */
export async function planYear(dir, year, dataset) {
  const fy = Number(year);
  if (!inWindow(fy, dataset)) {
    throw new Error(
      `Iowa DOM: FY${fy} is outside the ${dataset} window. `
      + 'FY2013-2016 expenditure is missing up to 6 of 9 functions for up to 940 of '
      + '946 cities (~$6.4B), and FY2019+ belongs to the by-fund datasets, which are '
      + 'a different measurement and must not be spliced onto this series.',
    );
  }

  const key = LEAF_KEY[dataset];
  const sourceName = sourceNameFor({ dataset, fiscalYear: fy });
  const sourceUrl = LANDING_URL[dataset];
  const sourceDate = sourceDateFor(dir, dataset);

  const all = dedupRows(readRows(dir, fy, dataset))
    .filter((r) => Number(r.fiscal_year) === fy && r.actual !== '' && r.actual != null);

  /** @type {Map<string, object[]>} */
  const byCity = new Map();
  for (const row of all) {
    if (!byCity.has(row.city_code)) byCity.set(row.city_code, []);
    byCity.get(row.city_code).push(row);
  }

  const rows = [];
  const skipped = [];
  let checksRun = 0;

  for (const [cityCode, cityRows] of byCity) {
    const entity = iaEntityByCityCode(cityCode);
    if (!entity) { skipped.push({ cityCode, reason: 'unregistered' }); continue; }

    const { status, leaves } = classifyCityYear(cityRows, dataset);
    checksRun += 1;
    if (status !== 'ok') { skipped.push({ cityCode, reason: status }); continue; }

    const tree = buildTree(leaves, dataset);
    tree.total = oracleTotal(cityRows, dataset);
    checkTree(tree, dataset);
    checksRun += 1;

    rows.push({
      cityCode,
      municipalityName: entity.name,
      state: IA_STATE,
      fiscalYear: fy,
      datasetType: dataset,
      total: tree.total,
      children: tree.children,
      sourceName,
      sourceUrl,
      sourceDate,
      axes: AXES,
    });
  }

  return { rows, skipped, checksRun };
}

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: 'string' },
      dataset: { type: 'string', default: 'operating' },
      dir: { type: 'string', default: DEFAULT_DIR },
      'dry-run': { type: 'boolean', default: false },
      commit: { type: 'boolean', default: false },
    },
  });
  if (!values.year) throw new Error('--year is required');
  const { rows, skipped, checksRun } = await planYear(values.dir, Number(values.year), values.dataset);
  process.stdout.write(
    `FY${values.year} ${values.dataset}: ${rows.length} planned, ${skipped.length} skipped, `
    + `${checksRun} checks run\n`,
  );
  const reasons = skipped.reduce((acc, s) => ({ ...acc, [s.reason]: (acc[s.reason] ?? 0) + 1 }), {});
  if (skipped.length) process.stdout.write(`   skipped: ${JSON.stringify(reasons)}\n`);
  if (values.commit) throw new Error('--commit is implemented in Task 8');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
}

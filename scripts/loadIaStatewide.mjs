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
import { ensureMunicipality } from './lib/ensureMunicipality.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';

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
 * @param {{onlyCities?: string[]}} [opts]
 * @returns {Promise<{rows: object[], skipped: {cityCode: string, reason: string}[], checksRun: number}>}
 */
export async function planYear(dir, year, dataset, opts = {}) {
  const fy = Number(year);
  if (!inWindow(fy, dataset)) {
    throw new Error(
      `Iowa DOM: FY${fy} is outside the ${dataset} window. `
      + 'FY2013-2016 expenditure is missing up to 6 of 9 functions for up to 940 of '
      + '946 cities (~$6.4B), and FY2019+ belongs to the by-fund datasets, which are '
      + 'a different measurement and must not be spliced onto this series.',
    );
  }

  const sourceName = sourceNameFor({ dataset, fiscalYear: fy });
  const sourceUrl = LANDING_URL[dataset];
  const sourceDate = sourceDateFor(dir, dataset);

  const all = dedupRows(readRows(dir, fy, dataset))
    .filter((r) => Number(r.fiscal_year) === fy && r.actual !== '' && r.actual != null);

  const only = opts.onlyCities ? new Set(opts.onlyCities) : null;

  /** @type {Map<string, object[]>} */
  const byCity = new Map();
  for (const row of all) {
    if (only && !only.has(row.city_code)) continue;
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

/** Every family-A source name starts with this, for the never-overwrite guard. */
export const SOURCE_PREFIX = 'Iowa DOM City Budget and Actual';

/**
 * The pilot wave — six cities, FY2018 only, proven against the LIVE API before
 * the statewide sweep runs.
 *
 * Four largest and two smallest, deliberately: a defect that only shows in a
 * small city would otherwise surface after ~17,000 rows were already published.
 * ⚠ Iowa DOM publishes no population column, so "smallest" here is the two
 * smallest non-zero FY2018 spenders — Le Roy ($3,635) and Berkley ($5,413) —
 * used as a proxy and named so the choice is auditable.
 */
export const PILOT_CITY_CODES = Object.freeze([
  '77G717', // Des Moines  (Polk)
  '57G539', // Cedar Rapids (Linn)
  '82G773', // Davenport   (Scott)
  '52G483', // Iowa City   (Johnson)
  '27G252', // Le Roy      (Decatur)  — smallest non-zero FY2018 spender
  '08G056', // Berkley     (Boone)    — second smallest
]);

/**
 * Write one (year, dataset) to the database.
 *
 * ⚠⚠ THE WRITE PATH IS `treasury_sync_city_budget`, matching PA, MI, GA and FL.
 * An earlier draft of the spec said `treasury_sync_budget_tree`; that was wrong,
 * and it matters, because this RPC takes `p_source_url` and `p_source_date` as
 * PARAMETERS. There is no insert-then-stamp step and no window in which a row
 * exists uncited.
 *
 * ⚠⚠ `p_fund_scope` and `p_basis` are LOAD-BEARING: they are part of the RPC's
 * target key `(municipality, fiscal_year, dataset_type, fund_scope, basis)`.
 * Omitting them defaults both to `unknown`, so a re-run matches nothing and
 * INSERTS A DUPLICATE of every row instead of updating it.
 *
 * ⭐ That same key is why family A, B and C cannot collide: A owns FY2007-2018
 * `actual`, B owns FY2019+ `actual`, C owns `adopted`.
 *
 * ⚠ NEVER-OVERWRITE: a budget already carrying some other publisher's label is
 * left alone and counted as a conflict. We do not relabel another source's row.
 *
 * @param {object} db                supabase client
 * @param {string} dir
 * @param {number} year
 * @param {'operating'|'revenue'} dataset
 * @param {{ensure?: Function}} [deps]
 * @returns {Promise<{written: number, stamped: number, conflicts: number, skipped: number}>}
 */
export async function commitYear(db, dir, year, dataset, deps = {}) {
  const ensure = deps.ensure ?? ensureMunicipality;
  const { rows, skipped, checksRun } = await planYear(dir, year, dataset, {
    onlyCities: deps.onlyCities,
  });

  if (checksRun === 0) {
    throw new Error(
      `Iowa DOM: FY${year} ${dataset} ran zero checks — refusing. `
      + 'A gate that measured nothing must FAIL, not pass.',
    );
  }

  let written = 0;
  let conflicts = 0;
  for (const row of rows) {
    const { id: municipalityId } = await ensure(db, {
      name: row.municipalityName,
      state: row.state,
      entityType: 'city',
      source: 'Iowa DOM',
      // ⭐ The publisher's own id survives a re-spelling, so the 9 cities that
      // change spelling mid-series are a non-event rather than 9 forks.
      sourceEntityKey: row.cityCode,
    });

    // ⚠⚠ `.schema('treasury')` IS LOAD-BEARING. `budgets` lives in the treasury
    // schema; querying the default schema finds nothing, so the guard below
    // never fires and this loader would overwrite another publisher's rows
    // while reporting complete success.
    const { data: existing, error: lookupError } = await db
      .schema('treasury')
      .from('budgets')
      .select('data_source')
      .eq('municipality_id', municipalityId)
      .eq('fiscal_year', row.fiscalYear)
      .eq('dataset_type', row.datasetType)
      .eq('fund_scope', AXES.fund_scope)
      .eq('basis', AXES.basis)
      .maybeSingle();

    // ⚠⚠ A FAILED LOOKUP IS NOT AN EMPTY ONE. `maybeSingle()` returns
    // `data: null` for "no row" AND on error — a permission failure, a
    // transient 5xx, or more than one matching row. Discarding the error makes
    // every one of those look like "nothing is there", the guard passes, and
    // another publisher's budget is overwritten while the run reports success.
    if (lookupError) {
      throw new Error(
        `Iowa DOM: never-overwrite lookup failed for ${row.municipalityName} `
        + `FY${row.fiscalYear} ${row.datasetType}: ${lookupError.message}. `
        + 'Refusing to write — an unreadable guard is not a passed guard.',
      );
    }

    if (existing && !String(existing.data_source ?? '').startsWith(SOURCE_PREFIX)) {
      conflicts += 1;
      process.stdout.write(
        `   SKIP ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} — `
        + `"${existing.data_source}" preserved (never-overwrite)\n`,
      );
      continue;
    }

    const tree = row.children.map((c) => ({ n: c.name, a: c.amount }));
    const { data: result, error } = await db.rpc('treasury_sync_city_budget', {
      p_municipality_id: municipalityId,
      p_fiscal_year: row.fiscalYear,
      p_dataset_type: row.datasetType,
      p_total: row.total,
      p_tree: tree,
      p_row_count: tree.length,
      p_data_source_name: row.sourceName,
      p_source_url: row.sourceUrl,
      p_source_date: row.sourceDate,
      p_fund_scope: AXES.fund_scope,
      p_basis: AXES.basis,
      p_derivation: AXES.derivation,
      p_fiscal_year_start_month: AXES.fiscal_year_start_month,
    });
    // ⚠⚠ THE RPC REPORTS FAILURE INSIDE A SUCCESSFUL CALL. Its ambiguity guard
    // and its blanket EXCEPTION handler both `RETURN jsonb_build_object('error',
    // …)`, so supabase-js hands back `error: null` and the failure travels in
    // the payload. Checking only the transport error counts a REFUSED write as
    // written — the bulkLoadStateController defect, which printed a success
    // line with a quietly smaller number. classifySyncResult fails closed.
    const verdict = classifySyncResult(error ? null : result);
    if (!verdict.ok) {
      throw new Error(
        `Iowa DOM: ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} `
        + `[${verdict.kind}]: ${error?.message ?? verdict.message}`,
      );
    }
    written += 1;
  }

  // Every written row carried source_url and source_date as RPC parameters, so
  // written and stamped cannot diverge. Returned separately so a future change
  // of write path has to keep proving it.
  return { written, stamped: written, conflicts, skipped: skipped.length };
}

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: 'string' },
      dataset: { type: 'string', default: 'operating' },
      dir: { type: 'string', default: DEFAULT_DIR },
      'dry-run': { type: 'boolean', default: false },
      commit: { type: 'boolean', default: false },
      pilot: { type: 'boolean', default: false },
    },
  });
  if (!values.year) throw new Error('--year is required');
  const year = Number(values.year);
  const onlyCities = values.pilot ? [...PILOT_CITY_CODES] : undefined;
  if (values.pilot) process.stdout.write(`PILOT: ${onlyCities.length} cities
`);
  const { rows, skipped, checksRun } = await planYear(values.dir, year, values.dataset, { onlyCities });
  process.stdout.write(
    `FY${values.year} ${values.dataset}: ${rows.length} planned, ${skipped.length} skipped, `
    + `${checksRun} checks run\n`,
  );
  const reasons = skipped.reduce((acc, s) => ({ ...acc, [s.reason]: (acc[s.reason] ?? 0) + 1 }), {});
  if (skipped.length) process.stdout.write(`   skipped: ${JSON.stringify(reasons)}\n`);

  if (!values.commit) {
    process.stdout.write('   dry run — nothing written. Pass --commit to write.\n');
    return;
  }

  // ⚠ Imported here, not at module load, so a dry run needs no credentials and
  // the pure helpers stay importable by tests without a database.
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('Iowa DOM: --commit needs SUPABASE_URL and a service key (use --env-file=.env)');
  }
  // ⚠⚠ SAY WHICH DATABASE THIS IS ABOUT TO WRITE TO, BEFORE WRITING. The
  // project ref is the only thing distinguishing production from anything else,
  // and a loader that writes silently gives no chance to notice it is pointed
  // at the wrong one.
  const ref = (url.match(/https:\/\/([a-z0-9]+)\./) ?? [])[1] ?? 'unknown';
  process.stdout.write(`   TARGET: ${ref} (${url})
`);
  // ⛔ Ask the gate's question before commitYear re-plans and starts writing.
  // The names come off the PLANNED rows, which is the same `sourceName` the
  // write loop passes to the RPC — not a second expression that could drift.
  // ⚠ Wired here in the CLI rather than inside commitYear: that function is
  // exported and exercised with stub clients, and a preflight there would be
  // asking a stub a question it was never built to answer.
  // See scripts/lib/registeredFamilies.mjs.
  const db = createClient(url, key);
  const families = [...new Set(rows.map((r) => r.sourceName))];
  if (!(await preflightFamilies(db, families))) process.exit(1);

  const res = await commitYear(db, values.dir, year, values.dataset, { onlyCities });
  process.stdout.write(
    `   written ${res.written}, stamped ${res.stamped}, conflicts ${res.conflicts}, `
    + `skipped ${res.skipped}\n`,
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
}

/**
 * NO SHEBANG — a test imports this module. Git rewrites to CRLF on Windows and
 * Vite's shebang strip does not match it, which takes the whole suite down with
 * a SyntaxError naming no file. Run it with `node`, never as a bare executable.
 */
/**
 * Find a PARTIAL CITY ROSTER in the Iowa DOM by-fund load.
 *
 * ⛔⛔ WHY THIS EXISTS. `loadIaDomByFund.mjs` writes city by city with no
 * transaction and no completion marker. When a run dies part-way — a reaped
 * shell, a dropped connection, a Ctrl-C — the fiscal year it was inside goes
 * live holding a FRACTION of its cities, and NOTHING downstream notices:
 *
 *   - every surviving row is individually correct and ties, because the
 *     per-city RPC write is atomic;
 *   - no conflict is logged, because nothing conflicted;
 *   - the fund-scope and basis partition gates count rows, not cities;
 *   - the frozen invariant excludes these rows by design.
 *
 * The damage is a STATEWIDE AGGREGATE that is quietly wrong. During the
 * 2026-12-01/02 sweep this happened FOUR times, each from a harness memory
 * kill, and each was found only by running this comparison by hand:
 *
 *     929 all_funds          FY2022   87 of 941 cities   $0.964B vs $7.969B
 *     926 total_governmental FY2018   72 of 942 cities   $0.305B vs ~$4B
 *     926 general_fund       FY2016   58 of 944 cities
 *     924 general_fund       FY2019   51 of 942 cities   $0.111B
 *
 * Committing it is the point: the next vintage will be loaded by someone who
 * was not here, and the repo's own `interrupted_bulk_load_partial_total`
 * incident is this exact class of defect.
 *
 * ⚠⚠ THE TEST IS RELATIVE, NEVER A HARDCODED COUNT. Iowa's city roster
 * genuinely shrinks — 946 cities in FY2009 to 936 in FY2025, as tiny towns stop
 * filing — so an absolute expectation would be wrong within two years. Each
 * (dataset, scope, year) is compared against the SAME dataset and year under
 * `all_funds`, which is loaded first and is the widest scope by construction.
 *
 * ⚠ AN EARLIER VERSION OF THIS CHECK WAS BLIND. It compared each series to its
 * OWN median, so a series holding only a partial year had that year AS the
 * median and reported nothing. It was caught by testing it against a known
 * in-flight partial year and getting silence. Compare against a different
 * series, never against the one you are testing.
 *
 * Usage:
 *   node --env-file=.env scripts/verifyIaRoster.mjs
 *   node --env-file=.env scripts/verifyIaRoster.mjs --threshold 0.95
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';

/** Below this share of the all_funds roster, a year is reported. */
export const DEFAULT_THRESHOLD = 0.9;

/**
 * Decide which (dataset, scope, year) rows hold a short roster.
 *
 * Pure, so the rule is testable without a database.
 *
 * @param {{ds: number, fund_scope: string, fiscal_year: number, cities: number}[]} rows
 * @param {number} threshold
 * @returns {{ds: number, scope: string, fy: number, cities: number, roster: number, pct: number}[]}
 */
export function shortRosters(rows, threshold = DEFAULT_THRESHOLD) {
  const roster = new Map();
  for (const r of rows) {
    if (r.fund_scope === 'all_funds') roster.set(`${r.ds}:${r.fiscal_year}`, r.cities);
  }

  const out = [];
  for (const r of rows) {
    if (r.fund_scope === 'all_funds') continue;
    const base = roster.get(`${r.ds}:${r.fiscal_year}`);
    // ⚠ No all_funds row means the WIDEST scope is the missing one. That is a
    // worse failure than a short roster, not a reason to skip the year.
    if (base === undefined) {
      out.push({
        ds: r.ds, scope: r.fund_scope, fy: r.fiscal_year, cities: r.cities, roster: 0, pct: 0,
      });
      continue;
    }
    if (r.cities < threshold * base) {
      out.push({
        ds: r.ds,
        scope: r.fund_scope,
        fy: r.fiscal_year,
        cities: r.cities,
        roster: base,
        pct: Number(((100 * r.cities) / base).toFixed(1)),
      });
    }
  }
  return out.sort((a, b) => a.pct - b.pct);
}

/** `data_source` prefix → dataset id. The prefix is unique to Iowa DOM. */
export const DATASET_BY_PREFIX = Object.freeze({
  'Iowa DOM City Actual Expenditures by Fund': 923,
  'Iowa DOM City Actual Revenues by Fund': 924,
  'Iowa DOM City Budget Expenditures by Fund': 926,
  'Iowa DOM City Budget Revenues by Fund': 929,
});

/** @param {string} source @returns {number|null} */
export function datasetForSource(source) {
  for (const [prefix, id] of Object.entries(DATASET_BY_PREFIX)) {
    if (String(source ?? '').startsWith(prefix)) return id;
  }
  return null;
}

/**
 * Count distinct cities per (dataset, scope, year), reading as little as possible.
 *
 * ⚠⚠ NO UNFILTERED AGGREGATE. CLAUDE.md forbids `count(*)`/`sum()` over
 * treasury.budgets in production: one whole-table read costs gigabytes of the
 * daily IO budget. This selects FOUR NARROW COLUMNS for rows whose data_source
 * carries the Iowa DOM by-fund prefix, and aggregates in JavaScript.
 *
 * ⚠⚠ PAGED BY KEY, NEVER BY `.range()`. Paging by offset over a table that is
 * being written re-reads and skips rows — this repo has broken that six times.
 * Each page asks for ids strictly greater than the last id seen, under a total
 * order on `id`, which cannot skip or repeat.
 */
async function readRoster(db, pageSize = 1000) {
  const counts = new Map();
  // ⚠ `id` is a uuid. The nil uuid sorts below every real one and is a valid
  // literal; an empty string is not, and Postgres rejects it outright.
  let lastId = '00000000-0000-0000-0000-000000000000';

  for (;;) {
    const { data, error } = await db
      .schema('treasury')
      .from('budgets')
      .select('id, fiscal_year, fund_scope, data_source')
      .like('data_source', 'Iowa DOM City %by Fund%')
      .gt('id', lastId)
      .order('id', { ascending: true })
      .limit(pageSize);
    if (error) throw new Error(error.message);
    if (!data?.length) break;

    for (const r of data) {
      const ds = datasetForSource(r.data_source);
      if (ds === null) continue;
      const k = `${ds}\u0000${r.fund_scope}\u0000${r.fiscal_year}`;
      if (!counts.has(k)) {
        counts.set(k, { ds, fund_scope: r.fund_scope, fiscal_year: r.fiscal_year, cities: 0 });
      }
      counts.get(k).cities += 1;
    }

    lastId = data[data.length - 1].id;
    if (data.length < pageSize) break;
  }
  return [...counts.values()];
}

async function main() {
  const { values } = parseArgs({
    options: { threshold: { type: 'string', default: String(DEFAULT_THRESHOLD) } },
  });
  const threshold = Number(values.threshold);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('✗ needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY — run with --env-file=.env');
    process.exit(1);
  }

  const db = createClient(url, key);
  let rows;
  try {
    rows = await readRoster(db);
  } catch (e) {
    console.error(`✗ could not read the roster: ${e.message}`);
    process.exit(1);
  }
  if (!rows.length) {
    console.log('no Iowa DOM by-fund rows are loaded — nothing to check.');
    return;
  }

  const short = shortRosters(rows, threshold);
  const years = rows.length;

  if (!short.length) {
    console.log(`✅ no partial roster — ${years} (dataset, scope, year) series checked `
      + `at ${(100 * threshold).toFixed(0)}% of the all_funds roster.`);
    return;
  }

  console.error(`❌ ${short.length} series hold a PARTIAL ROSTER:\n`);
  for (const s of short) {
    console.error(`   ${s.ds}  ${s.scope.padEnd(20)} FY${s.fy}  `
      + `${String(s.cities).padStart(4)} of ${s.roster} cities  ${s.pct}%`);
  }
  console.error('\n  Each surviving row is individually correct and ties — the per-city write is');
  console.error('  atomic — so the defect is the ROSTER, and the statewide total for that year is');
  console.error('  wrong. Re-run the load for each year above; the RPC is keyed on');
  console.error('  (municipality, fiscal_year, dataset_type, fund_scope, basis) and will update');
  console.error('  the rows already there rather than duplicating them.');
  process.exit(1);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verifyIaRoster.mjs')) await main();

#!/usr/bin/env node
/**
 * LA County Revenue Loader
 *
 * Fetches LA County government revenue from the CA State Controller
 * county revenues dataset (emxv-k8xv) and loads into Supabase as a
 * Category → Subcategory → Line item tree.
 *
 * This replaces the existing LA County revenue entries, which were loaded
 * from the cities dataset and may not reflect county-government revenue.
 *
 * Usage:
 *   node scripts/loadLACountyRevenue.js --fy 2021
 *   node scripts/loadLACountyRevenue.js --fy 2021 --fy 2022 --fy 2023 --fy 2024
 *   node scripts/loadLACountyRevenue.js --fy 2021 --dry-run
 *
 * Env vars:
 *   SUPABASE_URL         Supabase project URL
 *   SUPABASE_SERVICE_KEY Service role key
 */

import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import { monthForSource } from './lib/loaderFiscalCalendars.mjs';

import { ensureMunicipality } from './lib/ensureMunicipality.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ⚠ ONE copy of the family name. It used to be typed at each use; the
// preflight below and the write must ask about the same string, and two
// literals are two chances for them to stop agreeing.
const DATA_SOURCE_NAME = 'CA State Controller - County Revenues';

const SOCRATA_BASE = 'https://bythenumbers.sco.ca.gov';
const DATASET_ID   = 'emxv-k8xv';   // CA State Controller — County Revenues
const PAGE_SIZE    = 5000;

// ── Fetch ───────────────────────────────────────────────────────────────────

async function fetchAllForYear(year) {
  // fiscal_year is an integer in this dataset
  const where = `entity_name='Los Angeles' AND fiscal_year=${year}`;
  const params = new URLSearchParams({
    $where: where,
    $limit: String(PAGE_SIZE),
    $offset: '0',
    // ⚠ `:id`, not the category columns — a request that sends `$offset` must
    // order TOTALLY. Nothing moves today: LA County's largest year on
    // emxv-k8xv is 964 rows against a 5,000 `$limit` (measured at the
    // publisher 2026-12-16), so one request returns the whole set whatever the
    // order, and buildTree() groups the rows itself.
    $order: ':id',
  });
  const url = `${SOCRATA_BASE}/resource/${DATASET_ID}.json?${params}`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`Socrata ${resp.status}: ${await resp.text()}`);
  const rows = await resp.json();
  console.log(`  ${rows.length} rows fetched for FY${year}`);
  return rows;
}

// ── Tree builder ────────────────────────────────────────────────────────────

function parseAmt(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v;
  return parseFloat(String(v).replace(/[,$]/g, '').replace(/\((.+)\)/, '-$1')) || 0;
}

function buildTree(rows) {
  // Hierarchy: category → subcategory_1 → line items (subcategory_2 / line_description)
  const tree = new Map();
  let kept = 0, skipped = 0;

  for (const row of rows) {
    const amount = parseAmt(row.values);
    // Drop zero rows; keep negatives (refunds/adjustments are real)
    if (amount === 0) { skipped++; continue; }

    const cat  = (row.category     || 'Other').trim();
    const sub1 = (row.subcategory_1 || 'General').trim();
    // Use subcategory_2 as line description; fall back to line_description
    const desc = (row.subcategory_2 || row.line_description || sub1).trim();

    if (!tree.has(cat)) tree.set(cat, new Map());
    const catMap = tree.get(cat);
    if (!catMap.has(sub1)) catMap.set(sub1, []);
    catMap.get(sub1).push({ d: desc, a: amount, aa: amount, f: null, e: null });
    kept++;
  }

  // Convert to compact JSON tree
  let total = 0;
  const jsonTree = [];

  for (const [catName, sub1Map] of tree) {
    let catTotal = 0;
    const children = [];

    for (const [sub1Name, items] of sub1Map) {
      const sub1Total = items.reduce((s, i) => s + i.a, 0);
      if (sub1Total === 0) continue; // skip subcategories that net to zero
      catTotal += sub1Total;
      children.push({ n: sub1Name, a: sub1Total, i: items });
    }

    if (catTotal === 0) continue;
    children.sort((a, b) => b.a - a.a);
    total += catTotal;
    jsonTree.push({ n: catName, a: catTotal, c: children });
  }

  jsonTree.sort((a, b) => b.a - a.a);
  return { jsonTree, total, kept, skipped };
}

// ── Supabase sync ───────────────────────────────────────────────────────────

async function syncYear(municipalityId, year, rows, dryRun) {
  const { jsonTree, total, kept, skipped } = buildTree(rows);

  const catCount = jsonTree.length;
  const subCount = jsonTree.reduce((s, c) => s + c.c.length, 0);
  console.log(`  ${catCount} categories, ${subCount} subcategories`);
  console.log(`  ${kept} line items kept, ${skipped} zero rows skipped`);
  console.log(`  Total revenue: $${Math.round(total).toLocaleString()}`);

  if (dryRun) {
    console.log('  (dry run — skipping Supabase write)');
    console.log('  Top categories:');
    for (const c of jsonTree.slice(0, 5)) {
      console.log(`    ${c.n}: $${Math.round(c.a).toLocaleString()} (${c.c.length} subcategories)`);
    }
    return;
  }

  const { data, error } = await supabase.rpc('treasury_sync_city_budget', {
    p_municipality_id: municipalityId,
    p_fiscal_year:     year,
    p_dataset_type:    'revenue',
    p_total:           total,
    p_tree:            jsonTree,
    p_row_count:       rows.length,
    p_data_source_name: DATA_SOURCE_NAME,
    // Cal. Gov. Code § 29001 (County Budget Act): the budget year is July 1
    // through June 30. Month 7 — evidenced, no longer a coincidence of the
    // RPC's hardcode.
    // ⚠⚠ THE RPC'S TARGET LOOKUP KEY INCLUDES fund_scope AND basis, and both
    // default to 'unknown'. Every row of this family is stamped all_funds/actual,
    // so omitting these matches NOTHING on a re-run and the RPC takes its INSERT
    // branch — silently duplicating 1,188 rows instead of updating them.
    // Proven read-only before fixing: the omitted-params lookup returned 0 rows
    // for a real loaded entity-year while the passed-params lookup returned 1.
    // See tests/syncCityBudgetAxisKey.test.mjs.
    p_fund_scope: 'all_funds',
    p_basis: 'actual',
    p_fiscal_year_start_month: monthForSource(DATA_SOURCE_NAME),
  });

  if (error) { console.error(`  RPC error: ${error.message}`); return; }
  // ⚠⚠ The transport error is not the refusal — see lib/rpcResult.mjs.
  const outcome = classifySyncResult(data);
  if (!outcome.ok) throw new Error(`RPC refused: ${outcome.message}`);
  console.log(`  Synced (${data?.rows_inserted ?? '?'} rows reported)`);
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const { values } = parseArgs({
    options: {
      fy:        { type: 'string', short: 'y', multiple: true },
      'dry-run': { type: 'boolean' },
    },
    strict: false,
  });

  const fiscalYears = values.fy ? values.fy.map(Number) : [2022, 2021];
  const dryRun      = values['dry-run'] ?? false;

  console.log('\nLA County Revenue Loader (CA State Controller — County dataset)');
  console.log(`  Fiscal years: ${fiscalYears.join(', ')}`);
  console.log(`  Dry run     : ${dryRun}\n`);

  // ⛔ Before the fetch, and before the dry run can report "clean". The
  // registries are the SOURCE; treasury.registered_source_families is the COPY
  // the gate matches with `~`, and they drift silently. See
  // scripts/lib/registeredFamilies.mjs.
  if (!(await preflightFamilies(supabase, [DATA_SOURCE_NAME]))) process.exit(1);

  const { id: municipalityId } = await ensureMunicipality(supabase, {
    name: 'Los Angeles County', state: 'CA', entityType: 'county', population: 10014009,
  });
  console.log(`Municipality ID: ${municipalityId}\n`);

  for (const fy of fiscalYears) {
    console.log(`FY${fy}`);
    const rows = await fetchAllForYear(fy);
    if (rows.length === 0) { console.log('  No data\n'); continue; }
    await syncYear(municipalityId, fy, rows, dryRun);
    console.log('');
  }

  console.log('Done.\n');
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(err => { console.error('Fatal:', err); process.exit(1); });

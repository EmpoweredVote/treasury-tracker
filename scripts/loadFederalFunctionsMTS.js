#!/usr/bin/env node
/**
 * Federal Function-Lens Loader, MTS path — the year OMB has not published yet.
 *
 * ⛔⛔⛔ THIS IS NOT A REPLACEMENT FOR scripts/loadFederalFunctions.js. That one
 * reads OMB's Public Budget Database and produces Function → Subfunction →
 * Account, three levels deep, and it is what every federal year should
 * eventually be built from. This one exists for the months in between.
 *
 * The two publishers keep different calendars:
 *
 *   OMB  publishes the account-level file once a year, with the President's
 *        Budget. In December 2026 the edition on whitehouse.gov is the FY2027
 *        one (outlays_fy2027.xlsx, posted 2026/04) and its last ACTUAL year is
 *        FY2025. FY2026 arrives with the FY2028 Budget.
 *   MTS  publishes a closed fiscal year within weeks. FY2026 closed
 *        2026-09-30 and was readable in October.
 *
 * ⚠⚠ SO THE NEWEST FEDERAL YEAR IS SHALLOWER THAN THE ONES BEFORE IT, AND THAT
 * IS A FACT ABOUT THE PUBLISHERS RATHER THAN A DEFECT. Table 9 prints outlays
 * by budget function and stops — the SAME functions and the SAME net amounts
 * OMB uses, with nothing underneath them. The year is comparable at the top and
 * does not open. `data/federal-comparability.json` tells the reader that in
 * those words, and tests/federalMtsTree.test.mjs fails if a tree ever comes out
 * of the builder with children, so a deeper MTS cannot ship unexplained.
 *
 * ⭐ WHEN OMB PUBLISHES, RE-RUN THE OMB LOADER FOR THE SAME YEAR. It claims the
 * same data_source by (municipality, dataset_type, dataset_id) — see
 * scripts/lib/federalDataSource.mjs — so the shallow tree is swept by its
 * pre-delete and replaced at full depth, in place, with no duplicate year left
 * behind. That handover is the whole reason the claim ignores api_type.
 *
 * Usage:
 *   node scripts/loadFederalFunctionsMTS.js --fy 2026 --dry-run
 *   node scripts/loadFederalFunctionsMTS.js --fy 2026
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fyEndDate, buildOutlayFunctionTree } from './lib/federalMtsTree.mjs';
import { fetchFiscalDataAll } from './lib/fiscalDataPagedRead.mjs';
import { claimDataSource } from './lib/federalDataSource.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnv() {
  for (const f of ['.env.local', '.env']) {
    try {
      const lines = readFileSync(resolve(__dirname, '..', f), 'utf8').split('\n');
      for (const line of lines) {
        const [k, ...v] = line.split('=');
        const rawVal = v.join('=').trim();
        const val = rawVal.replace(/\s+#.*$/, '');
        if (k && val && !process.env[k.trim()]) process.env[k.trim()] = val;
      }
    } catch { /* ignore */ }
  }
}
loadEnv();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

const API = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service';
const HUMAN_SRC_MTS = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/summary-of-receipts-and-outlays-of-the-u-s-government';
const RECON_TOLERANCE = 0.005;

const { values: opts } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    fy: { type: 'string' },
  },
});
const dryRun = opts['dry-run'];
if (!opts.fy) { console.error('Specify --fy <YEAR>'); process.exit(1); }
const FY = Number.parseInt(opts.fy, 10);
const FY_DATE = fyEndDate(FY); // throws on a malformed year rather than fetching an empty 200

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// ⭐ `fetchJson` is gone on purpose. Every Fiscal Data read in this file now
// goes through `fetchFiscalDataAll`, which owns the paging and refuses a read
// that does not match the publisher's own `total-count`. A bare JSON fetch
// sitting beside it is the call site a later edit reaches for by accident.

/** The printed net-outlay Total from the same statement — the arithmetic check. */
function printedNetOutlays(rows) {
  const sorted = [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
  const from = sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === 'Net Outlays');
  if (from === -1) throw new Error(`No T9 'Net Outlays' section for FY${FY}`);
  const row = sorted.slice(from).find(r => r.classification_desc === 'Total');
  if (!row) throw new Error(`No T9 printed net-outlay Total for FY${FY}`);
  return Number(row.current_fytd_rcpt_outly_amt);
}

/**
 * Table 5's own 'Total Outlays' — the SAME money grouped by agency instead of
 * by function. Two different classifications landing on the same figure is the
 * strongest check available for a year OMB has not published.
 */
async function agencyTotalOutlays() {
  const url = `${API}/v1/accounting/mts/mts_table_5?filter=record_date:eq:${FY_DATE}`;
  const data = await fetchFiscalDataAll(url, { label: `MTS Table 5 FY${FY}` });
  const row = data.find(r => r.classification_desc.trim() === 'Total Outlays');
  if (!row) return null;
  return Number(row.current_fytd_net_outly_amt);
}

async function getUSMunicipality(supabase) {
  const { data, error } = await supabase.schema('treasury').from('municipalities')
    .select('id').eq('name', 'United States').eq('entity_type', 'federal').single();
  if (error || !data) throw new Error('US federal entity not found — run seedUSFederal.js first');
  return data.id;
}

async function main() {
  console.log(`\n=== Function lens from the MTS: FY${FY} (record_date ${FY_DATE}) ===`);

  // ⭐ The hand-written short-read check that used to live here was RIGHT, and
  // it was the only one of the eight federal reads that had one. It is now the
  // module's job, so every read gets it — plus the distinct-id check it lacked,
  // which is the half that catches overlap rather than truncation.
  const url = `${API}/v1/accounting/mts/mts_table_9?filter=record_date:eq:${FY_DATE}`;
  console.log(`Fetching T9: ${url}`);
  const rows = await fetchFiscalDataAll(url, { label: `MTS Table 9 FY${FY}` });
  if (!rows.length) throw new Error(`No T9 rows for ${FY_DATE} — the statement may not be filed yet`);

  const { tree, total, dropped } = buildOutlayFunctionTree(rows);
  const droppedTotal = dropped.reduce((s, x) => s + x.value, 0);
  const printed = printedNetOutlays(rows);

  console.log(`  Tree: ${tree.length} functions, ONE level (the MTS prints no subfunction)`);
  for (const n of tree.slice(0, 8)) console.log(`    ${n.n}: $${(n.a / 1e9).toFixed(1)}B`);
  for (const x of dropped) console.log(`    ⚠ NOT A BAR (net ≤ 0): ${x.name} $${(x.value / 1e9).toFixed(1)}B — kept as disclosure`);

  // Bars alone cannot tie: net outlays include the negative functions.
  const recon = Math.abs(total + droppedTotal - printed) / printed;
  console.log(`  Displayed $${(total / 1e9).toFixed(1)}B + not-a-bar $${(droppedTotal / 1e9).toFixed(1)}B vs printed Total $${(printed / 1e9).toFixed(1)}B: ${(recon * 100).toFixed(4)}%`);
  if (recon > RECON_TOLERANCE) throw new Error(`Reconciliation ${(recon * 100).toFixed(3)}% outside ${RECON_TOLERANCE * 100}% — halting`);

  const byAgency = await agencyTotalOutlays();
  if (byAgency == null) {
    console.log('  ⚠ No T5 \'Total Outlays\' row — the cross-classification check could not run.');
  } else {
    const xdelta = Math.abs(printed - byAgency) / byAgency;
    console.log(`  Cross-check: same money by AGENCY (T5) $${(byAgency / 1e9).toFixed(1)}B: ${(xdelta * 100).toFixed(4)}%`);
    if (xdelta > RECON_TOLERANCE) throw new Error(`Function/agency cross-check ${(xdelta * 100).toFixed(3)}% outside tolerance — halting`);
  }

  if (dryRun) { console.log('[dry-run] No DB writes.'); return; }
  if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  const muniId = await getUSMunicipality(supabase);

  const ds = await claimDataSource(supabase, {
    name: `US Federal Outlays by Function FY${FY} (MTS Table 9)`,
    api_type: 'fiscal-data-api',
    dataset_type: 'operating',
    dataset_id: `fy${FY}`,
    base_url: url,
    fiscal_years: [FY],
    fiscal_year_start_month: 10,
    municipality_id: muniId,
    column_mapping: { hierarchy_columns: ['function'] },
  });
  console.log(`  data_source: ${ds.id}`);

  const { error: delErr } = await supabase.schema('treasury').from('budgets')
    .delete().eq('data_source_id', ds.id).eq('fiscal_year', FY);
  if (delErr) throw new Error(`pre-delete: ${delErr.message}`);

  const { data: rpc, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', {
    p_data_source_id: ds.id,
    p_fiscal_year: FY,
    p_dataset_type: 'operating',
    p_total: total,
    p_tree: tree,
    p_row_count: tree.length,
    p_triggered_by: 'bulk_load',
  });
  if (rpcErr) throw new Error(`RPC: ${rpcErr.message}`);
  if (rpc?.error) throw new Error(`RPC returned: ${rpc.error}`);
  console.log(`  Inserted: ${rpc?.rows_inserted ?? '?'} line items (budget ${rpc?.budget_id})`);

  // Disclosure: the functions that are not bars, and the depth the year lacks.
  const today = new Date().toISOString().slice(0, 10);
  const metric = async (key, value, label) => {
    const { error } = await supabase.schema('treasury').from('federal_context_metrics')
      .upsert({
        metric_key: key, value, as_of_date: FY_DATE, label,
        source_name: 'treasury-fiscal-data', source_url: HUMAN_SRC_MTS,
        source_date: today, updated_at: new Date().toISOString(),
      }, { onConflict: 'metric_key' });
    if (error) throw new Error(`metric ${key}: ${error.message}`);
  };
  for (const x of dropped) {
    await metric(`excluded_function_${slug(x.name)}_fy${FY}`, x.value,
      `Excluded from the FY${FY} function visual (net ≤ 0): ${x.name}`);
  }
  await metric(`function_depth_levels_fy${FY}`, 1,
    `FY${FY} function lens is ONE level deep: it is read from MTS Table 9, which publishes outlays by budget function and no further. OMB's account-level file, which gives function → subfunction → account, does not carry FY${FY} until the FY${FY + 2} Budget.`);
  console.log(`  Disclosure metrics: ${dropped.length + 1}`);
  console.log('Done.');
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((e) => { console.error(e.message); process.exit(1); });

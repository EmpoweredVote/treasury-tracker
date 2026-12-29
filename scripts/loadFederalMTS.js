#!/usr/bin/env node
/**
 * Federal MTS Loader (Phase 44, Plan 03)
 *
 * Loads from the Treasury Fiscal Data API (free, no key):
 *   A. --dataset revenue : receipts-by-source tree for --fy (MTS Table 9 at
 *      record_date <fy>-09-30 — September FYTD = full-year actuals).
 *      2-level: 'Social Insurance and Retirement Receipts' carries L3 children.
 *      ⚠️ FIRST treasury.budgets WRITE for the US entity = public visibility.
 *         Gated by the 44-03 human checkpoint. Use --dry-run until GO recorded.
 *
 *      ⛔⛔ THE ANCHOR IS NOT THE SAME STRENGTH FOR EVERY YEAR, AND THE RUN SAYS
 *      SO OUT LOUD. A year OMB has published is checked against OMB's own
 *      receipts figure in treasury.federal_annual_summary — a different
 *      publisher, reading different records. A year OMB has NOT published yet
 *      (FY2026 until the FY2028 Budget lands) has no such check available, so
 *      it is checked against the total the statement itself prints. That
 *      catches a parse or shape error, which is the real risk here, but it
 *      CANNOT catch Treasury being wrong, and calling it an anchor without
 *      saying which kind would overstate what was verified.
 *   B. --dataset metrics : federal_context_metrics upserts (NO app visibility):
 *      - fytd_receipts / fytd_outlays   (whatever the LATEST MTS T9 month is —
 *        the fiscal year in progress, which is not the newest CLOSED year)
 *      - total_public_debt              (Debt to the Penny, latest)
 *      - fytd_interest_expense          (gross; sum of all security-type rows,
 *                                        latest month — NOT the same concept as
 *                                        the MTS 'Net Interest' function)
 *   C. --dataset all : both.
 *
 * Validation: revenue tree total within 0.5% of the anchor described above.
 * FY2025 against OMB ($5,236,421M vs MTS $5,234.6B — a 0.03% cross-source
 * delta, verified); FY2026 against the statement's own printed Total.
 * Negative/zero lines: excluded from tree, logged, stored as context metrics.
 *
 * Usage:
 *   node scripts/loadFederalMTS.js --dataset revenue --dry-run          # FY2025
 *   node scripts/loadFederalMTS.js --dataset revenue --fy 2026 --dry-run
 *   node scripts/loadFederalMTS.js --dataset metrics                    # no --fy
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fyEndDate, buildReceiptsTree } from './lib/federalMtsTree.mjs';
import { fetchFiscalDataAll, fetchFiscalDataLatest } from './lib/fiscalDataPagedRead.mjs';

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
const SOURCE_NAME = 'treasury-fiscal-data'; // source_registry key

// Human-readable dataset pages for the SourceChip link. The API endpoints below
// are used to FETCH the figures; citizens clicking a source should land on the
// dataset page, not raw JSON (Phase 50 UAT fix). The data is identical.
const HUMAN_SRC_MTS = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/summary-of-receipts-and-outlays-of-the-u-s-government';
const HUMAN_SRC_DEBT = 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny';
const HUMAN_SRC_INTEREST = 'https://fiscaldata.treasury.gov/datasets/interest-expense-debt-outstanding/interest-expense-on-the-public-debt-outstanding';

const { values: opts } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    dataset: { type: 'string', default: 'all' }, // revenue | metrics | all
    fy: { type: 'string', default: '2025' },
  },
});
const dryRun = opts['dry-run'];
// fyEndDate throws on anything that is not a four-digit year, which is what
// stops a typo becoming an empty 200 that reads as "the publisher has no data".
const FY = Number.parseInt(opts.fy, 10);
const FY_DATE = fyEndDate(FY);
const dataset = opts.dataset;

// ⚠ NO `page[size]` HERE ANY MORE. It used to read 200 against a table of 33
// rows -- a margin nothing compared to the publisher's own `total-count`. The
// size is now `fetchFiscalDataAll`'s business; see scripts/lib/fiscalDataPagedRead.mjs.
const t9Url = (filter) =>
  `${API}/v1/accounting/mts/mts_table_9?filter=${filter}`;

// ⭐ `fetchJson` is gone on purpose. Every Fiscal Data read in this file now
// goes through fiscalDataPagedRead.mjs, which owns the paging AND the sort on
// the single-row probes. A bare JSON fetch sitting beside them is the call site
// a later edit reaches for by accident -- and a mutation test proved exactly
// that: swapping ONE guarded read back to a bare fetch went unnoticed while the
// file still called the helper elsewhere.

const amt = (r, f = 'current_fytd_rcpt_outly_amt') =>
  r[f] === 'null' || r[f] == null ? null : Number(r[f]);

// ⚠ buildReceiptsTree now lives in scripts/lib/federalMtsTree.mjs, beside the
// outlay-function builder and under test against both September statements.

/**
 * The strongest receipts anchor available FOR THIS YEAR, and an honest name for
 * which one it is.
 *
 * ⛔⛔ A CROSS-PUBLISHER CHECK AND A SELF-CONSISTENCY CHECK ARE NOT THE SAME
 * THING, so this never returns one pretending to be the other. OMB's figure
 * comes from a different office reading different records: if Treasury had
 * mis-stated the year, OMB would disagree. The statement's own printed Total
 * cannot disagree with itself — it only proves the parts were read and summed
 * correctly, which is the error this loader can actually make.
 */
async function receiptsAnchor(supabase, rows, fy) {
  if (supabase) {
    const { data } = await supabase.schema('treasury').from('federal_annual_summary')
      .select('receipts, source_name').eq('fiscal_year', fy).maybeSingle();
    // ⛔⛔ THE SUMMARY ROW IS ONLY A CROSS-SOURCE ANCHOR IF OMB WROTE IT.
    // Caught 2026-12-16, in this function, on its first real run: the FY2026
    // summary row had just been loaded FROM THIS SAME MTS TABLE, so the check
    // compared the statement against itself and printed "cross-source: OMB
    // Hist 1.1" over a tie that was guaranteed by construction. A circular
    // check that announces itself as independent is worse than no check —
    // it is the 0.0000% that makes nobody look.
    if (data?.receipts != null && data.source_name === 'omb-historical-tables') {
      return { value: Number(data.receipts), kind: 'cross-source', label: `OMB Hist 1.1 FY${fy} receipts` };
    }
  }
  const sorted = [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
  const start = sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === 'Receipts');
  const end = sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === 'Net Outlays');
  const printed = sorted.slice(start, end).find(r => r.classification_desc === 'Total');
  if (!printed) throw new Error(`No printed receipts Total in T9 for FY${fy}`);
  return {
    value: Number(printed.current_fytd_rcpt_outly_amt),
    kind: 'self-consistency',
    label: `the statement's own printed Total (OMB has not published FY${fy} yet)`,
  };
}

// ── data_sources upsert (loadMACountyBudget.js pattern) ──────────────────────
async function upsertDataSource(supabase, muniId, dsType, dsId, name, baseUrl, hierarchyCols, fiscalYears) {
  const src = {
    name,
    api_type: 'fiscal-data-api',
    dataset_type: dsType,
    dataset_id: dsId,
    base_url: baseUrl,
    fiscal_years: fiscalYears,
    fiscal_year_start_month: 10, // federal FY starts October (43-03 contract)
    municipality_id: muniId,
    column_mapping: { hierarchy_columns: hierarchyCols },
  };
  const { data: existing } = await supabase.schema('treasury').from('data_sources')
    .select('id')
    .eq('municipality_id', muniId).eq('api_type', 'fiscal-data-api')
    .eq('dataset_id', dsId).eq('dataset_type', dsType)
    .maybeSingle();
  if (existing?.id) {
    const { data, error } = await supabase.schema('treasury').from('data_sources')
      .update(src).eq('id', existing.id).select().single();
    if (error) throw new Error(`data_source update: ${error.message}`);
    return data;
  }
  const { data, error } = await supabase.schema('treasury').from('data_sources')
    .insert(src).select().single();
  if (error) throw new Error(`data_source insert: ${error.message}`);
  return data;
}

async function getUSMunicipality(supabase) {
  const { data, error } = await supabase.schema('treasury').from('municipalities')
    .select('id').eq('name', 'United States').eq('entity_type', 'federal').single();
  if (error || !data) throw new Error('US federal entity not found — run seedUSFederal.js first');
  return data.id;
}

async function upsertMetric(supabase, key, value, asOf, label, sourceUrl) {
  const row = {
    metric_key: key, value, as_of_date: asOf, label,
    source_name: SOURCE_NAME, source_url: sourceUrl,
    source_date: new Date().toISOString().slice(0, 10),
    updated_at: new Date().toISOString(),
  };
  if (dryRun) { console.log(`  [dry-run] metric ${key} = ${value.toLocaleString()} (as of ${asOf})`); return; }
  const { error } = await supabase.schema('treasury').from('federal_context_metrics')
    .upsert(row, { onConflict: 'metric_key' });
  if (error) throw new Error(`metric ${key}: ${error.message}`);
  console.log(`  metric ${key} = ${value.toLocaleString()} (as of ${asOf})`);
}

// ── Revenue dataset ───────────────────────────────────────────────────────────
async function loadRevenue(supabase, muniId) {
  const url = t9Url(`record_date:eq:${FY_DATE}`);
  console.log(`Fetching FY${FY} T9: ${url}`);
  const t9Rows = await fetchFiscalDataAll(url, { label: `MTS Table 9 FY${FY}` });
  if (!t9Rows.length) throw new Error(`No T9 rows for ${FY_DATE} — check available record_dates`);

  const { tree, total, mtsTotal, excluded } = buildReceiptsTree(t9Rows);

  console.log(`  Receipts tree: ${tree.length} roots, total $${(total / 1e9).toFixed(1)}B (MTS section total incl. negatives: $${(mtsTotal / 1e9).toFixed(1)}B)`);
  for (const n of tree) {
    console.log(`    ${n.c ? '▸' : '·'} ${n.n}: $${(n.a / 1e9).toFixed(1)}B${n.c ? ` (${n.c.length} children)` : ''}`);
  }
  for (const e of excluded) console.log(`    ⚠ EXCLUDED (≤0): ${e.name} $${(e.value / 1e9).toFixed(1)}B`);

  const anchor = await receiptsAnchor(supabase, t9Rows, FY);
  const delta = Math.abs(total - anchor.value) / anchor.value;
  console.log(`  Anchor (${anchor.kind}): ${anchor.label} = $${(anchor.value / 1e9).toFixed(1)}B`);
  console.log(`  Delta vs anchor: ${(delta * 100).toFixed(4)}%`);
  if (anchor.kind === 'self-consistency') {
    console.log('  ⚠ NO CROSS-PUBLISHER CHECK IS POSSIBLE FOR THIS YEAR. This proves the');
    console.log('    parts were read and summed correctly, not that Treasury is right.');
  }
  if (delta > 0.005) throw new Error(`Receipts total outside 0.5% of the ${anchor.kind} anchor — halting`);

  if (dryRun) { console.log('[dry-run] No DB writes.'); return; }

  const ds = await upsertDataSource(
    supabase, muniId, 'revenue', `fy${FY}`,
    `US Federal Receipts by Source FY${FY} (MTS Table 9)`,
    url, ['source', 'subcategory'], [FY],
  );
  console.log(`  data_source: ${ds.id}`);

  const { error: delErr } = await supabase.schema('treasury').from('budgets')
    .delete().eq('data_source_id', ds.id).eq('fiscal_year', FY);
  if (delErr) throw new Error(`pre-delete: ${delErr.message}`);

  const rowCount = tree.reduce((s, n) => s + 1 + (n.c?.length ?? 0), 0);
  const { data: rpc, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', {
    p_data_source_id: ds.id,
    p_fiscal_year: FY,
    p_dataset_type: 'revenue',
    p_total: total,
    p_tree: tree,
    p_row_count: rowCount,
    p_triggered_by: 'bulk_load',
  });
  if (rpcErr) throw new Error(`RPC: ${rpcErr.message}`);
  if (rpc?.error) throw new Error(`RPC returned: ${rpc.error}`);
  console.log(`  Inserted: ${rpc?.rows_inserted ?? '?'} line items (budget ${rpc?.budget_id})`);

  // Excluded negatives → disclosure metrics
  for (const e of excluded) {
    const slug = e.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    await upsertMetric(supabase, `excluded_receipt_${slug}_fy${FY}`, e.value, FY_DATE,
      `Excluded from FY${FY} receipts visual (negative line): ${e.name}`, url);
  }
}

// ── Context metrics ───────────────────────────────────────────────────────────
async function loadMetrics(supabase) {
  // Latest T9 month: FYTD receipts + outlays
  const latestRow = await fetchFiscalDataLatest(
    `${API}/v1/accounting/mts/mts_table_9`, { label: 'latest MTS Table 9 month' },
  );
  const latestDate = latestRow.record_date;
  const monthUrl = t9Url(`record_date:eq:${latestDate}`);
  const monthRows = await fetchFiscalDataAll(monthUrl, { label: `MTS Table 9 ${latestDate}` });
  const sorted = monthRows.sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
  const recIdx = sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === 'Receipts');
  const outIdx = sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === 'Net Outlays');
  const recTotal = sorted.slice(recIdx, outIdx).find(r => r.classification_desc === 'Total');
  const outTotal = sorted.slice(outIdx).find(r => r.classification_desc === 'Total');
  // Federal FY = calendar year + 1 when the month is October or later
  const fy = Number(latestDate.slice(0, 4)) + (Number(latestDate.slice(5, 7)) >= 10 ? 1 : 0);
  await upsertMetric(supabase, 'fytd_receipts', amt(recTotal), latestDate,
    `FY${fy} receipts, fiscal year to date through ${latestDate}`, HUMAN_SRC_MTS);
  await upsertMetric(supabase, 'fytd_outlays', amt(outTotal), latestDate,
    `FY${fy} net outlays, fiscal year to date through ${latestDate}`, HUMAN_SRC_MTS);

  // Debt to the Penny
  const dtp = await fetchFiscalDataLatest(
    `${API}/v2/accounting/od/debt_to_penny`, { label: 'debt to the penny' },
  );
  await upsertMetric(supabase, 'total_public_debt', Number(dtp.tot_pub_debt_out_amt),
    dtp.record_date, `Total public debt outstanding as of ${dtp.record_date}`, HUMAN_SRC_DEBT);

  // Gross interest expense FYTD: sum all security-type rows at the latest date.
  // NOTE: 'gross interest expense' ≠ the MTS 'Net Interest' budget function.
  const ieLatest = await fetchFiscalDataLatest(
    `${API}/v2/accounting/od/interest_expense`, { label: 'latest interest expense date' },
  );
  const ieDate = ieLatest.record_date;
  // ⛔⛔ THIS READ IS SUMMED, WHICH MAKES A CAPPED PAGE THE WORST CASE: a short
  // read does not fail, it just makes the published figure smaller, and nothing
  // downstream can tell. 38 rows against the old `page[size]=900` today.
  // ⚠ `interest_expense` carries no `classification_id`; `src_line_nbr` is the
  // key here, measured unique 38/38 on 2026-12-29.
  const ieUrl = `${API}/v2/accounting/od/interest_expense?filter=record_date:eq:${ieDate}`;
  const ieRows = await fetchFiscalDataAll(ieUrl, { label: `interest expense ${ieDate}`, key: 'src_line_nbr' });
  const ieSum = ieRows.reduce((s, r) => s + (amt(r, 'fytd_expense_amt') ?? 0), 0);
  await upsertMetric(supabase, 'fytd_interest_expense', ieSum, ieDate,
    `Gross federal interest expense, fiscal year to date through ${ieDate} (sum of all security types; not the same measure as the Net Interest budget function)`, HUMAN_SRC_INTEREST);
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  if (!dryRun && !SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }
  const supabase = dryRun && !SUPABASE_KEY ? null : createClient(SUPABASE_URL, SUPABASE_KEY);

  if (dataset === 'revenue' || dataset === 'all') {
    const muniId = dryRun ? null : await getUSMunicipality(supabase);
    await loadRevenue(supabase, muniId);
  }
  if (dataset === 'metrics' || dataset === 'all') {
    await loadMetrics(supabase);
  }
  console.log('Done.');
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((e) => { console.error(e.message); process.exit(1); });

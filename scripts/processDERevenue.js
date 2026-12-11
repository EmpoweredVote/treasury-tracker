#!/usr/bin/env node
/**
 * Delaware General Fund Revenue Loader — FY2022-2026
 * Source: Delaware Office of Management and Budget (budget.delaware.gov)
 * DE fiscal year ends June 30. NO sales tax. Corporate Franchise Fees enormous
 * (~$1.4-1.8B/yr) because most US corporations incorporate in Delaware.
 * Confidence: estimated for all years.
 *
 * Usage:
 *   node scripts/processDERevenue.js [--dry-run] [--fy YYYY]
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs }    from 'node:util';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  for (const f of ['../.env.local', '../.env']) {
    try { const lines = readFileSync(resolve(__dirname, f), 'utf8').split('\n'); for (const line of lines) { const [k, ...v] = line.split('='); if (k && v.length && !process.env[k.trim()]) process.env[k.trim()] = v.join('=').trim(); } } catch {}
  }
}
loadEnv();
const STATE_NAME = 'Delaware'; const STATE_ABBR = 'DE'; const POPULATION = 1_031_890;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

const REVENUE = {
  2022: { total: 5_000_000_000, confidence: 'estimated', categories: [
    { name: 'Personal Income Tax', total: 1_600_000_000, lineItems: [{ name: 'Personal Income Tax (graduated to 6.6%)', amount: 1_600_000_000 }] },
    { name: 'Corporate Franchise Fees and Taxes', total: 1_400_000_000, lineItems: [{ name: 'Corporate Franchise Fee (US corporate incorporations)', amount: 1_400_000_000 }] },
    { name: 'Corporate Income Tax', total: 300_000_000, lineItems: [{ name: 'Corporate Income Tax (8.7%)', amount: 300_000_000 }] },
    { name: 'Lottery and Gaming Revenue', total: 250_000_000, lineItems: [{ name: 'Lottery and Gaming Revenue', amount: 250_000_000 }] },
    { name: 'Other Revenue', total: 1_450_000_000, lineItems: [
      { name: 'Realty Transfer Tax', amount: 200_000_000 },
      { name: 'Insurance Premium Tax', amount: 200_000_000 },
      { name: 'Tobacco and Alcohol Taxes', amount: 100_000_000 },
      { name: 'Other Taxes and Fees', amount: 950_000_000 },
    ]},
  ]},
  2023: { total: 5_600_000_000, confidence: 'estimated', categories: [
    { name: 'Personal Income Tax', total: 1_800_000_000, lineItems: [{ name: 'Personal Income Tax (graduated to 6.6%)', amount: 1_800_000_000 }] },
    { name: 'Corporate Franchise Fees and Taxes', total: 1_600_000_000, lineItems: [{ name: 'Corporate Franchise Fee (US corporate incorporations)', amount: 1_600_000_000 }] },
    { name: 'Corporate Income Tax', total: 380_000_000, lineItems: [{ name: 'Corporate Income Tax (8.7%)', amount: 380_000_000 }] },
    { name: 'Lottery and Gaming Revenue', total: 260_000_000, lineItems: [{ name: 'Lottery and Gaming Revenue', amount: 260_000_000 }] },
    { name: 'Other Revenue', total: 1_560_000_000, lineItems: [
      { name: 'Realty Transfer Tax', amount: 200_000_000 },
      { name: 'Insurance Premium Tax', amount: 210_000_000 },
      { name: 'Tobacco and Alcohol Taxes', amount: 100_000_000 },
      { name: 'Other Taxes and Fees', amount: 1_050_000_000 },
    ]},
  ]},
  2024: { total: 5_500_000_000, confidence: 'estimated', categories: [
    { name: 'Personal Income Tax', total: 1_900_000_000, lineItems: [{ name: 'Personal Income Tax (graduated to 6.6%)', amount: 1_900_000_000 }] },
    { name: 'Corporate Franchise Fees and Taxes', total: 1_550_000_000, lineItems: [{ name: 'Corporate Franchise Fee (US corporate incorporations)', amount: 1_550_000_000 }] },
    { name: 'Corporate Income Tax', total: 350_000_000, lineItems: [{ name: 'Corporate Income Tax (8.7%)', amount: 350_000_000 }] },
    { name: 'Lottery and Gaming Revenue', total: 260_000_000, lineItems: [{ name: 'Lottery and Gaming Revenue', amount: 260_000_000 }] },
    { name: 'Other Revenue', total: 1_440_000_000, lineItems: [
      { name: 'Realty Transfer Tax', amount: 150_000_000 },
      { name: 'Insurance Premium Tax', amount: 210_000_000 },
      { name: 'Tobacco and Alcohol Taxes', amount: 100_000_000 },
      { name: 'Other Taxes and Fees', amount: 980_000_000 },
    ]},
  ]},
  2025: { total: 5_600_000_000, confidence: 'estimated', categories: [
    { name: 'Personal Income Tax', total: 1_950_000_000, lineItems: [{ name: 'Personal Income Tax (graduated to 6.6%)', amount: 1_950_000_000 }] },
    { name: 'Corporate Franchise Fees and Taxes', total: 1_600_000_000, lineItems: [{ name: 'Corporate Franchise Fee (US corporate incorporations)', amount: 1_600_000_000 }] },
    { name: 'Corporate Income Tax', total: 360_000_000, lineItems: [{ name: 'Corporate Income Tax (8.7%)', amount: 360_000_000 }] },
    { name: 'Lottery and Gaming Revenue', total: 260_000_000, lineItems: [{ name: 'Lottery and Gaming Revenue', amount: 260_000_000 }] },
    { name: 'Other Revenue', total: 1_430_000_000, lineItems: [
      { name: 'Realty Transfer Tax', amount: 150_000_000 },
      { name: 'Insurance Premium Tax', amount: 220_000_000 },
      { name: 'Tobacco and Alcohol Taxes', amount: 100_000_000 },
      { name: 'Other Taxes and Fees', amount: 960_000_000 },
    ]},
  ]},
  2026: { total: 5_800_000_000, confidence: 'estimated', categories: [
    { name: 'Personal Income Tax', total: 2_000_000_000, lineItems: [{ name: 'Personal Income Tax (graduated to 6.6%)', amount: 2_000_000_000 }] },
    { name: 'Corporate Franchise Fees and Taxes', total: 1_700_000_000, lineItems: [{ name: 'Corporate Franchise Fee (US corporate incorporations)', amount: 1_700_000_000 }] },
    { name: 'Corporate Income Tax', total: 360_000_000, lineItems: [{ name: 'Corporate Income Tax (8.7%)', amount: 360_000_000 }] },
    { name: 'Lottery and Gaming Revenue', total: 250_000_000, lineItems: [{ name: 'Lottery and Gaming Revenue', amount: 250_000_000 }] },
    { name: 'Other Revenue', total: 1_490_000_000, lineItems: [
      { name: 'Realty Transfer Tax', amount: 150_000_000 },
      { name: 'Insurance Premium Tax', amount: 230_000_000 },
      { name: 'Tobacco and Alcohol Taxes', amount: 100_000_000 },
      { name: 'Other Taxes and Fees', amount: 1_010_000_000 },
    ]},
  ]},
};

function validate(fy) {
  const { total, categories } = REVENUE[fy]; let ok = true; let catSum = 0;
  for (const cat of categories) {
    const itemSum = cat.lineItems.reduce((s, li) => s + li.amount, 0);
    if (Math.abs(itemSum - cat.total) > 1_000_000) { console.error(`FY${fy} "${cat.name}": items ${itemSum} ≠ ${cat.total}`); ok = false; }
    catSum += cat.total;
  }
  if (Math.abs(catSum - total) > 10_000_000) { console.error(`FY${fy} sum ${catSum} ≠ total ${total}`); ok = false; }
  return ok;
}
function buildTree(fy) {
  const { total, categories } = REVENUE[fy];
  const children = categories.filter(c => c.total > 0).map(cat => ({ n: cat.name, a: cat.total, i: cat.lineItems.filter(li => li.amount > 0).map(li => ({ d: li.name, a: li.amount, aa: null, f: 'General Fund', e: null })) }));
  children.sort((a, b) => b.a - a.a);
  return { jsonTree: [{ n: 'Delaware General Fund Revenue', a: total, c: children }], total, rowCount: categories.length };
}

async function main() {
  const { values: opts } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, fy: { type: 'string' } }, strict: false });
  const dryRun = opts['dry-run']; const targetFY = opts.fy ? parseInt(opts.fy, 10) : null;
  const years = targetFY ? [targetFY] : [2022, 2023, 2024, 2025, 2026];
  console.log(`${STATE_NAME} Revenue Loader${dryRun ? ' (dry-run)' : ''}\nFiscal years: ${years.join(', ')}\n`);
  if (!SUPABASE_KEY && !dryRun) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(2); }
  const supabase = dryRun ? null : createClient(SUPABASE_URL, SUPABASE_KEY);
  let muniId;
  if (!dryRun) {
    const { data: muni, error } = await supabase.schema('treasury').from('municipalities').select('id,name').eq('name', STATE_NAME).eq('state', STATE_ABBR).single();
    if (error || !muni) { console.error(`${STATE_NAME} not found`); process.exit(2); }
    muniId = muni.id; console.log(`Municipality: ${muni.name} (${muniId})\n`);
  }
  let ds;
  if (!dryRun) {
    const srcPayload = { name: `${STATE_NAME} General Fund Revenue`, api_type: 'html', dataset_type: 'revenue', dataset_id: 'de-gf-revenue', base_url: 'https://budget.delaware.gov/', fiscal_years: [2022,2023,2024,2025,2026], municipality_id: muniId };
    const { data: existing } = await supabase.schema('treasury').from('data_sources').select('id').eq('name', srcPayload.name).maybeSingle();
    if (existing?.id) { const { data } = await supabase.schema('treasury').from('data_sources').update(srcPayload).eq('id', existing.id).select().single(); ds = data; console.log(`data_source updated: ${ds.id}`); }
    else { const { data, error } = await supabase.schema('treasury').from('data_sources').insert(srcPayload).select().single(); if (error) { console.error('insert failed:', error.message); process.exit(2); } ds = data; console.log(`data_source created: ${ds.id}`); }
    console.log('');
  }
  for (const fy of years) {
    if (!REVENUE[fy]) { console.warn(`No data for FY${fy}`); continue; }
    console.log(`── FY${fy} ─────────────────────────────────────────────`);
    if (!validate(fy)) { process.exit(2); }
    console.log(`FY${fy} validation: PASS  (${REVENUE[fy].confidence})`);
    const { jsonTree, total, rowCount } = buildTree(fy);
    const cats = jsonTree[0].c;
    console.log(`\n${'Category'.padEnd(32)} ${'Amount ($)'.padStart(18)}`); console.log('─'.repeat(52));
    for (const cat of cats) console.log(`  ${cat.n.padEnd(30)}${Math.round(cat.a).toLocaleString().padStart(18)}`);
    console.log('─'.repeat(52)); console.log(`${'TOTAL REVENUE'.padEnd(32)}${Math.round(total).toLocaleString().padStart(18)}`);
    console.log(`Per-capita: $${Math.round(total/POPULATION).toLocaleString()}/person\n`);
    if (dryRun) { console.log(`(dry-run)\n`); continue; }
    const { data: r, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: ds.id, p_fiscal_year: fy, p_dataset_type: 'revenue', p_total: total, p_tree: jsonTree, p_row_count: rowCount, p_triggered_by: 'bulk_load' });
    if (rpcErr) { console.error(`RPC error: ${rpcErr.message}`); process.exit(2); }
    if (r?.error) { console.error(`RPC error: ${r.error}`); process.exit(2); }
    console.log(`Loaded ${r?.rows_inserted ?? rowCount} rows for FY${fy}\n`);
    await supabase.schema('treasury').from('data_sources').update({ last_synced_at: new Date().toISOString() }).eq('id', ds.id);
  }
  console.log('Done.');
}
// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(e => { console.error('Fatal:', e.message); process.exit(2); });

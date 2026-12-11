#!/usr/bin/env node
/**
 * Maine General Fund Operating Budget Loader — FY2022-2026
 * Source: Maine Bureau of the Budget (maine.gov/budget)
 * ME fiscal year ends June 30. Very high Medicaid (MaineCare) enrollment.
 * K-12 school subsidy (EPS formula) is large GF expenditure.
 * Confidence: estimated for all years.
 *
 * Usage:
 *   node scripts/processME.js [--dry-run] [--fy YYYY]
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
const STATE_NAME = 'Maine'; const STATE_ABBR = 'ME'; const POPULATION = 1_385_340;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

const EXPENDITURES = {
  2022: { total: 4_000_000_000, confidence: 'estimated', categories: [
    { name: 'Health and Human Services', total: 1_700_000_000, lineItems: [
      { name: 'MaineCare (Medicaid state match, DHHS)', amount: 1_300_000_000 },
      { name: 'Other DHHS Programs', amount: 400_000_000 },
    ]},
    { name: 'Education', total: 1_250_000_000, lineItems: [
      { name: 'K-12 Education Subsidy (EPS formula)', amount: 950_000_000 },
      { name: 'University of Maine System and Other Higher Ed', amount: 300_000_000 },
    ]},
    { name: 'General Government', total: 450_000_000, lineItems: [
      { name: 'State Agency Operations', amount: 350_000_000 },
      { name: 'Courts and Legislature', amount: 100_000_000 },
    ]},
    { name: 'Justice and Public Safety', total: 350_000_000, lineItems: [
      { name: 'Dept of Corrections', amount: 250_000_000 },
      { name: 'State Police and Other Public Safety', amount: 100_000_000 },
    ]},
    { name: 'Transportation and Other', total: 250_000_000, lineItems: [
      { name: 'MaineDOT (GF portion)', amount: 150_000_000 },
      { name: 'Other Programs', amount: 100_000_000 },
    ]},
  ]},
  2023: { total: 4_500_000_000, confidence: 'estimated', categories: [
    { name: 'Health and Human Services', total: 1_900_000_000, lineItems: [
      { name: 'MaineCare (Medicaid state match, DHHS)', amount: 1_450_000_000 },
      { name: 'Other DHHS Programs', amount: 450_000_000 },
    ]},
    { name: 'Education', total: 1_400_000_000, lineItems: [
      { name: 'K-12 Education Subsidy (EPS formula)', amount: 1_050_000_000 },
      { name: 'University of Maine System and Other Higher Ed', amount: 350_000_000 },
    ]},
    { name: 'General Government', total: 500_000_000, lineItems: [
      { name: 'State Agency Operations', amount: 380_000_000 },
      { name: 'Courts and Legislature', amount: 120_000_000 },
    ]},
    { name: 'Justice and Public Safety', total: 400_000_000, lineItems: [
      { name: 'Dept of Corrections', amount: 290_000_000 },
      { name: 'State Police and Other Public Safety', amount: 110_000_000 },
    ]},
    { name: 'Transportation and Other', total: 300_000_000, lineItems: [
      { name: 'MaineDOT (GF portion)', amount: 200_000_000 },
      { name: 'Other Programs', amount: 100_000_000 },
    ]},
  ]},
  2024: { total: 4_800_000_000, confidence: 'estimated', categories: [
    { name: 'Health and Human Services', total: 2_000_000_000, lineItems: [
      { name: 'MaineCare (Medicaid state match, DHHS)', amount: 1_550_000_000 },
      { name: 'Other DHHS Programs', amount: 450_000_000 },
    ]},
    { name: 'Education', total: 1_500_000_000, lineItems: [
      { name: 'K-12 Education Subsidy (EPS formula)', amount: 1_100_000_000 },
      { name: 'University of Maine System and Other Higher Ed', amount: 400_000_000 },
    ]},
    { name: 'General Government', total: 550_000_000, lineItems: [
      { name: 'State Agency Operations', amount: 430_000_000 },
      { name: 'Courts and Legislature', amount: 120_000_000 },
    ]},
    { name: 'Justice and Public Safety', total: 450_000_000, lineItems: [
      { name: 'Dept of Corrections', amount: 330_000_000 },
      { name: 'State Police and Other Public Safety', amount: 120_000_000 },
    ]},
    { name: 'Transportation and Other', total: 300_000_000, lineItems: [
      { name: 'MaineDOT (GF portion)', amount: 200_000_000 },
      { name: 'Other Programs', amount: 100_000_000 },
    ]},
  ]},
  2025: { total: 5_000_000_000, confidence: 'estimated', categories: [
    { name: 'Health and Human Services', total: 2_100_000_000, lineItems: [
      { name: 'MaineCare (Medicaid state match, DHHS)', amount: 1_600_000_000 },
      { name: 'Other DHHS Programs', amount: 500_000_000 },
    ]},
    { name: 'Education', total: 1_600_000_000, lineItems: [
      { name: 'K-12 Education Subsidy (EPS formula)', amount: 1_200_000_000 },
      { name: 'University of Maine System and Other Higher Ed', amount: 400_000_000 },
    ]},
    { name: 'General Government', total: 550_000_000, lineItems: [
      { name: 'State Agency Operations', amount: 430_000_000 },
      { name: 'Courts and Legislature', amount: 120_000_000 },
    ]},
    { name: 'Justice and Public Safety', total: 450_000_000, lineItems: [
      { name: 'Dept of Corrections', amount: 330_000_000 },
      { name: 'State Police and Other Public Safety', amount: 120_000_000 },
    ]},
    { name: 'Transportation and Other', total: 300_000_000, lineItems: [
      { name: 'MaineDOT (GF portion)', amount: 200_000_000 },
      { name: 'Other Programs', amount: 100_000_000 },
    ]},
  ]},
  2026: { total: 5_200_000_000, confidence: 'estimated', categories: [
    { name: 'Health and Human Services', total: 2_200_000_000, lineItems: [
      { name: 'MaineCare (Medicaid state match, DHHS)', amount: 1_700_000_000 },
      { name: 'Other DHHS Programs', amount: 500_000_000 },
    ]},
    { name: 'Education', total: 1_650_000_000, lineItems: [
      { name: 'K-12 Education Subsidy (EPS formula)', amount: 1_250_000_000 },
      { name: 'University of Maine System and Other Higher Ed', amount: 400_000_000 },
    ]},
    { name: 'General Government', total: 600_000_000, lineItems: [
      { name: 'State Agency Operations', amount: 480_000_000 },
      { name: 'Courts and Legislature', amount: 120_000_000 },
    ]},
    { name: 'Justice and Public Safety', total: 450_000_000, lineItems: [
      { name: 'Dept of Corrections', amount: 330_000_000 },
      { name: 'State Police and Other Public Safety', amount: 120_000_000 },
    ]},
    { name: 'Transportation and Other', total: 300_000_000, lineItems: [
      { name: 'MaineDOT (GF portion)', amount: 200_000_000 },
      { name: 'Other Programs', amount: 100_000_000 },
    ]},
  ]},
};

function validate(fy) {
  const { total, categories } = EXPENDITURES[fy]; let ok = true; let catSum = 0;
  for (const cat of categories) {
    const itemSum = cat.lineItems.reduce((s, li) => s + li.amount, 0);
    if (Math.abs(itemSum - cat.total) > 1_000_000) { console.error(`FY${fy} "${cat.name}": items ${itemSum} ≠ ${cat.total}`); ok = false; }
    catSum += cat.total;
  }
  if (Math.abs(catSum - total) > 10_000_000) { console.error(`FY${fy} sum ${catSum} ≠ total ${total}`); ok = false; }
  return ok;
}
function buildTree(fy) {
  const { total, categories } = EXPENDITURES[fy];
  const children = categories.filter(c => c.total > 0).map(cat => ({ n: cat.name, a: cat.total, i: cat.lineItems.filter(li => li.amount > 0).map(li => ({ d: li.name, a: li.amount, aa: null, f: 'General Fund', e: null })) }));
  children.sort((a, b) => b.a - a.a);
  return { jsonTree: [{ n: 'Maine General Fund Budget', a: total, c: children }], total, rowCount: categories.length };
}

async function main() {
  const { values: opts } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, fy: { type: 'string' } }, strict: false });
  const dryRun = opts['dry-run']; const targetFY = opts.fy ? parseInt(opts.fy, 10) : null;
  const years = targetFY ? [targetFY] : [2022, 2023, 2024, 2025, 2026];
  console.log(`${STATE_NAME} Operating Budget Loader${dryRun ? ' (dry-run)' : ''}\nFiscal years: ${years.join(', ')}\n`);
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
    const srcPayload = { name: `${STATE_NAME} General Fund Operating Budget`, api_type: 'html', dataset_type: 'operating', dataset_id: 'me-gf-operating', base_url: 'https://www.maine.gov/budget/', fiscal_years: [2022,2023,2024,2025,2026], municipality_id: muniId };
    const { data: existing } = await supabase.schema('treasury').from('data_sources').select('id').eq('name', srcPayload.name).maybeSingle();
    if (existing?.id) { const { data } = await supabase.schema('treasury').from('data_sources').update(srcPayload).eq('id', existing.id).select().single(); ds = data; console.log(`data_source updated: ${ds.id}`); }
    else { const { data, error } = await supabase.schema('treasury').from('data_sources').insert(srcPayload).select().single(); if (error) { console.error('insert failed:', error.message); process.exit(2); } ds = data; console.log(`data_source created: ${ds.id}`); }
    console.log('');
  }
  for (const fy of years) {
    if (!EXPENDITURES[fy]) { console.warn(`No data for FY${fy}`); continue; }
    console.log(`── FY${fy} ─────────────────────────────────────────────`);
    if (!validate(fy)) { process.exit(2); }
    console.log(`FY${fy} validation: PASS  (${EXPENDITURES[fy].confidence})`);
    const { jsonTree, total, rowCount } = buildTree(fy);
    const cats = jsonTree[0].c;
    console.log(`\n${'Category'.padEnd(32)} ${'Amount ($)'.padStart(18)}`); console.log('─'.repeat(52));
    for (const cat of cats) console.log(`  ${cat.n.padEnd(30)}${Math.round(cat.a).toLocaleString().padStart(18)}`);
    console.log('─'.repeat(52)); console.log(`${'TOTAL BUDGET'.padEnd(32)}${Math.round(total).toLocaleString().padStart(18)}`);
    console.log(`Per-capita: $${Math.round(total/POPULATION).toLocaleString()}/person\n`);
    if (dryRun) { console.log(`(dry-run)\n`); continue; }
    const { data: r, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: ds.id, p_fiscal_year: fy, p_dataset_type: 'operating', p_total: total, p_tree: jsonTree, p_row_count: rowCount, p_triggered_by: 'bulk_load' });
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

#!/usr/bin/env node
/**
 * Federal Annual Summary Loader (Phase 44, Plan 02)
 *
 * OMB Historical Tables 1.1 (receipts/outlays/deficit, in millions) +
 * 8.1 (BEA categories, in BILLIONS — units read from each file by the extractor)
 * → treasury.federal_annual_summary, FY1962–FY2025 actuals only, dollars.
 *
 * Steps:
 *   1. Scrape the historical-tables landing page (browser UA required) for the
 *      current hist01z1*.xlsx / hist08z1*.xlsx URLs — editions move yearly.
 *      Only https://www.whitehouse.gov/ URLs accepted (T-44-04).
 *   2. Download both; run scripts/extractOMBHistorical.py (validations inside:
 *      per-year identity checks, BEA sum 0.5%, 1.1↔8.1 cross-check 0.1%).
 *   3. Upsert by fiscal_year with source metadata.
 *      source_url = the landing page (each row blends both files; exact file
 *      URLs are logged below and in 44-VERIFICATION.md).
 *
 * Anchors (halt on mismatch): FY2025 receipts 5,236,421M / outlays 7,011,105M /
 * deficit -1,774,684M; FY2024 outlays 6,735,261M.
 *
 * Usage: node scripts/loadFederalAnnualSummary.js [--dry-run]
 */

import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolvePython } from './lib/pythonBin.mjs';
import { fyEndDate } from './lib/federalMtsTree.mjs';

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

const LANDING = 'https://www.whitehouse.gov/omb/information-resources/budget/historical-tables/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
const SOURCE_NAME = 'omb-historical-tables'; // treasury.source_registry key

const ANCHORS = {
  2025: { receipts: 5_236_421e6, outlays: 7_011_105e6, surplus_or_deficit: -1_774_684e6 },
  2024: { outlays: 6_735_261e6 },
};

const { values: opts } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    source: { type: 'string', default: 'omb' }, // omb | mts
    fy: { type: 'string' },
  },
});
const dryRun = opts['dry-run'];
const SOURCE = opts.source;

const FISCAL_API = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service';
const HUMAN_SRC_MTS = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/summary-of-receipts-and-outlays-of-the-u-s-government';

/**
 * ⛔⛔ THE FRONT YEAR, READ FROM TREASURY, WITH THE BEA SPLIT LEFT NULL.
 *
 * OMB publishes Historical Table 1.1 (receipts / outlays / deficit) and 8.1
 * (the mandatory / discretionary / net-interest split) together, once a year,
 * with the President's Budget. The Monthly Treasury Statement gives the first
 * three for a closed year within weeks, and gives NOTHING for the second: which
 * BEA category a dollar falls in is a budget-concept judgement OMB makes, not a
 * line Treasury reports.
 *
 * ⚠⚠⚠ SO ALL FOUR BEA COLUMNS STAY NULL — INCLUDING net_interest, WHICH THE MTS
 * DOES PUBLISH. Filling in the one that happens to be available would be worse
 * than filling in none. FirstSplitBands draws its proportional bar from
 * mandatory + discretionary + net_interest and renders whenever that sum is
 * positive, so a row carrying net interest alone would paint a bar reading
 * "Net Interest — 100% of spending". A missing bar is a gap a reader can see.
 * A complete-looking bar that is wrong is not.
 */
async function loadFromMTS() {
  const fy = Number.parseInt(opts.fy ?? '', 10);
  const date = fyEndDate(fy); // throws on a malformed year rather than fetching an empty 200
  const url = `${FISCAL_API}/v1/accounting/mts/mts_table_9?filter=record_date:eq:${date}&page%5Bsize%5D=300`;
  console.log(`\n=== Annual summary from the MTS: FY${fy} (record_date ${date}) ===`);
  console.log(`Fetching T9: ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const body = await res.json();
  const rows = body.data ?? [];
  if (!rows.length) throw new Error(`No T9 rows for ${date} — the statement may not be filed yet`);

  const sorted = [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
  const mark = (name) => sorted.findIndex(r => r.sequence_level_nbr === '1' && r.classification_desc === name);
  const rIdx = mark('Receipts');
  const oIdx = mark('Net Outlays');
  if (rIdx === -1 || oIdx === -1) throw new Error('T9 section markers not found');
  const totalIn = (slice) => {
    const row = slice.find(r => r.classification_desc === 'Total');
    if (!row) throw new Error('No printed Total row in T9 section');
    return Number(row.current_fytd_rcpt_outly_amt);
  };
  const receipts = totalIn(sorted.slice(rIdx, oIdx));
  const outlays = totalIn(sorted.slice(oIdx));
  const deficit = receipts - outlays; // OMB's sign: negative IS a deficit

  console.log(`  receipts  $${(receipts / 1e9).toFixed(1)}B`);
  console.log(`  outlays   $${(outlays / 1e9).toFixed(1)}B`);
  console.log(`  deficit   $${(deficit / 1e9).toFixed(1)}B`);

  // Cross-table check: Table 3 prints both totals independently of Table 9.
  const t3Res = await fetch(`${FISCAL_API}/v1/accounting/mts/mts_table_3?filter=record_date:eq:${date}&page%5Bsize%5D=400`);
  const t3 = await t3Res.json();
  for (const [desc, mine] of [['Total Receipts', receipts], ['Total Outlays', outlays]]) {
    const row = (t3.data ?? []).find(r => r.classification_desc.trim() === desc);
    if (!row) { console.log(`  ⚠ Table 3 has no '${desc}' row — cross-check skipped`); continue; }
    const theirs = Number(row.current_fytd_rcpt_outly_amt);
    const delta = Math.abs(theirs - mine) / theirs;
    console.log(`  Cross-check vs Table 3 '${desc}': ${(delta * 100).toFixed(4)}%`);
    if (delta > 0.0005) throw new Error(`Table 3 disagrees on ${desc} — halting`);
  }

  const row = {
    fiscal_year: fy,
    receipts,
    outlays,
    surplus_or_deficit: deficit,
    mandatory: null,
    discretionary_defense: null,
    discretionary_nondefense: null,
    net_interest: null,
    source_name: 'treasury-fiscal-data',
    source_url: HUMAN_SRC_MTS,
    source_date: new Date().toISOString().slice(0, 10),
  };
  console.log(`  ⚠ BEA split left NULL — OMB has not published FY${fy}, and Treasury does`);
  console.log('    not report that split at all. The first-split bands will not draw.');

  if (dryRun) { console.log('[dry-run] Would upsert:', JSON.stringify(row)); return; }
  if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  const { error } = await supabase.schema('treasury').from('federal_annual_summary')
    .upsert([row], { onConflict: 'fiscal_year' });
  if (error) { console.error('Upsert failed:', error.message); process.exit(1); }
  console.log(`Loaded FY${fy}.`);
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

function findXlsxUrl(html, stem) {
  const re = new RegExp(`href="(https://www\\.whitehouse\\.gov/[^"]*${stem}[^"]*\\.xlsx)"`, 'i');
  const m = html.match(re);
  if (!m) throw new Error(`No ${stem} xlsx link found on landing page (T-44-04: whitehouse.gov only)`);
  return m[1];
}

async function main() {
  if (SOURCE === 'mts') { await loadFromMTS(); return; }

  console.log(`Scraping: ${LANDING}`);
  const html = await fetchText(LANDING);
  const url11 = findXlsxUrl(html, 'hist01z1');
  const url81 = findXlsxUrl(html, 'hist08z1');
  console.log(`  Table 1.1: ${url11}`);
  console.log(`  Table 8.1: ${url81}`);

  const dir = path.join(tmpdir(), 'omb-historical');
  mkdirSync(dir, { recursive: true });
  const f11 = path.join(dir, 'hist01z1.xlsx');
  const f81 = path.join(dir, 'hist08z1.xlsx');
  await download(url11, f11);
  await download(url81, f81);
  console.log('  Downloaded both files.');

  const json = execFileSync(resolvePython(), [path.join(__dirname, 'extractOMBHistorical.py'), f11, f81], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const rows = JSON.parse(json);
  console.log(`  Extracted ${rows.length} fiscal years (${rows[0].fiscal_year}–${rows[rows.length - 1].fiscal_year}).`);

  // Anchor checks (T-44-03)
  for (const [year, fields] of Object.entries(ANCHORS)) {
    const row = rows.find(r => r.fiscal_year === Number(year));
    if (!row) throw new Error(`Anchor year ${year} missing`);
    for (const [field, expected] of Object.entries(fields)) {
      if (Math.abs(row[field] - expected) > 1) {
        throw new Error(`ANCHOR MISMATCH FY${year} ${field}: got ${row[field]}, expected ${expected} — halting`);
      }
    }
  }
  console.log('  Anchors verified (FY2025, FY2024).');

  if (rows.length !== 64) throw new Error(`Expected 64 rows, got ${rows.length}`);

  if (dryRun) {
    const fy25 = rows.find(r => r.fiscal_year === 2025);
    console.log('[dry-run] FY2025:', JSON.stringify(fy25));
    console.log('[dry-run] Would upsert 64 rows. No DB writes.');
    return;
  }

  if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  const today = new Date().toISOString().slice(0, 10);

  const payload = rows.map(r => ({
    ...r,
    source_name: SOURCE_NAME,
    source_url: LANDING,
    source_date: today,
  }));

  const { error } = await supabase.schema('treasury')
    .from('federal_annual_summary')
    .upsert(payload, { onConflict: 'fiscal_year' });
  if (error) { console.error('Upsert failed:', error.message); process.exit(1); }

  // ⚠⚠ THE CHECK IS "ALL 64 OMB YEARS ARE THERE", NOT "THE TABLE HOLDS 64".
  // It used to be the second, and that would have started failing the moment a
  // front year arrived from Treasury ahead of OMB — see loadFromMTS above. A
  // run that loaded all 64 years correctly would have exited 1 and read as a
  // broken load. The invariant this loader actually owns is its own 64 rows;
  // a year it did not write is not evidence against it.
  const { count } = await supabase.schema('treasury')
    .from('federal_annual_summary').select('id', { count: 'exact', head: true });
  const years = rows.map(r => r.fiscal_year);
  const { data: present, error: pErr } = await supabase.schema('treasury')
    .from('federal_annual_summary').select('fiscal_year')
    .gte('fiscal_year', Math.min(...years)).lte('fiscal_year', Math.max(...years));
  if (pErr) { console.error('Verify failed:', pErr.message); process.exit(1); }
  const found = new Set((present ?? []).map(r => r.fiscal_year));
  const missing = years.filter(y => !found.has(y));
  console.log(`Loaded. federal_annual_summary now holds ${count} rows; ${years.length} OMB years verified.`);
  if (missing.length) { console.error(`Missing after upsert: ${missing.join(', ')}`); process.exit(1); }
  if (count > years.length) {
    console.log(`  ⭐ ${count - years.length} year(s) beyond OMB's span — read from Treasury until OMB publishes them.`);
  }
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((e) => { console.error(e.message); process.exit(1); });

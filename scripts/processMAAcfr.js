#!/usr/bin/env node
/**
 * Massachusetts General Fund Operating (Expenditure) Loader — FY2001-FY2025 ACTUAL (best-effort window)
 * Source: Commonwealth of Massachusetts Annual Comprehensive Financial Report (ACFR), Governmental
 *   Funds Statement of Revenues, Expenditures and Changes in Fund Balances, GENERAL FUND column
 *   (GAAP basis, in thousands). Published by the MA Office of the Comptroller (macomptroller.org).
 *
 * Phase 108-02 (ACFR-10 / ACFR-19 / ACFR-20 / RECON-08). IN-PLACE upgrade of the existing MA state
 *   node (fd6b008f-4d35-4665-8c6a-0429de5a4e1f) — the v1.8 DLS load is city-level, NOT a state-ACFR
 *   duplicate; NO new node. Replaces the NASBO operating rows in place (same (muni,fy,'operating')
 *   RPC key). Node resolved by name='Massachusetts', state='MA', entity_type='state'.
 *
 * ⚠ PARSER-BASED (not hand-transcribed): MA's GF expenditures are DEPARTMENT-level (~44 line items/yr)
 *   across a variable number of fund columns (GENERAL FUND is always the 1st numeric column). The
 *   extractor (scripts/maAcfrExtract.mjs) parses the pdftotext -table output per year. Every FY is
 *   gated by a GF-column total-tie: a year whose parse doesn't tie within TOL is SKIPPED + logged
 *   (honest hole per D-04), never mis-loaded. Phase 110 re-derives independently.
 *
 * UNITS = 1_000 (thousands → ×1,000 to store dollars). URL: acfr_fy-{YYYY}.pdf (FY2017: acfr_fy2017.pdf).
 *   The single hyphen pattern resolves ALL of FY2001–FY2025 (recon under-documented this).
 *
 * TX-TRAP SCOPE NOTE (ACFR-19): MA ACFR General Fund ~1.73× NASBO GF — the GAAP General Fund
 *   consolidates federal grants/reimbursements ($16.2B in FY2025) that NASBO's budgetary concept
 *   excludes. Accepted-and-relabelled honestly via the GAAP basis label.
 *
 * P2 CLAMP (ACFR-20): MA embeds investment income in "Miscellaneous" (no standalone negative line);
 *   clampForRender is a safety net.
 *
 * TOL = 5 thousand: absorbs documented GAAP thousands rounding (sum-of-rounded-lines vs separately-
 *   rounded printed total; FY2023/FY2024 differ by $1–$2K). Nonzero diffs are logged, not hidden.
 *
 * DEEPENING (Phase 115-03, DEEP-03): recovered FY2014 (isolated font-glyph substitutions on the
 *   section anchors, fixed generically in maAcfrExtract.mjs) and FY2001 (the year's statement is
 *   the pre-GASB-34 "Combined Statement of Revenues, Expenditures and Changes in Fund Balances"
 *   format, routed through scripts/pre34Extract.mjs and carrying the distinct pre-GASB-34 basis
 *   label). FY2002/2004/2005 investigated and left as honest holes: pdftotext (-table AND -layout)
 *   interleaves a stray period between individual digits with NO whitespace gap from the label's
 *   dot-leader, and the corruption's separator-run length overlaps too much with a genuine
 *   inter-column gap to reliably tell apart (see 115-03-MA-LOADLOG.md). FY2021 investigated and
 *   left as an honest hole: the entire financial-statements section of that year's PDF is encoded
 *   with a document-wide corrupted font ToUnicode mapping pdftotext cannot decode.
 *
 * Usage: node scripts/processMAAcfr.js [--dry-run] [--fy YYYY]
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs }    from 'node:util';
import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractMAGeneralFund } from './maAcfrExtract.mjs';
import { extractPre34GeneralFund } from './pre34Extract.mjs';
const __dirname = dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  for (const f of ['../.env.local', '../.env']) {
    try { const lines = readFileSync(resolve(__dirname, f), 'utf8').split('\n'); for (const line of lines) { const [k, ...v] = line.split('='); if (k && v.length && !process.env[k.trim()]) process.env[k.trim()] = v.join('=').trim(); } } catch {}
  }
}
loadEnv();
const STATE_NAME = 'Massachusetts'; const STATE_ABBR = 'MA'; 
const UNITS = 1_000; const TOL = 5; // thousands
const WORK = resolve(__dirname, '../_acfr-work/ma');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const MA_BASE = 'https://www.macomptroller.org/wp-content/uploads';
const YEARS = Array.from({ length: 2025 - 2001 + 1 }, (_, i) => 2001 + i);
const urlFor = (fy) => fy === 2017 ? `${MA_BASE}/acfr_fy2017.pdf` : `${MA_BASE}/acfr_fy-${fy}.pdf`;
// FY2001 is MA's only recovered pre-GASB-34 year (FY2002/2004/2005 are modern-format but honest
// holes per the dot-leader corruption above) — carries the distinct pre-GASB-34 basis label, never
// mixed into the GAAP series (DEEP-02 success criterion 1).
const PRE34_FYS = new Set([2001]);
const dataSource = (fy) => PRE34_FYS.has(fy)
  ? `Massachusetts State CAFR — General Fund (FY${fy} actual, pre-GASB-34 combined statement basis)`
  : `Massachusetts State ACFR — General Fund (FY${fy} actual, GAAP basis)`;

function clampForRender(a) { return Math.max(a, 0); }

// Ensure local text for a year (download PDF + pdftotext -table if missing) and extract GF operating.
// Pre-34 years route through the dedicated Combined-Statement extractor (Phase 115-02) — different
// statement, different title anchor, never mixed with the modern extractor.
function loadYear(fy) {
  const txtPath = `${WORK}/MA${fy}.txt`; const pdfPath = `${WORK}/MA${fy}.pdf`;
  if (!existsSync(txtPath)) {
    if (!existsSync(pdfPath)) {
      try { execFileSync('curl', ['-sS','-L','--fail','--max-time','300','-o',pdfPath, urlFor(fy)]); } catch { if (existsSync(pdfPath)) unlinkSync(pdfPath); return null; } // WR-03 (115 review): --fail + delete partial artifact — a transient HTTP error must never poison the cache
      const b = readFileSync(pdfPath); if (b.slice(0,5).toString() !== '%PDF-' || b.length < 400000) { unlinkSync(pdfPath); return null; } // WR-03: delete corrupt download so the next run re-fetches instead of reporting a fake honest hole
    }
    try { execFileSync('pdftotext', ['-table', pdfPath, txtPath]); } catch { return null; }
  }
  const txt = readFileSync(txtPath, 'utf8');
  if (PRE34_FYS.has(fy)) { const pre34 = extractPre34GeneralFund(txt); return pre34.found ? pre34 : null; }
  const r = extractMAGeneralFund(txt);
  return r.found ? r : null;
}

function buildTree(fy, ex) {
  const total = ex.expTotal;
  const children = ex.expenditures.filter(c => c.total !== 0).map(cat => {
    const rendered = clampForRender(cat.total);
    const label = cat.total < 0 ? `${cat.name} (net loss — shown at 0)` : cat.name;
    return { n: label.slice(0, 90), a: rendered * UNITS, i: [] };
  });
  children.sort((a, b) => b.a - a.a);
  return { jsonTree: [{ n: 'Massachusetts General Fund Budget', a: total * UNITS, c: children }], total: total * UNITS, rowCount: children.length };
}

async function main() {
  // Phase 115-03 hardening (fix-while-touching, WR-05/WR-06/WR-07 precedent, 115-02 CT/WI pattern):
  // strict parsing + --fy value validation — a mistyped flag or year must fail loudly, never
  // silently no-op.
  const { values: opts } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, fy: { type: 'string' } }, strict: true, allowPositionals: false });
  const dryRun = opts['dry-run'];
  if (opts.fy !== undefined && (!/^[0-9]{4}$/.test(opts.fy) || !YEARS.includes(parseInt(opts.fy, 10)))) { console.error(`--fy ${opts.fy} is not a loadable fiscal year (available: ${YEARS[0]}-${YEARS[YEARS.length-1]})`); process.exit(2); }
  const targetFY = opts.fy ? parseInt(opts.fy, 10) : null;
  const years = targetFY ? [targetFY] : YEARS;
  console.log(`${STATE_NAME} GF Operating Loader (ACTUAL — ACFR GAAP basis, parser, thousands×${UNITS})${dryRun ? ' (dry-run)' : ''}\nFiscal years attempted: ${years[0]}–${years[years.length-1]}\n`);
  if (!SUPABASE_KEY && !dryRun) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(2); }
  const supabase = dryRun ? null : createClient(SUPABASE_URL, SUPABASE_KEY);
  let muniId, ds;
  if (!dryRun) {
    const { data: muni, error } = await supabase.schema('treasury').from('municipalities').select('id,name').eq('name', STATE_NAME).eq('state', STATE_ABBR).eq('entity_type', 'state').single();
    if (error || !muni) { console.error(`${STATE_NAME} state node not found`); process.exit(2); }
    muniId = muni.id; console.log(`Municipality: ${muni.name} (${muniId})\n`);
    const srcPayload = { name: 'Massachusetts General Fund Operating Budget', api_type: 'pdf_download', dataset_type: 'operating', dataset_id: 'ma-acfr-gf-operating', base_url: 'https://www.macomptroller.org/resource-categories/annual-comprehensive-financial-reports/', fiscal_years: years, municipality_id: muniId };
    // Ephemeral RPC parameter vehicle (WR-05 / LOAD-01): budgets rows carry text-stamp provenance, so a persistent data_sources row is unreferenceable residue — create fresh here, delete at end of run.
    await supabase.schema('treasury').from('data_sources').delete().eq('dataset_id', srcPayload.dataset_id);
    const { data: dsRow, error: dsErr } = await supabase.schema('treasury').from('data_sources').insert(srcPayload).select().single(); if (dsErr) { console.error('insert failed:', dsErr.message); process.exit(2); } ds = dsRow; console.log(`data_source created (ephemeral): ${ds.id}`);
    console.log(`data_source: ${ds.id}\n`);
  }
  const loaded = [], holes = [];
  try {
    for (const fy of years) {
      const ex = loadYear(fy);
      if (!ex) { console.log(`FY${fy}: SKIP (statement not parseable) — honest hole`); holes.push(fy); continue; }
      const catSum = ex.expenditures.reduce((a, c) => a + c.total, 0);
      const diff = catSum - ex.expTotal;
      if (Math.abs(diff) > TOL) { console.log(`FY${fy}: SKIP (exp sum ${catSum} ≠ total ${ex.expTotal}, diff ${diff} > TOL) — honest hole`); holes.push(fy); continue; }
      const { jsonTree, total, rowCount } = buildTree(fy, ex);
      console.log(`FY${fy}: TIE (${rowCount} depts, diff ${diff})  Total Exp $${Math.round(total).toLocaleString()}`);
      if (dryRun) continue;
      const { data: r, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: ds.id, p_fiscal_year: fy, p_dataset_type: 'operating', p_total: total, p_tree: jsonTree, p_row_count: rowCount, p_triggered_by: 'bulk_load' });
      if (rpcErr || r?.error) throw new Error(`FY${fy} RPC error: ${rpcErr?.message || r.error}`); // WR-01 (115 review): throw, never process.exit inside try — the finally cleanup must run
      const { data: bud, error: selErr } = await supabase.schema('treasury').from('budgets').select('id').eq('municipality_id', muniId).eq('fiscal_year', fy).eq('dataset_type', 'operating').maybeSingle();
      if (selErr) throw new Error(`FY${fy} stamp lookup failed: ${selErr.message}`); // WR-07: surface select errors — never misreport as a missing row
      if (!bud?.id) throw new Error(`FY${fy}: no operating row to stamp`);
      const { error: upErr } = await supabase.schema('treasury').from('budgets').update({ source_url: urlFor(fy), source_date: `${fy}-06-30`, data_source: dataSource(fy) }).eq('id', bud.id);
      if (upErr) throw new Error(`FY${fy} source stamp failed: ${upErr.message}`); // WR-02 (115 review): a failed stamp must abort loudly — never count a year as loaded with stale provenance
      loaded.push(fy);
    }
  } finally {
    // Ephemeral data_sources cleanup — runs on success AND on any mid-run failure (WR-04), leaves 0 residue (WR-05 / LOAD-01).
    if (!dryRun && ds) await supabase.schema('treasury').from('data_sources').delete().eq('id', ds.id);
  }
  console.log(`\n${dryRun ? '[dry-run] ' : ''}Loaded ${loaded.length} FYs${loaded.length?': '+loaded.join(', '):''}. Holes (${holes.length}): ${holes.join(', ') || 'none'}.`);
  console.log('Done.');
}
// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(e => { console.error('Fatal:', e.message); process.exit(2); });

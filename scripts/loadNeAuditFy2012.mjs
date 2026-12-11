#!/usr/bin/env node
/**
 * Nebraska APA FY2012+ county audit reports — loader.
 *
 * Loads total revenue (with the statement's own receipt-line drill-down) and
 * total disbursements for Nebraska COUNTIES, FY2012-FY2025, from each county's
 * audited financial statements.
 *
 * Source: the per-entity audit PDFs at auditors.nebraska.gov, linked from the
 *         APA's Audit (Actual) Data Query. Free, no auth, no key.
 *
 * ⚠⚠ THIS LOADER NEVER OPENS A PDF. The reading was done once by a sweep,
 * into a committed file. A load that could only run on the machine holding
 * 1,302 PDFs is a load nobody else can reproduce or review.
 *
 * ⭐⭐ THERE ARE TWO READING SETS AND ONE LOADER, because the publishing rules
 * are the same and only the READER differs:
 *
 *   scripts/data/neAuditFy2012Readings.json   ← sweepNeAuditFy2012.mjs
 *       The 1,302 cash and modified-cash filings. The default.
 *   scripts/data/neGaapCountyReadings.json    ← sweepNeGaapCounties.mjs
 *       The 38 GAAP filings of Douglas, Lancaster and Sarpy, read from the
 *       GOVERNMENTAL FUNDS statement. Pass it with --file.
 *
 * ⛔ THE TWO FILES NEVER CARRY THE SAME COUNTY-YEAR. Every row in the second
 * is a row the first marked `GAAP_BASIS` and refused, and the second sweep
 * derives its corpus from exactly that status rather than from a county list.
 *
 * All publishing rules — what is publishable, the data_source strings, the
 * revenue tree, the caveats that travel with a figure — live in
 * scripts/lib/neAuditFy2012Export.mjs. Read that header before changing this.
 *
 * ── ⚠⚠⚠ THIS IS A SECOND SERIES, NOT A CORRECTION OF THE FIRST ─────────────
 *
 * TT already holds Nebraska FY2001-FY2011 from the APA's query. These rows
 * start at FY2012, where that query stops carrying figures. The two never
 * write the same government-year, and they differ in basis, fund scope and
 * revenue breakdown — all recorded per row rather than smoothed over.
 *
 * Usage:
 *   node --env-file=.env scripts/loadNeAuditFy2012.mjs --dry-run
 *   node --env-file=.env scripts/loadNeAuditFy2012.mjs --fy 2012 --dry-run
 *   node --env-file=.env scripts/loadNeAuditFy2012.mjs --entity "Adams County" --fy 2012
 *   node --env-file=.env scripts/loadNeAuditFy2012.mjs \
 *     --file scripts/data/neGaapCountyReadings.json --dry-run
 *
 * ⚠ A dry run WITHOUT a key still checks the readings and the trees, but it
 * cannot resolve a county or exercise the never-overwrite guard, and it says so.
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';
import { neApaMonthFor } from './lib/loaderFiscalCalendars.mjs';
import { getSupabase, resolveMunicipality, ROSTER_BY_KEY } from './loadNeApa.mjs';
import {
  DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor, FIGURE_YEARS,
  NE_FY2012_BASIS, NE_FY2012_FUND_SCOPE, isPublishable, revenueTreeFor,
  operatingTreeFor, sourceEntityKeyFor, sourceDateFor, flagNotesFor,
} from './lib/neAuditFy2012Export.mjs';

export { DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor };

export const READINGS_FILE = 'scripts/data/neAuditFy2012Readings.json';

export function loadReadings(file = READINGS_FILE) {
  if (!fs.existsSync(file)) {
    throw new Error(`${file} not found — produce it with scripts/sweepNeAuditFy2012.mjs `
      + '(cash and modified cash) or scripts/sweepNeGaapCounties.mjs (the three GAAP '
      + 'counties)');
  }
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(payload.rows) || !payload.rows.length) {
    throw new Error(`${file} carries no rows`);
  }
  return payload;
}

/**
 * The roster entry for a swept row, by the APA's own triple.
 *
 * ⚠ Returns null for a county the roster does not carry, which the resolution
 * gate turns into a refusal — loudly, before any write.
 */
export function rosterEntryFor(row) {
  return ROSTER_BY_KEY.get(sourceEntityKeyFor(row)) ?? null;
}

/**
 * Never-overwrite pre-skip guard.
 *
 * ⚠⚠ `treasury_sync_city_budget` is NOT source-safe: it keys on
 * (municipality, fy, dataset) and will overwrite another publisher's row while
 * KEEPING the stale data_source label (auto-memory
 * project_sync_city_budget_not_source_safe). The refusal has to happen HERE,
 * before the call — the RPC will not do it.
 *
 * ⚠ BOTH basis branches count as "ours": a county that declares cash in one
 * year and modified cash in the next must not look like another publisher.
 */
export async function findConflictingBudget(supabase, municipalityId, fiscalYear, datasetType) {
  const { data, error } = await supabase
    .schema('treasury').from('budgets')
    .select('id, data_source')
    .eq('municipality_id', municipalityId).eq('fiscal_year', fiscalYear)
    .eq('dataset_type', datasetType).limit(1);
  if (error) throw new Error(`Budget lookup failed: ${error.message}`);
  const existing = data && data[0];
  if (!existing) return null;
  return existing.data_source && !DATA_SOURCE_NAMES.includes(existing.data_source)
    ? existing : null;
}

export async function importDataset(supabase, muni, row, datasetType, built) {
  const conflict = await findConflictingBudget(supabase, muni.id, row.fy, datasetType);
  if (conflict) {
    console.log(`    SKIP ${datasetType} FY${row.fy} — existing "${conflict.data_source}" ` +
      'data preserved (never-overwrite)');
    return { skipped: true };
  }
  const startMonth = neApaMonthFor({ entity_type: muni.entity_type, name: muni.name });
  // ⚠⚠ `data` is LOAD-BEARING: this RPC reports refusal INSIDE a successful
  // call, so `{ error }` alone reads a refused write as a success.
  const { data, error } = await supabase.rpc('treasury_sync_city_budget', {
    p_municipality_id:  muni.id,
    p_fiscal_year:      row.fy,
    p_dataset_type:     datasetType,
    p_total:            built.total,
    p_tree:             built.tree,
    p_row_count:        built.tree.length,
    p_data_source_name: dataSourceFor(row),
    p_source_url:       row.url,
    p_source_date:      sourceDateFor(row, startMonth),
    p_fiscal_year_start_month: startMonth,
    p_fund_scope:       NE_FY2012_FUND_SCOPE,
    p_basis:            NE_FY2012_BASIS,
  });
  if (error) throw new Error(`RPC error (${datasetType} FY${row.fy}): ${error.message}`);
  const outcome = classifySyncResult(data);
  if (!outcome.ok) throw new Error(`RPC refused (${datasetType} FY${row.fy}): ${outcome.message}`);
  return { skipped: false };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

async function main() {
  const { values: opts } = parseArgs({
    options: {
      fy: { type: 'string' },
      entity: { type: 'string' },
      file: { type: 'string', default: READINGS_FILE },
      'dry-run': { type: 'boolean', default: false },
      quiet: { type: 'boolean', default: false },
    },
    strict: false,
  });

  const payload = loadReadings(opts.file);
  const all = payload.rows;

  let rows = all.filter(isPublishable);
  if (opts.fy) rows = rows.filter((r) => r.fy === Number(opts.fy));
  if (opts.entity) rows = rows.filter((r) => r.name.toLowerCase() === opts.entity.toLowerCase());

  if (opts.fy) {
    const y = Number(opts.fy);
    if (y < FIGURE_YEARS.first || y > FIGURE_YEARS.last) {
      console.error(`FY${y} is outside this route's window (FY${FIGURE_YEARS.first}-` +
        `FY${FIGURE_YEARS.last}). FY2011 and earlier belong to loadNeApa.mjs.`);
      process.exit(2);
    }
  }
  if (!rows.length) {
    console.error('No publishable rows matched. ' +
      `(${all.length} swept, ${all.filter(isPublishable).length} publishable in all.)`);
    process.exit(1);
  }

  const years = [...new Set(rows.map((r) => r.fy))].sort((a, b) => a - b);
  const counties = new Set(rows.map((r) => r.name));
  console.log(`NE county audit loader (FY2012+) — ${rows.length} county-year(s), ` +
    `${counties.size} counties, FY${years[0]}-FY${years[years.length - 1]}` +
    `${opts['dry-run'] ? ' (dry-run)' : ''}`);
  console.log(`Readings: ${opts.file} (swept ${payload.generatedAt}, ` +
    `${payload.documents} documents)`);
  console.log('Basis:  ACTUAL · fund scope TOTAL_GOVERNMENTAL · accounting basis read per ' +
    'filing · all audits\n');

  // ── Validate EVERYTHING before writing any of it ──────────────────────────
  const prepared = [];
  const failures = [];
  for (const row of rows) {
    try {
      const entry = rosterEntryFor(row);
      if (!entry) {
        throw new Error(`${row.name} FY${row.fy}: not in the roster ` +
          `(key "${sourceEntityKeyFor(row)}") — rebuild it with scripts/buildNeApaRoster.mjs`);
      }
      if (entry.entityType !== 'county') {
        throw new Error(`${row.name} FY${row.fy}: roster says entity_type ` +
          `"${entry.entityType}", but this loader is counties only`);
      }
      const revenue = revenueTreeFor(row);
      const operating = operatingTreeFor(row);
      // ⚠ The published total is the reader's figure, never a sum of the tree.
      // A tree that does not add up falls back to one node in `revenueTreeFor`;
      // this asserts that fallback actually happened.
      const treeSum = revenue.tree.reduce((s, n) => s + n.a, 0);
      if (Math.round(treeSum * 100) !== Math.round(revenue.total * 100)) {
        throw new Error(`${row.name} FY${row.fy}: revenue tree sums to ${treeSum} but the ` +
          `published total is ${revenue.total}`);
      }
      // ⛔ dataSourceFor throws on a basis this route does not publish.
      prepared.push({ row, entry, revenue, operating, dataSource: dataSourceFor(row) });
    } catch (err) {
      failures.push(err.message);
      console.error(`  FAIL ${err.message}`);
    }
  }
  if (failures.length) {
    console.error(`\n${failures.length} row(s) failed validation — refusing to load anything ` +
      'until these are understood.');
    process.exit(1);
  }

  const drill = prepared.filter((p) => p.revenue.drillDown).length;
  const byBasis = {};
  for (const p of prepared) byBasis[p.row.accountingBasis] = (byBasis[p.row.accountingBasis] ?? 0) + 1;
  const flagged = prepared.filter((p) => flagNotesFor(p.row).length);
  console.log(`  ${prepared.length} validated · ${drill} with a receipt-line revenue split · ` +
    `${prepared.length - drill} total-only`);
  console.log(`  accounting basis: ${Object.entries(byBasis).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  console.log(`  ${flagged.length} carry a reading caveat that travels with the figure`);

  if (opts['dry-run']) {
    if (!opts.quiet && prepared.length <= 12) {
      for (const p of prepared) {
        console.log(`    ${p.row.name} FY${p.row.fy} [${p.row.accountingBasis}] ` +
          `rev $${p.revenue.total.toLocaleString('en-US')} across ${p.revenue.tree.length} ` +
          `· disb $${p.operating.total.toLocaleString('en-US')}`);
      }
    }
    // ⭐⭐ A DRY RUN THAT NEVER TOUCHES THE DATABASE CANNOT SAY THE LOAD WILL
    // WORK. The roster is a file; being in it does not make a county SEEDED.
    // So where a key is available the counties are resolved for real — a
    // read-only lookup, no write — and the never-overwrite guard is asked what
    // it would do. Without a key this is skipped and SAID to be skipped, rather
    // than passing quietly on half a check.
    if (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) {
      await rehearse(prepared);
    } else {
      console.log('\n⚠ No SUPABASE_SERVICE_KEY — entity resolution and the never-overwrite '
        + 'guard were NOT exercised. This dry run checked the readings and the trees only.');
    }
    summarise(all, prepared);
    console.log('\n[dry-run] nothing was written.');
    return;
  }

  const supabase = await getSupabase();

  // ⛔⛔ THE MIRROR, BEFORE ANYTHING IS WRITTEN. Adding a registry entry is
  // not enough — it has to be pushed into the database, and until it is the
  // write gate refuses every row of the family.
  await askTheGate(supabase, { fatal: true });

  // Resolve every county before writing any of them — all, or none.
  const resolved = [];
  const unresolved = [];
  for (const p of prepared) {
    try {
      resolved.push({
        ...p,
        muni: await resolveMunicipality(supabase,
          { name: p.entry.name, entityType: p.entry.entityType }),
      });
    } catch (err) {
      unresolved.push(`${p.row.name} FY${p.row.fy} -> "${p.entry.name}": ${err.message}`);
    }
  }
  if (unresolved.length) {
    console.error(`\n${unresolved.length} of ${prepared.length} could not be resolved — ` +
      'refusing to write a partial load:');
    unresolved.slice(0, 20).forEach((u) => console.error(`  ✗ ${u}`));
    process.exit(1);
  }

  let wrote = 0; let skipped = 0;
  for (const { row, muni, revenue, operating } of resolved) {
    const rev = await importDataset(supabase, muni, row, 'revenue', revenue);
    const op = await importDataset(supabase, muni, row, 'operating', operating);
    for (const r of [rev, op]) { if (r.skipped) skipped++; else wrote++; }
  }
  summarise(all, prepared);
  console.log(`\nDone. ${wrote} dataset(s) written, ${skipped} skipped by the ` +
    'never-overwrite guard.');
}

/**
 * ⛔⛔ ASK THE GATE'S OWN QUESTION BEFORE WRITING A ROW.
 *
 * ⚠⚠ ADDED 2026-12-09, AFTER THE MUNICIPAL SIBLING WAS REFUSED ON ROW 1 OF
 * 3,076. Its registry entries were in the repo and not in the database
 * mirror, which is the copy `treasury_sync_city_budget` actually matches
 * against, and nothing in the loader, the suite or the dry run asked the
 * mirror. This family is older and already present, so the gate grandfathers
 * it and the preflight will say so cheaply — but the next accounting-basis
 * branch added here is a NEW data_source string, and that is the case this
 * catches.
 *
 * ⚠ Reporting in a dry run, fatal before a real load: a rehearsal that
 * stopped here would hide the entity resolution and the never-overwrite
 * guard it exists to exercise.
 */
async function askTheGate(supabase, { fatal }) {
  if (await preflightFamilies(supabase, DATA_SOURCE_NAMES)) return true;
  if (fatal) {
    console.error('\nRefusing to write: the gate would reject every row, and nothing '
      + 'would be loaded anyway.');
    process.exit(1);
  }
  return false;
}

/**
 * Read-only rehearsal: resolve every county and ask the never-overwrite guard
 * what it would do. Writes nothing.
 */
async function rehearse(prepared) {
  const supabase = await getSupabase();
  await askTheGate(supabase, { fatal: false });
  const unresolved = [];
  const wouldSkip = [];
  const seen = new Map();
  for (const p of prepared) {
    const key = `${p.entry.name}|${p.entry.entityType}`;
    try {
      if (!seen.has(key)) {
        seen.set(key, await resolveMunicipality(supabase,
          { name: p.entry.name, entityType: p.entry.entityType }));
      }
      const muni = seen.get(key);
      for (const dataset of ['revenue', 'operating']) {
        const conflict = await findConflictingBudget(supabase, muni.id, p.row.fy, dataset);
        if (conflict) {
          wouldSkip.push(`${p.row.name} FY${p.row.fy} ${dataset} — "${conflict.data_source}"`);
        }
      }
    } catch (err) {
      unresolved.push(`${p.row.name} -> "${p.entry.name}": ${err.message}`);
    }
  }
  console.log(`\n  resolved ${seen.size} county entity/entities in the database` +
    `${unresolved.length ? ` · ${unresolved.length} COULD NOT BE RESOLVED` : ''}`);
  for (const u of unresolved.slice(0, 20)) console.log(`    ✗ ${u}`);
  if (wouldSkip.length) {
    console.log(`  ⚠ ${wouldSkip.length} dataset(s) would be SKIPPED — another publisher ` +
      'already holds that government-year:');
    for (const w of wouldSkip.slice(0, 15)) console.log(`    · ${w}`);
  } else {
    console.log('  no existing row belongs to another publisher — nothing would be skipped');
  }
  if (unresolved.length) {
    console.error('\n⛔ The real load would REFUSE: unresolved counties must be seeded first.');
  }
}

/** What was swept and what was withheld — so the refusals stay visible. */
function summarise(all, prepared) {
  const st = {};
  for (const r of all) st[r.status] = (st[r.status] ?? 0) + 1;
  const withheld = all.length - all.filter(isPublishable).length;
  console.log(`\nCorpus: ${all.length} county-year(s) swept, ${all.length - withheld} ` +
    `publishable, ${withheld} withheld:`);
  for (const [k, v] of Object.entries(st).sort((a, b) => b[1] - a[1])) {
    if (k === 'OK') continue;
    console.log(`    ${String(v).padStart(4)}  ${k}`);
  }
  const scans = prepared.filter((p) => p.row.flags?.includes('READ_FROM_A_SCAN')).length;
  if (scans) {
    console.log(`\n⚠ ${scans} published county-year(s) were read from SCANNED pages and carry ` +
      'that note with the figure (flag it, do not drop it).');
  }
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

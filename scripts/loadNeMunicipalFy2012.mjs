/**
 * Load the Nebraska APA's FY2012+ MUNICIPAL filings from the committed census.
 *
 * ⚠⚠ NO SHEBANG, DELIBERATELY. `tests/neMunicipalLoad.test.mjs` imports the
 * helpers below, and Vite's shebang strip mangles a `#!` in anything a test
 * pulls in — the invariant `tests/waSao.test.mjs` guards. Run it as
 * `node scripts/loadNeMunicipalFy2012.mjs`.
 *
 * ── ⛔⛔⛔ THE ONE THING THAT CAN GO SILENTLY WRONG HERE ────────────────────
 *
 * `treasury_sync_city_budget` keys on
 *
 *     (municipality_id, fiscal_year, dataset_type, fund_scope, basis)
 *
 * and NEVER updates `data_source`. `p_fund_scope` and `p_basis` both DEFAULT
 * to 'unknown', so a caller that omits them is asking for the row whose axes
 * are still unknown — which in Nebraska is the FY2001-FY2011 family.
 *
 * ⚠⚠ THIS CORPUS HAS TWO FUND SCOPES, so the scope cannot be a constant the
 * way it is in the county loader. A waiver form is `all_funds` (it includes
 * the village electric utility) and a municipal audit is
 * `total_governmental`. Passing one for both would write every waiver row
 * under the audit's key, through the RPC's INSERT branch, which returns
 * `status: success`. Nothing would error. See auto-memory
 * project_sync_city_budget_not_source_safe — 30,786 rows were exposed by this
 * exact mistake across 16 call sites.
 *
 * ── what it will not do ───────────────────────────────────────────────────
 *
 * ⚠ It creates no governments. Every row must already resolve through the
 * committed roster, which carries the Census-derived city/village split;
 * `treasury_ensure_municipality` keys on (name, state, entity_type), so a
 * wrong guess would create a SECOND government rather than mislabel a row.
 *
 * Usage:
 *   node scripts/loadNeMunicipalFy2012.mjs --dry-run
 *   node scripts/loadNeMunicipalFy2012.mjs --fy 2019
 *   node scripts/loadNeMunicipalFy2012.mjs --entity Abie
 *   node scripts/loadNeMunicipalFy2012.mjs
 *
 * ⚠ After a load, stamp the accounting basis — the RPC has no
 * `p_accounting_basis` parameter, so that axis is always a separate step:
 *   node scripts/stampAccountingBasis.mjs \
 *     --like='Nebraska Auditor of Public Accounts — Municipal%'
 *
 * ⚠⚠ NOT `--like='%Municipal%'`. Measured 2026-12-09: that pattern matches
 * ~70,000 Pennsylvania DCED and Wisconsin DOR rows as well. `--like` narrows
 * the READ and never the decision, so a broad one is not WRONG — it is a
 * whole-table-sized read of `treasury.budgets` charged to the daily Disk IO
 * budget, which is the thing CLAUDE.md's aggregate rule exists to protect.
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_KEY (source .env first).
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { getSupabase, resolveMunicipality, ROSTER_BY_KEY } from './loadNeApa.mjs';
import { neApaMonthFor } from './lib/loaderFiscalCalendars.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { flagNotesFor } from './lib/neAuditFy2012Export.mjs';
import {
  DATA_SOURCE_NAMES, dataSourceFor, fundScopeFor, isPublishable, sourceEntityKeyFor,
  revenueTreeFor, operatingTreeFor, sourceDateFor,
  NE_MUNICIPAL_BASIS, FIGURE_YEARS, READINGS_FILE,
} from './lib/neMunicipalFy2012Export.mjs';

export function loadReadings(file = READINGS_FILE) {
  const payload = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(payload?.rows)) {
    throw new Error(`${file} carries no rows array — is this the municipal census?`);
  }
  return payload;
}

/**
 * The roster entry for a swept row, by the APA's own triple.
 *
 * ⚠ "Cities and Villages" is the subtype in the key for BOTH a city and a
 * village, because that is what the publisher calls them. Forking the key on
 * TT's own entity_type would sever each government's history at FY2012.
 */
export function rosterEntryFor(row) {
  return ROSTER_BY_KEY.get(sourceEntityKeyFor(row)) ?? null;
}

/**
 * Never-overwrite pre-skip guard.
 *
 * ⚠⚠ The refusal has to happen HERE, before the call — the RPC will not do
 * it. It overwrites another publisher's figures while KEEPING their stale
 * `data_source` label.
 *
 * ⚠ ALL FIVE of our own families count as "ours". A government that files a
 * waiver one year and an audit the next must not look like two publishers,
 * and neither must one whose waiver form never stated a basis.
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

/**
 * ⭐⭐⭐ EVERY ARGUMENT THE RPC GETS, BUILT PURELY SO IT CAN BE TESTED.
 *
 * ⚠⚠ Split out from the call itself for one reason: the mistakes this loader
 * can make are all in the ARGUMENTS, and none of them raises an error. A
 * wrong `p_fund_scope` inserts a duplicate and reports success; a wrong
 * `p_fiscal_year_start_month` dates every row three months out. Neither is
 * observable from the RPC's return value, so the test has to look at what
 * went in.
 */
export function rpcArgsFor({ muni, row, datasetType, built }) {
  const startMonth = neApaMonthFor({ entity_type: muni.entity_type, name: muni.name });
  return {
    p_municipality_id: muni.id,
    p_fiscal_year: row.fy,
    p_dataset_type: datasetType,
    p_total: built.total,
    p_tree: built.tree,
    p_row_count: built.tree.length,
    p_data_source_name: dataSourceFor(row),
    p_source_url: row.url,
    p_source_date: sourceDateFor(row, startMonth),
    p_fiscal_year_start_month: startMonth,
    // ⛔⛔ PER ROW. This is the line the whole module is arranged around.
    p_fund_scope: fundScopeFor(row),
    p_basis: NE_MUNICIPAL_BASIS,
  };
}

export async function importDataset(supabase, muni, row, datasetType, built) {
  const conflict = await findConflictingBudget(supabase, muni.id, row.fy, datasetType);
  if (conflict) {
    console.log(`    SKIP ${datasetType} FY${row.fy} — existing "${conflict.data_source}" ` +
      'data preserved (never-overwrite)');
    return { skipped: true };
  }
  // ⚠⚠ `data` is LOAD-BEARING: this RPC reports refusal INSIDE a successful
  // call, so `{ error }` alone reads a refused write as a success.
  const { data, error } = await supabase.rpc('treasury_sync_city_budget',
    rpcArgsFor({ muni, row, datasetType, built }));
  if (error) throw new Error(`RPC error (${datasetType} FY${row.fy}): ${error.message}`);
  const outcome = classifySyncResult(data);
  if (!outcome.ok) throw new Error(`RPC refused (${datasetType} FY${row.fy}): ${outcome.message}`);
  return { skipped: false };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

/** What was swept and what was withheld — so the refusals stay visible. */
function summarise(all, prepared) {
  const st = {};
  for (const r of all) st[r.status] = (st[r.status] ?? 0) + 1;
  const publishable = all.filter(isPublishable).length;
  console.log(`\nCorpus: ${all.length} municipal-year(s) swept, ${publishable} publishable, ` +
    `${all.length - publishable} withheld:`);
  for (const [k, v] of Object.entries(st).sort((a, b) => b[1] - a[1])) {
    if (k === 'OK') continue;
    console.log(`    ${String(v).padStart(4)}  ${k}`);
  }
  // ⛔ The 38 that are status OK but still not publishable are an AUDIT with no
  // declared basis — a failed read of the opinion paragraph, not a silent
  // document. Reported separately so they do not hide inside "OK".
  const okButHeld = all.filter((r) => r.status === 'OK' && !isPublishable(r));
  if (okButHeld.length) {
    console.log(`    ${String(okButHeld.length).padStart(4)}  OK but HELD — no family to ` +
      'publish under (an audit whose declared basis did not read)');
  }
  const scans = prepared.filter((p) => p.row.flags?.includes('READ_FROM_A_SCAN')).length;
  if (scans) {
    console.log(`\n⚠ ${scans} published municipal-year(s) were read from SCANNED pages and ` +
      'carry that note with the figure (flag it, do not drop it).');
  }
  const series = prepared.filter((p) => (p.row.flags ?? []).some(
    (f) => /^YEAR_FAR_BELOW|^YEARS_CANNOT_ALL|^STATEMENT_NOT_WHERE/.test(f))).length;
  if (series) {
    console.log(`⚠ ${series} carry a CROSS-YEAR caveat — the figure sits oddly against this ` +
      'government\'s own other years. Published with the note, never dropped.');
  }
}

/**
 * Read-only rehearsal: resolve every government and ask the never-overwrite
 * guard what it would do. Writes nothing.
 *
 * ⭐⭐ A DRY RUN THAT NEVER TOUCHES THE DATABASE CANNOT SAY THE LOAD WILL
 * WORK. The roster is a file; being in it does not make a village SEEDED.
 */
async function rehearse(prepared) {
  const supabase = await getSupabase();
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
  console.log(`\n  resolved ${seen.size} municipal entity/entities in the database` +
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
    console.error('\n⛔ The real load would REFUSE: unresolved governments must be seeded first.');
  }
}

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
  const entities = new Set(rows.map((r) => sourceEntityKeyFor(r)));
  console.log(`NE municipal loader (FY2012+) — ${rows.length} municipal-year(s), ` +
    `${entities.size} governments, FY${years[0]}-FY${years[years.length - 1]}` +
    `${opts['dry-run'] ? ' (dry-run)' : ''}`);
  console.log(`Readings: ${opts.file} (swept ${payload.generatedAt}, ` +
    `${payload.documents} documents)`);
  console.log('Basis: ACTUAL · fund scope PER ROW — all_funds for a waiver form, '
    + 'total_governmental for an audit · accounting basis read per filing\n');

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
      if (entry.entityType !== 'city' && entry.entityType !== 'village') {
        throw new Error(`${row.name} FY${row.fy}: roster says entity_type ` +
          `"${entry.entityType}", but this loader is cities and villages only`);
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
      // ⛔ Throws on a filing type or basis this route does not publish.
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
  const byFamily = {};
  for (const p of prepared) byFamily[p.dataSource] = (byFamily[p.dataSource] ?? 0) + 1;
  const flagged = prepared.filter((p) => flagNotesFor(p.row).length);
  console.log(`  ${prepared.length} validated · ${drill} with a receipt-line revenue split · ` +
    `${prepared.length - drill} total-only`);
  for (const [k, v] of Object.entries(byFamily).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${String(v).padStart(4)}  ${k}`);
  }
  console.log(`  ${flagged.length} carry a reading caveat that travels with the figure`);

  if (opts['dry-run']) {
    if (!opts.quiet && prepared.length <= 12) {
      for (const p of prepared) {
        console.log(`    ${p.row.name} FY${p.row.fy} [${p.row.filingType}/` +
          `${p.row.accountingBasis}] rev $${p.revenue.total.toLocaleString('en-US')} ` +
          `across ${p.revenue.tree.length} · disb $${p.operating.total.toLocaleString('en-US')}`);
      }
    }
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

  // Resolve every government before writing any of them — all, or none.
  const resolved = [];
  const unresolved = [];
  const seen = new Map();
  for (const p of prepared) {
    const key = `${p.entry.name}|${p.entry.entityType}`;
    try {
      if (!seen.has(key)) {
        seen.set(key, await resolveMunicipality(supabase,
          { name: p.entry.name, entityType: p.entry.entityType }));
      }
      resolved.push({ ...p, muni: seen.get(key) });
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
  console.log('\n⚠ NEXT: the RPC has no p_accounting_basis parameter, so that axis is still '
    + 'unknown on every row just written. Stamp it:\n'
    + "    node scripts/stampAccountingBasis.mjs --like='Nebraska Auditor of Public "
    + "Accounts — Municipal%'\n"
    + '  (NOT %Municipal% — that also matches ~70,000 PA DCED and WI DOR rows, and '
    + '--like narrows the read, not the decision.)\n'
    + '  ⚠ The 558 "(basis not stated)" rows will stay unknown, by design: their forms '
    + 'never stated one, and that family is deliberately absent from the registry.');
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

#!/usr/bin/env node
/**
 * Nebraska Auditor of Public Accounts — Audit (Actual) Data Query loader.
 *
 * Loads revenue-by-source and total expenditures for Nebraska municipalities,
 * counties and townships from the APA's statewide query export.
 *
 * Source: POST https://www.nebraska.gov/auditor/reports/index.cgi
 *           type=audit&csv=1&year=<YYYY>&subtype=<name>
 *         Free, no auth, no key. One request answers for the whole state.
 *         All parsing rules, and the five traps this source sets, live in
 *         scripts/lib/neApaExport.mjs — read that header before changing this.
 *
 * ── ⚠⚠⚠ THE WINDOW IS FY2001-FY2011, AND THAT IS THE WHOLE SOURCE ──────────
 *
 * The form offers 2000-2026 and the recon registry recorded 27 years. It
 * measured the field names and the entity counts, not the cells. Measured
 * 2026-12-03 on both Cities and Villages and Counties, every year:
 *
 *     FY2000         PARTIAL — 176 of ~531 municipalities, a third of the state
 *     FY2001-FY2011  figures present
 *     FY2012-FY2026  EVERY financial cell is '*'
 *
 * From FY2012 the APA publishes the numbers only inside the per-entity audit
 * PDFs and leaves '*' in the query. So this loader cannot produce a current
 * figure for any Nebraska government, and nothing in the source will change
 * that. Rows written here are HISTORICAL and must be flagged as such.
 *
 * ── BASIS (state it; never imply otherwise) ─────────────────────────────────
 *
 *   - CASH / MODIFIED CASH. The fields are "Revenue/Receipts", "Expenditures"
 *     and fund balances; the two born-digital FY2023 audits read so far
 *     (Alda, Shelton) both print "MODIFIED CASH BASIS". This is NOT GAAP and
 *     is not comparable to an ACFR's governmental-funds statement.
 *   - FUND SCOPE UNKNOWN, measured rather than assumed. The export carries one
 *     revenue total and one expenditure figure with no fund dimension, which
 *     reads as all-funds and is not: FY2011 Auburn files $2,248,763 while
 *     "Auburn Board of Public Works" files $8,159,353 under the separate
 *     Utilities subtype, so a municipal row EXCLUDES a separately-filed
 *     utility. Only six governments file that return, so the scope varies by
 *     entity. See NE_APA_MUNICIPAL_FUND_SCOPE.
 *   - A MIX OF AUDITS AND WAIVERS. "Filing Type" is Audit or Waiver; a waiver
 *     is a small subdivision excused from a full audit. Both are loaded, and
 *     the distinction is recorded, because it predicts whether the revenue
 *     breakdown ties (see below).
 *
 * ── ⚠⚠ WHY SOME ROWS GET NO REVENUE DRILL-DOWN ─────────────────────────────
 *
 * Measured over FY2001-FY2011, cities + counties, 6,868 columns: every one of
 * the 4,091 Audit filings has four revenue components that sum exactly to its
 * printed total. Waivers tie through FY2003 and then break — from FY2004 about
 * 70% of waiver rows carry components summing to LESS than their own total
 * (1,423 rows in all). The totals stay good: Total Revenue - Expenditures =
 * Change in Fund Balance holds on all 6,868.
 *
 * So a row whose split does not tie is loaded with a ONE-NODE revenue tree
 * carrying the trustworthy total, not a four-way tree that would silently
 * under-report every category. `--strict-breakdown` skips those rows instead.
 *
 * ── ⚠ NO EXPENDITURE DRILL-DOWN AT ALL ─────────────────────────────────────
 *
 * "Expenditures" is a SINGLE figure for every government in every year. There
 * is no functional breakdown anywhere in this source, so the operating dataset
 * is always a one-node tree — the flat-source limitation recorded in
 * auto-memory reference_flat_source_icicle_limitation. Do not promise an
 * expenditure icicle from Nebraska.
 *
 * Usage:
 *   node scripts/loadNeApa.mjs --subtype "Counties" --fy 2011 --dry-run
 *   node scripts/loadNeApa.mjs --subtype "Cities and Villages" --all-years --dry-run
 *   node scripts/loadNeApa.mjs --subtype "Counties" --fy 2011 --entity "Adams County"
 */

import { parseArgs } from 'node:util';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { neApaMonthFor } from './lib/loaderFiscalCalendars.mjs';
import { ACCOUNTING_BASIS, BASIS } from './lib/budgetAxes.mjs';
import { SCOPE } from './lib/fundScope.mjs';
import {
  fetchExport, sourceUrlFor, centsToDollars,
  DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor, fundScopeFor, FIGURE_YEARS,
  REVENUE_LEAF_NAMES, isEmptyFiling,
} from './lib/neApaExport.mjs';
import { NE_APA_ENTITIES } from './data/neApaEntities.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';

export { DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor };

/**
 * The axis pair `treasury_sync_city_budget` keys on, alongside
 * (municipality, fiscal_year, dataset_type). Passed explicitly — the RPC does
 * NOT key on data_source, so omitting these asks for unknown/unknown and lets
 * an unrelated family collide onto the same row (auto-memory
 * project_sync_city_budget_not_source_safe).
 *
 * ⭐ basis = ACTUAL. Not a judgement call: the query is the APA's "Audit
 * (Actual) Data Query", every row is a filed actual, and the sibling `?budget=1`
 * form is where adopted budgets would live.
 *
 * ⚠⚠ fund_scope = UNKNOWN, AND THAT IS A MEASURED ANSWER RATHER THAN AN
 * UNEXAMINED DEFAULT. The obvious reading is all_funds — one revenue total, one
 * expenditure figure, no fund dimension anywhere in the export. It is wrong.
 * Measured on FY2011 against the separate "Cities and Villages - Utilities"
 * subtype:
 *
 *     Auburn (city)        $2,248,763   Auburn Board of Public Works  $8,159,353
 *     Wahoo (city)         $4,169,232   Wahoo Utilities               $8,065,293
 *     Hastings (city)     $30,236,780   Hastings Utilities           $77,561,416
 *
 * A city filing that INCLUDED its utility could not be a third the size of that
 * utility's own filing. So where a utility files separately, the municipal row
 * EXCLUDES it.
 *
 * ⚠ But only SIX governments file that separate return, while most Nebraska
 * villages run their own water, sewer or electric and file nothing separately —
 * so their utility activity is almost certainly INSIDE their single figure. The
 * scope therefore varies BY ENTITY: it is neither all_funds nor
 * total_governmental across the fleet, and no value in the enum describes
 * "governmental plus whatever proprietary was not filed elsewhere".
 *
 * `unknown` is the honest member, and it is not inert — SCOPE.UNKNOWN is in
 * NON_COMPARABLE_SCOPES, so TT will not silently compare a Nebraska figure
 * against a general-fund or total-governmental figure from another state.
 * Narrowing this needs a per-entity measurement against each government's own
 * audit, which is its own piece of work.
 */
export const NE_APA_BASIS = BASIS.ACTUAL;
/**
 * ⭐⭐⭐ REVISED 2026-12-11 — THIS IS NOW THE **MUNICIPAL AND TOWNSHIP** VALUE,
 * NOT THE ROUTE'S. Everything above is a MUNICIPAL argument: a city whose
 * separately-filed utility sits outside its figure. A county files no separate
 * utility return, so the argument never applied to the 2,046 county rows it
 * was deciding — they shared it only because they shared the municipal
 * `data_source` string.
 *
 * Counties are `total_governmental` on the FY2010/FY2011 overlap measurement:
 * 63 of 65 readable county-years tie the query figure TO THE CENT against the
 * county's own audit report. See `ne-apa-county-query-tg` in
 * scripts/data/fundScopeRegistry.mjs for the full evidence and its limits.
 *
 * ⚠ The loader no longer passes this constant. It calls `fundScopeFor(entity)`,
 * which must return exactly what the registry would stamp — `p_fund_scope` is
 * part of the write key, so a disagreement inserts a duplicate row rather than
 * updating the live one. Kept exported because the decision, and the municipal
 * reasoning above, is what the next person will come here to read.
 */
export const NE_APA_MUNICIPAL_FUND_SCOPE = SCOPE.UNKNOWN;

/**
 * ⚠⚠ accounting_basis = UNKNOWN FOR THIS ROUTE, AND IT MUST STAY THAT WAY.
 *
 * All 23,050 rows this loader has written carry `unknown`, and that is the
 * honest value rather than an unexamined one: the query publishes ONE revenue
 * figure and ONE expenditure figure per government-year with no basis column
 * anywhere in the export. The two FY2023 audits read so far (Alda, Shelton)
 * both print MODIFIED CASH BASIS, but two documents do not describe 1,075
 * governments, and the APA does not say which basis any given filer used.
 *
 * ⛔⛔ DO NOT BACKFILL THIS FROM THE FY2012+ PDF ROUTE. That route reads the
 * basis from each filing's own opinion and so knows it per document — see
 * `ACCOUNTING_BASIS_FOR` in scripts/lib/neAuditStatement.mjs, measured
 * 2026-12-06 over 1,018 born-digital county filings (933 CASH, 47 MODIFIED
 * CASH, 38 GAAP). Those are DIFFERENT DOCUMENTS from different years. A county
 * that declares modified cash in FY2015 says nothing about what it did in
 * FY2004, and ten counties are already known to CHANGE declared basis
 * mid-series (Box Butte, Sheridan, Dawes, Grant, Nance, Boyd, Perkins, Hooker,
 * Sherman, Cass). Carrying a basis backwards across that seam would be a claim
 * about a document nobody has read.
 *
 * ⚠ Not passed to the RPC because `treasury_sync_city_budget` has no
 * `p_accounting_basis` parameter — the axis is stamped from `data_source` by
 * ACCOUNTING_BASIS_REGISTRY. Declared here anyway so the decision is recorded
 * where the next person will look for it, exactly as NE_APA_MUNICIPAL_FUND_SCOPE is.
 */
export const NE_APA_ACCOUNTING_BASIS = ACCOUNTING_BASIS.UNKNOWN;

/**
 * The APA's own identity for a government, used as `sourceEntityKey` so a
 * re-spelling does not fork the entity.
 *
 * ⚠ (type, county, name) and not name alone: the export carries NO numeric
 * unit code, so this is the only stable identity available. County is part of
 * it because Nebraska reuses municipality names across county lines in other
 * sources even though the FY2001-FY2011 exports happen not to — measured, 530
 * municipalities and 530 distinct names, zero collisions, and townships carry
 * their county in the printed name already ("Adams Township Gage County").
 */
export function sourceEntityKeyFor(entity) {
  return `NE-APA-${entity.typeOfSubdivision}-${entity.county}-${entity.name}`;
}

/**
 * The revenue tree for one entity-year.
 *
 * ⚠⚠ Returns a ONE-NODE tree when the four components do not tie. Emitting the
 * four anyway would publish a drill-down that sums to less than the total shown
 * above it — the reader sees four categories that look complete and are not.
 * A single "Total Revenue/Receipts" node is less informative and true.
 *
 * ⚠ Zero-valued components are dropped from a tying tree, as every other TT
 * loader does; the node list is for display and a $0 line adds nothing. The
 * TOTAL is never derived from the surviving nodes — it is the publisher's own.
 */
export function revenueTreeFor(entity) {
  if (!entity.revenueBreakdownTies) {
    return {
      tree: [{ n: 'Total Revenue/Receipts', a: centsToDollars(entity.totalRevenue) }],
      total: centsToDollars(entity.totalRevenue),
      drillDown: false,
    };
  }
  const tree = entity.components
    .map((c) => ({ n: REVENUE_LEAF_NAMES[c.label], a: centsToDollars(c.cents) }))
    .filter((n) => n.a !== 0)
    .sort((a, b) => b.a - a.a);
  return { tree, total: centsToDollars(entity.totalRevenue), drillDown: true };
}

/** The operating tree — always one node; this source has no functional split. */
export function operatingTreeFor(entity) {
  return {
    tree: [{ n: 'Total Expenditures', a: centsToDollars(entity.expenditures) }],
    total: centsToDollars(entity.expenditures),
    drillDown: false,
  };
}

/**
 * The ONE identity that blocks a load, re-derived per row.
 *
 * ⚠ The revenue SPLIT is not in here — it is reported per row by
 * `revenueBreakdownTies` and handled by `revenueTreeFor`, because a broken
 * split is a known publisher defect affecting 21% of rows rather than a sign
 * the row was mis-read.
 *
 * ⭐⭐ NOR IS THE FUND-BALANCE ROLL-FORWARD, AND THAT IS A DELIBERATE DEMOTION.
 * `Beginning + Change = Ending` fails on ~63 of 6,868 measured columns (0.9%),
 * and inspecting them shows a publisher defect, not a mis-parse: FY2004 Bartley
 * and Edison print an Ending Fund Balance of 0 against six-figure beginning
 * balances, while Richland is out by 10 cents and Sumner by 60. Those are the
 * APA's own numbers being wrong or missing.
 *
 * ⚠⚠ GATE HARD ON WHAT YOU WRITE; RECORD WHAT YOU DO NOT. This loader writes
 * total revenue, the revenue split and total expenditures. It does not write
 * fund balances at all, so a broken roll-forward cannot corrupt a single
 * published figure — and blocking an entire state-year on it would be refusing
 * to load good revenue data because an unrelated column the reader will never
 * see does not add up. It is counted and reported instead, so the defect stays
 * visible rather than becoming invisible.
 *
 * What IS hard-gated is `Total Revenue - Expenditures = Change in Fund
 * Balance`, which held on all 6,868 measured columns and involves BOTH figures
 * this loader publishes — so a break there means a row really was mis-read.
 */
export function assertTies(entity) {
  const { totalRevenue: rev, expenditures: exp, changeInFundBalance: chg } = entity;
  if ([rev, exp, chg].every((v) => v != null) && rev - exp !== chg) {
    throw new Error(`TIE FAILURE ${entity.name} (${entity.county}) FY${entity.fiscalYear}: ` +
      `Total Revenue - Expenditures = ${centsToDollars(rev - exp)} but Change in Fund ` +
      `Balance is ${centsToDollars(chg)} — the row was mis-read or the export changed shape`);
  }
}

/**
 * The non-blocking roll-forward check. Returns a description when the
 * publisher's own fund balances do not roll forward, or null.
 */
export function fundBalanceDiscrepancy(entity) {
  const { changeInFundBalance: chg, beginningFundBalance: beg, endingFundBalance: end } = entity;
  if ([beg, chg, end].some((v) => v == null)) return null;
  if (beg + chg === end) return null;
  return `${entity.name} (${entity.county}) FY${entity.fiscalYear}: beginning ` +
    `${centsToDollars(beg)} + change ${centsToDollars(chg)} = ${centsToDollars(beg + chg)}, ` +
    `but ending is ${centsToDollars(end)}`;
}

// ── Database ────────────────────────────────────────────────────────────────

let _supabase = null;
export async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('Missing SUPABASE_SERVICE_KEY (set it in .env). Use --dry-run for a no-write parse.');
    process.exit(1);
  }
  _supabase = createClient(url, key);
  return _supabase;
}

/**
 * The TT name and entity_type for an APA export row, via the roster.
 *
 * ⭐⭐ KEYED ON THE APA's OWN TRIPLE, NOT THE PRINTED NAME. The roster stores
 * the CENSUS spelling, because that is where the legal class comes from — so
 * the APA's "DeWitt", "ONeill", "St Paul" and "Boelus" are seeded as
 * "De Witt", "O'Neill", "St. Paul" and "Howard City (Boelus)". Resolving by
 * printed name would miss every one of them.
 *
 * ⚠⚠ AND IT CARRIES THE entity_type, which the loader cannot otherwise know:
 * "Cities and Villages" is one subtype covering both classes. Guessing would
 * not mislabel a row, it would resolve against the WRONG GOVERNMENT or create
 * a second one.
 *
 * ⚠ Returns null for a row the roster does not carry, which the resolution
 * gate turns into a refusal — the correct outcome, loudly, before any write.
 */
export function rosterEntryFor(entity) {
  return ROSTER_BY_KEY.get(sourceEntityKeyFor(entity)) ?? null;
}

export const ROSTER_BY_KEY = new Map(NE_APA_ENTITIES.map((e) => [e.sourceEntityKey, e]));

/**
 * Resolve an already-seeded government. Deliberately does NOT create one.
 *
 * ⚠⚠ Entity creation belongs to the roster/seed step, not here, for a reason
 * specific to Nebraska: the APA publishes "Cities and Villages" as ONE subtype
 * and never says which a given government is. The city/village split comes from
 * the Census place file's NAME suffix. A municipality created here would have
 * to guess its own entity_type, and `treasury_ensure_municipality` keys on
 * (name, state, entity_type) — so a wrong guess does not mislabel a row, it
 * creates a SECOND government. See auto-memory reference_entity_type_declarations.
 */
export async function resolveMunicipality(supabase, { name, entityType }) {
  const { data, error } = await supabase
    .schema('treasury').from('municipalities')
    .select('id, name, state, entity_type, population')
    .eq('state', 'NE').eq('entity_type', entityType).ilike('name', name).maybeSingle();
  if (error) throw new Error(`Municipality lookup failed for ${name} (${entityType}): ${error.message}`);
  if (!data) {
    throw new Error(`"${name}, NE" (${entityType}) is not seeded — run the roster seeder first; ` +
      'this loader never creates municipalities');
  }
  return data;
}

/**
 * Never-overwrite pre-skip guard.
 *
 * ⚠⚠ `treasury_sync_city_budget` is NOT source-safe: it keys on
 * (municipality, fy, dataset) and will overwrite another publisher's row while
 * KEEPING the stale data_source label (auto-memory
 * project_sync_city_budget_not_source_safe). The refusal has to happen here,
 * before the call — the RPC will not do it.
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
  // ⚠ BOTH of this loader's own families count as "ours". A government whose
  // filing type changed between years (an Audit year after a Waiver year) must
  // not look like another publisher's row and get skipped.
  return existing.data_source && !DATA_SOURCE_NAMES.includes(existing.data_source)
    ? existing : null;
}

export async function importDataset(supabase, muni, entity, datasetType, built) {
  const conflict = await findConflictingBudget(supabase, muni.id, entity.fiscalYear, datasetType);
  if (conflict) {
    console.log(`    SKIP ${datasetType} FY${entity.fiscalYear} — existing "${conflict.data_source}" ` +
      'data preserved (never-overwrite)');
    return { skipped: true };
  }
  const src = sourceUrlFor(entity);
  const dataSource = dataSourceFor(entity);
  // ⚠⚠ `data` is LOAD-BEARING: this RPC reports refusal INSIDE a successful
  // call, so `{ error }` alone reads a refused write as a success.
  const { data, error } = await supabase.rpc('treasury_sync_city_budget', {
    p_municipality_id:  muni.id,
    p_fiscal_year:      entity.fiscalYear,
    p_dataset_type:     datasetType,
    p_total:            built.total,
    p_tree:             built.tree,
    p_row_count:        built.tree.length,
    p_data_source_name: dataSource,
    p_source_url:       src.url,
    p_source_date:      sourceDateFor(entity, muni.entity_type),
    p_fiscal_year_start_month: neApaMonthFor({ entity_type: muni.entity_type, name: muni.name }),
    // ⛔⛔⛔ PER ENTITY, NEVER THE CONSTANT. `p_fund_scope` is part of the write
    // key, so passing `unknown` for a county the registry stamps
    // `total_governmental` would not update that county's live row — it would
    // insert a SECOND one and double the county. See `fundScopeFor`.
    p_fund_scope:       fundScopeFor(entity),
    p_basis:            NE_APA_BASIS,
  });
  if (error) throw new Error(`RPC error (${datasetType} FY${entity.fiscalYear}): ${error.message}`);
  const outcome = classifySyncResult(data);
  if (!outcome.ok) throw new Error(`RPC refused (${datasetType} FY${entity.fiscalYear}): ${outcome.message}`);
  return { skipped: false, cited: src.cited };
}

/**
 * The period the row describes — the last day of that government's fiscal
 * year, not today. Derived from the same evidenced calendar the RPC is told
 * about, so the two cannot drift.
 */
export function sourceDateFor(entity, entityType) {
  const startMonth = neApaMonthFor({ entity_type: entityType, name: entity.name });
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastDay = new Date(Date.UTC(entity.fiscalYear, endMonth, 0)).getUTCDate();
  return `${entity.fiscalYear}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

// ── CLI ─────────────────────────────────────────────────────────────────────

async function main() {
  const { values: opts } = parseArgs({
    options: {
      subtype:             { type: 'string' },
      fy:                  { type: 'string' },
      'all-years':         { type: 'boolean', default: false },
      entity:              { type: 'string' },
      'strict-breakdown':  { type: 'boolean', default: false },
      'dry-run':           { type: 'boolean', default: false },
      quiet:               { type: 'boolean', default: false },
    },
    strict: false,
  });

  if (!opts.subtype || (!opts.fy && !opts['all-years'])) {
    console.error('Usage: --subtype "<Counties|Cities and Villages|Townships>" ' +
      '(--fy <YYYY> | --all-years) [--entity <name>] [--strict-breakdown] [--dry-run]');
    process.exit(2);
  }
  const years = opts['all-years']
    ? Array.from({ length: FIGURE_YEARS.last - FIGURE_YEARS.first + 1 },
                 (_, i) => FIGURE_YEARS.first + i)
    : [Number(opts.fy)];

  for (const y of years) {
    if (y < FIGURE_YEARS.first || y > FIGURE_YEARS.last) {
      console.error(
        `FY${y} is outside the window this source carries figures for ` +
        `(FY${FIGURE_YEARS.first}-FY${FIGURE_YEARS.last}).\n` +
        '  FY2012+ returns \'*\' in every financial cell — the numbers are only in the ' +
        'audit PDFs.\n  FY2000 returns a third of the state.');
      process.exit(2);
    }
  }

  console.log(`NE APA loader — "${opts.subtype}", FY${years[0]}` +
    `${years.length > 1 ? `-FY${years[years.length - 1]}` : ''}` +
    `${opts['dry-run'] ? ' (dry-run)' : ''}`);
  console.log('Basis:  cash / modified cash · ACTUAL · fund scope UNKNOWN (excludes a ' +
    'separately-filed utility) · audits AND waivers\n');

  const supabase = opts['dry-run'] ? null : await getSupabase();
  let wrote = 0, skipped = 0, flat = 0, citedReport = 0, citedDataset = 0;
  const rollForwardDefects = [];
  const emptyFilings = [];

  for (const fiscalYear of years) {
    const { entities, duplicatesResolved } = await fetchExport({ subtype: opts.subtype, fiscalYear });
    let rows = entities;
    if (opts.entity) {
      rows = rows.filter((e) => e.name.toLowerCase() === opts.entity.toLowerCase());
      if (!rows.length) {
        console.error(`"${opts.entity}" not found in "${opts.subtype}" FY${fiscalYear}`);
        process.exit(1);
      }
    }

    // ── Parse and validate EVERYTHING before writing any of it ─────────────
    const parsed = [];
    const failures = [];
    for (const e of rows) {
      try {
        if (e.totalRevenue == null || e.expenditures == null) {
          throw new Error(`${e.name} (${e.county}) FY${fiscalYear}: figures suppressed ('*')`);
        }
        // ⚠⚠⚠ An all-zero row is a NON-FILING, not a $0 government — see
        // isEmptyFiling. Skipped BEFORE the tie gate, because 0 == 0+0+0+0
        // ties perfectly and would wave it straight through.
        if (isEmptyFiling(e)) { emptyFilings.push(`${e.name} (${e.county}) FY${fiscalYear}`); continue; }
        assertTies(e);
        const defect = fundBalanceDiscrepancy(e);
        if (defect) rollForwardDefects.push(defect);
        if (opts['strict-breakdown'] && !e.revenueBreakdownTies) continue;
        parsed.push(e);
      } catch (err) {
        failures.push(err.message);
        console.error(`  FAIL ${err.message}`);
      }
    }
    if (failures.length) {
      console.error(`\n${failures.length} row(s) failed in FY${fiscalYear} — refusing to load ` +
        'anything until these are understood.');
      process.exit(1);
    }

    const noDrill = parsed.filter((e) => !e.revenueBreakdownTies).length;
    flat += noDrill;
    for (const e of parsed) {
      const src = sourceUrlFor(e);
      if (src.cited === 'report') citedReport++; else citedDataset++;
    }
    if (duplicatesResolved.length) {
      console.log(`  FY${fiscalYear}: resolved ${duplicatesResolved.length} duplicate column(s): ` +
        duplicatesResolved.map((d) => d.key).join(', '));
    }
    console.log(`  FY${fiscalYear}: ${parsed.length} entities · ${parsed.length - noDrill} with a ` +
      `4-way revenue split · ${noDrill} total-only`);

    if (opts['dry-run']) {
      if (!opts.quiet && parsed.length <= 8) {
        for (const e of parsed) {
          const r = revenueTreeFor(e);
          console.log(`    ${e.name} (${e.county}) [${e.filingType}] ` +
            `rev $${r.total.toLocaleString()} across ${r.tree.length} ` +
            `· exp $${centsToDollars(e.expenditures).toLocaleString()} ` +
            `· cites ${sourceUrlFor(e).cited}`);
        }
      }
      continue;
    }

    // Resolve every entity before writing any of them — all, or none.
    const resolved = [];
    const unresolved = [];
    for (const e of parsed) {
      const entry = rosterEntryFor(e);
      if (!entry) {
        unresolved.push(`${e.name} (${e.county}): not in the roster — rebuild it with ` +
          'scripts/buildNeApaRoster.mjs, which is what assigns city vs village');
        continue;
      }
      try {
        resolved.push({
          entity: e,
          muni: await resolveMunicipality(supabase,
            { name: entry.name, entityType: entry.entityType }),
        });
      } catch (err) {
        unresolved.push(`${e.name} (${e.county}) -> "${entry.name}": ${err.message}`);
      }
    }
    if (unresolved.length) {
      console.error(`\n${unresolved.length} of ${parsed.length} entities could not be resolved — ` +
        'refusing to write a partial load:');
      unresolved.slice(0, 20).forEach((u) => console.error(`  ✗ ${u}`));
      if (unresolved.length > 20) console.error(`  … and ${unresolved.length - 20} more`);
      process.exit(1);
    }

    // ⛔ Ask the gate's question before writing any of this year. Built from
    // the SAME `dataSourceFor` importDataset passes to the RPC, over exactly
    // the entities that resolved — the ones that will actually be written.
    // ⚠ `supabase` is null on a dry run; the preflight then says the mirror
    // was not checked rather than claiming to have asked the gate.
    // See scripts/lib/registeredFamilies.mjs.
    const families = [...new Set(resolved.map(({ entity }) => dataSourceFor(entity)))];
    if (!(await preflightFamilies(supabase, families))) process.exit(1);

    for (const { entity, muni } of resolved) {
      const rev = await importDataset(supabase, muni, entity, 'revenue', revenueTreeFor(entity));
      const op = await importDataset(supabase, muni, entity, 'operating', operatingTreeFor(entity));
      for (const r of [rev, op]) { if (r.skipped) skipped++; else wrote++; }
    }
  }

  // ⚠ "filed document", not "audit report": a township's is usually its budget
  // filing (the APA's waiver letter bundled with the Nebraska budget form,
  // whose prior-year actual column is the figure published here), not an audit.
  // See sourceUrlFor in lib/neApaExport.mjs.
  console.log(`\n${opts['dry-run'] ? '[dry-run] ' : ''}Citation: ${citedReport} row(s) cite their own ` +
    `filed document, ${citedDataset} cite the dataset (nothing was filed/posted for those years).`);
  console.log(`${flat} entity-year(s) carry a total-only revenue tree (publisher's split does not tie).`);
  if (emptyFilings.length) {
    console.log(`${emptyFilings.length} entity-year(s) SKIPPED as non-filings — every financial ` +
      'field zero, which is the publisher’s placeholder for nothing filed, not a $0 government.');
  }
  if (rollForwardDefects.length) {
    console.log(`\n⚠ ${rollForwardDefects.length} entity-year(s) have fund balances that do not ` +
      'roll forward in the SOURCE. No fund balance is loaded, so no published figure is ' +
      'affected — listed so the publisher defect stays visible:');
    rollForwardDefects.slice(0, 10).forEach((d) => console.log(`    ${d}`));
    if (rollForwardDefects.length > 10) {
      console.log(`    … and ${rollForwardDefects.length - 10} more`);
    }
  }
  if (!opts['dry-run']) {
    console.log(`Done. ${wrote} dataset(s) written, ${skipped} skipped by the never-overwrite guard.`);
  }
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

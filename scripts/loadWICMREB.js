/**
 * Wisconsin DOR CMREB Loader — County and Municipal Revenues and Expenditures
 *
 * Loads revenue-by-source + expenditure-by-function for any Wisconsin
 * municipality or county from the statewide DOR workbook (Bulletin 124).
 *
 * Source: https://www.revenue.wi.gov/SLFReportscotvc/CMREB<YYYY>.xlsx
 *   Free, no auth. One workbook per CALENDAR year (CY2020-CY2024 published).
 *   Four sheets — Cities (190), Villages (417), Towns (1,242), Counties (72).
 *   Flat layout: one row per municipality, categories as COLUMNS.
 *
 * Basis (MAD-06 — state it, never imply otherwise):
 *   - UNAUDITED. These are self-reported Municipal Financial Report (MFR)
 *     filings. The bulletin says so outright: "CMRE data is unaudited."
 *   - ALL GOVERNMENTAL FUNDS — general + capital projects + special revenue +
 *     debt service. NOT General-Fund-only; the source does not separate the GF.
 *     This differs from TT's Tucson/Pima/Oregon cities, which are GF basis.
 *   - CALENDAR YEAR. CY2024 = FY2024, no fiscal-year-end ambiguity.
 *   - Enterprise/internal-service funds are EXCLUDED (they appear as separate
 *     "Propriety Funds" context columns, which this loader does not load).
 *   - Each activity line already INCLUDES capital outlay, so a CMREB function is
 *     not comparable to the same-named function in a city ACFR. See
 *     .planning/phases/135-recon-loader/135-RECON.md.
 *
 * ⭐ CLASSIFIED 2026-12-16 — every claim above is now corroborated from the
 *   publisher's own Bulletin No. 124 and the Form A / C / CT instructions, and
 *   recorded as a registry entry rather than a comment:
 *   total_governmental / actual / self_reported_unaudited, defined once in
 *   scripts/data/wiDorFamilies.mjs and shared by all three axis registries.
 *   ⛔ accounting_basis stays `unknown` ON PURPOSE: counties are flatly modified
 *   accrual, but cities/villages/towns each choose cash or modified accrual and
 *   the bulletin does not record which. See SCOPE-01-RECON.md Task 16.
 *
 * Modelled on scripts/loadOhioAOS.js (same shape of source: statewide XLSX, flat
 * category columns, one row per entity), including its D-04b decision to EXCLUDE
 * Other Financing Sources/Uses — for WI those are "proceeds of long-term debt,
 * inter-fund transfers, proceeds of refunding bonds, and sales of major general
 * fixed assets", which would double-count against the actual revenue/spend.
 *
 * Usage:
 *   node scripts/loadWICMREB.js --file CMREB2024.xlsx --fy 2024 --municipality Madison --dry-run
 *   node scripts/loadWICMREB.js --file CMREB2024.xlsx --fy 2024 --municipality Dane --entity-type county --dry-run
 *   node scripts/loadWICMREB.js --file CMREB2024.xlsx --fy 2024 --all --entity-type city --dry-run
 */

import { parseArgs } from 'node:util';
import { monthForSource } from './lib/loaderFiscalCalendars.mjs';
import ExcelJS from 'exceljs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';
import { WI_STATEWIDE_ENTITIES } from './data/wiStatewideEntities.mjs';
import { WI_DOR_CMREB_FAMILY } from './data/wiDorFamilies.mjs';

export const DATA_SOURCE_NAME =
  'Wisconsin DOR County and Municipal Revenues and Expenditures (unaudited MFR)';

export const SHEET_FOR_ENTITY = {
  city: 'Cities',
  village: 'Villages',
  town: 'Towns',
  county: 'Counties',
};

// ── ⚠⚠ DOR RETIRED THE OLDER BULLETINS — REPAIRED 2026-11-10 ─────────────────
//
// The template below still holds for the years DOR currently publishes, but it
// is no longer true for all of them. CMREB2020/2021/2022.xlsx now 404 — asked
// with HEAD *and* a real GET, per #376, so this is not the HEAD-404 defect.
//
// The publisher is UP, the folder still serves, and FY2023/FY2024 answer 200
// `application/vnd.openxmlformats-...sheet` from exactly this template. What
// changed is the CATALOGUE: the DOR's own CMRE page
// (Pages/Report/county-municipal-revenues-expenditures.aspx) lists FY2023 and
// FY2024 and nothing else. No live filename variant exists — lower-case, .xls,
// .pdf, CMREB20, CMREB_2020 and 2020CMREB were each probed and all 404.
//
// ⭐⭐⭐ THE THREE ARCHIVED WORKBOOKS WERE NOT MERELY "REACHABLE" — THEY WERE
// RE-DERIVED. scripts/rederiveWICMREB.py reads the workbook with a different
// language and a different XLSX reader, rebuilds the column groupings from the
// sheet's own printed subtotals, pulls what production holds over PostgREST and
// diffs every category. Run against these captures:
//
//     rows compared: 20/20
//     ALL CHECKS PASS — every re-derived figure ties to production at exactly $0
//
// That is a stronger statement than any of the #374–#378 repairs could make
// about a PDF: not "this document contains our number" but "this workbook
// regenerates every one of our numbers, category by category, at $0 delta".
const RETIRED_BY_PUBLISHER = Object.freeze({
  // DOR no longer publishes these; the capture is of DOR's own file at DOR's
  // own URL. ⚠ web.archive.org rate-limits, so these probe 429 (`unreachable`)
  // rather than green — honest, and better than `dead`, which would demand a
  // repair that cannot be performed.
  2020: 'https://web.archive.org/web/20250413192241id_/https://www.revenue.wi.gov/SLFReportscotvc/CMREB2020.xlsx',
  2021: 'https://web.archive.org/web/20250414194705id_/https://www.revenue.wi.gov/SLFReportscotvc/CMREB2021.xlsx',
  2022: 'https://web.archive.org/web/20250415104738id_/https://www.revenue.wi.gov/SLFReportscotvc/CMREB2022.xlsx',
});

export function sourceUrlForYear(fiscalYear) {
  const retired = RETIRED_BY_PUBLISHER[Number(fiscalYear)];
  if (retired) return retired;
  // Upper-case CMREB for the XLSX; the PDF bulletin is lower-case. Both verified 200.
  return `https://www.revenue.wi.gov/SLFReportscotvc/CMREB${fiscalYear}.xlsx`;
}

// ── Column map, BY HEADER NAME ────────────────────────────────────────────────
// Resolved by name, never by index: if DOR reorders or renames a column, the
// header assertion below fails loudly instead of silently loading the wrong
// figures. Names are reproduced EXACTLY as published, including the source's own
// typos ("Maintainence", "Road- Related", "Propriety") — do not tidy them.

const REV_TAX = ['General Property Taxes', 'Tax Increments', 'InLieu of Taxes', 'Other Taxes'];
const REV_INTERGOV = ['Federal Aids', 'State Shared Revenues', 'State Highway Aids',
  'All Other State Aids', 'Other Local Govt Aids'];
// These four look like they belong to "Total Miscellaneous Revenues" from their
// position, but they DO NOT — see REV_MISC.
const REV_DIRECT = ['Licenses and Permits', 'Fines, Forfeits and Penalties',
  'Public Charges for Services', 'Intergovernmental Charges for Services'];
// "Total Miscellaneous Revenues" is NARROWER than its column position implies: it
// sums only these two. Getting this wrong produces equal-and-opposite deltas
// (±$56,381,522 on Madison CY2024) that read as two broken subtotals but are one
// bad grouping. The bulletin's §III.B.8 confirms: "Total Miscellaneous Revenues -
// sum of the two lines above."
const REV_MISC = ['Interest Income', 'Other Revenues'];

const EXP_FUNCTIONS = ['General Government', 'Law Enforcement', 'Fire', 'Ambulance',
  'Other Public Safety', 'Highway Maintainence and Administration', 'Highway Construction',
  'Road- Related Facilities', 'Other Transportation', 'Solid Waste Collection and Disposal',
  'Other Sanitation', 'Health and Human Services', 'Culture and Education',
  'Parks and Recreation', 'Conservation and Development', 'All Other Expenditures'];
const EXP_DEBT = ['Debt Service - Principal Interest', 'Debt Service - Fiscal Changes'];

// Revenue tree leaves, in published order. Special Assessments sits between the
// tax block and the intergovernmental block and is its own leaf.
export const REVENUE_LEAVES = [
  ...REV_TAX, 'Special Assessments', ...REV_INTERGOV, ...REV_DIRECT, ...REV_MISC,
];
// Expenditure tree leaves = the 16 activity functions + the 2 debt-service lines.
// Debt service is included, matching loadOhioAOS.js D-02.
export const EXPENDITURE_LEAVES = [...EXP_FUNCTIONS, ...EXP_DEBT];

const REVENUE_TOTAL_COL     = 'Subtotal-General Revenues';
const EXPENDITURE_TOTAL_COL = 'Sub-total Expenditure';

const IDENTITY_COLS = ['CountyCode', 'MuniCode', 'MuniTypeCode', 'CountyName',
  'Municipality', 'Population'];
const SUBTOTAL_COLS = ['Total Taxes', 'Total Inter Government Revenues',
  'Total Miscellaneous Revenues', 'Subtotal-General Revenues',
  'Total Revenue and Other Financing Sources', 'Sub-total Operation and Capital Expenditure',
  'Total Debt Service', 'Sub-total Expenditure', 'Total Expenditures and Other Financing Uses'];
const EXCLUDED_COLS = ['Other Financing Sources', 'Other Financing Uses',
  'Total General Obligation Debt', 'Propriety Funds - Revenues', 'Propriety Funds - Expenses'];

const ALL_EXPECTED = [...IDENTITY_COLS, ...REVENUE_LEAVES, ...EXPENDITURE_LEAVES,
  ...SUBTOTAL_COLS, ...EXCLUDED_COLS];

// ── Source-rounding registry ──────────────────────────────────────────────────
// {"<mode>|<fy>|<municipality>": exact_delta} for entity-years where the SOURCE's
// own printed subtotal disagrees with the sum of its own printed components.
//
// EMPTY, and that is a finding rather than an oversight: all nine identities were
// re-derived for every row of every sheet in all five published years —
// 9,608 rows × 9 = 86,472 checks, zero failures (2026-07-27). The registry exists
// so a future year that drifts is handled the same exact-delta way as
// CityConfig.source_rounding in lib/acfrGF.py and SOURCE_ROUNDING in
// extractGresham.py — deliberately NOT a tolerance, which would let a real
// mis-parse through.
export const SOURCE_ROUNDING = {};

// ── Cell helpers (same semantics as loadOhioAOS.js) ───────────────────────────
export function cellNum(cell) {
  if (cell == null) return NaN;
  const v = cell.value;
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v === 'object') {
    if (typeof v.result === 'number') return v.result;
    return NaN;
  }
  const n = Number(String(v).replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : NaN;
}

export function cellText(cell) {
  if (cell == null) return '';
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
    if (v.text != null) return String(v.text).replace(/\s+/g, ' ').trim();
    if (v.result != null) return String(v.result).replace(/\s+/g, ' ').trim();
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

// ── Sheet access ──────────────────────────────────────────────────────────────
export function sheetFor(workbook, entityType) {
  const name = SHEET_FOR_ENTITY[entityType];
  if (!name) throw new Error(`Unknown entity type "${entityType}" (expected one of ${Object.keys(SHEET_FOR_ENTITY).join(', ')})`);
  const ws = workbook.getWorksheet(name);
  if (!ws) throw new Error(`Workbook has no "${name}" sheet — is this a CMREB workbook?`);
  return ws;
}

/** Map header text -> 1-indexed column. Asserts every expected column is present. */
export function headerMap(ws) {
  const map = new Map();
  const header = ws.getRow(1);
  header.eachCell({ includeEmpty: false }, (cell, col) => {
    const t = cellText(cell);
    if (t) map.set(t, col);
  });
  const missing = ALL_EXPECTED.filter((h) => !map.has(h));
  if (missing.length) {
    throw new Error(
      `CMREB layout changed — ${missing.length} expected column(s) not found on sheet "${ws.name}": ` +
      `${missing.join(' | ')}. Re-probe the workbook before loading; do NOT load by index.`);
  }
  return map;
}

/**
 * Every real data row on the sheet.
 * Filters on a non-empty Municipality cell: ExcelJS/openpyxl both report an
 * inflated row count for these workbooks (openpyxl claims max_row 1,851 for a
 * 190-row Cities sheet), so trailing blank padding must be dropped explicitly.
 */
export function dataRows(ws, cols) {
  const out = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    if (cellText(row.getCell(cols.get('Municipality')))) out.push(row);
  }
  return out;
}

export function findRow(ws, cols, municipality) {
  const want = municipality.trim().toUpperCase();
  const hits = dataRows(ws, cols).filter(
    (r) => cellText(r.getCell(cols.get('Municipality'))).toUpperCase() === want);
  if (!hits.length) throw new Error(`"${municipality}" not found on sheet "${ws.name}"`);
  if (hits.length > 1) {
    // Wisconsin reuses names across county lines (e.g. several towns share a name).
    const counties = hits.map((r) => cellText(r.getCell(cols.get('CountyName')))).join(', ');
    throw new Error(
      `"${municipality}" is ambiguous on sheet "${ws.name}" — ${hits.length} rows ` +
      `(counties: ${counties}). Disambiguate with --county.`);
  }
  return hits[0];
}

export function findRowInCounty(ws, cols, municipality, county) {
  const want = municipality.trim().toUpperCase();
  const wantCounty = county.trim().toUpperCase();
  const hit = dataRows(ws, cols).find(
    (r) => cellText(r.getCell(cols.get('Municipality'))).toUpperCase() === want &&
           cellText(r.getCell(cols.get('CountyName'))).toUpperCase() === wantCounty);
  if (!hit) throw new Error(`"${municipality}" not found in ${county} County on sheet "${ws.name}"`);
  return hit;
}

// ── Tie gate ──────────────────────────────────────────────────────────────────
/**
 * The nine identities the workbook asserts about itself. Each printed subtotal is
 * re-derived from its own components; any mismatch means the row was mis-read or
 * the source changed shape, and the load must not proceed.
 */
export function identities(get) {
  return [
    ['Total Taxes', REV_TAX.reduce((s, c) => s + get(c), 0), get('Total Taxes')],
    ['Total Inter Government Revenues',
      REV_INTERGOV.reduce((s, c) => s + get(c), 0), get('Total Inter Government Revenues')],
    ['Total Miscellaneous Revenues',
      REV_MISC.reduce((s, c) => s + get(c), 0), get('Total Miscellaneous Revenues')],
    ['Subtotal-General Revenues',
      get('Total Taxes') + get('Special Assessments') + get('Total Inter Government Revenues')
      + REV_DIRECT.reduce((s, c) => s + get(c), 0) + get('Total Miscellaneous Revenues'),
      get('Subtotal-General Revenues')],
    ['Total Revenue and Other Financing Sources',
      get('Subtotal-General Revenues') + get('Other Financing Sources'),
      get('Total Revenue and Other Financing Sources')],
    ['Sub-total Operation and Capital Expenditure',
      EXP_FUNCTIONS.reduce((s, c) => s + get(c), 0),
      get('Sub-total Operation and Capital Expenditure')],
    ['Total Debt Service', EXP_DEBT.reduce((s, c) => s + get(c), 0), get('Total Debt Service')],
    ['Sub-total Expenditure',
      get('Sub-total Operation and Capital Expenditure') + get('Total Debt Service'),
      get('Sub-total Expenditure')],
    ['Total Expenditures and Other Financing Uses',
      get('Sub-total Expenditure') + get('Other Financing Uses'),
      get('Total Expenditures and Other Financing Uses')],
  ];
}

/**
 * Throws unless every identity holds. A delta registered in SOURCE_ROUNDING is
 * accepted only on an EXACT match.
 */
export function assertTies(get, { municipality, fiscalYear }) {
  const failures = [];
  for (const [name, computed, printed] of identities(get)) {
    const delta = computed - printed;
    if (delta === 0) continue;
    const key = `${name}|${fiscalYear}|${municipality}`;
    const accepted = SOURCE_ROUNDING[key];
    if (accepted !== undefined && accepted === delta) {
      console.warn(`  NOTE ${municipality} CY${fiscalYear}: "${name}" printed ${printed.toLocaleString()} ` +
        `vs components ${computed.toLocaleString()} (${delta > 0 ? '+' : ''}${delta.toLocaleString()}) ` +
        `— registered source discrepancy, using the component sum.`);
      continue;
    }
    failures.push(`"${name}": components ${computed.toLocaleString()} vs printed ` +
      `${printed.toLocaleString()} (delta ${delta.toLocaleString()})`);
  }
  if (failures.length) {
    throw new Error(
      `TIE FAILURE ${municipality} CY${fiscalYear} — ${failures.length} of 9 identities broken:\n    ` +
      failures.join('\n    '));
  }
}

// ── Trees ─────────────────────────────────────────────────────────────────────
function buildTree(get, leaves, totalCol) {
  const tree = leaves
    .map((n) => ({ n, a: get(n) }))
    .filter((x) => x.a !== 0)
    .sort((x, y) => y.a - x.a);
  return { tree, total: get(totalCol) };
}

/**
 * Parse one municipality row into both trees. Runs the tie gate first — nothing
 * is returned from a row that does not tie.
 */
export function readEntity(ws, cols, row, fiscalYear) {
  const municipality = cellText(row.getCell(cols.get('Municipality')));
  const get = (name) => {
    const v = cellNum(row.getCell(cols.get(name)));
    return Number.isFinite(v) ? v : 0;
  };
  assertTies(get, { municipality, fiscalYear });

  const revenue     = buildTree(get, REVENUE_LEAVES, REVENUE_TOTAL_COL);
  const expenditure = buildTree(get, EXPENDITURE_LEAVES, EXPENDITURE_TOTAL_COL);

  // Belt-and-braces: the loaded leaves must themselves sum to the total we emit.
  // The identities above already prove this, but they prove it about the SOURCE;
  // this proves it about what we are about to write.
  for (const [label, built] of [['revenue', revenue], ['expenditure', expenditure]]) {
    const sum = built.tree.reduce((s, n) => s + n.a, 0);
    if (sum !== built.total) {
      throw new Error(`${municipality} CY${fiscalYear} ${label}: loaded leaves sum ` +
        `${sum.toLocaleString()} but total is ${built.total.toLocaleString()} ` +
        `(delta ${(sum - built.total).toLocaleString()})`);
    }
  }

  return {
    municipality,
    // ⭐ The DOR's own municipality code, and the only stable identity here.
    // `municipality` is NOT stable across years: DOR re-spelled WI-DOR-37-151
    // from "Marathon" to "Marathon City" between CY2023 and CY2024. Resolving
    // by name alone made CY2020-CY2023 unresolvable against the seeded entity.
    sourceEntityKey: `WI-DOR-${cellNum(row.getCell(cols.get('CountyCode')))}-${cellNum(row.getCell(cols.get('MuniCode')))}`,
    county:     cellText(row.getCell(cols.get('CountyName'))),
    population: get('Population'),
    fiscalYear,
    revenue,
    expenditure,
  };
}

// ── Database (Phase 136 / MAD-05, MAD-06) ─────────────────────────────────────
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
 * Resolve an already-seeded municipality. Deliberately does NOT create one:
 * seedWisconsinMadison.js owns municipality creation, because a row created here
 * would miss the county link and could land with the wrong entity_type. Qualified
 * by name + state + entity_type — the database already holds "Madison" (MN),
 * "Madison County" (OH) and "Madison County" (VA), so a bare name match is wrong.
 */
export async function resolveMunicipality(supabase, name, entityType) {
  const { data, error } = await supabase
    .schema('treasury').from('municipalities')
    .select('id, name, state, entity_type, population')
    .eq('state', 'WI').eq('entity_type', entityType).ilike('name', name).maybeSingle();
  if (error) throw new Error(`Municipality lookup failed for ${name} (${entityType}): ${error.message}`);
  if (!data) {
    throw new Error(`"${name}, WI" (${entityType}) is not seeded. ` +
      `Run scripts/seedWisconsinMadison.js first — this loader never creates municipalities.`);
  }
  return data;
}

/**
 * Never-overwrite pre-skip guard. treasury_sync_city_budget itself is NOT
 * source-safe (auto-memory project_sync_city_budget_not_source_safe: it
 * overwrites an existing (muni, fy, dataset) row and keeps the stale
 * data_source label), so the refusal has to happen here, before the call.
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
  return existing.data_source && existing.data_source !== DATA_SOURCE_NAME ? existing : null;
}

export async function importDataset(supabase, municipalityId, fiscalYear, datasetType,
                                    tree, total, sourceUrl, sourceDate) {
  const conflict = await findConflictingBudget(supabase, municipalityId, fiscalYear, datasetType);
  if (conflict) {
    console.log(`    SKIP ${datasetType} CY${fiscalYear} — existing "${conflict.data_source}" ` +
      `data preserved (never-overwrite)`);
    return { skipped: true };
  }
  // ⚠⚠ `data` IS LOAD-BEARING — it carries the RPC's own refusal. Destructuring
  // only `{ error }` here (as this did from #317 until the statewide sweep) left
  // `classifySyncResult(data)` below reading an undeclared binding, so EVERY
  // non-dry-run write threw `ReferenceError: data is not defined` before it could
  // write. It went unnoticed because the two entities WI had were loaded before
  // #317 and nothing has written since. See the regression test in
  // loadWICMREB.test.mjs — the dry-run path cannot catch this.
  const { data, error } = await supabase.rpc('treasury_sync_city_budget', {
    p_municipality_id:  municipalityId,
    p_fiscal_year:      fiscalYear,
    p_dataset_type:     datasetType,
    p_total:            total,
    p_tree:             tree,
    p_row_count:        tree.length,
    p_data_source_name: DATA_SOURCE_NAME,
    p_source_url:       sourceUrl,
    p_source_date:      sourceDate,
    // ⛔⛔ THE AXIS PAIR IS IN THE RPC'S LOOKUP KEY, AND OMITTING IT BECAME A
    // DUPLICATE-GENERATOR THE MOMENT THIS FAMILY WAS CLASSIFIED. The lookup is
    // (municipality_id, fiscal_year, dataset_type, fund_scope, basis), and both
    // axis params DEFAULT to 'unknown'. This loader passed neither from the
    // #317 load until 2026-12-16, which was correct while all 19,212 rows sat
    // at unknown/unknown — and would have silently INSERTED a second copy of
    // every one of them on the next run once the stampers moved them.
    //
    // ⚠ The rule is "pass exactly what the family's rows carry", so these two
    // must stay equal to WI_DOR_CMREB_FAMILY's own scope and basis. They are
    // read from it rather than typed, and tests/syncCityBudgetAxisKey.test.mjs
    // now lists this loader under REQUIRED instead of EXEMPT.
    p_fund_scope:       WI_DOR_CMREB_FAMILY.scope,
    p_basis:            WI_DOR_CMREB_FAMILY.basis,
    // Wisconsin municipalities run the calendar year (MAD-06). This loader used
    // to post-stamp the column to work around the RPC's hardcoded 7; the RPC is
    // now told directly, and that stamp becomes a no-op assertion rather than a
    // correction.
    p_fiscal_year_start_month: monthForSource(DATA_SOURCE_NAME),
  });
  if (error) throw new Error(`RPC error (${datasetType} CY${fiscalYear}): ${error.message}`);
  // ⚠⚠ The transport error is not the refusal — see lib/rpcResult.mjs.
  const outcome = classifySyncResult(data);
  if (!outcome.ok) throw new Error(`RPC refused (${datasetType} CY${fiscalYear}): ${outcome.message}`);

  // MAD-06: Wisconsin municipalities run on a CALENDAR year, so the fiscal year
  // starts in January. The RPC does not take this, and the column's dominant
  // value across the table is 7 (Jul-Jun), which would be wrong here and would
  // mislabel every period. Set it explicitly rather than inheriting a default.
  const { error: fyErr } = await supabase
    .schema('treasury').from('budgets')
    .update({ fiscal_year_start_month: 1 })
    .eq('municipality_id', municipalityId).eq('fiscal_year', fiscalYear)
    .eq('dataset_type', datasetType);
  if (fyErr) throw new Error(`Calendar-year stamp failed (${datasetType} CY${fiscalYear}): ${fyErr.message}`);

  return { skipped: false };
}

/** Write one entity-year: revenue + operating. */
export async function importEntityYear(supabase, entity, entityType, sourceDate) {
  const muni = await resolveMunicipality(supabase, entity.municipality, entityType);
  const sourceUrl = sourceUrlForYear(entity.fiscalYear);
  const rev = await importDataset(supabase, muni.id, entity.fiscalYear, 'revenue',
    entity.revenue.tree, entity.revenue.total, sourceUrl, sourceDate);
  const exp = await importDataset(supabase, muni.id, entity.fiscalYear, 'operating',
    entity.expenditure.tree, entity.expenditure.total, sourceUrl, sourceDate);
  return { municipalityId: muni.id, revenue: rev, operating: exp };
}

// ── CLI ───────────────────────────────────────────────────────────────────────
async function main() {
  const { values: opts } = parseArgs({
    options: {
      file:            { type: 'string' },
      fy:              { type: 'string' },
      municipality:    { type: 'string' },
      county:          { type: 'string' },
      'entity-type':   { type: 'string', default: 'city' },
      'db-name':       { type: 'string' },
      all:             { type: 'boolean', default: false },
      'dry-run':       { type: 'boolean', default: false },
      quiet:           { type: 'boolean', default: false },
    },
    strict: false,
  });

  if (!opts.file || !opts.fy) {
    console.error('Usage: --file <CMREB2024.xlsx> --fy <2024> [--municipality <name> | --all] ' +
      '[--county <name>] [--entity-type city|village|town|county] [--dry-run]');
    process.exit(2);
  }
  const fiscalYear = Number(opts.fy);
  const entityType = opts['entity-type'];

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(opts.file);
  const ws = sheetFor(workbook, entityType);
  const cols = headerMap(ws);

  let rows;
  if (opts.all) {
    rows = dataRows(ws, cols);
  } else if (opts.municipality) {
    rows = [opts.county
      ? findRowInCounty(ws, cols, opts.municipality, opts.county)
      : findRow(ws, cols, opts.municipality)];
  } else {
    console.error('Pass --municipality <name> or --all');
    process.exit(2);
  }

  console.log(`WI CMREB loader — ${ws.name} sheet, CY${fiscalYear}, ${rows.length} entit${rows.length === 1 ? 'y' : 'ies'}` +
    `${opts['dry-run'] ? ' (dry-run)' : ''}`);
  console.log(`Source: ${sourceUrlForYear(fiscalYear)}`);
  console.log(`Basis:  all governmental funds · calendar year · UNAUDITED self-reported MFR\n`);

  // Parse and validate EVERY row before writing anything. A tie failure anywhere
  // aborts the whole run, so a partially-loaded set cannot result from a source
  // that turned out to be mis-shaped.
  const parsed = [];
  const failures = [];
  for (const row of rows) {
    try {
      parsed.push(readEntity(ws, cols, row, fiscalYear));
    } catch (err) {
      failures.push(err.message);
      console.error(`  FAIL ${err.message}`);
    }
  }

  for (const e of parsed) {
    if (opts.quiet) continue;
    console.log(`  ${e.municipality} (${e.county} County) pop ${e.population.toLocaleString()}`);
    console.log(`    revenue     $${e.revenue.total.toLocaleString()} across ${e.revenue.tree.length} sources`);
    console.log(`    expenditure $${e.expenditure.total.toLocaleString()} across ${e.expenditure.tree.length} functions`);
    if (parsed.length === 1) {
      for (const n of e.revenue.tree) console.log(`      [rev] ${n.n}: $${n.a.toLocaleString()}`);
      for (const n of e.expenditure.tree) console.log(`      [exp] ${n.n}: $${n.a.toLocaleString()}`);
    }
  }

  console.log(`\n${parsed.length}/${rows.length} entities tie all 9 identities and sum to their emitted totals.`);
  if (failures.length) {
    console.error(`${failures.length} FAILED — refusing to load anything until these are understood.`);
    process.exit(1);
  }

  if (opts['dry-run']) {
    // ⭐ Ask the gate's question HERE too. A dry run that reports "clean" for a
    // load the gate would refuse on row 1 is the exact lie this preflight
    // exists to stop. It needs a client, because the gate matches the DATABASE
    // mirror and not the registry files — so when there is no key, say nothing
    // rather than answer the easier question.
    if (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) {
      await preflightFamilies(await getSupabase(), [DATA_SOURCE_NAME]);
    }
    console.log('[dry-run] no writes performed.');
    return;
  }

  // source_date is the period the row describes, not today: these are calendar-year
  // figures, so the year end. Same convention as processGresham.js.
  const sourceDate = `${fiscalYear}-12-31`;
  const supabase = await getSupabase();

  // ⛔ The registries are the SOURCE; treasury.registered_source_families is
  // the COPY the gate matches with `~`, and they drift silently. See
  // scripts/lib/registeredFamilies.mjs.
  if (!(await preflightFamilies(supabase, [DATA_SOURCE_NAME]))) process.exit(1);

  // ── ⚠⚠ RESOLVE EVERY ENTITY BEFORE WRITING ANY OF THEM ────────────────────
  //
  // The parse loop above already refuses to write anything unless EVERY row
  // ties, precisely so a mis-shaped source cannot leave a half-loaded state.
  // Resolution used to happen inside the write loop, which quietly broke that
  // promise: the CY2020 village sweep wrote 200-odd villages and then died on
  // `"Marathon, WI" (village) is not seeded`, leaving exactly the partial load
  // the parse gate exists to prevent.
  //
  // Resolution is now a second gate with the same rule — all of them, or none.
  const resolved = [];
  const unresolved = [];
  for (const e of parsed) {
    const dbName = dbNameFor(e, entityType, opts['db-name']);
    try {
      const muni = await resolveMunicipality(supabase, dbName, entityType);
      resolved.push({ entity: { ...e, municipality: dbName }, muni });
    } catch (err) {
      unresolved.push(`${e.municipality} (${e.county} County) -> "${dbName}": ${err.message}`);
    }
  }
  if (unresolved.length) {
    console.error(`\n${unresolved.length} of ${parsed.length} entities could not be resolved — ` +
      'refusing to write a partial load:');
    unresolved.slice(0, 20).forEach((u) => console.error(`  ✗ ${u}`));
    if (unresolved.length > 20) console.error(`  … and ${unresolved.length - 20} more`);
    process.exit(1);
  }

  console.log(`\nLoading (source_date=${sourceDate}, data_source="${DATA_SOURCE_NAME}"):`);
  console.log(`${resolved.length} entities resolved to seeded governments.\n`);
  let wrote = 0, skipped = 0;
  for (const { entity } of resolved) {
    if (!opts.quiet) console.log(`  ${entity.municipality}:`);
    const res = await importEntityYear(supabase, entity, entityType, sourceDate);
    for (const k of ['revenue', 'operating']) {
      if (res[k].skipped) skipped++; else wrote++;
    }
  }
  console.log(`\nDone. ${wrote} dataset(s) written, ${skipped} skipped by the never-overwrite guard.`);
}

/**
 * The canonical TT name for a workbook row.
 *
 * ⭐⭐ KEYED ON THE DOR CODE, NOT THE PRINTED NAME. The roster carries the name
 * each government is SEEDED under, which is its name in the latest year it
 * filed. DOR re-spelled WI-DOR-37-151 from "Marathon" (CY2020-CY2023) to
 * "Marathon City" (CY2024); titleCase alone therefore produced a name that
 * matched no seeded entity for four of its five years, and the lookup failed
 * mid-sweep. Going through the key makes a publisher rename a non-event and
 * keeps all five years on ONE government instead of forking the history —
 * the failure mode scripts/lib/ensureMunicipality.mjs documents.
 *
 * ⚠ Falls back to the printed name for anything the roster does not carry,
 * which today means the 1,242 TOWNS. They are deliberately unseeded, so the
 * fallback produces a name that resolves to nothing and the resolution gate
 * refuses the run — which is the correct outcome, loudly, before any write.
 */
export function dbNameFor(entity, entityType, override) {
  if (override) return override;
  const canonical = CANONICAL_NAME_BY_KEY.get(entity.sourceEntityKey);
  if (canonical) return canonical;
  return entityType === 'county'
    ? `${titleCase(entity.municipality)} County`
    : titleCase(entity.municipality);
}

export const CANONICAL_NAME_BY_KEY = new Map(
  WI_STATEWIDE_ENTITIES.map((e) => [e.sourceEntityKey, e.name]));

/** "MADISON" -> "Madison"; "DE FOREST" -> "De Forest". Workbook names are upper-case. */
export function titleCase(s) {
  return s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
/**
 * Supabase client credential for this function.
 *
 * Prefers the named new-format secret key `supabase_edge_functions`, which the
 * platform exposes as a JSON object in SUPABASE_SECRET_KEYS (keyed by key name).
 * Falls back to the platform-injected legacy SUPABASE_SERVICE_ROLE_KEY so this
 * deploys safely BEFORE legacy keys are disabled and keeps working AFTER (Part B,
 * ev-cto decision 0014). Logs which source was used — the NAME only, never the value —
 * so the switch is verifiable from function logs.
 */
function resolveSecretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (typeof keys?.supabase_edge_functions === "string" && keys.supabase_edge_functions) {
      console.log("supabase client key: SUPABASE_SECRET_KEYS.supabase_edge_functions");
      return keys.supabase_edge_functions;
    }
  } catch { /* malformed or absent — fall through */ }
  console.log("supabase client key: legacy SUPABASE_SERVICE_ROLE_KEY");
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const SUPABASE_SECRET_KEY = resolveSecretKey();
/**
 * The sync credential. NO SERVICE-ROLE FALLBACK.
 *
 * This used to fall back to SUPABASE_SERVICE_ROLE_KEY when TREASURY_SYNC_API_KEY was
 * unset. It is unset on this project, so that fallback quietly made the SERVICE-ROLE
 * KEY a valid sync credential. Not an escalation - a service-role holder can already
 * do anything through PostgREST - but it meant these endpoints had no credential of
 * their own, and rotating the sync key changed nothing about who could call them.
 *
 * The real credential is the Vault secret `treasury_sync_api_key`, read through
 * treasury_get_sync_key(). This env var remains supported as an override, but an
 * ABSENT one now grants nothing at all.
 */
const ENV_SYNC_KEY = Deno.env.get("TREASURY_SYNC_API_KEY") || "";
const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY);

/**
 * One Socrata row: JSON keyed by column name. SODA usually returns text, but
 * nothing here guarantees it (McKinney numbers a column from 0), so a cell is
 * `unknown` and every reader narrows or coerces it.
 */
type SocrataRow = Record<string, unknown>;

/**
 * Read one cell by a column name taken from column_mapping. The name may be
 * absent or null in the config; the untyped code indexed with it anyway, which
 * reads `row["undefined"]` / `row["null"]`, i.e. undefined. The cast keeps that
 * exact behaviour while letting optional mapping keys type-check.
 */
function cell(r: SocrataRow, col: string | null | undefined): unknown {
  return r[col as string];
}

/** A per-year binding in a wide-format source (see resolveYearColumns). */
interface YearColumnEntry {
  amount_column?: string | null;
  basis?: unknown;
  actual_amount_column?: string | null;
  approved_amount_column?: string | null;
}

type Basis = 'actual' | 'adopted';
function isBasis(v: unknown): v is Basis {
  return v === 'actual' || v === 'adopted';
}

/**
 * treasury.data_sources.column_mapping, as this function reads it. Every key is
 * optional: the jsonb is hand-written per source, and several are stored as
 * explicit nulls. Keys only the repo loaders read (category_column, ...) are
 * left out on purpose.
 */
interface ColumnMapping {
  // Year filter (buildFyFilter)
  fiscal_year_column?: string | null;
  fiscal_year_type?: string | null;
  skip_fy_filter?: boolean | string | null;
  note?: unknown;
  where_extra?: string | null;
  // Wide-format sources (resolveYearColumns)
  year_columns?: Record<string, YearColumnEntry> | null;
  basis?: string | null;
  // Budget / revenue trees
  hierarchy_columns?: string[] | null;
  amount_column?: string | null;
  actual_amount_column?: string | null;
  approved_amount_column?: string | null;
  description_column?: string | null;
  fund_column?: string | null;
  expense_type_column?: string | null;
  // Salaries
  last_name_column?: string | null;
  first_name_column?: string | null;
  base_pay_column?: string | null;
  benefits_column?: string | null;
  overtime_column?: string | null;
  other_column?: string | null;
  // Transactions
  source_row_id_column?: string | null;
  vendor_column?: string | null;
  date_column?: string | null;
  payment_method_column?: string | null;
  invoice_number_column?: string | null;
  expense_category_column?: string | null;
  department_column?: string | null;
  program_column?: string | null;
  /**
   * Which mapping entries make the link key, in order (e.g.
   * `["fund_column", "department_column"]`). Absent = the historical
   * department/fund/expense_category order. See `linkKeyFromMapping`.
   */
  link_key_columns?: string[] | null;
}

/** The jsonb returned by treasury_get_data_source_config(), trimmed to what is read. */
interface DataSourceConfig {
  id: string;
  name: string;
  api_type: string;
  dataset_type: string;
  base_url: string;
  dataset_id: string;
  column_mapping: ColumnMapping;
  fiscal_years: number[] | null;
  default_filters: Record<string, unknown> | null;
}

/** Socrata query parameters. `$where` is always a string once buildFyFilter has run. */
type SocrataFilters = Record<string, unknown> & { $where?: string };

interface SyncRequest {
  data_source_id?: string;
  fiscal_year?: number;
  triggered_by?: string;
  offset?: number;
}

/** One fiscal year's outcome, as returned to the caller (and read by the orchestrator). */
interface YearResult {
  fiscal_year?: number;
  status?: string;
  error?: string;
  rows_fetched?: number;
  rows_inserted?: number;
  [k: string]: unknown;
}

interface SalaryItem { d: unknown; a: number; b: number | null; bf: number | null; o: number | null; x: number | null }
interface SalaryNode { n: unknown; a: number; c?: SalaryNode[]; i?: SalaryItem[] }
interface BudgetLineItem { d: unknown; a: number | null; aa: number; f: unknown; e: unknown }
interface BudgetNode { n: unknown; a: number; c?: BudgetNode[]; i?: BudgetLineItem[] }

let dbSyncKey: string | null = null;
async function getDbSyncKey(): Promise<string> {
  if (!dbSyncKey) { const { data } = await supabase.rpc('treasury_get_sync_key'); dbSyncKey = (data as string | null) || ''; }
  return dbSyncKey;
}
async function checkAuth(req: Request): Promise<boolean> {
  const k = req.headers.get("x-api-key") || "";
  const b = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  // Both reads default to "". Comparing those against a key that is itself unset
  // would make `"" === ""` authenticate every anonymous request - an auth BYPASS,
  // and exactly the bug that removing the service-role fallback invites. So: refuse
  // empty credentials first, and never compare against an empty configured key.
  if (!k && !b) return false;
  if (ENV_SYNC_KEY && (k === ENV_SYNC_KEY || b === ENV_SYNC_KEY)) return true;
  const dbKey = await getDbSyncKey();
  return !!dbKey && (k === dbKey || b === dbKey);
}

/**
 * ⚠⚠⚠ MIRRORS scripts/lib/socrataRowId.mjs — KEEP THE TWO IN STEP.
 *
 * Deno cannot import from scripts/, so this is a deliberate copy. Read that
 * file for why any of it exists: a demand-register BATCH number was used as
 * `source_row_id`, ON CONFLICT DO NOTHING kept one row per batch, and West
 * Hollywood ended up holding 143 of its 134,643 rows while every cron run
 * logged `success`. tests/socrataRowId.test.mjs pins both copies to the same
 * vectors, so changing one and not the other fails the suite.
 */
const SYSTEM_ROW_ID = ":id";
function isSystemRowId(ridCol: string | null | undefined): boolean {
  return typeof ridCol === "string" && ridCol.startsWith(":");
}
/** `:id` is only returned when explicitly selected — a plain fetch omits it. */
function selectFor(ridCol: string | null | undefined): string | null {
  return isSystemRowId(ridCol) ? ":*,*" : null;
}
/** A TOTAL order or none. Never a date column: see socrataRowId.mjs. */
function orderFor(ridCol: string | null | undefined): string | null {
  return isSystemRowId(ridCol) ? SYSTEM_ROW_ID : null;
}
function assertRowIdIsUnique(sourceName: string, ridCol: string | null | undefined, rows: number, distinct: number) {
  if (!ridCol || isSystemRowId(ridCol)) return;
  if (!Number.isFinite(rows) || !Number.isFinite(distinct)) {
    throw new Error(`Refusing to sync ${sourceName}: could not measure whether ${JSON.stringify(ridCol)} is unique, and an unverified row id is how 99.9% of West Hollywood's register was discarded in silence.`);
  }
  if (distinct < rows) {
    const kept = rows === 0 ? 0 : ((distinct / rows) * 100).toFixed(1);
    throw new Error(`Refusing to sync ${sourceName}: source_row_id_column ${JSON.stringify(ridCol)} is NOT unique — ${rows} published rows carry only ${distinct} distinct values, so ON CONFLICT (budget_id, source_row_id) DO NOTHING would keep ${kept}% of them and report success. Use ':id' unless the publisher offers a column proven 1:1.`);
  }
}

async function socrataAggregate(baseUrl: string, did: string, select: string, f: SocrataFilters): Promise<number> {
  const p = new URLSearchParams(); p.set("$select", select);
  if (f.$where) p.set("$where", f.$where);
  const r = await fetch(`${baseUrl}/resource/${did}.json?${p}`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`Socrata ${r.status}`);
  const d = await r.json() as SocrataRow[];
  return parseInt(String(Object.values(d[0] || {})[0] ?? "0"), 10);
}

async function fetchPage(baseUrl: string, did: string, off: number, lim: number, f: SocrataFilters, ord?: string | null, sel?: string | null): Promise<SocrataRow[]> {
  const p = new URLSearchParams();
  p.set("$limit", String(lim)); p.set("$offset", String(off));
  if (sel) p.set("$select", sel);
  if (ord) p.set("$order", ord); if (f.$where) p.set("$where", f.$where);
  const r = await fetch(`${baseUrl}/resource/${did}.json?${p}`, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`Socrata ${r.status}`);
  return await r.json();
}
/**
 * ⛔⛔ `$offset` WITH NO `$order` IS UNDEFINED, AND THIS FUNCTION USED TO DO IT.
 *
 * The order was a 4th parameter and the one caller — the budget/salary path —
 * never passed it, so every `operating`, `revenue` and `salaries` Socrata source
 * paged by `$offset` alone while the `transactions` path next door did it
 * correctly. Socrata may order page N and page N+1 differently, so a row comes
 * back twice and another is never read.
 *
 * ⚠⚠ THE ROW COUNT STAYS RIGHT — ONLY THE MEMBERSHIP IS WRONG, which is what
 * kept it invisible for as long as it was. Measured on LA City Payroll
 * pay_year 2026 (`g9h8-fvhu`), 2026-12-16:
 *
 *     ORDERED ($order=:id)  73,107 rows  73,107 distinct :id  $5,347,612,942.18
 *     unordered, run 1      73,107 rows  60,654 distinct      $5,109,437,823.92
 *     unordered, run 2      73,107 rows  61,443 distinct      different again
 *     published figure                                        $5,368,680,157.13
 *
 * About 16% of the rows were duplicates of other rows, a different 16% each
 * run, so the published total was neither the true one nor reproducible.
 * ⚠ pay_year 2024 tied EXACTLY three ways: a clean year proves nothing, because
 * whether a shuffle bites depends on the draw.
 *
 * So the order is no longer a parameter a caller can forget. `:id` is a Socrata
 * SYSTEM column present on every dataset whether or not `column_mapping`
 * declares a `source_row_id_column`, and it is only returned when explicitly
 * selected — hence `selectFor`. Verified to serve `$order=:id` + `$select=:*,*`
 * on all 14 Socrata budget/salary datasets, enabled and disabled, before this
 * landed. See scripts/lib/socrataRowId.mjs and
 * reference_paged_reads_need_total_order occurrence #7.
 */
async function fetchAll(baseUrl: string, did: string, f: SocrataFilters, label: string): Promise<SocrataRow[]> {
  const PAGE = 10000;
  let off = 0, all: SocrataRow[] = [];
  while (true) {
    const pg = await fetchPage(baseUrl, did, off, PAGE, f, orderFor(SYSTEM_ROW_ID), selectFor(SYSTEM_ROW_ID));
    all = all.concat(pg);
    if (pg.length < PAGE) break;
    off += PAGE;
  }
  assertPagedReadIsWhole(label, all, PAGE);
  return all;
}

/**
 * ⭐ THE DIAGNOSTIC IS DISTINCT IDS, NOT THE ROW COUNT.
 *
 * `rows.length` is N pages x the page size whether the read was whole or
 * shuffled — the duplicate and the miss cancel out. Only the distinct count
 * moves, so this is the one measurement that can tell a complete read from a
 * merely plausible one. It belongs beside the read it wraps: a guard protects
 * the read it is attached to, not the file it lives in.
 *
 * ⚠ Nothing to check below one page: a single request cannot return the same
 * row twice, so a short read is whole by construction and demanding `:id` of
 * it would fail a source for no reason.
 *
 * ⚠⚠⚠ MIRRORS assertPagedReadIsWhole() in scripts/lib/socrataRowId.mjs —
 * KEEP THE TWO IN STEP. tests/socrataOffsetOrdering.test.mjs pins both copies.
 */
function assertPagedReadIsWhole(label: string, rows: SocrataRow[], pageSize: number) {
  if (rows.length <= pageSize) return;
  const distinct = new Set(rows.map((r) => r[SYSTEM_ROW_ID])).size;
  if (distinct === rows.length) {
    console.log(`  ${rows.length} rows, ${distinct} distinct :id — the paged read is whole`);
    return;
  }
  throw new Error(
    `Refusing to sync ${label}: the paged read returned ${rows.length} rows carrying only ` +
    `${distinct} distinct :id values, so ${rows.length - distinct} row(s) were read twice and ` +
    `as many were never read at all. The COUNT would have looked right either way — only the ` +
    `membership is wrong — so this would have published a plausible, unreproducible total.`);
}
function amt(v: unknown): number {
  if (v == null || v === "") return 0; if (typeof v === "number") return v;
  return parseFloat(String(v).replace(/[,$]/g, "").replace(/\((.+)\)/, "-$1")) || 0;
}
/**
 * MIRROR of buildSocrataWhere() in scripts/lib/socrataFilter.mjs. Keep them in step —
 * tests/socrataFilter.test.mjs carries a copy of this function and asserts the two
 * agree case for case.
 *
 * ⚠⚠ This previously ignored `where_extra` and `fiscal_year_type`, both of which
 * scripts/bulkLoadBudget.js has supported for months. San Francisco's whole
 * configuration turns on `where_extra: "AND revenue_or_spending='Spending'"` —
 * dataset xdgd-c79v holds BOTH revenue and spending — so this function fetched
 * both directions at once and built a meaningless tree, making SF structurally
 * unsyncable by cron while the repo script loaded it fine. Los Angeles Operating
 * Budget ("AND adopted_budget_amount > 0") had the same exposure.
 *
 * Precedence: default_filters.$where, then the year predicate (unless
 * skip_fy_filter), then where_extra appended verbatim with its own leading AND.
 */
function buildFyFilter(cm: ColumnMapping, fy: number,
                       defaultFilters: Record<string, unknown> | null | undefined): SocrataFilters {
  const filters: Record<string, unknown> = { ...(defaultFilters || {}) };
  const parts: string[] = [];
  if (filters.$where) parts.push(String(filters.$where).trim());

  const skipFy = cm.skip_fy_filter === true || cm.skip_fy_filter === 'true';
  if (!skipFy) {
    const fyCol = cm.fiscal_year_column || 'fiscal_year';
    const isDateField = typeof cm.note === 'string' && cm.note.includes('date field');
    if (isDateField) parts.push(`date_extract_y(${fyCol})=${fy}`);
    // Integer columns must NOT be quoted — e.g. LA Revenue vvm4-a2zu.
    else if (cm.fiscal_year_type === 'integer') parts.push(`${fyCol}=${fy}`);
    else parts.push(`${fyCol}='${fy}'`);
  }

  if (cm.where_extra) {
    // Supplied with its own leading AND; strip it if it is the only predicate.
    parts.push(parts.length === 0
      ? String(cm.where_extra).replace(/^\s*(AND|OR)\s+/i, '').trim()
      : String(cm.where_extra).trim());
  }

  // Both exits leave $where either deleted or a string, which is what SocrataFilters claims.
  if (parts.length === 0) { delete filters.$where; return filters as SocrataFilters; }
  filters.$where = parts.reduce((acc, p) =>
    !acc ? p : (/^\s*(AND|OR)\s+/i.test(p) ? `${acc} ${p}` : `${acc} AND ${p}`), '');
  return filters as SocrataFilters;
}

/**
 * ⚠ MIRRORED from scripts/lib/yearColumnMapping.mjs — pinned by
 * tests/yearColumnMapping.test.mjs. Change both or neither.
 *
 * Wide-format budget feeds carry one row per line item and a COLUMN PER YEAR
 * (`_2017_actuals`, `_2020_approved`, …) with no fiscal-year column to filter on.
 * A single `amount_column` cannot express that, so `year_columns` binds each
 * fiscal year to its own column and states whether that column holds an actual
 * or an adopted figure. See the repo module for the full reasoning.
 */
function resolveYearColumns(cm: ColumnMapping, fy: number | string, sourceName = 'source'):
    { cm: ColumnMapping; basis: Basis | null } {
  const yc = cm?.year_columns;
  const has = !!yc && typeof yc === 'object' && !Array.isArray(yc) && Object.keys(yc).length > 0;
  if (!has) return { cm, basis: null };

  const key = String(fy);
  const entry = yc[key];
  const declared = Object.keys(yc).map(Number).filter(Number.isInteger).sort((a, b) => a - b);

  if (!entry) {
    throw new Error(
      `Refusing to sync ${sourceName} FY${fy}: column_mapping.year_columns is set ` +
      `(this is a wide-format dataset with one column per year) but declares no entry for ` +
      `${key}. Declared years: ${declared.join(', ') || '(none)'}. Falling back to ` +
      `amount_column '${cm.amount_column ?? 'none'}' would file another year's figures under ` +
      `FY${fy}. Add the year to year_columns, or drop it from fiscal_years.`);
  }
  if (!entry.amount_column) {
    throw new Error(
      `Refusing to sync ${sourceName} FY${fy}: year_columns["${key}"] has no ` +
      `amount_column, so every row would be read as 0.`);
  }
  if (!isBasis(entry.basis)) {
    throw new Error(
      `Refusing to sync ${sourceName} FY${fy}: year_columns["${key}"].basis is ` +
      `${JSON.stringify(entry.basis ?? null)}, but a declared year must say whether its ` +
      `column holds an actual or an adopted figure. A wide dataset puts ` +
      `closed-year actuals in the columns next to the adopted budget; storing one as the ` +
      `other is what the basis axis exists to prevent. Figures that are neither — a proposal ` +
      `never adopted — do not belong in year_columns at all.`);
  }

  // ⚠ actual_amount_column is REPLACED, not inherited: WeHo's top-level
  // '_2019_actuals' would otherwise become every year's reported actual.
  const bound = { ...cm };
  bound.amount_column = entry.amount_column;
  if (entry.actual_amount_column) bound.actual_amount_column = entry.actual_amount_column;
  else delete bound.actual_amount_column;
  if (entry.approved_amount_column) bound.approved_amount_column = entry.approved_amount_column;
  else delete bound.approved_amount_column;
  return { cm: bound, basis: entry.basis };
}

/** Mirrors yearColumnsCoverageProblem() in scripts/lib/yearColumnMapping.mjs. */
function yearColumnsCoverageProblem(cm: ColumnMapping, years: number[]): string | null {
  const yc = cm?.year_columns;
  const has = !!yc && typeof yc === 'object' && !Array.isArray(yc) && Object.keys(yc).length > 0;
  if (!has) return null;

  const declared = Object.keys(yc).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  const missing = years.filter((fy) => !yc[String(fy)]);
  if (missing.length > 0) {
    return `year_columns declares no entry for ${missing.join(', ')} `
         + `(declared: ${declared.join(', ') || 'none'}).`;
  }
  const seen = new Map<string, number>();
  for (const fy of years) {
    const col = yc[String(fy)]?.amount_column;
    if (!col) return `year_columns["${fy}"] has no amount_column.`;
    if (seen.has(col)) {
      return `year_columns maps FY${seen.get(col)} and FY${fy} to the same column `
           + `'${col}', so both years would be written the same figures.`;
    }
    seen.set(col, fy);
  }
  return null;
}

/**
 * A dataset with no fiscal-year dimension cannot be loaded for more than one year:
 * every year receives the same rows, and `amount_column` on those sources names a
 * single hard-coded year (e.g. `_2018_actuals`), so the same figures too.
 *
 * West Hollywood's FY15-18 budget sources were exactly this — skip_fy_filter with
 * amount_column '_2018_actuals' and fiscal_years [2015,2016,2017,2018] — so a sync
 * over the last two would file FY2018 actuals under FY2017 as well.
 *
 * The refusal lifts for a wide-format source that declares `year_columns` covering
 * every requested year with a DISTINCT column: those rows repeat by design, the
 * money does not.
 */
function assertSingleYearWhenSkippingFyFilter(ds: DataSourceConfig, years: number[]) {
  const cm: ColumnMapping = ds.column_mapping || {};
  const skipFy = cm.skip_fy_filter === true || cm.skip_fy_filter === 'true';
  if (!skipFy || years.length <= 1) return;

  const yc = cm.year_columns;
  if (yc && typeof yc === 'object' && !Array.isArray(yc) && Object.keys(yc).length > 0) {
    const problem = yearColumnsCoverageProblem(cm, years);
    if (!problem) return;
    throw new Error(`Refusing to sync ${ds.name}: ${problem}`);
  }

  throw new Error(
    `Refusing to sync ${ds.name}: skip_fy_filter is set (the dataset has no fiscal-year ` +
    `column) but ${years.length} fiscal years were requested (${years.join(', ')}). Every ` +
    `year would be written the same rows` +
    `${cm.amount_column ? `, all read from '${cm.amount_column}'` : ''}. ` +
    `Sync one explicit fiscal year at a time.`);
}

function buildSalaryTree(rows: SocrataRow[], cm: ColumnMapping) {
  const hCols = cm.hierarchy_columns || ["department", "title"];
  const dm = new Map<unknown, Map<unknown, SalaryItem[]>>();
  for (const r of rows) {
    const d = r[hCols[0]] || "Unknown", t = hCols.length > 1 ? (r[hCols[1]] || "Unknown") : "Staff";
    if (!dm.has(d)) dm.set(d, new Map()); const tm = dm.get(d)!;
    if (!tm.has(t)) tm.set(t, []);
    tm.get(t)!.push({ d: [cell(r, cm.last_name_column), cell(r, cm.first_name_column)].filter(Boolean).join(", ") || t, a: amt(cell(r, cm.amount_column)),
      b: cm.base_pay_column ? amt(r[cm.base_pay_column]) : null, bf: cm.benefits_column ? amt(r[cm.benefits_column]) : null,
      o: cm.overtime_column ? amt(r[cm.overtime_column]) : null, x: cm.other_column ? amt(r[cm.other_column]) : null });
  }
  let total = 0; const tree: SalaryNode[] = [];
  for (const [dn, tm] of dm) { let da = 0; const c: SalaryNode[] = [];
    for (const [tn, items] of tm) { const ta = items.reduce((s: number, i: SalaryItem) => s + i.a, 0); da += ta; c.push({ n: tn, a: ta, i: items }); }
    c.sort((a, b) => b.a - a.a); total += da; tree.push({ n: dn, a: da, c }); }
  tree.sort((a, b) => b.a - a.a); return { tree, total };
}
function buildBudgetTree(rows: SocrataRow[], cm: ColumnMapping) {
  const hCols = cm.hierarchy_columns || ["department_name", "fund_name", "account_name"];
  const ac = cm.amount_column || "total_budget";
  type N = { a: number; ch: Map<unknown, N>; rs: SocrataRow[] };
  const mk = (): N => ({ a: 0, ch: new Map(), rs: [] }); const root = mk();
  let droppedZero = 0;
  for (const r of rows) {
    // ⚠ Drop rows where BOTH the budget and the actual are zero — the same rule
    // scripts/buildBudgetTree.mjs applies. Without it an edge sync of San Francisco
    // would write 23,729 line items where the repo loader writes 7,174, the extra
    // 16,555 being $0 rows that render as real line items. Rows with a zero budget
    // but a non-zero actual are KEPT: Dallas has 125 such rows (blank appropriation,
    // budcurr 0, $880k of expbfy) and they are real spending.
    const approved = amt(r[ac]);
    const actual = cm.actual_amount_column ? amt(r[cm.actual_amount_column]) : 0;
    if (approved === 0 && actual === 0) { droppedZero++; continue; }
    let n = root;
    for (const c of hCols) { const k = r[c] || "Unknown"; if (!n.ch.has(k)) n.ch.set(k, mk()); n = n.ch.get(k)!; }
    n.a += approved; n.rs.push(r);
  }
  if (droppedZero) console.log(`  dropped ${droppedZero} all-zero row(s)`);
  function rc(n: N): number { if (n.ch.size === 0) return n.a; let t = 0; for (const [, c] of n.ch) t += rc(c); n.a = t; return t; } rc(root);
  function tj(n: N): BudgetNode[] { const a: BudgetNode[] = []; for (const [nm, ch] of n.ch) { const o: BudgetNode = { n: nm, a: ch.a };
    // _treasury_insert_tree maps i.aa -> budget_line_items.approved_amount and
    // i.a -> budget_line_items.actual_amount. So when a source declares an explicit
    // actual_amount_column, `a` must read THAT, not the rollup amount_column —
    // otherwise actual_amount silently comes back equal to the budget, i.e. the row
    // claims the city spent its appropriation to the cent. Sources with no
    // actual_amount_column keep the previous fallback.
    // aa -> approved_amount, a -> actual_amount (see _treasury_insert_tree).
    //   approved := approved_amount_column ?? amount_column — for a budget dataset the
    //     rollup amount IS the approved figure, and without this fallback a source
    //     configured with only amount_column (LA Open Budget Appropriations) loses its
    //     money at the line-item level entirely: both columns NULL.
    //   actual   := actual_amount_column ?? NULL — never the budget. Falling back to the
    //     rollup amount made every row claim the city spent its appropriation to the
    //     cent, which is the bug PR #83 shipped and then had to undo for Dallas.
    if (ch.ch.size === 0 && ch.rs.length > 0) { o.i = ch.rs.map(r => ({ d: cell(r, cm.description_column) || nm,
      a: cm.actual_amount_column ? amt(r[cm.actual_amount_column]) : null,
      aa: cm.approved_amount_column ? amt(r[cm.approved_amount_column]) : amt(r[ac]), f: cm.fund_column ? r[cm.fund_column] : null, e: cm.expense_type_column ? r[cm.expense_type_column] : null })); }
    else if (ch.ch.size > 0) o.c = tj(ch); a.push(o); } a.sort((x, y) => y.a - x.a); return a; }
  return { tree: tj(root), total: root.a };
}

/**
 * Record a failure that happened BEFORE one of the treasury_sync_* RPCs ran.
 *
 * Those RPCs are what write sync_logs, so until this existed every pre-RPC
 * failure — a Socrata 4xx, a timeout, the zero-total abort below, a bad
 * column_mapping — left NO trace at all: no sync_logs row, last_error NULL,
 * sync_status 'idle', last_synced_at unchanged. The source looked healthy and
 * merely old, which is how San Francisco sat on 2026-05-23 data for three
 * months without anything reporting a problem.
 *
 * Never allowed to throw: an error path that can itself fail turns a loud
 * failure back into a silent one.
 */
async function logFailure(dsId: string, fy: number | null, err: string, stage: string,
                          rowsFetched = 0, triggeredBy = 'manual', status = 'error') {
  try {
    const { error } = await supabase.rpc('treasury_log_sync_failure', {
      p_data_source_id: dsId, p_fiscal_year: fy, p_error: err, p_stage: stage,
      p_rows_fetched: rowsFetched, p_triggered_by: triggeredBy, p_status: status,
    });
    if (error) console.error(`could not record ${stage} failure: ${error.message}`);
  } catch (e) {
    console.error(`could not record ${stage} failure: ${(e as Error | undefined)?.message}`);
  }
}

/**
 * Guard against silently persisting an all-zero budget.
 *
 * This function and scripts/buildBudgetTree.mjs read `column_mapping` with DIFFERENT
 * key names. This builder needs `hierarchy_columns` + `amount_column`; the repo script
 * needs `department_column`/`category_column`/`subcategory_column` + `approved_amount_column`.
 * When a source is configured in the *other* dialect, every hCols lookup misses and keys
 * to "Unknown", `amt(r[ac])` is 0 for every row, and this wrote a $0 budget under a
 * meaningless "Unknown > Unknown > Unknown" tree while reporting status:success.
 *
 * That is exactly what happened to Dallas (dataset e2fs-y4nb / rtn4-pmj9): the rows held
 * $4.3B of correct line items under a $0 total, and a weekly cron re-wrote the zeros
 * every Sunday. scripts/bulkLoadBudget.js already had this guard; this one did not.
 *
 * Throwing here happens BEFORE treasury_sync_budget_tree is called, so the RPC's
 * destructive category delete never runs and existing good data cannot be wiped.
 */
function assertNonZeroBudget(ds: DataSourceConfig, fy: number, rowCount: number, total: number, tree: BudgetNode[]) {
  if (total > 0) return;
  const cm: ColumnMapping = ds.column_mapping || {};
  const topNames = tree.slice(0, 3).map((t: BudgetNode) => t.n).join(", ") || "(empty tree)";
  throw new Error(
    `Refusing to write a $0 budget for ${ds.name} FY${fy} (${ds.dataset_type}): ` +
    `fetched ${rowCount} rows but computed total is ${total}. Top-level categories: ${topNames}. ` +
    `This almost always means column_mapping is written in the wrong dialect — this function ` +
    `requires hierarchy_columns (got ${JSON.stringify(cm.hierarchy_columns ?? null)}) and ` +
    `amount_column (got ${JSON.stringify(cm.amount_column ?? null)}). No rows were written.`,
  );
}

/**
 * ⚠⚠⚠ AN IDENTIFIER IS ABSENT WHEN IT IS NULL OR BLANK — NEVER WHEN IT IS ZERO.
 *
 * `r[col] || null` and `[...].filter(Boolean)` both discard the integer 0, and
 * both read as obviously correct. McKinney's check register numbers its
 * `Department` column from zero: code `0` (the `0000` account segment) carried
 * $79,113,310 in FY2024 and reached readers as `Unknown Department`, because
 * `0 || null` is null. Nothing failed — the total tied, the tree was intact,
 * the gates were green. The same two patterns are live for every source this
 * function serves, so they are fixed here and not only in the XLSX loader.
 *
 * Mirrors scripts/lib/publisherIds.mjs; this file cannot import from the repo.
 */
function idOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}
function linkKey(parts: unknown[]): string | null {
  const kept = parts.map(idOrNull).filter((v) => v !== null);
  return kept.length ? kept.join("|") : null;
}

/**
 * ⚠⚠ HAND-MIRROR of `linkKeyFromMapping` in scripts/lib/publisherIds.mjs,
 * pinned to it by tests/linkKeyColumns.test.mjs. Same arrangement as
 * socrataRowId.mjs: this file is Deno and cannot import from the repo, and the
 * EDGE FUNCTION IS THE LIVE PATH — the cron runs it, not the script.
 *
 * The order of these columns decides which breakdowns are possible at all,
 * because the drill-down matches only a LEADING `|` segment. Absent means the
 * historical order, exactly, so no existing source is re-keyed.
 */
const DEFAULT_LINK_KEY_COLUMNS = ["department_column", "fund_column", "expense_category_column"];

function linkKeyFromMapping(cm: ColumnMapping, readCell: (name?: string | null) => unknown): string | null {
  const entries = Array.isArray(cm.link_key_columns) && cm.link_key_columns.length
    ? cm.link_key_columns
    : DEFAULT_LINK_KEY_COLUMNS;
  return linkKey(entries.map((entry) => readCell((cm as Record<string, unknown>)[entry] as string | null | undefined)));
}

function buildTxnBatch(rows: SocrataRow[], cm: ColumnMapping) {
  const vs = new Set<unknown>();
  const ridCol = cm.source_row_id_column; // e.g. transaction_id for LA, demand for WeHo
  const txns = rows.map(r => { const vn = cell(r, cm.vendor_column) || "Unknown"; vs.add(vn);
    return { a: amt(cell(r, cm.amount_column)), d: idOrNull(cell(r, cm.description_column)), dt: cell(r, cm.date_column) || null,
      pm: idOrNull(cell(r, cm.payment_method_column)), inv: idOrNull(cell(r, cm.invoice_number_column)), f: idOrNull(cell(r, cm.fund_column)),
      ec: idOrNull(cell(r, cm.expense_category_column)), dept: idOrNull(cell(r, cm.department_column)), prog: idOrNull(cell(r, cm.program_column)), vn,
      lk: linkKeyFromMapping(cm, (name) => cell(r, name)),
      rid: ridCol ? idOrNull(r[ridCol]) : null }; });
  return { vendors: [...vs].map(n => ({ n })), transactions: txns };
}

async function syncTxnPaginated(ds: DataSourceConfig, fy: number, triggered_by: string, startOffset: number = 0) {
  const cm = ds.column_mapping;
  const filters = buildFyFilter(cm, fy, ds.default_filters);
  const ridCol = cm.source_row_id_column;
  /**
   * ⚠⚠⚠ Prove the declared row id IS one before inserting anything. One extra
   * count query per sync, and it is the check whose absence cost $6.06B of
   * spending across West Hollywood and LA City. Only on the first page: the
   * answer cannot change mid-run.
   */
  if (startOffset === 0 && ridCol && !isSystemRowId(ridCol)) {
    assertRowIdIsUnique(ds.name, ridCol,
      await socrataAggregate(ds.base_url, ds.dataset_id, "count(*)", filters),
      await socrataAggregate(ds.base_url, ds.dataset_id, `count(distinct ${ridCol})`, filters));
  }
  const PAGE = 5000, MAX_PAGES = 4;
  let totalFetched = 0, totalInserted = 0, totalSkipped = 0, offset = startOffset, pages = 0, hasMore = true;
  while (pages < MAX_PAGES && hasMore) {
    // ⚠⚠ Page by a TOTAL order (`:id`), never the date column — see socrataRowId.mjs.
    // This read `cm.date_column` before #350: WeHo's check_date is TEXT holding
    // `01-13-2022` beside `9/9/2021`, so it does not sort chronologically and the
    // offsets walked a shuffled list.
    const rows = await fetchPage(ds.base_url, ds.dataset_id, offset, PAGE, filters,
      orderFor(ridCol), selectFor(ridCol));
    totalFetched += rows.length;
    if (rows.length === 0) { hasMore = false; break; } if (rows.length < PAGE) hasMore = false;
    const { vendors, transactions } = buildTxnBatch(rows, cm);
    const { data, error } = await supabase.rpc('treasury_sync_transactions', {
      p_data_source_id: ds.id, p_fiscal_year: fy, p_vendors: vendors,
      p_transactions: transactions, p_row_count: rows.length, p_triggered_by: triggered_by });
    if (error) {
      await supabase.rpc('treasury_update_cursor', { p_id: ds.id, p_cursor: `${fy}:${offset}` });
      return { status: 'error', rows_fetched: totalFetched, rows_inserted: totalInserted, offset, error: error.message, has_more: true };
    }
    totalInserted += data?.rows_inserted || 0;
    totalSkipped += data?.rows_skipped || 0;
    offset += rows.length; pages++;
    console.log(`  Page ${pages}: +${data?.rows_inserted || 0} new, ${data?.rows_skipped || 0} skipped`);
  }
  const newCursor = hasMore ? `${fy}:${offset}` : null;
  await supabase.rpc('treasury_update_cursor', { p_id: ds.id, p_cursor: newCursor });
  return { status: hasMore ? 'partial' : 'success', rows_fetched: totalFetched, rows_inserted: totalInserted,
    rows_skipped: totalSkipped, offset_start: startOffset, offset_end: offset, has_more: hasMore, pages_processed: pages };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
  if (!(await checkAuth(req))) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  try {
    const body: SyncRequest = await req.json();
    const { data_source_id, fiscal_year, triggered_by = "manual", offset = 0 } = body;
    if (!data_source_id) return new Response(JSON.stringify({ error: "data_source_id required" }), { status: 400 });
    const { data: dsData, error: dsErr } = await supabase.rpc('treasury_get_data_source_config', { p_data_source_id: data_source_id });
    const ds: DataSourceConfig | null = dsData;
    if (dsErr || !ds) {
      await logFailure(data_source_id, fiscal_year ?? null,
        `Config lookup failed: ${dsErr?.message || 'no config returned'}`, 'get_config', 0, triggered_by);
      return new Response(JSON.stringify({ error: `Config: ${dsErr?.message}` }), { status: 500 });
    }
    if (ds.api_type !== 'socrata') return new Response(JSON.stringify({ error: `Unsupported: ${ds.api_type}` }), { status: 400 });
    const years: number[] = fiscal_year ? [fiscal_year] : (ds.fiscal_years || [new Date().getFullYear()]);
    const cm = ds.column_mapping; const results: YearResult[] = [];

    if (ds.dataset_type === 'operating' || ds.dataset_type === 'revenue') {
      try {
        assertSingleYearWhenSkippingFyFilter(ds, years);
      } catch (e) {
        await logFailure(data_source_id, null, (e as Error).message, 'skip_fy_multi_year', 0, triggered_by);
        return new Response(JSON.stringify({ data_source: ds.name, dataset_type: ds.dataset_type,
          fiscal_years: years, results: [{ status: 'error', error: (e as Error).message }] }, null, 2),
          { headers: { "Content-Type": "application/json" } });
      }
    }
    for (const fy of years) {
      console.log(`Syncing ${ds.name} FY${fy} (${ds.dataset_type})...`);
      const filters = buildFyFilter(cm, fy, ds.default_filters);
      let res: YearResult;
      // Once an RPC is entered it writes its own sync_logs row (success or, via its
      // EXCEPTION block, error). Only failures BEFORE that point need logging here,
      // or every failure would be recorded twice.
      let rpcReached = false;
      try {
        if (ds.dataset_type === 'transactions') {
          // ⚠ A transactions source with no amount_column would write every row into
          // treasury.transactions with amount 0 — thousands of $0 rows that read as
          // spending. Bloomington Public Contracts (a contract register) and LA City
          // Vendor List (a vendor lookup) were both typed 'transactions' with no
          // amount column; see scripts/lib/sourceMappingChecks.mjs. Refuse, loudly,
          // before any write. Mirrors the zero-total budget guard below.
          if (!cm.amount_column) {
            throw new Error(
              `Refusing to sync ${ds.name} FY${fy} as transactions: column_mapping has no ` +
              `amount_column, so every row would be written with amount 0. If this is a ` +
              `contract register or a reference dataset, it is not a transactions feed.`);
          }
          res = await syncTxnPaginated(ds, fy, triggered_by, offset);
        } else {
          const rows = await fetchAll(ds.base_url, ds.dataset_id, filters, `${ds.name} FY${fy}`);
          if (rows.length === 0) {
            // Zero rows for a fiscal year the source claims to cover is almost always
            // a fiscal_year_column / filter mistake. Record it as 'empty' — not an
            // error, but no longer invisible.
            await logFailure(data_source_id, fy,
              `Fetched 0 rows for FY${fy}. Filter: ${JSON.stringify(filters)}`,
              'fetch_empty', 0, triggered_by, 'empty');
            results.push({ fiscal_year: fy, rows_fetched: 0, status: 'empty' });
            continue;
          }
          if (ds.dataset_type === 'salaries') {
            const { tree, total } = buildSalaryTree(rows, cm);
            rpcReached = true;
            const { data, error } = await supabase.rpc('treasury_sync_salary_tree', { p_data_source_id: data_source_id, p_fiscal_year: fy, p_total: total, p_tree: tree, p_row_count: rows.length, p_triggered_by: triggered_by });
            if (error) throw new Error(error.message); res = data;
          } else if (ds.dataset_type === 'operating' || ds.dataset_type === 'revenue') {
            // Wide-format sources bind a different amount column — and a different
            // basis — for each fiscal year. Every other source resolves to itself.
            const { cm: yearCm, basis } = resolveYearColumns(cm, fy, ds.name);
            // A source may declare its basis once in column_mapping ("basis": "adopted"),
            // which is the common case: most feeds publish one kind of figure for every
            // year. A wide-format source's per-year basis wins, because there the kind of
            // money genuinely differs column by column. Neither is a guess — an absent
            // declaration stays NULL and the row keeps whatever basis it already had,
            // rather than being labelled by default.
            const effectiveBasis = basis ?? (cm.basis ?? null);
            const { tree, total } = buildBudgetTree(rows, yearCm);
            assertNonZeroBudget(ds, fy, rows.length, total, tree);
            rpcReached = true;
            const { data, error } = await supabase.rpc('treasury_sync_budget_tree', { p_data_source_id: data_source_id, p_fiscal_year: fy, p_dataset_type: ds.dataset_type, p_total: total, p_tree: tree, p_row_count: rows.length, p_triggered_by: triggered_by, p_basis: effectiveBasis });
            if (error) throw new Error(error.message); res = data;
          } else {
            res = { status: 'unsupported', error: `Unknown: ${ds.dataset_type}` };
            await logFailure(data_source_id, fy, `Unsupported dataset_type: ${ds.dataset_type}`,
              'unsupported_dataset_type', rows.length, triggered_by);
          }
        }
      } catch (e) {
        res = { status: 'error', error: (e as Error).message };
        // Reaching the RPC means it already logged; anything earlier would vanish.
        if (!rpcReached) {
          await logFailure(data_source_id, fy, (e as Error).message, 'pre_rpc', 0, triggered_by);
        }
      }
      results.push({ fiscal_year: fy, ...res });
    }
    return new Response(JSON.stringify({ data_source: ds.name, dataset_type: ds.dataset_type, fiscal_years: years, results,
      total_fetched: results.reduce((s, r) => s + (r.rows_fetched || 0), 0),
      total_inserted: results.reduce((s, r) => s + (r.rows_inserted || 0), 0) }, null, 2),
      { headers: { "Content-Type": "application/json" } });
  } catch (e) { console.error("Error:", e); return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500 }); }
});

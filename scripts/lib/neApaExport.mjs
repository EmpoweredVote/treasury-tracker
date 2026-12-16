/**
 * Nebraska Auditor of Public Accounts — Audit (Actual) Data Query export reader.
 *
 * NO SHEBANG — tests import from here. A `#!` on any module a test imports
 * breaks `npm test` on Windows (see scripts/lib/budgetAxes.mjs).
 *
 * PURE apart from `fetchExport`: the parser takes text and returns records, so
 * every rule below is testable from a committed fixture.
 *
 * ── THE REQUEST ─────────────────────────────────────────────────────────────
 *
 *   POST https://www.nebraska.gov/auditor/reports/index.cgi
 *        type=audit&csv=1&year=<YYYY>&subtype=<name>
 *     -> Content-disposition: inline; filename="export.csv"
 *
 * `type=audit` and `csv=1` are HIDDEN inputs; the Export button is
 * `onclick="$('#csv').val(1); $('#queryform').submit();"`. All four selects
 * (countyselect, subtype, name, year) are `multiple`, so one request can span
 * types and years. This module asks for ONE subtype and ONE year at a time so
 * that a failure names the thing that failed.
 *
 * ⚠⚠ POST ONLY. The same query sent as a GET returns the FORM PAGE (340 KB of
 * HTML, HTTP 200) rather than the export — verified 2026-12-03. So there is no
 * GET deep link to an entity-year, which is what forces the source_url rule in
 * `sourceUrlFor` below.
 *
 * ── ⚠⚠ TRAP 1: THE CSV IS TRANSPOSED ───────────────────────────────────────
 *
 * Entities are COLUMNS, not rows. The file is 16 rows by N+1 columns: row 0 is
 * `County`, row 2 `Name of Subdivision`, and column 0 holds the FIELD LABELS.
 * A row-wise parser reads the whole state as ONE record and finds nothing
 * wrong — it does not throw, it returns a single garbage entity. `parseExport`
 * therefore asserts the field labels in column 0 BY NAME before reading any
 * figure, so a publisher reshape fails loudly instead of transposing silently.
 *
 * ── ⚠⚠ TRAP 2: AN EMPTY EXPORT IS HTTP 200 ─────────────────────────────────
 *
 * A wrong `subtype` (e.g. "Cities" instead of "Cities and Villages") returns
 * 200 with a body of EXACTLY 15 newlines and nothing else — 15 bytes, all
 * 0x0a. So does the `?budget=1` sibling query when given a `year`. Measured
 * 2026-12-03, byte for byte identical in both cases.
 *
 * That is indistinguishable from "this state has no data" unless it is checked
 * for, which is why `assertNonEmptyExport` exists and why every entry point
 * here runs it. An empty export is a FAILURE, never an empty result set.
 *
 * ── ⚠⚠⚠ TRAP 3: THE FIGURES STOP AT FY2011 ─────────────────────────────────
 *
 * THE REGISTRY AND THE RECON BOTH SAID 2000-2026. THEY MEASURED THE FIELD NAMES
 * AND THE ENTITY COUNT, NOT THE CELLS. Measured 2026-12-03 on Cities and
 * Villages and on Counties, every year:
 *
 *     FY2001-FY2011   real figures, ~0% -> 100% report links
 *     FY2012-FY2025   EVERY financial cell is '*', ~100% report links
 *
 * The APA stopped publishing figures in the query when it started publishing
 * the audit PDFs, and `*` means "the number is in the linked report". The two
 * are INVERTED in time: the years with figures mostly lack documents and the
 * years with documents have no figures.
 *
 * A reader that coerces '*' to 0 loads an entire state of zero-dollar
 * governments and every tie gate passes, because 0 == 0 + 0 + 0 + 0. So '*'
 * parses to `null` (SUPPRESSED), never to 0, and `assertYearHasFigures`
 * refuses a year whose figures are wholly suppressed.
 *
 * ── ⚠⚠ TRAP 4: DUPLICATE COLUMNS FOR ONE ENTITY-YEAR ───────────────────────
 *
 * The same (name, county) appears TWICE in one year's export in 7 measured
 * cases across FY2001-FY2011 (FY2004 Duncan, FY2005 Dodge, FY2006
 * Coleridge/Overton/Stamford, FY2008 Platte Center, FY2010 Murray/Talmage).
 * Two distinct shapes, and only one of them is safe to resolve by "keep the
 * bigger one":
 *
 *   6 of 7  an all-zero `Waiver` placeholder beside a real `Audit` filing.
 *   1 of 7  FY2004 Duncan — BOTH columns non-zero, IDENTICAL totals
 *           (210,580.00 revenue / 295,807.00 expenditure / same fund
 *           balances) but DIFFERENT component breakdowns. The Audit column's
 *           components sum to its total; the Waiver column's sum to 124,771
 *           against a printed 210,580.
 *
 * So the rule is not "prefer Audit" and not "prefer non-zero" — it is
 * `pickCanonicalDuplicate`: keep the column whose own components tie to its own
 * printed total AND whose total is non-zero, and REFUSE if that leaves more
 * than one survivor. Both measured shapes resolve; a third shape stops the run.
 *
 * ── ⚠⚠ TRAP 5: THE WAIVER BREAKDOWN BROKE IN FY2004 ────────────────────────
 *
 * Measured over FY2001-FY2011, Cities and Villages + Counties, 6,868 columns:
 *
 *     Audit filings      4,091 of 4,091 tie.  ZERO breaks, all 11 years.
 *     Waiver FY2001-03     757 of   757 tie.
 *     Waiver FY2004-11   ~70% BREAK (172-183 per year, 1,423 total).
 *
 * The four revenue components sum to LESS than the printed total on a broken
 * row — the components are incomplete, the total is not. `Total Revenue/
 * Receipts - Expenditures = Change in Fund Balance` ties on ALL 6,868 columns.
 *
 * So the TOTALS are trustworthy throughout and the four-way SPLIT is not. A
 * loader must not publish a revenue tree that does not tie; `readEntity`
 * returns `revenueBreakdownTies: false` for those and the caller emits a
 * total-only tree rather than a wrong drill-down.
 *
 * ── ⚠ EXPENDITURES IS ONE FIGURE ───────────────────────────────────────────
 *
 * There is NO functional breakdown of spending in this source — same shape
 * limit as auto-memory reference_flat_source_icicle_limitation. Revenue drills
 * down four ways; spending does not drill down at all. Do not promise an
 * expenditure icicle from this source.
 */

/** The query endpoint. POST only — a GET returns the form page. */
export const NE_APA_ENDPOINT = 'https://www.nebraska.gov/auditor/reports/index.cgi';

/**
 * The landing page for the query, used as the source_url fallback. It is a
 * live GET-able page describing the dataset; it is NOT a deep link to a figure,
 * because none exists. See `sourceUrlFor`.
 */
export const NE_APA_LANDING = 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1';

// ⚠ The module's one import, and it is a pure one: `fundScope.mjs` has no
// imports of its own, no shebang, and touches neither disk nor database. The
// enum is imported rather than re-typed so `fundScopeFor` cannot drift from
// the value the registry stamps — a drift that would double a county's rows.
import { SCOPE } from './fundScope.mjs';

/**
 * ⚠⚠ THE PUBLISHER STRING CARRIES THE FILING TYPE, AND IT HAS TO.
 *
 * The APA's "Filing Type" column says, per entity-year, whether the figures
 * came from an AUDIT or from a WAIVER — a small subdivision excused from a full
 * audit under Neb. Rev. Stat. § 84-304(4). Measured FY2001-FY2011:
 *
 *     Counties              1,023 Audit    0 Waiver   (100% audited)
 *     Cities and Villages   3,068 Audit  2,769 Waiver (52.6% / 47.4%)
 *
 * Those are two different levels of assurance and they cannot share one label.
 * A single family would have to take the WEAKER branch — the registry's "mixed
 * source takes the weaker branch" rule — which would publish every one of
 * Nebraska's 93 counties, each fully audited in all eleven years, as
 * `self_reported_unaudited`. That understates assurance on ~4,100 of 6,860
 * entity-years.
 *
 * ⭐ So the branch travels in the data_source string, which is Florida's
 * convention here (`…, audit-reconciled`) and the mechanism the audit-grade
 * registry was given a `branch()` for when a family could NOT do this. Nebraska
 * can, because the APA publishes the filing type on every row, so two plain
 * families beat one branching one.
 */
export const DATA_SOURCE_BASE =
  'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query';

/** The two filing types the APA publishes, mapped to their data_source suffix. */
export const FILING_BRANCHES = Object.freeze({
  Audit: 'audit filing',
  Waiver: 'waiver filing',
});

/**
 * ⭐⭐ AND THE SUBDIVISION TYPE TRAVELS TOO, FOR COUNTIES ONLY.
 *
 * ⛔⛔ THE BLOCKER THIS CLEARS, AND IT HELD FOR THREE WEEKS. `Counties` and
 * `Cities and Villages` both produced `(audit filing)`, so 2,046 county rows
 * and 6,136 municipal ones shared ONE string — and a registry keyed on
 * `data_source` could not tell a county from a village. That is why FY2001-11
 * fund scope had to stay `unknown` for all 23,050 rows: the evidence for
 * `unknown` is a MUNICIPAL argument (a city whose separately-filed utility is
 * outside its figure), and a county files no utility at all.
 *
 * ⚠ Counties only. Townships keep the municipal branch: nobody has measured a
 * township's scope, and inventing a third family would assert that somebody
 * had.
 */
export const COUNTY_SUBTYPE = 'Counties';
const COUNTY_AUDIT_BRANCH = 'county audit filing';

/**
 * ⛔⛔⛔ THE THREE COUNTIES WHOSE QUERY FIGURE IS A DIFFERENT QUANTITY.
 *
 * Nebraska's three largest counties file GAAP, and for a GAAP filer the APA's
 * query figure is the GOVERNMENT-WIDE total — primary government INCLUDING
 * business-type activities, on the accrual basis — not the governmental-funds
 * total the other 90 counties report. Measured in the overlap years, six of
 * six checkable figures matching EXACTLY:
 *
 *     Sarpy   FY2011  70,624,024 / 63,649,441   (its government-wide summary)
 *     Sarpy   FY2010  67,757,495 / 66,805,636   (that table's prior-year column)
 *     Douglas FY2011  269,497,863 = 142,159,990 program + 127,337,873 general
 *                     263,036,085 = "Total primary government" expenses
 *
 * Douglas's GOVERNMENTAL FUNDS statement for the same year reads 237,538,243
 * plus 1,885,806 of other financing = 239,424,049, which is 11% BELOW the
 * published figure. An earlier reading had put a similar ratio down to normal
 * year-to-year variation; it does not survive a SAME-YEAR test. The gap was
 * never timing, it is business-type activity.
 *
 * ⚠ LANCASTER IS UNVERIFIED AND HELD HERE ANYWAY. Pages 5-17 of its FY2011
 * report carry ZERO characters — rasterised statements inside an otherwise
 * born-digital PDF. It joins the set because every year in which detection
 * could run at all (FY2011, and FY2012-FY2025 across 38 documents) names
 * exactly these three counties and no others.
 *
 * ⚠⚠ FY2001-FY2009 IS INFERENCE, NOT MEASUREMENT. The APA publishes no report
 * link before FY2008, so which basis these three filed in those years cannot
 * be checked. Holding them at `unknown` is the conservative direction: it
 * withholds a comparability claim rather than making one.
 *
 * ⛔ Keyed on the APA's OWN printed name, the same identity `sourceEntityKey`
 * uses, so a re-spelling cannot quietly drop a county out of the set.
 */
export const GAAP_FILER_COUNTIES = Object.freeze([
  'Douglas County',    // Omaha
  'Lancaster County',  // Lincoln
  'Sarpy County',      // Papillion
]);
const COUNTY_GAAP_BRANCH = 'county audit filing, GAAP filer';

/**
 * The publisher string for one entity-year.
 *
 * ⚠⚠ THROWS on an unrecognised filing type rather than defaulting. A new third
 * value would otherwise land silently in whichever branch the default chose,
 * and a wrong audit grade is a claim about assurance — the one thing this
 * registry is built never to overstate.
 */
export function dataSourceFor(entity) {
  const who = `${entity?.name ?? '?'} (${entity?.county ?? '?'}) FY${entity?.fiscalYear ?? '?'}`;

  // ⚠⚠ THE SUBDIVISION TYPE IS CHECKED FIRST AND HAS NO DEFAULT. A county row
  // arriving without it would fall into the municipal family and inherit a
  // fund scope measured on utilities a county does not have.
  const subtype = entity?.typeOfSubdivision;
  if (!Object.prototype.hasOwnProperty.call(SCOPED_SUBTYPES, subtype ?? '')) {
    throw new Error(
      `${who}: unrecognised subdivision type ${JSON.stringify(subtype ?? null)}. In scope are ` +
      `${Object.keys(SCOPED_SUBTYPES).join(', ')}, and the subdivision type decides whether this ` +
      'is the county family — refusing to guess.');
  }

  const branch = FILING_BRANCHES[entity?.filingType];
  if (!branch) {
    throw new Error(
      `${who}: unrecognised Filing Type "${entity?.filingType}". Known values are ` +
      `${Object.keys(FILING_BRANCHES).join(' and ')}, and the filing type decides the ` +
      'audit grade — refusing to guess which branch this belongs in.');
  }

  if (subtype === COUNTY_SUBTYPE) {
    // ⛔ Measured FY2001-FY2011: counties filed 1,023 audits and ZERO waivers.
    // A county waiver would be a different level of assurance AND a fund scope
    // nobody has measured — the county finding rests on audited statements.
    if (entity.filingType !== 'Audit') {
      throw new Error(
        `${who}: a county with Filing Type "${entity.filingType}" — but counties filed 1,023 ` +
        'audits and NO waiver in FY2001-FY2011, and the county fund scope was measured against ' +
        'audited statements only. Refusing to publish a county waiver under either family; ' +
        'measure it before naming it.');
    }
    return GAAP_FILER_COUNTIES.includes(entity.name)
      ? `${DATA_SOURCE_BASE} (${COUNTY_GAAP_BRANCH})`
      : `${DATA_SOURCE_BASE} (${COUNTY_AUDIT_BRANCH})`;
  }

  return `${DATA_SOURCE_BASE} (${branch})`;
}

/**
 * The fund scope for one entity-year.
 *
 * ⛔⛔⛔ THIS EXISTS BECAUSE `p_fund_scope` IS PART OF THE WRITE KEY, AND A
 * CONSTANT HERE WOULD CONTRADICT THE REGISTRY. `treasury_sync_city_budget`
 * looks a row up by (municipality, fiscal_year, dataset_type, period_label,
 * FUND SCOPE, basis) — the same six columns as the unique index — so a loader
 * passing `unknown` for a county the registry stamps `total_governmental` does
 * not update the live row. It INSERTS A SECOND ONE and the county doubles.
 *
 * ⚠ That is also why the FY2001-11 narrowing could not be done by re-running
 * this loader over the existing rows: the write key moves with the value being
 * changed. It was done as an in-place re-stamp instead, and this function is
 * what keeps a FUTURE run agreeing with it.
 *
 * ⚠⚠ Counties only — see `ne-apa-county-query-tg` in fundScopeRegistry for the
 * measurement, and the entry above it for why the municipal half stays
 * `unknown`. This must return exactly what the registry would stamp for
 * `dataSourceFor(entity)`; a test asserts the two agree family by family.
 */
export function fundScopeFor(entity) {
  // ⚠ The GAAP-filer branch falls through to UNKNOWN deliberately: its figure
  // is government-wide, and no enum member describes that. See
  // GAAP_FILER_COUNTIES.
  return dataSourceFor(entity).endsWith(`(${COUNTY_AUDIT_BRANCH})`)
    ? SCOPE.TOTAL_GOVERNMENTAL
    : SCOPE.UNKNOWN;
}

/** Every data_source string this loader can write. Used by the never-overwrite guard. */
export const DATA_SOURCE_NAMES = Object.freeze(
  [...Object.values(FILING_BRANCHES), COUNTY_AUDIT_BRANCH, COUNTY_GAAP_BRANCH]
    .map((b) => `${DATA_SOURCE_BASE} (${b})`));

/**
 * The years this source actually carries figures for.
 *
 * ⚠ NOT the 2000-2026 the form offers. FY2000 is excluded as well as
 * FY2012-FY2026: FY2000 returns only 176 of ~531 municipalities (a third of
 * the state), so it is a PARTIAL year, not a thin one. FY2001 is the first
 * year with full coverage and FY2011 the last with any figures at all.
 */
export const FIGURE_YEARS = Object.freeze({ first: 2001, last: 2011 });

/**
 * The subdivision types this loader is scoped to, and the TT entity_type each
 * maps to. Scope decided 2026-12-03: general-purpose governments plus
 * townships. The APA publishes 25 types; the other 22 are school districts
 * (excluded by decision), education authorities, and special districts.
 *
 * ⚠ 'Cities and Villages' is ONE subtype covering BOTH legal classes, and the
 * export does not say which is which — Nebraska classes municipalities by
 * population (village under 800, second class 800-5,000, first class
 * 5,000-100,000, primary, metropolitan) and the APA does not print the class.
 * The split comes from the Census place file's own NAME suffix
 * ("Abie village" / "Omaha city"), which is why the roster builder is a
 * separate step and this map carries `null` here.
 *
 * ⚠⚠ 'Cities and Villages - Utilities' and 'County Proprietary Funds' are
 * COMPANION filings covering the same governments' proprietary operations.
 * They are deliberately NOT in scope: loading one alongside its parent would
 * add a second 'operating' row for the same government-year. The utilities
 * entities are separately NAMED ("Hastings Utilities", not "Hastings"), so
 * they would not collide — they would quietly double a city's spending.
 */
export const SCOPED_SUBTYPES = Object.freeze({
  'Cities and Villages': null,
  Counties: 'county',
  Townships: 'township',
});

/** Row labels, in the exact published order. Asserted by name before any read. */
export const FIELD_LABELS = Object.freeze([
  'County',
  'Type of Subdivision',
  'Name of Subdivision',
  'Data for Fiscal Year',
  'Link to Report if Available',
  'Filing Type',
  'Revenue/Receipts: Property Tax',
  'Revenue/Receipts: Other Taxes',
  'Revenue/Receipts: Intergovernmental',
  'Revenue/Receipts: Other',
  'Total Revenue/Receipts',
  'Expenditures',
  'Change in Fund Balance',
  'Beginning Fund Balance',
  'Ending Fund Balance',
  'Capital Assets Included in Fund Balance',
]);

/** The four revenue components, in published order. These form the tree. */
export const REVENUE_COMPONENTS = Object.freeze([
  'Revenue/Receipts: Property Tax',
  'Revenue/Receipts: Other Taxes',
  'Revenue/Receipts: Intergovernmental',
  'Revenue/Receipts: Other',
]);

/** Display names for the revenue tree leaves — the label without the prefix. */
export const REVENUE_LEAF_NAMES = Object.freeze({
  'Revenue/Receipts: Property Tax': 'Property Tax',
  'Revenue/Receipts: Other Taxes': 'Other Taxes',
  'Revenue/Receipts: Intergovernmental': 'Intergovernmental',
  'Revenue/Receipts: Other': 'Other Revenue',
});

/**
 * The exact body the endpoint returns for a query that matched nothing:
 * 15 newlines, 15 bytes. Measured byte-for-byte 2026-12-03 for both a wrong
 * subtype and the `?budget=1` sibling.
 */
export const EMPTY_EXPORT_BODY = '\n'.repeat(15);

// ── Parsing primitives ──────────────────────────────────────────────────────

/**
 * Minimal RFC-4180 CSV reader.
 *
 * ⚠⚠ A `"` OPENS A QUOTED FIELD ONLY AT THE START OF A FIELD. Everywhere else
 * it is literal content. This is not pedantry about the spec — it is the
 * difference between reading the report links and silently losing every one of
 * them.
 *
 * The APA writes the link cell as a bare Excel formula with NO surrounding
 * quotes, because the URL contains no comma:
 *
 *     Link to Report if Available,=HYPERLINK("https://…Audit_Report.pdf"),…
 *
 * A reader that flips into "quoted" on any `"` consumes both of those quotes as
 * delimiters and yields `=HYPERLINK(https://…)` — still a plausible-looking
 * string containing a URL, so nothing downstream throws. `parseReportLink` then
 * matches nothing and EVERY row silently falls back to citing the dataset. That
 * is exactly what happened on the first live run: 0 of 93 counties resolved a
 * link, against 93 of 93 present in the bytes.
 *
 * ⚠ So the fixture-backed test for this must use the UNQUOTED shape the
 * publisher actually sends. A test built on a quoted field passes against a
 * reader that cannot read the real file.
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let atFieldStart = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { quoted = false; }
      } else field += ch;
      continue;
    }
    if (ch === '"' && atFieldStart) { quoted = true; atFieldStart = false; continue; }
    if (ch === ',') { row.push(field); field = ''; atFieldStart = true; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; atFieldStart = true; continue;
    }
    field += ch;
    atFieldStart = false;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * Money -> integer CENTS, or null when the publisher suppressed it.
 *
 * ⚠⚠ INTEGER CENTS, NOT FLOATS. The tie gates below compare sums for EXACT
 * equality, which is the only comparison that catches a mis-parse rather than
 * absorbing it into a tolerance. In floating point, FY2008 Platte Center's
 * 39653.74 + 10947.15 + 55997.94 + 101106.45 does not equal 207705.28.
 *
 * ⚠⚠⚠ '*' IS NOT ZERO. Returning 0 here would load FY2012-FY2025 as a state of
 * zero-dollar governments with every tie gate passing. See TRAP 3.
 *
 * ⚠ An empty cell is also null, not 0 — the trailing column of every export is
 * empty and must not read as a government that raised nothing.
 */
export function parseMoney(raw) {
  const s = String(raw ?? '').trim().replace(/[$,]/g, '');
  if (s === '' || s === '*') return null;
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return sign * cents;
}

/** Cents -> dollars, for the figures handed to the database. */
export const centsToDollars = (c) => (c == null ? null : c / 100);

/**
 * The report URL out of an `=HYPERLINK("…")` cell, or null.
 *
 * ⚠ The cell is an EXCEL FORMULA, not a bare URL — the export is served as
 * `application/msexcel`. A loader that used the cell verbatim would store
 * `=HYPERLINK("https://…")` as the source_url and the link would be dead on
 * arrival, which no gate downstream would catch because the string is
 * non-empty and contains a URL.
 */
export function parseReportLink(raw) {
  const m = /=HYPERLINK\(\s*"([^"]+)"/i.exec(String(raw ?? ''));
  return m ? m[1] : null;
}

/**
 * ⛔⛔⛔ THE PUBLISHER'S OWN TWO PAGES DISAGREE ABOUT ONE FILENAME, AND ONLY ONE
 * OF THEM WORKS. This table is that disagreement, written down.
 *
 * The audit query (`reports/index.cgi`, the export this module reads) links
 * Dawes County FY2016 as `…Audit_Report_and_Management_Letter.pdf`. That URL
 * returns HTTP 404 `text/html` — measured 2026-12-15, and again against a
 * freshly fetched export, so it is not a stale cache. The APA's entity file
 * search (`FileSearch/entityresults.cgi?id=Dawes County`) links the same
 * document as `…Audit_Report_and_Management_Letter..pdf`, with TWO dots, and
 * that URL returns HTTP 200, `application/pdf`, 1,358,794 bytes. The file was
 * stored with a doubled extension separator and only one index knows it.
 *
 * ── ⚠⚠ WHY THIS IS NOT THE FORBIDDEN CONSTRUCTION ───────────────────────────
 *
 * `sourceUrlFor` below records that a missing link must never be DERIVED: the
 * obvious `Audits_Filed/<Name>_FY<Y>.pdf` guess was probed and manufactures
 * citations to documents that were never filed. Nothing here is derived. Each
 * value is a URL a DIFFERENT PAGE OF THE PUBLISHER'S prints, which was then
 * fetched and seen to be a PDF. A pattern would be a guess; a fetched string
 * is a measurement.
 *
 * ⛔ So the table is keyed on the WHOLE dead URL, never a prefix or a pattern.
 * A loose match would silently rewrite Dawes FY2017 and every other CO23 link,
 * and nobody fetched those. One entry, one document, one verification each.
 */
export const REPORT_LINK_CORRECTIONS = Object.freeze({
  // Dawes County FY2016 — the only NOT_FETCHED row in a 1,302-document census.
  ['https://auditors.nebraska.gov/APA_Reports/2016/'
    + 'CO23-09062016-July_1_2015_through_June_30_2016_Audit_Report_and_Management_Letter.pdf']:
    'https://auditors.nebraska.gov/APA_Reports/2016/'
    + 'CO23-09062016-July_1_2015_through_June_30_2016_Audit_Report_and_Management_Letter..pdf',
});

/**
 * One report link, corrected if it is one of the handful the publisher prints
 * wrongly. Everything else — including `null` — comes back untouched.
 */
export function correctReportLink(url) {
  if (typeof url !== 'string') return url;
  return Object.prototype.hasOwnProperty.call(REPORT_LINK_CORRECTIONS, url)
    ? REPORT_LINK_CORRECTIONS[url]
    : url;
}

// ── Gates ───────────────────────────────────────────────────────────────────

/**
 * TRAP 2. Throws on the 15-newline empty body, on a truncated body, and on the
 * form page the endpoint serves for a GET or a malformed POST.
 */
export function assertNonEmptyExport(text, { subtype, fiscalYear } = {}) {
  const what = `subtype="${subtype ?? '?'}" FY${fiscalYear ?? '?'}`;
  const body = String(text ?? '');

  if (/^\s*<!DOCTYPE|^\s*<html/i.test(body)) {
    throw new Error(
      `NE APA returned the FORM PAGE rather than an export for ${what}. The query is ` +
      'POST-only and needs type=audit&csv=1 — a GET, or a POST missing those hidden ' +
      'inputs, serves ~340 KB of HTML with HTTP 200.');
  }
  if (body.trim() === '') {
    throw new Error(
      `NE APA returned an EMPTY export (HTTP 200, ${body.length} bytes, no columns) for ` +
      `${what}. This is the publisher's "matched nothing" response, NOT a subdivision ` +
      'type with no data. The commonest cause is a wrong subtype — the value is ' +
      '"Cities and Villages", not "Cities". Verify the subtype against the form\'s own ' +
      'option list before retrying.');
  }
  const rows = parseCsv(body);
  if (rows.length < FIELD_LABELS.length || rows.every((r) => r.length < 2)) {
    throw new Error(
      `NE APA export for ${what} has ${rows.length} row(s) and no entity columns — ` +
      'an empty or truncated export. Refusing to treat it as a result set.');
  }
  return rows;
}

/**
 * TRAP 1. The field labels must stand in column 0, in order, before any figure
 * is read out of a row index.
 */
export function assertTransposedLayout(rows, { subtype, fiscalYear } = {}) {
  const got = rows.slice(0, FIELD_LABELS.length).map((r) => String(r[0] ?? '').trim());
  const bad = [];
  FIELD_LABELS.forEach((want, i) => {
    if (got[i] !== want) bad.push(`row ${i}: expected "${want}", found "${got[i] ?? '(missing)'}"`);
  });
  if (bad.length) {
    throw new Error(
      `NE APA export layout changed for subtype="${subtype ?? '?'}" FY${fiscalYear ?? '?'} — ` +
      `${bad.length} of ${FIELD_LABELS.length} field labels do not match:\n    ` +
      `${bad.join('\n    ')}\n  The export is TRANSPOSED (entities are columns); these labels ` +
      'are column 0. Re-probe the export before loading — do NOT read by row index.');
  }
}

/**
 * TRAP 3. Refuses a year whose figures are wholly suppressed.
 *
 * ⚠ Checks TOTAL REVENUE across every column, because that is the field the
 * publisher suppresses wholesale. A year is acceptable only if at least one
 * column carries a real figure; FY2012+ carry none.
 */
export function assertYearHasFigures(entities, { subtype, fiscalYear } = {}) {
  const withFigures = entities.filter((e) => e.totalRevenue != null).length;
  if (withFigures === 0) {
    throw new Error(
      `NE APA FY${fiscalYear ?? '?'} "${subtype ?? '?'}": all ${entities.length} entities have ` +
      "'*' for every figure, so this year carries NO DATA — only pointers to the audit PDFs.\n" +
      `  The APA publishes figures in this query for FY${FIGURE_YEARS.first}-FY${FIGURE_YEARS.last} ` +
      'ONLY; from FY2012 the figures live exclusively in the per-entity report PDFs.\n' +
      "  '*' MUST NOT be read as 0 — doing so loads a state of zero-dollar governments " +
      'that passes every tie gate.');
  }
  return withFigures;
}

// ── Entity reading ──────────────────────────────────────────────────────────

/**
 * One column -> one record. Figures are integer cents or null.
 *
 * `revenueBreakdownTies` is the TRAP 5 verdict: whether this column's own four
 * components sum to its own printed total. The caller decides what to do about
 * a false — this function does not drop the row, because the TOTAL is still
 * good and is what most of TT shows.
 */
export function readColumn(rows, col) {
  const cell = (i) => String(rows[i]?.[col] ?? '').trim();
  const money = (i) => parseMoney(rows[i]?.[col]);

  const name = cell(2);
  if (!name) return null; // the trailing empty column every export carries

  const components = REVENUE_COMPONENTS.map((label) => ({
    label,
    name: REVENUE_LEAF_NAMES[label],
    cents: money(FIELD_LABELS.indexOf(label)),
  }));
  const totalRevenue = money(10);
  const expenditures = money(11);
  const changeInFundBalance = money(12);
  const beginningFundBalance = money(13);
  const endingFundBalance = money(14);

  const haveAllComponents = components.every((c) => c.cents != null);
  const componentSum = haveAllComponents
    ? components.reduce((s, c) => s + c.cents, 0)
    : null;

  return {
    name,
    county: cell(0),
    typeOfSubdivision: cell(1),
    fiscalYear: Number(cell(3)) || null,
    // ⚠ Corrected HERE and nowhere else, because this is the one place an
    // entity record is built — so the figure reader, the pointer reader, the
    // document fetcher and `sourceUrlFor` all see the same string.
    reportUrl: correctReportLink(parseReportLink(rows[4]?.[col])),
    filingType: cell(5) || null,
    components,
    componentSum,
    totalRevenue,
    expenditures,
    changeInFundBalance,
    beginningFundBalance,
    endingFundBalance,
    capitalAssets: money(15),
    // TRAP 5. Null totals cannot tie either way, so they are not "ties".
    revenueBreakdownTies:
      componentSum != null && totalRevenue != null && componentSum === totalRevenue,
  };
}

/**
 * ⚠⚠⚠ TRAP 6: AN ALL-ZERO ROW IS A NON-FILING, NOT A GOVERNMENT THAT SPENT $0.
 *
 * The APA emits a row whose SIX financial fields are all zero — revenue,
 * expenditures, both fund balances and capital assets — when nothing was
 * filed. This is not a guess about the publisher: it is the SAME behaviour
 * already proven in TRAP 4, where six of the seven duplicate columns are an
 * all-zero `Waiver` placeholder sitting beside a real `Audit` row for the same
 * entity-year. `pickCanonicalDuplicate` already refuses those. This refuses
 * them when they arrive alone.
 *
 * ⚠ A real government holds SOME cash. A township reporting no revenue, no
 * spending, no opening balance, no closing balance and no capital assets has
 * not had a quiet year — it has no data. Writing it publishes a $0 that no
 * one measured, and a reader cannot tell that apart from a township that truly
 * levied nothing.
 *
 * ⭐ MEASURED FY2001-FY2011, and it is a TOWNSHIP-ONLY shape:
 *
 *     Counties             1,023 entity-years,     0 all-zero
 *     Cities and Villages  5,837 entity-years,     0 all-zero
 *     Townships            4,874 entity-years,   209 all-zero
 *
 * ⚠⚠ THE FUND-BALANCE TEST IS WHAT MAKES THIS SAFE. 218 township-years report
 * zero revenue AND zero expenditures, but NINE of them carry a real fund
 * balance — a township that genuinely raised and spent nothing while holding
 * money. Those are KEPT. Only the 209 with nothing anywhere are dropped.
 * Testing revenue and expenditure alone would have discarded nine true filings.
 *
 * Matches Iowa's precedent, which skips all-zero city-years rather than writing
 * them as $0 (see scripts/data/fundScopeExpectations.mjs, 'ia-dom-city-flat').
 */
export function isEmptyFiling(entity) {
  const fields = [
    entity?.totalRevenue, entity?.expenditures, entity?.beginningFundBalance,
    entity?.endingFundBalance, entity?.capitalAssets,
    ...(entity?.components ?? []).map((c) => c.cents),
  ];
  // ⚠ A suppressed ('*') field is NOT a zero and must not make a row look
  // empty — that is TRAP 3 arriving through a different door.
  if (fields.some((v) => v == null)) return false;
  return fields.every((v) => v === 0);
}

/**
 * TRAP 4. Resolve duplicate columns for one (name, county).
 *
 * Keeps the column whose components tie to its own total AND whose total is
 * non-zero. Refuses rather than guessing if that leaves none or more than one.
 *
 * ⚠ Deliberately NOT "prefer Audit over Waiver": FY2004 Duncan's two columns
 * carry identical totals and different breakdowns, and the filing type is the
 * only thing distinguishing them — so a rule keyed on the LABEL would be
 * guessing, while a rule keyed on the ARITHMETIC is checking. The arithmetic
 * happens to pick the Audit column in all 7 measured cases.
 */
export function pickCanonicalDuplicate(candidates, { fiscalYear } = {}) {
  if (candidates.length === 1) return candidates[0];
  const survivors = candidates.filter(
    (c) => c.revenueBreakdownTies && c.totalRevenue !== 0 && c.totalRevenue != null);
  const describe = () => candidates
    .map((c) => `filing=${c.filingType} total=${centsToDollars(c.totalRevenue)} ` +
                `components=${centsToDollars(c.componentSum)} ties=${c.revenueBreakdownTies}`)
    .join('\n      ');
  if (survivors.length === 1) return survivors[0];
  throw new Error(
    `NE APA FY${fiscalYear ?? '?'}: "${candidates[0].name}" (${candidates[0].county}) appears in ` +
    `${candidates.length} columns and ${survivors.length} of them tie with a non-zero total — ` +
    'cannot choose. Columns:\n      ' + describe() +
    '\n  Resolve this by hand before loading; do NOT let two columns write one entity-year.');
}

/**
 * Parse a whole export. Runs every gate, then folds duplicate columns.
 *
 * @returns {{entities: object[], suppressed: number, duplicatesResolved: object[]}}
 */
export function parseExport(text, { subtype, fiscalYear } = {}) {
  const rows = assertNonEmptyExport(text, { subtype, fiscalYear });
  assertTransposedLayout(rows, { subtype, fiscalYear });

  const width = Math.max(...rows.slice(0, FIELD_LABELS.length).map((r) => r.length));
  const columns = [];
  for (let c = 1; c < width; c++) {
    const rec = readColumn(rows, c);
    if (rec) columns.push(rec);
  }

  assertYearHasFigures(columns, { subtype, fiscalYear });

  const byKey = new Map();
  for (const rec of columns) {
    const key = `${rec.name}|${rec.county}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(rec);
  }
  const entities = [];
  const duplicatesResolved = [];
  for (const [key, group] of byKey) {
    if (group.length > 1) duplicatesResolved.push({ key, columns: group.length });
    entities.push(pickCanonicalDuplicate(group, { fiscalYear }));
  }

  return {
    entities,
    suppressed: columns.filter((e) => e.totalRevenue == null).length,
    duplicatesResolved,
    // ⚠ The bytes as served, so a caller can cache EXACTLY what it parsed.
    // Caching a re-serialized form would let a cache round-trip quietly change
    // the thing the gates ran against.
    raw: String(text ?? ''),
  };
}

/**
 * The years this query carries POINTERS for and no figures at all.
 *
 * ⚠ FY2026 is excluded: the form offers it, but a fiscal year that has not
 * ended cannot have been filed. The last year with filings is FY2025.
 */
export const POINTER_YEARS = Object.freeze({ first: 2012, last: 2025 });

/**
 * ⭐⭐ THE SAME EXPORT READ FOR ITS POINTERS INSTEAD OF ITS FIGURES.
 *
 * From FY2012 the APA prints '*' in every financial cell and publishes the
 * numbers only inside each government's own audit PDF. `parseExport` REFUSES
 * those years, and it is right to — a figure reader that accepted them would
 * load a state of zero-dollar governments. But the rows are not empty: they
 * still carry the county, the subdivision type, the FILING TYPE and, usually,
 * a link to the document. That is exactly what a PDF route needs, and there is
 * no other published index of those documents.
 *
 * ⛔⛔ SO THIS ASSERTS THE OPPOSITE OF `assertYearHasFigures`, AND THAT
 * INVERSION IS THE WHOLE POINT. A pointer year that suddenly carries figures
 * is not a windfall to be read quietly — it means the APA started publishing
 * again, and two routes would then be writing the same government-year from
 * two different documents. Refusing is the only safe answer: a human has to
 * decide which source wins before either one loads.
 *
 * ⚠ Returns records in the SAME shape `parseExport` returns, every financial
 * field `null`. Nothing downstream may read a figure off one of these.
 */
export function parsePointerExport(text, { subtype, fiscalYear } = {}) {
  const rows = assertNonEmptyExport(text, { subtype, fiscalYear });
  assertTransposedLayout(rows, { subtype, fiscalYear });

  const width = Math.max(...rows.slice(0, FIELD_LABELS.length).map((r) => r.length));
  const columns = [];
  for (let c = 1; c < width; c++) {
    const rec = readColumn(rows, c);
    if (rec) columns.push(rec);
  }

  const withFigures = columns.filter((e) => e.totalRevenue != null);
  if (withFigures.length) {
    throw new Error(
      `NE APA FY${fiscalYear ?? '?'} "${subtype ?? '?'}": ${withFigures.length} of ` +
      `${columns.length} columns carry REAL FIGURES, but this reader was asked for a ` +
      'pointer-only year.\n' +
      '  FY2012+ is supposed to publish \'*\' everywhere and keep the numbers in the audit ' +
      'PDFs. Figures here mean the APA changed what it publishes.\n' +
      '  REFUSING, because the PDF route and the query route would then both write this ' +
      `government-year from different documents (first: ${withFigures[0].name}).`);
  }

  const byKey = new Map();
  for (const rec of columns) {
    const key = `${rec.name}|${rec.county}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(rec);
  }
  // ⚠ `pickCanonicalDuplicate` prefers the column with figures and cannot here,
  // so a duplicate is resolved on the REPORT LINK instead: a placeholder row
  // carries none. Where neither or both carry one the first is taken and the
  // duplicate is REPORTED, never silently merged.
  const entities = [];
  const duplicatesResolved = [];
  for (const [key, group] of byKey) {
    if (group.length > 1) duplicatesResolved.push({ key, columns: group.length });
    entities.push(group.find((g) => g.reportUrl) ?? group[0]);
  }

  return { entities, duplicatesResolved, raw: String(text ?? '') };
}

// ── source_url ──────────────────────────────────────────────────────────────

/**
 * The citation for one entity-year.
 *
 * ⭐⭐ THE REPORT URL IS NOT DERIVABLE, SO A MISSING LINK IS NOT A GAP TO FILL.
 * The obvious construction `Audits_Filed/<Name>_FY<Y>.pdf` was probed against
 * years the export leaves blank — Ainsworth_FY2005, Ainsworth_FY2008 and
 * Alliance_FY2005 all return HTTP 404 `text/html`, while Alda_FY2009, which the
 * export DOES link, returns 206 `application/pdf` on a byte-range request. The
 * link is present exactly when the document exists. Deriving one would
 * manufacture a citation to a document that was never filed, which is the
 * failure auto-memory reference_source_url_never_verified records.
 *
 * So:
 *   link present  -> the per-entity audit report. A real document for a real
 *                    figure, verified live by a byte-range GET (the probe that
 *                    ANSWERS — see reference_source_url_gate; a bare HEAD and a
 *                    node fetch are both refused by this host).
 *   link absent   -> the query landing page, which is live, GET-able and
 *                    describes the dataset. It is NOT a deep link, because the
 *                    query is POST-only and no deep link exists. The exact
 *                    parameters that produced the figure travel in
 *                    `sourceNote` so the read is reproducible by hand.
 *
 * ⚠ The fallback is the honest option, not a good one: it cites the dataset
 * rather than the figure. Coverage of the real thing is 0% in FY2001-2008,
 * 8-100% in FY2009-2011 (counties reach 100% from FY2009, municipalities 97%
 * at FY2011). Rows on the fallback must carry a figure flag saying so.
 *
 * ── ⚠⚠ A TOWNSHIP'S DOCUMENT IS A BUDGET FILING, NOT AN AUDIT ──────────────
 *
 * Measured over FY2001-FY2011, by the directory the APA links into:
 *
 *     Cities and Villages   752 /Audits_Filed/
 *     Counties              244 /Audits_Filed/ + 37 /APA_Reports/
 *     Townships             303 /Budgets_Filed/ + 27 /Audits_Filed/
 *
 * So a township citation usually points at `Budgets_Filed/<Name>_<County>_
 * B<yy><yy>.pdf`, and that LOOKS like a budget document standing behind an
 * actual figure. It is not a mismatch, and it was checked rather than assumed:
 * the PDF is the APA's audit-waiver approval letter bundled with the township's
 * Nebraska budget form, and the form's PRIOR-YEAR ACTUAL column is the year the
 * query publishes. Adams Township, Gage County B1112 carries both the letter
 * ("the audit waiver request ... for the fiscal year ended June 30, 2011") and
 * the figures the FY2011 row reports.
 *
 * ⚠ Every township entity-year is a WAIVER — 4,874 of 4,874 — so they all take
 * the `(waiver filing)` family and `self_reported_unaudited`. None is audited,
 * and the 27 that link into /Audits_Filed/ do not change that: the Filing Type
 * column, not the directory, is what the audit grade keys on.
 */
export function sourceUrlFor(entity) {
  if (entity.reportUrl) {
    return { url: entity.reportUrl, cited: 'report', sourceNote: null };
  }
  return {
    url: NE_APA_LANDING,
    cited: 'dataset',
    sourceNote:
      `POST ${NE_APA_ENDPOINT} type=audit&csv=1&year=${entity.fiscalYear}` +
      `&subtype=${entity.typeOfSubdivision} -> column "${entity.name}" (${entity.county})`,
  };
}

// ── Fetch ───────────────────────────────────────────────────────────────────

/**
 * One subtype, one year.
 *
 * ⚠ `fetch` is fine HERE — the nebraska.gov query endpoint accepts it. The
 * host that refuses a node fetch is `auditors.nebraska.gov`, which serves the
 * PDFs, not this one. Verify a report URL with curl and a byte range.
 *
 * ⚠⚠ auditors.nebraska.gov RATE-LIMITS: 13 of 14 rapid sequential PDF requests
 * failed at the CONNECTION level (curl exit, HTTP 000 — not 404), while the
 * same URLs fetched fine one at a time. Any PDF-chasing work must pace itself,
 * and must not read a connection failure as a dead document.
 */
export async function fetchExport({ subtype, fiscalYear, fetchImpl = fetch }) {
  if (!Object.prototype.hasOwnProperty.call(SCOPED_SUBTYPES, subtype)) {
    throw new Error(
      `"${subtype}" is not a scoped subdivision type. In scope: ` +
      `${Object.keys(SCOPED_SUBTYPES).join(', ')}. ⚠ A subtype the APA does not know ` +
      'returns HTTP 200 with an EMPTY body, not an error.');
  }
  const body = new URLSearchParams({
    type: 'audit', csv: '1', year: String(fiscalYear), subtype,
  });
  const res = await fetchImpl(NE_APA_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    throw new Error(`NE APA export failed: HTTP ${res.status} for "${subtype}" FY${fiscalYear}`);
  }
  const text = await res.text();
  return parseExport(text, { subtype, fiscalYear });
}

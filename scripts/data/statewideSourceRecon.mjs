/**
 * WHICH STATES PUBLISH BULK LOCAL-GOVERNMENT FINANCIAL DATA.
 *
 * NO SHEBANG — a test imports this.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * ⭐ THE TEST, AND IT IS THE ONLY QUESTION THAT MATTERS
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Every state TT has loaded statewide shares one shape:
 *
 *   ONE state agency, with a filing mandate, publishing ONE free downloadable
 *   file (or one queryable API) per year, covering EVERY local government.
 *
 * ⚠⚠ The recon question is NEVER "does the state collect this?" — nearly all
 * do, by statute, and the collection is usually large and mandatory. The
 * question is **"bulk file, or per-entity app?"** That single distinction is
 * the difference between a week of work and a scraping project, and it is the
 * thing a search result will not tell you.
 *
 * ⚠⚠⚠ A MANDATE PLUS A PUBLIC PORTAL IS NOT A BULK FILE, and the portal is
 * exactly what makes a state LOOK ready when it is not. Illinois collects
 * 9,200 filings a year and publishes none of them as a file.
 *
 * ── HOW TO PROBE A STATE (repeat this, do not re-derive it) ────────────────
 *
 * 1. SEARCH for the agency's local-government financial reporting page.
 *    ⚠ Do NOT guess deep URLs. A first pass that guessed ten of them returned
 *    eight 404s and two 403s — zero findings and ten wasted fetches.
 * 2. FETCH the page with curl, following redirects.
 *    ⚠ curl, never node fetch: #394 measured hosts that refuse node outright
 *    while serving curl, so a node 403 is a fact about node.
 *    ⚠ Send a browser UA + `Sec-Fetch-Mode: navigate`; several state sites
 *    403 a bare client ([[reference_oregon_cities_onboarding]]).
 * 3. GREP the HTML for `href="….csv|.xlsx|.xls|.zip|.json|.mdb|.accdb"`.
 *    Zero hits across the agency's own pages is the finding.
 * 4. If the state has an open-data portal, query the Socrata catalog:
 *    `api.us.socrata.com/api/catalog/v1?domains=<domain>&q=…`
 *    ⭐⭐ THEN CHECK `assetType` ON THE ASSET ITSELF. Washington's
 *    "Local Government Entity Financial Data tools" is `assetType: href` — a
 *    BOOKMARK with no rows and no SODA endpoint. A catalog hit is not a
 *    dataset.
 * 5. VERIFY the file is a file: fetch it and read the magic bytes. `PK` is a
 *    zip/xlsx, `d0cf11e0a1b11ae1` is OLE (legacy .xls/.mdb), `<!DOCTYPE` is a
 *    themed 404 wearing a 200 ([[reference_ohio_aos_financial_data]]).
 *
 * ── VERDICTS ──────────────────────────────────────────────────────────────
 *
 *   loaded          already in TT statewide
 *   bulk_file       ✅ free downloadable file(s) covering all locals
 *   bulk_api        ✅ queryable open-data table covering all locals
 *   partial_bulk    ◐ bulk for SOME years/entity types, app for the rest
 *   per_entity_app  ⛔ data exists, only reachable one government at a time
 *   pdf_only        ⛔ documents, not a dataset
 *   no_central      ⛔ no statewide publisher of local operating statements
 *   unprobed        not yet looked at
 *
 * ⚠ `probed` is the date a PERSON confirmed it. An entry without one is
 * inherited belief, not a measurement.
 */

/** @typedef {'loaded'|'bulk_file'|'bulk_api'|'partial_bulk'|'per_entity_app'|'pdf_only'|'no_central'|'unprobed'} Verdict */

export const STATE_SOURCE_RECON = [
  // ── ALREADY LOADED STATEWIDE ────────────────────────────────────────────
  { state: 'CA', verdict: 'loaded', agency: 'State Controller (ByTheNumbers, Socrata)', note: '⚠ bythenumbers.sco.ca.gov times out — drive loaders per --fy in a retry loop.' },
  { state: 'FL', verdict: 'loaded', agency: 'Dept of Financial Services (LOGER)', note: '479 govts / 12,764 rows. ⚠ 14 years REFUSED.' },
  { state: 'GA', verdict: 'loaded', agency: 'DCA Report of Local Government Finances' },
  { state: 'IA', verdict: 'loaded', agency: 'Dept of Management', note: '⛔ no completion marker — run verify:ia-roster AND verify:ia-county-roster after any sweep.' },
  { state: 'IN', verdict: 'loaded', agency: 'Gateway AFR', note: '16,705 rows / 659 entities. ⚠ the cash oracle is NOT an independent filing.' },
  { state: 'MA', verdict: 'loaded', agency: 'DLS Schedule A', note: '16,826 cited, TWO families since #403.' },
  { state: 'MI', verdict: 'loaded', agency: 'Treasury F-65' },
  { state: 'MN', verdict: 'loaded', agency: 'Office of the State Auditor', note: 'Free XLSX, cities + counties.' },
  { state: 'NY', verdict: 'loaded', agency: 'Office of the State Comptroller', note: '185,507 rows.' },
  { state: 'OH', verdict: 'loaded', agency: 'Auditor of State (Hinkle/Summarized)', note: '⛔ PUBLISHER OFFLINE since 2026-10-25; fence 2027-01-05.' },
  { state: 'PA', verdict: 'loaded', agency: 'DCED Municipal Statistics', note: '2,619 govts / 51,078 rows. ⚠ pre-2015 is a DIFFERENT report.' },
  { state: 'UT', verdict: 'loaded', agency: 'State Auditor (public BigQuery)', note: '⚠⚠ per-entity BigQuery ~$132/day — ONE rollup scan, never query BQ live.' },
  { state: 'VA', verdict: 'loaded', agency: 'Auditor of Public Accounts', probed: '2026-12-03', note: 'COMPLETE FY2017-25, 171 localities, 2,930 rows.' },
  { state: 'HI', verdict: 'loaded', agency: 'per-county', note: 'Complete — Hawaii has only 4 local governments.' },
  { state: 'SC', verdict: 'loaded', agency: 'Revenue and Fiscal Affairs', note: '⚠⚠ COUNTIES ONLY — RFA publishes NO individual city. Cities went the per-entity ACFR route.' },

  // ── PROBED 2026-12-03: THE EASY WINS ────────────────────────────────────
  {
    state: 'CT',
    verdict: 'bulk_api',
    agency: 'Office of Policy and Management — Municipal Fiscal Indicators',
    url: 'https://data.ct.gov/d/ej6f-y2wf',
    probed: '2026-12-03',
    note: '⭐⭐ THE BEST UNWORKED CANDIDATE FOUND. Socrata, free, no key. '
      + 'VERIFIED: assetType `dataset`, 38 columns, 1,700 rows = ~170 municipalities x 10 years '
      + '(FY2014-2023). Carries real figures — property_tax_revenues, intergovernmental_revenues, '
      + 'total_revenues, education_expenditures, operating_expenditures, total_expenditures, the '
      + 'four fund-balance components, net_pension_liability, net_opeb_liability, '
      + 'bonded_long_term_debt, annual_debt_service. '
      + '⭐ `municipality_fips_geoid` IS IN THE DATA — no geoid derivation needed. '
      + '⚠ THE TREE IS SHALLOW: revenue splits only property / intergovernmental / total, and '
      + 'expenditure only education / operating / total. Same drill-down limit as Ohio AOS '
      + '(see flat_source_icicle_limitation) — a leaf click dims to empty. '
      + '⚠ Connecticut has NO county government, so 169 towns/cities IS the whole state. '
      + '⚠ Sibling datasets exist per edition and per slice (Totals and Averages ryvc-y5rf; '
      + 'Financial Statement Information; Economic and Grand List). 47 catalog hits for '
      + '"municipal fiscal indicators" — pick the edition deliberately, and note OPM stopped '
      + 'shipping the underlying Access database after the 2014-2018 edition.',
  },
  {
    state: 'NC',
    verdict: 'partial_bulk',
    agency: 'Dept of State Treasurer — Local Government Commission, AFIR',
    url: 'https://www.nctreasurer.gov/divisions/state-and-local-government-finance/lgc/local-fiscal-management/afir',
    probed: '2026-12-03',
    note: '◐ SPLIT DOWN THE MIDDLE, and the HISTORY is the free half. '
      + 'Annual Financial Information Report, mandated by NCGS 159-33.1 and 20 NCAC 03 .0408, '
      + 'counties and municipalities. '
      + '✅ FY1994-2011 (counties) and FY1999-2011 (municipalities) are PER-YEAR BULK FILES at '
      + '/documents/files/slgfd/lgc/localgovfiscalmngmt/afir/afir-data-submitted-<type>-<YEAR>/download. '
      + 'VERIFIED: the 2011 counties file is 6,927,360 bytes, magic d0cf11e0a1b11ae1 — an OLE '
      + 'compound file (legacy .xls or .mdb), not an HTML error page. '
      + '⛔ FY2012-present is NOT on that page. It is behind LOGOS/SLG Reporting '
      + '(logos.nctreasurer.gov/Reporting/Report/External?applicationCode=AFIR), a Kendo UI app. '
      + 'Whether it exports in bulk is UNRESOLVED and is the next thing to check. '
      + '⚠ The AFIR form CHANGED at 2012 — the agency publishes an afir-line-number-mapping file '
      + 'between the 1994-2011 and current elements. Any load spanning the seam needs it. '
      + '⚠ TT already holds 7 NC entities via the per-entity ACFR route (Durham, Asheville et al).',
  },

  // ── PROBED: RICH DATA, NO BULK FILE ─────────────────────────────────────
  {
    state: 'IL',
    verdict: 'per_entity_app',
    agency: 'Office of the Comptroller — Local Government Warehouse',
    url: 'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-warehouse',
    probed: '2026-12-03',
    note: '⛔ The universe is excellent and the access is wrong. The Comptroller\'s own words: '
      + '"Each year, the Comptroller\'s Office collects more than 9,200 financial reports from '
      + 'counties, municipalities, and special taxing districts across the state." '
      + 'ZERO .csv/.xlsx/.zip/.json links across four pages — the LGD page, the Warehouse page, '
      + '/financial-reports-data/data-sets-portals, and the app itself. The app is per-entity '
      + 'ColdFusion: depts.illinoiscomptroller.gov/Office/LocalGovt/LGReportCardVs2/index.cfm. '
      + '⚠ NOT CLOSED: a "Create Custom Query" tool was not exercised, and tabs named "Data '
      + 'Summaries" / "Financial Databases" were not resolved. Try those before concluding. '
      + '⚠ /financial-data/local-government-division/ 301s — follow redirects or you read a '
      + '218-byte stub as the page. '
      + '⚠ TT holds only the IL STATE node. scripts/processIL.js is the state GF loader despite '
      + 'the name — it is not a local-government route.',
  },
  {
    state: 'CO',
    verdict: 'per_entity_app',
    agency: 'DOLA — County and Municipal Financial Compendium',
    url: 'https://dlg.colorado.gov/county-and-municipal-financial-compendium',
    probed: '2026-08-21',
    note: '⛔ Ideal data, no file. All-CO actuals SINCE 1975, two-level revenue AND expenditure '
      + 'trees, population and mill levy inline. But it lives in LGIS, a PrimeFaces/JSF app '
      + 'behind a terms gate whose ToS asks for interactive use. '
      + '⚠ Scope is TOTAL GOVERNMENTAL, not General Fund. ⚠ "audit OR exemption" — graded, not '
      + 'uniformly audited. '
      + '⭐ The recommended unblock is ASKING DOLA for the extract, which needs Chris to ask '
      + 'first. Full detail in reference_colorado_dola_compendium.',
  },
  {
    state: 'WA',
    verdict: 'per_entity_app',
    agency: 'State Auditor — Financial Intelligence Tool',
    probed: '2026-12-03',
    note: '⛔ data.wa.gov asset dtm4-hsyt "Local Government Entity Financial Data tools" looks '
      + 'like the answer in a catalog search and is `assetType: href` — a BOOKMARK, no rows, no '
      + 'SODA endpoint. data.sao.wa.gov is not in the federated Socrata catalog either. '
      + '⭐⭐ A SOCRATA CATALOG HIT IS NOT A SOCRATA DATASET. Check assetType first. '
      + 'Existing WA work went through PDFs, which is consistent with there being no bulk table.',
  },
  {
    state: 'WI',
    verdict: 'partial_bulk',
    agency: 'Dept of Revenue — County and Municipal Revenues and Expenditures (CMRE)',
    url: 'https://www.revenue.wi.gov/Pages/Report/county-municipal-revenues-expenditures.aspx',
    probed: '2026-12-03',
    note: '◐ Compiled from the mandatory Municipal Financial Report. The annual CMRE bulletin is '
      + 'published as PDF (revenue.wi.gov/SLFReportscotvc/cmreb<YEAR>.pdf), and at least the 2023 '
      + 'edition also had an Excel version — so a bulk file MAY exist per year and was not '
      + 'confirmed. '
      + '⚠ The per-jurisdiction MFR summary page is NO LONGER GENERATED; DOR says 2020-and-later '
      + 'data moves to "VAULT Public", and recent years are inside MyDORGov (authenticated). '
      + 'There is also a Tableau dashboard. '
      + '⚠ NEXT STEP: find the Excel sibling of cmreb<YEAR>.pdf, and find out what VAULT Public '
      + 'serves anonymously. Contact on the bulletins is lgs@wisconsin.gov.',
  },
  {
    state: 'TN',
    verdict: 'per_entity_app',
    agency: 'Comptroller — Division of Local Government Audit',
    url: 'https://fiscalfit.cot.tn.gov/MunicipalFinancialData',
    probed: '2026-12-03',
    note: '⛔ Dashboards and per-entity PDFs, no bulk download found. fiscalfit.cot.tn.gov shows '
      + 'audited GENERAL FUND data for all municipalities interactively; the fiscal-metric '
      + 'infographics are one PDF per government; the TAG Tableau tool is COUNTIES ONLY. '
      + 'The Comptroller states it "does not publish financial statements other than the audited '
      + 'financial statements" — i.e. the documents, not a dataset.',
  },

  // ── KNOWN WEAK, from earlier recon (dates are when they were assessed) ──
  { state: 'MO', verdict: 'pdf_only', agency: 'State Auditor', probed: '2026-06-19', note: 'PDF-only repository, no structured data — assessed and rejected during the Ohio recon.' },
  { state: 'NV', verdict: 'per_entity_app', agency: 'Dept of Taxation', probed: '2026-06-19', note: 'Forms only public; compiled local-government-finance data unconfirmed; small ~260-entity ceiling.' },
  { state: 'LA', verdict: 'partial_bulk', agency: 'Legislative Auditor', probed: '2026-06-19', note: 'LLA Excel exists but was FROZEN 2014-2018, incomplete and unverified. Re-check whether it has moved since.' },
  { state: 'MS', verdict: 'pdf_only', agency: 'Office of the State Auditor', note: '2,668 municipal + 805 county audits FY2015-25 — PDFs, not a dataset.' },
  { state: 'AK', verdict: 'no_central', agency: '—', note: '⚠ ALASKA HAS NO INDEPENDENT PUBLISHER OF LOCAL OPERATING STATEMENTS. Per-entity ACFR route; 18 entities / 309 rows loaded that way. "Alaska Taxable" is assessed values + tax revenue only.' },

  // ── UNPROBED ────────────────────────────────────────────────────────────
  // ⚠ No agency named where none has been verified. Guessing one is how the
  // first pass of this recon burned ten fetches on 404s.
  ...['AL', 'AR', 'AZ', 'DC', 'DE', 'ID', 'KS', 'KY', 'MD', 'ME', 'MT', 'ND', 'NE', 'NH',
    'NJ', 'NM', 'OK', 'OR', 'RI', 'SD', 'TX', 'VT', 'WV', 'WY']
    .map((state) => ({ state, verdict: /** @type {Verdict} */ ('unprobed') })),
];

/** States whose data can be taken in bulk today. */
export const BULK_STATES = STATE_SOURCE_RECON
  .filter((s) => s.verdict === 'bulk_file' || s.verdict === 'bulk_api');

/** @param {string} state */
export const reconFor = (state) =>
  STATE_SOURCE_RECON.find((s) => s.state === String(state).toUpperCase()) ?? null;

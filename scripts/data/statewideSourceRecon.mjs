/**
 * WHICH STATES PUBLISH BULK LOCAL-GOVERNMENT FINANCIAL DATA.
 *
 * NO SHEBANG — a test imports this.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * ⭐ THE TEST, AND IT IS THE ONLY QUESTION THAT MATTERS
 * ══════════════════════════════════════════════════════════════════════════
 *
 *   ONE state agency, with a filing mandate, publishing ONE free downloadable
 *   file (or one queryable export) per year, covering EVERY local government.
 *
 * ⚠⚠ The recon question is NEVER "does the state collect this?" — nearly all
 * do, by statute, and the collection is usually large and mandatory. The
 * question is **"bulk file, or per-entity app?"** That single distinction is
 * the difference between a week of work and a scraping project.
 *
 * ⚠⚠⚠ A MANDATE PLUS A PUBLIC PORTAL IS NOT A BULK FILE. Illinois collects
 * 9,200 filings a year and publishes none of them as a file.
 *
 * ── ⛔⛔ THREE MISTAKES THIS RECON MADE. DO NOT REPEAT THEM ────────────────
 *
 * 1. **IT DID NOT ASK THE REPO FIRST.** Wisconsin was written off from a web
 *    search as "PDF bulletin, uncertain" while `scripts/loadWICMREB.js` was
 *    sitting in this very directory with the bulk URL in its header and an
 *    `--all` flag. ⭐ GREP FOR A LOADER BEFORE PROBING THE WEB — the repo is a
 *    better witness about a publisher than a search result is.
 * 2. **IT CONFLATED "WE LOADED SOME CITIES" WITH "THE STATE IS DONE."** That
 *    is why `loaded_statewide` and `loaded_partial` are separate verdicts
 *    below. Utah has 15 entities of roughly 280 and was marked loaded.
 * 3. **IT GUESSED DEEP URLS.** A first batch guessed ten agency URLs from
 *    memory: eight 404s and two 403s, zero findings. Search for the page.
 *
 * ── HOW TO PROBE A STATE (repeat this, do not re-derive it) ────────────────
 *
 * 0. `git grep -l <state> -- scripts` and check `scripts/load*.js|mjs`. A
 *    loader's header usually names the bulk URL, the sheet layout and the
 *    basis. Mistake 1 above.
 * 1. SEARCH for the agency's local-government financial reporting page.
 * 2. FETCH with curl, following redirects, with a browser UA and
 *    `Sec-Fetch-Mode: navigate`. ⚠ curl, never node fetch: #394 measured hosts
 *    that refuse node outright while serving curl.
 * 3. GREP the HTML for `href="….csv|.xlsx|.xls|.zip|.json|.mdb|.accdb"`.
 *    Zero hits across the agency's own pages IS the finding.
 * 4. For an open-data portal, query the federated Socrata catalog, then
 *    ⭐⭐ CHECK `assetType` ON THE ASSET ITSELF. Washington's entry is
 *    `assetType: href` — a bookmark with no rows and no SODA endpoint.
 * 5. ⚠ ALSO GREP THE PAGE'S JAVASCRIPT. Nebraska's query form looks like a
 *    viewer and carries a hidden `csv` field it sets before submitting; the
 *    export is invisible in the rendered page.
 * 6. VERIFY a file is a file: `PK` = zip/xlsx, `d0cf11e0a1b11ae1` = OLE
 *    (.xls/.mdb), `<!DOCTYPE` = a themed 404 wearing a 200.
 *
 * ── VERDICTS ──────────────────────────────────────────────────────────────
 *
 *   loaded_statewide  in TT across the state (within a stated scope)
 *   loaded_partial    ⚠ in TT, but only a handful of entities — NOT done
 *   bulk_file         ✅ free downloadable file(s) covering all locals
 *   bulk_api          ✅ queryable open-data table covering all locals
 *   partial_bulk      ◐ bulk for SOME years/types, or an export not yet
 *                       proven to cover the whole state
 *   per_entity_app    ⛔ data exists, reachable one government at a time
 *   pdf_only          ⛔ documents, not a dataset
 *   no_central        ⛔ no statewide publisher of local operating statements
 *   not_applicable    — no sub-state local governments to collect
 *
 * ⚠ `probed` is the date a PERSON confirmed it. An entry without one is
 * inherited belief, not a measurement.
 */

/** @typedef {'loaded_statewide'|'loaded_partial'|'bulk_file'|'bulk_api'|'partial_bulk'|'per_entity_app'|'pdf_only'|'no_central'|'not_applicable'|'unprobed'} Verdict */

export const STATE_SOURCE_RECON = [
  // ══ LOADED STATEWIDE ════════════════════════════════════════════════════
  { state: 'CA', verdict: 'loaded_statewide', agency: 'State Controller (ByTheNumbers, Socrata)', entities: 542, note: '⚠ bythenumbers.sco.ca.gov times out — drive loaders per --fy in a retry loop.' },
  { state: 'FL', verdict: 'loaded_statewide', agency: 'Dept of Financial Services (LOGER)', entities: 480 },
  { state: 'GA', verdict: 'loaded_statewide', agency: 'DCA Report of Local Government Finances', entities: 696 },
  { state: 'IA', verdict: 'loaded_statewide', agency: 'Dept of Management', entities: 1047, note: '⛔ no completion marker — run verify:ia-roster AND verify:ia-county-roster after any sweep.' },
  { state: 'IN', verdict: 'loaded_statewide', agency: 'Gateway AFR', entities: 660 },
  { state: 'MA', verdict: 'loaded_statewide', agency: 'DLS Schedule A', entities: 357, note: '⚠ data_source is named PER ENTITY ("Abington — MA General Fund Revenues"), so a "biggest single source" metric reads 1 and looks per-entity. It is statewide.' },
  { state: 'MI', verdict: 'loaded_statewide', agency: 'Treasury Form F-65', entities: 1857 },
  { state: 'MN', verdict: 'loaded_statewide', agency: 'Office of the State Auditor', entities: 944 },
  { state: 'NY', verdict: 'loaded_statewide', agency: 'Office of the State Comptroller', entities: 2331 },
  { state: 'OH', verdict: 'loaded_statewide', agency: 'Auditor of State (Hinkle/Summarized)', entities: 342, note: '⚠ STATEWIDE WITHIN A LOCKED SCOPE — cities + county governments only, by decision. Ohio townships and villages also file and are NOT loaded. ⛔ PUBLISHER OFFLINE since 2026-10-25; fence 2027-01-05.' },
  { state: 'PA', verdict: 'loaded_statewide', agency: 'DCED Municipal Statistics', entities: 2620 },
  { state: 'VA', verdict: 'loaded_statewide', agency: 'Auditor of Public Accounts', entities: 171, probed: '2026-12-03', note: 'COMPLETE FY2017-25, all 171 localities, 2,930 rows.' },
  { state: 'HI', verdict: 'loaded_statewide', agency: 'per-county', entities: 4, note: 'Complete — Hawaii has only 4 local governments.' },
  { state: 'WI', verdict: 'loaded_statewide', agency: 'Dept of Revenue — County and Municipal Revenues and Expenditures (CMREB)', url: 'https://www.revenue.wi.gov/SLFReportscotvc/CMREB2024.xlsx', entities: 679, probed: '2026-12-03', note: '⚠ STATEWIDE WITHIN A STATED SCOPE — 190 cities + 417 villages + 72 counties, CY2020-CY2024, 6,768 rows (#440). ⛔⛔ The 1,242 Wisconsin TOWNS also file and their rows TIE; they are held on ENTITY IDENTITY, not data — 145 town names repeat across counties (twelve Towns of Lincoln) against UNIQUE (lower(name), state, entity_type). Reopening them is a schema/naming decision. ⚠⚠ The live window is ~2 years: DOR serves CMREB2023/2024 only; all five workbooks are captured and 2020-22 load from archived captures. ⚠ Basis: UNAUDITED self-reported MFR, ALL GOVERNMENTAL FUNDS, calendar year, each activity line INCLUDES capital outlay — not comparable to a city ACFR function.' },

  // ══ ⚠ LOADED BUT NOT DONE — these looked finished and are not ═══════════
  {
    state: 'SC',
    verdict: 'loaded_partial',
    agency: 'Revenue and Fiscal Affairs — Local Government Finance Report',
    url: 'https://rfa.sc.gov/data-research/local-government/finance',
    entities: 60,
    note: '⚠⚠ COUNTIES ONLY from the state source — RFA publishes NO individual city, measured: its '
      + 'biggest single source covers 46 entities. The 13 cities present came from 250 distinct '
      + 'PER-ENTITY ACFR sources. South Carolina has ~270 municipalities, so the city layer is '
      + 'essentially unbuilt and there is no state bulk file for it.',
  },
  {
    state: 'UT',
    verdict: 'loaded_partial',
    agency: 'State Auditor — Transparent Utah (public BigQuery)',
    entities: 15,
    note: '⚠⚠ FIFTEEN entities, against roughly 250 cities and 29 counties. This was marked '
      + '"loaded" and is not. The source IS statewide — a public BigQuery table — so the gap is '
      + 'work not done, not data unavailable. '
      + '⚠⚠ Per-entity BigQuery ran ~$132/day: ONE rollup scan into Supabase, never query BQ live.',
  },

  // ══ ✅ BULK, AVAILABLE NOW ══════════════════════════════════════════════
  {
    state: 'CT',
    verdict: 'bulk_api',
    agency: 'Office of Policy and Management — Municipal Fiscal Indicators',
    url: 'https://data.ct.gov/d/ej6f-y2wf',
    probed: '2026-12-03',
    note: '⭐ RE-VERIFIED LIVE 2026-12-04: 1,700 rows, 170 distinct `town`, FY2014-FY2023, with '
      + '`total_revenues` AND `total_expenditures` populated on ALL 1,700 and '
      + '`municipality_fips_geoid` on 1,690. A complete rectangle — the cleanest small state left. '
      + '⚠ THE COLUMN NAMES IN THIS NOTE WERE WRONG and are corrected: it is `town` (not '
      + '`municipality`) and `fiscal_year_end` (not `fiscal_year_ended`), and the table now has '
      + '35 columns, not 38. Query it with those or Socrata 400s. '
      + '⭐ Socrata, free, no key. VERIFIED a real table rather than a catalog hit: assetType '
      + '`dataset`, 35 columns, 1,700 rows = ~170 municipalities x 10 years (FY2014-2023). '
      + 'Carries real figures — property_tax_revenues, intergovernmental_revenues, total_revenues, '
      + 'education_expenditures, operating_expenditures, total_expenditures, the four fund-balance '
      + 'components, net_pension_liability, net_opeb_liability, bonded_long_term_debt, '
      + 'annual_debt_service. ⭐ `municipality_fips_geoid` IS IN THE DATA — no geoid derivation. '
      + '⚠ THE TREE IS SHALLOW: revenue splits only property/intergovernmental/total and '
      + 'expenditure only education/operating/total — same drill-down limit as Ohio AOS. '
      + '⚠ Connecticut has NO county government, so 169 towns IS the whole state. '
      + '⚠ 47 catalog hits for "municipal fiscal indicators" — pick the edition deliberately. '
      + 'OPM stopped shipping the underlying Access database after the 2014-2018 edition.',
  },

  // ══ ◐ PARTIAL — real bulk, but not yet proven whole-state ═══════════════
  {
    state: 'NC',
    verdict: 'partial_bulk',
    agency: 'Dept of State Treasurer — LGC, Annual Financial Information Report (AFIR)',
    url: 'https://www.nctreasurer.gov/divisions/state-and-local-government-finance/lgc/local-fiscal-management/afir',
    entities: 7,
    probed: '2026-12-03',
    note: '◐ Split down the middle, and the HISTORY is the free half. Mandated by NCGS 159-33.1 '
      + 'and 20 NCAC 03 .0408. ✅ FY1994-2011 counties and FY1999-2011 municipalities are per-year '
      + 'bulk downloads at /documents/files/slgfd/lgc/localgovfiscalmngmt/afir/'
      + 'afir-data-submitted-<type>-<YEAR>/download — VERIFIED: the 2011 counties file is '
      + '6,927,360 bytes, magic d0cf11e0a1b11ae1, an OLE compound file. '
      + '⛔ FY2012-present is behind LOGOS/SLG Reporting (logos.nctreasurer.gov, a Kendo app); '
      + 'whether it exports in bulk is the NEXT THING TO CHECK. '
      + '⚠ The form CHANGED at 2012 and the agency publishes an afir-line-number-mapping file '
      + 'across the seam. ⚠ TT already holds 7 NC entities via per-entity ACFRs.',
  },
  {
    state: 'NE',
    verdict: 'bulk_file',
    agency: 'Auditor of Public Accounts — Audit (Actual) Data Query',
    url: 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
    entities: 0,
    probed: '2026-12-04',
    note: '⭐⭐ LOADER BUILT (#446), FY2001-FY2011 ONLY. The form answers for the WHOLE STATE in '
      + 'ONE request: POST https://www.nebraska.gov/auditor/reports/index.cgi with '
      + '`type=audit&csv=1&year=<YYYY>&subtype=<name>` returns '
      + '`Content-disposition: inline; filename="export.csv"`. POST ONLY — a GET serves the '
      + '340 KB form page with HTTP 200. 25 subdivision types, 3,308 named entities. '
      + '⛔⛔⛔ THIS ENTRY SAID "27 years (2000-2026)" AND THAT WAS WRONG — IT MEASURED THE FIELD '
      + 'NAMES AND THE ENTITY COUNTS, NOT THE CELLS. Re-measured 2026-12-03 on every year for '
      + 'both Cities and Villages and Counties: FY2000 is PARTIAL (176 of ~531 municipalities); '
      + 'FY2001-FY2011 carry figures; FY2012-FY2026 have \'*\' in EVERY financial cell. The APA '
      + 'stopped publishing figures in the query when it started publishing the audit PDFs, so '
      + 'FIGURES AND DOCUMENTS ARE INVERTED IN TIME — FY2011 Cities has 530 figures and 512 '
      + 'links, FY2001 has 531 figures and ZERO links, FY2023 has 529 links and NO figures. '
      + 'There is no current Nebraska figure in this source and nothing in it will produce one. '
      + '⚠⚠⚠ \'*\' MUST NOT READ AS 0 — it loads a state of zero-dollar governments and every '
      + 'tie gate passes, because 0 == 0+0+0+0. '
      + '⚠⚠ THE CSV IS TRANSPOSED — entities are COLUMNS. 16 rows x N+1 columns; row 1 County, '
      + 'row 3 Name of Subdivision. A row-wise parser reads it as ONE record and throws nothing. '
      + '⭐ FIELDS: Revenue/Receipts split FOUR ways + Total; Expenditures as a SINGLE figure '
      + 'with NO functional breakdown; Change/Beginning/Ending Fund Balance; Capital Assets; '
      + 'Filing Type. Revenue drills down, spending does not. '
      + '⚠ The 4-way split is NOT always usable: all 4,091 Audit filings tie, but waivers tie '
      + 'only through FY2003 and from FY2004 ~70% break (1,423 rows sum to LESS than their own '
      + 'printed total). Totals stay good — Revenue-Expenditures=Change held on all 6,868. '
      + '⚠ The subtype value is "Cities and Villages", not "Cities" — a wrong value returns 200 '
      + 'with a body of EXACTLY 15 NEWLINES, not an error. '
      + '⛔ The ?budget=1 sibling is a DEAD END: no year select, and adding a year returns that '
      + 'same 15-byte empty body. '
      + '⚠ auditors.nebraska.gov (the PDFs, not this host) RATE-LIMITS: 13 of 14 rapid requests '
      + 'failed at the CONNECTION level (HTTP 000, not 404). Do not read that as a dead document.',
  },
  {
    state: 'NJ',
    verdict: 'partial_bulk',
    agency: 'DCA Division of Local Government Services — User Friendly Budget database',
    probed: '2026-12-03',
    note: '◐ A statewide municipal budget/staffing/debt database back to 2015, updated each '
      + 'October, on the DLGS Fiscal Reports page. The Comptroller\'s guidance says the files '
      + '"also are published in Microsoft Excel", and the UFB itself is an Excel form prescribed '
      + 'by the Director. ⚠ The DLGS warns it holds only the major data points, NOT everything in '
      + 'the UFB, and municipalities that did not submit have no data for that year. '
      + '⚠ Annual Financial Statements are a SEPARATE filing, per entity on the DLGS portal. '
      + '⚠ nj.gov/dca/divisions/dlgs/programs/fiscal_rep.html 404s — find the current Fiscal '
      + 'Reports URL before probing.',
  },
  {
    state: 'WY',
    verdict: 'partial_bulk',
    agency: 'Dept of Audit — Public Funds Division',
    url: 'https://audit.wyo.gov/public-funds/reports',
    probed: '2026-12-03',
    note: '◐ The division describes "900+ local government financial data reports" and publishes '
      + 'Cost of Government Reports broken down by city, town, special district and county, from '
      + 'the F-66 forms (WY-1 County Treasurer\'s Abstract, WY-2 City & Town Financial Report). '
      + '⚠ The FORMAT of those reports was not confirmed — they may be PDF. Check '
      + 'audit.wyo.gov/public-funds/reports for a machine-readable download before counting it.',
  },
  { state: 'LA', verdict: 'partial_bulk', agency: 'Legislative Auditor', probed: '2026-06-19', note: 'LLA Excel exists but was FROZEN 2014-2018, incomplete and unverified. ⚠ Assessed during the Ohio recon and NOT re-checked since — confirm whether it has moved.' },

  // ══ ⛔ PER-ENTITY APPS — data exists, one government at a time ═══════════
  {
    state: 'IL',
    verdict: 'per_entity_app',
    agency: 'Office of the Comptroller — Local Government Warehouse',
    url: 'https://illinoiscomptroller.gov/constituent-services/local-government/local-government-warehouse',
    probed: '2026-12-03',
    note: '⛔ The universe is excellent and the access is wrong. The Comptroller collects "more '
      + 'than 9,200 financial reports from counties, municipalities, and special taxing districts" '
      + 'a year. ZERO .csv/.xlsx/.zip/.json links across four of its own pages. The app is '
      + 'per-entity ColdFusion (depts.illinoiscomptroller.gov/Office/LocalGovt/LGReportCardVs2). '
      + '⚠ NOT CLOSED: a "Create Custom Query" tool was not exercised, and tabs named "Data '
      + 'Summaries" / "Financial Databases" were not resolved. '
      + '⚠ /financial-data/local-government-division/ 301s — follow redirects. '
      + '⚠ TT holds only the IL STATE node; scripts/processIL.js is the state GF loader.',
  },
  {
    state: 'CO',
    verdict: 'per_entity_app',
    agency: 'DOLA — County and Municipal Financial Compendium',
    url: 'https://dlg.colorado.gov/county-and-municipal-financial-compendium',
    entities: 5,
    probed: '2026-08-21',
    note: '⛔ Ideal data, no file. All-CO actuals SINCE 1975, two-level revenue AND expenditure '
      + 'trees, population and mill levy inline — but it lives in LGIS, a PrimeFaces/JSF app '
      + 'behind a terms gate whose ToS asks for interactive use. ⚠ Scope is TOTAL GOVERNMENTAL. '
      + '⚠ "audit OR exemption" — graded, not uniformly audited. '
      + '⭐ The unblock is ASKING DOLA for the extract, which needs Chris to ask first.',
  },
  { state: 'WA', verdict: 'per_entity_app', agency: 'State Auditor — Financial Intelligence Tool', entities: 13, probed: '2026-12-03', note: '⛔ data.wa.gov asset dtm4-hsyt looks like the answer and is `assetType: href` — a BOOKMARK, no rows, no SODA endpoint. data.sao.wa.gov is not in the federated catalog. ⭐⭐ A SOCRATA CATALOG HIT IS NOT A SOCRATA DATASET.' },
  { state: 'TN', verdict: 'per_entity_app', agency: 'Comptroller — Division of Local Government Audit', url: 'https://fiscalfit.cot.tn.gov/MunicipalFinancialData', entities: 2, probed: '2026-12-03', note: '⛔ Dashboards and per-entity PDFs. fiscalfit shows audited GENERAL FUND data for all municipalities interactively; fiscal-metric infographics are one PDF per government; the TAG Tableau tool is COUNTIES ONLY. The Comptroller states it "does not publish financial statements other than the audited financial statements" — the documents, not a dataset.' },
  { state: 'ID', verdict: 'per_entity_app', agency: 'State Controller — Transparent Idaho / Local Government Registry', url: 'https://localtransparency.idaho.gov', probed: '2026-12-03', note: '⛔ City and county budget/revenue/expenditure pages, but export is per-visualisation (hover, three dots, download). Annual Financial Transparency Reports are filed through the registry; FY2023-25 data is requested via registry@sco.idaho.gov. No statewide file found.' },
  { state: 'KS', verdict: 'per_entity_app', agency: 'Dept of Administration — Municipal Services', entities: 3, probed: '2026-12-03', note: '⛔ Repository of municipal audits under KSA 75-1124, posted as ONE FILE PER CITY per year. ⚠ Audits are kept only 5 calendar years before archiving with the Kansas Historical Society.' },
  { state: 'KY', verdict: 'per_entity_app', agency: 'Dept for Local Government — Uniform Financial Information Report (UFIR)', entities: 2, probed: '2026-12-03', note: '⛔ KRS 65.905 requires every local government to file a UFIR by May 1, and KRS 65.910 sets its contents — so a statewide dataset EXISTS. ⚠ A 2018 amendment sends the compiled data to the Legislative Research Commission in an agreed electronic format, NOT obviously to a public portal. No DLG download page found; the LRC may be the better ask.' },
  { state: 'MT', verdict: 'per_entity_app', agency: 'Dept of Administration — Local Government Services Bureau', url: 'https://svc.mt.gov/doa/lgs/home', probed: '2026-12-03', note: '⛔ LGS public portal publishes county/city/town reports per entity under a Files tab. ⚠ Entities also submit TRIAL BALANCES IN EXCEL, shared on the portal and forwarded to a dashboard — a per-entity Excel, not a statewide file.' },
  { state: 'ND', verdict: 'per_entity_app', agency: 'Office of the State Auditor', probed: '2026-12-03', note: '⛔ One page per city and county with a Download Report PDF link. A Financial Dashboard and a County Auditor Financial Reporting page exist and were not resolved. The annual financial review is an Excel form filers complete, not a published dataset.' },
  { state: 'OR', verdict: 'per_entity_app', agency: 'Secretary of State — Municipal Audit Program', url: 'https://sos.oregon.gov/audits/Pages/muniaudits.aspx', entities: 11, probed: '2026-12-03', note: '⛔ Municipal Audit Law covers counties, cities, school and special districts, and filings are searchable per entity. The office publishes an annual SUMMARY report (delinquent filers) but no statewide financial dataset was found.' },
  { state: 'RI', verdict: 'per_entity_app', agency: 'Division of Municipal Finance — Municipal Transparency Portal', url: 'https://municipalfinance.ri.gov/municipal-transparency', probed: '2026-12-03', note: '◐⛔ Promising but per-entity. Built under RIGL 45-12-22.2 with the Auditor General and RIDE; the annual municipal data report is RECONCILED TO AUDITED GAAP STATEMENTS, which is a strong basis. ⚠ Downloads are organised per municipality per fiscal year, many marked "Not Finalized". A data dictionary lives on data.ri.gov, which 403d a direct API probe. Only 39 municipalities, so even per-entity is tractable.' },
  { state: 'SD', verdict: 'per_entity_app', agency: 'Dept of Legislative Audit', url: 'https://apps.sd.gov/DLASearches/citymenu.aspx', probed: '2026-12-03', note: '⛔ Annual Financial Report Search per city; the resources page names a "County Annual Report Database" and "Municipal Data" / "County Data" sections that were not resolved. Filing is mandatory by May 31 under SDCL 9-22-21. Forms split GAAP vs modified-cash (OCBOA).' },
  { state: 'TX', verdict: 'per_entity_app', agency: 'Comptroller — Transparency / Local Government Debt', entities: 17, probed: '2026-12-03', note: '⛔ The Comptroller LINKS to participating entities\' own ACFR PDFs (Transparency Stars) rather than compiling them. A searchable Local Government DEBT database exists, which is not operating finance. No bulk local financial dataset found.' },
  { state: 'WV', verdict: 'per_entity_app', agency: 'State Auditor — Local Government Services / WV Checkbook', probed: '2026-12-03', note: '⛔ WV Checkbook\'s local section is OPT-IN — "local government partners choose the financial data to be presented", so coverage is self-selected and cannot be a statewide series. LGS contact lgs@wvsao.gov.' },
  { state: 'NH', verdict: 'per_entity_app', agency: 'Dept of Revenue Administration — MS-535', probed: '2026-12-03', note: '⛔ MS-535 and its siblings now file through the Municipal Tax Rate Setting Portal. Historical data pages exist (the 2009-2011 one is public) and DRA warns the figures "have not been verified by the department". ⚠ A third-party compilation of MS-535 actuals exists but is NOT the publisher and is explicitly incomplete — do not cite it as one.' },
  { state: 'NV', verdict: 'per_entity_app', agency: 'Dept of Taxation', entities: 3, probed: '2026-06-19', note: 'Forms only public; compiled local-government-finance data unconfirmed; ~260-entity ceiling. ⚠ Assessed during the Ohio recon, not re-checked since.' },

  // ══ ⛔ DOCUMENTS, NOT DATASETS ══════════════════════════════════════════
  { state: 'AL', verdict: 'pdf_only', agency: 'Dept of Examiners of Public Accounts', probed: '2026-12-03', note: '⛔ A repository of municipal ACFRs "available in electronic form only", obtained by emailing info@alexaminers.gov. A special-reports PDF compiles fiscal statements for ALL COUNTIES — statewide and tabular, so parseable, but a PDF.' },
  { state: 'AR', verdict: 'pdf_only', agency: 'Legislative Audit', probed: '2026-12-03', note: '⛔ Per-county and per-municipality report browsing. Ark. Code 10-4-412 files every annual audit with the Legislative Auditor, so the collection exists centrally; no public dataset found.' },
  { state: 'AZ', verdict: 'pdf_only', agency: 'Auditor General — expenditure limitation reports', probed: '2026-12-03', note: '⛔ Per-entity Annual Expenditure Limitation Reports under A.R.S. 41-1279.07, listed by year. ⚠ AND THE AELR IS A NARROW REPORT, not full financial statements — even parsed it would not give a revenue/expenditure tree. ADOR publishes the limits themselves as PDF tables.' },
  { state: 'DE', verdict: 'pdf_only', agency: 'Auditor of Accounts', probed: '2026-12-03', note: '⛔ Per-entity municipal performance audits, posted individually. Delaware has only 3 counties and ~57 municipalities. No local financial dataset found; data.delaware.gov carries the STATE budget and a CAFR bookmark only.' },
  { state: 'MD', verdict: 'pdf_only', agency: 'Dept of Legislative Services — Local Government Finances in Maryland', url: 'https://dls.maryland.gov/budget/local-finances/', probed: '2026-12-03', note: '◐ The annual report IS statewide and tabular — combined county and municipal statements of expenditures, published per fiscal year through FY2024, plus shorter summary tables. ⚠ But every edition found was a PDF; no CSV or Excel was confirmed. Closest of the pdf_only group to being usable, in the NASBO mould.' },
  { state: 'ME', verdict: 'pdf_only', agency: 'Maine Revenue Services — Municipal Valuation Return', probed: '2026-12-03', note: '⛔ AND IT IS THE WRONG DATA. The MVR Statistical Summary is town-by-town but covers VALUATIONS, ratios and tax rates — property, not revenue and expenditure. PDFs only, back to ~2009. No statewide municipal financial-statement dataset found.' },
  { state: 'NM', verdict: 'pdf_only', agency: 'Office of the State Auditor', probed: '2026-12-03', note: '⛔ Per-entity audit PDFs plus aggregated FINDINGS reports. ⭐ Notable: the Legislative Finance Committee built its own dataset of local financial data from FY18-FY24 audits and said NO STATE ENTITY had compiled it before — so the compilation exists, but the LFC is not the publisher of record.' },
  { state: 'OK', verdict: 'pdf_only', agency: 'State Auditor and Inspector', probed: '2026-12-03', note: '⛔ Per-entity audit PDFs uploaded through the agency portal; municipal data arrives on form SA&I 2643 under 11 O.S. 17-105.1. A data.gov entry offers a CSV of LINKS to county audit reports (metadata last modified 2019) — links, not figures.' },
  { state: 'MO', verdict: 'pdf_only', agency: 'State Auditor', probed: '2026-06-19', note: 'PDF-only repository, no structured data — assessed and rejected during the Ohio recon. ⚠ Not re-checked since.' },
  { state: 'MS', verdict: 'pdf_only', agency: 'Office of the State Auditor', note: '2,668 municipal + 805 county audits FY2015-25 — PDFs, not a dataset.' },

  // ══ ⛔ NOTHING CENTRAL ══════════════════════════════════════════════════
  { state: 'AK', verdict: 'no_central', agency: '—', entities: 18, note: '⚠ ALASKA HAS NO INDEPENDENT PUBLISHER OF LOCAL OPERATING STATEMENTS. Per-entity ACFR route; 18 entities / 309 rows loaded that way. "Alaska Taxable" is assessed values + tax revenue only.' },
  { state: 'VT', verdict: 'no_central', agency: '—', probed: '2026-12-03', note: '⛔ No statewide municipal FINANCIAL dataset found. Municipal annual reports go to the State Archives under 24 V.S.A. 1173 as documents. The Tax Dept publishes grand-list XLSX by town — property values, not revenue and expenditure — and Finance & Management publishes state PAYMENTS to towns, which is the state\'s side of the ledger, not the town\'s.' },

  // ══ — NOT APPLICABLE ════════════════════════════════════════════════════
  { state: 'DC', verdict: 'not_applicable', agency: '—', note: 'The District is a single government and has no sub-state local governments to collect from. Its own ACFR is one document, and it belongs in the state tier rather than this recon.' },
];

/** States whose whole-state data can be taken in bulk today. */
export const BULK_STATES = STATE_SOURCE_RECON
  .filter((s) => s.verdict === 'bulk_file' || s.verdict === 'bulk_api');

/** ⚠ In TT but NOT finished — the distinction this registry was corrected to make. */
export const UNFINISHED_STATES = STATE_SOURCE_RECON
  .filter((s) => s.verdict === 'loaded_partial');

/** @param {string} state */
export const reconFor = (state) =>
  STATE_SOURCE_RECON.find((s) => s.state === String(state).toUpperCase()) ?? null;

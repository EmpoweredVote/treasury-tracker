/**
 * SCOPE-02 source→basis registry.
 *
 * NO SHEBANG — see scripts/lib/fundScope.mjs.
 *
 * ⚠ MATCH PATTERNS ARE ANCHORED PER STRING. `/^CA State Controller/` looks
 * reasonable and is a bug — it also claims 7,682 publicpay.ca.gov compensation
 * rows that no reconciliation covers. That trap cost SCOPE-01 a task to find; do
 * not reintroduce it here.
 *
 * ⚠ An entry is created when its evidence is, never before.
 *
 * Spec: docs/superpowers/specs/2026-08-17-scope-02-design.md §1
 */

import { BASIS } from '../lib/budgetAxes.mjs';
import { IA_DOM_BY_FUND_FAMILIES } from './iaDomByFundFamilies.mjs';
import { US_FEDERAL_FAMILY, US_FEDERAL_EVIDENCE } from './usFederalFamilies.mjs';
import { WI_DOR_CMREB_FAMILY, WI_DOR_CMREB_EVIDENCE } from './wiDorFamilies.mjs';
import { IA_DOM_COUNTY_FAMILIES } from './iaDomCountyFamilies.mjs';

/** @type {import('../lib/budgetAxes.mjs').AxisEntry[]} */
export const BASIS_REGISTRY = [
  // ⭐⭐ IOWA DOM — families B (actual) and C (adopted). Six entries, three
  // scopes each; the basis is the same across a family's three scopes, but the
  // entries are per-scope so all three axes partition the strings identically.
  // ⚠⚠ Patterns imported from scripts/data/iaDomByFundFamilies.mjs — the same
  // objects the fund-scope and audit-grade registries use.
  ...IA_DOM_BY_FUND_FAMILIES.map((f) => ({
    id: f.id,
    match: f.match,
    value: BASIS[f.basis.toUpperCase()],
    evidence: { document: f.document, figures: f.basisFigures },
  })),

  // ⭐⭐ IOWA DOM — the four COUNTY families. 936/938 are actual, 937/939 are
  // adopted, and the publisher's own titles say so ("County Actual …" against
  // "County Budgeted …"), with one amount column per category rather than a
  // budget/actual pair.
  // ⚠⚠ Patterns imported from scripts/data/iaDomCountyFamilies.mjs — the SAME
  // OBJECTS the fund-scope and audit-grade registries use.
  ...IA_DOM_COUNTY_FAMILIES.map((f) => ({
    id: f.id,
    match: f.match,
    value: BASIS[f.basis.toUpperCase()],
    evidence: { document: f.document, figures: f.basisFigures },
  })),
  {
    // ⭐ IOWA DOM — family A. The publisher serves `budget` and `actual` as two
    // columns of the same row; this family loads the ACTUAL column only.
    // ⚠ FY2024/FY2025 are deliberately outside the pattern: `actual` is blank
    // on 100% of rows there, and loading them would publish a budget as an
    // actual — the first thing this source could get wrong.
    // ⚠⚠ BYTE-IDENTICAL to this id's pattern in the fund-scope and audit-grade
    // registries.
    // ⚠⚠⚠ THE TWO DATASETS CARRY DIFFERENT YEAR RANGES AND THE PATTERN SAYS SO.
    // Expenditure is FY2007-2012 + FY2017-2018; revenue is FY2007-2018 UNBROKEN.
    // Only the expenditure file is defective in FY2013-2016 — the revenue file
    // is complete there (exactly 12 rows per city, no duplicates). A single
    // shared alternation looks tidier and silently drops 3,776 revenue rows to
    // `unknown` on all three axes while the partition gate fails.
    id: 'ia-dom-city-flat',
    match: /^Iowa DOM City Budget and Actual (?:Expenditures — Expenditure by Function \(FY20(?:0[7-9]|1[0-2]|1[78]|23)|Revenue — Revenue by Source \(FY20(?:0[7-9]|1[0-8])) actual, all funds, excl\. transfers and financing sources\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Iowa Department of Management, City Budget and Actual Expenditures '
        + '(dataset 925) and City Budget and Actual Revenue (dataset 928), '
        + 'https://data.iowa.gov/catalog/dataset/925 and /928. Both carry a `budget` and an '
        + '`actual` column per (city, fiscal year, category); this family loads `actual`.',
      figures: 'FY2024 and FY2025 are outside the pattern because `actual` is blank on 100% '
        + 'of rows in both files in both years (9,400/9,410 expenditure rows, 11,280/11,280 '
        + 'revenue rows), while `budget` is fully populated — loading them would publish a '
        + 'budget as an actual. FY2023 is the newest year carrying actuals.',
    },
  },
  {
    // ⭐ CITY OF LOS ANGELES — the AUDITED series, added 2026-10-31 as piece 2
    // of the audit-grade milestone. It exists so the reader has something to
    // switch TO: TT already holds this city's unaudited all-funds series from
    // the State Controller, FY2003-FY2025.
    //
    // ⚠⚠⚠ A SECOND SERIES, NEVER A CORRECTION OF THE FIRST. The audited
    // General Fund is ~$6.7B (FY2023); the Controller's all-funds figure for the
    // same city and year is ~$23.5B, because it counts the airport, the port and
    // the utility. Both are right and they will never agree.
    // ⚠⚠ BYTE-IDENTICAL to this id's pattern in the other three axis
    // registries, so they cannot disagree about who is in this family.
    // ⚠⚠ YEARS ENUMERATED TO THE READ WINDOW (FY2016-FY2025), never
    // `FY\d{4}`: a bare pattern would describe a future year's filing the
    // moment it loaded, off a document nobody had opened. FY2026 must fail
    // to match and load `unknown` until somebody reads it.
    // ⚠ Anchored at BOTH ends. `Los Angeles` is a prefix of nothing here,
    // but EIN 956000735 also carries `Port of Los Angeles` and `Los Angeles
    // World Airports`, and LA County is a different government again.
    id: 'la-city-acfr-gf',
    match: /^Los Angeles ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The same governmental-funds statement in each of the ten ACFRs. It reports what the '
        + 'city actually received and spent in a closed fiscal year, audited after the fact.',
      figures: '\u26a0 THE SAME DOCUMENT ALSO CONTAINS AN ADOPTED-BUDGET STATEMENT, two pages later: '
        + '`Statement of Revenues, Expenditures and Changes in Fund Balance \u2014 Budget and Actual '
        + '(Non-GAAP Budgetary Basis)`. It is NOT what is loaded. The extractor\u2019s anchor requires '
        + 'the words `Governmental Funds`, which the budgetary statement does not carry, and the '
        + 'library\u2019s own exclusion list carries `budget and actual`.',
    },
  },
  {
    id: 'hi-local-acfr-gf',
    // ⚠ Byte-identical to this id's pattern in fundScopeRegistry.mjs and
    // reportingEntityRegistry.mjs. Anchored so it cannot claim the HI STATE
    // node (`Hawaii State ACFR — ...`), which belongs to state-acfr-gf.
    match: /^(Honolulu|Hawaii County|Maui County|Kauai County) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'All 36 filings the loader read — docs/HiCounties/{honolulu,hawaii,maui,kauai}'
              + '/*-20??-acfr.pdf, FY2016-FY2025. Each is an audited annual comprehensive '
              + 'financial report on a CLOSED fiscal year, filed with the Federal Audit '
              + 'Clearinghouse under federal penalty. Read 2026-10-29.',
      figures: 'scripts/verifyCoKsOpinions.py over all 36: 35 carry an unmodified independent '
             + 'auditor\'s opinion found in the TEXT layer, 0 needed OCR, 1 NOT FOUND '
             + '(hawaii-2017, whose text layer is degraded OCR and which is NOT LOADED — see '
             + 'the GAPS table in scripts/processHiCounties.js). The opinion paragraph pairs '
             + '"present fairly, in all material respects" with a GAAP conformity phrase; '
             + 'Honolulu FY2024 reads "...in accordance with accounting principles generally '
             + 'accepted in the United States of America". '
             + '⚠ Eight Honolulu filings contain modified-opinion WORDS and were reviewed '
             + 'rather than auto-downgraded: in FY2024 they occur only at "Qualified Opinion '
             + 'on Emergency Solutions Grant Program" in the SINGLE AUDIT compliance report, '
             + 'which is a federal-programme opinion and not an opinion on the basic financial '
             + 'statements. '
             + 'Every figure is a closed-year result, not a budget: the loader reads the ACTUAL '
             + 'column of the governmental-funds statement, and each county also prints a '
             + 'separate "Budget and Actual (Non-GAAP Budgetary Basis)" schedule that '
             + 'acfrGF._EXCLUDE keeps off the statement search.',
    },
  },
  {
    id: 'ny-osc-school',
    // ⚠ A SEPARATE publisher stream from `ny-osc-city` below, and the two
    // patterns are anchored at both ends so neither can claim the other's
    // rows. Same comptroller, different manual and different filer class.
    match: /^New York OSC School District Annual Financial Report — (Revenues|Expenditures), (General Fund|Total Governmental) \(FY\d{4} actual, self-reported\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'OSC Local Government Financial Data, school-district archive '
              + '(docs/NY/school_all_years.zip); spec '
              + 'docs/superpowers/specs/2026-10-11-ny-school-districts-design.md §6',
      figures: 'The district AFR reports a CLOSED fiscal period, not an appropriation: every row '
             + 'carries PERIOD_START/PERIOD_END (2013+) or FISCAL_YEAR_END (1995-2012) bounding a '
             + 'completed year, and the loader stores CALENDAR_YEAR as the fiscal year. The window '
             + 'is FY1995-FY2025; FY2026 is a partial OSC snapshot (690 districts, ~70% of FY2025\'s '
             + 'rows) and is deliberately NOT loaded. Only the REVENUE and EXPENDITURE sections are '
             + 'read — the archive\'s GL and FBNP balance-sheet sections are not budget activity.',
    },
  },
  {
    // ⚠ One entry per class, and each anchored. These are the SAME report the
    // 61 cities file, under the same manual — the separation exists because
    // the evidence below is class-specific, not because the basis differs.
    id: 'ny-osc-municipal',
    match: /^New York OSC (Town|Village|County) Annual Financial Report — (Revenues|Expenditures), (General Fund|Total Governmental) \(FY\d{4} actual, self-reported\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'OSC Local Government Financial Data, the town, village and county archives '
              + '(docs/NY/{town,village,county}_all_years.zip); spec '
              + 'docs/superpowers/specs/2026-10-19-ny-towns-villages-counties-design.md §6, §9',
      figures: 'The AFR reports a CLOSED fiscal period, not an appropriation: every row carries '
             + 'PERIOD_START/PERIOD_END (2013+) or FISCAL_YEAR_END (1995-2012) bounding a '
             + 'completed year, and CALENDAR_YEAR equals the year of PERIOD_END in 100% of the '
             + '2,684,610 modern-era revenue/expenditure rows across the three classes. '
             + '⭐ The period is not merely bounded, it is MEASURED to be a full year: '
             + 'PERIOD_END − PERIOD_START is 364 or 365 days on every modern-era row in all three '
             + 'classes EXCEPT four village-years, which are refused and named — Kiryas Joel '
             + 'FY2021 and Middleburgh FY2021 (213 days), Schoharie FY2020 (213), Bloomingburg '
             + 'FY2023 (425), all fiscal-calendar transitions. '
             + '⚠ The 1995-2012 era publishes no period bounds, so the day count cannot run '
             + 'there. It is not unchecked: a stub REQUIRES FISCAL_YEAR_END to change, and across '
             + 'every entity and every consecutive pair of old-era years there are ZERO changes in '
             + 'all three classes. The old era is affirmatively clean. '
             + 'The window is FY1995-FY2025. FY2026 is refused for every class: the town and '
             + 'county members are EMPTY, and the village member carries 294 of 561 villages '
             + '(52%) — the same partial-snapshot refusal the 719 districts got at ~70%. '
             + 'Only the REVENUE and EXPENDITURE sections are read; GL/FBNP and BALANCE '
             + 'SHEET/CHANGE IN EQUITY are balance-sheet rows, not budget activity.',
    },
  },
  {
    id: 'ny-osc-city',
    match: /^New York OSC Annual Financial Report — (Revenues|Expenditures), (General Fund|Total Governmental) \(FY\d{4} actual, self-reported\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'OSC Local Government Financial Data, city archive '
              + '(docs/NY/city_all_years.zip); spec '
              + 'docs/superpowers/specs/2026-10-10-ny-cities-onboarding-design.md §6',
      figures: 'The AFR reports a CLOSED fiscal period, not an appropriation: every row carries '
             + 'PERIOD_START/PERIOD_END (2013+) or FISCAL_YEAR_END (1995-2012) bounding a completed '
             + 'year, and CALENDAR_YEAR always equals the year of PERIOD_END (verified across the '
             + 'archive). ⚠ An earlier draft of this evidence credited the REVENUE/EXPENDITURE '
             + 'section filter with excluding OSC\'s N-suffixed estimated codes (A2801N "Est Rev - '
             + 'Interfund Revenues", A599N "Appropriated Fund Balance"), which are the BUDGETARY '
             + 'series in the Chart of Accounts. That was wrong about the mechanism and would '
             + 'mislead anyone re-confirming this claim: MEASURED across all 32 members, in EVERY '
             + 'section, the archive contains ZERO N-suffixed account codes. They are not in this '
             + 'dataset at all, so nothing has to exclude them. Pinned by '
             + 'tests/nyOscReviewFixes.test.mjs.',
    },
  },
  {
    id: 'ca-sco-city-exp',
    match: /^CA State Controller - Expenditures$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'SCO Cities Annual Report; reconciled against City of Modesto FY2024 ACFR (SCOPE-01-RECON §2.1)',
      figures: 'Governmental $291,641,122 + enterprise/ISF $296,400,946 = $588,042,068 = SCO reported total, to the dollar. A closed-year reported actual, not an appropriation.',
    },
  },
  {
    id: 'ca-sco-city-rev',
    match: /^CA State Controller - Revenues$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'SCO Cities Annual Report; City of Modesto FY2024 ACFR p.81 (SCOPE-01-RECON §4.1)',
      figures: '$322,089,879 + $321,804,947 = $643,894,826 = SCO reported total, to the dollar.',
    },
  },
  {
    id: 'ca-sco-county-exp',
    match: /^CA State Controller - County Expenditures$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'SCO Counties Annual Report; County of Stanislaus FY2024 ACFR p.23 (SCOPE-01-RECON §4.2)',
      figures: '$1,401,372,422 derived vs $1,401,372,428 reported — $6 on $1.4bn.',
    },
  },
  {
    id: 'ca-sco-county-rev',
    match: /^CA State Controller - County Revenues$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'SCO Counties Annual Report; County of Stanislaus FY2024 ACFR p.23 (SCOPE-01-RECON §4.3)',
      figures: '0.547% residue decomposed across eight taxonomies with mixed signs (five SCO-higher, three SCO-lower); a missing fund would subtract in one direction only, so this is a taxonomy difference, not an absent fund.',
    },
  },
  // ── The sixteen entity-published city/state ACFR families ─────────────────
  // 260 rows. Evidence: ACFR-GF-CLASSIFICATION-RECON.md §2. Patterns and row
  // counts are identical to the fund-scope entries of the same ids; see those
  // for the per-family probe tables.
  //
  // Shared basis argument: every stored figure is the printed General Fund
  // column of a governmental-funds Statement of Revenues, Expenditures and
  // Changes in Fund Balances — a year-end GAAP actual, tying exactly across 54
  // coordinate-verified probes. These are NOT appropriations: the same documents
  // present budget against actual in a separate budgetary comparison SCHEDULE,
  // and both the loading path (acfrGF.py `_EXCLUDE`) and the verifying path
  // (acfrPrintedTotal.py) refuse any page whose title carries "Budgetary" or
  // "Budget and Actual", so the budget schedule is structurally unreachable.
  // Latest year in any family is FY2025, closed 2025-06-30 for all sixteen.
  {
    id: 'or-city-acfr-gf',
    match: /^City of (Bend|Sherwood|Beaverton|Hillsboro|Tualatin|Cornelius|Tigard) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Seven Oregon cities\' own ACFRs, 15 coordinate-verified entity-years '
              + '(ACFR-GF-CLASSIFICATION-RECON.md §1.2, §2)',
      figures: 'Every probe ties exactly to the printed General Fund column of the audited '
             + 'governmental-funds statement for a CLOSED fiscal year — e.g. Bend FY2006 '
             + '26,414,845 / 14,236,241 and Beaverton FY2025 84,105,297 / 83,828,091.',
    },
  },
  {
    id: 'az-muni-acfr-gf',
    match: /^(City of Tucson|Marana|Oro Valley|Sahuarita|South Tucson) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Five Arizona municipalities\' own ACFRs, 10 coordinate-verified entity-years '
              + '(ACFR-GF-CLASSIFICATION-RECON.md §1.2, §2)',
      figures: 'Every probe ties exactly — e.g. Tucson FY2024 773,493,270 / 648,657,363 and '
             + 'Sahuarita FY2019 17,760,711 / 15,763,375. All closed June-30 fiscal years.',
    },
  },
  {
    id: 'seattle-city-acfr-gf',
    match: /^City of Seattle ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Seattle ACFRs FY2024 and FY2025 (ACFR-GF-CLASSIFICATION-RECON.md §1.2, §2)',
      figures: 'FY2025 General Fund column 2,407,090 / 2,300,612 (thousands) ties exactly to the '
             + 'stored $2,407,090,000 / $2,300,612,000. Audited, closed calendar-year period.',
    },
  },
  {
    id: 'state-acfr-gf-by-name',
    match: /^State of (Minnesota|Ohio|Virginia) ACFR — General Fund/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Minnesota, Ohio and Virginia state ACFRs, two fiscal years each '
              + '(ACFR-GF-CLASSIFICATION-RECON.md §1.2, §2)',
      figures: 'Every probe ties exactly in thousands — Minnesota FY2025 35,478,861 / 35,114,726, '
             + 'Ohio FY2025 49,343,227 / 49,447,475, Virginia FY2025 31,593,096 / 34,099,267. Same '
             + 'document class and basis conclusion as the existing state-acfr-gf entry.',
    },
  },
  {
    // AUSTIN-TRAVIS-01. 76 rows, measured 2026-08-19. Anchored to the two entity
    // names — see the fund-scope entry of the same id for why a general
    // / ACFR — General Fund/ pattern would wrongly claim 260 unreconciled rows.
    id: 'tx-local-acfr-gf',
    match: /^(City of Austin|Travis County) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Austin FY2024 + FY2015 and Travis County FY2024 ACFRs — audited, '
              + 'unmodified opinion, closed fiscal years (AUSTIN-TRAVIS-01-SCOPE-RECON.md §2)',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances — a year-end GAAP '
             + 'actual, tying exactly on both sides in all three probes. NOT an appropriation: the '
             + 'same documents present budget and actual in separate columns of a budgetary '
             + 'comparison SCHEDULE, and acfrGF.py excludes any page whose title carries '
             + '"Budgetary" or "Budget and Actual", so the budget schedule is structurally '
             + 'unreachable. The whole window is closed — FY2025 ended 2025-09-30 and both FY2025 '
             + 'reports are published and audited.',
    },
  },
  {
    // CO-SPRINGS-EPC-01. 64 rows, measured 2026-08-21. Anchored to the two
    // entity names - see the fund-scope entry of the same id.
    id: 'co-local-acfr-gf',
    // ⚠ EXTENDED by Knight session 7b with City of Boulder and Boulder County.
    match: /^(City of Colorado Springs|El Paso County|City of Boulder|Boulder County) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Colorado Springs FY2024 + FY2016 and El Paso County FY2024 + FY2020 + '
              + 'FY2012 ACFRs - audited, unmodified opinion, closed fiscal years '
              + '(CO-SPRINGS-EPC-01-CLOSEOUT.md section 6)',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances - a year-end GAAP '
             + 'actual, tying exactly on both sides in all five probes. NOT an appropriation, and '
             + 'Colorado Springs is the reason to say so explicitly: its ACFR prints a SECOND '
             + 'statement with almost the same title - "GENERAL FUND / STATEMENT OF REVENUES, '
             + 'EXPENDITURES AND CHANGES IN FUND BALANCE / BUDGET AND ACTUAL" (Exhibit 6, four '
             + 'pages, Original | Final | Actual | Variance) - which IS budgetary basis. Loading '
             + 'that page instead would have put budget-basis figures under a GAAP-actual label '
             + 'with no arithmetic symptom. It is structurally unreachable: both readers exclude '
             + 'any page whose text carries "budget and actual" or "budgetary", and Exhibit 4 '
             + 'precedes Exhibit 6 in every year so the earliest-qualifying rule reaches it first. '
             + 'The whole window is closed - FY2025 ended 2025-12-31 and both FY2025 reports are '
             + 'published and audited.',
    },
  },
  {
    // Alaska's local governments — Anchorage (#298) and the six largest
    // boroughs (#299), one family across two fiscal calendars and two entity
    // types. 139 rows, measured 2026-10-28.
    //
    // ⚠⚠ THIS ENTRY ARRIVED LATE, AND THAT IS THE FINDING. The family went into
    // `fundScopeRegistry.mjs` when it loaded and into no sibling registry, so
    // all 139 rows sat `basis = unknown` while the 98 rows of
    // `tx-local-acfr-gf` and `co-local-acfr-gf` — loaded by the SAME module,
    // from the same statement of the same kind of document — read `actual`.
    // Every one of the 139 carries the word "actual" in its own data_source
    // string. Same "widened one registry of four" shape as the note on
    // `in-gateway-afr` below.
    //
    // ⚠ ANCHORED TO THE SEVEN ENTITY NAMES, like tx-/co-/nc-/sc-local-acfr-gf,
    // and byte-identical to the pattern of the same id in fundScopeRegistry.mjs
    // so the two registries cannot disagree about who is in the family. The
    // bare /ACFR — General Fund / shape claims ~1,850 rows across families
    // nobody has reconciled; a future Alaska load lands `unknown` until it is
    // evidenced, which is the correct failure direction.
    id: 'ak-local-acfr-gf',
    // ⚠ EXTENDED 2026-10-28 with the six WAVE 1 boroughs, and kept
    // byte-identical to the same id's pattern in fundScopeRegistry.mjs and
    // reportingEntityRegistry.mjs.
    match: /^(Municipality of Anchorage|Matanuska-Susitna Borough|Fairbanks North Star Borough|Kenai Peninsula Borough|City and Borough of Juneau|Ketchikan Gateway Borough|Kodiak Island Borough|North Slope Borough|Northwest Arctic Borough|Petersburg Borough|City and Borough of Sitka|City and Borough of Wrangell|Aleutians East Borough|Bristol Bay Borough|Haines Borough|City and Borough of Yakutat|Lake and Peninsula Borough) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The seven ACFRs the loader itself read, FY2024 in each case — '
              + 'docs/Anchorage/anchorage-2024-acfr.pdf and '
              + 'docs/AkBoroughs/{matsu,fnsb,kpb,juneau,kgb,kodiak}/*-2024-acfr.pdf. Each is an '
              + 'audited annual comprehensive financial report on a CLOSED fiscal year, carrying '
              + 'an independent auditor\'s report whose opinion paragraph states that the '
              + 'statements "present fairly, in all material respects". Read 2026-10-28. Same '
              + 'method as tx-local-acfr-gf and co-local-acfr-gf above, and the fund-scope entry '
              + 'of this id establishes WHICH COLUMN the stored figure is, figure by figure, '
              + 'against an independent oracle.',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances — a year-end '
             + 'GAAP actual. NOT an appropriation, and this family is the reason to say so with '
             + 'evidence rather than by analogy: ALL SEVEN governments also publish a General '
             + 'Fund BUDGETARY comparison, which is the document a wrong read would land on. '
             + 'Counted in the FY2024 text of each filing: Juneau prints 26 pages captioned '
             + '"Schedule of Revenues, Expenditures, and Changes in Fund Balance - Budget and '
             + 'Actual", Fairbanks North Star 6 (plus a "- Budgetary Basis" schedule), '
             + 'Matanuska-Susitna 5, and Anchorage, Ketchikan Gateway, Kenai Peninsula and '
             + 'Kodiak Island each present "Budgetary Comparison Schedule" pages under that '
             + 'title. '
             + '⭐ ANCHORAGE SAYS OUTRIGHT THAT THE TWO FIGURES DIFFER, which settles the axis '
             + 'from the document rather than from the reader: "Estimated appropriations in the '
             + 'Municipality\'s General Fund Budget do not correspond to the expenditures '
             + 'reported for the general fund on a GAAP basis. A reconciliation from GAAP to '
             + 'budgetary basis is provided to present the actual amounts on a budgetary basis '
             + 'for the budget to actual comparison." (Budgetary Data note, FY2024 ACFR). The '
             + 'figure TT stores is the GAAP fund-statement one — by the government\'s own '
             + 'statement, not the budget. '
             + '⚠ And the budgetary pages are STRUCTURALLY UNREACHABLE, not merely avoided: '
             + 'scripts/extractAnchorageAK.py and scripts/extractAkBorough.py are both thin '
             + 'wrappers over scripts/lib/acfrGF.py, whose `_EXCLUDE` tuple drops any page whose '
             + 'text carries "budgetary" or "budget and actual" before a statement can be '
             + 'selected from it. Same guard that protects tx-local-acfr-gf and '
             + 'co-local-acfr-gf. '
             + '⚠ THE WHOLE WINDOW IS CLOSED: Anchorage FY2012-FY2024 (its year ends December 31, '
             + 'so FY2024 closed 2024-12-31) and the six boroughs FY2016-FY2025 (June 30, so '
             + 'FY2025 closed 2025-06-30). 0 of the 139 rows carry a fiscal year after FY2025, '
             + 'so the stamper\'s unclosed-year rule has nothing to catch here — stated because '
             + 'two fiscal calendars in one family is exactly the setting where it would. '
             + '⚠ `basis` on this axis means ACTUAL-vs-ADOPTED. What these figures are measured '
             + 'ON — modified accrual under GAAP — is the separate `accounting_basis` axis, '
             + 'which this family does not claim, exactly as tx-local-acfr-gf and '
             + 'co-local-acfr-gf do not. '
             + '── WAVE 1 (added 2026-10-28), SAME METHOD, SIX MORE FY2024 FILINGS READ: '
             + 'docs/AkBoroughs/{northslope,nwarctic,petersburg,sitka,wrangell,aleutianseast}/'
             + '*-2024-acfr.pdf. Each is an audited ACFR on a CLOSED fiscal year and each '
             + 'carries an independent auditor\'s report stating the statements "present '
             + 'fairly, in all material respects" — confirmed on all six and verified clean by '
             + 'the two opinion gates recorded under the same id in auditGradeRegistry.mjs. '
             + '⚠ ALL SIX ALSO PUBLISH A GENERAL FUND BUDGETARY COMPARISON, which is the '
             + 'document a wrong read lands on, so the distinction is evidenced rather than '
             + 'assumed. Lines captioned "Budgetary Comparison" or "Budget and Actual" in each '
             + 'FY2024 filing: Petersburg 31, North Slope 24, Wrangell 17, Northwest Arctic 12, '
             + 'Sitka 9, Aleutians East 7. Every one of those pages is STRUCTURALLY UNREACHABLE '
             + 'to this loader — scripts/extractAkBorough.py reads through '
             + 'scripts/lib/acfrGF.py, whose `_EXCLUDE` tuple drops any page carrying '
             + '"budgetary" or "budget and actual" before a statement can be chosen from it. '
             + '⚠⚠ AND THE ALEUTIANS EAST CONFIG WIDENS `_EXCLUDE` — by exactly ONE term, '
             + '`combining`, because that borough titles its FY2016 PRIMARY statement a '
             + 'combining one. `budgetary` and `budget and actual` are untouched, so the guard '
             + 'that protects THIS axis is exactly as strong for that entity as for the other '
             + 'eleven. '
             + '⚠ THE WHOLE WINDOW STAYS CLOSED: the wave-1 boroughs run FY2016-FY2025 on a '
             + 'June 30 year end, so FY2025 closed 2025-06-30 and none of the 114 new rows '
             + 'carries a fiscal year after FY2025. '
             + '── WAVE 2 (added 2026-10-29) — four more filings read the same way: '
             + 'docs/AkBoroughs/{bristolbay,haines,yakutat,lakepen}/*-202{3,4}-acfr.pdf. Each '
             + 'is an audited ACFR on a CLOSED fiscal year carrying an unmodified independent '
             + 'auditor\'s report, verified by the two opinion gates recorded under this id in '
             + 'auditGradeRegistry.mjs. '
             + '⚠ ALL FOUR ALSO PUBLISH A GENERAL FUND BUDGETARY COMPARISON — the document a '
             + 'wrong read lands on — so the actual-vs-adopted distinction is evidenced rather '
             + 'than assumed. Lines captioned "Budgetary Comparison" or "Budget and Actual": '
             + 'Yakutat 19, Bristol Bay 14, Haines 6, Lake and Peninsula 5. Every one of those '
             + 'pages is STRUCTURALLY UNREACHABLE to this loader: acfrGF.py\'s `_EXCLUDE` drops '
             + 'any page carrying "budgetary" or "budget and actual" before a statement can be '
             + 'selected from it, and none of the wave-2 configs touches those two terms. '
             + '⚠⚠ HAINES IS PINNED BY A `statement_anchor`, NOT BY A WIDENED TITLE, and that '
             + 'matters on THIS axis: its anchor (`statements of revenues`) is OR\'d with the '
             + 'title test only, so every `_EXCLUDE` term — budgetary included — still applies '
             + 'to it in full. '
             + '⚠ The window stays closed here too: FY2016-FY2025 on a June 30 year end, and '
             + 'none of the 56 new rows carries a fiscal year after FY2025.',
    },
  },
  {
    // Knight session 6a — South Carolina's first two cities.
    // ⚠ See the ambiguity warning on sc-local-acfr-gf in fundScopeRegistry.mjs:
    // `City of Columbia` names governments in at least seven states.
    // Knight session 6b — Tennessee's first local entity in TT.
    id: 'tn-local-acfr-gf',
    match: /^Metro Nashville ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The Metropolitan Government of Nashville and Davidson County ACFRs FY2016-FY2025 '
              + '— audited, closed fiscal years. Every statement page states its own period, '
              + '"For the Year Ended June 30, <year>", and the live Federal Audit Clearinghouse '
              + 'record for auditee 0000193991 independently gives fy_end_date = June 30 in all '
              + 'ten audit years. '
              + '⚠ The month is NOT taken from the repo FAC census, which has no row for this '
              + 'entity at all — buildFacFiscalYearCensus.classifyAuditee() returns null for the '
              + 'name form "THE METROPOLITAN GOVERNMENT OF ...". That is a systematic blind spot '
              + 'for consolidated governments, filed as a follow-up.',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances — a year-end '
             + 'GAAP actual, tying at exactly $0 on both sides in all 20 rows. NOT an '
             + 'appropriation. Metro ALSO publishes a General Fund budgetary-comparison statement '
             + 'in the same document — its FY2025 opinion even names "the respective budgetary '
             + 'comparisons for the General Fund" — and loading that page instead would have put '
             + 'budget-basis figures under a GAAP-actual label with no arithmetic symptom. It is '
             + 'structurally unreachable: the reader excludes any page whose text carries "budget '
             + 'and actual" or "budgetary", and the fund statement precedes the budgetary '
             + 'schedule in every year.',
    },
  },
  {
    // ⚠ EXTENDED FOUR TIMES. Wave 1 added City of Charleston (FY2016-FY2025)
    // and Town of Mount Pleasant (FY2018-FY2025), +36 rows; wave 2 added City of
    // Rock Hill and City of Greenville (FY2016-FY2025 each), +40 rows; wave 3
    // added Town of Summerville and City of Goose Creek, +24 rows, then City of
    // North Charleston, +8, then City of Spartanburg, +20 (a full ten years).
    // 38 -> 74 -> 114 -> 138 -> 146 -> 166.
    //
    // ⚠⚠ NORTH CHARLESTON IS FOUR YEARS OF TEN (FY2021, FY2022, FY2024, FY2025)
    // and its six gaps are DOCUMENT-QUALITY gaps, not missing filings: three
    // years are image-only at BOTH publishers, and three more carry statement
    // pages that cannot be read without inventing digits. Every one is declared
    // with its cause in KNOWN_DOCUMENT_GAPS, and none is written as $0.
    //
    // ⚠ Wave 3's two are SHORT SERIES — six years each, not ten — because a
    // Single Audit is filed only when federal awards reach $750k. That is a
    // FEDERAL FILING gap, not evidence the government published no ACFR, and it
    // is never written as $0. See SC_CITY_COVERAGE_GAPS.
    //
    // ⚠⚠ THE PATTERN HAD TO BE WIDENED IN THE SAME CHANGE. It anchors on the
    // entity name, so without this the 36 new rows would have sat unclaimed
    // while looking perfectly fine — Florida matched none of three registries
    // and Pennsylvania only one. Invisible at 38 rows; this load nearly doubles
    // the family.
    //
    // ⚠ `Town of` Mount Pleasant, not `City of`: it is a town in the Census
    // file and in its own filings, and entity_type is part of its identity.
    id: 'sc-local-acfr-gf',
    match: /^(City of Columbia|City of Myrtle Beach|City of Charleston|Town of Mount Pleasant|City of Rock Hill|City of Greenville|Town of Summerville|City of Goose Creek|City of North Charleston|City of Spartanburg|City of Sumter|City of Florence|Town of Hilton Head Island) ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Columbia FY2016-FY2018 and FY2020-FY2025 and City of Myrtle Beach '
              + 'FY2016-FY2025 ACFRs — audited, closed fiscal years. Both cities close June 30, '
              + 'ACTIVELY confirmed per entity by the FAC census (SC,Columbia,municipality,'
              + 'annual,7 and SC,Myrtle Beach,municipality,annual,7) and by each statement\'s own '
              + '"Year Ended June 30" caption, so the whole window is closed. '
              + '⚠ The month is NOT assumed from the state: the SC RFA publisher warns that a '
              + 'city fiscal year ends "on or before June 30", so uniformity would have been a '
              + 'guess.',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances — a year-end '
             + 'GAAP actual, tying at exactly $0 on both sides in all 38 rows. NOT an '
             + 'appropriation. Both issuers ALSO publish a General Fund budgetary-comparison '
             + 'schedule in the same document, which IS budgetary basis; loading that page '
             + 'instead would have put budget-basis figures under a GAAP-actual label with no '
             + 'arithmetic symptom. It is structurally unreachable: the reader excludes any page '
             + 'whose text carries "budget and actual" or "budgetary", and the fund statement '
             + 'precedes the budgetary schedule in both issuers.',
    },
  },
  {
    // Indiana's counties via their own audited ACFRs, wave 1.
    // ⚠ See the collision warning on in-county-acfr-tg in fundScopeRegistry.mjs:
    // `Marion County` names governments in at least sixteen states, and TT
    // already carries Marion County, FL and Marion County, OR.
    id: 'in-county-acfr-tg',
    match: /^(Marion County|Lake County|Allen County|Hamilton County|St\. Joseph County|Elkhart County|Tippecanoe County|Hendricks County|Vanderburgh County|Porter County|Johnson County|Monroe County|Madison County|Clark County|Delaware County|LaPorte County|Vigo County) ACFR — Total Governmental Funds (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Marion County FY2016-FY2025, Hamilton County FY2016-FY2025, Allen County '
              + 'FY2016-FY2024, Lake County FY2020-FY2021, St. Joseph County FY2019-FY2022 and '
              + 'FY2024-FY2025, Elkhart / Tippecanoe / Hendricks / Vanderburgh / Johnson / '
              + 'Monroe County FY2019-FY2024 and Porter County FY2019-FY2021 and FY2023-FY2024 '
              + 'audited ACFRs — closed calendar years, every one of them. '
              + '⭐ THE FISCAL CALENDAR IS CONFIRMED THREE TIMES OVER AND ASSUMED NOWHERE: every '
              + 'statement page prints "For The Year Ended December 31, <year>"; every one of '
              + 'the 562 Indiana county filings in the FAC roster reports fy_end_date 12-31; and '
              + 'the FAC fiscal-year census independently returns month 1 for all twelve '
              + 'counties, checked per entity-YEAR by censusGuard at load time so a '
              + 'contradiction fails the load. ⭐ All 79 GAAP entity-years come back ACTIVELY '
              + 'CONFIRMED; none rests on the census being silent.',
      figures: 'Every stored figure is the printed TOTAL GOVERNMENTAL FUNDS column of the '
             + 'governmental-funds Statement of Revenues, Expenditures and Changes in Fund '
             + 'Balances — a year-end GAAP actual, tying at exactly $0 on both sides in 155 of '
             + 'the 156 extractions, the 156th being Porter FY2020 expenditure at a REGISTERED '
             + 'EXACT delta of -1 that is the county\'s own footing (see the fund-scope entry). '
             + 'NOT an appropriation. '
             + '⚠⚠ EVERY ISSUER ALSO PRINTS A BUDGETARY COMPARISON SCHEDULE IN THE SAME '
             + 'DOCUMENT, which IS budget basis and would carry no arithmetic symptom under a '
             + 'GAAP-actual label. What keeps it out is the reader excluding any page carrying '
             + '"budgetary" or "budget and actual", the earliest-qualifying-page rule, the tie '
             + 'gate and the root-label check. '
             + '⚠⚠ CORRECTION TO WHAT THIS ENTRY SAID THROUGH WAVE 2: a wrapper\'s '
             + '`statement_anchor` does NOT "require the words Governmental Funds". '
             + '`find_statement_page` ORs the anchor with the title regex, so an anchor can only '
             + 'WIDEN which pages qualify — measured over all 64 wave-1/2 Indiana documents, the '
             + 'anchor moves ZERO pages. The General-Fund-only statement Marion prints on p.114 '
             + 'is excluded by the earliest-page rule and the root-label check, not by an anchor. '
             + 'Wave 3\'s four wrappers declare no anchor at all. '
             + '⚠⚠ BASIS IS NOT UNIFORM ACROSS INDIANA COUNTIES AND WAS MEASURED, NOT ASSUMED: '
             + '459 of the 562 county filings are State Board of Accounts REGULATORY-BASIS '
             + 'reports (`Statement of Receipts, Disbursements, and Cash and Investment Balances '
             + '- Regulatory Basis`) with no governmental-funds statement in them. Lake County '
             + 'files six of those and only TWO GAAP years, which is why its window is FY2020-'
             + 'FY2021 alone. Two independent FAC signals agree on all 562 with zero '
             + 'disagreements (`gaap_results` contains `not_gaap` exactly when '
             + '`sp_framework_basis` is non-empty), and both were confirmed against the '
             + 'documents. ⚠ The COVER TITLE is not the test — Allen\'s GAAP filings carry a '
             + 'plain SBOA "ANNUAL FINANCIAL REPORT" cover.',
    },
  },
  {
    // NC-DURHAM-AVL-01, measured 2026-08-24: City of Durham 32 + Durham County 42
    // + City of Asheville 28 + Buncombe County 36 = 138. A NEW family, so no
    // pre-existing count moved. (Asheville was 10 rows at first load; nine
    // DELINKED-but-not-deleted years were later recovered from Wayback
    // snapshots of the city's own page, and Buncombe was 32 until FY2009/FY2010
    // were found under a fourth naming convention on its own live host.)
    //
    // EXTENDED by the Knight campaign session 2, measured 2026-08-28:
    // + City of Charlotte 30 (FY2011-FY2025) + Mecklenburg County 42
    // (FY2005-FY2025) = 210. Same family on the merits — a General Fund column
    // read directly from each government's own audited ACFR — so the entry is
    // extended rather than duplicated.
    //
    // ⚠⚠ THE "Durham" COLLISION WARNING BELOW IS NO LONGER HYPOTHETICAL.
    // `Mecklenburg County` ALREADY EXISTS IN TT AS A VIRGINIA COUNTY, and so do
    // `Charlotte County, VA` and `Charlottesville, VA`. Checked 2026-08-28: all
    // three carry `data_source = 'Virginia APA Comparative Report'`, which this
    // anchored pattern cannot match, so nothing is mis-claimed today. But if a
    // Virginia ACFR load ever labels its rows `Mecklenburg County ACFR — General
    // Fund …` the string would be IDENTICAL to North Carolina's and this entry
    // would silently claim them. Split by municipality_id at that point; do not
    // widen the string.
    //
    // WARNING ANCHORED TO THE FOUR ENTITY NAMES, for the same reason
    // tx-local-acfr-gf and co-local-acfr-gf are: the general /ACFR - General
    // Fund/ pattern claims ~1,850 rows across families nobody has reconciled. A
    // future North Carolina ACFR load therefore lands `unknown` until it is
    // evidenced, which is the correct failure direction.
    //
    // WARNING this matches the DATA_SOURCE STRING, and "Durham" is also a town
    // in CONNECTICUT and NEW HAMPSHIRE - TT already carries CT entities. The
    // string written here is "City of Durham", which neither town would use,
    // and no such rows exist today; were they loaded later under a colliding
    // label they would need splitting by municipality_id rather than by this
    // string.
    id: 'nc-local-acfr-gf',
    match: /^(City of Durham|Durham County|City of Asheville|Buncombe County|City of Charlotte|Mecklenburg County) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Durham FY2024 + FY2012, Durham County FY2024 + FY2008, City of Asheville '
              + 'FY2024 + FY2022 and Buncombe County FY2024 + FY2015 ACFRs - audited, closed '
              + 'fiscal years. Every NC local unit closes June 30 (N.C.G.S. 159-8(b)) and FY2025 '
              + 'ended 2025-06-30, so the whole window is closed.',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances - a year-end GAAP '
             + 'actual, tying at exactly $0 on both sides in all 116 rows. NOT an appropriation. '
             + 'All four issuers ALSO publish a budgetary-comparison statement for the General '
             + 'Fund in the same document (Asheville describes its own: "four columns: 1) the '
             + 'original budget as adopted by the City Council, 2) ... as amended, 3) the actual '
             + 'resources ... and 4) the difference or variance"), which IS budgetary basis. '
             + 'Loading that page instead would have put budget-basis figures under a GAAP-actual '
             + 'label with no arithmetic symptom. It is structurally unreachable: every reader '
             + 'excludes any page whose text carries "budget and actual" or "budgetary", and the '
             + 'fund statement precedes the budgetary schedule in all four issuers so the '
             + 'earliest-qualifying rule reaches it first. '
             + 'A SECOND DECOY, specific to this milestone: all four issuers publish a POPULAR '
             + 'ANNUAL FINANCIAL REPORT alongside the ACFR - and Durham County publishes its real '
             + 'FY2020 ACFR under the PAFR-style filename "FY-2020-Financial-Report.pdf". The '
             + 'separation is by page count and by the presence of the fund statements, never by '
             + 'filename (scripts/lib/ncAcfrSources.mjs).',
    },
  },
  {
    id: 'wa-sao',
    match: /^WA State Auditor — /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'WA SAO annual financial reports; Spokane FY2019 and Tacoma FY2019 (SCOPE-01-RECON §4.6)',
      figures: 'Both tie exactly on both sides against the audited governmental-funds statement of a closed year.',
    },
  },
  {
    id: 'state-acfr-gf',
    match: / State ACFR — General Fund/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'State ACFRs; Utah FY2024 p.43 and Connecticut FY2024 p.36 (SCOPE-01-RECON §4.5)',
      figures: 'Both tie exactly on both sides. Every claimed row carries "GAAP basis" and "actual" in its own source string.',
    },
  },
  {
    id: 'mn-osa',
    match: /^Minnesota Office of the State Auditor/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'MN OSA cired_22_data.xlsx, Governmental Funds sheet (SCOPE-01-RECON §4.7)',
      figures: 'Bloomington FY2022 col 74 Total Revenues 148,267,637 and col 144 Total Expenditures 155,969,565 — year-end reported figures.',
    },
  },
  {
    id: 'oh-aos',
    match: /^Ohio Auditor of State/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Ohio AOS City_2024_GAAP_Summarized.XLSX, SOREACIFB_TotalGov tab (SCOPE-01-RECON §4.8)',
      figures: 'Columbus FY2024 revenue $2,166,549,000 / expenditures $2,477,440,000 = stored exactly. Hinkle-system year-end actuals (unaudited, which is a quality caveat, not a basis one).',
    },
  },
  {
    id: 'ca-sco-derived-tg',
    match: /^Treasury Tracker derived: Total Governmental \(CA State Controller/,
    value: BASIS.ACTUAL,
    // ⚠ Placed ABOVE the adopted-budget catch-all. That entry matches on
    // /(Operating|Revenue|...).*Budget.../i and the derived labels contain
    // "Revenues", so ordering is what guarantees they can never be read as
    // adopted. (Checked: the catch-all also requires "Budget" at the end, which
    // these labels do not have — so this is belt and braces, not the only guard.)
    evidence: {
      document: 'Inherited, not asserted. Every derived row is computed from a CA State '
              + 'Controller all_funds row, and all 7,664 eligible parents were MEASURED as '
              + 'basis=actual uniformly — the derivation sums a subset of a parent\'s own root '
              + 'categories, so it cannot change the basis of the figure.',
      figures: 'The SCO Annual Report publishes year-end ACTUALS for a closed fiscal year, not '
             + 'appropriations; era B is FY2017+ and every such year has closed. Corroborated '
             + 'against audited statements at Cerritos FY2017 (69,951,331) and Lakewood FY2017 '
             + '(57,831,166), both of which are audited year-end GAAP actuals and both of which '
             + 'the derived figures reproduce exactly. See SCOPE-04-RECON.md.',
    },
  },
  {
    // Knight campaign, session 4 — Georgia DCA Report of Local Government Finances.
    // ⚠ Placed ABOVE the adopted-budget catch-all for the same reason as the
    // Florida entry below: these labels contain "Revenue", and the RLGF is
    // emphatically a closed-year REPORT, not a budget.
    id: 'ga-dca-rlgf',
    // ⚠⚠ WIDENED TO FY2009 ON 2026-10-28, and the gap it closes is the point.
    // This pattern opened at FY2016 — the V2 form generation — while PR #273
    // loaded the V1 generation, FY2009-FY2015, underneath it. Those 9,071 rows
    // carried `basis = actual` written directly by the loader
    // (`BASIS_VALUE = 'actual'` in loadGeorgiaRLGF.mjs) with NO entry standing
    // behind the word, so `stampBudgetAxes.mjs --reset` would have set them to
    // `unknown` with no sweep able to restore them, while in the meantime the
    // table asserted a basis nobody had evidenced. Wrong in both directions.
    //
    // ⚠ V1 IS A DIFFERENT DOCUMENT, NOT A WIDER LOOP — it keys by the form's own
    // line numbers where V2 keys by UCOA code, and has its own reader
    // (scripts/lib/gaRlgfV1.mjs). So the range was widened only after the V1
    // form was read; the `figures` block records that reading separately.
    //
    // ⚠ Still CLOSED at FY2025. An open range would claim a FY2026 filing the
    // moment it loaded, off a form nobody had opened.
    match: /^Georgia DCA Report of Local Government Finances — (?:Expenditure by Function|Revenue by Source) \(FY20(?:09|1[0-9]|2[0-5]) actual, (?:self-reported|preparer-certified audited|audit status not stated)\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The RLGF is a CLOSED-YEAR filing by rule. Ga. Comp. R. & Regs. 110-3-1 '
              + 'requires each local government to "complete a report annually and submit it to '
              + 'the Georgia Department of Community Affairs" covering "the revenues, '
              + 'expenditures, assets, and debts of all funds and agencies of the local '
              + 'government", within six months of the fiscal year end. The form '
              + 'itself is captioned for the "Fiscal Year Ended" and instructs "Use Audit '
              + 'figures if available" — an instruction that only makes sense for a year that '
              + 'has closed. Read 2026-08-29.',
      figures: 'Corroborated arithmetically, not taken on trust. Each filing carries its own '
             + 'printed subtotal and grand-total rows, and the parse reproduces every one of '
             + 'them: 684 of 684 oracle checks across all 38 loaded filings, 0 failed, 0 '
             + 'skipped — section subtotals, Part I / Part III / Own Source Revenues rollups, '
             + 'and Total Part V. A figure that reconciles to the year-end totals printed on '
             + 'the form itself is an actual, not an appropriation. ⚠ The form also carries a '
             + '`Audited` certification flag, which is about ASSURANCE, not basis, and is '
             + 'handled on the audit_grade axis instead. '
             + '── THE V1 GENERATION, FY2009-FY2015 (read 2026-10-28) ── '
             + 'Measured over a STRATIFIED SAMPLE of 175 of the 4,551 V1 workbooks, 25 per '
             + 'fiscal year across the whole window, reading the form PAGE sheets rather than '
             + 'the extract: '
             + '175/175 carry a "fiscal year ended" caption — page 1 reads "This spreadsheet is '
             + 'a duplicate of the actual RLGF form submitted by this government FOR THEIR '
             + 'FISCAL YEAR ENDED in the Month/Year shown below", with the month and year '
             + 'selected on the page itself. '
             + '175/175 carry the instruction "* Use audit, if available" — the V1 wording of '
             + 'the V2 instruction quoted above, and an instruction that can only make sense '
             + 'for a year that has closed. '
             + '175/175 are the same form, F-65(GA-1A) — Georgia\'s adaptation of the Census '
             + 'Bureau F-65 government finance form, which reports a completed year — and '
             + '175/175 print the same Part V header, "EXPENDITURES FROM ALL FUNDS AND PROGRAMS '
             + 'OF THE GOVERNMENT". '
             + '⚠ 158/175 also carry DCA\'s disclaimer "DCA cannot certify the accuracy of the '
             + 'report figures submitted". The 17 that do not are a PAGE-1 BOILERPLATE VARIANT '
             + 'concentrated in FY2014, where DCA shipped the blank data-entry instructions '
             + 'instead ("Make entries only in those cells shaded in green ... in F35, select '
             + 'the fiscal year end"). The fiscal-year-end caption survives in that variant too, '
             + 'which is why the first probe is 175/175 and this one is not. The disclaimer is '
             + 'audit_grade evidence, not basis evidence. '
             + 'ARITHMETIC CORROBORATION ON V1, measured not assumed: a dry run of '
             + 'scripts/loadGeorgiaRLGF.mjs over a 1/40 slice of the V1 corpus reports '
             + '"114 filings · 1026 oracle checks run · 0 filing(s) with a failure" — the same '
             + 'form-vs-extract oracle, over the same printed subtotal and grand-total rows, as '
             + 'the V2 figure above. Two anomalies in that slice (Barrow County FY2012, Brooks '
             + 'County FY2014) are the publisher disagreeing with ITSELF; the printed form is '
             + 'loaded and the disagreement recorded, per the Milledgeville Rule.',
    },
  },
  {
    // Pennsylvania DCED form DCED-CLGS-30, both reports.
    //
    // ⚠ One entry covers both scopes: basis is a property of WHEN the figures
    // were struck, not of which funds they cover.
    id: 'pa-dced-clgs30',
    match: /^Pennsylvania DCED Municipal Annual Audit and Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[5-9]|2[0-5]) actual, cash basis, (?:all funds|governmental funds), excl\. financing sources\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Form DCED-CLGS-30 is a CLOSED-YEAR filing: it reports a completed fiscal year '
              + 'and DCED verifies it arithmetically against the prior year ending balance '
              + '(Section III: "DCED verifies that the ending cash/investments balance ... agrees '
              + 'to the calculated balance taking last year ending ... plus revenues minus '
              + 'expenditures"). A form reconciled against last year closing balance cannot be '
              + 'an adopted budget.',
      figures: '⚠⚠ THE ACCOUNTING BASIS IS CASH, AND THE PUBLISHER SAYS SO — "BALANCE SHEET '
             + '(CASH BASIS OF ACCOUNTING ONLY)" on the tip sheet and "Cash Basis - Elected '
             + 'Auditors Only" in Section III. That is why audited_gaap was never available to '
             + 'Pennsylvania regardless of who signs the filing, and why these rows cannot be '
             + 'tied to a GAAP ACFR. This axis records ACTUAL (as opposed to adopted); the '
             + 'cash-versus-GAAP fact lives in audit_grade and in the source string.',
    },
  },

  {
    // South Carolina RFA Local Government Finance Report, county blocks.
    //
    // ⚠ Added with the statewide sweep. The Knight session-6a load's 52 rows were
    // never claimed by a basis entry, so South Carolina sat in the `unknown`
    // bucket and nothing noticed — the same gap Pennsylvania carried until #133.
    // Invisible at 52 rows; not at 1,170.
    id: 'sc-rfa-lgf',
    match: /^South Carolina RFA Local Government Finance Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[2-9]|2[0-4]) actual, county only(?:, excl\. bond and lease proceeds)?\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'RFA\'s county submission form and its instructions. The form asks throughout for '
              + '"the most recently completed fiscal year" and is due 8.5 months after that year '
              + 'ends, so every figure is a closed-year actual and never an appropriation. '
              + 'Reinforced by the report\'s own Sources and Notes, which describe category '
              + 'changes taking effect in past filing years rather than budget cycles.',
      figures: '⚠ THIS AXIS IS ACTUALS-vs-APPROPRIATION, NOT THE ACCOUNTING BASIS. South '
             + 'Carolina explicitly REFUSES the audit — "We cannot accept financial audits as '
             + 'submissions. That is a separate reporting requirement with the State Treasurer\'s '
             + 'Office" — so the assurance fact lives on audit_grade as '
             + 'self_reported_unaudited, never here. ⚠ fund_scope stays `unknown` for this '
             + 'family ON PURPOSE and has no registry entry: RFA drops utility sales REVENUE '
             + 'from the report while keeping utility SPENDING (form line 970), so the two money '
             + 'columns are on different scopes by construction and RFA itself warns against '
             + 'relating them.',
    },
  },

  {
    // Knight campaign, session 3 — Florida DFS LOGERx Annual Financial Reports.
    // ⚠ Placed ABOVE the adopted-budget catch-all, on the `ca-sco-derived-tg`
    // precedent. That entry matches on /(Operating|Revenue|...).*Budget.../i and
    // these labels contain "Revenue"; they carry no "Budget" today, so ordering
    // is belt to the pattern's braces rather than the only thing standing
    // between a closed-year actual and an `adopted` stamp.
    id: 'fl-dfs-afr',
    match: /^Florida DFS Annual Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[2-9]|2[0-5]) actual, (?:audit-reconciled|DEW-reconciled|branch-unrecorded)\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Florida\'s Annual Financial Report is a CLOSED-YEAR filing by statute: '
              + 's. 218.32(1)(a), F.S. requires each local governmental entity to submit "a copy '
              + 'of its annual financial report FOR THE PREVIOUS FISCAL YEAR", and s. 218.32(1)(d) '
              + 'sets the deadline at 45 days after the audit report is completed, no later than '
              + 'nine months after the fiscal year ends. A report filed after the year closed and '
              + 'reconciled against that year\'s audited statements cannot be an adopted budget.',
      figures: 'Corroborated arithmetically rather than taken on trust. DFS separately publishes '
             + 'TOTALREVEXPDEBT per entity; TT\'s parse of the detail reports reproduces both '
             + 'Total Revenues and Total Expenditures to the cent for all 95 loaded entity-years '
             + '(e.g. City of Miami FY2023 expenditures $1,617,244,615 and revenues '
             + '$1,717,354,156). Every loaded year is FY2012-FY2025, all closed. The unclosed-year '
             + 'rule in stampBudgetAxes.mjs is the standing guard if that ever stops being true.',
    },
  },
  {
    // Knight campaign, session 7b — Kansas's first local entities.
    id: 'ks-local-acfr-gf',
    match: /^(City of Wichita|Sedgwick County) ACFR — General Fund /,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'City of Wichita FY2000-FY2025 and Sedgwick County FY2006-FY2024 ACFRs, each '
              + 'carrying an unmodified independent auditor\'s opinion on the basic financial '
              + 'statements for a CLOSED fiscal year ending December 31. Verified per document '
              + 'by scripts/verifyCoKsOpinions.py.',
      figures: 'Every stored figure is the printed General Fund column of the governmental-funds '
             + 'Statement of Revenues, Expenditures and Changes in Fund Balances — a year-end '
             + 'GAAP actual, tying exactly on both faces in all 54 entity-years. '
             + '⚠ NOT an appropriation, and both issuers are a reason to say so explicitly: each '
             + 'ACFR also prints a General Fund "Budget and Actual" schedule on the BUDGETARY '
             + 'basis (Sedgwick County FY2019 carries twelve such pages). Loading one would put '
             + 'budget-basis figures under a GAAP-actual label — the Colorado Springs hazard '
             + 'recorded on co-local-acfr-gf, in a second state.',
    },
  },
  {
    // Knight campaign, session 7a — Michigan Treasury Form F-65.
    // ⚠ Placed ABOVE the adopted-budget catch-all for the same reason as the
    // Florida entry: these labels contain the word "Revenue", and one of the two
    // scopes is a DERIVED row, which is exactly the shape `ca-sco-derived-tg`
    // had to guard.
    //
    // ⚠⚠ THE F-65 PUBLISHES A BUDGET COLUMN IN THE SAME TABLE AS THE ACTUALS —
    // `General Fund Final Amended Budget` is a `group` like any other, sitting
    // beside `General Fund`. The loader reads ONLY the groups it names, so no
    // appropriation can reach an actuals row; this entry records that the
    // distinction was made deliberately rather than survived by luck.
    id: 'mi-treasury-f65',
    match: /^Michigan Treasury Form F-65 Annual Local Unit Fiscal Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[0-9]|2[0-5]) actual, (?:general fund|governmental funds), excl\. financing sources and uses\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The F-65 is a CLOSED-YEAR filing by construction and by instruction. Michigan '
              + 'Treasury\'s "Instructions for Michigan Form F-65" require the unit to "Report '
              + 'the final adjusted balances of all revenues received and expenditures made by '
              + 'fund type", drawn "directly from your audit report where possible" or, failing '
              + 'that, from "your year-end trial balance". Both are post-close artefacts; '
              + 'neither is an appropriation. The form is filed after the fiscal year ends '
              + 'under Public Act 2 of 1968 (MCL 141.424).',
      figures: 'Corroborated by the source\'s OWN separation of the two. Each filing carries a '
             + 'distinct `General Fund Final Amended Budget` group ALONGSIDE the `General Fund` '
             + 'actuals group, and the two differ: Detroit FY2024 Income Tax reads 666,247,119 '
             + 'as final amended budget and 692,923,583 as actual. TT loads the actuals group '
             + 'and never the budget group, so the basis is read from the publisher\'s own '
             + 'column labelling rather than inferred from the fiscal year being closed. '
             + 'All 32 loaded entity-years are FY2010-FY2025, every one closed.',
    },
  },
  {
    // ⚠⚠ ADDED 2026-09-11 alongside the fundScope and reportingEntity entries of
    // the same id. Until then `auditGradeRegistry` was the ONLY registry of the
    // four claiming this family. See the fundScopeRegistry entry for the full
    // note; the short version is that widening one registry is never enough.
    //
    // ⚠ Placed ABOVE `city-adopted-budget-doc`, which is deliberately last.
    // This string contains no "Budget" token so the catch-all cannot reach it
    // either way, but the ordering rule is not conditional on that.
    id: 'in-gateway-afr',
    match: /^Indiana Gateway Annual Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[2-9]|2[0-5]) actual, unaudited, all funds excl\. settlement and payroll clearing\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Indiana Gateway for Government Units (IFI / DLGF / SBOA), "Learn more about … '
              + 'The Annual Financial Report (AFR)", rev. 11/3/2022 '
              + '(https://gateway.ifionline.org/guides/about/LearnMoreAFR.pdf) — the same '
              + 'publisher document the audit-grade entry rests on, which settles both axes in '
              + 'one sentence each.',
      figures: 'Verbatim on WHEN it is filed: the reports are "made available via Gateway to '
             + 'the public soon after the deadline for submission (60 DAYS AFTER YEAR END) or '
             + 'earlier". A report filed after the year ends, on a receipts-and-disbursements '
             + 'basis, is an accounting of money that actually moved — not an appropriation. '
             + '⚠ CORROBORATED BY THE SOURCE\'S OWN SEPARATION OF THE TWO, which is what makes '
             + 'this evidence rather than inference: Gateway publishes BUDGET data in an '
             + 'entirely different product (the Budget / Form 4B reports), and this loader '
             + 'reads neither. `scripts/bulkLoadGateway.js` and '
             + '`docs/indiana_gateway_reference.md` are STALE and conclude the opposite — they '
             + 'describe the budget product, and the deleted legacy rows they produced look '
             + 'like adopted budgets (round numbers, `RAINY DAY $0`). Do not sequence on '
             + 'either. '
             + '⚠ THE WINDOW STOPS AT FY2025 IN THE PATTERN AND AT FY2024 IN THE LOADER, on '
             + 'purpose and in different places. The pattern spans the programme; WHICH years '
             + 'are loaded is the loader\'s decision (held at FY2012-FY2024 on 2026-09-11 '
             + 'because FY2025 is an open year that still moves). FY2011 is outside both: the '
             + 'Cash and Investments oracle carries no 2011 rows, so no Indiana unit can be '
             + 'loaded for it at all.',
    },
  },
  {
    // Adopted budget documents. 169 rows / 129 strings / 30 entities,
    // RE-MEASURED 2026-08-28 (was 165 rows, measured 2026-08-17).
    // Placed LAST so a more specific source above always wins.
    //
    // ⚠⚠ THE +4 IS THE CRON SYNC, NOT A PATTERN BUG — and the partition gate is
    // right to have stopped for it. Evidence for re-measuring rather than
    // rewriting the pattern:
    //   * STRINGS (129) and ENTITIES (30) are UNCHANGED, so no new source name
    //     and no new government entered the family. Only fiscal YEARS grew.
    //   * San Francisco now holds 8 rows across FY2025-FY2028 under 2 strings.
    //     Its sync is enabled and rolls forward on its own, and
    //     `project_sf_inverted_amounts_and_listing_cap` already records the
    //     hazard in as many words: "⚠ A new year arrives basis=unknown".
    //     FY2027 + FY2028 x {operating, revenue} = exactly the 4.
    //   * The Knight session-2 load that surfaced this added ONLY
    //     `... ACFR — General Fund ... (FYnnnn actual, GAAP basis)` rows, none of
    //     which this pattern can match; it was verified that 0 of the 169 belong
    //     to Charlotte or Mecklenburg County.
    //
    // ⚠ This is the shape to expect again. Any enabled sync silently grows a
    // family between milestones, so a partition count is a MEASUREMENT WITH A
    // DATE, not a constant — and the next unrelated milestone will be the one
    // that trips over it. The gate's own instruction ("fix the pattern, do NOT
    // edit the expected number") holds for a pattern that claims the wrong
    // rows; it is not a bar on re-measuring when the rows are right and there
    // are simply more of them.
    id: 'city-adopted-budget-doc',
    match: /(Operating|Revenue|General Fund|General Purpose Fund).*Budget( FY\d{4})?$|Budget FY\d{4}$/i,
    value: BASIS.ADOPTED,
    evidence: {
      document: 'The source documents themselves are adopted budgets — e.g. "Long Beach General Fund Operating Budget FY2025", "Oakland General Purpose Fund Operating Budget FY2024".',
      figures: 'Several carry FY2026, a fiscal year that has not closed, so they cannot be actuals. This is half of the -75% Long Beach seam: an adopted GF budget drawn as the continuation of an all-funds actuals series.',
    },
  },
  {
    // ⭐ VIRGINIA APA COMPARATIVE REPORT — added 2026-11-02 alongside the
    // fund-scope entry `va-apa-comparative-report` (same anchored string).
    //
    // ⚠ THIS AXIS IS actual-vs-BUDGET, not the accounting basis. The measurement
    // basis the APA's figures rest on is the separate ACCOUNTING_BASIS axis, and
    // the Comparative Report and its Notes state no accounting basis anywhere —
    // so that axis stays `unknown` for this family, correctly.
    id: 'va-apa-comparative-report',
    match: /^Virginia APA Comparative Report$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: '2024 and 2023 Notes to the Comparative Report of Local Government Revenues and '
              + 'Expenditures (apa.virginia.gov), plus Code of Virginia § 15.2-2510, which is '
              + 'the filing these figures come from. Fetched 2026-11-02. '
              + '⭐ WIDENED 2026-12-02 — THIS ENTRY NOW ANSWERS FOR FY2017-FY2025. All nine Notes '
              + 'documents were read and the Note 1.B sentence below appears verbatim in 9 of 9, '
              + 'varying only in how the APA formats its own citation ("Section 15.2-2510, Code of '
              + 'Virginia" FY2017, "§15.2-2510, Code of Virginia" FY2018-20, "Code of Virginia '
              + '§ 15.2-2510" FY2021-25). ⭐ THE DECOY CHECK IS UNIFORM TOO, which is the part that '
              + 'matters here: NO year states an accounting basis anywhere — no "modified accrual", '
              + 'no "full accrual", no "cash basis" — and NO year mentions a budgetary comparison '
              + 'or an appropriation. The reasoning below therefore rests on identical ground in '
              + 'every year rather than on an absence nobody re-measured. FY2023 and FY2024 were '
              + 'the positive controls. See scripts/vaApaDatasets.json _meta.notes_verification.',
      figures: 'Year-end actuals, not appropriations. Note 1.B: "Data in this report comes from '
             + 'information submitted by cities, counties, and towns pursuant to Code of Virginia '
             + '§ 15.2-2510" — the annual statement of a CLOSED fiscal year, filed after it ends '
             + '(§ 15.2-2510 sets the due date after year end and requires the statement be '
             + '"accompanied by the locality\'s audited financial report"). Both loaded years are '
             + 'closed: every Virginia locality closes June 30, and FY2024 ended 2024-06-30. The '
             + 'report carries no budget or appropriation column anywhere — Exhibit C is titled '
             + '"Summary of Maintenance and Operation EXPENDITURES" and Exhibit B "Total Local '
             + 'REVENUE", with per-capita and percent-of-average as the only derived columns. '
             + 'There is therefore no budgetary-comparison decoy of the kind nc-local-acfr-gf '
             + 'above had to be steered around.',
    },
  },
  {
    // ⚠ Anchored and enumerated — see the note in fundScopeRegistry.mjs.
    // Reno County, Kansas is a different government.
    id: 'nv-local-acfr-gf',
    match: /^(?:Reno ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY202[1-5] actual, GAAP basis\)|Washoe County ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY(?:2019|2020|202[2-5]) actual, GAAP basis\))$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'The governmental-funds statement of each ACFR: what the government actually '
        + 'received and spent in a closed fiscal year, audited after the fact. NRS 354.624 '
        + 'requires the annual independent audit.',
      figures: '⚠ BOTH ISSUERS ALSO PRINT A BUDGETARY STATEMENT IN THE SAME DOCUMENT '
        + '(`Statement of Revenues, Expenditures and Changes in Fund Balance - Budget to Actual`, '
        + 'Reno FY2025 p52-53). It is NOT what is loaded: the reader requires the words '
        + '`Governmental Funds`, which the budgetary statement does not carry, and the loaded '
        + 'figures tie to the GAAP statement’s own printed totals at $0 in all 22 '
        + 'extractions.',
    },
  },
  {
    // ⭐ NEBRASKA APA — one entry for BOTH filing branches. The audit/waiver
    // split changes the assurance (see auditGradeRegistry) but not whether the
    // figure is an actual: a waiver filer still files what it actually
    // received and spent, it is simply not audited on it.
    //
    // ⚠ The strongest evidence here is the publisher's own naming. The query
    // is titled "Audit (Actual) Data Query" and lives at `?audit=1`; the SAME
    // CGI serves a separate `?budget=1` form, which is where adopted figures
    // would be. The two are distinct endpoints on one page, so "actual" is the
    // publisher's own distinction rather than an inference from the numbers.
    //
    // ⚠ ONE ENTRY COVERS THE COUNTY FAMILY TOO. `(county audit filing)` was
    // split off so FUND SCOPE could differ — see fundScopeRegistry — but the
    // basis argument is the publisher's own naming of the whole query, and it
    // does not vary by subdivision type. A second entry carrying an identical
    // value would be two places to revise and one to forget.
    id: 'ne-apa-audit-data-query',
    match: /^Nebraska Auditor of Public Accounts — Audit \(Actual\) Data Query \((?:county audit|audit|waiver) filing(?:, GAAP filer)?\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Nebraska Auditor of Public Accounts, Audit (Actual) Data Query, '
        + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1, with its sibling '
        + 'budget query at ?budget=1 on the same CGI.',
      figures: 'The export is a post-period filing, not a plan: every row carries '
        + 'Beginning Fund Balance, Change in Fund Balance and Ending Fund Balance alongside '
        + 'Total Revenue/Receipts and Expenditures, and the roll-forward is an actual '
        + 'result rather than a budgeted one. Measured FY2001-FY2011 across Cities and '
        + 'Villages + Counties, 6,868 columns: Total Revenue/Receipts - Expenditures = '
        + 'Change in Fund Balance on ALL 6,868, exactly — an adopted budget balances by '
        + 'construction and would not carry a non-zero change on 6,868 of 6,868. The '
        + 'sibling ?budget=1 query carries no year dimension and returns an empty body when '
        + 'given one, so no adopted figure reaches this loader at all.',
    },
  },
  {
    // ⭐ WIDENED 2026-12-11 TO COVER `(GAAP basis)`. This axis asks ONE
    // question — plan or actual — and a GAAP municipal audit answers it the
    // same way the cash ones do: it is a filed, audited, closed year. The
    // recognition basis is a different axis, and it has its own entry there.
    //
    // ⚠ The alternation keeps `Waiver Filing` beside `Audit Report` because
    // the two make the same claim here too. A "Municipal Waiver Filing (GAAP
    // basis)" is not a string this route can write — `WAIVER_BASIS_BRANCHES`
    // has no GAAP branch, a waiver form being a state-printed cash schedule
    // with no opinion paragraph to declare a basis in.
    id: 'ne-apa-municipal-actual',
    match: /^Nebraska Auditor of Public Accounts — Municipal (?:Audit Report|Waiver Filing) \((?:cash basis|modified cash basis|GAAP basis|basis not stated)\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025.',
      figures: 'Both halves are post-period filings, not plans. The audit statement is '
        + 'headed "... AND CHANGES IN FUND BALANCES" and reports a closed year against an '
        + 'auditor\'s opinion; the waiver form reports Total Receipts and Total '
        + 'Disbursements for a year that has ended, with beginning and ending balances on '
        + 'its lines 3 and 24. ⚠ Nebraska\'s sibling ?budget=1 query, which would carry '
        + 'adopted figures, is not a source for this route at all — these rows come from '
        + 'the per-entity PDF. '
        + '⭐ GAAP branch MEASURED 2026-12-11 over scripts/data/neGaapMunicipalReadings.json: '
        + '287 publishable municipality-years across 69 governments, FY2012-FY2025, every '
        + 'one read from a statement headed "... AND CHANGES IN FUND BALANCES" whose '
        + 'beginning balance, net change and ending balance close on each other. A '
        + 'statement that rolls one year\'s closing balance into the next cannot be a '
        + 'plan.',
    },
  },
  {
    // ⭐ NEBRASKA COUNTIES FY2012+ — the same state, a different DOCUMENT.
    //
    // The entry above reads the APA's summary query. This one reads the
    // county's own audit report, so the "is it an actual?" question is not
    // settled by the publisher's naming of an endpoint but by what the
    // statement IS: a Statement of Receipts, Disbursements and Changes in Fund
    // Balances for a year that has ended, signed by the Auditor.
    //
    // ⚠ One entry covers ALL THREE accounting-basis branches. The
    // cash/modified-cash/GAAP split changes how the money was counted (see
    // accountingBasisRegistry); it does not make a closed year's revenue any
    // less actual. ⭐ GAAP added 2026-12-11 — the three GAAP counties file the
    // same kind of document, after the same kind of year, signed by the same
    // auditor. `basis` here is adopted-vs-actual, nothing else.
    id: 'ne-apa-county-audit-actual',
    match: /^Nebraska Auditor of Public Accounts — County Audit Report \((?:cash|modified cash|GAAP) basis\)$/,
    value: BASIS.ACTUAL,
    evidence: {
      document: 'Each Nebraska county\'s own audit report, Nebraska Auditor of Public '
        + 'Accounts, auditors.nebraska.gov, FY2012-FY2025 — the audited statement itself, '
        + 'not a summary of it.',
      figures: 'MEASURED 2026-12-07 over the 795 published county-years. These are '
        + 'post-period audited statements, and the arithmetic is the arithmetic of a year '
        + 'that happened rather than one that was planned: 773 carry BOTH a beginning and '
        + 'an ending fund balance, and on ALL 773 the two DIFFER — an adopted budget '
        + 'balances by construction and would not move the fund balance on 773 of 773. '
        + 'The roll-forward (beginning + net change = ending) was checkable on 770 and '
        + 'passed on 770 of 770; the net-change identity (receipts - disbursements + other '
        + 'financing = net change) was checkable on 581 and passed on 581 of 581. '
        + '⚠ No row in the publish set rests on a check that failed: 0 of 795. '
        + 'There is also no adopted-figure route into this loader at all — it reads audit '
        + 'reports only, and every one of the 1,302 documents swept carries Filing Type '
        + '"Audit" (0 "Waiver"), so no budget document can reach it even by accident. '
        + '⭐ MEASURED AGAIN 2026-12-11 over the 31 published GAAP county-years, which this '
        + 'entry also covers: the roll-forward (beginning + net change + any prior-period '
        + 'adjustment = ending) was checkable and PASSED on 31 of 31, and all 31 carry a '
        + 'beginning and an ending fund balance that DIFFER — the same evidence of a year '
        + 'that happened rather than one that was planned.',
    },
  },

  // ⭐⭐ THE US FEDERAL UNIFIED BUDGET. `actual`, CHECKED rather than assumed:
  // both OMB sources carry estimate years in the same sheet as the actuals
  // (the Public Budget Database runs 1962→2031; Historical Table 2.1 is titled
  // "Receipts by Source: 1934–2031"), so "it is a historical table" is not an
  // argument. ⚠ The loader cannot reach them — loadFederalFunctions.js enforces
  // `--fy must be an integer 1962–2025` in code and refuses FY2026 outright,
  // verified by running it. The MTS reports a closed period and has no estimate
  // column at all. See SCOPE-01-RECON.md §15.4.
  // ⚠⚠ Pattern shared BYTE-FOR-BYTE with the fund-scope and audit-grade
  // registries via scripts/data/usFederalFamilies.mjs.
  {
    id: US_FEDERAL_FAMILY.id,
    match: US_FEDERAL_FAMILY.match,
    value: US_FEDERAL_FAMILY.basis,
    evidence: {
      document: US_FEDERAL_FAMILY.document,
      figures: US_FEDERAL_EVIDENCE.basis,
    },
  },

  // ⭐⭐ WISCONSIN DOR CMREB. `actual`, CHECKED rather than assumed: neither
  // 2025 instruction PDF has a budget, estimate or adopted column anywhere, and
  // "budget" occurs in Form C/CT exactly once — inside the General Government
  // activity definition ("budget preparation"), never as a column. What the MFR
  // reports is a CLOSED CALENDAR YEAR: fund balances run "as of January 1" to
  // "as of December 31", the opening line "auto-fills from prior year Line
  // 151-34000", and the report is filed the FOLLOWING year (March 31 at 2,500
  // population or less, May 1 otherwise, extended to May 15). See
  // SCOPE-01-RECON.md §16.5.
  // ⚠⚠ Pattern shared BYTE-FOR-BYTE with the fund-scope and audit-grade
  // registries via scripts/data/wiDorFamilies.mjs.
  {
    id: WI_DOR_CMREB_FAMILY.id,
    match: WI_DOR_CMREB_FAMILY.match,
    value: WI_DOR_CMREB_FAMILY.basis,
    evidence: {
      document: WI_DOR_CMREB_FAMILY.document,
      figures: WI_DOR_CMREB_EVIDENCE.basis,
    },
  },
];

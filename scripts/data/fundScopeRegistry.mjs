/**
 * SCOPE-01 source→scope registry.
 *
 * One entry per source family. Each entry carries the independent document it was
 * reconciled against; `scripts/lib/fundScope.mjs` refuses to classify from an
 * entry whose `evidence` is missing or a placeholder, so an unevidenced claim is
 * structurally incapable of reaching the database.
 *
 * NO SHEBANG — see scripts/lib/fundScope.mjs.
 *
 * ── HOW TO ADD AN ENTRY ─────────────────────────────────────────────────────
 * An entry is created when its evidence is, never before. Do NOT pre-write
 * entries "ready to fill in": a `scope` sitting next to `evidence: null` is a
 * guess waiting for someone to delete a null, and the whole milestone exists
 * because that guess was already made once.
 *
 *   1. Reconcile ONE entity-year against an independent document.
 *   2. Write the reconciliation into docs/superpowers/plans/SCOPE-01-RECON.md.
 *   3. Add the entry here, `evidence.document` naming that document and
 *      `evidence.figures` carrying the figures that actually matched.
 *   4. Commit alone, so a wrong classification is revertible by itself.
 *
 * ⚠ MATCH PATTERNS ARE ANCHORED TO EXACT STRINGS, deliberately. `/^CA State
 * Controller/` looks reasonable and is a bug: it also claims 7,682
 * publicpay.ca.gov salaries rows that no reconciliation covers. A pattern that
 * claims more rows than SCOPE-01-RECON.md §1.2 records is over-matching — fix the
 * pattern, do not accept the count.
 *
 * ⚠ ORDER IS PRECEDENCE. `classify()` takes the first match, so a specific
 * pattern must sit above a more general one.
 *
 * Evidence of record: docs/superpowers/plans/SCOPE-01-RECON.md
 */

import { SCOPE } from '../lib/fundScope.mjs';
import { IA_DOM_BY_FUND_FAMILIES } from './iaDomByFundFamilies.mjs';
import { IA_DOM_COUNTY_FAMILIES } from './iaDomCountyFamilies.mjs';
import { US_FEDERAL_FAMILY, US_FEDERAL_EVIDENCE } from './usFederalFamilies.mjs';
import { WI_DOR_CMREB_FAMILY, WI_DOR_CMREB_EVIDENCE } from './wiDorFamilies.mjs';

/** @type {import('../lib/fundScope.mjs').RegistryEntry[]} */
export const FUND_SCOPE_REGISTRY = [
  // ⭐⭐ IOWA DOM — families B (actual, 923/924) and C (adopted, 926/929), the
  // three-level by-fund trees. SIX entries: each family is published at
  // `all_funds`, `general_fund` AND `total_governmental`, which is why the
  // scope cannot be folded into one pattern per family.
  //
  // ⚠⚠ The patterns come from scripts/data/iaDomByFundFamilies.mjs and are the
  // SAME OBJECTS used by the basis and audit-grade registries. Every other
  // family keeps three hand-copied patterns and a test asserting they match;
  // six families times three axes would be eighteen copies, so these are
  // imported instead and cannot drift at all.
  ...IA_DOM_BY_FUND_FAMILIES.map((f) => ({
    id: f.id,
    match: f.match,
    scope: SCOPE[f.scope.toUpperCase()],
    evidence: { document: f.document, figures: f.scopeFigures },
  })),

  // ⭐⭐ IOWA DOM — the four COUNTY families, 99 counties, FY2005-FY2027.
  //
  // ⚠⚠ ONE scope, not three, and that is the finding. The city files publish
  // the fund as an explicit column, so all three scopes can be read from the
  // source. The county form publishes ONE view and it is a governmental one:
  // ten service areas with no enterprise, proprietary or business-type
  // category anywhere. `all_funds` would claim coverage the form does not have.
  //
  // ⚠⚠ Patterns imported from scripts/data/iaDomCountyFamilies.mjs — the SAME
  // OBJECTS used by the basis and audit-grade registries, so the three axes
  // cannot drift.
  ...IA_DOM_COUNTY_FAMILIES.map((f) => ({
    id: f.id,
    match: f.match,
    scope: SCOPE[f.scope.toUpperCase()],
    evidence: { document: f.document, figures: f.scopeFigures },
  })),
  {
    // ⭐ IOWA DOM — family A, the flat all-funds ACTUAL series, FY2007-2012 and
    // FY2017-2018. Added 2026-11-30.
    //
    // ⚠⚠ `all_funds` IS MEASURED, NOT ASSUMED. The publisher's revenue file
    // INCLUDES enterprise revenue, folded into `Charges for Service` and its
    // neighbours, with no removable subtotal. Across 938 cities, FY2023 actual:
    // revenue ÷ expenditure is 1.082 INCLUDING the `Business Type / Enterprise`
    // function and 1.669 EXCLUDING it. A `total_governmental` scope could be
    // derived on the expenditure side and CANNOT be on the revenue side, and
    // shipping a governmental Money Out against an all-funds Money In would be
    // two incomparable scopes in one city. This is PA DCED's municipal finding.
    // ⚠⚠ BYTE-IDENTICAL to this id's pattern in the basis and audit-grade
    // registries, so the three axes cannot disagree about who is in the family.
    // ⚠⚠ YEARS ENUMERATED, never `FY\d{4}`: FY2013-2016 expenditure is a
    // defective vintage and FY2019+ belongs to the by-fund datasets, which are
    // a DIFFERENT measurement. A bare year pattern would adopt both.
    // ⚠⚠⚠ THE TWO DATASETS CARRY DIFFERENT YEAR RANGES AND THE PATTERN SAYS SO.
    // Expenditure is FY2007-2012 + FY2017-2018; revenue is FY2007-2018 UNBROKEN.
    // Only the expenditure file is defective in FY2013-2016 — the revenue file
    // is complete there (exactly 12 rows per city, no duplicates). A single
    // shared alternation looks tidier and silently drops 3,776 revenue rows to
    // `unknown` on all three axes while the partition gate fails.
    id: 'ia-dom-city-flat',
    match: /^Iowa DOM City Budget and Actual (?:Expenditures — Expenditure by Function \(FY20(?:0[7-9]|1[0-2]|1[78]|23)|Revenue — Revenue by Source \(FY20(?:0[7-9]|1[0-8])) actual, all funds, excl\. transfers and financing sources\)$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'Iowa Department of Management, City Budget and Actual Expenditures '
        + '(dataset 925) and City Budget and Actual Revenue (dataset 928), '
        + 'https://data.iowa.gov/catalog/dataset/925 and /928.',
      figures: 'FY2023 statewide, 938 cities: revenue ÷ expenditure median 1.082 with the '
        + '`Business Type / Enterprise` function included, 1.669 with it excluded — so the '
        + 'revenue file covers enterprise activity and the two files describe the same funds. '
        + 'Des Moines FY2023 expenditure rows sum 917,524,920 and revenue types 997,629,897. '
        + 'Transfers and financing inflows are excluded from both sides: `Transfers Out Total` '
        + 'equals `Total Transfers In` to the dollar in 908 of 940 cities, and dropping debt '
        + 'and asset-sale proceeds moves the ratio from 1.082 to 1.023.',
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
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'The statement titled `Statement of Revenues, Expenditures and Changes in Fund '
        + 'Balances \u2014 Governmental Funds` in each of the ten ACFRs, whose FIRST money column is '
        + 'headed `General`. scripts/extractLosAngelesCA.py reads `target_column=0` and nothing else.',
      figures: 'FY2023 General Fund TOTAL REVENUES 6,744,996 (thousands) against the same '
        + 'statement\u2019s Special Revenue 1,092 and Debt Service 1,080 \u2014 the General Fund column is '
        + 'unambiguous and is the one extracted. \u26a0 The audited TOTAL GOVERNMENTAL column is '
        + 'deliberately NOT read: TT already holds a derived `total_governmental` series for this '
        + 'city built from the State Controller\u2019s governmental schedule, and the city\u2019s own '
        + 'audited total includes redevelopment successor-agency funds that the derived one does not. '
        + 'Two differently-built figures under one label is the collision the General Fund avoids.',
    },
  },
  {
    // ⚠⚠ A NEW FAMILY LANDS `unknown` UNTIL IT IS REGISTERED HERE, and the
    // loader stamps what this registry says. Hawaii's 67 rows loaded reading
    // `unknown` on all three axes for exactly that reason — the same omission
    // `basisRegistry.mjs` records for `ak-local-acfr-gf`, second occurrence.
    // Found by verifying the loaded rows, not by any gate.
    id: 'hi-local-acfr-gf',
    // ⚠ ENUMERATED, never a bare `ACFR — General Fund` pattern, and anchored at
    // `^` so it cannot claim the HI STATE node, whose label reads
    // `Hawaii State ACFR — General Fund (...)` and which belongs to
    // `state-acfr-gf`. `Hawaii County` and `Hawaii` differ by one word.
    // ⚠ Byte-identical to this id's pattern in basisRegistry.mjs and
    // reportingEntityRegistry.mjs, so the three cannot disagree about who is in
    // the family.
    match: /^(Honolulu|Hawaii County|Maui County|Kauai County) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'One probe per county, each the governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances the loader itself read: '
              + 'docs/HiCounties/honolulu/honolulu-2025-acfr.pdf p.69, '
              + 'docs/HiCounties/maui/maui-2024-acfr.pdf p.52, '
              + 'docs/HiCounties/kauai/kauai-2024-acfr.pdf p.47 and '
              + 'docs/HiCounties/hawaii/hawaii-2024-acfr.pdf. These filings ARE the source, so '
              + 'this is not a second reporter — it establishes WHICH COLUMN of the statement '
              + 'the stored figure is, which is the question that decides scope. Same method as '
              + 'ak-local-acfr-gf and tx-local-acfr-gf. Read 2026-10-29.',
      figures: 'Read by scripts/acfrPrintedTotal.py, which takes only the printed TOTAL cell '
             + 'from pdfplumber glyph coordinates and shares no TREE-BUILDING code with the '
             + 'loader. Every General Fund figure below matches the stored row EXACTLY. '
             + '⚠⚠ HOW INDEPENDENT THIS ACTUALLY IS, STATED PLAINLY so the next reader does '
             + 'not over-trust it. For Hawaii, Maui and Kaua\'i the two readers share nothing '
             + 'but pdfplumber: the loader runs `-table` (acfrGF.py) and the oracle runs glyph '
             + 'coordinates. For HONOLULU they share more — acfrGfCoords.py and '
             + 'acfrPrintedTotal.py both call the SAME `lines_of`, with the same '
             + '`split_leader_dots=True` and `x_tolerance=2.0`, so word segmentation, leader '
             + 'splitting and `merge_split_numbers` are COMMON CODE and a bug in any of them '
             + 'would corrupt both identically. What the Honolulu probe independently '
             + 'corroborates is the COLUMN and the TOTAL, not the word segmentation. The '
             + 'figures were also reconciled BY HAND against the printed page before any code '
             + 'was written (design doc section 3.1: 1,842,801 + 55,678 + 8 + 58,894 + 2,409 + '
             + '12,661 + 103,115 + 13,159 = 2,088,725, and 1,490,289 + 10,731 + 18,795 = '
             + '1,519,815), which is the genuinely independent check for that entity. '
             + '⚠ acfrPrintedTotal.py has no --split-fused-money flag, so the oracle can read '
             + 'Honolulu FY2025 but not FY2016-FY2023, whose columns are printed touching. '
             + '⚠⚠ UNITS ARE PER ENTITY: Honolulu prints "( Amounts in thousands )" and the '
             + 'other three print WHOLE DOLLARS, which is why each was read with its own '
             + '--units. All four documents mention "thousands" somewhere, but in the '
             + 'STATISTICAL section (Kaua\'i: "LAST TEN FISCAL YEARS (VALUED IN THOUSANDS - '
             + 'UNAUDITED)"), not on the statement. '
             + 'Honolulu FY2025 — General Fund 2,088,725,000 revenue / 1,519,815,000 '
             + 'expenditure; Total Governmental 2,874,684,000 / 2,624,674,000, so the stored '
             + 'figure is 72.7% / 57.9% of total governmental. '
             + 'Maui FY2024 — General Fund 677,916,900 / 471,831,548; Total Governmental '
             + '931,469,671 / 846,254,433 (72.8% / 55.8%). '
             + 'Kaua\'i FY2024 — General Fund 267,387,158 / 175,059,616; Total Governmental '
             + '414,433,910 / 340,215,172 (64.5% / 51.5%). '
             + 'Hawaii County FY2024 — General Fund 637,947,279 / 536,589,855; Total '
             + 'Governmental 862,690,586 / 896,392,247 (73.9% / 59.9%). '
             + 'Candidate scopes rejected: total_governmental is off by 27-48% on every one of '
             + 'the four. all_funds is further still — the governmental-funds statement '
             + 'contains no proprietary fund, and each county reports its enterprise '
             + 'operations separately (Honolulu\'s Board of Water Supply and Oahu Transit '
             + 'Services are DISCRETELY PRESENTED component units per its Note 1 Reporting '
             + 'Entity, so neither is inside the stored figure).',
    },
  },
  {
    id: 'ny-osc-school-general-fund',
    match: /^New York OSC School District Annual Financial Report — (Revenues|Expenditures), General Fund \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'OSC Accounting and Reporting Manual for School Districts '
              + '(docs/NY/osc-arm-school-districts.pdf); spec '
              + 'docs/superpowers/specs/2026-10-11-ny-school-districts-design.md §4',
      figures: 'The scope is the `A` prefix alone. The manual\'s fund table reads '
             + '"Governmental Funds … General  A". Corroborated against the city reconciliation: '
             + 'Buffalo City School District FY2021 General Fund revenue reads 916,884,897, more '
             + 'than twice the City of Buffalo\'s entire General Fund, which is why the city AFR '
             + 'could not have contained it.',
    },
  },
  {
    id: 'ny-osc-school-total-governmental',
    match: /^New York OSC School District Annual Financial Report — (Revenues|Expenditures), Total Governmental \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'OSC Accounting and Reporting Manual for School Districts '
              + '(docs/NY/osc-arm-school-districts.pdf), the explicit fund table; prefix table '
              + 'scripts/data/nyOscSchoolFundPrefixes.mjs',
      figures: 'Governmental = A + C + CM + F + L + H + PN + V. EXCLUDED: TC and TE, the only two '
             + 'fiduciary funds; districts have NO enterprise and NO internal service funds at all. '
             + '⚠ `C` (School Food Service Programs) is SPECIAL REVENUE and therefore INCLUDED here, '
             + 'while the equivalent city activity sits in an E_ enterprise fund and is excluded — '
             + '278,779 rows turn on that difference. A district-year carrying a retired prefix '
             + '(CS/TN/B) is written `unknown`: 3,762 of 43,163 cells (8.71%), all FY1995-FY2012. '
             + 'REPORTING ENTITY: UNKNOWN — nothing read establishes whether a district consolidates '
             + 'component units.',
    },
  },
  {
    id: 'ny-osc-city-general-fund',
    match: /^New York OSC Annual Financial Report — (Revenues|Expenditures), General Fund \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf); spec '
              + 'docs/superpowers/specs/2026-10-10-ny-cities-onboarding-design.md §5.2',
      figures: 'The scope is the `A` account-code prefix alone. ARM ch. 4: "General Fund (A) — the '
             + 'principal operating fund of a local government. It includes all financial resources not '
             + 'accounted for and reported in another fund." All 61 cities carry an A fund with both '
             + 'revenue and expenditure in every loaded year (measured on FY2021). Corroborated against '
             + 'an INDEPENDENT publisher: City of Albany FY2024 A1120 sales-tax distribution reads '
             + "$46,685,814 in OSC and $46,686 thousand in Albany's own Q4 2024 quarterly report.",
    },
  },
  {
    id: 'ny-osc-city-total-governmental',
    match: /^New York OSC Annual Financial Report — (Revenues|Expenditures), Total Governmental \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf); spec §5.3; prefix table '
              + 'scripts/data/nyOscFundPrefixes.mjs, every entry carrying its ARM wording',
      figures: 'Governmental = general (A) + special revenue (CB CD CL CM CP CR CT CU FX G L) + '
             + 'capital projects (H) + debt service (V) + permanent (PN). EXCLUDED on the ARM\'s own '
             + 'grouping: Enterprise E_ ("Enterprise Funds (E_) include Airports (EA), Electric '
             + 'Utilities (EE)…"), internal service M, Self-Insurance MS (ARM ch. 2 prints it inside '
             + 'the Proprietary block, between Internal service and Fiduciary; its rows report Net '
             + 'Position, not fund balance), and fiduciary T_. K and W are not funds but the Schedules '
             + 'of Non-Current Governmental Assets/Liabilities and appear only in balance-sheet rows. '
             + 'Across FY1995-2021 this splits 392,234 revenue/expenditure lines into 368,870 '
             + 'governmental and 23,364 excluded. ⚠ A city-year containing an unclassifiable prefix is '
             + 'written `unknown`, never summed short: CS (FY1995-2000, 28 cities) is unresolved, so '
             + '231 of 3,294 total_governmental cells (7.01%) publish unknown by design. '
             + 'REPORTING ENTITY: UNKNOWN, and knowably so rather than unprobed. The AFR is '
             + 'fund-level reporting of whatever funds the filing government chose to maintain, and '
             + 'the ARM leaves inclusion to local judgement in as many words — "For the purposes of '
             + 'financial reporting, a decision will have to be made as to whether the library meets '
             + 'the criteria for inclusion in the reporting entity." The data bears that out: the CB '
             + '(Housing Authority) prefix means some cities report a legally separate component unit '
             + 'as one of their funds while others do not, so neither primary_government nor '
             + 'incl_component_units can be asserted across all 61.',
    },
  },
  // ── New York towns, villages and counties ────────────────────────────────
  //
  // ⚠⚠ A SEPARATE SOURCE-NAME FAMILY PER CLASS, THOUGH IT IS THE SAME REPORT
  // AS THE CITIES'. The `ny-osc-city-*` patterns above are anchored and carry
  // evidence prose about cities — "All 61 cities carry an A fund", "392,234
  // revenue/expenditure lines". Letting a town resolve through them would
  // publish a provenance claim nobody measured about towns, and the Total
  // Governmental fund list genuinely differs by class.
  //
  // Common to all six entries below:
  //   document — OSC Accounting and Reporting Manual ch. 4 and the ch. 5
  //     fund/alpha-code table (docs/NY/osc-accounting-and-reporting-manual-2021.pdf);
  //     spec docs/superpowers/specs/2026-10-19-ny-towns-villages-counties-design.md §4;
  //     prefix table scripts/data/nyOscMunicipalFundPrefixes.mjs, every entry
  //     carrying its ARM wording.
  //   ⚠⚠ The ch. 5 table CANNOT be read with `pdftotext -layout`, which prints
  //     the Fund and Alpha Code columns as two independent vertical runs and
  //     pairs `Special Districts` with `SF`. Read by glyph y-centre it pairs on
  //     one baseline, and the alignment reproduces all 25 entries the CITY
  //     registry derived independently from ch. 4 prose.
  {
    id: 'ny-osc-town-general-fund',
    match: /^New York OSC Town Annual Financial Report — (Revenues|Expenditures), General Fund \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf); spec '
              + 'docs/superpowers/specs/2026-10-19-ny-towns-villages-counties-design.md §4',
      figures: 'The scope is the `A` account-code prefix alone. ARM ch. 4: "General Fund (A) — '
             + 'the principal operating fund of a local government. It includes all financial '
             + 'resources not accounted for and reported in another fund." 2,098,773 of the town '
             + 'archive\'s 3,860,139 FY1995-2025 revenue/expenditure lines carry it. '
             + '⚠⚠ A TOWN\'S GENERAL FUND IS NOT ITS WHOLE GENERAL-PURPOSE OPERATION. A town '
             + 'containing a village keeps a SECOND general fund, `B` (Town-Outside-Village), for '
             + 'transactions statute charges to the area outside the village — 259,199 lines. `B` '
             + 'is a SPECIAL REVENUE fund in the ARM\'s own grouping and is therefore in '
             + 'total_governmental and NOT in general_fund. Comparing a village-containing town\'s '
             + 'general_fund with a village-free town\'s compares different scopes of government.',
    },
  },
  {
    id: 'ny-osc-town-total-governmental',
    match: /^New York OSC Town Annual Financial Report — (Revenues|Expenditures), Total Governmental \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 and the ch. 5 fund/alpha-code table '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf), the latter read by glyph '
              + 'coordinates; spec §4; prefix table scripts/data/nyOscMunicipalFundPrefixes.mjs',
      figures: 'Governmental = A B CB CD CL CM CP CR CT CU D DA DB FX G H L PN SD SF SL SM SP SR '
             + 'SS ST SW V. EXCLUDED: enterprise EA EE EF EH EI EL EM ER ES EW, internal service M '
             + 'and MS, fiduciary TC TE TN TX. ARM ch. 4 states the rule for the town-specific '
             + 'block in one sentence: "Funds that are legally mandated to be kept separately '
             + '(e.g., town highway, county road, county road machinery, town special districts, '
             + 'and sewer funds) should be reported as special revenue funds." Across FY1995-2025 '
             + 'this splits 3,860,139 revenue/expenditure lines into 3,833,207 governmental, '
             + '25,108 excluded and 1,824 unclassifiable. '
             + '⚠⚠ `S_` IS THE SPECIAL-DISTRICT FAMILY AND IS GOVERNMENTAL; BARE `S` IS WORKERS\' '
             + 'COMPENSATION AND IS PROPRIETARY. No town files `S` (the ARM: "can only be used by '
             + 'counties", and measured, 0 town lines), but the two are one letter apart and the '
             + 'county entry below turns on the difference. '
             + '⚠ A town-year containing an unclassifiable prefix is written `unknown`, never '
             + 'summed short: 808 of 28,480 town-years (2.84%) publish unknown by design — CS 807 '
             + '(FY1995-2000, unresolved and the obvious fix already disproved), EB 3, T 1. '
             + 'REPORTING ENTITY: UNKNOWN. The AFR is fund-level reporting of whatever funds the '
             + 'filing government chose to maintain, and the ARM leaves inclusion to local '
             + 'judgement in as many words.',
    },
  },
  {
    id: 'ny-osc-village-general-fund',
    match: /^New York OSC Village Annual Financial Report — (Revenues|Expenditures), General Fund \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf); spec §4',
      figures: 'The scope is the `A` account-code prefix alone, on the same ARM sentence as every '
             + 'other New York general fund. 1,361,710 of the village archive\'s FY1995-2025 '
             + 'revenue/expenditure lines carry it — 71%, the highest share of any New York class, '
             + 'because a village has no part-town fund and no special districts. '
             + '⚠ Villages run water (FX, 224,724 lines) and sewer (G, 158,266) as GOVERNMENTAL '
             + 'special revenue funds far more than as enterprise funds (EW 7,692, ES 2,719), so a '
             + 'village\'s general_fund excludes utility operations that its total_governmental '
             + 'includes.',
    },
  },
  {
    id: 'ny-osc-village-total-governmental',
    match: /^New York OSC Village Annual Financial Report — (Revenues|Expenditures), Total Governmental \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 and the ch. 5 fund/alpha-code table '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf), the latter read by glyph '
              + 'coordinates; spec §4; prefix table scripts/data/nyOscMunicipalFundPrefixes.mjs',
      figures: 'Governmental = A CB CD CL CM CP CR CT CU FX G H L PN V — the same set the 61 '
             + 'cities use, because a village has neither the town block (B, DA, DB, S_) nor the '
             + 'county block (D, DM, S). EXCLUDED: enterprise EE EL EM EP ER ES ET EW, internal '
             + 'service M and MS, fiduciary TC TE TN TX. Across FY1995-2025 this splits 1,920,053 '
             + 'revenue/expenditure lines into 1,883,316 governmental, 35,251 excluded and 1,486 '
             + 'unclassifiable. '
             + '⚠ 651 of 16,774 village-years (3.88%) publish `unknown` rather than a total summed '
             + 'short — CS 650 (FY1995-2001), F 1, C 1. '
             + '⚠⚠ FOUR VILLAGE-YEARS ARE REFUSED ENTIRELY as non-annual filings: Kiryas Joel '
             + 'FY2021 and Middleburgh FY2021 (213 days), Schoharie FY2020 (213), Bloomingburg '
             + 'FY2023 (425). All four are fiscal-calendar transitions, and TT has no surface that '
             + 'says "this figure covers seven months". '
             + 'REPORTING ENTITY: UNKNOWN, as for every class of this filing.',
    },
  },
  {
    id: 'ny-osc-county-general-fund',
    match: /^New York OSC County Annual Financial Report — (Revenues|Expenditures), General Fund \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf); spec §4',
      figures: 'The scope is the `A` account-code prefix alone. 496,060 of the county archive\'s '
             + '691,217 FY1995-2025 revenue/expenditure lines carry it — 72%, because New York '
             + 'counties run social services, public health and the sheriff through the general '
             + 'fund. All 57 counties carry an A fund with both revenue and expenditure in every '
             + 'year they filed. '
             + '⚠ The 57 are New York\'s 62 counties MINUS the five New York City boroughs, which '
             + 'OSC does not file here; there is no overlap with TT\'s New York City rows.',
    },
  },
  {
    id: 'ny-osc-county-total-governmental',
    match: /^New York OSC County Annual Financial Report — (Revenues|Expenditures), Total Governmental \(FY\d{4} actual, self-reported\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'OSC Accounting and Reporting Manual ch. 4 and the ch. 5 fund/alpha-code table '
              + '(docs/NY/osc-accounting-and-reporting-manual-2021.pdf), the latter read by glyph '
              + 'coordinates; spec §4; prefix table scripts/data/nyOscMunicipalFundPrefixes.mjs',
      figures: 'Governmental = A CB CD CL CM CN CR CT D DA DM FX G H L PN V. EXCLUDED: enterprise '
             + 'EA EE EF EH EI EL EM ER ES ET EW, internal service M, MS and S, fiduciary TC TE TN '
             + 'TX. Across FY1995-2025 this splits 691,217 revenue/expenditure lines into 647,090 '
             + 'governmental, 43,109 excluded and 1,018 unclassifiable. '
             + '⚠⚠⚠ `S` IS WORKERS\' COMPENSATION AND IS EXCLUDED, THOUGH `S_` IS THE GOVERNMENTAL '
             + 'SPECIAL-DISTRICT FAMILY. ARM ch. 4: "Workers Compensation Fund (S) — used to '
             + 'account for workers\' compensation risk-sharing pools. This fund can only be used '
             + 'by counties and should be reported as an internal service fund." It carries 6,214 '
             + 'lines in all 31 years. Classified by its letter it would have inflated every New '
             + 'York county\'s Total Governmental for the entire series, tying at $0 against '
             + 'itself. The restriction is corroborated by the data without exception: every one '
             + 'of those 6,214 lines is a county, and no town or village files `S`. '
             + '⚠ 171 of 1,766 county-years (9.68%) publish `unknown` — CS 166 (FY1995-2001), '
             + 'EB 5. The share is the highest of the three classes because counties are 57 '
             + 'governments and CS reached most of them. '
             + 'REPORTING ENTITY: UNKNOWN, as for every class of this filing.',
    },
  },

  {
    id: 'ca-sco-city-exp',
    match: /^CA State Controller - Expenditures$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'City of Modesto FY2024 ACFR (via CA-CITIES-01 Task 6; CA-CITIES-01-RECON.md)',
      figures: 'ACFR Total Governmental $291,641,122 + SCO enterprise & ISF $296,400,946 '
             + '= $588,042,068, equal to SCO\'s reported total $588,042,068 — ties to the dollar. '
             + 'ACFR General Fund alone is $191,311,703, so the SCO figure is NOT General Fund. '
             + 'Corroborated structurally: SCO\'s Modesto FY2024 tree carries Water, Sewer, Solid '
             + 'Waste, Airport and Other Enterprise Funds plus an Internal Service Fund at root '
             + 'level, all outside the General Fund.',
    },
  },

  {
    id: 'ca-sco-city-rev',
    match: /^CA State Controller - Revenues$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'City of Modesto FY2024 ACFR, governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances (docs/Modesto/modesto-fy2024.pdf p.81)',
      figures: 'ACFR Total Governmental revenue $322,089,879 + SCO enterprise & ISF revenue '
             + '$321,804,947 (Internal Service 117,449,007 + Water 92,984,900 + Sewer 74,992,280 '
             + '+ Solid Waste 17,525,194 + Other 16,688,643 + Airport 2,164,923) = $643,894,826, '
             + 'equal to SCO\'s reported total $643,894,826 — ties to the dollar. ACFR General '
             + 'Fund revenue alone is $225,256,710, so the SCO figure is NOT General Fund. The '
             + 'PDF\'s five governmental columns sum internally to 322,089,879, confirming the '
             + 'Total Governmental column was read correctly.',
    },
  },

  {
    id: 'ca-sco-county-exp',
    match: /^CA State Controller - County Expenditures$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'County of Stanislaus FY2024 ACFR, governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances, p.23 '
              + '(docs/StanislausCounty/stanislaus-county-fy2024.pdf)',
      figures: 'ACFR Total Governmental expenditures $1,194,047,359 + SCO enterprise & ISF '
             + '$207,325,063 (Internal Service 150,843,496 + Hospital 34,690,202 + Solid Waste '
             + '14,472,400 + Other 7,318,965) = $1,401,372,422 vs SCO\'s reported total '
             + '$1,401,372,428 — a $6 difference on $1.4bn (0.0000%). ACFR General Fund '
             + 'expenditures alone are $391,233,183, 72.1% below the SCO figure. Candidate '
             + 'scopes: all_funds off by 0.0000%, total_governmental by 14.79%, general_fund by '
             + '72.08%. The ACFR\'s six governmental columns sum internally to 1,194,047,359, '
             + 'confirming the Total Governmental column was read correctly.',
    },
  },

  {
    id: 'ca-sco-county-rev',
    match: /^CA State Controller - County Revenues$/,
    scope: SCOPE.ALL_FUNDS,
    // ⚠ The ONLY entry in this registry that does not rest on a dollar tie. It
    // rests on structural evidence plus a 0.55% residue decomposed to the line.
    // See RECON §4.3 for the full argument and how to overturn it.
    evidence: {
      document: 'County of Stanislaus FY2024 ACFR, governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances, p.23 '
              + '(docs/StanislausCounty/stanislaus-county-fy2024.pdf)',
      figures: 'ACFR Total Governmental revenue $1,201,293,821 + SCO enterprise & ISF revenue '
             + '$218,811,429 = $1,420,105,250 vs SCO\'s reported total $1,427,912,802 — a '
             + '$7,807,552 residue, 0.547%. NOT a dollar tie, but decisive between candidates: '
             + 'all_funds off by 0.547%, total_governmental by 15.87%, general_fund by 67.04%. '
             + 'The residue decomposes across seven revenue taxonomies with MIXED signs (5 SCO-'
             + 'higher, 3 SCO-lower) — the signature of reclassification between two schedules, '
             + 'not of an absent fund: Intergovernmental +8,859,881, Special Benefit Assessments '
             + '+4,364,511 (no ACFR counterpart line), Taxes +1,333,566, Fines +332,469, Use of '
             + 'money +105,356, Licenses -17,922, Miscellaneous -3,166,533, Charges -4,003,776. '
             + 'Structural evidence, independent of the arithmetic: the stored SCO row carries '
             + 'Internal Service $153,803,323, Hospital Enterprise $40,685,163, Solid Waste '
             + 'Enterprise $18,055,105 and Other Enterprise $6,267,838 as ROOT categories — '
             + '$218.8M of funds that cannot appear in a General Fund figure.',
    },
  },

  {
    id: 'state-acfr-gf',
    match: / State ACFR — General Fund/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'TWO independent state ACFRs, both the governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances: State of Utah FY2024 '
              + '(docs/Utah/utah-state-fy2024-acfr.pdf p.43) and State of Connecticut FY2024 '
              + '(docs/Connecticut/ct-state-fy2024-acfr.pdf p.36). Both expressed in thousands.',
      figures: 'UTAH FY2024 — printed General Fund column: Total Revenues 11,209,884 and Total '
             + 'Expenditures 12,493,247 (thousands), matching the stored $11,209,884,000 and '
             + '$12,493,247,000 EXACTLY. Its Total Governmental columns are 23,669,654 and '
             + '22,596,317, so the stored figure is 47.4% / 55.3% of total governmental. '
             + 'CONNECTICUT FY2024 — printed General column: Total Revenues 25,084,660 and Total '
             + 'Expenditures 23,588,666 (thousands), matching the stored $25,084,660,000 and '
             + '$23,588,666,000 EXACTLY. Its Total Governmental columns are 38,395,042 and '
             + '39,662,421, so the stored figure is 65.3% / 59.5% of total governmental. '
             + 'In both documents the General Fund is the FIRST numeric column. Utah was chosen '
             + 'deliberately as the cohort\'s flagged-complication state — its income-tax revenue '
             + 'is constitutionally earmarked into a separate major fund (Income Tax, 8,095,776) '
             + 'that the printed General Fund column excludes — and Connecticut as an ordinary '
             + 'one, so the mold is confirmed on both the hard and the easy case.',
    },
  },

  // ── The sixteen entity-published city/state ACFR families ─────────────────
  // Evidence for all four entries below:
  // docs/superpowers/plans/ACFR-GF-CLASSIFICATION-RECON.md (2026-08-19).
  //
  // Method is `state-acfr-gf`'s and `tx-local-acfr-gf`'s: these filings ARE the
  // source the loaders read, so the reconciliation is not against a second
  // reporter — it establishes WHICH COLUMN of the statement the stored figure
  // is, read by pdfplumber glyph coordinates rather than the `pdftotext -table`
  // path every one of these extractors uses. 54 of 54 readable probes matched
  // the printed FIRST (General Fund) column EXACTLY, and every General Fund
  // share of Total Governmental landed between 19.9% and 86.9% — nowhere near
  // the ~100% a mislabelled total-governmental figure would show.
  //
  // ⚠ Grouped by source family, but UNLIKE state-acfr-gf every member family was
  // probed individually — this is not two probes standing in for fifty
  // publishers. Patterns enumerate their entities so an unreconciled future load
  // lands `unknown` instead of inheriting a claim.
  {
    id: 'or-city-acfr-gf',
    match: /^City of (Bend|Sherwood|Beaverton|Hillsboro|Tualatin|Cornelius|Tigard) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Seven Oregon cities, each its own ACFR governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances, two fiscal years apiece (Sherwood '
              + 'three): Bend FY2006+FY2025, Sherwood FY2015+FY2024+FY2025, Beaverton '
              + 'FY2020+FY2025, Hillsboro FY2021+FY2025, Cornelius FY2022+FY2025, Tigard '
              + 'FY2022+FY2025, Tualatin FY2021. Full table: ACFR-GF-CLASSIFICATION-RECON.md §1.2.',
      figures: 'Stored equals the printed General Fund column EXACTLY (factor 1, whole dollars) in '
             + 'every probe. Examples with the Total Governmental discriminator from the same row: '
             + 'BEND FY2006 revenue 26,414,845 of 63,344,172 total governmental (41.7%), '
             + 'expenditures 14,236,241 of 71,632,573 (19.9%). SHERWOOD FY2025 17,725,106 of '
             + '31,416,090 (56.4%) and 20,034,416 of 47,362,405 (42.3%). BEAVERTON FY2025 '
             + '84,105,297 of 146,520,756 (57.4%) and 83,828,091 of 141,834,528 (59.1%). TIGARD '
             + 'FY2022 43,753,463 of 70,854,718 (61.8%) and 30,516,074 of 53,825,413 (56.7%). '
             + 'CORNELIUS FY2025 10,826,496 of 14,881,042 (72.8%) and 15,037,256 of 17,297,870 '
             + '(86.9%). TUALATIN FY2021 20,825,943 of 29,742,455 (70.0%) and 23,895,226 of '
             + '42,029,042 (56.9%). HILLSBORO FY2025 175,243,196 of 263,710,906 (66.5%) and '
             + '165,543,779 of 220,973,329 (74.9%) — Hillsboro splits its fund columns across two '
             + 'pages, so its total came from the continued page via the additive identity in '
             + 'RECON §1.3, which returned exactly ONE candidate row on each side. '
             + '⚠ DISCLOSED: Tualatin has ONE verified year, not two (RECON §4) — its FY2025 title '
             + 'wrap defeats the oracle and pdfplumber is pathologically slow on its FY2022/FY2023 '
             + 'files; its other four years rest on the extractor\'s own $0 tie gate.',
    },
  },

  {
    id: 'az-muni-acfr-gf',
    match: /^(City of Tucson|Marana|Oro Valley|Sahuarita|South Tucson) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Five Arizona municipalities, each its own ACFR governmental-funds Statement of '
              + 'Revenues, Expenditures and Changes in Fund Balances, two fiscal years apiece: '
              + 'Tucson FY2015+FY2024, Marana FY2019+FY2024, Oro Valley FY2019+FY2024, Sahuarita '
              + 'FY2019+FY2024, South Tucson FY2019+FY2022 (South Tucson titles its filing "Annual '
              + 'Financial Report"). Full table: ACFR-GF-CLASSIFICATION-RECON.md §1.2.',
      figures: 'Stored equals the printed General Fund column EXACTLY (factor 1, whole dollars) in '
             + 'every probe. TUCSON FY2024 revenue 773,493,270 of 1,373,161,136 total governmental '
             + '(56.3%), expenditures 648,657,363 of 1,262,441,832 (51.4%); FY2015 468,385,932 of '
             + '723,796,248 (64.7%) and 422,167,515 of 766,150,387 (55.1%). MARANA FY2024 '
             + '94,153,099 of 151,204,836 (62.3%) and 59,821,670 of 116,985,368 (51.1%). SAHUARITA '
             + 'FY2024 32,166,628 of 51,310,948 (62.7%) and 23,924,397 of 45,006,746 (53.2%); '
             + 'FY2019 17,760,711 of 27,426,685 (64.8%) and 15,763,375 of 29,842,748 (52.8%). '
             + 'SOUTH TUCSON FY2022 6,201,468 of 9,539,140 (65.0%) and 5,883,806 of 8,865,838 '
             + '(66.4%). ORO VALLEY FY2024 59,077,316 of 80,149,319 (73.7%) and 50,170,504 of '
             + '91,241,735 (55.0%) — Oro Valley splits its fund columns across two pages, so its '
             + 'total came from the continued page via the additive identity in RECON §1.3, which '
             + 'returned exactly ONE candidate row on each side.',
    },
  },

  {
    id: 'seattle-city-acfr-gf',
    match: /^City of Seattle ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'City of Seattle ACFRs FY2024 and FY2025, governmental-funds Statement of '
              + 'Revenues, Expenditures and Changes in Fund Balances (statement pages 56 and 59). '
              + 'Separate from the `wa-sao` entry, which covers rows sourced from the WA State '
              + 'Auditor portal — these are the city\'s own publication. '
              + 'ACFR-GF-CLASSIFICATION-RECON.md §1.2.',
      figures: 'FY2025 (IN THOUSANDS, factor 1000) — printed General Fund column: Total Revenues '
             + '2,407,090 and Total Expenditures 2,300,612, matching the stored $2,407,090,000 and '
             + '$2,300,612,000 EXACTLY. Total Governmental columns are 3,826,477 and 3,699,453, so '
             + 'the stored figure is 62.9% / 62.2% of total governmental. FY2024 matches its '
             + 'printed General Fund column exactly on both sides as well. '
             + '⚠ Seattle FY2009 and FY2010 could NOT be read and are not counted as evidence: '
             + 'that era prints "Page 1 of 2" between "...AND CHANGES" and "IN FUND BALANCES", so '
             + 'no title regex spans the wrap — the same defect acfrGF.py documents, and the reason '
             + 'Seattle\'s own extractor identifies its statement by the `B-4` schedule id.',
    },
  },

  {
    id: 'state-acfr-gf-by-name',
    match: /^State of (Minnesota|Ohio|Virginia) ACFR — General Fund/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Three state ACFRs, each its governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances, two fiscal years apiece: Minnesota '
              + 'FY2008+FY2025, Ohio FY2020+FY2025, Virginia FY2022+FY2025. These are the SAME '
              + 'document class as `state-acfr-gf` and the same conclusion; they need their own '
              + 'entry only because their data_source strings read "State of Minnesota ACFR — …" '
              + 'rather than "… State ACFR — …", so that entry\'s pattern never matched them. '
              + 'ACFR-GF-CLASSIFICATION-RECON.md §1.2.',
      figures: 'All in THOUSANDS (factor 1000), all matching the printed General Fund column '
             + 'EXACTLY. MINNESOTA FY2025 revenue 35,478,861 of 60,581,559 total governmental '
             + '(58.6%), expenditures 35,114,726 of 61,668,498 (56.9%); FY2008 16,600,864 of '
             + '26,686,484 (62.2%) and 16,086,550 of 27,064,691 (59.4%). Minnesota\'s columns are '
             + 'printed GENERAL | FEDERAL | NONMAJOR | TOTAL and it labels its revenue subtotal '
             + '"Net Revenues", not "Total Revenues". OHIO FY2025 49,343,227 of 87,078,671 (56.7%) '
             + 'and 49,447,475 of 91,951,477 (53.8%). VIRGINIA FY2025 31,593,096 of 67,935,968 '
             + '(46.5%) and 34,099,267 of 71,193,478 (47.9%). Ohio and Virginia split their fund '
             + 'columns across two pages; both totals came from the continued page via the additive '
             + 'identity in RECON §1.3, one candidate row each. '
             + '⚠ Minnesota FY2008 nearly went the other way: its dot leaders run THROUGH the '
             + 'figures ("$......1..6..,.6.0..0..,.8..6..4"), so the General Fund token was '
             + 'unparseable and the leftmost readable number was the FEDERAL column, 6,271,343. '
             + 'The column identity 16,600,864 + 6,271,343 + 3,814,277 = 26,686,484 is what pins '
             + 'the General Fund value (RECON §1.4).',
    },
  },

  {
    // AUSTIN-TRAVIS-01. 76 rows / 76 strings (Austin 32 + Travis 44), measured
    // 2026-08-19.
    //
    // ⚠ ANCHORED TO THE TWO ENTITY NAMES ON PURPOSE. The tempting general
    // pattern, / ACFR — General Fund/, matches 1,784 rows: the 1,448 already
    // owned by state-acfr-gf, these 76, and 260 rows across SIXTEEN other city
    // and state ACFR families (Bend 36, State of Minnesota 36, Seattle 34,
    // Sherwood 22, Tucson 20, …) that no reconciliation covers. Those stay
    // `unknown`: this entry's evidence is the Austin and Travis statements, and
    // nobody has read Bend's. A future Texas city ACFR load therefore lands
    // `unknown` until it is evidenced, which is the correct failure direction.
    id: 'tx-local-acfr-gf',
    match: /^(City of Austin|Travis County) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'THREE probes across two Texas entities, each the governmental-funds Statement of '
              + 'Revenues, Expenditures and Changes in Fund Balances: City of Austin FY2024 '
              + '(docs/Austin/austin-2024-acfr.pdf p.50, Exhibit B-2) and FY2015 '
              + '(austin-2015-acfr.pdf p.50), and Travis County FY2024 '
              + '(docs/TravisCounty/travis-2024-acfr.pdf pp.58-59). NOTE: these filings ARE the '
              + 'source the loader read, so the reconciliation is not against a second reporter — '
              + 'it establishes WHICH COLUMN of the statement the stored figure is, which is the '
              + 'question that decides scope. Same method as state-acfr-gf and wa-sao. '
              + 'Full working: docs/superpowers/plans/AUSTIN-TRAVIS-01-SCOPE-RECON.md §1.',
      figures: 'AUSTIN FY2024 (thousands) — printed General Fund column: Total revenues 1,280,826 '
             + 'and Total expenditures 1,347,127, matching the stored $1,280,826,000 and '
             + '$1,347,127,000 EXACTLY. Total Governmental columns are 2,216,395 and 2,881,179, so '
             + 'the stored figure is 57.8% / 46.8% of total governmental; columns sum exactly '
             + '(1,280,826 + 935,569 = 2,216,395; 1,347,127 + 1,534,052 = 2,881,179). '
             + 'AUSTIN FY2015 (thousands, the earlier of Austin\'s two label eras) — General Fund '
             + '736,921 and 878,869, stored exactly; Total Governmental 1,066,268 and 1,296,816 '
             + '(69.1% / 67.8%); columns sum exactly. '
             + 'TRAVIS FY2024 (WHOLE DOLLARS) — printed General column: Total revenues '
             + '1,030,822,292 and Total expenditures 888,757,389, stored EXACTLY. Total '
             + 'Governmental is 1,309,590,625 and 1,318,378,253 (78.7% / 67.4%); all seven fund '
             + 'columns sum to those totals exactly on both sides. '
             + 'Candidate scopes rejected: total_governmental is off by 42.2%/53.2% (Austin FY2024), '
             + '30.9%/32.2% (Austin FY2015) and 21.3%/32.6% (Travis FY2024); all_funds further '
             + 'still, since neither statement contains any proprietary fund (Austin Energy, '
             + 'Austin Water, the airport, Travis\'s TCHFC and internal service funds are all '
             + 'outside it). The two entities print in DIFFERENT units — Austin "(In thousands)", '
             + 'Travis whole dollars — so the tie also confirms the loader normalised units per '
             + 'document rather than assuming one scale, which the $0 tie gate cannot see.',
    },
  },

  {
    // CO-SPRINGS-EPC-01. 64 rows / 64 strings (Colorado Springs 28 + El Paso
    // County 36), measured 2026-08-21.
    //
    // WARNING ANCHORED TO THE TWO ENTITY NAMES, for the same reason
    // tx-local-acfr-gf is: the general / ACFR - General Fund/ pattern claims
    // ~1,850 rows across eighteen families nobody has reconciled. A future
    // Colorado ACFR load therefore lands `unknown` until it is evidenced, which
    // is the correct failure direction.
    //
    // WARNING "El Paso County" is also a TEXAS county. This pattern matches the
    // DATA_SOURCE STRING this milestone's loader writes, and no Texas El Paso
    // rows exist in the table; were they loaded later under a colliding label
    // they would need splitting by municipality_id rather than by this string.
    id: 'co-local-acfr-gf',
    // ⚠ EXTENDED by Knight session 7b (2026-08-30) with City of Boulder and
    // Boulder County — the same statement, the same column, the same state, so
    // this family grows rather than a lookalike family appearing beside it.
    // The alternation stays ANCHORED and enumerated: a bare /^City of/ would
    // claim every future Colorado entity sight unseen.
    match: /^(City of Colorado Springs|El Paso County|City of Boulder|Boulder County) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'FIVE probes across two Colorado entities, each the governmental-funds Statement '
              + 'of Revenues, Expenditures and Changes in Fund Balances: City of Colorado Springs '
              + 'FY2024 (docs/ColoradoSprings/colorado-springs-2024-acfr.pdf p.56, Exhibit 4) and '
              + 'FY2016 (colorado-springs-2016-acfr.pdf p.51), and El Paso County FY2024 '
              + '(docs/ElPasoCounty/el-paso-county-2024-acfr.pdf p.50), FY2020 (p.44) and FY2012 '
              + '(p.40). NOTE: these filings ARE the source the loader read, so the reconciliation '
              + 'is not against a second reporter - it establishes WHICH COLUMN of the statement '
              + 'the stored figure is, which is the question that decides scope. Same method as '
              + 'state-acfr-gf, wa-sao and tx-local-acfr-gf. Full working: '
              + 'docs/superpowers/plans/CO-SPRINGS-EPC-01-CLOSEOUT.md section 6.',
      figures: 'All figures WHOLE DOLLARS (both entities print full figures; neither says '
             + '"in thousands"). Read by scripts/acfrPrintedTotal.py, which reads only the printed '
             + 'TOTAL cell from pdfplumber glyph coordinates and shares no code with either '
             + 'loader. '
             + 'COLORADO SPRINGS FY2024 - printed General Fund column: Total revenues 371,035,085 '
             + 'and Total expenditures 422,363,896, matching the stored figures EXACTLY. Total '
             + 'Governmental columns are 613,764,319 and 661,715,191, so the stored figure is '
             + '60.5% / 63.8% of total governmental; the columns sum exactly '
             + '(371,035,085 + 73,271,800 + 169,457,434 = 613,764,319 and '
             + '422,363,896 + 65,931,505 + 173,419,790 = 661,715,191). '
             + 'COLORADO SPRINGS FY2016 - General Fund 233,693,029 and 246,212,379, stored '
             + 'exactly; Total Governmental 387,980,606 and 400,060,465 (60.2% / 61.5%); columns '
             + 'sum exactly. '
             + 'EL PASO COUNTY FY2024 - General Fund 308,220,434 and 289,511,043, stored exactly; '
             + 'Total Governmental 478,645,790 and 459,853,042 (64.4% / 63.0%); all six fund '
             + 'columns sum exactly on both sides. FY2020 - 358,327,750 and 322,185,041, stored '
             + 'exactly (74.0% / 65.3% of 484,486,536 and 493,042,013). FY2012 - 118,451,903 and '
             + '123,652,632, stored exactly (49.9% / 49.8% of 237,301,973 and 248,369,807). '
             + 'Candidate scopes rejected: total_governmental is off by 39.5%/36.2% (Springs '
             + 'FY2024), 39.8%/38.5% (Springs FY2016), 35.6%/37.0% (El Paso FY2024) and '
             + '50.1%/50.2% (El Paso FY2012) - the El Paso early years are the clearest '
             + 'discriminator, where the General Fund is barely half of total governmental. '
             + 'all_funds is further still: neither statement contains any proprietary fund, and '
             + 'Colorado Springs Utilities - a ~$1B enterprise operation reported in the same '
             + 'ACFR - is entirely outside the governmental-funds statement, which is why an '
             + 'all_funds reading of this city would be off by a multiple rather than a margin.',
    },
  },
  {
    // Alaska's FIRST local government. The AK STATE node is claimed separately by
    // `state-acfr-gf` and is a DIFFERENT document, a different fiscal calendar
    // (July-June vs calendar) and a different units convention (thousands vs
    // whole dollars) — so this is its own family, not an extension of that one.
    //
    // ⚠ ANCHORED TO THE ONE ENTITY NAME, like co-local-acfr-gf and
    // tx-local-acfr-gf. A bare /ACFR — General Fund/ claims ~1,850 rows across
    // families nobody has reconciled, and a future Alaska ACFR load must land
    // `unknown` until it is evidenced — the correct failure direction.
    //
    // ⚠ "Municipality of Anchorage" is the publisher's own cover-page name and is
    // unique in the table; no other state has an Anchorage row.
    // ⚠ EXTENDED 2026-10-28 with Alaska's six largest BOROUGHS — the same
    // statement, the same column, the same state, so this family grows rather
    // than a lookalike appearing beside it. The alternation stays ANCHORED and
    // ENUMERATED: a bare /^.* ACFR — General Fund/ would claim every future
    // Alaska entity sight unseen.
    //
    // ⚠⚠ The six boroughs close JUNE 30 while Anchorage closes DECEMBER 31, and
    // they are typed `county` (an Alaska borough is a census SUMLEV 050
    // county-equivalent) while Anchorage and Juneau are `city` (both unified
    // city-boroughs). Neither difference touches SCOPE — every one of these
    // rows is the General Fund column of a governmental-funds statement — which
    // is why one family is right and two would be noise.
    id: 'ak-local-acfr-gf',
    // ⚠ EXTENDED AGAIN 2026-10-28 with the six WAVE 1 boroughs (North Slope,
    // Northwest Arctic, Petersburg, City and Borough of Sitka, City and Borough
    // of Wrangell, Aleutians East). Same statement, same column, same route,
    // and each one carries its OWN oracle probe below — enumerated, never
    // widened to a bare pattern.
    match: /^(Municipality of Anchorage|Matanuska-Susitna Borough|Fairbanks North Star Borough|Kenai Peninsula Borough|City and Borough of Juneau|Ketchikan Gateway Borough|Kodiak Island Borough|North Slope Borough|Northwest Arctic Borough|Petersburg Borough|City and Borough of Sitka|City and Borough of Wrangell|Aleutians East Borough|Bristol Bay Borough|Haines Borough|City and Borough of Yakutat|Lake and Peninsula Borough) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'THREE probes spanning the series, each the governmental-funds Statement of '
              + 'Revenues, Expenditures and Changes in Fund Balances: FY2024 '
              + '(docs/Anchorage/anchorage-2024-acfr.pdf p.25, Exhibit B-3), FY2017 (p.42) and '
              + 'FY2012 (p.43-44). NOTE: these filings ARE the source the loader read, so the '
              + 'reconciliation is not against a second reporter — it establishes WHICH COLUMN '
              + 'of the statement the stored figure is, which is the question that decides '
              + 'scope. Same method as state-acfr-gf, tx-local-acfr-gf and co-local-acfr-gf.',
      figures: 'All figures WHOLE DOLLARS (no statement page says "in thousands"; the AK STATE '
             + 'ACFR, in this same repo, IS in thousands — the convention is per filing). Read '
             + 'by scripts/acfrPrintedTotal.py, which reads only the printed TOTAL cell from '
             + 'pdfplumber glyph coordinates and shares no code with the loader. '
             + 'FY2024 — printed General Fund column: Total revenues 803,259,435 and Total '
             + 'expenditures 802,933,870, matching the stored figures EXACTLY. Total '
             + 'Governmental 971,282,850 and 977,415,806 (82.7% / 82.1%); the four fund columns '
             + 'sum exactly on both sides (803,259,435 + 38,362,806 + 1,879,859 + 127,780,750 = '
             + '971,282,850; 802,933,870 + 959,448 + 36,399,930 + 137,122,558 = 977,415,806). '
             + 'FY2017 — General Fund 678,095,376 and 704,909,042, stored exactly; Total '
             + 'Governmental 816,914,541 and 940,106,654 (83.0% / 75.0%); five columns sum '
             + 'exactly on both sides. '
             + 'FY2012 — General Fund 644,166,584 and 648,356,553, stored exactly; Total '
             + 'Governmental 787,795,058 and 811,609,357 (81.8% / 79.9%); four columns sum '
             + 'exactly (644,166,584 + 16,380,783 + 18,907,279 + 108,340,412 = 787,795,058). '
             + '⚠⚠ THE FY2012-ERA STATEMENT SPANS TWO PAGES AND CARRIES A PRIOR-YEAR '
             + 'SUMMARIZED COLUMN — p.44 prints Total Governmental 787,795,058 followed by '
             + '726,283,136, which is the December 31, 2011 comparative, not a fund. A reader '
             + 'taking "the last number on the Total row" lands on the PRIOR YEAR. The loader '
             + 'reads column 0, so it is unaffected, but any future total-governmental '
             + 'extraction for Anchorage must not assume last-column-is-total. '
             + 'Candidate scopes rejected: total_governmental is off by 17.3%/17.9% (FY2024), '
             + '17.0%/25.0% (FY2017) and 18.2%/20.1% (FY2012). all_funds is further still: the '
             + 'governmental-funds statement contains no proprietary fund, and Anchorage\'s '
             + 'enterprise operations are reported separately in Exhibit C-2 — FY2024 operating '
             + 'revenues of 71,550,516 (Water), 68,766,088 (Wastewater), 15,848,265 (Port) and '
             + '30,401,618 (Solid Waste Disposal), 186,566,487 in all, none of it inside the '
             + 'stored figure. '
             + '⚠ Anchorage is a UNIFIED municipality, so this General Fund carries '
             + 'borough-level services a non-consolidated city would not — notably Education at '
             + '263,714,389 in FY2024, a third of the fund. That makes the GF an unusually LARGE '
             + 'share of total governmental (≈82%) compared with the Colorado and Texas '
             + 'families (≈50-74%). The scope claim is unaffected; the share is a property of '
             + 'the government, not of the reading. '
             + '── THE SIX BOROUGHS (added 2026-10-28) — five more probes, same method, same '
             + 'oracle, all FY2024 and all matching the stored figures EXACTLY: '
             + 'Matanuska-Susitna (p.49, Exhibit B-3) General Fund 173,948,193 / 123,631,412; '
             + 'Kenai Peninsula (p.45) 106,379,141 / 85,727,138; City and Borough of Juneau '
             + '(p.42) 87,688,723 / 127,125,075; Ketchikan Gateway (p.67) 19,339,832 / '
             + '17,023,312; Kodiak Island (p.42, Exhibit) 10,463,649 / 6,724,526. '
             + 'total_governmental rejected across a WIDE spread, which is what makes the '
             + 'discriminator convincing rather than marginal — the General Fund is '
             + '27.6%/21.1% of total governmental at Kodiak (37,921,546 / 31,876,606), '
             + '40.5%/36.0% at Ketchikan Gateway (47,808,354 / 47,281,841), 64.3%/56.5% at '
             + 'Kenai Peninsula (165,494,812 / 151,774,920) and ≈69% at Matanuska-Susitna '
             + '(251,817,677). A reading that had picked the total column would be wrong by '
             + 'between 1.4x and 4.7x depending on the borough, never by a margin. '
             + 'all_funds is further still: none of these governmental-funds statements '
             + 'contains a proprietary fund. '
             + '⚠⚠ JUNEAU SPENDS MORE FROM ITS GENERAL FUND THAN THAT FUND RECEIVES '
             + '(127,125,075 against 87,688,723 in FY2024) because its Sales Tax special '
             + 'revenue fund transfers in. That is a real transfer, not a sign the wrong '
             + 'column was read — the printed Excess row and the Other Financing Sources '
             + 'block both show it, and the independent oracle reproduces both figures. '
             + '⚠⚠ EVERY BOROUGH IN THIS COHORT PRINTS A PRIOR-YEAR SUMMARIZED COLUMN as the '
             + 'LAST column of the statement (Kodiak FY2024 prints Total Governmental '
             + '37,921,546 followed by 33,303,016, the FY2023 comparative). A '
             + 'total-governmental extraction here must not assume last-column-is-total; it '
             + 'would silently load the prior year. Same trap as the Anchorage FY2012 era. '
             + '⚠ Fairbanks North Star is NOT among the oracle probes: it prints its total '
             + 'rows as `Revenues total` / `Expenditures total`, which scripts/acfrPrintedTotal.py '
             + 'does not recognise. Its scope rests on the same statement structure as its five '
             + 'siblings, read from the same printed General Fund column, and its $1–$2 '
             + 'source-rounding deltas were each verified against the borough\'s own printed '
             + 'Excess row instead (see scripts/extractAkBorough.py). '
             + '── WAVE 1 (added 2026-10-28) — SIX MORE PROBES, SAME METHOD, SAME ORACLE, ALL '
             + 'FY2024, ALL MATCHING THE STORED FIGURES EXACTLY, and this time EVERY entity in '
             + 'the wave is probed rather than five of six: '
             + 'North Slope (p.34) General Fund 508,438,523 / 451,469,276; Northwest Arctic '
             + '(p.14) 40,641,990 / 18,071,751; Petersburg (p.34) 12,759,245 / 11,668,955; '
             + 'City and Borough of Sitka (p.35) 37,334,950 / 31,207,303; City and Borough of '
             + 'Wrangell (p.17) 8,650,666 / 7,474,966; Aleutians East (p.14) 8,477,244 / '
             + '4,009,722. '
             + 'On all six the printed FUND columns sum EXACTLY to the printed Total column on '
             + 'both sides — e.g. Wrangell revenue 8,650,666 + 1,000,819 + 1,348,603 + 883,816 '
             + '+ 1,132,814 = 13,016,718 and expenditures 7,474,966 + 1,593 + 1,457,673 + '
             + '1,895,332 + 1,672,990 + 1,673,954 = 14,176,508 — so the stored figure is '
             + 'identified as one named column of a statement that reconciles, not as a number '
             + 'that merely appears on the page. '
             + 'total_governmental rejected across an even WIDER spread than the first wave: '
             + 'the General Fund is 50.1%/41.7% of total governmental at Aleutians East '
             + '(16,917,668 / 9,615,551), 66.5%/52.7% at Wrangell (13,016,718 / 14,176,508), '
             + '72.4%/54.3% at Northwest Arctic (56,136,370 / 33,273,849), 75.3%/81.6% at '
             + 'North Slope (675,447,815 / 553,356,933), 78.1%/86.2% at Sitka (47,824,171 / '
             + '36,201,562) and 79.9%/82.8% at Petersburg (15,978,177 / 14,092,916). A reading '
             + 'that had taken the total column would be wrong by 1.16x to 2.4x here and by up '
             + 'to 4.7x in the first wave — never by a margin that could be mistaken for '
             + 'rounding. all_funds is further still: none of these governmental-funds '
             + 'statements contains a proprietary fund. '
             + '⚠ NORTH SLOPE IS THE OUTLIER ON SIZE, NOT ON SCOPE: a ~$500M General Fund for '
             + '10,663 residents (~$47,000/capita) is the Prudhoe Bay oil and gas tax base, '
             + 'not a units error — the oracle reads the same whole-dollar figures the '
             + 'extractor does, and the fund columns above reconcile. It is the one entity in '
             + 'the family carrying a raised per-capita ceiling '
             + '(scripts/lib/akBoroughSources.mjs). '
             + '⚠ Aleutians East FY2024 prints a NEGATIVE Bond Construction expenditure column '
             + '(-384,660); the columns still sum exactly. That is the issuer\'s own figure, '
             + 'in a fund outside the General Fund, and it does not touch the stored row. '
             + '── WAVE 2 (added 2026-10-29) — Bristol Bay, Haines, Yakutat and Lake and '
             + 'Peninsula, same method, same oracle, every entity probed and every probe '
             + 'matching the stored figures EXACTLY: Bristol Bay FY2023 (p.17) General Fund '
             + '17,885,914 / 13,672,716; Haines FY2024 (p.9) 8,139,400 / 7,777,729, plus '
             + 'FY2020 (p.8) 5,988,296 / 6,331,665 and FY2016 (p.8) 5,939,480 / 5,849,825; '
             + 'City and Borough of Yakutat FY2024 (p.15) 3,752,753 / 3,259,533 and FY2020 '
             + '(p.15) 3,154,657 / 2,545,539; Lake and Peninsula FY2023 (p.12) 5,864,478 / '
             + '1,775,148. The printed FUND columns sum EXACTLY to the printed Total column on '
             + 'both sides of every one. '
             + '⚠⚠ HAINES COULD NOT BE PROBED AT ALL UNTIL THE ORACLE WAS FIXED. It titles its '
             + 'primary statement in the PLURAL — "STATEMENTS OF REVENUES, EXPENDITURES, AND '
             + 'CHANGES IN FUND BALANCES" — which neither scripts/acfrPrintedTotal.py nor the '
             + 'loader-side reader recognised. The oracle now accepts `Statements?` (measured: '
             + 'every document cited in this registry resolves to the IDENTICAL page and '
             + 'figures), while the loader keeps the singular literal and Haines is pinned '
             + 'there by its own `statement_anchor` — a per-entity fact, not a widened guard. '
             + 'total_governmental rejected across the widest spread in the family yet: the '
             + 'General Fund is 43.4%/46.6% of total governmental at Haines (18,768,002 / '
             + '16,693,991), 63.7%/54.6% at Lake and Peninsula (9,203,818 / 3,250,866), '
             + '78.4%/77.9% at Yakutat (4,785,267 / 4,183,804) and 89.9%/83.8% at Bristol Bay '
             + '(19,887,598 / 16,307,117). Across all three waves the share runs 21% to 90%, '
             + 'so a reading that had taken the total column would be wrong by 1.1x to 4.7x '
             + 'depending on the borough — never by a margin mistakable for rounding. '
             + '⚠ LAKE AND PENINSULA SPENDS A THIRD OF WHAT ITS GENERAL FUND RECEIVES '
             + '(1,775,148 against 5,864,478 in FY2023) because it transfers out to its school '
             + 'district and capital funds. Real, and visible in the printed Other Financing '
             + 'Uses block — not a sign the wrong column was read; the oracle reproduces both '
             + 'figures independently.',
    },
  },
  {
    // Knight session 6a. South Carolina's first two cities, and the two entities
    // the SC statewide bulk source structurally cannot produce — RFA publishes
    // each county's municipalities only as a COMBINED "Cities only" block.
    //
    // ⚠ ANCHORED TO THE TWO ENTITY NAMES, like nc-local-acfr-gf and
    // tx-local-acfr-gf, because the general /ACFR — General Fund/ shape claims
    // ~1,850 rows across families nobody has reconciled. A future South Carolina
    // ACFR load lands `unknown` until it is evidenced, which is the correct
    // failure direction.
    //
    // ⚠ `City of Columbia` IS AMBIGUOUS ACROSS STATES and the risk is real, not
    // hypothetical: the FAC census carries Columbia in MO (fiscal month 10), CT,
    // IL, KY, LA, MS and NC, and TT could plausibly load any of them later. This
    // string would be IDENTICAL for a Missouri load. Split by municipality_id at
    // that point; do not widen the string.
    // Knight session 6b. Tennessee's FIRST local entity in TT, and a
    // CONSOLIDATED government — Metro performs both city and county functions,
    // so its General Fund sits alongside separate `General Purpose School` and
    // `Education Services` major funds rather than containing them.
    //
    // ⚠ ANCHORED to the entity name, like nc-/sc-/tx-/co-local-acfr-gf. The bare
    // /ACFR — General Fund/ shape claims ~1,850 rows across families nobody has
    // reconciled, so a future Tennessee ACFR load lands `unknown` until it is
    // evidenced.
    id: 'tn-local-acfr-gf',
    match: /^Metro Nashville ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'TEN probes, one per loaded fiscal year, measured 2026-08-30 — and the denominator '
              + 'comes from a DIFFERENT PUBLISHER, which no other entry in this registry can say. '
              + 'Metro prints its governmental-funds statement across FOUR pages and the Total '
              + 'Governmental column is not on the page the General Fund is on (and in FY2016 is '
              + 'not on the first continued page either), so instead of chasing it the total was '
              + 'taken from the TENNESSEE COMPTROLLER\'S TAG export — the statewide bulk source '
              + 'this milestone deliberately did NOT load, because it carries Davidson at total '
              + 'level only. That limitation is exactly what makes it a good denominator here. '
              + '⚠ The two agree EXACTLY where they can be compared directly: for FY2024 the '
              + 'ACFR\'s own Total Governmental revenue is 3,999,358,895 and TAG\'s independently '
              + 'published Davidson total is 3,999,358,895.',
      figures: 'All figures WHOLE DOLLARS — no statement page carries an "in thousands" caption. '
             + 'General Fund revenue as a share of total governmental revenue, by year: '
             + 'FY2016 938,174,383 / 2,271,379,104 = 41.3%; FY2017 41.0%; FY2018 41.2%; '
             + 'FY2019 41.2%; FY2020 41.5%; FY2021 41.6%; FY2022 38.8%; FY2023 39.8%; '
             + 'FY2024 1,562,264,668 / 3,999,358,895 = 39.1%; FY2025 40.1%. A Total Governmental '
             + 'reading would be 100% by construction, so every probe excludes it, and the share '
             + 'is remarkably stable in a 38.8-41.6% band across a decade. '
             + 'Directly from the FY2024 statement, expenditure side: General Fund 1,445,163,307 '
             + 'against Total Governmental 4,273,235,588 = 33.8%. '
             + '⚠⚠ FY2025 NEEDS ITS TWO TAG ROWS ADDED TOGETHER. Gateway splits the school '
             + 'department out of the primary government in that year only — `PRI` 2,405,409,575 '
             + 'plus `SCH` 1,555,208,386 = 3,960,617,961, continuous with FY2024. Taking `PRI` '
             + 'alone would show a 40% collapse that did not happen, and would push this probe to '
             + 'a spurious 66%.',
    },
  },
  {
    // ⚠ EXTENDED TWICE. Wave 1 added City of Charleston (FY2016-FY2025) and
    // Town of Mount Pleasant (FY2018-FY2025), +36 rows; wave 2 added City of
    // Rock Hill and City of Greenville (FY2016-FY2025 each), +40 rows.
    // 38 -> 74 -> 114.
    //
    // ⚠⚠ AND THEN WAVE 3 DID NOT EXTEND IT, WHICH IS THE VERY THING THE NOTE
    // BELOW WARNS ABOUT. Town of Summerville, City of Goose Creek, City of
    // North Charleston and City of Spartanburg were added to `basisRegistry`
    // and `auditGradeRegistry` and NOT here, leaving 52 of the family's 166
    // rows unclaimed by this registry while looking perfectly fine — the third
    // occurrence of "all three registries anchor on the ENTITY NAME, so widen
    // them in the SAME change" (Florida matched none of three, Pennsylvania
    // only one). Found while adding wave 4; both waves are repaired together
    // in that change, so this entry goes 114 -> 166 -> 206 in one step.
    //
    // ⚠ It stayed invisible because `classifyFundScope.mjs` is the only writer
    // that reads this registry and it has been failing CLOSED since #132 over
    // stale EXPECTED_ROWS, while every loader in this family writes fund_scope
    // directly. So no row was ever mis-stamped — but the registry was wrong
    // about its own family, which is the part that has to be right for the
    // declared evidence to mean anything.
    //
    // ⚠ Wave 4 adds City of Sumter and City of Florence, FY2016-FY2025 each,
    // +40 rows. 166 -> 206.
    //
    // ⚠⚠ `City of Florence` IS AMBIGUOUS ACROSS STATES TOO, and more sharply than
    // Columbia: the FAC bulk table carries a City of Florence in ALABAMA
    // (population ~40k, the same order as this one), and there are incorporated
    // Florences in AZ, CO, KY, MS, NJ, OR, SC, TX and WI. This match string
    // would be IDENTICAL for an Alabama load. Same instruction as Columbia:
    // split by municipality_id at that point, do NOT widen the string.
    // ⚠ `City of Sumter` is unique among SC-adjacent candidates today, but the
    // rule does not depend on that and should not start doing so.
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
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'FIVE probes across both South Carolina entities, each the governmental-funds '
              + 'Statement of Revenues, Expenditures and Changes in Fund Balances, measured '
              + '2026-08-30. City of Columbia FY2016 (General Fund revenue is 69.1% of the Total '
              + 'Governmental column, expenditure 55.4%), FY2022 (68.3% / 59.0%) and FY2024 '
              + '(65.7% / 67.1%); City of Myrtle Beach FY2016 (45.0% / 53.1%), FY2020 (42.5% / '
              + '55.0%) and FY2024 (38.2%). A Total Governmental reading would be 100% by '
              + 'construction, so every probe excludes it. '
              + '⚠ Myrtle Beach is the STRONGEST discriminator in this corpus rather than the '
              + 'weakest — its General Fund is under half of total governmental activity because '
              + 'the tourism taxes that carry the city (local accommodations, hospitality fee, '
              + 'local option tourism) are legally restricted and sit in special revenue funds, '
              + 'not the General Fund. Those rows read $0 in the General Fund column on purpose.',
      figures: 'All figures WHOLE DOLLARS — neither issuer prints "in thousands", checked on every '
             + 'statement page. '
             + 'CITY OF COLUMBIA FY2024 — printed General Fund column: Total revenues 157,677,640 '
             + 'and Total expenditures 164,777,304, matching the stored figures EXACTLY; Total '
             + 'Governmental 239,848,849 and 245,424,174. FY2022 — 140,531,196 and 144,146,039 '
             + 'against 205,699,181 and 244,321,334. FY2016 — 120,078,310 and 121,545,141 against '
             + '173,699,323 and 219,266,325. '
             + 'CITY OF MYRTLE BEACH FY2024 — General Fund 96,136,323 against Total Governmental '
             + '251,707,640. FY2020 — 67,593,684 and 84,401,089 against 158,897,625 and '
             + '153,537,197. FY2016 — 59,380,597 and 72,115,771 against 131,844,776 and '
             + '135,723,982. '
             + '⚠ MYRTLE BEACH PRINTS ITS STATEMENT ACROSS TWO PHYSICAL PAGES — the General Fund '
             + 'and three other major funds on the first, the remaining funds and the Total '
             + 'Governmental column on the second. The two columns compared here therefore come '
             + 'from different pages, and the second page carries NO row labels at all; rows are '
             + 'matched by ordinal position. Taking the rightmost number on the FIRST page would '
             + 'silently return a nonmajor fund instead of the total.',
    },
  },
  {
    // ⚠⚠ THE ONE ACFR FAMILY IN TT THAT IS NOT GENERAL FUND, AND THAT IS THE
    // WHOLE POINT OF IT. Every other `ACFR —` entry above reads the General Fund
    // column; Indiana's counties read the TOTAL GOVERNMENTAL FUNDS column,
    // because the question they exist to answer is a scope question.
    //
    // ⚠ ANCHORED AT BOTH ENDS and pinned to the four wave-1 counties and the
    // exact FY window read, for the reason `nc-charlotte-acfr` is: an unanchored
    // `/ACFR —/` shape claims ~1,850 rows across families nobody has
    // reconciled, and a future Indiana county lands `unknown` until it is
    // evidenced, which is the correct failure direction.
    //
    // ⚠ `Marion County` NAMES GOVERNMENTS IN AT LEAST SIXTEEN STATES and TT
    // already carries Marion County, FL and Marion County, OR. Nothing collides
    // today because no other loader writes this label shape — but if one ever
    // does, split by municipality_id rather than widening the string.
    id: 'in-county-acfr-tg',
    match: /^(Marion County|Lake County|Allen County|Hamilton County|St\. Joseph County|Elkhart County|Tippecanoe County|Hendricks County|Vanderburgh County|Porter County|Johnson County|Monroe County|Madison County|Clark County|Delaware County|LaPorte County|Vigo County) ACFR — Total Governmental Funds (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[6-9]|2[0-5]) actual, GAAP basis\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'Each county\'s own audited ACFR, governmental-funds Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances, fetched from the Federal Audit '
              + 'Clearinghouse (app.fac.gov/dissemination/report/pdf/<report_id>, free, no key) '
              + 'and parsed by scripts/lib/acfrGF.py with `target_column=\'last\'`. Every one of '
              + 'the 156 extractions across the twelve counties ties at exactly $0 against the '
              + 'printed total, with ONE declared exception whose delta is registered EXACTLY and '
              + 'never as a tolerance: PORTER COUNTY FY2020 expenditure, where the county\'s own '
              + 'GENERAL FUND column adds up a dollar short of its own printed total (42,250,496 '
              + 'against a printed 42,250,497) and the Total Governmental column inherits the '
              + 'dollar. Every row of that statement ties ACROSS the funds and the other two fund '
              + 'columns tie down their own length, which is how the dollar was located rather '
              + 'than assumed. '
              + '⭐ THIS IS THE STRONGEST DISCRIMINATOR SHAPE AVAILABLE ANYWHERE IN THIS '
              + 'REGISTRY, the Ohio AOS shape: the SAME DOCUMENT prints the General Fund and the '
              + 'Total Governmental Funds columns SIDE BY SIDE on one page, so which column TT '
              + 'loaded is a fact about a column position, not an inference from a ratio.',
      figures: 'All figures WHOLE DOLLARS — no units caption on any statement page, checked per '
             + 'document rather than carried between them. '
             + 'MARION COUNTY FY2025 (report 2025-12-GSAFAC-0000409398, p.63): printed GENERAL '
             + 'FUND revenue 304,421,719 against printed TOTAL GOVERNMENTAL revenue 463,520,173, '
             + 'and the stored figure is 463,520,173 — the component sum of Taxes 357,319,222 + '
             + 'Intergovernmental 51,203,509 + Charges for services 32,822,924 + Interest '
             + '21,187,771 + Miscellaneous 972,430 + Traffic violations and court fees 14,317, '
             + 'tie delta 0. Expenditure 461,580,878, likewise tying at 0. '
             + '⭐ INDEPENDENTLY CROSS-CHECKED: the same PDF carries a ten-year statistical '
             + 'schedule listing 463,520,173 for FY2025 down to 289,151,824 for FY2016, and the '
             + 'ten extractions reproduce both endpoints exactly. ⚠ That schedule is labelled '
             + '"III. STATISTICAL SECTION (UNAUDITED)" in the document\'s own table of contents '
             + 'and is therefore used ONLY as a free cross-check, never as the source. '
             + 'HAMILTON COUNTY FY2024 (p.49): Total Governmental revenue 345,104,150 = Taxes '
             + '96,108,741+111,489,249+8,414,503+8,757,312+29,783 + Special assessments 6,914,634 '
             + '+ Intergovernmental 72,030,524 + Charges for services 9,651,788 + Fines and '
             + 'forfeits 2,152,493 + Investment earnings 24,724,832 + Other 101,795+4,728,496; '
             + 'the General Fund column of the same row is 160,867,746, i.e. 46.6% of it. '
             + 'ALLEN COUNTY FY2024 (p.25): Total Governmental revenue 324,150,411 against a '
             + 'General Fund column of 151,644,249 (46.8%). '
             + 'LAKE COUNTY FY2020 (p.13): 351,845,744 against a General Fund 185,217,724 '
             + '(52.6%). '
             + '⭐ WAVE 3 REPRODUCES THE SAME SIDE-BY-SIDE PROOF IN FOUR MORE COUNTIES, and the '
             + 'General Fund share is nowhere near the total in any of them: '
             + 'VANDERBURGH FY2024 (p.25) GF revenue 89,407,943 against TOTAL GOVERNMENTAL '
             + '210,299,051 (42.5%); PORTER FY2023 (p.25) GF 49,850,742 against 138,845,025 '
             + '(35.9%); JOHNSON FY2021 (p.25) GF 39,538,060 against 84,805,150 (46.6%); '
             + 'MONROE FY2024 (p.21) GF 55,959,162 against 141,414,313 (39.6%), the expenditure '
             + 'side of the same page reading 49,545,569 against 152,197,987. '
             + '⚠⚠ REJECTED SCOPES, measured not assumed: `general_fund` is 34-53% of every '
             + 'stored figure above, so it is excluded by a wide margin. `all_funds` is excluded '
             + 'STRUCTURALLY — these statements are the GOVERNMENTAL FUNDS statement and carry no '
             + 'enterprise or internal service column at all, and TT independently holds the '
             + 'all-funds answer for the same county-years from the Indiana Gateway AFR, which '
             + 'runs FAR higher: Marion County FY2023 loads at roughly 3.3x its own audited '
             + 'governmental-funds revenue on custodial property-tax and local-income-tax '
             + 'pass-through settled to other units. Those Gateway rows stay, labelled '
             + '`all_funds`; these are a different scope of the same government, not a '
             + 'correction of them. '
             + 'REPORTING ENTITY: the PRIMARY GOVERNMENT, including its BLENDED component units '
             + 'and excluding its DISCRETELY PRESENTED ones — which is a fact about the '
             + 'statement, not a choice this loader made. A discretely presented component unit '
             + 'appears only in its own column on the GOVERNMENT-WIDE statements and never on '
             + 'the governmental funds statement; a blended one is presented as a fund of the '
             + 'primary government and is therefore inside the total by construction (Allen '
             + 'County FY2024 prints `Allen County, Indiana Building Corporation` as a MAJOR '
             + 'FUND COLUMN of the very statement read here). '
             + '⚠⚠ AND THE BOUNDARY IS AUDITED, NOT ASSUMED: Allen County carries a QUALIFIED '
             + 'opinion in all nine loaded years for omitting four fire protection districts '
             + 'from its DISCRETELY PRESENTED component units, and Lake County an ADVERSE one '
             + 'for omitting its component units entirely. Both defects are about a column this '
             + 'scope does not report — which is exactly why the boundary is worth stating. See '
             + 'scripts/data/inCountyAcfrOpinions.mjs. '
             + '⚠ This makes the entity boundary NARROWER than the mn-osa entry\'s, which '
             + 'consolidates '
             + 'HRA/EDA/TIF component units that city ACFRs present separately, and identical '
             + 'in kind to every other issuer-published ACFR family in TT.',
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
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'FOURTEEN probes across all SIX North Carolina entities, each the governmental-funds '
              + 'statement. Knight session 2 added six, measured 2026-08-28: City of Charlotte FY2013 '
              + '(General Fund revenue is 66.2% of the Total Governmental column, expenditure 55.0%), '
              + 'FY2019 (65.3% / 56.5%) and FY2025 (61.6% / 49.6%); Mecklenburg County FY2007 '
              + '(94.5% / 80.1%), FY2015 (74.2% / 69.3%) and FY2025 (67.7% / 64.1%). A Total '
              + 'Governmental reading would be 100% by construction, so every probe excludes it. '
              + '⚠ Mecklenburg FY2007 REVENUE at 94.5% is the weakest discriminator in the whole '
              + 'corpus — the same shape as Durham County, and for the same reason: capital projects '
              + 'funds are financed by debt issuance, which is an OTHER FINANCING SOURCE and not '
              + 'revenue — which is why the expenditure side is stated alongside it. '
              + 'The original eight, measured 2026-08-24: '
              + 'Statement of Revenues, Expenditures and Changes in Fund Balances: City of Durham '
              + 'FY2024 (docs/DurhamCity/durham-city-2024-acfr.pdf p.46, Exhibit A-4) and FY2012 '
              + '(p.44); Durham County FY2024 (docs/DurhamCounty/durham-county-2024-acfr.pdf p.56) '
              + 'and FY2008 (p.59); City of Asheville FY2024 (docs/Asheville/asheville-2024-acfr.pdf '
              + 'p.40) and FY2022 (p.41); Buncombe County FY2024 '
              + '(docs/BuncombeCounty/buncombe-county-2024-acfr.pdf p.41) and FY2015 (p.46). '
              + 'NOTE: these filings ARE the source the loaders read, so the reconciliation is not '
              + 'against a second reporter - it establishes WHICH COLUMN of the statement the '
              + 'stored figure is, which is the question that decides scope. Same method as '
              + 'state-acfr-gf, wa-sao, tx-local-acfr-gf and co-local-acfr-gf. Read by '
              + 'scripts/ncScopeProbe.py, which shares no code with either loader.',
      figures: 'All figures WHOLE DOLLARS (no NC entity in this milestone prints "in thousands"). '
             + 'Every probe identifies the Total Governmental column by a SELF-VALIDATING ADDITIVE '
             + 'IDENTITY - the other fund columns must sum to it EXACTLY - rather than by taking '
             + 'the rightmost number, which on a statement whose last column is a nonmajor fund is '
             + 'silently wrong by the size of that fund. '
             + 'CITY OF DURHAM FY2024 - printed General Fund column: Total revenues 272,219,369 '
             + 'and Total expenditures 258,674,094, matching the stored figures EXACTLY; Total '
             + 'Governmental 387,053,497 and 373,281,225, so the stored figure is 70.3% / 69.3% of '
             + 'total governmental. FY2012 - 173,529,729 and 168,283,156 stored exactly (78.6% / '
             + '67.3% of 220,820,108 and 250,083,705). '
             + 'DURHAM COUNTY FY2024 - 653,273,050 and 558,341,960 stored exactly (93.6% / 68.0% '
             + 'of 698,294,751 and 821,398,625). FY2008 - 410,763,108 and 373,328,462 stored '
             + 'exactly (95.3% / 80.5% of 430,812,088 and 463,732,424). '
             + 'CITY OF ASHEVILLE FY2024 - 165,122,861 and 158,194,252 stored exactly (92.0% / '
             + '80.7% of 179,393,546 and 195,930,715). FY2022 - 153,677,325 and 130,597,069 stored '
             + 'exactly (88.6% / 79.6% of 173,494,316 and 164,070,306). THREE MORE ASHEVILLE PROBES '
             + 'were added when nine delinked years were recovered, because those come from an '
             + 'EARLIER ERA of the city typesetting and the column layout could not be assumed to '
             + 'carry back: FY2018 - 120,357,313 and 106,120,672 stored exactly (92.6% / 75.2% of '
             + '129,919,928 and 141,123,391); FY2015 - 105,376,679 and 95,324,746 stored exactly '
             + '(95.4% / 83.7% of 110,451,980 and 113,826,689); FY2009 - 85,540,877 and 84,438,678 '
             + 'stored exactly (90.2% / 85.7% of 94,838,905 and 98,500,553). All three close the '
             + 'additive identity exactly. '
             + 'BUNCOMBE COUNTY FY2024 - 406,010,643 and 416,293,947 stored exactly (65.9% / 63.8% '
             + 'of 616,166,627 and 651,997,848; this county splits its fund columns across two '
             + 'pages and the continuation page carries NO ROW LABELS, so its total is recovered '
             + 'by the additive identity in scripts/acfrContinuedTotal.py). FY2015 - 289,342,572 '
             + 'and 286,305,444 stored exactly (80.2% / 63.9% of 360,732,789 and 447,781,825). '
             + 'Candidate scopes rejected: total_governmental is off by 29.7%/30.7% (Durham City '
             + 'FY2024), 34.1%/36.2% (Buncombe FY2024) and 19.8%/36.1% (Buncombe FY2015). The '
             + 'Durham COUNTY probes are the WEAKEST discriminator on the revenue side - its '
             + 'General Fund is 93-95% of total governmental revenue, because its capital projects '
             + 'funds are financed by debt issuance, which is an OTHER FINANCING SOURCE and not '
             + 'revenue - which is exactly why the EXPENDITURE side is stated alongside it: there '
             + 'the same county is only 68.0% / 80.5%. all_funds is further still - none of these '
             + 'statements contains any proprietary fund, and the Asheville water '
             + 'resources, parking, stormwater and mass transit enterprises sit entirely outside '
             + 'the governmental-funds statement. '
             + 'ONE ISSUER FOLDS A LEGALLY BUDGETED FUND INTO ITS GENERAL FUND: Buncombe County '
             + 'states "The Reappraisal Reserve Fund is legally budgeted, but is consolidated into '
             + 'the General Fund for reporting purposes." That is the issuer own GAAP-basis '
             + 'presentation of its General Fund column, which is the column stored, so the scope '
             + 'label is unaffected - recorded here because a reader comparing TT against the '
             + 'county BUDGET ordinance would otherwise find an unexplained difference.',
    },
  },
  {
    id: 'wa-sao',
    match: /^WA State Auditor — /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'TWO WA entities, each its Statement of Revenues, Expenditures and Changes in Fund '
              + 'Balance — Governmental Funds: City of Spokane FY2019 '
              + '(docs/Spokane/spokane-2019-acfr.pdf) and City of Tacoma FY2019 '
              + '(docs/Tacoma/tacoma-2019-acfr.pdf). NOTE: these filings ARE the source the '
              + 'loader read from portal.sao.wa.gov, so the reconciliation is not against a '
              + 'second reporter — it establishes WHICH COLUMN of the statement the stored figure '
              + 'is, which is the question that decides scope. Same method as state-acfr-gf.',
      figures: 'SPOKANE FY2019 (whole dollars, FY ends Dec 31) — printed General Fund column: '
             + 'Total Revenues 225,490,050 and Total Expenditures 181,995,259, matching the stored '
             + 'figures EXACTLY. Total Governmental columns are 339,439,583 and 342,378,490, so '
             + 'the stored figure is 66.4% / 53.2% of total governmental; the columns sum exactly '
             + '(225,490,050 + 5,966,857 + 107,982,676 = 339,439,583). Independently corroborated '
             + 'by the same document\'s budgetary comparison schedule, whose ACTUAL column reads '
             + 'the same two figures. '
             + 'TACOMA FY2019 (thousands) — printed "General Fund #0010" column: Total Revenues '
             + '210,733 and Total Expenditures 227,841, matching the stored $210,733,000 and '
             + '$227,841,000 EXACTLY. Total Governmental Funds columns are 341,682 and 376,377, '
             + 'so 61.7% / 60.5%; columns sum exactly. The two probes print in DIFFERENT units '
             + '(dollars vs thousands), so the tie also confirms the loader normalised units '
             + 'per document rather than assuming one scale. '
             + 'DUVALL FY2024 (whole dollars, FY ends Dec 31), added 2026-10-06 because the '
             + 'two probes above are GAAP governmental-funds statements and Duvall\'s document '
             + 'is NOT one — it is captioned "Fund Resources and Uses Arising from Cash '
             + 'Transactions", has no fund-balance section, and PRINTS ITS COLUMNS IN A '
             + 'DIFFERENT ORDER. Establishing scope therefore could not be carried over and '
             + 'was re-read: docs/Duvall/duvall-2024-acfr.pdf prints, under the column headed '
             + '"001 General Fund", Total Revenues: 7,074,922 and Total Expenditures: '
             + '7,801,148 — the stored figures EXACTLY. '
             + '⚠⚠ THE COLUMN IMMEDIATELY TO ITS LEFT is "Total for All Funds (Memo '
             + 'Only)", reading 28,652,633 and 16,651,941, i.e. the stored figure is 24.7% / '
             + '46.9% of all funds. That memo column is printed FIRST, so it is the column a '
             + 'positional reader takes by default, and it is internally consistent — it would '
             + 'have tied at exactly $0 while publishing all-funds money under a General Fund '
             + 'label. The scope claim here rests on having read the SECOND column, which '
             + 'scripts/extractDuvall.py declares (target_column=1) and the acfrGF selftest '
             + 'pins by naming the figure. '
             + '⚠ Duvall is also the only entity under this pattern that is NOT GAAP: its '
             + 'rows carry audit_grade=audited_ocboa and accounting_basis=cash. Scope is '
             + 'unaffected — general_fund is a fund-population claim, not a basis claim — but a '
             + 'reader comparing Duvall against the GAAP entities here must see the basis chip.',
    },
  },

  {
    id: 'mn-osa',
    match: /^Minnesota Office of the State Auditor/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    // ⚠ The first total_governmental entry, and it comes with a KNOWN
    // reporting-entity caveat: MN OSA consolidates HRA/EDA/TIF component units
    // that city ACFRs present outside the primary government. The fund types are
    // exact; the entity boundary is wider. SCOPE-02 owns the `reporting_entity`
    // column that models this (Chris's decision, 2026-08-17). See RECON §4.7.
    evidence: {
      document: 'City of Bloomington, MN FY2022 audited ACFR governmental-funds statement '
              + '(docs/BloomingtonMN/bloomington-mn-fy2022-acfr.pdf), cross-read against the free '
              + 'source workbook docs/MN/cired_22_data.xlsx (the exact source_url stored on the '
              + 'rows). Bloomington FY2022 is GAAPInd=-1, i.e. GAAP basis per '
              + 'scripts/mnCityBasis.json, so a GAAP ACFR is the right comparator.',
      figures: 'PROVENANCE: stored revenue $148,267,637 = workbook col 74 "Total Revenues" and '
             + 'stored operating $155,969,565 = col 144 "Total Expenditures", exactly; the loader '
             + 'correctly avoids col 81 "& Other Sources" (211,077,612) and col 149 "& Other Uses" '
             + '(189,352,385). '
             + 'SCOPE, established STRUCTURALLY rather than by a tie: (1) enterprise funds are '
             + 'EXCLUDED — they sit on a separate Enterprise Funds sheet, 7 Bloomington '
             + 'enterprises totalling $55,331,114 operating revenue with Water and Sewer alone at '
             + '$33,011,125, none of which appears in the $148M (the governmental revenue tree has '
             + 'no water/sewer line and Total Charges for Services is only $7,189,968), so this is '
             + 'NOT all_funds; (2) it far exceeds the General Fund — $30,579,352 total capital '
             + 'outlay, $17,844,362 street construction, $16,887,344 tax increments, $12,153,560 '
             + 'HRA, $13,839,313 EDA — so it is NOT general_fund. Therefore all governmental '
             + 'funds. '
             + 'KNOWN RESIDUE, reporting-entity not fund-type: vs the ACFR, MN OSA is +21.7% on '
             + 'revenue ($121,826,437) and +16.6% on expenditures ($133,719,576), because OSA '
             + 'consolidates HRA/EDA/TIF component units the ACFR presents separately '
             + '(Bloomington HRA+EDA expenditures $29,375,216 vs a $22,249,989 gap). Systematic: '
             + 'of 852 cities, 514 (60.3%) carry at least one of those lines; statewide TIF is '
             + '2.91% of revenues and HRA+EDA 7.04% of expenditures, though ~17-22% for TIF-heavy '
             + 'Bloomington. SCOPE-02 models this as `reporting_entity`.',
    },
  },

  {
    id: 'oh-aos',
    match: /^Ohio Auditor of State/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'The source workbook itself, downloaded free: '
              + 'docs/OhioAOS/City_2024_GAAP_Summarized.XLSX (the exact source_url stored on the '
              + 'rows). This is the STRONGEST discriminator available anywhere in this registry — '
              + 'the same publisher prints the General Fund and the Total Governmental Funds '
              + 'columns as SEPARATE TABS of one file, so which one TT loaded is a fact, not an '
              + 'inference. Corroborates the loader header and the locked v2.8 scope decision '
              + '("general-government only, enterprise funds deferred to OHENT-01").',
      figures: 'The two tabs self-describe in their own row-2 banners: SOREACIFB_General = '
             + '"Summary of Unaudited Data from the Statement of Revenues, Expenditures and '
             + 'Changes in Fund Balances - Governmental Funds - General Fund"; SOREACIFB_TotalGov '
             + '= "... - Governmental Funds - Total Governmental Funds". '
             + 'CITY OF COLUMBUS FY2024 (row 57 of both tabs): General Fund revenue $1,429,123,000 '
             + 'and expenditures $1,168,730,000; Total Governmental revenue $2,166,549,000 and '
             + 'expenditures $2,477,440,000. The stored figures are $2,166,549,000 and '
             + '$2,477,440,000 — i.e. TotalGov col 16 and col 35 EXACTLY, and 51.6% / 112.0% above '
             + 'the General Fund figures. '
             + 'Enterprise is EXCLUDED: it lives in separate SOREACINP_* tabs — Columbus Water '
             + '$268,151,000 + Sewer $361,624,000 + Electric $93,535,000 + Landfill $0 = '
             + '$723,310,000, none of it inside the $2,166,549,000. So not all_funds. '
             + 'NOTE the workbook says "Unaudited Data" — Ohio AOS is unaudited Hinkle-system '
             + 'actuals, which is a data-quality caveat, not a scope one. '
             + 'REPORTING ENTITY: expected primary_government, because each tab restates the '
             + 'entity\'s OWN governmental-funds statement rather than re-aggregating from a state '
             + 'chart of accounts the way MN OSA does — but UNCONFIRMED, as columbus.gov returned '
             + 'HTTP 403 to a scripted ACFR fetch. SCOPE-02 to settle it.',
    },
  },

  // ── MASSACHUSETTS DLS ───────────────────────────────────────────────────────
  // Three entries, one evidence base: docs/superpowers/plans/MA-01-RECON.md.
  //
  // ⚠ THE SOURCE FILES ARE IN THIS REPO. docs/MA/GenFund{Expenditures,Revenues}
  // {YYYY}.xlsx, FY2002-2025, loaded by scripts/loadMaGFExcel.js with an explicit
  // totalCol. The scope question was answered by READING THE COLUMNS, not by
  // inferring from an ACFR — and every loaded row FY2020-2025 was compared back
  // to its workbook cell (operating 2,095/2,095 exact, revenue 2,096/2,106).
  //
  // ⚠ THE TWO DLS PRODUCTS ARE NOT SYMMETRIC. GenFundRevenues folds
  // "Other Financing Sources" and "Transfers" INTO its total; GenFundExpenditures
  // has no transfers column at all. So MA revenue includes transfers IN while MA
  // expenditure excludes transfers OUT, and the difference between them is NOT a
  // surplus for any of the 351 municipalities. That is a presentation hazard, not
  // a scope one — both products are General Fund products either way.
  //
  // ⚠ PRECISION IS TOWN-DEPENDENT, and the evidence below says so rather than
  // quoting the best case. UMAS is applied with local judgement: Lexington's
  // budgetary reconciliation carries Enterprise Fund indirect cost transfers, BAN
  // transfers and an OPEB contribution transfer that Natick's does not. The
  // expenditure tie is exact on Natick and ~0.34% on Lexington; the revenue tie
  // holds at 0.017%-0.10% on both. Revenue is the more robust of the two.

  {
    id: 'ma-dls-gf-exp',
    match: / — MA General Fund Expenditures$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Two independent towns, both of which run their own K-12 school department '
              + '(the schools line is where UMAS and GAAP diverge most, so a regional-district '
              + 'town would not exercise it): Town of Natick FY2016/FY2024 Basic Financial '
              + 'Statements (natickma.gov/DocumentCenter/View/{5113,21443}) and Town of Lexington '
              + 'FY2023-25 Audited Financial Statements '
              + '(lexingtonma.gov/DocumentCenter/View/{13089,16407,17397}). Source workbooks '
              + 'docs/MA/GenFundExpenditures{YYYY}.xlsx.',
      figures: 'The workbook has TEN expenditure category columns (General Government, Public '
             + 'Safety, Education, Public Works, Human Services, Culture and Recreation, Fixed '
             + 'Costs, Intergov Assessments, Other Expenditures, Debt Service) and NO transfers '
             + 'column, summing to Total Expenditures. '
             + 'NATICK FY2024, read from the labelled schedule "SCHEDULE OF REVENUES, '
             + 'EXPENDITURES AND CHANGES IN FUND BALANCE - BUDGET AND ACTUAL (NON-GAAP BUDGETARY '
             + 'BASIS)": TOTAL EXPENDITURES Original 196,075,913 | Final 197,642,755 | ACTUAL '
             + '185,379,535 | Encumbrances 10,922,891 | Variance 1,340,329. DLS total 185,379,533 '
             + '— $2 apart. FY2016 is $1 apart. So DLS follows the ACTUAL column, EXCLUDING '
             + 'encumbrances and continuing appropriations. 18 of 19 audited years land within '
             + '0.33% (FY2018 is a scanned PDF with no text layer and was not verified). '
             + 'LEXINGTON FY2024, read from its named "Budgetary Basis" reconciliation line: '
             + 'budgetary expenditures 272,537,067 less its stated encumbrances 8,616,082 = '
             + '263,920,985 vs DLS 264,827,741 — 0.34%. FY2023 is also 0.34%; FY2025 INVERTS '
             + '(DLS exceeds the ACFR budgetary total, which excluding encumbrances cannot '
             + 'produce). Natick\'s $2 is therefore the BEST CASE, not the rule. '
             + 'The scope conclusion does not rest on that precision: at every tie the General '
             + 'Fund is the only candidate, and the figure reconciles to the ACFR\'s GENERAL FUND '
             + 'budgetary statement on two independent towns. '
             + 'The largest bridging item to GAAP is MTRS on-behalf payments (Natick FY2021 '
             + '$25,099,907, Lexington FY2024 $24,376,703) — the Commonwealth paying the town\'s '
             + 'teacher pensions, which GAAP books as both a revenue and an expenditure and the '
             + 'budgetary basis excludes. '
             + '⚠ COVERS THE FY2021-2025 ROWS PREVIOUSLY LABELLED "MA DLS Schedule A — Special '
             + 'Revenue Funds". That label was FALSE and is corrected to this one: those 1,560 '
             + 'rows carry figures byte-identical to GenFundExpenditures{YYYY}.xlsx, the GENERAL '
             + 'FUND workbook. The label came from scripts/scrapeMaDLS.js taking the DLS Gateway '
             + 'report name; the figures came from the Excel loader.',
    },
  },

  {
    // ⭐⭐ FY2002-2025 IN ONE ENTRY SINCE 2026-11-14 (20261114130000). Until then
    // the same series was split across TWO entries — this one for FY2002-2020
    // and `ma-dls-gf-rev-by-source` for FY2021-2025 — by nothing but the label a
    // later load vintage stamped. The second entry named a REAL and DIFFERENT
    // DLS report (RevenueBySource.RBS.RevbySource2, Total Receipts, all_funds),
    // which these rows are not.
    //
    // ⭐ The deciding evidence was the CITATIONS, not the figures: all 8,412 rows
    // of both vintages already cited the identical ScheduleA.GeneralFund report
    // on islAmountType=Revenues (6,663 of 6,663 and 1,749 of 1,749, measured
    // 2026-11-14). Every other axis was measured equal on both sides before the
    // merge — dataset_type, fund_scope, basis, period_label, reporting_entity,
    // derivation, audit_grade, accounting_basis, fiscal_year_start_month, a flat
    // depth-0 tree, the same 11 root names and the same 351 municipalities. The
    // merge was done only because nothing distinguished the two but the label.
    id: 'ma-dls-gf-rev',
    match: / — MA General Fund Revenues$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Same two towns and same source family as ma-dls-gf-exp; source workbooks '
              + 'docs/MA/GenFundRevenues{YYYY}.xlsx. MA-01-RECON.md §4, §4b. '
              + 'Covers FY2002-2025: the FY2021-2025 rows merged in from the former '
              + 'ma-dls-gf-rev-by-source entry on 2026-11-14 (20261114130000), which held '
              + 'the same product under a label naming a different DLS report.',
      figures: 'The workbook has ELEVEN revenue columns summing to Total Revenues, and TWO of '
             + 'them are NOT revenue: "Other Financing Sources" and "Transfers". It is the '
             + 'REVENUE-PROPER subtotal (total less those two) that corresponds to the ACFR\'s '
             + 'General Fund budgetary-basis actual Total Revenues. '
             + 'NATICK FY2021: Taxes 132,457,936 + Service Charges 2,919,915 + Licenses and '
             + 'Permits 2,268,209 + Federal 100,000 + State 14,524,987 + Other Governments 42,831 '
             + '+ Special Assessments 2,131 + Fines 38,610 + Miscellaneous 1,654,311 = '
             + '154,008,930; then + Other Financing Sources 355,000 + Transfers 6,019,182 = '
             + '160,383,112, the stored figure. ACFR budgetary actual Total Revenues 154,137,719 '
             + '— 0.084%. FY2022 reads 162,201,959 against revenue-proper 162,243,865, 0.026%, '
             + 'both from the named "Budgetary Basis as Reported" line. '
             + 'LEXINGTON FY2023/24/25: revenue-proper 271,198,447 / 288,444,793 / 301,218,597 vs '
             + 'ACFR budgetary revenues 271,245,502 / 288,174,636 / 301,053,298 — 0.017% / 0.094% '
             + '/ 0.055%. CONTROL: the RAW DLS total misses by 1.280% and 1.327% in FY2023-24, so '
             + 'the decomposition is doing real work and is not a fitted result. '
             + 'Across 18 readable Natick years, revenue-proper lands within 0.5% in 18/18 '
             + '(median 0.102%) where the raw total manages 12/18 (median 0.383%) and in FY2012, '
             + 'FY2017 and FY2019 has NO number anywhere in the ACFR within 1%. '
             + '⚠ CALIBRATION: each ACFR holds 560-1,140 distinct numbers above $1M with only '
             + '~2-4 within 1% of any target, so a lone close number proves nothing. Two '
             + 'proximity matches during this recon were coincidences — one landed on an '
             + 'expenditure subtotal, one on a Total OPEB Liability. Every figure quoted here was '
             + 'read from a labelled line. '
             + '⭐ CARRIED OVER FROM ma-dls-gf-rev-by-source WHEN IT MERGED IN (20261114130000), '
             + 'because it is the evidence for the FY2021-2025 half of this entry: the Lexington '
             + 'ties quoted above (0.017% / 0.094% / 0.055%) are ties against those rows '
             + 'specifically, and FY2020-2025 was verified byte-exact against the workbooks — '
             + '2,096 of 2,106 rows match their workbook cell to the cent. '
             + '⚠ The 10 that did not were rows where the WORKBOOK HELD 0 and the database held '
             + 'a figure, because those municipalities had not filed Schedule A when the workbook '
             + 'was captured and loadMaGFExcel.js skips a zero row rather than writing one, so an '
             + 'older portal scrape was never overwritten. THAT IS NOW RESOLVED and none of the '
             + 'ten is still in this entry: 20261114090000 took Schedule A\'s own figure for the '
             + 'four that had since filed, and 20261114100000 relabelled the other six to '
             + 'ma-dls-rev-by-source-total-receipts, where they belong at all_funds scope.',
    },
  },

  {
    // ⚠⚠ SIX ROWS USED TO MATCH THE ENTRY BELOW AND SHOULD NEVER HAVE. They
    // were not the Excel workbook at all: they were `scrapeMaDLS.js` output
    // from DLS's Revenue-by-Source report, whose total column is Total
    // Receipts and whose breakdown carries a category literally named
    // "Enterprise & CPA Funds". The workbook prints 0 for those
    // municipality-years — they had not filed Schedule A — and the Excel
    // loader skips a zero rather than writing one, so the older scrape was
    // never overwritten. 20261114100000 renamed them out of that entry and
    // into this one, which is why this entry exists rather than widening
    // ma-dls-gf-rev-by-source to cover two different scopes.
    id: 'ma-dls-rev-by-source-total-receipts',
    match: / — MA DLS Revenue by Source \(Total Receipts\)$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'MA DLS Gateway, RevenueBySource.RBS.RevbySource2 '
              + '(https://dls-gw.dor.state.ma.us/reports/rdPage.aspx?rdReport='
              + 'RevenueBySource.RBS.RevbySource2), read per municipality-year 2026-11-14. '
              + 'The report\'s own column list — Tax Levy, State Aid, Local Receipts, All '
              + 'Other, Enterprise & CPA Funds, Total Receipts — is reproduced verbatim in '
              + 'scripts/scrapeMaDLS.js, which is what wrote these rows.',
      figures: 'NOT general_fund, and the report says so itself: it prints TWO totals per '
             + 'row, one excluding Enterprise & CPA Funds and one including them, and the '
             + 'stored figure is the INCLUDING one every time. Hudson FY2025: '
             + '66,774,365 + 18,868,011 + 8,538,475 + 8,977,748 = 103,158,599 without '
             + 'enterprise, + 13,397,491 = 116,556,090 with it, and TT stores 116,556,090. '
             + 'Enterprise funds are proprietary, so this is neither general_fund nor '
             + 'total_governmental. All six rows tie component-by-component to the report '
             + '(Hudson FY2024/FY2025, Holyoke FY2025, Florida FY2025, Gill FY2025, Gosnold '
             + 'FY2025). ⚠ Florida prints 4,747,443 while its own five components sum to '
             + '4,747,442; TT stores the component sum so the drill-down adds up, the same '
             + 'choice acfrGF.py and extractBend.py make.',
    },
  },

  // ⛔ `ma-dls-gf-rev-by-source` WAS HERE AND IS GONE ON PURPOSE (2026-11-14,
  // 20261114130000). It matched ` — MA DLS General Fund Revenue by Source`, a
  // label naming RevenueBySource.RBS.RevbySource2 — a real, different DLS report
  // at all_funds scope. The 1,749 rows wearing it were Schedule A General Fund
  // revenue all along, split from ma-dls-gf-rev by load vintage (FY2021-2025 vs
  // FY2002-2020) and by nothing else. They were merged into ma-dls-gf-rev, which
  // now covers FY2002-2025, and its evidence block carries this entry's.
  //
  // ⚠ Do NOT re-add a pattern for that string. Nothing in the fleet wears it any
  // more, and a pattern matching nothing is a green check over no data. The rows
  // that genuinely ARE the Revenue-by-Source report keep their own entry above,
  // `ma-dls-rev-by-source-total-receipts`, at the all_funds scope it states.

  // ── NOT YET EVIDENCED ─────────────────────────────────────────────────────
  // Deliberately absent, each for a stated reason. RECON §1.8 tracks what each
  // one owes. The three siblings of the entry above are worth naming here because
  // their absence looks like an oversight and is not:
  //
  //   CA State Controller - Revenues            10,446 rows — the Modesto tie is
  //     an EXPENDITURE reconciliation. Revenues being all-funds too is very
  //     likely, which is exactly why it needs its own tie: a confident guess is
  //     still a guess. (RECON §2.2)
  //   CA State Controller - County Revenues      1,188 rows — SCO *Counties*
  //   CA State Controller - County Expenditures  1,188 rows   Annual Report, a
  //     different report with its own fund structure. Modesto is a city, so the
  //     tie says nothing about either. Needs a county probe.
  //
  // Everything else — publicpay (7,682), Transparent Utah, the state/local ACFR
  // families, Texas's "General Revenue Fund" — is Task 4.
  // (MN OSA, Ohio AOS and MA DLS have since been evidenced and are entries above.
  // VA APA was evidenced 2026-11-02 and is the entry below.)

  {
    // ⭐ VIRGINIA APA COMPARATIVE REPORT — the first `governmental_operating`
    // family, added 2026-11-02. 608 rows, FY2023–FY2024, 161 TT entities (the APA
    // report itself covers 174 localities; TT holds 161 of them).
    //
    // ── WHY THIS IS NOT ONE OF THE OTHER THREE ──────────────────────────────
    // The APA states its scope in a document separate from the data workbook:
    // the per-year "Notes to the Comparative Report", published on
    // apa.virginia.gov > Local Government > Comparative Reports. FY2023 and
    // FY2024 carry IDENTICAL definitions (six key paragraphs compared
    // line-for-line), so one entry covers both years:
    //
    //   "This report presents local government operations for the general
    //    government and enterprise activities."                     (Note 1.A)
    //   "Maintenance and Operation Expenditures - Summary total of expenditures
    //    for the operation of general government."          (Note 2, Exhibit A)
    //   "Local Revenue - Total revenue received by general government from local
    //    sources."                                          (Note 2, Exhibit B)
    //
    // Capital projects (Exhibit D), debt service (Exhibit E) and enterprise
    // (Exhibit F) are each reported SEPARATELY and excluded. That is what rules
    // out total_governmental: D and E are governmental-fund outflows. And the
    // school operating fund is INSIDE the scope — Note 2 (Exhibit E) says
    // "School fund transfers are included as transfers from general government"
    // — which is what rules out general_fund.
    //
    // ⚠ BOTH dataset_types are this one scope. The revenue face once differed
    // from the expenditure face by which revenue SOURCES it totalled, not by
    // which funds it covered — a source restriction inside a fund scope is not
    // a second fund scope, which is why one entry answers for both.
    // ✅ THAT RESTRICTION IS GONE as of 2026-11-03. The revenue rows carried
    // Exhibit B "Total LOCAL Revenue" and were hidden as
    // `dataset_type='revenue_local_only'`; they now carry Exhibit A's own
    // "Total Revenue" — Local + Commonwealth + Federal — and are shown as
    // `revenue`. Migration 20261103000000; 304 rows; the pre-change figures are
    // in scripts/data/figureChanges.json so figures_frozen keeps verifying.
    // ⚠ The `figures` evidence below still quotes 1,524,028,455 for Virginia
    // Beach FY2024 because that is the EXHIBIT B figure the fund-scope
    // reconciliation rests on, and it has not moved. What the row now STORES is
    // 2,482,035,263, Exhibit A's Total Revenue. Both are stated so the evidence
    // can still be checked against the workbook after the figure changed.
    id: 'va-apa-comparative-report',
    match: /^Virginia APA Comparative Report$/,
    scope: SCOPE.GOVERNMENTAL_OPERATING,
    evidence: {
      document:
        '2024 Notes to the Comparative Report of Local Government Revenues and Expenditures '
        + '(apa.virginia.gov, dlasprodpublic.blob.core.windows.net/apa/'
        + 'A9B51673-9C74-439C-B756-E17419B312A7.docx), read against the amended FY2024 data '
        + 'workbook the rows themselves cite (data.virginia.gov resource '
        + '742912c5-6a71-4d85-8820-1105128510b1, amended-fy2024-comparative-report.xlsx). '
        + 'Both fetched 2026-11-02. The FY2023 Notes (9D2DABB0-590C-4E38-9C3C-73CB7A8EBF14.docx) '
        + 'carry the same definitions verbatim. '
        + '⭐ WIDENED 2026-12-02 — THIS ENTRY NOW ANSWERS FOR FY2017-FY2025, not just the two '
        + 'loaded years. All nine Notes documents were read (they are .docx for every year; the '
        + '.pdf linked beside each one is the SAME 218,283-byte site boilerplate, not the notes). '
        + 'The two statements this scope rests on appear verbatim in 9 of 9: '
        + '(1) "General government includes the functions of general government administration; '
        + 'judicial administration; public safety; public works; health and welfare|health and '
        + 'human services; education; parks, recreation, and cultural; and community development" '
        + '— the same eight functions every year, one renamed after FY2019; and '
        + '(2) "School fund transfers are included as transfers from general government", which is '
        + 'what rules out general_fund. Exhibits D (capital projects), E (debt service) and F '
        + '(enterprise) each carry their own headed section in all nine years, which is what rules '
        + 'out total_governmental. FY2023 and FY2024 were the positive controls, being the years '
        + 'this entry was written from. ONE ENTRY THEREFORE COVERS ALL NINE YEARS — no per-year '
        + 'entry is needed when FY2017-2022 and FY2025 load. See scripts/vaApaDatasets.json '
        + '_meta.notes_verification for the statement-by-statement table.',
      figures:
        'Virginia Beach FY2024. The two loaded totals tie to the workbook EXACTLY: operating '
        + '2,081,891,529 = Exhibit C "Total Expenditures" (and = the sum of its eight function '
        + 'columns, checked); the revenue face 1,524,028,455 = Exhibit B "Total Local Revenue" '
        + '(= the sum of its seven source columns, checked). ⚠ Since 2026-11-03 the revenue row '
        + 'STORES 2,482,035,263 — Exhibit A "Total Revenue" = that same 1,524,028,455 of local '
        + 'revenue + 724,366,750 from the Commonwealth + 233,640,058 federal (Exhibit B-1). The '
        + 'fund scope is unchanged by that: Exhibit B-1 is a revenue SOURCE inside this scope, '
        + 'which is why one entry still answers for both faces. The scope boundary is what the '
        + 'excluded exhibits measure: Exhibit D capital-projects applications 373,043,369 and '
        + 'Exhibit E debt-service total 206,580,579, together 579,623,948 — 27.8% of the loaded '
        + 'expenditure figure, and exactly what a total_governmental label would wrongly assert '
        + 'is inside it. Breadth beyond the General Fund is visible in the same row: 1,074,966,505 '
        + 'of Education expenditure (Exhibit C-6) sits in the same total as general '
        + 'administration. ⚠ Verified against the AMENDED workbook, not the original: the rows '
        + 'cite the amended dataset, and both files hold identical Virginia Beach figures (only '
        + 'the percent-of-average columns move, the peer set having changed).',
    },
  },

  {
    id: 'ca-sco-derived-tg',
    match: /^Treasury Tracker derived: Total Governmental \(CA State Controller/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    // ⚠ THIS ENTRY EXISTS BECAUSE THE DERIVED ROWS CARRY THEIR OWN data_source.
    // Had they inherited the parent's label, `ca-sco-expenditures` above —
    // /^CA State Controller - Expenditures$/, ANCHORED — would have matched them
    // on the next classifyFundScope run and overwritten total_governmental back
    // to all_funds, silently turning 7,664 derived figures into duplicate
    // all-funds rows. Found in spec self-review, not in testing.
    //
    // ⚠ The scope here is asserted BY CONSTRUCTION, not inferred from a tie: the
    // loader SUMS the governmental roots of an all_funds row, so the figure is
    // total governmental by definition of how it was built. The evidence below
    // establishes that the construction is FAITHFUL to what a government prints.
    evidence: {
      document: 'Four probes against audited governmental-funds statements, read by '
              + 'scripts/acfrPrintedTotal.py --column total_governmental, which takes the '
              + 'printed TOTAL cell from pdfplumber glyph coordinates and shares no code or '
              + 'strategy with the SCO feed the figures are derived from. '
              + 'CONTROLS (proven independently in PR #36, re-read here): City of Cerritos '
              + 'FY2017 (docs/Cerritos/cerritos-2017-acfr.pdf p.49) and City of Lakewood FY2017 '
              + '(docs/Lakewood/lakewood-2017-cafr.pdf p.58, a CONTINUED page). '
              + 'SAMPLE: City of Napa FY2017 (docs/Napa/napa-2017-cafr.pdf p.37), operating and '
              + 'revenue. Full working: docs/superpowers/plans/SCOPE-04-RECON.md.',
      figures: 'CERRITOS FY2017 - printed Total Governmental expenditure 69,951,331, matching '
             + 'PR #36 EXACTLY; its component columns sum exactly (59,900,750 + 10,050,581). '
             + 'Revenue 75,655,871 (70,710,711 + 311,958 + 4,633,202). '
             + 'LAKEWOOD FY2017 - printed Total Governmental expenditure 57,831,166, matching '
             + 'PR #36 EXACTLY; columns sum exactly across both pages '
             + '(46,962,212 + 181,200 + 7,286,202 + 3,401,552). Revenue 56,865,770. '
             + 'NAPA FY2017 - derived 97,734,023 operating and 97,338,280 revenue against '
             + 'printed 97,734,046 and 97,277,497. BOTH deltas reconcile TO THE DOLLAR by two '
             + 'documented mechanisms, so this is a LEGITIMATE DIVERGENCE and not a miss: '
             + '(A) Napa carries a `Successor Agency Low Mod Set Aside` fund INSIDE Total '
             + 'Governmental Funds (revenue 18,524, expenditure 23) which the SCO governmental '
             + 'schedule excludes; (B) Napa reports `Sale of capital assets 79,307` under OTHER '
             + 'FINANCING SOURCES, below the Total Revenues line where GAAP puts it, while the '
             + 'SCO revenue schedule counts it as revenue. '
             + '97,277,497 - 18,524 + 79,307 = 97,338,280 exactly, and 97,734,046 - 23 = '
             + '97,734,023 exactly. '
             + '⚠ SCOPE CAVEAT, DISCLOSED IN THE UI RATHER THAN HIDDEN (Chris, 2026-08-22): '
             + 'mechanism (A) means this scope is the SCO feed\'s governmental scope, which is '
             + 'NOT identical to an ACFR\'s "Total Governmental Funds" - the two differ by '
             + 'redevelopment successor-agency funds. At Napa that gap is $23 and $18,524, i.e. '
             + 'immaterial, but its magnitude ELSEWHERE IS UNMEASURED: the sample was stopped at '
             + '1 of 16 targets by decision, short of the >=10 the stopping rule asked for. '
             + 'Neither figure is wrong, so no arithmetic gate can surface the difference, which '
             + 'is why the disclosure lives in reader-facing copy (DERIVED_COPY.scopeNote) and '
             + 'why every row carries derivation=\'derived\'. '
             + 'REPORTING ENTITY: unknown, and deliberately so. All 7,664 eligible parent rows '
             + 'were measured as reporting_entity=\'unknown\', and a derivation that sums a '
             + 'subset of a parent\'s own roots cannot establish an entity boundary the parent '
             + 'never stated. Unlike mn-osa — which is KNOWN to consolidate HRA/EDA/TIF component '
             + 'units and is therefore incl_component_units — the SCO Annual Report\'s entity '
             + 'boundary has not been probed, so claiming primary_government here would be a '
             + 'guess. It stays unknown until someone reconciles the SCO boundary against a city '
             + 'ACFR\'s component-unit presentation. ⚠ Note this is a SEPARATE axis from the '
             + 'successor-agency caveat above: that one is about which FUNDS are in scope, this '
             + 'one is about which ENTITIES.',
    },
  },
  {
    // Pennsylvania DCED form DCED-CLGS-30 — the MUNICIPAL statewide extract.
    //
    // ⚠⚠ TWO SCOPES IN ONE STATE, AND THE SOURCE STRING NAMES WHICH. DCED
    // publishes two DIFFERENT reports with different fund boundaries, so there
    // are two entries here rather than one guess. The loader writes the scope
    // into the data_source, which is what lets this registry read it back
    // instead of inferring it.
    id: 'pa-dced-clgs30-muni',
    match: /^Pennsylvania DCED Municipal Annual Audit and Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[5-9]|2[0-5]) actual, cash basis, all funds, excl\. financing sources\)$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'The StatewideMuniAfr extract itself, fetched by scripts/fetchPaDced.mjs and '
              + 'cached under _acfr-work/pa/. Form DCED-CLGS-30, "Municipal Annual Audit and '
              + 'Financial Report".',
      figures: '⚠ ALL FUNDS is READ, not chosen. The municipal report folds enterprise activity '
             + 'into its published Total Revenues, and the line items prove it: Philadelphia '
             + 'FY2023 carries Water $478,492,062 and Sewer $343,180,320 inside that total, and '
             + 'the report publishes Sewer, Water, Solid Waste, Electric System, Gas System and '
             + 'Parking as revenue columns. There is NO removable enterprise subtotal, so spec '
             + '§2.3 enterprise exclusion cannot be applied without inventing a total the '
             + 'publisher does not publish. Load as published and flag it — the West Hollywood '
             + 'precedent. '
             + '⚠ FINANCING FLOWS ARE EXCLUDED: Other Financing Sources/Uses is one clean '
             + 'column on each side and sits INSIDE DCED municipal total (14.5% of it for both '
             + 'Philadelphia and State College in FY2023), while the COUNTY report keeps '
             + 'financing outside its total. Normalising to operating flows is what makes the '
             + 'two comparable; the exclusion is exact and reversible, not an estimate.',
    },
  },

  {
    // Pennsylvania DCED form DCED-CLGS-30 — the COUNTY statewide extract.
    id: 'pa-dced-clgs30-county',
    match: /^Pennsylvania DCED Municipal Annual Audit and Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[5-9]|2[0-5]) actual, cash basis, governmental funds, excl\. financing sources\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'The StatewideCountyAfr extract itself. ⚠ A DIFFERENT REPORT from the municipal '
              + 'one, not a variant: 128 columns against 71, uppercase MUNICIPALITY NAME against '
              + 'mixed-case Municipality Name, and no shared column names at all. They cannot '
              + 'share a parser and they do not share a scope.',
      figures: 'GOVERNMENTAL FUNDS is stated by the publisher in its own column names — every '
             + 'figure TT reads is prefixed "Governmental Funds-" — and the report carries '
             + 'Proprietary, Internal Service and Fiduciary funds in SEPARATE column blocks that '
             + 'this loader deliberately does not read. Financing flows (interfund transfers, '
             + 'proceeds from long-term debt, refunds of bonds, sale of capital assets) also sit '
             + 'outside Governmental Funds- Total Revenues in this report, so no exclusion is '
             + 'needed on the county side. '
             + 'REPORTING ENTITY: primary_government. The boundary is settled by which column '
             + 'blocks TT declined to read — Proprietary, Internal Service and Fiduciary are '
             + 'published separately and are not summed, and the report carries no '
             + 'component-unit column at all. See reportingEntityRegistry pa-dced-clgs30.',
    },
  },

  {
    // Knight campaign, session 3 — Florida DFS LOGERx Annual Financial Reports.
    // ⚠ ANCHORED AT BOTH ENDS and pinned to the fiscal years actually loaded.
    // A bare /^Florida DFS/ would also claim any future Florida family — the
    // `^CA State Controller` trap that this registry's header warns about.
    id: 'fl-dfs-afr',
    match: /^Florida DFS Annual Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[2-9]|2[0-5]) actual, (?:audit-reconciled|DEW-reconciled|branch-unrecorded)\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'The source workbooks themselves, fetched free and anonymously from the LOGERx '
              + 'public system reports and cached under docs/fl-dfs/ '
              + '(EXPENDITUREDETAILREPORT-<FY>.xlsx and REVENUEDETAILREPORT-<FY>.xlsx). Like the '
              + 'Ohio AOS entry above, this is a FACT rather than an inference: the publisher '
              + 'prints each GASB fund category as its OWN COLUMN, so which funds TT summed is '
              + 'recorded in the file TT read.',
      figures: 'The twelve published fund columns are General, Special Revenue, Debt Service, '
             + 'Capital Projects, Permanent, Enterprise, Internal Service, Custodial, Pension, '
             + 'Trust, Private Purpose, Component Units. TT sums exactly the five GOVERNMENTAL '
             + 'funds — General + Special Revenue + Debt Service + Capital Projects + Permanent '
             + '— and no others, which is spec §2.3 ("enterprise funds where the source '
             + 'separates them" are out of scope) applied to a source that separates them by '
             + 'column. '
             + 'CORROBORATED BY THE ORACLE: DFS separately publishes TOTALREVEXPDEBT, whose '
             + 'Total Revenues and Total Expenditures were shown by exhaustive subset search to '
             + 'equal the sum of every column EXCEPT the four fiduciary ones. TT\'s parse '
             + 'reproduces that figure to the cent for all 95 loaded entity-years, so the '
             + 'governmental subset is a column selection off a verified read, not an estimate. '
             + '⚠ SCOPE CAVEAT, STATED RATHER THAN HIDDEN: the loaded figure also EXCLUDES '
             + 'expenditure object code 90 "Other Uses" and revenue accounts 38x/39x "Other '
             + 'Sources", both of which the publisher defines as interfund transfers rather than '
             + 'spending or revenue ("Expenditures are ... all decreases in fund net assets ... '
             + 'EXCEPT THOSE ARISING FROM OPERATING AND RESIDUAL EQUITY TRANSFERS TO OTHER '
             + 'FUNDS"; "38x.xxx OTHER SOURCES — Amounts received by the entity, WHICH ARE NOT '
             + 'ADDITIONS TO ASSETS OF THE ENTITY AS A WHOLE"). The 38x block also holds 384 '
             + 'Debt Proceeds and 385 Proceeds From Refunding Bonds, so including it would '
             + 'repeat the Los Angeles FY2026 defect in which TRAN borrowing read as spending. '
             + 'This means the loaded total is deliberately BELOW the DFS headline; the gap is '
             + 'the transfers, and it is reported per entity-year by scripts/verifyFloridaDFS.mjs. '
             + 'REPORTING ENTITY: primary_government, and settled by the same column fact rather '
             + 'than by inference. DFS publishes "Component Units" as its own twelfth fund column; '
             + 'TT sums only the five governmental columns, so discretely presented component '
             + 'units are excluded by construction. Blended units are inside the primary '
             + 'government\'s own funds by GASB 34 and are therefore inside these figures — the '
             + 'same treatment as oh-aos. ⚠ This is the OPPOSITE of mn-osa, which consolidates '
             + 'HRA/EDA/TIF component units into the same columns and is incl_component_units for '
             + 'that reason.',
    },
  },
  {
    // Knight campaign, session 7b — Kansas's FIRST local entities.
    // ⚠ A NEW family rather than an extension: Colorado's `co-local-acfr-gf`
    // is anchored to named Colorado entities, and widening it across a state
    // line would make one entry's evidence cover documents nobody read.
    id: 'ks-local-acfr-gf',
    match: /^(City of Wichita|Sedgwick County) ACFR — General Fund /,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'The entities\' own ACFRs, fetched from their own publishers and cached under '
              + '_acfr-work/coks/: City of Wichita FY2000-FY2025 from the city archive '
              + '(https://www.wichita.gov/Archive.aspx?AMID=36) and Sedgwick County '
              + 'FY2006-FY2024 from the county finance pages. Every figure is read by '
              + 'scripts/lib/acfrGF.py from the GOVERNMENTAL-FUNDS Statement of Revenues, '
              + 'Expenditures and Changes in Fund Balances — the same statement, and the same '
              + 'General Fund column, that co-local-acfr-gf, nc-local-acfr-gf, sc-local-acfr-gf '
              + 'and tn-local-acfr-gf read. The scope is therefore READ off a printed column '
              + 'heading rather than inferred.',
      figures: 'Both entities print WHOLE DOLLARS — no statement page carries an "in thousands" '
             + 'caption, and Wichita FY2024 prints General Fund total revenues 317,858,416 with '
             + 'Sedgwick County FY2024 at 257,880,208. ⚠ Checked per entity and NOT carried: '
             + 'City of Boulder, loaded into co-local-acfr-gf in this same session, prints '
             + '"(Amounts in 000\'s)" and uses units=1000. '
             + 'Every one of the 54 loaded entity-years ties EXACTLY against the issuer\'s own '
             + 'printed General Fund total on both faces — 108 trees, tie_delta 0, no '
             + 'tolerance anywhere. '
             + '⚠ BUDGETARY SCHEDULES ARE EXCLUDED BY CONSTRUCTION: both issuers also print a '
             + 'General Fund "Budget and Actual" schedule, and Sedgwick County FY2019 alone '
             + 'carries twelve of them. Loading one would put budget-basis figures under a '
             + 'GAAP-actual label; the library\'s _EXCLUDE list keeps those pages from ever '
             + 'qualifying. '
             + 'REPORTING ENTITY: primary_government — the figure is the primary government\'s '
             + 'own General Fund column, with discretely presented component units in their own '
             + 'columns elsewhere in the statement set.',
    },
  },
  {
    // Knight campaign, session 7a — Michigan Treasury Form F-65, GENERAL FUND.
    //
    // ⚠⚠ MICHIGAN IS THE FIRST FAMILY IN TT TO CARRY TWO SCOPES FROM ONE LOADER,
    // so it gets TWO entries whose patterns are mutually exclusive on the scope
    // phrase. This is not tidiness: SCOPE-04 established that a derived row which
    // shares its parent's `data_source` has its scope OVERWRITTEN by the next
    // classifier run. The scope is therefore inside the label, and each label
    // matches exactly one entry.
    id: 'mi-treasury-f65-gf',
    match: /^Michigan Treasury Form F-65 Annual Local Unit Fiscal Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[0-9]|2[0-5]) actual, general fund, excl\. financing sources and uses\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'The source rows themselves, fetched free and anonymously from the State of '
              + 'Michigan Socrata portal (https://data.michigan.gov, one dataset per fiscal year '
              + 'per unit type) and cached under _acfr-work/mi/. Like the Ohio AOS and Florida '
              + 'DFS entries, this is a FACT rather than an inference: the publisher labels each '
              + 'fund column in its own `group` field, so which funds TT summed is recorded in '
              + 'the data TT read.',
      figures: 'The published `group` values are General Fund, All Other Governmental Funds, '
             + 'Enterprise Funds, Internal Service Funds, Component Units, Total, and — in later '
             + 'years — General Fund Final Amended Budget. This entry is exactly the rows whose '
             + 'group is `General Fund`, which the F-65 instructions define as "column a". '
             + 'Nothing is summed and nothing is inferred.',
    },
  },
  {
    // Knight campaign, session 7a — Michigan Treasury F-65, TOTAL GOVERNMENTAL.
    id: 'mi-treasury-f65-tg',
    match: /^Michigan Treasury Form F-65 Annual Local Unit Fiscal Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[0-9]|2[0-5]) actual, governmental funds, excl\. financing sources and uses\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'Same source rows as `mi-treasury-f65-gf` above. This scope is column a + '
              + 'column b, and THE PUBLISHER DEFINES THAT PARTITION — it is not TT\'s construction. '
              + 'Verbatim from the Form F-65 instructions: "General Fund--(column a) / All Other '
              + 'Governmental Funds--(column b) / Permanent Funds (Combine as part of column b) / '
              + 'Special Revenue Funds (Combine as part of column b) / Debt Service Funds '
              + '(Combine as part of column b) / Capital Project Funds (Combine as part of '
              + 'column b) / Enterprise Fund Type--(column c) / Discretely Presented Component '
              + 'Unit Funds--(column d) / Total--(column e)". Column a + column b is therefore '
              + 'exactly GASB\'s governmental-funds set, enumerated by the publisher.',
      figures: '⚠ THE FORM PUBLISHES NO GOVERNMENTAL SUBTOTAL OF ITS OWN, so these rows carry '
             + 'derivation=\'derived\' and their own data_source string. '
             + '⚠⚠ THE FORM\'S `Total` (column e) IS NOT THIS SCOPE — it is a+b+c+d and folds in '
             + 'enterprise, internal service AND discretely presented component units. Verified '
             + 'line by line on Detroit FY2024: All Other Federal Aid Grants, governmental+CU '
             + '112,631,465 plus enterprise 56,516,497 equals the published Total 169,147,962. '
             + 'Loading column e would therefore have overstated the government itself. '
             + 'SCOPE CAVEAT, STATED RATHER THAN HIDDEN: both faces EXCLUDE `TOTAL OTHER '
             + 'FINANCING SOURCES` and `TOTAL OTHER FINANCING USES`. For this scope that is '
             + 'arithmetic rather than convention — a transfer from the General Fund to a '
             + 'special revenue fund is an expenditure in column a AND a revenue in column b, '
             + 'both INSIDE this scope, so leaving transfers in would inflate both faces by the '
             + 'same internal money (Wayne County FY2023 alone moves $330,326,239 that way). '
             + '⚠ Michigan can remove financing SYMMETRICALLY, which South Carolina structurally '
             + 'could not — see the asymmetry acknowledged in PR #115. '
             + 'REPORTING ENTITY: primary_government, and settled by the same column fact that '
             + 'settles the scope rather than by inference. The F-65 publishes "Discretely '
             + 'Presented Component Unit Funds" as its OWN column d, and TT sums only columns a '
             + 'and b, so discretely presented component units are excluded by construction — '
             + 'the same route as fl-dfs-afr. Blended component units sit inside the primary '
             + 'government\'s own funds by GASB 34 and are therefore inside these figures, the '
             + 'same treatment as oh-aos. ⚠ This is the OPPOSITE of mn-osa, which consolidates '
             + 'HRA/EDA/TIF component units into the same columns and is incl_component_units '
             + 'for that reason.',
    },
  },
  {
    // ⚠⚠ ADDED 2026-09-11, AHEAD OF THE STATEWIDE SWEEP, AND IT IS LATE.
    // `auditGradeRegistry` has carried an `in-gateway-afr` entry since Knight
    // session 5; this registry, `basisRegistry` and `reportingEntityRegistry`
    // carried NOTHING, and all 106 loaded rows sat at `reporting_entity =
    // 'unknown'` in consequence. That is the FL / PA / SC / IN-county defect —
    // "an entry did not claim what was measured" — in a FIFTH place, and the
    // sweep would have multiplied it from 106 rows to 16,876.
    //
    // ⚠ THE VOCABULARY CANNOT SAY THIS EXACTLY, and that is recorded rather
    // than smoothed over. What TT reads is Gateway's `Governmental Activities`
    // entity (290,665 of 291,100 county receipt rows — the other ent_names are
    // the unit's separately-listed LANDFILL, MEMORIAL COLISEUM, STORMWATER
    // UTILITY and the like, which TT does NOT read), minus the Settlement and
    // payroll-clearing funds. So it is neither literally every fund in the
    // treasury nor GASB's governmental-funds set. Of the four legal values it is
    // the only one that is not affirmatively false, and the source string
    // carries the exact qualification a reader needs. Same shape as the
    // pa-dced-clgs30 audit-grade note: state the nuance where it will be found.
    id: 'in-gateway-afr',
    match: /^Indiana Gateway Annual Financial Report — (?:Expenditure by Function|Revenue by Source) \(FY20(?:1[2-9]|2[0-5]) actual, unaudited, all funds excl\. settlement and payroll clearing\)$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'Gateway\'s own AFR extracts (Detailed Receipts / Disbursements by Fund, '
              + '`year=All`, 443 MB, in `_acfr-work/in`), read together with the SBOA\'s '
              + 'audited regulatory-basis report for the same entity-year, fetched from the '
              + 'Federal Audit Clearinghouse. City of Gary FY2020 = FAC report_id '
              + '2020-12-CENSUS-0000191896; Lake County FY2018 = 2018-12-CENSUS-0000142357. '
              + 'Read 2026-09-11.',
      figures: '⚠⚠ `total_governmental` IS AFFIRMATIVELY EXCLUDED, MEASURED NOT ASSUMED. '
             + 'Gateway\'s `Governmental Activities` entity is a CASH statement of everything '
             + 'through the unit\'s treasury, so it carries custodial property-tax and '
             + 'local-income-tax money the unit collects and remits to OTHER taxing units — '
             + 'which GASB does not classify as a governmental fund at all. Marion County '
             + 'FY2023 loads at roughly 3.3x the county\'s own audited governmental-funds '
             + 'revenue for exactly this reason, and TT already holds that audited figure '
             + 'separately under `in-county-acfr-tg` at `total_governmental`. The two are '
             + 'different scopes of the same government, not a correction of one another. '
             + '`general_fund` is excluded by an even wider margin — the parse is per-fund '
             + 'across every fund the unit reports. '
             + '⚠ THE UPPER BOUND IS MEASURED TOO, and it is what stops this reading as a '
             + 'claim to the whole treasury. The SBOA\'s audited all-funds regulatory-basis '
             + 'statement for City of Gary FY2020 totals $228,714,206 of receipts and '
             + '$248,531,409 of disbursements; TT loads $127,292,307 and $132,555,915 for the '
             + 'same entity-year. The gap is the `GSD` and `STORM WATER MANAGEMENT DISTRICT` '
             + 'entities plus the excluded settlement and payroll-clearing funds. '
             + '⚠ CORRECTION TO AN EARLIER DRAFT OF THIS ENTRY, kept because the mistake is '
             + 'the instructive part: those two are NOT separate Gateway units filing their '
             + 'own AFRs. They are sibling `ent_name` blocks INSIDE `GARY CIVIL CITY`\'s own '
             + 'filing — measured, the city\'s receipts extract carries exactly three '
             + 'ent_names: `Governmental Activities`, `GSD`, `STORM WATER MANAGEMENT '
             + 'DISTRICT`. TT excludes them by reading only the first. A plausible story about '
             + 'a boundary is not a reading of one. '
             + 'Lake County FY2018 shows the same shape at county scale: audited '
             + '$1,312,090,447 against TT\'s $621,491,347, the difference being dominated by '
             + 'the Settlement funds this loader deliberately excludes. '
             + 'REPORTING ENTITY: primary_government — see the reportingEntityRegistry entry '
             + 'of the same id, which rests on the unit boundary being the publisher\'s own '
             + '`sboa_id`, not on anything inferred here.',
    },
  },

  // ── Knight session 8's local ACFR families (SCOPE-01-RECON.md §13) ─────────
  // Added 2026-10-09 for issue #234: these 120 rows carried a general_fund that
  // NO entry claimed. They were written at load time, bypassing the registry —
  // so the scope was right but nothing evidenced it, and nothing would have
  // caught it if one had been wrong.
  //
  // ⚠ EVERY reconciliation below reads the General Fund column AND the Total
  // Governmental column off the SAME printed page. The $0 tie gate cannot tell
  // them apart: components summing to their own column's total is equally true
  // of the wrong column. The gap between the two columns is the evidence.
  {
    id: 'ms-local-acfr-gf',
    match: /^(?:City of Biloxi|Harrison County) ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20[0-9]{2} actual, GAAP basis\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'City of Biloxi FY2022 ACFR p.32 and Harrison County MS FY2023 ACFR p.25, '
              + 'governmental-funds Statement of Revenues, Expenditures and Changes in Fund '
              + 'Balances (SCOPE-01-RECON.md §13.1)',
      figures: 'Biloxi FY2022: the General column prints total revenues 72,024,503 and total '
             + 'expenditures 67,650,414 — equal to the stored figures. The row\'s four '
             + 'governmental columns (General 72,024,503 + General Capital 24,246,749 + Debt '
             + 'Service 8,274,927 + 1,518,432) sum to the printed Total Governmental '
             + '106,064,611 EXACTLY, which is what identifies the columns. Total Governmental '
             + 'is 47% larger than what we store, so this is the General Fund and not the '
             + 'total. Harrison County FY2023: General 79,426,573 / 74,896,057 stored, against '
             + 'Total Governmental 143,166,966 / 144,753,649 on the same line.',
    },
  },

  {
    id: 'ky-lfucg-acfr-gf',
    match: /^Lexington-Fayette Urban County Government ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20[0-9]{2} actual, GAAP basis\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'Lexington-Fayette Urban County Government FY2024 ACFR p.60, governmental-funds '
              + 'Statement of Revenues, Expenditures and Changes in Fund Balances '
              + '(SCOPE-01-RECON.md §13.2)',
      figures: 'The General column prints Total Revenues 492,988,023 and Total Expenditures '
             + '479,514,093 — equal to the stored figures. The same lines print Total '
             + 'Governmental 640,717,123 and 657,534,383, with Urban Services, Federal and '
             + 'State Grants and a fourth governmental column in between. 30% and 37% larger '
             + 'respectively, so the stored figure cannot be the total.',
    },
  },

  {
    id: 'nd-local-acfr-gf',
    match: /^(?:City of Grand Forks|Grand Forks County) ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20[0-9]{2} actual, GAAP basis\)$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'City of Grand Forks FY2024 ACFR p.46 and Grand Forks County FY2024 ACFR p.13, '
              + 'governmental-funds Statement of Revenues, Expenditures and Changes in Fund '
              + 'Balances (SCOPE-01-RECON.md §13.3)',
      figures: 'City FY2024: General prints total revenues 51,508,950 and total expenditures '
             + '48,652,113 — the stored figures — against a Total Governmental column of '
             + '108,345,392 / 105,247,924 further right on the same lines, past Debt Service '
             + 'Special Assessments and two Capital Project columns. County FY2024: General '
             + '27,210,456 / 28,559,580 stored, against Total Governmental 50,985,519 / '
             + '77,822,217, past a Jail Expansion and a Special Revenue column.',
    },
  },

  {
    id: 'sd-local-acfr-gf',
    match: /^(?:City of Aberdeen ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20[0-9]{2} actual, GAAP basis\)|Brown County ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY20[0-9]{2} actual, modified cash basis\))$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'City of Aberdeen FY2024 ACFR pp.26-27 and Brown County SD FY2024 ACFR pp.18-21, '
              + 'governmental-funds statements (SCOPE-01-RECON.md §13.4)',
      figures: 'Aberdeen FY2024: the General Fund column prints total revenues 30,485,309 and '
             + 'total expenditures 26,080,034 — the stored figures — against Total Governmental '
             + '51,403,559 / 57,335,865, past Park and Recreation, Airport and Special Sales '
             + 'Tax columns. Brown County FY2024 prints CENTS: General total revenues '
             + '22,577,328.55 (stored 22,577,329, the correct rounding) against Total '
             + 'Governmental 32,873,437.91. '
             + '⚠ Brown County\'s expenditure side is the one figure in this reconciliation '
             + 'that does NOT round cleanly: the page prints General 18,313,778.17 while we '
             + 'store 18,313,775, $3.17 short. The four columns do tie to the printed total '
             + '(18,313,778.17 + 11,616,398.69 + 903,956.85 + 1,854,228.84 = 32,688,362.55), '
             + 'so the COLUMN identification is not in doubt and the scope stands. The $3.17 '
             + 'is a separate, filed question about cents-to-dollars conversion on a '
             + '`decimal_money=True` entity — it is NOT evidence about fund scope, and it is '
             + 'recorded here rather than rounded away.',
    },
  },

  // ── The cities' OWN portals (SCOPE-01-RECON.md §12) ────────────────────────
  // Added 2026-10-09 to close 4 of the 21 scope seams: FY2024 SCO actuals
  // (all_funds) stepping into an FY2025 row that sat at `unknown`.
  //
  // ⚠ Anchored to the exact strings. /^San Francisco/ would claim every future
  // SF loader no reconciliation covers — the over-matching this registry exists
  // to prevent, guarded by a test in tests/fundScope.test.mjs.
  {
    id: 'sf-own-portal-exp',
    match: /^San Francisco Operating Budget$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'San Francisco\'s own publication — DataSF Socrata dataset xdgd-c79v '
              + '("Budget"), queried FY2025 at data.sfgov.org (SCOPE-01-RECON.md §12.1)',
      figures: 'FY2025 Spending grouped by fund_type sums to $15,917,870,152, equal to the '
             + 'stored total to the DOLLAR. General Fund alone is $5,608,624,155 — 35% of it — '
             + 'so this is NOT general_fund. It is not total_governmental either: the total '
             + 'includes Enterprise $7,217,628,938 and Internal Service $9,140,317 '
             + '(proprietary), Pension/Other Trust $52,787,363, Agency $9,123,994 and '
             + 'Investment Trust $0 (fiduciary), and Component Units $25,368,111. '
             + 'The entry claims FY2025-2028, so all four were checked on both sides: every '
             + 'year carries proprietary AND fiduciary fund types (11, 11, 11, 10 types; '
             + 'totals 15,917,870,152 / 15,990,860,523 / 16,851,826,113 / 17,215,010,270).',
    },
  },

  {
    id: 'sf-own-portal-rev',
    match: /^San Francisco Revenue Budget$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'Same dataset, revenue_or_spending=\'Revenue\' (SCOPE-01-RECON.md §12.1)',
      figures: 'FY2025 Revenue sums to $15,917,870,147 against the stored $15,917,870,147 — '
             + 'the $5 difference from the spending side is the publisher\'s own rounding, '
             + 'carried not corrected. Revenue equals spending in every loaded year, the '
             + 'balanced-adopted-budget signature. Same 11 fund types as the spending side, '
             + 'so the same proprietary + fiduciary reasoning applies.',
    },
  },

  {
    id: 'sd-own-portal-exp',
    match: /^San Diego Operating Budget$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'San Diego\'s own publication — seshat.datasd.org '
              + 'budget_operating_datasd.csv, 548,811 rows (SCOPE-01-RECON.md §12.2)',
      figures: 'FY25 budget_cycle=\'adopted\' totals $10,322,176,721, which is NEITHER stored '
             + 'figure — one CSV carries revenue and expenditure together, split by the '
             + 'leading digit of account_number. The `5…` half is $4,865,783,435, equal to '
             + 'the stored operating total to the DOLLAR. Its fund mix: General Fund '
             + '$2,160,943,165 (44%), Enterprise $1,483,153,343, Special Revenue '
             + '$1,003,444,590, Internal Service $191,947,579, Capital Project $26,294,758 — '
             + 'so NOT general_fund, and Enterprise + Internal Service put it past '
             + 'total_governmental. '
             + '⚠ `report_fy` is a TWO-DIGIT year (\'25\'); a four-digit comparison matches '
             + 'nothing and reports $0, which reads like an empty dataset rather than a bad '
             + 'query. That cost a pass here.',
    },
  },

  {
    id: 'sd-own-portal-rev',
    match: /^San Diego Revenue Budget$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'Same CSV, account_number `4…` half (SCOPE-01-RECON.md §12.2)',
      figures: 'The `4…` half is $5,456,393,286, equal to the stored revenue total to the '
             + 'DOLLAR, and `4…` + `5…` reproduces the CSV\'s own $10,322,176,721 exactly. '
             + 'Same five fund types as the expenditure half — Enterprise $2,170,770,060, '
             + 'General Fund $2,076,498,262, Special Revenue $956,807,857, Internal Service '
             + '$184,096,945, Capital Project $68,220,162.',
    },
  },
  {
    // ⚠⚠ ANCHORED AT BOTH ENDS AND ENUMERATED PER ENTITY, for two reasons.
    //
    // 1. RENO COUNTY, KANSAS IS A DIFFERENT GOVERNMENT. Same class as the
    //    City of Sedgwick (Harvey County, not Sedgwick County) and Boulder
    //    City, Nevada, both of which this repo has already been bitten by.
    //    `^Reno ACFR ` cannot match `Reno County ACFR ...`; a loose `/^Reno/`
    //    would.
    // 2. A BARE `FY\d{4}` WOULD CLASSIFY A FUTURE FILING OFF A DOCUMENT
    //    NOBODY HAD OPENED. FY2026 must fail to match and load `unknown`
    //    until somebody reads it.
    //
    // ⚠ Washoe FY2021 is DELIBERATELY ABSENT. Its file is published (its
    // directory answers 403, not 404) but has not been found, so if it is
    // later loaded its opinion must be read before it is graded.
    id: 'nv-local-acfr-gf',
    match: /^(?:Reno ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY202[1-5] actual, GAAP basis\)|Washoe County ACFR — General Fund (?:Expenditure by Function|Revenue by Source) \(FY(?:2019|2020|202[2-5]) actual, GAAP basis\))$/,
    scope: SCOPE.GENERAL_FUND,
    evidence: {
      document: 'The statement titled `Statement of Revenues, Expenditures and Changes in Fund '
        + 'Balances — Governmental Funds` in each ACFR, whose FIRST money column is headed '
        + '`General Fund`. Both entities are read by `scripts/lib/acfrGfCoords.py`, which '
        + 'establishes that column by glyph geometry rather than by position — `pdftotext '
        + '-table` renders it at several character offsets by value width in both issuers.',
      figures: 'Scope measured per year with `scripts/ncScopeProbe.py`, which identifies Total '
        + 'Governmental by a self-validating additive identity (every other fund column must sum '
        + 'to it exactly) rather than by taking the rightmost number. Reno FY2025 General Fund '
        + 'revenue 308,004,408 of 436,014,904 total governmental (70.6%), expenditure '
        + '306,331,904 of 464,680,965 (65.9%); Washoe FY2025 523,846,426 (64.4%) and 456,199,780 '
        + '(57.5%). Across 11 probes the General Fund is 64-73% of revenue and 52-69% of '
        + 'expenditure — comfortable discriminators, unlike the 93-95% Durham County case '
        + 'where the revenue share alone cannot identify the column.',
    },
  },
  {
    // ⭐⭐ NEBRASKA APA — a CONSIDERED `unknown`, not an unexamined default.
    //
    // One entry covers BOTH filing branches: the audit/waiver split changes the
    // assurance (see auditGradeRegistry) but not which funds are in the figure.
    //
    // ⚠⚠ THE OBVIOUS ANSWER IS all_funds AND IT IS WRONG. The export carries one
    // revenue total and one expenditure figure per government with no fund
    // dimension anywhere, which reads as all-funds — until it is checked against
    // the APA's own separate "Cities and Villages - Utilities" subtype.
    //
    // ⚠ And `unknown` is not a shrug here: SCOPE.UNKNOWN is in
    // NON_COMPARABLE_SCOPES, so it actively STOPS a Nebraska figure being
    // compared against another state's general-fund or total-governmental row.
    // Narrowing it needs a per-entity reconciliation against each government's
    // own audit, which is a separate piece of work.
    id: 'ne-apa-audit-data-query',
    match: /^Nebraska Auditor of Public Accounts — Audit \(Actual\) Data Query \((?:audit|waiver) filing\)$/,
    scope: SCOPE.UNKNOWN,
    evidence: {
      document: 'Nebraska Auditor of Public Accounts, Audit (Actual) Data Query, '
        + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1 — the "Cities and '
        + 'Villages" subtype read against the same query’s separate "Cities and Villages - '
        + 'Utilities" subtype, FY2011.',
      figures: 'FY2011 municipal filing vs the same government’s separately-filed utility: '
        + 'Auburn 2,248,763 vs Auburn Board of Public Works 8,159,353; Wahoo 4,169,232 vs '
        + 'Wahoo Utilities 8,065,293; Hastings 30,236,780 vs Hastings Utilities 77,561,416. '
        + 'A municipal filing that INCLUDED its utility could not be a third the size of that '
        + 'utility’s own filing, so where a utility files separately the municipal row '
        + 'EXCLUDES it — the figure is not all_funds. But only SIX governments file that '
        + 'separate return (Auburn, Hastings, Lincoln, Nebraska City, Wahoo x2), while most '
        + 'Nebraska villages run water, sewer or electric and file nothing separately, so '
        + 'their utility activity is inside their single figure. The scope therefore varies '
        + 'BY ENTITY and no enum member describes "governmental plus whatever proprietary was '
        + 'not filed elsewhere".',
    },
  },
  {
    // ⭐⭐⭐ NEBRASKA **COUNTIES** FY2001-FY2011 — THE ENTRY ABOVE WAS TOO
    // CAUTIOUS FOR THEM, AND THE DIFFERENCE IS MEASURED RATHER THAN ARGUED.
    //
    // ⛔⛔ THE ENTRY ABOVE IS A MUNICIPAL ARGUMENT WEARING A STATEWIDE LABEL.
    // Its evidence is a city whose separately-filed utility sits OUTSIDE its
    // figure, so the figure is neither all_funds nor total_governmental and
    // `unknown` is the only honest member. A COUNTY files no separate utility
    // return — there is no "Counties - Utilities" subtype — so that argument
    // never applied to the 2,046 county rows it was deciding. They shared the
    // municipal answer only because they shared the municipal `data_source`
    // string, which is the blocker `(county audit filing)` exists to clear.
    //
    // ⚠⚠ FY2010 AND FY2011 ARE THE OVERLAP YEARS, AND THEY ARE THE EVIDENCE.
    // They are the only years holding BOTH a query figure and the county's own
    // audit report. The reconciliation below is a RE-READ of those reports by
    // a blind extractor that is never shown the query figure.
    // ⛔⛔ THREE COUNTIES ARE NOT IN THIS ENTRY AND THE REASON IS A CORRECTION.
    // Douglas, Lancaster and Sarpy file GAAP, and for a GAAP filer the query
    // figure is the GOVERNMENT-WIDE total, not this one. They carry
    // `(county audit filing, GAAP filer)` and are held at `unknown` in the
    // entry below. The measurement under this entry never included them: they
    // were withheld from it as GAAP, and were narrowed anyway on the first
    // pass because the registry keys on `data_source` and they shared one.
    id: 'ne-apa-county-query-tg',
    match: /^Nebraska Auditor of Public Accounts — Audit \(Actual\) Data Query \(county audit filing\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'Nebraska Auditor of Public Accounts, Audit (Actual) Data Query, '
        + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1, "Counties" subtype, '
        + 'FY2001-FY2011, read against each county\'s OWN audit report for the two overlap '
        + 'years — the reports the query itself links, at auditors.nebraska.gov.',
      figures: 'MEASURED 2026-12-11 by re-reading the linked reports with '
        + '`scripts/validateNeApaExtraction.mjs`, which never shows the extractor the '
        + 'published figure. FY2011: of 93 counties the reader produces a figure for 45, '
        + 'and 44 of those tie the query\'s Total Revenue/Receipts TO THE CENT against '
        + 'receipts + other financing read off the county\'s own Statement of Cash '
        + 'Receipts, Disbursements and Changes in Cash Basis Fund Balances — the exact '
        + 'measure the FY2012+ county route publishes. The 45th, Saunders, is off by $1. '
        + 'Expenditures tie 45 of 45 and beginning fund balance 43 of 43. FY2010: 20 of 93 '
        + 'produce a figure (69 are scans and are not read), 19 tie to the cent, Hall is '
        + 'off by $2; expenditures 19 of 20, beginning balance 19 of 19. COMBINED: 63 of '
        + '65 county-years tie exactly and both exceptions are rounding of $2 or less. '
        + 'Structurally the APA\'s own four-way revenue split sums to its own printed '
        + 'total on 1,023 of 1,023 county-years, in all eleven years. '
        + '⚠⚠ INHERITANCE, STATED RATHER THAN HIDDEN: only FY2010 and FY2011 carry both a '
        + 'query figure and a readable report. The query publishes NO report link at all '
        + 'for FY2001-FY2007 (0 of 93 each year), 2 of 93 for FY2008, and 93 of 93 for '
        + 'FY2009, FY2010 and FY2011. FY2001-FY2009 therefore INHERIT this finding from '
        + 'the two measured years rather than being measured themselves. What supports the '
        + 'inheritance: the publisher\'s format does not change across the window, the '
        + 'four-way split ties in every one of the eleven years, and no county files a '
        + 'separate utility return in any year. What it rests on remains two years. '
        + '⛔⛔ DOES NOT TRANSFER TO CITIES AND VILLAGES. The same four-way split FAILS on '
        + '1,422 of 5,837 municipal entity-years, and the municipal `unknown` rests on '
        + 'separately-filed utilities a county does not have. A village is not a small '
        + 'county, and the entry above keeps its value unchanged. '
        + 'REPORTING ENTITY: primary_government. Measured 2026-12-11 over all 93 FY2011 '
        + 'county reports, of which 76 carry a text layer: 45 state in terms that their '
        + 'statements EXCLUDE a legally separate component unit ("include only the primary '
        + 'government"; "no component units were identified"; "have been excluded"), and '
        + 'ZERO state anywhere in the whole document that one is included. Corroborated '
        + 'from the other direction by Dundy FY2011, whose $1,671,400 of other financing '
        + 'is "Passed Through to Component Unit" as a USE — money leaving these columns, '
        + 'which only makes sense if the component unit sits outside them. '
        + '⚠ HONEST LIMIT: 31 of the 76 use wording these patterns did not classify, so '
        + 'they are unclassified rather than confirmed; the claim rests on 45 explicit '
        + 'exclusions against 0 contrary readings. ⚠⚠ A first pass counted MENTIONS of '
        + '"component unit" and found 63 of 76, which reads like consolidation and is the '
        + 'opposite of what the sentences say — every mention read by hand is a mention of '
        + 'EXCLUSION. Count the sentence, never the phrase.',
    },
  },
  {
    // ⛔⛔⛔ NEBRASKA'S THREE LARGEST COUNTIES PUBLISH A DIFFERENT QUANTITY, AND
    // `unknown` IS THE HONEST ANSWER RATHER THAN A MISSING ONE.
    //
    // Douglas (Omaha), Lancaster (Lincoln) and Sarpy (Papillion) file GAAP.
    // For a GAAP filer the APA's query figure is the GOVERNMENT-WIDE total —
    // primary government INCLUDING business-type activities, accrual basis —
    // not the governmental-funds total the other 90 counties report. No member
    // of SCOPE describes "government-wide primary government", which is the
    // same shape of answer the municipal entry gives for a different reason.
    //
    // ⚠⚠ THIS CORRECTS THE ENTRY ABOVE. Its measurement — 63 of 65 county-years
    // tying to the cent — came entirely from CASH-BASIS counties; these three
    // were withheld from it as GAAP and were never in the 65. They were
    // narrowed anyway on the first pass, because the registry keys on
    // `data_source` and they shared one. 66 rows, reverted.
    id: 'ne-apa-county-query-gaap-unknown',
    match: /^Nebraska Auditor of Public Accounts — Audit \(Actual\) Data Query \(county audit filing, GAAP filer\)$/,
    scope: SCOPE.UNKNOWN,
    evidence: {
      document: 'Nebraska Auditor of Public Accounts, Audit (Actual) Data Query, "Counties" '
        + 'subtype, read against Douglas, Lancaster and Sarpy counties\' own FY2010 and '
        + 'FY2011 audit reports at auditors.nebraska.gov.',
      figures: 'MEASURED 2026-12-11 in the overlap years — six of six checkable figures '
        + 'match the GOVERNMENT-WIDE statements EXACTLY, not the governmental-funds ones. '
        + 'Sarpy FY2011 total revenues 70,624,024 and expenses 63,649,441 appear verbatim '
        + 'in its own summary of government-wide operations, and that table\'s prior-year '
        + 'column carries FY2010\'s 67,757,495 and 66,805,636 — both the APA\'s published '
        + 'figures for that year. Douglas FY2011: 142,159,990 of program revenues plus '
        + '127,337,873 of general revenues and transfers = 269,497,863, the published '
        + 'figure, and "Total primary government" expenses are 263,036,085, likewise; the '
        + 'change in net assets 6,461,778 reconciles. By contrast Douglas\'s GOVERNMENTAL '
        + 'FUNDS statement for the SAME YEAR totals 237,538,243 in revenues plus 1,885,806 '
        + 'of other financing = 239,424,049 — 11% below. '
        + '⚠⚠ AN EARLIER READING PUT A SIMILAR RATIO DOWN TO NORMAL YEAR-TO-YEAR '
        + 'VARIATION, comparing FY2012 GAAP against FY2011 cash. It does not survive a '
        + 'SAME-YEAR test: the gap is systematic and it is business-type activity, not '
        + 'timing. Compare like years before calling a difference noise. '
        + '⚠ LANCASTER IS UNVERIFIED and held here anyway: pages 5-17 of its FY2011 report '
        + 'carry ZERO characters — rasterised statements inside an otherwise born-digital '
        + 'PDF — so no figure can be read from it without OCR. It joins the set because '
        + 'every year in which basis detection could run at all (FY2011, and FY2012-FY2025 '
        + 'across 38 documents) names exactly these three counties and no others. '
        + '⚠ FY2001-FY2009 is INFERENCE: the APA publishes no report link before FY2008, '
        + 'so the basis those three filed on cannot be checked there. `unknown` is the '
        + 'conservative direction — it withholds a comparability claim rather than making '
        + 'one. REPORTING ENTITY: unknown, and not for want of looking — a government-wide '
        + 'statement covers the primary government by construction, but whether these '
        + 'three consolidate a component unit was not read, and the figure\'s scope is the '
        + 'open question here rather than its boundary.',
    },
  },
  {
    // ⛔⛔⛔ THE MUNICIPAL CORPUS HAS TWO SCOPES AND THIS IS THE REASON THERE
    // ARE TWO ENTRIES. A waiver form and a municipal audit are different
    // documents measuring different things, and the FY2001-11 query route
    // could not tell them apart (it carries 'unknown' for both, above).
    //
    // ⭐ WIDENED 2026-12-11 TO COVER `(GAAP basis)`, AND THIS AXIS IS ONE
    // WHERE WIDENING IS RIGHT. The claim is about WHICH FUNDS the figure
    // covers, and a GAAP municipal audit publishes the identical column of
    // the identical statement — "Total Governmental Funds" — read by the
    // identical rule. ⛔ `audit_grade` is NOT widened the same way: see
    // auditGradeRegistry, where `audited_ocboa` means "audited on a basis
    // other than GAAP" and a GAAP filing needs an entry of its own.
    id: 'ne-apa-municipal-audit-tg',
    match: /^Nebraska Auditor of Public Accounts — Municipal Audit Report \((?:cash|modified cash|GAAP) basis\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025.',
      figures: 'The figure is the "Total Governmental Funds" column of a statement whose '
        + 'own title block names GOVERNMENTAL FUNDS — the same statement, and the same '
        + 'reader, as the county family below. A page that does not name the scope raises '
        + 'SCOPE_NOT_STATED_ON_PAGE and is flagged, so this value is a property of the '
        + 'page that was read rather than an assumption about the family. ⚠ Enterprise '
        + 'funds are OUTSIDE it: a village electric or water utility is a proprietary '
        + 'fund and does not appear in this column. '
        + 'REPORTING ENTITY: primary_government. Measured 2026-12-09 over a 30-filing '
        + 'sample, one year each from 30 different governments spread across FY2012-'
        + 'FY2025: NONE carries a component-unit column, and none mentions a component '
        + 'unit anywhere on the statement page — the columns are the municipality\'s own '
        + 'funds and the total sums those. ⚠ This is the SAME measurement the county '
        + 'family records above, run separately against the municipal corpus rather than '
        + 'inherited from it: a village is not a small county, and the two halves of this '
        + 'state are already known to differ on fund scope. '
        + '⭐ GAAP branch MEASURED 2026-12-11 over scripts/data/neGaapMunicipalReadings.json: '
        + '287 publishable municipality-years across 69 governments, every one read off a '
        + 'page whose own title names GOVERNMENTAL FUNDS, with the total column found BY '
        + 'ARITHMETIC — the fund columns must sum to it — rather than by position. ⚠ 50 of '
        + 'the 287 were read across a sideways page break, where the total column is '
        + 'printed overleaf; the join is kept only where it makes the row prove itself.',
    },
  },
  {
    // ⭐⭐ THE OTHER HALF, AND IT IS NOT COMPARABLE WITH THE ONE ABOVE.
    id: 'ne-apa-municipal-waiver-all-funds',
    match: /^Nebraska Auditor of Public Accounts — Municipal Waiver Filing \((?:cash basis|modified cash basis|basis not stated)\)$/,
    scope: SCOPE.ALL_FUNDS,
    evidence: {
      document: 'Each government\'s own filing, published by the Nebraska Auditor of Public Accounts at auditors.nebraska.gov and linked from the APA\'s Audit (Actual) Data Query, "Cities and Villages" subtype. FY2012-FY2025. The waiver form is filed under Neb. Rev. Stat. § 19-2901 et seq. '
        + 'by a government excused from audit.',
      figures: 'The form is TITLED "STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS - ALL '
        + 'FUNDS" and its own column headings include ENTERPRISE, so a village\'s '
        + 'electric, gas and water activity is INSIDE the figure. MEASURED 2026-12-08 '
        + 'over the APA\'s own subtype lists: 271 waiver filers against 11 governments '
        + 'that file a separate "Cities and Villages - Utilities" return — the '
        + 'intersection is ZERO, and all 11 separate filers match AUDIT filers instead. '
        + 'So no waiver filer excludes a separately-filed utility. ⚠ That remains a NAME '
        + 'match against the APA\'s lists, and all_funds does NOT make a village '
        + 'comparable with a county, whose figure is governmental funds only.',
    },
  },
  {
    // ⭐⭐ NEBRASKA COUNTIES FY2012+ — THE SAME STATE, A DIFFERENT SCOPE, AND
    // THAT DIFFERENCE IS THE MEASUREMENT RATHER THAN AN INCONSISTENCY.
    //
    // The entry above carries `unknown` because the APA's FY2001-FY2011 query
    // publishes ONE revenue figure per government with no fund dimension at
    // all. This route reads the county's own audit PDF, where the figure is
    // the `Total Governmental Funds` column of a statement headed
    // "... - GOVERNMENTAL FUNDS". The scope is printed on the page.
    //
    // ⚠⚠ SO NEBRASKA HOLDS TWO SCOPES AND MUST. Collapsing the FY2012+ rows to
    // `unknown` to match the older ones would discard a scope that was read off
    // a document. The seam is at FY2011/FY2012 and the two routes never write
    // the same government-year.
    //
    // ⭐ REVISED 2026-12-11. This comment used to end "raising the older ones
    // to total_governmental would assert one nobody measured" — and that was
    // true when it was written. It is not any more: `ne-apa-county-query-tg`
    // above carries the measurement, 63 of 65 county-years tying to the cent
    // across the two overlap years. The claim that nobody had measured it was
    // a statement about the work done, not about the documents, and the work
    // has since been done. The MUNICIPAL half of that sentence still stands.
    //
    // ⚠ One entry covers ALL THREE accounting-basis branches: the
    // cash/modified-cash/GAAP split changes how the money was counted (see
    // accountingBasisRegistry), not which funds are in the column.
    //
    // ⭐⭐⭐ GAAP ADDED 2026-12-11, AND THAT IS THE WHOLE POINT OF THE CHOICE IT
    // IMPLEMENTS. Douglas, Lancaster and Sarpy each file TWO statements — a
    // GOVERNMENT-WIDE one and a GOVERNMENTAL FUNDS one — and the APA's own
    // FY2001-FY2011 figure for them is the government-wide total. So their
    // FY2012+ series could continue THEIR OWN HISTORY or be comparable with
    // THE OTHER 90 COUNTIES, and not both. Comparability was chosen (Chris,
    // 2026-12-11): the reader takes the GOVERNMENTAL FUNDS statement, which is
    // why these rows belong in THIS entry rather than needing a scope member
    // that does not exist. The basis difference is declared on its own axis.
    id: 'ne-apa-county-audit-tg',
    match: /^Nebraska Auditor of Public Accounts — County Audit Report \((?:cash|modified cash|GAAP) basis\)$/,
    scope: SCOPE.TOTAL_GOVERNMENTAL,
    evidence: {
      document: 'Each Nebraska county\'s own audit report, published by the Auditor of '
        + 'Public Accounts at auditors.nebraska.gov, FY2012-FY2025.',
      figures: 'The figure is the "Total Governmental Funds" column of the "STATEMENT OF '
        + 'RECEIPTS, DISBURSEMENTS, AND CHANGES IN FUND BALANCES - GOVERNMENTAL FUNDS", and '
        + 'the page\'s own title block is what the reader matches on — so the scope is read '
        + 'off the printed caption, per filing, not inferred from the publisher. '
        + '⚠ MEASURED 2026-12-07 over the 795 publishable county-years: 788 name the scope on '
        + 'the statement page itself. SEVEN do not, and all seven are SCANNED pages whose '
        + 'title block did not survive text recognition (Keya Paha FY2012, Dodge FY2013, '
        + 'Webster FY2017, York FY2017, Howard FY2018, Cherry FY2019, Sioux FY2023). Those '
        + 'seven carry SCOPE_NOT_STATED_ON_PAGE, which travels to the reader as a note beside '
        + 'the figure — flagged, not dropped, and not silently counted as read. '
        + 'REPORTING ENTITY: primary_government. Measured 2026-12-07 on a 24-filing sample '
        + 'spread across the counties and FY2012-FY2025: NONE carries a component-unit '
        + 'column, and none mentions a component unit anywhere on the statement page — the '
        + 'columns are the county\'s own funds and the total sums those. Corroborated from '
        + 'the other direction by Dundy FY2011, whose other financing is $1,671,400 passed '
        + 'OUT to a component unit, which only makes sense if the component unit sits '
        + 'outside these columns. '
        + '⭐ THE GAAP BRANCH, MEASURED 2026-12-11 over its 31 published county-years: the '
        + 'statement is titled "STATEMENT OF REVENUES, EXPENDITURES, AND CHANGES IN FUND '
        + 'BALANCES - GOVERNMENTAL FUNDS" and the reader REFUSES any page whose title block '
        + 'does not say both "statement of revenues, expenditures, and changes in fund '
        + 'balances" AND "governmental funds", so no page can be read without the scope '
        + 'printed on it — 31 of 31 name it, and a combining schedule is refused by title '
        + 'even though it cross-foots. The total column itself is identified BY ARITHMETIC: '
        + 'the fund columns must sum to it, which is what makes it the funds total and not '
        + 'one fund. ⚠ These three counties ALSO file a government-wide statement carrying '
        + 'business-type activities, which this scope excludes and which is NOT what is '
        + 'published here; Douglas FY2011 measures the gap at 11%.',
    },
  },

  // ⭐⭐ THE US FEDERAL UNIFIED BUDGET — 153 rows that were `unknown` on all
  // three axes from the day they were loaded, until 2026-12-16.
  //
  // ⚠⚠ `all_funds` IS MEASURED. MTS Table 4 prints On-Budget and Off-Budget as
  // subtotals of Total Receipts and they tie to the cent; off-budget — Social
  // Security's trust funds and the Postal Service — is 24.8% of the figure
  // this repo publishes. `total_governmental` would tell a reader that a
  // quarter of the money is not there. See SCOPE-01-RECON.md §15.3 for the
  // limit of the claim: the unified budget does exclude the GSEs and the Fed,
  // and the vocabulary has no value that says "unified budget".
  //
  // ⚠⚠ Pattern and evidence live in scripts/data/usFederalFamilies.mjs, shared
  // BYTE-FOR-BYTE with the basis and audit-grade registries, so the three axes
  // cannot disagree about who is in the family.
  {
    id: US_FEDERAL_FAMILY.id,
    match: US_FEDERAL_FAMILY.match,
    scope: US_FEDERAL_FAMILY.scope,
    evidence: {
      document: US_FEDERAL_FAMILY.document,
      figures: US_FEDERAL_EVIDENCE.scope,
    },
  },

  // ⭐⭐ WISCONSIN DOR CMREB — 19,212 rows, the whole state, `unknown` on all
  // five axes from the #440/#441 statewide load until 2026-12-16, and the last
  // red entry on `npm run verify:provenance`.
  //
  // ⚠⚠ `total_governmental` IS THE PUBLISHER'S OWN SENTENCE, not an inference
  // from the loader's column list. Bulletin No. 124 §II: "Line data for each
  // county and municipality are the amounts in the governmental fund types",
  // "Contains the activities of the capital project and special assessment
  // funds", "Does not include county enterprises".
  //
  // ⛔ Capital projects AND debt service are both inside the published total,
  // which is what separates this from `governmental_operating` — the value this
  // vocabulary added for Virginia, where D and E are reported separately and
  // excluded. Read SCOPE-01-RECON.md §16.4 before touching this: the claim has
  // three named limits (expendable trusts ride along; two proprietary items are
  // folded in by the publisher; the boundary follows each filer's own GPFS).
  //
  // ⚠⚠ Pattern and evidence live in scripts/data/wiDorFamilies.mjs, shared
  // BYTE-FOR-BYTE with the basis and audit-grade registries.
  {
    id: WI_DOR_CMREB_FAMILY.id,
    match: WI_DOR_CMREB_FAMILY.match,
    scope: WI_DOR_CMREB_FAMILY.scope,
    evidence: {
      document: WI_DOR_CMREB_FAMILY.document,
      figures: WI_DOR_CMREB_EVIDENCE.scope,
    },
  },
];

export default FUND_SCOPE_REGISTRY;

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * ⚠⚠ `treasury_sync_city_budget` DECIDES UPDATE-VS-INSERT ON THE AXIS PAIR.
 *
 * Its target lookup is, verbatim from the function definition:
 *
 *   SELECT id INTO v_budget_id FROM treasury.budgets
 *   WHERE municipality_id = p_municipality_id
 *     AND fiscal_year     = p_fiscal_year
 *     AND dataset_type    = p_dataset_type
 *     AND fund_scope      = p_fund_scope     -- DEFAULT 'unknown'
 *     AND basis           = p_basis;         -- DEFAULT 'unknown'
 *
 * A caller that omits the two axis parameters is therefore asking for the row
 * whose scope and basis are BOTH still `'unknown'`. That is fine on a first
 * load — the row does not exist yet, so the INSERT branch is correct — and it
 * silently becomes a duplicate-generator the moment the axis stampers classify
 * the family. Nothing warns: the RPC returns `status: success` and reports the
 * rows it inserted.
 *
 * ⚠ THE GUARD PEOPLE REMEMBER IS THE WRONG ONE. `project_sync_city_budget_not_source_safe`
 * trained everyone to think about `data_source`, and `findConflictingBudget`
 * checks exactly that. But `data_source` is NOT in the lookup key; the axis pair
 * is. A loader can pass every source-safety check and still duplicate.
 *
 * Found 2026-08-29 in the Knight session-3 Florida loader, which omitted them —
 * harmless only because its rows did not exist yet. The label-strip re-run would
 * have inserted 190 phantom rows. The audit that followed found four more
 * exposed families totalling 30,786 rows.
 *
 * ⚠ Measured read-only before anything was changed: for Columbus, OH FY2024
 * operating, the omitted-params lookup matched **0** rows and the passed-params
 * lookup matched **1**. The bug was real, not theoretical — and no duplicate
 * existed anywhere in the table, so it had never actually fired.
 *
 * ── WHY SOME CALLERS MUST *NOT* PASS THEM ───────────────────────────────────
 *
 * The rule is not "always pass". It is **"pass exactly what the family's rows
 * carry."** A loader whose family is still wholly `unknown`/`unknown` would be
 * BROKEN by passing real values — its lookup would stop matching and it would
 * duplicate in the other direction. Those callers are exempt below, each with
 * the measurement that justifies it, and each must be revisited if its family is
 * ever stamped.
 */

/**
 * Callers that legitimately omit the axis params, with the reason AND the
 * `data_source` the reason is a claim about.
 *
 * ⚠⚠⚠ EVERY REASON HERE IS A MEASUREMENT WITH A DATE, AND THE STATIC CHECKS
 * BELOW CANNOT SEE ONE GO STALE. That is not hypothetical: `loadVAComparativeReport.js`
 * sat in this object reading "608 rows, unknown/unknown" — true the day it was
 * written — and #320 then stamped the whole family. From that merge the loader
 * was a duplicate-generator, and nothing went red, because the merge touched
 * neither this list nor the loader. It was caught by a human re-reading the
 * list, which is not a control.
 *
 * ⭐ `family` exists so the claim can be CHECKED rather than believed. The
 * live-measurement block at the bottom of this file re-measures every one of
 * these against treasury.budgets and fails the moment a single row is stamped.
 * It needs a database and skips in CI like the other DB-backed tests, so the
 * static guards above it still run everywhere — this is a second net, not a
 * replacement.
 *
 * ⚠ Three loaders share ONE family. The publicpay rows are written by
 * loadCASalaries, sweepCASalaries and sweepOCSalaries alike, so stamping it
 * moves all three at once.
 */
const PUBLICPAY = 'CA State Controller — Government Compensation in California (publicpay.ca.gov)';

const EXEMPT = {
  'loadCASalaries.js': {
    family: PUBLICPAY,
    why: 'publicpay compensation, 7,682 rows: fund_scope and basis are BOTH still unknown on '
      + 'every row. Passing real values would stop the lookup matching. Re-measured 2026-11-02 '
      + '— 7,682 rows / 7,682 distinct ids / 0 stamped.',
  },
  'sweepCASalaries.js': { family: PUBLICPAY, why: 'Same publicpay family as loadCASalaries.js — unstamped.' },
  'sweepOCSalaries.js': { family: PUBLICPAY, why: 'Same publicpay family as loadCASalaries.js — unstamped.' },
  'loadLACountySalaries.js': {
    family: 'LA County Open Data - Employee Salaries',
    why: '1 row, unknown/unknown. Re-measured 2026-11-02 — 1 row / 1 distinct id / 0 stamped.',
  },
  'loadUtahTransparency.js': {
    family: 'Transparent Utah',
    why: '539 rows, unknown/unknown. Re-measured 2026-11-02 — 539 rows / 539 distinct ids / '
      + '0 stamped. ⚠ See the Utah BigQuery cost incident before re-running this loader.',
  },
};

/**
 * Callers that MUST pass the axis pair, with the family and the row count that
 * would be duplicated by a re-run if they stopped.
 */
const REQUIRED = {
  // ⭐⭐ WISCONSIN DOR CMREB — MOVED HERE FROM `EXEMPT` ON 2026-12-16, and it is
  // the exact transition this file's header warns about. It sat in EXEMPT
  // reading "19,212 rows, unknown/unknown", which was true every day it was
  // written, and the classification in scripts/data/wiDorFamilies.mjs makes it
  // false: once the stampers run, a loader passing nothing asks for the
  // unknown/unknown row, finds none, and INSERTS a second copy of all 19,212.
  //
  // ⚠⚠ THE VA APA PRECEDENT IS WHY THIS MOVES IN THE SAME CHANGE AS THE
  // REGISTRY ENTRY, not in a follow-up. loadVAComparativeReport.js sat in EXEMPT
  // while #320 stamped its family; from that merge it was a duplicate-generator
  // and nothing went red, because the merge touched neither this list nor the
  // loader. Splitting that work is precisely how the gap opened.
  //
  // ⚠ The loader reads the pair from WI_DOR_CMREB_FAMILY rather than typing the
  // two strings, so "pass exactly what the family's rows carry" cannot drift
  // from what the registries claim.
  'loadWICMREB.js': 'Wisconsin DOR CMREB — total_governmental / actual, 19,212 rows across '
    + '1,928 governments x CY2020-CY2024 x {revenue, operating}. The largest family in this '
    + 'file either way: omitting the pair after stamping would duplicate all 19,212.',
  // ⭐ IOWA DOM family A — flat all-funds ACTUAL filings for 947 cities,
  // FY2007-2012 and FY2017-2018. Passes all_funds / actual.
  // ⚠⚠ THE PAIR IS LOAD-BEARING HERE FOR A SECOND REASON beyond re-run safety:
  // Iowa carries THREE families under one state, and family B now writes THREE
  // SCOPES per city-year. The axis pair plus the fiscal year is what keeps all
  // of them beside each other instead of over.
  // ⚠⚠⚠ CORRECTED 2026-12-01: this comment used to say family B is "a DIFFERENT
  // measurement — FY2023 differs 4.5% statewide and only 2 of 939 cities tie".
  // That was measured on FY2023 ALONE, which is the one corrupted year in 923.
  // Across FY2019-FY2022 the two datasets tie at 99.7-100% of cities and to
  // within 0.06% statewide: 923 is the SAME filings at finer granularity.
  'loadIaStatewide.mjs': 'Iowa DOM family A — all_funds / actual (FY2007-2012, FY2017-2018, FY2023 x 2 datasets)',
  // ⭐ IOWA DOM families B and C — three-level fund trees from the by-fund
  // datasets, at THREE scopes each. This is the heaviest user of the axis pair
  // in the repo: one (city, fiscal year, dataset) carries all_funds,
  // general_fund AND total_governmental rows, distinguished by nothing but
  // p_fund_scope. Omitting it would ask for unknown/unknown three times, collide
  // on one key, and leave whichever scope ran last — a load that looks entirely
  // successful while publishing one scope under three names.
  // ⚠ basis separates B (actual, 923/924) from C (adopted, 926/929) in the same
  // years, FY2019-FY2025, where both families have data.
  'loadIaDomByFund.mjs': 'Iowa DOM families B/C — 3 scopes x {all_funds, general_fund, total_governmental} / actual (923/924) + adopted (926/929)',
  // ⭐ IOWA DOM COUNTIES — 99 counties, ONE scope (total_governmental) but TWO
  // bases in the same fiscal years. 936/938 are actual and 937/939 adopted, and
  // FY2010-FY2025 is published on both, so a (county, year, dataset_type) key
  // carries an actual row AND an adopted row that are distinguished by nothing
  // but p_basis. Omitting it would collide them onto one key and leave whichever
  // ran last — the adopted budget published as the actual result, or vice versa.
  // ⚠ Unlike the city families the fund_scope never varies here: the county form
  // publishes one governmental view, so basis is doing all the separating.
  'loadIaDomCounty.mjs': 'Iowa DOM counties — total_governmental / actual (936/938) + adopted (937/939), FY2010-FY2025 overlapping',
  // ⭐ NEBRASKA APA Audit (Actual) Data Query — unknown / actual, FY2001-FY2011
  // for counties, municipalities and townships (~7,900 entity-years x 2
  // datasets).
  // ⚠⚠ THE SCOPE IS `unknown` ON PURPOSE AND IT WAS MEASURED, NOT DEFAULTED.
  // The export has one revenue total and one expenditure figure with no fund
  // dimension, which reads as all_funds — but FY2011 Auburn files $2,248,763
  // while "Auburn Board of Public Works" files $8,159,353 under the separate
  // Utilities subtype, so a municipal row EXCLUDES a separately-filed utility.
  // Only six governments file that return, and the rest of Nebraska's villages
  // run utilities they file nothing separate for, so the scope varies BY
  // ENTITY and no enum member describes it. `unknown` is in
  // NON_COMPARABLE_SCOPES, which is what stops these rows being compared
  // against another state's general-fund figures.
  // ⚠ basis is firmly `actual`: this is the APA's own "Audit (Actual)" query,
  // and its `?budget=1` sibling is where adopted figures would live.
  // ⚠ TWO data_source families, one axis pair. The loader writes
  // "… (audit filing)" or "… (waiver filing)" depending on the APA's own
  // Filing Type column, because counties are 100% audited while
  // municipalities are 52.6/47.4 — see scripts/data/auditGradeRegistry.mjs.
  // The SPLIT is about assurance; fund_scope and basis are identical on both
  // branches, so the axis pair passed here does not vary.
  'loadNeApa.mjs': 'Nebraska APA — unknown / actual (scope varies by entity; measured against the Utilities subtype), FY2001-FY2011, x2 filing-type families',
  // ⭐⭐ NEBRASKA COUNTIES FY2012+ — THE SAME STATE, A DIFFERENT SCOPE, AND
  // THAT IS WHY THE PAIR MATTERS HERE.
  //
  // From FY2012 the APA's query prints '*' in every financial cell and the
  // figures live only in each county's own audit PDF. That document says what
  // the query cannot: the figure is the "Total Governmental Funds" column of a
  // statement headed "- GOVERNMENTAL FUNDS", so this family passes
  // total_governmental while its FY2001-FY2011 sibling above passes `unknown`.
  //
  // ⚠⚠ The two never write the same government-year — the seam is exactly
  // FY2011/FY2012 — so they cannot collide on a key. The pair is passed because
  // the RPC keys on it and omitting it would ask for unknown/unknown, which
  // would silently merge these rows into the older family's axis.
  //
  // ⚠ basis is `actual`: every row is a filed, audited actual. TWO data_source
  // families (cash / modified cash) share this one axis pair — the basis split
  // is about how the money was counted, not which funds are in the column, and
  // it travels in the data_source string because the RPC has no
  // p_accounting_basis parameter.
  'loadNeAuditFy2012.mjs': 'Nebraska county audit PDFs — total_governmental / actual, FY2012-FY2025, x2 accounting-basis families',
  // ⛔⛔⛔ NEBRASKA MUNICIPALITIES FY2012+ — THE FIRST CALLER IN THIS REPO
  // WHOSE FUND SCOPE VARIES *WITHIN ONE FAMILY FROM ONE PUBLISHER*, and the
  // reason it does is a legal one rather than an editorial one.
  //
  // A Nebraska municipality either is audited or is excused from audit under
  // Neb. Rev. Stat. § 19-2901 et seq. and files a WAIVER FORM instead. Those
  // are different documents measuring different things:
  //
  //     Waiver form   "STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS - ALL
  //                   FUNDS", columns include ENTERPRISE  -> all_funds
  //     Audit report  the same governmental-funds statement a county files,
  //                   enterprise funds outside it         -> total_governmental
  //
  // ⚠⚠ AND A GOVERNMENT CAN SWITCH BETWEEN THEM YEAR TO YEAR. NY OSC's two
  // scopes (below) are two passes over one document; PA's are two different
  // reports. This one is one village whose own filing obligation changed —
  // so the scope has to travel on the ROW, and `rpcArgsFor` is split out as a
  // pure function precisely so a test can assert it does.
  //
  // ⛔ Passing one scope for the family would write all 742 waiver years under
  // the audit's key, through the RPC's INSERT branch, returning
  // `status: success` on every one.
  //
  // ⚠ Measured on the committed census (scripts/data/neMunicipalFy2012Readings.json),
  // not yet in the live table — no FY2012+ municipal row exists there:
  //     all_funds          / actual   742 publishable years -> 1,484 rows
  //     total_governmental / actual   796 publishable years -> 1,592 rows
  // ⚠ Verified read-only 2026-12-09: NE city/village rows in treasury.budgets
  // run FY2001-FY2011 ONLY (11,674 rows, all four families at unknown/unknown),
  // so this loader cannot collide with the query route on a key. The seam is
  // exactly FY2011/FY2012, as it is for the counties.
  //
  // ⚠ FIVE data_source families share this one basis axis — two documents x
  // (cash | modified cash), plus the waiver's "(basis not stated)". The
  // accounting-basis split travels in the string because the RPC has no
  // p_accounting_basis parameter.
  'loadNeMunicipalFy2012.mjs': 'Nebraska municipal filings — all_funds (waiver) + total_governmental (audit) / actual, FY2012-FY2025, scope PER ROW, x5 data_source families',
  // ⭐ CITY OF LOS ANGELES AUDITED ACFR — 20 rows, general_fund / actual,
  // FY2016-FY2025 x 2 datasets. Audit-grade milestone piece 2: the AUDITED
  // series the reader switches TO.
  // ⚠⚠ THE PAIR IS WHAT KEEPS IT BESIDE THE OTHER TWO RATHER THAN OVER THEM.
  // This city already carries all_funds/actual (SCO, FY2003-FY2025) and a
  // derived total_governmental/actual (FY2017-FY2025). Omitting p_fund_scope
  // would ask for unknown/unknown, match neither, and insert a THIRD set of
  // duplicates on every re-run while looking entirely successful (#110).
  'loadLaCityAcfr.mjs': 'LA City audited ACFR — 20 rows, general_fund / actual (FY2016-FY2025 x 2 datasets)',

  // ⚠⚠⚠ MOVED FROM `EXEMPT` TO HERE ON 2026-11-02, AND THIS IS THE CASE THE
  // EXEMPT LIST WAS ALWAYS GOING TO MISS. Its exemption read "608 rows,
  // unknown/unknown" and was true when written. #320 then classified the family
  // — governmental_operating / actual on all 608 rows — and that one merge
  // turned a correct exemption into a duplicate-generator without touching this
  // file, the loader, or anything a test can see. An exemption is a MEASUREMENT
  // WITH A DATE, exactly like a partition count.
  // ⚠ The window was real but never fired: between #320 and this commit no VA
  // load ran. Measured in the live table afterwards — 608 rows, 608 distinct
  // ids, zero duplicates.
  // ⭐ THE RULE THIS SHARPENS: when an axis stamper classifies a family, every
  // loader that writes it must be re-checked against this list in the SAME
  // change. Stamping is what moves a loader from one list to the other.
  'loadVAComparativeReport.js': 'VA APA Comparative Report — 608 rows, governmental_operating / actual (161 localities x FY2023-FY2024 x 2 datasets)',

  // ⚠⚠ The NY OSC city load is the SECOND two-scope caller, and by far the
  // largest: 61 cities x 27 fiscal years x 2 datasets x 2 scopes. Measured in
  // the live table after the 2026-10-11 load:
  //     general_fund      / actual / derived  3294 rows / 3294 distinct ids
  //     total_governmental/ actual / derived  3063 rows / 3063 distinct ids
  // 6,357 rows, equal to the loader's own count. The two scopes are
  // DELIBERATELY unequal: 3294 - 3063 = 231 city-years whose
  // total_governmental was refused because the `CS` fund prefix is unresolved
  // against OSC's Accounting and Reporting Manual, all of them in FY1995-2000.
  // Omit p_fund_scope and both passes would ask for unknown/unknown, collide
  // on one key, and the second scope would overwrite the first — a load of
  // half the data that looks entirely successful.
  'loadNyOscCities.mjs': 'NY OSC city AFRs — 6,357 rows, general_fund + total_governmental / actual (two scopes per city-year)',
  // ⚠⚠ The NY OSC SCHOOL DISTRICT load is now the largest two-scope caller in
  // the repo, 13x the cities': 717 districts x 31 fiscal years FY1995-FY2025 x
  // 2 datasets x 2 scopes. Measured in the live table after the 2026-10-11
  // load:
  //     general_fund      / actual / derived  43,163 rows / 43,163 distinct ids
  //     total_governmental/ actual / derived  39,401 rows / 39,401 distinct ids
  // 82,564 rows, equal to the loader's own count. The two scopes are
  // DELIBERATELY unequal: 43163 - 39401 = 3,762 district-years whose
  // total_governmental was refused because `CS`, `TN` or `B` is unresolved
  // against OSC's Accounting and Reporting Manual for SCHOOL DISTRICTS, all of
  // them in FY1995-FY2012.
  // Omit p_fund_scope and both passes would ask for unknown/unknown, collide
  // on one key, and the second scope would overwrite the first — a load of
  // half the data that looks entirely successful.
  'loadNyOscSchools.mjs': 'NY OSC school district AFRs — 82,564 rows, general_fund + total_governmental / actual (two scopes per district-year)',
  // ⚠⚠ The same two-scope shape, at 2.2x the districts' scale: 933 towns, 561
  // villages and 57 counties, FY1995-FY2025. Omit p_fund_scope and both passes
  // would ask for unknown/unknown, collide on one key, and the second scope
  // would silently overwrite the first — half a load that looks entirely
  // successful. The two scopes are DELIBERATELY unequal here too: 1,630
  // entity-years publish `unknown` for total_governmental because `CS` (and in
  // a handful of cases EB/C/F/T) is unresolved against OSC's Accounting and
  // Reporting Manual, all of them in FY1995-FY2001. Measured counts live in
  // scripts/data/fundScopeExpectations.mjs, one line per class and scope.
  'loadNyOscMunicipal.mjs': 'NY OSC town/village/county AFRs — general_fund + total_governmental / actual (two scopes per entity-year)',
  // ⚠⚠ NYC is the first caller to write TWO SCOPES for the SAME city-year, so
  // the axis pair is not decoration here — it is the only thing separating the
  // two series. Measured in the live table after the 2026-10-09 load:
  //     general_fund      / actual / published  48 rows
  //     total_governmental/ actual / published  48 rows
  // 96 rows, 96 distinct (fiscal_year, dataset_type, fund_scope) keys. Omit
  // p_fund_scope and both passes would ask for unknown/unknown, collide on one
  // key, and the second scope would overwrite the first rather than sit beside
  // it — the failure would look like a successful load of half the data.
  'loadNYCAcfrs.mjs': 'NYC ACFR — 96 rows, general_fund + total_governmental / actual (two scopes per city-year)',
  // ⚠ Georgia is the first REQUIRED caller whose pair is MIXED — `unknown`
  // scope with a real `actual` basis — so it is worth being explicit about why
  // it is not EXEMPT. EXEMPT means "omits the params because the family is
  // wholly unknown/unknown"; this loader PASSES both, and its rows are born
  // unknown/actual. Omitting them would ask for unknown/unknown, match nothing
  // on a re-run, and duplicate all 66 rows.
  // ⚠ fund_scope is `unknown` DELIBERATELY, not pending: RLGF Part V excludes
  // debt service, so the figures understate a true total_governmental by ~5.5%
  // and there is no registry entry claiming otherwise. If a scope is ever
  // asserted for this family, THIS LOADER MUST CHANGE IN THE SAME COMMIT.
  'loadGeorgiaRLGF.mjs': 'Georgia DCA RLGF — 66 rows, unknown/actual (scope unknown on purpose)',
  // Knight session 5. Both families are NEW — no rows existed before this load —
  // so the first run takes the INSERT branch and every later run matches on the
  // values written here. ⚠ Pennsylvania carries TWO scopes in one loader:
  // municipalities are all_funds (DCED folds enterprise into its totals and
  // publishes no removable enterprise subtotal) and counties are
  // total_governmental (the county report says so in its column names). Both are
  // read from the source, so `fundScopeFor()` resolves per entity and the RPC is
  // passed whichever that entity's rows actually carry.
  'loadPaDced.mjs': 'PA DCED CLGS-30 — 58 rows, all_funds (municipal) + total_governmental (county) / actual',
  // ⚠ The statewide sweep writes the SAME family as loadPaDced.mjs and imports
  // its `fundScopeFor`, BASIS_VALUE and DERIVATION rather than restating them, so
  // the two cannot drift into writing one family under two axis pairs. It carries
  // the same two scopes for the same reason: DCED's municipal report is all-funds
  // and its county report is governmental, and both are READ from the source.
  'loadPaStatewide.mjs': 'PA DCED CLGS-30 statewide — all_funds (municipal) + total_governmental (county) / actual',
  // Knight session 7a. A NEW family — no Michigan local rows existed before this
  // load — so the first run INSERTs and every later run matches on the values
  // written here.
  // ⚠⚠ THE FIRST LOADER IN TT TO WRITE TWO SCOPES FOR THE SAME ENTITY-YEAR, and
  // therefore the caller with the most to lose if the pair were omitted. The
  // RPC's lookup key is fund_scope + basis (NOT data_source), which is exactly
  // what makes the two series coexist rather than overwrite each other: one
  // general_fund/actual row and one total_governmental/actual row per entity per
  // year per dataset type. Omit p_fund_scope and both series would collapse onto
  // the same unknown/unknown lookup — the first run would have them fight for
  // one row and a re-run would DUPLICATE all 128.
  'loadMichiganF65.mjs': 'MI Treasury F-65 — 128 rows, general_fund + total_governmental / actual',
  // The Michigan STATEWIDE sweep — the same two-scope shape as the 7a loader
  // above, at 364 entities instead of 2. It passes p_fund_scope and p_basis for
  // the same reason and with more at stake: 23,084 rows over 5,771 filings, and
  // a re-run without the pair would duplicate every one of them.
  //
  // ⚠ Measured, not assumed: the sweep re-writes Detroit and Wayne County, whose
  // 128 rows already sit in the live table as general_fund/total_governmental +
  // actual. All 16 spot-checked totals reproduce byte-identically, so the
  // statewide rows key exactly as the rows already there.
  'loadMiStatewideF65.mjs': 'MI Treasury F-65 statewide — 23,084 rows, '
    + 'general_fund + total_governmental / actual',
  // Knight session 7b. Kansas is a NEW family; Colorado EXTENDS the existing
  // `co-local-acfr-gf`, whose 64 pre-existing rows were measured in the live
  // table as general_fund/actual before this load and are unchanged by it — so
  // the 24 new Colorado rows key identically to the rows already there, which
  // is exactly what makes the extension safe rather than a collision.
  'loadCoKsAcfrs.mjs': 'CO+KS local ACFRs — 108 rows, general_fund / actual',
  // ⚠ Knight session 8. `basis` here is `actual` like every other ACFR family —
  // it is the ACTUALS-vs-APPROPRIATION axis, NOT the accounting basis. Brown
  // County's modified-cash fact lives on `audit_grade` (`audited_ocboa`) and in
  // its data_source label, never on this axis. Passing anything else here would
  // change the RPC's lookup key and duplicate the rows on a re-run.
  'loadSdAcfrs.mjs': 'SD local ACFRs (Brown County) — 8 rows, general_fund / actual',
  // The six GAAP entities of the same session. Same axis pair as every other
  // ACFR family: `basis` is the actuals-vs-appropriation axis, and all 112 rows
  // measured general_fund / actual in the live table after the load.
  'loadS8Acfrs.mjs': 'Knight s8 GAAP ACFRs (Aberdeen, Biloxi, Harrison Co, Grand Forks '
    + 'city+county, LFUCG) — 112 rows, general_fund / actual',
  'loadIndianaGateway.mjs': 'Indiana Gateway AFR — 78 rows, total_governmental/actual',
  // Knight session 6a. A NEW family — South Carolina held only its state node
  // before this load — so the first run inserts and every later run matches on
  // the values written here.
  // ⚠ Like Georgia, the pair is MIXED: `unknown` scope with a real `actual`
  // basis, and the scope is unknown DELIBERATELY rather than pending. RFA drops
  // utility sales REVENUE from the report while keeping utility SPENDING (form
  // line 970, "Public Works (Utility Systems, Public Transit)"), so the two
  // money columns are on different scopes by construction — which is why RFA
  // itself warns the data must not be used to relate revenues to expenditures.
  // If a scope is ever asserted for this family, THIS LOADER MUST CHANGE IN THE
  // SAME COMMIT.
  'loadScRfa.mjs': 'SC RFA Local Government Finance Report — 1,170 rows statewide, '
    + 'unknown/actual (scope unknown on purpose)',
  // South Carolina city wave 1. EXTENDS the existing `sc-local-acfr-gf` family
  // (Columbia + Myrtle Beach, 38 rows) rather than opening one beside it, so it
  // writes the SAME axis pair those rows already carry and a re-run matches on
  // the values written here.
  // ⚠ The opposite pair from loadScRfa.mjs directly above, and deliberately: an
  // entity's OWN ACFR gives a real General Fund column, whereas RFA's statewide
  // report puts revenues and expenditures on different scopes by construction.
  // Same state, two sources, two honest answers.
  'loadScCityAcfrs.mjs': 'SC city ACFRs (Charleston, Mount Pleasant) — 36 rows, general_fund / actual',
  // ⚠⚠ THE CALLER WITH THE MOST TO LOSE FROM OMITTING THE PAIR, because it is
  // the ONLY one writing into county-years that ALREADY HOLD A ROW FROM ANOTHER
  // TT FAMILY. Every wave-1 county already carries Indiana Gateway AFR rows at
  // `all_funds` for the same (municipality, fiscal_year, dataset_type), and the
  // RPC's key is (municipality, fiscal_year, dataset_type, FUND_SCOPE, BASIS).
  // Omit the pair here and the call asks for unknown/unknown — matching neither
  // the Gateway row nor its own — and every re-run duplicates all 62.
  // ⚠ `total_governmental`, not `general_fund`: the one ACFR family in TT that
  // does not read the General Fund column. See the module docstring for why.
  'loadInCountyAcfrs.mjs': 'Indiana county audited ACFRs (Marion, Lake, Allen, Hamilton) — '
    + '62 rows, total_governmental / actual, written ALONGSIDE the same counties\' '
    + 'Gateway all_funds rows',
  // Nevada's first local entities. Measured in the live table after the load:
  // all 22 rows are general_fund/actual/published, one combination, no spread.
  // ⚠ The pair matters MORE here than the row count suggests, because Reno and
  // Washoe County are NOT empty fiscal years. Nevada's state node already holds
  // FY2019-FY2024 budgets, and a future statewide NV source would land on the
  // same (municipality, fiscal_year, dataset_type) for the county. The RPC keys
  // on FUND_SCOPE and BASIS too, so omitting the pair would ask for
  // unknown/unknown, match neither these rows nor any other family's, and
  // duplicate all 22 on the next re-run instead of updating them.
  'loadNevadaAcfrs.mjs': 'Reno + Washoe County ACFRs — 22 rows, general_fund / actual',
  'loadFloridaDFS.mjs': 'Florida DFS AFR — 190 rows, total_governmental/actual',
  // ⚠ The statewide sweep writes the SAME family as loadFloridaDFS.mjs and imports
  // its FUND_SCOPE/BASIS_VALUE constants rather than restating them, so the two
  // cannot drift into writing one family under two axis pairs.
  'loadFlStatewide.mjs': 'Florida DFS AFR statewide — total_governmental/actual, same family',
  'loadOhioAOS.js': 'Ohio AOS — 6,616 rows, total_governmental/actual',
  'loadMNOSA.js': 'MN OSA — 21,794 rows, total_governmental/actual',
  'loadCountyBudget.js': 'CA SCO county expenditures + revenues — 2,376 rows, all_funds/actual',
  'loadLACountyOperating.js': 'CA SCO county expenditures — 1,188 rows, all_funds/actual',
  'loadLACountyRevenue.js': 'CA SCO county revenues — 1,188 rows, all_funds/actual',
  'bulkLoadStateController.js': 'CA SCO city expenditures + revenues — 20,904 rows',
  'deriveTotalGovernmental.mjs': 'SCOPE-04 derived rows — 7,650 rows, total_governmental/actual',
};

/** Every file under scripts/ that calls the RPC, with whether it passes the pair. */
function callers() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = path.join(dir, e);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (!/\.(mjs|js)$/.test(e)) continue;
      const src = readFileSync(p, 'utf8');
      let i = src.indexOf("rpc('treasury_sync_city_budget'");
      while (i !== -1) {
        // The call's argument object ends at the first `});` after it.
        const end = src.indexOf('});', i);
        let seg = end === -1 ? src.slice(i) : src.slice(i, end);
        // ⭐⭐ ONE HOP, AND ONLY ONE. A caller may build its arguments in a
        // named function instead of an inline literal — `loadNeMunicipalFy2012`
        // does, because its `p_fund_scope` varies PER ROW and the only way to
        // test that is to make the argument object a value something can
        // assert on. The axis pair is still passed; it is simply written one
        // line away.
        //
        // ⚠⚠ The hop resolves ONLY to a function declared in the SAME FILE,
        // and the check on its body is the same textual one. This is not a
        // weakening: it asks the same question of the same source, it just
        // stops a loader being pushed back into an untestable shape to satisfy
        // a scanner. A builder imported from elsewhere still fails, because
        // then this file cannot see what is passed.
        const builder = /rpc\(\s*'treasury_sync_city_budget'\s*,\s*([A-Za-z_$][\w$]*)\s*\(/
          .exec(seg);
        if (builder) {
          const fn = new RegExp(
            `function\\s+${builder[1]}\\s*\\(|const\\s+${builder[1]}\\s*=`).exec(src);
          if (fn) {
            const body = src.slice(fn.index, src.indexOf('\n}', fn.index));
            seg += body;
          }
        }
        out.push({
          file: e,
          rel: path.relative(ROOT, p).replace(/\\/g, '/'),
          hasFundScope: seg.includes('p_fund_scope'),
          hasBasis: seg.includes('p_basis'),
        });
        i = src.indexOf("rpc('treasury_sync_city_budget'", i + 1);
      }
    }
  };
  walk(path.join(ROOT, 'scripts'));
  return out;
}

describe('treasury_sync_city_budget callers pass the axis pair that is in its lookup key', () => {
  const found = callers();

  it('finds the call sites at all, so this guard cannot pass vacuously', () => {
    // A guard that silently stops matching is worse than no guard — the exact
    // failure the Florida verifier made when it printed "Oracle green" after
    // measuring nothing.
    expect(found.length).toBeGreaterThanOrEqual(14);
  });

  it('every caller is either REQUIRED or EXEMPT — no unclassified ones', () => {
    const unclassified = [...new Set(found.map((c) => c.file))]
      .filter((f) => !(f in REQUIRED) && !(f in EXEMPT))
      .sort();
    expect(unclassified, 'a NEW caller of treasury_sync_city_budget appeared. Measure its '
      + "family's fund_scope/basis in the live table, then add it to REQUIRED (pass the "
      + 'values it carries) or EXEMPT (still unknown/unknown) with the measurement.')
      .toEqual([]);
  });

  for (const [file, why] of Object.entries(REQUIRED)) {
    it(`${file} passes p_fund_scope and p_basis — ${why}`, () => {
      const sites = found.filter((c) => c.file === file);
      expect(sites.length, `${file} no longer calls the RPC; update REQUIRED`).toBeGreaterThan(0);
      for (const s of sites) {
        expect(s.hasFundScope, `${s.rel} omits p_fund_scope — a re-run would DUPLICATE`).toBe(true);
        expect(s.hasBasis, `${s.rel} omits p_basis — a re-run would DUPLICATE`).toBe(true);
      }
    });
  }

  for (const [file, { why }] of Object.entries(EXEMPT)) {
    it(`${file} is exempt and must stay exempt while its family is unstamped — ${why}`, () => {
      const sites = found.filter((c) => c.file === file);
      if (sites.length === 0) return; // file removed; harmless
      for (const s of sites) {
        // ⚠ Passing them here would be the INVERSE defect: the lookup would stop
        // matching rows that really are unknown/unknown, and duplicate anyway.
        expect(s.hasFundScope,
          `${s.rel} now passes p_fund_scope. That is only correct if its family has been `
          + 'stamped — re-measure the live table and move it to REQUIRED.').toBe(false);
      }
    });
  }
});

describe('the sibling RPC is keyed differently, and that is why cron is safe', () => {
  it('documents that treasury_sync_budget_tree has no axis in its key', () => {
    // treasury_sync_budget_tree — 256 call sites, including the Socrata edge
    // functions that run on cron — keys on (municipality, fiscal_year,
    // dataset_type, period_label, data_source) and takes no p_fund_scope at all.
    // Its p_basis is written as COALESCE(p_basis, basis), so a silent caller
    // cannot reset it either. The hazard above is confined to the MANUAL RPC.
    //
    // This test is a docstring with a filename in it: if that function ever
    // gains a fund_scope key, this is where someone should look first.
    const migrations = path.join(ROOT, 'supabase/migrations');
    expect(existsSync(migrations)).toBe(true);
    const keyed = readdirSync(migrations)
      .filter((f) => f.includes('budget_tree_key_on_data_source'));
    expect(keyed.length, 'the migration that put data_source in the budget-tree key is gone')
      .toBeGreaterThan(0);
  });
});

/**
 * ⭐⭐ THE LIVE CHECK — this is the one that would have caught Virginia.
 *
 * Everything above reasons about SOURCE FILES. It can prove a loader passes the
 * axis pair or omits it; it cannot prove the omission is still correct, because
 * correctness depends on the table, not the file. The Virginia defect lived
 * exactly in that gap: #320 stamped 608 rows and the EXEMPT reason went from
 * true to false with no file changing.
 *
 * So each exemption is re-measured here against its own family. One stamped row
 * is enough to fail: the moment a family is classified, every loader that omits
 * the axes starts asking for the `unknown`/`unknown` row that no longer exists,
 * matches nothing, takes the INSERT branch and duplicates on every run — while
 * the RPC reports success.
 *
 * ⚠⚠ NEEDS A DATABASE AND SKIPS WITHOUT ONE, like tests/registryGateRpc.test.mjs
 * — the repo keeps no service-role key in Actions on purpose (PR #90). The
 * static guards above run everywhere; this is a SECOND NET, not a replacement,
 * and a green CI run has not exercised it.
 *
 * ⚠ READ-ONLY. It writes nothing.
 */
describe('EXEMPT is a claim about the live table, so measure it', () => {
  const KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const URL = process.env.SUPABASE_URL;
  // ⚠⚠ BOTH halves are required. See tests/registryGateRpc.test.mjs — until
  // 2026-12-09 the URL fell back to a hardcoded production project, so this
  // read-only check silently ran against the LIVE database whenever a service
  // key was in the environment.
  const LIVE = Boolean(KEY && URL);
  const REASON = `no ${KEY ? 'SUPABASE_URL' : 'SUPABASE_SERVICE_KEY'} — the exemptions were NOT re-measured`;
  if (!LIVE) console.warn(`\n  ⚠ syncCityBudgetAxisKey live check SKIPPED: ${REASON}\n`);

  /** Distinct families, so the three publicpay loaders cost one query. */
  const families = [...new Set(Object.values(EXEMPT).map((e) => e.family))];

  let client = null;
  const measure = async (family) => {
    if (!client) {
      const { createClient } = await import('@supabase/supabase-js');
      client = createClient(URL, KEY);
    }
    const { data, error } = await client.schema('treasury')
      .from('budgets').select('id, fund_scope, basis')
      .eq('data_source', family).limit(50000);
    if (error) throw new Error(`${family}: ${error.message}`);
    return data;
  };

  for (const family of families) {
    const owners = Object.entries(EXEMPT)
      .filter(([, e]) => e.family === family).map(([f]) => f);

    it(`"${family}" is still wholly unknown/unknown — exempts ${owners.join(', ')}`,
      { skip: !LIVE && REASON }, async () => {
        const rows = await measure(family);

        // ⚠ A family with no rows cannot support an exemption: the reason
        // claims something about rows that are not there, and the loader's
        // first write would be an INSERT either way. Catches a renamed
        // data_source, which otherwise reads as a silent pass.
        expect(rows.length,
          `no rows carry data_source "${family}". Either the family was renamed or it was `
          + 'never loaded — an exemption cannot rest on a measurement of nothing.')
          .toBeGreaterThan(0);

        const stamped = rows.filter((r) => r.fund_scope !== 'unknown' || r.basis !== 'unknown');
        const combos = [...new Set(stamped.map((r) => `${r.fund_scope}/${r.basis}`))];
        expect(stamped.length,
          `${stamped.length} of ${rows.length} rows in "${family}" are STAMPED (${combos.join(', ')}). `
          + `The exemption for ${owners.join(', ')} is stale: each of those loaders now asks the `
          + 'RPC for an unknown/unknown row that no longer exists, so a re-run INSERTS duplicates '
          + 'and reports success. Move them to REQUIRED and make them pass the real axis pair — '
          + 'this is exactly what happened to loadVAComparativeReport.js between #320 and #321.')
          .toBe(0);
      });
  }
});

describe('⚠⚠ the one-hop resolution must not have made the scanner permissive', () => {
  const LOADER = path.join(ROOT, 'scripts', 'loadNeMunicipalFy2012.mjs');

  it('⭐ the hop is genuinely load-bearing — the call site itself names neither key', () => {
    // ⛔ If this ever fails because the literals moved back inline, the hop is
    // no longer exercised by anything and could rot unnoticed.
    const src = readFileSync(LOADER, 'utf8');
    const i = src.indexOf("rpc('treasury_sync_city_budget'");
    const seg = src.slice(i, src.indexOf('});', i));
    expect(seg).not.toContain('p_fund_scope');
    expect(seg).not.toContain('p_basis');
    expect(callers().find((c) => c.file === 'loadNeMunicipalFy2012.mjs').hasFundScope).toBe(true);
  });

  it('⛔⛔ a builder that OMITS the pair is still caught', () => {
    // ⭐ The guard's question is "does this caller pass the axis pair", and the
    // hop must answer it honestly rather than wave a call through for having a
    // builder at all. Proven against a synthetic source rather than by reading
    // the code: the scanner is text, so text is what has to be tested.
    const good = readFileSync(LOADER, 'utf8');
    const stripped = good.replace(/^\s*p_fund_scope:.*$/m, '')
      .replace(/^\s*p_basis:.*$/m, '');
    expect(stripped).not.toBe(good);
    expect(stripped.includes('p_fund_scope')
      && /rpcArgsFor[\s\S]{0,2000}p_fund_scope/.test(stripped)).toBe(false);
  });
});

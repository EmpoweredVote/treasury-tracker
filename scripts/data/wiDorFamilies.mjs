/**
 * The Wisconsin DOR CMREB family, for all three provenance axes.
 *
 * NO SHEBANG — data module under scripts/data/.
 *
 * ⛔⛔ EVERY WISCONSIN BUDGET THIS REPO PUBLISHES WAS `unknown` ON ALL FIVE AXES
 * UNTIL 2026-12-16. 19,212 rows, CY2020–CY2024, 1,928 governments — 190 cities,
 * 417 villages, 1,249 towns and 72 counties, i.e. the whole state. The family
 * was loaded by #440 (the 679 non-town governments) and #441 (the towns) before
 * any registry covered it, and it has been the LAST red entry on
 * `npm run verify:provenance` ever since:
 *
 *     ❌ WORSE  Wisconsin DOR County and Municipal Revenues and Expenditures
 *               (unaudited MFR): unregistered 20 → 19,212
 *
 * ⭐ It is the largest single-string family in the table, and unlike the federal
 * job (#493) it carried NO citation debt: all 19,212 rows were already cited
 * when this classification began. The reconciliation is Task 16 of
 * docs/superpowers/plans/SCOPE-01-RECON.md; read it before changing anything here.
 *
 * ⚠⚠ ONE PATTERN, THREE AXES, DEFINED ONCE — the Iowa DOM and US federal
 * precedent. Three hand-copied regexes are three chances for the axes to
 * disagree about who is in the family, and the axes disagreeing is not a
 * failure any gate reports.
 *
 * ⚠ The pattern is ANCHORED AND EXACT, because the family is exactly one
 * string. Measured in the live table 2026-12-16: `data_source LIKE 'Wisconsin%'`
 * returns that one string and nothing else, on 19,212 of 19,212 rows. If
 * `DATA_SOURCE_NAME` in scripts/loadWICMREB.js is ever edited, this entry stops
 * matching and the write gate refuses the load — which is the correct direction
 * to fail.
 */

import { SCOPE } from '../lib/fundScope.mjs';
import { BASIS, AUDIT_GRADE } from '../lib/budgetAxes.mjs';

/** Shared across the fund-scope, basis and audit-grade registries. */
export const WI_DOR_CMREB_FAMILY = Object.freeze({
  id: 'wi-dor-cmreb',

  // ⚠ Must stay byte-identical to `DATA_SOURCE_NAME` in scripts/loadWICMREB.js.
  // A test asserts the two agree, by importing both.
  match: /^Wisconsin DOR County and Municipal Revenues and Expenditures \(unaudited MFR\)$/,

  /** ── fund_scope ────────────────────────────────────────────────────────
   * ⭐⭐ THE PUBLISHER SAYS IT IN ONE SENTENCE, AND THE WORKBOOK PROVES IT.
   *
   * Bulletin No. 124 §II "Data Details" opens:
   *
   *     "Line data for each county and municipality are the amounts in the
   *      governmental fund types"
   *
   * and the two clauses under it fix both edges of the claim:
   *
   *     "» Contains the activities of the capital project and special
   *        assessment funds"
   *     "» Does not include county enterprises"
   *
   * ⛔ THAT RULES OUT `governmental_operating`, which exists in this vocabulary
   * for the Virginia APA shape — general-government OPERATING activity with
   * capital projects and debt service reported SEPARATELY and excluded. Here
   * capital projects are explicitly IN, and so is debt service: the workbook's
   * `Sub-total Expenditure` is `Sub-total Operation and Capital Expenditure`
   * plus `Total Debt Service`, which ties on every row of every sheet.
   *
   * ⭐ And the form instructions name the member funds, so the claim is not an
   * inference from the bulletin's shorthand. Form C/CT §IV.A and Form A §IV.A
   * list the governmental fund types as General, Special Revenue, Debt Service
   * and Capital Projects (plus Expendable Trust), against §IV.B's proprietary
   * types — Enterprise, Internal Service and Non-expendable Trust.
   *
   * ⚠ `total_governmental` is the best honest fit, NOT a claim of a clean GASB
   * boundary. Three limits are recorded in SCOPE-01-RECON §16.4 and none of them
   * is reachable from the data:
   *   1. EXPENDABLE TRUST FUNDS ride along. The form's own total is "the sum of
   *      all governmental fund types AND EXPENDABLE TRUST FUNDS", and expendable
   *      trusts are fiduciary under GASB 34, not governmental.
   *   2. TWO PROPRIETARY ITEMS ARE FOLDED IN BY THE PUBLISHER: "General property
   *      taxes collected for proprietary fund types and the activities of the
   *      county highway department internal service fund — are part of the
   *      governmental fund type data in this bulletin".
   *   3. THE BOUNDARY IS EACH GOVERNMENT'S OWN. Filers "must report activities in
   *      the same fund types that they are reported on the general purpose
   *      financial statements", and the bulletin warns that "some municipal and
   *      county officials treat these activities as proprietary fund types.
   *      Others may treat these activities as part of their governmental fund
   *      types."
   * The vocabulary has no value that says any of this, and of the five it has,
   * `total_governmental` is the only one that does not actively mislead.
   */
  scope: SCOPE.TOTAL_GOVERNMENTAL,

  /** ── basis ─────────────────────────────────────────────────────────────
   * ⚠ CHECKED RATHER THAN ASSUMED. The MFR has no budget, estimate or adopted
   * column anywhere in either form — "budget" appears in the 2025 Form C/CT
   * instructions exactly once, inside the definition of the General Government
   * activity line ("budget preparation") and never as a column.
   *
   * What the form reports is a CLOSED CALENDAR YEAR. Its fund-balance statement
   * runs from "fund balances of the governmental fund types … as of January 1"
   * to the same figures "as of December 31", the opening line "auto-fills from
   * prior year Line 151-34000", and the report is filed in the FOLLOWING year
   * (March 31 for populations of 2,500 or less, May 1 otherwise, extended to
   * May 15). A document filed after the year it reports, whose opening balance
   * is last year's closing balance, is an actual.
   */
  basis: BASIS.ACTUAL,

  /** ── audit_grade ───────────────────────────────────────────────────────
   * ⭐ THE BULLETIN DISCLAIMS AUDIT IN THOSE WORDS, in §II:
   *
   *     "CMRE data is unaudited - DOR prepared and released the data per state
   *      law (sec.73.10(2) Wis. Stats.)."
   *
   * That is `self_reported_unaudited` exactly as this vocabulary defines it — "a
   * state agency compiled entity self-reports, or disclaims audit". DOR does
   * both: it compiles the filings, and where one never arrives, §I says "we
   * requested an independent accounting firm to compile the report using the
   * municipality's records" — compiled, still not audited.
   *
   * ⚠ A MINORITY OF FILERS DO ATTACH AN OPINION, AND THE BULLETIN DOES NOT MARK
   * THEM. The 2025 instructions require that "Municipalities of over 25,000 in
   * population … provide an auditor's opinion on whether the information
   * submitted on the report is fairly stated in all material respects in
   * relation to the municipality's audited financial statements." Measured on
   * CMREB2024's own Population column: 81 of 1,921 governments are over that
   * threshold — 46 counties, 32 cities, 3 villages, 4.2% of the fleet.
   *
   * ⛔ That does NOT make those rows `compiled_from_audited`, for the #493
   * reason: we do not load those opinions, the bulletin does not say which rows
   * carry one, and a filer who cannot obtain an opinion by May 15 files an
   * unaudited report and amends by July 31 — so the threshold names who OWES an
   * opinion, not whose published figures carry one. The family value is a floor
   * that is true of all 19,212 rows: DOR compiled self-reports and disclaimed
   * audit over the lot.
   */
  auditGrade: AUDIT_GRADE.SELF_REPORTED_UNAUDITED,

  /** ── ⛔ accounting_basis is DELIBERATELY NOT CLASSIFIED ────────────────
   * Not an oversight, and not the federal family's "no gate named it" shrug.
   * ONE `data_source` STRING COVERS TWO DIFFERENT ANSWERS, and the registries
   * classify by that string:
   *
   *   · COUNTIES (Form A §IV) are flat: "Revenues and expenditures of
   *     governmental funds are recognized using the modified accrual basis of
   *     accounting", and §VIII is headed "... Modified Accrual Basis".
   *   · CITIES, VILLAGES AND TOWNS (Form C/CT §III) choose: "the preparer must
   *     first determine if the local financial records are kept on cash basis
   *     or on modified accrual basis". The form carries BOTH paths — §IX
   *     "Financial Report Reconciliation Cash Basis of Accounting" beside §X
   *     "Statement of Change in Fund Balance – Modified Accrual Basis".
   *
   * So the basis is uniform for 72 governments and per-filer for the other
   * 1,856, and neither the bulletin nor the workbook records which municipality
   * chose which. ⛔ Registering any single value here would dress "nobody could
   * tell" as a classification somebody made — the same reason Nebraska's 1,116
   * waiver rows stay `unknown`. Fixing it means splitting the family or
   * classifying per entity, not picking a value. `transcription` is likewise
   * not classified. See SCOPE-01-RECON.md §16.8.
   */

  document: 'Wisconsin Department of Revenue, "2024 County and Municipal Revenues and '
    + 'Expenditures", Bulletin No. 124, January 2026, §I General Information and §II Data '
    + 'Details (revenue.wi.gov/SLFReportscotvc/cmreb2024.pdf, read 2026-12-16); the same two '
    + 'sections verified word-for-word in the CY2020, CY2022 and CY2023 bulletins. Fund-type '
    + 'definitions and the filing calendar from "2025 Instructions Compiling Financial Report '
    + 'Forms C and CT for Wisconsin Cities, Villages and Towns" (revenue.wi.gov/DORForms/'
    + 'sl-103.pdf) and "... Form A for Wisconsin Counties" (revenue.wi.gov/DORForms/sl-101.pdf), '
    + 'both read 2026-12-16. Reconciliation: docs/superpowers/plans/SCOPE-01-RECON.md Task 16.',
});

/** The figures that actually matched, per axis — what `evidence.figures` carries. */
export const WI_DOR_CMREB_EVIDENCE = Object.freeze({
  scope: 'Bulletin No. 124 §II: "Line data for each county and municipality are the amounts '
    + 'in the governmental fund types", "Contains the activities of the capital project and '
    + 'special assessment funds", "Does not include county enterprises". Proved against the '
    + 'publisher\'s own workbooks, CMREB2020 and CMREB2024, all four sheets, 1,921 and 1,921 '
    + 'governments: Subtotal-General Revenues + Other Financing Sources = Total Revenue and '
    + 'Other Financing Sources on every row, and Sub-total Operation and Capital Expenditure '
    + '+ Total Debt Service = Sub-total Expenditure on every row (0 failures). The trailing '
    + '"Propriety Funds - Revenues/Expenses" columns are OUTSIDE both totals: adding them '
    + 'breaks the tie on every row of every sheet in both years (0 of 1,921 would still tie). '
    + 'They are not small — CY2024 proprietary as a share of the governmental total is 40.9% '
    + 'for cities, 35.7% villages, 24.4% counties, 3.0% towns — so the exclusion is the whole '
    + 'difference between this scope and all_funds. '
    + 'REPORTING ENTITY: UNKNOWN, and knowably so rather than unprobed. Neither 2025 '
    + 'instruction PDF uses the words "component unit", "blended", "discretely presented" or '
    + '"reporting entity" anywhere; the only boundary rule given is that filers "must report '
    + 'activities in the same fund types that they are reported on the general purpose '
    + 'financial statements", which defers to each filer\'s own GPFS and settles nothing about '
    + 'which units are inside it. The one related line points the other way — payments in lieu '
    + 'of taxes received FROM "a public housing authority" are a revenue line, so that '
    + 'authority is outside at least for that purpose. Nothing read establishes the boundary '
    + 'for the fleet.',
  basis: 'Neither 2025 instruction PDF has a budget, estimate or adopted column; "budget" '
    + 'occurs once in Form C/CT, inside the General Government activity definition ("budget '
    + 'preparation"). The report is a closed calendar year: fund balances run "as of January 1" '
    + 'to "as of December 31", the opening line "auto-fills from prior year Line 151-34000", '
    + 'and filing is due the FOLLOWING year (March 31 at 2,500 population or less, May 1 '
    + 'otherwise, extended to May 15). All 19,212 live rows already carry '
    + 'fiscal_year_start_month = 1, consistent with the calendar year.',
  auditGrade: 'Bulletin No. 124 §II states it outright: "CMRE data is unaudited - DOR prepared '
    + 'and released the data per state law (sec.73.10(2) Wis. Stats.)." §I adds that where a '
    + 'filing never arrives, "we requested an independent accounting firm to compile the report '
    + 'using the municipality\'s records" — compiled, not audited. ⚠ The 2025 instructions do '
    + 'require an auditor\'s opinion "in relation to the municipality\'s audited financial '
    + 'statements" from filers over 25,000 population; measured on CMREB2024\'s Population '
    + 'column that is 81 of 1,921 governments (46 counties, 32 cities, 3 villages, 4.2%), and '
    + 'the bulletin does not mark which published rows carry one. This repo does not load those '
    + 'opinions, so the family takes the value that is true of all 19,212 rows.',
});

/**
 * The US federal budget family, for all three provenance axes.
 *
 * NO SHEBANG — data module under scripts/data/.
 *
 * ⛔⛔⛔ EVERY FEDERAL BUDGET THIS REPO PUBLISHES WAS `unknown` ON ALL THREE
 * AXES UNTIL 2026-12-16. 153 rows, FY1976–FY2025 plus the 1976 Transition
 * Quarter, loaded across phases 44 and 49 before the registries covered them
 * and carried as accepted debt in provenanceDebtBaseline.json ever since. The
 * reconciliation is Task 15 of docs/superpowers/plans/SCOPE-01-RECON.md; read
 * it before changing anything here.
 *
 * ⚠⚠ ONE PATTERN, THREE AXES, DEFINED ONCE. This follows the Iowa DOM
 * precedent in fundScopeRegistry.mjs: three hand-copied regexes are three
 * chances for the axes to disagree about who is in the family, and the axes
 * disagreeing is not a failure any gate reports.
 *
 * ⚠ The pattern was measured, not eyeballed. `data_source LIKE 'US Federal %'`
 * returns exactly 153 rows in the live table and every one of them belongs to
 * the US federal entity, so it claims the family and nothing else. The eight
 * name shapes it has to cover are listed in SCOPE-01-RECON.md §15.2 — three of
 * them are the Transition Quarter, whose names carry no `FY####`, which is why
 * the pattern stops after the dataset words and does not try to match a year.
 */

import { SCOPE } from '../lib/fundScope.mjs';
import { BASIS, AUDIT_GRADE } from '../lib/budgetAxes.mjs';

/** Shared across the fund-scope, basis and audit-grade registries. */
export const US_FEDERAL_FAMILY = Object.freeze({
  id: 'us-federal-unified-budget',
  match: /^US Federal (Outlays by (Agency|Function)|Receipts by Source) /,

  /** ── fund_scope ────────────────────────────────────────────────────────
   * ⭐ THE STATEMENT SETTLES THIS ITSELF. MTS Table 4 prints On-Budget and
   * Off-Budget as subtotals of Total Receipts, and they tie to the cent:
   *
   *     Total -- Receipts     5,403,326,758,960.81
   *     Total -- On-Budget    4,061,842,938,507.58
   *     Total -- Off-Budget   1,341,483,820,453.23
   *     on + off              5,403,326,758,960.81   difference -0.00
   *
   * Off-budget is the Social Security trust funds and the Postal Service —
   * ⛔ 24.8% of the figure this repo publishes. `total_governmental` would be
   * telling a reader that a quarter of the money is not there.
   *
   * ⚠ `all_funds` is the best honest fit, NOT a claim that nothing is left
   * out: the unified budget excludes the government-sponsored enterprises and
   * the Federal Reserve. The vocabulary has no "unified budget" value, and of
   * the five it has, this is the only one that does not actively mislead about
   * the trust funds.
   */
  scope: SCOPE.ALL_FUNDS,

  /** ── basis ─────────────────────────────────────────────────────────────
   * ⚠ CHECKED RATHER THAN ASSUMED, because both OMB files carry estimate
   * years in the same sheet as the actuals — the Public Budget Database runs
   * 1962→2031 and Historical Table 2.1 is titled "Receipts by Source:
   * 1934–2031". The loader cannot reach them: loadFederalFunctions.js enforces
   * `--fy must be an integer 1962–2025` in code and refuses FY2026 outright,
   * verified by running it. The MTS has no estimate column at all.
   */
  basis: BASIS.ACTUAL,

  /** ── audit_grade ───────────────────────────────────────────────────────
   * Neither source carries an independent auditor's opinion: the MTS is
   * Treasury's own operating statement, and the OMB files are the Executive
   * Office of the President's own budget records.
   *
   * ⛔⛔ AND THE AUDITED FEDERAL DOCUMENT IS A DIFFERENT ONE. The *Financial
   * Report of the U.S. Government* is audited by GAO, and this repo does not
   * load it. It is accrual-based and reports a different bottom line from the
   * unified budget's cash deficit, so grading these rows on its existence
   * would attach an opinion to figures the opinion was never about.
   * `compiled_from_audited` is wrong for the same reason — nothing here is
   * derived from an audited statement.
   */
  auditGrade: AUDIT_GRADE.SELF_REPORTED_UNAUDITED,

  document: 'Monthly Treasury Statement Table 4 (On-Budget / Off-Budget subtotals of '
    + 'Total Receipts, FY2026 FYTD, api.fiscaldata.treasury.gov, read 2026-12-16); OMB '
    + 'Public Budget Database outlays_fy2027.xlsx and Historical Tables landing page, '
    + 'whitehouse.gov, read 2026-12-16. Reconciliation: '
    + 'docs/superpowers/plans/SCOPE-01-RECON.md Task 15.',
});

/** The figures that actually matched, per axis — what `evidence.figures` carries. */
export const US_FEDERAL_EVIDENCE = Object.freeze({
  scope: 'MTS Table 4, FY2026 fiscal-year-to-date, net of refunds: Total Receipts '
    + '5,403,326,758,960.81 = On-Budget 4,061,842,938,507.58 + Off-Budget '
    + '1,341,483,820,453.23, difference -0.00. Off-budget (Social Security trust funds '
    + 'and the Postal Service) is 24.8% of the published total, so a governmental-funds '
    + 'scope would omit a quarter of the figure.',
  basis: 'Both OMB sources carry estimate years beside the actuals (PBD 1962-2031; '
    + 'Hist 2.1 titled "Receipts by Source: 1934-2031"), and the loader cannot reach '
    + 'them: loadFederalFunctions.js enforces 1962-2025 in code and refuses FY2026 '
    + '("--fy must be an integer 1962-2025"), verified by running it 2026-12-16. The '
    + 'MTS reports a closed period and has no estimate column.',
  auditGrade: 'Neither source carries an auditor\'s opinion. The MTS is Treasury\'s own '
    + 'operating statement; the OMB files are the Executive Office of the President\'s '
    + 'own budget records. The audited federal statements (Financial Report of the U.S. '
    + 'Government, audited by GAO) are a DIFFERENT, accrual-based document that this '
    + 'repo does not load, and whose opinion is not about these figures.',
});

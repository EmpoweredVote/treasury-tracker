/**
 * Nebraska APA FY2012+ MUNICIPAL filings — what is publishable, and how.
 *
 * ⭐⭐ The sibling of `neAuditFy2012Export.mjs`, and deliberately a SEPARATE
 * module rather than a parameterisation of it. The county route may take fund
 * scope, audit grade and the document family as constants for its whole
 * corpus. This one can take NONE of the three, because:
 *
 * ── ⛔⛔⛔ THIS CORPUS HAS TWO HALVES THAT DO NOT PUBLISH THE SAME QUANTITY ──
 *
 *     WAIVER   a form filed INSTEAD of an audit, under Neb. Rev. Stat.
 *              § 19-2901 et seq. Headed "STATEMENT OF CASH RECEIPTS AND
 *              DISBURSEMENTS - ALL FUNDS", and its columns include ENTERPRISE
 *              — the village's electric, gas and water utilities.
 *              => fund_scope ALL_FUNDS, audit grade SELF_REPORTED_UNAUDITED
 *
 *     AUDIT    the same governmental-funds statement a county publishes, with
 *              an independent auditor's opinion — on a cash, modified-cash or
 *              (since 2026-12-11) GAAP basis.
 *              => fund_scope TOTAL_GOVERNMENTAL, audit grade AUDITED_OCBOA,
 *                 or AUDITED_GAAP where the opinion says GAAP. ⛔ The grade
 *                 forks on the BASIS; see `auditGradeFor`.
 *
 * ⚠⚠ Summing or charting those two as one series would mix an electric
 * utility into a general fund. `fundScope.areComparable` requires EQUAL
 * scopes, and every function here carries the scope PER ROW so that rule can
 * do its job downstream.
 *
 * ⚠⚠⚠ AND THE SCOPE IS PART OF THE WRITE KEY. `treasury_sync_city_budget`
 * matches on (municipality_id, fiscal_year, dataset_type, fund_scope, basis).
 * A loader that passed one scope for this family would write every waiver row
 * under the audit's key — silently, through the RPC's INSERT branch, which
 * returns `status: success`. See auto-memory
 * project_sync_city_budget_not_source_safe.
 *
 * ⭐ MEASURED on the committed census: of 1,576 publishable rows, 742 are
 * all-funds waivers and 834 are governmental-funds audits, over 388
 * governments and FY2012-FY2025. No entity-year carries both.
 */
import { ACCOUNTING_BASIS, AUDIT_GRADE, BASIS } from './budgetAxes.mjs';
import { SCOPE } from './fundScope.mjs';

/**
 * ⭐⭐ THE DOCUMENT IS IN THE NAME, AND THE FY2001-11 ROUTE ALREADY DOES THIS.
 *
 * Production carries `... — Audit (Actual) Data Query (audit filing)` and
 * `... (waiver filing)` for FY2001-FY2011, split on this very distinction. The
 * two eras therefore agree about what kind of document a row came from, which
 * is what lets a reader see one government's history without being told two
 * different things about how it was measured.
 *
 * ⚠ The era is NOT in the string. These rows come from the per-entity PDF the
 * APA links, not from the query export, so the base names differ already.
 */
export const AUDIT_SOURCE_BASE =
  'Nebraska Auditor of Public Accounts — Municipal Audit Report';
export const WAIVER_SOURCE_BASE =
  'Nebraska Auditor of Public Accounts — Municipal Waiver Filing';

/**
 * ⚠⚠ TWO ENTRIES AND NOT ONE, for the reason the county registry gives:
 * `accounting_basis` is stamped FROM `data_source`, so a family carrying both
 * bases would have to take a single value for all of them — a false claim
 * about one group or the other. Cash recognises nothing until money moves;
 * "modified cash" in Nebraska means cash plus certificates of deposit
 * maturing beyond 90 days carried at cost.
 */
export const AUDIT_BASIS_BRANCHES = Object.freeze({
  [ACCOUNTING_BASIS.CASH]: 'cash basis',
  [ACCOUNTING_BASIS.MODIFIED_CASH]: 'modified cash basis',
  // ⭐⭐⭐ THE THIRD BRANCH — ADDED 2026-12-11, AND IT REVERSES A REFUSAL.
  //
  // Until today the docblock below read "GAAP filings are refused upstream
  // with their own status", and it was true: `sweepNeMunicipalFy2012.mjs`
  // marks 715 audits `GAAP_BASIS` and never opens them. 115 municipalities
  // sat behind that — Bellevue, Grand Island, Norfolk, Columbus, La Vista,
  // Gretna, Papillion, Beatrice, Blair.
  //
  // ⚠⚠ THE REFUSAL WAS NEVER ABOUT THE DOCUMENT BEING UNREADABLE. It was
  // about publishing a GAAP figure under a label that says cash, which is
  // what a single family carrying both bases would do. A branch of its own
  // fixes that at the source: `accounting_basis` is stamped FROM
  // `data_source`, so the string has to say which statement the figure came
  // from, and now it does.
  //
  // ⛔ This is the municipal half of the same reversal the counties got
  // (#464/#465). The quantity is the SAME governmental-funds measure the
  // cash municipalities publish; only the recognition basis differs, and that
  // difference is declared rather than hidden.
  [ACCOUNTING_BASIS.GAAP]: 'GAAP basis',
});

/**
 * ⭐⭐⭐ THE WAIVER HAS A THIRD BRANCH, AND THE ASYMMETRY IS THE WHOLE POINT.
 *
 * ⚠⚠ Chris's call, 2026-12-09: SPLIT ON THE EVIDENCE.
 *
 * An AUDIT report carries an opinion paragraph that states the basis. One
 * whose basis did not read is a FAILED READ, and `AUDIT_BASIS_BRANCHES` has
 * no `unknown` key, so those 38 rows refuse.
 *
 * A WAIVER form frequently never states a basis at all — `neWaiverForm`
 * raises `basis-not-determinable` for exactly that case, and 558 of 742
 * publishable waivers are in it. There `unknown` is a fact about the
 * DOCUMENT, not about our reading, and refusing would discard three quarters
 * of the waiver corpus for being honestly silent.
 *
 * ⛔⛔ THIS FAMILY IS DELIBERATELY ABSENT FROM `accountingBasisRegistry.mjs`.
 * `stampAccountingBasis` leaves unregistered sources ALONE rather than
 * defaulting them, so these rows keep `accounting_basis = 'unknown'` — which
 * is precisely what the document supports. Registering it with an explicit
 * `unknown` value would dress "nobody could tell" as a classification that
 * somebody made.
 */
export const WAIVER_BASIS_BRANCHES = Object.freeze({
  [ACCOUNTING_BASIS.CASH]: 'cash basis',
  [ACCOUNTING_BASIS.MODIFIED_CASH]: 'modified cash basis',
  [ACCOUNTING_BASIS.UNKNOWN]: 'basis not stated',
});

const FILING = Object.freeze({
  Audit: { base: AUDIT_SOURCE_BASE, branches: AUDIT_BASIS_BRANCHES,
    scope: SCOPE.TOTAL_GOVERNMENTAL, grade: AUDIT_GRADE.AUDITED_OCBOA },
  Waiver: { base: WAIVER_SOURCE_BASE, branches: WAIVER_BASIS_BRANCHES,
    scope: SCOPE.ALL_FUNDS, grade: AUDIT_GRADE.SELF_REPORTED_UNAUDITED },
});

/**
 * ⛔⛔ NO DEFAULT BRANCH. The APA publishes at least one third label
 * ("Attestation Report" appears in a report URL), and sending it to either
 * family would publish a figure under a document nobody chose.
 */
function filingOf(row) {
  const f = FILING[row?.filingType];
  if (!f) {
    throw new Error(
      `${row?.name ?? '?'} FY${row?.fy ?? '?'}: filing type ` +
      `"${row?.filingType}" is not one this route publishes ` +
      `(${Object.keys(FILING).join(', ')}) — refusing to guess.`);
  }
  return f;
}

/**
 * The publisher string for one municipal-year.
 *
 * ⚠⚠ THROWS rather than defaulting, in both directions: an unknown filing
 * type, and a basis the chosen family does not publish. An AUDIT at `unknown`
 * is the failed read described above; a WAIVER at `gaap` is a contradiction,
 * because a waiver form is a state-printed cash schedule with no opinion
 * paragraph to declare a basis in.
 */
export function dataSourceFor(row) {
  const { base, branches } = filingOf(row);
  const branch = branches[row?.accountingBasis];
  if (!branch) {
    throw new Error(
      `${row?.name ?? '?'} FY${row?.fy ?? '?'}: accounting basis ` +
      `"${row?.accountingBasis}" is not one the ${row.filingType} family publishes ` +
      `(${Object.keys(branches).join(', ')}). An audit states its basis in the ` +
      'auditor\'s opinion, so a missing one there is a failed read rather than a ' +
      'silent document — refusing to guess which family this belongs in.');
  }
  return `${base} (${branch})`;
}

/** Every data_source string this loader can write. Used by the never-overwrite guard. */
export const DATA_SOURCE_NAMES = Object.freeze(
  Object.values(FILING).flatMap(
    ({ base, branches }) => Object.values(branches).map((b) => `${base} (${b})`)));

/**
 * ⭐⭐ THE FUND SCOPE, READ OFF THE ROW THE SWEEP ALREADY DECIDED IT ON.
 *
 * ⚠⚠ Deliberately NOT re-derived from the filing type here, though it could
 * be. The sweep records the scope per row; stating it twice would give the
 * same fact two homes, and the one nobody runs would go stale. This asserts
 * the row's value is one this route publishes and otherwise refuses.
 *
 * ⛔ `unknown` is REFUSED rather than passed through. The FY2001-11 rows carry
 * `unknown` legitimately — that export has no fund dimension at all — but a
 * FY2012+ row read off a titled statement either knows its scope or was not
 * read, and loading one at `unknown` would put it under a write key shared
 * with a completely different measurement.
 */
export function fundScopeFor(row) {
  const scope = row?.fundScope;
  const expected = filingOf(row).scope;
  if (scope !== expected) {
    throw new Error(
      `${row?.name ?? '?'} FY${row?.fy ?? '?'}: fund scope "${scope}" is not the ` +
      `"${expected}" a ${row.filingType} publishes. The scope is part of the write ` +
      'key, so a wrong one does not mislabel a row — it writes a second one.');
  }
  return scope;
}

/**
 * ⭐⭐ ASSURANCE — and a waiver must never claim an audit it was excused from.
 *
 * A waiver filing EXISTS because the government was relieved of the duty to be
 * audited. Grading it `audited_*` would assert an independent opinion that
 * nobody ever wrote. `SELF_REPORTED_UNAUDITED` is the honest rung: the figures
 * are the government's own, filed with the state.
 *
 * ⛔⛔⛔ AND THE AUDIT HALF FORKS ON THE **BASIS**, NOT ON THE FILING TYPE.
 *
 * `audited_ocboa` means, in those words, "audited on a basis OTHER THAN
 * GAAP". Returning it for a GAAP audit would not be a loose label — it would
 * assert the one thing the value exists to deny. The three GAAP counties made
 * this mistake nearly reachable in #465: widening the OCBOA registry entry to
 * cover them was the cheapest edit available and it was the wrong one.
 *
 * ⚠ `fund_scope` and `basis` are a different case and are widened rather than
 * forked, because a GAAP municipal audit makes the IDENTICAL claim on both
 * axes: the governmental funds, as actuals.
 */
export function auditGradeFor(row) {
  const { grade } = filingOf(row);
  if (grade === AUDIT_GRADE.AUDITED_OCBOA && row?.accountingBasis === ACCOUNTING_BASIS.GAAP) {
    return AUDIT_GRADE.AUDITED_GAAP;
  }
  return grade;
}

/** The window this route covers. FY2011 and earlier belong to the query route. */
export const FIGURE_YEARS = Object.freeze({ first: 2012, last: 2025 });

/** The committed reading set both the sweep and the loader name. */
export const READINGS_FILE = 'scripts/data/neMunicipalFy2012Readings.json';

/** ⭐ basis = ACTUAL. Every row is a filed actual, never an adopted budget. */
export const NE_MUNICIPAL_BASIS = BASIS.ACTUAL;

/**
 * The identity a row resolves by — the SAME key the FY2001-11 route uses.
 *
 * ⚠⚠ "Cities and Villages" is the APA's own subtype for BOTH, and it is the
 * subtype that appears in the key. A village and a city are different
 * `entity_type`s in TT, but they are one subtype to the publisher, and
 * forking the key on our own classification would sever each government's
 * history at FY2012.
 */
export function sourceEntityKeyFor(row) {
  return `NE-APA-Cities and Villages-${row.county}-${row.name}`;
}

/**
 * Is this municipal-year publishable?
 *
 * ⛔ `OK` AND NOTHING ELSE. Every other status is a refusal with a reason
 * already decided upstream, not a case to re-argue here.
 */
export const PUBLISHABLE_STATUS = 'OK';

/**
 * ⭐⭐ DID THE PAGE'S OWN ARITHMETIC CORROBORATE THIS FIGURE? See the county
 * export, which carries the full reasoning. Two independent witnesses and
 * EITHER will do: the cross-foot ACROSS the fund columns (recorded by the
 * ABSENCE of both column flags, which are exhaustive) or the receipt leaves
 * summing DOWN to the printed total.
 */
export function pageArithmeticCorroborates(row) {
  const flags = row?.flags ?? [];
  const crossFooted = !flags.includes('COLUMNS_NOT_CROSS_FOOTED')
    && !flags.includes('COLUMNS_DID_NOT_CROSS_FOOT');
  return crossFooted || row?.leavesTie === true;
}

export function isPublishable(row) {
  if (row?.status !== PUBLISHABLE_STATUS) return false;
  if (row?.revenue == null || row?.disbursements == null) return false;
  try {
    dataSourceFor(row);
    fundScopeFor(row);
  } catch {
    return false;
  }
  // ⛔⛔ ONLY FOR FIGURES WE MADE THE TEXT FOR, and the municipal corpus is
  // where this earns its place: 3,598 filings arrived as scans against the
  // county's 283, and the small-village statements are far messier. OCR fails
  // QUIETLY — a misread digit is a plausible number, not a visible defect —
  // and the balance chain cannot speak for a government's first or only year.
  //
  // ⚠⚠ Publisher-sourced rows are deliberately untouched. They were read
  // under a different standard and are live today; 372 municipal rows have
  // leaves that do not tie, and withholding them here would unpublish figures
  // on a rule they were never read under.
  if ((row?.flags ?? []).includes('TEXT_LAYER_MADE_BY_US')) {
    return pageArithmeticCorroborates(row);
  }
  return true;
}

const centsToDollars = (c) => (c == null ? null : c / 100);

export const OTHER_FINANCING_NODE = 'Other Financing Sources';

/** How much other financing this row's revenue carries, however it was reached. */
export function otherFinancingOf(row) {
  if (row?.revenue == null || row?.receipts == null) return null;
  return row.revenue - row.receipts;
}

/**
 * The revenue tree for one municipal-year.
 *
 * ⭐ An AUDIT drills down to the statement's own receipt lines, read at the
 * very column the total came from — the same rule the county route follows,
 * and emitted ONLY where those lines tie to the published total.
 *
 * ⛔⛔ A WAIVER NEVER DRILLS DOWN, and that is not a gap to fill later. Its
 * lines 4-20 are a FIXED STATUTORY SCHEDULE printed on a state form, and line
 * 21 already sums them. Offering them as categories would present the form's
 * layout as the village's own chart of accounts — and `municipalRow` carries
 * no leaves for a waiver precisely so this cannot happen by accident.
 */
export function revenueTreeFor(row) {
  const total = centsToDollars(row.revenue);
  const totalOnly = {
    tree: [{ n: 'Total Revenue/Receipts', a: total }],
    total,
    drillDown: false,
  };
  if (row?.filingType !== 'Audit') return totalOnly;
  if (!row.receiptLeaves?.length || row.leavesTie !== true) return totalOnly;

  const other = otherFinancingOf(row);
  if (other == null) return totalOnly;

  const nodes = row.receiptLeaves.map((l) => ({ n: l.label, a: centsToDollars(l.cents) }));
  if (other !== 0) nodes.push({ n: OTHER_FINANCING_NODE, a: centsToDollars(other) });

  // ⚠ Every node real and non-negative, summing to the published total EXACTLY
  // in CENTS — a float comparison would wave through the rounding difference
  // this check exists for.
  if (nodes.some((n) => n.a == null || n.a < 0)) return totalOnly;
  const sum = row.receiptLeaves.reduce((s, l) => s + l.cents, 0) + (other === 0 ? 0 : other);
  if (sum !== row.revenue) return totalOnly;

  const tree = nodes.filter((n) => n.a !== 0).sort((a, b) => b.a - a.a);

  // ⛔⛔ A BREAKDOWN THAT SHOWS THE READER ONE LABEL TWICE IS NOT PUBLISHABLE,
  // AND SUMMING CORRECTLY DOES NOT REDEEM IT. Potter FY2012 reached production
  // with TEN roots under NINE names: `Other` once under the statement's
  // `Taxes` header and once as a receipt line of its own. It tied to the
  // dollar, so every check above passed it, and only the nightly
  // duplicate-root-label gate caught it.
  //
  // ⚠ `receiptLeaves` now qualifies a colliding label with its group header,
  // so this should be unreachable in the corpus as it stands. It is the
  // backstop for the collisions that header cannot break. ⛔ The fallback is
  // the TOTAL, never a counter: `Other (2)` is a label no filing printed.
  if (new Set(tree.map((n) => n.n)).size !== tree.length) return totalOnly;

  return { tree, total, drillDown: true };
}

/**
 * The operating tree — always one node, for both halves.
 *
 * ⚠ These statements print disbursements BY FUND, not by function, and the
 * fund columns are the very thing the total sums. A "drill-down" built from
 * them would re-cut the same figure by a dimension the rest of TT reads as
 * spending categories — see reference_flat_source_icicle_limitation.
 */
export function operatingTreeFor(row) {
  const total = centsToDollars(row.disbursements);
  return {
    tree: [{ n: 'Total Disbursements', a: total }],
    total,
    drillDown: false,
  };
}

/**
 * The period the row describes — the last day of the municipality's fiscal year.
 *
 * ⚠⚠ A Nebraska municipality closes on SEPTEMBER 30, not June 30. § 16-701
 * and § 17-701 put cities of the first and second class and villages on
 * OCTOBER, while counties and townships run July. The month is taken from the
 * loader's shared fiscal calendar rather than hardcoded, so this date and the
 * `fiscal_year_start_month` the RPC is told cannot drift apart.
 */
export function sourceDateFor(row, startMonth) {
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastDay = new Date(Date.UTC(row.fy, endMonth, 0)).getUTCDate();
  return `${row.fy}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export { centsToDollars };

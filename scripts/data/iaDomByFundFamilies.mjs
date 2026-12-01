/**
 * The six Iowa DOM by-fund registry families — families B and C, three scopes
 * each — defined ONCE and imported by all three axis registries.
 *
 * NO SHEBANG — data module under scripts/data/, imported by tests.
 *
 * ── ⭐ WHY THIS FILE EXISTS ────────────────────────────────────────────────
 *
 * The house rule is that an entry's pattern must be BYTE-IDENTICAL across the
 * fund-scope, basis and audit-grade registries, so the three axes cannot
 * disagree about who is in a family. Every other family keeps three copies and
 * a test asserting they match.
 *
 * Six families times three axes would be EIGHTEEN copies of a long pattern.
 * Defining them here and importing makes disagreement structurally impossible
 * rather than merely tested for — the same guarantee, with nothing to drift.
 *
 * ⚠⚠ YEARS ARE ENUMERATED, never `FY\d{4}`. Three fiscal years are excluded
 * for measured reasons and a bare year pattern would adopt all of them:
 *   · 923 omits FY2023 — its slot carries FY2024's dollars.
 *   · 926 and 929 omit FY2027 — Proprietary is published as $0.
 *
 * ⚠⚠ THE TWO DATASETS IN FAMILY B CARRY DIFFERENT YEAR RANGES AND THE PATTERN
 * SAYS SO. Expenditure is FY2019-2022 + FY2024-2025; revenue is FY2019-2025
 * UNBROKEN, because only the expenditure file is defective. A single shared
 * alternation looks tidier and would silently drop a year of sound revenue to
 * `unknown` on all three axes while the partition gate fails.
 */

/** Reader-facing scope wording, as it appears in the data_source string. */
const SCOPE_LABEL = Object.freeze({
  all_funds: 'all funds',
  general_fund: 'general fund',
  total_governmental: 'total governmental',
});

/** FY2019-2022 + FY2024-2025 — dataset 923, FY2023 excluded. */
const B_EXPENDITURE_YEARS = '20(?:19|2[0-2]|2[45])';
/** FY2019-2025 unbroken — dataset 924. */
const B_REVENUE_YEARS = '20(?:19|2[0-5])';
/** FY2009-2026 — datasets 926 and 929, FY2027 excluded. */
const C_YEARS = '20(?:09|1[0-9]|2[0-6])';

const TAIL = ', excl\\. transfers and financing sources\\)$';

/**
 * Family B: the ACTUAL by-fund datasets, 923 and 924.
 * @param {string} scope
 */
function actualPattern(scope) {
  return new RegExp(
    '^Iowa DOM City Actual (?:'
    + `Expenditures by Fund — Expenditure by Fund, Program and Line Item \\(FY${B_EXPENDITURE_YEARS}`
    + '|'
    + `Revenues by Fund — Revenue by Fund, Type and Line Item \\(FY${B_REVENUE_YEARS}`
    + `) actual, ${SCOPE_LABEL[scope]}${TAIL}`,
  );
}

/**
 * Family C: the ADOPTED by-fund datasets, 926 and 929. Both carry the same
 * year range, so the years factor out of the alternation.
 * @param {string} scope
 */
function adoptedPattern(scope) {
  return new RegExp(
    '^Iowa DOM City Budget (?:'
    + 'Expenditures by Fund — Expenditure by Fund, Program and Line Item'
    + '|'
    + 'Revenues by Fund — Revenue by Fund, Type and Line Item'
    + `) \\(FY${C_YEARS} adopted, ${SCOPE_LABEL[scope]}${TAIL}`,
  );
}

const DOC_B = 'Iowa Department of Management, City Actual Expenditures by Fund (dataset 923) '
  + 'and City Actual Revenues by Fund (dataset 924), '
  + 'https://data.iowa.gov/catalog/dataset/923 and /924.';

const DOC_C = 'Iowa Department of Management, City Budget Expenditures by Fund (dataset 926) '
  + 'and City Budget Revenues by Fund (dataset 929), '
  + 'https://data.iowa.gov/catalog/dataset/926 and /929.';

/** Scope evidence differs per scope; basis and audit-grade evidence do not. */
const SCOPE_FIGURES = Object.freeze({
  all_funds: 'Every one of the publisher\'s seven funds is included: General, Special Revenue, '
    + 'TIF Special Revenue, Debt Service, Capital Projects, Permanent and Proprietary. The fund '
    + 'is an explicit column, so this is read from the source rather than inferred.',
  general_fund: 'Rows carrying fund = "General Fund" only. ⚠ Revenue runs 1.28-1.36x expenditure '
    + 'in every adopted year; that is a property of how Iowa cities budget the General Fund, not '
    + 'an artifact of the transfer exclusion — INCLUDING transfers moves the ratio to 1.39-1.43, '
    + 'further from balance, so the exclusion is kept uniform across all three scopes.',
  total_governmental: 'All seven funds LESS "Proprietary Fund". The publisher\'s funds split '
    + 'cleanly into six governmental plus Proprietary, so this scope is exactly derivable here — '
    + 'unlike family A, whose revenue file folds enterprise in with no removable subtotal. '
    + '⚠ Derived by EXCLUDING a named fund rather than by summing included ones, so a fund the '
    + 'publisher ADDS would fall inside this scope by default; checkFundTree refuses an '
    + 'unrecognised fund carrying money rather than letting "not Proprietary" absorb it. '
    + 'REPORTING ENTITY: unknown, on evidence. The filing is a fund-level budget certification '
    + 'carrying no component-unit disclosure, and Iowa cities with separate utility or hospital '
    + 'boards may or may not report them here; nothing in either dataset settles it.',
});

/**
 * @typedef {{id: string, scope: string, basis: string, match: RegExp,
 *            document: string, scopeFigures: string, basisFigures: string}} ByFundFamily
 */

/** @type {ReadonlyArray<ByFundFamily>} */
export const IA_DOM_BY_FUND_FAMILIES = Object.freeze(
  ['all_funds', 'general_fund', 'total_governmental'].flatMap((scope) => [
    Object.freeze({
      id: `ia-dom-by-fund-actual-${scope.replace(/_/g, '-')}`,
      scope,
      basis: 'actual',
      match: actualPattern(scope),
      document: DOC_B,
      scopeFigures: SCOPE_FIGURES[scope],
      basisFigures: 'Dataset 923 is named "City Actual Expenditures by Fund" and 924 "City Actual '
        + 'Revenues by Fund"; both carry one amount column per line, not a budget/actual pair. '
        + '⚠ FY2023 is outside the pattern for expenditure: its slot holds FY2024\'s dollars '
        + '(935 of 938 cities identical to the cent), corroborated by an anchor regression, by '
        + 'dataset 925 as a third instrument, and by ten audited ACFRs putting FY2023→FY2024 '
        + 'growth at +7.29% where the two slots show ~0%.',
    }),
    Object.freeze({
      id: `ia-dom-by-fund-adopted-${scope.replace(/_/g, '-')}`,
      scope,
      basis: 'adopted',
      match: adoptedPattern(scope),
      document: DOC_C,
      scopeFigures: SCOPE_FIGURES[scope],
      basisFigures: 'The publisher describes 926 and 929 as "Self reported budget numbers from '
        + 'local officials as of the beginning of each fiscal year. Budgets subject [to] amendment '
        + 'at any time during the fiscal year." These are adopted budgets, never actuals. '
        + '⚠ FY2027 is outside the pattern: Proprietary is published as $0.00 across rows that '
        + 'are all present, while five cities\' own adopted FY2027 books carry >$1.0B of '
        + 'enterprise budget — Iowa City\'s reproduces DOM\'s own form showing $81,695,336.',
    }),
  ]),
);

/** @param {string} id */
export function byFundFamily(id) {
  return IA_DOM_BY_FUND_FAMILIES.find((f) => f.id === id);
}

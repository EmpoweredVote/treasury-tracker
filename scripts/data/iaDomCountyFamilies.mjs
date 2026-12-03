/**
 * The four Iowa DOM **county** registry families, defined ONCE and imported by
 * all three axis registries.
 *
 * NO SHEBANG — data module under scripts/data/, imported by tests.
 *
 * ── ⭐ WHY THIS FILE EXISTS ────────────────────────────────────────────────
 *
 * The house rule is that an entry's pattern must be BYTE-IDENTICAL across the
 * fund-scope, basis and audit-grade registries, so the three axes cannot
 * disagree about who is in a family. Every other family keeps three copies and
 * a test asserting they match; defining them here and importing makes
 * disagreement structurally impossible rather than merely tested for.
 *
 * ── ⚠⚠ YEARS ARE ENUMERATED, never `FY\d{4}` ──────────────────────────────
 *
 * ⚠ CORRECTED 2026-12-02: 937 FY2026 and 939 FY2027 were held back pending
 * measurement and have since been ADMITTED — this header used to say they were
 * omitted, which stopped being true the moment Task 8 measured them. In a file
 * whose whole point is that an excluded year must not be adopted silently, a
 * comment claiming an exclusion that no longer exists is the worst kind.
 *
 * Years stay enumerated regardless, because the four windows genuinely differ:
 * the ACTUAL datasets end at FY2025, 937 runs to FY2026 and 939 to FY2027. A
 * bare `FY\d{4}` would let any of them adopt another's years onto all three
 * axes while the partition gate failed.
 *
 * ── ⚠⚠ THE FOUR DATASETS CARRY DIFFERENT YEAR RANGES AND THE PATTERNS SAY SO
 *
 * 939 reaches back to FY2005, five years before any other county dataset. One
 * shared alternation would look tidier and would silently drop five years of
 * sound adopted expenditure to `unknown` on all three axes.
 */

/** Reader-facing scope wording, as it appears in the data_source string. */
const SCOPE_LABEL = 'total governmental';

/**
 * ⚠⚠ THREE windows, not one, and they MUST stay apart.
 *
 * All four datasets were measured on 2026-12-02 and they genuinely end in
 * different years. A single shared alternation would either drop sound data to
 * `unknown` or adopt a year that is not in evidence.
 */
/** FY2010-FY2025 — the ACTUAL datasets 936 and 938. The publisher ends here. */
const ACTUAL_YEARS = '20(?:1[0-9]|2[0-5])';
/** FY2010-FY2026 — dataset 937, one adopted year beyond the actuals. */
const ADOPTED_REV_YEARS = '20(?:1[0-9]|2[0-6])';
/** FY2005-FY2027 — dataset 939, five years further back AND one further on. */
const ADOPTED_EXP_YEARS = '20(?:0[5-9]|1[0-9]|2[0-7])';

const DOC_ACTUAL = 'Iowa Department of Management, County Actual Revenues By Type (dataset 936) '
  + 'and County Actual Expenditures by Service Area (dataset 938), '
  + 'https://data.iowa.gov/catalog/dataset/936 and /938.';

const DOC_ADOPTED = 'Iowa Department of Management, County Budgeted Revenues by Type (dataset 937) '
  + 'and County Budgeted Expenditures By Service Area (dataset 939), '
  + 'https://data.iowa.gov/catalog/dataset/937 and /939.';

const SCOPE_FIGURES = 'The county budget form carries ten service areas — public safety and '
  + 'legal, physical health and social services, mental health/ID/DD, county environment and '
  + 'education, roads and transportation, government services to residents, administration, '
  + 'non-program current, debt service and capital projects — and NO enterprise, proprietary or '
  + 'business-type category anywhere. Unlike the city files, where the fund is an explicit column '
  + 'and all three scopes can be read from the source, the county files publish one view and it '
  + 'is a governmental one. `all_funds` would claim coverage the form does not have. '
  + '⭐⭐ MEASURED against Black Hawk County\'s own FY2024 ACFR, not inferred from the form. DOM '
  + 'reports that county\'s charges for service as $3,853,714, which is EXACTLY the ACFR\'s '
  + 'governmental-funds figure — not $12,440,027 (governmental plus the internal service fund) '
  + 'and not $12,560,976 (plus business-type activities). Line for line: net property tax plus '
  + 'delinquent $33,893,731 against the ACFR\'s $33,893,731; other county tax $5,838,251 against '
  + '$5,838,251; licenses and permits $808,355 against $808,355; and the revenue subtotal '
  + '$67,169,791 against the ACFR\'s total governmental funds revenues of $67,169,772 — $19 apart '
  + 'on $67.2 million. Black Hawk DOES report business-type activities (Rural Sewer and Rural '
  + 'Water, $273,470 of expenses), and DOM excludes them. '
  + '⚠ REPORTING ENTITY is unknown on evidence, as with the Iowa city families and NY OSC. '
  + 'The filing is a county budget certification carrying no component-unit disclosure, and '
  + 'Iowa counties with separate hospital, conservation or care-facility boards may or may not '
  + 'report them here; nothing in any of the four datasets settles it.';

const ACTUAL_FIGURES = 'Datasets 936 and 938 are named "County Actual Revenues By Type" and '
  + '"County Actual Expenditures by Service Area"; each row carries one amount per category, not '
  + 'a budget/actual pair. ⚠ Twelve county-years across these two files do not tie — the '
  + 'publisher\'s own categories do not sum to its own totals (Montgomery FY2012 by $400,690, '
  + 'Winnebago FY2012, Wayne FY2011, Lucas FY2014, Guthrie FY2017, Marshall FY2015). They are '
  + 'loaded as published; repairing them would invent data.';

const ADOPTED_FIGURES = 'Datasets 937 and 939 are the counties\' adopted budgets, filed before '
  + 'the fiscal year begins and subject to amendment during it; both files are arithmetically '
  + 'perfect across all 3,960 rows. ⭐ 937 FY2026 and 939 FY2027 were held back and then ADMITTED '
  + 'on measurement 2026-12-02, because the city load found 926/929 FY2027 published, '
  + 'complete-looking and wrong. 937 FY2026: zero uniformly-zero categories, 0 of 99 counties '
  + 'identical to the prior year, +2.76% statewide. 939 FY2027 DOES carry two uniformly-zero '
  + 'categories and is still sound — `refunded_debt_escrow` is zero in 21 of 23 years (a rare '
  + 'event, not a hole), and `mental_health_mr_dd` is zero because Iowa moved the county '
  + 'mental-health levy to the state over THIRTEEN YEARS: $381.6M (FY2012) → $213.3M (FY2014) → '
  + '$136.5M (FY2018) → $24.3M (FY2023) → $21.4M (FY2025) → $0 (FY2026 and FY2027). The city defect was '
  + 'Proprietary going >$1.0B → $0.00 in one step with every row present; a category that walks '
  + 'to zero over thirteen years is a policy change, one that falls off a cliff is a defect.';

const AUDIT_FIGURES = 'Iowa Code ch. 11 audits are filed with the Auditor of State, while these '
  + 'datasets come from the Department of Management and carry no audit attestation. '
  + '`unknown` is a considered answer, not an absent one.';

/**
 * @param {'Actual'|'Budgeted'} kind
 * @param {'Revenues'|'Expenditures'} side
 * @param {string} axis
 * @param {string} basis
 * @param {string} years
 */
function countyPattern(kind, side, axis, basis, years) {
  return new RegExp(
    `^Iowa DOM County ${kind} ${side} by ${axis} — `
    + `${side === 'Revenues' ? 'Revenue' : 'Expenditure'} by ${axis} `
    + `\\(FY${years} ${basis}, ${SCOPE_LABEL}\\)$`,
  );
}

export const IA_DOM_COUNTY_FAMILIES = Object.freeze([
  Object.freeze({
    id: 'ia-dom-county-rev-actual',
    dataset: 936,
    scope: 'total_governmental',
    basis: 'actual',
    match: countyPattern('Actual', 'Revenues', 'Type', 'actual', ACTUAL_YEARS),
    document: DOC_ACTUAL,
    scopeFigures: SCOPE_FIGURES,
    basisFigures: ACTUAL_FIGURES,
    auditFigures: AUDIT_FIGURES,
  }),
  Object.freeze({
    id: 'ia-dom-county-rev-adopted',
    dataset: 937,
    scope: 'total_governmental',
    basis: 'adopted',
    match: countyPattern('Budgeted', 'Revenues', 'Type', 'adopted', ADOPTED_REV_YEARS),
    document: DOC_ADOPTED,
    scopeFigures: SCOPE_FIGURES,
    basisFigures: ADOPTED_FIGURES,
    auditFigures: AUDIT_FIGURES,
  }),
  Object.freeze({
    id: 'ia-dom-county-exp-actual',
    dataset: 938,
    scope: 'total_governmental',
    basis: 'actual',
    match: countyPattern('Actual', 'Expenditures', 'Service Area', 'actual', ACTUAL_YEARS),
    document: DOC_ACTUAL,
    scopeFigures: SCOPE_FIGURES,
    basisFigures: ACTUAL_FIGURES,
    auditFigures: AUDIT_FIGURES,
  }),
  Object.freeze({
    id: 'ia-dom-county-exp-adopted',
    dataset: 939,
    scope: 'total_governmental',
    basis: 'adopted',
    match: countyPattern('Budgeted', 'Expenditures', 'Service Area', 'adopted', ADOPTED_EXP_YEARS),
    document: DOC_ADOPTED,
    scopeFigures: SCOPE_FIGURES,
    basisFigures: ADOPTED_FIGURES,
    auditFigures: AUDIT_FIGURES,
  }),
]);

/** @param {string} id */
export function countyFamily(id) {
  return IA_DOM_COUNTY_FAMILIES.find((f) => f.id === id);
}

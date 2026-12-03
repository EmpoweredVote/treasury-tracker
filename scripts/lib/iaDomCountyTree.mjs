/**
 * Iowa DOM county — turn one WIDE row into a tree.
 *
 * NO SHEBANG — imported by tests.
 *
 * Separated from `iaDomCounty.mjs` deliberately: that module is DATA
 * (descriptors, windows, `money`) and is imported by the fetcher and the
 * registry patterns, which have no business pulling in tree-building code.
 * This module is BEHAVIOUR. Ledger Ruling 5.
 *
 * Spec: docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md §5.3
 */

import { money } from './iaDomCounty.mjs';

/**
 * Reader-facing English for every mapped column.
 *
 * ⭐⭐ SYNONYMS DELIBERATELY SHARE A LABEL. The actual and adopted files name
 * the same concepts differently (`subtotal_revenues` / `subtotal_revenue`,
 * `proceeds_of_capital_asset` / `fixed_asset_sales`, `mental_health_id_dd` /
 * `mental_health_mr_dd`, and six more). Giving each pair ONE label is what lets
 * a reader compare a county's actual tree against its adopted tree without
 * translating. The publisher's column names are not reader-facing English and
 * title-casing them ("Mental Health Id Dd") is not a label.
 */
export const NODE_LABELS = Object.freeze({
  // ── 936 / 937 revenue ──────────────────────────────────────────────────
  total_revenues_other_sources: 'Total revenues and other sources',
  total_revenues: 'Total revenues and other sources',
  subtotal_revenues: 'Subtotal revenues',
  subtotal_revenue: 'Subtotal revenues',
  net_current_property_taxes: 'Net current property taxes',
  taxes_levied_on_property: 'Taxes levied on property',
  less_uncollected_delinquent: 'Less: uncollected delinquent',
  uncollected_delinquent_taxes: 'Less: uncollected delinquent',
  less_credits_to_taxpayers: 'Less: credits to taxpayers',
  credits_to_taxpayers: 'Less: credits to taxpayers',
  delinquent_property_tax: 'Delinquent property tax',
  delinquent_property_taxes: 'Delinquent property tax',
  penalties_interest_costs: 'Penalties, interest and costs',
  penalties_and_interest: 'Penalties, interest and costs',
  other_county_taxes_tif_tax: 'Other county taxes (TIF)',
  other_county_taxes: 'Other county taxes (TIF)',
  intergovernmental: 'Intergovernmental',
  licenses_permits: 'Licenses and permits',
  licenses_and_permits: 'Licenses and permits',
  charges_for_service: 'Charges for service',
  charges_for_services: 'Charges for service',
  use_of_money_property: 'Use of money and property',
  use_of_money_and_property: 'Use of money and property',
  miscellaneous: 'Miscellaneous',
  general_long_term_debt: 'General long-term debt',
  operating_transfers_in: 'Operating transfers in',
  proceeds_of_capital_asset: 'Proceeds of capital asset',
  fixed_asset_sales: 'Proceeds of capital asset',

  // ── 938 / 939 expenditure ──────────────────────────────────────────────
  total_expenditures_other_uses: 'Total expenditures and other uses',
  total_expenditures: 'Total expenditures and other uses',
  subtotal_expenditures: 'Subtotal expenditures',
  sub_total_expenditures: 'Subtotal expenditures',
  public_safety_and_legal: 'Public safety and legal services',
  public_safety_legal_services: 'Public safety and legal services',
  physical_health_social: 'Physical health and social services',
  physical_health_social_services: 'Physical health and social services',
  // ⚠ The publisher's own abbreviations. "MR" is retired language; "ID and DD"
  // (intellectual disability, developmental disability) is the current form and
  // is what both datasets are labelled with.
  mental_health_id_dd: 'Mental health, ID and DD',
  mental_health_mr_dd: 'Mental health, ID and DD',
  county_environment_and_education: 'County environment and education',
  co_environment_education: 'County environment and education',
  roads_transportation: 'Roads and transportation',
  government_services_to_residents: 'Government services to residents',
  administration: 'Administration',
  nonprogram_current: 'Non-program current',
  debt_service: 'Debt service',
  capital_projects: 'Capital projects',
  operating_transfers_out: 'Operating transfers out',
  refunded_debt_payments_to_escrow: 'Refunded debt payments to escrow',
  refunded_debt_escrow: 'Refunded debt payments to escrow',
});

/**
 * @param {string} column
 * @returns {string}
 * @throws {Error} when the column has no label — a new publisher column must be
 *   named by a person, never auto-titled into the reader's view.
 */
export function labelFor(column) {
  const label = NODE_LABELS[column];
  if (!label) {
    throw new Error(
      `Iowa DOM county: no reader-facing label for column "${column}". `
      + 'Add one to NODE_LABELS — a title-cased column name is not a label.',
    );
  }
  return label;
}

/**
 * The amount a column contributes to its parent.
 *
 * ⚠⚠⚠ A CONTRA COLUMN IS NEGATED RAW — `-raw`, NOT `-Math.abs(raw)`.
 *
 * `less_uncollected_delinquent` and `less_credits_to_taxpayers` are published
 * as positive magnitudes to be subtracted, so negating gives a reduction. But
 * THREE rows publish them already negative, and there the publisher means the
 * value ADDS BACK — a recovery. Measured on all three:
 *
 *   BENTON FY2024   levied 13,866,032  credits -535,619  net 14,401,651
 *     levied - unc - cred            = 14,401,651   TIES
 *     levied - |unc| - |cred|        = 13,330,413   DOES NOT
 *
 * Benton's net legitimately EXCEEDS its gross levy. `-Math.abs(raw)` ties on
 * the other 1,342 rows and is silently wrong on these three — the shape where
 * every total still looks plausible.
 *
 * @param {Record<string, string>} row
 * @param {string} column
 * @param {readonly string[]} contra
 * @returns {number}
 */
function contribution(row, column, contra) {
  const raw = money(row[column]);
  return contra.includes(column) ? -raw : raw;
}

/**
 * Build the tree for ONE (county, fiscal year).
 *
 * `total` is the PUBLISHER'S root column, read directly — never the sum of the
 * children. Deriving it would make every tie check tautological. On the twelve
 * county-years of spec §5.4 the two genuinely differ, and the published figure
 * is what is stored (spec §5.4: TT must not print a number Iowa DOM never did).
 *
 * @param {Record<string, string>} row   one wide row, column name -> cell
 * @param {object} descriptor            one entry of COUNTY_DATASETS
 * @returns {{total: number, children: {name: string, amount: number, children: object[]}[]}}
 */
export function buildCountyTree(row, descriptor) {
  const { parents, contra, root } = descriptor;

  /** @param {string} column */
  const node = (column) => {
    const kids = parents[column];
    return {
      name: labelFor(column),
      amount: contribution(row, column, contra),
      children: kids ? kids.map(node) : [],
    };
  };

  return {
    total: money(row[root]),
    children: (parents[root] ?? []).map(node),
  };
}

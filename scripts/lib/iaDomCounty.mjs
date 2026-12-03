/**
 * Iowa DOM **county** finance — the declarative column maps.
 *
 * NO SHEBANG — imported by tests. (Vite's shebang strip breaks on CRLF;
 * `tests/waSao.test.mjs` enforces this repo-wide.)
 *
 * Spec: docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md
 *
 * ── ⚠⚠ THESE FILES ARE WIDE, NOT LONG ─────────────────────────────────────
 *
 * The city datasets publish one row per (city, fund, program, line item). The
 * county datasets publish ONE ROW PER (county, fiscal year) with one COLUMN per
 * category, and the hierarchy is implied by the column ORDER. 1,584 rows is
 * 99 counties x 16 years exactly — not a small file, a pivoted one.
 *
 * ── ⭐⭐ WHY A MAP RATHER THAN FOUR PARSERS ────────────────────────────────
 *
 * The four files use four different names for the same concepts:
 *
 *   936 less_uncollected_delinquent   937 uncollected_delinquent_taxes
 *   936 subtotal_revenues             937 subtotal_revenue
 *   936 proceeds_of_capital_asset     937 fixed_asset_sales
 *   936 penalties_interest_costs      937 penalties_and_interest
 *   938 subtotal_expenditures         939 sub_total_expenditures
 *   938 refunded_debt_payments_to_escrow   939 refunded_debt_escrow
 *
 * A map turns that drift into DATA in one reviewable place instead of four code
 * paths, and makes parent-equals-sum-of-children a single gate that runs on
 * every parent of every row for free.
 *
 * ── ⚠⚠⚠ THE IDENTITY KEY IS `county_fips_code`, NEVER `county_number` ─────
 *
 * Measured 2026-12-02: dataset 938 publishes counties 1-9 as "1".."9" in
 * FY2012 while every other year pads to "01".."09" — 108 distinct
 * `county_number` values for 99 counties, 9 FIPS codes each mapping to two
 * forms. Keying on it creates NINE duplicate counties, severs each one's
 * history at FY2012, and every total still ties.
 *
 * 939 compounds it by calling the same column `state_county_code`.
 *
 * `county_fips_code` is present in all four files under that exact name, holds
 * 99 distinct values, never maps to more than one county, and is already the
 * 5-digit GEOID `treasury.municipalities.geoid` stores.
 *
 * ⚠ County NAMES are unusable too, and the drift is BY YEAR, not random:
 *     936  Title case in FY2018-FY2021, UPPER elsewhere
 *     937  Title case in FY2026 only
 *     938, 939  UPPER throughout
 *   Plus three rows that are title-case among uppercase neighbours inside a
 *   single year. Names are display data and aliases; never identity.
 */

/** @type {readonly number[]} */
export const COUNTY_IDS = Object.freeze([936, 937, 938, 939]);

/**
 * ⚠ The identity column, stated once. Every descriptor repeats it so a reader
 * of one descriptor sees it, and a test asserts they all agree.
 */
export const COUNTY_KEY_COL = 'county_fips_code';

/** Iowa counties, every year of every dataset. */
export const COUNTY_COUNT = 99;

/**
 * Columns published POSITIVE that are SUBTRACTED from their parent.
 *
 * ⚠⚠ THE SIGN CONVENTION IS NOT UNIFORM IN THE SOURCE. Measured over 936:
 * 1,342 rows publish these positive, and THREE publish them already negative —
 * BENTON FY2024, Dubuque FY2019, CERRO GORDO FY2012. Normalise by magnitude
 * and direction; never assume a sign.
 */
const CONTRA_936 = Object.freeze(['less_uncollected_delinquent', 'less_credits_to_taxpayers']);
const CONTRA_937 = Object.freeze(['uncollected_delinquent_taxes', 'credits_to_taxpayers']);

export const COUNTY_DATASETS = Object.freeze({
  936: Object.freeze({
    id: 936,
    title: 'County Actual Revenues by Type',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/936',
    side: 'revenue',
    basis: 'actual',
    axis: 'Revenue by Type',
    keyCol: COUNTY_KEY_COL,
    root: 'total_revenues_other_sources',
    parents: Object.freeze({
      total_revenues_other_sources: Object.freeze([
        'subtotal_revenues', 'general_long_term_debt', 'operating_transfers_in',
        'proceeds_of_capital_asset',
      ]),
      subtotal_revenues: Object.freeze([
        'net_current_property_taxes', 'delinquent_property_tax', 'penalties_interest_costs',
        'other_county_taxes_tif_tax', 'intergovernmental', 'licenses_permits',
        'charges_for_service', 'use_of_money_property', 'miscellaneous',
      ]),
      net_current_property_taxes: Object.freeze([
        'taxes_levied_on_property', ...CONTRA_936,
      ]),
    }),
    contra: CONTRA_936,
    excluded: Object.freeze([]),
  }),

  937: Object.freeze({
    id: 937,
    title: 'County Budgeted Revenues by Type',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/937',
    side: 'revenue',
    basis: 'adopted',
    axis: 'Revenue by Type',
    keyCol: COUNTY_KEY_COL,
    root: 'total_revenues',
    parents: Object.freeze({
      total_revenues: Object.freeze([
        'subtotal_revenue', 'operating_transfers_in', 'general_long_term_debt',
        'fixed_asset_sales',
      ]),
      subtotal_revenue: Object.freeze([
        'net_current_property_taxes', 'delinquent_property_taxes', 'penalties_and_interest',
        'other_county_taxes', 'intergovernmental', 'licenses_and_permits',
        'charges_for_services', 'use_of_money_and_property', 'miscellaneous',
      ]),
      net_current_property_taxes: Object.freeze([
        'taxes_levied_on_property', ...CONTRA_937,
      ]),
    }),
    contra: CONTRA_937,
    // ⚠ Balancing items, NOT revenue. Loading them inflates every adopted year
    // against its actual counterpart for no real reason. Named rather than
    // omitted so a later reader sees the choice was made.
    excluded: Object.freeze(['beginning_fund_balances', 'total_resources']),
  }),

  938: Object.freeze({
    id: 938,
    title: 'County Actual Expenditures by Service Area',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/938',
    side: 'operating',
    basis: 'actual',
    axis: 'Expenditure by Service Area',
    keyCol: COUNTY_KEY_COL,
    root: 'total_expenditures_other_uses',
    parents: Object.freeze({
      total_expenditures_other_uses: Object.freeze([
        'subtotal_expenditures', 'operating_transfers_out', 'refunded_debt_payments_to_escrow',
      ]),
      subtotal_expenditures: Object.freeze([
        'public_safety_and_legal', 'physical_health_social', 'mental_health_id_dd',
        'county_environment_and_education', 'roads_transportation',
        'government_services_to_residents', 'administration', 'nonprogram_current',
        'debt_service', 'capital_projects',
      ]),
    }),
    contra: Object.freeze([]),
    excluded: Object.freeze([]),
  }),

  939: Object.freeze({
    id: 939,
    title: 'County Budgeted Expenditures by Service Area',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/939',
    side: 'operating',
    basis: 'adopted',
    axis: 'Expenditure by Service Area',
    keyCol: COUNTY_KEY_COL,
    root: 'total_expenditures',
    parents: Object.freeze({
      total_expenditures: Object.freeze([
        'sub_total_expenditures', 'operating_transfers_out', 'refunded_debt_escrow',
      ]),
      sub_total_expenditures: Object.freeze([
        'public_safety_legal_services', 'physical_health_social_services', 'mental_health_mr_dd',
        'co_environment_education', 'roads_transportation', 'government_services_to_residents',
        'administration', 'nonprogram_current', 'debt_service', 'capital_projects',
      ]),
    }),
    contra: Object.freeze([]),
    excluded: Object.freeze(['increase_decrease_in_reserves', 'total_ending_fund_balance',
      'total_requirements']),
  }),
});

/**
 * Every column a descriptor accounts for: the root, every parent, every child,
 * and the explicitly excluded ones.
 *
 * ⭐ This is what the "no unmapped numeric column" test compares the real
 * header against — the gate against a publisher adding a column we ignore.
 *
 * @param {typeof COUNTY_DATASETS[936]} descriptor
 * @returns {string[]}
 */
export function mappedColumns(descriptor) {
  return [...new Set([
    descriptor.root,
    ...Object.keys(descriptor.parents),
    ...Object.values(descriptor.parents).flat(),
    ...descriptor.excluded,
  ])];
}

/**
 * Parse one money cell.
 *
 * ⚠⚠ A BLANK CELL IS 0, NEVER A REASON TO SKIP THE ROW. 939 publishes
 * `refunded_debt_escrow` blank for all 99 counties in FY2005, FY2006 and
 * FY2007 — the column did not exist yet. Read as 0, all 2,277 rows of 939 tie
 * and one map serves all 23 years. A prototype that SKIPPED those rows instead
 * reported "100% clean" over 297 checks it never performed.
 *
 * @param {unknown} raw
 * @returns {number}
 * @throws {Error} when the cell is present but not a number
 */
export function money(raw) {
  const v = String(raw ?? '').trim();
  if (v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw new Error(
      `Iowa DOM county: money cell ${JSON.stringify(raw)} is not a number. `
      + "The file's shape has changed.",
    );
  }
  return n;
}

/**
 * The authority on which fiscal years may load.
 *
 * ⚠⚠ YEARS ARE ENUMERATED, never a range test. Two years start EXCLUDED and
 * are admitted only when measured sound, because the city load found 926/929
 * FY2027 published with Proprietary at $0.00 across rows that were all
 * present — every tree tied while the city was understated by a third.
 */
export const FY_WINDOW_COUNTY = Object.freeze({
  // Published FY2010-FY2025, all 16 years in evidence: 1,584 rows = 99 x 16.
  936: Object.freeze([2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
    2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]),

  // ✅ FY2026 ADMITTED 2026-12-02, MEASURED. The city FY2027 defect had
  // Proprietary at $0.00 across rows that were all present; this year has
  // **zero uniformly-zero categories**, 0 of 99 counties identical to the prior
  // year, and +2.76% statewide against a +7.50% FY2024→FY2025 background.
  // Nothing about it resembles the defect it was held back for.
  937: Object.freeze([2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
    2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]),

  // Published FY2010-FY2025, all 16 years in evidence.
  938: Object.freeze([2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
    2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]),

  // ✅ FY2027 ADMITTED 2026-12-02, MEASURED — and the measurement is worth
  // reading, because this year DOES carry two uniformly-zero categories and is
  // still sound.
  //
  //   `refunded_debt_escrow` is zero in 21 of 23 years. It is a rare event
  //   (non-zero only FY2008 and FY2017), not a hole.
  //
  //   `mental_health_mr_dd` is zero because Iowa moved the county mental-health
  //   levy to the state. It did not drop; it DECLINED for thirteen years:
  //   $381.6M (FY2012) → $213.3M (FY2014) → $136.5M (FY2018) → $24.3M (FY2023)
  //   → $21.4M (FY2025) → $0 (FY2026, FY2027).
  //
  // ⭐⭐ THAT GRADIENT IS THE WHOLE TEST. The city FY2027 defect was Proprietary
  // going from >$1.0B to $0.00 in ONE step while every row stayed present. A
  // category that walks to zero over thirteen years is a policy change; one
  // that falls off a cliff is a defect. 0 of 99 counties identical to the prior
  // year, +2.70% statewide.
  //
  // ⭐ FY2005-FY2009 are years no other county dataset reaches, and they are
  // sound: `refunded_debt_escrow` is blank in FY2005-2007 because the column
  // did not exist, which `money` reads as 0, and all 2,277 rows tie.
  939: Object.freeze([2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013,
    2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
    2026, 2027]),
});

/**
 * @param {number} id  a county dataset id
 * @param {number} fy
 * @returns {boolean}
 * @throws {Error} when the dataset id is not one of the four
 */
export function inWindowCounty(id, fy) {
  const window = FY_WINDOW_COUNTY[id];
  if (!window) {
    throw new Error(
      `Iowa DOM county: ${id} is not a county dataset (expected one of ${COUNTY_IDS.join(', ')}). `
      + 'Datasets 923/924/926/929 are the city by-fund families and load through iaDomByFund.mjs.',
    );
  }
  return window.includes(Number(fy));
}

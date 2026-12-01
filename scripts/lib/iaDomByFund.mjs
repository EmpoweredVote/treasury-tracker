/**
 * Iowa DOM **by-fund** datasets — families B (actual) and C (adopted).
 *
 * NO SHEBANG — kept importable. A `#!` on any module a test imports breaks
 * `npm test` on Windows.
 *
 * Design: docs/superpowers/specs/2026-12-01-iowa-dom-families-bc-design.md
 *
 * ── ⚠⚠ ONE DESCRIPTOR TABLE, OR THEY DISAGREE SILENTLY ─────────────────────
 *
 * Four datasets name the same things four different ways. This is family A's
 * `LEAF_KEY` trap multiplied by four: a shared constant does not fail loudly,
 * it files a whole dataset's money under the wrong heading while every tree
 * still ties.
 *
 * The worst pair is the financing category. 923 calls transfers-out
 * `Other Financing Uses`; 926 calls the same concept `Transfers`. Excluding
 * one string from both datasets leaves ~$23B of internal transfers in family C
 * and inflates every adopted city by roughly 30%.
 *
 * ⭐ This table is also the SINGLE SOURCE OF TRUTH for each dataset's id, title
 * and citable landing page. The fetcher derives its constants from here rather
 * than redeclaring them — a landing URL that drifted between fetcher and loader
 * would stamp rows with a citation the fetch never used.
 */

import { BASIS } from './budgetAxes.mjs';

/** The four by-fund dataset ids, in ascending order. */
export const BY_FUND_IDS = Object.freeze([923, 924, 926, 929]);

/**
 * Per-dataset column names, labels and provenance.
 *
 * ⚠ `landingUrl` is the publisher's stable catalogue page. The download
 * endpoint (`/datasets/<id>/rows.csv`) 303-redirects to a signed
 * `storage.googleapis.com` URL carrying `X-Goog-Expires=21599` — six hours —
 * and must never be cited.
 *
 * ⚠ `axis` is the human-readable tree description that goes into the
 * `data_source` string, and the registry patterns match on it.
 */
export const BY_FUND = Object.freeze({
  923: Object.freeze({
    id: 923,
    title: 'City Actual Expenditures by Fund',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/923',
    side: 'operating',
    basis: BASIS.ACTUAL,
    codeCol: 'city_id_code',
    midCol: 'expenditure_program',
    leafCol: 'line_item',
    moneyCol: 'expenditure_amount',
    finCategory: 'Other Financing Uses',
    axis: 'Expenditure by Fund, Program and Line Item',
  }),
  924: Object.freeze({
    id: 924,
    title: 'City Actual Revenues by Fund',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/924',
    side: 'revenue',
    basis: BASIS.ACTUAL,
    codeCol: 'city_id_code',
    midCol: 'revenue_type',
    leafCol: 'revenue_line_item',
    moneyCol: 'revenue_amount',
    finCategory: 'Other Financing Sources',
    axis: 'Revenue by Fund, Type and Line Item',
  }),
  926: Object.freeze({
    id: 926,
    title: 'City Budget Expenditures by Fund',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/926',
    side: 'operating',
    basis: BASIS.ADOPTED,
    codeCol: 'city_code',
    midCol: 'expenditure_program',
    leafCol: 'expense_line_item',
    moneyCol: 'value',
    finCategory: 'Transfers',
    axis: 'Expenditure by Fund, Program and Line Item',
  }),
  929: Object.freeze({
    id: 929,
    title: 'City Budget Revenues by Fund',
    landingUrl: 'https://data.iowa.gov/catalog/dataset/929',
    side: 'revenue',
    basis: BASIS.ADOPTED,
    // ⚠ Bare `code`, not `city_code`. 929 also types `gnis_feature_id` as an
    // Integer where the other three use String.
    codeCol: 'code',
    midCol: 'revenue_type',
    leafCol: 'revenue_line_item',
    moneyCol: 'value',
    finCategory: 'Other Financing Sources',
    axis: 'Revenue by Fund, Type and Line Item',
  }),
});

/**
 * The fiscal years each dataset may load — FOUR SEPARATE ARRAYS, on purpose.
 *
 * ⚠⚠ DO NOT COLLAPSE THESE. Family A was bitten by exactly this: a single
 * tidier window either drops sound revenue years or re-admits a refused
 * expenditure year, and nothing downstream notices because every tree still
 * ties to its own leaves.
 */
export const FY_WINDOW_BY_FUND = Object.freeze({
  // ⛔ FY2023 EXCLUDED. Its slot holds FY2024's dollars: 935 of 938 cities
  // identical to the cent, 99.9% of leaf cells identical, statewide apart by
  // $598,622 on $10.2B — against a 0.0-0.7% background across 47 other year
  // pairs. Corroborated three ways (spec §8.1), including audited ACFRs that
  // put FY2023→FY2024 growth at +7.29% where these two slots show ~0%.
  // ⚠ FY2024 and FY2025 are GENUINE and stay. The duplicate is the earlier
  // slot, not the later one.
  923: Object.freeze([2019, 2020, 2021, 2022, 2024, 2025]),

  // The revenue file is clean: no duplicated year anywhere, +1.1% to +11.8%
  // year over year, fund shares stable within ~2pp.
  924: Object.freeze([2019, 2020, 2021, 2022, 2023, 2024, 2025]),

  // ⛔ FY2027 EXCLUDED. Proprietary Fund is $0.00 across 15,040 rows that are
  // all PRESENT — so every tree ties while the city is understated by about a
  // third, and a row-count check cannot see it. Five cities' own adopted FY2027
  // books carry >$1.0B of enterprise budget DOM publishes as zero (spec §8.2).
  // ⭐ FY2013-FY2016 are the years this family exists to recover: complete
  // here, a perfect 210,012-row grid, where 925's actuals are missing ~$6.4B.
  926: Object.freeze([
    2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
    2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026,
  ]),

  // ⛔ FY2027 EXCLUDED for the same reason, independently measured: Proprietary
  // AND Permanent are both $0.00 while Property Tax rises normally.
  929: Object.freeze([
    2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
    2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026,
  ]),
});

/**
 * @param {number} id  a by-fund dataset id
 * @param {number} fy
 * @returns {boolean}
 * @throws {Error} when the dataset id is not one of the four
 */
export function inWindowByFund(id, fy) {
  const window = FY_WINDOW_BY_FUND[id];
  if (!window) {
    throw new Error(
      `Iowa DOM: ${id} is not a by-fund dataset (expected one of ${BY_FUND_IDS.join(', ')}). `
      + 'Datasets 925/928 are family A and load through iaDom.mjs.',
    );
  }
  return window.includes(Number(fy));
}

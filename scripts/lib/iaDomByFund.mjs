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
 * Share of shared cities whose totals must match before a year pair is called
 * a duplicate.
 *
 * ⭐ MEASURED, NOT GUESSED. Across 47 adjacent-year pairs in all four datasets
 * the background identity rate is **0.0-0.7%**; the single real defect
 * (923 FY2023 against FY2024) sits at **99.7%**. The threshold lives in a gap
 * two orders of magnitude wide on either side.
 *
 * ⚠⚠ TIGHTENED 0.5 → 0.05 on 2026-12-01 (Chris's call, after the final
 * review). Both defects we have SEEN are wholesale — one year carrying
 * another's figures for every city — and 0.5 catches those. But it sat ~71x
 * above the measured background ceiling, and that headroom bought nothing: a
 * PARTIAL duplication (a publisher re-stating a subset, one fund's rows
 * repeated) lands between 0.7% and 50% and would have been called clean.
 * 0.05 still clears the worst real background pair 7x over, so the gate does
 * not get noisier — it only stops being blind in the middle of its range.
 */
export const DUPLICATE_YEAR_THRESHOLD = 0.05;

/**
 * Find year pairs that carry the same figures.
 *
 * This is a RULE OVER THE FLEET, not a year list: a future publisher vintage
 * that repeats the defect in a different year is caught without anyone editing
 * this file.
 *
 * ⚠ City-years that are zero on BOTH sides are excluded from the share. A city
 * filing nothing two years running is identical in both, and counting those
 * would push an otherwise healthy pair toward 100%.
 *
 * @param {Map<number, Map<string, number>>} totalsByFy  fy → city → total
 * @returns {{fy: number, against: number, share: number, shared: number}[]}
 */
export function duplicateYearGate(totalsByFy) {
  const years = [...totalsByFy.keys()].map(Number).sort((a, b) => a - b);
  const hits = [];

  for (let i = 0; i + 1 < years.length; i += 1) {
    const earlier = totalsByFy.get(years[i]);
    const later = totalsByFy.get(years[i + 1]);
    let shared = 0;
    let identical = 0;

    for (const [city, a] of earlier) {
      if (!later.has(city)) continue;
      const b = later.get(city);
      if (a === 0 && b === 0) continue;
      shared += 1;
      if (a === b) identical += 1;
    }

    if (shared === 0) continue;
    const share = identical / shared;
    if (share > DUPLICATE_YEAR_THRESHOLD) {
      hits.push({ fy: years[i + 1], against: years[i], share, shared });
    }
  }
  return hits;
}

/**
 * Find funds that keep their rows in a year but carry no money in any of them.
 *
 * ⚠⚠ This is the ONLY check that can see the FY2027 defect. 926 keeps all
 * 15,040 Proprietary rows for FY2027 with zero non-zero cells, so the grid is
 * full, the row counts are normal and EVERY TREE TIES — while the city is
 * understated by about a third.
 *
 * ⚠ A fund merely ABSENT from a year is a roster change, not this defect, and
 * a fund that is zero in every year is a fund the publisher never populates.
 * Neither is flagged; flagging them would bury the one that matters.
 *
 * @param {Map<number, Map<string, number>>} nonZeroByFy  fy → fund → count of non-zero cells
 * @returns {{fy: number, fund: string, against: number}[]}
 */
export function fundPresenceGate(nonZeroByFy) {
  const years = [...nonZeroByFy.keys()].map(Number).sort((a, b) => a - b);
  const hits = [];

  for (let i = 0; i < years.length; i += 1) {
    for (const [fund, count] of nonZeroByFy.get(years[i])) {
      if (count !== 0) continue;
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= years.length) continue;
        const neighbour = nonZeroByFy.get(years[j]).get(fund);
        if (neighbour !== undefined && neighbour > 0) {
          hits.push({ fy: years[i], fund, against: years[j] });
          break;
        }
      }
    }
  }
  return hits;
}

/**
 * Share of (city, fund) pairs that may go money → rows-but-all-zero in one year
 * before the year is refused.
 *
 * ⚠⚠ MEASURED, NOT CHOSEN. Over the cached archives, per adjacent year pair:
 *     923  FY2020-FY2025   1.40% - 2.40%   (92-158 cities/yr)
 *     926  FY2010-FY2026   1.63% - 2.72%   (108-180 cities/yr)
 * and the one known publisher defect of this shape, 926 FY2027, sits at 13.78%
 * (907 hits, 794 of them Proprietary Fund). 6% clears the highest normal year
 * by more than 2x and still catches that defect with room to spare.
 */
export const CITY_FUND_ZERO_THRESHOLD = 0.06;

/**
 * Catch a year in which cities' funds were zeroed WITHOUT their rows going away.
 *
 * ⚠⚠ WHY THIS IS A RATE AND NOT A PER-CITY REFUSAL. `fundPresenceGate` above
 * asks whether a fund has any non-zero cell ANYWHERE IN IOWA, so zeroing one
 * city's Proprietary rows moves the statewide count from ~3,000 to ~2,999 and
 * is invisible — while that city publishes a third light, with a tree that ties
 * perfectly. The obvious fix, refusing whenever one city's fund empties, would
 * refuse every real load: a small town genuinely ceasing to spend from a fund is
 * ORDINARY, at the 1.4-2.7% of pairs measured above. The event is noise; the
 * RATE is the signal.
 *
 * ⚠ A FINANCING CELL IS NOT EVIDENCE OF LIFE. `nonZero` must exclude the
 * financing category, so a fund whose real spending is zeroed while its transfer
 * rows survive still reads as gone.
 *
 * ⚠ A fund with NO rows this year is a roster change, not this defect. A city
 * absent from the prior year has nothing to compare and is skipped.
 *
 * @param {Map<number, Map<string, Map<string, {rows: number, nonZero: number}>>>} byFyCityFund
 * @param {number} threshold
 * @returns {{fy: number, pct: number, hits: number, pairs: number,
 *            worstFund: string, worstCount: number}[]}
 */
export function cityFundZeroGate(byFyCityFund, threshold = CITY_FUND_ZERO_THRESHOLD) {
  const years = [...byFyCityFund.keys()].map(Number).sort((a, b) => a - b);
  const out = [];

  for (let i = 1; i < years.length; i += 1) {
    const prev = byFyCityFund.get(years[i - 1]);
    const cur = byFyCityFund.get(years[i]);
    let hits = 0;
    let pairs = 0;
    const byFund = new Map();

    for (const [city, funds] of cur) {
      const prevFunds = prev.get(city);
      if (!prevFunds) continue;
      for (const [fund, e] of funds) {
        const p = prevFunds.get(fund);
        if (!p) continue;
        pairs += 1;
        if (p.nonZero > 0 && e.rows > 0 && e.nonZero === 0) {
          hits += 1;
          byFund.set(fund, (byFund.get(fund) ?? 0) + 1);
        }
      }
    }

    if (!pairs) continue;
    const pct = hits / pairs;
    if (pct <= threshold) continue;
    const worst = [...byFund.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push({
      fy: years[i],
      pct,
      hits,
      pairs,
      worstFund: worst ? worst[0] : '',
      worstCount: worst ? worst[1] : 0,
    });
  }
  return out;
}

/** The three fund scopes these datasets can support. */
export const SCOPES = Object.freeze(['all_funds', 'general_fund', 'total_governmental']);

export const GENERAL_FUND = 'General Fund';
export const PROPRIETARY_FUND = 'Proprietary Fund';

/**
 * The seven funds the publisher uses.
 *
 * ⭐ They split cleanly into SIX governmental plus Proprietary, which is what
 * makes `total_governmental` exactly derivable here — something family A could
 * not offer, because 925/928 carry no fund column at all.
 */
export const KNOWN_FUNDS = Object.freeze(new Set([
  GENERAL_FUND,
  'Special Revenue Fund',
  'TIF Special Revenue Fund',
  'Debt Service Fund',
  'Capital Projects Fund',
  'Permanent Fund',
  PROPRIETARY_FUND,
]));

/**
 * Shown in place of a blank line-item label.
 *
 * ⚠ 923 and 924 carry blank `line_item` strings holding $277M and $314M
 * OUTSIDE the excluded categories. Dropping them would lose real money; the
 * label is descriptive and states no verdict about the filing.
 */
export const BLANK_LEAF_LABEL = '(no line item given)';

/** Dollars of slack allowed in a tie. */
const TIE_TOLERANCE = 0.5;

/**
 * @param {string} fund
 * @param {string} scope
 * @returns {boolean}
 * @throws {Error} on an unknown scope
 */
export function fundInScope(fund, scope) {
  if (!SCOPES.includes(scope)) {
    throw new Error(
      `Iowa DOM: unknown fund scope "${scope}" (expected one of ${SCOPES.join(', ')}). `
      + 'These datasets do not separate operating from capital within a fund, so '
      + '`governmental_operating` is NOT derivable and must not be asserted.',
    );
  }
  if (scope === 'all_funds') return true;
  if (scope === 'general_fund') return fund === GENERAL_FUND;
  return fund !== PROPRIETARY_FUND;
}

/**
 * Parse a publisher money cell.
 *
 * ⚠ Blank and explicit `0` BOTH mean "no money", and the publisher flips
 * between them by year in both directions (923/924 switch blank→0 at FY2023;
 * 926 goes the other way at FY2025 with 152,372 blanks). Measured, not assumed.
 *
 * @param {string} raw
 * @returns {number}
 */
export function money(raw) {
  const v = String(raw ?? '').trim();
  if (v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n)) {
    throw new Error(
      `Iowa DOM: money cell ${JSON.stringify(raw)} is not a number. The file's shape has changed.`,
    );
  }
  return n;
}

/**
 * Build the tree for ONE (city, fiscal year) at one scope.
 *
 * Depth is **three** for `all_funds` and `total_governmental`
 * (fund → program → line item) and **two** for `general_fund`
 * (program → line item), because at that scope the root already IS the fund
 * and a single node above everything would be a click carrying no information.
 *
 * `total` is re-derived from the ROWS — every in-scope, non-financing cell,
 * before any grouping or pruning — while the children are grouped, pruned and
 * summed, so the tie can genuinely fail. A database-side `total = Σ items`
 * check is fully tautological and proves nothing.
 *
 * ⚠⚠ BE PRECISE ABOUT WHAT THE TIE COVERS, because the two sides share their
 * upstream filters and an earlier version of this comment overstated it.
 *
 *   IT CATCHES  a grouping or pruning regression — notably pruning on a
 *               program's NET sum instead of each leaf's own amount, which
 *               would silently drop a program holding +100 and −100.
 *   IT CANNOT   a wrong `finCategory` or `fundInScope`. Both the root and the
 *               children apply the same two filters, so a mis-set financing
 *               category inflates BOTH by the same ~30% and ties perfectly.
 *               `checkFundTree` cannot see it either: it compares node names
 *               against that same wrong string.
 *
 * ⭐ That hole is closed OUTSIDE the tie, by `gateReport` refusing a file in
 * which the descriptor's financing category matches no row at all.
 *
 * @param {string[][]} rows   rows for one city-year
 * @param {{fund: number, mid: number, leaf: number, money: number}} ix
 * @param {typeof BY_FUND[923]} descriptor
 * @param {string} scope
 * @returns {{total: number, children: {name: string, amount: number, children: object[]}[]}}
 */
export function buildFundTree(rows, ix, descriptor, scope) {
  let total = 0;
  /** @type {Map<string, Map<string, Map<string, number>>>} */
  const grouped = new Map();

  for (const r of rows) {
    const fund = String(r[ix.fund] ?? '').trim();
    const mid = String(r[ix.mid] ?? '').trim();
    if (mid === descriptor.finCategory) continue;      // transfers / financing
    if (!fundInScope(fund, scope)) continue;

    const amount = money(r[ix.money]);
    total += amount;

    const leafRaw = String(r[ix.leaf] ?? '').trim();
    const leaf = leafRaw === '' ? BLANK_LEAF_LABEL : leafRaw;

    if (!grouped.has(fund)) grouped.set(fund, new Map());
    const byMid = grouped.get(fund);
    if (!byMid.has(mid)) byMid.set(mid, new Map());
    const byLeaf = byMid.get(mid);
    byLeaf.set(leaf, (byLeaf.get(leaf) ?? 0) + amount);
  }

  const byName = (a, b) => a.name.localeCompare(b.name);

  /** Programs → line items, with zero leaves pruned. */
  const midNodes = (byMid) => [...byMid.entries()]
    .map(([name, byLeaf]) => {
      // ⚠ Pruning is on the LEAF'S OWN amount, never on the parent's sum: a
      // program holding +100 and -100 nets to zero but both leaves are real.
      const children = [...byLeaf.entries()]
        .filter(([, amount]) => amount !== 0)
        .map(([leafName, amount]) => ({ name: leafName, amount, children: [] }))
        .sort(byName);
      return { name, amount: children.reduce((s, c) => s + c.amount, 0), children };
    })
    .filter((node) => node.children.length > 0)
    .sort(byName);

  let children;
  if (scope === 'general_fund') {
    children = midNodes(grouped.get(GENERAL_FUND) ?? new Map());
  } else {
    children = [...grouped.entries()]
      .map(([name, byMid]) => {
        const kids = midNodes(byMid);
        return { name, amount: kids.reduce((s, c) => s + c.amount, 0), children: kids };
      })
      .filter((node) => node.children.length > 0)
      .sort(byName);
  }

  return { total, children };
}

/**
 * Refuse a tree that must not be written.
 *
 * @param {{total: number, children: object[]}} tree
 * @param {typeof BY_FUND[923]} descriptor
 * @param {string} scope
 * @throws {Error}
 */
export function checkFundTree(tree, descriptor, scope) {
  if (!SCOPES.includes(scope)) throw new Error(`Iowa DOM: unknown fund scope "${scope}".`);

  // ⚠⚠ Only funds that SURVIVED pruning are checked. 929 carries a phantom
  // "Debt Service" (distinct from "Debt Service Fund") across 946 rows in
  // FY2009-10, every one of them $0 — refusing on its mere presence would
  // throw away two legitimate years. A fund carrying MONEY that the publisher
  // has newly introduced is a different thing and must stop the load, because
  // `total_governmental` is defined as "not Proprietary" and would otherwise
  // absorb it silently.
  if (scope !== 'general_fund') {
    for (const fund of tree.children) {
      if (!KNOWN_FUNDS.has(fund.name)) {
        throw new Error(
          `Iowa DOM: unrecognised fund "${fund.name}" carrying ${fund.amount}. `
          + `Known funds are ${[...KNOWN_FUNDS].join(', ')}. A new fund must be classified `
          + 'deliberately — "not Proprietary" would sweep it into total_governmental.',
        );
      }
    }
  }

  const walk = (node) => {
    if (node.name === descriptor.finCategory) {
      throw new Error(
        `Iowa DOM: tree carries the excluded category "${node.name}". Transfers and financing `
        + 'flows are a wash between funds; writing one inflates this city by roughly 30%.',
      );
    }
    if (node.children.length > 0) {
      const sum = node.children.reduce((s, c) => s + c.amount, 0);
      if (Math.abs(sum - node.amount) > TIE_TOLERANCE) {
        throw new Error(
          `Iowa DOM: node "${node.name}" does not tie — it is ${node.amount} but its children `
          + `sum to ${sum} (difference ${node.amount - sum}).`,
        );
      }
      node.children.forEach(walk);
    }
  };
  tree.children.forEach(walk);

  const sum = tree.children.reduce((s, c) => s + c.amount, 0);
  if (Math.abs(sum - tree.total) > TIE_TOLERANCE) {
    throw new Error(
      `Iowa DOM: root ${tree.total} does not tie to the sum of its children ${sum} `
      + `(difference ${tree.total - sum}). The root is re-derived from the publisher's rows, `
      + 'so this check can genuinely fail.',
    );
  }
}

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

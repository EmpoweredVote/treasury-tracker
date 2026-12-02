import { describe, it, expect } from 'vitest';
import {
  BY_FUND, SCOPES, KNOWN_FUNDS, GENERAL_FUND, PROPRIETARY_FUND,
  fundInScope, buildFundTree, checkFundTree, BLANK_LEAF_LABEL,
} from '../scripts/lib/iaDomByFund.mjs';

/** Column layout used by every fixture below. */
const IX = { fund: 0, mid: 1, leaf: 2, money: 3 };
const row = (fund, mid, leaf, money) => [fund, mid, leaf, String(money)];

const D923 = BY_FUND[923];   // finCategory 'Other Financing Uses'
const D926 = BY_FUND[926];   // finCategory 'Transfers'

/** Depth-first node lookup by name. */
const find = (nodes, name) => nodes.find((n) => n.name === name);

describe('fundInScope', () => {
  it('admits every known fund to all_funds', () => {
    for (const fund of KNOWN_FUNDS) {
      expect(fundInScope(fund, 'all_funds'), fund).toBe(true);
    }
  });

  it('admits only the General Fund to general_fund', () => {
    expect(fundInScope(GENERAL_FUND, 'general_fund')).toBe(true);
    expect(fundInScope('Special Revenue Fund', 'general_fund')).toBe(false);
    expect(fundInScope(PROPRIETARY_FUND, 'general_fund')).toBe(false);
  });

  it('excludes ONLY Proprietary from total_governmental', () => {
    // The seven funds split cleanly into six governmental plus Proprietary.
    expect(fundInScope(PROPRIETARY_FUND, 'total_governmental')).toBe(false);
    for (const fund of KNOWN_FUNDS) {
      if (fund === PROPRIETARY_FUND) continue;
      expect(fundInScope(fund, 'total_governmental'), fund).toBe(true);
    }
  });

  it('THROWS on a scope it does not know', () => {
    expect(() => fundInScope(GENERAL_FUND, 'governmental_operating')).toThrow(/governmental_operating/);
  });
});

describe('buildFundTree', () => {
  it('builds fund → program → line item for all_funds', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Public Safety', 'Fire', 50),
      row(GENERAL_FUND, 'Public Works', 'Streets', 25),
      row('Debt Service Fund', 'Debt Service', 'Principal', 10),
    ];

    const tree = buildFundTree(rows, IX, D923, 'all_funds');

    expect(tree.total).toBe(185);
    expect(tree.children.map((c) => c.name)).toEqual(['Debt Service Fund', 'General Fund']);

    const gf = find(tree.children, GENERAL_FUND);
    expect(gf.amount).toBe(175);
    expect(gf.children.map((c) => c.name)).toEqual(['Public Safety', 'Public Works']);

    const ps = find(gf.children, 'Public Safety');
    expect(ps.amount).toBe(150);
    expect(ps.children.map((c) => [c.name, c.amount])).toEqual([['Fire', 50], ['Police', 100]]);
    expect(ps.children[0].children).toEqual([]);
  });

  it('builds a TWO-level tree for general_fund — programs at the top', () => {
    // The scope IS the fund, so a single "General Fund" node above everything
    // would be one click that tells the reader nothing.
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row('Special Revenue Fund', 'Public Works', 'Streets', 999),
    ];

    const tree = buildFundTree(rows, IX, D923, 'general_fund');

    expect(tree.total).toBe(100);
    expect(tree.children.map((c) => c.name)).toEqual(['Public Safety']);
    expect(tree.children[0].children.map((c) => c.name)).toEqual(['Police']);
  });

  it('drops Proprietary for total_governmental but keeps it for all_funds', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(PROPRIETARY_FUND, 'Business Type / Enterprise', 'Sewer', 400),
    ];

    expect(buildFundTree(rows, IX, D923, 'all_funds').total).toBe(500);

    const gov = buildFundTree(rows, IX, D923, 'total_governmental');
    expect(gov.total).toBe(100);
    expect(find(gov.children, PROPRIETARY_FUND)).toBeUndefined();
  });

  it('excludes the financing category at EVERY scope', () => {
    // Measured: including transfers moves adopted General Fund revenue ÷
    // expenditure from 1.27-1.33 to 1.39-1.43 — further from balance. The
    // ratio is how Iowa cities budget, not an artifact of the rule.
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Other Financing Uses', 'Regular transfers out', 60),
    ];

    for (const scope of SCOPES) {
      const tree = buildFundTree(rows, IX, D923, scope);
      expect(tree.total, scope).toBe(100);
    }
  });

  it('uses each dataset OWN financing category', () => {
    // 926 calls transfers out "Transfers"; 923 calls it "Other Financing Uses".
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Transfers', 'Regular Transfers Out', 60),
    ];

    expect(buildFundTree(rows, IX, D926, 'all_funds').total).toBe(100);
    // Under 923's descriptor "Transfers" is NOT the financing category, so it stays.
    expect(buildFundTree(rows, IX, D923, 'all_funds').total).toBe(160);
  });

  it('prunes zero and blank leaves but KEEPS negative ones', () => {
    // Measured: negatives are rare but real — up to -$31.4M across 30 rows in
    // 923 FY2021. Treating them as "no money" would silently raise a city.
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Public Safety', 'Refund', -30),
      row(GENERAL_FUND, 'Public Safety', 'Unused', 0),
      row(GENERAL_FUND, 'Public Safety', 'Blank', ''),
    ];

    const tree = buildFundTree(rows, IX, D923, 'all_funds');
    const ps = find(find(tree.children, GENERAL_FUND).children, 'Public Safety');

    expect(ps.children.map((c) => c.name)).toEqual(['Police', 'Refund']);
    expect(tree.total).toBe(70);
  });

  it('ties when negative leaves are present', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Public Safety', 'Refund', -30),
    ];

    const tree = buildFundTree(rows, IX, D923, 'all_funds');
    expect(() => checkFundTree(tree, D923, 'all_funds')).not.toThrow();
  });

  it('labels a blank leaf label rather than dropping it', () => {
    // Measured: $277M in 923 and $314M in 924 sit under a blank line_item
    // OUTSIDE the excluded categories. Dropping them loses real money.
    const rows = [
      row(GENERAL_FUND, 'Public Safety', '', 42),
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
    ];

    const tree = buildFundTree(rows, IX, D923, 'all_funds');
    const ps = find(find(tree.children, GENERAL_FUND).children, 'Public Safety');

    expect(ps.children.map((c) => c.name)).toContain(BLANK_LEAF_LABEL);
    expect(find(ps.children, BLANK_LEAF_LABEL).amount).toBe(42);
    expect(tree.total).toBe(142);
  });

  it('keeps publisher labels verbatim, including the typo', () => {
    const rows = [row(GENERAL_FUND, 'Micellaneous', 'Other', 10)];
    const tree = buildFundTree(rows, IX, BY_FUND[924], 'all_funds');
    expect(find(tree.children, GENERAL_FUND).children[0].name).toBe('Micellaneous');
  });

  it('sorts siblings by name at every level', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Works', 'Streets', 1),
      row(GENERAL_FUND, 'Culture & Recreation', 'Library', 1),
      row('Capital Projects Fund', 'Capital Projects', 'Build', 1),
    ];

    const tree = buildFundTree(rows, IX, D926, 'all_funds');
    expect(tree.children.map((c) => c.name)).toEqual(['Capital Projects Fund', 'General Fund']);
    expect(find(tree.children, GENERAL_FUND).children.map((c) => c.name))
      .toEqual(['Culture & Recreation', 'Public Works']);
  });

  it('drops a zero-only unrecognised fund', () => {
    // 929 carries a phantom "Debt Service" (distinct from "Debt Service Fund")
    // in FY2009-10 only: 946 rows, all $0. It must not refuse those years.
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row('Debt Service', 'Debt Service', 'Principal', 0),
    ];

    const tree = buildFundTree(rows, IX, BY_FUND[929], 'all_funds');
    expect(find(tree.children, 'Debt Service')).toBeUndefined();
    expect(() => checkFundTree(tree, BY_FUND[929], 'all_funds')).not.toThrow();
  });
});

describe('checkFundTree', () => {
  it('THROWS when an unrecognised fund carries money', () => {
    // A fund the publisher has newly introduced must stop the load, not be
    // swept into total_governmental on the strength of "not Proprietary".
    const rows = [row('Enterprise Reserve Fund', 'Public Safety', 'Police', 100)];
    const tree = buildFundTree(rows, IX, BY_FUND[929], 'all_funds');

    expect(() => checkFundTree(tree, BY_FUND[929], 'all_funds'))
      .toThrow(/Enterprise Reserve Fund/);
  });

  it('THROWS when the root does not equal the sum of its children', () => {
    const rows = [row(GENERAL_FUND, 'Public Safety', 'Police', 100)];
    const tree = buildFundTree(rows, IX, D923, 'all_funds');

    tree.children[0].amount = 999;          // tamper after construction

    expect(() => checkFundTree(tree, D923, 'all_funds')).toThrow(/does not tie|tie/i);
  });

  it('THROWS when an inner node does not equal the sum of its children', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(GENERAL_FUND, 'Public Works', 'Streets', 50),
    ];
    const tree = buildFundTree(rows, IX, D923, 'all_funds');

    find(find(tree.children, GENERAL_FUND).children, 'Public Safety').amount = 7;

    expect(() => checkFundTree(tree, D923, 'all_funds')).toThrow(/tie/i);
  });

  it('THROWS when the tree carries the excluded financing category', () => {
    const tree = {
      total: 60,
      children: [{
        name: GENERAL_FUND,
        amount: 60,
        children: [{ name: 'Other Financing Uses', amount: 60, children: [] }],
      }],
    };

    expect(() => checkFundTree(tree, D923, 'all_funds')).toThrow(/Other Financing Uses/);
  });

  it('accepts a well-formed tree at every scope', () => {
    const rows = [
      row(GENERAL_FUND, 'Public Safety', 'Police', 100),
      row(PROPRIETARY_FUND, 'Business Type / Enterprise', 'Sewer', 400),
    ];

    for (const scope of SCOPES) {
      const tree = buildFundTree(rows, IX, D923, scope);
      expect(() => checkFundTree(tree, D923, scope), scope).not.toThrow();
    }
  });
});

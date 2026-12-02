import { describe, it, expect } from 'vitest';
import {
  dedupRows, EXCLUDED_LEAVES, LEAF_COUNT, classifyCityYear, buildTree, checkTree, FY_WINDOW, inWindow, parseCsv,
} from '../scripts/lib/iaDom.mjs';

const row = (id, budget, actual) => ({ record_id: id, budget, actual });

/** The 9 operating leaves that survive the transfer exclusion. */
const OP = [
  'General Government', 'Public Safety', 'Public Works', 'Health and Social Services',
  'Culture and Recreation', 'Community and Economic Development', 'Debt Service',
  'Capital Projects', 'Business Type / Enterprise',
];
const opRows = (vals = []) => OP.map((f, i) => ({ function: f, actual: String(vals[i] ?? 1) }));

describe('dedupRows', () => {
  it('collapses byte-identical copies — the FY2018 export shape', () => {
    // 8,661 record_ids appear exactly twice in the publisher's FY2018
    // expenditure file. Summing without dedup doubles ~866 of 941 cities.
    const out = dedupRows([row('a', '1', '2'), row('a', '1', '2'), row('b', '3', '4')]);
    expect(out).toHaveLength(2);
  });

  it('THROWS when two copies of one record_id disagree', () => {
    // Today all 8,661 pairs agree, so "keep the first" would pass silently.
    // A future refresh carrying a real conflict must stop the load, not
    // publish one arbitrary value.
    expect(() => dedupRows([row('a', '1', '2'), row('a', '1', '999')])).toThrow(/a/);
  });

  it('treats a differing budget as a conflict too, not only actual', () => {
    expect(() => dedupRows([row('a', '1', '2'), row('a', '99', '2')])).toThrow();
  });
});

describe('classifyCityYear', () => {
  it('excludes Transfers Out Total and keeps 9 operating leaves', () => {
    // Transfers tie to the dollar with Total Transfers In in 908 of 940
    // cities: they are an internal wash, 30% of Des Moines' apparent spend.
    const rows = [...opRows(), { function: 'Transfers Out Total', actual: '500' }];
    const { status, leaves } = classifyCityYear(rows, 'operating');
    expect(status).toBe('ok');
    expect(leaves).toHaveLength(LEAF_COUNT);
    expect(leaves.some((l) => l.function === 'Transfers Out Total')).toBe(false);
  });

  it('excludes BOTH financing inflows and transfers on the revenue side', () => {
    expect(EXCLUDED_LEAVES.revenue.has('Total Transfers In')).toBe(true);
    expect(EXCLUDED_LEAVES.revenue.has('Proceeds of Debt')).toBe(true);
    expect(EXCLUDED_LEAVES.revenue.has('Proceeds of Capital Asset Sales')).toBe(true);
  });

  it('reports SHORT when a function row is absent — the FY2020 four', () => {
    // CARBON, JEWELL, DICKENS (Debt Service) and COLO (Public Works).
    expect(classifyCityYear(opRows().slice(0, 8), 'operating').status).toBe('short');
  });

  it('reports ALL_ZERO when every leaf is zero, so it is skipped not written as $0', () => {
    expect(classifyCityYear(opRows(new Array(9).fill(0)), 'operating').status).toBe('all_zero');
  });

  it('keeps a negative leaf — a refund is real money', () => {
    const { status, leaves } = classifyCityYear(
      opRows([-18264, 1, 1, 1, 1, 1, 1, 1, 1]), 'operating');
    expect(status).toBe('ok');
    expect(leaves.some((l) => Number(l.actual) < 0)).toBe(true);
  });
});

describe('buildTree / checkTree', () => {
  const okLeaves = (vals) => classifyCityYear(opRows(vals), 'operating').leaves;

  it('sums leaves into the root and preserves publisher labels verbatim', () => {
    const { total, children } = buildTree(okLeaves([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'operating');
    expect(total).toBe(45);
    expect(children.map((c) => c.name)).toContain('Business Type / Enterprise');
  });

  it('REFUSES a tree containing an excluded leaf', () => {
    // A regression here inflates every Iowa city by ~30%.
    const tree = { total: 500, children: [{ name: 'Transfers Out Total', amount: 500 }] };
    expect(() => checkTree(tree, 'operating')).toThrow(/Transfers Out Total/);
  });

  it('REFUSES a root that does not equal the sum of its children', () => {
    const tree = buildTree(okLeaves([]), 'operating');
    tree.total += 1000;
    expect(() => checkTree(tree, 'operating')).toThrow(/tie/i);
  });

  it('REFUSES a tree that does not carry exactly 9 leaves', () => {
    const tree = buildTree(okLeaves([]), 'operating');
    tree.children.pop();
    tree.total = tree.children.reduce((a, c) => a + c.amount, 0);
    expect(() => checkTree(tree, 'operating')).toThrow(/9/);
  });

  it('accepts a tree whose leaves include a negative amount', () => {
    const tree = buildTree(okLeaves([-18264, 0, 0, 7218, 1, 1, 1, 1, 1]), 'operating');
    expect(() => checkTree(tree, 'operating')).not.toThrow();
  });
});

describe('FY_WINDOW', () => {
  it('admits FY2007-2012 and FY2017-2018 for operating', () => {
    for (const fy of [2007, 2012, 2017, 2018]) expect(inWindow(fy, 'operating')).toBe(true);
  });

  it('REFUSES FY2013-2016 for operating — the incomplete vintage', () => {
    // 940 of 946 cities short a median of 3 of 9 functions; ~$6.4B absent.
    for (const fy of [2013, 2014, 2015, 2016]) expect(inWindow(fy, 'operating')).toBe(false);
  });

  it('admits FY2013-2016 for revenue — that file is sound', () => {
    for (const fy of [2013, 2014, 2015, 2016]) expect(inWindow(fy, 'revenue')).toBe(true);
  });

  it('REFUSES FY2024 and FY2025 on both — they carry no actuals at all', () => {
    for (const ds of ['operating', 'revenue']) {
      expect(inWindow(2024, ds)).toBe(false);
      expect(inWindow(2025, ds)).toBe(false);
    }
  });

  it('REFUSES FY2019-FY2022 on both — those years belong to family B', () => {
    // ⚠⚠ NOT because the two are different measurements. Corrected 2026-12-01:
    // 923 and 925 tie at 99.7-100% of cities in FY2019-2022 and to within 0.06%
    // statewide. They are the SAME filings at finer granularity, so loading both
    // would be a FORK — identical numbers under two data_source strings — not a
    // splice. B's three-level rows own those years.
    for (const ds of ['operating', 'revenue']) {
      for (const fy of [2019, 2020, 2021, 2022]) expect(inWindow(fy, ds), `${ds} FY${fy}`).toBe(false);
    }
  });

  it('admits FY2023 to the operating window ONLY — the family B gap', () => {
    // ⭐ 923's FY2023 slot holds FY2024's dollars, so family B has no usable
    // FY2023 expenditure detail. 925 carries a clean flat FY2023
    // ($7,924,602,718 excl. transfers), which fills the hole at lower detail.
    expect(inWindow(2023, 'operating')).toBe(true);
  });

  it('does NOT admit FY2023 to the revenue window', () => {
    // ⚠ Only the EXPENDITURE side has a hole. 924's FY2023 revenue is clean and
    // family B loads it at three scopes; adding it here would fork that year.
    expect(inWindow(2023, 'revenue')).toBe(false);
  });

  it('admits FY2023 and NOTHING ELSE beyond the original window', () => {
    // The fill is one year. It must not become a precedent for FY2019-2022.
    expect(FY_WINDOW.operating).toEqual([2007, 2008, 2009, 2010, 2011, 2012, 2017, 2018, 2023]);
  });

  it('declares the two windows as SEPARATE arrays, not one shared constant', () => {
    expect(FY_WINDOW.operating).not.toBe(FY_WINDOW.revenue);
    expect(FY_WINDOW.operating).not.toContain(2014);
    expect(FY_WINDOW.revenue).toContain(2014);
  });
});

describe('parseCsv', () => {
  it('reads a header row into object keys', () => {
    const rows = parseCsv('a,b\n1,2\n');
    expect(rows).toEqual([{ a: '1', b: '2' }]);
  });

  it('keeps a quoted field containing a comma intact', () => {
    // County and city names are publisher strings; a split on bare commas
    // would shift every later column by one.
    const rows = parseCsv('city_name,county\n"GRAND MOUND, WEST",CLINTON\n');
    expect(rows[0].city_name).toBe('GRAND MOUND, WEST');
    expect(rows[0].county).toBe('CLINTON');
  });

  it('unescapes a doubled quote inside a quoted field', () => {
    expect(parseCsv('n\n"O""BRIEN"\n')[0].n).toBe('O"BRIEN');
  });

  it('tolerates CRLF line endings', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([{ a: '1', b: '2' }]);
  });

  it('ignores a trailing blank line rather than emitting an empty row', () => {
    expect(parseCsv('a\n1\n\n')).toHaveLength(1);
  });
});

describe('classifyCityYear tells too-many apart from too-few', () => {
  it('reports MALFORMED, not short, when a 10th leaf appears', () => {
    // If the publisher adds a category, treating it as `short` skips every
    // city in that year and the run reports 0 written as a success.
    const rows = [...opRows(), { function: 'Brand New Function', actual: '5' }];
    expect(classifyCityYear(rows, 'operating').status).toBe('malformed');
  });
});

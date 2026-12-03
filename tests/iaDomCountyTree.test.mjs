import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COUNTY_DATASETS, money } from '../scripts/lib/iaDomCounty.mjs';
import { buildCountyTree, NODE_LABELS, labelFor } from '../scripts/lib/iaDomCountyTree.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Byte-extract fixtures; see tests/iaDomCountyMap.test.mjs for why. */
function rowsOf(id) {
  const lines = readFileSync(path.join(ROOT, `tests/fixtures/ia-county/${id}.csv`), 'utf8')
    .trim().split('\n');
  const header = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const cells = l.split(',');
    return Object.fromEntries(header.map((h, i) => [h, cells[i]]));
  });
}
const row = (id, name, fy) => rowsOf(id).find(
  (r) => r.county_name.toUpperCase() === name.toUpperCase() && Number(r.fiscal_year) === fy,
);

const find = (nodes, name) => nodes.find((n) => n.name === name);
const sum = (ns) => ns.reduce((a, b) => a + b, 0);
const allNames = (node) => [
  ...(node.children ?? []).map((c) => c.name),
  ...(node.children ?? []).flatMap(allNames),
];
const leafNames = (node) => (node.children ?? []).flatMap(
  (c) => ((c.children ?? []).length === 0 ? [c.name] : leafNames(c)),
);

describe('buildCountyTree — shape', () => {
  const tree = () => buildCountyTree(row(936, 'ADAIR', 2025), COUNTY_DATASETS[936]);

  it('builds the four-level revenue tree', () => {
    const sub = find(tree().children, 'Subtotal revenues');
    const net = find(sub.children, 'Net current property taxes');
    expect(net.children.map((c) => c.name)).toEqual([
      'Taxes levied on property', 'Less: uncollected delinquent', 'Less: credits to taxpayers',
    ]);
  });

  it('puts the three financing sources beside the subtotal, not inside it', () => {
    expect(tree().children.map((c) => c.name)).toEqual([
      'Subtotal revenues', 'General long-term debt', 'Operating transfers in',
      'Proceeds of capital asset',
    ]);
  });

  it('takes `total` from the PUBLISHER\'S root column, not from the children', () => {
    // Deriving it would make the tie tautological and prove nothing.
    expect(tree().total).toBe(money(row(936, 'ADAIR', 2025).total_revenues_other_sources));
  });

  it('never emits a parent column as a leaf', () => {
    // Anti-goal #2: a published TOTAL loaded as a leaf doubles the county.
    const leaves = leafNames(tree());
    for (const parent of ['Subtotal revenues', 'Net current property taxes']) {
      expect(leaves).not.toContain(parent);
    }
  });

  it('builds the three-level expenditure tree with ten service areas', () => {
    const t = buildCountyTree(row(938, 'ADAIR', 2025), COUNTY_DATASETS[938]);
    const sub = find(t.children, 'Subtotal expenditures');
    expect(sub.children).toHaveLength(10);
    expect(sub.children[0].name).toBe('Public safety and legal services');
  });
});

describe('contra lines', () => {
  it('negates a contra published POSITIVE, so it reads as a reduction', () => {
    const r = row(936, 'ADAIR', 2025);
    const net = find(find(buildCountyTree(r, COUNTY_DATASETS[936]).children,
      'Subtotal revenues').children, 'Net current property taxes');
    const credits = find(net.children, 'Less: credits to taxpayers');
    expect(money(r.less_credits_to_taxpayers)).toBeGreaterThan(0);
    expect(credits.amount).toBe(-money(r.less_credits_to_taxpayers));
    expect(credits.amount).toBeLessThan(0);
  });

  it('children sum to their parent once contra lines are negated', () => {
    const net = find(find(buildCountyTree(row(936, 'ADAIR', 2025), COUNTY_DATASETS[936]).children,
      'Subtotal revenues').children, 'Net current property taxes');
    expect(sum(net.children.map((c) => c.amount))).toBeCloseTo(net.amount, 2);
  });

  /**
   * ⚠⚠ NEGATE THE RAW VALUE, NOT THE MAGNITUDE.
   *
   * Three rows publish a contra ALREADY NEGATIVE. Measured on all three:
   *   BENTON FY2024      levied 13,866,032  credits -535,619  net 14,401,651
   *   lev - unc - cred == net                             TIES
   *   lev - |unc| - |cred| == 13,330,413                   DOES NOT
   *
   * So a negative contra ADDS BACK — a recovery — and the child is POSITIVE.
   * Benton's net legitimately EXCEEDS its gross levy. `-Math.abs(raw)` would
   * tie on 1,342 rows and be silently wrong on these three.
   */
  it.each([['BENTON', 2024], ['Dubuque', 2019], ['CERRO GORDO', 2012]])(
    'a contra published NEGATIVE becomes a positive child and still ties (%s FY%i)',
    (name, fy) => {
      const r = row(936, name, fy);
      const net = find(find(buildCountyTree(r, COUNTY_DATASETS[936]).children,
        'Subtotal revenues').children, 'Net current property taxes');
      expect(sum(net.children.map((c) => c.amount))).toBeCloseTo(net.amount, 2);

      const negativelyPublished = net.children.filter(
        (c) => c.name.startsWith('Less:') && c.amount > 0,
      );
      expect(negativelyPublished.length).toBeGreaterThan(0);
    },
  );

  it('leaves Benton FY2024 with a net ABOVE its gross levy, as published', () => {
    const r = row(936, 'BENTON', 2024);
    expect(money(r.net_current_property_taxes))
      .toBeGreaterThan(money(r.taxes_levied_on_property));
  });
});

describe('excluded columns', () => {
  it('keeps the budgeted fund-balance lines out of the revenue tree', () => {
    const t = buildCountyTree(row(937, 'ADAIR', 2025), COUNTY_DATASETS[937]);
    const names = allNames(t);
    expect(names).not.toContain('Beginning fund balances');
    expect(names).not.toContain('Total resources');
  });

  it('keeps the budgeted balancing lines out of the expenditure tree', () => {
    const t = buildCountyTree(row(939, 'ADAIR', 2026), COUNTY_DATASETS[939]);
    const names = allNames(t);
    for (const n of ['Increase/decrease in reserves', 'Total ending fund balance',
      'Total requirements']) {
      expect(names).not.toContain(n);
    }
  });
});

describe('a column that did not exist yet', () => {
  it('builds FY2005 with refunded debt as a zero node, not a hole', () => {
    const t = buildCountyTree(row(939, 'ADAIR', 2005), COUNTY_DATASETS[939]);
    const refunded = find(t.children, 'Refunded debt payments to escrow');
    expect(refunded.amount).toBe(0);
    expect(sum(t.children.map((c) => c.amount))).toBeCloseTo(t.total, 2);
  });
});

describe('the publisher\'s own arithmetic errors', () => {
  it('stores MONTGOMERY FY2012 as published, parent not equal to children', () => {
    // Spec §5.4: loaded unrepaired. TT must not print a number Iowa DOM never did.
    const r = row(936, 'MONTGOMERY', 2012);
    const t = buildCountyTree(r, COUNTY_DATASETS[936]);
    expect(t.total).toBe(money(r.total_revenues_other_sources));
    expect(sum(t.children.map((c) => c.amount))).not.toBeCloseTo(t.total, 2);
  });
});

describe('NODE_LABELS', () => {
  it('gives actual and adopted the SAME label for the same concept', () => {
    // 936/937 and 938/939 name the same things differently. Unifying the labels
    // is what makes an actual tree and an adopted tree comparable on screen.
    expect(labelFor('subtotal_revenues')).toBe(labelFor('subtotal_revenue'));
    expect(labelFor('proceeds_of_capital_asset')).toBe(labelFor('fixed_asset_sales'));
    expect(labelFor('licenses_permits')).toBe(labelFor('licenses_and_permits'));
    expect(labelFor('subtotal_expenditures')).toBe(labelFor('sub_total_expenditures'));
    expect(labelFor('mental_health_id_dd')).toBe(labelFor('mental_health_mr_dd'));
    expect(labelFor('refunded_debt_payments_to_escrow')).toBe(labelFor('refunded_debt_escrow'));
  });

  it('is reader-facing English, not a title-cased column name', () => {
    expect(labelFor('mental_health_id_dd')).toBe('Mental health, ID and DD');
    expect(labelFor('co_environment_education')).toBe('County environment and education');
    expect(labelFor('nonprogram_current')).toBe('Non-program current');
  });

  it('covers every mapped column of every dataset', () => {
    for (const d of Object.values(COUNTY_DATASETS)) {
      for (const col of [d.root, ...Object.keys(d.parents), ...Object.values(d.parents).flat()]) {
        expect(NODE_LABELS[col], `missing label for ${col}`).toBeTruthy();
      }
    }
  });

  it('THROWS on a column it has no label for, rather than inventing one', () => {
    expect(() => labelFor('some_new_column')).toThrow(/no reader-facing label/);
  });
});

import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceNameFor, planYear, AXES } from '../scripts/loadIaStatewide.mjs';

const FIXTURE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ia',
);

describe('sourceNameFor', () => {
  it('names the scope and both exclusions, as PA and MI do', () => {
    expect(sourceNameFor({ dataset: 'operating', fiscalYear: 2018 })).toBe(
      'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
      + '(FY2018 actual, all funds, excl. transfers and financing sources)',
    );
  });

  it('names the revenue side with its own form title', () => {
    expect(sourceNameFor({ dataset: 'revenue', fiscalYear: 2018 })).toBe(
      'Iowa DOM City Budget and Actual Revenue — Revenue by Source '
      + '(FY2018 actual, all funds, excl. transfers and financing sources)',
    );
  });
});

describe('planYear', () => {
  it('writes only sound city-years, each with exactly 9 leaves', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.children.length === 9)).toBe(true);
  });

  it('skips the short and all-zero cities, with a reason for each', async () => {
    const { skipped } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((s) => typeof s.reason === 'string' && s.reason)).toBe(true);
    expect(skipped.map((s) => s.reason)).toContain('short');
    expect(skipped.map((s) => s.reason)).toContain('all_zero');
  });

  it('never writes a skipped city as $0', async () => {
    const { rows, skipped } = await planYear(FIXTURE_DIR, 2018, 'operating');
    const written = new Set(rows.map((r) => r.cityCode));
    expect(skipped.some((s) => written.has(s.cityCode))).toBe(false);
  });

  it('loads the side that exists when a city is in one dataset only', async () => {
    // 80G753 is in the operating fixture and not the revenue one. Planning
    // revenue must simply not mention it, never synthesise a zero tree.
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'revenue');
    expect(rows.some((r) => r.cityCode === '80G753')).toBe(false);
  });

  it('counts the checks it ran, so a no-op year can be refused', async () => {
    const { checksRun } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(checksRun).toBeGreaterThan(0);
  });

  it('REFUSES a year outside the dataset window', async () => {
    await expect(planYear(FIXTURE_DIR, 2014, 'operating')).rejects.toThrow(/window/i);
  });

  it('ties every planned root to the sum of its own leaves', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    for (const r of rows) {
      const sum = r.children.reduce((a, c) => a + c.amount, 0);
      expect(Math.abs(sum - r.total)).toBeLessThan(0.5);
    }
  });
});

describe('AXES', () => {
  it('declares all_funds — the revenue file includes enterprise, measured at 1.082', () => {
    expect(AXES.fund_scope).toBe('all_funds');
  });

  it('declares actual, not adopted', () => {
    expect(AXES.basis).toBe('actual');
  });

  it('declares derived — the root is published rows LESS the excluded leaves', () => {
    expect(AXES.derivation).toBe('derived');
  });

  it('leaves audit_grade and accounting_basis UNKNOWN — no evidence exists yet', () => {
    // Iowa Code ch. 11 splits audits by population, but this filing goes to the
    // Department of Management while the audit goes to the Auditor of State.
    // An entry is created when its evidence is, never before.
    expect(AXES.audit_grade).toBe('unknown');
    expect(AXES.accounting_basis).toBe('unknown');
  });

  it('starts the fiscal year in July, read from the file not hardcoded', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows[0].axes.fiscal_year_start_month).toBe(7);
  });

  it('carries a sourceDate on every planned row, or the chip will not render', async () => {
    // The MA family had source_url on all 16,826 rows and source_date on none;
    // one `&&` in the API then cost 24,573 budgets their source chip.
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.sourceDate)).toBe(true);
  });

  it('cites the landing page on every planned row', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.sourceUrl === 'https://data.iowa.gov/catalog/dataset/925')).toBe(true);
  });
});

describe('the tie oracle can actually fail', () => {
  it('catches a leaf amount that disagrees with the publisher row it came from', async () => {
    // Guard against the tie being tautological. buildTree maps leaves to
    // amounts; the oracle re-reads `actual` off the publisher rows, filtered
    // by the exclusion set. Corrupt one leaf and the two paths must disagree.
    const { buildTree, checkTree, classifyCityYear } = await import('../scripts/lib/iaDom.mjs');
    const { oracleTotal } = await import('../scripts/loadIaStatewide.mjs');
    const rows = [
      ...['General Government', 'Public Safety', 'Public Works', 'Health and Social Services',
        'Culture and Recreation', 'Community and Economic Development', 'Debt Service',
        'Capital Projects', 'Business Type / Enterprise'].map((f) => ({ function: f, actual: '10' })),
      { function: 'Transfers Out Total', actual: '999' },
    ];
    const { leaves } = classifyCityYear(rows, 'operating');
    const tree = buildTree(leaves, 'operating');
    tree.children[0].amount += 1;              // a mis-mapped column
    tree.total = oracleTotal(rows, 'operating');
    expect(() => checkTree(tree, 'operating')).toThrow(/tie/i);
  });

  it('excludes the transfer row from the oracle total too', async () => {
    const { oracleTotal } = await import('../scripts/loadIaStatewide.mjs');
    const rows = [{ function: 'Public Safety', actual: '10' },
      { function: 'Transfers Out Total', actual: '999' }];
    expect(oracleTotal(rows, 'operating')).toBe(10);
  });
});

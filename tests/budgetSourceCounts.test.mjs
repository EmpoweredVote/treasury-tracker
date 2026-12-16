import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceCountsFromRpc, axisCountsFromRpc } from '../scripts/lib/budgetSourceCounts.mjs';

/**
 * classifyFundScope.mjs counts rows per data_source with treasury.budget_source_counts() instead of reading every
 * row of treasury.budgets. The function returns one jsonb object; these tests pin how the script reads it and the
 * migration's access rules.
 */
describe('sourceCountsFromRpc', () => {
  it('turns the jsonb object into a Map of source -> rows', () => {
    const m = sourceCountsFromRpc({ 'a': 3, 'b': 1 });
    expect([...m]).toEqual([['a', 3], ['b', 1]]);
  });

  it('reads an empty table as an empty map', () => {
    expect(sourceCountsFromRpc({}).size).toBe(0);
  });

  it('refuses a set of rows, null, or a bad count rather than feed the partition gate a wrong total', () => {
    expect(() => sourceCountsFromRpc([{ data_source: 'a', n: 1 }])).toThrow(/expected an object/);
    expect(() => sourceCountsFromRpc(null)).toThrow(/expected an object/);
    expect(() => sourceCountsFromRpc({ a: '3' })).toThrow(/bad count for a/);
    expect(() => sourceCountsFromRpc({ a: -1 })).toThrow(/bad count for a/);
    expect(() => sourceCountsFromRpc({ a: 1.5 })).toThrow(/bad count for a/);
  });
});

describe('migration 20261216120000_budget_source_counts.sql', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261216120000_budget_source_counts.sql', import.meta.url), 'utf8');

  it('is SECURITY INVOKER, callable by service_role only', () => {
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION treasury\.budget_source_counts\(\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION treasury\.budget_source_counts\(\) TO service_role;/);
  });

  it('returns one jsonb object, so PostgREST db-max-rows = 1000 cannot truncate it', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION treasury\.budget_source_counts\(\)\s+RETURNS jsonb\s/);
  });
});

/** What stampBudgetAxes.mjs built from every row before 2026-12-16, kept here as the reference. */
function walkFold(rows) {
  const counts = new Map();
  for (const r of rows) {
    if (!counts.has(r.data_source)) {
      counts.set(r.data_source, { rows: 0, years: new Map(), current: { basis: new Map(), reporting_entity: new Map() } });
    }
    const g = counts.get(r.data_source);
    g.rows += 1;
    const fyKey = `${r.fiscal_year}|${r.fiscal_year_start_month ?? ''}`;
    g.years.set(fyKey, (g.years.get(fyKey) ?? 0) + 1);
    for (const col of ['basis', 'reporting_entity']) g.current[col].set(r[col], (g.current[col].get(r[col]) ?? 0) + 1);
  }
  return counts;
}

/** What GROUP BY the five columns returns for the same rows. */
function groupBy(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = JSON.stringify([r.data_source, r.fiscal_year, r.fiscal_year_start_month, r.basis, r.reporting_entity]);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].map(([k, n]) => [...JSON.parse(k), n]);
}

describe('axisCountsFromRpc', () => {
  const rows = [];
  for (let i = 0; i < 500; i++) {
    rows.push({
      data_source: `src-${i % 7}`,
      fiscal_year: 2018 + (i % 5),
      fiscal_year_start_month: i % 3 === 0 ? 7 : 1,
      basis: ['actual', 'budget', 'unknown'][i % 3],
      reporting_entity: ['primary', 'unknown'][i % 2],
    });
  }

  it('builds exactly the map the old row walk built', () => {
    expect(axisCountsFromRpc(groupBy(rows))).toEqual(walkFold(rows));
  });

  it('reads an empty table as an empty map', () => {
    expect(axisCountsFromRpc([]).size).toBe(0);
  });

  it('refuses an object, a short group, or a bad count', () => {
    expect(() => axisCountsFromRpc({})).toThrow(/expected an array/);
    expect(() => axisCountsFromRpc([['a', 2020, 1, 'actual', 'primary']])).toThrow(/bad group/);
    expect(() => axisCountsFromRpc([['a', 2020, 1, 'actual', 'primary', 0]])).toThrow(/bad count for a/);
    expect(() => axisCountsFromRpc([['a', 2020, 1, 'actual', 'primary', '3']])).toThrow(/bad count for a/);
  });
});

describe('migration 20261216150000_budget_axis_source_counts.sql', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261216150000_budget_axis_source_counts.sql', import.meta.url), 'utf8');

  it('is SECURITY INVOKER, callable by service_role only, and returns one jsonb value', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION treasury\.budget_axis_source_counts\(\)\s+RETURNS jsonb\s/);
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION treasury\.budget_axis_source_counts\(\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION treasury\.budget_axis_source_counts\(\) TO service_role;/);
  });

  it('carries the covering index the function needs for an index-only scan', () => {
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_budgets_source_axes\s+ON treasury\.budgets \(data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity\)/);
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceCountsFromRpc } from '../scripts/lib/budgetSourceCounts.mjs';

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

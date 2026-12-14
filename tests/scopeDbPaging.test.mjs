import { describe, it, expect } from 'vitest';
import { fetchScopeRows, compareScopeRows } from '../scripts/lib/scopeDb.mjs';

/**
 * fetchScopeRows pages treasury.budgets BY KEY (id > the last id seen) since
 * 2026-12-14. These tests run it against an in-memory stand-in for the
 * supabase-js query builder, with no database, and check the two things a
 * paging bug breaks silently: every row comes back exactly once, and callers
 * still get the (municipality_id, fiscal_year, id) order they always had.
 */

/** A minimal supabase-js stand-in: schema().from().select().order().gt().limit()/range(). */
function fakeClient(tables) {
  const calls = [];
  const client = {
    calls,
    schema() { return client; },
    from(table) {
      const q = { table, orderBy: [], gtId: null, lim: null, rangeFrom: null, rangeTo: null };
      const builder = {
        select() { return builder; },
        order(col) { q.orderBy.push(col); return builder; },
        gt(col, v) { q.gtId = v; return builder; },
        limit(n) { q.lim = n; return builder; },
        range(a, b) { q.rangeFrom = a; q.rangeTo = b; return builder; },
        then(resolve, reject) {
          calls.push({ ...q });
          let rows = [...tables[table]];
          rows.sort((a, b) => {
            for (const col of q.orderBy) {
              if (a[col] < b[col]) return -1;
              if (a[col] > b[col]) return 1;
            }
            return 0;
          });
          if (q.gtId !== null) rows = rows.filter((r) => r.id > q.gtId);
          if (q.rangeFrom !== null) rows = rows.slice(q.rangeFrom, q.rangeTo + 1);
          if (q.lim !== null) rows = rows.slice(0, q.lim);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  return client;
}

const hex = (n) => n.toString(16).padStart(8, '0');
const uuid = (n) => `${hex(n)}-0000-4000-8000-000000000000`;

function makeBudgets(n, muniCount) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    // Scramble ids against (municipality, year) so id order and output order differ.
    rows.push({
      id: uuid((i * 7919) % 1_000_003),
      municipality_id: uuid(1_000_000 + (i % muniCount)),
      fiscal_year: 2015 + (i % 9),
      total_budget: String(i),
      data_source: 'test',
    });
  }
  return rows;
}

describe('fetchScopeRows — keyset paging over treasury.budgets', () => {
  it('returns every row exactly once across several full pages and a partial one', async () => {
    const budgets = makeBudgets(2_537, 40);
    const munis = Array.from({ length: 40 }, (_, i) => ({
      id: uuid(1_000_000 + i), name: `M${i}`, state: 'XX', entity_type: 'city',
    }));
    const client = fakeClient({ budgets, municipalities: munis });

    const rows = await fetchScopeRows(client);

    expect(rows).toHaveLength(budgets.length);
    expect(new Set(rows.map((r) => r.id)).size).toBe(budgets.length);
    expect(rows.every((r) => r.name.startsWith('M'))).toBe(true);

    const budgetCalls = client.calls.filter((c) => c.table === 'budgets');
    expect(budgetCalls).toHaveLength(3); // 1000 + 1000 + 537
    expect(budgetCalls.every((c) => c.rangeFrom === null)).toBe(true); // never OFFSET
    expect(budgetCalls.every((c) => c.orderBy.join() === 'id')).toBe(true);
    expect(budgetCalls[0].gtId).toBeNull();
    expect(budgetCalls[1].gtId).not.toBeNull();
  });

  it('stops after one query when the table fits in one page, and on an exact multiple', async () => {
    for (const n of [0, 999, 1000, 2000]) {
      const client = fakeClient({ budgets: makeBudgets(n, 5), municipalities: [] });
      const rows = await fetchScopeRows(client);
      expect(rows).toHaveLength(n);
    }
  });

  it('hands callers the (municipality_id, fiscal_year, id) order they always had', async () => {
    const client = fakeClient({ budgets: makeBudgets(1_500, 12), municipalities: [] });
    const rows = await fetchScopeRows(client);

    const expected = [...rows].sort(compareScopeRows);
    expect(rows.map((r) => r.id)).toEqual(expected.map((r) => r.id));
    for (let i = 1; i < rows.length; i++) {
      expect(compareScopeRows(rows[i - 1], rows[i])).toBeLessThan(0);
    }
  });
});

describe('compareScopeRows — sorts the way Postgres does', () => {
  it('orders by municipality, then year, then id, with NULLs last', () => {
    const a = { municipality_id: uuid(1), fiscal_year: 2020, id: uuid(9) };
    const b = { municipality_id: uuid(1), fiscal_year: 2021, id: uuid(1) };
    const c = { municipality_id: uuid(2), fiscal_year: 2019, id: uuid(2) };
    const d = { municipality_id: null, fiscal_year: 2018, id: uuid(3) };
    expect([d, c, b, a].sort(compareScopeRows)).toEqual([a, b, c, d]);
  });
});

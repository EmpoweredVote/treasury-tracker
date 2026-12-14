import { describe, it, expect } from 'vitest';
import { allRows } from '../scripts/verifyAxisStamps.mjs';

/**
 * verifyAxisStamps.mjs pages treasury.budgets BY KEY since 2026-12-14 (it used
 * .range(), i.e. OFFSET). Run against an in-memory stand-in for the
 * supabase-js query builder: every row exactly once, no OFFSET, and --like
 * still narrows the read.
 */
function fakeClient(rowsIn) {
  const calls = [];
  const client = {
    calls,
    schema() { return client; },
    from() {
      const q = { gtId: null, lim: null, rangeFrom: null, likePrefix: null };
      const b = {
        select() { return b; },
        order() { return b; },
        gt(_c, v) { q.gtId = v; return b; },
        limit(n) { q.lim = n; return b; },
        range(a) { q.rangeFrom = a; return b; },
        like(_c, pat) { q.likePrefix = pat.replace(/%$/, ''); return b; },
        then(resolve, reject) {
          calls.push({ ...q });
          let rows = [...rowsIn].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
          if (q.likePrefix !== null) rows = rows.filter((r) => r.data_source.startsWith(q.likePrefix));
          if (q.gtId !== null) rows = rows.filter((r) => r.id > q.gtId);
          if (q.lim !== null) rows = rows.slice(0, q.lim);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
  return client;
}

const uuid = (n) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const make = (n) => Array.from({ length: n }, (_, i) => ({
  id: uuid((i * 7919) % 1_000_003),
  data_source: i % 3 === 0 ? 'WA State Auditor — Duvall' : 'Other source',
}));

describe('verifyAxisStamps allRows — keyset paging', () => {
  it('returns every row exactly once over full and partial pages, without OFFSET', async () => {
    const data = make(2_345);
    const client = fakeClient(data);
    const rows = await allRows(client, null);

    expect(rows).toHaveLength(2_345);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2_345);
    expect(client.calls).toHaveLength(3);
    expect(client.calls.every((c) => c.rangeFrom === null)).toBe(true);
  });

  it('handles an empty table and an exact multiple of the page size', async () => {
    expect(await allRows(fakeClient([]), null)).toHaveLength(0);
    expect(await allRows(fakeClient(make(2_000)), null)).toHaveLength(2_000);
  });

  it('still narrows by --like', async () => {
    const data = make(3_100);
    const rows = await allRows(fakeClient(data), 'WA State Auditor — Duvall%');
    const want = data.filter((r) => r.data_source.startsWith('WA State Auditor — Duvall')).length;
    expect(rows).toHaveLength(want);
    expect(rows.every((r) => r.data_source.startsWith('WA State Auditor'))).toBe(true);
  });
});

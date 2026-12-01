import { describe, it, expect } from 'vitest';
import { dedupRows } from '../scripts/lib/iaDom.mjs';

const row = (id, budget, actual) => ({ record_id: id, budget, actual });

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

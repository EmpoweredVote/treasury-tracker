import { describe, it, expect } from 'vitest';
import {
  DUPLICATE_YEAR_THRESHOLD, duplicateYearGate, fundPresenceGate,
} from '../scripts/lib/iaDomByFund.mjs';

/**
 * Per-city totals for one year.
 * @param {Record<string, number>} obj
 */
const cities = (obj) => new Map(Object.entries(obj));

/** Build a plausible year of ~N cities, offset so no total repeats. */
function year(n, bump = 0) {
  const m = new Map();
  for (let i = 0; i < n; i += 1) m.set(`CITY${i}`, 1000 + i * 7 + bump);
  return m;
}

describe('duplicateYearGate', () => {
  it('sets the threshold in the gap between the measured spread', () => {
    // Background across 47 adjacent-year pairs in all four datasets: 0.0-0.7%.
    // The single real hit: 99.7%. Tightened from 0.5 to 0.05 on 2026-12-01
    // (Chris's call): 0.5 sat ~71x above the measured background ceiling and
    // bought nothing for it, while 0.05 still clears that ceiling 7x.
    expect(DUPLICATE_YEAR_THRESHOLD).toBe(0.05);
  });

  it('catches a PARTIAL duplication that the old 0.5 threshold let through', () => {
    // ⚠⚠ The real defects were wholesale — one year carrying another's figures
    // for every city. A partial off-by-one (a publisher re-stating a subset,
    // or one fund's rows repeated) lands between the 0.7% background and 50%,
    // and 0.5 would have called it clean. 20% identical is not background.
    const a = year(1000);
    const b = year(1000, 13);                 // all different...
    const keys = [...a.keys()];
    for (const k of keys.slice(0, Math.round(keys.length * 0.2))) {
      b.set(k, a.get(k));                     // ...except a fifth, copied over
    }

    const hits = duplicateYearGate(new Map([[2025, a], [2026, b]]));
    expect(hits).toHaveLength(1);
    expect(hits[0].share).toBeCloseTo(0.2, 2);
  });

  it('flags a year whose per-city totals are >50% identical to a neighbour', () => {
    const a = year(100);
    const b = new Map(a);                     // a verbatim copy
    const hits = duplicateYearGate(new Map([[2023, a], [2024, b]]));

    expect(hits).toHaveLength(1);
    expect(hits[0].fy).toBe(2024);
    expect(hits[0].against).toBe(2023);
    expect(hits[0].share).toBeCloseTo(1, 5);
  });

  it('does NOT flag ordinary adjacent years at the measured background', () => {
    // ~0.7% identical is the worst real pair measured; it must pass.
    const a = year(1000);
    const b = year(1000, 13);
    for (let i = 0; i < 7; i += 1) b.set(`CITY${i}`, a.get(`CITY${i}`));   // 0.7%

    expect(duplicateYearGate(new Map([[2019, a], [2020, b]]))).toEqual([]);
  });

  it('catches the duplicate wherever it sits — FY2025 as readily as FY2023', () => {
    // The gate is a rule over the fleet, not a year list. A future vintage
    // that repeats the defect elsewhere must be caught with no code change.
    const normal = year(100);
    const later = year(100, 50);
    const copy = new Map(later);

    const hits = duplicateYearGate(new Map([[2023, normal], [2024, later], [2025, copy]]));

    expect(hits.map((h) => h.fy)).toEqual([2025]);
  });

  it('ignores city-years that are zero on BOTH sides', () => {
    // A city filing nothing in two consecutive years is identical in both and
    // would inflate the share toward 100% on an otherwise healthy pair.
    const a = cities({ A: 0, B: 0, C: 0, D: 5, E: 9 });
    const b = cities({ A: 0, B: 0, C: 0, D: 6, E: 11 });

    expect(duplicateYearGate(new Map([[2019, a], [2020, b]]))).toEqual([]);
  });

  it('compares only adjacent years', () => {
    const a = year(100);
    const b = year(100, 500);
    const c = new Map(a);                     // identical to 2019, not adjacent

    const hits = duplicateYearGate(new Map([[2019, a], [2020, b], [2021, c]]));
    expect(hits).toEqual([]);
  });

  it('returns an empty array for a clean file', () => {
    const m = new Map([[2019, year(50)], [2020, year(50, 31)], [2021, year(50, 77)]]);
    expect(duplicateYearGate(m)).toEqual([]);
  });

  it('ignores a year pair with no cities in common', () => {
    const a = cities({ A: 1 });
    const b = cities({ B: 1 });
    expect(duplicateYearGate(new Map([[2019, a], [2020, b]]))).toEqual([]);
  });
});

describe('fundPresenceGate', () => {
  it('flags a fund with rows but zero non-zero cells beside a non-zero neighbour', () => {
    // 926 FY2027: Proprietary keeps all 15,040 rows with 0 non-zero. Every
    // tree still ties, so only a presence check can see it.
    const m = new Map([
      [2025, new Map([['General Fund', 15158], ['Proprietary Fund', 3093]])],
      [2026, new Map([['General Fund', 15370], ['Proprietary Fund', 3058]])],
      [2027, new Map([['General Fund', 14841], ['Proprietary Fund', 0]])],
    ]);

    const hits = fundPresenceGate(m);

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ fy: 2027, fund: 'Proprietary Fund' });
  });

  it('flags every zeroed fund in the year, not just the first', () => {
    // 929 FY2027 zeroes Proprietary AND Permanent.
    const m = new Map([
      [2026, new Map([['Proprietary Fund', 3473], ['Permanent Fund', 184]])],
      [2027, new Map([['Proprietary Fund', 0], ['Permanent Fund', 0]])],
    ]);

    expect(fundPresenceGate(m).map((h) => h.fund).sort())
      .toEqual(['Permanent Fund', 'Proprietary Fund']);
  });

  it('does NOT flag a fund that is legitimately tiny but non-zero', () => {
    // Permanent Fund runs ~$0.01B on 79-82 non-zero cells. Small is not absent.
    const m = new Map([
      [2025, new Map([['Permanent Fund', 80]])],
      [2026, new Map([['Permanent Fund', 79]])],
      [2027, new Map([['Permanent Fund', 82]])],
    ]);

    expect(fundPresenceGate(m)).toEqual([]);
  });

  it('does NOT flag a fund that is zero in EVERY year', () => {
    // A fund the publisher never populates is not a year-specific defect, and
    // flagging all of them would bury the one that matters.
    const m = new Map([
      [2025, new Map([['Ghost Fund', 0]])],
      [2026, new Map([['Ghost Fund', 0]])],
    ]);

    expect(fundPresenceGate(m)).toEqual([]);
  });

  it('does NOT flag a fund simply absent from a year', () => {
    // No rows at all is a roster change, not a zeroed fund. Only "rows present
    // but none carrying money" is the defect shape.
    const m = new Map([
      [2025, new Map([['TIF Special Revenue Fund', 520]])],
      [2026, new Map([['General Fund', 15370]])],
    ]);

    expect(fundPresenceGate(m)).toEqual([]);
  });

  it('returns an empty array for a clean file', () => {
    const m = new Map([
      [2019, new Map([['General Fund', 100], ['Proprietary Fund', 50]])],
      [2020, new Map([['General Fund', 101], ['Proprietary Fund', 52]])],
    ]);

    expect(fundPresenceGate(m)).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { shortRosters, DEFAULT_THRESHOLD, datasetForSource } from '../scripts/verifyIaRoster.mjs';

/**
 * ⛔⛔ THE DEFECT THIS GUARDS. `loadIaDomByFund.mjs` writes city by city with no
 * transaction and no completion marker, so a run that dies part-way leaves the
 * fiscal year it was inside holding a FRACTION of its cities — and nothing
 * downstream notices, because every surviving row is individually correct and
 * ties (the per-city RPC write is atomic). The damage is a STATEWIDE AGGREGATE
 * that is quietly wrong.
 *
 * It happened FOUR times during the 2026-12-01/02 sweep, each from a harness
 * memory kill:
 *     929 all_funds          FY2022   87 of 941   $0.964B vs $7.969B
 *     926 total_governmental FY2018   72 of 942   $0.305B vs ~$4B
 *     926 general_fund       FY2016   58 of 944
 *     924 general_fund       FY2019   51 of 942
 */
const row = (ds, fund_scope, fiscal_year, cities) => ({ ds, fund_scope, fiscal_year, cities });

describe('shortRosters', () => {
  it('is silent when every scope matches the all_funds roster', () => {
    expect(shortRosters([
      row(926, 'all_funds', 2018, 942),
      row(926, 'total_governmental', 2018, 942),
      row(926, 'general_fund', 2018, 940),
    ])).toEqual([]);
  });

  it('catches the real 926 FY2018 partial roster', () => {
    const out = shortRosters([
      row(926, 'all_funds', 2018, 942),
      row(926, 'total_governmental', 2018, 72),
    ]);
    expect(out).toEqual([{
      ds: 926, scope: 'total_governmental', fy: 2018, cities: 72, roster: 942, pct: 7.6,
    }]);
  });

  /**
   * ⚠⚠ THE BLIND SPOT THE FIRST VERSION HAD. v1 compared each series against
   * its OWN median, so a series holding only a partial year had that year AS
   * the median and reported nothing. It was caught by pointing it at a known
   * in-flight partial year and getting silence. Compare against a DIFFERENT
   * series — never against the one under test.
   */
  it('sees a partial year even when it is the only year that scope has', () => {
    const out = shortRosters([
      row(924, 'all_funds', 2019, 942),
      row(924, 'general_fund', 2019, 51),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].cities).toBe(51);
  });

  it('does not let real roster drift look like a defect', () => {
    // Iowa genuinely shrinks 946 -> 936 across the window (~0.6%/yr); a scope
    // also legitimately holds a few fewer cities, because an all-zero tree is
    // skipped rather than written as $0.
    expect(shortRosters([
      row(929, 'all_funds', 2009, 946),
      row(929, 'general_fund', 2009, 940),
      row(929, 'all_funds', 2025, 936),
      row(929, 'general_fund', 2025, 931),
    ])).toEqual([]);
  });

  it('reports a scope whose all_funds roster is missing entirely', () => {
    // No all_funds row means the WIDEST scope is the one that did not land —
    // worse than a short roster, not a reason to skip the year.
    const out = shortRosters([row(923, 'general_fund', 2021, 300)]);
    expect(out).toEqual([{ ds: 923, scope: 'general_fund', fy: 2021, cities: 300, roster: 0, pct: 0 }]);
  });

  it('never flags all_funds against itself', () => {
    expect(shortRosters([row(926, 'all_funds', 2016, 1)])).toEqual([]);
  });

  it('orders the worst offender first', () => {
    const out = shortRosters([
      row(926, 'all_funds', 2016, 944),
      row(926, 'general_fund', 2016, 58),
      row(926, 'all_funds', 2018, 942),
      row(926, 'total_governmental', 2018, 400),
    ]);
    expect(out.map((h) => h.fy)).toEqual([2016, 2018]);
  });

  it('honours a caller-supplied threshold', () => {
    const rows = [row(926, 'all_funds', 2018, 1000), row(926, 'general_fund', 2018, 930)];
    expect(shortRosters(rows)).toEqual([]);
    expect(shortRosters(rows, 0.95)).toHaveLength(1);
  });

  it('defaults to 90% of the all_funds roster', () => {
    expect(DEFAULT_THRESHOLD).toBe(0.9);
  });
});

describe('datasetForSource', () => {
  it('maps each by-fund prefix to its dataset id', () => {
    expect(datasetForSource('Iowa DOM City Actual Expenditures by Fund — x')).toBe(923);
    expect(datasetForSource('Iowa DOM City Actual Revenues by Fund — x')).toBe(924);
    expect(datasetForSource('Iowa DOM City Budget Expenditures by Fund — x')).toBe(926);
    expect(datasetForSource('Iowa DOM City Budget Revenues by Fund — x')).toBe(929);
  });

  it('does NOT claim family A, whose prefix overlaps 926/929', () => {
    // ⚠ "Iowa DOM City Budget and Actual Expenditures" shares eight words with
    // "Iowa DOM City Budget Expenditures by Fund". Matching loosely would fold
    // the flat family into a by-fund roster and hide a short one.
    expect(datasetForSource('Iowa DOM City Budget and Actual Expenditures — x')).toBe(null);
    expect(datasetForSource('Iowa DOM City Budget and Actual Revenue — x')).toBe(null);
  });

  it('returns null for an unrelated source and for nothing at all', () => {
    expect(datasetForSource('MN OSA')).toBe(null);
    expect(datasetForSource(null)).toBe(null);
    expect(datasetForSource(undefined)).toBe(null);
  });
});

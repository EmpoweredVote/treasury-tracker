import { describe, it, expect } from 'vitest';

import {
  COUNTY_ROSTER, shortCountySeries, countyFamilyForSource, COUNTY_FAMILY_BY_PREFIX,
} from '../scripts/verifyIaCountyRoster.mjs';
import { COUNTY_DATASETS, FY_WINDOW_COUNTY } from '../scripts/lib/iaDomCounty.mjs';

const series = (family, fy, counties) => ({ family, fiscal_year: fy, counties });

const DATASET_BY_FAMILY = {
  'ia-dom-county-rev-actual': 936,
  'ia-dom-county-rev-adopted': 937,
  'ia-dom-county-exp-actual': 938,
  'ia-dom-county-exp-adopted': 939,
};

/**
 * A COMPLETE sweep — every family, every year in its window, 99 counties.
 *
 * ⚠ The checker walks the EXPECTED years rather than the found ones, so a
 * handful of hand-written rows reports every other year as absent. Perturbing
 * a complete set is the only way to test one condition at a time.
 */
function completeSweep(overrides = {}) {
  const rows = [];
  for (const [family, id] of Object.entries(DATASET_BY_FAMILY)) {
    for (const fy of FY_WINDOW_COUNTY[id]) {
      const key = `${family}:${fy}`;
      if (overrides[key] === 'omit') continue;
      rows.push(series(family, fy, overrides[key] ?? 99));
    }
  }
  return rows;
}

describe('COUNTY_ROSTER', () => {
  it('is an ABSOLUTE 99, not a proportion of something else', () => {
    // ⚠ This is the difference from the CITY checker. Cities are compared to
    // their own all_funds roster because the roster itself varies by year
    // (935-946 cities). Iowa's counties are a fixed, statutory 99 in every
    // year of every dataset, so the check can be exact — and an exact check
    // cannot be fooled by the failure mode that bit the city version, where a
    // series holding only a partial year had that year as its own median.
    expect(COUNTY_ROSTER).toBe(99);
  });
});

describe('shortCountySeries', () => {
  it('passes a complete sweep', () => {
    expect(shortCountySeries(completeSweep())).toEqual([]);
  });

  it('CATCHES a year holding fewer than 99 counties', () => {
    const hits = shortCountySeries(completeSweep({ 'ia-dom-county-exp-actual:2025': 61 }));
    expect(hits).toEqual([
      { family: 'ia-dom-county-exp-actual', fy: 2025, counties: 61, expected: 99 },
    ]);
  });

  it('CATCHES a year holding MORE than 99 — a duplicate is not coverage', () => {
    expect(shortCountySeries(completeSweep({ 'ia-dom-county-rev-actual:2025': 100 })))
      .toEqual([{ family: 'ia-dom-county-rev-actual', fy: 2025, counties: 100, expected: 99 }]);
  });

  it('CATCHES a year that is in window but entirely ABSENT from the table', () => {
    // The worst partial load: the sweep died before a year started, so there is
    // no row to be short. A checker that only walks what it finds sees nothing.
    const hits = shortCountySeries(completeSweep({ 'ia-dom-county-rev-actual:2025': 'omit' }));
    const missing = hits.filter((h) => h.counties === 0);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.some((h) => h.fy === 2025)).toBe(true);
  });

  it('expects exactly the years each dataset actually publishes', () => {
    // 936/938 end at FY2025, 937 at FY2026, 939 runs FY2005-FY2027. Demanding
    // a year a dataset does not carry would make a clean load look broken.
    const hits = shortCountySeries([]);
    const byFamily = new Map();
    for (const h of hits) byFamily.set(h.family, (byFamily.get(h.family) ?? 0) + 1);
    expect(byFamily.get('ia-dom-county-rev-actual')).toBe(FY_WINDOW_COUNTY[936].length);
    expect(byFamily.get('ia-dom-county-rev-adopted')).toBe(FY_WINDOW_COUNTY[937].length);
    expect(byFamily.get('ia-dom-county-exp-actual')).toBe(FY_WINDOW_COUNTY[938].length);
    expect(byFamily.get('ia-dom-county-exp-adopted')).toBe(FY_WINDOW_COUNTY[939].length);
  });
});

describe('countyFamilyForSource', () => {
  it('maps every family\'s real data_source string', () => {
    for (const [prefix, family] of Object.entries(COUNTY_FAMILY_BY_PREFIX)) {
      expect(countyFamilyForSource(`${prefix} — x (FY2025 actual, total governmental)`))
        .toBe(family);
    }
  });

  it('returns null for a CITY string, so the two loads cannot be confused', () => {
    expect(countyFamilyForSource(
      'Iowa DOM City Actual Revenues by Fund — Revenue by Fund, Type and Line Item '
      + '(FY2025 actual, all funds, excl. transfers and financing sources)',
    )).toBeNull();
  });

  it('returns null for an unrelated source', () => {
    expect(countyFamilyForSource('Virginia APA Comparative Report')).toBeNull();
    expect(countyFamilyForSource('')).toBeNull();
  });

  it('covers all four datasets', () => {
    expect(new Set(Object.values(COUNTY_FAMILY_BY_PREFIX)).size).toBe(4);
    for (const id of [936, 937, 938, 939]) {
      expect(Object.keys(COUNTY_FAMILY_BY_PREFIX)
        .some((p) => p.includes(COUNTY_DATASETS[id].title))).toBe(true);
    }
  });
});

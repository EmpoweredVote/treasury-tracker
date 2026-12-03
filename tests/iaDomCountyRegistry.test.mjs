import { describe, it, expect } from 'vitest';

import { COUNTY_DATASETS, COUNTY_IDS, FY_WINDOW_COUNTY } from '../scripts/lib/iaDomCounty.mjs';
import { dataSourceString } from '../scripts/loadIaDomCounty.mjs';
import { IA_DOM_COUNTY_FAMILIES, countyFamily } from '../scripts/data/iaDomCountyFamilies.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';

const COUNTY_IDS_BY_FAMILY = {
  'ia-dom-county-rev-actual': 936,
  'ia-dom-county-rev-adopted': 937,
  'ia-dom-county-exp-actual': 938,
  'ia-dom-county-exp-adopted': 939,
};

/**
 * ⚠ Samples are built by CALLING dataSourceString, never by retyping the
 * string. A retyped sample proves the pattern matches the test, not the loader.
 */
const samplesFor = (familyId) => {
  const id = COUNTY_IDS_BY_FAMILY[familyId];
  return FY_WINDOW_COUNTY[id].map((fy) => dataSourceString(COUNTY_DATASETS[id], fy));
};

describe('the four county families', () => {
  it('covers each dataset exactly once', () => {
    expect(IA_DOM_COUNTY_FAMILIES).toHaveLength(4);
    expect(IA_DOM_COUNTY_FAMILIES.map((f) => f.dataset).sort()).toEqual([...COUNTY_IDS]);
  });

  it('matches every in-window string the loader will actually write', () => {
    for (const f of IA_DOM_COUNTY_FAMILIES) {
      for (const s of samplesFor(f.id)) {
        expect(f.match.test(s), `${f.id} should match: ${s}`).toBe(true);
      }
    }
  });

  it('matches NO other family\'s strings', () => {
    for (const f of IA_DOM_COUNTY_FAMILIES) {
      const others = IA_DOM_COUNTY_FAMILIES.filter((o) => o.id !== f.id);
      for (const s of samplesFor(f.id)) {
        for (const o of others) {
          expect(o.match.test(s), `${o.id} must NOT match ${f.id}'s: ${s}`).toBe(false);
        }
      }
    }
  });

  it('ENUMERATES years, so a year the dataset does not carry is not adopted', () => {
    // ⚠ THREE windows, not one. The ACTUAL datasets end at FY2025, 937 runs to
    // FY2026 and 939 to FY2027 — all measured. A bare `FY\d{4}`, or one shared
    // alternation, would adopt years onto all three axes while the gate failed.
    expect(countyFamily('ia-dom-county-rev-actual').match
      .test(dataSourceString(COUNTY_DATASETS[936], 2026))).toBe(false);
    expect(countyFamily('ia-dom-county-exp-actual').match
      .test(dataSourceString(COUNTY_DATASETS[938], 2026))).toBe(false);
    expect(countyFamily('ia-dom-county-rev-adopted').match
      .test(dataSourceString(COUNTY_DATASETS[937], 2027))).toBe(false);
  });

  it('admits the two years measurement earned', () => {
    expect(countyFamily('ia-dom-county-rev-adopted').match
      .test(dataSourceString(COUNTY_DATASETS[937], 2026))).toBe(true);
    expect(countyFamily('ia-dom-county-exp-adopted').match
      .test(dataSourceString(COUNTY_DATASETS[939], 2027))).toBe(true);
  });

  it('keeps 939\'s longer window — FY2005 is in, and only for 939', () => {
    expect(countyFamily('ia-dom-county-exp-adopted').match
      .test(dataSourceString(COUNTY_DATASETS[939], 2005))).toBe(true);
    // A shared alternation would have dropped five years of sound data to unknown.
    expect(countyFamily('ia-dom-county-rev-adopted').match
      .test('Iowa DOM County Budgeted Revenues by Type — Revenue by Type '
        + '(FY2005 adopted, total governmental)')).toBe(false);
  });

  it('matches no CITY data_source string', () => {
    const cityStrings = [
      'Iowa DOM City Actual Revenues by Fund — Revenue by Fund, Type and Line Item '
        + '(FY2025 actual, all funds, excl. transfers and financing sources)',
      'Iowa DOM City Budget Expenditures by Fund — Expenditure by Fund, Program and Line Item '
        + '(FY2026 adopted, total governmental, excl. transfers and financing sources)',
      'Iowa DOM City Budget and Actual Expenditures (FY2023)',
    ];
    for (const f of IA_DOM_COUNTY_FAMILIES) {
      for (const s of cityStrings) {
        expect(f.match.test(s), `${f.id} must not match a city string`).toBe(false);
      }
    }
  });

  it('declares total_governmental on every family, with its evidence', () => {
    for (const f of IA_DOM_COUNTY_FAMILIES) {
      expect(f.scope).toBe('total_governmental');
      expect(f.scopeFigures).toMatch(/no enterprise, proprietary or business-type/i);
    }
  });
});

describe('the three axis registries', () => {
  const ids = Object.keys(COUNTY_IDS_BY_FAMILY);

  it('carries all four county entries on each axis', () => {
    for (const [name, registry] of Object.entries({
      fundScope: FUND_SCOPE_REGISTRY, basis: BASIS_REGISTRY, auditGrade: AUDIT_GRADE_REGISTRY,
    })) {
      const present = registry.filter((e) => ids.includes(e.id)).map((e) => e.id).sort();
      expect(present, `${name} registry`).toEqual([...ids].sort());
    }
  });

  it('uses the SAME pattern object on all three axes, so they cannot drift', () => {
    for (const id of ids) {
      const fs = FUND_SCOPE_REGISTRY.find((e) => e.id === id);
      const b = BASIS_REGISTRY.find((e) => e.id === id);
      const ag = AUDIT_GRADE_REGISTRY.find((e) => e.id === id);
      expect(b.match).toBe(fs.match);    // identity, not just equality
      expect(ag.match).toBe(fs.match);
    }
  });

  it('declares the basis each dataset actually is', () => {
    // ⚠ The basis registry stores it as `value`, not `basis`.
    expect(BASIS_REGISTRY.find((e) => e.id === 'ia-dom-county-rev-actual').value).toBe('actual');
    expect(BASIS_REGISTRY.find((e) => e.id === 'ia-dom-county-exp-adopted').value).toBe('adopted');
  });
});

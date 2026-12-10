import { describe, it, expect } from 'vitest';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { classify } from '../scripts/lib/fundScope.mjs';
import { classifyAxis, BASIS_VALUES, AUDIT_GRADE_VALUES } from '../scripts/lib/budgetAxes.mjs';
import { IA_DOM_BY_FUND_FAMILIES } from '../scripts/data/iaDomByFundFamilies.mjs';
import { BY_FUND, SCOPES, FY_WINDOW_BY_FUND } from '../scripts/lib/iaDomByFund.mjs';
import { dataSourceString } from '../scripts/loadIaDomByFund.mjs';

const REGISTRIES = [
  ['fund_scope', FUND_SCOPE_REGISTRY],
  ['basis', BASIS_REGISTRY],
  ['audit_grade', AUDIT_GRADE_REGISTRY],
];

// `classify` is fund-scope specific (it reads `entry.scope`); the other two
// axes carry `entry.value` and go through `classifyAxis`.
const scopeOf = (s) => classify(s, FUND_SCOPE_REGISTRY).scope;
const basisOf = (s) => classifyAxis(s, BASIS_REGISTRY, BASIS_VALUES, 'unknown').value;
const gradeOf = (s) => classifyAxis(s, AUDIT_GRADE_REGISTRY, AUDIT_GRADE_VALUES, 'unknown').value;

/** Every data_source string the loader can emit. */
function everySourceString() {
  const out = [];
  for (const id of [923, 924, 926, 929]) {
    for (const fy of FY_WINDOW_BY_FUND[id]) {
      for (const scope of SCOPES) out.push({ id, fy, scope, s: dataSourceString(BY_FUND[id], fy, scope) });
    }
  }
  return out;
}

describe('by-fund families are registered on all three axes', () => {
  it('registers all six families on every axis', () => {
    for (const [axis, registry] of REGISTRIES) {
      for (const family of IA_DOM_BY_FUND_FAMILIES) {
        const entry = registry.find((e) => e.id === family.id);
        expect(entry, `${axis} missing ${family.id}`).toBeTruthy();
      }
    }
  });

  it('uses the SAME pattern object on every axis', () => {
    // Structural, not asserted: all three import it from one module, so they
    // cannot drift into disagreeing about who is in the family.
    for (const family of IA_DOM_BY_FUND_FAMILIES) {
      for (const [axis, registry] of REGISTRIES) {
        const entry = registry.find((e) => e.id === family.id);
        expect(entry.match.source, `${axis} ${family.id}`).toBe(family.match.source);
      }
    }
  });

  it('carries evidence on every entry', () => {
    for (const [axis, registry] of REGISTRIES) {
      for (const family of IA_DOM_BY_FUND_FAMILIES) {
        const entry = registry.find((e) => e.id === family.id);
        expect(entry.evidence?.document, `${axis} ${family.id} document`).toBeTruthy();
        expect(entry.evidence?.figures, `${axis} ${family.id} figures`).toBeTruthy();
      }
    }
  });
});

describe('every string the loader can emit classifies', () => {
  it('classifies each to its own scope and basis', () => {
    for (const { id, fy, scope, s } of everySourceString()) {
      // ⚠ These three messages were the literal ` FY ` from this file's first
      // commit (281e35d9) — the `${id}`/`${fy}` were never there. This loop
      // runs every dataset × every year in its window × every scope, so a
      // failure printed "FY" and named none of them. The STRING is what is
      // being classified, so the string goes in the message.
      const where = `${id} FY${fy} ${scope} "${s}"`;
      expect(scopeOf(s), where).toBe(scope);
      expect(basisOf(s), where).toBe(BY_FUND[id].basis);
      expect(gradeOf(s), where).toBe('unknown');
    }
  });

  it('claims each string exactly once per axis', () => {
    // A string claimed by two entries is the partition failure the fund-scope
    // gate exists to catch.
    for (const [axis, registry] of REGISTRIES) {
      for (const { s } of everySourceString()) {
        const claimants = registry.filter((e) => e.match.test(s)).map((e) => e.id);
        expect(claimants.length, `${axis} "${s}" claimed by ${claimants.join(', ')}`).toBe(1);
      }
    }
  });
});

describe('out-of-window years are NOT claimed', () => {
  it('refuses 923 FY2023 — its slot holds FY2024 dollars', () => {
    const s = dataSourceString(BY_FUND[923], 2023, 'all_funds');
    expect(scopeOf(s)).toBe('unknown');
    expect(basisOf(s)).toBe('unknown');
  });

  it('still claims 924 FY2023 — only the expenditure file is defective', () => {
    const s = dataSourceString(BY_FUND[924], 2023, 'all_funds');
    expect(scopeOf(s)).toBe('all_funds');
  });

  it('refuses FY2027 on both adopted datasets', () => {
    for (const id of [926, 929]) {
      const s = dataSourceString(BY_FUND[id], 2027, 'all_funds');
      expect(scopeOf(s), `${id} FY2027 scope "${s}"`).toBe('unknown');
      expect(basisOf(s), `${id} FY2027 basis "${s}"`).toBe('unknown');
    }
  });

  it('refuses a year before each family starts', () => {
    expect(basisOf(dataSourceString(BY_FUND[923], 2018, 'all_funds'))).toBe('unknown');
    expect(basisOf(dataSourceString(BY_FUND[926], 2008, 'all_funds'))).toBe('unknown');
  });
});

describe('the by-fund families do not claim family A', () => {
  it('leaves family A strings to family A', () => {
    const familyA = 'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
      + '(FY2018 actual, all funds, excl. transfers and financing sources)';

    for (const family of IA_DOM_BY_FUND_FAMILIES) {
      expect(family.match.test(familyA), family.id).toBe(false);
    }
    expect(scopeOf(familyA)).toBe('all_funds');
  });

  it('classifies family A FY2023 — the gap fill — as actual / all_funds', () => {
    // ⭐ 923 has no usable FY2023 expenditure detail, so 925's flat FY2023
    // fills the hole. The pattern must claim it or the rows land `unknown`.
    const fy2023 = 'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
      + '(FY2023 actual, all funds, excl. transfers and financing sources)';

    expect(scopeOf(fy2023)).toBe('all_funds');
    expect(basisOf(fy2023)).toBe('actual');
  });

  it('does NOT claim family A FY2019-FY2022 — those are family B\'s', () => {
    // Loading them under family A too would publish identical numbers twice.
    for (const fy of [2019, 2020, 2021, 2022]) {
      const s = 'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
        + `(FY${fy} actual, all funds, excl. transfers and financing sources)`;
      expect(scopeOf(s), `FY${fy}`).toBe('unknown');
    }
  });

  it('does NOT claim family A REVENUE FY2023 — only expenditure has a hole', () => {
    const s = 'Iowa DOM City Budget and Actual Revenue — Revenue by Source '
      + '(FY2023 actual, all funds, excl. transfers and financing sources)';
    expect(scopeOf(s)).toBe('unknown');
  });
});

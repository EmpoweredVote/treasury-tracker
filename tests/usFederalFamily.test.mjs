/**
 * The US federal budget family's provenance classification.
 *
 * ⛔⛔⛔ 153 PUBLISHED ROWS WERE `unknown` ON ALL THREE AXES FROM THE DAY THEY
 * WERE LOADED UNTIL 2026-12-16 — every federal budget this repo serves,
 * FY1976–FY2025 plus the 1976 Transition Quarter. Not a gap anybody chose: the
 * family predates the registries and sat in provenanceDebtBaseline.json as
 * accepted debt. It surfaced only because the write gate refused to let a
 * FY2026 family join that debt.
 *
 * The reconciliation is Task 15 of docs/superpowers/plans/SCOPE-01-RECON.md.
 * These tests pin the three things a future reader would otherwise have to
 * re-derive: that one pattern claims the family and nothing else, that the
 * three axes cannot drift apart, and that each value is the one the evidence
 * supports rather than the one that was convenient.
 */
import { describe, it, expect } from 'vitest';

import { US_FEDERAL_FAMILY, US_FEDERAL_EVIDENCE } from '../scripts/data/usFederalFamilies.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { EXPECTED_ROWS } from '../scripts/data/fundScopeExpectations.mjs';
import { EXPECTED_BASIS_ROWS } from '../scripts/data/budgetAxisExpectations.mjs';

const ID = 'us-federal-unified-budget';
const entryIn = (reg) => reg.filter((e) => e.id === ID);

/** The eight `data_source` shapes measured in the live table, SCOPE-01-RECON §15.2. */
const FAMILY_NAMES = [
  'US Federal Outlays by Function FY1976 (OMB Public Budget Database)',
  'US Federal Outlays by Function FY2025 (OMB Public Budget Database)',
  'US Federal Outlays by Function Transition Quarter (Jul–Sep 1976) (OMB Public Budget Database)',
  'US Federal Outlays by Agency FY2024 (OMB Public Budget Database)',
  'US Federal Outlays by Agency FY2025 (MTS Table 5)',
  'US Federal Outlays by Agency Transition Quarter (Jul–Sep 1976) (OMB Public Budget Database)',
  'US Federal Receipts by Source FY2024 (OMB Historical Table 2.1)',
  'US Federal Receipts by Source FY2025 (MTS Table 9)',
  'US Federal Receipts by Source Transition Quarter (Jul–Sep 1976) (OMB Historical Table 2.1)',
];

/** The FY2026 names this classification exists to unblock. */
const FY2026_NAMES = [
  'US Federal Receipts by Source FY2026 (MTS Table 9)',
  'US Federal Outlays by Function FY2026 (MTS Table 9)',
  'US Federal Outlays by Agency FY2026 (MTS Table 5)',
];

describe('the US federal family is claimed by exactly one pattern', () => {
  it('matches every name shape in the live table, Transition Quarter included', () => {
    // ⚠ The TQ names carry NO `FY####`. A pattern reaching for a year would
    // miss three published rows and leave them unclassified while the entry
    // looked complete.
    for (const n of FAMILY_NAMES) expect(US_FEDERAL_FAMILY.match.test(n), n).toBe(true);
  });

  it('matches the FY2026 names, which is what it unblocks', () => {
    for (const n of FY2026_NAMES) expect(US_FEDERAL_FAMILY.match.test(n), n).toBe(true);
  });

  it('⛔ claims nothing else — the over-matching failure this registry warns about', () => {
    for (const n of [
      'Georgia DCA Report of Local Government Finances — Revenue by Source (FY2010 actual, self-reported)',
      'CA State Controller — Government Compensation in California (publicpay.ca.gov)',
      'Federal Audit Clearinghouse Single Audit FY2021',
      'US Federal Reserve Board H.4.1',
      'Nebraska Auditor of Public Accounts — Municipal Audit Report (cash basis)',
      'US Federal Outlays by Agency',
    ]) {
      expect(US_FEDERAL_FAMILY.match.test(n), n).toBe(false);
    }
  });
});

describe('the three axes cannot drift apart', () => {
  it('appears exactly once in each registry', () => {
    expect(entryIn(FUND_SCOPE_REGISTRY)).toHaveLength(1);
    expect(entryIn(BASIS_REGISTRY)).toHaveLength(1);
    expect(entryIn(AUDIT_GRADE_REGISTRY)).toHaveLength(1);
  });

  it('⭐ uses the SAME RegExp object in all three, not three copies that agree today', () => {
    const scope = entryIn(FUND_SCOPE_REGISTRY)[0];
    const basis = entryIn(BASIS_REGISTRY)[0];
    const audit = entryIn(AUDIT_GRADE_REGISTRY)[0];
    // Identity, not equality: three hand-copied regexes are three chances to
    // drift, and the axes disagreeing about who is in a family is not
    // something any gate reports.
    expect(scope.match).toBe(US_FEDERAL_FAMILY.match);
    expect(basis.match).toBe(US_FEDERAL_FAMILY.match);
    expect(audit.match).toBe(US_FEDERAL_FAMILY.match);
  });
});

describe('each value is the one the evidence supports', () => {
  it('fund_scope is all_funds, because off-budget is a QUARTER of the figure', () => {
    expect(entryIn(FUND_SCOPE_REGISTRY)[0].scope).toBe('all_funds');
    // MTS Table 4, FY2026 FYTD net: the subtotals tie to the cent, and
    // off-budget — Social Security's trust funds and the Postal Service — is
    // 24.8% of what this repo publishes. `total_governmental` would tell a
    // reader a quarter of the money is not there.
    const total = 5_403_326_758_960.81;
    const onBudget = 4_061_842_938_507.58;
    const offBudget = 1_341_483_820_453.23;
    expect(onBudget + offBudget).toBeCloseTo(total, 2);
    expect(offBudget / total).toBeGreaterThan(0.2);
    expect(US_FEDERAL_EVIDENCE.scope).toContain('4,061,842,938,507.58');
  });

  it('basis is actual, and the evidence names the bound that excludes estimates', () => {
    expect(entryIn(BASIS_REGISTRY)[0].value).toBe('actual');
    // Both OMB files carry estimate years beside the actuals; what keeps them
    // out is a bound in the loader, not the nature of the file.
    expect(US_FEDERAL_EVIDENCE.basis).toContain('1962-2025');
  });

  it('⛔ audit_grade is self_reported_unaudited, NOT graded on a document we do not load', () => {
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].value).toBe('self_reported_unaudited');
    // The Financial Report of the U.S. Government IS audited, by GAO, and is a
    // different accrual-based document reporting a different bottom line.
    // Grading these rows on its existence would attach an opinion to figures
    // the opinion was never about.
    expect(US_FEDERAL_EVIDENCE.auditGrade).toContain('Financial Report');
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].value).not.toBe('compiled_from_audited');
  });

  it('every axis carries real evidence, not a placeholder', () => {
    for (const reg of [FUND_SCOPE_REGISTRY, BASIS_REGISTRY, AUDIT_GRADE_REGISTRY]) {
      const { evidence } = entryIn(reg)[0];
      expect(evidence.document).toContain('SCOPE-01-RECON.md');
      expect(evidence.figures.length).toBeGreaterThan(120);
      expect(evidence.figures).not.toMatch(/TODO|TBD|placeholder/i);
    }
  });
});

describe('the partition gate', () => {
  it('expects 156 rows — 153 plus the FY2026 year', () => {
    // The gate is WHOLE-TABLE. A stale number here does not fail this family,
    // it makes every unscoped classifyFundScope run refuse for the entire
    // fleet — which is what #491 had to repair.
    expect(EXPECTED_ROWS[ID]).toBe(156);
    // 52 per lens × 3 lenses: 51 annual years FY1976–FY2026 plus the TQ. The
    // lenses stay level, which is what a whole-year load looks like; a load
    // that landed on two of the three would show up here as an odd number.
    expect(52 * 3).toBe(EXPECTED_ROWS[ID]);
  });

  it('⛔⛔ the SECOND expectation table agrees — this is the one that keeps breaking', () => {
    // budgetAxisExpectations.mjs keeps its own EXPECTED_BASIS_ROWS under the
    // SAME entry id, and #490 and #491 each updated fundScopeExpectations and
    // left it stale, so the basis partition gate was red and the basis stamper
    // had not run for two days. A grep for one id will never find the other,
    // because the scope ids end '-tg' and the basis ids end '-actual' — but
    // THIS family uses one id for both, so the two numbers can be compared
    // directly, and from now on they are.
    expect(EXPECTED_BASIS_ROWS[ID]).toBe(EXPECTED_ROWS[ID]);
  });
});

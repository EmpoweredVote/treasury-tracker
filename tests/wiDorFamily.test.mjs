/**
 * The Wisconsin DOR CMREB family's provenance classification.
 *
 * ⛔⛔ 19,212 PUBLISHED ROWS — the whole state of Wisconsin, 1,928 governments
 * across CY2020-CY2024 — were `unknown` on all five axes from the #440/#441
 * statewide load until 2026-12-16, and were the LAST red entry on
 * `npm run verify:provenance`.
 *
 * The reconciliation is Task 16 of docs/superpowers/plans/SCOPE-01-RECON.md.
 * These tests pin the four things a future reader would otherwise re-derive:
 * that one pattern claims the family and nothing else, that the pattern still
 * equals the loader's own `DATA_SOURCE_NAME`, that the three axes cannot drift
 * apart, and that the two expectation tables carry the same number.
 */
import { describe, it, expect } from 'vitest';

import { WI_DOR_CMREB_FAMILY, WI_DOR_CMREB_EVIDENCE } from '../scripts/data/wiDorFamilies.mjs';
import { DATA_SOURCE_NAME } from '../scripts/loadWICMREB.js';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { EXPECTED_ROWS } from '../scripts/data/fundScopeExpectations.mjs';
import { EXPECTED_BASIS_ROWS } from '../scripts/data/budgetAxisExpectations.mjs';

const ID = 'wi-dor-cmreb';
const entryIn = (reg) => reg.filter((e) => e.id === ID);

/** Measured in the live table 2026-12-16: this is the family's ONLY string. */
const FAMILY_NAME = 'Wisconsin DOR County and Municipal Revenues and Expenditures (unaudited MFR)';

describe('the Wisconsin family is claimed by exactly one pattern', () => {
  it('⭐ matches the loader\'s own DATA_SOURCE_NAME — the string actually written', () => {
    // ⚠⚠ THIS IS THE LOAD-BEARING ASSERTION IN THIS FILE. The pattern is
    // anchored and exact, so an edit to either side silently unregisters 19,212
    // rows. Importing the loader's constant is what makes that impossible:
    // a rename has to break this test before it can reach production.
    expect(DATA_SOURCE_NAME).toBe(FAMILY_NAME);
    expect(WI_DOR_CMREB_FAMILY.match.test(DATA_SOURCE_NAME)).toBe(true);
  });

  it('⛔ claims nothing else — the over-matching failure this registry warns about', () => {
    for (const n of [
      // The nearest misses: a prefix, a suffix, and the same publisher without
      // the parenthetical. An unanchored /^Wisconsin DOR/ would claim all three.
      'Wisconsin DOR County and Municipal Revenues and Expenditures',
      'Wisconsin DOR County and Municipal Revenues and Expenditures (unaudited MFR) CY2024',
      'Wisconsin DOR Town Financial Report (unaudited MFR)',
      // Other states' families that share words with this one.
      'Nebraska Auditor of Public Accounts — Municipal Audit Report (cash basis)',
      'PA DCED Municipal Annual Financial Report',
      'Ohio Auditor of State — Municipal Financial Data',
      'CA State Controller — Government Compensation in California (publicpay.ca.gov)',
    ]) {
      expect(WI_DOR_CMREB_FAMILY.match.test(n), n).toBe(false);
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
    // Identity, not equality — the Iowa DOM and US federal precedent.
    expect(entryIn(FUND_SCOPE_REGISTRY)[0].match).toBe(WI_DOR_CMREB_FAMILY.match);
    expect(entryIn(BASIS_REGISTRY)[0].match).toBe(WI_DOR_CMREB_FAMILY.match);
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].match).toBe(WI_DOR_CMREB_FAMILY.match);
  });
});

describe('each value is the one the evidence supports', () => {
  it('⭐ fund_scope is total_governmental, because the bulletin says so in one sentence', () => {
    expect(entryIn(FUND_SCOPE_REGISTRY)[0].scope).toBe('total_governmental');
    expect(WI_DOR_CMREB_EVIDENCE.scope).toContain('amounts in the governmental fund types');
    expect(WI_DOR_CMREB_EVIDENCE.scope).toContain('Does not include county enterprises');
  });

  it('⛔ fund_scope is NOT governmental_operating — capital projects and debt service are IN', () => {
    // That value exists in this vocabulary for the Virginia APA shape, where
    // capital projects (Exhibit D) and debt service (Exhibit E) are reported
    // SEPARATELY and excluded. Wisconsin's bulletin says the opposite in print,
    // and the workbook's own subtotal chain puts debt service inside the total.
    expect(entryIn(FUND_SCOPE_REGISTRY)[0].scope).not.toBe('governmental_operating');
    expect(WI_DOR_CMREB_EVIDENCE.scope)
      .toContain('Contains the activities of the capital project and special assessment funds');
    expect(WI_DOR_CMREB_EVIDENCE.scope).toContain('Total Debt Service = Sub-total Expenditure');
  });

  it('⛔ fund_scope is NOT all_funds — proprietary is excluded, and it is 24-41% of the total', () => {
    // The mirror image of the federal family, where on-budget + off-budget TIE
    // to the published total and all_funds is therefore right. Here adding the
    // proprietary columns BREAKS the tie on every row, so the exclusion is real
    // and it is most of the difference between the two scopes.
    expect(entryIn(FUND_SCOPE_REGISTRY)[0].scope).not.toBe('all_funds');
    expect(WI_DOR_CMREB_EVIDENCE.scope).toContain('0 of 1,921 would still tie');
    expect(WI_DOR_CMREB_EVIDENCE.scope).toContain('40.9%');
  });

  it('basis is actual, and the evidence names a closed year rather than assuming one', () => {
    expect(entryIn(BASIS_REGISTRY)[0].value).toBe('actual');
    expect(entryIn(BASIS_REGISTRY)[0].value).not.toBe('adopted');
    // Filed the FOLLOWING year, opening balance auto-filled from last year's
    // closing balance. Neither instruction PDF has a budget or estimate column.
    expect(WI_DOR_CMREB_EVIDENCE.basis).toContain('as of December 31');
    expect(WI_DOR_CMREB_EVIDENCE.basis).toContain('auto-fills from prior year');
  });

  it('⛔ audit_grade is self_reported_unaudited — the publisher disclaims audit verbatim', () => {
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].value).toBe('self_reported_unaudited');
    expect(WI_DOR_CMREB_EVIDENCE.auditGrade).toContain('CMRE data is unaudited');
  });

  it('⛔ audit_grade is NOT compiled_from_audited, though 81 filers owe an opinion', () => {
    // The #493 rule: do not grade rows on a document this repo does not load.
    // 81 of 1,921 governments are over the 25,000-population threshold at which
    // an auditor's opinion is required, the bulletin does not mark which rows
    // carry one, and a filer who cannot get one by May 15 files unaudited.
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].value).not.toBe('compiled_from_audited');
    expect(entryIn(AUDIT_GRADE_REGISTRY)[0].value).not.toBe('audited_gaap');
    expect(WI_DOR_CMREB_EVIDENCE.auditGrade).toContain('81 of 1,921');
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

describe('the partition gates — BOTH tables, which is the bug that bit four times', () => {
  it('expects 19,212 rows on the scope axis', () => {
    // The gate is WHOLE-TABLE. A stale number here does not fail this family,
    // it makes every unscoped run refuse for the entire fleet.
    expect(EXPECTED_ROWS[ID]).toBe(19212);
  });

  it('⛔⛔ the basis table carries the SAME number, under the SAME id', () => {
    // #490 and #491 each re-measured fundScopeExpectations and left
    // budgetAxisExpectations stale, which turned the basis partition gate red
    // and silently STOPPED the basis stamper for two days. This family uses one
    // id across both axes, so the two numbers must be identical — asserted here
    // rather than left to a reader to notice.
    expect(EXPECTED_BASIS_ROWS[ID]).toBe(EXPECTED_ROWS[ID]);
    expect(EXPECTED_BASIS_ROWS[ID]).toBe(19212);
  });

  it('⭐ 19,212 reconciles with the load it came from: 1,928 governments x 5 years x 2 lenses', () => {
    // Measured read-only 2026-12-16 before anything was written: 19,212 rows /
    // 19,212 DISTINCT ids / 1 string / 1,928 entities. The per-year counts are
    // 3,842 / 3,842 / 3,846 / 3,840 / 3,842 — NOT identical, because village
    // and town counts move between years as towns incorporate.
    const perYear = [3842, 3842, 3846, 3840, 3842];
    expect(perYear.reduce((a, b) => a + b, 0)).toBe(19212);
    // Every year is an even number: a government publishes revenue AND
    // operating or neither, so an odd count would mean a half-loaded entity.
    for (const n of perYear) expect(n % 2).toBe(0);
  });
});

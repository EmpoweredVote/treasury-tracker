/**
 * ⭐⭐⭐ THE FY2001-FY2011 NEBRASKA **COUNTY** FAMILY — the axes that made it
 * necessary to split it out of the municipal one at all.
 *
 * ⛔⛔ THE SHAPE OF THE PROBLEM THIS CLOSES. Until the county subtype got its
 * own `data_source` string, 2,046 county rows and 6,136 municipal ones shared
 * `(audit filing)`. Every registry keys on `data_source`, so no registry could
 * tell a county from a village — and the fund scope therefore had to take the
 * MUNICIPAL answer for both. That answer is `unknown`, and its evidence is a
 * municipal argument: a city whose separately-filed utility sits outside its
 * figure. A county files no utility, so the argument never applied to it.
 *
 * ⚠⚠ ONLY FUND SCOPE MOVES. Audit grade and basis are the SAME claim for a
 * county as for a municipal audit filing — the APA's own summary of an audited
 * figure, filed actuals — so those entries are widened rather than forked. A
 * second entry carrying an identical value would be two places to revise.
 */
import { describe, it, expect } from 'vitest';
import { DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor, fundScopeFor }
  from '../scripts/lib/neApaExport.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { classifyAxis, AUDIT_GRADE, AUDIT_GRADE_VALUES, BASIS, BASIS_VALUES }
  from '../scripts/lib/budgetAxes.mjs';
import { SCOPE, classify as classifyScope } from '../scripts/lib/fundScope.mjs';
import { missingAxes, ACTIVE_AXES } from '../scripts/lib/registeredFamilies.mjs';

const COUNTY = `${DATA_SOURCE_BASE} (county audit filing)`;
const MUNI_AUDIT = `${DATA_SOURCE_BASE} (audit filing)`;
const MUNI_WAIVER = `${DATA_SOURCE_BASE} (waiver filing)`;

// ⚠ Fund scope has its OWN classifier: its entries carry `scope`, not `value`.
const scopeOf = (s) => classifyScope(s, FUND_SCOPE_REGISTRY);
const gradeOf = (s) => classifyAxis(s, AUDIT_GRADE_REGISTRY, AUDIT_GRADE_VALUES, AUDIT_GRADE.UNKNOWN);
const basisOf = (s) => classifyAxis(s, BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN);

describe('the county family is a family — all three active axes match it', () => {
  it('is one of the strings the loader can write', () => {
    expect(DATA_SOURCE_NAMES).toContain(COUNTY);
  });

  it('⛔⛔ is REGISTERED on every active axis, or the RPC refuses row 1', () => {
    // Measured 2026-12-09 on the municipal load: seven entries were added, the
    // suite went green, and the gate still refused row 1 — because the MIRROR
    // had not been synced. This test checks the registries; the mirror is a
    // separate step (`syncRegisteredFamilies.mjs`) and no test can stand in
    // for it.
    expect(missingAxes(COUNTY), `unregistered on: ${missingAxes(COUNTY).join(', ')}`).toEqual([]);
    expect(ACTIVE_AXES).toEqual(['audit_grade', 'fund_scope', 'basis']);
  });
});

describe('⭐⭐⭐ fund scope — the axis this whole change exists to move', () => {
  it('a COUNTY is TOTAL GOVERNMENTAL', () => {
    expect(scopeOf(COUNTY).scope).toBe(SCOPE.TOTAL_GOVERNMENTAL);
  });

  it('⛔⛔ and a MUNICIPAL row is STILL unknown — the evidence does not transfer', () => {
    // The APA's four-way revenue split sums to its own printed total on 1,023
    // of 1,023 county-years and FAILS on 1,422 of 5,837 municipal ones. A
    // village is not a small county, and raising the municipal rows on the
    // county's evidence is exactly the inheritance this split prevents.
    expect(scopeOf(MUNI_AUDIT).scope).toBe(SCOPE.UNKNOWN);
    expect(scopeOf(MUNI_WAIVER).scope).toBe(SCOPE.UNKNOWN);
  });

  it('⚠ the county is claimed by its OWN entry, not by the query entry', () => {
    const county = scopeOf(COUNTY);
    const muni = scopeOf(MUNI_AUDIT);
    expect(county.entryId).toBe('ne-apa-county-query-tg');
    // ⚠ The municipal entry's id resolves to null because `classify()` returns
    // a null entryId for ANY entry whose scope is UNKNOWN — which is why its
    // partition expectation has always been structurally unreachable.
    expect(muni.scope).toBe(SCOPE.UNKNOWN);
    expect(county.entryId).not.toBe(muni.entryId);
  });

  it('⛔ no string is claimed by two fund-scope entries', () => {
    for (const s of [COUNTY, MUNI_AUDIT, MUNI_WAIVER]) {
      const hits = FUND_SCOPE_REGISTRY.filter((e) => e.match instanceof RegExp && e.match.test(s));
      expect(hits.map((h) => h.id), `${s} is claimed by ${hits.length} entries`).toHaveLength(1);
    }
  });
});

describe('⛔⛔⛔ the THREE GAAP COUNTIES publish a DIFFERENT QUANTITY', () => {
  /**
   * ⛔⛔ THE CORRECTION TO #461, FOUND 2026-12-11 WHILE OPENING THE BASIS
   * QUESTION. The narrowing's evidence — 63 of 65 county-years tying to the
   * cent — came entirely from CASH-BASIS counties. Douglas, Lancaster and
   * Sarpy were withheld from that measurement as GAAP filers and were never in
   * the 65. They were narrowed anyway, because the registry keys on
   * `data_source` and they shared one.
   *
   * For a GAAP filer the APA's query figure is the GOVERNMENT-WIDE total —
   * primary government including BUSINESS-TYPE activities, on the accrual
   * basis — not the governmental-funds total. Measured in the overlap years,
   * six of six checkable figures matching EXACTLY:
   *     Sarpy FY2011   70,624,024 / 63,649,441   (government-wide summary)
   *     Sarpy FY2010   67,757,495 / 66,805,636   (its prior-year column)
   *     Douglas FY2011 269,497,863 = 142,159,990 program + 127,337,873 general
   *                    263,036,085 = "Total primary government" expenses
   * Douglas's GOVERNMENTAL FUNDS statement the same year reads 237,538,243 +
   * 1,885,806 other financing = 239,424,049 — 11% below. The gap was never
   * timing; it is business-type activity.
   *
   * ⚠ Lancaster is UNVERIFIED: pages 5-17 of its FY2011 report carry ZERO
   * characters — rasterised statements inside a born-digital PDF. It is held
   * with the other two because every year detection COULD run (FY2011 and
   * FY2012-FY2025) names exactly these three and no others.
   *
   * ⛔ No enum member describes "government-wide primary government", so the
   * honest value is `unknown` — which is where these rows were before #461.
   */
  const GAAP = `${DATA_SOURCE_BASE} (county audit filing, GAAP filer)`;

  it('get their own family, not the narrowed county one', () => {
    for (const name of ['Douglas County', 'Lancaster County', 'Sarpy County']) {
      const e = { filingType: 'Audit', typeOfSubdivision: 'Counties', name };
      expect(dataSourceFor(e), name).toBe(GAAP);
    }
    // ⚠ A cash county is untouched by this.
    expect(dataSourceFor({ filingType: 'Audit', typeOfSubdivision: 'Counties', name: 'Adams County' }))
      .toBe(COUNTY);
    expect(DATA_SOURCE_NAMES).toContain(GAAP);
  });

  it('⛔ and are held at `unknown` — total_governmental would be a wrong claim', () => {
    expect(fundScopeFor({ filingType: 'Audit', typeOfSubdivision: 'Counties', name: 'Sarpy County' }))
      .toBe(SCOPE.UNKNOWN);
    expect(scopeOf(GAAP).scope).toBe(SCOPE.UNKNOWN);
  });

  it('are REGISTERED on every active axis all the same', () => {
    expect(missingAxes(GAAP), `unregistered on: ${missingAxes(GAAP).join(', ')}`).toEqual([]);
    expect(gradeOf(GAAP).value).toBe(AUDIT_GRADE.COMPILED_FROM_AUDITED);
    expect(basisOf(GAAP).value).toBe(BASIS.ACTUAL);
  });

  it('⛔ no string is claimed by two fund-scope entries, still', () => {
    for (const s of [GAAP, COUNTY, MUNI_AUDIT, MUNI_WAIVER]) {
      const hits = FUND_SCOPE_REGISTRY.filter((e) => e.match instanceof RegExp && e.match.test(s));
      expect(hits.map((h) => h.id), `${s} is claimed by ${hits.length} entries`).toHaveLength(1);
    }
  });
});

describe('⛔⛔ the LOADER and the REGISTRY must agree, or the row moves silently', () => {
  it('fundScopeFor matches what the registry would stamp, for every family', () => {
    // ⛔⛔⛔ `p_fund_scope` IS PART OF THE WRITE KEY. `treasury_sync_city_budget`
    // looks a row up by (municipality, year, dataset_type, period_label,
    // FUND_SCOPE, basis), so a loader passing `unknown` for a county the
    // registry calls `total_governmental` does NOT update the live row — it
    // INSERTS A SECOND ONE, and the county doubles. The unique index
    // `idx_budget_municipality_year_type` carries the same six columns.
    //
    // ⚠ This is why the narrowing could not be done by re-running the loader,
    // and why the loader constant had to stop being a constant.
    const cases = [
      [{ filingType: 'Audit', typeOfSubdivision: 'Counties' }, SCOPE.TOTAL_GOVERNMENTAL],
      [{ filingType: 'Audit', typeOfSubdivision: 'Cities and Villages' }, SCOPE.UNKNOWN],
      [{ filingType: 'Waiver', typeOfSubdivision: 'Cities and Villages' }, SCOPE.UNKNOWN],
      [{ filingType: 'Waiver', typeOfSubdivision: 'Townships' }, SCOPE.UNKNOWN],
    ];
    for (const [entity, expected] of cases) {
      const label = `${entity.typeOfSubdivision}/${entity.filingType}`;
      expect(fundScopeFor(entity), label).toBe(expected);
      expect(scopeOf(dataSourceFor(entity)).scope, `${label} registry`).toBe(expected);
    }
  });
});

describe('⚠ audit grade and basis do NOT move — a county audit is an audit filing', () => {
  it('the county carries the same grade as a municipal audit filing', () => {
    // COMPILED_FROM_AUDITED, not AUDITED_OCBOA: TT's figure is the APA's own
    // summary table, not a line read off the audited statement. A
    // transcription step sits between, and that is the weaker honest reading.
    expect(gradeOf(COUNTY).value).toBe(AUDIT_GRADE.COMPILED_FROM_AUDITED);
    expect(gradeOf(COUNTY).value).toBe(gradeOf(MUNI_AUDIT).value);
    expect(gradeOf(MUNI_WAIVER).value).toBe(AUDIT_GRADE.SELF_REPORTED_UNAUDITED);
  });

  it('and the same basis — every row in this query is a filed actual', () => {
    expect(basisOf(COUNTY).value).toBe(BASIS.ACTUAL);
    expect(basisOf(COUNTY).value).toBe(basisOf(MUNI_AUDIT).value);
  });
});

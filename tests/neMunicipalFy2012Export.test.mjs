/**
 * ⭐⭐ What the FY2012+ MUNICIPAL route may publish, and under which labels.
 *
 * ⛔⛔⛔ THE ONE THING THIS FILE EXISTS TO GUARD: this corpus has TWO HALVES
 * THAT DO NOT PUBLISH THE SAME QUANTITY. A waiver form is `all_funds` and
 * includes the electric utility; a municipal audit is `total_governmental`
 * and does not. The county route could take fund scope as a family constant.
 * This one cannot, and every function here carries the scope PER ROW.
 */
import { describe, it, expect } from 'vitest';
import {
  DATA_SOURCE_NAMES, dataSourceFor, isPublishable, fundScopeFor, auditGradeFor,
  sourceEntityKeyFor, revenueTreeFor, operatingTreeFor, sourceDateFor,
  NE_MUNICIPAL_BASIS, FIGURE_YEARS, READINGS_FILE,
  AUDIT_BASIS_BRANCHES, WAIVER_BASIS_BRANCHES,
} from '../scripts/lib/neMunicipalFy2012Export.mjs';
import { ACCOUNTING_BASIS, AUDIT_GRADE, BASIS } from '../scripts/lib/budgetAxes.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';

/** A publishable municipal AUDIT year. */
const AUDIT = Object.freeze({
  name: 'Goehner', county: 'Seward County', fy: 2012, filingType: 'Audit',
  status: 'OK', fundScope: 'total_governmental', accountingBasis: 'modified_cash',
  revenue: 18_484_295, receipts: 18_484_295, disbursements: 8_097_933,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2012/Goehner_FY2012.pdf',
});

/** A publishable municipal WAIVER year, whose form never stated a basis. */
const WAIVER = Object.freeze({
  name: 'Abie', county: 'Butler County', fy: 2013, filingType: 'Waiver',
  status: 'OK', fundScope: 'all_funds', accountingBasis: 'unknown',
  revenue: 25_050_793, receipts: 25_050_793, disbursements: 24_538_931,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2013/Abie_FY2013.pdf',
});

describe('⛔⛔⛔ the fund scope travels PER ROW, because this corpus has two', () => {
  it('⭐⭐ a waiver is ALL FUNDS and an audit is TOTAL GOVERNMENTAL', () => {
    expect(fundScopeFor(WAIVER)).toBe(SCOPE.ALL_FUNDS);
    expect(fundScopeFor(AUDIT)).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    expect(fundScopeFor(WAIVER)).not.toBe(fundScopeFor(AUDIT));
  });

  it('⛔⛔ it is read off the ROW, never inferred from the filing type here', () => {
    // ⚠ The sweep already decided this and recorded it. Re-deriving it would
    // give two places for the same fact to be stated, and one of them would
    // go stale. A row whose scope is missing is REFUSED, not guessed.
    expect(() => fundScopeFor({ ...AUDIT, fundScope: null })).toThrow(/fund scope/i);
    expect(() => fundScopeFor({ ...AUDIT, fundScope: 'unknown' })).toThrow(/fund scope/i);
  });

  it('⚠⚠ and it must never be a family constant — the LA-02 duplicate trap', () => {
    // ⛔⛔ `treasury_sync_city_budget` keys on (muni, fy, dataset, fund_scope,
    // basis). A loader that passed ONE scope for this family would write
    // every waiver row under the audit's scope — silently, via the RPC's
    // INSERT branch, which returns success. See auto-memory
    // project_sync_city_budget_not_source_safe.
    const scopes = new Set([fundScopeFor(WAIVER), fundScopeFor(AUDIT)]);
    expect(scopes.size).toBe(2);
  });
});

describe('the data_source carries the document AND the basis', () => {
  it('⭐ an audit and a waiver are different documents, so different families', () => {
    expect(dataSourceFor(AUDIT)).toMatch(/Municipal Audit Report/);
    expect(dataSourceFor(WAIVER)).toMatch(/Municipal Waiver Filing/);
    expect(dataSourceFor(AUDIT)).not.toBe(dataSourceFor(WAIVER));
    // ⚠ The FY2001-11 query route already splits on this same distinction
    // ("(audit filing)" / "(waiver filing)"), so the two eras agree.
  });

  it('⭐ the declared basis branches inside each document family', () => {
    expect(dataSourceFor({ ...AUDIT, accountingBasis: 'cash' })).toMatch(/\(cash basis\)$/);
    expect(dataSourceFor({ ...AUDIT, accountingBasis: 'modified_cash' }))
      .toMatch(/\(modified cash basis\)$/);
    // ⚠⚠ Two entries and not one: `accounting_basis` is stamped FROM
    // `data_source`, so a family carrying both bases would have to take one
    // value for all of them — a false claim about one group or the other.
    expect(AUDIT_BASIS_BRANCHES[ACCOUNTING_BASIS.CASH])
      .not.toBe(AUDIT_BASIS_BRANCHES[ACCOUNTING_BASIS.MODIFIED_CASH]);
  });

  it('⭐⭐ a WAIVER whose form never stated a basis gets its own family', () => {
    // ⚠⚠ Chris, 2026-12-09: split on the evidence. A waiver form often
    // genuinely never states a basis — `neWaiverForm` raises
    // `basis-not-determinable` for exactly that — so `unknown` here is a fact
    // about the DOCUMENT, not a failed read. It publishes, and the family is
    // deliberately left OUT of the accounting-basis registry so the rows stay
    // `unknown`: silence about how a figure was measured is the honest output.
    expect(dataSourceFor(WAIVER)).toMatch(/\(basis not stated\)$/);
    expect(WAIVER_BASIS_BRANCHES[ACCOUNTING_BASIS.UNKNOWN]).toBe('basis not stated');
  });

  it('⛔⛔ an AUDIT with no declared basis is REFUSED, and that asymmetry is the point', () => {
    // ⚠ An audit report carries an opinion paragraph that states the basis.
    // One that did not read is a failed READ, not a silent document — the
    // opposite of the waiver case above. 38 rows; they do not publish.
    expect(() => dataSourceFor({ ...AUDIT, accountingBasis: 'unknown' }))
      .toThrow(/opinion|basis/i);
    expect(isPublishable({ ...AUDIT, accountingBasis: 'unknown' })).toBe(false);
    expect(WAIVER_BASIS_BRANCHES[ACCOUNTING_BASIS.UNKNOWN]).toBeTruthy();
    expect(AUDIT_BASIS_BRANCHES[ACCOUNTING_BASIS.UNKNOWN]).toBeUndefined();
  });

  it('⭐⭐⭐ an AUDIT on a GAAP basis publishes — into a family of its OWN', () => {
    // ⛔ THIS TEST USED TO ASSERT THE OPPOSITE, and the refusal it guarded was
    // never about the document being unreadable. It was about publishing a
    // GAAP figure under a label that says cash. Reversed 2026-12-11: the
    // basis is in the string, so the figure can be published and still say
    // which statement it came from. 287 municipality-years across 69
    // governments were behind it.
    expect(dataSourceFor({ ...AUDIT, accountingBasis: 'gaap' }))
      .toBe('Nebraska Auditor of Public Accounts — Municipal Audit Report (GAAP basis)');
  });

  it('⛔⛔ a WAIVER on a GAAP basis is still refused — it is a contradiction', () => {
    // A waiver form is a state-printed cash schedule, filed INSTEAD of an
    // audit, with no opinion paragraph to declare a basis in. A `gaap` waiver
    // can only be a bug upstream, and guessing which family it meant would
    // publish a figure under a document nobody chose.
    expect(() => dataSourceFor({ ...WAIVER, accountingBasis: 'gaap' })).toThrow();
  });

  it('every name this route can write is declared for the never-overwrite guard', () => {
    // ⚠ The guard compares an existing row's label against this list. A name
    // the loader can write but the list omits would make our own earlier row
    // look like another publisher's and skip forever.
    const written = new Set([
      dataSourceFor({ ...AUDIT, accountingBasis: 'cash' }),
      dataSourceFor({ ...AUDIT, accountingBasis: 'modified_cash' }),
      dataSourceFor({ ...AUDIT, accountingBasis: 'gaap' }),
      dataSourceFor({ ...WAIVER, accountingBasis: 'cash' }),
      dataSourceFor({ ...WAIVER, accountingBasis: 'modified_cash' }),
      dataSourceFor({ ...WAIVER, accountingBasis: 'unknown' }),
    ]);
    expect(written.size).toBe(6);
    for (const n of written) expect(DATA_SOURCE_NAMES, n).toContain(n);
    expect(DATA_SOURCE_NAMES).toHaveLength(6);
  });
});

describe('⭐ assurance: a waiver is the government saying so, an audit is not', () => {
  it('an audit carries an independent opinion on an OCBOA basis', () => {
    expect(auditGradeFor(AUDIT)).toBe(AUDIT_GRADE.AUDITED_OCBOA);
  });

  it('⛔⛔ a WAIVER is a filing made INSTEAD of an audit, and must not claim one', () => {
    // ⚠⚠ The document exists because the government was excused from being
    // audited under Neb. Rev. Stat. § 19-2901 et seq. Grading it `audited_*`
    // would assert an independent opinion that nobody ever wrote.
    expect(auditGradeFor(WAIVER)).toBe(AUDIT_GRADE.SELF_REPORTED_UNAUDITED);
    expect(auditGradeFor(WAIVER)).not.toMatch(/^audited/);
  });

  it('⚠ and refuses a filing type it does not know rather than grading it', () => {
    expect(() => auditGradeFor({ ...AUDIT, filingType: 'Attestation' })).toThrow(/filing type/i);
  });
});

describe('publishability', () => {
  it('⭐ OK, both figures, a known family, and a real scope', () => {
    expect(isPublishable(AUDIT)).toBe(true);
    expect(isPublishable(WAIVER)).toBe(true);
  });

  it('⛔ every other status is a refusal already decided upstream', () => {
    for (const status of ['UNCORROBORATED', 'IMPLAUSIBLE_TOTAL', 'SCAN', 'GAAP_BASIS',
      'NO_TOTALS', 'NO_STATEMENT', 'NO_FORM', 'AMBIGUOUS', 'NOT_FETCHED']) {
      expect(isPublishable({ ...AUDIT, status }), status).toBe(false);
    }
  });

  it('⚠ a row missing either published figure is not publishable', () => {
    expect(isPublishable({ ...AUDIT, revenue: null })).toBe(false);
    expect(isPublishable({ ...AUDIT, disbursements: null })).toBe(false);
  });

  it('⚠⚠ nor one whose fund scope is unknown — it would load under a wrong key', () => {
    expect(isPublishable({ ...WAIVER, fundScope: 'unknown' })).toBe(false);
    expect(isPublishable({ ...WAIVER, fundScope: null })).toBe(false);
  });
});

describe('identity, period and the axes that do not vary', () => {
  it('⭐⭐ resolves on the APA\'s own triple, the SAME key the FY2001-11 route uses', () => {
    // ⛔ "Cities and Villages" is the APA's subtype for BOTH, and the two eras
    // must land on one government rather than forking it.
    expect(sourceEntityKeyFor(WAIVER)).toBe('NE-APA-Cities and Villages-Butler County-Abie');
    expect(sourceEntityKeyFor(AUDIT)).toBe('NE-APA-Cities and Villages-Seward County-Goehner');
  });

  it('⭐ basis is ACTUAL — every row is a filed actual, never an adopted budget', () => {
    expect(NE_MUNICIPAL_BASIS).toBe(BASIS.ACTUAL);
  });

  it('⚠⚠ a Nebraska municipality closes on SEPTEMBER 30, not June 30', () => {
    // ⛔ Counties run July-June; § 16-701 and § 17-701 put cities of the first
    // and second class and villages on OCTOBER. Passing the county's month
    // here would date every municipal row three months wrong.
    expect(sourceDateFor(WAIVER, 10)).toBe('2013-09-30');
    expect(sourceDateFor(AUDIT, 10)).toBe('2012-09-30');
  });

  it('the window is FY2012-FY2025 — FY2011 and earlier belong to the query route', () => {
    expect(FIGURE_YEARS.first).toBe(2012);
    expect(FIGURE_YEARS.last).toBe(2025);
  });

  it('the readings file both the sweep and the loader name', () => {
    expect(READINGS_FILE).toBe('scripts/data/neMunicipalFy2012Readings.json');
  });
});

describe('the trees', () => {
  it('⚠ a waiver publishes ONE revenue node — its form has no breakdown to drill', () => {
    // ⭐ The waiver form's lines 4-20 are a FIXED STATUTORY SCHEDULE, not the
    // government's own captions, and line 21 already sums them. Offering them
    // as categories would present a state form's layout as a village's chart
    // of accounts.
    const { tree, drillDown } = revenueTreeFor(WAIVER);
    expect(drillDown).toBe(false);
    expect(tree).toHaveLength(1);
    expect(tree[0].a).toBe(250_507.93);
  });

  it('⭐ an audit drills down where its own receipt lines tie to the total', () => {
    const row = {
      ...AUDIT,
      receiptLeaves: [{ label: 'Property Taxes', cents: 12_000_000 },
        { label: 'Intergovernmental', cents: 6_484_295 }],
      leavesTie: true,
    };
    const { tree, drillDown, total } = revenueTreeFor(row);
    expect(drillDown).toBe(true);
    expect(total).toBe(184_842.95);
    expect(tree.reduce((s, n) => s + n.a, 0)).toBeCloseTo(184_842.95, 2);
  });

  it('⛔⛔ and REFUSES a tree that shows the reader one label twice', () => {
    // ⛔⛔ THE BACKSTOP FOR POTTER FY2012, WHICH REACHED PRODUCTION. The leaves
    // tie to the dollar — that is exactly why it got through — so every check
    // in this function passed and the row published TEN roots under NINE
    // names. Summing correctly is not the same as being readable.
    //
    // ⚠ `receiptLeaves` now qualifies a colliding label with its group header,
    // so this should never fire. It is here because the reader cannot break
    // every collision (two leaves under the SAME header, or neither under
    // one), and a breakdown nobody can read is worse than an honest total.
    // ⛔ The fallback is the TOTAL, never a counter suffix: `Other (2)` is a
    // label the filing never printed.
    const row = {
      ...AUDIT,
      receiptLeaves: [{ label: 'Other', cents: 12_000_000 },
        { label: 'Other', cents: 6_484_295 }],
      leavesTie: true,
    };
    const { tree, drillDown } = revenueTreeFor(row);
    expect(drillDown).toBe(false);
    expect(tree).toHaveLength(1);
    expect(tree[0].n).toBe('Total Revenue/Receipts');
  });

  it('⛔ and falls back to the total alone when they do not tie', () => {
    const row = { ...AUDIT, receiptLeaves: [{ label: 'Property Taxes', cents: 1 }], leavesTie: false };
    expect(revenueTreeFor(row).drillDown).toBe(false);
    expect(revenueTreeFor(row).tree).toHaveLength(1);
  });

  it('⚠ operating is always one node for both halves', () => {
    for (const row of [AUDIT, WAIVER]) {
      const { tree, drillDown } = operatingTreeFor(row);
      expect(drillDown).toBe(false);
      expect(tree).toHaveLength(1);
    }
  });

  it('⚠⚠ the published total is the READER\'S figure, never a sum of the tree', () => {
    expect(revenueTreeFor(AUDIT).total).toBe(184_842.95);
    expect(operatingTreeFor(AUDIT).total).toBe(80_979.33);
  });
});

/**
 * ⭐⭐⭐ THE 715 — Nebraska's GAAP-filing cities and villages, 115 governments
 * the cash sweep marked `GAAP_BASIS` and never opened.
 *
 * ⛔⛔ THIS FILE GUARDS THE THREE THINGS THAT CAN GO WRONG WITHOUT ERRORING:
 *
 *   1. THE WRONG YEAR. Giltner's FY2022 filing holds the FY2021 audit from
 *      cover to cover. Every identity on that page holds and every column
 *      sums, so no arithmetic can see it. Only the period it prints can.
 *
 *   2. THE WRONG HALF OF THE STATEMENT. Alliance's statement is printed
 *      SIDEWAYS across two PDF pages — General, Street and Sales Tax on one,
 *      the other four funds and the TOTAL column on the next. Read alone, the
 *      first page has no total column at all and nothing to prove one with.
 *
 *   3. THE WRONG FAMILY. A GAAP audit graded `audited_ocboa` would assert the
 *      one thing that value exists to deny — "audited on a basis OTHER THAN
 *      GAAP", in those words.
 *
 * ⚠⚠ EVERY FIXTURE IS A REAL PAGE CUT FROM A CACHED PDF.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGaapMunicipalPages, SOURCE_STATUS, GAAP_READINGS_FILE }
  from '../scripts/lib/neGaapMunicipalSweep.mjs';
import {
  isPublishable, dataSourceFor, fundScopeFor, auditGradeFor, revenueTreeFor, operatingTreeFor,
} from '../scripts/lib/neMunicipalFy2012Export.mjs';
import { AUDIT_GRADE, ACCOUNTING_BASIS } from '../scripts/lib/budgetAxes.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

const AINSWORTH = fixture('ainsworth-fy2023-gaap-balances-by-date');
const RECONCILIATION = fixture('ainsworth-fy2023-reconciliation-to-activities');
const GILTNER = fixture('giltner-fy2022-statement-of-the-year-before');
const SPLIT_LEFT = fixture('alliance-fy2012-gaap-split-left-half');
const SPLIT_RIGHT = fixture('alliance-fy2012-gaap-split-right-half');
const NOT_IT = fixture('adams-fy2011-apa-report');

const POINTER = Object.freeze({
  name: 'Ainsworth',
  county: 'Brown County',
  fy: 2023,
  filingType: 'Audit',
  url: 'https://auditors.nebraska.gov/Audits_Filed/2023/Ainsworth_FY2023.pdf',
  file: 'Ainsworth_FY2023.pdf',
});

describe('⭐ the sweep finds the statement past the decoys in front of it', () => {
  it('skips the reconciliation page and reads the statement', () => {
    const row = readGaapMunicipalPages([NOT_IT, RECONCILIATION, AINSWORTH], POINTER);
    expect(row.status).toBe('OK');
    expect(row.statementPage).toBe(3);
    expect(row.revenue).toBe(186_441_700);
    expect(row.disbursements).toBe(233_428_300);
  });

  it('⚠ says NO_STATEMENT, with the page count, rather than guessing', () => {
    const row = readGaapMunicipalPages([NOT_IT, RECONCILIATION], POINTER);
    expect(row.status).toBe('NO_STATEMENT');
    expect(row.pages).toBe(2);
    expect(row.revenue).toBeUndefined();
  });
});

describe('⛔⛔⛔ a filing that holds ANOTHER YEAR\'S statement is refused', () => {
  it('Giltner FY2022 is withheld because its statement covers 2021', () => {
    const row = readGaapMunicipalPages([GILTNER],
      { ...POINTER, name: 'Giltner', fy: 2022, file: 'Giltner_FY2022.pdf' });
    expect(row.status).toBe('PERIOD_MISMATCH');
    expect(row.periodEndYear).toBe(2021);
    expect(row.reason).toMatch(/covers the year ended in 2021/);
    // ⛔ And it must not be loadable by any other route.
    expect(isPublishable(row)).toBe(false);
  });

  it('⚠ the same pages under the year they actually cover ARE read', () => {
    const row = readGaapMunicipalPages([GILTNER],
      { ...POINTER, name: 'Giltner', fy: 2021, file: 'Giltner_FY2022.pdf' });
    expect(row.status).toBe('OK');
    expect(row.periodEndYear).toBe(2021);
  });

  it('⚠⚠ a statement that states no period is judged by its arithmetic, as before', () => {
    const noPeriod = AINSWORTH.replace('For the year ended September 30, 2023', '')
      .replace('September 30, 2022', 'beginning of year')
      .replace('September 30, 2023', 'end of year');
    const row = readGaapMunicipalPages([noPeriod], POINTER);
    expect(row.status).toBe('OK');
    expect(row.periodEndYear).toBeNull();
  });
});

describe('⭐⭐⭐ a statement printed SIDEWAYS across two pages is one statement', () => {
  // Alliance FY2012: General / Street / Sales Tax on one page, Capital
  // Projects / Redevelopment / Airport / Other / TOTAL on the next, with no
  // title of its own. The first page carries no total column whatsoever.
  const ALLIANCE = Object.freeze({
    name: 'Alliance', county: 'Box Butte County', fy: 2012, filingType: 'Audit',
    url: 'https://auditors.nebraska.gov/Audits_Filed/2012/Alliance_FY2012.pdf',
    file: 'Alliance_FY2012.pdf',
  });

  it('the left half alone cannot prove a total and is NOT published', () => {
    const row = readGaapMunicipalPages([SPLIT_LEFT], ALLIANCE);
    expect(row.status).toBe('UNPROVED');
    expect(row.arithmetic.columnsTie).toBe(false);
    expect(isPublishable(row)).toBe(false);
  });

  it('joined to its continuation, every identity holds', () => {
    const row = readGaapMunicipalPages([SPLIT_LEFT, SPLIT_RIGHT], ALLIANCE);
    expect(row.status).toBe('OK');
    expect(row.joinedPage, 'the page the continuation came from').toBe(2);
    expect(row.receipts, 'total revenues').toBe(772_374_400);
    expect(row.disbursements, 'total expenditures').toBe(941_479_600);
    expect(row.otherFinancing, 'net transfers').toBe(157_975_800);
    expect(row.beginning).toBe(780_190_100);
    expect(row.ending).toBe(769_060_700);
    expect(row.revenue, 'revenues + other financing').toBe(930_350_200);
    expect(row.arithmetic.columnsTie).toBe(true);
    expect(row.arithmetic.rollForward).toBe(true);
    expect(row.arithmetic.netChangeTies).toBe(true);
  });

  it('⛔⛔ a join that does NOT make the arithmetic prove out is discarded', () => {
    // ⚠ The continuation belongs to a different statement. Nothing about the
    // page break says so, which is exactly why the join is kept only when it
    // turns an unproved reading into a proved one.
    const wrong = SPLIT_RIGHT.replace(/7,723,744/, '7,723,745');
    const row = readGaapMunicipalPages([SPLIT_LEFT, wrong], ALLIANCE);
    expect(row.status).toBe('UNPROVED');
    expect(row.joinedPage ?? null).toBeNull();
  });
});

describe('⭐ a proved municipal GAAP row publishes into its OWN family', () => {
  const row = readGaapMunicipalPages([AINSWORTH], POINTER);

  it('is publishable, as a governmental-funds audit on a GAAP basis', () => {
    expect(row.status).toBe('OK');
    expect(isPublishable(row)).toBe(true);
    expect(row.accountingBasis).toBe(ACCOUNTING_BASIS.GAAP);
    expect(row.declaredBasis).toBe('gaap');
    expect(fundScopeFor(row)).toBe(SCOPE.TOTAL_GOVERNMENTAL);
  });

  it('⛔⛔ carries a data_source that NAMES the basis', () => {
    expect(dataSourceFor(row))
      .toBe('Nebraska Auditor of Public Accounts — Municipal Audit Report (GAAP basis)');
  });

  it('⛔⛔⛔ is graded AUDITED_GAAP and never AUDITED_OCBOA', () => {
    // `audited_ocboa` means "audited on a basis OTHER THAN GAAP", in those
    // words. Grading a GAAP audit with it would assert the one thing the
    // value exists to deny.
    expect(auditGradeFor(row)).toBe(AUDIT_GRADE.AUDITED_GAAP);
    expect(auditGradeFor(row)).not.toBe(AUDIT_GRADE.AUDITED_OCBOA);
  });

  it('⚠ a CASH municipal audit is still AUDITED_OCBOA — the fork is on the basis', () => {
    expect(auditGradeFor({ ...row, accountingBasis: ACCOUNTING_BASIS.CASH }))
      .toBe(AUDIT_GRADE.AUDITED_OCBOA);
    expect(auditGradeFor({ ...row, filingType: 'Waiver', accountingBasis: ACCOUNTING_BASIS.GAAP }))
      .toBe(AUDIT_GRADE.SELF_REPORTED_UNAUDITED);
  });

  it('⚠ publishes ONE true revenue node rather than several unverified ones', () => {
    const tree = revenueTreeFor(row);
    expect(tree.drillDown).toBe(false);
    expect(tree.tree).toHaveLength(1);
    expect(tree.total).toBe(1_864_417);
    expect(operatingTreeFor(row).total).toBe(2_334_283);
  });

  it('⛔ an UNPROVED row is not publishable under any family', () => {
    const unproved = readGaapMunicipalPages([SPLIT_LEFT],
      { ...POINTER, name: 'Alliance', fy: 2012 });
    expect(unproved.accountingBasis).toBeNull();
    expect(isPublishable(unproved)).toBe(false);
    expect(() => dataSourceFor(unproved)).toThrow(/is not one the Audit family publishes/);
  });
});

describe('⚠ the corpus this sweep covers is DERIVED, never hardcoded', () => {
  it('names the cash census status it reads and the file it writes', () => {
    expect(SOURCE_STATUS).toBe('GAAP_BASIS');
    expect(GAAP_READINGS_FILE).toBe('scripts/data/neGaapMunicipalReadings.json');
  });
});

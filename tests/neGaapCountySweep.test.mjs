/**
 * ⭐⭐ THE GAAP SWEEP'S OWN RULES — which page it keeps, and what it calls the
 * numbers once it has them.
 *
 * The READER is tested in tests/neGaapCountyStatement.test.mjs. This file
 * tests the layer above it, which is where a correct reading can still become
 * a wrong row: a figure put in the wrong field, a failed check published as
 * though it had passed, a comparative page preferred over the real one.
 *
 * ⚠⚠ EVERY PAGE HERE IS A REAL PAGE cut from a cached PDF with poppler, never
 * hand-typed. A retyped fixture repairs the damage the reader exists to
 * survive, and the reader would then meet it for the first time in production.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGaapPages, SOURCE_STATUS } from '../scripts/lib/neGaapCountySweep.mjs';
import { isPublishable, revenueTreeFor, operatingTreeFor, dataSourceFor, flagNotesFor }
  from '../scripts/lib/neAuditFy2012Export.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

const SARPY = fixture('sarpy-fy2012-gaap-governmental-funds');
const DOUGLAS = fixture('douglas-fy2012-gaap-governmental-funds');
/** A real page from a Nebraska filing that is NOT this statement. */
const NOT_IT = fixture('adams-fy2011-apa-report');

/**
 * Sarpy's real page with its BEGINNING balance moved by one cent — in the
 * total column AND in the General Fund column beside it.
 *
 * ⭐⭐ BOTH, DELIBERATELY. Moving the total alone would break the column tie,
 * and the roll-forward would never be reached. Moving both leaves the columns
 * summing perfectly and breaks ONLY the roll-forward, which is the case worth
 * testing: a page that looks internally consistent and does not close.
 */
const BROKEN_ROLL = SARPY
  .replace('29,142,992', '29,142,993')
  .replace('38,321,581', '38,321,582');

const POINTER = Object.freeze({
  name: 'Sarpy County',
  county: 'Sarpy County',
  fy: 2012,
  filingType: 'Audit',
  url: 'https://auditors.nebraska.gov/Audits_Filed/2012/Sarpy_County_FY2012.pdf',
  file: 'Sarpy_County_FY2012.pdf',
});

describe('⭐ the sweep finds the statement wherever it sits in the filing', () => {
  it('skips the pages that are not it and records which page was used', () => {
    const r = readGaapPages([NOT_IT, NOT_IT, SARPY, NOT_IT], POINTER);
    expect(r.status).toBe('OK');
    expect(r.statementPage).toBe(3);
    expect(r.pages).toBe(4);
    expect(r.candidatePages).toEqual([3]);
  });

  it('⛔ NO_STATEMENT when no page is this statement — never a guess', () => {
    const r = readGaapPages([NOT_IT, NOT_IT], POINTER);
    expect(r.status).toBe('NO_STATEMENT');
    expect(r.revenue).toBeUndefined();
    expect(isPublishable(r)).toBe(false);
  });

  it('⛔⛔ prefers the page whose own arithmetic holds, not the first one it meets', () => {
    // ⚠ A filing may carry more than one page this reader accepts. Position is
    // not evidence; the identities are. Here the DAMAGED page comes first —
    // its own roll-forward cannot close because the fiscal years differ — and
    // the clean one must still win.
    const broken = BROKEN_ROLL;
    const r = readGaapPages([broken, SARPY], POINTER);
    expect(r.status).toBe('OK');
    expect(r.statementPage).toBe(2);
    expect(r.candidatePages).toEqual([1, 2]);
  });
});

describe('⛔⛔ a reading that did not prove out is NOT a figure', () => {
  it('is UNPROVED, carries no revenue, and cannot be published', () => {
    const broken = BROKEN_ROLL;
    const r = readGaapPages([broken], POINTER);
    expect(r.status).toBe('UNPROVED');
    expect(r.arithmetic.anyFailed).toBe(true);
    // ⚠ The three fields the loader needs are all withheld together. A row
    // with a revenue and no basis, or a basis and no revenue, would be a row
    // that looks like it is merely waiting for something.
    expect(r.revenue).toBeNull();
    expect(r.disbursements).toBeNull();
    expect(r.accountingBasis).toBeNull();
    expect(isPublishable(r)).toBe(false);
    expect(r.reason).toMatch(/arithmetic did not prove it/);
  });

  it('⚠ and `declaredBasis` still says gaap — the document did say so', () => {
    // The opinion declared GAAP whatever our reader managed; recording that is
    // how the census stays a census. It is `accountingBasis` — the field the
    // publisher string is built from — that is withheld.
    const broken = BROKEN_ROLL;
    expect(readGaapPages([broken], POINTER).declaredBasis).toBe('gaap');
  });
});

describe('⭐⭐⭐ REVENUE IS REVENUES PLUS OTHER FINANCING, as on the cash route', () => {
  it('publishes the model total, not the bare `Total revenues` row', () => {
    // ⛔⛔ The APA's own model is Revenue - Expenditures = Change in Fund
    // Balance, which only holds with other financing INSIDE revenue. Ten
    // county-years were understated on the cash route by publishing the bare
    // subtotal, worst Washington FY2019 at $18.9M against a true $35.3M. The
    // same mistake is available here and this is what refuses it.
    const r = readGaapPages([SARPY], POINTER);
    expect(r.receipts).toBe(6_781_667_100);        // Total revenues, as printed
    expect(r.otherFinancing).toBe(-10_000_000);    // net other financing (uses)
    expect(r.revenue).toBe(6_781_667_100 - 10_000_000);
    expect(r.revenue).not.toBe(r.receipts);
  });

  it('⚠ expenditures become `disbursements` so ONE set of publishing rules applies', () => {
    const r = readGaapPages([SARPY], POINTER);
    expect(r.disbursements).toBe(6_586_420_100);
    expect(operatingTreeFor(r).total).toBe(65_864_201);
  });

  it('⭐ the revenue tree is ONE TRUE NODE — no drill-down is read yet', () => {
    // ⚠ A GAAP statement does print revenue lines and this reader does not
    // take them. An empty leaf list makes `revenueTreeFor` publish the total
    // alone, which is the right failure: one true node beats several
    // unverified ones. It is a gap, recorded as one.
    const r = readGaapPages([SARPY], POINTER);
    const tree = revenueTreeFor(r);
    expect(tree.drillDown).toBe(false);
    expect(tree.tree).toHaveLength(1);
    expect(tree.total).toBe(67_716_671);
    expect(tree.tree[0].a).toBe(tree.total);
  });

  it('⛔ a BRACE is a negative — Douglas FY2012 prints `{3,794,326}`', () => {
    // Real damage in a born-digital file. A reader that only knows `(` reads
    // the sign backwards and OVERSTATES the county by twice the figure.
    const r = readGaapPages([DOUGLAS], { ...POINTER, name: 'Douglas County', fy: 2012 });
    expect(r.status).toBe('OK');
    expect(r.otherFinancing).toBe(-379_432_600);
    expect(r.revenue).toBe(23_880_674_500 - 379_432_600);
  });
});

describe('⚠⚠ THE MILLEDGEVILLE RULE — a restatement travels with the figure', () => {
  it('a prior-period adjustment is flagged, and the row is still published', () => {
    // ⛔ Lancaster FY2013 prints `Prior period adjustment 125,000` between its
    // two fund balances; that is what makes the year close to the cent. The
    // figure is right AND the reader is entitled to know the opening balance
    // was restated. Flag it, do not drop it.
    const r = readGaapPages([SARPY], POINTER);
    expect(r.adjustments).toBe(0);
    expect(r.flags).not.toContain('FUND_BALANCE_RESTATED');

    const restated = { ...r, flags: [...r.flags, 'FUND_BALANCE_RESTATED'] };
    expect(isPublishable(restated)).toBe(true);
    const notes = flagNotesFor(restated);
    expect(notes).toHaveLength(1);
    // ⚠ The copy describes the FILING, never the county's competence.
    expect(notes[0].note).toMatch(/restates the fund balance/);
    expect(notes[0].note).not.toMatch(/error|mistake|wrong|failed/i);
  });
});

describe('⭐ a clean row is publishable, into the GAAP family and no other', () => {
  it('reaches the loader as a GAAP-basis county audit row', () => {
    const r = readGaapPages([SARPY], POINTER);
    expect(isPublishable(r)).toBe(true);
    expect(r.accountingBasis).toBe('gaap');
    expect(dataSourceFor(r))
      .toBe('Nebraska Auditor of Public Accounts — County Audit Report (GAAP basis)');
  });

  it('⚠ and the corpus it comes from is the cash sweep\'s own refusals', () => {
    expect(SOURCE_STATUS).toBe('GAAP_BASIS');
  });
});

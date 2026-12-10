/**
 * Nebraska FY2012+ county audit route — the publishing rules.
 *
 * ⚠⚠ The point of most of these is the REFUSALS. This route turns an audited
 * PDF into a public figure, and every way it can quietly say something false is
 * worth a test: a basis it never read, a drill-down that does not add up to the
 * total printed above it, a pointer year that starts carrying figures again.
 *
 * ⚠ The CSV fixture is a REAL slice of the APA's own FY2012 Counties export —
 * the label column plus the first three county columns, cells unedited.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parsePointerExport, parseExport, POINTER_YEARS,
} from '../scripts/lib/neApaExport.mjs';
import {
  DATA_SOURCE_BASE, DATA_SOURCE_NAMES, BASIS_BRANCHES, dataSourceFor,
  FIGURE_YEARS, NE_FY2012_BASIS, NE_FY2012_FUND_SCOPE, isPublishable,
  revenueTreeFor, operatingTreeFor, sourceEntityKeyFor, sourceDateFor,
  otherFinancingOf, flagNotesFor, FLAG_NOTES, OTHER_FINANCING_NODE,

} from '../scripts/lib/neAuditFy2012Export.mjs';
import { SERIES_FLAG, SERIES_NOTES } from '../scripts/lib/neSeriesCoherence.mjs';
import { ACCOUNTING_BASIS_REGISTRY } from '../scripts/data/accountingBasisRegistry.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import {
  classifyAxis, ACCOUNTING_BASIS, ACCOUNTING_BASIS_VALUES, BASIS,
} from '../scripts/lib/budgetAxes.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/ne');
const fx = (n) => readFileSync(resolve(DIR, n), 'latin1');

const POINTERS_2012 = fx('counties-fy2012-pointers.csv');
const COUNTIES_2011 = fx('counties-fy2011.csv');

/** Adams County FY2012, as the sweep actually read it. */
const ADAMS_2012 = Object.freeze({
  name: 'Adams County',
  county: 'Adams County',
  fy: 2012,
  status: 'OK',
  accountingBasis: 'cash',
  revenue: 1451212400,
  receipts: 1451212400,
  disbursements: 1667324600,
  otherFinancing: 0,
  leavesTie: true,
  receiptLeaves: [
    { label: 'Property Taxes', cents: 1008915300 },
    { label: 'Licenses and Permits', cents: 13867700 },
    { label: 'Interest', cents: 2455400 },
    { label: 'Intergovernmental', cents: 280968900 },
    { label: 'Charges for Services', cents: 114793900 },
    { label: 'Miscellaneous', cents: 30211200 },
  ],
  flags: [],
});

describe('⭐⭐ the pointer years carry documents, not figures', () => {
  it('reads the county, the filing type and the report link out of a FY2012 export', () => {
    const { entities } = parsePointerExport(POINTERS_2012,
      { subtype: 'Counties', fiscalYear: 2012 });
    expect(entities).toHaveLength(3);
    const adams = entities.find((e) => e.name === 'Adams County');
    expect(adams.county).toBe('Adams County');
    expect(adams.filingType).toBe('Audit');
    expect(adams.reportUrl).toMatch(/^https:\/\/auditors\.nebraska\.gov\/APA_Reports\/2012\//);
  });

  it('⚠ leaves every financial field null — nothing downstream may read a figure here', () => {
    const { entities } = parsePointerExport(POINTERS_2012,
      { subtype: 'Counties', fiscalYear: 2012 });
    for (const e of entities) {
      expect(e.totalRevenue).toBeNull();
      expect(e.expenditures).toBeNull();
      expect(e.beginningFundBalance).toBeNull();
      expect(e.endingFundBalance).toBeNull();
    }
  });

  it('⛔⛔ REFUSES a year that carries real figures — two routes would then collide', () => {
    expect(() => parsePointerExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 }))
      .toThrow(/carry REAL FIGURES/);
  });

  it('⛔ and the FIGURE reader still refuses a pointer year, which is the other half', () => {
    expect(() => parseExport(POINTERS_2012, { subtype: 'Counties', fiscalYear: 2012 }))
      .toThrow(/carries NO DATA/);
  });

  it('the two windows meet without overlapping', () => {
    expect(POINTER_YEARS.first).toBe(FIGURE_YEARS.first);
    expect(POINTER_YEARS.last).toBe(FIGURE_YEARS.last);
    expect(FIGURE_YEARS.first).toBe(2012);
  });
});

describe('⭐⭐ the accounting basis travels in the publisher string', () => {
  it('writes one family per declared basis', () => {
    expect(dataSourceFor({ ...ADAMS_2012, accountingBasis: 'cash' }))
      .toBe(`${DATA_SOURCE_BASE} (cash basis)`);
    expect(dataSourceFor({ ...ADAMS_2012, accountingBasis: 'modified_cash' }))
      .toBe(`${DATA_SOURCE_BASE} (modified cash basis)`);
    expect(DATA_SOURCE_NAMES).toHaveLength(Object.keys(BASIS_BRANCHES).length);
  });

  it('⛔⛔ THROWS on a basis it never read, rather than defaulting into a family', () => {
    for (const basis of ['gaap', 'unknown', null, undefined, '']) {
      expect(() => dataSourceFor({ ...ADAMS_2012, accountingBasis: basis }))
        .toThrow(/is not one this route publishes/);
    }
  });

  it('⭐ and the registry stamps each family back to the basis it names', () => {
    const basisOf = (s) =>
      classifyAxis(s, ACCOUNTING_BASIS_REGISTRY, ACCOUNTING_BASIS_VALUES,
        ACCOUNTING_BASIS.UNKNOWN).value;
    expect(basisOf(`${DATA_SOURCE_BASE} (cash basis)`)).toBe(ACCOUNTING_BASIS.CASH);
    expect(basisOf(`${DATA_SOURCE_BASE} (modified cash basis)`))
      .toBe(ACCOUNTING_BASIS.MODIFIED_CASH);
  });

  it('⛔⛔ the cash pattern must NOT swallow the modified-cash family', () => {
    const cashEntry = ACCOUNTING_BASIS_REGISTRY.find((e) => e.id === 'ne-apa-county-audit-cash');
    expect(cashEntry.match.test(`${DATA_SOURCE_BASE} (modified cash basis)`)).toBe(false);
  });

  it('⚠⚠ and neither pattern may touch the FY2001-FY2011 query rows, which carry unknown', () => {
    const basisOf = (s) =>
      classifyAxis(s, ACCOUNTING_BASIS_REGISTRY, ACCOUNTING_BASIS_VALUES,
        ACCOUNTING_BASIS.UNKNOWN).value;
    for (const branch of ['audit filing', 'waiver filing']) {
      const old = `Nebraska Auditor of Public Accounts — Audit (Actual) Data Query (${branch})`;
      expect(basisOf(old)).toBe(ACCOUNTING_BASIS.UNKNOWN);
    }
  });
});

describe('⭐ the fund scope is read off the page, unlike the query route', () => {
  it('claims total_governmental, and exactly one registry entry answers for it', () => {
    expect(NE_FY2012_FUND_SCOPE).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    for (const s of DATA_SOURCE_NAMES) {
      const hits = FUND_SCOPE_REGISTRY.filter((e) => e.match.test(s));
      expect(hits).toHaveLength(1);
      expect(hits[0].scope).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    }
  });

  it('⚠⚠ while the FY2001-FY2011 rows keep their measured `unknown`', () => {
    const old = 'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query (audit filing)';
    const hits = FUND_SCOPE_REGISTRY.filter((e) => e.match.test(old));
    expect(hits).toHaveLength(1);
    expect(hits[0].scope).toBe(SCOPE.UNKNOWN);
  });

  it('every row is an ACTUAL', () => {
    expect(NE_FY2012_BASIS).toBe(BASIS.ACTUAL);
  });
});

describe('⭐⭐⭐ revenue is receipts PLUS other financing', () => {
  it('derives the other-financing component from the published total, not a field', () => {
    expect(otherFinancingOf(ADAMS_2012)).toBe(0);
    // Washington FY2019 — the case that exposed the understatement.
    expect(otherFinancingOf({ revenue: 3532683200, receipts: 1886976100 }))
      .toBe(1645707100);
  });

  it('publishes the statement\'s own receipt lines when they tie', () => {
    const t = revenueTreeFor(ADAMS_2012);
    expect(t.drillDown).toBe(true);
    expect(t.total).toBe(14512124);
    expect(t.tree).toHaveLength(6);
    expect(t.tree[0]).toEqual({ n: 'Property Taxes', a: 10089153 });
    const sum = t.tree.reduce((s, n) => s + n.a, 0);
    expect(Math.round(sum * 100)).toBe(Math.round(t.total * 100));
  });

  it('⭐ adds an other-financing node so the tree reaches the published total', () => {
    const row = {
      ...ADAMS_2012,
      revenue: ADAMS_2012.receipts + 500000,
      receiptLeaves: [{ label: 'Property Taxes', cents: ADAMS_2012.receipts }],
      leavesTie: true,
    };
    const t = revenueTreeFor(row);
    expect(t.drillDown).toBe(true);
    expect(t.tree.map((n) => n.n)).toContain(OTHER_FINANCING_NODE);
    expect(t.tree.reduce((s, n) => s + n.a, 0)).toBe(t.total);
  });

  it('⛔⛔ falls back to ONE TRUE NODE when the receipt lines do not tie', () => {
    const t = revenueTreeFor({ ...ADAMS_2012, leavesTie: false });
    expect(t.drillDown).toBe(false);
    expect(t.tree).toEqual([{ n: 'Total Revenue/Receipts', a: 14512124 }]);
  });

  it('⛔⛔ and when there are no receipt lines at all', () => {
    for (const leaves of [null, []]) {
      const t = revenueTreeFor({ ...ADAMS_2012, receiptLeaves: leaves });
      expect(t.drillDown).toBe(false);
      expect(t.total).toBe(14512124);
    }
  });

  it('⛔⛔⛔ a NEGATIVE other-financing component withholds the drill-down, not the total', () => {
    // Dundy's shape: money passed through to a component unit.
    const row = {
      ...ADAMS_2012,
      revenue: ADAMS_2012.receipts - 167140000,
      receiptLeaves: [{ label: 'Property Taxes', cents: ADAMS_2012.receipts }],
      leavesTie: true,
    };
    const t = revenueTreeFor(row);
    expect(t.drillDown).toBe(false);
    expect(t.tree).toHaveLength(1);
    // ⭐ The TOTAL still carries the negative other financing — only the slices go.
    expect(t.total).toBe((ADAMS_2012.receipts - 167140000) / 100);
  });

  it('⛔ a tree that does not reach the total is refused even when every part looks fine', () => {
    const row = {
      ...ADAMS_2012,
      // leaves claim to tie, but they sum to less than receipts
      receiptLeaves: [{ label: 'Property Taxes', cents: 100 }],
      leavesTie: true,
    };
    expect(revenueTreeFor(row).drillDown).toBe(false);
  });

  it('the operating tree is always one node — this source has no functional split', () => {
    const t = operatingTreeFor(ADAMS_2012);
    expect(t.drillDown).toBe(false);
    expect(t.tree).toEqual([{ n: 'Total Disbursements', a: 16673246 }]);
  });
});

describe('⚠⚠ only the document\'s own arithmetic lets a row out', () => {
  it('publishes OK', () => {
    expect(isPublishable(ADAMS_2012)).toBe(true);
  });

  it('⛔ withholds every other status', () => {
    for (const status of ['UNCORROBORATED', 'SCAN', 'NO_STATEMENT', 'NO_TOTALS',
      'GAAP_BASIS', 'IMPLAUSIBLE_TOTAL', 'AMBIGUOUS', 'NOT_FETCHED', 'UNREADABLE']) {
      expect(isPublishable({ ...ADAMS_2012, status })).toBe(false);
    }
  });

  it('⛔ withholds a row with no figure, whatever its status says', () => {
    expect(isPublishable({ ...ADAMS_2012, revenue: null })).toBe(false);
    expect(isPublishable({ ...ADAMS_2012, disbursements: null })).toBe(false);
  });

  it('⛔⛔ withholds a GAAP filing — a different measurement, not a better one', () => {
    expect(isPublishable({ ...ADAMS_2012, accountingBasis: 'gaap' })).toBe(false);
    expect(isPublishable({ ...ADAMS_2012, accountingBasis: 'unknown' })).toBe(false);
  });
});

describe('⚠⚠ THE MILLEDGEVILLE RULE — the caveat travels with the figure', () => {
  it('a scanned page is published WITH its note, never dropped', () => {
    const row = { ...ADAMS_2012, flags: ['READ_FROM_A_SCAN'] };
    expect(isPublishable(row)).toBe(true);
    const notes = flagNotesFor(row);
    expect(notes).toHaveLength(1);
    expect(notes[0].note).toMatch(/scanned image/);
  });

  it('⚠ the copy describes OUR reading, never the county\'s bookkeeping', () => {
    for (const note of Object.values(FLAG_NOTES)) {
      expect(note).not.toMatch(/\b(failed to|did not file|incomplete|error|wrong|poor)\b/i);
    }
  });

  it('a clean read carries no notes', () => {
    expect(flagNotesFor(ADAMS_2012)).toEqual([]);
  });

  it('an unrecognised flag code is dropped rather than printed raw at a reader', () => {
    expect(flagNotesFor({ flags: ['SOMETHING_NEW'] })).toEqual([]);
  });
});

describe('identity and period', () => {
  it('resolves on the APA\'s own triple, the same key the FY2001-11 route uses', () => {
    expect(sourceEntityKeyFor(ADAMS_2012)).toBe('NE-APA-Counties-Adams County-Adams County');
  });

  it('dates a row to the county\'s own year end, which is 30 June', () => {
    expect(sourceDateFor({ fy: 2012 }, 7)).toBe('2012-06-30');
    expect(sourceDateFor({ fy: 2025 }, 7)).toBe('2025-06-30');
  });
});

describe('⛔⛔ a flag the EXPORT does not know is a flag no reader ever sees', () => {
  it('⭐⭐ every series flag reaches a reader', () => {
    // ⛔⛔⛔ `flagNotesFor` DROPS any code it has no note for, and that is the
    // right behaviour — the test above proves an unknown code is never
    // printed raw at a reader. But it means a new flag is silent by default.
    //
    // ⚠⚠ THIS IS THE SAME FAILURE ONE LAYER DOWN. `seriesCoherence` was built,
    // correct, and never run; wiring it into the sweeps would have been just
    // as pointless if the codes it writes then vanished at the export. A flag
    // raised and not rendered is indistinguishable from one never raised.
    for (const code of Object.values(SERIES_FLAG)) {
      expect(FLAG_NOTES[code], code).toBeTruthy();
      expect(flagNotesFor({ flags: [code] }), code).toHaveLength(1);
    }
  });

  it('⚠ and the export copy says the same thing the witness does', () => {
    // ⭐ Two copies of a note drift apart. The export is the one readers see,
    // so it is the one that must exist — but it may not contradict the
    // module that raises the flag.
    for (const code of Object.values(SERIES_FLAG)) {
      expect(FLAG_NOTES[code], code).toBe(SERIES_NOTES[code]);
    }
  });
});

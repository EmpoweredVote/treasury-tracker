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
  classifyAxis, ACCOUNTING_BASIS, ACCOUNTING_BASIS_VALUES, BASIS, BASIS_VALUES,
  AUDIT_GRADE, AUDIT_GRADE_VALUES,
} from '../scripts/lib/budgetAxes.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';
import { missingAxes, ACTIVE_AXES } from '../scripts/lib/registeredFamilies.mjs';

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
    // ⚠ `gaap` USED TO BE ON THIS LIST and no longer is — see the GAAP block
    // below. It was refused while this route read only the cash statement; it
    // is published now because a second reader reads the GAAP one. The
    // refusal that remains is the one that always mattered: a basis NOBODY
    // READ must never pick a family by default.
    for (const basis of ['unknown', null, undefined, '']) {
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

describe('⭐⭐⭐ the THIRD branch — Omaha, Lincoln and Papillion file GAAP', () => {
  /**
   * ⛔⛔ THE CHOICE THIS IMPLEMENTS, AND IT WAS FORCED BY THE PUBLISHER.
   * Douglas, Lancaster and Sarpy are 56.8% of Nebraska's county population and
   * have had no county data since FY2011. Their FY2001-FY2011 figure is the
   * APA's GOVERNMENT-WIDE total; the other 90 counties' is governmental funds.
   * A FY2012+ series could continue THEIR OWN HISTORY or be comparable with
   * THE OTHER COUNTIES — not both. Comparability was chosen (Chris,
   * 2026-12-11), so the reader takes the GOVERNMENTAL FUNDS statement, the
   * same quantity the other 86 publish, and the difference is declared on
   * `accounting_basis` rather than hidden.
   *
   * ⚠⚠ THE SCOPE IS THE SAME AND THE BASIS IS NOT. That is the entire design:
   * one fund-scope entry covers all three branches because the column is the
   * same column, while the accounting basis forks because a GAAP statement
   * recognises revenue the cash one does not. Collapsing the second would
   * make a false claim; forking the first would be two places to revise.
   */
  const GAAP = `${DATA_SOURCE_BASE} (GAAP basis)`;
  const basisOf = (s) =>
    classifyAxis(s, ACCOUNTING_BASIS_REGISTRY, ACCOUNTING_BASIS_VALUES,
      ACCOUNTING_BASIS.UNKNOWN).value;

  it('is a family the loader can write', () => {
    expect(dataSourceFor({ ...ADAMS_2012, accountingBasis: 'gaap' })).toBe(GAAP);
    expect(DATA_SOURCE_NAMES).toContain(GAAP);
    expect(DATA_SOURCE_NAMES).toHaveLength(Object.keys(BASIS_BRANCHES).length);
  });

  it('⭐ and the registry stamps it back to GAAP, not to cash', () => {
    expect(basisOf(GAAP)).toBe(ACCOUNTING_BASIS.GAAP);
  });

  it('⛔⛔ no basis pattern may swallow another — three families, three answers', () => {
    const strings = [
      [`${DATA_SOURCE_BASE} (cash basis)`, ACCOUNTING_BASIS.CASH],
      [`${DATA_SOURCE_BASE} (modified cash basis)`, ACCOUNTING_BASIS.MODIFIED_CASH],
      [GAAP, ACCOUNTING_BASIS.GAAP],
    ];
    for (const [s, want] of strings) {
      const hits = ACCOUNTING_BASIS_REGISTRY.filter((e) => e.match?.test?.(s));
      expect(hits.map((h) => h.id), `${s} is claimed by ${hits.length} entries`).toHaveLength(1);
      expect(basisOf(s)).toBe(want);
    }
  });

  it('⛔⛔ is REGISTERED on every active axis, or the RPC refuses row 1', () => {
    // Measured 2026-12-09 on the municipal load: the registries were green and
    // the gate still refused row 1, because the MIRROR had not been synced.
    // This checks the registries; `syncRegisteredFamilies.mjs` is a separate
    // step and no test can stand in for it.
    expect(missingAxes(GAAP), `unregistered on: ${missingAxes(GAAP).join(', ')}`).toEqual([]);
    expect(ACTIVE_AXES).toEqual(['audit_grade', 'fund_scope', 'basis']);
  });

  it('⛔⛔ is graded AUDITED_GAAP — the OCBOA entry must NOT widen to swallow it', () => {
    // ⚠⚠ `audited_ocboa` means "audited on a basis OTHER THAN GAAP", in those
    // words. Letting the cash entry's pattern take this family would say of a
    // GAAP audit the one thing the value exists to deny. The assurance is the
    // same — the APA signs both — and the grade still differs, because the
    // grade carries the basis of the audited statements, not the strength of
    // the opinion.
    const gradeOf = (s) =>
      classifyAxis(s, AUDIT_GRADE_REGISTRY, AUDIT_GRADE_VALUES, AUDIT_GRADE.UNKNOWN);
    expect(gradeOf(GAAP).value).toBe(AUDIT_GRADE.AUDITED_GAAP);
    expect(gradeOf(`${DATA_SOURCE_BASE} (cash basis)`).value).toBe(AUDIT_GRADE.AUDITED_OCBOA);
    expect(gradeOf(GAAP).entryId).not.toBe(gradeOf(`${DATA_SOURCE_BASE} (cash basis)`).entryId);
  });

  it('⚠ but the DATASET basis is the same claim — a closed year is an actual either way', () => {
    const datasetBasisOf = (s) => classifyAxis(s, BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN);
    expect(datasetBasisOf(GAAP).value).toBe(BASIS.ACTUAL);
    expect(datasetBasisOf(GAAP).entryId)
      .toBe(datasetBasisOf(`${DATA_SOURCE_BASE} (cash basis)`).entryId);
  });

  it('⚠ carries the same fund scope as the cash branches — one column, one entry', () => {
    const hits = FUND_SCOPE_REGISTRY.filter((e) => e.match.test(GAAP));
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('ne-apa-county-audit-tg');
    expect(hits[0].scope).toBe(SCOPE.TOTAL_GOVERNMENTAL);
  });

  it('⚠⚠ and must NOT be claimed by the FY2001-FY2011 GAAP-filer entry, which is unknown', () => {
    // That family is the APA's own GOVERNMENT-WIDE figure for these same three
    // counties. Same counties, same publisher, different quantity — and the
    // only thing keeping them apart is that the strings do not collide.
    const old = 'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query '
      + '(county audit filing, GAAP filer)';
    expect(old).not.toBe(GAAP);
    const oldHits = FUND_SCOPE_REGISTRY.filter((e) => e.match.test(old));
    expect(oldHits).toHaveLength(1);
    expect(oldHits[0].scope).toBe(SCOPE.UNKNOWN);
    expect(FUND_SCOPE_REGISTRY.filter((e) => e.match.test(GAAP))[0].id)
      .not.toBe(oldHits[0].id);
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

  it('⛔⛔ a GAAP row FROM THE CASH SWEEP is still withheld — by its STATUS', () => {
    // ⚠⚠ THIS TEST CHANGED 2026-12-11 AND THE CHANGE IS THE POINT. It used to
    // assert that `accountingBasis: 'gaap'` alone withheld a row. That was the
    // second line of defence, and widening BASIS_BRANCHES removed it — so what
    // is checked now is the first line, which never moved: the CASH sweep
    // marks every GAAP filing `GAAP_BASIS` and no status but `OK` publishes.
    //
    // ⛔ A GAAP county-year is published from the OTHER readings file, read by
    // the other reader. The one thing that must never happen is a GAAP
    // document being published by the CASH reader, which would take the wrong
    // statement, and this is what stops it.
    expect(isPublishable({ ...ADAMS_2012, accountingBasis: 'gaap', status: 'GAAP_BASIS' }))
      .toBe(false);
    expect(isPublishable({ ...ADAMS_2012, accountingBasis: 'unknown' })).toBe(false);
  });
});

describe('⭐⭐ a figure read off OUR OWN text layer needs arithmetic beside it', () => {
  // ⛔⛔ OCR FAILS QUIETLY. Born-digital extraction mangles a line visibly;
  // OCR returns a plausible number. Phelps County FY2013 printed total
  // disbursements of 10,268,751 and OCR read 40,268,751 — one digit, and a
  // figure nothing downstream would blink at. The balance chain caught it,
  // but the chain needs a NEIGHBOURING YEAR, and a government's first or only
  // filing has none. So a figure WE manufactured the text for must also carry
  // arithmetic from its own page.
  //
  // ⚠ EITHER witness suffices, and that is deliberate. The two are
  // independent — one sums ACROSS the fund columns, the other DOWN the rows —
  // and a statement that prints its Total column FIRST cannot do the former
  // by construction, because its nonmajor funds sit inside the total with no
  // column of their own. Demanding the cross-foot alone would withhold four
  // county-years whose figures are provably correct.
  const OURS = { ...ADAMS_2012, flags: ['TEXT_LAYER_MADE_BY_US', 'READ_FROM_A_SCAN'] };

  it('publishes when the fund columns cross-foot', () => {
    expect(isPublishable({ ...OURS, flags: OURS.flags, leavesTie: false })).toBe(true);
  });

  it('publishes when the row leaves tie, though the columns could not be footed', () => {
    expect(isPublishable({
      ...OURS,
      flags: [...OURS.flags, 'COLUMNS_NOT_CROSS_FOOTED'],
      leavesTie: true,
    })).toBe(true);
  });

  it('⛔ withholds when NEITHER witness is available', () => {
    expect(isPublishable({
      ...OURS,
      flags: [...OURS.flags, 'COLUMNS_NOT_CROSS_FOOTED'],
      leavesTie: false,
    })).toBe(false);
    expect(isPublishable({
      ...OURS,
      flags: [...OURS.flags, 'COLUMNS_DID_NOT_CROSS_FOOT'],
      leavesTie: null,
    })).toBe(false);
  });

  it('⛔⛔ leaves a PUBLISHER-sourced row exactly as it was', () => {
    // ⚠⚠ THE GATE MUST NOT REACH THE REST OF THE CORPUS. Born-digital rows
    // were read under a different standard and are live today; applying this
    // to them would withhold published figures on a rule they never met.
    // 78 county rows carry COLUMNS_NOT_CROSS_FOOTED with no tying leaves.
    expect(isPublishable({
      ...ADAMS_2012,
      flags: ['COLUMNS_NOT_CROSS_FOOTED'],
      leavesTie: false,
    })).toBe(true);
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

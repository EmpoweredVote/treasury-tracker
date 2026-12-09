import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formNumber, figuresOn, totalFigureOn, findExhibitAPage, readFormPage,
  checkFormArithmetic, readWaiverForm, FORM_ROWS, PAGE_1A_RE,
  WAIVER_FORM_SCOPE, ALL_FUNDS_NOTE, waiverFormFlags, WAIVER_FLAG_NOTES,
  formDamagedFigureShare, waiverAccountingBasis, longestInvestmentTermDays,
  investmentsOnForm, cdTermInProse, investmentsHalfOf, CD_TERM_MAX_GAP, rowIsPrintedZero, scheduleInvestmentTotal,
} from '../scripts/lib/neWaiverForm.mjs';
import { damagedFigureShare, TRANSFERS_INSIDE_RECEIPTS_NOTE, declaredBasis }
  from '../scripts/lib/neAuditStatement.mjs';
import { ACCOUNTING_BASIS_VALUES } from '../scripts/lib/budgetAxes.mjs';
import { isComparableScope, NON_COMPARABLE_SCOPES, SCOPE_VALUES }
  from '../scripts/lib/fundScope.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) =>
  readFileSync(resolve(here, 'fixtures/ne/waiver-forms', `${name}.txt`), 'utf8');

describe('the APA waiver form — a form, not a statement', () => {
  it('⛔⛔ the county row anchors cannot see line 21, and that is the whole bug', () => {
    // 3,374 of the 7,393 municipal entity-years are waiver filings, and the
    // county reader produced a figure for ZERO of the 22 born-digital ones in
    // the sample. Every one read NO_TOTALS. This is why.
    const line = fixture('lewellen-fy2012-exhibit-a-fund-type-columns')
      .split(/\r?\n/).find((l) => /Total Receipts/.test(l));
    expect(line).toBeTruthy();
    const COUNTY_RECEIPTS = /^\s*TOTAL\s+(?:CASH\s+)?RECEIPTS\b|^\s*TOTAL\s+REVENUES(?:\s+RECEIVED)?\b/i;
    expect(COUNTY_RECEIPTS.test(line)).toBe(false);   // the line number comes first
    expect(FORM_ROWS.receipts.test(line)).toBe(true); // and this one sees it
  });

  it('reads the five figures off a clean form', () => {
    const r = readFormPage(fixture('lewellen-fy2012-exhibit-a-fund-type-columns'));
    expect(r.beginning.cents).toBe(10675218);
    expect(r.receipts.cents).toBe(25050793);
    expect(r.available.cents).toBe(35726011);
    expect(r.disbursements.cents).toBe(24538931);
    expect(r.ending.cents).toBe(11187080);
  });

  it('⭐ and the form prints the recipe for its own two checks', () => {
    const a = checkFormArithmetic(readFormPage(fixture('lewellen-fy2012-exhibit-a-fund-type-columns')));
    expect(a.resourcesTie).toBe(true);   // line 3 + line 21 = line 22
    expect(a.endingTie).toBe(true);      // line 22 - line 23 = line 24
    expect(a.ranCount).toBe(2);
    expect(a.anyFailed).toBe(false);
  });

  it('⚠⚠ a check that could not RUN is not a check that PASSED', () => {
    const a = checkFormArithmetic({ receipts: { cents: 1 }, disbursements: { cents: 2 } });
    expect(a.resourcesTie).toBe(null);
    expect(a.endingTie).toBe(null);
    expect(a.ranCount).toBe(0);
    expect(a.anyFailed).toBe(false);     // nothing failed because nothing ran
  });
});

describe('⛔⛔ a single space is a damaged comma; two is a column boundary', () => {
  it('Obert FY2013 really does print `28 730.17`, and it is 28,730.17', () => {
    // ⚠ REAL page. Retyping this fixture would repair the damage it exists to
    // pin. Read naively the figure is 730.17 and the page then misses its own
    // check by exactly 28,000 — on a filing that is perfectly sound.
    const page = fixture('obert-fy2013-space-instead-of-thousands-comma');
    expect(page).toMatch(/28 730\.17/);
    const r = readFormPage(page);
    expect(r.beginning.cents).toBe(2873017);
    const a = checkFormArithmetic(r);
    expect(a.resourcesTie).toBe(true);   // 28,730.17 + 26,465.47 = 55,195.64
    expect(a.endingTie).toBe(true);
  });

  it('⚠ but a COLUMN GAP must never be joined — it is two figures, not one', () => {
    // The discriminator is measured: every damaged separator is ONE space and
    // exactly three digits; every column gap in these forms is wider.
    expect(formNumber('28 730.17')).toBe(2873017);
    expect(figuresOn('x 1,000.00   2,000.00')).toEqual([100000, 200000]);
    expect(figuresOn('x 28 730.17   4.45')).toEqual([2873017, 445]);
  });

  it('⚠ and the LEADING LINE NUMBER is never a column', () => {
    // `21 Total Receipts (Lines 4 through 20) … 250,507.93` — the 21, the 4
    // and the 20 are all digits on the row and none of them is money.
    const line = fixture('lewellen-fy2012-exhibit-a-fund-type-columns')
      .split(/\r?\n/).find((l) => FORM_ROWS.receipts.test(l));
    const f = figuresOn(line);
    expect(f).not.toContain(21);
    expect(f[f.length - 1]).toBe(25050793);
    expect(totalFigureOn(line)).toBe(25050793);
  });
});

describe('⭐⭐ the line NUMBER is the anchor because the LABEL is OCR-damaged', () => {
  it('Naponee FY2013 prints `Total Recelpts` and `Avallabi`, and still reads', () => {
    const page = fixture('naponee-fy2013-ocr-damaged-row-labels');
    expect(page).toMatch(/Total Recelpts/);          // i -> l
    expect(page).toMatch(/AvallabiE/);               // likewise
    const r = readFormPage(page);
    expect(r.receipts.cents).toBe(9247613);
    expect(r.available.cents).toBe(15153406);
    expect(r.ending.cents).toBe(5571530);             // printed `55 715.30`
    const a = checkFormArithmetic(r);
    expect(a.resourcesTie).toBe(true);                // 59,057.93 + 92,476.13
    expect(a.endingTie).toBe(true);                   // 151,534.06 - 95,818.76
  });

  it('⚠ Obert prints `Une` for `Line` — a label test would have to survive that', () => {
    expect(fixture('obert-fy2013-space-instead-of-thousands-comma')).toMatch(/Une 1 \+ 2/);
  });
});

describe('⚠ page 1a — an overflow that is NOT a fragment', () => {
  it('Maskell FY2025 says its TOTAL already includes page 1a', () => {
    const page = fixture('maskell-fy2025-exhibit-a-named-funds-page-1a');
    expect(PAGE_1A_RE.test(page)).toBe(true);
    const r = readFormPage(page);
    expect(r.hasPage1a).toBe(true);
    // ⭐ and both identities still hold, which is what makes the total safe
    const a = checkFormArithmetic(r);
    expect(a.resourcesTie).toBe(true);
    expect(a.endingTie).toBe(true);
  });

  it('⭐ the form changed its columns in later years and the line numbers did not', () => {
    // FY2012 heads fixed fund TYPES (General / Special Revenue / Capital
    // Projects / Debt Service / Enterprise / Internal Service); FY2025 heads
    // the village's OWN funds (GENERAL / STREET / WATER / RESERVE / ARPA).
    // A reader keyed on column captions would have broken; one keyed on line
    // numbers did not.
    expect(fixture('lewellen-fy2012-exhibit-a-fund-type-columns')).toMatch(/Internal Service/);
    expect(fixture('maskell-fy2025-exhibit-a-named-funds-page-1a')).toMatch(/ARPA/);
    for (const n of ['lewellen-fy2012-exhibit-a-fund-type-columns',
      'maskell-fy2025-exhibit-a-named-funds-page-1a',
      'dalton-fy2021-exhibit-a-page-1a-overflow',
      'raymond-fy2017-exhibit-a-clean']) {
      const a = checkFormArithmetic(readFormPage(fixture(n)));
      expect(a.allRan, n).toBe(true);
      expect(a.anyFailed, n).toBe(false);
    }
  });
});

describe('⛔⛔ the scope is ALL FUNDS and the transfers are inside the headline', () => {
  it('⭐⭐ declares ALL FUNDS — the hold was lifted by measurement, not by argument', () => {
    // ⛔⛔ THIS WAS `unknown` UNTIL 2026-12-09, AND THE HOLD HAD AN EXACT PRICE:
    // `unknown` is in NON_COMPARABLE_SCOPES, so it stopped 271 villages across
    // 3,375 entity-years being compared WITH EACH OTHER — one publisher, one
    // pre-printed form, one set of line definitions.
    //
    // ⭐ The file named its own release condition: intersect the waiver filers
    // with the APA's 'Cities and Villages - Utilities' subtype, because the one
    // way the form's ALL FUNDS title could lie is a village whose filing
    // EXCLUDES a utility it reports separately (Hastings $30.2m against
    // Hastings Utilities $77.6m, found on the FY2001-11 route).
    //
    // MEASURED FY2012-FY2025: 11 distinct utility filers, and the intersection
    // with the 271 waiver filers is EMPTY. All 11 match an AUDIT filer — none
    // is left unaccounted for, which is what makes the empty intersection a
    // measurement rather than a naming miss.
    expect(WAIVER_FORM_SCOPE).toBe('all_funds');
    expect(ALL_FUNDS_NOTE).toMatch(/enterprise/i);
    expect(ALL_FUNDS_NOTE).toMatch(/transfers/i);
  });

  it('⚠ and ALL FUNDS is a COMPARABLE scope, which is the whole point of the change', () => {
    // A county figure is `total_governmental`; `areComparable` requires the
    // scopes to be EQUAL, so this still cannot be charted against one.
    expect(isComparableScope(WAIVER_FORM_SCOPE)).toBe(true);
    expect(NON_COMPARABLE_SCOPES).not.toContain(WAIVER_FORM_SCOPE);
    expect(SCOPE_VALUES).toContain(WAIVER_FORM_SCOPE);
  });

  it('⚠⚠ reports transfers rather than removing them — 41% of one headline', () => {
    // Maskell FY2025: 21,128.72 of 51,914.28 of `Total Receipts` is transfers
    // between the village's own funds. Netting it out would break the two
    // identities that corroborate the page, and would publish a different
    // quantity from the eleven years already live.
    const r = readFormPage(fixture('maskell-fy2025-exhibit-a-named-funds-page-1a'));
    expect(r.receipts.cents).toBe(5191428);
    expect(r.transfersIn).toBe(2112872);
    expect(r.transfersIn / r.receipts.cents).toBeGreaterThan(0.4);
    expect(checkFormArithmetic(r).anyFailed).toBe(false);
  });
});

describe('readWaiverForm — the whole document', () => {
  const doc = (name) => `cover\f${fixture(name)}\f`;

  it('returns a figure with both checks run, and the scope beside it', () => {
    const v = readWaiverForm(null, { text: doc('lewellen-fy2012-exhibit-a-fund-type-columns') });
    expect(v.status).toBe('OK');
    expect(v.receipts).toBe(25050793);
    expect(v.disbursements).toBe(24538931);
    // ⭐ Travels with the reading, so a loader gets the evidenced scope and
    // the sentence that qualifies it together. `unknown` until 2026-12-09.
    expect(v.fundScope).toBe('all_funds');
    expect(v.scopeNote).toMatch(/enterprise/i);
    expect(v.arithmetic.ranCount).toBe(2);
    expect(v.formPage).toBe(2);
  });

  it('⚠ page 2 repeats the title, so the title alone must not choose the page', () => {
    // Lewellen FY2012 page 2 carries the same heading and 1,400 characters
    // with every row label missing. Choosing it would yield nothing.
    const p2 = fixture('lewellen-fy2012-exhibit-a-page-2-damaged');
    expect(p2).toMatch(/STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS/i);
    expect(findExhibitAPage([p2])).toBe(null);
    // and with both pages present, page 1 is the one chosen
    const both = findExhibitAPage([p2, fixture('lewellen-fy2012-exhibit-a-fund-type-columns')]);
    expect(both.index).toBe(1);
  });

  it('refuses a document with no form rather than guessing', () => {
    const v = readWaiverForm(null, { text: 'a village report with no exhibit A\f' });
    expect(v.status).toBe('NO_FORM');
    expect(v.receipts).toBeUndefined();
  });

  it('⚠ the scan gate still applies, and supplied text still skips it', () => {
    const v = readWaiverForm('x.pdf', { text: 'tiny\f' });
    expect(v.status).toBe('NO_FORM');            // supplied — allowed through
  });
});

describe('⭐⭐ villages publish ALONGSIDE counties, so the caveats must match', () => {
  const read = (name) => {
    const page = fixture(name);
    const reading = readFormPage(page);
    return { page, reading, flags: waiverFormFlags(reading, checkFormArithmetic(reading), { formPage: 3 }) };
  };
  const codes = (name) => read(name).flags.map((f) => f.code);

  it('every figure carries the ALL FUNDS caveat — it is a family property', () => {
    // Not an anomaly within villages: EVERY one of these forms totals the
    // village's own funds including enterprise. 16 of 16 in the sample.
    for (const n of ['lewellen-fy2012-exhibit-a-fund-type-columns',
      'raymond-fy2017-exhibit-a-clean',
      'maskell-fy2025-exhibit-a-named-funds-page-1a']) {
      expect(codes(n), n).toContain('ALL_FUNDS_INCLUDING_ENTERPRISE');
    }
  });

  it('⚠⚠ the transfers flag carries the AMOUNT, because 41% is not 4%', () => {
    const f = read('maskell-fy2025-exhibit-a-named-funds-page-1a')
      .flags.find((x) => x.code === 'TRANSFERS_INSIDE_RECEIPTS');
    expect(f.transfersIn).toBe(2112872);
    expect(f.share).toBeGreaterThan(0.4);
    expect(f.note).toMatch(/moved between its own accounts/);
  });

  it('⚠ and it does NOT reuse the county transfers copy, which would be false', () => {
    // The county note says most counties report transfers separately, so the
    // flagged one "is not measuring quite the same thing as the others".
    // Among villages that framing is backwards: every village form works this
    // way. The difference is with the counties, not among villages.
    const f = read('maskell-fy2025-exhibit-a-named-funds-page-1a')
      .flags.find((x) => x.code === 'TRANSFERS_INSIDE_RECEIPTS');
    expect(f.note).not.toBe(TRANSFERS_INSIDE_RECEIPTS_NOTE);
    expect(f.note).toMatch(/Every village filing this form reports it the same way/);
  });

  it('⭐ the scan and damaged-text copy IS shared with the counties, verbatim', () => {
    // A village figure sitting beside a county figure must not describe the
    // same condition in different words.
    expect(WAIVER_FLAG_NOTES['all-funds-including-enterprise']).toBe(ALL_FUNDS_NOTE);
    const v = readWaiverForm(null, { text: `c\f${fixture('obert-fy2013-space-instead-of-thousands-comma')}\f` });
    expect(v.flags.some((f) => f.code === 'THOUSANDS_SEPARATOR_REPAIRED')).toBe(true);
  });

  it('⛔⛔ the county damage score fires on 16 of 16 form rows, and it is an ARTEFACT', () => {
    // It splits on whitespace runs and calls any digit-bearing cell with a
    // letter damaged — which on this form is THE LABEL, `21 Total Receipts
    // (Lines 4 through 20)`. Every clean row scored exactly 1/5 = 0.200.
    const line = fixture('lewellen-fy2012-exhibit-a-fund-type-columns')
      .split(/\r?\n/).find((l) => FORM_ROWS.receipts.test(l));
    expect(damagedFigureShare(line)).toBeCloseTo(0.2, 5);   // the artefact
    expect(formDamagedFigureShare(line)).toBe(0);           // the fix
    // and so no clean form carries a damaged-text caveat it did not earn
    for (const n of ['lewellen-fy2012-exhibit-a-fund-type-columns',
      'raymond-fy2017-exhibit-a-clean',
      'dalton-fy2021-exhibit-a-page-1a-overflow']) {
      expect(codes(n), n).not.toContain('FIGURES_READ_FROM_DAMAGED_TEXT');
    }
  });

  it('⚠ the page-1a overflow is flagged, not treated as a fragment', () => {
    expect(codes('maskell-fy2025-exhibit-a-named-funds-page-1a')).toContain('FORM_CONTINUES_ON_PAGE_1A');
    expect(codes('lewellen-fy2012-exhibit-a-fund-type-columns')).not.toContain('FORM_CONTINUES_ON_PAGE_1A');
  });

  it('every flag carries reader-facing copy — none may travel bare', () => {
    for (const n of ['lewellen-fy2012-exhibit-a-fund-type-columns',
      'obert-fy2013-space-instead-of-thousands-comma',
      'naponee-fy2013-ocr-damaged-row-labels',
      'maskell-fy2025-exhibit-a-named-funds-page-1a']) {
      for (const f of read(n).flags) {
        expect(f.note, `${n} ${f.code}`).toBeTruthy();
        expect(typeof f.note, `${n} ${f.code}`).toBe('string');
      }
    }
  });
});

describe('⭐⭐⭐ the basis of accounting, which a village figure must answer too', () => {
  const pagesOf = (...names) => names.map(fixture);

  it('⛔⛔ the COUNTY declaration reader is BLIND here — that is not silence', () => {
    // It returns NOT STATED on all 16 readable sampled waivers, including the
    // three that say outright they were prepared on the cash basis. Its
    // phrases were measured against audit OPINIONS; this is a compilation
    // letter. A reader that cannot see a declaration has not found its absence.
    const letter = fixture('danbury-fy2013-compilation-letter-cash-basis');
    expect(/have been prepared on the cash/i.test(letter.replace(/\s+/g, ' '))).toBe(true);
    expect(declaredBasis(letter).basis).toBe('NOT STATED');
    // and the waiver route reads it correctly
    expect(waiverAccountingBasis([letter], '').declaredBasis).toBe('CASH');
  });

  it('⛔⛔⛔ the SAME PAGE says "prepared on the cash basis" AND "differ from the cash basis"', () => {
    // Only the first is the measurement basis. The second is about the
    // prescribed form's layout. A keyword search finds both and cannot choose.
    const letter = fixture('danbury-fy2013-compilation-letter-cash-basis');
    const flat = letter.replace(/\s+/g, ' ');
    expect(/which differ from the cash basis of accounting/i.test(flat)).toBe(true);
    const got = waiverAccountingBasis([letter], '');
    expect(got.accountingBasis).toBe('cash');
    expect(got.basisDeclaredBy).toMatch(/compilation letter/);
  });

  it('⚠ a NEGATED sentence alone must never declare a basis', () => {
    const negated = 'The financial statements included in the accompanying prescribed form '
      + 'are presented in accordance with the requirements of the State of Nebraska '
      + 'Auditor of Public Accounts, and are not intended to be a presentation in '
      + 'accordance with accounting principles generally accepted in the United States '
      + 'or the cash basis of accounting.';
    expect(waiverAccountingBasis([negated], '').declaredBasis).toBe('NOT STATED');
  });

  it('⭐ a schedule printing 6-, 12- and 18-month CDs is MODIFIED CASH', () => {
    // Nebraska's own line, quoted by every modified-cash county filing: a cash
    // equivalent matures within 90 days; recording longer CDs at cost IS the
    // acceptable modification.
    const sched = fixture('dalton-fy2023-schedule-of-investments-terms-printed');
    expect(longestInvestmentTermDays(sched)).toBe(540);          // the 18-month CD
    const form = fixture('dalton-fy2021-exhibit-a-page-1a-overflow');
    expect(waiverAccountingBasis([form, sched], form).accountingBasis).toBe('modified_cash');
  });

  it('⛔⛔ a CD with NO printed term is UNKNOWN, never cash', () => {
    // Ulysses prints `CD 9930979644`, Garland `Cattle Bank CD 7861`, Raymond
    // `General Fund Certificate of Deposit`. Null is not zero: a reader that
    // cannot see the term has not found a 90-day one.
    const sched = fixture('ulysses-fy2024-schedule-of-investments-no-term');
    expect(/\bCD\b/.test(sched)).toBe(true);
    expect(longestInvestmentTermDays(sched)).toBeNull();
    const form = fixture('dalton-fy2021-exhibit-a-page-1a-overflow');
    const got = waiverAccountingBasis([form, sched], form);
    expect(got.accountingBasis).toBe('unknown');
    expect(got.declaredBasis).toBe('NOT STATED');
  });

  it('⭐ a form holding NO investments is cash — the modification cannot exist', () => {
    const form = fixture('maskell-fy2025-exhibit-a-named-funds-page-1a');
    const inv = investmentsOnForm(form);
    expect(inv.beginning.found).toBe(true);
    expect(inv.beginning.cents).toBeNull();      // the form prints `-`
    expect(inv.ending.cents).toBe(9795126);      // 97,951.26 moved into a CD
    expect(inv.held).toBe(true);
  });

  it('⛔ "the form carries investments" is NOT the test — 202 CASH counties do too', () => {
    // The structural tell does not discriminate: of 220 county filings
    // scanned, 202 declare a plain cash basis and carry investments in the
    // balance (Adams FY2023, `Investments 3,406,892`). Only the TERM does.
    const sched = fixture('ulysses-fy2024-schedule-of-investments-no-term');
    const form = fixture('dalton-fy2021-exhibit-a-page-1a-overflow');
    expect(investmentsOnForm(form).held).toBe(true);
    // investments held, yet NOT enough to call it modified
    expect(waiverAccountingBasis([form, sched], form).accountingBasis).not.toBe('modified_cash');
  });

  it('the basis caveats carry reader-facing copy, and neither blames the village', () => {
    for (const key of ['investments-carried-at-cost', 'basis-not-determinable']) {
      const note = WAIVER_FLAG_NOTES[key];
      expect(typeof note).toBe('string');
      expect(note.length).toBeGreaterThan(80);
      expect(note).not.toMatch(/fail|error|incorrect|wrong|irregular|careless/i);
    }
    // ⚠ Maskell FY2025 DOES carry a schedule — on one of its 13 unreadable
    // pages. The copy must not say the filing omits one.
    expect(WAIVER_FLAG_NOTES['basis-not-determinable']).not.toMatch(/does not print|omits|missing/i);
  });

  it('⭐⭐ the verdict carries the county reader’s THREE field names, unchanged', () => {
    // A loader handling both families must never have to ask which it holds.
    const form = fixture('maskell-fy2025-exhibit-a-named-funds-page-1a');
    const v = readWaiverForm(null, { text: form, scanProbe: false });
    expect(v.status).toMatch(/OK|UNCORROBORATED/);
    for (const k of ['accountingBasis', 'declaredBasis', 'basisDeclaredBy']) {
      expect(Object.prototype.hasOwnProperty.call(v, k), k).toBe(true);
    }
    expect(ACCOUNTING_BASIS_VALUES).toContain(v.accountingBasis);
    // and the derivation is auditable, because it is often derived
    expect(v.basisEvidence).toBeTruthy();
    expect(v.basisEvidence.endingInvestments).toBe(9795126);
  });
});

describe('⭐⭐ the board minutes bound into the same PDF', () => {
  const minutes = (n) => fixture(n);

  it('⭐ reads the term out of a motion: "CD#2320 to renew for 12 months"', () => {
    const got = cdTermInProse([minutes('ashton-fy2012-minutes-cd-renewed-for-12-months')]);
    expect(got).toBeTruthy();
    expect(got.days).toBe(360);
    expect(got.sentence).toMatch(/CD#2320 to renew for 12 months/);
  });

  it('⛔⛔⛔ a DOCUMENT-WIDE maximum returns 2,190 days — from a STREET PLAN', () => {
    // Ashton FY2012 carries the real CD and both decoys. Page 9 alone prints
    // "appointments for 2 years" (730) and "1&6 year street improvement
    // hearing" (2,190); page 8 prints the one real certificate (360).
    const decoys = minutes('ashton-fy2012-minutes-board-terms-and-1-and-6-year-plan');
    expect(decoys).toMatch(/appointments for 2 years/);
    expect(decoys).toMatch(/1&6 year street improvement/);

    // The naive reading, which this rule exists to refuse:
    expect(longestInvestmentTermDays(decoys)).toBe(2190);

    // ⭐ and the rule's reading: page 9 holds no certificate at all, so nothing.
    expect(cdTermInProse([decoys])).toBeNull();

    // Over BOTH pages together, the answer is the certificate's, not the plan's.
    const both = cdTermInProse([
      minutes('ashton-fy2012-minutes-cd-renewed-for-12-months'), decoys,
    ]);
    expect(both.days).toBe(360);
  });

  it('⭐ takes the LONGEST certificate when one motion renews two', () => {
    // "...a Cemetery Certificate of Deposit into a 30 month special rate and a
    //  Water Certificate of Deposit into a 15 month special rate."
    const got = cdTermInProse([minutes('pleasanton-fy2012-minutes-30-and-15-month-cds')]);
    expect(got.days).toBe(900);               // the 30-month one, not the 15
  });

  it('reads a term printed BEFORE the certificate it describes', () => {
    // "...invest it in a 17 month CD at Farmers & Merchants Bank..."
    const got = cdTermInProse([minutes('manley-fy2019-minutes-17-month-cd')]);
    expect(got.days).toBe(510);
  });

  it('⚠ the term must sit BESIDE a certificate, not merely in the same sentence', () => {
    const far = `The board approved the 1 and 6 year street plan, ${'x '.repeat(CD_TERM_MAX_GAP)}and reviewed the CD.`;
    expect(cdTermInProse([far])).toBeNull();
    const near = 'The board renewed the CD for 6 years.';
    expect(cdTermInProse([near]).days).toBe(2190);
  });

  it('⛔⛔ a minuted SHORT certificate must NOT yield cash — minutes are not exhaustive', () => {
    // The schedule lists every investment line 27 totals, so its longest term
    // speaks for all of them. A motion speaks for ONE certificate; Lewellen
    // FY2012 holds six. So this branch may only ever reach MODIFIED CASH.
    const form = fixture('raymond-fy2017-exhibit-a-clean');
    const short = 'Motion by Smith to renew the CD for 2 months, seconded by Jones.';
    expect(cdTermInProse([short]).days).toBe(60);          // it IS read
    const v = waiverAccountingBasis([form, short], form);
    expect(v.accountingBasis).toBe('unknown');             // and it decides nothing
    expect(v.declaredBasis).toBe('NOT STATED');
  });

  it('⛔ never reads the SCHEDULE OF OUTSTANDING DEBT — those maturities are owed', () => {
    // The form prints both schedules on one sheet. Ulysses' 12/12/2054 is a
    // water/sewer loan; a "20 Year Bond" in that table is not an investment.
    const page = 'SCHEDULE OF INVESTMENTS\nCD 9930979644   4,305.62\n'
      + 'SCHEDULE OF OUTSTANDING DEBT\nType of Debt  20 Year Bond  2.75%\n';
    expect(investmentsHalfOf(page)).not.toMatch(/20 Year Bond/);
    expect(longestInvestmentTermDays(page)).toBeNull();
    expect(cdTermInProse([page])).toBeNull();
  });

  it('⛔ never mines the APA’s own form pages, only the village’s prose', () => {
    const form = fixture('dalton-fy2023-schedule-of-investments-terms-printed');
    expect(form).toMatch(/18 Month CD/);                   // the text is there
    expect(cdTermInProse([form])).toBeNull();              // and this is not its reader
  });

  it('⭐⭐ the deciding sentence travels on the verdict, verbatim', () => {
    const v = waiverAccountingBasis(
      [fixture('raymond-fy2017-exhibit-a-clean'),
        minutes('ashton-fy2012-minutes-cd-renewed-for-12-months')],
      fixture('raymond-fy2017-exhibit-a-clean'),
    );
    expect(v.accountingBasis).toBe('modified_cash');
    expect(v.prose.sentence).toMatch(/CD#2320 to renew for 12 months/);
    expect(v.basisDeclaredBy).toMatch(/board minutes on page 2/);
  });

  it('⚠ zero-width characters must not hide a term (Garland prints 362 of them)', () => {
    const zw = 'The​ board​ renewed​ the​ CD​ for​ 12​ months.';
    expect(cdTermInProse([zw]).days).toBe(360);
  });
});

describe('⛔⛔ a row we could not READ is not a village that holds NOTHING', () => {
  it('⛔ a found row with an unreadable figure is null, never false', () => {
    // Lindsay FY2012's line 2 is printed over a scanner artefact and its line
    // 27 is missing, so no figure parses at all. This returned `held: false`
    // and published "the form carries no investments" over a SCHEDULE OF
    // INVESTMENTS totalling $642,834.70.
    const damaged = '     1 Net Cash Balance            19,793.86\n'
      + '     2 Investments                  \\\n'
      + '     3 Subtotal of Beginning Balance (Line 1 + 2)\n';
    const inv = investmentsOnForm(damaged);
    expect(inv.beginning.found).toBe(true);     // the row IS there
    expect(inv.beginning.cents).toBeNull();     // and its figure is NOT readable
    expect(inv.ending.found).toBe(false);
    expect(inv.held).toBeNull();                // ⭐ not false
  });

  it('⭐ the form writes zero as a DASH, and a dash IS a reading', () => {
    // ⚠ The repair must not overshoot: Maskell FY2025 prints
    // `2 Investments  -  -  -  -`, which plainly reports none. Turning that
    // into "undetermined" would be the same error pointed the other way.
    const zero = '     2 Investments        -\n'
      + '    27 Investments (Should agree to Schedule 1)      -       -       -\n';
    const inv = investmentsOnForm(zero);
    expect(inv.beginning.cents).toBeNull();     // a dash parses to no figure
    expect(inv.beginning.printedZero).toBe(true);
    expect(inv.held).toBe(false);               // read, and genuinely nothing
  });

  it('⚠ the row LABEL must not answer the question about itself', () => {
    // `27 Investments (Should agree to Schedule 1)` carries a digit inside its
    // own label. Stripping the parenthetical is what makes row 27 readable.
    expect(rowIsPrintedZero('27 Investments (Should agree to Schedule 1)   -   -')).toBe(true);
    // ...but a negative figure is in parentheses too, and must survive
    expect(rowIsPrintedZero('2 Investments       (1,234.56)')).toBe(false);
    expect(rowIsPrintedZero('2 Investments                  \\')).toBe(false);
  });

  it('⛔ an unreadable row must not be published as a cash basis', () => {
    const damaged = '     2 Investments                  \\\n';
    const v = waiverAccountingBasis([damaged], damaged);
    expect(v.accountingBasis).toBe('unknown');
    expect(v.basisDeclaredBy).toBeNull();
    // ⛔ and specifically NOT the old sentence
    expect(String(v.basisDeclaredBy)).not.toMatch(/carries no investments/);
  });

  it('⭐ the two undetermined cases carry DIFFERENT copy', () => {
    const unreadable = waiverFormFlags({}, {}, {
      basis: { accountingBasis: 'unknown', investments: { held: null } },
    });
    const unstated = waiverFormFlags({}, {}, {
      basis: { accountingBasis: 'unknown', investments: { held: true } },
    });
    const code = (fs) => fs.map((f) => f.code);
    expect(code(unreadable)).toContain('INVESTMENT_ROWS_NOT_READABLE');
    expect(code(unreadable)).not.toContain('BASIS_NOT_DETERMINABLE');
    expect(code(unstated)).toContain('BASIS_NOT_DETERMINABLE');
    for (const f of [...unreadable, ...unstated]) expect(f.note, f.code).toBeTruthy();
  });

  it('⛔⛔ BOTH rows, not either — line 2 opens the year and line 27 closes it', () => {
    // Talmage FY2012: line 2 prints `-`, line 27 is not on the page at all,
    // and the SCHEDULE — dated September 30, so the ENDING balance — lists
    // four CDs totalling $137,524.95. The village began with nothing and
    // finished holding certificates. Reading the opening row alone published
    // it as plain cash off a figure that was never read.
    const openingOnly = ' 1 Net Cash Balance        49,983.61\n'
      + '2 Investments                       -\n';
    const inv = investmentsOnForm(openingOnly);
    expect(inv.beginning.printedZero).toBe(true);   // the opening IS read
    expect(inv.ending.found).toBe(false);           // the closing is NOT
    expect(inv.held).toBeNull();                    // ⭐ so we do not know
  });

  it('⛔ the form disagreeing with its OWN schedule decides nothing', () => {
    // Boelus FY2020: lines 2 and 27 both print `-`, line 28 corroborates them
    // exactly, and its Schedule of Investments lists $6,661.87 anyway.
    const form = '2 Investments        -\n'
      + '27    Investments (Should agree to Schedule 1)      -\n';
    const sched = 'SCHEDULE OF INVESTMENTS\nCD 1234   6,661.87\n'
      + 'TOTAL (Should agree to Exh A Page 1, Line 27)    6,661.87\n';
    expect(scheduleInvestmentTotal(sched)).toBe(666187);

    expect(waiverAccountingBasis([form], form).accountingBasis).toBe('cash');  // alone
    const v = waiverAccountingBasis([form, sched], form);                      // together
    expect(v.accountingBasis).toBe('unknown');
    expect(v.contradictsSchedule).toBe(true);
    expect(v.basisDeclaredBy).toBeNull();
  });

  it('⚠ the disagreement copy blames the DOCUMENT, never the village', () => {
    const note = WAIVER_FLAG_NOTES['form-and-schedule-disagree'];
    expect(note).toMatch(/do not agree/i);
    // ⛔ THE MILLEDGEVILLE RULE: no wrongdoing, no error attributed, no side taken
    expect(note).not.toMatch(/error|incorrect|wrong|failed|mistake|misreport|should have/i);
  });

  it('⚠ neither note may name an instrument the village might not hold', () => {
    // The form row is headed `Investments`. Danbury FY2012 lists a money
    // market account beside its CDs; Lindsay FY2012 holds no certificate at
    // all. Saying "certificates of deposit" would be a false statement.
    expect(WAIVER_FLAG_NOTES['basis-not-determinable'])
      .not.toMatch(/certificates? of deposit/i);
    expect(WAIVER_FLAG_NOTES['investment-rows-not-readable'])
      .not.toMatch(/certificates? of deposit/i);
    // and the unreadable one must not claim the village holds nothing
    expect(WAIVER_FLAG_NOTES['investment-rows-not-readable'])
      .not.toMatch(/holds no|no investments|without investments/i);
  });
});

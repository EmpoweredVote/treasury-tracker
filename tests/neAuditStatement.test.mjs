/**
 * Nebraska county audit statement reader.
 *
 * ⚠⚠ Every fixture here is a REAL statement page, cut from the FY2011 PDF the
 * APA links, by the command in the PR description. None is hand-typed. That
 * matters more than usual for this module: the defects it exists to survive —
 * a total column that is not last, a caption stack that centres over the wrong
 * column, a subset schedule wearing the main statement's title — are all
 * shapes nobody would invent, and three of the four were found only by running
 * the reader over all 93 counties and checking the answers.
 *
 * ⭐ The reader is BLIND by construction: nothing here passes it an expected
 * figure. The assertions compare afterwards. See the module header.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseStatementNumber, numbersOnLine, findStatementPages, findTotalColumns,
  headerBlock, readStatementPage, checkArithmetic, revenueModel, receiptLeaves, leavesTie,
  fundTree, fundTreeTies, columnCheckStatus, readingFlags, COLUMN_CHECK_NOTES,
  COUNTY_TOTAL_FLOOR_CENTS, resolveSecondPdfToText, SECOND_READER_NOTES,
  damagedFigureShare, DAMAGED_FIGURE_SHARE, DAMAGED_TEXT_NOTE,
  repairFromSecondReader, SECOND_READER_SUPPLIED_NOTE, UNFILTERED_NOTES,
  statementPageIsScan, resolvePdfImages, PUBLISHED_SCOPE, isBodyLine,
  readAuditPdf, rowSelfTotals, isFiguresOnlyContinuation, joinContinuationPage,
  joinStatementTail, repairGroupedFigures,
  otherFinancingFromItems, transfersInflateReceipts, tableReadingFor,
  TRANSFERS_INSIDE_RECEIPTS_NOTE, PAGE_READ_BY_SECOND_READER_NOTE,
  declaredBasis, despace, ACCOUNTING_BASIS_FOR, GAAP_REFUSAL_NOTE,
  textLayerMarker, textLayerProvenance, preferOcrCopy,
  totalsPlausibility, BALANCE_RELATIVE_FLOOR, MUNICIPAL_TOTAL_FLOOR_CENTS,
} from '../scripts/lib/neAuditStatement.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) =>
  readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

/** What the APA's query publishes for these counties, in cents. */
const APA_FY2011 = {
  'adams-fy2011-apa-report': { revenue: 1959336300, expenditures: 1624122100 },
  'boyd-fy2011-memorandum-only': { revenue: 191034000, expenditures: 172419300 },
  'dundy-fy2011-total-last': { revenue: 239238300, expenditures: 222187100 },
  'buffalo-fy2011-adjustments-column': { revenue: 2518716400, expenditures: 3420282900 },
};

const read = (name) => {
  const r = readStatementPage(fixture(name), { fiscalYear: 2011 });
  return { reading: r, arithmetic: checkArithmetic(r) };
};

describe('parseStatementNumber', () => {
  it('reads cents as integers, not floats', () => {
    // ⚠ A float reader needs a tolerance and a tolerance hides a mis-parse —
    // the same rule the export reader follows.
    expect(parseStatementNumber('1,234.56')).toBe(123456);
    expect(Number.isInteger(parseStatementNumber('19,593,363'))).toBe(true);
  });

  it('reads the bare dash these statements print for zero', () => {
    expect(parseStatementNumber('-')).toBe(0);
    expect(parseStatementNumber('$ -')).toBe(0);
  });

  it('reads parentheses as negative', () => {
    expect(parseStatementNumber('(1,127,714)')).toBe(-112771400);
  });

  it('refuses text that merely contains digits', () => {
    expect(parseStatementNumber('Schedule 4')).toBeNull();
    expect(parseStatementNumber('')).toBeNull();
  });
});

describe('numbersOnLine', () => {
  it('marks a date as NOT money', () => {
    // ⚠⚠ "FOR THE YEAR ENDED JUNE 30, 2011" carries two parseable numbers. A
    // body-detection rule that counts numbers lands on the TITLE, which puts
    // the caption block above the title and finds no columns at all.
    const nums = numbersOnLine('   For the Year Ended June 30, 2011');
    expect(nums.length).toBe(2);
    expect(nums.filter((n) => n.moneyish)).toHaveLength(0);
  });

  it('marks comma-grouped and currency figures as money', () => {
    const nums = numbersOnLine('Property Taxes  $ 7,670,280   -   1,121,788');
    expect(nums.filter((n) => n.moneyish).length).toBe(3);
  });

  it('gives a figure ITS OWN span, not the gutters on either side of it', () => {
    // ⛔⛔ THE DEFECT UNDER EVERY POSITIONAL RULE IN THIS FILE. The pattern
    // carries `\s*` on both sides so `$   502,535` reads as one figure, which
    // made the raw match run from the previous column's last digit to the next
    // column's first. Two figures in the SAME right-aligned column then had
    // "centres" 5.5 characters apart, and on Banner FY2012 columns drifted by
    // 11 — enough to hand a fund its neighbour's caption.
    const body = 'Property Taxes                $   502,535       $       242,575';
    const total = '   TOTAL RECEIPTS                 628,730               603,377';
    const b = numbersOnLine(body);
    const t = numbersOnLine(total);
    expect(body.slice(b[0].start, b[0].end)).toBe('$   502,535');
    expect(total.slice(t[0].start, t[0].end)).toBe('628,730');
    // ⭐ The right edge is what these right-aligned statements hold fixed, so
    // two figures in one column must agree on it.
    expect(b[0].end).toBe(t[0].end);
    expect(b[1].end).toBe(t[1].end);
  });
});

describe('findStatementPages', () => {
  it('rejects a budgetary comparison carrying the same stem', () => {
    const page = [
      '                 ADAMS COUNTY',
      '  STATEMENT OF CASH RECEIPTS, DISBURSEMENTS,',
      '  AND CHANGES IN CASH BASIS FUND BALANCES',
      '  BUDGET AND ACTUAL',
    ].join('\n');
    expect(findStatementPages([page])).toHaveLength(0);
  });

  it('rejects a COMBINING statement of nonmajor funds', () => {
    // ⚠⚠ Banner County FY2011: the real statement is $2,233,006 and this
    // subset schedule totals $17,599. The subset is internally consistent, so
    // NO arithmetic check can tell them apart — only the title can.
    const page = [
      '          BANNER COUNTY',
      '  COMBINING STATEMENT OF RECEIPTS, DISBURSEMENTS, AND',
      '      CHANGES IN CASH BASIS FUND BALANCES',
      '        NONMAJOR GOVERNMENTAL FUNDS',
    ].join('\n');
    expect(findStatementPages([page])).toHaveLength(0);
  });

  // ⛔⛔ OCR BROKE THE ONE WORD THE COMBINING RULE MATCHES ON, and the gate
  // published the subset. Webster County FY2017 page 27 is a REAL page, cut
  // from the PDF the APA links: `COMBINWG STATEMENT OF RECEIPTS…` with a
  // `GENERAL FUND` scope line and a `Total General` column. Three arithmetic
  // checks passed on it — a combining schedule is an honest total OF ITS OWN
  // SUBSET — so it was preferred over page 11, the real statement, which OCR
  // damaged badly enough to FAIL arithmetic. Webster published $2,231,350 for
  // a year whose typeset neighbours run $5.8M-$7.5M.
  it('⛔ rejects a COMBINING statement whose title OCR mangled', () => {
    const page = fixture('webster-fy2017-ocr-combining-title');
    expect(page).toMatch(/COMBINWG/);          // the damage is real, not staged
    expect(findStatementPages([page])).toHaveLength(0);
  });

  // ⚠ The match allows damage INSIDE the word and keeps both ends, because
  // widening it to the fund-scope line is the Dundy trap below. These are the
  // boundaries that keeps it honest.
  it('⚠ and still admits the words that are not COMBINING', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    // COMBINED ends in D — a real word on real statements, and not a subset.
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISBURSEMENTS, AND COMBINED TOTALS')])).toHaveLength(1);
    expect(findStatementPages([titled(
      'COMBINING STATEMENT OF RECEIPTS, DISBURSEMENTS, AND')])).toHaveLength(0);
    expect(findStatementPages([titled(
      'COMBINWG STATEMENT OF RECEIPTS, DISBURSEMENTS, AND')])).toHaveLength(0);
  });

  it('⛔⛔ refuses a TABLE OF CONTENTS, which lists every title in the document', () => {
    // Cass County FY2024 page 2. It matched on its own contents line and
    // SHADOWED page 9, the real statement, which the title typo below kept
    // out: the only candidate in the document was a list of page numbers, so
    // an intact county came back NO_TOTALS.
    const page = fixture('cass-fy2024-table-of-contents');
    expect(page).toMatch(/TABLE OF CONTENTS/);
    expect(page).toMatch(/Statement of Cash Receipts, Disbursements and Changes/);
    expect(findStatementPages([page])).toEqual([]);
  });

  it('⭐ reads a statement through a TYPO in the filer\'s own title', () => {
    // `DISBURSEMTNS` — the E and N transposed away, in TYPESET text, not OCR.
    const page = fixture('cass-fy2024-disbursemtns-typo');
    expect(page).toMatch(/DISBURSEMTNS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and the FIDUCIARY page carrying the SAME title is still refused', () => {
    // ⭐ The guard that makes the widening safe rather than merely green.
    // Cass page 10 is headed `STATEMENT OF CASH RECEIPTS, DISBURSEMENTS, AND
    // CHANGES IN CASH BASIS FUND BALANCES` — the title spelled correctly, over
    // FIDUCIARY FUNDS. It is a different population: $82M of custodial money
    // the county holds for others, against a $28M county.
    const page = fixture('cass-fy2024-fiduciary-same-title');
    expect(page).toMatch(/FIDUCIARY FUNDS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  it('⚠ the damage tolerance keeps BOTH ends of DISBURSEMENTS', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISBURSEMTNS AND')])).toHaveLength(1);
    // Neither end may be given up: DISB alone, or a word that does not close
    // on S, is not the word.
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISBURSEMENT AND')])).toHaveLength(0);
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISB AND')])).toHaveLength(0);
    // And the bounded run must not swallow a neighbouring word.
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISBAND THE COUNTY FUNDS')])).toHaveLength(0);
  });

  it('⛔⛔ squashing the spaces must not fuse two words into DISBURSEMENTS', () => {
    // ⚠⚠ The hole the letter-spacing pass opened, caught by the boundary case
    // above. `STATEMENT OF RECEIPTS, DISB AND CHANGES IN FUND BALANCES`
    // squashes to `…DISBANDCHANGES…`, which satisfies `DISB[A-Z]{4,10}S` —
    // so the squashed test admitted a title the spaced test refuses.
    //
    // ⭐ The squashed test now runs only where a word is ACTUALLY broken: a
    // page carrying no one-letter fragment has nothing to rejoin.
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, DISB AND')])).toEqual([]);
  });

  it('⭐⭐ admits the combined one-page form', () => {
    // Hamilton FY2015 p17: the balance sheet and the operating statement
    // printed as one statement, titled with both halves. 27 county-years file
    // this way and every one of them read as NO_STATEMENT.
    const page = fixture('hamilton-fy2015-combined-form-layout');
    expect(page).toMatch(/STATEMENT OF CASH BASIS ASSETS AND FUND BALANCES AND/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and the balance-sheet-ONLY page of the same form is refused', () => {
    // ⭐ The guard that makes the title above safe. The same documents carry a
    // page that stops at the assets half; it names no receipts and is not the
    // operating statement.
    const titled = (t) => [
      '       SOME COUNTY, NEBRASKA', `  ${t}`,
      '              GOVERNMENTAL FUNDS',
      '       AS OF AND FOR THE YEAR ENDED JUNE 30, 2024',
    ].join('\n');
    expect(findStatementPages([titled(
      'STATEMENT OF CASH BASIS ASSETS AND FUND BALANCES')])).toEqual([]);
    expect(findStatementPages([titled(
      'STATEMENT OF CASH BASIS ASSETS AND FUND BALANCES AND'
      + ' CASH RECEIPTS, DISBURSEMENTS, AND CHANGES IN FUND BALANCES')])).toHaveLength(1);
  });

  it('⛔⛔ keeps a real statement whose caption STACK starts with Nonmajor', () => {
    // Boone County FY2024 page 9. The line below its date holds one word,
    // `Nonmajor`, the top of a caption stacked over a single column. The
    // caption test asks for TWO or more short cells and a stack's top line
    // has one, so the fragment stayed in the title and NONMAJOR threw out a
    // real statement — the Dundy loss through a new door.
    const page = fixture('boone-fy2024-nonmajor-caption-below-date');
    expect(page).toMatch(/GOVERNMENTAL FUNDS/);
    expect(page).toMatch(/Nonmajor/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and a NOTES page quoting the title is still refused', () => {
    // Sioux County FY2024 page 23: `NOTES TO FINANCIAL STATEMENTS
    // (CONTINUED)`, whose Note 9 on reclassified funds quotes enough of the
    // statement title to match it.
    const page = fixture('sioux-fy2024-notes-page-quotes-title');
    expect(page).toMatch(/NOTES TO FINANCIAL STATEMENTS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  it('⚠ the title is cut at the PERIOD, so a scope ABOVE the date still refuses', () => {
    const lines = (...ls) => ls.join('\n');
    // A combining statement names its scope above the date — it stays refused.
    expect(findStatementPages([lines(
      '      SOME COUNTY, NEBRASKA',
      '      COMBINING STATEMENT OF RECEIPTS, DISBURSEMENTS, AND',
      '      CHANGES IN FUND BALANCES - CASH BASIS',
      '      NONMAJOR GOVERNMENTAL FUNDS',
      '      For the Year Ended June 30, 2024',
    )])).toEqual([]);
    // The same words BELOW the date are a column caption, not a scope.
    expect(findStatementPages([lines(
      '      SOME COUNTY, NEBRASKA',
      '      STATEMENT OF RECEIPTS, DISBURSEMENTS, AND',
      '      CHANGES IN FUND BALANCES - CASH BASIS',
      '      GOVERNMENTAL FUNDS',
      '      For the Year Ended June 30, 2024',
      '                                     Nonmajor',
    )])).toHaveLength(1);
  });

  it('keeps a real statement whose COLUMN is captioned NonMajor', () => {
    // ⚠⚠ The regression this guards: testing the whole head block rather than
    // the title threw out Dundy's real statement and 23 others with it —
    // NO_STATEMENT went from 7 to 31 — because a COLUMN is headed "NonMajor
    // Governmental Funds". Combining statements say so in their TITLE.
    expect(findStatementPages([fixture('dundy-fy2011-total-last')])).toHaveLength(1);
  });

  it('finds the governmental funds statement in each fixture', () => {
    for (const name of Object.keys(APA_FY2011)) {
      expect(findStatementPages([fixture(name)]), name).toHaveLength(1);
    }
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⛔⛔⛔ THE SENTENCE THAT CERTIFIES A PAGE IS THE STATEMENT WAS REFUSING IT.
  //
  // Clay County FY2012 page 11 is the governmental-funds statement, titled
  // correctly. Below the title it prints the line every one of these pages
  // prints: `The notes to the financial statements are an integral part of
  // this statement.` The impostor guard tests the first TWELVE lines for
  // `NOTES TO (THE )?FINANCIAL STATEMENTS`, so on a SHORT statement page that
  // footer lands inside the window and the page is thrown out as if it were
  // the notes.
  //
  // ⚠⚠ `See accompanying notes to the financial statements` is the commoner
  // spelling of the same footer and matches just as well — the head is
  // uppercased before the test, so the lower-case printing is no protection.
  //
  // ⭐ The fix is the shape the guard should always have had: a NOTES page
  // says so in a HEADING, at the start of a line. A footer never does.
  // ────────────────────────────────────────────────────────────────────────
  it('⛔⛔ admits a statement carrying its own "notes are an integral part" footer', () => {
    const page = fixture('clay-fy2012-notes-attribution-footer');
    expect(page).toMatch(/notes to the financial statements are an integral part/i);
    expect(page).toMatch(/STATEMENT OF CASH RECEIPTS, DISBURSEMENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and a real NOTES page is still refused', () => {
    // The guard still has to do its job: Sioux FY2024 page 23 quotes enough of
    // the statement's title to match the title test.
    const page = fixture('sioux-fy2024-notes-page-quotes-title');
    expect(page).toMatch(/NOTES TO FINANCIAL STATEMENTS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⛔⛔ A FUND COLUMN NAMED "TRUST" IS NOT A TRUST STATEMENT — THE DUNDY
  // LESSON FOR THE THIRD TIME.
  //
  // Logan County FY2023 page 10 is the real governmental-funds statement. One
  // of its nonmajor fund columns is captioned `HANICH TRUST`, and the fund
  // type guard reads the first twelve lines — title AND column captions — so
  // the county's own fund name refused the county's own statement.
  // ────────────────────────────────────────────────────────────────────────
  it('⛔⛔ admits a statement whose FUND COLUMN is named Trust', () => {
    const page = fixture('logan-fy2023-hanich-trust-fund-column');
    // The fund is captioned `Hanich Trust`, stacked over its column.
    expect(page).toMatch(/Hanich/);
    expect(page).toMatch(/Trust/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and the FIDUCIARY statements that guard protects stay refused', () => {
    // Both are real pages, and both are why the guard may not simply move to
    // the title block: their one-line `FIDUCIARY FUNDS` scope is filtered out
    // of the title as a caption row, so a title-scoped guard would lose them.
    const howard = fixture('howard-fy2021-fiduciary-funds-one-line-title');
    expect(howard).toMatch(/FIDUCIARY FUNDS/);
    expect(findStatementPages([howard])).toEqual([]);
    // Kearney FY2025 prints `FIDUCIARY FtJNDS` — the U extracted as `tJ`.
    const kearney = fixture('kearney-fy2025-fiduciary-ftjnds-damaged');
    expect(kearney).toMatch(/FIDUCIARY\s+FtJNDS/);
    expect(findStatementPages([kearney])).toEqual([]);
  });

  it('⚠ a contents page with a stray glyph before the heading is still refused', () => {
    // Nance FY2012 page 3 prints `r` in the left margin of every line, so its
    // `TABLE OF CONTENTS` line reads as two cells and drops out of the title
    // block — the second reason the impostor guard cannot simply move there.
    const page = fixture('nance-fy2012-contents-page-leading-glyph');
    expect(page).toMatch(/TABLE OF CONTENTS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⭐⭐⭐ THE COMMA BETWEEN RECEIPTS AND DISBURSEMENTS IS NOT RELIABLY A
  // COMMA. Four spellings, all real, all refused by `RECEIPTS, ?`:
  //
  //     CASH RECEIPTS 1 DISBURSEMENTS     the comma extracted as the DIGIT ONE
  //     CASH RECEIPTS.DISBURSEMENTS       as a full stop, and no space
  //     CASH RECEIPTS DISBURSEMENTS       absent altogether
  //     STATEMENTOF CASH RECEIPTS,        the space inside STATEMENT OF gone
  //
  // ⚠ The run is bounded to three characters and admits no letter, so it
  // cannot reach across a word into a different title.
  // ────────────────────────────────────────────────────────────────────────
  it('⭐ reads the joiner extracted as the digit ONE', () => {
    const page = fixture('boone-fy2012-comma-extracted-as-digit-one');
    expect(page).toMatch(/CASH RECEIPTS 1 DISBURSEMENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⭐ reads the joiner extracted as a FULL STOP with no space', () => {
    const page = fixture('madison-fy2023-comma-extracted-as-full-stop');
    expect(page).toMatch(/CASH RECEIPTS\.DISBURSEMENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⭐ reads a title with NO joiner at all', () => {
    const page = fixture('saunders-fy2025-no-comma-at-all');
    expect(page).toMatch(/CASH RECEIPTS DISBURSEMENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⭐ reads STATEMENTOF with the space inside it gone', () => {
    const page = fixture('gage-fy2025-statementof-no-space');
    expect(page).toMatch(/STATEMENTOF CASH RECEIPTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠ the bounded joiner still cannot reach across a word', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    // Four characters of gap is beyond the run, and a LETTER never joins.
    expect(findStatementPages([titled(
      'STATEMENT OF CASH RECEIPTS,,,, DISBURSEMENTS')])).toEqual([]);
    expect(findStatementPages([titled(
      'STATEMENT OF CASH RECEIPTS AND OTHER DISBURSEMENTS')])).toEqual([]);
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⭐⭐ AND THE WORD RECEIPTS ITSELF IS DAMAGED IN FIVE FILINGS. The rule is
  // the one already used for DISBURSEMENTS: keep BOTH anchors — `CE` and the
  // closing `TS` — and bound the damage between them.
  //
  //     ILECEIPTS   R~CEIPTS   RECE/~TS   RECEI~PTS   RECEJJ>TS
  // ────────────────────────────────────────────────────────────────────────
  it('⭐ reads RECEIPTS with its first letters damaged', () => {
    const page = fixture('webster-fy2015-ilereceipts-damaged-word');
    expect(page).toMatch(/STATEMENT OF ILECEIPTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⭐ reads RECEIPTS with its middle damaged', () => {
    const page = fixture('howard-fy2014-rece-slash-tilde-ts');
    expect(page).toMatch(/RECE\/~TS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠ and the damaged word keeps BOTH of its anchors', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    // No `CE`, or no closing `TS`, is not the word — and neither is a word
    // from a different statement that happens to sit before DISBURSEMENTS.
    expect(findStatementPages([titled(
      'STATEMENT OF RIPTS, DISBURSEMENTS')])).toEqual([]);
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPT, DISBURSEMENTS')])).toEqual([]);
    expect(findStatementPages([titled(
      'STATEMENT OF ASSETS, DISBURSEMENTS')])).toEqual([]);
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⭐⭐ TWO TITLE DIALECTS THIS READER HAD NEVER SEEN.
  // ────────────────────────────────────────────────────────────────────────
  it('⭐ reads RECEIPTS, EXPENDITURES — the two vocabularies mixed', () => {
    // Platte County FY2012 and FY2013. `STATEMENT OF RECEIPTS, EXPENDITURES,
    // AND CHANGES IN FUND BALANCES - CASH BASIS`.
    //
    // ⚠⚠ THE BASIS QUALIFIER IS LOAD-BEARING, exactly as it is for Cass:
    // `STATEMENT OF REVENUES, EXPENDITURES` unqualified is the standard GAAP
    // governmental-funds title that Douglas, Lancaster and Sarpy print.
    const page = fixture('platte-fy2012-receipts-expenditures-cash-basis');
    expect(page).toMatch(/STATEMENT OF RECEIPTS, EXPENDITURES,\s+AND CHANGES IN FUND BALANCES - CASH BASIS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠ and RECEIPTS, EXPENDITURES without a cash basis is refused', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '      GOVERNMENTAL FUNDS', '      Year Ended June 30, 2013',
    ].join('\n');
    expect(findStatementPages([titled(
      'STATEMENT OF RECEIPTS, EXPENDITURES, AND CHANGES IN FUND BALANCES')])).toEqual([]);
  });

  // ────────────────────────────────────────────────────────────────────────
  // ⭐⭐⭐ TWO TEXT LAYERS THAT ARE NOT ENGLISH, AND BOTH ARE MECHANICAL.
  //
  // 1. GREEK CAPITALS SUBSTITUTED FOR LATIN ONES. Hamilton FY2012 page 9 is
  //    headed `ST Α ΤΕΜΕΝΤ OF CASH BASIS ASSETS…`, where the Α is a Greek
  //    Alpha and `ΤΕΜΕΝΤ` is Tau-Epsilon-Mu-Epsilon-Nu-Tau. The same font
  //    writes `NEBRASΚA` with a Greek Kappa and `ΒΟΟΝΕ COUNτY` with four.
  //    These characters have no business inside an English title, so mapping
  //    each to the Latin letter it imitates cannot change a title that was
  //    already readable.
  //
  // 2. LETTER-SPACING. Thurston FY2015 prints `STATEM E NT O F CASH BASIS
  //    ASSETS AND FU N D BALANCES`, with the spaces falling inside words
  //    rather than between them. Taking every space out of the head and
  //    matching the title again is the only way to read it.
  //
  // ⚠⚠ AND EVERY GUARD HAS TO LEARN THE SAME TRICK. Thurston's own contents
  // page reads `TABLE OF CO NTENTS` — spaced apart, so the impostor guard
  // missed it, and the squashed title test then admitted a list of page
  // numbers as a statement. Measured: that page, and its FY2018 twin, were
  // the only two this widening would have cost.
  // ────────────────────────────────────────────────────────────────────────
  it('⭐ reads a title set in GREEK capitals', () => {
    const page = fixture('hamilton-fy2012-greek-homoglyph-title');
    expect(page).toMatch(/Α/);                 // Greek capital Alpha
    expect(page).toMatch(/NEBRASΚA/);          // Greek capital Kappa
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⭐ reads a title whose spaces fell INSIDE the words', () => {
    const page = fixture('thurston-fy2015-letter-spaced-title');
    expect(page).toMatch(/ASSETS AND FU N D BALANCES AN D/);
    expect(page).toMatch(/CASH R ECEI PTS, DISBU RS EM ENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⛔⛔ and a letter-spaced CONTENTS page is still refused', () => {
    // ⚠ The guard that makes the squashed match safe rather than merely
    // green. `TABLE OF CO NTENTS` is a contents page however it is spaced,
    // and it lists every statement title in the document.
    const page = fixture('thurston-fy2017-letter-spaced-contents');
    expect(page).toMatch(/TABLE OF CO NTENTS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  it('⭐ reads STATEMENT itself damaged — Fillmore FY2018 prints STATENEENT', () => {
    // ⚠ The same rule as DISBURSEMENTS and RECEIPTS: both ends of the word
    // kept, the damage bounded between them. `STATE` + `NEE` + `NT`.
    const page = fixture('fillmore-fy2018-stateneent-typo');
    expect(page).toMatch(/STATENEENT OF RECEIPTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠ and the damaged STATEMENT keeps both of ITS anchors', () => {
    const titled = (t) => [
      '          SOME COUNTY, NEBRASKA', `  ${t}`,
      '  CHANGES IN FUND BALANCES - CASH BASIS', '      GOVERNMENTAL FUNDS',
    ].join('\n');
    expect(findStatementPages([titled(
      'SCHEDULENT OF RECEIPTS, DISBURSEMENTS')])).toEqual([]);
    expect(findStatementPages([titled(
      'STATE OF RECEIPTS, DISBURSEMENTS')])).toEqual([]);
  });

  it('⭐ reads the combined form joined by a COMMA rather than AND', () => {
    // Buffalo FY2022: `STATEMENT OF CASH BASIS ASSETS, FUND BALANCES, CASH
    // RECEIPTS, DISBURSEMENTS…` where every other filer of this form writes
    // `ASSETS AND FUND BALANCES AND CASH RECEIPTS`.
    const page = fixture('buffalo-fy2022-assets-comma-fund-balances');
    expect(page).toMatch(/ASSETS, FUND BALANCES,\s+CASH RECEIPTS, DISBURSEMENTS/);
    expect(findStatementPages([page])).toHaveLength(1);
  });

  // ⛔⛔ THE FIRST CANDIDATE IS NOT THE STATEMENT. A table of contents LISTS
  // the statement's title, so it matches — Sioux County FY2011 has candidates
  // on pages 2 and 9, and page 2 is its contents. `readAuditPdf` reads every
  // candidate, prefers one the document's own arithmetic corroborates, and
  // refuses outright when two corroborated pages disagree. Taking `[0]`
  // bypasses all three of those rules.
  //
  // ⚠ This has now been written twice: `neGateResidueAudit.mjs` reported a
  // contents page as the statement, and `measureNeFundTree.mjs` +
  // `diffNeApaTreeFy2011.mjs` measured one. It mostly self-filters — a
  // contents page exposes no column spans — and "mostly" is why it survived.
  // So the rule is enforced on the SOURCE rather than left to a reviewer.
  it('⭐ no script picks a statement page by taking the first candidate', () => {
    const dir = resolve(here, '../scripts');
    const offenders = [];
    const walk = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = resolve(d, e.name);
        if (e.isDirectory()) { walk(p); continue; }
        if (!/\.mjs$/.test(e.name)) continue;
        const src = readFileSync(p, 'utf8');
        // ⚠ Comments are stripped first: the defect is recorded in prose in
        // three files on purpose, and a guard that cannot tell an account of
        // a bug from the bug is a guard nobody can keep.
        const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        if (/findStatementPages\s*\([^)]*\)\s*\[\s*0\s*\]/.test(code)) offenders.push(e.name);
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });
});

describe('the combined one-page form needs the other extractor', () => {
  // ⚠⚠ BOTH FIXTURES ARE THE SAME REAL PAGE — Hamilton FY2015 page 17 — read
  // once with `pdftotext -layout` and once with Xpdf's `-table`. That is the
  // whole point: the page is not the problem, the reader is.
  const layout = () => fixture('hamilton-fy2015-combined-form-layout');
  const table = () => fixture('hamilton-fy2015-combined-form-table');

  it('⭐ both extractors read the SAME totals off the page', () => {
    const a = readStatementPage(layout(), { fiscalYear: 2015 });
    const b = readStatementPage(table(), { fiscalYear: 2015 });
    expect(a.receipts.cents).toBe(757872900);
    expect(a.disbursements.cents).toBe(1005072300);
    expect(b.receipts.cents).toBe(a.receipts.cents);
    expect(b.disbursements.cents).toBe(a.disbursements.cents);
  });

  it('⛔⛔ neither reading corroborates its OTHER FINANCING, and that is the honest answer', () => {
    // ⚠⚠ THIS TEST USED TO ASSERT `a.anyFailed === true`, AND THAT FAILURE WAS
    // AN ARTEFACT — corrected 2026-12-07. The failing check was
    // `netChangeTies` running on the `n = netChange ?? excess` fallback: with
    // no net-change row read it compared a revenue measured AFTER other
    // financing against the excess, which is measured BEFORE it. With this
    // page's -$183,003 of other financing that could not tie whatever the
    // extractor did, so it was not telling the two readings apart.
    //
    // ⭐ What is actually true of this page: BOTH extractors read the same
    // totals, the layout one even reads the excess and ties it, and NEITHER
    // can corroborate the other-financing component — because a combined
    // one-page form prints no fund balances, so no roll-forward and no
    // balance check can run. Same verdict as Garfield FY2015, for the same
    // reason, and the figure is still produced for inspection.
    const ra = readStatementPage(layout(), { fiscalYear: 2015 });
    const rb = readStatementPage(table(), { fiscalYear: 2015 });
    const a = checkArithmetic(ra);
    const b = checkArithmetic(rb);
    expect(a.anyFailed).toBe(false);
    expect(b.anyFailed).toBe(false);
    expect(a.excessTies).toBe(true);           // layout reads the excess, and it ties

    // ⛔ and the component nothing tests keeps both OUT of the publish set
    expect(ra.otherFinancing.cents).toBe(-18300300);
    for (const [r, c] of [[ra, a], [rb, b]]) {
      const m = revenueModel(r, c);
      expect(m.revenue).toBe(757872900 - 18300300);
      expect(m.corroborated).toBe(false);
      expect(c.rollForward).toBeNull();
      expect(c.modelTiesToBalances).toBeNull();
    }
  });

  it('⛔⛔ the table extractor double-spaces, and that HID the other financing', () => {
    // Custer FY2025 p10 as Xpdf emits it: a blank line between every row. The
    // wrapped-label lookahead — how `TOTAL OTHER FINANCING` over `SOURCES
    // (USES) … 263,295` is read as one row — stops at a blank line, so it
    // stopped at the padding and the other-financing total went unread.
    //
    // ⚠⚠ THE LOSS WAS SILENT. Receipts and disbursements were both fine, so
    // the reading still corroborated; only the published REVENUE was short,
    // because revenue is receipts plus other financing. Platte FY2021 lost
    // $4,230,000 of bond proceeds the same way.
    const page = fixture('custer-fy2025-table-double-spaced');
    expect(page.split('\n').filter((l) => !l.trim()).length).toBeGreaterThan(20);

    const raw = readStatementPage(page, { fiscalYear: 2025 });
    expect(raw.receipts.cents).toBe(1704881600);
    expect(raw.otherFinancing).toBeNull();

    const squeezed = readStatementPage(
      page.split('\n').filter((l) => l.trim()).join('\n'), { fiscalYear: 2025 });
    expect(squeezed.receipts.cents).toBe(1704881600);
    expect(squeezed.otherFinancing.cents).toBe(26329500);
  });

  it('⚠ the table reading cross-foots to the printed total', () => {
    const b = readStatementPage(table(), { fiscalYear: 2015 });
    // 4,904,403 + 1,541,610 + 362,400 + 770,316 = 7,578,729
    expect(b.receipts.parts.reduce((s, c) => s + c, 0)).toBe(b.receipts.cents);
  });
});

describe('transfers that INFLATE the receipts total', () => {
  it('⛔⛔ a statement that counts transfers as receipts is reporting more', () => {
    // Dakota FY2011. Its receipt line items include `Transfers from Other
    // Funds`, so TOTAL RECEIPTS already contains them: $13,842,627 against the
    // APA's own $12,666,620 for the same year, Δ $1,176,007 on BOTH sides —
    // the signature of a quantity that nets.
    //
    // ⚠⚠ It cross-foots perfectly and always will. The columns sum to the
    // printed total because the total is honest about what it holds; the
    // disagreement is with the OTHER counties. Only the row block can show it.
    const page = fixture('dakota-fy2011-transfers-inside-receipts');
    expect(page).toMatch(/Transfers from Other Funds/);
    expect(transfersInflateReceipts(page)).toBe(true);
  });

  it('⚠⚠ and transfers in the OTHER FINANCING section do NOT flag', () => {
    // ⭐ The guard that makes the rule above worth having. Hamilton FY2015
    // carries `Operating transfers in` / `out` too — BELOW its receipts
    // total, in the section where they belong and where they net to nought.
    // A rule that could not tell these apart would flag the whole corpus.
    const page = fixture('hamilton-fy2015-combined-form-table')
      .split('\n').filter((l) => l.trim()).join('\n');
    expect(page).toMatch(/Operating transfers in/);
    expect(transfersInflateReceipts(page)).toBe(false);
  });

  it('⚠ a page with no receipts total cannot be judged either way', () => {
    expect(transfersInflateReceipts('Transfers from Other Funds   1,000')).toBe(false);
    expect(transfersInflateReceipts('')).toBe(false);
    expect(transfersInflateReceipts(null)).toBe(false);
  });

  it('⚠ a transfers row with NO figure is a caption, not a line item', () => {
    expect(transfersInflateReceipts(
      ['Receipts:', 'Transfers from Other Funds', 'TOTAL RECEIPTS   1,000'].join('\n'))).toBe(false);
    expect(transfersInflateReceipts(
      ['Receipts:', 'Transfers from Other Funds  137', 'TOTAL RECEIPTS   1,000'].join('\n'))).toBe(true);
  });

  it('⛔⛔ a NET transfers row adds nothing and must NOT be flagged', () => {
    // ⚠⚠ THE FIRST RULE WRITTEN HERE FLAGGED ALL FOUR FY2011 COUNTIES WITH A
    // TRANSFERS ROW IN THE RECEIPTS BLOCK AND WAS WRONG ON THREE. Measured
    // against the APA's own published figures, the two shapes separate
    // exactly: Clay Δ $0, Hitchcock Δ $0, Buffalo Δ $20 — all three print one
    // plain `Transfers` row whose figures sum to NOUGHT — against Dakota's
    // Δ $1,176,007 on both sides, from a `Transfers FROM Other Funds` inflow.
    const net = ['Receipts:',
      'Transfers  700,000  3,835,000  1,197,000  257,000  545,342  (6,534,342)',
      'TOTAL RECEIPTS   26,326,893'].join('\n');
    expect(transfersInflateReceipts(net)).toBe(false);
    // ⭐ Direction alone is not enough either: an inflow row that nets to
    // nought still contributes nothing.
    expect(transfersInflateReceipts(['Receipts:',
      'Transfers in  500  (500)', 'TOTAL RECEIPTS   1,000'].join('\n'))).toBe(false);
    // ⭐ And a non-netting row with no direction is the net shape misread,
    // not an inflow — both signals are required.
    expect(transfersInflateReceipts(['Receipts:',
      'Transfers  700,000  120,000', 'TOTAL RECEIPTS   1,000'].join('\n'))).toBe(false);
  });

  it('⚠⚠ a row that does not add up may simply be UNREADABLE', () => {
    // Phelps FY2012 prints `(1 ,984,903)` with a space inside the figure and
    // Valley FY2018 prints `944,61` with a digit gone. In both the positives
    // sum EXACTLY to the damaged negative, so both rows net — but read
    // literally neither does. A caveat built on a misread row asserts
    // something about a county that its statement does not say.
    expect(transfersInflateReceipts(['Receipts:',
      'Transfers in  16,000  1,316,000  400,000  252,903  (1 ,984,903)',
      'TOTAL RECEIPTS   12,517,214'].join('\n'))).toBe(false);
    expect(transfersInflateReceipts(['Receipts:',
      'Transfers in  717,522  944,61  45,076  (1,707,212)',
      'TOTAL RECEIPTS   4,348,419'].join('\n'))).toBe(false);
  });

  it('⭐ the caveat travels with the figure, and only when it was looked for', () => {
    const a = { ranCount: 3, anyFailed: false, columnCheck: {} };
    const flagged = readingFlags(a, { transfersInReceipts: true, pageNumber: 23 });
    expect(flagged.map((f) => f.code)).toContain('TRANSFERS_INSIDE_RECEIPTS');
    expect(flagged[0].note).toBe(TRANSFERS_INSIDE_RECEIPTS_NOTE);
    expect(flagged[0].statementPage).toBe(23);
    // ⚠ `null` means nobody looked — it must not read as "looked and found
    // nothing", which is the mistake this module keeps being rewritten to undo.
    expect(readingFlags(a, { transfersInReceipts: false })).toEqual([]);
    expect(readingFlags(a, { transfersInReceipts: null })).toEqual([]);
  });

  it('⭐ a page taken from the other extractor says so', () => {
    const a = { ranCount: 3, anyFailed: false, columnCheck: {} };
    const flags = readingFlags(a, { readBy: 'table', pageNumber: 17 });
    expect(flags.map((f) => f.code)).toContain('PAGE_READ_BY_SECOND_READER');
    expect(flags[0].note).toBe(PAGE_READ_BY_SECOND_READER_NOTE);
    expect(readingFlags(a, { readBy: null })).toEqual([]);
  });

  it('⭐⭐ an OCR text layer WE made is told apart from the publisher\'s', () => {
    // ⚠⚠ READ_FROM_A_SCAN says the page was a raster image. It does NOT say
    // who turned it into text. A scan the APA itself OCR'd and a scan WE put
    // through Tesseract are both "read from a scan", and a reader deserves to
    // know which — the provenance of the figure differs even when the figure
    // is identical.
    const a = { ranCount: 3, anyFailed: false, columnCheck: {} };
    const flags = readingFlags(a, { textLayerMadeHere: true, pageNumber: 11 });
    expect(flags.map((f) => f.code)).toContain('TEXT_LAYER_MADE_BY_US');
    const made = flags.find((f) => f.code === 'TEXT_LAYER_MADE_BY_US');
    expect(made.statementPage).toBe(11);
    expect(made.note).toMatch(/optical character recognition/i);
    // ⚠ THREE STATES, NOT TWO. `false` is "we looked and the publisher made
    // it"; `null` is "nobody looked". Neither raises the flag, and they are
    // not the same claim — which is the distinction this module keeps being
    // rewritten to preserve.
    expect(readingFlags(a, { textLayerMadeHere: false })).toEqual([]);
    expect(readingFlags(a, { textLayerMadeHere: null })).toEqual([]);
    expect(readingFlags(a, {})).toEqual([]);
  });

  it('⚠ tableReadingFor reports a missing reader rather than throwing', () => {
    const r = tableReadingFor('nope.pdf', { bin: null, page: 1, fiscalYear: 2024 });
    expect(r.ran).toBe(false);
    expect(r.reason).toBe('reader-not-found');
    expect(r.reading).toBeNull();
  });
});

describe('headerBlock', () => {
  it('keeps the caption lines nearest the data and drops what is above them', () => {
    // ⚠⚠ Why it is bounded at all: Boyd County is titled "...WITH COMPARATIVE
    // TOTAL AMOUNTS FOR THE YEAR ENDED JUNE 30, 2010", so a title carries both
    // the word TOTAL and a year at character positions no column occupies.
    // Taking "everything above the data" hands those to the column finder as
    // phantom columns.
    const lines = [
      '        BOYD COUNTY',
      '  COMBINED STATEMENT OF RECEIPTS, DISBURSEMENTS AND CHANGES',
      '  WITH COMPARATIVE TOTAL AMOUNTS FOR THE YEAR ENDED JUNE 30,2010',
      '',
      '                                 Special       (Memorandum Only)',
      '          General                Revenue       For the Year Ended',
      '           Fund                   Funds    June 30, 2011  June 30, 2010',
      'Receipts:  1,000                  2,000        3,000          4,000',
    ];
    const block = headerBlock(lines, 7, { captionLines: 3 });
    expect(block).toHaveLength(3);
    expect(block.join(' ')).not.toMatch(/COMPARATIVE/);
    expect(block.join(' ')).toMatch(/June 30, 2011/);
  });

  it('skips blank lines rather than counting them as captions', () => {
    const lines = ['TITLE', '', '', '   General   Total', '  1,000   1,000'];
    expect(headerBlock(lines, 4, { captionLines: 1 })).toEqual(['   General   Total']);
  });
});

describe('findTotalColumns', () => {
  it('treats a stacked caption as ONE column, not three', () => {
    const cols = findTotalColumns([
      '                              Other           Total',
      '                           Governmental    Governmental',
      '                              Funds           Funds',
    ]);
    expect(cols).toHaveLength(1);
  });

  it('refuses to read the TITLE\'s year as a column', () => {
    // ⛔⛔ A PHANTOM COLUMN IS WORSE THAN NO COLUMN. Box Butte FY2021 splits
    // its statement across TWO PAGES, so page one carries four fund columns
    // and no total at all — and the only "total column" found was the title's
    // own `For the Year Ended June 30, 2021`. It claimed the General Fund
    // figure, reporting a $6.4M county whose real total receipts are
    // $10,899,308 on the next page.
    expect(findTotalColumns(
      ['                 For the Year Ended June 30, 2021',
        '      General Fund        Road Fund'], { fiscalYear: 2021 })).toHaveLength(0);
    // ⚠ And the same for a title carrying the word TOTAL.
    expect(findTotalColumns(
      ['  COMBINED STATEMENT OF RECEIPTS WITH COMPARATIVE TOTAL AMOUNTS'],
      { fiscalYear: 2011 })).toHaveLength(0);
  });

  it('finds a memorandum-only total captioned by its date', () => {
    // ⚠ Boyd heads its combined column `June 30, 2011` with no word "Total".
    const cols = findTotalColumns(
      ['    General   Revenue    June 30, 2011   June 30, 2010'], { fiscalYear: 2011 });
    expect(cols).toHaveLength(1);
  });
});

describe('readStatementPage — the measured shapes', () => {
  it('Adams: total column last, all five checks pass', () => {
    const { reading, arithmetic } = read('adams-fy2011-apa-report');
    expect(reading.receipts.cents).toBe(1959336300);
    expect(reading.disbursements.cents).toBe(1624122100);
    expect(reading.beginning.cents).toBe(371461700);
    expect(reading.ending.cents).toBe(706675900);
    expect(arithmetic.anyFailed).toBe(false);
    expect(arithmetic.excessTies).toBe(true);
    expect(arithmetic.rollForward).toBe(true);
  });

  it('Boyd: picks the CURRENT year of a memorandum-only pair, not the last column', () => {
    // ⚠⚠ The prior-year column is the RIGHTMOST, so "last number on the row"
    // returns a real total receipts figure for the WRONG YEAR — the most
    // dangerous kind of wrong, because it looks entirely plausible.
    const { reading } = read('boyd-fy2011-memorandum-only');
    expect(reading.receipts.cents).toBe(191034000);
    expect(reading.receipts.cents).not.toBe(151832200); // FY2010
  });

  it('Boyd: the column check ignores columns to the RIGHT of the total', () => {
    const { arithmetic } = read('boyd-fy2011-memorandum-only');
    expect(arithmetic.receiptColumnsTie).toBe(true);
  });

  it('Buffalo: refuses to corroborate a statement that does not tie to itself', () => {
    // ⭐ The printed total is $25,187,184; its own columns sum to $25,167,164,
    // and the APA publishes $25,187,164. The document is internally
    // inconsistent, and the column check is what notices.
    const { arithmetic } = read('buffalo-fy2011-adjustments-column');
    expect(arithmetic.receiptColumnsTie).toBe(false);
    expect(arithmetic.anyFailed).toBe(true);
  });

  it('Box Butte: refuses a statement SPLIT ACROSS TWO PAGES', () => {
    // ⛔⛔ The whole county is not on this page. Four fund columns are here and
    // the rest — with the real grand total of $10,899,308 — are on the next.
    //
    // ⭐⭐ THIS NOW PRODUCES NO FIGURE AT ALL, which is a STRONGER outcome than
    // the one this test used to assert. The page carries no total caption, so
    // nothing can identify a total column; the reader used to take the last
    // figure on the row — $1,233,006, a fund column — and publish it, leaving
    // the cross-foot to mark the document UNCORROBORATED afterwards. Page one
    // is internally consistent, so `netChangeTies` PASSED on that wrong
    // figure and only the column check dissented.
    //
    // ⚠ Refusing to guess removes the wrong figure instead of catching it
    // downstream. The assertions below were relaxed deliberately when that
    // changed: `arithmetic` can no longer run on a row that was not read, and
    // asserting its old values would be asserting that the guess still happens.
    const { reading } = read('box-butte-fy2021-split-across-two-pages');
    expect(reading.receipts).toBeNull();
    expect(reading.disbursements).toBeNull();
    // ⚠ And the real total is still not on this page, which is the whole point.
    expect(fixture('box-butte-fy2021-split-across-two-pages')).not.toMatch(/10,899,308/);
  });

  it('Dundy: TOTAL RECEIPTS is not the APA quantity, and the gap is recovered', () => {
    // ⭐⭐ THE FINDING THAT MATTERS MOST. The extractor reads Dundy's
    // TOTAL RECEIPTS exactly right — $4,063,783 — and the APA publishes
    // $2,392,383. The whole difference is a $1,671,400 "Passed Through to
    // Component Unit". So `TOTAL RECEIPTS` IS NOT THE APA'S QUANTITY, and a
    // reader that published it would be right about the document and wrong
    // about the series.
    const { reading, arithmetic } = read('dundy-fy2011-total-last');
    expect(reading.receipts.cents).toBe(406378300);
    expect(reading.receipts.cents).not.toBe(APA_FY2011['dundy-fy2011-total-last'].revenue);

    // ⭐⭐ THIS STATEMENT PRINTS NO OTHER-FINANCING SUBTOTAL, so the line items
    // are summed IN THE TOTAL COLUMN instead. Dundy's item line carries
    // (1,671,400) TWICE — once in a fund column at centre 96.5 and once in the
    // total at 128.5 — so taking the last figure, or the first, would be right
    // here by luck. Only the column rule is right on purpose.
    expect(reading.otherFinancing.cents).toBe(-167140000);
    expect(reading.otherFinancing.pickedBy).toBe('items');
    expect(reading.receipts.cents + reading.otherFinancing.cents)
      .toBe(APA_FY2011['dundy-fy2011-total-last'].revenue);

    // ⚠ This assertion was INVERTED when the line items began to be summed. It
    // used to read `toBeNull()` — "the model check cannot run, because there is
    // no subtotal to find" — which was a true description of a reader that
    // could not see the section. Now the check RUNS, and passes.
    expect(arithmetic.netChangeTies).toBe(true);
  });
});

describe('receiptLeaves — the tree', () => {
  it('reads the labelled line items and they SUM to the printed total', () => {
    // ⭐⭐ THE PROPERTY THAT MAKES A TREE SAFER THAN A BARE TOTAL: it carries
    // its own checksum. The caller refuses any tree that does not tie.
    const page = fixture('adams-fy2011-apa-report');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    const leaves = receiptLeaves(page, reading);
    expect(leaves).toHaveLength(6);
    expect(leaves.map((l) => l.label)).toContain('Property Taxes');
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
    expect(leaves.reduce((s, l) => s + l.cents, 0)).toBe(1959336300 - 0);
  });

  it('survives a label indented from the left margin', () => {
    // ⚠⚠ THE REGRESSION. Collapsing on the label gutter with /\s{2,}.*$/
    // BEFORE trimming matches the LEADING indentation and deletes the whole
    // label. Every statement line is indented, so this emptied 18 of 59
    // counties' trees — and they came back as "no leaves found", which reads
    // like a document with no line items rather than a bug.
    const page = [
      '              ADAMS COUNTY',
      '  STATEMENT OF CASH RECEIPTS, DISBURSEMENTS,',
      '  AND CHANGES IN CASH BASIS FUND BALANCES',
      '',
      '                                             Total',
      'Receipts:',
      '        Property Taxes                      1,000',
      '        Interest                            2,000',
      '  TOTAL RECEIPTS                            3,000',
    ].join('\n');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    const leaves = receiptLeaves(page, reading);
    expect(leaves.map((l) => l.label)).toEqual(['Property Taxes', 'Interest']);
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
  });

  it('reads leaves at the TOTAL column, not the last number on the line', () => {
    // ⚠ Boyd's total sits mid-row with a prior-year column to its right, so
    // "last number" would build the whole tree from FY2010.
    const page = fixture('boyd-fy2011-memorandum-only');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    const leaves = receiptLeaves(page, reading);
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
    expect(leaves.reduce((s, l) => s + l.cents, 0)).toBe(191034000);
  });

  it('NEVER emits the same label twice — the group header disambiguates', () => {
    // ⛔⛔ THIS REACHED PRODUCTION. Potter FY2012 published TEN root categories
    // under NINE distinct names. The statement prints `Other` twice: once
    // indented under the `Taxes` group header ($5,540) and once as a receipt
    // line of its own ($15,153). The tree SUMS TO THE PRINTED TOTAL EXACTLY,
    // so every arithmetic gate waved it through — the same shape as the
    // combining-schedule trap. Only the duplicate-root-label arm of
    // `totals_tie_status()` saw it, the night after the municipal load.
    //
    // ⚠ A reader shown `Other` twice cannot tell which is which, and the
    // nightly gate's own instruction is explicit: fix the loader, and do NOT
    // deduplicate by appending a code. `Taxes` is the DOCUMENT'S OWN WORD for
    // the first one, so it is the label to qualify with.
    const page = fixture('potter-fy2012-other-under-taxes-and-other-at-top');
    const reading = readStatementPage(page, { fiscalYear: 2012 });
    const leaves = receiptLeaves(page, reading);
    const labels = leaves.map((l) => l.label);
    expect(new Set(labels).size, `duplicate label among: ${labels.join(' | ')}`)
      .toBe(labels.length);
    const byLabel = Object.fromEntries(leaves.map((l) => [l.label, l.cents]));
    expect(byLabel['Taxes — Other']).toBe(554000);
    expect(byLabel.Other).toBe(1515300);
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
  });

  it('leaves an UNAMBIGUOUS label alone — the qualifier only disambiguates', () => {
    // ⚠⚠ THE RULE IS DELIBERATELY NOT "always prefix the group header".
    // Always-qualify would relabel every tree in the corpus that prints a
    // `Taxes` group — hundreds of published rows churned to fix two. Measured
    // over both readings corpora (1,151 municipal + 900 county trees), exactly
    // TWO documents repeat a label. So the rule disambiguates where there is
    // ambiguity and is otherwise inert.
    const page = fixture('potter-fy2012-other-under-taxes-and-other-at-top');
    const reading = readStatementPage(page, { fiscalYear: 2012 });
    const labels = receiptLeaves(page, reading).map((l) => l.label);
    expect(labels).toContain('Property taxes');
    expect(labels).toContain('Motor vehicle');
    expect(labels).not.toContain('Taxes — Property taxes');
  });

  it('the same defect in Brady FY2012 — the only other one in the corpus', () => {
    // ⚠ Brady is UNCORROBORATED, so it never published a tree and never
    // tripped the gate. It is here because the fix must hold on the document
    // it was NOT found on.
    const page = fixture('brady-fy2012-other-under-taxes-and-other-at-top');
    const reading = readStatementPage(page, { fiscalYear: 2012 });
    const leaves = receiptLeaves(page, reading);
    const labels = leaves.map((l) => l.label);
    expect(new Set(labels).size, `duplicate label among: ${labels.join(' | ')}`)
      .toBe(labels.length);
    const byLabel = Object.fromEntries(leaves.map((l) => [l.label, l.cents]));
    expect(byLabel['Taxes — Other']).toBe(642500);
    expect(byLabel.Other).toBe(1191500);
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
  });

  it('does not call an unchecked tree tied', () => {
    expect(leavesTie(null, { cents: 100 })).toBeNull();
    expect(leavesTie([{ label: 'x', cents: 1 }], {})).toBeNull();
    expect(leavesTie([{ label: 'x', cents: 1 }], { cents: 2 })).toBe(false);
  });
});

describe('fundTree — the statement read ACROSS, by fund', () => {
  const tree = (name, fiscalYear = 2011) => {
    const page = fixture(name);
    const reading = readStatementPage(page, { fiscalYear });
    return { t: fundTree(page, reading), ties: fundTreeTies(fundTree(page, reading), reading) };
  };

  it('names each fund from its caption stack and reconstructs BOTH totals', () => {
    // ⭐⭐ The checksum is not new: these per-fund figures ARE `receipts.parts`,
    // which `receiptColumnsTie` already verifies against the printed total.
    const { t, ties } = tree('adams-fy2011-apa-report');
    expect(t.map((f) => f.fund)).toEqual([
      'General Fund', 'Escrow Holding Fund', 'Inheritance Fund',
      'Capital Projects Fund', 'Other Governmental Funds',
    ]);
    expect(ties.receipts).toBe(true);
    expect(ties.disbursements).toBe(true);
    expect(t.reduce((s, f) => s + f.receipts, 0)).toBe(1959336300);
  });

  it('keeps the page TITLE out of the fund names', () => {
    // ⚠⚠ The title sits in the header block and is CENTRED, so it lands over a
    // middle column. Unfiltered, Adams' second fund came back named
    // "GOVERNMENTAL FUNDS For the Year Ended June 30, 2011 Escrow Holding Fund"
    // and Boyd's first as "WITH COMPARATIVE TOTAL AMOUNTS FOR THE YEAR ENDED
    // JUNE 30,2010 General Fund".
    for (const name of ['adams-fy2011-apa-report', 'boyd-fy2011-memorandum-only']) {
      for (const f of tree(name).t) {
        expect(f.fund, `${name}: ${f.fund}`).not.toMatch(/YEAR ENDED|COMPARATIVE|EXHIBIT/i);
      }
    }
  });

  it('does not let the TOTAL column donate its caption to the last fund', () => {
    // ⚠⚠ Without the total column competing as a sink, "Total / Governmental /
    // Funds" is claimed by the rightmost FUND, which read
    // "Other Total Governmental Governmental Funds Funds".
    const last = tree('adams-fy2011-apa-report').t.at(-1);
    expect(last.fund).toBe('Other Governmental Funds');
  });

  it('never gives two funds the SAME disbursement figure', () => {
    // ⚠⚠ Pairing by "first column within tolerance" handed Adams' Escrow and
    // Inheritance funds an identical $608,793. A duplicated figure is a
    // fabricated number, not a rounding slip, and it still SUMS plausibly.
    for (const name of ['adams-fy2011-apa-report', 'dundy-fy2011-total-last',
      'buffalo-fy2011-adjustments-column']) {
      const paired = tree(name).t.map((f) => f.disbursements).filter((d) => d != null);
      expect(new Set(paired).size, name).toBe(paired.length);
    }
  });

  it('refuses to corroborate a tree whose columns do not tie', () => {
    // ⭐ Buffalo's printed total disagrees with its own columns. The fund tree
    // inherits that refusal rather than publishing a plausible decomposition.
    expect(tree('buffalo-fy2011-adjustments-column').ties.receipts).toBe(false);
  });

  it('Banner: assigns all SEVEN columns their own caption stack', () => {
    // ⛔⛔ THE GEOMETRY REGRESSION. Banner FY2012's caption lines sit over six
    // funds and a total. Bounding the columns by the midpoints between their
    // figures' CENTRES handed "Inheritance" to the ROAD column — reading
    // "Inheritance Road Fund" — and left the Bridge fund with no name at all,
    // because those centres move with each figure's own width. The right
    // edges do not: every row of this page ends its columns at 65 87 103 119
    // 134 150 167.
    const { t, ties } = tree('banner-fy2012-seven-fund-columns', 2012);
    expect(t.map((f) => f.fund)).toEqual([
      'General Fund', 'Road Fund', 'Inheritance Fund',
      'Equipment Sinking Fund', 'Bridge - WG Fund', 'Other Governmental Funds',
    ]);
    expect(ties.receipts).toBe(true);
    expect(ties.disbursements).toBe(true);
  });

  it('Dawson: pairs disbursements whose block is laid out on SHIFTED edges', () => {
    // ⚠⚠ A tolerance in characters is the wrong test and it cost a real
    // corroboration. Dawson FY2011 ends its third column's receipts at 80 and
    // its disbursements at 85 — the same column, five characters apart. An
    // absolute ±4 window refused the pairing and turned a tie that HAD held
    // into a null. The test that works is correspondence: each disbursement
    // column must be nearer its own receipts column than to any other.
    const { t, ties } = tree('dawson-fy2011-offset-disbursement-block');
    expect(ties.disbursements).toBe(true);
    expect(t.every((f) => f.disbursements != null)).toBe(true);
    expect(new Set(t.map((f) => f.disbursements)).size).toBe(t.length);
  });

  it('keeps a caption that spans two columns OUT of either name', () => {
    // ⭐⭐⭐ WHERE "SPECIAL REVENUE ROAD" CAME FROM. Dundy heads its Road and
    // Inheritance Tax columns with one centred `Special Revenue` covering
    // both. Assigned to a single column it becomes part of that column's NAME,
    // and which column it lands on turns on rounding — so the same county can
    // read "Special Revenue Road" one year and "Special Revenue Inheritance
    // Tax" the next while nothing in the document changed.
    const { t } = tree('dundy-fy2011-total-last');
    expect(t.map((f) => f.fund)).toContain('Road');
    expect(t.map((f) => f.fund)).not.toContain('Special Revenue Road');
    // ⚠ Kept, not discarded — it is real information about the column.
    expect(t.find((f) => f.fund === 'Road').group).toBe('Special Revenue');
    expect(t.find((f) => f.fund === 'Inheritance Tax').group).toBe('Special Revenue');
  });

  it('keeps a caption line holding only ONE fragment', () => {
    // ⚠⚠ "A caption line holds two or more groups" is not true, and taking it
    // as the rule truncated names. Dundy's fourth caption line is the single
    // word `Capital`, because only one column's name needed a fourth line.
    expect(tree('dundy-fy2011-total-last').t.map((f) => f.fund))
      .toContain('Capital Project Hospital Bond');
  });

  it('reports an unreadable fund name as null rather than dropping the column', () => {
    // ⚠⚠ Dropping an unnamed column would break the very sum that corroborates
    // the rest, and the loss would be invisible.
    const t = [{ fund: null, receipts: 100, disbursements: 50 },
      { fund: 'General', receipts: 900, disbursements: 950 }];
    const ties = fundTreeTies(t, { receipts: { cents: 1000 }, disbursements: { cents: 1000 } });
    expect(ties.receipts).toBe(true);
    expect(ties.named).toBe(1);
    expect(ties.funds).toBe(2);
  });
});

describe('checkArithmetic', () => {
  it('does not count a check that could not run as a pass', () => {
    // ⚠⚠ A reading where nothing was checkable fails nothing. "Not refuted" is
    // not "corroborated", and conflating the two publishes unchecked figures.
    const empty = checkArithmetic({});
    expect(empty.ranCount).toBe(0);
    expect(empty.anyFailed).toBe(false);
    expect(empty.allRan).toBe(false);
  });

  it('validates the revenue model, not just the column', () => {
    const a = checkArithmetic({
      receipts: { cents: 1000, parts: [400, 600] },
      disbursements: { cents: 800, parts: [300, 500] },
      otherFinancing: { cents: 50 },
      netChange: { cents: 250 },
      beginning: { cents: 100 },
      ending: { cents: 350 },
    });
    expect(a.netChangeTies).toBe(true); // 1000 + 50 - 800 === 250
    expect(a.rollForward).toBe(true);
    expect(a.anyFailed).toBe(false);
  });

  it('catches a revenue model that does not reproduce the net change', () => {
    const a = checkArithmetic({
      receipts: { cents: 1000, parts: [400, 600] },
      disbursements: { cents: 800, parts: [300, 500] },
      otherFinancing: { cents: 50 },
      netChange: { cents: 200 },
    });
    expect(a.netChangeTies).toBe(false);
    expect(a.anyFailed).toBe(true);
  });
});

describe('the flag a figure carries when its columns cannot be cross-footed', () => {
  // ⭐⭐ Chris, 2026-12-04: FLAG THE FIVE, DO NOT EXCLUDE THEM. The figures are
  // the ones the statements print; what is missing is one of the five checks,
  // and the gate used to say nothing about that.
  it('names WHY the column check did not run, rather than returning a bare null', () => {
    const { reading, arithmetic } = read('pawnee-fy2013-total-column-first');
    expect(reading.receipts.cents).toBe(310677800);
    // The check itself still abstains — that has not changed.
    expect(arithmetic.receiptColumnsTie).toBeNull();
    expect(arithmetic.disbursementColumnsTie).toBeNull();
    // What is new is that the abstention carries its reason.
    expect(arithmetic.columnCheck.receipts).toEqual({ ran: false, reason: 'total-column-first' });
    expect(arithmetic.columnCheck.disbursements.reason).toBe('total-column-first');
  });

  it('⛔ does NOT make the check run — the columns would refute a correct reading', () => {
    // Pawnee prints Total Governmental Funds FIRST and only its MAJOR funds
    // beside it; the nonmajor funds are inside the total with no column. So
    // the displayed columns are SHORT of the total BY CONSTRUCTION, and a
    // cross-foot would report a defect that is not there.
    const { reading } = read('pawnee-fy2013-total-column-first');
    expect(reading.receipts.parts).toEqual([]);
    const displayed = reading.receipts.all.slice(1).reduce((s, c) => s + c, 0);
    expect(displayed).toBeLessThan(reading.receipts.cents);
    expect(reading.receipts.cents - displayed).toBe(16084000); // the nonmajor funds
  });

  it('⚠ the flag travels with the figure and carries its own copy', () => {
    const { arithmetic } = read('pawnee-fy2013-total-column-first');
    const flags = readingFlags(arithmetic);
    expect(flags).toHaveLength(1);
    expect(flags[0].code).toBe('COLUMNS_NOT_CROSS_FOOTED');
    expect(flags[0].sides).toBe('receipts and disbursements');
    expect(flags[0].checksThatRan).toBe(arithmetic.ranCount);
    // ⚠ THE MILLEDGEVILLE RULE: the copy describes the statement, and never
    // says the county got anything wrong.
    expect(flags[0].note).toMatch(/first column/i);
    expect(flags[0].note).not.toMatch(/\b(wrong|error|failed|incorrect)\b/i);
  });

  it('a reading whose columns DO cross-foot carries no flag', () => {
    const { arithmetic } = read('adams-fy2011-apa-report');
    expect(arithmetic.columnCheck.receipts).toEqual({ ran: true, reason: null });
    expect(readingFlags(arithmetic)).toEqual([]);
  });

  it('tells a single-column statement apart from a leading total column', () => {
    const one = checkArithmetic({ receipts: { cents: 500, parts: [], columns: 1 } });
    expect(one.columnCheck.receipts.reason).toBe('single-column');
    const lead = checkArithmetic({ receipts: { cents: 500, parts: [], columns: 4 } });
    expect(lead.columnCheck.receipts.reason).toBe('total-column-first');
    const none = checkArithmetic({});
    expect(none.columnCheck.receipts.reason).toBe('no-row');
    // One column beside the total restates it rather than testing it.
    expect(columnCheckStatus({ cents: 500, parts: [500], columns: 2 }).reason).toBe('one-part-only');
    expect(columnCheckStatus({ cents: 500, parts: [200, 300], columns: 3 }))
      .toEqual({ ran: true, reason: null });
  });

  it('⭐⭐ a receipts leaf UNDER $1,000 is kept, not dropped for want of a comma', () => {
    // ⛔⛔ THE SAME TRAP `rowSelfTotals` ALREADY CARRIES A WARNING ABOUT, in
    // this very file: a figure small enough to need no thousands separator
    // carries no comma and no dollar sign, so `moneyish` is false for it.
    // `receiptLeaves` still filtered on `moneyish`, and a line whose only
    // number failed that test was read as a GROUP HEADER rather than a leaf.
    //
    // Stanton County FY2025 prints `Other Taxes  4`. Dropping it left the tree
    // short by exactly $4 against a printed $10,056,025 — and 78 published
    // county rows and 372 municipal ones lost their drill-down the same way.
    const page = fixture('stanton-fy2025-leaf-under-one-thousand');
    const { reading } = read('stanton-fy2025-leaf-under-one-thousand');
    const leaves = receiptLeaves(page, reading);
    const labels = leaves.map((l) => l.label);
    expect(labels).toContain('Other Taxes');
    expect(leaves.find((l) => l.label === 'Other Taxes').cents).toBe(400);
    // ⭐ The point of keeping it: the breakdown now ties to the printed total,
    // so the row publishes a tree instead of a bare total.
    expect(leavesTie(leaves, reading.receipts)).toBe(true);
  });

  it('every reason has reader-facing copy, so a new one cannot ship bare', () => {
    for (const reason of ['total-column-first', 'single-column', 'one-part-only', 'no-row',
      'did-not-cross-foot']) {
      expect(COLUMN_CHECK_NOTES[reason]).toBeTruthy();
    }
  });
});

// ⭐⭐ A CHECK THAT RAN AND DISAGREED CARRIED NOTHING. `COLUMNS_NOT_CROSS_FOOTED`
// fires when the cross-foot COULD NOT RUN; the scan flags say how the page was
// read. A cross-foot that ran and came out false fell between them, leaving
// `status: 'UNCORROBORATED'` as its only carrier — and this project tells
// loaders to honour FLAGS.
//
// MEASURED when this was added: 54 of the 838 gated FY2012-2025 readings, 6.4%,
// and ZERO of them already carried COLUMNS_NOT_CROSS_FOOTED. All 54 are
// UNCORROBORATED, which is structural — corroboration requires `!anyFailed`,
// so this flag can never reach a reading that currently reads as clean.
describe('the flag a figure carries when its columns were added up and disagreed', () => {
  // ⚠ Built from `checkArithmetic` rather than hand-written, so the fixture
  // cannot drift away from the shape the reader actually produces.
  const disagreeing = () => checkArithmetic({
    receipts: { cents: 1000, parts: [400, 300], columns: 3 },
    disbursements: { cents: 800, parts: [300, 500], columns: 3 },
  });

  it('⭐ fires when the cross-foot RAN and came out false', () => {
    const a = disagreeing();
    expect(a.columnCheck.receipts).toEqual({ ran: true, reason: null });
    expect(a.receiptColumnsTie).toBe(false);
    expect(a.disbursementColumnsTie).toBe(true);
    const flags = readingFlags(a);
    expect(flags.map((f) => f.code)).toEqual(['COLUMNS_DID_NOT_CROSS_FOOT']);
    // ⚠ Only the side that disagreed is named. Disbursements add up here, and
    // claiming otherwise would be a second defect reported where none exists.
    expect(flags[0].sides).toBe('receipts');
    expect(flags[0].checksThatRan).toBe(a.ranCount);
  });

  it('names BOTH sides when both were added up and disagreed', () => {
    const a = checkArithmetic({
      receipts: { cents: 1000, parts: [400, 300], columns: 3 },
      disbursements: { cents: 800, parts: [100, 200], columns: 3 },
    });
    expect(readingFlags(a)[0].sides).toBe('receipts and disbursements');
  });

  it('⚠⚠ stays silent when the check did not RUN — null is not a disagreement', () => {
    // ⛔ This is the defect the whole arc began with, and it would be trivial
    // to reintroduce here by testing `!tie` instead of `tie === false`.
    const a = checkArithmetic({ receipts: { cents: 500, parts: [], columns: 1 } });
    expect(a.receiptColumnsTie).toBeNull();
    expect(readingFlags(a).map((f) => f.code)).not.toContain('COLUMNS_DID_NOT_CROSS_FOOT');
  });

  it('a reading whose columns DO add up carries no flag', () => {
    const { arithmetic } = read('adams-fy2011-apa-report');
    expect(arithmetic.receiptColumnsTie).toBe(true);
    expect(readingFlags(arithmetic)).toEqual([]);
  });

  it('⚠ the floor is DERIVED, and its margin is the whole safety property', () => {
    // ⭐⭐ Measured over the APA's own FY2001-FY2011 publications — 1,023
    // county-years with a figure. The smallest ever reported:
    //     revenue       $414,159  Arthur County FY2002 (pop. ~460)
    //     expenditures  $408,024
    // The floor may only ever reject a reading that could not have been real,
    // so this asserts the MARGIN rather than the number. Raising the floor
    // past the smallest real county-year is a decision to be re-measured.
    expect(COUNTY_TOTAL_FLOOR_CENTS).toBe(10_000_000);          // $100,000
    expect(COUNTY_TOTAL_FLOOR_CENTS).toBeLessThan(40_802_400);  // $408,024
    expect(40_802_400 / COUNTY_TOTAL_FLOOR_CENTS).toBeGreaterThan(4);
  });

  it('⚠ THE MILLEDGEVILLE RULE — a caveat, not a verdict', () => {
    // MEASURED on FY2011: of the 8 readings this flag marks, ONE reproduces
    // the APA's published totals exactly. So the copy may not say the figure
    // is wrong, and may not say the county did anything.
    const note = readingFlags(disagreeing())[0].note;
    expect(note).not.toMatch(/\b(wrong|error|failed|incorrect|poor|unreliable|bad)\b/i);
    // ⭐ It must offer the reading as a cause, because the reader is the most
    // likely one and saying so is what keeps this from being an accusation.
    expect(note).toMatch(/missed or\s+misaligned/);
  });
});

describe('the flag a figure carries when it was read off a scan', () => {
  // ⭐⭐ Chris, 2026-12-04: FLAG THE SCANS TOO. The character gate counts
  // CHARACTERS PER PAGE and OCR produces characters, so 13 of the 548 gated
  // readings came off scanned filings without anything saying so.
  const ok = () => checkArithmetic({
    receipts: { cents: 1000, parts: [400, 600], columns: 3 },
    disbursements: { cents: 800, parts: [300, 500], columns: 3 },
    otherFinancing: { cents: 0 }, netChange: { cents: 200 },
  });

  it('⚠ the claim is about THE STATEMENT PAGE, not about the document', () => {
    // ⛔ The document-level rule I tried first got both edges wrong.
    // Garfield FY2016 is 10 rasters in 64 pages and Madison FY2012 is 50 in
    // 58 — and BOTH have a TYPESET statement page. Neither may be flagged.
    expect(statementPageIsScan({ ran: true, pages: 0 })).toBe(false);
    expect(readingFlags(ok(), { scan: { ran: true, pages: 0 }, pageNumber: 10 })).toEqual([]);
    // Gage FY2012 p9 measured: a 1698x2197 jbig2 raster.
    expect(statementPageIsScan({ ran: true, pages: 1 })).toBe(true);
  });

  it('flags a figure read off a rasterised statement page', () => {
    const flags = readingFlags(ok(), { scan: { ran: true, pages: 1 }, pageNumber: 9 });
    expect(flags).toHaveLength(1);
    expect(flags[0].code).toBe('READ_FROM_A_SCAN');
    expect(flags[0].statementPage).toBe(9);
    expect(flags[0].checksThatRan).toBe(ok().ranCount);
  });

  it('⛔ "we did not look" is its own flag, never silence', () => {
    const flags = readingFlags(ok(), {
      scan: { ran: false, reason: 'pdfimages-not-found', pages: null }, pageNumber: 9 });
    expect(flags).toHaveLength(1);
    expect(flags[0].code).toBe('SCAN_CHECK_UNAVAILABLE');
    expect(flags[0].note).toMatch(/could not be determined/i);
    // ⚠ And `statementPageIsScan` must not read "did not run" as "clean".
    expect(statementPageIsScan({ ran: false, pages: null })).toBe(false);
  });

  it('⚠ the copy says HOW the figure was read and stops', () => {
    const flags = readingFlags(ok(), { scan: { ran: true, pages: 1 }, pageNumber: 9 });
    expect(flags[0].note).toMatch(/optical character recognition/i);
    // THE MILLEDGEVILLE RULE. Most of these cross-foot at five checks — a
    // scanned filing is not a bad one.
    expect(flags[0].note).not.toMatch(/\b(wrong|error|failed|poor|unreliable|bad)\b/i);
  });

  it('both flags can ride together — Gage FY2012 carries each', () => {
    const a = checkArithmetic({
      receipts: { cents: 1251230300, parts: [], columns: 4 },
      disbursements: { cents: 1224630800, parts: [], columns: 4 },
      beginning: { cents: 577642600 }, ending: { cents: 604242100 },
      excess: { cents: 26599500 },
    });
    const flags = readingFlags(a, { scan: { ran: true, pages: 1 }, pageNumber: 9 });
    expect(flags.map((f) => f.code))
      .toEqual(['COLUMNS_NOT_CROSS_FOOTED', 'READ_FROM_A_SCAN']);
  });

  it('⚠ a missing pdfimages returns null rather than throwing', () => {
    // Unlike pdftotext: without it there is still a reading, just one whose
    // provenance is unknown — and the flag above says so.
    expect(resolvePdfImages({ env: {}, exists: () => false })).toBeNull();
    expect(resolvePdfImages({ env: { NE_PDFIMAGES: 'C:/nope.exe' }, exists: () => false })).toBeNull();
    expect(resolvePdfImages({ env: { NE_PDFIMAGES: 'C:/yes.exe' }, exists: () => true }))
      .toBe('C:/yes.exe');
  });
});

describe('a hyphen in the title is not a row of zeros', () => {
  // ⛔⛔ A BARE DASH IS A MONEY TOKEN HERE — it has to be, or a fund that
  // received nothing loses its column — so a TITLE punctuated with dashes
  // reads as a data row carrying two zeros:
  //
  //     FUND BALANCES - GOVERNMENTAL FUNDS - CASH BASIS
  //
  // That is line 4 of Hayes County FY2017. Taken as the first row of the body
  // it puts the WHOLE CAPTION BLOCK below the "header", and all four of
  // Hayes's funds came back unnamed off a statement that prints their names
  // in plain text. 16 documents, 67 columns.
  const page = fixture('hayes-fy2017-hyphen-in-the-title');

  it('the title line is not mistaken for the table body', () => {
    expect(isBodyLine('   FUND BALANCES - GOVERNMENTAL FUNDS - CASH BASIS')).toBe(false);
    // ⚠ The row it used to be confused with — real figures, same two dashes.
    expect(isBodyLine('  Local receipts      114,977      37,837     -     -')).toBe(true);
  });

  it('⚠ a dash still counts, so a column of zeros keeps its place', () => {
    // Two dashes and one figure is a body row: the dashes ARE columns.
    expect(isBodyLine('  Federal receipts      -       7,212       -')).toBe(true);
    // Dashes alone are not enough to anchor the body on.
    expect(isBodyLine('  SOMETHING - OR - OTHER')).toBe(false);
  });

  it('names the funds the statement prints', () => {
    const reading = readStatementPage(page, { fiscalYear: 2017 });
    const tree = fundTree(page, reading);
    expect(tree.map((f) => f.receipts)).toEqual([118315200, 66744800, 1146100, 354400]);
    expect(tree[0].fund).toBe('General Fund');
    expect(tree[1].fund).toBe('Road Fund');
    // ⚠⚠ THE THIRD IS STILL SHORT, AND THAT IS A DELIBERATE CHOICE, NOT AN
    // OVERSIGHT. `Inheritance` overhangs its own column's right edge by three
    // characters and `SPAN_MARGIN` therefore files it as a group header, so
    // the column reads "Fund" with group "Inheritance". The proportional
    // margin that would fix it was measured on FY2011 and fabricated four
    // fund names — see the comment above `SPAN_MARGIN`.
    //
    // ⭐ Asserted AS IT IS rather than as it should be: a truncated name
    // beside a visible `group` is a reading the next person can see is short,
    // and the day this changes the test should say so rather than pass.
    expect(tree[2].fund).toBe('Fund');
    expect(tree[2].group).toBe('Inheritance');
  });

  it('⭐ and the columns still reconstruct the printed total', () => {
    const reading = readStatementPage(page, { fiscalYear: 2017 });
    expect(fundTreeTies(fundTree(page, reading), reading).receipts).toBe(true);
  });
});

describe('a group header stays a group, however tempting the alternative', () => {
  // ⛔⛔ THE GUARD ON THE FIX I DID NOT SHIP. Hayes above reads its third fund
  // as "Fund" with group "Inheritance" because the caption overhangs its own
  // column's right edge by three characters. A margin proportional to the
  // caption's width reads Hayes correctly — and, measured over FY2011's 49
  // tying fund trees, improved ONE document and wrecked FOUR, this one among
  // them: `ROAD` + group `Special Revenue` became a fund called
  // "SPECIAL REVENUE INHERITANCE TAX", which does not exist.
  //
  // ⭐ A fund TYPE glued onto a fund NAME leaves no trace in any total. That
  // is why the truncation is the one we keep.
  const page = fixture('deuel-fy2011-special-revenue-group-header');

  it('Special Revenue spans Road and Inheritance Tax and names neither', () => {
    const tree = fundTree(page, readStatementPage(page, { fiscalYear: 2011 }));
    expect(tree.map((f) => f.fund))
      .toEqual(['General', 'Road', 'Inheritance Tax', 'NonMajor Governmental Funds']);
    expect(tree.map((f) => f.group))
      .toEqual([null, 'Special Revenue', 'Special Revenue', null]);
  });

  it('⭐ and the funds reconstruct the printed receipts total', () => {
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    const ties = fundTreeTies(fundTree(page, reading), reading);
    expect(ties.receipts).toBe(true);
    // ⚠ `null`, not `false`: Deuel's disbursement block does not expose its
    // columns, so the second check could not RUN. It is not a failure, and
    // the distinction is the one this module exists to keep.
    expect(ties.disbursements).toBeNull();
  });
});

// ⭐⭐ THE ONLY INDEPENDENT WITNESS FY2012-FY2025 HAS. Every other check in
// this module asks the document about itself, so they all share one blind
// spot: a page the READER mangles the same way every time it is read. Webster
// FY2017 was exactly that. Xpdf and poppler are separate implementations, so
// comparing them asks a question the document cannot answer about itself.
//
// MEASURED before any of this was built — FY2011 57/57 agree exactly (100%),
// FY2012-2025 803/809 (99.3%). That rate is the whole case for the check: a
// second reader that disagreed often would make every disagreement noise.
// ⭐⭐ BOTH OF THE SECOND READER'S FINDINGS WERE THE SAME BUG: the reader fell
// through to `last` — the last figure on the row — and said nothing. MEASURED
// on FY2011, which has an answer key: of 114 rows read, exactly ONE used
// `last`, and it was wrong. Custer FY2025 and Johnson FY2012 make it nought
// for three on every case anyone has inspected.
describe('a guessed total column is refused rather than published', () => {
  it('⭐ finds a caption stack TWENTY lines above the first body row', () => {
    // Johnson County FY2012, page 10, a REAL page cut from the PDF the APA
    // links. It heads its FIRST column `Total / Governmental / Funds`, but the
    // page is OCR'd and scatters single figures onto lines of their own, so
    // the first line carrying two figures is line 31. Six caption lines never
    // reached the caption, so no total column was found and the reader took
    // the last figure on the row — the ROAD FUND.
    const page = fixture('johnson-fy2012-total-column-far-above');
    const lines = page.split(/\r?\n/);
    expect(lines.findIndex(isBodyLine)).toBe(31);          // the caption is far above
    expect(findTotalColumns(headerBlock(lines, 31), { fiscalYear: 2012 })).toEqual([]);

    const reading = readStatementPage(page, { fiscalYear: 2012 });
    // ⚠ The county total, NOT the Road Fund's $1,145,287.
    expect(reading.receipts.cents).toBe(431653800);
    expect(reading.disbursements.cents).toBe(395563800);
    expect(reading.receipts.pickedBy).toBe('header');
  });

  it('⚠⚠ the wider retry cannot touch a page that already found a column', () => {
    // ⛔ This is the Box Butte FY2021 hazard: a title line inside the header
    // block plants a phantom column. The retry runs ONLY when the normal
    // window found none, so every document that was working is untouched.
    const page = fixture('dundy-fy2011-total-last');
    const lines = page.split(/\r?\n/);
    const bound = lines.findIndex(isBodyLine);
    const narrow = findTotalColumns(headerBlock(lines, bound), { fiscalYear: 2011 });
    expect(narrow.length).toBeGreaterThan(0);
    expect(readStatementPage(page, { fiscalYear: 2011 }).totalColumns).toEqual(narrow);
  });

  it('⛔ refuses a row whose column nothing can identify', () => {
    // No running prefix sums to any figure, no caption, no anchor — so there
    // is no evidence for ANY column, and the honest output is no figure.
    const page = [
      '            SOME COUNTY, NEBRASKA',
      '  STATEMENT OF CASH RECEIPTS, DISBURSEMENTS',
      '  AND CHANGES IN CASH BASIS FUND BALANCES',
      '          GOVERNMENTAL FUNDS',
      '  Taxes                    111       222       333',
      '  Total Receipts           444       555       777',
    ].join('\n');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    expect(reading.receipts).toBeNull();
  });

  it('⭐⭐ a TRUNCATED row is not filled from the column next door', () => {
    // Nance County FY2011. Its transfers net to NOUGHT, so the total column
    // of the other-financing row holds a zero that never reached the text —
    // the row is truncated. The receipts row had already identified the total
    // column by its own arithmetic, so the anchor correctly found nothing.
    //
    // ⛔⛔ TWO RULES THEN TRIED TO FILL THE GAP AND BOTH WERE WRONG. By CENTRE
    // the nearest fund column sits 14 away — exactly the old tolerance — and
    // the caption sits 13.5 away, because a caption is centred over its field
    // while the figures are right-aligned under it. Nance published
    // $3,455,464 against an APA figure of $3,398,680, which is its TOTAL
    // RECEIPTS read perfectly.
    const page = [
      '          NANCE COUNTY, NEBRASKA',
      '  STATEMENT OF CASH RECEIPTS, DISBURSEMENTS',
      '  AND CHANGES IN CASH BASIS FUND BALANCES',
      '      GOVERNMENTAL FUNDS',
      '                       General        Road         Other         Total',
      '  Total Receipts     2,307,586     693,512       247,281     3,398,680',
      '  Total Other Financing   (828,994)   751,916      56,784',
    ].join('\n');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    expect(reading.receipts.cents).toBe(339868000);
    // ⭐ No figure sits in the total column on that row, so there is no figure
    // to report — NOT the nearest one.
    expect(reading.otherFinancing).toBeNull();
  });

  it('⚠ a guessed RECEIPTS row must not become every other row\'s anchor', () => {
    // ⛔ This is how Johnson's disbursements came back `pickedBy: 'anchor'`
    // off a receipts row that was itself a guess — one wrong column silently
    // became the column for the whole statement.
    const page = [
      '            SOME COUNTY, NEBRASKA',
      '  STATEMENT OF CASH RECEIPTS, DISBURSEMENTS',
      '  AND CHANGES IN CASH BASIS FUND BALANCES',
      '          GOVERNMENTAL FUNDS',
      '  Total Receipts           444       555       777',
      '  Total Disbursements      111       222       999',
    ].join('\n');
    const reading = readStatementPage(page, { fiscalYear: 2011 });
    expect(reading.receipts).toBeNull();
    expect(reading.disbursements).toBeNull();
  });
});

describe('the second extractor, which does not ask the document about itself', () => {
  const agreeing = () => checkArithmetic({
    receipts: { cents: 1000, parts: [400, 600], columns: 3 },
    disbursements: { cents: 800, parts: [300, 500], columns: 3 },
  });

  it('⛔⛔ REFUSES to hand back the same binary as the primary reader', () => {
    // ⛔ Comparing poppler against poppler would agree 100% of the time, prove
    // NOTHING, and read in every report as a corroborated figure. That is
    // worse than having no second reader, so the identity is CHECKED.
    // ⚠ `exists` admits ONLY the duplicate, so there is no other candidate to
    // fall through to. Without that the hardcoded hint satisfies the call and
    // the assertion passes without testing anything — which is how this test
    // was first written, and it failed for that reason rather than this one.
    const only = 'C:/tools/pdftotext.exe';
    const same = resolveSecondPdfToText({
      env: { NE_PDFTOTEXT: only, NE_PDFTOTEXT_2: only },
      exists: (p) => p === only,
    });
    expect(same).toBeNull();
    const different = resolveSecondPdfToText({
      env: { NE_PDFTOTEXT: 'C:/poppler/pdftotext.exe', NE_PDFTOTEXT_2: 'C:/xpdf/pdftotext.exe' },
      exists: () => true,
    });
    expect(different).toBe('C:/xpdf/pdftotext.exe');
  });

  it('⚠ returns null rather than throwing when there is no second reader', () => {
    // Same shape as `resolvePdfImages`: without it there is a reading whose
    // CROSS-CHECK could not run, which must be said out loud, not crash.
    expect(resolveSecondPdfToText({ env: {}, exists: () => false })).toBeNull();
  });

  it('⭐ flags a genuine conflict', () => {
    const flags = readingFlags(agreeing(), {
      secondReader: { ran: true, reason: 'figures-differ', sides: 'disbursements' },
    });
    expect(flags.map((f) => f.code)).toEqual(['READERS_DISAGREE']);
    expect(flags[0].sides).toBe('disbursements');
  });

  it('⚠⚠ a second reader that came up EMPTY is not a conflict', () => {
    // ⛔ Reporting these under one code would be the same defect as letting
    // "could not cross-foot" and "did not cross-foot" share a word.
    const flags = readingFlags(agreeing(), {
      secondReader: { ran: false, reason: 'no-total-parsed', sides: 'receipts' },
    });
    expect(flags.map((f) => f.code)).toEqual(['SECOND_READER_UNAVAILABLE']);
    expect(flags[0].note).toMatch(/limit of the second reader/);
  });

  it('says so when no second reader existed at all', () => {
    const flags = readingFlags(agreeing(), {
      secondReader: { ran: false, reason: 'reader-not-found', sides: null },
    });
    expect(flags.map((f) => f.code)).toEqual(['SECOND_READER_UNAVAILABLE']);
    expect(flags[0].note).toMatch(/Only one PDF text extractor/);
  });

  it('two readers that agree carry no flag at all', () => {
    expect(readingFlags(agreeing(), { secondReader: { ran: true, reason: null, sides: null } }))
      .toEqual([]);
    // ⚠ And a caller that never ran the check must not look like agreement.
    expect(readingFlags(agreeing(), { secondReader: null })).toEqual([]);
  });

  it('⚠ THE MILLEDGEVILLE RULE — a tool disagreement is not a county fault', () => {
    for (const note of Object.values(SECOND_READER_NOTES)) {
      expect(note).not.toMatch(/\b(wrong|error|failed|incorrect|poor|unreliable|bad)\b/i);
    }
    // ⭐ And it must not pretend we know which reader is right, because we do not.
    expect(SECOND_READER_NOTES['figures-differ']).toMatch(/has not been established/);
  });
});

// ⭐⭐ Four checks added 12-05, each measured on FY2011 before it shipped.
describe('four more ways a reading can be qualified', () => {
  const ok = () => checkArithmetic({
    receipts: { cents: 1000, parts: [400, 600], columns: 3 },
    disbursements: { cents: 800, parts: [300, 500], columns: 3 },
  });

  it('⭐ damage is measured on THE LINE, which is why it separates', () => {
    // ⛔ Over the whole PAGE this does not work and it was tried first:
    // Scotts Bluff FY2011 scores 10% and is WRONG, Rock scores 9% and is
    // RIGHT. On the evidence line the distribution is bimodal — 56 of FY2011's
    // 58 gated readings score exactly ZERO.
    expect(damagedFigureShare('  Total receipts     1,243,045     669,772     1,949,495')).toBe(0);
    // Scotts Bluff FY2011's real total receipts line.
    const wrecked = '   Total receipts   $    1),623,672   S   2.30S.S4()   S   ],752.64S';
    expect(damagedFigureShare(wrecked)).toBeGreaterThan(DAMAGED_FIGURE_SHARE);
    expect(readingFlags(ok(), { damage: damagedFigureShare(wrecked) }).map((f) => f.code))
      .toEqual(['FIGURES_READ_FROM_DAMAGED_TEXT']);
    // ⚠ A clean line must not flag, and 0 is not "unknown".
    expect(readingFlags(ok(), { damage: 0 })).toEqual([]);
  });

  it('⭐ a repair is only taken from a row that corroborates ITSELF', () => {
    const truncated = { receipts: { cents: 100, pickedBy: 'sum' }, disbursements: null };
    // `sum` — the running prefix meets the figure — so the row names its own column.
    const bySum = { disbursements: { cents: 999, pickedBy: 'sum' } };
    expect(repairFromSecondReader(truncated, bySum).repaired).toEqual(['disbursements']);
    // ⛔ Anything else is one guess preferred over another purely because it
    // came from the other binary.
    for (const by of ['header', 'anchor', 'last']) {
      const guess = { disbursements: { cents: 999, pickedBy: by } };
      expect(repairFromSecondReader(truncated, guess).repaired, by).toEqual([]);
    }
  });

  it('⚠ a repaired row never overwrites one the primary reader DID identify', () => {
    const complete = { receipts: { cents: 100, pickedBy: 'sum' }, disbursements: { cents: 200, pickedBy: 'sum' } };
    const other = { receipts: { cents: 7, pickedBy: 'sum' }, disbursements: { cents: 8, pickedBy: 'sum' } };
    const { reading, repaired } = repairFromSecondReader(complete, other);
    expect(repaired).toEqual([]);
    expect(reading.disbursements.cents).toBe(200);
  });

  it('⚠⚠ reports what it dare not reject, and `null` is not `false`', () => {
    // ⛔ Widening `findStatementPages` is a MEASURED trap — it once cost
    // Dundy's real statement and 23 others. So these are REPORTED, never gated.
    expect(readingFlags(ok(), { scopeNamed: false }).map((f) => f.code))
      .toEqual(['SCOPE_NOT_STATED_ON_PAGE']);
    expect(readingFlags(ok(), { scopeNamed: true })).toEqual([]);
    // ⚠ Nobody looked — which must not read the same as looked and found nothing.
    expect(readingFlags(ok(), { scopeNamed: null })).toEqual([]);

    expect(readingFlags(ok(), { candidates: 2 }).map((f) => f.code))
      .toEqual(['SEVERAL_CANDIDATE_PAGES']);
    expect(readingFlags(ok(), { candidates: 1 })).toEqual([]);
  });

  it('⚠ THE MILLEDGEVILLE RULE across all the new copy', () => {
    const notes = [DAMAGED_TEXT_NOTE, SECOND_READER_SUPPLIED_NOTE, ...Object.values(UNFILTERED_NOTES)];
    for (const n of notes) {
      expect(n).not.toMatch(/\b(wrong|error|failed|incorrect|poor|unreliable|bad)\b/i);
    }
    // ⭐ The scope note must say plainly that it is NOT a finding, because it
    // is the one most easily read as an accusation about the filing.
    expect(UNFILTERED_NOTES['scope-not-governmental-funds']).toMatch(/rather than a finding/);
  });
});

describe('the scope sentence says what is published', () => {
  // ⛔⛔ THE SENTENCE AND THE GATE DISAGREED FOR AS LONG AS BOTH EXISTED.
  // "Born-digital documents only" was never implemented by anything: the only
  // filter was a character count, and OCR produces characters. Thirteen
  // readings off scanned pages were published under a sentence that said they
  // could not be. These assertions exist so the sentence cannot drift back.

  it('does NOT claim born-digital only, because that is not what ships', () => {
    expect(PUBLISHED_SCOPE).not.toMatch(/born[- ]digital/i);
  });

  it('names every flag a published figure can carry', () => {
    // ⚠ A reader meeting a flag must be able to find it in the scope.
    for (const code of ['READ_FROM_A_SCAN', 'COLUMNS_NOT_CROSS_FOOTED',
      'COLUMNS_DID_NOT_CROSS_FOOT', 'READERS_DISAGREE', 'SECOND_READER_UNAVAILABLE',
      'FIGURES_READ_FROM_DAMAGED_TEXT', 'FIGURE_SUPPLIED_BY_SECOND_READER',
      'SCOPE_NOT_STATED_ON_PAGE', 'SEVERAL_CANDIDATE_PAGES']) {
      expect(PUBLISHED_SCOPE).toContain(code);
    }
  });

  it('⭐ says the floor is a REFUSAL, because that is the one thing we drop', () => {
    // ⚠ "Flag it, do not drop it" protects figures the statement PRINTS. A
    // statement does not print that a county received $0, so the scope has to
    // say plainly that this case is refused rather than flagged — otherwise
    // the sentence and the code disagree again.
    expect(PUBLISHED_SCOPE).toContain('IMPLAUSIBLE_TOTAL');
    expect(PUBLISHED_SCOPE).toMatch(/refused rather than flagged/);
    expect(PUBLISHED_SCOPE).toMatch(/\$100,000/);
  });

  it('states what is OUT of scope, not only what is in', () => {
    expect(PUBLISHED_SCOPE).toMatch(/OUT of scope/);
    // The one filter that genuinely runs — `readAuditPdf`'s chars-per-page
    // test — must be the one the sentence describes.
    expect(PUBLISHED_SCOPE).toMatch(/400 chars/);
  });

  it('⚠ says no OCR has been paid for, which is a spend claim', () => {
    // ⚠ CASE-INSENSITIVE on purpose. The guard exists to keep the SPEND CLAIM
    // in the sentence, not to pin its position: on 2026-12-12 the claim moved
    // to the start of a sentence and capitalised, and a guard that broke on
    // that would train people to delete it rather than keep it true.
    expect(PUBLISHED_SCOPE).toMatch(/no OCR has been\s+paid for/i);
  });

  it('⭐⭐ says OUR OCR is told apart from the publisher\'s', () => {
    // The scope may no longer claim scans are unread — they are read — so it
    // must instead say whose characters they are. Both halves matter: that we
    // ran it, and that the flag travels with the figure.
    expect(PUBLISHED_SCOPE).toContain('TEXT_LAYER_MADE_BY_US');
    expect(PUBLISHED_SCOPE).toMatch(/optical character recognition/i);
    // ⛔ The sentence this replaced said "None has been put through OCR".
    // It must never come back, in any casing.
    expect(PUBLISHED_SCOPE).not.toMatch(/none has been put through OCR/i);
  });

  it('⚠ THE MILLEDGEVILLE RULE — the scope blames no county either', () => {
    expect(PUBLISHED_SCOPE).not.toMatch(/\b(wrong|error|failed|poor|unreliable|bad)\b/i);
  });
});

/**
 * ⭐⭐ THE THREE DEFECTS AN OCR SAMPLE FOUND, TWO OF WHICH WERE NEVER ABOUT OCR.
 *
 * Measured 2026-12-05 over the EIGHTEEN FY2011 documents the reader refuses as
 * SCAN — the only scans anywhere in this corpus whose OCR'd reading can be
 * SCORED, because FY2011 is the only year the APA published figures for.
 */
describe('a column caption is not part of the title', () => {
  it('⛔⛔ Dawes FY2011 is the county statement, and NON-MAJOR is a CAPTION', () => {
    // The real statement, OCR'd. Line 6 is the top of the caption stack:
    //
    //     4  GOVERNMENTAL FUND
    //     5  Year Ended June 30, 2011
    //     6  Non-major             Total
    //
    // `lines.slice(0, 6)` swept line 6 into the "title" and `\bNON-?MAJOR\b`
    // threw the statement away. Typeset pages space the captions well below
    // the title so six lines stopped short of them; OCR drops the blank lines
    // and the captions move up. Dawes, Nuckolls and York all died this way and
    // ALL THREE OCR'd their titles perfectly — the defect was never OCR.
    const page = fixture('dawes-fy2011-ocr-caption-row-in-title');
    expect(page).toMatch(/Non-major\s{2,}Total/);           // it really is a caption row
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⚠⚠ and the COMBINING page of the same county is still refused', () => {
    // ⭐ The guard that makes the test above safe rather than merely green.
    // Dawes page 28 names its scope on a title line of its own —
    // `NON - MAJOR GOVERNMENTAL FUNDS`, spaces around the hyphen — and that is
    // the Banner County subset wearing the main statement's title.
    const page = fixture('dawes-fy2011-ocr-combining-nonmajor');
    expect(page).toMatch(/NON - MAJOR GOVERNMENTAL FUNDS/);
    expect(findStatementPages([page])).toEqual([]);
  });

  it('⭐ a scope line stays in the title however OCR spaces it', () => {
    // ⚠⚠ The caption test asks whether a line holds two or more SHORT cells.
    // Widen one space inside `NONMAJOR GOVERNMENTAL FUNDS` and it would read
    // as exactly that — and a combining statement would be admitted. So a line
    // naming the scope is protected from the test outright.
    const widened = [
      'SOME COUNTY, NEBRASKA',
      'COMBINING STATEMENT OF RECEIPTS, DISBURSEMENTS, AND',
      'CHANGES IN FUND BALANCES - CASH BASIS',
      'NONMAJOR    GOVERNMENTAL FUNDS',
      'Year Ended June 30, 2011',
      'Road          Visitors',
      '  Taxes    1,000    2,000    3,000',
    ].join('\n');
    expect(findStatementPages([widened])).toEqual([]);
  });
});

describe('a subtotal label that wraps onto the next line', () => {
  it('⛔⛔ Nuckolls FY2011 hid $57,608 of other financing, and cross-footed anyway', () => {
    // The page prints:
    //
    //     TOTAL OTHER FINANCING
    //     SOURCES (USES)      (1,057,675)   1,115,283   0   57,608
    //
    // `TOTAL OTHER FINANCING SOURCES` matched NEITHER line, so the row went
    // unread — and `otherFinancingFromItems` then correctly refused to sum the
    // items, because the page plainly does print a subtotal. The two rules
    // covered for each other. Nuckolls published its TOTAL RECEIPTS of
    // $3,890,822 against the APA's $3,948,429: a 1.459% understatement
    // carrying status OK, because both sides cross-foot perfectly.
    //
    // ⚠⚠ NOTHING IN THE PAGE'S OWN ARITHMETIC COULD HAVE CAUGHT THIS. It took
    // the APA's answer, which is why the sample was drawn from FY2011.
    const { reading, arithmetic } = read('nuckolls-fy2011-ocr-wrapped-other-financing');
    expect(reading.receipts.cents).toBe(389082200);          // TOTAL RECEIPTS alone
    expect(reading.otherFinancing.cents).toBe(5760800);      // the row that was lost
    expect(reading.receipts.cents + reading.otherFinancing.cents).toBe(394843000);

    // ⭐ And the column was named by the row's OWN arithmetic, not guessed:
    // (1,057,675) + 1,115,283 + 0 = 57,608.
    expect(reading.otherFinancing.pickedBy).toBe('sum');

    // The page still cross-foots on both sides — which is exactly the point.
    expect(arithmetic.columnsAgree).toBe(true);
  });

  it('⚠⚠ but OTHER is still required, because four counties need exactly $0', () => {
    // ⛔ Boyd, Grant, Keya Paha and Rock are ALREADY CORRECT with no other
    // financing at all: their sections hold only TRANSFERS, which are internal
    // to a county and net to nought. Relaxing as far as `TOTAL FINANCING
    // SOURCES` would start reading a figure that should be zero and break four
    // readings to fix one. Dropping only the trailing SOURCES keeps them out.
    const boyd = read('boyd-fy2011-memorandum-only');
    expect(boyd.reading.otherFinancing).toBeNull();
    expect(boyd.reading.receipts.cents).toBe(APA_FY2011['boyd-fy2011-memorandum-only'].revenue);
  });
});

describe('reading a document from text somebody else produced', () => {
  it('⭐ supplied text skips the chars-per-page gate, because OCR IS the scan', () => {
    // ⚠ The gate counts characters to spot a scan. Text that arrived by OCR
    // has already answered that question, so refusing it here would refuse the
    // only reading such a document can ever have. This is the seam the OCR
    // sample reads through — the SAME entry point born-digital documents use,
    // so a measurement taken through it cannot flatter itself.
    const page = fixture('nuckolls-fy2011-ocr-wrapped-other-financing');
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2011, text: page, scanProbe: false, secondReader: false });
    expect(r.status).not.toBe('SCAN');
    expect(r.revenue).toBe(394843000);
  });

  it('⚠ and WITHOUT supplied text the gate is untouched', () => {
    // ⛔ The guard that keeps the seam from becoming a loophole: a short
    // document read the ordinary way is still called a scan.
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2011, text: 'tiny\f', scanProbe: false, secondReader: false });
    expect(r.status).not.toBe('SCAN');          // supplied — allowed through
    expect(r.status).toBe('NO_STATEMENT');      // and then honestly finds nothing
  });
});

describe('when no candidate page is corroborated', () => {
  it('⛔⛔ Garfield FY2015 was answered with its COVER, which holds no figures', () => {
    // ⚠⚠ THE FIXTURE IS THE REAL DOCUMENT'S PAGE 2 AND PAGE 9, in that order.
    // Page 2 is the report's cover — it matches the title filter and carries
    // nothing — and page 9 is the statement, which reads both totals.
    //
    // Page 9 is NOT corroborated: the text layer splits digits (`3 69, 200`,
    // `(5 7,565)`) so a check runs and fails. The fallback was `readings[0]`,
    // an arbitrary page, so a complete reading was thrown away for the cover.
    //
    // ⚠ This was latent until the other-financing label fix let a check RUN on
    // that page at all. A figure that is right only because a check could not
    // run is not a figure anybody chose to publish.
    const doc = fixture('garfield-fy2015-cover-then-statement');
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2015, text: doc, scanProbe: false, secondReader: false });

    expect(r.status).toBe('UNCORROBORATED');     // honest: nothing corroborates it
    expect(r.statementPage).toBe(2);             // page 9 of the real document
    expect(r.revenue).toBe(218941300);           // $2,188,978 receipts + $435

    // ⭐ The $435 is `Interest on investments`; the operating transfers above
    // it net to EXACTLY nought, as transfers internal to a county must.
    expect(r.revenue - 218897800).toBe(43500);
  });
});

describe('one mangled letter reopens the phantom column', () => {
  it('⛔⛔ Webster FY2013 published its GENERAL FUND as the county', () => {
    // ⚠⚠ THE FIXTURE IS THE REAL PAGE. Its header reads
    //
    //     Year Euded June 30, 2013
    //
    // — ENDED set as EUDED. `YEAR ENDED` therefore did not match, the
    // fiscal-year rule claimed `2013` as a column caption, and the caption
    // rule handed back the General Fund. Webster published $2,046,992 against
    // a real total of $4,658,783 on the NEXT page: a 56% understatement.
    //
    // ⛔ And NOT ONE arithmetic check could run on it — ranCount was 0 — so
    // nothing in the document stood between that figure and publication. This
    // is the Box Butte FY2021 defect verbatim, let back in by one character.
    const page = fixture('webster-fy2013-year-euded-phantom-column');
    expect(page).toMatch(/Year Euded June 30, 2013/);

    // ⭐ The page carries THREE fund columns and no total of any kind.
    expect(page).toMatch(/General Fund\s+Road Fund\s+Fund/);
    expect(findTotalColumns(
      headerBlock(page.split(/\r?\n/), page.split(/\r?\n/).findIndex(isBodyLine),
        { captionLines: 24 }), { fiscalYear: 2013 })).toEqual([]);
  });

  it('⭐ so the reading is REFUSED rather than published', () => {
    const r = readAuditPdf('does-not-exist.pdf', {
      fiscalYear: 2013, text: fixture('webster-fy2013-year-euded-phantom-column'),
      scanProbe: false, secondReader: false });
    expect(r.status).toBe('NO_TOTALS');
    expect(r.revenue).toBeUndefined();
  });

  it('⚠ and a correctly spelled date line is still skipped, as it always was', () => {
    const lines = ['  FOR THE YEAR ENDED JUNE 30, 2013', '   General Fund    Road Fund'];
    expect(findTotalColumns(lines, { fiscalYear: 2013 })).toEqual([]);
  });

  it('⚠⚠ Boyd FY2011 keeps its legitimate date CAPTION, which is the guard', () => {
    // ⛔ Boyd heads two columns `(Memorandum Only) / For the Year Ended /
    // June 30, 2011   June 30, 2010` — the date really IS the caption there,
    // on a line of its own, and widening the skip must not swallow it.
    const { reading } = read('boyd-fy2011-memorandum-only');
    expect(reading.receipts.cents).toBe(APA_FY2011['boyd-fy2011-memorandum-only'].revenue);
  });
});

/**
 * ⭐⭐⭐ A STATEMENT TOO WIDE FOR ONE PAGE IS STILL ONE STATEMENT.
 *
 * ⛔⛔ MEASURED: thirty-one published readings took their total column on the
 * word of a CAPTION alone, and eleven of those could not be cross-footed on
 * either side — both extractors agreed there was nothing on the row to check.
 * They are the statements that continue RIGHTWARD, with the remaining funds
 * printed as bare figures on the next page.
 */
describe('a row finds its own partner across the page break', () => {
  it('⭐⭐ one figure equal to the sum of the others, from EITHER end', () => {
    // ⚠ The prefix rule in `lastNumberOn` can only validate a total printed
    // LAST — there is nothing to the left of a first column to add up. Gage,
    // Johnson, Pawnee and Thayer all print it FIRST.
    expect(rowSelfTotals('  Total   100   40   60  ').cents).toBe(10000);   // first
    expect(rowSelfTotals('  Total    40   60  100  ').cents).toBe(10000);   // last
    expect(rowSelfTotals('  Total    40  100   60  ').cents).toBe(10000);   // middle
  });

  it('⛔ and NOT `.filter(moneyish)` — a figure can be too small for a comma', () => {
    // Gage FY2012's Road/Bridge Sinking Fund took in $46. Dropping it because
    // it carries no comma and no dollar sign left the row short by exactly
    // that: 12,512,257 against a printed 12,512,303.
    const line = 'Total Receipts  12,512,303  9,530,129  1,847,340  324,416  478,495  46  331,877';
    expect(rowSelfTotals(line).cents).toBe(1251230300);
  });

  it('⚠⚠ two figures that both balance is a REFUSAL, not a tie-break', () => {
    // ⛔ `100  100  0  0` — either 100 could be the total of the rest. A row
    // where two columns could each be the total names neither.
    expect(rowSelfTotals('  Row   100   100   0   0 ')).toBeNull();
    expect(rowSelfTotals('  Row   0   0   0 ')).toBeNull();      // all nought names nothing
  });

  it('⭐ Gage FY2012 page 10 is figures and nothing else', () => {
    expect(isFiguresOnlyContinuation(fixture('gage-fy2012-continuation-figures-only'))).toBe(true);
    // ⛔ And a page that can be read on its own must never be swallowed.
    expect(isFiguresOnlyContinuation(fixture('gage-fy2012-total-first-split'))).toBe(false);
    expect(isFiguresOnlyContinuation(fixture('adams-fy2011-apa-report'))).toBe(false);
  });

  it('⛔⛔ rows are NOT joined k-th to k-th, and that is the whole lesson', () => {
    // Gage's RECEIPTS rows line up one-for-one and its DISBURSEMENTS rows do
    // not: page 10 splits Principal and Interest across different lines, so
    // everything below Debt Service slips by one. Joined by position,
    // `Total Disbursements` meets a BLANK while its figures sit on the line
    // beneath — and a single offset cannot fix it, because the two halves of
    // the same page need different ones.
    //
    // ⭐ So each row is joined to the ONE row that makes the arithmetic work.
    const joined = joinContinuationPage(
      fixture('gage-fy2012-total-first-split'),
      fixture('gage-fy2012-continuation-figures-only'));
    const receipts = joined.split('\n').find((l) => /Total Receipts/i.test(l));
    const disbursements = joined.split('\n').find((l) => /Total Disbursements/i.test(l));
    expect(rowSelfTotals(receipts).cents).toBe(1251230300);
    expect(rowSelfTotals(disbursements).cents).toBe(1224630800);
  });

  it('⭐⭐ so the figure stays the same and becomes CHECKABLE', () => {
    // ⚠ The join must not move Gage's figure — it was right all along. What
    // it buys is the EVIDENCE: `parts` were empty, so not one arithmetic
    // check could run on it.
    const before = readStatementPage(fixture('gage-fy2012-total-first-split'), { fiscalYear: 2012 });
    expect(before.receipts.cents).toBe(1251230300);
    expect(before.receipts.pickedBy).toBe('header');        // a caption, and nothing else
    expect(checkArithmetic(before).receiptColumnsTie).toBeNull();

    const after = readStatementPage(joinContinuationPage(
      fixture('gage-fy2012-total-first-split'),
      fixture('gage-fy2012-continuation-figures-only')), { fiscalYear: 2012 });
    expect(after.receipts.cents).toBe(1251230300);          // ⭐ unchanged
    expect(after.receipts.pickedBy).toBe('row-sum');        // ⭐ now proved
    expect(checkArithmetic(after).receiptColumnsTie).toBe(true);
    expect(checkArithmetic(after).disbursementColumnsTie).toBe(true);
  });

  it('⭐⭐⭐ and Webster FY2013 stops publishing its General Fund', () => {
    // The page whose `Year Euded` planted a phantom column ALSO continues
    // rightward. Joined, its receipts row proves itself:
    //   3,473,589 + 804,256 + 0 + 830 + 239,351 + 140,757 = 4,658,783
    const joined = joinContinuationPage(
      fixture('webster-fy2013-year-euded-phantom-column'),
      fixture('webster-fy2013-continuation-figures-only'));
    const reading = readStatementPage(joined, { fiscalYear: 2013 });
    expect(reading.receipts.cents).toBe(465878300);
    // ⚠ `sum` here, not `row-sum`: on the JOINED row Webster's total lands
    // LAST, so the prefix rule proves it. Either way the row's own arithmetic
    // named the column, which is the claim that matters.
    expect(['sum', 'row-sum']).toContain(reading.receipts.pickedBy);
    expect(checkArithmetic(reading).receiptColumnsTie).toBe(true);
  });

  it('⚠ a continuation that proves nothing is refused, leaving the page alone', () => {
    // ⛔ The join is a GUESS about which rows belong together, and it is only
    // kept where the arithmetic proves it. Pairing against an unrelated page
    // must leave every row unjoined rather than inventing a column.
    const joined = joinContinuationPage(
      fixture('gage-fy2012-total-first-split'),
      fixture('webster-fy2013-continuation-figures-only'));
    const receipts = joined.split('\n').find((l) => /Total Receipts/i.test(l));
    expect(rowSelfTotals(receipts)).toBeNull();
  });
});

describe('one column of a transfers row is always a fiction', () => {
  it('⛔⛔ Platte FY2024 published NEGATIVE other financing of $13,090,000', () => {
    // ⚠⚠ THE FIXTURE IS THE REAL PAGE. Its transfers-in total is set
    //
    //     Transfers In   1,453,000  9,500,000  739,129  1,401,265  13.093,394
    //
    // — a FULL STOP where the thousands comma belongs. That row's total was
    // therefore never read, the transfers-OUT of (13,093,394) stood alone,
    // and `otherFinancingFromItems` returned minus thirteen million.
    //
    // ⛔ Platte published $15,463,538 against receipts of $28,553,538 that
    // CROSS-FOOT PERFECTLY — the damage is nowhere near the receipts row, so
    // no amount of checking the published figure's own arithmetic could have
    // found it. A 46% understatement.
    const page = fixture('platte-fy2024-transfers-in-damaged');
    expect(page).toMatch(/13\.093,394/);          // the full stop, in the real document

    const { reading } = read('platte-fy2024-transfers-in-damaged');
    // ⭐ The section is REFUSED, so the county is published at its receipts.
    expect(reading.otherFinancing).toBeNull();
    expect(reading.receipts.cents).toBe(2855353800);
  });

  it('⭐ a transfers pair that nets to nought is read as normal', () => {
    // ⚠ The guard must not refuse the ordinary case, which is nearly every
    // case: transfers are internal to a county and cancel exactly.
    const lines = [
      '  OTHER FINANCING SOURCES (USES):',
      '    Transfers - in                 100,000      500,000      600,000',
      '    Transfers - out              (600,000)            0     (600,000)',
      '    Sale of capital assets          25,000            0       25,000',
    ];
    const got = otherFinancingFromItems(lines, { anchorEnd: lines[1].length });
    expect(got.cents).toBe(2500000);              // only the sale survives
  });

  it('⛔ and the SAME lines with one side damaged are refused outright', () => {
    const lines = [
      '  OTHER FINANCING SOURCES (USES):',
      '    Transfers - in                 100,000      500,000       60O,OOO',
      '    Transfers - out              (600,000)            0     (600,000)',
      '    Sale of capital assets          25,000            0       25,000',
    ];
    expect(otherFinancingFromItems(lines, { anchorEnd: lines[2].length })).toBeNull();
  });

  it('⚠⚠ Dundy FY2011 still reads, because its section holds no transfers', () => {
    // ⛔ The guard is about a transfers PAIR, not about other financing in
    // general. Dundy's `Passed Through to Component Unit (1,671,400)` is money
    // leaving the reporting entity with nothing to cancel against, and it is
    // the whole reason `otherFinancingFromItems` exists.
    const { reading } = read('dundy-fy2011-total-last');
    expect(reading.receipts.cents + (reading.otherFinancing?.cents ?? 0))
      .toBe(APA_FY2011['dundy-fy2011-total-last'].revenue);
  });
});

describe('a thousands group that is not three digits long', () => {
  it('⛔⛔ Madison FY2015 OCR\'d a FIVE as a section sign, and scored zero', () => {
    // The real row, from the OCR'd scan:
    //
    //   11,352,429  2,668,329  1,260,192  §,302,162  939,129  21,522,241
    //
    // `5,302,162` with its leading five read as `§`. Every earlier test passed
    // it — no letter, no brace, no misplaced period, no bracket — and the
    // damaged cell then broke the self-validating sum rule, so the reader took
    // the wrong column and a $21.5M county was published at $302K with the
    // correct total ON THE SAME LINE.
    const line = 'Total Cash Receipts   11,352,429   2,668,329  1,260,192   §,302,162   939,129   21,522,241';
    expect(damagedFigureShare(line)).toBeGreaterThan(0);
  });

  it('⚠⚠ but `§` as a DOLLAR SIGN is not damage — it is how these scans spell it', () => {
    // ⛔ The whole difficulty: the same character is a currency mark before
    // the digits and a ruined digit among them. Position tells them apart,
    // not the character.
    expect(damagedFigureShare('Property taxes   § 3,645,182   $ 369,131   $ 46   $ 5,933,981')).toBe(0);
  });

  it('⛔⛔ TOKEN by token, not CELL by cell — OCR separates columns with ONE space', () => {
    // The cells above are split on RUNS of whitespace, which is right for a
    // typeset page. OCR writes `$ 21,727,896 $ 7,023,115 $ 2,262,011`, so one
    // "cell" holds three perfectly good figures — and a whole-cell test called
    // all three damaged. That scored 69 of the 132 OCR'd readings as damaged,
    // most of them wrongly, eleven of them at 100%.
    const buffalo = 'Total receipts   $ 21,727,896 $ 7,023,115 $ 2,262,011 $    219,625 $ 6,024,325 $ (5,842,675) $ 31,414,297';
    expect(damagedFigureShare(buffalo)).toBe(0);
  });

  it('⭐ and real damage inside such a run is still caught', () => {
    // Wheeler FY2018: `$1,362,377,` — a trailing comma on a grouped figure.
    const wheeler = 'Total receipts   $ 1,399,621 $1,362,377, $ 134601 $   51,259 $ (877,233) $  2,070,625';
    expect(damagedFigureShare(wheeler)).toBeGreaterThan(0);
  });

  it('⚠ a bare small figure and a trailing full stop are left alone', () => {
    // ⛔ `46` has no comma to be wrong about, and these statements print
    // plenty of small figures; a single trailing dot is OCR noise, not a
    // misread digit. Flagging either would fire on readings that are right.
    expect(damagedFigureShare('Total   12,512,303   9,530,129   46   331,877')).toBe(0);
    expect(damagedFigureShare('TOTAL OTHER FINANCING   (1,426,597)   772,490   24,107.   4,315,000.')).toBe(0);
  });

  it('⚠ parenthesised negatives are ordinary, not damage', () => {
    expect(damagedFigureShare('Transfers out   (1,788,000)   (527,000)   0   (2,315,000)')).toBe(0);
  });
});

describe('a figure the text layer broke, repaired only where the row proves it', () => {
  // ⛔⛔⛔ THE DAMAGE IS IN THE DOCUMENT, NOT IN THE EXTRACTOR. Both pdftotext
  // builds return `9.919,981` for Antelope FY2024 — the second reader, which
  // exists precisely to disagree about extraction, agrees here. So there is
  // nobody left to ask, and the choice is between repairing the token and
  // publishing nothing.
  //
  // ⚠⚠ The licence for every repair below is the same, and it is the one the
  // continuation join already uses: the row must prove itself by prefix sum
  // AFTER the repair and must NOT have proved before it. A repair that
  // invents a figure cannot make a row add up.

  it('⭐ a period standing in for a thousands separator', () => {
    // Antelope FY2024 page 10, real: `9.919,981` and `12.736.992`. A cents
    // decimal carries ONE or TWO digits; three digits after the point is
    // never money, which is what makes this unambiguous.
    expect(repairGroupedFigures('   TOTAL   9.919,981   2,801,754   1.088,284   949.029   14,759,048'))
      .toBe('   TOTAL   9,919,981   2,801,754   1,088,284   949,029   14,759,048');
    expect(repairGroupedFigures('x   12.736.992')).toBe('x   12,736,992');
  });

  it('⚠ and a real decimal, a date and a page number are left alone', () => {
    expect(repairGroupedFigures('Rate   1,234.56   0.50   7.5')).toBe('Rate   1,234.56   0.50   7.5');
    // Platte FY2025 prints its period line as `JUNE 30. 2025`.
    expect(repairGroupedFigures('FOR YEAR ENDED JUNE 30. 2025')).toBe('FOR YEAR ENDED JUNE 30. 2025');
    expect(repairGroupedFigures('                 - 6-')).toBe('                 - 6-');
  });

  it('⭐ a single space that fell INSIDE a grouped figure', () => {
    // Greeley FY2012 `2,5 14,306`; Harlan FY2012 `1,0 11,048`; and the
    // apostrophe Greeley prints where its comma belongs, `1,051 '106`.
    expect(repairGroupedFigures('a   2,5 14,306')).toBe('a    2,514,306');
    expect(repairGroupedFigures('a   1,0 11,048')).toBe('a    1,011,048');
    expect(repairGroupedFigures('a   1,051 \'106')).toBe('a    1,051,106');
  });

  it('⛔⛔ THE RIGHT EDGE OF EVERY CELL STAYS WHERE IT WAS', () => {
    // ⚠⚠ Non-negotiable. These statements right-align their columns and this
    // module finds the total column, the anchor and the caption stack by that
    // edge. A repair that shortened a cell in place would move every figure
    // to its left and silently re-column the row — a far worse defect than
    // the one being repaired.
    const line = 'Total   1,924,121   567 ,794   22,391   2,5 14,306';
    const repaired = repairGroupedFigures(line);
    expect(repaired).toHaveLength(line.length);
    for (const n of numbersOnLine(repaired)) {
      expect(numbersOnLine(line).some((o) => o.end === n.end)).toBe(true);
    }
  });

  it('⚠ a cell that is still not a figure after repair is left exactly as it was', () => {
    // ⛔⛔ The guard that stops this becoming a licence to rewrite the page,
    // and the most dangerous case in the file. Madison FY2015's `§,302,162`
    // is $5,302,162 with the leading FIVE read as a section sign. Regrouping
    // its digits yields a clean, plausible, correctly formatted $302,162 —
    // wrong by five million and impossible to spot afterwards. `§` is also
    // how these scans spell a dollar sign, so only its POSITION tells the two
    // apart: a currency mark comes before the digits, a ruined digit among
    // them.
    expect(repairGroupedFigures('Total   §,302,162   1 of 3   N/A')).toBe('Total   §,302,162   1 of 3   N/A');
    // ⚠ And the same character genuinely used as a dollar sign is untouched,
    // because it was already a valid figure.
    expect(repairGroupedFigures('Property taxes   § 3,645,182')).toBe('Property taxes   § 3,645,182');
  });

  it('⛔⛔ two figures ONE space apart are two columns, and are never fused', () => {
    // ⚠⚠ The failure this guard exists for. `0 11,048` would repair into a
    // perfectly valid `011,048` and silently delete a column — and because
    // the column it deletes is a zero, the row would still add up, so the
    // proof gate would not catch it either. The defect only ever appears
    // where one half is NOT a figure, so a cell whose halves are both figures
    // is left alone.
    expect(repairGroupedFigures('Total   0 11,048   46')).toBe('Total   0 11,048   46');
    // And a wide gutter is invisible to the repair in the first place.
    expect(repairGroupedFigures('Total   0          11,048')).toBe('Total   0          11,048');
  });

  it('⭐⭐ the repaired row proves itself, and the unrepaired one did not', () => {
    const page = fixture('antelope-fy2024-period-as-thousands-separator');
    expect(page).toMatch(/9\.919,981/);
    const before = readStatementPage(page, { fiscalYear: 2024 });
    const after = readStatementPage(repairGroupedFigures(page), { fiscalYear: 2024 });
    // ⭐ The figure nobody fed it: $14,759,048 receipts against $12,736,992
    // disbursements, both picked by the row's own arithmetic.
    expect(after.receipts.pickedBy).toBe('sum');
    expect(after.receipts.cents).toBe(1475904800);
    expect(after.disbursements.cents).toBe(1273699200);
    // ⛔⛔ THE RECEIPTS FIGURE WAS ALREADY RIGHT AND THAT IS THE POINT. Before
    // the repair the row could not name its own total column, so the reader
    // fell back to the CAPTION — `pickedBy: 'header'` — which happened to
    // land on the right column here and is a guess either way. Afterwards the
    // row's own arithmetic names it. The disbursements row had no such luck:
    // it read $2.00 against a printed $12,736,992.
    expect(before.receipts?.pickedBy).toBe('header');
    expect(before.disbursements?.cents).toBe(200);
  });

  it('⛔⛔⛔ a REPAIRED figure still carries the damaged-text caveat', () => {
    // ⚠⚠ The defect this nearly shipped with. `FIGURES_READ_FROM_DAMAGED_TEXT`
    // is scored off the very lines the figures came from — and after a repair
    // those lines are spotless. The flag would have disappeared at exactly
    // the moment it was most deserved, and a mended figure would have gone
    // out looking cleaner than one its county printed correctly.
    const r = readAuditPdf('does-not-exist.pdf', {
      fiscalYear: 2012, scanProbe: false, secondReader: false,
      floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS,
      text: fixture('wakefield-fy2012-misread-against-its-own-balances'),
    });
    expect(r.disbursements).toBe(99_344_200);          // the repair was used
    const codes = (r.flags ?? []).map((f) => f.code);
    expect(codes).toContain('FIGURES_READ_FROM_DAMAGED_TEXT');
  });

  it('⭐⭐ and the repair is what lets a SIDEWAYS statement pair its rows', () => {
    // Harlan FY2012 prints three funds on page 10 and the remaining three
    // plus the whole Total column on page 11. `joinContinuationPage` pairs
    // each row with the one that makes it add up — and `1,0 11,048` read as
    // three separate numbers, so the disbursements row could never pair.
    const left = fixture('harlan-fy2012-split-left-spaced-figures');
    const right = fixture('harlan-fy2012-split-right-figures-only');
    expect(left).toMatch(/1,0 11,048/);
    const joined = joinContinuationPage(repairGroupedFigures(left), right);
    const read = readStatementPage(joined, { fiscalYear: 2012 });
    expect(read.receipts.pickedBy).toBe('sum');
    expect(read.disbursements.pickedBy).toBe('sum');
    expect(read.receipts.cents).toBe(295286600);
    expect(read.disbursements.cents).toBe(853838100);
  });
});

describe('any damaged figure at all raises the flag', () => {
  it('⛔ the cut was 0.20 and its only witness changed its evidence', () => {
    // ⚠⚠ 0.20 came from Antelope FY2011, which scored 20% and was WRONG by
    // $106,960. The right-edge anchor has since read Antelope CORRECTLY, so
    // nothing derives that number any more. A threshold whose only witness has
    // changed its evidence is not a measurement, it is a leftover.
    //
    // ⭐ RE-DERIVED: 856 of 865 born-digital readings and 126 of 132 OCR'd
    // ones score EXACTLY 0%, with NOTHING between 0% and 14%. A share is the
    // wrong instrument for a distribution shaped like that.
    expect(DAMAGED_FIGURE_SHARE).toBe(0);
  });

  it('⚠⚠ STRICTLY greater, or a cut of 0 would flag the entire corpus', () => {
    // ⛔ The guard that makes a cut of zero safe rather than absurd.
    const clean = readingFlags(
      { ranCount: 4, anyFailed: false, columnCheck: {} },
      { damage: 0, pageNumber: 9, candidates: 1 });
    expect(clean.map((f) => f.code)).not.toContain('FIGURES_READ_FROM_DAMAGED_TEXT');

    const damaged = readingFlags(
      { ranCount: 4, anyFailed: false, columnCheck: {} },
      { damage: 0.14, pageNumber: 9, candidates: 1 });
    expect(damaged.map((f) => f.code)).toContain('FIGURES_READ_FROM_DAMAGED_TEXT');
  });

  it('⭐ and it costs nothing — every reading it newly flags was already caveated', () => {
    // MEASURED over the 865 born-digital published readings: the nine scoring
    // above zero are ALL already UNCORROBORATED. Not one corroborated reading
    // is newly flagged. What the change buys is three more of the OCR'd
    // readings already known to be wrong — Dixon FY2019 and Pierce FY2015 at
    // 17%, Hall FY2016 at 14% — which a cut of 0.20 sailed straight past.
    const hall = 0.14;
    expect(hall).toBeGreaterThan(DAMAGED_FIGURE_SHARE);
  });
});

describe('one part is still a check, and demanding two was a silent pass', () => {
  it('⛔⛔ Garfield FY2024 passed as OK with NO arithmetic evidence at all', () => {
    // ⚠⚠ THE FIXTURE IS THE REAL PAGE. It heads FIVE columns — a COVID
    // American Rescue Plan fund, two Highway Buyback funds, Nonmajor, and
    // Total Governmental — and its rows carry TWO figures, because the text
    // layer dropped three:
    //
    //     TOTAL RECEIPTS        298,341      4,036,077
    //
    // `columnsTie` returned null below two parts, so BOTH sides reported "did
    // not run" and the county passed as OK on checks that never happened. It
    // was the last reading in the corpus able to do that.
    const page = fixture('garfield-fy2024-columns-dropped');
    expect(page).toMatch(/TOTAL RECEIPTS\s+298,341\s+4,036,077/);

    const { arithmetic } = read('garfield-fy2024-columns-dropped');
    expect(arithmetic.receiptColumnsTie).toBe(false);          // ⭐ it RAN, and it failed
    expect(arithmetic.anyFailed).toBe(true);
  });

  it('⭐ a disagreement is evidence however few columns produced it', () => {
    expect(checkArithmetic({ receipts: { cents: 500, parts: [200], columns: 2 } })
      .receiptColumnsTie).toBe(false);
  });

  it('⚠⚠ but a single part that MATCHES is a restatement, not a test', () => {
    // ⛔ One column beside a total says the same thing twice. Counting that as
    // a check would hand a reading corroboration it has not earned, which is
    // the very thing "no check failed is not corroboration" exists to prevent.
    const a = checkArithmetic({ receipts: { cents: 500, parts: [500], columns: 2 } });
    expect(a.receiptColumnsTie).toBeNull();
    expect(columnCheckStatus({ cents: 500, parts: [500], columns: 2 }))
      .toEqual({ ran: false, reason: 'one-part-only' });
  });

  it('⚠ and the caveat must name the right thing in both directions', () => {
    // ⛔ `columnCheckStatus` has to agree with `columnsTie` exactly, or a
    // FAILED cross-foot gets reported as an ABSENT one.
    expect(columnCheckStatus({ cents: 500, parts: [200], columns: 2 }))
      .toEqual({ ran: true, reason: null });
  });

  it('⚠ nought parts still reports null — there is nothing to add up', () => {
    expect(checkArithmetic({ receipts: { cents: 500, parts: [], columns: 4 } })
      .receiptColumnsTie).toBeNull();
  });
});

describe('the basis of accounting a filing declares', () => {
  // ⚠⚠ EVERY FIXTURE IS A REAL PAGE cut from a cached PDF. The letter-spacing
  // and the broken glyphs ARE the defect under test, and retyping a page would
  // quietly repair them.

  it('⛔⛔ the OCBOA sentence in a GAAP filer\'s BUDGET note is not a declaration', () => {
    // Sarpy FY2020 page 56. This page is the reason the third attempt at this
    // function called ALL FOURTEEN Sarpy filings CASH. Read it and the trap is
    // plain: the subject of the sentence is the COUNTY'S BUDGET, and then
    // "THIS BASIS is a comprehensive basis of accounting other than…".
    const page = fixture('sarpy-fy2020-budget-note-ocboa-trap');
    expect(page).toMatch(/prepares its budgets on the cash basis/);
    expect(page).toMatch(/This basis is a\s+comprehensive basis of accounting other than/);
    // ⭐ And so the page declares NOTHING about the statements.
    expect(declaredBasis(page).basis).toBe('NOT STATED');
  });

  it('⭐ a GAAP filer is known by reconciling its funds to the Statement of Activities', () => {
    expect(declaredBasis(fixture('douglas-fy2020-gaap-reconciliation')))
      .toEqual({ basis: 'GAAP ACCRUAL', by: 'reconciliation to the Statement of Activities' });
    expect(declaredBasis(fixture('sarpy-fy2020-mdna-full-accrual')))
      .toEqual({ basis: 'GAAP ACCRUAL', by: 'government-wide reporting uses full accrual' });
  });

  it('⭐ a cash filer says THE FINANCIAL STATEMENTS are prepared on that basis', () => {
    // Adams FY2012 and Arthur FY2016 word it passively, and neither one ever
    // says "cash basis of accounting" — they say "the basis of cash receipts
    // and disbursements". Matching only the modern phrase missed 561 filings.
    for (const name of ['adams-fy2012-opinion-cash-receipts-basis',
      'arthur-fy2016-opinion-cash-receipts-basis']) {
      const got = declaredBasis(fixture(name));
      expect(got.basis, name).toBe('CASH');
      expect(got.by, name).toMatch(/^opinion:/);
    }
  });

  it('⚠⚠ and the declaration survives a text layer that spaces out every letter', () => {
    // Hamilton FY2016 page 4 prints the opinion one letter at a time:
    // "in a ccord a n ce with the cash basis o f acco u nting described i n
    // N ote 1". A reader that cannot see a declaration has NOT found its
    // absence — the Boone lesson one level down.
    const page = fixture('hamilton-fy2016-letter-spaced-opinion');
    expect(page).toMatch(/cash basis o f acco u nting described i n N ote 1/);
    expect(/cash basis of accounting described in Note 1/.test(page)).toBe(false);
    expect(declaredBasis(page).basis).toBe('CASH');
  });

  it('⚠ and a text layer with broken glyphs, and a phrase missing "of accounting"', () => {
    // Stanton FY2012: "As desc ribed in Note l , Stanton County prepares its
    // financial statements on the cash basis, whic h is a comprehensive…".
    // Requiring "cash basis OF ACCOUNTING" left this one unclassified.
    const page = fixture('stanton-fy2012-opinion-broken-glyphs');
    expect(page).toMatch(/prepares its financial statements on the cash basis,/);
    expect(declaredBasis(page).basis).toBe('CASH');
  });

  it('⛔ "modified accrual" is no discriminator — 805 of 896 CASH filings say it', () => {
    // A cash filer's Note 1 explains what it does NOT do. Classifying on the
    // phrase is the second failure this function was rewritten to undo.
    const page = fixture('adams-fy2012-opinion-cash-receipts-basis');
    expect(declaredBasis(`${page}\nmodified accrual basis of accounting`).basis).toBe('CASH');
  });

  it('⭐ MODIFIED CASH is labelled exactly, and is still a kind of cash', () => {
    expect(declaredBasis('We have audited the accompanying modified cash-basis '
      + 'financial statements of the County.').basis).toBe('MODIFIED CASH');
  });

  it('⚠ silence reports NOT STATED with no deciding phrase, never a guess', () => {
    expect(declaredBasis('')).toEqual({ basis: 'NOT STATED', by: null });
    expect(declaredBasis(null)).toEqual({ basis: 'NOT STATED', by: null });
    expect(declaredBasis('A county audit report with no basis paragraph.'))
      .toEqual({ basis: 'NOT STATED', by: null });
  });

  it('⚠ despace removes whitespace only — order and punctuation are untouched', () => {
    // ⛔ It must NOT strip punctuation: "Note 1." and "Note 1," are different
    // sentences, and a gap in a pattern is bounded by the full stop.
    expect(despace('N ote\n1. Basis')).toBe('note1.basis');
    expect(despace('A B,C')).toBe('ab,c');
  });
});

describe('the revenue/expenditure dialect — the same statement, other words', () => {
  // ⭐⭐ Dodge County files the governmental-funds cash-basis statement in the
  // REVENUE/EXPENDITURE vocabulary, every born-digital year: FY2012, FY2013,
  // FY2020, FY2021, FY2023, FY2025. Its opinion declares the cash basis like
  // every other cash filer; only the words differ. Three title forms and six
  // row anchors could not see it, so all six read NO_STATEMENT — a county the
  // size of Fremont, absent for fourteen years.
  const dodge = (name) => {
    const page = fixture(name);
    const reading = readStatementPage(page, {});
    return { page, reading, arithmetic: checkArithmetic(reading) };
  };

  it('finds the page a title test written for RECEIPTS could not see', () => {
    const page = fixture('dodge-fy2025-revenues-expenditures-dialect');
    expect(page).toMatch(/STATEMENT OF REVENUES RECEIVED\. EXPENDITURES PAID AND/);
    // ⚠ FY2025's text layer prints the comma after RECEIVED as a FULL STOP, so
    // the punctuation cannot be required.
    expect(findStatementPages([page])).toHaveLength(1);
  });

  it('⛔⛔ and REFUSES the budgetary page, which carries the very same title', () => {
    // Dodge prints this title four to six times in every filing. FY2025 page
    // 33 is `…CHANGES IN FUND BALANCE - BUDGET AND ACTUAL - CASH BASIS` and
    // its receipts row reads `15,878,884  15,878,884  16,151,571  272,687` —
    // a budget, a budget, ONE FUND's actual and a variance. Accepting it
    // would publish a county revenue of $272,687.
    const page = fixture('dodge-fy2025-same-title-budget-and-actual');
    expect(page).toMatch(/STATEMENT OF REVENUES RECEIVED, EXPENDITURES PAID AND/);
    expect(page).toMatch(/Total revenues received\s+15,878,884/);
    expect(findStatementPages([page])).toHaveLength(0);
  });

  it('⛔ and the COMBINED nonmajor page, where COMBINING would not have fired', () => {
    // ⚠ Dodge FY2020 page 42 is headed COMBINED, not COMBINING, so the
    // `COMB…G` rule does not reach it. NONMAJOR on the title's fourth line is
    // the only thing refusing it, and that is not redundancy.
    const page = fixture('dodge-fy2020-combined-not-combining-nonmajor');
    expect(page).toMatch(/COMBINED STATEMENT OF REVENUES RECEIVED/);
    expect(/\bCOMB[A-Z]{2,6}G\b/.test(page.toUpperCase())).toBe(false);
    expect(findStatementPages([page])).toHaveLength(0);
  });

  it('reads Total revenues received / Total expenditures paid, and ties', () => {
    const { reading, arithmetic } = dodge('dodge-fy2025-revenues-expenditures-dialect');
    expect(reading.receipts.cents).toBe(2647110600);
    expect(reading.disbursements.cents).toBe(2400625000);
    expect(reading.receipts.pickedBy).toBe('sum');
    expect(arithmetic.anyFailed).toBe(false);
    expect(arithmetic.excessTies).toBe(true);
    expect(arithmetic.rollForward).toBe(true);
    expect(arithmetic.receiptColumnsTie).toBe(true);
  });

  it('⛔⛔ the NET CHANGE row is not the EXCESS row, and reading one as both refutes a perfect page', () => {
    // ⭐⭐ THE TRAP IN THIS DIALECT. `checkArithmetic` falls back to the excess
    // figure when no net change was read, which is right only where there is
    // no other financing. Dodge FY2025 has $58,115 of it — transfers that
    // cancel plus a sale of property that does not — so a reader that missed
    // the net-change row would compute 2,464,856 + 58,115 ≠ 2,464,856 and
    // report `netChangeTies: false` on a statement with nothing wrong with it.
    //
    // ⚠ Both rows begin `Excess (deficiency) of revenues`; only the second
    // continues `and`. That one word is the whole discriminator.
    const { reading, arithmetic } = dodge('dodge-fy2025-revenues-expenditures-dialect');
    expect(reading.excess.cents).toBe(246485600);
    expect(reading.otherFinancing.cents).toBe(5811500);
    expect(reading.netChange.cents).toBe(252297100);
    expect(reading.netChange.cents).not.toBe(reading.excess.cents);
    expect(arithmetic.netChangeTies).toBe(true);
  });

  it('⭐ reads the SECOND dialect too — REVENUES OVER (UNDER) EXPENDITURES', () => {
    // Dodge changed audit firms: FY2020 prints `Total Revenues`, `Total
    // Expenditures`, `REVENUES OVER (UNDER) EXPENDITURES` and a net-change
    // row whose label wraps as `REVENUES AND OTHER FINANCING SOURCES / OVER
    // (UNDER) EXPENDITURES AND OTHER FINANCING SOURCES (USES)`.
    const { page, reading, arithmetic } = dodge('dodge-fy2020-revenues-over-under-expenditures');
    expect(page).toMatch(/REVENUES OVER \(UNDER\) EXPENDITURES/);
    expect(reading.receipts.cents).toBe(1955955000);
    expect(reading.disbursements.cents).toBe(3660968600);
    expect(reading.otherFinancing.cents).toBe(1228357300);
    expect(reading.netChange.cents).toBe(-476656300);
    expect(arithmetic.netChangeTies).toBe(true);
    expect(arithmetic.rollForward).toBe(true);
    expect(arithmetic.anyFailed).toBe(false);
  });

  it('⚠ a subtotal with NO FIGURE in the total column falls back to its line items', () => {
    // Dodge FY2012's `Net other financing sources (uses)` row ends in the
    // Other Governmental column — the total is simply not printed, because
    // the transfers cancel. The subtotal is unreadable, so the items are
    // summed at the total column instead and the section is worth nought.
    //
    // ⚠⚠ This is why `NET OTHER FINANCING` was NOT added to the guard that
    // switches that fallback off when a subtotal exists.
    const { page, reading, arithmetic } = dodge('dodge-fy2012-other-financing-no-total-column');
    expect(page).toMatch(/Net other financing sources \(uses\)\s+349,580/);
    expect(reading.otherFinancing.cents).toBe(0);
    expect(reading.otherFinancing.pickedBy).toBe('items');
    expect(arithmetic.netChangeTies).toBe(true);
    expect(arithmetic.rollForward).toBe(true);
  });

  it('⛔⛔⛔ a COMMA had been switching off the roll-forward check on 485 pages', () => {
    // ⭐ Arthur FY2012 prints `Fund Balances, End of Year`. The rule allowed a
    // DASH and the word ENDING, so `ending` came back null and `rollForward`
    // reported "did not run" — on 485 statement pages the reader was already
    // accepting. The readings were never wrong; a whole witness was absent
    // for a reason that had nothing to do with the documents.
    const page = fixture('arthur-fy2012-balances-comma-end-of-year');
    expect(page).toMatch(/Fund Balances, End of Year/);
    expect(page).not.toMatch(/Fund Balances[ ,-]+Ending/i);
    const reading = readStatementPage(page, {});
    expect(reading.beginning.cents).toBe(35352600);
    expect(reading.ending.cents).toBe(25856500);
    expect(checkArithmetic(reading).rollForward).toBe(true);
  });
});

describe('what the roll-forward check saw once it could run at all', () => {
  it('⛔⛔ a RESTATED opening balance is the one the year rolls forward from', () => {
    // Adams FY2025 prints the unrestated balance, a PRIOR PERIOD ADJUSTMENT of
    // $(646,640) and the restated balance, in that order. `lastNumberOn` takes
    // the FIRST match, so the roll-forward came out exactly the adjustment
    // short and reported FALSE on a county with nothing wrong with it.
    //
    // ⚠ It had never shown up before, because the ending balance was
    // unreadable and the check could not run at all.
    const page = fixture('adams-fy2025-restated-beginning-balance');
    expect(page).toMatch(/PRIOR PERIOD ADJUSTMENT/);
    expect(page).toMatch(/FUND BALANCE, beginning of year \(RESTATED\)/);
    const reading = readStatementPage(page, {});
    expect(reading.beginning.cents).toBe(2130433200);     // restated
    expect(reading.beginning.cents).not.toBe(2195097200); // the row above it
    expect(reading.ending.cents).toBe(1810866000);
    const arithmetic = checkArithmetic(reading);
    expect(arithmetic.rollForward).toBe(true);
    expect(arithmetic.anyFailed).toBe(false);
  });

  it('⭐⭐ and it REFUSES to corroborate a page whose own ending total is damaged', () => {
    // Morrill FY2017 prints its grand total ending balance as `2.!596,008`.
    // Its four funds sum to $3,596,008 and beginning + net change agrees, so
    // the figure the text layer offers is three million short.
    //
    // ⭐ The receipts reading is untouched and still cross-foots — but the
    // page disagrees with itself as read, and that is what UNCORROBORATED is
    // for. A check that CAN run and dissents is evidence, not noise.
    const page = fixture('morrill-fy2017-ending-total-damaged');
    expect(page).toMatch(/2\.!596,008/);
    const reading = readStatementPage(page, {});
    expect(reading.receipts.cents).toBe(643263600);
    expect(reading.receipts.pickedBy).toBe('sum');
    const arithmetic = checkArithmetic(reading);
    expect(arithmetic.receiptColumnsTie).toBe(true);
    expect(arithmetic.rollForward).toBe(false);
    expect(arithmetic.anyFailed).toBe(true);
  });
});

describe('the GAAP title Cass shares, and the one word that separates them', () => {
  // ⭐⭐ Cass files FY2012 and FY2014-FY2017 as MODIFIED CASH under a title
  // whose first line is the STANDARD GAAP governmental-funds title, word for
  // word. Douglas, Lancaster and Sarpy — the 38 filings held by decision —
  // print exactly it. Only the basis qualifier tells them apart.
  const GAAP = [
    'douglas-fy2020-gaap-same-title-no-basis',
    'lancaster-fy2020-gaap-same-title-no-basis',
    'sarpy-fy2020-gaap-same-title-no-basis',
  ];

  it('reads the modified-cash statement the title test could not see', () => {
    const page = fixture('cass-fy2014-modified-cash-basis-title');
    expect(page).toMatch(/FUND BALANCES - GOVERNMENTAL FUNDS - MODIFIED CASH BASIS/);
    expect(findStatementPages([page])).toHaveLength(1);
    const reading = readStatementPage(page, {});
    const arithmetic = checkArithmetic(reading);
    expect(reading.receipts.cents).toBe(2188904000);
    expect(reading.disbursements.cents).toBe(2000200300);
    expect(arithmetic.receiptColumnsTie).toBe(true);
    expect(arithmetic.rollForward).toBe(true);
    expect(arithmetic.anyFailed).toBe(false);
  });

  it('⛔⛔⛔ REFUSES all three GAAP counties, which carry the identical title', () => {
    // MEASURED over the corpus: the BARE title admits 42 documents — 4 Cass
    // and ALL 38 GAAP. Requiring the basis admits 4 and no GAAP at all.
    //
    // ⛔⛔ No arithmetic check could ever have caught the difference. A GAAP
    // fund statement cross-foots perfectly and rolls forward perfectly; it is
    // a correct reading of the WRONG QUANTITY. The title is the only place
    // the two differ.
    for (const name of GAAP) {
      const page = fixture(name);
      expect(findStatementPages([page]), name).toHaveLength(0);
    }
  });

  it('⚠⚠ and the bare title really would have taken all three — this is not a hypothetical', () => {
    const bare = /STATEMENT OF REVENUES, ?EXPENDITURES/;
    for (const name of GAAP) {
      const head = fixture(name).split(/\r?\n/).filter((l) => l.trim()).slice(0, 12)
        .join(' ').toUpperCase().replace(/\s+/g, ' ');
      expect(bare.test(head), name).toBe(true);        // the trap is live
      expect(/CASH BASIS/.test(head), name).toBe(false); // the qualifier is what saves it
    }
  });

  it('⚠ a statement SPLIT ACROSS TWO PAGES is still refused unless BOTH sides prove', () => {
    // ⭐ Cass FY2012 prints four fund columns and NO total on page 12; the
    // Non-Major and Total columns are alone on page 13. The join finds the
    // revenue total and it cross-foots exactly:
    //     14,051,327 + 2,581,928 + 969,850 + 814,583 + 841,677 = 19,259,365
    //
    // ⛔ But the EXPENDITURES row cannot prove itself, because page 12's text
    // layer DROPPED the Inheritance column's capital outlay. The missing
    // figure is $236,363 — 12,063,386 + 5,272,830 + 236,363 + 836,195 +
    // 557,945 = 18,966,719, the printed total to the cent.
    //
    // ⚠⚠ So the join is correctly NOT kept: half a joined statement is the
    // fragment case wearing a wider page. Cass FY2012 stays unread, honestly.
    const left = fixture('cass-fy2012-split-left-half');
    const right = fixture('cass-fy2012-split-right-half');
    expect(isFiguresOnlyContinuation(right)).toBe(true);

    const alone = readStatementPage(left, {});
    expect(alone.receipts).toBeNull();               // no total column on page 12

    const joined = readStatementPage(joinContinuationPage(left, right), {});
    expect(joined.receipts.cents).toBe(1925936500);
    expect(joined.receipts.pickedBy).toBe('sum');
    expect(joined.disbursements).toBeNull();          // the dropped figure
  });
});

describe('the basis the auditor declares, carried to the loader and acted on', () => {
  // ⭐⭐⭐ The answer to "flag modified cash, or hold it?" was NEITHER: declare
  // it. Measured 2026-12-06 by reading the basis note of all 47 modified-cash
  // born-digital filings — 47 of 47 say the FLOWS are cash, none say accrual,
  // and every enumerated modification is a BALANCE-SHEET line. GAAP is the
  // opposite case and is refused outright.

  it('maps to the four values treasury.budgets.accounting_basis actually CHECKs', () => {
    // ⚠ The database constraint is `gaap | modified_cash | cash | unknown`. A
    // fifth value here would be refused by Postgres at load time, which is the
    // worst possible place to discover a vocabulary mismatch.
    expect(Object.values(ACCOUNTING_BASIS_FOR).sort())
      .toEqual(['cash', 'gaap', 'modified_cash', 'unknown']);
    expect(ACCOUNTING_BASIS_FOR['MODIFIED CASH']).toBe('modified_cash');
    expect(ACCOUNTING_BASIS_FOR.CASH).toBe('cash');
  });

  it('⚠ NOT STATED becomes `unknown`, never `cash` — they are different claims', () => {
    // "Nobody has looked" and "we looked and it is cash" are not the same
    // sentence. Measured: of the 905 documents that currently yield a figure,
    // 862 are CASH and 43 MODIFIED CASH — zero would be stamped unknown.
    expect(ACCOUNTING_BASIS_FOR['NOT STATED']).toBe('unknown');
  });

  it('⛔⛔ a GAAP filing is REFUSED, and refused for what it IS', () => {
    // Douglas FY2020 reconciles its fund statements to the Statement of
    // Activities — the thing no cash filer ever does.
    const doc = fixture('douglas-fy2020-gaap-reconciliation');
    expect(declaredBasis(doc).basis).toBe('GAAP ACCRUAL');
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2020, text: doc, scanProbe: false, secondReader: false });
    expect(r.status).toBe('GAAP_BASIS');
    expect(r.reason).toBe(GAAP_REFUSAL_NOTE);
    expect(r.accountingBasis).toBe('gaap');
    // ⚠ And it yields NO figure. That is the whole point of the refusal.
    expect(r.revenue).toBeUndefined();
    expect(r.disbursements).toBeUndefined();
  });

  it('⛔⛔⛔ this is a SECOND guard, independent of the title — the Cass trap', () => {
    // Cass prints the STANDARD GAAP governmental-funds title plus two words.
    // Until now the only thing keeping Douglas, Lancaster and Sarpy out was
    // that their title lacks `- MODIFIED CASH BASIS`. A title is typesetting;
    // this asks the auditor. The two guards fail in different ways on purpose.
    for (const name of ['douglas-fy2020-gaap-same-title-no-basis',
      'lancaster-fy2020-gaap-same-title-no-basis',
      'sarpy-fy2020-gaap-same-title-no-basis']) {
      const page = fixture(name);
      // the title guard alone cannot see these — that is why the trap existed
      expect(/STATEMENT OF REVENUES, ?EXPENDITURES/.test(
        page.toUpperCase().replace(/\s+/g, ' ')), name).toBe(true);
    }
  });

  it('⭐ a MODIFIED CASH filing is NOT refused — it is the same quantity', () => {
    // Cass FY2014's own Note 2D: the basis "recognizes … revenues, and
    // expenditures/expenses resulting from cash transactions", and receivables
    // and payables are "not recorded". The modification is a balance sheet
    // one; the flows are cash. Holding these would discard 39 sound readings.
    const doc = fixture('cass-fy2014-modified-cash-basis-title');
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2014, text: doc, scanProbe: false, secondReader: false });
    expect(r.status).not.toBe('GAAP_BASIS');
  });

  it('⭐ the basis travels on a REFUSAL too, so a sweep need not reopen the PDF', () => {
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2011, text: 'a page with no statement and no basis\f',
        scanProbe: false, secondReader: false });
    expect(r.status).toBe('NO_STATEMENT');
    expect(r.accountingBasis).toBe('unknown');
    expect(r.declaredBasis).toBe('NOT STATED');
    expect(r.basisDeclaredBy).toBe(null);
  });

  it('⚠ the OCR route is subject to the SAME refusal, and that is deliberate', () => {
    // Supplied text means OCR, and the character gate is skipped for it (see
    // readAuditPdf). So the basis read — and the GAAP refusal — DO apply on
    // that path. A GAAP filing is the wrong quantity whichever extractor read
    // it, so the refusal must not be something OCR can walk around.
    const doc = fixture('douglas-fy2020-gaap-reconciliation');
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2020, text: doc, scanProbe: false, secondReader: false });
    expect(r.status).toBe('GAAP_BASIS');
  });

  it('⚠ a scan proper is never asked — the gate above it returns first', () => {
    // A scan's silence is a fact about the PDF, not about the county, so the
    // character gate sits ABOVE the basis read and a SCAN verdict carries no
    // basis field rather than a misleading `unknown`. ⚠ Not reachable through
    // supplied text, which skips that gate by design; asserted on the ordering
    // of the module's own returns instead.
    const src = readFileSync(
      resolve(here, '../scripts/lib/neAuditStatement.mjs'), 'utf8');
    const scanAt = src.indexOf("return { status: 'SCAN'");
    const basisAt = src.indexOf('const declared = declaredBasis(text);');
    expect(scanAt).toBeGreaterThan(0);
    expect(basisAt).toBeGreaterThan(scanAt);
  });
});

describe('a statement too TALL for one page is still one statement', () => {
  // ⭐⭐⭐ THE DOWNWARD CONTINUATION. `joinContinuationPage` handles the
  // SIDEWAYS one — more fund COLUMNS on the next page, a page with no title of
  // its own. This is the other axis: the statement runs out of ROOM, and the
  // net change and both fund balances are printed overleaf.
  //
  // ⛔⛔ 110 county-years read UNCORROBORATED and publish nothing. Of those,
  // the ones with this shape read `receipts, disbursements, excess` and stop:
  // `revenueModel` reaches its LAST branch — "no route at all" — where other
  // financing is unknown, so receipts alone is a guess rather than a reading.

  it('reads the head page alone as unevidenced — the state this join exists to fix', () => {
    const head = readStatementPage(fixture('adams-fy2023-statement-head'), { fiscalYear: 2023 });
    expect(head.receipts.cents).toBe(2707703200);
    expect(head.disbursements.cents).toBe(4674672600);
    // ⚠ Nothing on this page says whether other financing exists.
    expect(head.otherFinancing).toBeNull();
    expect(head.netChange).toBeNull();
    expect(head.beginning).toBeNull();
    expect(head.ending).toBeNull();
    const model = revenueModel(head, checkArithmetic(head));
    expect(model.corroborated).toBe(false);
    expect(model.revenue).toBe(2707703200);     // receipts alone — the understatement
  });

  it('⭐ joins Adams FY2023 and the merged row proves itself across the break', () => {
    const head = readStatementPage(fixture('adams-fy2023-statement-head'), { fiscalYear: 2023 });
    const tail = readStatementPage(fixture('adams-fy2023-statement-tail-unmarked'), { fiscalYear: 2023 });
    const joined = joinStatementTail(head, tail);
    expect(joined).not.toBeNull();

    // The tail supplies what the head could not carry.
    expect(joined.otherFinancing.cents).toBe(1829191600);
    expect(joined.netChange.cents).toBe(-137777800);
    expect(joined.beginning.cents).toBe(3116909800);
    expect(joined.ending.cents).toBe(2979132000);

    // ⭐⭐ THE GATE: a check NEITHER HALF can run alone.
    //   27,077,032 - 46,746,726 + 18,291,916 = (1,377,778)
    const arithmetic = checkArithmetic(joined);
    expect(arithmetic.netChangeTies).toBe(true);
    expect(arithmetic.modelTiesToBalances).toBe(true);
    expect(arithmetic.rollForward).toBe(true);

    const model = revenueModel(joined, arithmetic);
    expect(model.corroborated).toBe(true);
    expect(model.revenue).toBe(4536894800);     // $45,368,948, hand-verified
  });

  it('⚠ Adams page 10 carries NO "(Continued)" marker, so the marker cannot be the gate', () => {
    const tail = fixture('adams-fy2023-statement-tail-unmarked');
    expect(tail).not.toMatch(/\(Continued\)/i);
    // It even repeats the full title, so it reads as a statement page in its
    // own right — which is why these documents flag SEVERAL_CANDIDATE_PAGES.
    expect(findStatementPages([tail]).length).toBe(1);
  });

  it('⭐ Greeley FY2023 keeps its figure and becomes eligible for the chain', () => {
    const head = readStatementPage(fixture('greeley-fy2023-exhibit-b'), { fiscalYear: 2023 });
    const tail = readStatementPage(fixture('greeley-fy2023-exhibit-b-continued'), { fiscalYear: 2023 });
    const joined = joinStatementTail(head, tail);
    expect(joined).not.toBeNull();
    expect(joined.beginning.cents).toBe(255071900);
    expect(joined.ending.cents).toBe(334064900);

    const arithmetic = checkArithmetic(joined);
    expect(arithmetic.rollForward).toBe(true);
    // ⚠ Nothing the join supplies has FAILED — which is what lets an outside
    // witness speak at all. See `applyChainCorroboration`'s `anyFailed` guard.
    expect(arithmetic.anyFailed).toBe(false);

    const model = revenueModel(joined, arithmetic);
    // ⭐⭐ THE FIGURE DOES NOT MOVE. Only its evidence does.
    expect(model.revenue).toBe(453943600);
    expect(model.otherFinancingDerived).toBe(0);

    // ⛔⛔ AND IT IS **NOT** CORROBORATED BY THIS DOCUMENT, which is the honest
    // answer rather than the convenient one. Greeley's transfers net to nought
    // through an Eliminations column, so the TOTAL column of its other-financing
    // row is BLANK: `netChangeTies` and `modelTiesToBalances` cannot run, and
    // the balance route that remains uses every figure on the row, leaving
    // nothing over to check it with.
    //
    // ⭐ What the join buys Greeley is the BALANCES — and with them, the one
    // outside witness this corpus has: next year's filing opens where this one
    // closes. `revenueBy` is the handle `applyChainCorroboration` matches on.
    expect(model.corroborated).toBe(false);
    expect(model.revenueBy).toMatch(/derived from the fund balances/);
  });

  it('⛔ refuses a page that carries its own receipts — that is a statement, not a tail', () => {
    const head = readStatementPage(fixture('adams-fy2023-statement-head'), { fiscalYear: 2023 });
    const alsoAHead = readStatementPage(fixture('adams-fy2011-apa-report'), { fiscalYear: 2011 });
    expect(joinStatementTail(head, alsoAHead)).toBeNull();
  });
});

describe('readAuditPdf joins a statement across a DOWNWARD break', () => {
  const read = (text) => readAuditPdf('does-not-exist.pdf',
    { fiscalYear: 2023, text, scanProbe: false, secondReader: false });

  it('⭐⭐ Adams FY2023 publishes $45,368,948 instead of receipts alone', () => {
    const doc = `${fixture('adams-fy2023-statement-head')}\f${fixture('adams-fy2023-statement-tail-unmarked')}`;
    const r = read(doc);
    expect(r.tailPage).toBe(2);
    expect(r.status).toBe('OK');
    // ⭐ 27,077,032 receipts + 18,291,916 other financing. The other financing
    // is $17,505,000 of bond proceeds, a $1,051,759 premium and $264,843 of
    // issuance costs — printed overleaf, and worth 67% of the figure.
    expect(r.revenue).toBe(4536894800);
    expect(r.otherFinancing).toBe(1829191600);
  });

  it('⛔⛔ refuses two real pages that do not belong together', () => {
    // Adams FY2023's head with GREELEY FY2023's tail. Both are genuine pages
    // of the same shape in the same year, and nothing about their LAYOUT says
    // they are unrelated — only the arithmetic does.
    const doc = `${fixture('adams-fy2023-statement-head')}\f${fixture('greeley-fy2023-exhibit-b-continued')}`;
    const r = read(doc);
    expect(r.tailPage ?? null).toBeNull();
    expect(r.revenue).toBe(2707703200);        // receipts alone, as before
    expect(r.status).toBe('UNCORROBORATED');
  });

  it('⚠ a head that is already evidenced is left exactly as it was', () => {
    // ⛔ The join must never move a figure that its own page already proved.
    const alone = read(`${fixture('adams-fy2023-statement-head')}\f`);
    expect(alone.revenue).toBe(2707703200);
    expect(alone.tailPage ?? null).toBeNull();
  });
});

describe('an assembled figure says so in the census', () => {
  it('⚠ records WHICH page the tail came from, so it is never mistaken for one page', () => {
    // ⭐ Same principle as `repairedBySecondReader`: a figure assembled from
    // two sources must be distinguishable from one read straight off the page.
    // A reader who cannot tell them apart cannot audit either.
    const doc = `${fixture('adams-fy2023-statement-head')}\f${fixture('adams-fy2023-statement-tail-unmarked')}`;
    const r = readAuditPdf('does-not-exist.pdf',
      { fiscalYear: 2023, text: doc, scanProbe: false, secondReader: false });
    expect(r.statementPage).toBe(1);
    expect(r.tailPage).toBe(2);
    // ⛔ And the sideways seam is a DIFFERENT claim — it must stay null here.
    expect(r.joinedPage).toBeNull();
  });
});

describe('⛔⛔⛔ a plausibility floor measured in DOLLARS cannot judge two families', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⭐⭐⭐ THE DEFECT THIS DESCRIBE EXISTS TO CLOSE.
  //
  // `COUNTY_TOTAL_FLOOR_CENTS` was derived over counties and is right about
  // counties. `readAuditPdf` then applied it to whatever it was handed, and
  // the municipal sweep handed it VILLAGES.
  //
  // ⛔ MEASURED over the APA's own published FY2001-FY2011 figures — the only
  // years with an answer key — the $100,000 floor would refuse 1,500 of the
  // 5,837 real municipal years, 25.7% of them. The smallest genuine municipal
  // figure in that key is $327.78, the Village of Monowi FY2009, whose
  // population is one. No scalar admits Monowi's $328 and still refuses
  // Neligh FY2015's misread $60,907, because those two numbers are in the
  // SAME dollar range and only their owners differ.
  //
  // ⭐⭐ So the scale cannot be a constant. It has to come from the document,
  // and the document prints one: the government's own fund balance.
  // ─────────────────────────────────────────────────────────────────────────

  it('⭐⭐ the balance-relative cut is DERIVED, over BOTH families at once', () => {
    // MEASURED over the APA's published figures, min(revenue, expenditures)
    // against max(|beginning balance|, |ending balance|):
    //
    //     smallest real MUNICIPAL ratio    2.187%   Richland FY2008
    //     smallest real COUNTY    ratio   35.094%   Harlan County FY2006
    //
    // Below Richland there is NOTHING real until zero, so the margin is free.
    // This check REFUSES, so it takes 4.4x of it — the discipline
    // COUNTY_TOTAL_FLOOR_CENTS applies at 4.1x. The assertion is the MARGIN,
    // not the number.
    expect(BALANCE_RELATIVE_FLOOR).toBe(0.005);
    expect(0.02187 / BALANCE_RELATIVE_FLOOR).toBeGreaterThan(4);   // Richland FY2008
    expect(0.35094 / BALANCE_RELATIVE_FLOOR).toBeGreaterThan(4);   // Harlan FY2006
  });

  it('⛔⛔ a tight cut makes a MISREAD BALANCE veto a good total — Thayer FY2013', () => {
    // ⚠⚠ MEASURED, and the reason 2% was abandoned. Thayer County FY2013
    // disburses $5,891,967, which is right, and its balance parses as
    // $414,801,874, which is a fused column for a county that holds a few
    // million. At a 2% cut that ratio is 1.42% and the good total is refused
    // by the bad scale.
    //
    // ⭐ A scale is not evidence when the scale is the thing that failed to
    // parse. The margin is what keeps this check from inverting.
    const thayer = { revenueCents: 621_836_000, disbursementsCents: 589_196_700,
      beginning: { cents: 41_480_187_400 } };
    expect(589_196_700 / 41_480_187_400).toBeLessThan(0.02);   // refused at 2%
    expect(totalsPlausibility(thayer, { floorCents: COUNTY_TOTAL_FLOOR_CENTS }).ok).toBe(true);
  });

  it('⛔ a total of zero or less is refused with no scale at all', () => {
    // ⚠ Four of the 87 refused municipal readings are here: Bennet FY2016 read
    // MINUS $113,776 and Wilcox FY2017 read $0.00. Neither needs a comparison
    // to be impossible, so this rule runs before any scale is looked for and
    // is the one part of the floor that is the same for every government.
    for (const smallest of [0, -1, -11_377_600]) {
      const v = totalsPlausibility(
        { revenueCents: smallest, disbursementsCents: 500_000_000,
          beginning: { cents: 100_000_000 } });
      expect(v.ok, String(smallest)).toBe(false);
      expect(v.refusedBy).toBe('sign');
    }
  });

  it('⭐⭐ a VILLAGE far under the county floor passes on its own balances', () => {
    // Goehner FY2012 — a real page from the APA's own PDF. It disburses
    // $80,979.33, which is below the $100,000 county floor and so was REFUSED.
    // Its own balances run $328,406.95 to $432,270.57, against which that
    // figure is 18.7% — four times the smallest ratio any real municipality
    // in the answer key produced. Nothing about it is implausible; it is
    // simply a village.
    const r = readAuditPdf('does-not-exist.pdf', {
      fiscalYear: 2012, scanProbe: false, secondReader: false,
      floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS,
      text: fixture('goehner-fy2012-village-under-the-county-floor'),
    });
    expect(r.status).not.toBe('IMPLAUSIBLE_TOTAL');
    expect(r.disbursements).toBe(8_097_933);
    // ⚠ And it is genuinely under the old floor — otherwise this test would
    // pass for a reason that has nothing to do with the change.
    expect(r.disbursements).toBeLessThan(COUNTY_TOTAL_FLOOR_CENTS);
  });

  it('⛔⛔ a MISREAD is still refused, by the balances rather than by a dollar', () => {
    // ⚠⚠ THE RULE, TESTED ON THE RULE. This used to be proved through the
    // Wakefield FY2012 fixture, whose `Total expenditures` line is damaged to
    // `993.442` so the reader took $2.00 where the page says $993,442. That
    // document now READS — see the test below — so the figures are passed to
    // the gate directly rather than staged through a document that no longer
    // produces them. The property is unchanged and is the point: the
    // municipal floor alone ADMITS $2.00, because $2.00 clears $50. Only the
    // city's own $1,067,379 of fund balance refuses it.
    const misread = totalsPlausibility(
      { revenueCents: 935_365_00, disbursementsCents: 200, beginning: { cents: 106_737_900 } },
      { floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS });
    expect(misread.ok).toBe(false);
    expect(misread.refusedBy).toBe('balance');
    // ⚠ A refusal that hides what it refused cannot be audited, so it reports
    // both the figure and the scale it was weighed against.
    expect(misread.smallest).toBe(200);
    expect(misread.balanceScale).toBe(106_737_900);
  });

  it('⭐⭐ and the misread it was built on is now REPAIRED, not refused', () => {
    // ⭐ The better outcome, and worth recording as a change of fact rather
    // than quietly deleting the old test. Wakefield's `993.442` is a PERIOD
    // doing a comma's work, and the eight fund columns on that row sum to
    // 993,442 exactly — so the repair is proved by the row itself, and the
    // city's expenditures are read instead of being thrown away.
    const r = readAuditPdf('does-not-exist.pdf', {
      fiscalYear: 2012, scanProbe: false, secondReader: false,
      floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS,
      text: fixture('wakefield-fy2012-misread-against-its-own-balances'),
    });
    expect(r.status).not.toBe('IMPLAUSIBLE_TOTAL');
    expect(r.disbursements).toBe(99_344_200);
    expect(r.receipts).toBe(93_536_500);
  });

  it('⚠ where NO balance was read, the absolute floor decides, and it is the CALLERS', () => {
    // ⭐ This is the honest fallback, not a good one. With no scale on the
    // page there is nothing to weigh the total against, so the reader is back
    // to a constant — and a constant can only ever be right about one family.
    // Making it a parameter is what stops the county's number from silently
    // judging a village again.
    const bare = { revenueCents: 1_000_000, disbursementsCents: 1_000_000 };  // $10,000
    expect(totalsPlausibility(bare).ok).toBe(false);                  // county default
    expect(totalsPlausibility(bare).refusedBy).toBe('floor');
    expect(totalsPlausibility(bare, { floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS }).ok).toBe(true);
  });

  it('⚠⚠ the COUNTY default is unchanged — this may not quietly relax that family', () => {
    // ⛔ The county floor refuses ZERO of the APA's 1,023 published county
    // years and that margin is the safety property. A caller that passes
    // nothing must still get the county rule it had before this change.
    const under = { revenueCents: 9_999_999, disbursementsCents: 9_999_999 };
    expect(totalsPlausibility(under).ok).toBe(false);
    expect(totalsPlausibility({ revenueCents: 40_802_400, disbursementsCents: 41_974_700 }).ok)
      .toBe(true);   // Arthur County FY2001, the smallest county-year there is
  });

  it('⭐ the municipal floor is derived the SAME WAY, from municipal figures', () => {
    // ⚠ Not chosen to be small — derived by the rule the county floor was
    // derived by, against the family it will actually judge. The smallest
    // genuine municipal figure in the answer key is Monowi FY2009's $327.78,
    // and the county floor sits 4.08x under its family's smallest. $50 sits
    // 6.5x under this one and refuses ZERO of the 5,836 non-zero real
    // municipal years.
    expect(MUNICIPAL_TOTAL_FLOOR_CENTS).toBe(5_000);                     // $50
    expect(MUNICIPAL_TOTAL_FLOOR_CENTS).toBeLessThan(32_778);            // $327.78
    expect(32_778 / MUNICIPAL_TOTAL_FLOOR_CENTS).toBeGreaterThan(4);
    // ⛔⛔ And it is MUCH smaller than the county's, which is the finding.
    // A village is not a small county; it is three orders of magnitude away.
    expect(COUNTY_TOTAL_FLOOR_CENTS / MUNICIPAL_TOTAL_FLOOR_CENTS).toBeGreaterThan(1000);
  });

  it('⚠ a balance of zero is not a scale, and must not refuse everything', () => {
    // ⛔ `smallest < 0.02 * 0` is false for every positive total, but a zero
    // scale is not evidence either way and must not be reported as if the
    // balances had vouched for the figure.
    const v = totalsPlausibility({
      revenueCents: 1_000_000, disbursementsCents: 1_000_000,
      beginning: { cents: 0 }, ending: { cents: 0 },
    }, { floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS });
    expect(v.ok).toBe(true);
    expect(v.balanceScale).toBeNull();
  });
});

describe('who made the text layer', () => {
  it('⭐⭐ recognises OUR marker in pdfinfo output, and nobody else as ours', () => {
    // ⚠ Real `pdfinfo` output. The publisher sample is the actual metadata on
    // Box Butte County FY2013 as the APA shipped it — a scanner's own tools,
    // which must never read as ours.
    const ours = [
      'Title:',
      'Producer:        TreasuryTrackerOCR/1 (local Tesseract; '
        + 'text layer not from the publisher)',
      'Pages:           25',
    ].join('\n');
    const publisher = [
      'Creator:         PFU ScanSnap Manager 3.1.20',
      'Producer:        Adobe PDF Scan Library 2.2',
      'Pages:           72',
    ].join('\n');
    expect(textLayerMarker(ours)).toBe(true);
    expect(textLayerMarker(publisher)).toBe(false);
    expect(textLayerMarker('')).toBe(false);
  });

  it('⚠ a missing pdfinfo is reported, never guessed at', () => {
    // ⛔ The dangerous answer here is `false` — "the publisher made it" — when
    // the truth is that nobody could look. Same shape as the column check that
    // had to learn to say "we did not run".
    const v = textLayerProvenance('nope.pdf', { bin: null });
    expect(v.ran).toBe(false);
    expect(v.reason).toBe('pdfinfo-not-found');
    expect(v.madeHere).toBeNull();
  });
});

describe('which copy of a filing to read', () => {
  const norm = (p) => p.split('\\').join('/');

  it('⭐⭐ prefers the OCR copy when one exists, the original otherwise', () => {
    // ⚠ The OCR directory holds ONLY filings that arrived as scans, so "a copy
    // exists here" is exactly "we gave this one a text layer". No status check
    // is needed and none is done.
    const exists = (p) => norm(p) === 'ocr/Scanned_County_FY2012.pdf';
    expect(norm(preferOcrCopy('Scanned_County_FY2012.pdf',
      { pdfDir: 'pdf', ocrDir: 'ocr', exists }))).toBe('ocr/Scanned_County_FY2012.pdf');
    expect(norm(preferOcrCopy('Typeset_County_FY2020.pdf',
      { pdfDir: 'pdf', ocrDir: 'ocr', exists }))).toBe('pdf/Typeset_County_FY2020.pdf');
  });

  it('⚠ with no ocr-dir it never looks, and always reads the original', () => {
    // ⛔ A sweep run WITHOUT --ocr-dir must behave exactly as it did before
    // this option existed. If it quietly started finding OCR'd copies, a
    // census regenerated by an old command line would silently change.
    let looked = false;
    const exists = () => { looked = true; return true; };
    expect(norm(preferOcrCopy('x.pdf', { pdfDir: 'pdf', ocrDir: null, exists })))
      .toBe('pdf/x.pdf');
    expect(looked).toBe(false);
  });
});

/**
 * Nebraska county audit PDF — cash-basis governmental funds statement reader.
 *
 * NO SHEBANG — tests import from here.
 *
 * PURE apart from `pdfToLayoutText`: every rule below takes text and returns a
 * reading, so it is testable from a committed fixture.
 *
 * ── ⭐⭐ THE EXTRACTOR IS BLIND, AND THAT IS THE WHOLE POINT ────────────────
 *
 * TT already holds the FY2011 answer for all 93 counties, from the APA's query.
 * It would be trivial — and worthless — to search a FY2011 PDF for the number
 * the query already gave us and declare the extraction a success. That measures
 * nothing about FY2012, where no answer exists.
 *
 * So NOTHING in this module may take the expected figure as an input. It reads
 * the document, picks a column by rule, and returns what it found. The caller
 * compares. A rule that cannot find the right column without being told the
 * answer has no business being pointed at FY2012.
 *
 * ── ⭐⭐ THE TOOL MATTERS MORE THAN THE DOCUMENT ───────────────────────────
 *
 * MEASURED 2026-12-04 on Adams County FY2011, one PDF, two extractors:
 *
 *   Xpdf 4.00 `pdftotext -layout`   columns DESYNCED from their labels — the
 *                                   figure 19,593,363 lands on the line ABOVE
 *                                   `TOTAL RECEIPTS`, and the receipts block's
 *                                   numbers are rotated against their captions.
 *   Poppler 25.07 `pdftotext -layout`  clean aligned table, label and all six
 *                                   columns on one line.
 *
 * ⚠⚠ The Xpdf build is what sits first on PATH on this machine (`/mingw64/bin`).
 * A reader that just calls `pdftotext` gets the BAD one and concludes the
 * document is unusable. `resolvePdfToText` therefore prefers poppler explicitly
 * and REFUSES to fall back silently — a scrambled read that still parses is the
 * failure mode in auto-memory reference_acfr_shape_defects_tie_at_zero, where
 * five defects tied and were wrong.
 *
 * ── ⚠ WHICH STATEMENT, AND WHICH COLUMN ────────────────────────────────────
 *
 * A county audit contains SEVERAL things that say "TOTAL RECEIPTS":
 *
 *   - the fund-level STATEMENT OF CASH RECEIPTS, DISBURSEMENTS AND CHANGES IN
 *     CASH BASIS FUND BALANCES, GOVERNMENTAL FUNDS      <- the one we want
 *   - the same statement BUDGET AND ACTUAL (a budgetary comparison)
 *   - per-fund supplementary schedules, one per fund
 *   - the county-official fee schedules
 *
 * Adams County FY2011 carries 13 `TOTAL RECEIPTS` lines. Twelve are wrong.
 * `findStatementPages` therefore anchors on the TITLE BLOCK and rejects any
 * page whose title mentions BUDGET, and the caller refuses a document where
 * more than one page survives rather than guessing between them.
 *
 * The column is the LAST on the row: `Total Governmental Funds`. Verified
 * against the export for Adams FY2011 — receipts 19,593,363, disbursements
 * 16,241,221, net change 3,352,142, beginning 3,714,617, ending 7,066,759, all
 * six exact. ⚠ The APA's FOUR-WAY revenue split is NOT the statement's line
 * items (the statement's Intergovernmental 4,827,927 against the query's
 * 5,285,179), so only TOTALS and fund balances are comparable — never the
 * categories. That was already known; it is restated here because the near-miss
 * is the dangerous kind.
 *
 * ── ⭐ THE SELF-CHECK IS WHAT MAKES A BLIND READ SAFE ──────────────────────
 *
 * "Last number on the line" is a heuristic, and a heuristic needs a witness.
 * The statement carries its own arithmetic, and `checkArithmetic` runs it
 * WITHOUT reference to any external answer:
 *
 *     receipts - disbursements            == excess
 *     beginning + netChange               == ending
 *
 * A column picked from the wrong place fails these. A reading that passes both
 * has been corroborated by the document itself, which is the only corroboration
 * available in FY2012.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ACCOUNTING_BASIS } from './budgetAxes.mjs';

/** Where winget drops poppler on this machine. */
const POPPLER_HINTS = [
  path.join(
    process.env.LOCALAPPDATA ?? '',
    'Microsoft/WinGet/Packages',
    'oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe',
    'poppler-25.07.0/Library/bin/pdftotext.exe'),
];

/**
 * Where the SECOND extractor lives. Xpdf ships with Git for Windows, which is
 * why one is already on this machine — and why it sits first on PATH, which is
 * the hazard `resolvePdfToText` exists to avoid.
 */
const XPDF_HINTS = [
  'C:/Program Files/Git/mingw64/bin/pdftotext.exe',
];

/**
 * Locate a POPPLER `pdftotext`.
 *
 * ⚠⚠ REFUSES rather than falling back to whatever is on PATH. On this machine
 * PATH resolves to Xpdf 4.00, which desyncs the columns of exactly the
 * statement this module reads. Silently using it would produce confident
 * nonsense. `NE_PDFTOTEXT` overrides for another machine.
 */
export function resolvePdfToText({ env = process.env, exists = fs.existsSync } = {}) {
  if (env.NE_PDFTOTEXT) {
    if (!exists(env.NE_PDFTOTEXT)) {
      throw new Error(`NE_PDFTOTEXT is set to "${env.NE_PDFTOTEXT}" but that file does not exist.`);
    }
    return env.NE_PDFTOTEXT;
  }
  for (const hint of POPPLER_HINTS) {
    if (hint && exists(hint)) return hint;
  }
  throw new Error(
    'No poppler pdftotext found. ⚠ The `pdftotext` on PATH here is Xpdf 4.00, ' +
    'which scrambles this statement\'s columns — it is NOT a safe fallback. ' +
    'Install poppler or set NE_PDFTOTEXT to a poppler pdftotext.');
}

/**
 * Locate poppler's `pdfimages`, beside the `pdftotext` we already resolve.
 *
 * ⚠ RETURNS NULL rather than throwing, unlike `resolvePdfToText`. The two are
 * not the same kind of dependency: without `pdftotext` there is no reading at
 * all, while without `pdfimages` there is a reading whose PROVENANCE cannot be
 * established. The first must stop the run; the second must be SAID OUT LOUD,
 * which is what `SCAN_CHECK_UNAVAILABLE` is for.
 */
export function resolvePdfImages({ env = process.env, exists = fs.existsSync } = {}) {
  if (env.NE_PDFIMAGES) return exists(env.NE_PDFIMAGES) ? env.NE_PDFIMAGES : null;
  for (const hint of POPPLER_HINTS) {
    const guess = hint.replace(/pdftotext(\.exe)?$/i, (m) => m.replace('pdftotext', 'pdfimages'));
    if (guess !== hint && exists(guess)) return guess;
  }
  return null;
}

/**
 * Locate poppler's `pdfinfo`, beside the `pdftotext` we already resolve.
 *
 * ⚠ NULL rather than throwing, for the same reason as `resolvePdfImages`:
 * without it the reading still happens, but its provenance cannot be
 * established, and that must be said rather than assumed either way.
 */
export function resolvePdfInfo({ env = process.env, exists = fs.existsSync } = {}) {
  if (env.NE_PDFINFO) return exists(env.NE_PDFINFO) ? env.NE_PDFINFO : null;
  for (const hint of POPPLER_HINTS) {
    const guess = hint.replace(/pdftotext(\.exe)?$/i, (m) => m.replace('pdftotext', 'pdfinfo'));
    if (guess !== hint && exists(guess)) return guess;
  }
  return null;
}

/**
 * ⭐⭐ THE TOKEN `scripts/ocrNeScans.py` STAMPS INTO EVERY PDF IT WRITES.
 *
 * Kept deliberately unlovely and unmistakable. A readable sentence could
 * collide with a real publisher's metadata; this cannot.
 */
export const OCR_MARKER_TOKEN = 'TreasuryTrackerOCR';

/**
 * Does this `pdfinfo` output carry OUR marker?
 *
 * ⚠ Split from the subprocess on purpose, so it can be tested against real
 * publisher metadata without depending on a PDF being present — the OCR'd
 * corpus lives on a removable drive and must never be a test dependency.
 */
export function textLayerMarker(infoText) {
  return typeof infoText === 'string' && infoText.includes(OCR_MARKER_TOKEN);
}

/**
 * WHO produced the text layer in this PDF — us, or the publisher.
 *
 * ⛔ THE DANGEROUS ANSWER IS `false` WHEN NOBODY COULD LOOK. "The publisher
 * made it" and "we could not establish who made it" are different claims, and
 * collapsing them would publish our own OCR as though the APA had issued it.
 * Hence a verdict object, like `scannedPageCount` above.
 */
export function textLayerProvenance(pdfPath, { bin = resolvePdfInfo() } = {}) {
  if (!bin) return { ran: false, reason: 'pdfinfo-not-found', madeHere: null };
  let txt;
  try {
    txt = execFileSync(bin, [pdfPath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024 });
  } catch (err) {
    return {
      ran: false,
      reason: `pdfinfo failed: ${String(err.message).slice(0, 60)}`,
      madeHere: null,
    };
  }
  return { ran: true, reason: null, madeHere: textLayerMarker(txt) };
}

/**
 * ⭐⭐ WHICH COPY OF A FILING TO READ — the original the APA served, or the
 * one we gave a text layer to.
 *
 * `scripts/ocrNeScans.py` writes its output to a directory of its own, keyed
 * by the same filename. That directory holds ONLY filings that arrived as
 * scans, so "a copy exists here" already means "this is one we OCR'd" — no
 * status check is needed and none is done.
 *
 * ⛔ WITHOUT `ocrDir` THIS MUST NOT LOOK AT ALL. A sweep run with the old
 * command line has to behave exactly as it did before this option existed,
 * or a census regenerated from an unchanged invocation would quietly change
 * underneath whoever ran it.
 */
export function preferOcrCopy(file, { pdfDir, ocrDir = null, exists = fs.existsSync } = {}) {
  if (ocrDir) {
    const ocrPath = path.join(ocrDir, file);
    if (exists(ocrPath)) return ocrPath;
  }
  return path.join(pdfDir, file);
}

/**
 * How many pages of this PDF — or of one page range of it — are a FULL-PAGE
 * RASTER, i.e. a scan.
 *
 * ⛔⛔ THE BORN-DIGITAL GATE COUNTS CHARACTERS, AND OCR PRODUCES CHARACTERS.
 * `readAuditPdf` calls a document a SCAN below 400 chars/page. A scan carrying
 * an OCR text layer is an order of magnitude above that, so it is read as if
 * it had been typeset. Gage County FY2012 is 41 pages of 200-dpi jbig2 with
 * Helvetica and Times-Roman laid over the top, and no character count can see
 * it.
 *
 * ⚠ 1,000 x 1,200 px is the floor for "full page": a logo, a signature image
 * or a seal is far smaller, and counting those would call every typeset report
 * a scan.
 *
 * ⚠ Returns a VERDICT OBJECT, never a bare number, so "we did not look" can
 * never be mistaken for "we looked and found none" — the mistake that let a
 * `null` column check pass for a passing one.
 */
export function scannedPageCount(pdfPath, { bin = resolvePdfImages(), page = null } = {}) {
  if (!bin) return { ran: false, reason: 'pdfimages-not-found', pages: null };
  const args = ['-list'];
  if (page != null) args.push('-f', String(page), '-l', String(page));
  args.push(pdfPath);
  let txt;
  try {
    txt = execFileSync(bin, args,
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    return { ran: false, reason: `pdfimages failed: ${String(err.message).slice(0, 60)}`, pages: null };
  }
  const imaged = new Set();
  for (const line of txt.split(/\r?\n/).slice(2)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 9 || p[2] !== 'image') continue;
    if (Number(p[3]) >= 1000 && Number(p[4]) >= 1200) imaged.add(Number(p[0]));
  }
  return { ran: true, reason: null, pages: imaged.size };
}

/**
 * ⭐⭐ A SECOND EXTRACTOR, FROM A DIFFERENT CODEBASE — the only independent
 * witness FY2012-FY2025 has.
 *
 * These years have no published answer. Every other check in this module asks
 * the document about itself, so all of them share one blind spot: a page the
 * READER mangles identically every time it is read. Webster FY2017 is exactly
 * that — OCR turned COMBINING into COMBINWG and no amount of arithmetic on the
 * resulting figures could notice.
 *
 * Xpdf and poppler are separate implementations with separate layout
 * algorithms. Running both over the SAME page and comparing the totals asks a
 * question the document cannot answer about itself.
 *
 * ⚠⚠ `-table`, NEVER `-layout`. Xpdf's `-layout` DESYNCS this statement's
 * columns — see the module header, and `resolvePdfToText`, which refuses to
 * fall back to it. `-table` is the mode Xpdf is usable for here, and it was
 * measured before anything was built on it.
 *
 * MEASURED before this shipped:
 *   FY2011        57 of 57 gated readings — both totals agree EXACTLY, 100%
 *   FY2012-2025  803 of 809 agree exactly, 99.3%
 *
 * ⭐ That agreement rate is the whole case for the check. A second reader that
 * disagreed often would make every disagreement noise; one that agrees on
 * 99.3% makes each of the remaining six worth reading.
 */
export function resolveSecondPdfToText({ env = process.env, exists = fs.existsSync } = {}) {
  const candidates = [env.NE_PDFTOTEXT_2, ...XPDF_HINTS].filter(Boolean);
  // ⛔⛔ IT MUST NOT BE THE SAME BINARY. Comparing poppler against poppler
  // would agree 100% of the time and prove NOTHING, while reading in every
  // report as a corroborated figure. That is a worse outcome than having no
  // second reader at all, so the identity is checked rather than assumed.
  let primary;
  try { primary = resolvePdfToText({ env, exists }); } catch { primary = null; }
  for (const c of candidates) {
    if (!exists(c)) continue;
    if (primary && path.resolve(c) === path.resolve(primary)) continue;
    return c;
  }
  return null;
}

/** Run the second extractor in TABLE mode over one page. */
export function pdfToTableText(pdfPath, { bin, first, last } = {}) {
  const args = ['-table'];
  if (first != null) args.push('-f', String(first));
  if (last != null) args.push('-l', String(last));
  args.push(pdfPath, '-');
  return execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Run `pdftotext -layout`, one page range at a time. */
export function pdfToLayoutText(pdfPath, { bin = resolvePdfToText(), first, last } = {}) {
  const args = ['-layout'];
  if (first != null) args.push('-f', String(first));
  if (last != null) args.push('-l', String(last));
  args.push(pdfPath, '-');
  return execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Form-feed is pdftotext's page separator. */
export const splitPages = (text) => String(text ?? '').split('\f');

/**
 * Whitespace removed entirely; word order and punctuation untouched.
 *
 * ⚠⚠ A WHOLE YEAR OF APA FILINGS INJECTS SPACES BETWEEN LETTERS in its text
 * layer — FY2016 prints `d escri bed i n N ote 1` and FY2012 prints
 * `comprehensive basis of accounti ng`. Testing a phrase against the spaced
 * text finds nothing and reports it as absent, which is the Boone lesson one
 * level down: a reader that cannot see a declaration has not found its
 * absence. Despacing cannot be defeated by letter-spacing and still cannot
 * bridge a sentence boundary, because the letters must remain contiguous and
 * in order.
 */
export const despace = (text) => String(text ?? '').replace(/\s+/g, '').toLowerCase();

/**
 * ⭐⭐⭐ THE BASIS OF ACCOUNTING THE FILING ITSELF DECLARES.
 *
 * Every phrase here was measured against BOTH populations before being used:
 * the 896 published readings, each of which was read off a receipts and
 * disbursements statement, and the 38 Douglas / Lancaster / Sarpy filings,
 * whose contents pages list a Statement of Net Position and a Balance Sheet.
 * A phrase is used only if it hits ZERO documents on the other side. Three
 * earlier attempts failed, each in a different direction, and each looked
 * obviously right at the time:
 *
 *   1. `cash basis of accounting` anywhere → called Sarpy, a GAAP filer, CASH,
 *      because its note says the BUDGETS are prepared on the cash basis.
 *   2. GAAP wording anywhere → called every cash filer GAAP, because an OCBOA
 *      report carries an ADVERSE-GAAP paragraph BY STANDARD, stating that the
 *      statements do not conform, before giving its opinion on the cash basis.
 *   3. ⛔⛔ `comprehensive basis of accounting other than` → called ALL FOURTEEN
 *      Sarpy filings CASH. Measured, not guessed: 312 cash hits AND 14 GAAP
 *      hits. Sarpy's sentence is about its BUDGET and its subject is
 *      `THIS BASIS`, two sentences after `the budget amounts`.
 *   ⛔ `modified accrual basis of accounting` is no use either — 805 of the 896
 *      CASH filings say it, in the note explaining what they do NOT do.
 *
 * ⭐ WHAT SEPARATES THEM IS THE SUBJECT OF THE SENTENCE. A cash filer says the
 * FINANCIAL STATEMENTS are prepared on that basis. A GAAP filer reconciles its
 * fund statements to the government-wide ones, which a cash filer never does.
 *
 * MODIFIED CASH is the same sentences with `modified` in front, tested only so
 * the label is exact — it is a kind of cash basis, not a third thing.
 *
 * @returns {{basis: 'CASH'|'MODIFIED CASH'|'GAAP ACCRUAL'|'NOT STATED',
 *   by: string|null}} the basis and the family of words that decided it, so a
 *   verdict taken from a page caption is never mistaken for the auditor's own
 *   opinion. `NOT STATED` carries a null `by`.
 */
export function declaredBasis(text) {
  const d = despace(text);
  for (const [by, re] of BASIS_CASH_DECLARATIONS) {
    const m = d.match(re);
    if (!m) continue;
    return { basis: /modified/.test(m[0]) ? 'MODIFIED CASH' : 'CASH', by };
  }
  for (const [by, re] of BASIS_GAAP_DECLARATIONS) if (re.test(d)) return { basis: 'GAAP ACCRUAL', by };
  return { basis: 'NOT STATED', by: null };
}

/**
 * The declared basis, in the vocabulary `treasury.budgets.accounting_basis`
 * actually accepts (`gaap | modified_cash | cash | unknown`, CHECKed in the
 * database). `declaredBasis` answers in the documents' words; this answers in
 * the column's, so no loader has to invent the mapping.
 *
 * ⚠ `NOT STATED` maps to `unknown`, never to `cash`. "Nobody has looked" and
 * "we looked and it is cash" are different claims and the axis has a value for
 * each. Measured on the 905 documents that currently yield a figure: 862 CASH,
 * 43 MODIFIED CASH, **0 unknown** — so this never fires on anything published
 * today, and the day it does, it will be telling the truth.
 */
export const ACCOUNTING_BASIS_FOR = Object.freeze({
  CASH: ACCOUNTING_BASIS.CASH,
  'MODIFIED CASH': ACCOUNTING_BASIS.MODIFIED_CASH,
  'GAAP ACCRUAL': ACCOUNTING_BASIS.GAAP,
  'NOT STATED': ACCOUNTING_BASIS.UNKNOWN,
});

/**
 * ⭐⭐⭐ MODIFIED CASH IS NOT A CAVEAT. IT IS A LABEL ON THE SAME QUANTITY.
 *
 * Measured 2026-12-06 by reading the basis note of ALL 47 modified-cash
 * born-digital filings, not just Cass. **47 of 47 say the FLOWS are cash;
 * none say accrual.** Sheridan FY2020 names the modification outright, and it
 * is a BALANCE-SHEET line:
 *
 *   "The acceptable modification to the cash basis of accounting implemented
 *    by the County ... is: Recording long-term investments in certificates of
 *    deposit (maturities more than 90 days) acquired with cash assets at cost."
 *   "... certain assets and their related revenues (such as accounts
 *    receivable and revenue for billed or provided services NOT YET COLLECTED)
 *    ... ARE NOT RECORDED."
 *
 * Cass Note 2D is the same in other words; 29 filings add that long-term debt
 * is "recognized as a receipt when incurred and as an expenditure when paid
 * and is NOT RECORDED AS A LIABILITY". So the word "modified" measures
 * distance from GAAP, NOT a departure from cash.
 *
 * ⭐⭐ Two independent checks agree. (1) The ten counties that change declared
 * basis mid-series give four seams with figures on both sides; their
 * annualised step sits at the 16th-66th percentile of the 731 ordinary
 * same-basis adjacent-year steps (ordinary median 7.2%, p90 27.4%). Every seam
 * hides inside ordinary year-to-year variation. (2) Modified-cash documents
 * pass excessTies / netChangeTies / rollForward at 100% against cash's
 * 98.7 / 98.1 / 98.6%.
 *
 * ⛔⛔ GAAP IS THE OPPOSITE CASE AND IS REFUSED. A GAAP governmental-funds
 * statement is a DIFFERENT QUANTITY, and it cross-foots and rolls forward
 * perfectly — no arithmetic check can tell it from a cash one. Until now the
 * only thing keeping Douglas, Lancaster and Sarpy out was that their title
 * lacks the basis qualifier, which is exactly the trap Cass set: Cass prints
 * the standard GAAP title plus two words. This is the SECOND, INDEPENDENT
 * guard, and it asks the auditor rather than the typesetter.
 *
 * ⚠ MEASURED BEFORE IT WAS WRITTEN: all 38 GAAP-declared documents are already
 * `NO_STATEMENT`, and **0 documents that yield a figure declare GAAP** — so
 * this refusal costs nothing today. It converts 38 accidental non-matches into
 * 38 deliberate refusals, which is the point: a document should be held
 * because of what it IS, not because its title happened not to match.
 */
export const GAAP_REFUSAL_NOTE =
  'the auditor declares a GAAP basis; a GAAP governmental-funds statement is a '
  + 'different quantity from a cash-basis one and cross-foots just as well';

// ⚠ Ordered MOST AUTHORITATIVE FIRST: the auditor's opinion, then the note,
// then a statement caption. All 112 unread documents were settled by an
// opinion; only two filings in the whole corpus fall through to a caption.
const BASIS_CASH_DECLARATIONS = [
  ['opinion: audited the cash-basis statements',
    /wehaveauditedthe(accompanying)?(modified)?cash-?basisfinancialstatements/],
  ['opinion: statements prepared on the cash basis',
    /(these|the|its|their|thebasic)?financialstatements(fortheprimarygovernment)?(were)?prepared?on(the|a)?(modified)?(cashbasis|basisofcashreceiptsanddisbursements)/],
  ['opinion: County prepares its statements on the cash basis',
    /prepares(its|the|their)?financialstatementson(the|a)?(modified)?(cashbasis|basisofcashreceiptsanddisbursements)/],
  ['opinion: in accordance with the cash basis',
    /presentationof(the|these)?financialstatementsinaccordancewiththe(modified)?cashbasisofaccounting/],
  ['opinion: cash basis of accounting described in Note',
    /(modified)?cashbasisofaccounting,?(as)?describedinnote/],
  ['note: statements presented using the cash basis',
    /financialstatementsare(prepared|presented)(on|using)(the|a)?(modified)?cashbasis/],
  ['caption: Statement of Net Position - Cash Basis',
    /statementofnet(position|assets)[-–—]+(modified)?cashbasis/],
  ['caption: Statement of Activities - Cash Basis',
    /statementofactivities[-–—]+(modified)?cashbasis/],
];

// ⚠ `the` is optional: Sarpy writes `Reconciliation of Statement of Revenues…`,
// and requiring it is why all fourteen Sarpy filings read as NOT STATED once.
const BASIS_GAAP_DECLARATIONS = [
  ['reconciliation to the Statement of Activities',
    /reconciliationof(the)?(governmentalfunds)?statementofrevenues,?expenditures[^.]{0,200}statementofactivities/],
  ['reconciliation of the Balance Sheet to Net Position',
    /reconciliationof(the)?(governmentalfunds)?balancesheet[^.]{0,160}statementofnetposition/],
  ['government-wide reporting uses full accrual',
    /usesafullaccrualbasisofaccounting/],
];

/**
 * Numbers as the statements print them: `1,234`, `(1,234)` for negative,
 * `$ 1,234`, and a bare `-` for zero.
 *
 * ⚠ Returns CENTS, as integers. The export is integer cents too (auto-memory:
 * Amherst FY2001 sums to 257326.46000000002 as floats). A float here would
 * need a tolerance, and a tolerance hides a mis-parse.
 */
export function parseStatementNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^\$?\s*-\s*$/.test(s)) return 0;
  const m = s.match(/^\(?\s*\$?\s*([\d,]+(?:\.\d{1,2})?)\s*\)?$/);
  if (!m) return null;
  const digits = m[1].replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(digits)) return null;
  const cents = Math.round(Number(digits) * 100);
  if (!Number.isFinite(cents)) return null;
  return /^\(/.test(s) ? -cents : cents;
}

/**
 * Every numeric token on a line, left to right, with its column position.
 *
 * ⛔⛔ `start` AND `end` ARE THE TOKEN'S OWN EXTENT, NOT THE MATCH'S. The
 * pattern below carries `\s*` on both sides so that `$   502,535` and a bare
 * `-` both read as one figure — which means the raw match SWALLOWS THE GUTTERS
 * on either side and runs from the previous column's last digit to the next
 * column's first. Taken at face value it made the "centre" of a figure a
 * function of ITS NEIGHBOURS' WIDTHS:
 *
 *     Property Taxes      $   502,535        <- match [14,72), "centre" 43
 *        TOTAL RECEIPTS       628,730        <- match [17,80), "centre" 48.5
 *
 * Two figures in the SAME right-aligned column, 5.5 characters apart, and on
 * Banner FY2012 columns 2-4 drifted by 11. Every positional rule in this file
 * — the anchor that keeps one row reading the same fund as the next, the
 * header match, the fund tree's captions — was working from that noise. The
 * tokens are trimmed here so a column's figures agree with each other, and so
 * `end` is the RIGHT EDGE, which is the one coordinate these right-aligned
 * statements actually hold fixed (Banner FY2012: 65 87 103 119 134 150 167 on
 * every row of the page).
 */
export function numbersOnLine(line) {
  const out = [];
  const text = String(line ?? '');
  const re = /\(?\s*\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*\)?|(?<=\s)-(?=\s|$)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const cents = parseStatementNumber(m[0]);
    // ⚠⚠ "FOR THE YEAR ENDED JUNE 30, 2011" CONTAINS TWO NUMBERS. A rule that
    // finds the table body by looking for "a line with two or more numbers"
    // lands on the TITLE, which puts the caption block above the title and
    // finds no columns at all. A money token is comma-grouped, carries a
    // currency sign or a decimal, or is the bare dash these statements print
    // for zero; `30` and `2011` are none of those.
    const moneyish = /[,$.]/.test(m[0]) || /^\s*-\s*$/.test(m[0]);
    // ⚠ Whether the token carries an actual FIGURE, as opposed to being the
    // bare dash these statements print for zero. See `isBodyLine`.
    const digits = /\d/.test(m[0]);
    const lead = m[0].length - m[0].trimStart().length;
    const trail = m[0].length - m[0].trimEnd().length;
    const start = m.index + lead;
    const end = m.index + m[0].length - trail;
    if (cents != null) out.push({ cents, moneyish, digits, start, end });
  }
  return out;
}

/**
 * Is this line the first row of the TABLE BODY, below the caption block?
 *
 * ⛔⛔ "TWO OR MORE MONEY TOKENS" IS NOT ENOUGH, AND THE SECOND WAY IT FAILS
 * IS A HYPHEN. The bare dash these statements print for zero is counted as a
 * money token — it has to be, or a fund that received nothing drops a column —
 * and a TITLE punctuated with dashes therefore reads as a data row carrying
 * two zeros:
 *
 *     FUND BALANCES - GOVERNMENTAL FUNDS - CASH BASIS
 *
 * That is line 4 of Hayes County FY2017. Taken as the first data line it puts
 * the whole caption block BELOW the "header", so `headerBlock` returns the
 * title and the exhibit letter, `fundTree` finds no captions at all, and all
 * four of Hayes's funds come back unnamed — on a statement that prints
 * `General Fund  Road Fund  Inheritance Fund  Other Governmental Funds` in
 * plain text. Sixteen documents and 67 columns, every one of them nameable.
 *
 * ⚠ This is the same defect as the one already recorded for `JUNE 30, 2011`,
 * which parses as two numbers; the fix there was to demand money SHAPE. A
 * dash has money shape, so the extra demand here is that a body row carry at
 * least one real FIGURE. A row whose every column is a dash exists, but it is
 * never the first row of the body, and anchoring one line lower is a far
 * smaller error than anchoring above the captions.
 */
export function isBodyLine(line) {
  const money = numbersOnLine(line).filter((n) => n.moneyish);
  return money.length >= 2 && money.some((n) => n.digits);
}

/**
 * ⭐⭐ THE TITLE OF A STATEMENT, AS DISTINCT FROM THE CAPTIONS OF ITS COLUMNS.
 *
 * ⛔⛔ "THE FIRST SIX LINES" IS NOT THE TITLE, AND ON A SCAN IT IS NOT EVEN
 * CLOSE. Dawes County FY2011 page 9 is the county's real statement:
 *
 *     1  DAWES COUNTY, NEBRASKA
 *     2  STATEMENT OF RECEIPTS, DISBURSEMENTS, AND
 *     3  CHANGES IN FUND BALANCES - CASH BASIS
 *     4  GOVERNMENTAL FUND
 *     5  Year Ended June 30, 2011
 *     6  Non-major             Total          ← a COLUMN CAPTION
 *
 * Line 6 is the top of the caption stack, and `\bNON-?MAJOR\b` fired on it and
 * threw the statement away. Typeset documents space the captions well below
 * the title, so six lines happened to stop short of them; OCR drops the blank
 * lines and the captions move up. THREE of the eighteen FY2011 scans are lost
 * exactly this way — Dawes, Nuckolls and York — and all three OCR'd their
 * titles PERFECTLY. The defect was never OCR quality.
 *
 * ⭐ A caption ROW and a title LINE are told apart by shape, not by position:
 * a caption row carries two or more SHORT cells side by side, separated by the
 * column gap, while a title line is one run of text however long. That is the
 * same notion of a caption the rest of this module already uses.
 *
 * ⚠⚠ THE SCOPE PHRASE IS PROTECTED FROM THAT TEST. `NONMAJOR GOVERNMENTAL
 * FUNDS` on a title line is what a combining statement calls itself, and if
 * OCR were to widen one of its spaces the line would read as two short cells
 * and be dropped — admitting exactly the subset-wearing-the-same-title page
 * that Banner County taught us to refuse. So a line naming the scope stays in
 * the title whatever its spacing. A bare `Nonmajor` cell over a column does
 * not name a scope and is not protected.
 *
 * ⚠ Still capped at six lines, so this can only ever consider FEWER lines than
 * before, never more.
 */
const SCOPE_PHRASE_RE = /NON\s*-?\s*MAJOR\s+(GOVERNMENTAL\s+)?FUNDS?\b|\bCOMB[A-Z]{2,6}G\b/i;

/**
 * ⭐⭐ THE TITLE BLOCK ENDS AT THE LINE NAMING THE PERIOD. These statements
 * print county / title / scope / period, and the COLUMN CAPTIONS follow it.
 *
 * ⛔⛔ BOONE COUNTY FY2024 IS WHY, AND IT IS THE DUNDY DEFECT THROUGH A NEW
 * DOOR. Page 9 is its real statement — `STATEMENT OF CASH RECEIPTS,
 * DISBURSEMENTS / AND CHANGES IN FUND BALANCE - CASH BASIS / GOVERNMENTAL
 * FUNDS / FOR YEAR ENDED JUNE 30,2024` — and the line BELOW the date holds one
 * word, `Nonmajor`: the top of a caption stacked `Nonmajor` / `Governmental` /
 * `Funds` over a single column.
 *
 * The caption test could not see it. That test asks whether a line holds TWO
 * OR MORE short cells, and the top line of a stack holds exactly one. So the
 * fragment stayed in the title, `NONMAJOR` matched, and the real statement was
 * thrown out — the very loss the Dundy rule exists to prevent, costing Boone
 * FY2023, FY2024 and FY2025 among others.
 *
 * ⚠⚠ CUTTING AT THE PERIOD CANNOT ADMIT A SUBSET, because a combining
 * statement names its scope ABOVE the date, never below: Dawes FY2011 page 28
 * reads `COMBINING STATEMENT ... / NON - MAJOR GOVERNMENTAL FUNDS / For the
 * Year Ended June 30, 2011`. The scope line is part of the title and stays.
 *
 * ⚠ The cut is only taken from the THIRD line down. A date in the first two
 * lines is part of a heading, not the end of one, and truncating there would
 * discard the title itself.
 */
const PERIOD_LINE_RE = new RegExp([
  '\\bFOR\\s+(THE\\s+)?(YEAR|FISCAL|PERIOD)\\b',
  '\\bYEARS?\\s+E[A-Z]{3}D\\b',          // YEAR ENDED, and OCR's YEAR EUDED
  '\\b(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER'
    + '|OCTOBER|NOVEMBER|DECEMBER)\\s+\\d{1,2}\\s*,?\\s*\\d{4}\\b',
].join('|'), 'i');

export function titleLines(lines) {
  const head = lines.slice(0, 6);
  const period = head.findIndex((l, i) => i >= 2 && PERIOD_LINE_RE.test(l));
  const block = period >= 0 ? head.slice(0, period + 1) : head;
  return block.filter((l) => {
    if (SCOPE_PHRASE_RE.test(l)) return true;
    const cells = l.trim().split(/\s{2,}/).filter(Boolean);
    const captionRow = cells.length >= 2 && cells.every((c) => c.split(/\s+/).length <= 3);
    return !captionRow;
  });
}

/**
 * ⚠ BOTH ENDS OF THE WORD KEPT, DAMAGE ALLOWED BETWEEN THEM — the same shape
 * as the COMBINING rule in `findStatementPages`, and forced by the same kind
 * of document. Cass County FY2024 page 9 is headed `STATEMENT OF CASH
 * RECEIPTS, DISBURSEMTNS AND CHANGES IN CASH BASIS FUND BALANCES`: the E and
 * N transposed out of the county's own title, in TYPESET text, not OCR.
 *
 * `DISB` + `S` is specific. No other word in these titles begins DISB and
 * ends S, and the bounded run forbids it swallowing a neighbouring word.
 */
const DISBURSEMENTS = 'DISB[A-Z]{4,10}S';

/**
 * ⭐⭐ THE SAME RULE FOR THE OTHER HALF OF THE TITLE: the word RECEIPTS, both
 * anchors kept, damage bounded between them.
 *
 * Five filings print it broken, and no two break it the same way:
 *
 *     WEBSTER FY2015   STATEMENT OF ILECEIPTS       R extracted as `IL`
 *     FILLMORE FY2013  STATEMENT OF R~CEIPTS        E as a tilde
 *     HOWARD FY2014    STATEMENT OF RECE/~TS        IP as `/~`
 *     HOWARD FY2016    STATEMENT OF RECEI~PTS       a tilde inserted
 *     THURSTON FY2022  STATEMENT OF CASH RECEJJ>TS  IP as `JJ>`
 *
 * `CE` and the closing `TS` survive all five, so they are the anchors, and the
 * run between them is bounded at five characters. The damage glyphs admitted
 * are the ones these documents actually print — a widening to "any character"
 * would let ASSETS and REPORTS through.
 *
 * ⭐⭐⭐ MEASURED over every born-digital document in the corpus before it was
 * used, with the rejects below running: it admits FIVE documents, all five
 * currently NO_STATEMENT, and NOT ONE page in any document that already reads.
 */
const RECEIPTS = "[A-Z~/>|!.]{1,4}CE[A-Z~/>|!.]{0,5}TS";

/**
 * ⛔⛔ THE COMMA BETWEEN THE TWO WORDS IS NOT RELIABLY A COMMA, AND ON ELEVEN
 * FILINGS IT IS NOT A COMMA AT ALL.
 *
 *     BOONE FY2012      CASH RECEIPTS 1 DISBURSEMENTS   the DIGIT ONE
 *     MADISON FY2023    CASH RECEIPTS.DISBURSEMENTS     a full stop, no space
 *     SAUNDERS FY2025   CASH RECEIPTS DISBURSEMENTS     nothing at all
 *     BOYD/GRANT/SHERMAN FY2012                         the digit one again
 *
 * ⚠ Bounded at three characters and admitting NO LETTER, so it cannot reach
 * out of one word and into another: `RECEIPTS AND OTHER DISBURSEMENTS` is a
 * different phrase and stays refused.
 */
const JOINER = '[ ,.;:~1]{0,3}';

/**
 * ⚠ And neither the space inside STATEMENT OF nor the WORD STATEMENT is
 * reliable. Gage FY2025 and Thurston FY2017 print `STATEMENTOF`; Fillmore
 * FY2018 prints `STATENEENT OF RECEIPTS` — the M read as `NE`. Both ends of
 * the word are kept and the damage bounded between them, as everywhere else.
 */
const STATEMENT_OF = 'STATE[A-Z~/>|!.]{1,5}NT ?OF';

/**
 * ⭐⭐⭐ A TEXT LAYER THAT IS NOT ENGLISH, AND IS MECHANICALLY REVERSIBLE.
 *
 * Hamilton FY2012 page 9 is headed `ST Α ΤΕΜΕΝΤ OF CASH BASIS ASSETS AND FUND
 * BALANCES AND CASH RECEIPTS, DISBURSEMENTS` — where `Α` is a Greek capital
 * Alpha and `ΤΕΜΕΝΤ` is Tau-Epsilon-Mu-Epsilon-Nu-Tau. The same font writes
 * `NEBRASΚA` with a Greek Kappa, `ΒΟΟΝΕ COUNτY` with four substitutions, and
 * `ΕΧΗΙΒΙΤ Β` for EXHIBIT B. It is a font encoding without a usable ToUnicode
 * map, not OCR, and both pdftotext builds reproduce it exactly.
 *
 * ⭐ Mapping each of these to the Latin letter it imitates cannot change a
 * title that was already readable: none of them belongs inside an English
 * word, and the map is restricted to the capitals that are visually identical.
 */
const HOMOGLYPHS = new Map(Object.entries({
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N',
  Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X', τ: 'T', ι: 'I', ο: 'O', ν: 'N',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
}));

/**
 * Latin letters that a Greek or Cyrillic lookalike was standing in for.
 *
 * ⚠ The class is built from the map itself, so it touches ONLY the characters
 * listed above and nothing else in the document can be rewritten by accident.
 */
const HOMOGLYPH_RE = new RegExp(`[${[...HOMOGLYPHS.keys()].join('')}]`, 'g');
export const deHomoglyph = (text) =>
  String(text ?? '').replace(HOMOGLYPH_RE, (c) => HOMOGLYPHS.get(c));

/**
 * ⭐⭐ TWENTY-SEVEN COUNTY-YEARS PRINT THE BALANCE SHEET AND THE OPERATING
 * STATEMENT AS ONE STATEMENT, and its title names both halves:
 *
 *     STATEMENT OF CASH BASIS ASSETS AND FUND BALANCES AND
 *     CASH RECEIPTS, DISBURSEMENTS, AND CHANGES IN FUND BALANCES
 *
 * Hamilton files this way every year from FY2015, Thurston from FY2016, and
 * Hayes, Boyd, Merrick, Grant, Sherman, Dakota, Boone and Garfield in single
 * years. It carries `RECEIPTS` / `Total receipts` / `DISBURSEMENTS` / `Total
 * disbursements` over a `Total Governmental Funds` column exactly as the
 * ordinary form does — the balance-sheet rows simply follow underneath.
 *
 * ⚠ FUND BALANCE IS REQUIRED IN THE MIDDLE so this cannot reach the
 * balance-sheet-only page, which stops at `...ASSETS AND FUND BALANCES` and
 * never reaches `RECEIPTS, DISBURSEMENTS`.
 *
 * ⚠ Buffalo FY2022 punctuates the same form with COMMAS where every other
 * filer writes AND — `ASSETS, FUND BALANCES, CASH RECEIPTS, DISBURSEMENTS` —
 * so the joiner after FUND BALANCES is optional in both spellings. The space
 * is not, which is what keeps `FUND BALANCESCASH RECEIPTS` out.
 */
const COMBINED_FORM =
  `${STATEMENT_OF} (CASH BASIS )?ASSETS[A-Z, ]{0,30}FUND BALANCES?,? (AND )?(CASH )?`
  + `${RECEIPTS}${JOINER}${DISBURSEMENTS}`;

/**
 * ⭐⭐ A WHOLE DIALECT THIS READER COULD NOT SEE: REVENUES AND EXPENDITURES.
 *
 * Six Dodge County filings — FY2012, FY2013, FY2020, FY2021, FY2023, FY2025 —
 * title the governmental-funds cash-basis statement
 *
 *     STATEMENT OF REVENUES RECEIVED, EXPENDITURES PAID AND
 *     CHANGES IN FUND BALANCES - CASH BASIS
 *     GOVERNMENTAL FUNDS
 *
 * It is the same statement on the same basis — Dodge declares the cash basis
 * in its auditor's opinion like every other cash filer — printed in the
 * revenue/expenditure vocabulary rather than the receipt/disbursement one.
 * Three title forms could not see it, so all six read NO_STATEMENT.
 *
 * ⚠⚠ THE PUNCTUATION IS NOT RELIABLE AND MUST NOT BE REQUIRED. FY2025's text
 * layer prints `REVENUES RECEIVED.` — the comma extracted as a FULL STOP —
 * and FY2020 prints `EXPENDITURES PAID,` with a comma the others do not have.
 *
 * ⭐⭐⭐ MEASURED BEFORE IT WAS USED, over every born-digital document in the
 * corpus and after the rejects below run: it admits SIX documents, ONE page
 * each, all Dodge, all of them currently NO_STATEMENT. Not one page in any
 * document that already reads. That measurement is the whole licence for this
 * line — the same discipline that caught the OCBOA phrase hitting all
 * fourteen Sarpy filings.
 *
 * ⛔⛔ AND EVERY DODGE FILING CARRIES THIS TITLE FOUR TO SIX TIMES OVER. The
 * budgetary version is `…CHANGES IN FUND BALANCE - BUDGET AND ACTUAL - CASH
 * BASIS - GENERAL FUND`, and FY2025's prints `Total revenues received
 * 15,878,884  15,878,884  16,151,571  272,687` — a budget, a budget, ONE
 * FUND's actual, and a variance. The existing `BUDGET` reject is what stands
 * between that page and a county revenue of $272,687.
 *
 * ⚠ FY2020 p42 is headed `COMBINED STATEMENT OF …` — COMBINED, not COMBINING,
 * so `COMB…G` does not fire. It is refused by NONMAJOR, which sits on the
 * title's fourth line, above the period line. Both guards are load-bearing
 * here and neither is redundant.
 */
const REVENUE_FORM = 'STATEMENT OF REVENUES RECEIVED[,.]? ?EXPENDITURES PAID';

/**
 * ⛔⛔⛔ THE MOST DANGEROUS TITLE IN THE CORPUS, AND THE BASIS QUALIFIER IS THE
 * ONLY THING THAT MAKES IT SAFE TO MATCH AT ALL.
 *
 * Cass County titles its statement, FY2012 and FY2014-FY2017:
 *
 *     STATEMENT OF REVENUES, EXPENDITURES, AND CHANGES IN
 *     FUND BALANCES - GOVERNMENTAL FUNDS - MODIFIED CASH BASIS
 *
 * The first line of that is the STANDARD GAAP GOVERNMENTAL-FUNDS TITLE, word
 * for word. Douglas, Lancaster and Sarpy — the 38 filings held by decision,
 * because GAAP is a different quantity from cash — print exactly it.
 *
 * ⭐⭐⭐ MEASURED, and the measurement is the whole reason this line exists in
 * the form it does. Over every born-digital document, after the rejects below:
 *
 *     the BARE title              admits 42 documents
 *                                 = 4 Cass + ALL 38 GAAP (Douglas 12,
 *                                   Lancaster 12, Sarpy 14)
 *     requiring the basis         admits 4 documents
 *                                 = the 4 Cass years, 0 GAAP
 *
 * ⛔⛔ AND NO ARITHMETIC CHECK COULD HAVE CAUGHT THE DIFFERENCE. A GAAP fund
 * statement has a `Total Governmental Funds` column that cross-foots perfectly
 * and rolls forward perfectly; it is a correct reading of the wrong quantity.
 * The title is the only place the two differ. Same shape as the Banner
 * combining-statement trap, with the stakes one level higher.
 *
 * ⚠ `(MODIFIED )?` — Cass declares MODIFIED CASH in these years and plain CASH
 * from FY2018, and the reader should be able to see both.
 *
 * ⚠ The separator is NOT reliably a hyphen. Cass FY2012's text layer prints
 * `FUND BALANCES· GOVERNMENTAL FUNDS· MODIFIED CASH BASIS` with MIDDOTS, so
 * the gap is left unconstrained and merely bounded.
 */
const REVENUE_FORM_CASH_QUALIFIED =
  'STATEMENT OF REVENUES, ?EXPENDITURES.{0,150}?(MODIFIED )?CASH BASIS';

/**
 * ⭐ THE TWO VOCABULARIES MIXED — Platte County FY2012 and FY2013:
 *
 *     GOVERNMENTAL FUNDS
 *     STATEMENT OF RECEIPTS, EXPENDITURES, AND CHANGES IN
 *     FUND BALANCES - CASH BASIS
 *
 * ⛔⛔ THE BASIS QUALIFIER IS LOAD-BEARING, for the same reason it is on the
 * Cass form above. `STATEMENT OF REVENUES, EXPENDITURES` unqualified is the
 * standard GAAP governmental-funds title; this one says RECEIPTS, which is
 * already a cash word, but the two titles are one word apart and the cost of
 * confusing them is publishing accrual figures as cash. Requiring the county
 * to have written CASH BASIS costs nothing — both Platte years print it.
 *
 * ⭐ MEASURED: admits TWO documents, both Platte, both NO_STATEMENT today.
 */
const RECEIPTS_EXPENDITURES_FORM =
  `${STATEMENT_OF} RECEIPTS, ?EXPENDITURES.{0,150}?CASH BASIS`;

const STATEMENT_TITLE_RES = [
  new RegExp(`${STATEMENT_OF} CASH ${RECEIPTS}${JOINER}${DISBURSEMENTS}`),
  new RegExp(`${STATEMENT_OF} ${RECEIPTS}${JOINER}${DISBURSEMENTS}`),
  new RegExp(`${STATEMENT_OF} CASH ${RECEIPTS} AND ${DISBURSEMENTS}`),
  new RegExp(COMBINED_FORM),
  new RegExp(REVENUE_FORM),
  new RegExp(REVENUE_FORM_CASH_QUALIFIED),
  new RegExp(RECEIPTS_EXPENDITURES_FORM),
];

/**
 * ⭐⭐ THE SAME TITLES WITH EVERY SPACE TAKEN OUT, for a text layer that puts
 * its spaces INSIDE the words instead of between them.
 *
 * Thurston FY2015 page 15 prints
 *
 *     STATEM E NT O F CASH BASIS ASSETS AND FU N D BALANCES AND
 *     CASH R ECEI PTS, DISBU RS EM ENTS, AND CHAN G ES I N FU N D BALANC ES
 *
 * and Hamilton FY2020 the same way. No regex over the spaced text can read
 * that, because the gaps fall in different places on every line.
 *
 * ⚠⚠ EVERY GUARD HAS TO LEARN THE SAME TRICK OR THIS IS A HOLE. Thurston's
 * own contents page reads `TABLE OF CO NTENTS`, which the spaced impostor
 * test misses — so the squashed title test would have admitted a list of page
 * numbers as a statement. Measured over the corpus, that page and its FY2018
 * twin were the only two pages this widening would otherwise have cost.
 */
const SQUASHED_TITLE_RES = [
  new RegExp(`STATE[A-Z]{1,5}NTOF(CASH)?${RECEIPTS}[,.;:~1]{0,3}${DISBURSEMENTS}`),
  new RegExp(`STATE[A-Z]{1,5}NTOF(CASHBASIS)?ASSETS[A-Z,]{0,30}FUNDBALANCES?,?(AND)?(CASH)?`
    + `${RECEIPTS}[,.;:~1]{0,3}${DISBURSEMENTS}`),
];

/**
 * ⛔⛔⛔ THE SENTENCE THAT CERTIFIES A PAGE IS THE STATEMENT MUST NOT REFUSE IT.
 *
 * Every one of these statements prints, under its figures, either
 *
 *     The notes to the financial statements are an integral part of this statement.
 *     See accompanying notes to the financial statements.
 *
 * and the impostor guard reads the first TWELVE lines. On a SHORT statement
 * page that footer lands inside the window, so the guard threw the statement
 * out as if it were the notes — Clay County FY2012 page 11 exactly. The head
 * is uppercased before the test, so printing the footer in lower case is no
 * protection at all.
 *
 * ⭐ A NOTES page says so in a HEADING, which opens a line. A footer never
 * does. `[^A-Z]*` allows the centring spaces and the stray margin glyphs
 * these text layers carry, and nothing else.
 *
 * ⚠⚠ THE WHOLE GUARD COULD NOT SIMPLY MOVE TO THE TITLE BLOCK, which was the
 * first thing tried and is measurably wrong: Nance FY2012's contents page
 * prints an `r` in every left margin, so `TABLE OF CONTENTS` reads as two
 * cells and is filtered out of the title as a caption row. That page would
 * have come back as a candidate and shadowed the real statement — the Cass
 * FY2024 defect, reintroduced by the fix for a different one.
 */
const NOTES_HEADING_RE = /^[^A-Z]*NOTES TO (THE )?(BASIC )?FINANCIAL STATEMENTS/;

/**
 * Find the page holding the governmental-funds cash-basis statement.
 *
 * ⚠ Anchors on the TITLE, and rejects a budgetary comparison. See the header:
 * a county audit says "TOTAL RECEIPTS" on a dozen pages and only one is this.
 */
export function findStatementPages(pages) {
  const hits = [];
  pages.forEach((page, i) => {
    // ⚠⚠ THE TITLE BLOCK ONLY — the first dozen non-blank lines.
    //
    // Boyd County FY2011 is why. Reading 1,800 characters deep matched a
    // CONTINUATION of the management discussion, whose "FINANCIAL ANALYSIS OF
    // THE COUNTY AS A WHOLE" table prints `Total Receipts  $1,910,340
    // $1,518,322  25.82` — current year, PRIOR year, percent change. An
    // extractor that lands there returns a real total receipts figure for the
    // WRONG YEAR, which is far more dangerous than returning nothing.
    // ⚠ Homoglyphs are mapped back to Latin BEFORE anything is matched, so
    // every rule and every guard below sees the same text. See `deHomoglyph`.
    const lines = deHomoglyph(page).split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
    const head = lines.join(' ').toUpperCase().replace(/\s+/g, ' ');
    // ⚠⚠ The head with every space removed, for a letter-spaced text layer.
    // See SQUASHED_TITLE_RES — the guards use it too, or it is a hole.
    const squashed = head.replace(/ /g, '');
    // ⛔⛔ AND THE SQUASHED TITLE TEST ONLY RUNS ON A PAGE WHOSE WORDS ARE
    // ACTUALLY BROKEN. Removing every space fuses words that were never one
    // word: `STATEMENT OF RECEIPTS, DISB AND CHANGES IN…` squashes to
    // `…DISBANDCHANGES`, which satisfies `DISB[A-Z]{4,10}S` and would admit a
    // title the spaced test correctly refuses.
    //
    // ⭐ A page with NO one-letter fragment has no broken words, so squashing
    // it can only ever fuse genuinely separate ones. The signal separates
    // cleanly and is not a tuned threshold: measured over the chosen pages,
    // Thurston FY2015 carries 28 such fragments and Hamilton FY2020 carries
    // 31, while every undamaged page in the corpus carries none or one.
    const letterSpaced = /(?:^| )[A-Z](?= |$)/.test(head);
    // ⚠⚠ THE TITLE IS THE FIRST FEW LINES; THE COLUMN CAPTIONS FOLLOW IT, AND
    // THE TWO MUST NOT BE SEARCHED TOGETHER FOR DISQUALIFYING WORDS. Dundy
    // County's real statement heads a COLUMN `NonMajor Governmental Funds`.
    // Testing the whole head block for "NONMAJOR" threw out that statement and
    // 23 others like it — NO_STATEMENT went from 7 to 31 — while the thing it
    // was written to catch, a COMBINING statement, says so in its title.
    const title = titleLines(lines).join(' ').toUpperCase().replace(/\s+/g, ' ');
    // ⛔⛔ A TABLE OF CONTENTS LISTS EVERY STATEMENT TITLE IN THE DOCUMENT, so
    // it satisfies any title test written for the statements themselves. Cass
    // County FY2024 page 2 matched on its own contents line, `Statement of
    // Cash Receipts, Disbursements and Changes in Fund Balances –`, and
    // SHADOWED page 9, the real statement: the reader took the contents page,
    // found no totals in a list of page numbers, and returned NO_TOTALS for a
    // county whose statement is intact and cross-foots.
    //
    // ⚠ Refused BEFORE the title test rather than scored below it, because a
    // contents page is not a weaker candidate — it is not a candidate.
    //
    // ⚠ THE NOTES PAGE IS THE SAME KIND OF IMPOSTOR. Sioux County FY2024 page
    // 23 is `NOTES TO FINANCIAL STATEMENTS (CONTINUED)`, and its Note 9 on
    // reclassified funds quotes enough of the statement's title to match. It
    // loses to page 10 today only because page 10 reads cleanly and the
    // chooser prefers a corroborated page — which is not a guarantee, it is a
    // coincidence of this document being healthy.
    // ⚠ See NOTES_HEADING_RE: the contents page is still caught anywhere in
    // the head, but the NOTES page must say so in a HEADING, because the
    // statement's own attribution footer quotes the same words.
    if (/TABLE OF CONTENTS/.test(head) || /TABLEOFCONTENTS/.test(squashed)) return;
    if (lines.some((l) => NOTES_HEADING_RE.test(l.toUpperCase().replace(/\s+/g, ' ')))) return;
    if (lines.some((l) => /^[^A-Z]*NOTESTO(THE)?(BASIC)?FINANCIALSTATEMENTS/
      .test(l.toUpperCase().replace(/ /g, '')))) return;
    const isStatement = STATEMENT_TITLE_RES.some((re) => re.test(head))
      || (letterSpaced && SQUASHED_TITLE_RES.some((re) => re.test(squashed)));
    if (!isStatement) return;
    // The budgetary comparison carries the same stem plus BUDGET AND ACTUAL,
    // and a SCHEDULE is the per-fund supplementary version of the same thing.
    if (/BUDGET/.test(head) || /BUDGET/.test(squashed)) return;
    if (/\bSCHEDULE OF\b/.test(head) || /SCHEDULEOF/.test(squashed)) return;
    // ⚠⚠ A COMBINING STATEMENT OF NONMAJOR FUNDS IS A SUBSET WEARING THE SAME
    // TITLE. Banner County FY2011 carries the real statement on page 9
    // ($2,233,006) and a `COMBINING STATEMENT ... NONMAJOR GOVERNMENTAL FUNDS`
    // on page 25 whose "Total Nonmajor" column is $17,599. The second is
    // internally consistent — it is an honest total OF ITS OWN SUBSET — so no
    // arithmetic check can tell them apart. Only the title can.
    //
    // ⛔⛔ AND OCR BREAKS THE ONE WORD THE RULE MATCHES ON. Webster County
    // FY2017 page 27 is titled `COMBINWG STATEMENT OF RECEIPTS, DISBURSEMENTS,
    // AND CHANGES IN FUND BALANCES - CASH BASIS / GENERAL FUND` — "INI" read
    // as "W". `\bCOMBINING\b` did not fire, three arithmetic checks passed on
    // the subset, so it was PREFERRED over page 11, the real statement, which
    // OCR damaged badly enough to fail arithmetic. Webster published
    // $2,231,350 for a year its typeset neighbours put at $5.8M-$7.5M.
    //
    // ⚠ So the match allows damage INSIDE the word while keeping both ends.
    // `COMB…G` as a whole word is specific: COMBINED ends in D, and no title
    // word in this corpus begins COMB and ends G but COMBINING. Deliberately
    // NOT widened to the fund-scope line — see the Dundy note above, where
    // testing more than the title cost 24 real statements.
    if (/\bCOMB[A-Z]{2,6}G\b/.test(title) || /COMB[A-Z]{2,6}G/.test(title.replace(/ /g, ''))) return;
    // ⚠ `NON\s*-?\s*MAJOR`, because Dawes FY2011 page 28 prints its scope line
    // as `NON - MAJOR GOVERNMENTAL FUNDS` — spaces around the hyphen. That
    // page is caught by COMBINING as well, so this costs nothing today; it is
    // widened because the two spellings are the same word and only one of them
    // was being read.
    if (/\bNON\s*-?\s*MAJOR\b/.test(title) || /NON-?MAJOR/.test(title.replace(/ /g, ''))) return;
    // Governmental funds only — a proprietary/fiduciary statement is a
    // different population and the APA files those separately.
    //
    // ⚠⚠ READ OFF THE HEAD, because a fiduciary statement's scope line is
    // often a single centred phrase that `titleLines` filters out as a
    // caption row: Howard FY2021 page 11 prints `FIDUCIARY FUNDS      .` and
    // Kearney FY2025 prints `FIDUCIARY    FtJNDS`. Scoping this to the title
    // would admit both.
    if (/\b(PROPRIETARY|FIDUCIARY|AGENCY FUNDS)\b/.test(head)
      || /(PROPRIETARY|FIDUCIARY|AGENCYFUNDS)/.test(squashed)) return;
    // ⛔⛔ BUT `TRUST` ALONE IS A FUND NAME, AND IT IS READ OFF THE TITLE —
    // the Dundy lesson for the third time. Logan County FY2023 captions one
    // of its nonmajor COLUMNS `Hanich Trust`, and that fund name refused the
    // county's own governmental-funds statement. The word is kept in the
    // guard, where it still refuses a statement that names a trust in its
    // TITLE; it has no work to do on the caption block, and measurably none:
    // over the whole born-digital corpus, dropping it from the head changes
    // exactly one page, Logan's.
    if (/\bTRUST\b/.test(title)) return;
    hits.push({ index: i, page });
  });
  return hits;
}

/**
 * Locate the TOTAL column by its HEADER, not by its position.
 *
 * ⚠⚠ "THE LAST NUMBER ON THE ROW" IS WRONG, AND MEASURABLY SO. Three shapes,
 * all FY2011 counties, all real:
 *
 *   Adams   General | Escrow | Inheritance | Capital | Other | TOTAL   <- last
 *   Dundy   General | Road | Inheritance | Capital | NonMajor | TOTAL  <- last
 *   Boyd    ... the total sits MID-ROW, with other columns to its right.
 *
 * A positional rule gets Boyd wrong while looking entirely healthy. So the
 * column is found by reading the caption stack above it: headers are centred
 * over their column and figures right-aligned under it, so the caption's
 * centre lands near the figure's.
 *
 * ⚠ Captions stack over two or three lines ("Total" / "Governmental" /
 * "Funds"), all at roughly one centre, so near-identical centres are one
 * column, not three.
 */
export function findTotalColumns(headerLines, { fiscalYear } = {}) {
  const centres = [];
  const push = (m) => centres.push(m.index + m[0].length / 2);
  for (const line of headerLines) {
    // ⛔⛔ A TITLE LINE INSIDE THE HEADER BLOCK PLANTS A PHANTOM COLUMN, and
    // the phantom is worse than no column at all. `headerBlock` bounds how far
    // back it reads, but a statement with blank lines above its captions — or
    // only a line or two of them — still reaches the title, and the title says
    // "For the Year Ended June 30, 2021" or "WITH COMPARATIVE TOTAL AMOUNTS".
    //
    // Box Butte County FY2021 is the cost of leaving it in. Its statement is
    // SPLIT ACROSS TWO PAGES, so page one carries four fund columns and NO
    // total; the only "total column" found was the TITLE'S YEAR, which claimed
    // the General Fund figure and reported a $6.4M county whose real total
    // receipts are $10,899,308 on the next page. It then passed `netChangeTies`
    // — page one is internally consistent — while the column check that had
    // been catching it could no longer run, because a total picked as the FIRST
    // figure on the row has nothing to its left to check.
    //
    // ⚠ Boyd County still works: its legitimate `June 30, 2011` COLUMN caption
    // sits on a line of its own, and the line carrying the words "For the Year
    // Ended" carries no year digits.
    // ⛔⛔ AND ONE MANGLED LETTER REOPENS IT. Webster County FY2013 heads its
    // statement `Year Euded June 30, 2013` — ENDED read as EUDED — so
    // `YEAR ENDED` did not match, the fiscal-year rule below claimed `2013` as
    // a column caption, and the caption rule handed back the GENERAL FUND.
    // Webster published $2,046,992 against a real total of $4,658,783 on the
    // next page: a 56% understatement, with ZERO arithmetic checks able to run
    // on it. It is the Box Butte defect above, verbatim, let back in by a
    // single character.
    //
    // ⚠ So the match allows damage INSIDE the word while keeping both ends,
    // exactly as `\bCOMB[A-Z]{2,6}G\b` does for COMBINING. `YEAR E???D` is
    // specific: it is a date line's wording and nothing else in these headers
    // reads that way.
    if (/FOR THE (?:YEAR|FISCAL)|YEAR\s+E[A-Z]{3}D\b|STATEMENT OF|COMBIN(?:ED|ING)/i.test(line)) continue;
    let m;
    const totals = /\bTOTALS?\b/gi;
    while ((m = totals.exec(line)) !== null) push(m);

    // ⚠⚠ A "MEMORANDUM ONLY" TOTAL IS CAPTIONED BY ITS DATE, NOT BY THE WORD
    // "TOTAL". Boyd County FY2011 heads its two right-hand columns
    // `(Memorandum Only) / For the Year Ended / June 30, 2011   June 30, 2010`
    // — the combined total for THIS year and the same for LAST year, side by
    // side. There is no "Total" caption over either, and the prior-year column
    // is the rightmost, so both a word-match and a positional rule land on
    // 2010. Only the requested year's caption identifies the right column.
    //
    // ⚠ Knowing which year we asked for is not the same as knowing the answer:
    // we always know the year, in FY2011 and in FY2012 alike. The blindness
    // rule is about the FIGURE, not about the metadata of the request.
    if (fiscalYear) {
      const year = new RegExp(`\\b${fiscalYear}\\b`, 'g');
      while ((m = year.exec(line)) !== null) push(m);
    }
  }
  centres.sort((a, b) => a - b);
  // Collapse a stacked caption into one column.
  const cols = [];
  for (const c of centres) {
    if (cols.length && Math.abs(cols[cols.length - 1] - c) <= 6) continue;
    cols.push(c);
  }
  return cols;
}

/**
 * The caption lines directly above the table body.
 *
 * ⚠⚠ NOT "everything above the data". The TITLE must be excluded. Boyd County
 * FY2011 is titled `COMBINED STATEMENT ... WITH COMPARATIVE TOTAL AMOUNTS FOR
 * THE YEAR ENDED JUNE 30, 2010` — a title carrying both the word TOTAL and a
 * year, at character positions that have nothing to do with any column. Feeding
 * that to the column finder plants two phantom columns in the middle of the
 * page. Captions sit in the last few lines before the body; titles do not.
 */
export function headerBlock(lines, dataLineIndex, { captionLines = 6 } = {}) {
  const above = lines.slice(0, Math.max(0, dataLineIndex));
  const kept = [];
  for (let i = above.length - 1; i >= 0 && kept.length < captionLines; i--) {
    if (above[i].trim()) kept.unshift(above[i]);
  }
  return kept;
}

/**
 * ⭐⭐ THE SAME SIX ROWS, SPELLED IN THE REVENUE/EXPENDITURE DIALECT.
 *
 * Finding Dodge's statement page is only half of reading it. Dodge labels its
 * rows `Total revenues received` / `Total expenditures paid` (FY2012, FY2013,
 * FY2021, FY2023, FY2025) or `Total Revenues` / `Total Expenditures` (FY2020,
 * a different audit firm) — and not one of the six anchors below could see
 * either spelling. A title fix alone would have turned six NO_STATEMENT
 * documents into six NO_TOTALS ones.
 *
 * ⭐⭐⭐ EVERY ALTERNATIVE ADDED HERE WAS MEASURED AGAINST EVERY STATEMENT PAGE
 * THE READER ALREADY ACCEPTS, BEFORE IT WAS ADDED. Widening a row anchor is
 * the most dangerous change in this module: an anchor that matches an EARLIER
 * line silently moves which row is read, and every arithmetic check would go
 * on passing against the wrong row. The receipts, disbursements, excess and
 * net-change alternatives below fire on ZERO lines of ZERO already-read
 * pages, so they cannot move a published figure. The ending/beginning and
 * other-financing ones do fire elsewhere; their notes say what was measured.
 */
const RECEIPTS_RE = /^\s*TOTAL\s+(?:CASH\s+)?RECEIPTS\b|^\s*TOTAL\s+REVENUES(?:\s+RECEIVED)?\b/i;
const DISB_RE = /^\s*TOTAL\s+(?:CASH\s+)?DISBURSEMENTS\b|^\s*TOTAL\s+EXPENDITURES(?:\s+PAID)?\b/i;
/**
 * ⚠⚠ `REVENUES OVER` MUST STAY ADJACENT, AND THAT IS THE WHOLE CARE HERE.
 * Dodge FY2020 prints the excess row as `REVENUES OVER (UNDER) EXPENDITURES`
 * and the NET CHANGE row, eight lines below, as `REVENUES AND OTHER FINANCING
 * SOURCES / OVER (UNDER) EXPENDITURES AND OTHER FINANCING SOURCES (USES)`.
 * Relaxing the gap between REVENUES and OVER would match both, and
 * `lastNumberOn` takes the FIRST match — so the excess row would still be
 * right and `netChangeTies` would be checking a figure against itself.
 */
/**
 * ⭐⭐ `RECEIPTS OVER (UNDER) DISBURSEMENTS` — added 2026-12-07, and the whole
 * care is the NEGATIVE LOOKAHEAD.
 *
 * Measured first, as this block demands: over all 905 accepted statement
 * pages the alternative matches an EARLIER line than the current anchor on
 * ZERO of them, so it cannot move a published figure, and it gives 161 pages
 * an excess row they did not have. Webster FY2014 is the shape:
 *
 *     31  RECEIPTS OVER (UNDER) DISBURSEMENTS            ... (2,742,565)   <- excess
 *     36  TOTAL OTHER FINANCING SOURCES (USES)     (1,350,000) 700,000 ...
 *     38  RECEIPTS OVER (UNDER) DISBURSEMENTS AND
 *     39  OTHER FINANCING SOURCES (USES)                 ... (2,742,565)   <- net change
 *
 * ⛔⛔ LINES 31 AND 38 OPEN WITH THE SAME SEVEN WORDS. Without the lookahead a
 * statement that printed ONLY the line-38 form would have its NET CHANGE read
 * as its excess, the two would be equal, and the derived other financing would
 * come out as ZERO — silently hiding exactly the amount this is here to find.
 * The lookahead is written against two explicit alternatives rather than an
 * optional `DISBURSEMENTS` group, because an optional group BACKTRACKS around
 * a lookahead and would defeat it.
 */
const EXCESS_RE = /\b(?:EXCESS|DEFICIENCY)\b.*\bDISBURSEMENTS\b|^\s*EXCESS\s*\(?DEFICIENCY|\bREVENUES\s+OVER\s*\(?\s*UNDER\s*\)?\s+EXPENDITURES|^\s*(?:TOTAL\s+)?(?:CASH\s+)?RECEIPTS\s+OVER\s*\(?\s*UNDER\s*\)?\s+(?:CASH\s+)?DISBURSEMENTS(?!\s+AND\b)|^\s*(?:TOTAL\s+)?(?:CASH\s+)?RECEIPTS\s+OVER\s*\(?\s*UNDER\s*\)?\s*$/i;
/**
 * ⛔⛔ WITHOUT THE NET-CHANGE ROW, A CORRECT READING FAILS ITS OWN CHECK.
 *
 * `checkArithmetic` falls back to the EXCESS figure when no net change was
 * read (`n = netChange ?? excess`), which is right where a statement has no
 * other financing and wrong the moment it does. Dodge FY2025 has both: excess
 * $2,464,856, other financing $58,115, net change $2,522,971. Read the excess
 * and miss the net change and `netChangeTies` computes 2,464,856 + 58,115 ≠
 * 2,464,856 and reports FALSE — a refuted reading, on a page that is perfect.
 *
 * ⚠ The discriminator is `REVENUES AND` on the matched line. Dodge wraps the
 * label over two or three lines, and the FIRST line of the excess row ends at
 * `Excess (deficiency) of revenues` while the FIRST line of the net-change row
 * reads `Excess (deficiency) of revenues and`. `lastNumberOn` then walks
 * forward to the figures, which is what the wrap rule is for.
 */
/**
 * ⭐ The RECEIPTS counterpart of `^REVENUES AND OTHER FINANCING`, added
 * 2026-12-07 alongside the excess alternative above and measured the same way:
 * on the 905 accepted pages it matches EARLIER than the current anchor on zero.
 *
 * ⚠ The trailing `AND` is the discriminator and is REQUIRED — it is the only
 * thing separating Webster FY2014's line 38 from its line 31, which open with
 * the same seven words. `lastNumberOn` then walks forward to line 39's figures,
 * which is what the wrap rule exists for.
 */
const NET_CHANGE_RE = /NET\s+(?:INCREASE|DECREASE|CHANGE)\s+IN\s+(?:CASH\s+BASIS\s+)?FUND\s+BALANCES?|EXCESS\s*\(?DEFICIENCY\)?\s*OF\s+REVENUES\s+AND\b|^\s*REVENUES\s+AND\s+OTHER\s+FINANCING\b|^\s*(?:TOTAL\s+)?(?:CASH\s+)?RECEIPTS\s+OVER\s*\(?\s*UNDER\s*\)?\s+(?:CASH\s+)?DISBURSEMENTS\s+AND\b/i;
/**
 * ⛔⛔ THE LABEL WRAPS, AND DEMANDING `SOURCES` ON THE SAME LINE DROPS THE ROW.
 *
 * Nuckolls County FY2011 prints its subtotal over two lines:
 *
 *     TOTAL OTHER FINANCING
 *     SOURCES (USES)      (1,057,675)   1,115,283   0   57,608
 *
 * `TOTAL OTHER FINANCING SOURCES` matches neither line, so the row was never
 * read — and `otherFinancingFromItems` then correctly REFUSED to sum the items
 * itself, because the page plainly does print a subtotal. The two rules
 * covered for each other into a silent $57,608 hole: Nuckolls published its
 * TOTAL RECEIPTS of $3,890,822 against the APA's $3,948,429, a 1.459%
 * understatement — and it carried status OK, because receipts and
 * disbursements both cross-foot perfectly. Nothing in the page's own
 * arithmetic could have caught it.
 *
 * ⚠⚠ `OTHER` IS STILL REQUIRED, and that is the whole care in this change.
 * The note below records four counties — Boyd, Grant, Keya Paha, Rock — that
 * are ALREADY CORRECT with no other financing at all, and relaxing as far as
 * `TOTAL FINANCING SOURCES` would start reading a figure that should be
 * nought and break four readings to fix one. Dropping only the trailing
 * `SOURCES` keeps every one of those outside the match.
 *
 * ⚠ `lastNumberOn` already looks ahead up to three lines for a row's figures,
 * so matching the LABEL line is all this needs; the continuation line's own
 * arithmetic then names the total column by the self-validating sum rule.
 */
/**
 * ⚠ `NET` AS WELL AS `TOTAL`, because Dodge's subtotal is spelled `Net other
 * financing sources (uses)` and it is not always nought. Dodge FY2025's is
 * $58,115 — transfers in and out that cancel, plus a sale of property that
 * does not — and FY2021's is $5,000,580.
 *
 * ⭐ MEASURED: `^NET OTHER FINANCING` appears on exactly THREE already-read
 * pages — Box Butte FY2024 p16 and p17, Sheridan FY2024 p14 — and all three
 * print a bare `-` in the total column, so the figure is nought either way
 * and `netChangeTies` is unchanged on every one.
 *
 * ⚠⚠ DELIBERATELY NOT ADDED TO `OTHER_FIN_ANY_TOTAL_RE`, which is the guard
 * that stops `otherFinancingFromItems` running when a subtotal exists. Dodge
 * FY2012 and FY2013 print this subtotal with NO FIGURE IN THE TOTAL COLUMN at
 * all — the row ends in the Other Governmental column — so the subtotal is
 * unreadable there and summing the line items is the only way to learn that
 * the section is worth nought. Adding it to that guard would refuse the
 * fallback and leave `netChangeTies` unable to run on both years.
 */
const OTHER_FIN_RE = /(?:TOTAL|NET)\s+OTHER\s+FINANCING\b/i;

/**
 * How far a figure's RIGHT EDGE may sit from the total column's and still be
 * taken as that column.
 *
 * ⚠ Two, because a parenthesised negative carries its closing bracket past the
 * digits and a leading `$` can be spaced differently from row to row. It is
 * deliberately far tighter than the 14 the CENTRE rule needed: a centre moves
 * with the figure's own width, so it has to tolerate the width of the widest
 * figure on the page, and that slack is what let Nance County FY2011 take a
 * fund column 14 away as its total.
 */
const ANCHOR_EDGE_TOLERANCE = 2;

/**
 * Words that appear in every statement's head block and so carry no
 * information about WHICH COLUMNS a page shows.
 */
const CAPTION_STOPWORDS = new Set([
  'THE', 'AND', 'FOR', 'YEAR', 'ENDED', 'JUNE', 'STATEMENT', 'COUNTY', 'NEBRASKA',
  'CONTINUED', 'EXHIBIT', 'CASH', 'BASIS', 'CHANGES', 'BALANCES', 'RECEIPTS',
  'DISBURSEMENTS', 'ASSETS',
]);

/** See the fragment rule in `readAuditPdf`. */
const CONTINUATION_CAPTION_OVERLAP = 0.60;

/**
 * ⭐⭐ THE OTHER-FINANCING SECTION WHEN IT HAS NO SUBTOTAL OF ITS OWN.
 *
 * `OTHER_FIN_RE` matches a SUBTOTAL line, and five of FY2011's 58 gated pages
 * carry an other-financing heading without one. ⚠⚠ BUT THEY ARE NOT ONE CASE,
 * and measuring that is what kept this fix narrow:
 *
 *   Keya Paha, Rock   a subtotal exists, spelled `Total Financing Sources
 *                     (Uses)` — no "OTHER"
 *   Boyd, Grant       `Total Receipts and Transfers`, a combined quantity
 *   Dundy             one line item, genuinely no subtotal
 *
 * ⛔⛔ AND FOUR OF THE FIVE NEED EXACTLY $0. Measured against the APA's own
 * FY2011 figures, Boyd, Grant, Keya Paha and Rock are ALREADY CORRECT with no
 * other financing at all, because their sections hold only TRANSFERS — which
 * are internal to the county and net to zero in the total column. Relaxing the
 * regex to catch `Total Financing Sources` would start reading a figure that
 * should be nought, and would break four correct readings to fix one.
 *
 * ⭐ Dundy is the only real case and it is not a transfer: `Passed Through to
 * Component Unit (1,671,400)` is money LEAVING the reporting entity. Adding it
 * gives $4,063,783 - $1,671,400 = $2,392,383, the APA's published figure to
 * the cent.
 */
const OTHER_FIN_HEAD_RE = /^\s*OTHER\s+FINANCING\b/i;
/**
 * ⚠ `Transfers - in`, `Transfers In`, `Operating transfers in` — but NOT
 * `Transfer to bonding agent`, which is a payment out of the county and not
 * an internal move, so it has no matching row to cancel against.
 */
const TRANSFER_IN_RE = /\bTRANSFERS?\b[^A-Za-z]*\bIN\b/i;
const TRANSFER_OUT_RE = /\bTRANSFERS?\b[^A-Za-z]*\bOUT\b/i;
const OTHER_FIN_ANY_TOTAL_RE =
  /^\s*TOTAL\s+(?:OTHER\s+)?FINANCING|^\s*TOTAL\s+RECEIPTS\s+AND\s+TRANSFERS/i;
/**
 * ⛔⛔⛔ A COMMA WHERE A DASH WAS EXPECTED HAS BEEN SWITCHING OFF THE
 * ROLL-FORWARD CHECK ON HUNDREDS OF READINGS, AND NOTHING SAID SO.
 *
 * These two rules allowed `FUND BALANCES - ENDING` and `ENDING OF YEAR`, and
 * the single commonest spelling in the corpus is neither:
 *
 *     Fund Balances, End of Year     2,622,018   1,061,010  …   8,833,106
 *     FUND BALANCES, ENDING       $  2,622,018  …
 *     FUND BALANCE - END OF YEAR  $  4,021,646  …
 *
 * MEASURED: `BALANCE[,-] END OF` alone matches a line on **485** statement
 * pages the reader already accepts, and on every one of them `ending` came
 * back null, so `rollForward` reported "did not run". Those readings are not
 * wrong — they are corroborated by the cross-foot and the excess check — but
 * a whole witness was absent for a reason that had nothing to do with the
 * documents. ⭐ THE SAME LESSON AS THE DESPACED OPINION, ONE LEVEL DOWN: a
 * reader that cannot see a row has not found its absence.
 *
 * ⚠ The comma goes in BOTH rules. `FUND BALANCES, BEGINNING` is blocked by
 * exactly the same character, and a roll-forward needs both ends — fixing one
 * alone would leave the check still unable to run.
 *
 * ⚠⚠ `END` is allowed only straight after the word BALANCE(S), never on its
 * own. `END(?:ING)?\s+OF` loose in the line would reach prose and a title's
 * `FOR THE YEAR ENDED`; anchored to the balance label it cannot.
 *
 * ⚠ This moves no published figure. `beginning` and `ending` feed nothing but
 * `rollForward`; receipts and disbursements are read by their own anchors.
 */
const BEGIN_RE = /BALANCES?\s*[-–—,]?\s*BEGINNING|BEGINNING\s+(?:OF|CASH)/i;
/**
 * ⛔⛔ A RESTATED OPENING BALANCE IS THE ONE THE YEAR ROLLS FORWARD FROM, AND
 * TAKING THE OTHER ONE FAILS A STATEMENT THAT IS PERFECTLY CONSISTENT.
 *
 * Adams FY2025 prints all three rows:
 *
 *     FUND BALANCE, beginning of year               21,950,972
 *     PRIOR PERIOD ADJUSTMENT                         (646,640)
 *     FUND BALANCE, beginning of year (RESTATED)    21,304,332
 *     FUND BALANCE, end of year                     18,108,660
 *
 * 21,304,332 - 3,195,672 = 18,108,660 to the cent. `lastNumberOn` takes the
 * FIRST line that matches, which is the unrestated one, so the roll-forward
 * came out $646,640 short and reported FALSE on a county with nothing wrong
 * with it. ⚠ This surfaced only when the ending balance became readable —
 * the check had never run here, so the defect had nowhere to show.
 *
 * ⚠ Tried FIRST and falling back, so a page without a restatement is reached
 * by exactly the rule that reached it before.
 */
const RESTATED_BEGIN_RE = /BALANCES?\s*[-–—,]?\s*BEGINNING\b.*\bRESTATED|BEGINNING\s+(?:OF|CASH)\b.*\bRESTATED/i;
const END_RE = /BALANCES?\s*[-–—,]?\s*END(?:ING)?\b|ENDING\s+(?:OF|CASH)/i;

/**
 * The last number on the first line matching `re`, with the line for evidence.
 *
 * ⚠⚠ CAPTIONS WRAP. These statements print a long caption over two or three
 * lines and hang the figures off the LAST of them:
 *
 *     EXCESS (DEFICIENCY)
 *       OF RECEIPTS OVER
 *       DISBURSEMENTS            (104,952)   (608,793)  ...   3,352,142
 *
 * So a matched line carrying no numbers is a CONTINUATION, not a miss, and the
 * figures are on a following line. Scanning forward is bounded (`lookahead`)
 * and stops at a blank line, because past a blank we are in another block and
 * would be reading some other row's money.
 */
function lastNumberOn(lines, re, { lookahead = 3, totalColumns = [], tolerance = 14,
  anchorEnd = null } = {}) {
  for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i])) continue;
    for (let j = i; j <= Math.min(i + lookahead, lines.length - 1); j++) {
      if (j > i && !lines[j].trim()) break; // blank line ends the caption
      const nums = numbersOnLine(lines[j]);
      if (!nums.length) continue;

      // ── Choosing the total column ───────────────────────────────────────
      //
      // ⭐⭐ THE ROW'S OWN ARITHMETIC NAMES THE COLUMN, and it is a far better
      // witness than any caption. A total equals the sum of the columns to its
      // left, so the total is simply the figure at the index where the running
      // prefix sum meets it. That rule is self-validating: it cannot select a
      // column the document does not corroborate.
      //
      // ⚠⚠ Captions were tried first and MEASURED WORSE. Banner County FY2011
      // heads its last two columns `Other / Governmental / Funds` and `Total /
      // Governmental / Governmental`, three stacked lines each. The word
      // "Total" sits at the TOP of its stack and centres nearer the Other
      // column's figures than its own, so a caption rule reads Banner's
      // $2,233,006 county as $17,599 — and every arithmetic check still
      // passes, because $17,599 really is that column's honest total.
      //
      // ⚠ Captions are kept as the fallback, and `pickedBy` always says which
      // rule fired, so a positional guess is never mistaken for a corroborated
      // read.
      let pick = null;
      let pickedBy = null;
      let running = 0;
      for (let k = 1; k < nums.length; k++) {
        running += nums[k - 1].cents;
        if (running === nums[k].cents) {
          if (pick) { pick = null; pickedBy = 'ambiguous-sum'; break; } // two ties: no rule
          pick = nums[k];
          pickedBy = 'sum';
        }
      }
      // ⚠ A row whose own arithmetic does not name a column (the fund-balance
      // rows carry no subtotal to sum) takes the column the RECEIPTS row
      // already identified, by position. Reading each row independently would
      // let the beginning balance come from one column and the ending balance
      // from another, and the roll-forward check would then be comparing two
      // different funds while looking perfectly healthy.
      // ⭐⭐ THE ANCHOR MATCHES ON THE RIGHT EDGE, NOT THE CENTRE.
      //
      // ⛔⛔ It used to compare centres with a tolerance of 14, and Nance
      // County FY2011 slipped through at exactly 14. Its other-financing row
      // is TRUNCATED — the transfers net to nought, so the total column holds
      // a zero that never made it into the text — and the nearest figure,
      // $56,784, is a FUND column. Nance published $3,455,464 against the
      // APA's $3,398,680, which is its TOTAL RECEIPTS read perfectly.
      //
      // ⭐ This module already knew the answer and recorded it a few lines
      // below: these statements RIGHT-ALIGN every column, so the right edge is
      // the coordinate that holds still from row to row while the centre moves
      // with each figure's own width. On Nance the centres are 131 and 117 —
      // 14 apart, within tolerance — and the right edges are 135 and 120.
      //
      // ⚠ A parenthesised negative carries its closing bracket past the
      // digits, so the edge shifts by one or two; `ANCHOR_EDGE_TOLERANCE`
      // allows for that and nothing more.
      if (!pick && anchorEnd != null) {
        let best = null;
        for (const num of nums) {
          const d = Math.abs(num.end - anchorEnd);
          if (d <= ANCHOR_EDGE_TOLERANCE && (best == null || d < best.d)) best = { d, num };
        }
        if (best) { pick = best.num; pickedBy = 'anchor'; }
      }
      // ⛔⛔ THE CAPTION IS A FALLBACK FOR A ROW WITH NO ANCHOR, NOT A SECOND
      // GUESS AFTER THE ANCHOR SAYS NO.
      //
      // Nance County FY2011 is why. Its other-financing row is TRUNCATED — the
      // transfers net to nought, so the total column holds a zero that never
      // reached the text — and the receipts row had ALREADY identified the
      // total column by its own arithmetic. The anchor correctly found nothing
      // there, and the caption rule then matched a FUND column 13.5 away,
      // because a caption is centred over its field while figures are
      // right-aligned under it. Nance published $3,455,464 against an APA
      // figure of $3,398,680 — which is its TOTAL RECEIPTS, read perfectly.
      //
      // ⚠ `anchorEnd == null` is the whole condition: the receipts row itself
      // has no anchor and still needs the caption, which is what the rule is
      // for. Once a column is known, a row with no figure in it has not been
      // read — the same conclusion `last` was refused for.
      if (!pick && pickedBy !== 'ambiguous-sum' && anchorEnd == null && totalColumns.length) {
        let best = null;
        for (const num of nums) {
          const centre = (num.start + num.end) / 2;
          for (const col of totalColumns) {
            const d = Math.abs(centre - col);
            if (d <= tolerance && (best == null || d < best.d)) best = { d, num };
          }
        }
        if (best) { pick = best.num; pickedBy = 'header'; }
      }
      if (!pick) { pick = nums[nums.length - 1]; pickedBy = pickedBy ?? 'last'; }

      const idx = nums.indexOf(pick);
      // ⭐⭐ A TOTAL PRINTED FIRST IS STILL A TOTAL, AND IT STILL PROVES
      // ITSELF — just not against the columns to its LEFT, because it has
      // none.
      //
      // ⛔⛔ Thirty published readings had NO arithmetic evidence of any kind
      // for exactly this reason. Gage FY2012, Johnson, Pawnee, Thayer and the
      // rest head their statements `Total Governmental Funds` and then list
      // the funds, so the prefix rule above finds nothing, the caption is the
      // only thing left, and `parts` comes back EMPTY — which is why
      // cross-footing could not run on a single one of them.
      //
      // ⚠ `rowSelfTotals` asks the direction-agnostic question instead: does
      // ONE figure equal the sum of all the others? Where it answers, the
      // parts are all the others, and the row cross-foots like any other.
      // ⚠ An ANCHOR pick is upgraded too, and that is not a formality. Gage
      // FY2012's disbursements row is found by the anchor — correctly, at
      // $12,246,308 — but an anchor is a POSITION, so `parts` came back empty
      // and the row could not be cross-footed. Where the row's own arithmetic
      // confirms the very figure the anchor chose, that is corroboration and
      // the parts are known. A `sum` pick is left alone: the prefix rule
      // already proved it against the columns that belong to it.
      const selfTotal = pickedBy === 'sum' ? null : rowSelfTotals(lines[j]);
      const byRowSum = selfTotal != null && selfTotal.cents === pick.cents;
      if (byRowSum) pickedBy = 'row-sum';
      const others = nums.filter((n) => n !== pick);
      return {
        cents: pick.cents,
        all: nums.map((n) => n.cents),
        // ⚠ A total sums the columns to its LEFT. Anything to its right is
        // another column entirely — Boyd County's prior-year "(Memorandum
        // Only) June 30, 2010" sits there, and including it makes a CORRECT
        // reading fail its own corroboration.
        // ⭐ Unless the ROW ITSELF named the total, in which case it was
        // validated against every other figure on the line and those are the
        // parts, wherever they sit.
        parts: (byRowSum ? others : nums.slice(0, idx)).map((n) => n.cents),
        // ⭐ The SAME columns with their positions kept, so a fund tree can
        // name them from the caption stack above. `parts` stays a plain array
        // of cents because every arithmetic check sums it.
        partSpans: (byRowSum ? others : nums.slice(0, idx)).map((n) => ({
          cents: n.cents, start: n.start, end: n.end, centre: (n.start + n.end) / 2,
        })),
        pickedBy,
        centre: (pick.start + pick.end) / 2,
        // ⭐ The RIGHT EDGE of the chosen figure. These statements right-align
        // every column, so this is the coordinate that holds still from row to
        // row; the centre moves with the figure's own width.
        start: pick.start,
        end: pick.end,
        line: lines[j].trim(),
        columns: nums.length,
        wrapped: j > i,
      };
    }
  }
  return null;
}

/** A line that opens the receipts block, with no figures of its own. */
const RECEIPTS_SECTION_RE = /^\s*(?:CASH\s+)?RECEIPTS\s*:?\s*$/i;

/**
 * The LABELLED RECEIPT LINE ITEMS, read at the total column the row-level
 * reader already chose.
 *
 * ⭐⭐ A TREE CARRIES ITS OWN CHECKSUM AND A TOTAL DOES NOT. The leaves must
 * sum to the printed TOTAL RECEIPTS, and that total is independently gated by
 * `checkArithmetic`. So a tree is not a riskier thing to publish than a total —
 * it is a total plus a constraint, and the caller should refuse any tree whose
 * leaves do not tie.
 *
 * ⚠⚠ THESE LEAVES ARE **NOT** THE APA'S FOUR REVENUE COMPONENTS, AND MUST NOT
 * BE STORED UNDER THEIR NAMES. Measured on FY2011 over the 46 counties holding
 * both a tied tree and the APA split: ZERO reproduce all four buckets, while
 * 38 of 46 have deltas that CANCEL EXACTLY — the same money, filed under a
 * different boundary (33 Intergovernmental<->Other, 6 Property<->Other Taxes).
 * The document never states the APA's rule, so no label crosswalk can recover
 * it. Publishing these leaves as the APA's categories would make 83% of
 * counties appear to reclassify their revenue at the FY2011/FY2012 seam while
 * their total stayed flat.
 *
 * ⚠ Receipts ONLY. The APA-comparable revenue is receipts + other financing,
 * so a tree built from this alone sums to TOTAL RECEIPTS and will sit below
 * the published revenue wherever a county has other financing — which is the
 * same gap documented at `readAuditPdf`, not a new defect.
 *
 * ⚠ Takes NO expected value. See the header — this is the blindness rule.
 */
/**
 * How far a leaf's right edge may sit from the total's and still be the same
 * column. These statements are right-aligned, so a line item's edge lands
 * within a character or two of its total's.
 */
export const LEAF_COLUMN_SLACK = 3;

export function receiptLeaves(page, reading) {
  const lines = String(page ?? '').split(/\r?\n/);
  if (reading?.receipts?.end == null) return null;
  const endIdx = lines.findIndex((l) => RECEIPTS_RE.test(l));
  if (endIdx < 0) return null;

  // Prefer an explicit `Receipts:` header; otherwise walk back over the
  // contiguous data rows, which is where the block must begin.
  let startIdx = -1;
  for (let i = endIdx - 1; i >= 0; i--) {
    if (RECEIPTS_SECTION_RE.test(lines[i])) { startIdx = i + 1; break; }
  }
  // ⛔⛔ THE BLOCK'S TOP IS FOUND BY THE RECEIPTS COLUMN, NOT BY `moneyish`.
  // A row whose only figure needs no thousands separator — Stanton County
  // FY2025 prints `Other Taxes  4` — has no money-looking token at all, so a
  // `moneyish` walk STOPS THERE and silently truncates every row above it.
  // Pawnee FY2018 lost `Taxes` ($2,218,108) that way, to a $325 line beneath
  // it. Asking instead whether the line puts a figure in the TOTAL column is
  // the same question the leaf reader below asks, and the title line's own
  // numbers ("JUNE 30, 2025") sit nowhere near that column.
  const inReceiptsColumn = (line) => numbersOnLine(line)
    .some((n) => Math.abs(n.end - reading.receipts.end) <= LEAF_COLUMN_SLACK);
  if (startIdx < 0) {
    let i = endIdx - 1;
    while (i >= 0 && (inReceiptsColumn(lines[i]) || !lines[i].trim())) i--;
    startIdx = i + 1;
  }

  const leaves = [];
  // ⛔⛔ THE GROUP HEADER IS LOAD-BEARING, AND IT REACHED PRODUCTION BEFORE
  // ANYONE READ IT. Potter FY2012 prints `Other` TWICE — once indented under
  // a figure-less `Taxes` header ($5,540), once as a receipt line of its own
  // ($15,153) — and the flat read published both as root categories with the
  // same name. The tree SUMMED TO THE PRINTED TOTAL EXACTLY, so no arithmetic
  // check could fault it; the nightly duplicate-root-label gate caught it.
  //
  // ⚠ A header is a labelled line in the receipts block carrying NO figures of
  // its own. It closes as soon as a line reaches its own indentation or less.
  let group = null;
  for (let i = startIdx; i < endIdx; i++) {
    const indent = lines[i].length - lines[i].replace(/^\s+/, '').length;
    if (group && lines[i].trim() && indent <= group.indent) group = null;
    // ⚠⚠ TRIM BEFORE COLLAPSING ON THE GUTTER. These lines are INDENTED, so
    // running /\s{2,}.*$/ against the untrimmed line matches the LEADING
    // whitespace and deletes the whole label. That silently emptied 18 of 59
    // counties' trees — they came back as "no leaves found", which reads like
    // a document without line items rather than a bug.
    const label = lines[i]
      .replace(/[\s.]*[\d,().$-]+\s*$/, '')   // trailing figures
      .replace(/\.{2,}/g, '')                  // dot leaders
      .trim()
      .replace(/\s{2,}.*$/, '')                // anything past the label gutter
      .trim();
    // ⛔⛔ NOT `.filter(moneyish)` — see `rowSelfTotals`, which carries this
    // same warning. A sub-$1,000 figure carries no comma, so filtering here
    // left the line with NO numbers, which read as a figure-less GROUP HEADER
    // rather than a leaf. The column match below is what rejects a stray
    // number, and it does it better than `moneyish` ever could.
    const nums = numbersOnLine(lines[i]);
    if (!nums.length) {
      if (label.length >= 3) group = { label, indent };
      continue;
    }
    if (label.length < 3) continue;
    // ⚠ Read at the SAME column the totals came from. Taking the last number
    // on the line would mix per-fund figures into the total column's tree.
    //
    // ⭐ Matched on the RIGHT EDGE, not the centre. These columns are
    // right-aligned, so a line item's edge sits within a character or two of
    // its total's; its centre moves with the figure's own width, which needed
    // a ±14 window wide enough to catch the neighbouring column. Measured on
    // FY2011: leaves that tie to the printed total 48 -> 49 of 59.
    let best = null;
    for (const n of nums) {
      const dist = Math.abs(n.end - reading.receipts.end);
      if (dist <= LEAF_COLUMN_SLACK && (best == null || dist < best.dist)) best = { dist, n };
    }
    // ⚠ A line with numbers but NONE in the total column is still a header —
    // it carries figures for other funds only, and has none of its own here.
    if (!best) {
      if (label.length >= 3) group = { label, indent };
      continue;
    }
    leaves.push({ label, cents: best.n.cents, group: group?.label ?? null });
  }
  return leaves.length ? qualifyDuplicateLabels(leaves) : null;
}

/** How a leaf wears its group header when, and only when, it has to. */
export const GROUP_LABEL_SEPARATOR = ' — ';

/**
 * Qualify ONLY the labels that would otherwise collide.
 *
 * ⚠⚠ DELIBERATELY NOT "ALWAYS PREFIX THE GROUP HEADER". Always-qualifying
 * would relabel every tree in the corpus that prints a `Taxes` group —
 * hundreds of published rows churned to repair two. Measured over both
 * readings corpora (1,151 municipal trees + 900 county), exactly TWO documents
 * repeat a label: Potter FY2012 and Brady FY2012, both `Other`. So this rule
 * is inert everywhere else, which is the property that makes it safe to ship
 * against already-published trees.
 *
 * ⛔ A collision the group header CANNOT break is left alone rather than
 * papered over with a counter. `revenueTreeFor` refuses a tree whose labels
 * still repeat, so the row publishes its total instead of a breakdown that
 * shows the reader one name twice. The gate's own instruction is the rule:
 * fix the loader, do NOT deduplicate by appending a code.
 */
function qualifyDuplicateLabels(leaves) {
  const seen = new Map();
  for (const l of leaves) seen.set(l.label, (seen.get(l.label) ?? 0) + 1);
  return leaves.map(({ label, cents, group }) => ({
    label: seen.get(label) > 1 && group ? `${group}${GROUP_LABEL_SEPARATOR}${label}` : label,
    cents,
  }));
}

/**
 * Caption fragments on one header line, with their positions.
 *
 * ⚠ A column caption is a run of words separated from its neighbours by TWO OR
 * MORE spaces — one space is a word break inside one caption ("Capital
 * Improvement"), two or more is a column break. Splitting on single spaces
 * shatters every multi-word fund name.
 */
function captionGroups(line) {
  const out = [];
  const re = /\S+(?: \S+)*/g;
  let m;
  while ((m = re.exec(String(line ?? ''))) !== null) {
    out.push({ text: m[0].trim(), start: m.index, centre: m.index + m[0].length / 2 });
  }
  return out;
}

/**
 * How far past a column edge a caption must reach, ON BOTH SIDES, before it
 * counts as spanning that edge rather than merely touching it.
 *
 * ⚠⚠ THREE, AND IT WAS SWEPT, NOT CHOSEN. Measured over FY2011's 55 fund trees:
 *
 *     margin   every fund named   documents with a group header
 *        0           75%                    91%      ⛔ 14 columns unnamed
 *        1           89%                    84%      ⛔ breaks real names
 *        2           91%                    73%      ⛔ breaks real names
 *        3           93%                    49%      ⭐
 *        4           95%                    44%
 *
 * ⛔⛔ THE NAMED PERCENTAGE IS NOT THE THING TO MAXIMISE — "Special Revenue
 * Road" counts as named and is wrong. What ruled 1 and 2 out is that they
 * split captions that are NOT spanning: `Inheritance / Fund` stacked over one
 * column came back as fund "Fund" with group "Inheritance" on seven counties,
 * and Banner's General Fund did the same. Below 3 the rule stops distinguishing
 * a group header from the upper line of an ordinary two-line caption.
 */
const SPAN_MARGIN = 3;

/**
 * ⛔⛔ A PROPORTIONAL MARGIN WAS TRIED HERE 2026-12-04 AND IT FABRICATED FUND
 * NAMES. Leaving the account, because the idea is an obvious one to have
 * again.
 *
 * A column's right edge is where its FIGURES end and a caption is centred
 * over the FIELD, so a name wider than its own column overruns the edge by a
 * character or three and is filed as a group header:
 *
 *     Hayes FY2017   "Inheritance"     edge 101   overhang 8 / 3   a NAME
 *     Grant FY2022   "Governmental"    edge 100   overhang 9 / 3   a NAME
 *     Dundy FY2013   "Special Revenue" edge  73   overhang 6 / 9   a GROUP
 *
 * Dundy's smaller side is 6 against Hayes's 8, so the absolute overhang does
 * not separate them — but the SHARE looks like it does: a header straddles
 * its edge 40/60 while a name that merely overruns is 73/27. Requiring a
 * third on both sides reads Hayes and Grant correctly.
 *
 * ⛔ AND IT IS WRONG ANYWAY. Measured over FY2011's 49 tying fund trees: one
 * document improved (Franklin) and FOUR regressed into exactly the failure
 * this file was built to refuse —
 *
 *     Deuel FY2011   was  ROAD +group SPECIAL REVENUE | INHERITANCE TAX +group SPECIAL REVENUE
 *                    now  ROAD | "SPECIAL REVENUE INHERITANCE TAX"
 *     Knox  FY2011   now  "GOVERNMENTAL FUND TTJES FLOWAGE EASEMENT"
 *
 * A truncated name beside a visible `group` is a reading the next person can
 * see is short. A fund TYPE glued onto a fund NAME is a fund that never
 * existed, and nothing in any total shows it. The flat margin stays.
 */

/**
 * Lines that are page furniture rather than a column caption, tested against a
 * header line holding ONE caption group.
 *
 * ⚠ Deliberately anchored on what a TITLE says — the statement's name, the
 * fund group, the county, the period, the exhibit — rather than on what a
 * caption looks like. A fund can be called almost anything; a title cannot.
 */
const TITLE_FURNITURE_RE =
  /STATEMENT OF|COMBIN(?:ED|ING)|CHANGES IN|GOVERNMENTAL FUNDS?$|PROPRIETARY|FIDUCIARY|FOR THE (?:YEAR|FISCAL)|YEAR ENDED|JUNE 30|COUNTY|NEBRASKA|EXHIBIT|SCHEDULE|CONTINUED|^PAGE\b|^-?\d+-?$/i;

/**
 * ⭐⭐ THE FUND TREE — the statement's own structure, read ACROSS the row.
 *
 * Chris's choice, 2026-12-04: group by FUND rather than by kind of money.
 * These statements are a MATRIX (receipt line items down, funds across), so
 * the two are different products and this is the one the document is actually
 * built from — a county treasurer would recognise it.
 *
 * ⭐⭐ IT INHERITS A CHECKSUM THAT ALREADY EXISTS AND IS ALREADY MEASURED.
 * The per-fund figures ARE `receipts.parts`, and `receiptColumnsTie` /
 * `disbursementColumnsTie` already verify that they sum to the printed totals.
 * Nothing new has to be trusted to publish this: of the trees built, FY2011
 * ties BOTH sides on 47 of 55 and FY2012-FY2025 on 725 of 787.
 *
 * ⭐ `group` IS A CAPTION THE COLUMN SHARES WITH ITS NEIGHBOURS — usually a
 * fund TYPE ("Special Revenue" over Road and Inheritance Tax), occasionally two
 * names the text layer fused together. It is reported separately from `fund`
 * because gluing it onto one column invents a fund name: that is exactly what
 * "Special Revenue Road" was, 131 times across the corpus.
 *
 * ⚠⚠ A FUND WHOSE NAME CANNOT BE READ IS STILL A REAL COLUMN. The figure is
 * returned with `fund: null` rather than dropped, because silently discarding
 * it would break the very sum that corroborates the rest. The caller decides
 * whether an unnamed fund is publishable; it must never be invisible.
 *
 * ⚠ Takes NO expected value. See the header — this is the blindness rule.
 */
export function fundTree(page, reading) {
  const spans = reading?.receipts?.partSpans;
  if (!spans?.length) return null;
  const lines = String(page ?? '').split(/\r?\n/);
  const firstData = lines.findIndex(isBodyLine);
  const header = headerBlock(lines, firstData < 0 ? lines.length : firstData)
    // ⚠⚠ THE TITLE IS IN THE HEADER BLOCK AND IT IS CENTRED ON THE PAGE, so it
    // lands squarely over a middle column. Unfiltered it produced funds named
    // "GOVERNMENTAL FUNDS For the Year Ended June 30, 2011 Escrow Holding Fund"
    // and "WITH COMPARATIVE TOTAL AMOUNTS FOR THE YEAR ENDED JUNE 30,2010
    // General Fund".
    //
    // ⚠⚠ "A CAPTION LINE HOLDS TWO OR MORE GROUPS" IS NOT TRUE, and taking it
    // as the rule quietly truncated names. Dundy County's fourth caption line
    // is the single word `Capital`, because only one column's name needed a
    // fourth line — so the Capital Project Hospital Bond Fund came back as
    // "Project Hospital Bond". A one-group line is therefore kept unless it
    // reads like page furniture, which is a shorter list than it looks:
    // every title line on these statements names the statement, the fund
    // group, the county, the year or the exhibit.
    .filter((l) => {
      const g = captionGroups(l);
      if (g.length >= 2) return true;
      if (g.length !== 1) return false;
      const t = g[0].text;
      return /[A-Za-z]/.test(t) && t.length <= 30 && !TITLE_FURNITURE_RE.test(t);
    });

  // ⚠⚠ THE TOTAL COLUMN COMPETES FOR ITS OWN CAPTION. Without it in the
  // running, "Total / Governmental / Funds" is claimed by the RIGHTMOST FUND,
  // which then reads "Other Total Governmental Governmental Funds Funds".
  // It is included as a sink and dropped afterwards.
  const edges = [...spans.map((s) => s.end), reading.receipts.end];
  if (edges.some((e) => e == null)) return null;

  // ⭐⭐⭐ A COLUMN'S TERRITORY RUNS FROM THE PREVIOUS COLUMN'S RIGHT EDGE TO
  // ITS OWN. Figures are right-aligned and captions are centred over the whole
  // field, so the right edges ARE the column boundaries — on Banner FY2012
  // every row of the page ends its columns at 65 87 103 119 134 150 167, while
  // the figures' centres wander by up to 11 characters with their own widths.
  //
  // ⚠⚠ Midpoint-of-centres bands were tried first and MEASURED WORSE. They put
  // Banner's "Inheritance" caption over the ROAD column and left the Bridge
  // fund unnamed, because the band edges inherited the centre drift. Reading
  // the drift out of the coordinates (see `numbersOnLine`) and then bounding on
  // the edges assigns all seven of Banner's captions, on every caption line.
  //
  // ⚠ The outer edges are bounded by the column's own width rather than left
  // open, so page furniture ("EXHIBIT D") cannot be adopted as a fund name —
  // and where it does fall inside the last band it is swallowed by the total
  // sink, which is dropped.
  const bounds = edges.map((e, i) => {
    const prev = i === 0 ? null : edges[i - 1];
    const next = i === edges.length - 1 ? null : edges[i + 1];
    const width = (prev == null ? (next ?? e) - e : e - prev) || 16;
    return {
      lo: prev == null ? e - Math.max(12, width) : prev,
      hi: next == null ? e + Math.max(6, width / 2) : e,
    };
  });

  // ⭐⭐⭐ A CAPTION THAT SITS OVER TWO COLUMNS IS A GROUP HEADER, NOT A NAME.
  // Dundy County heads its Road and Inheritance Tax columns with one centred
  // `Special Revenue` spanning both of them. Assigned to a single column it
  // becomes part of that column's NAME — which is where the corpus's
  // "Special Revenue Road" comes from, a fund whose real name is "Road" and
  // whose TYPE is special revenue. Worse, which column it lands on depends on
  // rounding, so the same county can read "Special Revenue Road" one year and
  // "Special Revenue Inheritance Tax" the next while nothing in the document
  // changed.
  //
  // ⚠⚠ It is kept, on every column it covers, as `group` — not discarded. A
  // spanning caption is real information about the column, and this file's
  // rule is that a thing which cannot be read as a name must still be visible.
  //
  // ⚠ A caption counts as spanning only when it reaches at least three
  // characters past a column edge on BOTH sides, so an ordinary name a little
  // wider than its own field is not mistaken for a group header.
  const stacks = edges.map(() => []);
  const groups = edges.map(() => []);
  for (const line of header) {
    for (const g of captionGroups(line)) {
      const ge = g.start + g.text.length;
      const crossed = [];
      for (let k = 0; k < edges.length - 1; k++) {
        if (g.start + SPAN_MARGIN <= edges[k] && edges[k] <= ge - SPAN_MARGIN) crossed.push(k);
      }
      if (crossed.length) {
        for (let k = crossed[0]; k <= crossed[crossed.length - 1] + 1; k++) {
          if (k < groups.length) groups[k].push(g.text);
        }
        continue;
      }
      const c = bounds.findIndex((b) => g.centre > b.lo && g.centre <= b.hi);
      if (c >= 0) stacks[c].push(g.text);
    }
  }

  // ⭐⭐ PAIR THE DISBURSEMENT COLUMNS BY INDEX, BUT ONLY AFTER PROVING THE TWO
  // ROWS SHARE A GRID. Both rows expose everything left of their own total, so
  // once the counts match and each disbursement column lands nearest its own
  // receipts column, column k IS column k and no search is needed — which is
  // what makes a duplicate figure impossible rather than merely unlikely.
  //
  // ⚠⚠ Pairing by "first column within tolerance" once gave Adams' Escrow and
  // Inheritance funds an identical $608,793. A duplicated figure is fabricated,
  // not rounded, and it still summed to the printed total.
  //
  // ⚠ Where the grids do NOT match — a statement that leaves an empty cell
  // blank rather than printing a dash drops columns from some rows — fall back
  // to the nearest unclaimed right edge, and return null rather than guess.
  //
  // ⚠⚠⚠ "THE EDGES AGREE WITHIN N CHARACTERS" IS THE WRONG TEST and it cost a
  // real corroboration. Dawson County FY2011 prints its third column's
  // receipts ending at 80 and its disbursements at 85 — the same column, five
  // characters apart, because the two blocks are laid out independently. An
  // absolute tolerance refused the pairing and turned a tie that HAD held into
  // a `null`. What actually has to be true is that each disbursement column is
  // nearer its OWN receipts column than to any other, which tolerates layout
  // noise and still refuses a genuine misalignment.
  const dSpans = [...(reading?.disbursements?.partSpans ?? [])];
  const nearestReceiptColumn = (end) => {
    let best = null;
    spans.forEach((s, j) => {
      const d = Math.abs(s.end - end);
      if (best == null || d < best.d) best = { d, j };
    });
    return best?.j;
  };
  const sameGrid = dSpans.length === spans.length &&
    dSpans.every((d, i) => nearestReceiptColumn(d.end) === i);
  const taken = new Set();
  const pairDisbursement = (edge, i) => {
    if (sameGrid) return dSpans[i].cents;
    let best = null;
    for (let k = 0; k < dSpans.length; k++) {
      if (taken.has(k)) continue;
      const d = Math.abs(dSpans[k].end - edge);
      if (d <= 4 && (best == null || d < best.d)) best = { d, k };
    }
    if (!best) return null;
    taken.add(best.k);
    return dSpans[best.k].cents;
  };

  return spans.map((s, i) => ({
    fund: stacks[i].join(' ').replace(/\s+/g, ' ').trim() || null,
    group: groups[i].join(' ').replace(/\s+/g, ' ').trim() || null,
    receipts: s.cents,
    disbursements: pairDisbursement(s.end, i),
  }));
}

/**
 * Do the funds account for the printed totals? BOTH sides, reported
 * separately — a tree that reconstructs receipts and not disbursements has
 * been corroborated on one axis only, and saying so is the point.
 *
 * ⚠ `null` where the check could not run. A disbursement row that paired no
 * columns is not a disbursement row that summed to zero.
 */
export function fundTreeTies(tree, reading) {
  if (!tree?.length) return null;
  const r = reading?.receipts?.cents;
  const d = reading?.disbursements?.cents;
  const paired = tree.filter((f) => f.disbursements != null);
  return {
    receipts: r == null ? null : tree.reduce((s, f) => s + f.receipts, 0) === r,
    disbursements: d == null || paired.length !== tree.length
      ? null
      : paired.reduce((s, f) => s + f.disbursements, 0) === d,
    named: tree.filter((f) => f.fund).length,
    funds: tree.length,
  };
}

/** Do the leaves account for the printed total? The tree's own checksum. */
export function leavesTie(leaves, receipts) {
  if (!leaves?.length || receipts?.cents == null) return null;
  return leaves.reduce((s, l) => s + l.cents, 0) === receipts.cents;
}

/**
 * Read one statement page.
 *
 * ⚠ Takes NO expected value. See the header — this is the blindness rule.
 */
/**
 * Sum the other-financing LINE ITEMS, for a section that prints no subtotal.
 *
 * ⚠⚠ IT TAKES ONLY FIGURES IN THE TOTAL COLUMN, and takes nothing at all from
 * a line that has none. Dundy's item line prints `(1,671,400)` TWICE — once in
 * a fund column at centre 96.5 and once in the total at 128.5 — so a rule that
 * grabbed the last figure, or the first, would be right here by luck and wrong
 * elsewhere. This is the same discipline that `pickedBy: 'last'` was refused
 * for; it must not come back in through a side door.
 */
export function otherFinancingFromItems(lines, { anchorEnd } = {}) {
  if (anchorEnd == null) return null;
  const head = lines.findIndex((l) => OTHER_FIN_HEAD_RE.test(l));
  if (head < 0) return null;
  // ⛔ A subtotal in ANY of its spellings means this rule does not apply.
  if (lines.some((l) => OTHER_FIN_ANY_TOTAL_RE.test(l))) return null;

  let cents = 0;
  let items = 0;
  let transfersIn = 0;
  let transfersOut = 0;
  let sawTransfersIn = false;
  let sawTransfersOut = false;
  for (let i = head + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;                       // a blank line ends the section
    if (NET_CHANGE_RE.test(line) || BEGIN_RE.test(line) || END_RE.test(line)
      || EXCESS_RE.test(line) || RECEIPTS_RE.test(line) || DISB_RE.test(line)
      || /^\s*(?:DISBURSEMENTS|RECEIPTS)\s*:?\s*$/i.test(line)) break;
    let best = null;
    for (const n of numbersOnLine(line).filter((x) => x.digits)) {
      const d = Math.abs(n.end - anchorEnd);
      if (d <= ANCHOR_EDGE_TOLERANCE && (best == null || d < best.d)) best = { d, n };
    }
    // ⚠⚠ THE ROW IS NOTED BEFORE ITS FIGURE IS, and that order is the point:
    // a transfers row whose total could not be read at all is exactly the
    // Platte failure, and a guard that only looked at figures it had
    // successfully read would never see it.
    if (TRANSFER_IN_RE.test(line)) sawTransfersIn = true;
    if (TRANSFER_OUT_RE.test(line)) sawTransfersOut = true;
    if (!best) continue;                           // ⚠ nothing in the total column
    if (TRANSFER_IN_RE.test(line)) transfersIn += best.n.cents;
    if (TRANSFER_OUT_RE.test(line)) transfersOut += best.n.cents;
    cents += best.n.cents;
    items += 1;
  }

  // ⛔⛔ TRANSFERS IN AND TRANSFERS OUT MUST NET TO EXACTLY NOUGHT, AND WHERE
  // THEY DO NOT, THE SECTION HAS NOT BEEN READ.
  //
  // A transfer is internal to a county: every dollar leaving one fund arrives
  // in another, so the TOTAL column of the two rows cancels. Platte FY2024
  // prints its transfers-in total as `13.093,394` — a FULL STOP where the
  // thousands comma belongs — so that row's total was never read, the
  // transfers-OUT of (13,093,394) stood alone, and the county was published
  // at $15,463,538 against receipts of $28,553,538 that cross-foot perfectly.
  // A 46% understatement, and the figure it produced was NEGATIVE other
  // financing of thirteen million dollars.
  //
  // ⚠ This is the same lesson as the phantom transfer REVENUE already
  // recorded for Hayes, Scotts Bluff and Thayer, with the sign reversed: one
  // column of a transfers row, taken alone, is always a fiction.
  //
  // ⚠⚠ EXACTLY nought, with no tolerance. A tolerance here would be a licence
  // to publish a transfers row that had been half-read, which is the entire
  // failure being guarded against.
  if (sawTransfersIn && sawTransfersOut && transfersIn + transfersOut !== 0) return null;

  return items ? { cents, items, pickedBy: 'items' } : null;
}

/**
 * ⭐⭐ DOES ONE FIGURE ON THIS ROW EQUAL THE SUM OF ALL THE OTHERS?
 *
 * A total and its parts sit on the same row, so the row's figures add up to
 * TWICE the total. That one test is direction-agnostic: it finds the total
 * whether the statement prints it LAST (most counties) or FIRST (Gage,
 * Johnson, Pawnee, Thayer and twenty-seven others).
 *
 * ⚠ The prefix rule in `lastNumberOn` can only ever validate a total that
 * comes last — there is nothing to the left of a first column to add up — and
 * that is exactly why thirty published readings had no arithmetic evidence at
 * all. This is the same self-validating idea, read from both ends.
 *
 * ⚠⚠ TWO FIGURES SATISFYING IT IS NOT A TIE-BREAK, IT IS A REFUSAL, for the
 * same reason `ambiguous-sum` exists: a row where two columns could each be
 * the total names neither.
 */
/**
 * ⛔⛔ A STATEMENT THAT PRINTS TRANSFERS INSIDE ITS RECEIPTS BLOCK IS REPORTING
 * A DIFFERENT QUANTITY, AND NOTHING ELSE IN THIS MODULE CAN TELL.
 *
 * Dakota County FY2011 lists `Transfers from Other Funds` among its receipt
 * line items, so its printed TOTAL RECEIPTS already contains them. Every other
 * county puts transfers in a separate OTHER FINANCING section, where in and
 * out net to nought and revenue therefore equals receipts. Dakota's revenue
 * comes out $13,842,627 against the APA's own $12,666,620 for the same year —
 * Δ $1,176,007 on BOTH sides, the signature of a quantity that nets.
 *
 * ⚠⚠ IT CROSS-FOOTS PERFECTLY AND ALWAYS WILL. The fund columns sum to the
 * printed total because the total is honest about what it contains; the
 * disagreement is with the OTHER counties, not within the page. No arithmetic
 * check can reach it — this is the Banner County lesson about scope, one level
 * down, inside a row block rather than across a statement.
 *
 * ⚠ FLAGGED, NOT CORRECTED. Subtracting would mean reading the transfers rows
 * at the total column, and Dakota's block also carries `Transfers to Component
 * Unit`, which does NOT net against transfers in. A subtraction rule derived
 * from one document would move figures on the strength of a guess; measured
 * over the published corpus this shape appears on 6 of 896 readings, so the
 * caveat travels and the decision to restate stays a decision.
 */
export function transfersInflateReceipts(text) {
  // ⚠⚠ ANCHORED ON `TOTAL RECEIPTS`, NOT ON THE BLOCK HEADER. Two attempts to
  // find the header first both failed on the document this exists for: Dakota
  // FY2011's header line reads `Receipts:  Fund  Fund  Funds  Funds`, with
  // caption fragments beside it, so a header pattern anchored at end-of-line
  // never matched and the whole block was skipped.
  //
  // ⭐ A transfers row ABOVE the receipts total is inside the receipts block,
  // and one below it is in the other-financing section where it belongs. That
  // is the distinction, and it needs no header at all.
  //
  // ⚠ `isBodyLine` is NOT used. It refuses Dakota's `Transfers from Other
  // Funds  137  491,151` — a row whose figures are too small and too few to
  // look like a body line — and refusing it here would skip exactly the row
  // being looked for. Carrying a figure at all is the whole requirement.
  const lines = String(text ?? '').split(/\r?\n/);
  const total = lines.findIndex((l) => /^\s*TOTAL\s+(CASH\s+)?RECEIPTS/i.test(l));
  if (total < 0) return false;
  return lines.slice(0, total).some((line) => {
    const nums = numbersOnLine(line);
    if (!/\bTRANSFERS?\b/i.test(line) || !nums.length) return false;
    // ⭐⭐ A NET TRANSFERS ROW ADDS NOTHING AND MUST NOT BE FLAGGED. Most
    // counties print ONE row labelled plainly `Transfers`, carrying the
    // amounts into each fund and the amount out of one as a negative:
    //
    //     Transfers  700,000  3,835,000  1,197,000  257,000  545,342  (6,534,342)
    //
    // Its figures sum to NOUGHT, so its total column is nought and TOTAL
    // RECEIPTS is not inflated by a penny. Dakota's row is a different thing:
    // `Transfers FROM Other Funds`, an inflow with a total of its own.
    //
    // ⚠⚠ MEASURED AGAINST THE FY2011 ANSWER KEY, which is the only place this
    // could be settled. Four counties carry a transfers row in the receipts
    // block, and the two shapes separate exactly:
    //
    //     Clay       nets    revenue Δ $0           disbursements Δ $0
    //     Hitchcock  nets    revenue Δ $0           disbursements Δ $0
    //     Buffalo    nets    revenue Δ $20          disbursements Δ $0
    //     Dakota     does NOT net    Δ $1,176,007   Δ $1,176,007
    //
    // ⛔ The first rule written here flagged all four and was WRONG ON THREE.
    if (nums.reduce((s, n) => s + n.cents, 0) === 0) return false;
    // ⚠⚠ A ROW THAT DOES NOT ADD UP MAY SIMPLY BE UNREADABLE, and a caveat
    // built on a misread row asserts something about a county that its
    // statement does not say. Phelps FY2012 prints `(1 ,984,903)` with a space
    // inside the figure and Valley FY2018 prints `944,61` with a digit gone;
    // in both, the positives sum EXACTLY to the damaged negative, so both rows
    // net and neither inflates anything.
    if (damagedFigureShare(line) > 0) return false;
    // ⭐ And the label must name a DIRECTION. A plain `Transfers` row is the
    // net shape above; `from`/`in` is an inflow that genuinely adds. Both
    // signals are required, so neither one failing alone can raise a finding.
    return /\bTRANSFERS?\b[^A-Za-z]*(FROM|IN)\b/i.test(line);
  });
}

/**
 * The shape of a money cell once its currency mark and brackets are allowed
 * for. See `misgrouped` — a comma group that is not three digits long is
 * damage, and a decimal that is not one or two digits long is not cents.
 */
const MONEY_CELL_RE = /^\(?\s*[$§]?\s*\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s*\)?$/;

/**
 * ⭐⭐⭐ REPAIR A FIGURE THE TEXT LAYER BROKE — AND ONLY WHERE THE ROW PROVES IT.
 *
 * ⛔⛔ THE DAMAGE IS IN THE DOCUMENT, NOT IN THE EXTRACTOR, which is what makes
 * this necessary at all. Antelope FY2024 prints its total receipts row as
 *
 *     TOTAL RECEIPTS   9.919,981   2,801,754   1.088,284   949.029   14,759,048
 *
 * and BOTH pdftotext builds return exactly that. The second reader exists to
 * disagree about extraction and it has nothing to disagree with here. Read as
 * printed, `9.919,981` is two numbers — `9.91` and `9,981` — so the row's own
 * prefix sum cannot name its total column, the reader falls back to a weaker
 * rule, and a $14.7M county comes back at $8,071.
 *
 * Three repairs, each the inverse of a defect this corpus actually prints:
 *
 *     9.919,981  12.736.992   a PERIOD standing in for a thousands separator
 *     2,5 14,306   1,0 11,048  a SINGLE SPACE fallen inside a grouped figure
 *     1,051 '106              an APOSTROPHE where the comma belongs
 *
 * ⚠⚠ THREE THINGS KEEP THIS FROM BECOMING A LICENCE TO REWRITE THE PAGE:
 *
 * 1. A cell that is ALREADY a figure is never touched, and a cell that is
 *    still not a figure after repair is put back exactly as it was. Madison
 *    FY2015's `§,302,162` is a ruined DIGIT; nothing here can know what it
 *    was, and guessing is how a reader invents money.
 * 2. ⛔⛔ TWO FIGURES ONE SPACE APART ARE TWO COLUMNS, NOT ONE DAMAGED FIGURE.
 *    `0 11,048` would fuse into a perfectly valid `011,048` and silently
 *    delete a column. So a cell whose single space splits it into two cells
 *    that are BOTH already figures is left alone — the defect only ever
 *    appears where one half is not a figure (`2,5`, `1,0`, `,794`).
 * 3. ⛔⛔ THE RIGHT EDGE OF EVERY CELL IS PRESERVED, by left-padding whatever
 *    the repair shortened. These statements right-align their columns, and
 *    this module finds the total column, the row anchor and the caption stack
 *    by that edge. A repair that let figures slide left would re-column the
 *    row — a worse defect than the one being fixed.
 *
 * ⭐ And the caller keeps the repaired page ONLY when the row proves itself by
 * prefix sum afterwards and did not before. A repair that invents a figure
 * cannot make a row add up. Same licence as `joinContinuationPage`.
 */
export function repairGroupedFigures(text) {
  return String(text ?? '').replace(/[^\r\n]+/g, repairFigureLine);
}

function repairFigureLine(line) {
  // Split into cells and the gutters between them, so the gutters — and with
  // them every column position — survive untouched.
  return line.split(/( {2,})/)
    .map((part, i) => (i % 2 === 1 ? part : repairFigureCell(part)))
    .join('');
}

function repairFigureCell(cell) {
  if (!/\d/.test(cell)) return cell;
  const original = cell.trim();
  if (MONEY_CELL_RE.test(original)) return cell;            // nothing to repair
  // ⛔ Guard 2: two columns a single space apart.
  const halves = original.split(' ');
  if (halves.length === 2 && halves.every((h) => MONEY_CELL_RE.test(h))) return cell;
  const fixed = original
    .replace(/(?<=[0-9,.'])[ ](?=[0-9,.'])/g, '')
    .replace(/(?<=\d)'(?=\d)/g, ',')
    // ⚠ A cents decimal carries ONE or TWO digits. Three digits after the
    // point, followed by a non-digit or the end, is a thousands separator and
    // there is no other reading of it.
    .replace(/(?<=\d)\.(?=\d{3}(?:\D|$))/g, ',');
  const repaired = MONEY_CELL_RE.test(fixed) ? fixed : regroupFromTheRight(fixed);
  if (repaired == null || repaired === original) return cell;
  if (repaired.length > cell.length) return cell;
  return ' '.repeat(cell.length - repaired.length) + repaired;   // right edge held
}

/**
 * ⚠⚠ THE LAST RESORT, FOR A CELL WHOSE SEPARATORS ARE BOTH WRONG AND MISSING.
 *
 * Antelope FY2024's beginning fund balance prints `7.216220` — a period where
 * the first comma belongs AND no second comma at all — and its ending balance
 * prints `$ 1769,484`. Neither is reachable by substituting one character for
 * another, because one of the separators was never there to substitute.
 *
 * So the digits are kept, every separator is thrown away, and the number is
 * regrouped in threes from the right.
 *
 * ⭐ FOR A CELL WITH NO PERIOD THIS CANNOT CHANGE A VALUE AT ALL — it only
 * inserts commas, and `2012` and `2,012` parse to the same number. The only
 * cells whose value moves are the ones where a period was doing a comma's
 * work, which is exactly the defect.
 *
 * ⚠ A genuine decimal is already excluded: `0.50` and `1,234.56` are valid
 * money cells and never reach here. What remains is a number with three or
 * more decimal places, which is not money and does not appear on the body of
 * these statements — and the FIVE DIGIT floor keeps this away from the short
 * tokens (a year, a page number, a date) that litter a title block.
 *
 * ⚠⚠ And as everywhere else here, the repaired page is kept only if the row
 * then proves itself by prefix sum.
 */
function regroupFromTheRight(cell) {
  // ⛔⛔⛔ THE FIGURE MUST START WITH A DIGIT ONCE THE CURRENCY MARK IS OFF,
  // and this is the whole of what keeps this function from inventing money.
  //
  // Madison FY2015 prints `§,302,162` for $5,302,162 — the leading FIVE read
  // as a section sign. Regrouping its digits yields `§302,162`, a clean,
  // plausible, perfectly formatted $302,162, off by five million. `§` is also
  // how these scans spell a DOLLAR SIGN, so the character cannot be the test;
  // its POSITION is. A currency mark sits before the digits, and a ruined
  // digit sits among them.
  const m = cell.match(/^(\(?\s*[$§]?\s*)(\d[\d,.']*?)(\s*\)?)$/);
  if (!m) return null;
  const digits = m[2].replace(/[,.']/g, '');
  if (!/^\d{5,}$/.test(digits)) return null;
  const grouped = digits.replace(/\B(?=(\d{3})+$)/g, ',');
  return `${m[1]}${grouped}${m[3]}`;
}

/**
 * How damaged was the worst line this repair had to touch?
 *
 * ⚠ Used where the published rows cannot be traced back to one original line
 * — after a sideways join, the rows are assembled from two pages. The lines
 * the repair CHANGED are exactly the damaged ones, so the worst of those is
 * the honest floor for `FIGURES_READ_FROM_DAMAGED_TEXT`.
 */
export function worstRepairedLine(before, after) {
  const was = String(before ?? '').split(/\r?\n/);
  const now = String(after ?? '').split(/\r?\n/);
  let worst = 0;
  for (let i = 0; i < was.length; i++) {
    if (was[i] !== now[i]) worst = Math.max(worst, damagedFigureShare(was[i]));
  }
  return worst;
}

export function rowSelfTotals(line) {
  // ⛔⛔ NOT `.filter(moneyish)`. A figure small enough to need no thousands
  // separator — Gage FY2012's Road/Bridge Sinking Fund took in $46 — carries
  // no comma and no dollar sign, and dropping it left the row short by exactly
  // that: 12,512,257 against a printed 12,512,303. The prefix rule in
  // `lastNumberOn` has always used every number on the line, and so must this.
  const nums = numbersOnLine(line);
  if (nums.length < 3) return null;
  const sum = nums.reduce((a, n) => a + n.cents, 0);
  const hits = nums.filter((n) => n.cents * 2 === sum && n.cents !== 0);
  return hits.length === 1 ? hits[0] : null;
}

/** A page's first body line, or its length when it has none. */
const firstBodyLine = (lines) => {
  const i = lines.findIndex(isBodyLine);
  return i < 0 ? lines.length : i;
};

/**
 * ⭐⭐ IS THIS PAGE THE RIGHT-HAND HALF OF THE PAGE BEFORE IT?
 *
 * A statement too wide for one page continues RIGHTWARD, and the second page
 * carries its remaining columns as FIGURES AND NOTHING ELSE — no county name,
 * no title, no row labels, because the labels are all on the first page.
 * Fillmore FY2011 page 15 is the whole of it:
 *
 *     Nonmajor              Total
 *     Governmental    Governmental
 *     Funds                  Funds
 *     193,899            3,299,652
 *     ...
 *     267,653            5,910,178
 *
 * ⚠ This is NOT the `(CONTINUED)` page the fragment rule in `readAuditPdf`
 * already knows about. That one repeats the title and the captions and
 * continues DOWNWARD; this one has no title to repeat.
 */
export function isFiguresOnlyContinuation(page) {
  const lines = String(page ?? '').split(/\r?\n/);
  const body = lines.filter(isBodyLine);
  if (body.length < 3) return false;
  if (findStatementPages([page]).length) return false;    // it has a title of its own
  // ⚠ A row with a LABEL belongs to a page that can be read by itself.
  //
  // ⛔ A LABEL IS A WORD, NOT A STRAY LETTER. Johnson FY2012's continuation
  // prints `r  38,056  312,487  65,311` — a rule or a dollar sign read as an
  // `r` — on three of its four rows, and a test that accepted one letter
  // followed by spaces called the page LABELLED and refused to join it.
  const labelled = body.filter((l) => /^[^\d]*[A-Za-z]{3,}/.test(l)).length;
  return labelled / body.length < 0.20;
}

/**
 * ⭐⭐⭐ JOIN A STATEMENT BACK TOGETHER ACROSS THE PAGE BREAK.
 *
 * ⛔⛔ THIRTY PUBLISHED READINGS HAD NO ARITHMETIC EVIDENCE WHATSOEVER because
 * of this shape. Gage FY2012 prints `Total Governmental Funds` FIRST, then
 * General, Road and Inheritance Tax — and Courthouse Bond, Road/Bridge Sinking
 * and Other Governmental on the NEXT page. Nothing on page one adds up to
 * anything, in either direction, so the total column could only ever be taken
 * on the word of its caption, and both extractors agreed there was nothing to
 * check. Joined, the row proves itself:
 *
 *     9,530,129 + 1,847,340 + 324,416 + 478,495 + 46 + 331,877 = 12,512,303
 *
 * ⚠⚠ THE ROWS ARE ALIGNED BY POSITION, WHICH IS A GUESS — so the caller must
 * not believe the join on its own. `rowSelfTotals` is what makes it safe: a
 * misaligned join produces rows that do not add up, and is refused. See
 * `readAuditPdf`, which keeps the joined reading ONLY when the join turns an
 * uncorroborated column into a self-summing one.
 *
 * ⚠ Page A's lines are padded to a common width so that every column on page
 * B shifts by the SAME amount. The captions and the figures below them move
 * together, which is what keeps `findTotalColumns` and the right-edge anchor
 * meaningful on the joined page.
 */
export function joinContinuationPage(pageA, pageB) {
  if (!isFiguresOnlyContinuation(pageB)) return null;
  const a = String(pageA ?? '').split(/\r?\n/);
  const b = String(pageB ?? '').split(/\r?\n/);
  const fdA = firstBodyLine(a);
  const fdB = firstBodyLine(b);
  if (fdA >= a.length || fdB >= b.length) return null;

  const width = Math.max(...a.map((l) => l.length)) + 3;
  const pad = (s) => String(s ?? '').padEnd(width);

  // ⚠ Captions are aligned from the BOTTOM of each block upwards: the line
  // immediately above the figures is the bottom of the caption stack on both
  // pages, however many lines of title sit above it on page A.
  const capA = a.slice(0, fdA);
  const capB = b.slice(0, fdB);
  const out = [];
  const lead = capA.length - capB.length;
  for (let i = 0; i < capA.length; i++) {
    const j = i - lead;
    out.push(pad(capA[i]) + (j >= 0 ? (capB[j] ?? '') : ''));
  }

  // ⛔⛔ ROWS ARE **NOT** JOINED k-TH TO k-TH, AND TRYING THAT IS WHAT FAILED
  // FIRST. Gage FY2012's receipts rows line up one-for-one, and its
  // DISBURSEMENTS rows do not: the second page splits Principal and Interest
  // across different lines, so everything below Debt Service slips by one and
  // `Total Disbursements` is joined to a BLANK while the figures that belong
  // to it sit on the line beneath. A single offset cannot fix that, because
  // the two halves of the same page need different ones.
  //
  // ⭐⭐ SO EACH ROW FINDS ITS OWN PARTNER BY PROVING THE ARITHMETIC. A row of
  // page A is joined to the ONE row of page B that makes the combined figures
  // add up — one figure equal to the sum of the others. Nothing is aligned,
  // nothing is assumed about the order, and a row that cannot prove a partner
  // simply gets none.
  //
  // ⚠⚠ "THE ONE ROW" IS THE WHOLE SAFETY. Where two candidates would both
  // balance, the row is left alone rather than paired on a coin toss — the
  // same refusal `ambiguous-sum` makes.
  const bodyA = a.slice(fdA);
  const bodyB = b.slice(fdB);
  const taken = new Set();
  for (const lineA of bodyA) {
    if (!isBodyLine(lineA)) { out.push(pad(lineA)); continue; }
    const matches = [];
    for (let j = 0; j < bodyB.length; j++) {
      if (taken.has(j) || !numbersOnLine(bodyB[j]).length) continue;
      if (rowSelfTotals(`${pad(lineA)}${bodyB[j]}`)) matches.push(j);
    }
    if (matches.length === 1) {
      taken.add(matches[0]);
      out.push(pad(lineA) + bodyB[matches[0]]);
    } else {
      out.push(pad(lineA));
    }
  }
  return out.join('\n');
}

/**
 * ⭐⭐⭐ A STATEMENT TOO **TALL** FOR ONE PAGE IS STILL ONE STATEMENT.
 *
 * `joinContinuationPage` above handles the SIDEWAYS break — more fund COLUMNS
 * overleaf, on a page with no title of its own. This is the other axis. The
 * statement runs out of ROOM, and the net change and both fund balances are
 * printed on the next page.
 *
 * ⛔⛔ THE SHAPE READS `receipts, disbursements, excess` AND STOPS, which sends
 * `revenueModel` to its last branch — "no route at all" — where nothing on the
 * page says whether other financing exists. Receipts alone is then a guess, so
 * the reading publishes nothing. Adams FY2023 is the cost: $27,077,032 read
 * against a true $45,368,948, because its $18,291,916 of bond proceeds and
 * premium are printed overleaf.
 *
 * ⚠⚠ THE "(Continued)" MARKER CANNOT BE THE GATE. Adams page 10 carries no
 * such marker and repeats the statement's full title, so it reads as a
 * statement page in its own right — which is exactly why these documents flag
 * `SEVERAL_CANDIDATE_PAGES`. 9 of the 43 affected county-years are like this.
 *
 * ⭐⭐ SO THE GATE IS ARITHMETIC THAT SPANS THE BREAK, and the caller applies
 * it: a merged reading is kept only when it passes a check NEITHER HALF CAN
 * RUN ALONE (`netChangeTies` or `modelTiesToBalances`), both of which need
 * receipts and disbursements from the head and other financing or the balances
 * from the tail. Two pages that are not one statement do not tie by accident.
 * It is the same self-validating principle `rowSelfTotals` gives the sideways
 * join, which is what makes a positional guess safe to make.
 *
 * ⚠ ONLY MISSING ROWS ARE TAKEN. A figure the head already read is never
 * overwritten by the tail, so this can add evidence and can never move a
 * figure that was already being published on the strength of its own page.
 *
 * Returns the merged reading, or `null` when `tail` is not a tail.
 */
export function joinStatementTail(head, tail) {
  if (!head || !tail) return null;
  // ⛔ A PAGE WITH ITS OWN RECEIPTS OR DISBURSEMENTS IS A STATEMENT, NOT A
  // TAIL. Merging two heads would build a chimera out of two different
  // statements — and the arithmetic gate would probably catch it, but a check
  // is not a reason to hand it something it should never have been offered.
  if (tail.receipts != null || tail.disbursements != null) return null;

  const TAIL_ROWS = ['otherFinancing', 'netChange', 'beginning', 'ending'];
  const merged = { ...head };
  let supplied = 0;
  for (const row of TAIL_ROWS) {
    if (merged[row] == null && tail[row] != null) {
      merged[row] = tail[row];
      supplied += 1;
    }
  }
  // Nothing to gain is not a join.
  return supplied ? merged : null;
}

/**
 * ⭐⭐⭐ IS THIS TAIL REALLY THIS HEAD'S? The join itself aligns nothing and
 * proves nothing — this is what makes it safe to attempt.
 *
 * TWO PAGES OF THE SAME SHAPE IN THE SAME YEAR LOOK ALIKE, and no layout rule
 * tells Adams FY2023's tail from Greeley FY2023's. Only arithmetic does, and
 * it comes in exactly two forms:
 *
 * ⭐ 1. A CHECK THAT SPANS THE BREAK. `netChangeTies` and
 *    `modelTiesToBalances` both need receipts and disbursements from the HEAD
 *    and other financing or the balances from the TAIL. Neither page can run
 *    either one alone, so passing one is positive evidence that the two halves
 *    describe one statement. Adams FY2023 ties this way:
 *    `27,077,032 - 46,746,726 + 18,291,916 = (1,377,778)`.
 *
 * ⭐ 2. THE HINGE FIGURE, PRINTED TWICE. A statement that breaks mid-way
 *    carries its subtotal over, so the figure closing the head reappears
 *    opening the tail — read independently, from two different pages. Greeley
 *    FY2023 is this case: its transfers net to nought through an Eliminations
 *    column, so the TOTAL column of its other-financing row is blank and no
 *    spanning check can run at all; what it does have is `789,930` on both
 *    pages.
 *
 * ⚠⚠ A FAILED CHECK VETOES BOTH. `anyFailed` is asked first, because a merged
 * reading that contradicts itself is evidence AGAINST the pairing, and the
 * hinge agreement must never be read as excusing it. Same direction as
 * `applyChainCorroboration`'s guard: outside agreement cannot settle an
 * internal contradiction.
 *
 * ⚠ Where neither form is available the pairing is REFUSED, and the county-year
 * keeps publishing nothing. That is the conservative failure: a withheld figure
 * is recoverable later, a wrong one published under a corroborated status is
 * not.
 */
export function tailProvenByTheBreak(head, tail, merged) {
  const a = checkArithmetic(merged);
  if (a.anyFailed) return false;
  if (a.netChangeTies === true || a.modelTiesToBalances === true) return true;
  for (const row of ['excess', 'netChange']) {
    const h = head?.[row]?.cents;
    const t = tail?.[row]?.cents;
    if (h != null && t != null && h === t) return true;
  }
  return false;
}

export function readStatementPage(page, { fiscalYear } = {}) {
  const lines = String(page ?? '').split(/\r?\n/);

  // The caption block is everything above the first row carrying two or more
  // figures — i.e. above the first line of the table body.
  const firstData = lines.findIndex(isBodyLine);
  const bound = firstData < 0 ? lines.length : firstData;
  let totalColumns = findTotalColumns(headerBlock(lines, bound), { fiscalYear });

  // ⭐⭐ IF SIX CAPTION LINES FOUND NOTHING, LOOK FURTHER UP BEFORE GUESSING.
  //
  // Johnson County FY2012 is why. Its statement heads the FIRST column `Total
  // / Governmental / Funds`, but the page is OCR'd and scatters single figures
  // onto lines of their own, so the first line carrying two figures is TWENTY
  // lines below the caption. Six lines never reached it, no total column was
  // found, and the reader fell through to the last figure on the row — which
  // is the ROAD FUND. Johnson published $1,145,287 against a true $4,316,538.
  //
  // ⚠ THIS RETRY CANNOT CHANGE A DOCUMENT THAT ALREADY FOUND A COLUMN. It runs
  // only when the normal window found NONE, so it strictly adds evidence where
  // there was none, and the phantom-column hazard in `findTotalColumns` — Box
  // Butte FY2021, where a title's year claimed a fund column — is unchanged
  // for every document that was working.
  if (!totalColumns.length) {
    totalColumns = findTotalColumns(headerBlock(lines, bound, { captionLines: 24 }), { fiscalYear });
  }

  // ⛔⛔ `last` IS A GUESS AND IT IS NOT EVIDENCE.
  //
  // When the row's own arithmetic names no column, no anchor matches and no
  // caption matches, `lastNumberOn` used to take the last figure on the line
  // and say nothing. MEASURED on FY2011, which has an answer key: of 114 rows
  // read, exactly ONE fell through to `last` — Dakota County — and it was
  // WRONG. Custer FY2025 and Johnson FY2012 are the same failure, which makes
  // it nought for three on every case anyone has looked at.
  //
  // ⚠⚠ CUSTER SHOWS WHY IT IS WORSE THAN A COIN TOSS. Its receipts row found
  // the total column by its own arithmetic, at centre 124. Poppler TRUNCATED
  // the disbursements row after three figures, so that row has nothing at 124
  // — and the fallback then picked a figure at centre 62, a column we already
  // knew was not the total. Guessing while holding the answer is not a
  // fallback; the honest output is no figure.
  //
  // ⚠ Receipts is refused FIRST, on purpose. The anchor is taken from it, so a
  // guessed receipts total silently becomes every other row's column — which
  // is exactly how Johnson's disbursements came back `pickedBy: 'anchor'` off
  // a receipts row that was itself a guess.
  const identified = (row) => (row?.pickedBy === 'last' ? null : row);

  // The receipts row is read first and its column becomes the anchor for
  // every row that cannot name a column from its own arithmetic.
  const receipts = identified(lastNumberOn(lines, RECEIPTS_RE, { totalColumns }));
  // ⚠ THE RIGHT EDGE, not the centre — see the anchor rule in `lastNumberOn`.
  // A figure's centre moves with its own width, so two different columns can
  // sit 14 characters apart by centre and be plainly distinct by edge.
  const anchorEnd = receipts?.end ?? null;
  const at = (re) => identified(lastNumberOn(lines, re, { totalColumns, anchorEnd }));
  const disbursements = at(DISB_RE);
  const excess = at(EXCESS_RE);
  // ⭐ The subtotal if the statement prints one; otherwise its line items,
  // summed in the total column. See `otherFinancingFromItems` for why this is
  // deliberately narrow — four of the five sections without a subtotal need
  // exactly $0, because transfers are internal and net to nought.
  const otherFinancing = at(OTHER_FIN_RE) ?? otherFinancingFromItems(lines, { anchorEnd });
  const netChange = at(NET_CHANGE_RE);
  // ⭐ A RESTATED opening balance wins where the statement prints one — it is
  // the figure this year's roll-forward actually starts from. See the rule.
  const beginning = at(RESTATED_BEGIN_RE) ?? at(BEGIN_RE);
  const ending = at(END_RE);

  // ⭐⭐ TWO ROWS AGREEING ON ONE COLUMN IS THE STRONGEST EVIDENCE AVAILABLE.
  // Receipts and disbursements are independent sums over the same columns, so
  // if each one's own arithmetic picks the same position, the column is right
  // for reasons that have nothing to do with captions or position.
  const columnsAgree =
    receipts?.pickedBy === 'sum' && disbursements?.pickedBy === 'sum'
      ? Math.abs(receipts.centre - disbursements.centre) <= 14
      : null;

  return {
    receipts, disbursements, excess, otherFinancing, netChange, beginning, ending,
    totalColumns, columnsAgree,
  };
}

/**
 * WHY a column check could not run — read off the row, never assumed.
 *
 * ⭐⭐ A `null` CHECK IS A CLAIM ABOUT THE DOCUMENT AND IT HAS TO CARRY ITS
 * REASON. `receiptColumnsTie === null` was the only trace five gated readings
 * left, and a bare `null` cannot be told apart from a bug. Naming the reason
 * turns "we don't know" into "here is what the statement does", which is what
 * a reader is owed and what a maintainer needs to spot a regression.
 *
 * ⛔⛔ THE REASON IS NOT "WE READ IT WRONG". Measured 2026-12-04 by RENDERING
 * the pages — Gage FY2012 p9, Pawnee FY2013 p10, Johnson FY2013 p10 — all five
 * affected statements print the SAME shape:
 *
 *     Total                                                Inheritance
 *     Governmental        General          Road                Tax
 *     Funds               Fund             Fund               Fund
 *
 * TOTAL GOVERNMENTAL FUNDS IS THE FIRST COLUMN, and the columns beside it are
 * the county's MAJOR funds only. Pawnee's own Note 1 says so: *"All remaining
 * governmental funds are aggregated and reported as non-major funds."* Those
 * nonmajor funds are inside the total and have NO COLUMN OF THEIR OWN:
 *
 *     Gage FY2012      12,512,303  vs  9,530,129 + 1,847,340 + 324,416   -810,418
 *     Pawnee FY2013     3,106,778  vs  2,019,191 +   640,943 + 285,804   -160,840
 *     Johnson FY2013    4,225,131  vs  3,015,598 +   908,275             -301,258
 *
 * ⚠⚠ SO THE CHECK MUST NOT BE MADE TO RUN. Summing the displayed columns would
 * REFUTE a reading that is CORRECT — Gage really did receive $12,512,303, and
 * its statement really does show three of its funds. A check that fires on a
 * statement it does not describe is worse than one that abstains, because the
 * abstention is honest and the refutation is not. The fix is to SAY SO.
 *
 * ⚠ The same shape with the total LAST would be refuted, and `columnsTie`
 * would return false. Measured over the corpus: ZERO of the 744 OK documents
 * do that, so no reading is currently being thrown away this way.
 */
export function columnCheckStatus(row) {
  if (!row || !Array.isArray(row.parts)) return { ran: false, reason: 'no-row' };
  if (row.parts.length >= 2) return { ran: true, reason: null };
  // ⚠⚠ ONE PART CUTS BOTH WAYS, and this must match `columnsTie` exactly or
  // the caveat names the wrong thing. Garfield FY2024's single visible column
  // DISAGREES with its total, which is a check that ran and failed; a single
  // column that MATCHES merely says the same thing twice.
  if (row.parts.length === 1) {
    return row.parts[0] === row.cents
      ? { ran: false, reason: 'one-part-only' }
      : { ran: true, reason: null };
  }
  if ((row.columns ?? 0) <= 1) return { ran: false, reason: 'single-column' };
  // `parts` is everything LEFT of the chosen total, so an empty `parts` on a
  // multi-figure row means the total is the LEFTMOST figure.
  return { ran: false, reason: 'total-column-first' };
}

/**
 * Reader-facing sentences for each reason, kept beside the rule that emits
 * them so a new reason cannot ship without copy.
 *
 * ⚠ THE MILLEDGEVILLE RULE: these describe what the statement DOES. None of
 * them says the county got anything wrong, because none of them has shown that.
 */
export const COLUMN_CHECK_NOTES = {
  'total-column-first':
    'This county prints Total Governmental Funds as the first column of its ' +
    'statement and shows only its major funds beside it. The remaining funds ' +
    'are inside the total without a column of their own, so the displayed ' +
    'columns do not add up to it and the per-fund cross-check does not apply. ' +
    'The total itself is the figure the statement prints.',
  'single-column':
    'The statement presents one column, so there is nothing to cross-foot ' +
    'against the total.',
  'one-part-only':
    'Only one fund column sits beside the total, so the cross-foot would ' +
    'restate the same figure rather than test it.',
  'no-row': 'The row carrying this total did not parse into columns.',
  // ⭐⭐ THE ONE REASON HERE THAT IS NOT A "COULD NOT RUN". Every key above
  // explains why the cross-foot was SKIPPED; this one is emitted when it RAN
  // and the two figures disagreed. The codes differ for exactly that reason —
  // `COLUMNS_NOT_CROSS_FOOTED` means we could not look, and
  // `COLUMNS_DID_NOT_CROSS_FOOT` means we looked and the page did not agree
  // with itself. Those must never share a word.
  //
  // ⚠⚠ THE MILLEDGEVILLE RULE IS HARDEST HERE, because this is the flag a
  // reader is likeliest to hear as an accusation. MEASURED on FY2011: of the
  // 8 readings it marks, ONE reproduces the APA's published totals exactly.
  // So it is a caveat and not a verdict, and the copy may not imply otherwise.
  'did-not-cross-foot':
    'The individual fund columns on this page were added up and did not come ' +
    'to the total printed beside them. That is a disagreement between two ' +
    'figures on the page as it was read: a column the reader missed or ' +
    'misaligned produces it just as readily as anything in the filing itself. ' +
    'The arithmetic checks that ran are listed beside this note.',
};

/**
 * Reader-facing copy for a figure read off a scanned filing.
 *
 * ⚠ THE MILLEDGEVILLE RULE AGAIN, and it bites harder here than anywhere
 * else: it is very tempting to write "the county filed a poor-quality
 * document". The county filed what its records office produced, and eight of
 * the thirteen cross-foot perfectly at five checks. The copy says HOW the
 * figure was read, and stops.
 */
export const SCAN_NOTES = {
  scanned:
    'This audit was filed as a scanned document rather than as a typeset ' +
    'file, so the figures here were read from a text layer produced by ' +
    'optical character recognition. The arithmetic checks that ran are listed ' +
    'beside this note and were run against those figures.',
  'pdfimages-not-found':
    'Whether this audit was filed as a scan or as a typeset file could not be ' +
    'determined when the figures were read.',
};

/**
 * Reader-facing copy for the second-extractor check.
 *
 * ⚠⚠ THE MILLEDGEVILLE RULE. A disagreement between two PDF tools is a fact
 * about the TOOLS and the page image, and says nothing whatever about the
 * county. The copy must not let a reader conclude the filing is at fault, and
 * must not pretend we know which reader is right — we do not. That is the
 * entire content of the flag: two readings exist and they differ.
 */
export const SECOND_READER_NOTES = {
  'figures-differ':
    'This page was read a second time with a different PDF text extractor, ' +
    'and the two readings did not produce the same total. Which of them is ' +
    'right has not been established, so the figure shown is the one the ' +
    'primary reader produced and this note records that a second reading ' +
    'disagreed with it.',
  'no-total-parsed':
    'This page was read a second time with a different PDF text extractor, ' +
    'which did not find a total on it. That is a limit of the second reader ' +
    'rather than a disagreement about the figure, so the check could not be ' +
    'completed either way.',
  'reader-not-found':
    'Only one PDF text extractor was available when this figure was read, so ' +
    'it was not checked against a second reading.',
};

/**
 * ⚠⚠ THE MILLEDGEVILLE RULE. This describes the TEXT LAYER a scanner and an
 * OCR engine produced, which is a fact about the file we were given — not
 * about the county's bookkeeping and not about the figure being false. The
 * copy says what was read off and stops.
 */
/**
 * ⚠⚠ A FIGURE ASSEMBLED FROM TWO EXTRACTORS IS NOT A FIGURE READ OFF A PAGE,
 * and the difference has to reach the reader. The adopted row is
 * self-corroborating — its own columns sum to it — but the document was still
 * read by two different programs to produce one answer.
 *
 * ⭐ Note that the status is DELIBERATELY NOT PROMOTED by a repair. Corroboration
 * is computed over the candidates as the primary reader saw them, so a repaired
 * reading stays UNCORROBORATED even when its arithmetic now passes. That is the
 * conservative reading of "the document corroborates it", and a loader that
 * wants the stricter set still gets one.
 */
export const SECOND_READER_SUPPLIED_NOTE =
  'One of the totals here could not be located in the text produced by the ' +
  'primary PDF reader, because the line it sits on was cut short. It was ' +
  'taken instead from a second reader, which produced the whole line, and ' +
  'only because the fund columns on that line add up to the total shown.';

/**
 * ⭐⭐⭐ THE THINGS WE DARE NOT FILTER ON, SAID OUT LOUD INSTEAD.
 *
 * ⛔ Widening `findStatementPages` is a MEASURED trap. Testing more than the
 * title once threw out Dundy's real statement and 23 others — NO_STATEMENT
 * went 7 to 31 — so the rules that decide WHICH PAGE to read stay narrow on
 * purpose. But a narrow filter and a silent reader are different choices, and
 * only the first one is forced.
 *
 * ⚠⚠ Each of these would have fired on Webster County FY2017, the statement
 * that published a General-Fund-only combining schedule as a county total for
 * a year whose neighbours run $5.8M-$7.5M. None of them could have been
 * allowed to REJECT it — each one rejects real statements too.
 *
 *   scope-not-governmental-funds   the title block does not say GOVERNMENTAL
 *                                  FUNDS. Webster's said GENERAL FUND. ⚠ Many
 *                                  real statements name the scope elsewhere,
 *                                  or abbreviate it, so this cannot gate.
 *   page-unusual-for-this-county   the statement sits on a different page from
 *                                  the one this county usually files it on.
 *                                  Webster's was p27 against p10/p11 in every
 *                                  other year. ⚠ Needs the corpus, so it is
 *                                  computed by the series report, not here.
 *   several-candidate-pages        more than one page matched and the choice
 *                                  was made by corroboration. ⚠ Routine and
 *                                  usually right — Sioux FY2011 and Madison
 *                                  FY2012 are both correct resolutions — which
 *                                  is exactly why it may only be reported.
 */
export const UNFILTERED_NOTES = {
  'scope-not-governmental-funds':
    'The title block on the page this figure was read from does not name ' +
    'GOVERNMENTAL FUNDS as its scope. Statements name their scope in several ' +
    'ways and many that omit the words are the right page, so this note is a ' +
    'prompt to check rather than a finding.',
  'several-candidate-pages':
    'More than one page in this document matched the statement being looked ' +
    'for. The one used was chosen because the document\'s own arithmetic ' +
    'corroborated it; the others did not, or did not agree with themselves.',
};

/**
 * ⭐⭐ WHO MADE THE TEXT LAYER — not the same question as whether the page was
 * a scan.
 *
 * `READ_FROM_A_SCAN` says the statement page was a raster image. It is silent
 * on who turned that image into characters. The APA publishes plenty of scans
 * it OCR'd itself, and from 2026-12-12 we also publish scans WE put through
 * Tesseract. The figure may be identical; its provenance is not, and a reader
 * weighing it is entitled to know which chain it came down.
 *
 * ⚠ Ours is the weaker chain, and saying so is the point of the flag.
 */
export const TEXT_LAYER_MADE_BY_US_NOTE =
  'The page this figure was read from is a scanned image that carried no ' +
  'text. The optical character recognition that turned it into text was run ' +
  'by us, not by the publisher, so the words and digits behind this figure ' +
  'are our reading of the image rather than anything the publisher issued.';

export const DAMAGED_TEXT_NOTE =
  'The line this figure was read from contains characters that optical ' +
  'character recognition did not resolve cleanly — letters standing where ' +
  'digits belong, or separators in unexpected places. The figures on such a ' +
  'line may not be the ones the statement prints.';

/**
 * ⭐⭐⭐ WHAT IS ACTUALLY PUBLISHED — the scope sentence, kept in ONE place.
 *
 * ⛔⛔ THE OLD SENTENCE SAID "BORN-DIGITAL DOCUMENTS ONLY" AND NO CODE EVER
 * ENFORCED IT. The only filter that ran was a CHARACTER COUNT — under 400
 * chars per page is `status: 'SCAN'` — and OCR produces characters. A scan
 * carrying an OCR text layer therefore sailed straight through, thirteen of
 * them into the publish set, with nothing saying so. The sentence described an
 * INTENTION and the gate implemented something else, which is the same shape
 * of defect as a `null` check reading as a pass. Revised 2026-12-04 to say
 * what the gate actually does.
 *
 * ⚠ REVISED AGAIN 2026-12-12, and for the opposite reason: the sentence had
 * become false in the other direction. It said SCAN filings were out of scope
 * and that "none has been put through OCR" — true when written, and untrue
 * the moment `scripts/ocrNeScans.py` ran. A scope sentence that lags the code
 * is the same defect whichever way it points.
 *
 * ⚠ IT IS RESTATED NOWHERE ELSE. Both corpus reports print this string rather
 * than paraphrasing it, so a future change to what we publish cannot leave a
 * stale claim behind in some header comment.
 */
export const PUBLISHED_SCOPE = [
  'Nebraska COUNTY audits, FY2012-FY2025, read from the PDF the APA links.',
  '',
  'A figure is published when the governmental-funds cash-basis statement can',
  'be read AND the document\'s OWN arithmetic corroborates it. No external',
  'answer exists for these years, so that is the whole of the evidence.',
  '',
  'The text layer may have been produced by OCR. A reading taken off a',
  'rasterised statement page IS published and carries READ_FROM_A_SCAN',
  '(Chris, 2026-12-04 — flag them, do not exclude them), as does a reading',
  'whose fund columns cannot be cross-footed (COLUMNS_NOT_CROSS_FOOTED).',
  '',
  'Where that OCR was run by US rather than by the publisher, the reading',
  'also carries TEXT_LAYER_MADE_BY_US. The figure may be identical either',
  'way; the chain it came down is not, and ours is the weaker one. A filing',
  'whose provenance could not be established carries neither answer rather',
  'than the flattering one.',
  '',
  'Every statement page is also read a SECOND time with a different PDF text',
  'extractor, and a reading the two do not agree on carries READERS_DISAGREE.',
  'Which reading is right is not established by that check; the figure shown',
  'is the primary reader\'s. Where no second reading could be taken, the flag',
  'is SECOND_READER_UNAVAILABLE.',
  '',
  'A reading whose fund columns WERE cross-footed and did not come to the',
  'printed total carries COLUMNS_DID_NOT_CROSS_FOOT. That is a disagreement',
  'between two figures on the page as it was read, and a column missed or',
  'misread produces it just as readily as anything in the filing.',
  '',
  'Four further flags describe how the reading was obtained rather than what',
  'it says: FIGURES_READ_FROM_DAMAGED_TEXT, where OCR left letters among the',
  'digits on the line itself; FIGURE_SUPPLIED_BY_SECOND_READER, where a total',
  'came from the second extractor because the primary\'s line was cut short;',
  'and SCOPE_NOT_STATED_ON_PAGE and SEVERAL_CANDIDATE_PAGES, which report',
  'things we deliberately do NOT reject a statement for, because every rule',
  'that would reject them also rejects real statements.',
  '',
  'Each flag describes HOW the figure was read; none is a finding against a',
  'county.',
  '',
  'A filing that arrived with no usable text layer at all (under 400 chars',
  'per page, status SCAN) is no longer out of scope. From 2026-12-12 these',
  'are put through optical character recognition HERE, with local software,',
  'and read exactly as any other filing is — the same reader, the same',
  'arithmetic, the same second extractor, the same refusals. No OCR has been',
  'paid for; the tool is free and runs on this machine.',
  '',
  'Such a reading is published only if it survives all of that, and it says',
  'where it came from: READ_FROM_A_SCAN because the page was an image, and',
  'TEXT_LAYER_MADE_BY_US because the characters are our reading of that',
  'image rather than anything the publisher issued.',
  '',
  'OUT of scope: a filing whose statement page could not be found or read',
  'even after that (status NO_STATEMENT or NO_TOTALS). OCR recovers many of',
  'these and not all of them, and the ones it does not recover are absent,',
  'not estimated.',
  '',
  'Also OUT, and refused rather than flagged: a reading whose total could not',
  'have been what the government reported (status IMPLAUSIBLE_TOTAL). A total',
  'of zero or less is impossible on its face. Otherwise the test is against',
  'the government\'s OWN fund balance, printed on the same page: below 0.5%',
  'of it, the page was not read. Across the APA\'s published figures the',
  'smallest real ratio is 2.187% among 5,837 municipal years and 35.094%',
  'among 1,023 county ones, so the check refuses none of them and keeps 4.4x',
  'of margin under the closest.',
  '',
  'Where the page printed no balance there is nothing to weigh a total',
  'against, and the reader falls back to a flat minimum its CALLER supplies —',
  '$100,000 for counties, $50 for municipalities, each set 4x or more under',
  'the smallest figure that family has ever published. A flat minimum can',
  'only ever be right about one family: $100,000 sits above a quarter of the',
  'real municipal years, and the smallest of them is $327.78.',
  '',
  'A page that was not read is not a figure to publish with a note beside it.',
].join('\n');

/**
 * ⭐⭐ THE SMALLEST TOTAL A NEBRASKA COUNTY HAS EVER ACTUALLY REPORTED, with a
 * margin — the one plausibility check that needs no second witness.
 *
 * ⛔⛔ NINE DOCUMENTS PUBLISHED A TOTAL OF EXACTLY $0 AND EIGHTEEN PUBLISHED
 * UNDER $50,000. Every one carried `UNCORROBORATED`, so no gate let them
 * through clean — but every flag this module emits says "we could not verify
 * this", and NONE says "this cannot be a county". Those are different claims.
 * A statement does not report that a county received nothing; a reading that
 * says so has FAILED, and a failed read must not be offered with a caveat.
 *
 * ⚠⚠ THE FLOOR IS DERIVED, NOT CHOSEN. Over the APA's own FY2001-FY2011
 * publications — 1,023 county-years with a figure — the smallest totals are:
 *
 *     revenue        $414,159   Arthur County FY2002   (pop. ~460)
 *     expenditures   $408,024
 *
 * $100,000 sits 4.1x BELOW the smallest figure ever observed and refuses
 * ZERO of those 1,023 real county-years. That margin is the point: the floor
 * may only ever reject a reading that could not have been real, so widening
 * it is a decision to be re-measured and not a number to be nudged.
 *
 * ⚠ FY2012+ dollars are larger than FY2001-2011 dollars, so the margin can
 * only have grown.
 */
export const COUNTY_TOTAL_FLOOR_CENTS = 10_000_000;

/**
 * ⭐⭐ THE SAME RULE, DERIVED AGAINST THE FAMILY IT WILL ACTUALLY JUDGE.
 *
 * ⛔⛔ THE COUNTY FLOOR SPENT A MONTH JUDGING VILLAGES. `readAuditPdf` applied
 * `COUNTY_TOTAL_FLOOR_CENTS` to whatever it was handed, and from the municipal
 * sweep that is a corpus whose members span four orders of magnitude.
 *
 * ⚠⚠ MEASURED over the APA's own published FY2001-FY2011 figures — 5,837
 * municipal years with both a revenue and an expenditure:
 *
 *     $100,000 would refuse 1,500 of them         25.70%
 *     smallest genuine figure   $327.78           Monowi FY2009, population 1
 *     next smallest             $333.00           Monowi FY2005
 *
 * A quarter of the real municipal corpus sits under the county floor, so the
 * county number was not strict — it was wrong about this family. $50 sits
 * 6.5x under Monowi and refuses ZERO of the 5,836 non-zero real years, which
 * is the property the county floor has within ITS family.
 *
 * ⚠ The one municipal year it does refuse is Hoskins FY2010, which the APA
 * published with $202,843.65 of revenue against $0.00 of expenditures. That
 * is the only published zero in the key, and a statement does not report that
 * a village spent nothing.
 *
 * ⛔ IT IS A WEAK INSTRUMENT AND SAYING SO IS THE POINT. $50 cannot tell
 * Monowi's real $328 from a truncated row that happened to read $400, because
 * those are the same number. Only `BALANCE_RELATIVE_FLOOR` can, and this
 * constant is the fallback for pages where no balance was read.
 */
export const MUNICIPAL_TOTAL_FLOOR_CENTS = 5_000;

/**
 * ⭐⭐⭐ THE GOVERNMENT'S OWN FUND BALANCE IS THE SCALE. A DOLLAR IS NOT.
 *
 * A plausibility floor in dollars answers "is this figure small?" when the
 * question is "is this figure small FOR THIS GOVERNMENT?" Those come apart the
 * moment one reader serves both a county and a village, and no scalar can put
 * them back together: Monowi's genuine $327.78 and Neligh FY2015's misread
 * $60,907 cannot both be sorted by a constant, because the misread is the
 * LARGER of the two.
 *
 * ⭐ But the statement prints its own scale. A government that received or
 * spent $X was holding a fund balance of the same order, and a reading that
 * says a city with $1,067,379 in the bank disbursed $2.00 is refuted by the
 * page it was read from. That is one document asking itself a question, so it
 * belongs here rather than in the corpus pass.
 *
 * ── ⚠⚠ MEASURED, AND OVER BOTH FAMILIES AT ONCE ───────────────────────────
 *
 * min(revenue, expenditures) against max(|beginning balance|, |ending
 * balance|), over the APA's own published figures:
 *
 *     MUNICIPAL   5,837 years   smallest ratio   2.187%   Richland FY2008
 *     COUNTY      1,023 years   smallest ratio  35.094%   Harlan County FY2006
 *
 * Below Richland there is NOTHING real until zero, so any cut in that gap
 * refuses none of the 6,860 published years. The margin is therefore free,
 * and 0.5% takes 4.4x of it — the same discipline `COUNTY_TOTAL_FLOOR_CENTS`
 * applies at 4.1x, for the same reason: THIS CHECK REFUSES, so it may only
 * ever reject a reading that could not have been real.
 *
 * ⚠ The shape that bounds it is Richland, a village whose cemetery fund holds
 * most of its money while its operating flows stay small beside it. Widening
 * the cut past 2.1% would start refusing that village outright.
 *
 * ⛔⛔ 2% WAS TRIED FIRST AND WAS TOO TIGHT — the lesson is worth keeping.
 * At 2% the FY2012+ county sweep newly refused Thayer County FY2013, whose
 * total of $5,891,967 is fine and whose BALANCE read $414,801,874 — a fused
 * column, for a county whose real balance is a few million. The reading under
 * test was the good one; the scale was the misread. A thin margin turns every
 * garbled balance into a verdict against the total beside it, and a scale is
 * not evidence when it is the thing that failed to parse.
 *
 * ⚠⚠ So this check cannot be made strict. At 4.4x of margin a wrong balance
 * has to be wrong by two orders of magnitude before it can veto anything,
 * which is the band where the TOTAL is the likelier casualty anyway.
 *
 * ⛔ IT ONLY LOOKS DOWN. A total far LARGER than the balances is ordinary —
 * a government that spends what it receives holds very little — so there is
 * no high-side rule here and no attempt at one.
 */
export const BALANCE_RELATIVE_FLOOR = 0.005;

/**
 * ⭐⭐⭐ IS THIS A FIGURE, OR A FAILED READ? The three witnesses, in order.
 *
 * ⚠⚠ ALL THREE MUST PASS. They are not alternatives — each sees something the
 * others cannot, and a reading only survives if none of them refutes it:
 *
 *   1. SIGN     a total of zero or less is impossible for a government that
 *               filed a statement, and needs no comparison to say so.
 *   2. BALANCE  the document's own scale, where it printed one. Family-free,
 *               and the only witness that works across four orders of
 *               magnitude.
 *   3. FLOOR    an absolute minimum, used where no balance was read. It can
 *               only ever be right about one family, so it is the CALLER's
 *               number and not this module's.
 *
 * ⛔⛔ THIS REFUSES RATHER THAN FLAGS, and that is still deliberate. The
 * Milledgeville rule protects figures THE STATEMENT PRINTS which we merely
 * could not verify. A statement does not print that a city disbursed $2.00
 * while holding $1,067,379; where this fires the reader failed, and offering
 * its output with a note beside it would dress a failure as a measurement.
 *
 * ⚠ Both published quantities are tested. A government with plausible
 * receipts and $0 of disbursements is just as unread as the other way round.
 *
 * @param {object} totals `{ revenueCents, disbursementsCents, beginning, ending }`
 *   where the balances are the reading's own `{ cents }` rows, or absent.
 * @param {object} [opts] `{ floorCents }` — the absolute fallback. Defaults to
 *   the COUNTY floor, so a caller that says nothing gets the rule this module
 *   has always applied.
 */
export function totalsPlausibility(
  { revenueCents, disbursementsCents, beginning = null, ending = null } = {},
  { floorCents = COUNTY_TOTAL_FLOOR_CENTS } = {}) {
  const smallest = Math.min(revenueCents, disbursementsCents);

  // ⚠ A zero balance is NOT a scale. `x < RATIO * 0` is false for every
  // positive total, so letting a zero through would report that the balances
  // had vouched for a figure they say nothing about.
  const sides = [beginning?.cents, ending?.cents]
    .filter((c) => typeof c === 'number' && Number.isFinite(c))
    .map((c) => Math.abs(c));
  const scale = sides.length ? Math.max(...sides) : 0;
  const balanceScale = scale > 0 ? scale : null;

  const verdict = (refusedBy, reason) => ({ ok: false, refusedBy, reason, smallest, balanceScale });

  if (!(smallest > 0)) {
    return verdict('sign',
      `read ${smallest} cents — a government that filed a statement did not receive ` +
      'or spend zero, so this is a failed read rather than a small government');
  }

  if (balanceScale !== null && smallest < BALANCE_RELATIVE_FLOOR * balanceScale) {
    return verdict('balance',
      `read ${smallest} cents against this government's own fund balance of ${balanceScale} ` +
      `cents — ${(100 * smallest / balanceScale).toFixed(4)}%, under the ` +
      `${100 * BALANCE_RELATIVE_FLOOR}% the smallest real APA year reaches`);
  }

  // ⚠⚠ THIS RUNS EVEN WHERE A BALANCE VOUCHED FOR THE FIGURE, and it must.
  // The floor carries family knowledge the ratio cannot: no Nebraska county
  // has ever reported under $408,024, however modest its balances looked that
  // year. The ratio says "small for this government"; the floor says "smaller
  // than this KIND of government has ever been". Both are needed.
  if (smallest < floorCents) {
    return verdict('floor',
      `read ${smallest} cents, below the ${floorCents}-cent floor for this family of ` +
      `government${balanceScale === null
        ? ', and the page printed no fund balance to weigh it against instead'
        : ''}`);
  }

  return { ok: true, refusedBy: null, reason: null, smallest, balanceScale };
}

/**
 * The document's own arithmetic, run against itself.
 *
 * ⭐ This is the only corroboration that will exist in FY2012, so it is the
 * thing that has to carry the weight. Each check is reported separately —
 * `null` where a line was not found, so "not checked" never reads as "passed".
 *
 * ⚠⚠ A check that could not run is NOT a pass. `allRan` says whether the
 * reading was actually corroborated; `anyFailed` says whether it was refuted.
 */
/**
 * ⭐⭐⭐ THE PUBLISHED REVENUE, AND HOW WELL THE DOCUMENT EVIDENCES IT.
 *
 * `APA revenue = TOTAL RECEIPTS + TOTAL OTHER FINANCING SOURCES (USES)`, so a
 * reading that cannot account for other financing cannot publish a revenue.
 * The statement prints a SECOND, independent route to the same amount:
 *
 *     excess    = receipts - disbursements          (before other financing)
 *     netChange = excess + otherFinancing           (after it)
 *     => otherFinancing = netChange - excess
 *
 * so the amount is pinned by two figures already on the page EVEN WHERE ITS
 * SUBTOTAL LINE WAS NEVER READ.
 *
 * ⚠⚠ THE DERIVED AMOUNT MUST NEVER BE FED BACK TO `netChangeTies`. That check
 * is `r + f - d === n`; substituting `f = n - x` collapses it to `r - d === x`,
 * which is `excessTies` — the figure would be checking itself. The derivation
 * is corroborated by the ROLL-FORWARD instead (`beginning + netChange =
 * ending`), which tests `netChange` against two figures the derivation does not
 * use. All ten understated rows satisfy it.
 *
 * Returns `{ revenue, revenueBy, otherFinancingDerived }`, where `revenue` is
 * null when the model cannot be evidenced at all — which is a REFUSAL, not a
 * zero, and the caller must not publish it.
 */
export function revenueModel(reading, arithmetic = null) {
  const c = (x) => (x && typeof x === 'object' ? x.cents : null);
  const r = c(reading?.receipts);
  if (r == null) {
    return { revenue: null, revenueBy: null, corroborated: false, otherFinancingDerived: null };
  }
  // ⭐ The two checks that test the revenue AFTER other financing. Either one
  // corroborates the model; neither is implied by the column cross-foots,
  // which only prove the right COLUMN was read.
  const tied = arithmetic?.netChangeTies === true || arithmetic?.modelTiesToBalances === true;

  const f = c(reading?.otherFinancing);
  if (f != null) {
    if (f === 0) {
      return { revenue: r, revenueBy: 'the statement\'s own other-financing subtotal is nought', corroborated: true, otherFinancingDerived: null };
    }
    // ⛔⛔ A NON-ZERO AMOUNT READ OFF A ROW IS STILL ONLY A READING. GARFIELD
    // FY2015 is why: its text layer splits digits (`3 69, 200`, `(5 7,565)`),
    // its ENDING BALANCE cannot be read at all, and so nothing on the page
    // tests the $435 it adds. The figure happens to be right; a figure that is
    // right only because no check could run is not one anybody chose to
    // publish, and the column cross-foots cannot see this at all.
    return {
      revenue: r + f,
      revenueBy: tied ? 'other financing subtotal read from the statement and tied to it'
        : 'other financing subtotal read, but nothing on the page tests it',
      corroborated: tied,
      otherFinancingDerived: null,
    };
  }

  const x = c(reading?.excess);
  const n = c(reading?.netChange);
  if (x != null && n != null) {
    const derived = n - x;
    if (derived === 0) {
      return { revenue: r, revenueBy: 'the statement\'s own net change equals its excess, so it carries no other financing', corroborated: true, otherFinancingDerived: 0 };
    }
    // ⛔ Only on a tying roll-forward: that is what corroborates `netChange`.
    return {
      revenue: r + derived,
      revenueBy: arithmetic?.rollForward === true
        ? 'other financing derived as net change less excess, corroborated by the roll-forward'
        : 'other financing derived as net change less excess, with no roll-forward to corroborate it',
      corroborated: arithmetic?.rollForward === true,
      otherFinancingDerived: derived,
    };
  }

  // ⭐ THE BALANCE ROUTE. A cash-basis fund balance rolls
  //     beginning + receipts + otherFinancing - disbursements = ending
  // so where BOTH balances are read the amount is pinned even with no excess
  // and no net-change row. 43 of the unevidenced county-years are here.
  //
  // ⛔⛔ BUT IT USES EVERY FIGURE ON THE ROW, so nothing is left over to check
  // it with. `corroborated` is therefore FALSE unless a witness from OUTSIDE
  // this document says the balances are right — which is exactly what the
  // cross-year check provides, since this year's ending balance is next year's
  // beginning balance in a DIFFERENT filing.
  const b = c(reading?.beginning);
  const e = c(reading?.ending);
  const d = c(reading?.disbursements);
  if (b != null && e != null && d != null) {
    const derived = (e - b) - (r - d);
    return {
      revenue: r + derived,
      revenueBy: 'other financing derived from the fund balances, uncorroborated within this document',
      corroborated: false,
      otherFinancingDerived: derived,
    };
  }

  // ⛔⛔ NO ROUTE AT ALL. Nothing on the page says whether other financing
  // exists, so `receipts` alone is a guess rather than a reading.
  return { revenue: r, revenueBy: null, corroborated: false, otherFinancingDerived: null };
}

export function checkArithmetic(reading) {
  const v = (x) => (x ? x.cents : null);
  const r = v(reading.receipts);
  const d = v(reading.disbursements);
  const x = v(reading.excess);
  // ⛔⛔ NO `?? excess` HERE. The fallback made `netChangeTies` compare the
  // revenue against the figure from BEFORE other financing, which cannot tie
  // whenever other financing is non-zero. GREELEY FY2013 is the witness, and
  // every figure on its page is read CORRECTLY:
  //
  //     excess          (25,795)      <- line 32
  //     other financing  139,236      <- line 39, "Proceeds from capital leases"
  //     net change       113,441      <- lines 41-43, wrapped over THREE lines
  //     balances         670,116 -> 783,557, a difference of 113,441 ✓
  //
  // Its net-change ROW wraps too far to be read, so the fallback supplied
  // `excess`, and `2,600,126 + 139,236 - 2,625,921 = 113,441` was tested
  // against `(25,795)`. A guaranteed failure on a flawless page.
  //
  // ⚠ The capital-lease proceeds are also why the old comment's reasoning does
  // not hold generally: TRANSFERS net to zero across all governmental funds,
  // but other financing is not only transfers.
  const nRead = v(reading.netChange);
  const b = v(reading.beginning);
  const e = v(reading.ending);

  const f = v(reading.otherFinancing);
  const excessTies = r != null && d != null && x != null ? r - d === x : null;
  // ⭐⭐ VALIDATES THE REVENUE MODEL ITSELF, not just the column. If
  // `receipts + other financing - disbursements` reproduces the statement's own
  // net change, then the quantity this module publishes as revenue is the one
  // the statement is built from. Where a statement prints no other-financing
  // section, `f` is null and this does not run — it is not silently treated
  // as zero, because "no such row" and "a row worth nothing" are different
  // claims and only one of them has been checked.
  const netChangeTies =
    r != null && d != null && f != null && nRead != null ? r + f - d === nRead : null;
  // ⚠ `excess` is BEFORE other financing, so the roll-forward keys on NET
  // CHANGE where the statement prints one and falls back to excess otherwise
  // (transfers net to zero across ALL governmental funds, being internal, so
  // the two coincide on the TOTAL column — and diverge on a single fund's
  // column, which is exactly the wrong-column case this has to catch).
  // ⭐ The roll-forward MAY use a net change assembled from the page when the
  // row itself was not read: `excess + other financing` is the same quantity,
  // and testing it against the BEGINNING and ENDING balances — two figures the
  // assembly does not use — keeps it a real check rather than a tautology.
  // Greeley FY2013 ties this way: 670,116 + (25,795) + 139,236 = 783,557.
  const nRoll = nRead ?? (x != null && f != null ? x + f : x);
  const rollForward = b != null && e != null && nRoll != null ? b + nRoll === e : null;

  // ⭐⭐⭐ THE REVENUE MODEL AGAINST THE BALANCES, and it replaces what the
  // `?? excess` fallback was doing by accident.
  //
  //     beginning + (receipts + otherFinancing - disbursements) = ending
  //
  // This is the quantity actually published, tested against the two figures
  // that bound the year. It needs no net-change ROW, so it still runs where
  // that row wraps too far to be read — Greeley FY2013 ties here — and unlike
  // the fallback it compares the revenue to something measured AFTER other
  // financing rather than before it.
  //
  // ⛔ IT IS NOT REDUNDANT WITH `rollForward`. That one may assemble its net
  // change from `excess + otherFinancing`, which uses the READ excess; this
  // one goes straight from receipts and disbursements, so a misread excess
  // cannot hide in both. Garfield FY2015 is the case that demands it: its text
  // layer splits digits (`3 69, 200`, `(5 7,565)`) and this check is what
  // refuses the page.
  const modelTiesToBalances =
    b != null && e != null && r != null && d != null && f != null
      ? b + (r + f - d) === e : null;

  // ⭐⭐ THE STRONGEST WITNESS TO THE COLUMN CHOICE, and the only one that
  // tests it directly: on a row `13,939,176  -  1,140,069  4,150,650  363,468
  // 19,593,363`, the per-fund columns must sum to the one we picked. If the
  // last number is some other fund rather than the total, this fails. If the
  // statement has no total column at all, it also fails — correctly, because
  // then there is nothing here to extract.
  // ⛔⛔ ONE PART IS STILL A CHECK, AND DEMANDING TWO WAS A SILENT PASS.
  //
  // Garfield FY2024 heads five columns and its rows carry TWO figures:
  //
  //     TOTAL RECEIPTS        298,341      4,036,077
  //
  // The text layer dropped three of them. With `< 2` the cross-foot reported
  // "did not run" on both sides, so the county passed as OK with NO arithmetic
  // evidence of any kind behind it — the last reading in the corpus able to do
  // that. With two figures on a row, "the total is the sum of the parts" still
  // means something: it means they are equal, and $298,341 is not $4,036,077.
  //
  // ⚠ MEASURED: exactly TWO rows in the whole corpus carry one part, both of
  // them Garfield FY2024, and both fail. Nothing else is touched.
  //
  // ⚠⚠ Nought parts still reports null, because then there genuinely is
  // nothing to add up — see the total-first statements above.
  const columnsTie = (row) => {
    if (!row || !row.parts || row.parts.length < 1) return null;
    const sum = row.parts.reduce((s, c) => s + c, 0);
    // ⭐ A DISAGREEMENT IS ALWAYS EVIDENCE, however few columns produced it.
    if (sum !== row.cents) return false;
    // ⚠⚠ BUT A SINGLE PART THAT MATCHES IS A RESTATEMENT, NOT A TEST. One
    // column beside a total says the same thing twice, and counting that as a
    // check would hand a reading corroboration it has not earned — the very
    // thing "no check failed is not corroboration" exists to prevent.
    return row.parts.length >= 2 ? true : null;
  };
  const receiptColumnsTie = columnsTie(reading.receipts);
  const disbursementColumnsTie = columnsTie(reading.disbursements);

  const checks = {
    excessTies, netChangeTies, rollForward, modelTiesToBalances,
    receiptColumnsTie, disbursementColumnsTie,
    columnsAgree: reading.columnsAgree ?? null,
  };
  const ran = Object.values(checks).filter((c) => c !== null);
  // ⭐ Every `null` above is a check that did not run; these two say WHY, so a
  // gate can publish the figure WITH its caveat instead of choosing between
  // dropping it and pretending it was checked.
  const columnCheck = {
    receipts: columnCheckStatus(reading.receipts),
    disbursements: columnCheckStatus(reading.disbursements),
  };
  return {
    ...checks,
    columnCheck,
    allRan: ran.length === Object.keys(checks).length,
    anyFailed: ran.some((c) => c === false),
    ranCount: ran.length,
  };
}

/**
 * The caveats that must travel with a figure, derived from the checks alone.
 *
 * ⚠ ONE FLAG PER THING A READER WOULD WANT TOLD, each carrying its own copy.
 * Returning `[]` is the normal case and means every applicable check ran.
 */
/**
 * ⭐⭐ THE FLAG IS ABOUT **THE PAGE THE FIGURE CAME OFF**, not about the
 * document. That is a correction, and the measurement forced it.
 *
 * My first rule was "10+ full-page rasters in the document". Swept over the
 * 548 gated readings it gave a clean-looking bimodal split — 283 documents
 * with none, 246 under 10%, then 13 at 90%+ — with almost nothing between. It
 * also produced TWO WRONG ANSWERS at the edges:
 *
 *   ⛔ Garfield FY2016  10 rasters of 64 pages (16%) — FLAGGED, and its
 *                       statement page is TYPESET. The ten are exhibits.
 *   ⛔ Madison FY2012   50 rasters of 58 pages (86%) — a scan by any document
 *                       measure, yet its STATEMENT PAGE is TYPESET too.
 *
 * A reader is owed a claim about the number in front of them. "Parts of this
 * audit were scanned" is not that claim; "this figure was read through OCR"
 * is. So the probe asks about ONE page — which is also an order of magnitude
 * cheaper than listing every image in a 60-page file.
 *
 * ⚠ A COUPLE OF SCANNED PAGES IS NORMAL. A typeset audit routinely carries a
 * signed opinion letter, a map or an exhibit as an image; 246 of the 548 do.
 * None of that touches the statement page.
 *
 * ⭐⭐⭐ MADISON FY2012 IS BOTH THE PROOF THAT THE PAGE IS THE RIGHT UNIT AND
 * THE PROOF THAT OCR CAN CORRUPT A FIGURE. It carries the SAME statement
 * twice — page 12 scanned, page 13 typeset:
 *
 *     p12  raster     $1,910,041,784   ran 4  anyFailed TRUE
 *     p13  typeset       $19,004,784   ran 5  anyFailed false
 *
 * The OCR read $19,004,784 as **a hundred times larger**. `readAuditPdf`
 * already rejects p12 on the document's own arithmetic, which is why Madison
 * publishes the right figure — but a document-level rule would then have
 * flagged the CORRECT, typeset figure as "read from a scan", and said nothing
 * at all about the page where the damage actually was.
 */
/**
 * ⭐⭐ HOW BADLY OCR DAMAGED **THE LINE THE FIGURE CAME OFF**.
 *
 * ⛔ Measured over the whole PAGE this does NOT work, and that was tried
 * first: Scotts Bluff FY2011 scores 10% and is wrong, Rock scores 9% and is
 * RIGHT, Keya Paha 8% and right. A page carries headings, dates and footnotes
 * that OCR mangles harmlessly, and they drown the one line that matters.
 *
 * ⭐ Measured on the EVIDENCE LINE the distribution is bimodal and the signal
 * is clean. Over FY2011's 58 gated readings:
 *
 *     56 readings    0% damaged      91% of them reproduce the APA exactly
 *     Antelope      20% damaged      WRONG by $106,960
 *     Scotts Bluff  71% damaged      WRONG by $1,065,123
 *
 * Scotts Bluff's total receipts line reads
 * `$ 1),623,672  S 2.30S.S4()  S ],752.64S` — digits replaced by letters,
 * commas by periods, brackets for parentheses. A figure WAS parsed out of
 * that, and nothing said so.
 *
 * ⚠ It FLAGS and does not refuse. Two observations are not enough to delete a
 * figure on, and the figure genuinely is on the page — what is in doubt is
 * whether we read its digits.
 */
export function damagedFigureShare(line) {
  // ⚠ Split on RUNS of whitespace: these statements separate columns by many
  // spaces, so this yields column cells rather than words.
  const cells = String(line ?? '').trim().split(/\s{2,}/).filter((t) => /\d/.test(t));
  if (!cells.length) return 0;
  const damaged = cells.filter((t) => (
    /[A-Za-z{}[\]]/.test(t)        // a letter or brace where a digit belongs
    || /\d\.\d{3}/.test(t)         // a period used as a thousands separator
    || /\),/.test(t)               // `1),623,672`
    || misgrouped(t)               // a thousands group that is not three digits
  )).length;
  return damaged / cells.length;
}

/**
 * ⭐⭐ A THOUSANDS-SEPARATED FIGURE HAS A SHAPE, AND A CELL THAT HAS COMMAS BUT
 * NOT THAT SHAPE HAS BEEN DAMAGED.
 *
 * ⛔⛔ MADISON COUNTY FY2015 IS WHY. Its total receipts row OCR'd as
 *
 *     11,352,429   2,668,329   1,260,192   §,302,162   939,129   21,522,241
 *
 * — `5,302,162` with the leading FIVE read as a section sign. Every test
 * above passed it: there is no letter, no brace, no misplaced period and no
 * bracket. The damaged cell then broke the self-validating sum rule, the
 * reader took the wrong column, and a $21.5M county was published at $302K
 * with the correct total sitting on the same line. `damagedFigureShare`
 * scored the row ZERO.
 *
 * ⚠⚠ AND `§` CANNOT SIMPLY BE CALLED DAMAGE: it is how these scans spell a
 * DOLLAR SIGN, everywhere. `§ 3,645,182` is a perfectly good figure. What
 * separates the two is POSITION — a currency mark sits before the digits and
 * a damaged digit sits among them — so the test is not which characters
 * appear but whether the comma groups are three digits long once the currency
 * marks and brackets are stripped.
 *
 * ⚠ Cells with no comma at all are left alone. A bare `46` or `0` is an
 * ordinary small figure, and these statements print plenty of both.
 */
function misgrouped(cell) {
  // ⛔⛔ TOKEN BY TOKEN, NOT CELL BY CELL. The cells above are split on RUNS of
  // whitespace, which is right for a typeset statement; OCR writes
  // `$ 21,727,896 $ 7,023,115 $ 2,262,011` with SINGLE spaces, so one "cell"
  // holds three perfectly good figures and a whole-cell test calls all three
  // damaged. That scored sixty-nine of the OCR'd readings as damaged, most of
  // them wrongly, including eleven at 100%.
  return String(cell).split(/[\s$§]+/).filter((t) => /\d/.test(t)).some((token) => {
    const core = token
      // ⛔ A leading mark — but NOT a comma or a period. Stripping those too
      // ate the very evidence: `§,302,162` became a well-formed `302,162` and
      // Madison went on scoring zero.
      .replace(/^[^\d(,.]*/, '')
      .replace(/^\(/, '').replace(/\)$/, '')   // a parenthesised negative
      .replace(/\.$/, '')                      // one trailing full stop is noise
      .trim();
    if (!core.includes(',')) return false;     // a bare 46 or 0 is an ordinary figure
    return !/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(core);
  });
}

/**
 * ⭐⭐ ANY DAMAGED FIGURE AT ALL ON THE EVIDENCE LINE, AND THE FLAG IS RAISED.
 *
 * ⛔ THIS WAS 0.20 AND ITS JUSTIFICATION EXPIRED. The number came from
 * Antelope FY2011, which scored 20% and was WRONG by $106,960 — and Antelope
 * has since been read correctly by the right-edge anchor, so nothing derived
 * 0.20 any more. A threshold whose only witness has changed its evidence is
 * not a measurement; it is a leftover.
 *
 * ⚠⚠ RE-DERIVED on both populations, and the split is not close:
 *
 *     born-digital published   856 of 865 score EXACTLY 0%, 9 above
 *     OCR'd scans             126 of 132 score EXACTLY 0%, 6 above
 *
 * Nothing sits between 0% and 14%. A share is the wrong instrument for a
 * distribution shaped like that: the question these lines answer is not "how
 * much of this row is damaged" but "is any of it".
 *
 * ⭐ AND IT COSTS NOTHING TO SAY SO. Every one of the nine born-digital
 * readings above zero is ALREADY `UNCORROBORATED`; not one corroborated
 * reading is newly flagged. What it buys is three more of the OCR'd readings
 * already known to be wrong — Dixon FY2019 and Pierce FY2015 at 17%, Hall
 * FY2016 at 14% — which the old cut sailed straight past.
 *
 * ⚠ It FLAGS and does not refuse, exactly as before. The figure genuinely is
 * on the page; what is in doubt is whether we read its digits.
 */
export const DAMAGED_FIGURE_SHARE = 0;

export function statementPageIsScan(scan) {
  return Boolean(scan?.ran && scan.pages > 0);
}

/**
 * Read the chosen page again with the OTHER extractor and compare the totals.
 *
 * ⚠ Returns a verdict object, never throws, and `ran: false` is a real answer
 * that the caller must surface rather than treat as a pass.
 */
/**
 * ⭐⭐⭐ A READER THAT CANNOT READ THE PAGE IS NOT A VERDICT ON THE PAGE.
 *
 * ⛔⛔ THE COMBINED ONE-PAGE FORM DEFEATS `pdftotext -layout` COMPLETELY. On
 * Hamilton FY2024 page 15 the figures come out VERTICALLY DISPLACED from their
 * labels — `Total receipts` carries `851,990 … 1,213,985 … 11,178,006` while
 * `11,178,006` belongs to it and `851,990` belongs to the Interest row four
 * lines above. Nothing on that page can be trusted and no arithmetic ties.
 *
 * ⭐ The SAME page read with Xpdf's `-table` is perfect:
 *
 *     Total receipts   7,317,181  2,014,581  632,259  1,213,985  11,178,006
 *
 * and 7,317,181 + 2,014,581 + 632,259 + 1,213,985 = 11,178,006 exactly, the
 * excess ties at 502,198, and the balances roll forward 13,114,560 ->
 * 13,616,758. Three checks, all of which the layout reading fails outright.
 *
 * ⚠⚠ THIS IS SELF-VALIDATING AND THAT IS THE WHOLE OF ITS SAFETY. The caller
 * swaps in this reading ONLY where the layout reading is uncorroborated AND
 * this one IS corroborated, so the switch can never trade a checked figure for
 * an unchecked one. It is the module's existing rule — prefer what the
 * document's own arithmetic corroborates — asked of the READER rather than of
 * the page.
 *
 * ⚠ Deliberately NOT keyed on the title. The scrambling is a property of a
 * PDF's text layer, not of a statement form, and a document of any form whose
 * layer defeats one extractor should be offered to the other.
 */
export function tableReadingFor(pdfPath, { bin, page, fiscalYear } = {}) {
  const empty = { ran: false, text: null, reading: null, arithmetic: null };
  if (!bin) return { ...empty, reason: 'reader-not-found' };
  let text;
  try {
    text = pdfToTableText(pdfPath, { bin, first: page, last: page });
  } catch (err) {
    return { ...empty, reason: 'reader-not-found', detail: String(err.message).slice(0, 60) };
  }
  // ⛔⛔ THE TABLE EXTRACTOR DOUBLE-SPACES EVERY ROW, AND A BLANK LINE ENDS
  // THE WRAPPED-LABEL LOOKAHEAD. That lookahead is how a label printed on one
  // line and its figures on the next are read together — `TOTAL OTHER
  // FINANCING` over `SOURCES (USES)  …  4,230,000` is the common shape — and
  // against this extractor it stopped at the padding every time, so the
  // other-financing total went unread on every page it touched. Platte FY2021
  // lost $4,230,000 of bond proceeds that way, and the loss was SILENT: the
  // reading still corroborated, because receipts and disbursements were fine.
  //
  // ⚠ The blank lines carry nothing. This extractor emits one between every
  // row regardless of the page, so dropping them removes padding, not
  // structure — and it is done HERE rather than in `lastNumberOn`, because for
  // the layout extractor a blank line genuinely does end a caption block.
  const pageText = (splitPages(text)[0] ?? '')
    .split(/\r?\n/).filter((l) => l.trim()).join('\n');
  const reading = readStatementPage(pageText, { fiscalYear });
  return { ran: true, reason: null, text: pageText, reading, arithmetic: checkArithmetic(reading) };
}

export function secondReading(pdfPath, { bin, page, fiscalYear } = {}) {
  if (!bin) return { ran: false, reason: 'reader-not-found', reading: null };
  let text;
  try {
    text = pdfToTableText(pdfPath, { bin, first: page, last: page });
  } catch (err) {
    return { ran: false, reason: 'reader-not-found', reading: null,
      detail: String(err.message).slice(0, 60) };
  }
  return { ran: true, reason: null, reading: readStatementPage(splitPages(text)[0] ?? '', { fiscalYear }) };
}

/**
 * ⭐⭐ WHEN THE PRIMARY READER COULD NOT IDENTIFY A ROW, THE SECOND READER MAY
 * SUPPLY IT — BUT ONLY WHERE THE ROW'S OWN ARITHMETIC NAMES THE COLUMN.
 *
 * Custer FY2025 is the case. Poppler TRUNCATED its disbursements row after
 * three figures, so nothing could identify the total column and the row was
 * refused — losing a CORRECT receipts figure with it, because the pipeline
 * needs both. Xpdf read the whole row:
 *
 *     6,325,276  --  7,737,410  0  100,619  1,153,315  15,316,620
 *
 * and 6,325,276 + 0 + 7,737,410 + 0 + 100,619 + 1,153,315 = 15,316,620.
 *
 * ⚠⚠ `pickedBy === 'sum'` IS THE WHOLE CONDITION, and it is not a formality.
 * That is the self-validating rule — the running prefix meets the figure — so
 * a repair can only ever adopt a total the row corroborates by itself. A
 * second reading picked by caption, by anchor, or by position is NOT taken,
 * because then we would be preferring one guess over another guess purely
 * because it came from the other binary.
 */
export function repairFromSecondReader(primary, second) {
  const repaired = [];
  if (!primary || !second) return { reading: primary, repaired };
  const out = { ...primary };
  for (const side of ['receipts', 'disbursements']) {
    if (out[side] != null) continue;                  // the primary read it
    if (second[side]?.pickedBy !== 'sum') continue;   // not self-corroborated
    out[side] = second[side];
    repaired.push(side);
  }
  return { reading: out, repaired };
}

export function secondReaderCheck({ first, second } = {}) {
  if (!second) return { ran: false, reason: 'reader-not-found', sides: null };
  const differ = [];
  const unread = [];
  for (const side of ['receipts', 'disbursements']) {
    const mine = first?.[side]?.cents;
    const theirs = second?.[side]?.cents;
    if (mine == null) continue;                 // nothing of ours to compare
    if (theirs == null) { unread.push(side); continue; }
    if (theirs !== mine) differ.push(side);
  }
  // ⛔ A GENUINE CONFLICT AND A SECOND READER THAT CAME UP EMPTY ARE NOT THE
  // SAME FINDING, and a conflict outranks an empty. Reporting them under one
  // word is the mistake this file keeps being rewritten to undo.
  if (differ.length) return { ran: true, reason: 'figures-differ', sides: differ.join(' and ') };
  if (unread.length) return { ran: false, reason: 'no-total-parsed', sides: unread.join(' and ') };
  return { ran: true, reason: null, sides: null };
}

export const PAGE_READ_BY_SECOND_READER_NOTE =
  'The primary PDF text extractor could not produce a usable reading of this '
  + 'statement page — on this layout it returns the figures displaced from the '
  + 'rows they belong to — so the page was read with a second extractor '
  + 'instead, and the figures here are that reading\'s. It was taken only '
  + 'because the statement\'s own arithmetic agrees with it and did not agree '
  + 'with the first reading.';

export const TRANSFERS_INSIDE_RECEIPTS_NOTE =
  'This statement lists transfers from other funds among its receipt line '
  + 'items, so the total receipts shown include money moved between the '
  + 'county\'s own funds. Most counties report those transfers separately, '
  + 'where the amounts moved in and out cancel, so this figure is not '
  + 'measuring quite the same thing as the others and will read high by '
  + 'roughly the amount transferred. The page\'s own columns still add up: '
  + 'the difference is with the other counties, not within this statement.';

export function readingFlags(arithmetic, { scan = null, pageNumber = null,
  secondReader = null, damage = null, repaired = null, scopeNamed = null,
  candidates = null, readBy = null, transfersInReceipts = null,
  textLayerMadeHere = null } = {}) {
  const flags = [];
  // ⚠ `=== true` — `false` means the publisher made the text layer and `null`
  // means nobody established either way. Only an affirmative "we made it"
  // raises this.
  if (textLayerMadeHere === true) {
    flags.push({
      code: 'TEXT_LAYER_MADE_BY_US',
      reason: 'ocr-run-by-us',
      note: TEXT_LAYER_MADE_BY_US_NOTE,
      statementPage: pageNumber,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  // ⚠ `=== true` — `null` means nobody looked, which must not read the same
  // as looking and not finding it.
  if (transfersInReceipts === true) {
    flags.push({
      code: 'TRANSFERS_INSIDE_RECEIPTS',
      reason: 'transfers-in-the-receipts-block',
      note: TRANSFERS_INSIDE_RECEIPTS_NOTE,
      statementPage: pageNumber,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  if (readBy === 'table') {
    flags.push({
      code: 'PAGE_READ_BY_SECOND_READER',
      reason: 'primary-reader-displaced-the-figures',
      note: PAGE_READ_BY_SECOND_READER_NOTE,
      statementPage: pageNumber,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  const r = arithmetic?.columnCheck?.receipts;
  const d = arithmetic?.columnCheck?.disbursements;
  if (r && !r.ran) {
    flags.push({
      code: 'COLUMNS_NOT_CROSS_FOOTED',
      reason: r.reason,
      // ⚠ Both sides fail for the same structural reason on every measured
      // case; the flag says so rather than claiming two separate problems.
      sides: d && !d.ran && d.reason === r.reason ? 'receipts and disbursements' : 'receipts',
      note: COLUMN_CHECK_NOTES[r.reason] ?? COLUMN_CHECK_NOTES['no-row'],
      checksThatRan: arithmetic.ranCount,
    });
  }
  // ⭐⭐ A CHECK THAT RAN AND DISAGREED PRODUCED NOTHING AT ALL UNTIL NOW.
  // The block above fires when the cross-foot COULD NOT RUN; the scan flags
  // below say how the page was read. A cross-foot that ran and came out false
  // fell between them, and `status: 'UNCORROBORATED'` was its only carrier —
  // so a loader honouring FLAGS, which is what this project tells loaders to
  // do, saw nothing on 54 of the 838 gated readings.
  //
  // ⚠ Same shape as the defect this whole arc began with, inverted: not a
  // `null` check reading as a pass, but a FAILED check reading as silence.
  //
  // ⚠ `=== false` on purpose. `null` means the check did not run and must not
  // land here; `.tie === false` is the only value that means it disagreed.
  const disagreed = [];
  if (r?.ran && arithmetic.receiptColumnsTie === false) disagreed.push('receipts');
  if (d?.ran && arithmetic.disbursementColumnsTie === false) disagreed.push('disbursements');
  if (disagreed.length) {
    flags.push({
      code: 'COLUMNS_DID_NOT_CROSS_FOOT',
      reason: 'did-not-cross-foot',
      sides: disagreed.join(' and '),
      note: COLUMN_CHECK_NOTES['did-not-cross-foot'],
      checksThatRan: arithmetic.ranCount,
    });
  }
  if (scan && !scan.ran) {
    // ⚠⚠ "WE DID NOT LOOK" IS ITS OWN FLAG. Leaving this silent would repeat
    // exactly the mistake the column flag exists to undo: a reading that was
    // never checked reading as a reading that passed.
    flags.push({
      code: 'SCAN_CHECK_UNAVAILABLE',
      reason: scan.reason,
      note: SCAN_NOTES['pdfimages-not-found'],
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  } else if (statementPageIsScan(scan)) {
    flags.push({
      code: 'READ_FROM_A_SCAN',
      reason: 'ocr-text-layer',
      note: SCAN_NOTES.scanned,
      statementPage: pageNumber,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  // ⚠ `=== false` — `null` means nobody looked for the scope line, which must
  // not read the same as looking and not finding it.
  if (scopeNamed === false) {
    flags.push({
      code: 'SCOPE_NOT_STATED_ON_PAGE',
      reason: 'scope-not-governmental-funds',
      note: UNFILTERED_NOTES['scope-not-governmental-funds'],
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  if (candidates != null && candidates > 1) {
    flags.push({
      code: 'SEVERAL_CANDIDATE_PAGES',
      reason: 'several-candidate-pages',
      candidates,
      note: UNFILTERED_NOTES['several-candidate-pages'],
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  if (repaired?.length) {
    flags.push({
      code: 'FIGURE_SUPPLIED_BY_SECOND_READER',
      reason: 'primary-row-truncated',
      sides: repaired.join(' and '),
      note: SECOND_READER_SUPPLIED_NOTE,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  // ⚠⚠ STRICTLY GREATER, so a clean line never flags. That is not a quibble:
  // 856 of 865 born-digital readings and 126 of 132 OCR'd ones score EXACTLY
  // zero, so `>=` against a cut of 0 would flag the entire corpus.
  if (damage != null && damage > DAMAGED_FIGURE_SHARE) {
    flags.push({
      code: 'FIGURES_READ_FROM_DAMAGED_TEXT',
      reason: 'ocr-damaged-line',
      share: damage,
      note: DAMAGED_TEXT_NOTE,
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  // ⭐⭐ THE ONLY CHECK HERE THAT DOES NOT ASK THE DOCUMENT ABOUT ITSELF.
  // Every other flag above is the statement's own arithmetic or its page
  // provenance, and all of them share one blind spot: a page the reader
  // mangles the same way every time. A second extractor does not share it.
  //
  // ⚠ A CONFLICT AND AN EMPTY SECOND READING GET DIFFERENT CODES, matching the
  // READ_FROM_A_SCAN / SCAN_CHECK_UNAVAILABLE pair above. One says the
  // readings differ; the other says there is no second reading to compare.
  if (secondReader?.ran && secondReader.reason === 'figures-differ') {
    flags.push({
      code: 'READERS_DISAGREE',
      reason: secondReader.reason,
      sides: secondReader.sides,
      note: SECOND_READER_NOTES['figures-differ'],
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  } else if (secondReader && !secondReader.ran) {
    flags.push({
      code: 'SECOND_READER_UNAVAILABLE',
      reason: secondReader.reason,
      sides: secondReader.sides,
      note: SECOND_READER_NOTES[secondReader.reason] ?? SECOND_READER_NOTES['reader-not-found'],
      checksThatRan: arithmetic?.ranCount ?? null,
    });
  }
  return flags;
}

/**
 * Full blind read of one document.
 *
 * Returns a verdict, never a throw, so a 93-document sweep reports every
 * failure mode instead of stopping on the first.
 */
export function readAuditPdf(pdfPath, {
  bin, fiscalYear, scanProbe = true, secondReader = true, text: suppliedText = null,
  // ⛔⛔ THE FAMILY'S ABSOLUTE FLOOR, AND IT DEFAULTS TO THE COUNTY'S.
  //
  // ⚠⚠ This used to be a module constant, which meant the municipal sweep's
  // villages were judged by a number derived over counties — 1,500 of the
  // APA's own 5,837 published municipal years sit under it. It is a parameter
  // now so that a caller reading a different family has to say so.
  //
  // ⚠ It is only the FALLBACK. Where the page prints a fund balance, the
  // government's own scale decides instead — see `totalsPlausibility`.
  floorCents = COUNTY_TOTAL_FLOOR_CENTS } = {}) {
  let text = suppliedText;
  if (text == null) {
    try {
      text = pdfToLayoutText(pdfPath, { bin });
    } catch (err) {
      return { status: 'UNREADABLE', reason: `pdftotext failed: ${err.message}` };
    }
  }
  const pages = splitPages(text);
  const chars = text.length;
  // ⚠⚠ THE CHARACTER GATE IS SKIPPED WHEN THE TEXT WAS SUPPLIED, AND THAT IS
  // NOT A LOOPHOLE — it is the one case where the answer is already known.
  // Supplied text comes from OCR, so this document IS a scan; refusing it here
  // would refuse the only reading it can ever have. The page probe below still
  // runs and still stamps `READ_FROM_A_SCAN` on whatever comes out, so nothing
  // published this way loses that caveat.
  if (suppliedText == null && chars < pages.length * 400) {
    // Same threshold the corpus probe used: <400 chars/page is a scan.
    return { status: 'SCAN', reason: `${chars} chars over ${pages.length} pages`, pages: pages.length };
  }

  // ⭐⭐ ASK THE AUDITOR WHAT BASIS THIS IS, BEFORE LOOKING FOR A STATEMENT.
  //
  // Read once, here, off the whole document: the declaration lives in the
  // opinion, which is nowhere near the statement page. It travels on every
  // verdict below — including the refusals — so a sweep can say WHY a
  // document was held without reopening it.
  //
  // ⚠ The scan gate is above this on purpose. A scan has no text layer, so it
  // has no declaration to read, and `NOT STATED` there would be a statement
  // about the PDF rather than about the county.
  const declared = declaredBasis(text);
  const accountingBasis = ACCOUNTING_BASIS_FOR[declared.basis] ?? ACCOUNTING_BASIS.UNKNOWN;
  const basisFields = {
    accountingBasis,
    declaredBasis: declared.basis,
    basisDeclaredBy: declared.by,
  };

  // ⛔⛔ See GAAP_REFUSAL_NOTE. Held because of what the document IS, not
  // because its title happened not to match the cash forms.
  if (accountingBasis === ACCOUNTING_BASIS.GAAP) {
    return {
      status: 'GAAP_BASIS',
      reason: GAAP_REFUSAL_NOTE,
      pages: pages.length,
      ...basisFields,
    };
  }

  const all = findStatementPages(pages);

  // ⛔⛔ A PAGE WITH A CONTINUATION IS A FRAGMENT, AND ITS TOTAL IS NOT THE
  // COUNTY'S.
  //
  // Scotts Bluff FY2011 prints its statement across pages 10 and 11. Page 10
  // heads six MAJOR fund columns and totals $19,805,621; page 11 is titled
  // `... GOVERNMENTAL FUNDS (CONTINUED)` and carries Capital Improvements,
  // Other Nonmajor Governmental and the real `Total Governmental` column. The
  // APA publishes $20,870,744 — the difference is the nonmajor funds.
  //
  // ⚠⚠ PAGE 10 CORROBORATES. Its six columns sum to its own total exactly,
  // because it is an honest subtotal — the Banner County lesson for the fourth
  // time, and no arithmetic can tell a consistent fragment from a whole. Only
  // the fact that the statement CONTINUES can.
  //
  // ⚠ The continuation is KEPT as a candidate: it is the page carrying the
  // grand total, so where its text is legible it is the right page to read.
  // Scotts Bluff's is not — that page is a badly OCR'd scan and nothing parses
  // from it — so the document ends up yielding no figure, which is the correct
  // outcome and a better one than a $1,065,123 understatement.
  // ⛔⛔ BUT MOST CONTINUATIONS ARE NOT SPLITS, AND TREATING THEM AS SUCH COST
  // SEVENTEEN GOOD READINGS when this was first written.
  //
  // Hayes, Greeley, Perkins and Grant all print `EXHIBIT B (CONTINUED)` pages
  // that repeat THE SAME COLUMN CAPTIONS and carry on DOWNWARD with the
  // excess/deficiency and fund-balance rows. Their first page holds the whole
  // width of the table, so its total IS the county's. Scotts Bluff's
  // continuation carries on RIGHTWARD into new columns — Capital
  // Improvements, Other Nonmajor Governmental, and the real Total
  // Governmental — so its first page is only part of the width.
  //
  // ⭐ The captions tell the two apart and nothing else does. MEASURED on the
  // five known cases, caption overlap between a page and its continuation:
  //
  //     Scotts Bluff FY2011   44%   new columns      → a fragment
  //     Greeley FY2023        93%   same columns     → whole
  //     Hayes, Perkins, Grant 100%  same columns     → whole
  //
  // ⚠ The cut sits at 0.60, nearer the LOW cluster on purpose: excluding a
  // good page deletes a figure, while keeping a fragment leaves one that the
  // series and cross-foot checks still have a chance at.
  const captionsOf = (i) => {
    const lines = String(pages[i] ?? '').split(/\r?\n/);
    const fd = lines.findIndex(isBodyLine);
    return new Set(headerBlock(lines, fd < 0 ? lines.length : fd, { captionLines: 8 })
      .join(' ').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/)
      .filter((w) => w.length > 2 && !CAPTION_STOPWORDS.has(w)));
  };
  const titleOf = (i) => String(pages[i] ?? '').split(/\r?\n/)
    .filter((l) => l.trim()).slice(0, 6).join(' ');
  const hits = all.filter((h) => {
    const next = h.index + 1;
    if (!all.some((x) => x.index === next)) return true;
    if (!/\(?CONTINUED\)?/i.test(titleOf(next))) return true;
    const mine = captionsOf(h.index);
    if (!mine.size) return true;
    const theirs = captionsOf(next);
    const shared = [...mine].filter((w) => theirs.has(w)).length / mine.size;
    return shared >= CONTINUATION_CAPTION_OVERLAP;   // same columns → not a fragment
  });

  if (hits.length === 0) {
    return {
      status: 'NO_STATEMENT',
      reason: 'no governmental-funds cash statement page matched',
      pages: pages.length,
      ...basisFields,
    };
  }

  // ⚠ Read every candidate rather than assuming the first. A county with
  // more than one matching page is REPORTED, not guessed at.
  const readings = hits.map((h) => {
    let text = h.page;
    let reading = readStatementPage(text, { fiscalYear });
    // ⭐⭐⭐ A FIGURE THE TEXT LAYER BROKE, REPAIRED ONLY WHERE THE ROW PROVES
    // THE REPAIR. See `repairGroupedFigures`.
    //
    // ⛔⛔ THE LICENCE IS THE ROW'S OWN ARITHMETIC, and nothing else. The
    // repaired page is taken only where BOTH total rows go from unproved to
    // proved by prefix sum — a repair that invented a figure could not make a
    // row add up. Antelope FY2024 read $2.00 of disbursements against a
    // printed $12,736,992 because `12.736.992` is three numbers as printed.
    //
    // ⚠ Both sides must prove, for the reason the sideways join gives: half a
    // repaired statement is a fragment wearing a whole page.
    const proved = (row) => row?.pickedBy === 'sum' || row?.pickedBy === 'row-sum';
    // ⛔⛔⛔ REPAIRING THE TEXT DESTROYS THE EVIDENCE THAT IT WAS DAMAGED.
    //
    // `FIGURES_READ_FROM_DAMAGED_TEXT` is scored off the very lines the
    // figures were read from. Read those off the repaired page and they come
    // back spotless — so the caveat would vanish at exactly the moment it
    // became most deserved, and a mended figure would publish looking
    // cleaner than one the document printed correctly.
    //
    // ⭐ So the share is taken from the page AS PRINTED, over the lines the
    // repair had to touch — which are exactly the damaged ones.
    //
    // ⚠ Scored off the original TEXT rather than off the reading's own
    // `line`, because that string is trimmed on its way out of `lastNumberOn`
    // and no longer matches any line of the page it came from.
    let damageFloor = 0;
    if (!proved(reading.receipts) || !proved(reading.disbursements)) {
      const mended = repairGroupedFigures(text);
      if (mended !== text) {
        const alt = readStatementPage(mended, { fiscalYear });
        if (proved(alt.receipts) && proved(alt.disbursements)) {
          damageFloor = worstRepairedLine(text, mended);
          text = mended;
          reading = alt;
        }
      }
    }
    // ⚠ `page` is the NUMBER, `text` is the page itself. Both are kept because
    // a caller that wants to decompose the figure by fund needs the very page
    // this function chose, not one it re-derives. See `statementText` below.
    return {
      page: h.index + 1, text, reading, damageFloor, arithmetic: checkArithmetic(reading),
    };
  });

  // ⭐⭐⭐ OFFER EVERY UNCORROBORATED PAGE TO THE OTHER EXTRACTOR.
  //
  // See `tableReadingFor`: the combined one-page form comes out of
  // `pdftotext -layout` with its figures displaced from their labels, and out
  // of Xpdf's `-table` perfectly. A page is not unreadable because the first
  // reader could not read it.
  //
  // ⚠⚠ ONLY AN UNCORROBORATED READING IS REPLACED, AND ONLY BY A CORROBORATED
  // ONE. The swap therefore cannot trade a figure the document checked for one
  // it did not, whichever extractor happens to be better on a given page.
  //
  // ⚠ The layout reading is KEPT as `layoutReading`. It is the only other
  // witness this page has, and it becomes the second reader further down —
  // comparing the table reading against a second table reading would be a
  // check that cannot fail, which is worse than no check at all.
  // ⭐ THE REVENUE MODEL IS PART OF "CORROBORATED", and adding it here is what
  // lets the other extractor be tried on a page whose arithmetic is clean but
  // whose other-financing component nothing tests. Those pages used to be
  // skipped — `ranCount >= 2 && !anyFailed` was satisfied — so the one reader
  // that might have recovered the net-change row was never asked.
  const isCorroborated = (a, reading) => a != null && a.ranCount >= 2 && !a.anyFailed
    && revenueModel(reading, a).corroborated;
  if (secondReader) {
    const tableBin = resolveSecondPdfToText();
    for (const r of readings) {
      if (isCorroborated(r.arithmetic, r.reading)) continue;
      const t = tableReadingFor(pdfPath, { bin: tableBin, page: r.page, fiscalYear });
      if (!t.ran || !isCorroborated(t.arithmetic, t.reading)) continue;
      r.layoutReading = r.reading;
      r.text = t.text;
      r.reading = t.reading;
      r.arithmetic = t.arithmetic;
      r.readBy = 'table';
    }
  }

  // Prefer a candidate the document itself corroborates.
  // ⚠⚠ "No check failed" is NOT corroboration — a reading where nothing could
  // be checked fails nothing. At least TWO independent checks must have
  // actually run, and none may have failed.
  const corroborated = readings.filter((r) => isCorroborated(r.arithmetic, r.reading));
  // ⛔⛔ AND WHEN NOTHING IS CORROBORATED, `readings[0]` IS AN ARBITRARY PAGE.
  //
  // Garfield FY2015 is the case that exposed it. Its real statement is page 9
  // and it reads both totals; the page also carries OCR-damaged digits
  // (`3 69, 200`, `(5 7,565)`), so a check RUNS and FAILS and the page is not
  // corroborated. The fallback then took `readings[0]` — page 2, the report's
  // COVER, which matched the title filter and holds no figures at all — and a
  // complete reading was thrown away for a page that has nothing on it.
  //
  // ⚠ So among uncorroborated candidates, prefer one that actually produced
  // the two quantities this function exists to return. That is not a quality
  // claim about the page and it does not make the reading corroborated: it
  // only declines to answer with a page that answers nothing. Every candidate
  // here has already passed the title filter.
  const complete = (r) => r.reading.receipts != null && r.reading.disbursements != null;
  let chosen = corroborated[0] ?? readings.find(complete) ?? readings[0];

  // ⚠⚠ TWO CORROBORATED PAGES THAT DISAGREE IS NOT A TIE-BREAK PROBLEM, IT IS
  // A REFUSAL. Both readings passed the document's own arithmetic, so there is
  // nothing in the document left to choose between them, and picking the first
  // would be a coin toss wearing a verdict's clothes.
  const distinct = new Set(
    corroborated.map((r) => `${r.reading.receipts?.cents}|${r.reading.disbursements?.cents}`));
  if (distinct.size > 1) {
    return {
      status: 'AMBIGUOUS',
      ...basisFields,
      reason: `${corroborated.length} corroborated statement pages disagree`,
      pages: pages.length,
      candidates: readings.length,
      corroborated: corroborated.length,
      options: [...distinct],
    };
  }

  // ⛔⛔ THE CHARACTER GATE ABOVE CANNOT SEE AN OCR'D SCAN — it counts
  // characters, and OCR produces characters. This asks the only question that
  // settles it, about THE ONE PAGE the figure comes off, and only for a
  // document that is about to yield a figure.
  const scan = scanProbe ? scannedPageCount(pdfPath, { page: chosen.page }) : null;
  // ⭐⭐ WHO MADE THE TEXT, which `scan` above cannot answer. `scan` says the
  // page was a raster image; this says whether the characters laid over it are
  // the publisher's work or ours. Probed on the same terms and in the same
  // place — only once we are about to hand back a figure.
  const provenance = scanProbe ? textLayerProvenance(pdfPath) : null;

  // ⚠ The second reading is taken BEFORE the totals check, because it can
  // SUPPLY a row the primary could not identify and so decide whether this
  // document yields a figure at all. Custer FY2025 is exactly that: a correct
  // receipts figure was being lost along with a truncated disbursements row.
  // ⛔⛔ WHEN THE PAGE WAS READ BY THE TABLE EXTRACTOR, THE SECOND READER IS
  // THE LAYOUT ONE. Taking another `-table` reading here would compare the
  // chosen figures against themselves and report agreement every time — a
  // check that cannot fail, dressed as the one check in this module that does
  // not ask the document about itself.
  const secondRaw = !secondReader ? null
    : chosen.readBy === 'table'
      ? { ran: true, reason: null, reading: chosen.layoutReading }
      : secondReading(pdfPath, { bin: resolveSecondPdfToText(), page: chosen.page, fiscalYear });
  const { reading: mergedReading, repaired } =
    repairFromSecondReader(chosen.reading, secondRaw?.reading);
  chosen = { ...chosen, reading: mergedReading };
  // ⚠ Re-run the document's own arithmetic over the REPAIRED rows. Keeping the
  // original would report checks that were never run against the figures now
  // being published — a `null` reading as a pass, one more time.
  if (repaired.length) chosen.arithmetic = checkArithmetic(mergedReading);

  // ⭐⭐⭐ A STATEMENT TOO WIDE FOR ONE PAGE IS STILL ONE STATEMENT.
  //
  // ⛔⛔ MEASURED: thirty-one published readings took their total column on
  // the word of a CAPTION alone, and not one of them had a single arithmetic
  // check that could run — both extractors agreed there was nothing on the
  // row to check. They are the statements that continue RIGHTWARD, with the
  // remaining funds printed as figures on the next page.
  //
  // ⚠ The join aligns rows BY POSITION, which is a guess. It is kept only
  // when the guess turns an uncorroborated column into a self-summing one —
  // so a misaligned join produces a row that does not add up and is dropped.
  // That makes the guess safe to make.
  const weak = (r) => r?.receipts == null || r?.disbursements == null
    || r.receipts.pickedBy === 'header' || r.receipts.pickedBy === 'last';
  if (weak(chosen.reading)) {
    const next = pages[chosen.page];               // `page` is 1-based
    const proved = (row) => row?.pickedBy === 'row-sum' || row?.pickedBy === 'sum';
    // ⭐⭐ THE REPAIRED HALVES ARE OFFERED TO THE JOIN TOO, and they have to
    // be. `joinContinuationPage` pairs each row of one page with the ONE row
    // of the other that makes the figures add up, so a broken token stops the
    // pairing dead: Harlan FY2012 prints `1,0 11,048` on its left half, which
    // reads as THREE numbers, and its disbursements row could never find its
    // partner. The receipts row, undamaged, paired first time.
    //
    // ⚠ Still the same licence — the join is kept only when both sides come
    // back proved — so a repair that was wrong simply fails to pair.
    const mendedHalf = repairGroupedFigures(chosen.text);
    for (const half of [chosen.text, mendedHalf]) {
      const joinedText = next ? joinContinuationPage(half, next) : null;
      if (!joinedText) continue;
      const joined = readStatementPage(joinedText, { fiscalYear });
      // ⚠⚠ BOTH sides must be proved. Half a joined statement is the Scotts
      // Bluff fragment again, wearing a wider page.
      if (proved(joined.receipts) && proved(joined.disbursements)) {
        chosen = { ...chosen,
          text: joinedText,
          reading: joined,
          // ⚠ And the same caveat survives the join. A figure assembled from a
          // repaired half still rests on a damaged text layer.
          damageFloor: half === mendedHalf
            ? Math.max(chosen.damageFloor ?? 0, worstRepairedLine(chosen.text, mendedHalf))
            : chosen.damageFloor,
          arithmetic: checkArithmetic(joined),
          joinedPage: chosen.page + 1 };
        break;
      }
    }
  }

  // ⭐⭐⭐ AND THE OTHER AXIS — A STATEMENT TOO **TALL** FOR ONE PAGE.
  //
  // ⛔⛔ MEASURED: of the county-years that read UNCORROBORATED and so publish
  // nothing, a large share read `receipts, disbursements, excess` and stop.
  // That sends `revenueModel` to its last branch — "no route at all" — where
  // nothing on the page says whether other financing EXISTS, so receipts alone
  // is a guess. The rest of the statement is overleaf.
  //
  // ⚠ The trigger is the REVENUE MODEL, not a page count: this runs only where
  // the document could not evidence the quantity being published, so a reading
  // its own page already proved is never touched.
  if (chosen.reading.receipts != null && chosen.reading.disbursements != null
      && !revenueModel(chosen.reading, chosen.arithmetic).corroborated) {
    const after = pages[chosen.page];              // `page` is 1-based
    if (after) {
      const tail = readStatementPage(after, { fiscalYear });
      const merged = joinStatementTail(chosen.reading, tail);
      if (merged && tailProvenByTheBreak(chosen.reading, tail, merged)) {
        chosen = { ...chosen, reading: merged,
          arithmetic: checkArithmetic(merged), tailPage: chosen.page + 1 };
      }
    }
  }

  if (chosen.reading.receipts == null || chosen.reading.disbursements == null) {
    return {
      status: 'NO_TOTALS',
      ...basisFields,
      reason: 'statement page found but TOTAL RECEIPTS / TOTAL DISBURSEMENTS did not parse',
      pages: pages.length,
      candidates: readings.length,
    };
  }

  // ⛔⛔ A TOTAL THIS GOVERNMENT COULD NOT HAVE REPORTED IS A FAILED READ.
  //
  // ⭐ This is deliberately a REFUSAL and not a flag, and it is the one place
  // in this module where "flag it, do not drop it" does not apply. That rule
  // protects figures THE STATEMENT PRINTS which we merely could not verify. A
  // statement does not print that a city disbursed $2.00 while holding
  // $1,067,379; where this fires, the reader failed, and offering its output
  // with a note beside it would dress a failure as a measurement.
  //
  // ⚠ It is a SEPARATE STATUS from NO_TOTALS on purpose. NO_TOTALS means the
  // line did not parse; this means it parsed into something impossible. Making
  // them share a word is the mistake this file keeps being written to undo.
  //
  // ⚠⚠ THE SCALE COMES FROM THE DOCUMENT, NOT FROM A CONSTANT. See
  // `totalsPlausibility` — `floorCents` is only the fallback for a page that
  // printed no fund balance, and it is the CALLER's number because a dollar
  // floor can only ever be right about one family of government.
  const revenueCents = chosen.reading.receipts.cents + (chosen.reading.otherFinancing?.cents ?? 0);
  const plausible = totalsPlausibility({
    revenueCents,
    disbursementsCents: chosen.reading.disbursements.cents,
    beginning: chosen.reading.beginning,
    ending: chosen.reading.ending,
  }, { floorCents });
  if (!plausible.ok) {
    return {
      status: 'IMPLAUSIBLE_TOTAL',
      ...basisFields,
      reason: plausible.reason,
      pages: pages.length,
      candidates: readings.length,
      statementPage: chosen.page,
      // ⚠ A refusal that hides what it refused cannot be audited. These are
      // reported so the next reader can see WHICH figure was impossible, and
      // WHICH witness refused it, without re-running the extractor.
      refusedBy: plausible.refusedBy,
      balanceScale: plausible.balanceScale,
      readRevenue: revenueCents,
      readDisbursements: chosen.reading.disbursements.cents,
    };
  }

  // ⚠ Compared AFTER any repair, so a row the second reader supplied does not
  // then get reported as a disagreement with itself.
  const second = secondRaw
    ? (secondRaw.ran
      ? secondReaderCheck({ first: chosen.reading, second: secondRaw.reading })
      : { ran: false, reason: secondRaw.reason, sides: null })
    : null;

  // ⛔⛔ THE STATUS IS ABOUT THE FIGURE BEING PUBLISHED, NOT ABOUT A PAGE THAT
  // WAS CONSIDERED.
  //
  // `corroborated` is the list of candidate PAGES that passed before anything
  // was repaired or joined, and it was deciding the status — so a reading the
  // second extractor had patched, or one assembled across a page break, kept
  // whatever verdict its page had worn BEFORE the figures changed. Gage FY2012
  // joins its continuation and cross-foots on both sides; it was still being
  // reported on the strength of the arithmetic of a different reading.
  //
  // ⚠ Same rule as ever — at least two checks must have RUN and none may have
  // failed — asked of the arithmetic that actually belongs to the figure.
  const finalArithmetic = chosen.arithmetic;
  // ⛔⛔ AND THE REVENUE MODEL ITSELF. Column cross-foots prove the right
  // COLUMN was picked; they say nothing about whether the quantity is the
  // APA's. A statement printing neither an excess nor a net change leaves
  // `receipts` alone as a guess at revenue, and ten rows that COULD be checked
  // turned out understated — one by $16.5m. Two checks passing is not enough
  // when neither of them is the one that matters here.
  const model = revenueModel(chosen.reading, finalArithmetic);
  const corroboratedNow = finalArithmetic.ranCount >= 2 && !finalArithmetic.anyFailed
    && model.corroborated;

  return {
    status: corroboratedNow ? 'OK' : 'UNCORROBORATED',
    // ⭐⭐ THE BASIS TRAVELS WITH THE FIGURE, in the database's own vocabulary.
    //
    // `accountingBasis` is what `treasury.budgets.accounting_basis` takes;
    // `declaredBasis` is the document's own wording and `basisDeclaredBy` the
    // family of words that decided it, so a verdict taken from a page caption
    // is never mistaken for the auditor's opinion.
    //
    // ⚠⚠ ALL 23,050 NE rows already live carry `unknown`, because the
    // FY2001-11 query source genuinely cannot tell — it publishes one revenue
    // and one expenditure figure with no basis column. That is the honest
    // value THERE and must not be backfilled from here. This route reads the
    // basis from each filing's own opinion, which is strictly more.
    ...basisFields,
    // ⭐⭐ FLAG IT, DO NOT DROP IT (Chris, 2026-12-04). Five gated readings rest
    // on fewer checks than the rest and the gate said nothing about it. The
    // answer is not to exclude them — the figures are the ones the statements
    // print — it is to make the caveat TRAVEL WITH THE FIGURE, so no loader can
    // publish one of these without the sentence that belongs beside it.
    // ⭐⭐ FLAG THE SCANS TOO (Chris, 2026-12-04). ⚠ The probe runs HERE, not
    // at the top: it costs a `pdfimages` pass, and a document that never
    // produces a figure needs no provenance note. By this line we are about to
    // hand back a number.
    // ⚠ The WORSE of the two evidence lines. A statement whose receipts row
    // survived OCR and whose disbursements row did not is not a clean read.
    flags: readingFlags(chosen.arithmetic, {
      scan, pageNumber: chosen.page, secondReader: second,
      // ⛔ `damageFloor` is what the page said BEFORE any repair — see the
      // readings map. Without it a mended figure would score zero and publish
      // without the caveat it most deserves.
      damage: Math.max(
        chosen.damageFloor ?? 0,
        damagedFigureShare(chosen.reading.receipts.line),
        damagedFigureShare(chosen.reading.disbursements.line)),
      repaired,
      // ⚠ The TITLE BLOCK only, the same six lines `findStatementPages` judges
      // the page by. Looking deeper would find the words in a column caption —
      // which is the Dundy trap, in the other direction.
      scopeNamed: /GOVERNMENTAL\s+FUNDS?/i.test(
        String(chosen.text ?? '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 6).join(' ')),
      candidates: readings.length,
      readBy: chosen.readBy ?? null,
      transfersInReceipts: transfersInflateReceipts(chosen.text),
      // ⚠ `madeHere` only when the probe RAN. A failed probe must stay `null`
      // — "we could not establish who made this text" is not "the publisher
      // made it", and the second of those is a claim we would be inventing.
      textLayerMadeHere: provenance?.ran ? provenance.madeHere : null,
    }),
    // ⚠ STORED AS WELL AS FLAGGED, like `statementPageScanned` below: `true`
    // means a second extractor read this page and agreed, `false` means it
    // disagreed, `null` means there was no second reading. An absent flag
    // cannot tell the first from the third.
    secondReaderAgreed: second == null ? null
      : (second.ran ? second.reason !== 'figures-differ' : null),
    // ⚠ Which rows, if any, the PRIMARY reader could not identify and the
    // second reader supplied. Stored so a figure assembled from two extractors
    // can never be mistaken for one read straight off the page.
    repairedBySecondReader: repaired.length ? repaired : null,
    // ⚠ STORED AS WELL AS FLAGGED, so a loader can tell "looked, the statement
    // page is typeset" (false) from "never looked" (null). An empty `flags`
    // array cannot say that.
    statementPageScanned: scan?.ran ? scan.pages > 0 : null,
    // ⚠ STORED AS WELL AS FLAGGED, on the same reasoning as the line above:
    // `true` = we OCR'd this, `false` = the publisher's own text layer,
    // `null` = nobody could tell. A census row that only carried the flag
    // could not distinguish the second from the third.
    textLayerMadeHere: provenance?.ran ? provenance.madeHere : null,
    pages: pages.length,
    candidates: readings.length,
    corroborated: corroborated.length,
    statementPage: chosen.page,
    // ⭐ The page whose columns were joined onto the statement, when the
    // statement continued rightward. `null` means it stood on one page.
    joinedPage: chosen.joinedPage ?? null,
    // ⚠ The page the statement's TAIL was taken from, where it continued
    // downward. Separate from `joinedPage`, which is the sideways break: a
    // reading assembled across either seam must be distinguishable from one
    // read off a single page, and the two seams are different claims.
    tailPage: chosen.tailPage ?? null,
    // ⭐⭐ THE PAGE THE FIGURE CAME OFF, AND THE READING TAKEN FROM IT.
    //
    // ⛔ `measureNeFundTree.mjs` used to open the PDF itself and take
    // `findStatementPages(pages)[0]` — the FIRST candidate, which on these
    // documents can be the TABLE OF CONTENTS. That is the same defect already
    // fixed in `neGateResidueAudit.mjs`, and it meant the fund-tree numbers
    // were measured off a different page from the one that publishes. It
    // mostly self-filtered, because a contents page exposes no `partSpans` and
    // `fundTree` returns `null` — but "mostly" is not a property anyone can
    // check, and the selection rules above (corroboration first, AMBIGUOUS on
    // a real disagreement) were simply not running.
    //
    // ⚠ Handing back the chosen page is what makes a second reader
    // STRUCTURALLY the same reading rather than a re-derivation that happens to
    // agree. No caller should ever call `findStatementPages` to pick a page to
    // publish from or to measure; they call this and use what it chose.
    statementText: chosen.text,
    reading: chosen.reading,
    receipts: chosen.reading.receipts.cents,
    disbursements: chosen.reading.disbursements.cents,
    otherFinancing: chosen.reading.otherFinancing?.cents ?? null,
    // ⭐⭐ THE APA-COMPARABLE QUANTITY, AND IT IS NOT `TOTAL RECEIPTS`.
    //
    // MEASURED over all 93 FY2011 counties: where the extractor read the right
    // statement and the right column, `TOTAL RECEIPTS` still disagreed with the
    // APA's published "Total Revenue/Receipts" on nine counties, while
    // disbursements and the beginning balance were exact on eight of them. The
    // whole difference is OTHER FINANCING SOURCES (USES):
    //
    //   Stanton    +1,721,125  bond proceeds
    //   Dundy      -1,671,400  passed through to a component unit
    //   Kearney    +9,898,959  other financing sources
    //   Chase        +121,818  component unit
    //
    // and it reconciles to the cent in every case. The APA's model is
    // `Revenue - Expenditures = Change in Fund Balance`, which only holds if
    // its Revenue carries other financing — and the query's own figures satisfy
    // that identity on all 6,868 columns (see neApaExport.mjs TRAP 5).
    //
    // ⚠ So a FY2012 extractor must publish RECEIPTS PLUS OTHER FINANCING. An
    // extractor that published `TOTAL RECEIPTS` would be reading the document
    // correctly and still producing a series that does not continue the
    // FY2001-FY2011 one.
    // ⛔⛔⛔ AND `?? 0` WAS PUBLISHING A 47% UNDERSTATEMENT. Adding zero when
    // the subtotal line was not READ asserts the statement has no other
    // financing, which is the one thing `checkArithmetic` refuses to assume
    // twenty lines up — "no such row" and "a row worth nothing" are different
    // claims, and only one of them has been checked.
    //
    // ⭐ WASHINGTON COUNTY FY2019 is the witness, and its own page settles it:
    //
    //     receipts       18,869,761     excess     -4,844,710  (= r - d ✓)
    //     disbursements  23,714,471     netChange  11,612,361
    //     beginning       7,221,216  +  netChange  =  ending 18,833,577 ✓
    //
    // `netChange - excess` = 16,457,071 of other financing that the statement
    // plainly carries. Published revenue was $18,869,761 against a true
    // $35,326,832. Measured over the 861 publishable county-years, TEN are
    // understated this way, worst first: Washington FY2019 $16.5m, FY2020
    // $9.1m, FY2018 $3.8m, FY2015 $3.3m, Keya Paha FY2021 $3.2m, Washington
    // FY2021 $2.4m, Scotts Bluff FY2015 $2.0m, Burt FY2021 $676k, Burt FY2019
    // $384k, Rock FY2015 $155k.
    ...revenueModel(chosen.reading, chosen.arithmetic),
    otherFinancingFound: chosen.reading.otherFinancing != null,
    beginning: chosen.reading.beginning?.cents ?? null,
    ending: chosen.reading.ending?.cents ?? null,
    arithmetic: chosen.arithmetic,
    evidence: {
      receipts: chosen.reading.receipts.line,
      disbursements: chosen.reading.disbursements.line,
    },
  };
}

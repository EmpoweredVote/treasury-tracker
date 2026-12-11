/**
 * Nebraska APA municipal WAIVER filing — "Exhibit A" form reader.
 *
 * NO SHEBANG — tests import from here.
 *
 * PURE apart from `pdfToLayoutText`: every rule takes text and returns a
 * reading, so all of it is testable from a committed fixture.
 *
 * ── ⭐⭐⭐ THIS IS A FORM, NOT A STATEMENT, AND THAT IS WHY IT NEEDS ITS OWN
 *       READER ────────────────────────────────────────────────────────────
 *
 * A Nebraska village too small to be audited files an audit WAIVER under Neb.
 * Rev. Stat. § 84-304(4). What it files is not an auditor's statement in a
 * firm's house style — it is the APA's own pre-printed form, the same layout
 * for every village in every year, with NUMBERED LINES:
 *
 *      1 Net Cash Balance                                      …  21,935.50
 *      2 Investments                                           …  66,814.62
 *      3 Subtotal of Beginning Balance (Line 1 + 2)            … 106,752.18
 *     21 Total Receipts (Lines 4 through 20)                   … 250,507.93
 *     22 Total Resources Available (Lines 3 + 21)              … 357,260.11
 *     23 Total Disbursements & Transfers (Page 2, Line 52)     … 245,389.31
 *     24 Ending Balance (Line 22 MINUS Line 23)                … 111,870.80
 *
 * ⚠⚠ MEASURED 2026-12-07: waivers are 3,374 of the 7,393 municipal
 * entity-years (45.6%), and the county reader produced a figure for ZERO of
 * the 22 born-digital ones in the sample. Every one read NO_TOTALS, for a
 * single reason: `RECEIPTS_RE` in neAuditStatement.mjs anchors on `^\s*TOTAL`
 * and THE LINE NUMBER COMES FIRST. The figures were in plain text the whole
 * time.
 *
 * ── ⛔⛔⛔ THE FUND SCOPE IS *ALL FUNDS*, AND IT IS NOT THE COUNTIES' ──────
 *
 * The form's columns are the village's own funds INCLUDING ENTERPRISE (water,
 * sewer, electric). The county statements this project already reads are
 * GOVERNMENTAL FUNDS. These two quantities are not comparable and must never
 * be summed, averaged or charted as one series. `WAIVER_FORM_SCOPE` says so in
 * the one place a loader will look.
 *
 * ── ⚠⚠ TRANSFERS ARE INSIDE `Total Receipts`, AND THEY ARE NOT SMALL ──────
 *
 * Lines 19 and 20 are `Transfers In`, and line 21 sums lines 4 THROUGH 20 — so
 * internal transfers between a village's own funds are counted as receipts.
 * Maskell FY2025: 21,128.72 of 51,914.28, which is 41% of the headline. Line
 * 23 is `Total Disbursements & Transfers`, so the two sides stay consistent
 * with each other and with the roll-forward — which is exactly how the APA's
 * own FY2001-11 query behaves (`Revenue - Expenditures = Change in Fund
 * Balance` holds on all 6,868 columns there). The reading therefore REPORTS
 * `transfersIn` rather than removing it: netting it out would break the
 * identity that corroborates the page, and would silently publish a different
 * quantity from the eleven years already live.
 *
 * ── ⭐⭐ WHY THE LINE NUMBER IS THE ANCHOR AND THE LABEL IS NOT ───────────
 *
 * These documents are scans carrying an OCR text layer — they clear the 400
 * chars/page gate because OCR makes characters. The LABELS are damaged:
 *
 *     Naponee FY2013    `21 Total Recelpts(Lines 4 through 20)`   i -> l
 *                       `22 Total Resources AvallabiE(Lines 3 + 21)`
 *     Obert FY2013      `3 Subtotal of Beginning Balance (Une 1 + 2)`  Li -> U
 *
 * The line NUMBER is one or two glyphs and survives where a twenty-character
 * label does not. So each row is anchored on its number plus a SHORT, damage
 * tolerant prefix of its label — `TOTAL\s*RECE` matches both `Receipts` and
 * `Recelpts`. Anchoring on the number ALONE would be reckless: a figure row
 * further down the form can begin with the same digits.
 *
 * ── ⛔⛔ A SINGLE SPACE IS A DAMAGED COMMA; TWO IS A COLUMN BOUNDARY ──────
 *
 * The same OCR drops thousands separators:
 *
 *     Obert FY2013     line 3  prints `28 730.17`  for  28,730.17
 *     Naponee FY2013   line 24 prints `55 715.30`  for  55,715.30
 *
 * Read naively that is the number 730.17, and Obert's `3 + 21 = 22` check then
 * fails by exactly 28,000 on a page that is perfectly sound. But a space
 * cannot simply be treated as a comma, because this is a COLUMN LAYOUT and the
 * gaps between columns are also spaces. The discriminator is measured, not
 * guessed: every column gap in these forms is several spaces wide, and every
 * damaged separator is exactly ONE space followed by exactly THREE digits.
 * `formNumber` therefore joins on one space and never on two.
 */
import path from 'node:path';
import {
  pdfToLayoutText, splitPages, parseStatementNumber, scannedPageCount,
  statementPageIsScan, damagedFigureShare, SCAN_NOTES, DAMAGED_TEXT_NOTE,
  declaredBasis, despace, ACCOUNTING_BASIS_FOR,
} from './neAuditStatement.mjs';
import { ACCOUNTING_BASIS } from './budgetAxes.mjs';

/**
 * The fund scope of every figure this module returns.
 *
 * ⛔ NOT `total_governmental`. The form totals the village's own funds
 * including enterprise.
 *
 * ⚠⚠ `unknown` IS A HOLD, NOT A FINDING, AND THE REASON FIRST WRITTEN HERE WAS
 * WRONG. It said `fundScope.mjs` has no member meaning "all of this
 * government's funds". It has one — `all_funds` — and the APA prints that very
 * phrase in the form's own title:
 *
 *     STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS - ALL FUNDS - FOR THE
 *     PERIOD 10/1/24 THROUGH 9/30/25
 *
 * Measured over the 42 sampled waivers: of the 16 whose title line is legible,
 * **16 say ALL FUNDS**, FY2012 through FY2025, and the form instructs that
 * "the activity for each Village fund should be listed separately". That is
 * the publisher declaring the scope on its own prescribed form, which is
 * stronger than the `data_source` label this registry refuses to classify from.
 *
 * ⭐ WHAT ACTUALLY STANDS IN THE WAY IS EXHAUSTIVENESS, and it is ONE
 * MEASUREMENT. `all_funds` elsewhere in TT is tied to the dollar against an
 * ACFR (CA SCO → Modesto FY2024); a waiver village has no second witness by
 * construction, since the waiver is filed INSTEAD OF an audit. And the FY2001-11
 * route already found the one way the title could lie: where a utility files
 * its own return, the municipal filing EXCLUDES it (Hastings $30.2m against
 * Hastings Utilities $77.6m — see NE_APA_MUNICIPAL_FUND_SCOPE). Only six governments file
 * that separate return and all are cities, which file audits rather than
 * waivers — so the confound probably does not touch this population. PROBABLY
 * is not a measurement. Intersect the waiver filers with the APA's "Cities and
 * Villages - Utilities" subtype; if that intersection is empty, `all_funds` is
 * evidenced and this constant should change.
 *
 * ⚠ `unknown` is not free. It is in NON_COMPARABLE_SCOPES, so it stops villages
 * being compared WITH EACH OTHER — ~2,000 of them, one publisher, one form, one
 * set of line definitions. fundScope.mjs's own Virginia note names that cost:
 * "declaring two figures incomparable without evidence is the same error as
 * declaring them comparable without evidence." Held here because the question
 * is unmeasured, not because the answer is known to be no.
 *
 * ── ✅✅ THE HOLD IS LIFTED — MEASURED 2026-12-09 ──────────────────────────
 *
 * The test this comment set for itself was run, over FY2012-FY2025:
 *
 *   waiver filers                       271 villages / 3,375 entity-years
 *   'Cities and Villages - Utilities'    11 distinct filers
 *   INTERSECTION                          0
 *
 * ⭐ And the completeness check that makes the zero mean something: ALL ELEVEN
 * utility filers match an AUDIT filer — Auburn Board of Public Works, Cozad
 * Utility Departments, Crawford Golf Club, Grand Island Electric Department,
 * Grand Island Water Department, Hastings Utilities, Lincoln Electric System,
 * Nebraska City Electric Gas Water and Sanitation Ut, Schuyler Utilities, Wahoo
 * Public Building and Grounds Association, Wahoo Utilities. None is left
 * unaccounted for, so the empty intersection is a measurement rather than a
 * village whose utility was simply named in a way the match missed.
 *
 * ⚠ IT IS STILL A NAME MATCH, and that is stated rather than hidden. The APA
 * publishes no key between a utility return and its parent government. The
 * match was deliberately made LOOSE — a false positive would merely have been
 * inspected, while a false negative is the one that would matter — and every
 * hit was printed and read.
 *
 * ⚠⚠ `all_funds` DOES NOT MAKE A VILLAGE COMPARABLE WITH A COUNTY. Counties are
 * `total_governmental`, and `areComparable` requires the scopes to be EQUAL. It
 * makes villages comparable WITH EACH OTHER, which is what the hold was costing.
 */
export const WAIVER_FORM_SCOPE = 'all_funds';

/** Reader-facing sentence for the scope, so a loader cannot publish it bare. */
export const ALL_FUNDS_NOTE =
  'This village filed an audit waiver rather than an audit. The figures come '
  + 'from the Auditor of Public Accounts’ cash receipts and disbursements '
  + 'form, which totals all of the village’s funds — including water, '
  + 'sewer and other enterprise funds — and includes transfers between '
  + 'those funds.';

/** The form's title line. Present on both page 1 and page 2. */
export const EXHIBIT_A_TITLE_RE = /STATEMENT\s+OF\s+CASH\s+RECEIPTS\s+AND\s+DISBURSEMENTS/i;

/**
 * Page 1 is the page carrying row 1. Page 2 repeats the title, so the title
 * alone cannot tell them apart — and page 2's text layer is often the more
 * damaged of the two (Lewellen FY2012 page 2 is 1,400 characters with every
 * row label missing).
 */
export const FORM_ROW_ONE_RE = /^[ \t]*1[ \t]+Net\s*Cash\s*Balance/im;

/**
 * ⚠ An overflow page. A village with more funds than the form has columns
 * continues onto "page 1a", and the TOTAL column on page 1 then says so.
 * Measured: 8 of the 16 sampled forms carry one.
 *
 * ⭐ This does NOT make the total a fragment — the printed TOTAL already
 * includes page 1a, which is why `3 + 21 = 22` and `22 - 23 = 24` still hold
 * on all eight. What it does break is any check that sums the VISIBLE columns
 * across, so `columnsTie` stands down rather than reporting a false failure.
 */
export const PAGE_1A_RE = /Includes\s+Total\s+From\s+page\s*1a|\bPage\s*1a\b/i;

/**
 * The rows worth reading, each anchored on ITS LINE NUMBER plus a short
 * damage-tolerant prefix of its label. See the header for why the label alone
 * is not usable and the number alone is not safe.
 */
export const FORM_ROWS = Object.freeze({
  beginning: /^[ \t]*3[ \t]+Subtotal/i,
  receipts: /^[ \t]*21[ \t]+Total\s*Rece/i,
  available: /^[ \t]*22[ \t]+Total\s*Res/i,
  disbursements: /^[ \t]*23[ \t]+Total\s*Disb/i,
  ending: /^[ \t]*24[ \t]+Ending/i,
  transfersSurplus: /^[ \t]*19[ \t]+Transfers\s*In\s*of\s*Surplus/i,
  transfersOther: /^[ \t]*20[ \t]+Transfers\s*In\s*Other/i,
});

/**
 * One figure as the form prints it, with the damaged-comma rule.
 *
 * ⚠ Requires TWO DECIMAL PLACES. That is what keeps `(Line 1 + 2)` and
 * `(Lines 4 through 20)` out of the figures: the form prints money with cents
 * and prints its own cross-references bare.
 */
export function formNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // join a single-space thousands break, never a two-space column gap
  const healed = s.replace(/(\d) (\d{3}\b)/g, '$1,$2');
  return parseStatementNumber(healed);
}

/**
 * Every figure on a form row, left to right, with the leading LINE NUMBER
 * removed first so it can never be mistaken for a column.
 */
export function figuresOn(line) {
  const body = String(line ?? '').replace(/^[ \t]*\d{1,2}[ \t]+/, '');
  const out = [];
  // `\d(?: \d{3})*` lets one healed space through; two spaces end the token.
  const re = /\(?\$?\s?\d{1,3}(?:[, ]\d{3})*\.\d{2}\s?\)?/g;
  let m;
  while ((m = re.exec(body))) {
    const v = formNumber(m[0]);
    if (v != null) out.push(v);
  }
  return out;
}

/**
 * The TOTAL column: the LAST figure on the row.
 *
 * ⭐ Safe even where a page 1a exists, because the printed TOTAL already
 * carries the overflow. See PAGE_1A_RE.
 */
export function totalFigureOn(line) {
  const f = figuresOn(line);
  return f.length ? f[f.length - 1] : null;
}

/** A money cell as this form prints it: thousands-grouped, two decimals. */
const MONEY_CELL_RE = /^\(?\$?\s?\d{1,3}(?:[, ]\d{3})*\.\d{2}\s?\)?$/;

/**
 * ⛔⛔ THE COUNTY `damagedFigureShare` CANNOT BE POINTED AT A FORM ROW.
 *
 * It splits on runs of whitespace and calls any digit-bearing cell containing
 * a letter damaged — which on this form is THE LABEL. `21 Total Receipts
 * (Lines 4 through 20)` is one such cell, so every clean form row scored
 * exactly 1/5 = 0.200, and 16 of 16 village figures would have carried a
 * damage caveat that is purely an artefact of the row having a name.
 *
 * ⭐ So drop the cells before the first MONEY-SHAPED one and score what is
 * left — with the county's own predicate, not a copy of it. That predicate is
 * measured (it is what caught Madison FY2015's `§,302,162`) and duplicating it
 * here would let the two drift.
 */
export function formDamagedFigureShare(line) {
  const cells = String(line ?? '').trim().split(/\s{2,}/).filter((t) => /\d/.test(t));
  const first = cells.findIndex((c) => MONEY_CELL_RE.test(c));
  if (first < 0) return 0;
  return damagedFigureShare(cells.slice(first).join('   '));
}

/** Did this row need a single space read as a damaged thousands comma? */
export function neededSeparatorRepair(line) {
  return /\d \d{3}\b/.test(String(line ?? ''));
}

/** Find Exhibit A page 1 among a document's pages. */
export function findExhibitAPage(pages) {
  const list = Array.isArray(pages) ? pages : [];
  for (let i = 0; i < list.length; i += 1) {
    const p = String(list[i] ?? '');
    if (EXHIBIT_A_TITLE_RE.test(p) && FORM_ROW_ONE_RE.test(p)) return { index: i, page: p };
  }
  return null;
}

/** Read the figures off one Exhibit A page 1. */
export function readFormPage(page) {
  const lines = String(page ?? '').split(/\r?\n/);
  const at = (re) => {
    const hit = lines.find((l) => re.test(l));
    return hit == null ? null : { cents: totalFigureOn(hit), line: hit };
  };
  const row = {};
  for (const [k, re] of Object.entries(FORM_ROWS)) row[k] = at(re);
  const t1 = row.transfersSurplus?.cents ?? null;
  const t2 = row.transfersOther?.cents ?? null;
  return {
    beginning: row.beginning,
    receipts: row.receipts,
    available: row.available,
    disbursements: row.disbursements,
    ending: row.ending,
    // ⚠ Reported, never removed. See the header.
    transfersIn: t1 == null && t2 == null ? null : (t1 ?? 0) + (t2 ?? 0),
    hasPage1a: PAGE_1A_RE.test(String(page ?? '')),
  };
}

/**
 * The form's own two identities, which it prints the recipe for on every row:
 *
 *     line 3 + line 21 = line 22       (Total Resources Available)
 *     line 22 - line 23 = line 24      (Ending Balance)
 *
 * ⚠⚠ A check that could not RUN is not a check that PASSED. Each returns
 * `null` when a row it needs is missing, exactly as `checkArithmetic` does for
 * the county statements, and `ranCount` counts only the ones that really ran.
 */
export function checkFormArithmetic(reading) {
  const c = (k) => reading?.[k]?.cents ?? null;
  const beginning = c('beginning');
  const receipts = c('receipts');
  const available = c('available');
  const disbursements = c('disbursements');
  const ending = c('ending');

  const resourcesTie = beginning != null && receipts != null && available != null
    ? beginning + receipts === available : null;
  const endingTie = available != null && disbursements != null && ending != null
    ? available - disbursements === ending : null;

  const ran = [resourcesTie, endingTie].filter((x) => x !== null);
  return {
    resourcesTie,
    endingTie,
    ranCount: ran.length,
    anyFailed: ran.some((x) => x === false),
    allRan: ran.length === 2,
  };
}

/* ───────────────────────── the basis of accounting ─────────────────────────
 *
 * ⭐⭐⭐ VILLAGES PUBLISH ALONGSIDE COUNTIES, SO THEY MUST ANSWER THE SAME
 * QUESTION. The county route carries `accountingBasis` (commit 42c2c0be); this
 * route carried none at all, and `isComparablePair` lets ABSENCE through —
 * "absence never blocks" — so an unstamped village figure would have been
 * declared comparable with anything sharing its scope.
 *
 * ⛔⛔ THE COUNTY `declaredBasis` CANNOT SEE A VILLAGE'S DECLARATION, AND THAT
 * IS BLINDNESS, NOT SILENCE. Measured: it returns NOT STATED on all 16
 * readable sampled waivers — including the three that say outright that the
 * statements are prepared on the cash basis. Its phrases were measured against
 * audit OPINIONS; a waiver carries an SSARS compilation letter, whose wording
 * ("have been prepared on", "are prepared in accordance with") its patterns do
 * not admit. ⚠ The county patterns are NOT widened here: they are measured
 * against 905 cash and 38 GAAP filings, and loosening them to admit a village
 * letter would put that measurement at risk for a different document family.
 *
 * ⚠⚠ THE SAME DOCUMENT SAYS BOTH THINGS, AND ONLY ONE OF THEM IS THE BASIS.
 * Danbury FY2013 and Merriman FY2015 each contain:
 *
 *   "The financial statements have been prepared on the cash basis of
 *    accounting, which is a comprehensive basis of accounting other than
 *    generally accepted accounting principles."          ← PREPARATION
 *   "...are presented in accordance with the requirements of the Nebraska
 *    Auditor of Public Accounts, WHICH DIFFER FROM the cash basis of
 *    accounting."                                        ← PRESENTATION
 *
 * A keyword search for `cash basis` finds both and cannot choose. The axis
 * asks how a figure was MEASURED, which is the first sentence; the second is
 * about the prescribed form's layout. So the patterns below require the
 * subject `financial statements` to be followed immediately by `prepared`,
 * which neither negated sentence satisfies — the same subject-of-the-sentence
 * discipline `BASIS_CASH_DECLARATIONS` already uses one family over.
 */

/**
 * The declaration, in a waiver filing's own words. Tried only AFTER the
 * county reader, so a filing carrying real opinion language is still read by
 * the measured patterns rather than by these.
 *
 * ⚠ Each requires `financialstatements` IMMEDIATELY before the auxiliary and
 * `prepared`. Danbury's negated sentence reads
 * `financialstatements(includingrelateddisclosures)arepresented...` and
 * Merriman's reads `financialstatementsincludedintheaccompanying...`, so both
 * are excluded by construction rather than by a stop-word list.
 */
export const WAIVER_BASIS_DECLARATIONS = Object.freeze([
  ['compilation letter: statements prepared on the cash basis',
    /financialstatements(havebeen|are|were|was)?prepared(on|inaccordancewith)(the|a)?(modified)?(cashbasis|basisofcashreceiptsanddisbursements)/],
]);

/**
 * Nebraska's own line between cash and modified cash, quoted from the filings
 * that declare it (Box Butte County FY2017, and every modified-cash county
 * filing repeats it):
 *
 *   "...cash equivalents (terms to maturity of 90 days (three months) or less
 *    at the date of acquisition). ... The acceptable modification to the cash
 *    basis of accounting implemented by the County ... is: RECORDING LONG-TERM
 *    INVESTMENTS IN CERTIFICATES OF DEPOSIT (those with maturities more than
 *    90-days (three months) from the date of acquisition) ... AT COST."
 *
 * ⚠⚠ SO "THE FORM CARRIES INVESTMENTS IN THE BALANCE" IS NOT THE TEST, AND
 * BELIEVING IT WAS COST ME AN ANSWER. The waiver form puts Investments inside
 * the fund balance (lines 2 and 27), so buying a CD produces no disbursement —
 * which looks exactly like a modification until it is measured against the
 * OTHER population: of 220 county filings scanned, 202 declare a plain CASH
 * basis and they carry investments in the balance too (Adams FY2023,
 * `Investments 3,406,892`, under a `Cash and Investments` caption). The
 * structure does not discriminate. ⭐ THE TERM TO MATURITY DOES.
 */
export const CASH_EQUIVALENT_MAX_DAYS = 90;

/** The schedule that itemises what line 27 totals. */
export const INVESTMENT_SCHEDULE_RE = /SCHEDULE\s+OF\s+INVESTMENTS/i;

/** `6 Month CD 3979 - General`, `12 Month CD 0423 - Road`, `18 Month CD 4428`. */
export const INVESTMENT_TERM_RE = /\b(\d{1,2})\s*[- ]?\s*(month|mo|year|yr)s?\b/ig;

/** The two rows that put investments inside the balance. */
export const FORM_INVESTMENT_ROWS = Object.freeze({
  beginning: /^[ \t]*2[ \t]+Investments/im,
  ending: /^[ \t]*27[ \t]+Investments/im,
});

/**
 * The village's BORROWING, printed on the SAME PAGE as its investments.
 *
 * ⛔⛔ THE FORM PUTS `SCHEDULE OF OUTSTANDING DEBT` DIRECTLY BELOW `SCHEDULE OF
 * INVESTMENTS`, on one sheet, in 15 of the 15 sampled filings that have a
 * schedule page at all. That table's columns are
 *
 *     Type of Debt | Date of Issuance | Interest Rate | Final Maturity Date
 *
 * and those maturities belong to BONDS AND LOANS THE VILLAGE OWES — Ulysses
 * FY2024's `12/12/2054` is a water/sewer loan, Garland FY2025's `6/15/2045` a
 * USDA drinking-water loan. Reading one as an investment term would stamp a
 * village modified cash on the strength of its DEBT.
 *
 * ⚠ It has not fired yet: on the 16, whole-page and investments-only agree
 * everywhere (null/null thirteen times, 540/540 for Dalton FY2020-23), because
 * the debt descriptions print DATES rather than `N years`. But "has not fired"
 * is not "cannot fire" — one filing writing `20 Year Bond` in the Type of Debt
 * column is all it would take, so the half is cut off rather than relied on.
 */
export const OUTSTANDING_DEBT_RE = /SCHEDULE\s+OF\s+OUTSTANDING\s+DEBT|Type\s+of\s+Debt/i;

/** The investments half of the schedule page, with the debt half cut away. */
export function investmentsHalfOf(schedulePage) {
  return String(schedulePage ?? '').split(OUTSTANDING_DEBT_RE)[0];
}

/**
 * The longest term printed on the schedule, in days, or null when none is.
 *
 * ⚠ NULL IS NOT ZERO. Measured over the 16: Dalton prints `6 Month CD` and
 * `18 Month CD`, but Ulysses prints `CD 9930979644`, Garland `Cattle Bank CD
 * 7861` and Raymond `General Fund Certificate of Deposit` — a certificate of
 * deposit every time, with no term anywhere on the page. Those are
 * undeterminable, not short. A reader that cannot see the term has not found
 * a 90-day one.
 */
export function longestInvestmentTermDays(schedulePage) {
  let best = null;
  for (const m of investmentsHalfOf(schedulePage).matchAll(INVESTMENT_TERM_RE)) {
    const n = Number(m[1]);
    const days = /^y/i.test(m[2]) ? n * 365 : n * 30;
    if (best == null || days > best) best = days;
  }
  return best;
}

/**
 * What the form says it is holding, read off the two balance rows.
 *
 * ⚠ `held: false` requires a row that was FOUND and whose FIGURE WAS READ and
 * was zero (the form prints `-`). Anything less yields `held: null` — "we did
 * not look successfully", which must not be read as "it holds none".
 *
 * ⛔⛔⛔ THIS IS WHAT THE CODE DID NOT DO UNTIL 2026-12-07, AND IT PUBLISHED A
 * FALSE SENTENCE ABOUT A REAL VILLAGE. The test was
 *
 *     held = amounts.some(c => c !== 0) ? true
 *          : (beginning.found || ending.found) ? false : null;
 *
 * which asks whether the ROW was found, never whether its FIGURE was read. So a
 * row found with an unparseable figure (`cents: null`) fell into `false`.
 *
 * ⭐ THE WITNESS IS LINDSAY FY2012. Its line 2 is found but printed over a
 * scanner artefact — `2 Investments   \\` — and its line 27 is missing
 * altogether, so NO figure parsed at all. The verdict was `cash`, carrying the
 * published reason "the form carries no investments, so no modification
 * exists", on a village whose own SCHEDULE OF INVESTMENTS totals $642,834.70.
 *
 * ⚠⚠ IT IS MY OWN RULE INVERTED. "A reader that cannot see X has not found its
 * absence" caught the blind county `declaredBasis` two days ago; here the same
 * reader could not see the FIGURE and reported a ZERO. Null is not zero —
 * the third time this family of bug has surfaced in this corpus.
 */
export function investmentsOnForm(formPageText) {
  const lines = String(formPageText ?? '').split(/\r?\n/);
  const read = (re) => {
    const line = lines.find((l) => re.test(l));
    if (!line) return { found: false, cents: null };
    const cents = totalFigureOn(line);
    // ⭐ THE FORM WRITES ZERO AS A DASH, and a dash IS a reading. Without this
    // the repair above would overshoot in the other direction and turn every
    // village that plainly reports no investments into an undetermined one —
    // Maskell FY2025 prints `2 Investments   -   -   -   -`.
    return { found: true, cents, printedZero: cents == null && rowIsPrintedZero(line) };
  };
  const beginning = read(FORM_INVESTMENT_ROWS.beginning);
  const ending = read(FORM_INVESTMENT_ROWS.ending);
  const amounts = [beginning.cents, ending.cents].filter((c) => c != null);
  // ⭐ What was READ, not what was merely FOUND: a row whose figure could not
  // be parsed and which does not print the form's dash decides nothing.
  const wasRead = (r) => r.cents != null || r.printedZero === true;
  // ⛔⛔ BOTH ROWS, NOT EITHER. Line 2 is the balance at the START of the year
  // and line 27 the balance at the END, and a village can begin with nothing
  // and finish holding certificates. TALMAGE FY2012 DOES EXACTLY THAT: its
  // line 2 prints `-`, its line 27 is not on the page at all, and its SCHEDULE
  // OF INVESTMENTS — dated September 30, so the ENDING balance — lists four CDs
  // totalling $137,524.95. Concluding "holds none" from the opening row alone
  // published that village as plain cash on the strength of a figure that was
  // never read.
  const held = amounts.some((c) => c !== 0) ? true
    : (wasRead(beginning) && wasRead(ending)) ? false
      : null;
  return { beginning, ending, held };
}

/**
 * What the SCHEDULE says line 27 should be, as its own TOTAL line declares:
 * `TOTAL (Should agree to Exh A Page 1, Line 27)`.
 *
 * ⭐ This is not a second opinion, it is the form's OWN cross-reference. The
 * schedule names the line it must agree with, so reading it is reading what
 * the document says about itself.
 */
export function scheduleInvestmentTotal(schedulePage) {
  const lines = investmentsHalfOf(schedulePage).split(/\r?\n/);
  const total = lines.find((l) => /TOTAL/i.test(l) && /Line\s*2\s*7|Schedule/i.test(l))
    ?? lines.filter((l) => /TOTAL/i.test(l)).pop();
  return total ? totalFigureOn(total) : null;
}

/**
 * Is this row the form's own way of printing nothing?
 *
 * ⚠ The label has to go first or it answers about itself: row 27 is headed
 * `27 Investments (Should agree to Schedule 1)`, which carries both digits and
 * a dash-free label. What remains is the value area, and the form fills an
 * empty one with `-` per column.
 *
 * ⛔ Lindsay FY2012's damaged row leaves `\` behind — no figure AND no dash —
 * so it is correctly not a printed zero.
 */
export function rowIsPrintedZero(line) {
  const values = String(line ?? '')
    .replace(/^[ \t]*\d{1,2}[ \t]+/, '')               // the row number
    // ⚠ Only a parenthetical CONTAINING A LETTER, so `(Should agree to
    // Schedule 1)` goes and a negative figure `(1,234.56)` stays — otherwise
    // this would hide the very digits it is about to test for.
    .replace(/\([^)]*[A-Za-z][^)]*\)/g, ' ')
    .replace(/[A-Za-z][A-Za-z’'&.,/]*/g, ' ');         // the label words
  return /[-‐-―]/.test(values) && !/\d/.test(values);
}

/**
 * ⭐⭐ THE BOARD MINUTES, WHICH ARE BOUND INTO THE SAME PDF.
 *
 * A waiver packet is not only the APA's form. Villages attach the minutes of
 * the meeting that approved the waiver, and sometimes those minutes record the
 * board buying or renewing a certificate of deposit — with its term.
 *
 * ⚠⚠ MEASURE FIRST, AND THE MEASUREMENT IS SOBERING. Over all 357 waiver
 * filings on disk that hold investments:
 *
 *     term printed on the Schedule of Investments      8   (2.3%)
 *     a CD-and-term sentence in the attached prose      3   (0.8%)
 *     neither, so the basis stays unknown             346
 *
 * ⛔ SO THIS IS NOT WORTH BUILDING FOR ITS YIELD, AND THAT IS NOT WHY IT EXISTS.
 * It exists because without it `basis-not-determinable` tells a reader that
 * "this filing does not state how long they run" — and on those three filings
 * THAT SENTENCE IS FALSE. Ashton, Manley and Pleasanton each say so plainly, in
 * minutes bound into the same document. Publishing a false statement about a
 * village's own filing is exactly what the Milledgeville rule forbids, so the
 * three are read rather than described wrongly.
 *
 * ⚠⚠⚠ WHY THE RULE IS NARROW — THE DECOYS ARE 16 TIMES COMMONER THAN THE SIGNAL.
 * Of 51 non-form sentences across those filings that print `<n> months/years`,
 * only 3 are about a certificate of deposit. A term-only rule would be right
 * 6% of the time. What it would swallow, all real:
 *
 *   · "Newly elected 4 YEAR TERM members to the board"        (Cowles FY2012)
 *   · "approve the Chairman's appointments for 2 YEARS"       (Ashton FY2012)
 *   · "a motion to approve the 1 & 6 YEAR Plan"               (Arthur FY2012)
 *       — Nebraska's statutory one-and-six-year street plan, and the commonest
 *         decoy in the whole corpus
 *   · "Lease ... not less than 15 YEARS and no longer than 25 YEARS" (Lewiston FY2017)
 *   · "utility users currently 2 MONTHS behind on their bill"  (Burchard FY2015)
 *   · "a 9 MONTH period of construction"                       (Avoca FY2012)
 *
 * ⭐ ASHTON FY2012 CARRIES BOTH IN ONE FILING, which is why it is the fixture:
 * its page 8 records the real `CD#2320 to renew for 12 months` (360 days) and
 * its page 9 the chairman's `appointments for 2 years` (730) and the `1&6 year
 * street improvement hearing` (2,190). A document-wide maximum returns 2,190
 * days — from a STREET PLAN. Requiring the term to sit beside the certificate
 * it describes returns 360.
 *
 * ⚠⚠ WHAT THIS EVIDENCE DOES NOT PROVE, STATED PLAINLY. The attached meeting
 * is usually the one that APPROVED THE WAIVER, which is held AFTER the year it
 * reports on: Ashton's minutes are dated 12-4-12 against a 9/30/2012 year end,
 * Manley's October 10, 2019 against 9/30/2019. So a minuted term is evidence
 * about the certificate the village holds, NOT a reading of its term at the
 * balance-sheet date. It is accepted because the alternative on these three
 * filings is to publish that the document says nothing when it does, and
 * because a board rolling CD#2320 onto a fresh 12-month term is not a board
 * holding 90-day paper. ⭐ The deciding sentence is therefore stored verbatim
 * in `basisEvidence.minutesSentence`: whoever doubts the verdict reads the
 * village's own words and judges for themselves, without reopening the PDF.
 */
export const PROSE_CD_RE = /certificates?\s+of\s+deposit|\bCDs?\b|\bC\.D\.s?\b/ig;

/**
 * How close the term must sit to the certificate it describes.
 *
 * ⚠ MEASURED AGAINST THE THREE REAL SENTENCES, not chosen for roundness. The
 * widest real gap is Ashton's `CD#2320 to renew for 12 months` at 23
 * characters; Pleasanton's `Certificate of Deposit into a 30 month` is 6 and
 * Manley's `17 month CD` is 0. 60 leaves room for a phrasing not yet seen
 * while still refusing a sentence that merely mentions both.
 */
export const CD_TERM_MAX_GAP = 60;

/** Pages that are the APA's own printed form rather than the village's prose. */
export const FORM_PAGE_RE =
  /SCHEDULE OF INVESTMENTS|STATEMENT OF CASH RECEIPTS|Exh A Page|AUDITOR OF PUBLIC ACCOUNTS/i;

/** Invisible characters Garland FY2025 prints between every word (362 of them). */
// ⭐ Written as \u escapes ON PURPOSE. These six code points are INVISIBLE,
// so as literal characters in source they could be deleted or duplicated by
// an editor with nothing to see. Proven equivalent to the literal class it
// replaced across all 65,536 BMP code points, not just a sample.
// U+200B zero-width space      U+200C zero-width non-joiner
// U+200D zero-width joiner     U+2060 word joiner
// U+FEFF zero-width no-break   U+00AD soft hyphen
//
// \u26A0 no-misleading-character-class fires on U+200D in a class: it assumes a ZWJ
// between two characters means an EMOJI SEQUENCE was intended. Not the case
// here \u2014 each code point is stripped INDIVIDUALLY, which is exactly what
// Garland FY2025 needs (362 invisibles sprinkled between words). Disabled with
// the reason rather than dropped from the class: removing ZWJ would leave that
// filing's words glued together.
// eslint-disable-next-line no-misleading-character-class
const ZERO_WIDTH_RE = /[\u200B\u200C\u200D\u2060\uFEFF\u00AD]/g;

/**
 * The longest CD term the attached prose states, in days, with the sentence
 * that states it so the derivation can be audited.
 *
 * Returns `{ days, sentence, page }`, or null when the prose states none.
 */
export function cdTermInProse(pages) {
  const list = Array.isArray(pages) ? pages : [String(pages ?? '')];
  let best = null;
  list.forEach((raw, index) => {
    const page = String(raw ?? '').replace(ZERO_WIDTH_RE, '');
    if (FORM_PAGE_RE.test(page)) return;                  // ⛔ the form, not the minutes
    const body = investmentsHalfOf(page);                 // ⛔ never the debt table
    for (const sentence of body.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+/)) {
      const cds = [...sentence.matchAll(PROSE_CD_RE)];
      if (!cds.length) continue;
      for (const t of sentence.matchAll(INVESTMENT_TERM_RE)) {
        const days = /^y/i.test(t[2]) ? Number(t[1]) * 365 : Number(t[1]) * 30;
        // The term must sit beside a certificate, on either side of it.
        const near = cds.some((c) => {
          const gap = t.index >= c.index + c[0].length ? t.index - (c.index + c[0].length)
            : c.index - (t.index + t[0].length);
          return gap >= 0 && gap <= CD_TERM_MAX_GAP;
        });
        if (!near) continue;
        if (best == null || days > best.days) {
          best = { days, sentence: sentence.trim(), page: index + 1 };
        }
      }
    }
  });
  return best;
}

/**
 * ⭐ THE BASIS OF ONE WAIVER FILING — declared where the filing says so,
 * derived from Nebraska's own 90-day line where it does not, and `unknown`
 * where neither can be seen.
 *
 * ⚠⚠ `unknown` HERE MEANS "LOOKED AND COULD NOT TELL", WHICH IS THE HONEST
 * OUTCOME AND NOT A SHORTFALL. It is also not inert in the wrong direction:
 * `isComparablePair` lets an unknown basis through, so this value never
 * blocks a comparison it should not. What it does is stop the loader asserting
 * `cash` on a filing holding a certificate of deposit of unprinted term, which
 * would be a false public claim about that village's books.
 *
 * MEASURED over the 16 readable sampled waivers: 2 cash (no investments at
 * all), 4 modified cash (Dalton FY2020-23, which prints 6-, 12- and 18-month
 * CDs), 10 unknown (a CD is listed, with no term printed anywhere).
 */
export function waiverAccountingBasis(pages, formPageText) {
  const text = Array.isArray(pages) ? pages.join('\n') : String(pages ?? '');

  // 1. The measured county reader first, so real opinion language wins.
  const county = declaredBasis(text);
  if (county.basis !== 'NOT STATED') {
    return {
      accountingBasis: ACCOUNTING_BASIS_FOR[county.basis] ?? ACCOUNTING_BASIS.UNKNOWN,
      declaredBasis: county.basis,
      basisDeclaredBy: county.by,
      investments: null,
      longestTermDays: null,
    };
  }

  // 2. The compilation letter a waiver actually carries.
  const d = despace(text);
  for (const [by, re] of WAIVER_BASIS_DECLARATIONS) {
    const m = d.match(re);
    if (!m) continue;
    const basis = /modified/.test(m[0]) ? 'MODIFIED CASH' : 'CASH';
    return {
      accountingBasis: ACCOUNTING_BASIS_FOR[basis],
      declaredBasis: basis,
      basisDeclaredBy: by,
      investments: null,
      longestTermDays: null,
    };
  }

  // 3. Derived from the form itself, on Nebraska's own 90-day line.
  const inv = investmentsOnForm(formPageText);
  const schedule = (Array.isArray(pages) ? pages : [text]).find((p) => INVESTMENT_SCHEDULE_RE.test(p));
  const term = schedule ? longestInvestmentTermDays(schedule) : null;

  const out = (basis, by) => ({
    accountingBasis: ACCOUNTING_BASIS_FOR[basis],
    declaredBasis: basis,
    basisDeclaredBy: by,
    investments: inv,
    longestTermDays: term,
    // ⚠ STORED, because "no schedule page in this PDF" and "a schedule page
    // this reader could not read" are different facts and only the document
    // can tell them apart later. Maskell FY2025 is the second case: 13 of its
    // 15 pages hold no readable text.
    scheduleFound: Boolean(schedule),
  });

  if (inv.held === false) {
    // ⛔⛔ BEFORE ACCEPTING "NO INVESTMENTS", ASK THE SCHEDULE THE FORM POINTS AT.
    // Boelus FY2020's lines 2 and 27 both print `-`, and line 28 corroborates
    // them exactly ($38,109.73 + $36,483.14 + $157,767.26 = $232,360.13, which
    // is line 26's total) — yet its own SCHEDULE OF INVESTMENTS lists
    // $6,661.87. The document disagrees with itself, and this reader cannot
    // settle it. Publishing either side as fact would state something the
    // filing does not support.
    const declared = schedule ? scheduleInvestmentTotal(schedule) : null;
    if (declared) {
      return { ...out('NOT STATED', null), scheduleTotal: declared, contradictsSchedule: true };
    }
    return out('CASH', 'derived: the form carries no investments, so no modification exists');
  }
  if (inv.held === true && term != null) {
    return term > CASH_EQUIVALENT_MAX_DAYS
      ? out('MODIFIED CASH', `derived: schedule of investments lists a ${term}-day term, beyond Nebraska's 90-day cash equivalent`)
      : out('CASH', `derived: every investment matures within ${CASH_EQUIVALENT_MAX_DAYS} days, so all are cash equivalents`);
  }

  // 4. The board minutes bound into the same PDF, when the schedule is silent.
  //
  // ⛔⛔ THIS BRANCH CAN ONLY EVER REACH `MODIFIED CASH`, NEVER `CASH`, AND THE
  // ASYMMETRY IS THE WHOLE POINT. The schedule is exhaustive: it lists every
  // investment line 27 totals, so "the longest printed term is 60 days" is a
  // statement about ALL of them. A minutes sentence is not exhaustive — it
  // records ONE motion about ONE certificate. Lewellen FY2012 holds six. So a
  // minuted 12-month CD PROVES a long-term certificate exists and the
  // modification with it; a minuted 60-day CD proves nothing whatever about the
  // other five, and must leave the filing undetermined rather than call it cash.
  if (inv.held === true) {
    const prose = cdTermInProse(Array.isArray(pages) ? pages : [text]);
    if (prose && prose.days > CASH_EQUIVALENT_MAX_DAYS) {
      return {
        ...out('MODIFIED CASH',
          `derived: the board minutes on page ${prose.page} record a ${prose.days}-day certificate of deposit, beyond Nebraska's 90-day cash equivalent`),
        longestTermDays: prose.days,
        prose,
      };
    }
    if (prose) return { ...out('NOT STATED', null), prose };
  }

  return out('NOT STATED', null);
}

/**
 * Reader-facing copy for the caveats peculiar to this form.
 *
 * ⚠⚠ THE MILLEDGEVILLE RULE. Every sentence here is about the DOCUMENT or the
 * form's design, never about the village. A village that files a waiver is
 * small, not careless, and the copy must not let a reader conclude otherwise.
 */
export const WAIVER_FLAG_NOTES = Object.freeze({
  'all-funds-including-enterprise': ALL_FUNDS_NOTE,
  // ⚠ NOT the county's transfers note. That one says "most counties report
  // those transfers separately, so this figure is not measuring quite the same
  // thing as the others" — true of a county that is unusual among counties.
  // Here EVERY village's form works this way, so the odd-one-out framing would
  // be simply false. The difference is with the counties, not among villages.
  'transfers-inside-total-receipts':
    'The Auditor of Public Accounts’ form totals receipts on a line that '
    + 'includes transfers in from the village’s other funds, so this figure '
    + 'counts money the village moved between its own accounts as well as money '
    + 'it took in. Every village filing this form reports it the same way, and '
    + 'the matching disbursements line includes transfers out, so the village’s '
    + 'own totals still reconcile.',
  'form-continues-on-page-1a':
    'This village has more funds than the form has columns, so its figures '
    + 'continue on a second sheet. The totals shown already include that sheet.',
  'thousands-separator-repaired':
    'At least one figure was printed with a space where a comma belongs — '
    + '"28 730.17" rather than "28,730.17" — and was read as a single number. '
    + 'The form’s own checks were run against the figures as read.',
  // ⚠ THE MILLEDGEVILLE RULE. Holding a certificate of deposit is ordinary
  // prudent treasury management, and the copy says what the ACCOUNTING does,
  // never that the village did something irregular.
  'investments-carried-at-cost':
    'The village holds certificates of deposit maturing more than 90 days out, '
    + 'and the Auditor of Public Accounts’ form carries them in the fund '
    + 'balance at cost rather than treating their purchase as money spent. '
    + 'That is the modification that makes this a modified cash basis rather '
    + 'than a pure cash one; it affects the balances, not the receipts and '
    + 'disbursements shown here.',
  // ⚠ Says "does not state", never "does not print". Maskell FY2025 DOES
  // carry a schedule of investments — on one of the 13 pages of that filing
  // that hold no readable text at all. Copy claiming the document omits
  // something would be a false statement about the village's filing.
  // ⚠⚠ SAYS "INVESTMENTS", NOT "CERTIFICATES OF DEPOSIT", SINCE 12-07. The form
  // row is headed `Investments` and the schedules show that is not always a
  // certificate: Danbury FY2012 lists a `Street Money Market account` beside
  // its CDs, and Lindsay FY2012 holds a money market account, a wastewater
  // fund and a keno fund and no certificate at all. Naming an instrument the
  // village may not hold is a false statement about its filing.
  'basis-not-determinable':
    'The village reports money held as investments rather than as cash, and '
    + 'this filing does not state how long those investments run. Nebraska '
    + 'treats an investment maturing within 90 days as cash and anything longer '
    + 'as a modification to it, so this filing cannot be placed on either side '
    + 'of that line; its basis is recorded as not determined rather than assumed.',
  // ⚠⚠ A SEPARATE NOTE, BECAUSE A SEPARATE FACT. "The village holds nothing"
  // and "this reader could not read the line" are different claims, and
  // Lindsay FY2012 was published as the first when it was the second.
  // ⚠⚠ THE MILLEDGEVILLE RULE. The copy describes the DOCUMENT — two parts
  // that do not agree — and never suggests the village did anything wrong or
  // that either figure is the false one. This reader cannot tell which is.
  'form-and-schedule-disagree':
    'This filing reports no investments on its Exhibit A, while its own '
    + 'Schedule of Investments lists an amount. The two parts of the document '
    + 'do not agree, and this reader cannot tell which figure the village '
    + 'intended, so the basis is recorded as not determined rather than taken '
    + 'from one side. The receipts and disbursements shown here come from the '
    + 'Exhibit A and were checked against its own totals in the ordinary way.',
  'investment-rows-not-readable':
    'This filing’s investment lines could not be read from the document’s text, '
    + 'so this reader cannot tell whether the village held investments during '
    + 'the year. Nebraska’s distinction between a cash basis and a modified '
    + 'cash one turns on exactly that, so the basis is recorded as not '
    + 'determined. The receipts and disbursements shown here were read and '
    + 'checked in the ordinary way.',
});

/**
 * The caveats that must travel with a waiver figure.
 *
 * ⭐⭐ VILLAGES PUBLISH ALONGSIDE COUNTIES (Chris, 2026-12-07), which is
 * exactly why this exists. A village figure sitting beside a county figure
 * must not silently LACK a caveat the county carries, nor carry one the county
 * would not. Both readers therefore use the SAME scan note and the SAME
 * damaged-text note, from neAuditStatement.mjs, rather than paraphrases.
 *
 * ⚠ MEASURED on the 16 readable sampled waivers before being written:
 * READ_FROM_A_SCAN fires on 6 (all FY2012-13), FORM_CONTINUES_ON_PAGE_1A on 8,
 * TRANSFERS_INSIDE_RECEIPTS on 8. Pointing the county's `damagedFigureShare`
 * at a form row fired on 16 of 16 and was an artefact — see
 * `formDamagedFigureShare`.
 */
export function waiverFormFlags(reading, arithmetic, { scan = null, formPage = null, basis = null } = {}) {
  const flags = [];
  const ran = arithmetic?.ranCount ?? null;
  const add = (code, reason, extra = {}) => flags.push({
    code, reason, note: WAIVER_FLAG_NOTES[reason], formPage, checksThatRan: ran, ...extra,
  });

  // ⛔ ALWAYS. The scope differs from the counties' in every single case, so
  // this is a property of the family and not an anomaly within it.
  add('ALL_FUNDS_INCLUDING_ENTERPRISE', 'all-funds-including-enterprise');

  if (reading?.transfersIn) {
    add('TRANSFERS_INSIDE_RECEIPTS', 'transfers-inside-total-receipts', {
      // ⚠ The amount, so a reader can see 41% is not 4%.
      transfersIn: reading.transfersIn,
      share: reading.receipts?.cents ? reading.transfersIn / reading.receipts.cents : null,
    });
  }
  if (reading?.hasPage1a) add('FORM_CONTINUES_ON_PAGE_1A', 'form-continues-on-page-1a');

  // ⭐ The basis caveats. Both are about the DOCUMENT; neither says the
  // village's own totals are wrong, because they are not.
  if (basis?.accountingBasis === ACCOUNTING_BASIS.MODIFIED_CASH) {
    add('INVESTMENTS_CARRIED_AT_COST', 'investments-carried-at-cost', {
      longestTermDays: basis.longestTermDays ?? null,
      basisDeclaredBy: basis.basisDeclaredBy ?? null,
    });
  } else if (basis && basis.accountingBasis === ACCOUNTING_BASIS.UNKNOWN) {
    // ⭐ WHICH undetermined. `held === null` means the investment lines could
    // not be READ, which is not the same claim as "the village holds
    // investments of unstated term" and must not borrow its words.
    const unreadable = basis.investments != null && basis.investments.held == null;
    const [code, reason] = basis.contradictsSchedule
      ? ['FORM_AND_SCHEDULE_DISAGREE', 'form-and-schedule-disagree']
      : unreadable
        ? ['INVESTMENT_ROWS_NOT_READABLE', 'investment-rows-not-readable']
        : ['BASIS_NOT_DETERMINABLE', 'basis-not-determinable'];
    add(code, reason, {
      investmentsHeld: basis.investments?.held ?? null,
      scheduleTotal: basis.scheduleTotal ?? null,
    });
  }

  const lines = [reading?.beginning?.line, reading?.receipts?.line,
    reading?.disbursements?.line, reading?.ending?.line].filter(Boolean);
  if (lines.some(neededSeparatorRepair)) {
    add('THOUSANDS_SEPARATOR_REPAIRED', 'thousands-separator-repaired');
  }

  // ⚠ Same three-way distinction the county reader draws: looked and found a
  // raster, looked and found none, or never looked.
  if (scan && !scan.ran) {
    flags.push({
      code: 'SCAN_CHECK_UNAVAILABLE',
      reason: scan.reason,
      note: SCAN_NOTES['pdfimages-not-found'],
      formPage,
      checksThatRan: ran,
    });
  } else if (statementPageIsScan(scan)) {
    flags.push({
      code: 'READ_FROM_A_SCAN',
      reason: 'scanned',
      note: SCAN_NOTES.scanned,
      formPage,
      checksThatRan: ran,
    });
  }

  const damage = Math.max(
    formDamagedFigureShare(reading?.receipts?.line),
    formDamagedFigureShare(reading?.disbursements?.line));
  if (damage > 0) {
    flags.push({
      code: 'FIGURES_READ_FROM_DAMAGED_TEXT',
      reason: 'ocr-damaged-line',
      share: damage,
      note: DAMAGED_TEXT_NOTE,
      formPage,
      checksThatRan: ran,
    });
  }
  return flags;
}

/**
 * Full blind read of one waiver filing.
 *
 * Returns a verdict, never a throw, so a 3,374-document sweep reports every
 * failure mode instead of stopping on the first.
 *
 * ⚠ The 400 chars/page scan gate is the SAME one the county reader uses and it
 * is here for the same reason — but note that it does not save these
 * documents: a waiver filing is usually a scan WITH an OCR text layer, which
 * is precisely why the row labels are damaged. Clearing the gate means the
 * text is readable, not that the document was typeset.
 */
export function readWaiverForm(pdfPath, { bin, scanProbe = true, text: suppliedText = null } = {}) {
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
  if (suppliedText == null && chars < pages.length * 400) {
    return { status: 'SCAN', reason: `${chars} chars over ${pages.length} pages`, pages: pages.length };
  }

  const hit = findExhibitAPage(pages);
  if (!hit) {
    return {
      status: 'NO_FORM',
      reason: 'no Exhibit A cash receipts and disbursements page 1 matched',
      pages: pages.length,
    };
  }

  const reading = readFormPage(hit.page);
  if (reading.receipts?.cents == null || reading.disbursements?.cents == null) {
    return {
      status: 'NO_TOTALS',
      reason: 'Exhibit A page found but line 21 / line 23 did not parse',
      pages: pages.length,
      formPage: hit.index + 1,
    };
  }

  const arithmetic = checkFormArithmetic(reading);
  const corroborated = arithmetic.ranCount >= 1 && !arithmetic.anyFailed;
  // ⚠ The probe runs HERE, not at the top: it costs a `pdfimages` pass, and a
  // document that never yields a figure needs no provenance note. By this line
  // we are about to hand back a number. Same placement as the county reader.
  const scan = scanProbe && pdfPath ? scannedPageCount(pdfPath, { page: hit.index + 1 }) : null;
  // ⭐ Read from the WHOLE document, not the Exhibit A page: the declaration
  // sits in a compilation letter pages away, and the schedule of investments
  // is its own page. Anchoring on one page is what produced nine false
  // silences in the county notes work.
  const basis = waiverAccountingBasis(pages, hit.page);
  return {
    status: corroborated ? 'OK' : 'UNCORROBORATED',
    pages: pages.length,
    formPage: hit.index + 1,
    hasPage1a: reading.hasPage1a,
    // ⭐⭐ FLAG IT, DO NOT DROP IT. Villages publish alongside counties, so
    // every caveat a county figure would carry has to travel here too.
    flags: waiverFormFlags(reading, arithmetic, { scan, formPage: hit.index + 1, basis }),
    // ⚠ STORED AS WELL AS FLAGGED: `false` means "looked, the form page is
    // typeset", `null` means "never looked". An empty flags array cannot tell
    // those apart — the lesson the county reader already carries.
    formPageScanned: scan?.ran ? scan.pages > 0 : null,
    // ⛔⛔ ALL FUNDS, INCLUDING ENTERPRISE. Travels with the figure so no
    // loader can publish it beside a county's governmental-funds number
    // without the sentence that belongs there.
    fundScope: WAIVER_FORM_SCOPE,
    scopeNote: ALL_FUNDS_NOTE,
    // ⭐⭐ THE SAME THREE FIELDS THE COUNTY READER CARRIES, under the same
    // names, so a loader handling both families never has to ask which it is
    // holding. `basisEvidence` is what a county filing would not need: these
    // values are often DERIVED, and the derivation has to be auditable.
    accountingBasis: basis.accountingBasis,
    declaredBasis: basis.declaredBasis,
    basisDeclaredBy: basis.basisDeclaredBy,
    basisEvidence: {
      investmentsHeld: basis.investments?.held ?? null,
      beginningInvestments: basis.investments?.beginning?.cents ?? null,
      endingInvestments: basis.investments?.ending?.cents ?? null,
      longestTermDays: basis.longestTermDays,
      scheduleFound: basis.scheduleFound ?? null,
      // ⭐ THE QUOTED SENTENCE, because a derivation read out of running prose
      // has to be checkable by hand. Whoever doubts the verdict can read the
      // village's own words without reopening the PDF.
      minutesSentence: basis.prose?.sentence ?? null,
      minutesPage: basis.prose?.page ?? null,
    },
    receipts: reading.receipts.cents,
    disbursements: reading.disbursements.cents,
    beginning: reading.beginning?.cents ?? null,
    ending: reading.ending?.cents ?? null,
    // ⚠ Inside `receipts`, not removed from it. See the header.
    transfersIn: reading.transfersIn,
    arithmetic,
    evidence: {
      receipts: reading.receipts.line,
      disbursements: reading.disbursements.line,
    },
    file: pdfPath ? path.basename(pdfPath) : null,
  };
}

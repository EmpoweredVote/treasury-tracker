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
} from './neAuditStatement.mjs';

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
 * Hastings Utilities $77.6m — see NE_APA_FUND_SCOPE). Only six governments file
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
 */
export const WAIVER_FORM_SCOPE = 'unknown';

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
export function waiverFormFlags(reading, arithmetic, { scan = null, formPage = null } = {}) {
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
  return {
    status: corroborated ? 'OK' : 'UNCORROBORATED',
    pages: pages.length,
    formPage: hit.index + 1,
    hasPage1a: reading.hasPage1a,
    // ⭐⭐ FLAG IT, DO NOT DROP IT. Villages publish alongside counties, so
    // every caveat a county figure would carry has to travel here too.
    flags: waiverFormFlags(reading, arithmetic, { scan, formPage: hit.index + 1 }),
    // ⚠ STORED AS WELL AS FLAGGED: `false` means "looked, the form page is
    // typeset", `null` means "never looked". An empty flags array cannot tell
    // those apart — the lesson the county reader already carries.
    formPageScanned: scan?.ran ? scan.pages > 0 : null,
    // ⛔⛔ ALL FUNDS, INCLUDING ENTERPRISE. Travels with the figure so no
    // loader can publish it beside a county's governmental-funds number
    // without the sentence that belongs there.
    fundScope: WAIVER_FORM_SCOPE,
    scopeNote: ALL_FUNDS_NOTE,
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

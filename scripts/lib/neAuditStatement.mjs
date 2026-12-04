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

/** Where winget drops poppler on this machine. */
const POPPLER_HINTS = [
  path.join(
    process.env.LOCALAPPDATA ?? '',
    'Microsoft/WinGet/Packages',
    'oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe',
    'poppler-25.07.0/Library/bin/pdftotext.exe'),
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

/** Every numeric token on a line, left to right, with its column position. */
export function numbersOnLine(line) {
  const out = [];
  const re = /\(?\s*\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*\)?|(?<=\s)-(?=\s|$)/g;
  let m;
  while ((m = re.exec(String(line ?? ''))) !== null) {
    const cents = parseStatementNumber(m[0]);
    // ⚠⚠ "FOR THE YEAR ENDED JUNE 30, 2011" CONTAINS TWO NUMBERS. A rule that
    // finds the table body by looking for "a line with two or more numbers"
    // lands on the TITLE, which puts the caption block above the title and
    // finds no columns at all. A money token is comma-grouped, carries a
    // currency sign or a decimal, or is the bare dash these statements print
    // for zero; `30` and `2011` are none of those.
    const moneyish = /[,$.]/.test(m[0]) || /^\s*-\s*$/.test(m[0]);
    if (cents != null) out.push({ cents, moneyish, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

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
    const lines = page.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
    const head = lines.join(' ').toUpperCase().replace(/\s+/g, ' ');
    // ⚠⚠ THE TITLE IS THE FIRST FEW LINES; THE COLUMN CAPTIONS FOLLOW IT, AND
    // THE TWO MUST NOT BE SEARCHED TOGETHER FOR DISQUALIFYING WORDS. Dundy
    // County's real statement heads a COLUMN `NonMajor Governmental Funds`.
    // Testing the whole head block for "NONMAJOR" threw out that statement and
    // 23 others like it — NO_STATEMENT went from 7 to 31 — while the thing it
    // was written to catch, a COMBINING statement, says so in its title.
    const title = lines.slice(0, 6).join(' ').toUpperCase().replace(/\s+/g, ' ');
    const isStatement =
      /STATEMENT OF CASH RECEIPTS, ?DISBURSEMENTS/.test(head) ||
      /STATEMENT OF RECEIPTS, ?DISBURSEMENTS/.test(head) ||
      /STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS/.test(head);
    if (!isStatement) return;
    // The budgetary comparison carries the same stem plus BUDGET AND ACTUAL,
    // and a SCHEDULE is the per-fund supplementary version of the same thing.
    if (/BUDGET/.test(head)) return;
    if (/\bSCHEDULE OF\b/.test(head)) return;
    // ⚠⚠ A COMBINING STATEMENT OF NONMAJOR FUNDS IS A SUBSET WEARING THE SAME
    // TITLE. Banner County FY2011 carries the real statement on page 9
    // ($2,233,006) and a `COMBINING STATEMENT ... NONMAJOR GOVERNMENTAL FUNDS`
    // on page 25 whose "Total Nonmajor" column is $17,599. The second is
    // internally consistent — it is an honest total OF ITS OWN SUBSET — so no
    // arithmetic check can tell them apart. Only the title can.
    if (/\bCOMBINING\b/.test(title)) return;
    if (/\bNON-?MAJOR\b/.test(title)) return;
    // Governmental funds only — a proprietary/fiduciary statement is a
    // different population and the APA files those separately.
    if (/\b(PROPRIETARY|FIDUCIARY|AGENCY FUNDS|TRUST)\b/.test(head)) return;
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

const RECEIPTS_RE = /^\s*TOTAL\s+(?:CASH\s+)?RECEIPTS\b/i;
const DISB_RE = /^\s*TOTAL\s+(?:CASH\s+)?DISBURSEMENTS\b/i;
const EXCESS_RE = /\b(?:EXCESS|DEFICIENCY)\b.*\bDISBURSEMENTS\b|^\s*EXCESS\s*\(?DEFICIENCY/i;
const NET_CHANGE_RE = /NET\s+(?:INCREASE|DECREASE|CHANGE)\s+IN\s+(?:CASH\s+BASIS\s+)?FUND\s+BALANCES?/i;
const OTHER_FIN_RE = /TOTAL\s+OTHER\s+FINANCING\s+SOURCES/i;
const BEGIN_RE = /BALANCES?\s*[-–—]?\s*BEGINNING|BEGINNING\s+(?:OF|CASH)/i;
const END_RE = /BALANCES?\s*[-–—]?\s*ENDING|ENDING\s+(?:OF|CASH)/i;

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
function lastNumberOn(lines, re, { lookahead = 3, totalColumns = [], tolerance = 14, anchor = null } = {}) {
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
      if (!pick && anchor != null) {
        let best = null;
        for (const num of nums) {
          const d = Math.abs((num.start + num.end) / 2 - anchor);
          if (d <= tolerance && (best == null || d < best.d)) best = { d, num };
        }
        if (best) { pick = best.num; pickedBy = 'anchor'; }
      }
      if (!pick && pickedBy !== 'ambiguous-sum' && totalColumns.length) {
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
      return {
        cents: pick.cents,
        all: nums.map((n) => n.cents),
        // ⚠ A total sums the columns to its LEFT. Anything to its right is
        // another column entirely — Boyd County's prior-year "(Memorandum
        // Only) June 30, 2010" sits there, and including it makes a CORRECT
        // reading fail its own corroboration.
        parts: nums.slice(0, idx).map((n) => n.cents),
        // ⭐ The SAME columns with their positions kept, so a fund tree can
        // name them from the caption stack above. `parts` stays a plain array
        // of cents because every arithmetic check sums it.
        partSpans: nums.slice(0, idx).map((n) => ({
          cents: n.cents, start: n.start, end: n.end, centre: (n.start + n.end) / 2,
        })),
        pickedBy,
        centre: (pick.start + pick.end) / 2,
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
export function receiptLeaves(page, reading) {
  const lines = String(page ?? '').split(/\r?\n/);
  const anchor = reading?.receipts?.centre;
  if (anchor == null) return null;
  const endIdx = lines.findIndex((l) => RECEIPTS_RE.test(l));
  if (endIdx < 0) return null;

  // Prefer an explicit `Receipts:` header; otherwise walk back over the
  // contiguous data rows, which is where the block must begin.
  let startIdx = -1;
  for (let i = endIdx - 1; i >= 0; i--) {
    if (RECEIPTS_SECTION_RE.test(lines[i])) { startIdx = i + 1; break; }
  }
  if (startIdx < 0) {
    let i = endIdx - 1;
    while (i >= 0 && (numbersOnLine(lines[i]).some((n) => n.moneyish) || !lines[i].trim())) i--;
    startIdx = i + 1;
  }

  const leaves = [];
  for (let i = startIdx; i < endIdx; i++) {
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
    if (label.length < 3) continue;
    const nums = numbersOnLine(lines[i]).filter((n) => n.moneyish);
    if (!nums.length) continue;
    // ⚠ Read at the SAME column the totals came from. Taking the last number
    // on the line would mix per-fund figures into the total column's tree.
    let best = null;
    for (const n of nums) {
      const dist = Math.abs((n.start + n.end) / 2 - anchor);
      if (dist <= 14 && (best == null || dist < best.dist)) best = { dist, n };
    }
    if (best) leaves.push({ label, cents: best.n.cents });
  }
  return leaves.length ? leaves : null;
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
 * Nothing new has to be trusted to publish this: FY2011 48 of 60 readings have
 * BOTH ties, and 762 of 1,302 FY2012-FY2025 documents do.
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
  const firstData = lines.findIndex(
    (l) => numbersOnLine(l).filter((n) => n.moneyish).length >= 2);
  const header = headerBlock(lines, firstData < 0 ? lines.length : firstData)
    // ⚠⚠ THE TITLE IS IN THE HEADER BLOCK AND IT IS CENTRED ON THE PAGE, so it
    // lands squarely over a middle column. Unfiltered it produced funds named
    // "GOVERNMENTAL FUNDS For the Year Ended June 30, 2011 Escrow Holding Fund"
    // and "WITH COMPARATIVE TOTAL AMOUNTS FOR THE YEAR ENDED JUNE 30,2010
    // General Fund". A caption ROW spans several columns and so holds two or
    // more gutter-separated groups; a title line is a single centred run.
    .filter((l) => captionGroups(l).length >= 2);

  // ⚠⚠ THE TOTAL COLUMN COMPETES FOR ITS OWN CAPTION. Without it in the
  // running, "Total / Governmental / Funds" is claimed by the RIGHTMOST FUND,
  // which then reads "Other Total Governmental Governmental Funds Funds".
  // It is included as a sink and dropped afterwards.
  const totalCentre = reading.receipts.centre;
  const centres = [...spans.map((s) => s.centre), totalCentre];

  // ⚠⚠⚠ MIDPOINT BANDS, NOT A FIXED TOLERANCE. Captions stack over two or
  // three lines and EACH LINE IS CENTRED INDEPENDENTLY, so an upper fragment
  // sits noticeably off its own column's centre. A fixed ±12 window let those
  // fragments land on the NEIGHBOUR and then join in line order, producing
  // Banner County FY2012's "Inheritance Road Fund Fund" and Arthur FY2012's
  // "Special Revenue Inheritance Road Tax" — two funds' captions braided into
  // one, while the fund beside it came back unnamed. Splitting the line at the
  // midpoints between adjacent columns gives every fragment exactly one owner
  // and cannot braid two columns together.
  const bounds = centres.map((c, i) => {
    const prev = i === 0 ? null : centres[i - 1];
    const next = i === centres.length - 1 ? null : centres[i + 1];
    // The outermost edges are bounded by the column's own spacing rather than
    // left open, so page furniture ("EXHIBIT D") cannot be adopted as a name.
    const span = (next ?? c) - (prev ?? c);
    const pad = Math.max(10, (span || 24) / 2);
    return { lo: prev == null ? c - pad : (prev + c) / 2, hi: next == null ? c + pad : (c + next) / 2 };
  });

  const stacks = centres.map(() => []);
  for (const line of header) {
    for (const g of captionGroups(line)) {
      const c = bounds.findIndex((b) => g.centre >= b.lo && g.centre < b.hi);
      if (c >= 0) stacks[c].push(g.text);
    }
  }

  // ⚠ Pair disbursements by POSITION and take the NEAREST, claiming each span
  // at most once. Taking the first within tolerance gave TWO funds the same
  // disbursement figure, which is a fabricated number, not a rounding slip.
  const dSpans = [...(reading?.disbursements?.partSpans ?? [])];
  const taken = new Set();
  const pairDisbursement = (centre) => {
    let best = null;
    for (let i = 0; i < dSpans.length; i++) {
      if (taken.has(i)) continue;
      const d = Math.abs(dSpans[i].centre - centre);
      if (d <= 14 && (best == null || d < best.d)) best = { d, i };
    }
    if (!best) return null;
    taken.add(best.i);
    return dSpans[best.i].cents;
  };

  return spans.map((s, i) => ({
    fund: stacks[i].join(' ').replace(/\s+/g, ' ').trim() || null,
    receipts: s.cents,
    disbursements: pairDisbursement(s.centre),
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
export function readStatementPage(page, { fiscalYear } = {}) {
  const lines = String(page ?? '').split(/\r?\n/);

  // The caption block is everything above the first row carrying two or more
  // figures — i.e. above the first line of the table body.
  const firstData = lines.findIndex(
    (l) => numbersOnLine(l).filter((n) => n.moneyish).length >= 2);
  const totalColumns = findTotalColumns(headerBlock(lines, firstData < 0 ? lines.length : firstData), { fiscalYear });

  // The receipts row is read first and its column becomes the anchor for
  // every row that cannot name a column from its own arithmetic.
  const receipts = lastNumberOn(lines, RECEIPTS_RE, { totalColumns });
  const anchor = receipts?.centre ?? null;
  const at = (re) => lastNumberOn(lines, re, { totalColumns, anchor });
  const disbursements = at(DISB_RE);
  const excess = at(EXCESS_RE);
  const otherFinancing = at(OTHER_FIN_RE);
  const netChange = at(NET_CHANGE_RE);
  const beginning = at(BEGIN_RE);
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
 * The document's own arithmetic, run against itself.
 *
 * ⭐ This is the only corroboration that will exist in FY2012, so it is the
 * thing that has to carry the weight. Each check is reported separately —
 * `null` where a line was not found, so "not checked" never reads as "passed".
 *
 * ⚠⚠ A check that could not run is NOT a pass. `allRan` says whether the
 * reading was actually corroborated; `anyFailed` says whether it was refuted.
 */
export function checkArithmetic(reading) {
  const v = (x) => (x ? x.cents : null);
  const r = v(reading.receipts);
  const d = v(reading.disbursements);
  const x = v(reading.excess);
  const n = v(reading.netChange) ?? x;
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
    r != null && d != null && f != null && n != null ? r + f - d === n : null;
  // ⚠ `excess` is BEFORE other financing, so the roll-forward keys on NET
  // CHANGE where the statement prints one and falls back to excess otherwise
  // (transfers net to zero across ALL governmental funds, being internal, so
  // the two coincide on the TOTAL column — and diverge on a single fund's
  // column, which is exactly the wrong-column case this has to catch).
  const rollForward = b != null && e != null && n != null ? b + n === e : null;

  // ⭐⭐ THE STRONGEST WITNESS TO THE COLUMN CHOICE, and the only one that
  // tests it directly: on a row `13,939,176  -  1,140,069  4,150,650  363,468
  // 19,593,363`, the per-fund columns must sum to the one we picked. If the
  // last number is some other fund rather than the total, this fails. If the
  // statement has no total column at all, it also fails — correctly, because
  // then there is nothing here to extract.
  const columnsTie = (row) => {
    if (!row || !row.parts || row.parts.length < 2) return null;
    return row.parts.reduce((s, c) => s + c, 0) === row.cents;
  };
  const receiptColumnsTie = columnsTie(reading.receipts);
  const disbursementColumnsTie = columnsTie(reading.disbursements);

  const checks = {
    excessTies, netChangeTies, rollForward, receiptColumnsTie, disbursementColumnsTie,
    columnsAgree: reading.columnsAgree ?? null,
  };
  const ran = Object.values(checks).filter((c) => c !== null);
  return {
    ...checks,
    allRan: ran.length === Object.keys(checks).length,
    anyFailed: ran.some((c) => c === false),
    ranCount: ran.length,
  };
}

/**
 * Full blind read of one document.
 *
 * Returns a verdict, never a throw, so a 93-document sweep reports every
 * failure mode instead of stopping on the first.
 */
export function readAuditPdf(pdfPath, { bin, fiscalYear } = {}) {
  let text;
  try {
    text = pdfToLayoutText(pdfPath, { bin });
  } catch (err) {
    return { status: 'UNREADABLE', reason: `pdftotext failed: ${err.message}` };
  }
  const pages = splitPages(text);
  const chars = text.length;
  if (chars < pages.length * 400) {
    // Same threshold the corpus probe used: <400 chars/page is a scan.
    return { status: 'SCAN', reason: `${chars} chars over ${pages.length} pages`, pages: pages.length };
  }

  const hits = findStatementPages(pages);
  if (hits.length === 0) {
    return { status: 'NO_STATEMENT', reason: 'no governmental-funds cash statement page matched', pages: pages.length };
  }

  // ⚠ Read every candidate rather than assuming the first. A county with
  // more than one matching page is REPORTED, not guessed at.
  const readings = hits.map((h) => {
    const reading = readStatementPage(h.page, { fiscalYear });
    return { page: h.index + 1, reading, arithmetic: checkArithmetic(reading) };
  });

  // Prefer a candidate the document itself corroborates.
  // ⚠⚠ "No check failed" is NOT corroboration — a reading where nothing could
  // be checked fails nothing. At least TWO independent checks must have
  // actually run, and none may have failed.
  const corroborated = readings.filter(
    (r) => r.arithmetic.ranCount >= 2 && !r.arithmetic.anyFailed);
  const chosen = corroborated[0] ?? readings[0];

  // ⚠⚠ TWO CORROBORATED PAGES THAT DISAGREE IS NOT A TIE-BREAK PROBLEM, IT IS
  // A REFUSAL. Both readings passed the document's own arithmetic, so there is
  // nothing in the document left to choose between them, and picking the first
  // would be a coin toss wearing a verdict's clothes.
  const distinct = new Set(
    corroborated.map((r) => `${r.reading.receipts?.cents}|${r.reading.disbursements?.cents}`));
  if (distinct.size > 1) {
    return {
      status: 'AMBIGUOUS',
      reason: `${corroborated.length} corroborated statement pages disagree`,
      pages: pages.length,
      candidates: readings.length,
      corroborated: corroborated.length,
      options: [...distinct],
    };
  }

  if (chosen.reading.receipts == null || chosen.reading.disbursements == null) {
    return {
      status: 'NO_TOTALS',
      reason: 'statement page found but TOTAL RECEIPTS / TOTAL DISBURSEMENTS did not parse',
      pages: pages.length,
      candidates: readings.length,
    };
  }

  return {
    status: corroborated.length ? 'OK' : 'UNCORROBORATED',
    pages: pages.length,
    candidates: readings.length,
    corroborated: corroborated.length,
    statementPage: chosen.page,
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
    revenue: chosen.reading.receipts.cents + (chosen.reading.otherFinancing?.cents ?? 0),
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

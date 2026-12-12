/**
 * Nebraska's three GAAP counties — the GOVERNMENTAL FUNDS operating statement.
 *
 * NO SHEBANG — tests import from here. A `#!` on any module a test imports
 * breaks `npm test` on Windows (see scripts/lib/budgetAxes.mjs).
 *
 * ── WHY THIS MODULE EXISTS ──────────────────────────────────────────────────
 *
 * Douglas (Omaha), Lancaster (Lincoln) and Sarpy (Papillion) file GAAP, and
 * `readAuditPdf` refuses a GAAP document by design: a GAAP governmental-funds
 * statement is a different quantity from a cash-basis one and cross-foots just
 * as well, so admitting it would publish two quantities under one label.
 *
 * ⛔⛔ AND THE PUBLISHER'S OWN FIGURE FOR THESE THREE IS A THIRD QUANTITY. The
 * APA's FY2001-FY2011 query figure for a GAAP filer is the GOVERNMENT-WIDE
 * total — primary government including business-type activities — measured
 * 2026-12-11 against six of six checkable figures. So a FY2012+ series could
 * continue THEIR OWN HISTORY (government-wide) or be comparable with THE OTHER
 * 90 COUNTIES (governmental funds), and not both.
 *
 * ⭐ Comparability was chosen (Chris, 2026-12-11). This reads the GOVERNMENTAL
 * FUNDS statement — the same quantity the other 86 counties publish — and the
 * difference is declared on `accounting_basis` as `gaap` rather than hidden.
 *
 * ⚠⚠ THERE IS NO ANSWER KEY, AND THAT IS THE NORMAL CONDITION HERE. FY2012+
 * has documents and no published figures, and the APA's own numbers measure
 * the OTHER quantity so they cannot score this one. Correctness rests on the
 * statement's own identities, exactly as the cash route's does.
 */

/** Parse one money token to cents, or null. */
function toCents(raw) {
  if (raw == null) return null;
  // ⚠⚠ BRACES ARE PARENTHESES. Douglas FY2012 renders its total other-financing
  // row as `{3,794,326}` and the General column as `!7 ,323,096}` — real damage
  // in a born-digital file, not a scan. A reader that only knows `(` reads the
  // sign backwards, which is worse than failing to read it at all.
  const s = String(raw).replace(/[{}]/g, (m) => (m === '{' ? '(' : ')'));
  const negative = /^\s*[(!]/.test(s) || /\)\s*$/.test(s);
  const digits = s.replace(/[^\d.]/g, '');
  if (!digits || !/\d/.test(digits)) return null;
  const n = Number(digits);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return negative ? -cents : cents;
}

/**
 * Every money-ish token on a line, with the column edge it ends at.
 *
 * ⚠ A bare year (`2012`) and a page number are not money. Requiring either a
 * thousands separator or a decimal keeps a column caption out of the figures,
 * which is the defect that once let a fiscal year be read as a column total.
 */
function moneyOnLine(line) {
  // ⛔⛔ A MONEY TOKEN MAY NOT CONTAIN A RUN OF SPACES. An earlier pattern
  // allowed `[\d,. ]*`, which glued every column on the row into ONE number —
  // Douglas's revenues came back as 1.8e43. A single space is tolerated only
  // where the damage puts it, immediately beside a thousands comma
  // (`7 ,323,096`).
  //
  // ⚠ Three shapes, and the third is why 4-digit bare integers are excluded:
  // a fiscal year would otherwise read as a column figure, which is the defect
  // that once handed back a GENERAL FUND total as the statement's.
  const out = [];
  const grouped = String.raw`\d{1,3}(?:\s?,\s?\d{3})+(?:\.\d+)?`;
  const decimal = String.raw`\d+\.\d{2}`;
  const small = String.raw`\d{1,3}(?!\d)`;
  const re = new RegExp(`[({!]?\\s*\\$?\\s*(?:${grouped}|${decimal}|${small})\\s*[)}]?`, 'g');
  let m;
  while ((m = re.exec(String(line ?? ''))) !== null) {
    const text = m[0];
    const cents = toCents(text);
    if (cents == null) continue;
    out.push({ cents, start: m.index, end: m.index + text.length });
  }
  return out;
}

/**
 * The TOTAL column figure on a totals row, proven by its own neighbours.
 *
 * ⭐⭐ FOUND BY ARITHMETIC, NOT BY POSITION. On a governmental-funds statement
 * every total row's fund columns SUM to its total column, so the reader picks
 * the figure its neighbours add up to. "Rightmost" is a guess that a
 * prior-year column silently breaks — the Boyd FY2011 memorandum-column trap,
 * where the last number on the row belongs to the year before.
 *
 * Returns `{cents, proved}`; `proved` is false when nothing summed, in which
 * case the caller still gets the rightmost figure AND the failed check.
 */
export function totalColumnOf(nums) {
  if (!nums?.length) return null;
  if (nums.length === 1) return { cents: nums[0].cents, proved: false };
  const sum = nums.reduce((s, n) => s + n.cents, 0);
  // Walk from the right: the total is the member equal to the sum of the rest.
  for (let i = nums.length - 1; i >= 0; i--) {
    if (nums[i].cents === sum - nums[i].cents) return { cents: nums[i].cents, proved: true };
  }
  return { cents: nums.at(-1).cents, proved: false };
}

/**
 * The left-hand side of a fund-balance caption, up to the word that says WHICH
 * balance it is.
 *
 * ⭐⭐ THE `(deficit)` QUALIFIER IS PART OF THE LABEL, NOT NOISE. Nebraska's
 * municipal auditors write `Fund balances (deficit) - beginning`,
 * `FUND BALANCES (DEFICIT), END OF YEAR` and `FUND BALANCES/(DEFICITS) AT END
 * OF YEAR` — a village whose street fund is overdrawn gets the parenthetical,
 * and a pattern that has only ever seen three counties has never met it.
 */
const BALANCE_LABEL = String.raw`^\s*fund\s+balances?(?:\s*\/?\s*\(deficits?\))?\s*(?:[-–—]|,|\bat\b)?\s*,?\s*`;

const MONTHS = Object.freeze(['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december']);

/**
 * ⭐⭐⭐ A BALANCE LABELLED BY ITS DATE — `Fund balances - September 30, 2023`.
 *
 * ⚠⚠ Nebraska counties run JULY-JUNE and say "end of year". § 16-701 and
 * § 17-701 put cities and villages on OCTOBER-SEPTEMBER, and their auditors
 * routinely print the two dates instead of the two words. Measured over all
 * 715 municipal GAAP filings: 97 pages say SEPTEMBER and 91 say OCTOBER.
 *
 * ⛔⛔ WHICH ONE IS THE ENDING IS DECIDED BY THE DATE, NEVER BY THE ORDER.
 * Taking the second would be right 254 times in 255 — and the 255th would be
 * silent, because a swapped pair cross-foots in every column exactly as the
 * right one does.
 */
const DATED_BALANCE = new RegExp(
  `${BALANCE_LABEL}(${MONTHS.join('|')})\\s+(\\d{1,2})\\s*,?\\s*(\\d{4})`, 'i');

/** The period the statement declares in its own header. */
const PERIOD = new RegExp(
  `\\b(?:for\\s+the\\s+)?(?:fiscal\\s+)?years?\\s+end(?:ed|ing)\\s+(?:${MONTHS.join('|')})\\s+`
  + `\\d{1,2}\\s*,?\\s*(\\d{4})`, 'i');

/** The row labels, across the counties' dialects and the municipalities'. */
const ROWS = Object.freeze({
  revenues: /^\s*total\s+revenues?\s*[:.]?\s*(?=[\s$({!\d])/i,
  expenditures: /^\s*total\s+expenditures?\s*[:.]?\s*(?=[\s$({!\d])/i,
  // ⚠ Sarpy says `Net other financing sources (uses)` where the other two say
  // `Total`. Same subtotal, same row, different word.
  otherFinancing: /^\s*(?:total|net)\s+other\s+financing\s+sources/i,
  // ⚠⚠ A SEPARATE KEY AND NOT A BRANCH OF THE ONE ABOVE. Ainsworth captions
  // the subtotal `Net transfers`, because transfers are the only other
  // financing it has. Where a filing prints BOTH — bond proceeds, then
  // transfers, then a grand subtotal — `Net transfers` covers part of the
  // section and `Total other financing sources` covers all of it, so the two
  // must not compete for one slot. `otherFinancing` wins when both are there.
  netTransfers: /^\s*net\s+transfers\b/i,
  // ⭐⭐ THE STATEMENT'S OWN NET CHANGE, read so it can be CHECKED against the
  // one this module computes. See `netChangeTies` below.
  netChange: /^\s*net\s+changes?\s+in\s+fund\s+balances?\b/i,
  // ⚠ `AT beginning of year` is a fourth joiner and it cost 11 of Lancaster's
  // 12 documents on the first sweep — the dash, the comma and the bare space
  // were all allowed for, and the word was not.
  //
  // ⚠⚠ `beginning\b` and `end(?:ing)?\b`, NOT `beginning of year`. 49 municipal
  // pages print a bare `Fund balances - beginning` with no "of year" after it.
  //
  // ⚠ The second alternative is the SAME TWO WORDS THE OTHER WAY ROUND —
  // `Beginning fund balance, as restated`, `ENDING FUND BALANCE`. Measured:
  // ten more filings, and Hickman's restated balance is one of them.
  beginning: new RegExp(`${BALANCE_LABEL}beginning\\b|^\\s*beginning\\s+fund\\s+balances?\\b`, 'i'),
  ending: new RegExp(`${BALANCE_LABEL}end(?:ing)?\\b|^\\s*end(?:ing)?\\s+fund\\s+balances?\\b`, 'i'),
});

/**
 * This statement, by its own title, not by the fund captions beside it.
 *
 * ⚠ `statements?` — some auditors pluralise the title. One letter, and
 * measured: 14 of the 715 municipal GAAP filings turn on it.
 */
const TITLE = /statements?\s+of\s+revenues,?\s+expenditures,?\s+and\s+chan?ges?\s+in\s+fund\s+balances?/i;
const GOVERNMENTAL = /governmental\s+funds?/i;
/** ⛔ A combining schedule is internally consistent; only the title tells. */
const COMBINING = /\bCOMB[A-Z]{2,6}G\b/i;
/**
 * ⛔⛔⛔ THE RECONCILIATION PAGE IS THE COMMONEST DECOY IN THIS CORPUS.
 *
 * `RECONCILIATION OF THE STATEMENT OF REVENUES, EXPENDITURES, AND CHANGES IN
 * FUND BALANCES - GOVERNMENTAL FUNDS TO THE STATEMENT OF ACTIVITIES` contains
 * the title test's exact phrase AND the words GOVERNMENTAL FUNDS. Measured on
 * a 240-document sample: 208 of the 636 pages that pass the title test are
 * this page — more than the 173 real statements. It opens with the correct
 * net change attached to the wrong statement, and everything below it is a
 * government-wide adjustment.
 */
const RECONCILIATION = /reconcil/i;

/**
 * ⭐⭐⭐ REWRITE DATED BALANCE LABELS AS THE WORDS THEY MEAN, so a statement
 * split sideways across two pages can be joined back together.
 *
 * ⛔⛔ WHY THIS IS NEEDED AT ALL. `joinContinuationPage` pairs each row of one
 * page with the row overleaf that makes the combined figures ADD UP — that
 * arithmetic is the whole safety of the join, because nothing else says which
 * row belongs with which. `Fund balances - September 30, 2011` carries a `30`
 * and a `2011` in its LABEL, and those two are counted as figures by the
 * general-purpose row scanner the join uses. The row then adds up to nothing
 * and gets no partner, so the one statement in this corpus that most needs
 * joining — Alliance's, whose total column is entirely overleaf — comes back
 * with its revenues joined and its fund balances not.
 *
 * ⭐ So the dates are turned into the words the other dialects already use,
 * BEFORE the join and never after. The decision is the same one
 * `readGaapGovernmentalFunds` makes: the later date is the ending balance.
 * Nothing is guessed here that is not guessed there.
 *
 * ⚠ Returns the page UNCHANGED when there is no dated pair to rewrite, so a
 * caller can use it unconditionally.
 */
export function wordDatedBalances(page) {
  const lines = String(page ?? '').split(/\r?\n/);
  const dated = [];
  lines.forEach((line, i) => {
    const lead = line.length - line.replace(/^\s+/, '').length;
    const m = DATED_BALANCE.exec(line.slice(lead));
    if (!m) return;
    const key = (Number(m[3]) * 10000)
      + ((MONTHS.indexOf(m[1].toLowerCase()) + 1) * 100) + Number(m[2]);
    dated.push({ key, i, lead, matched: m[0] });
  });
  if (dated.length < 2) return String(page ?? '');
  const keys = dated.map((d) => d.key);
  const earliest = Math.min(...keys);
  const latest = Math.max(...keys);
  if (earliest === latest) return String(page ?? '');

  const out = [...lines];
  for (const d of dated) {
    if (d.key !== earliest && d.key !== latest) continue;
    const word = d.key === latest ? 'Fund balances - end of year' : 'Fund balances - beginning of year';
    // ⚠ Padded back to the original label's width so every column on the line
    // stays where it was. The join pads page A to a common width anyway, but
    // a label that changed length would move this row's figures relative to
    // the rows above it, and a reader looking at the joined text would see a
    // table that no longer lines up.
    const line = out[d.i];
    out[d.i] = ' '.repeat(d.lead) + word.padEnd(d.matched.length)
      + line.slice(d.lead + d.matched.length);
  }
  return out.join('\n');
}

/**
 * Read one page. Returns null when the page is not this statement.
 *
 * ⚠ Takes NO expected value — the blindness rule. A reader shown the answer
 * scores perfectly and means nothing.
 */
export function readGaapGovernmentalFunds(page, { fiscalYear } = {}) {
  const text = String(page ?? '');
  if (!text.trim()) return null;

  const lines = text.split(/\r?\n/);
  const head = lines.slice(0, 12).join(' ').replace(/\s+/g, ' ');
  if (!TITLE.test(head) || !GOVERNMENTAL.test(head)) return null;
  if (COMBINING.test(head)) return null;
  if (RECONCILIATION.test(head)) return null;

  const found = {};
  const at = {};
  const dated = [];
  lines.forEach((line, i) => {
    const lead = line.length - line.replace(/^\s+/, '').length;
    const label = line.slice(lead);

    // ⛔⛔ MONEY IS READ FROM AFTER THE LABEL, NEVER FROM THE WHOLE LINE.
    // `Fund balances - September 30, 2022   1,220,615 ...` carries a `30` and
    // a `2022` to the LEFT of the first column. `totalColumnOf` proves the
    // total by summing its neighbours, so two numbers that are not money
    // would not merely be noise — they would break the proof on a page that
    // is perfectly readable.
    const moneyAfter = (m) => totalColumnOf(moneyOnLine(line.slice(lead + m[0].length)));

    const dm = DATED_BALANCE.exec(label);
    if (dm) {
      const picked = moneyAfter(dm);
      // ⚠ Month index + day + year as one sortable integer. Nothing else here
      // needs a Date, and a Date would drag a timezone into a comparison.
      const key = (Number(dm[3]) * 10000)
        + ((MONTHS.indexOf(dm[1].toLowerCase()) + 1) * 100) + Number(dm[2]);
      if (picked) dated.push({ key, line: i, picked });
      return;
    }

    for (const [key, re] of Object.entries(ROWS)) {
      // ⛔⛔ THE BEGINNING BALANCE TAKES THE **LAST** MATCH, THE OTHERS THE
      // FIRST. Sarpy prints it TWICE — `BEGINNING OF YEAR, AS ORIGINALLY
      // REPORTED`, then a prior-period adjustment, then `BEGINNING OF YEAR,
      // RESTATED`. The restated one is what rolls forward to the ending
      // balance, and taking the first left the adjustment row sitting between
      // two balances where it was summed as if it were one.
      if (key !== 'beginning' && found[key] !== undefined) continue;
      const m = re.exec(label);
      if (!m) continue;
      const picked = moneyAfter(m);
      if (picked) { found[key] = picked; at[key] = i; }
    }
  });

  // ⭐⭐ THE DATED PAIR, RESOLVED BY THE DATE. The latest date is the ending
  // balance and the earliest is the beginning, whichever order they appear in.
  //
  // ⛔ TWO ROWS CARRYING THE SAME DATE PROVE NOTHING, so the page is left
  // without balances and refuses below. ⚠ Where one date repeats — `October
  // 1, 2016` and then `October 1, 2016, as restated` — the LAST of them wins,
  // the same rule the worded beginning balance follows and for the same
  // reason.
  if (dated.length >= 2) {
    const keys = dated.map((d) => d.key);
    const earliest = Math.min(...keys);
    const latest = Math.max(...keys);
    if (earliest !== latest) {
      const end = dated.filter((d) => d.key === latest).at(-1);
      const beg = dated.filter((d) => d.key === earliest).at(-1);
      if (found.ending === undefined) { found.ending = end.picked; at.ending = end.line; }
      if (found.beginning === undefined) { found.beginning = beg.picked; at.beginning = beg.line; }
    }
  }

  const need = ['revenues', 'expenditures', 'beginning', 'ending'];
  if (need.some((k) => found[k] == null)) return null;

  const revenues = found.revenues.cents;
  const expenditures = found.expenditures.cents;
  // ⚠ A statement with no other-financing section is legitimate: zero, not
  // missing. The distinction matters because `?? 0` on a MISSING subtotal is
  // the defect that understated Washington County FY2019 by 47%.
  const otherFinancingRow = found.otherFinancing ?? found.netTransfers ?? null;
  const otherFinancing = otherFinancingRow ? otherFinancingRow.cents : 0;
  const beginning = found.beginning.cents;
  const ending = found.ending.cents;

  // ⭐⭐ A LINE BETWEEN THE TWO BALANCES IS PART OF THE ROLL-FORWARD, NOT NOISE.
  // Lancaster FY2013 prints `Prior period adjustment 125,000` between its
  // beginning and ending balances, and 68,001,880 - 4,058,717 + 125,000 =
  // 64,068,163 exactly. Ignoring it fails a document that is perfectly
  // consistent; absorbing it silently would hide a misread — so it is summed
  // from LABELLED ROWS ONLY and REPORTED as `adjustments`.
  let adjustments = 0;
  if (at.beginning != null && at.ending != null && at.ending > at.beginning + 1) {
    for (let i = at.beginning + 1; i < at.ending; i++) {
      // ⛔ NEVER SUM ANOTHER FUND-BALANCE ROW AS AN ADJUSTMENT. That is how a
      // restated beginning balance got added to itself.
      if (!lines[i].trim() || /fund\s+balances?/i.test(lines[i])) continue;
      const picked = totalColumnOf(moneyOnLine(lines[i]));
      if (picked) adjustments += picked.cents;
    }
  }

  const excess = revenues - expenditures;
  const netChange = excess + otherFinancing;

  // ⭐⭐⭐ `netChangeTies` USED TO BE TRUE BY CONSTRUCTION, AND IT ISN'T ANY
  // MORE. Where the statement prints its own `Net change in fund balances`
  // row, the computed figure must EQUAL it — which is what catches an
  // other-financing subtotal under a caption this reader does not know.
  // Ainsworth FY2023 with its `Net transfers` row unrecognised computes
  // -350,686 against the -469,866 it prints, a $119,180 understatement that
  // every column on the page still cross-foots through.
  //
  // ⚠ A statement that prints no such row is NOT failed for the absence. Its
  // net change is then checked only by the roll-forward, as before.
  const printedNetChange = found.netChange ? found.netChange.cents : null;

  const arithmetic = {
    excessTies: true,                                   // computed, so true by construction
    netChangeTies: printedNetChange == null || printedNetChange === netChange,
    rollForward: beginning + netChange + adjustments === ending,
    columnsTie: need.every((k) => found[k].proved)
      && (otherFinancingRow ? otherFinancingRow.proved : true),
  };
  arithmetic.anyFailed = !arithmetic.rollForward || !arithmetic.columnsTie
    || !arithmetic.netChangeTies;

  return {
    fiscalYear: fiscalYear ?? null,
    /**
     * ⭐⭐ THE YEAR THE STATEMENT ITSELF SAYS IT COVERS — from its own
     * `For the year ended …` header, or failing that from the later of its two
     * dated balance rows.
     *
     * ⛔⛔ THE FY ON THE FILING IS NOT THIS. Giltner's FY2022 document holds
     * the FY2021 audit from cover to cover. Nothing inside it is wrong, so no
     * identity can catch it; only the printed period can, and only a caller
     * that compares the two. This module reports it and judges nothing — the
     * sweep is where the comparison belongs.
     */
    periodEndYear: Number(PERIOD.exec(head)?.[1])
      || (dated.length ? Math.floor(Math.max(...dated.map((d) => d.key)) / 10000) : null)
      || null,
    printedNetChange,
    revenues,
    expenditures,
    otherFinancing,
    adjustments,
    beginning,
    ending,
    /** What this route publishes as revenue: the same measure as the cash one. */
    revenue: revenues + otherFinancing,
    arithmetic,
  };
}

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

/** The row labels, across all three counties' dialects. */
const ROWS = Object.freeze({
  revenues: /^\s*total\s+revenues?\s*[:.]?\s*(?=[\s$({!\d])/i,
  expenditures: /^\s*total\s+expenditures?\s*[:.]?\s*(?=[\s$({!\d])/i,
  // ⚠ Sarpy says `Net other financing sources (uses)` where the other two say
  // `Total`. Same subtotal, same row, different word.
  otherFinancing: /^\s*(?:total|net)\s+other\s+financing\s+sources/i,
  // ⚠ `AT beginning of year` is a fourth joiner and it cost 11 of Lancaster's
  // 12 documents on the first sweep — the dash, the comma and the bare space
  // were all allowed for, and the word was not.
  beginning: /^\s*fund\s+balances?\s*(?:[-–—]|,|\bat\b)?\s*,?\s*beginning\s+of\s+(?:the\s+)?year/i,
  ending: /^\s*fund\s+balances?\s*(?:[-–—]|,|\bat\b)?\s*,?\s*end\s+of\s+(?:the\s+)?year/i,
});

/** This statement, by its own title, not by the fund captions beside it. */
const TITLE = /statement\s+of\s+revenues,?\s+expenditures,?\s+and\s+chan?ges?\s+in\s+fund\s+balances?/i;
const GOVERNMENTAL = /governmental\s+funds?/i;
/** ⛔ A combining schedule is internally consistent; only the title tells. */
const COMBINING = /\bCOMB[A-Z]{2,6}G\b/i;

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

  const found = {};
  const at = {};
  lines.forEach((line, i) => {
    const label = line.replace(/^\s+/, '');
    for (const [key, re] of Object.entries(ROWS)) {
      // ⛔⛔ THE BEGINNING BALANCE TAKES THE **LAST** MATCH, THE OTHERS THE
      // FIRST. Sarpy prints it TWICE — `BEGINNING OF YEAR, AS ORIGINALLY
      // REPORTED`, then a prior-period adjustment, then `BEGINNING OF YEAR,
      // RESTATED`. The restated one is what rolls forward to the ending
      // balance, and taking the first left the adjustment row sitting between
      // two balances where it was summed as if it were one.
      if (key !== 'beginning' && found[key] !== undefined) continue;
      if (!re.test(label)) continue;
      const picked = totalColumnOf(moneyOnLine(line));
      if (picked) { found[key] = picked; at[key] = i; }
    }
  });

  const need = ['revenues', 'expenditures', 'beginning', 'ending'];
  if (need.some((k) => found[k] == null)) return null;

  const revenues = found.revenues.cents;
  const expenditures = found.expenditures.cents;
  // ⚠ A statement with no other-financing section is legitimate: zero, not
  // missing. The distinction matters because `?? 0` on a MISSING subtotal is
  // the defect that understated Washington County FY2019 by 47%.
  const otherFinancing = found.otherFinancing ? found.otherFinancing.cents : 0;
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
  const arithmetic = {
    excessTies: true,                                   // computed, so true by construction
    netChangeTies: true,
    rollForward: beginning + netChange + adjustments === ending,
    columnsTie: need.every((k) => found[k].proved)
      && (found.otherFinancing ? found.otherFinancing.proved : true),
  };
  arithmetic.anyFailed = !arithmetic.rollForward || !arithmetic.columnsTie;

  return {
    fiscalYear: fiscalYear ?? null,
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

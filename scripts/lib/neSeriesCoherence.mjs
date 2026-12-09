/**
 * ⭐⭐ A COUNTY'S OWN HISTORY, USED AS A WITNESS.
 *
 * FY2012-FY2025 has no published answer, so every check in `neAuditStatement`
 * asks one document about itself. This one asks a different question: does
 * this year's figure sit in the series the same county produced in its other
 * years? It is the only check here that cannot run inside `readAuditPdf` —
 * that function sees ONE document, and a series needs all of them. So it is a
 * separate pass over the corpus, and its output is a REPORT, never a status.
 *
 * ── ⛔⛔ IT FLAGS. IT NEVER REFUSES. ───────────────────────────────────────
 *
 * Hall County FY2025 publishes $100,344,029 against three prior years of
 * $51-55M. That reading is CORRECT: the county opened a Courthouse Project
 * fund that took in $42.2M, every other fund matches FY2024, and the row
 * cross-foots. A rule that refused it would have deleted a true figure.
 *
 * ── ⭐⭐⭐ THE THRESHOLDS ARE DERIVED, AND THE TWO TAILS ARE NOT ALIKE ──────
 *
 * MEASURED over the APA's own FY2001-FY2011 publications: 93 counties, 2,046
 * county-year ratios of a year against the MEDIAN OF THAT COUNTY'S OTHER
 * YEARS. These are real figures with no extraction in them at all.
 *
 *     smallest ratio ever observed   0.489x   Dakota County FY2003
 *     largest  ratio ever observed   6.422x   Valley County FY2009
 *
 *     a LOW cut at 0.45x flags ZERO of the 2,046
 *     a HIGH cut must exceed 6.5x to flag zero — 2.0x would flag FORTY-NINE
 *
 * ⛔⛔ SO THERE IS NO USABLE HIGH-SIDE RULE AND THIS CHECK ONLY LOOKS DOWN.
 * A county can multiply its revenue — a bond issue, a capital project, a
 * disaster grant — but it cannot run far BELOW its base operations, which is
 * a structural floor rather than an accident of these particular years. It
 * also matches the failure mode: a mis-read takes ONE FUND'S COLUMN, or a
 * truncated row, and both of those are too SMALL. Nothing in the corpus has
 * ever been found too large by extraction.
 *
 * ⚠ FY2012-FY2025 may be more volatile than FY2001-FY2011 — ARPA money landed
 * in FY2021-FY2022. That argues the HIGH side is even less usable, and says
 * nothing against the low side.
 */

/**
 * ⚠ 0.40x, with the smallest real ratio ever observed at 0.489x. The margin is
 * thinner than `COUNTY_TOTAL_FLOOR_CENTS`'s deliberately: that one REFUSES a
 * figure and this one attaches a note, so a false positive costs a reader a
 * second look rather than costing everyone a number.
 */
export const SERIES_LOW_RATIO = 0.40;

/**
 * ⭐⭐ THE VALLEY COUNTY PROBLEM, AND WHY A PER-YEAR RULE IS NOT ENOUGH.
 *
 * Valley's extracted series ran $68K-$166K in four years and ~$4.1M in three.
 * When a series SPLITS like that the leave-one-out median lands BETWEEN the
 * two groups, so the low group is duly flagged — but that is luck, not
 * reasoning. The rule only looks down, so it would have flagged the low group
 * just the same if the low group were the CORRECT one and a county had
 * genuinely shrunk. It cannot tell which half of a split series to believe,
 * and it does not know it is looking at one.
 *
 * So a county's SPREAD is reported separately. It cannot say which year is
 * wrong, only that the series cannot all be right, which is the honest claim —
 * and it is the only one of the two that survives the series splitting.
 *
 * ⚠⚠ MEASURED on the same 93 real counties: the widest genuine series spans
 * 7.15x — and it is VALLEY COUNTY, which is genuinely the most volatile county
 * in Nebraska. A cut at 10x flags ZERO of the 93.
 */
export const SERIES_SPREAD_MAX = 10;

/** Below this many published years a county has no shape to be out of. */
export const SERIES_MIN_YEARS = 4;

/**
 * ⭐ HOW FAR THE STATEMENT MOVED WITHIN THE DOCUMENT, against where this county
 * usually files it.
 *
 * Webster County FY2017 is why this exists. Its figure was read off PAGE 27 —
 * a `COMBINWG STATEMENT ... GENERAL FUND`, OCR damage to COMBINING — while
 * every other Webster year reads page 10 or 11. The page number alone would
 * have said something was different about that reading, and nothing did.
 *
 * ⚠⚠ MEASURED over 767 published county-years with four or more years each,
 * a county's statement page is stable but NOT sharply so:
 *
 *     deviate by more than  1 page    62   8.1%
 *     deviate by more than  2 pages   17   2.2%
 *     deviate by more than  4 pages    6   0.8%
 *     deviate by more than  7 pages    0   0.0%
 *
 * The largest benign deviation is SEVEN pages — Nance County, whose report
 * genuinely moves between pages 46 and 54, and Grant, which simply flips
 * between two stable layouts. So 10 sits above everything real while still
 * catching Webster's jump of roughly sixteen.
 *
 * ⚠ IT FIRES ZERO TIMES ON THE CURRENT CORPUS, because Webster FY2017 is now
 * refused for its combining title. That is worth saying plainly rather than
 * presenting the check as if it were finding things: it is a guard against the
 * case recurring, not a detector with a catch to its name.
 */
export const SERIES_PAGE_DEVIATION = 10;

/**
 * ⚠ How many counties a year needs before its own effect can be measured.
 * Below this the year is left unscaled: a handful of counties cannot say what
 * a year did, and scaling by a guess is worse than not scaling at all.
 * Every year of FY2012-FY2025 carries 48 or more.
 */
export const SERIES_YEAR_EFFECT_MIN = 8;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * @param readings rows carrying `{ name, fy, revenue, disbursements }`. The
 *   caller decides which readings are in scope; this function does not know
 *   what a status means and does not filter on one.
 */
export function seriesCoherence(readings, {
  // ⛔⛔⛔ WHAT COUNTS AS ONE SERIES, and it is NOT always the government.
  //
  // This module was written for counties, where every filing publishes the
  // same quantity, so the name alone was right. The municipal corpus has two
  // halves that do NOT share a fund scope — a waiver form is `all_funds` and
  // includes the electric utility, a municipal audit is `total_governmental`
  // and does not. Mason City files six waiver years of $156,901 to $2,129,688
  // and one audit year of $84,842; pooled, that is a 25x spread and the
  // village is told its years cannot all be right. They can. Two of them are
  // measuring different things.
  //
  // ⚠ `fundScope.areComparable` already requires EQUAL scopes. A caller whose
  // corpus spans more than one must say so here.
  seriesKey = (r) => r.name,
  lowRatio = SERIES_LOW_RATIO,
  spreadMax = SERIES_SPREAD_MAX,
  minYears = SERIES_MIN_YEARS,
  pageDeviation = SERIES_PAGE_DEVIATION,
  yearEffectMin = SERIES_YEAR_EFFECT_MIN,
} = {}) {
  const byCounty = new Map();
  for (const r of readings ?? []) {
    if (!r?.name) continue;
    const k = seriesKey(r);
    if (!byCounty.has(k)) byCounty.set(k, []);
    byCounty.get(k).push(r);
  }

  const outliers = [];
  // ⚠ Every ratio, judged only after the year effect below is known.
  const raw = [];
  const counties = [];
  const pageMoves = [];

  // ⚠⚠ `key` is an implementation detail and must never reach copy. Every
  // report below carries the row's OWN name, so a reader is never shown
  // something like "Mason City|all_funds".
  for (const [, rows] of byCounty) {
    const name = rows[0].name;
    // ⭐ Where this county usually files its statement, leaving the year being
    // judged out of its own baseline.
    const paged = rows.filter((r) => r.statementPage != null);
    if (paged.length >= minYears) {
      for (const r of paged) {
        const others = paged.filter((x) => x !== r).map((x) => x.statementPage);
        const usual = median(others);
        const moved = Math.abs(r.statementPage - usual);
        if (moved > pageDeviation) {
          pageMoves.push({ name: r.name, key: seriesKey(r), fy: r.fy, page: r.statementPage, usual, moved });
        }
      }
    }

    for (const quantity of ['revenue', 'disbursements']) {
      // ⚠ `!= null` — a published 0 is a value, not an absence. Dropping it
      // with a falsy test would hide exactly the readings most worth seeing.
      const years = rows.filter((r) => r[quantity] != null);
      if (years.length < minYears) continue;

      const values = years.map((r) => r[quantity]);
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      // ⚠ A zero makes the spread infinite, which is true but useless to
      // print. It is reported as its own reason instead.
      const spread = lo > 0 ? hi / lo : Infinity;
      counties.push({
        name,
        key: seriesKey(years[0]),
        // ⚠ Reported beside the name so a two-scope government reads as two
        // series rather than one contradictory one.
        scope: years[0].fundScope ?? null,
        quantity,
        years: years.length,
        min: lo,
        max: hi,
        spread,
        // ⚠⚠ "THESE CANNOT ALL BE RIGHT" is the whole claim. It does not say
        // which year is wrong, and it must not be reported as if it did.
        incoherent: spread > spreadMax,
      });

      for (const r of years) {
        // ⚠ LEAVE-ONE-OUT, so a reading cannot drag the median toward itself.
        // With it included, a single wild figure in a short series partly
        // excuses itself.
        const others = years.filter((x) => x !== r).map((x) => x[quantity]);
        const m = median(others);
        if (m == null || m <= 0) continue;
        // ⚠ Collected now and judged LATER, once the year effect below is
        // known. A ratio cannot be compared to a cut until it is known how
        // much of it is simply the year it belongs to.
        raw.push({ name: r.name, key: seriesKey(r), fy: r.fy, quantity, value: r[quantity], median: m, ratio: r[quantity] / m });
      }
    }
  }

  // ⭐⭐⭐ A YEAR IN WHICH EVERY COUNTY READS LOW IS A YEAR, NOT AN ERROR.
  //
  // ⛔⛔ MEASURED on the 845 published county-years of FY2012-FY2025: the
  // median ratio of a year to its own county's other years runs
  //
  //     FY2012 0.71x   FY2015 0.91x   FY2020 1.03x   FY2025 1.24x
  //
  // — a monotone ramp, because county revenue grew by roughly three quarters
  // over the period. Judged against a fourteen-year median, EVERY early year
  // looks low and every late year looks high: 64% of FY2012 readings sat
  // below 0.75x against 0% of FY2025's. So a single cut was not one cut at
  // all. At 0.40x an FY2012 reading had to fall to 56% of its true value
  // before it was flagged while an FY2025 reading needed only 32% — the check
  // was TWICE as sensitive in recent years as in early ones, and blindest
  // exactly where the documents are worst.
  //
  // ⭐ So each ratio is divided by the median ratio of its own year, taken
  // across every county. That is the year effect and nothing else: a county
  // out of step with its own year still stands out, and a year out of step
  // with the decade no longer looks like ninety-five bad readings.
  //
  // ⚠⚠ MEASURED AGAINST THE APA'S OWN FY2001-FY2011 PUBLICATIONS — 2,046 real
  // county-years with no extraction in them, and a trend of their own (year
  // factors 0.90 rising to 1.23). Detrending RAISES the floor rather than
  // merely moving it:
  //
  //     whole-series median, as it was     min 0.489   p1 0.657
  //     DETRENDED whole-series             min 0.507   p1 0.696
  //     neighbouring years, fy-2..fy+2     min 0.318   p1 0.602
  //
  // ⛔ The neighbour baseline removes the same bias and was REJECTED: a
  // three-year window is far noisier than a fourteen-year one, so it drags
  // the floor down to 0.318 and buys less room, not more. Detrending keeps
  // the long baseline and takes the trend out of it.
  const byYear = new Map();
  for (const r of raw) {
    if (!byYear.has(r.fy)) byYear.set(r.fy, []);
    byYear.get(r.fy).push(r.ratio);
  }
  // ⚠ A year with only a handful of counties cannot say what its own effect
  // is, so it is left alone rather than scaled by a guess.
  const factorOf = (fy) => {
    const xs = byYear.get(fy);
    if (!xs || xs.length < yearEffectMin) return 1;
    const m = median(xs);
    return m > 0 ? m : 1;
  };
  for (const r of raw) {
    const factor = factorOf(r.fy);
    const adjusted = r.ratio / factor;
    if (adjusted < lowRatio) {
      outliers.push({ ...r, ratio: adjusted, rawRatio: r.ratio, yearFactor: factor });
    }
  }

  outliers.sort((a, b) => a.ratio - b.ratio);
  counties.sort((a, b) => b.spread - a.spread);
  pageMoves.sort((a, b) => b.moved - a.moved);
  return { outliers, counties, pageMoves };
}

/**
 * ⭐⭐ THE THREE THINGS A SERIES CAN SAY, as flag codes.
 *
 * ⚠ Named for what was OBSERVED, not for a judgement. `YEARS_CANNOT_ALL_BE
 * _RIGHT` is the honest claim where a series splits — the check does not know
 * which half to believe, and a code like `WRONG_YEAR` would assert that it
 * does.
 */
export const SERIES_FLAG = Object.freeze({
  LOW: 'YEAR_FAR_BELOW_THIS_GOVERNMENTS_OTHER_YEARS',
  SPREAD: 'YEARS_CANNOT_ALL_BE_RIGHT',
  PAGE_MOVED: 'STATEMENT_NOT_WHERE_THIS_GOVERNMENT_USUALLY_FILES_IT',
});

/**
 * ⚠⚠ THE MILLEDGEVILLE RULE APPLIES HARDEST HERE. These notes reach readers,
 * and Hall County FY2025 is the standing proof that a flagged figure can be
 * exactly right: it publishes $100,344,029 against three prior years of
 * $51-55M because a Courthouse Project fund took in $42.2M, and every other
 * fund matches FY2024.
 *
 * ⛔ So no note may say the figure is wrong, and none may say the government
 * did anything. Each offers the READING as the likeliest cause, because it is.
 */
export const SERIES_NOTES = Object.freeze({
  [SERIES_FLAG.LOW]:
    'This figure sits far below the other years published for this ' +
    'government. A year can genuinely be small — a project ends, a grant ' +
    'does not recur — and a reading that took one fund\'s column instead of ' +
    'the whole statement looks the same from here. The figure shown is the ' +
    'one the statement prints; the comparison is offered so it can be ' +
    'checked against the filing.',
  [SERIES_FLAG.SPREAD]:
    'The years published for this government span a wider range than its ' +
    'filings ordinarily do, so they cannot all be describing the same thing. ' +
    'Which of them to rely on is not something this comparison can settle — ' +
    'it says only that the series disagrees with itself, and a reading that ' +
    'changed shape partway through the period produces exactly this.',
  [SERIES_FLAG.PAGE_MOVED]:
    'The statement was read from a page well away from where this ' +
    'government usually files it. Reports are retypeset and sections move, ' +
    'so this is ordinary on its own — it is reported because a reading that ' +
    'landed on a similar-looking schedule elsewhere in the document would ' +
    'look the same.',
});

/**
 * ⭐⭐⭐ ATTACH THE SERIES WITNESS TO A CENSUS. IT FLAGS. IT NEVER REFUSES.
 *
 * ⛔⛔ A REPORT NOBODY READS CHANGES NOTHING. `seriesCoherence` has existed
 * and been correct for the whole arc, and NEITHER SWEEP RAN IT — so Bayard
 * FY2020 published $53,701 against a $1,077,904 median of its own seven other
 * years with nothing beside it saying so. The balance witness inside
 * `readAuditPdf` cannot see that one: a reading that takes a single fund's
 * column takes its BALANCES from the same column, so the document stays
 * internally consistent while being wrong about the government. Only the
 * other years can tell.
 *
 * ⚠⚠ AND IT MUST NOT BECOME A GATE. See the header: Hall County FY2025 is a
 * true figure this check flags. Nothing here touches `status`, `revenue`,
 * `disbursements` or any other field — the flag is the entire effect.
 *
 * ⚠ ONLY PUBLISHABLE ROWS ARE WITNESSES. A refused or uncorroborated reading
 * is exactly the kind of figure that would drag a median toward itself, and
 * letting one into the baseline would let a bad reading excuse the next one.
 * `publishable` is a parameter so a caller with a different gate can say so;
 * `seriesCoherence` itself stays status-blind, as its own contract requires.
 *
 * ⚠ Idempotent. A census regenerated or re-flagged must not accumulate
 * duplicate codes, and the input rows are never mutated.
 */
export function applySeriesFlags(rows, {
  series = null,
  publishable = (r) => r?.status === 'OK',
  seriesKey = (r) => r.name,
  ...opts
} = {}) {
  const all = rows ?? [];
  const witnesses = all.filter(publishable);
  const { outliers, counties, pageMoves } =
    series ?? seriesCoherence(witnesses, { ...opts, seriesKey });

  // ⛔⛔ THE SAME KEY THE MEASUREMENT USED, or the flags land on the wrong
  // rows. Keyed on the name alone, Mason City's governmental-funds audit year
  // would be marked with a finding about its all-funds waiver years — the
  // very pooling `seriesKey` exists to remove.
  const at = (r) => `${seriesKey(r)}|${r.fy}`;
  const low = new Set(outliers.map((o) => `${o.key ?? o.name}|${o.fy}`));
  const moved = new Set(pageMoves.map((p) => `${p.key ?? p.name}|${p.fy}`));
  // ⚠ Per SERIES, not per year. The check cannot say which year of a split
  // series is wrong, so marking one would be a claim it cannot support.
  const incoherent = new Set(
    counties.filter((c) => c.incoherent).map((c) => c.key ?? c.name));

  return all.map((r) => {
    if (!publishable(r)) return r;
    const add = [];
    if (low.has(at(r))) add.push(SERIES_FLAG.LOW);
    if (incoherent.has(seriesKey(r))) add.push(SERIES_FLAG.SPREAD);
    if (moved.has(at(r))) add.push(SERIES_FLAG.PAGE_MOVED);
    if (!add.length) return r;
    const existing = r.flags ?? [];
    const flags = [...existing, ...add.filter((c) => !existing.includes(c))];
    return flags.length === existing.length ? r : { ...r, flags };
  });
}

/** Counts for a report: how much of a census this witness speaks to. */
export function seriesSummary(rows, { publishable = (r) => r?.status === 'OK' } = {}) {
  const out = { [SERIES_FLAG.LOW]: 0, [SERIES_FLAG.SPREAD]: 0, [SERIES_FLAG.PAGE_MOVED]: 0 };
  let flagged = 0;
  for (const r of rows ?? []) {
    if (!publishable(r)) continue;
    const hits = Object.values(SERIES_FLAG).filter((c) => (r.flags ?? []).includes(c));
    if (hits.length) flagged += 1;
    for (const c of hits) out[c] += 1;
  }
  return { ...out, rowsFlagged: flagged };
}

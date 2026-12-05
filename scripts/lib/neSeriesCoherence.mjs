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
  lowRatio = SERIES_LOW_RATIO,
  spreadMax = SERIES_SPREAD_MAX,
  minYears = SERIES_MIN_YEARS,
} = {}) {
  const byCounty = new Map();
  for (const r of readings ?? []) {
    if (!r?.name) continue;
    if (!byCounty.has(r.name)) byCounty.set(r.name, []);
    byCounty.get(r.name).push(r);
  }

  const outliers = [];
  const counties = [];

  for (const [name, rows] of byCounty) {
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
        const ratio = r[quantity] / m;
        if (ratio < lowRatio) {
          outliers.push({ name, fy: r.fy, quantity, value: r[quantity], median: m, ratio });
        }
      }
    }
  }

  outliers.sort((a, b) => a.ratio - b.ratio);
  counties.sort((a, b) => b.spread - a.spread);
  return { outliers, counties };
}

/**
 * ⭐⭐ A county's own history as a witness — the only check in this family that
 * cannot run inside `readAuditPdf`, because that function sees ONE document
 * and a series needs all of them.
 *
 * ⚠⚠ EVERY THRESHOLD HERE IS DERIVED FROM THE APA'S OWN FY2001-FY2011
 * PUBLICATIONS — 93 counties, 2,046 county-year ratios, real figures with no
 * extraction in them. The assertions below test the MARGIN against those
 * measurements rather than the bare number, because the number is only
 * defensible as a distance from something observed.
 */
import { describe, it, expect } from 'vitest';
import {
  seriesCoherence, SERIES_LOW_RATIO, SERIES_SPREAD_MAX, SERIES_MIN_YEARS,
  SERIES_PAGE_DEVIATION, SERIES_YEAR_EFFECT_MIN,
  applySeriesFlags, SERIES_FLAG, SERIES_NOTES,
} from '../scripts/lib/neSeriesCoherence.mjs';

/** A county whose years are all ordinary. */
const steady = (name, values, start = 2018) =>
  values.map((v, i) => ({ name, fy: start + i, revenue: v, disbursements: v }));

describe('the thresholds are derived from real county-years', () => {
  it('⭐ the low cut sits below the smallest ratio ever observed', () => {
    // MEASURED: the smallest real ratio in 2,046 county-years is 0.489x
    // (Dakota County FY2003). A cut at 0.45x flags NONE of them.
    expect(SERIES_LOW_RATIO).toBe(0.40);
    expect(SERIES_LOW_RATIO).toBeLessThan(0.489);
  });

  it('⛔⛔ there is no high-side rule, and that is measured, not an omission', () => {
    // The largest real ratio is 6.422x (Valley County FY2009), and a high cut
    // at 2.0x would flag FORTY-NINE correct county-years. A county can
    // multiply its revenue — a bond issue, a capital project — but cannot run
    // far below its base operations. Hall FY2025 is 2.23x and CORRECT.
    const hall = steady('Hall County', [5100, 5200, 5250, 10034]);
    const { outliers } = seriesCoherence(hall);
    expect(outliers).toEqual([]);
  });

  it('the spread cut sits above the widest genuine series', () => {
    // MEASURED: the widest real county series spans 7.15x — and it is VALLEY
    // COUNTY, genuinely the most volatile county in Nebraska. 10x flags none
    // of the 93.
    expect(SERIES_SPREAD_MAX).toBe(10);
    expect(SERIES_SPREAD_MAX).toBeGreaterThan(7.15);
  });
});

describe('a year far below its own county', () => {
  it('⭐ flags a year that collapses against its siblings', () => {
    const rows = steady('Webster County', [6000, 6200, 6400, 6800, 2046]);
    const { outliers } = seriesCoherence(rows);
    expect(outliers.map((o) => o.fy)).toEqual([2022, 2022]);     // revenue and disbursements
    expect(outliers[0].ratio).toBeLessThan(SERIES_LOW_RATIO);
  });

  it('⚠ LEAVE-ONE-OUT, so a reading cannot drag the median toward itself', () => {
    // With the row included, one wild figure in a short series partly excuses
    // itself — the more extreme it is, the more it moves the thing it is
    // being judged against.
    const rows = steady('Some County', [100, 100, 100, 10]);
    const { outliers } = seriesCoherence(rows);
    expect(outliers).toHaveLength(2);
    expect(outliers[0].median).toBe(100);        // NOT the 4-value median
  });

  it('⚠⚠ a published 0 is a value, not an absence', () => {
    // ⛔ `.filter(Boolean)` or a falsy test here would DISCARD exactly the
    // readings most worth seeing. See the auto-memory note on falsy zero.
    const rows = steady('Zero County', [5000, 5100, 5200, 0]);
    const { outliers } = seriesCoherence(rows);
    expect(outliers.some((o) => o.value === 0)).toBe(true);
  });

  it('says nothing about a county with too few years to have a shape', () => {
    const rows = steady('Short County', [5000, 5100, 10]);
    expect(rows).toHaveLength(SERIES_MIN_YEARS - 1);
    expect(seriesCoherence(rows).outliers).toEqual([]);
  });
});

describe('a statement that moved within its document', () => {
  const paged = (name, pages, start = 2018) =>
    pages.map((p, i) => ({ name, fy: start + i, revenue: 5000, disbursements: 5000, statementPage: p }));

  it('⭐ catches the Webster shape — page 27 where every year reads 10 or 11', () => {
    const rows = paged('Webster County', [10, 11, 10, 11, 27]);
    const { pageMoves } = seriesCoherence(rows);
    expect(pageMoves).toHaveLength(1);
    expect(pageMoves[0].fy).toBe(2022);
    expect(pageMoves[0].page).toBe(27);
  });

  it('⚠⚠ leaves a county whose report genuinely moves alone', () => {
    // MEASURED over 767 published county-years: 8.1% move by more than ONE
    // page, and the largest BENIGN move is SEVEN — Nance County, whose report
    // really does run between pages 46 and 54. A tighter cut would flag it.
    const rows = paged('Nance County', [47, 52, 47, 54, 46, 52]);
    expect(seriesCoherence(rows).pageMoves).toEqual([]);
    expect(SERIES_PAGE_DEVIATION).toBeGreaterThan(7);
  });

  it('says nothing where the pages are unknown', () => {
    const rows = [
      { name: 'Blind County', fy: 2018, revenue: 1, disbursements: 1 },
      { name: 'Blind County', fy: 2019, revenue: 1, disbursements: 1 },
      { name: 'Blind County', fy: 2020, revenue: 1, disbursements: 1 },
      { name: 'Blind County', fy: 2021, revenue: 1, disbursements: 1 },
    ];
    expect(seriesCoherence(rows).pageMoves).toEqual([]);
  });
});

describe('a county whose years cannot all be right', () => {
  it('⭐⭐ catches the Valley shape — a series SPLIT IN TWO', () => {
    // Valley's extracted series ran $68K-$166K in four years and ~$4.1M in
    // three. ⚠⚠ WHEN A SERIES SPLITS, THE LEAVE-ONE-OUT MEDIAN LANDS BETWEEN
    // THE TWO GROUPS, so the low group is duly flagged — but that is LUCK, not
    // reasoning, and this assertion exists to record which it is. The rule
    // only looks down, so it would have flagged the low group just the same if
    // the low group were CORRECT and the county had genuinely shrunk.
    const rows = steady('Valley County', [68, 156, 166, 129, 4114, 4250, 4348]);
    const { outliers, counties } = seriesCoherence(rows);
    expect(outliers.length).toBeGreaterThan(0);
    expect(new Set(outliers.map((o) => o.value))).toEqual(new Set([68, 156, 166, 129]));

    // ⭐ The spread is the claim that survives the split, because it does not
    // have to pick a half to believe.
    const rev = counties.find((c) => c.quantity === 'revenue');
    expect(rev.incoherent).toBe(true);
    expect(rev.spread).toBeGreaterThan(SERIES_SPREAD_MAX);
  });

  it('⚠⚠ the per-year rule would flag a county that genuinely SHRANK', () => {
    // ⛔ The honest limit, asserted so nobody reads a flag as a verdict. A
    // county that really did collapse produces the same output as one whose
    // figures were mis-read, and nothing in the series can tell them apart.
    const rows = steady('Shrunk County', [5000, 5200, 5100, 5300, 900]);
    expect(seriesCoherence(rows).outliers.length).toBeGreaterThan(0);
  });

  it('⚠ it does NOT claim which year is wrong, because it cannot', () => {
    const rows = steady('Valley County', [68, 156, 166, 129, 4114, 4250, 4348]);
    const rev = seriesCoherence(rows).counties.find((c) => c.quantity === 'revenue');
    // The verdict carries a span and a count — no year, and no figure singled out.
    // ⚠ `key` and `scope` were added when the witness learned that a series is
    // per FUND SCOPE and not per government. Neither names a year nor singles
    // out a figure, so the claim this test guards is unchanged — but the list
    // is exact on purpose, so adding one is a decision and not a drift.
    expect(Object.keys(rev).sort())
      .toEqual(['incoherent', 'key', 'max', 'min', 'name', 'quantity', 'scope', 'spread', 'years']);
    // ⛔ The guard itself, stated rather than implied by the list above.
    expect(rev.fy).toBeUndefined();
    expect(rev.value).toBeUndefined();
  });

  it('leaves an ordinary county alone', () => {
    const rows = steady('Ordinary County', [5000, 5300, 5100, 5800, 6000]);
    const { outliers, counties } = seriesCoherence(rows);
    expect(outliers).toEqual([]);
    expect(counties.every((c) => !c.incoherent)).toBe(true);
  });

  it('a published 0 makes the spread infinite, and it says so rather than dividing', () => {
    const rows = steady('Zero County', [5000, 5100, 5200, 0]);
    const rev = seriesCoherence(rows).counties.find((c) => c.quantity === 'revenue');
    expect(rev.spread).toBe(Infinity);
    expect(rev.incoherent).toBe(true);
  });
});

/**
 * ⭐⭐⭐ A YEAR IN WHICH EVERY COUNTY READS LOW IS A YEAR, NOT AN ERROR.
 *
 * ⛔⛔ MEASURED on the 845 published county-years of FY2012-FY2025: the median
 * ratio of a year to its own county's other years ran FY2012 0.71x, FY2015
 * 0.91x, FY2020 1.03x, FY2025 1.24x — a monotone ramp, because county revenue
 * grew by roughly three quarters over the period. Against a fourteen-year
 * median EVERY early year looked low: 64% of FY2012 readings sat below 0.75x
 * against 0% of FY2025's, and 95 readings in all. They were the calendar.
 */
describe('the year effect, which is not an error', () => {
  /** A whole corpus that GROWS, with every county behaving identically. */
  const growingCorpus = () => {
    const rows = [];
    for (let c = 0; c < 12; c++) {
      for (let i = 0; i < 10; i++) {
        const v = Math.round(1000 * (1 + (i * 0.08)));     // every county rises ~8%/yr
        rows.push({ name: `County ${c}`, fy: 2012 + i, revenue: v, disbursements: v });
      }
    }
    return rows;
  };

  it('⭐⭐ a rising corpus flags NOTHING, though its early years read low', () => {
    const rows = growingCorpus();
    // ⚠ The bias is real and worth seeing: against a ten-year median the first
    // year genuinely does sit far below its own county.
    const first = rows.find((r) => r.fy === 2012);
    const others = rows.filter((r) => r.name === first.name && r !== first).map((r) => r.revenue);
    const med = [...others].sort((a, b) => a - b)[Math.floor(others.length / 2)];
    expect(first.revenue / med).toBeLessThan(0.8);          // it looks low
    expect(seriesCoherence(rows).outliers).toEqual([]);     // ⭐ and is not flagged
  });

  it('⭐⭐⭐ but a county OUT OF STEP WITH ITS OWN YEAR still is', () => {
    // ⚠⚠ This is the whole point: the year effect must be removed WITHOUT
    // blinding the check. One county collapsing in a year when every other
    // county rose is exactly what the rule exists to see.
    const rows = growingCorpus();
    const victim = rows.find((r) => r.name === 'County 0' && r.fy === 2018);
    victim.revenue = Math.round(victim.revenue * 0.2);
    const { outliers } = seriesCoherence(rows);
    expect(outliers.some((o) => o.name === 'County 0' && o.fy === 2018)).toBe(true);
  });

  it('⚠ the adjustment is REPORTED, never silently applied', () => {
    const rows = growingCorpus();
    const victim = rows.find((r) => r.name === 'County 3' && r.fy === 2016);
    victim.revenue = Math.round(victim.revenue * 0.15);
    const o = seriesCoherence(rows).outliers.find((x) => x.name === 'County 3');
    // ⭐ Both numbers travel with the finding, so a reader can see how much of
    // it was the county and how much was the year.
    expect(o.rawRatio).toBeGreaterThan(o.ratio - 1);
    expect(o.yearFactor).toBeGreaterThan(0);
    expect(o.ratio).toBeCloseTo(o.rawRatio / o.yearFactor, 6);
  });

  it('⚠⚠ a year with too few counties is left UNSCALED rather than guessed at', () => {
    // ⛔ A handful of counties cannot say what a year did. Scaling by a guess
    // would be worse than not scaling at all, so below the floor the factor
    // is exactly 1 and the check behaves as it always did.
    expect(SERIES_YEAR_EFFECT_MIN).toBe(8);
    const rows = [];
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < 5; i++) {
        rows.push({ name: `Tiny ${c}`, fy: 2012 + i, revenue: i === 4 ? 10 : 1000, disbursements: 1000 });
      }
    }
    const o = seriesCoherence(rows).outliers.find((x) => x.quantity === 'revenue');
    expect(o.yearFactor).toBe(1);
    expect(o.ratio).toBe(o.rawRatio);
  });
});

describe('⭐⭐⭐ applying the witness to a census — IT FLAGS, IT NEVER REFUSES', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⛔⛔ THE WHOLE POINT OF THIS LAYER. `seriesCoherence` produces a REPORT,
  // and a report nobody reads changes nothing: both sweeps computed the
  // balance chain and neither ran this. Bayard FY2020 published $53,701
  // against a $1,077,904 median of its own seven other years with nothing
  // beside it saying so.
  //
  // ⚠⚠ AND IT MUST NOT BECOME A GATE. Hall County FY2025 publishes
  // $100,344,029 against three prior years of $51-55M and that reading is
  // CORRECT — a Courthouse Project fund took in $42.2M. A rule that refused
  // it would have deleted a true figure. So this attaches notes to rows and
  // touches nothing else.
  // ─────────────────────────────────────────────────────────────────────────

  const census = () => [
    ...steady('Byron', [92_000, 85_000, 99_000, 93_000, 88_000]).map(
      (r) => ({ ...r, status: 'OK', flags: [] })),
    ...steady('Bayard', [107_000_0, 1_070_000, 1_080_000, 1_090_000, 53_701]).map(
      (r) => ({ ...r, status: 'OK', flags: [] })),
  ];

  it('⛔⛔ no status and no figure may move — the flag is the entire effect', () => {
    const before = census();
    const after = applySeriesFlags(before);
    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i++) {
      expect(after[i].status, `row ${i}`).toBe(before[i].status);
      expect(after[i].revenue, `row ${i}`).toBe(before[i].revenue);
      expect(after[i].disbursements, `row ${i}`).toBe(before[i].disbursements);
      expect(after[i].fy, `row ${i}`).toBe(before[i].fy);
    }
    // ⚠ And the input is not mutated — a census re-read twice must not
    // accumulate anything.
    expect(before.every((r) => r.flags.length === 0)).toBe(true);
  });

  it('⭐⭐ the Bayard shape gets a flag, and its siblings do not', () => {
    const after = applySeriesFlags(census());
    const flagged = after.filter((r) => r.flags.includes(SERIES_FLAG.LOW));
    expect(flagged.map((r) => `${r.name} FY${r.fy}`)).toEqual(['Bayard FY2022']);
  });

  it('⚠ a government whose years CANNOT ALL BE RIGHT is flagged on every year', () => {
    // ⭐ The Valley shape. The check cannot say WHICH year is wrong — only
    // that the series cannot all be right — so marking one year would be a
    // claim it has no evidence for.
    const split = steady('Valley', [68_000, 90_000, 166_000, 4_100_000, 4_050_000])
      .map((r) => ({ ...r, status: 'OK', flags: [] }));
    const after = applySeriesFlags(split);
    expect(after.every((r) => r.flags.includes(SERIES_FLAG.SPREAD))).toBe(true);
  });

  it('⚠ a statement found where this government does not usually file it', () => {
    const rows = steady('Webster', [6000, 6200, 6400, 6800, 6500])
      .map((r, i) => ({ ...r, status: 'OK', flags: [], statementPage: i === 4 ? 27 : 10 }));
    const after = applySeriesFlags(rows);
    expect(after[4].flags).toContain(SERIES_FLAG.PAGE_MOVED);
    expect(after[0].flags).not.toContain(SERIES_FLAG.PAGE_MOVED);
  });

  it('⛔ a row that publishes NOTHING is not a witness and is not flagged', () => {
    // ⚠⚠ A refused or uncorroborated reading is exactly the kind of figure
    // that would drag a median toward itself. Letting one into the baseline
    // would let a bad reading excuse the next one.
    const rows = [
      ...steady('Alda', [300_000, 310_000, 305_000, 295_000])
        .map((r) => ({ ...r, status: 'OK', flags: [] })),
      { name: 'Alda', fy: 2022, revenue: 129, disbursements: 129,
        status: 'IMPLAUSIBLE_TOTAL', flags: [] },
    ];
    const after = applySeriesFlags(rows);
    expect(after[4].flags).toEqual([]);
    // and it did not become part of anyone's baseline
    expect(after.slice(0, 4).every((r) => r.flags.length === 0)).toBe(true);
  });

  it('⚠ existing flags survive, and a second pass adds nothing', () => {
    const once = applySeriesFlags(census().map(
      (r) => ({ ...r, flags: ['READ_FROM_A_SCAN'] })));
    expect(once.every((r) => r.flags.includes('READ_FROM_A_SCAN'))).toBe(true);
    const twice = applySeriesFlags(once);
    for (let i = 0; i < once.length; i++) {
      expect(twice[i].flags, `row ${i}`).toEqual(once[i].flags);
    }
  });

  it('⚠⚠ THE MILLEDGEVILLE RULE — every note is a caveat, never a verdict', () => {
    // ⭐ These notes reach readers. Hall County FY2025 is the standing proof
    // that a flagged figure can be exactly right, so the copy may not say the
    // figure is wrong and may not say the government did anything.
    for (const code of Object.values(SERIES_FLAG)) {
      const note = SERIES_NOTES[code];
      expect(note, code).toBeTruthy();
      expect(note, code).not.toMatch(/\b(wrong|error|failed|incorrect|poor|unreliable|bad|suspicious)\b/i);
      // ⭐ It must offer the reading as a cause, because the reader is the
      // most likely one and saying so is what keeps this from being an
      // accusation against a government.
      expect(note, code).toMatch(/read|reading/i);
    }
  });
});

describe('⛔⛔⛔ a series is per SCOPE — two quantities are not one history', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⛔⛔ FOUND BY RUNNING IT. This module was written for counties, where every
  // filing publishes the same quantity, so it grouped on the name alone. The
  // municipal corpus has TWO HALVES THAT DO NOT SHARE A FUND SCOPE: a waiver
  // form is `all_funds` and includes the electric utility, a municipal audit
  // is `total_governmental` and does not.
  //
  // ⚠⚠ Mason City publishes six waiver years of $156,901 to $2,129,688 and
  // ONE audit year of $84,842. Pooled, that is a 25x spread and the village
  // gets told its years cannot all be right. They can: two of them are
  // measuring different things.
  //
  // ⭐ `fundScope.areComparable` already requires EQUAL scopes. A witness that
  // pools them contradicts the rule the rest of this codebase follows, and it
  // would be attaching a caveat to a GOVERNMENT for our own scope-blindness.
  // ─────────────────────────────────────────────────────────────────────────

  const BY_SCOPE = (r) => `${r.name}|${r.fundScope}`;

  /** Mason City's real shape: one governmental-funds year among all-funds ones. */
  const masonCity = () => [
    { name: 'Mason City', fy: 2012, fundScope: 'all_funds', revenue: 16_613_800, disbursements: 16_613_800 },
    { name: 'Mason City', fy: 2013, fundScope: 'all_funds', revenue: 15_690_100, disbursements: 15_690_100 },
    { name: 'Mason City', fy: 2021, fundScope: 'all_funds', revenue: 67_304_588, disbursements: 67_304_588 },
    { name: 'Mason City', fy: 2022, fundScope: 'all_funds', revenue: 34_140_472, disbursements: 34_140_472 },
    { name: 'Mason City', fy: 2024, fundScope: 'all_funds', revenue: 79_506_130, disbursements: 79_506_130 },
    { name: 'Mason City', fy: 2025, fundScope: 'all_funds', revenue: 212_968_853, disbursements: 212_968_853 },
    { name: 'Mason City', fy: 2018, fundScope: 'total_governmental', revenue: 8_484_200, disbursements: 8_484_200 },
  ];

  it('⛔⛔ the audit year is NOT weighed against the waiver years', () => {
    const pooled = seriesCoherence(masonCity());
    const split = seriesCoherence(masonCity(), { seriesKey: BY_SCOPE });
    // Pooled, the lone governmental-funds year reads low against all-funds ones.
    expect(pooled.outliers.some((o) => o.fy === 2018)).toBe(true);
    // Split, it has no series of its own — one year is not a history.
    expect(split.outliers.some((o) => o.fy === 2018)).toBe(false);
  });

  it('⚠ a scope with too few years says NOTHING, rather than borrowing the other', () => {
    // ⭐ This is the right answer and not a gap. You cannot judge a series you
    // do not have, and the nearest series available measures something else.
    const split = seriesCoherence(masonCity(), { seriesKey: BY_SCOPE });
    expect(split.counties.some((c) => c.name === 'Mason City'
      && c.scope === 'total_governmental')).toBe(false);
  });

  it('⭐ each scope is still judged on its OWN years', () => {
    // ⚠ Splitting must not silence the check. Mason City's six all-funds
    // years really do span 13.6x, which is over SERIES_SPREAD_MAX, and that
    // claim survives the split because it never depended on the audit year.
    const split = seriesCoherence(masonCity(), { seriesKey: BY_SCOPE });
    const allFunds = split.counties.filter(
      (c) => c.name === 'Mason City' && c.scope === 'all_funds');
    expect(allFunds.length).toBeGreaterThan(0);
    expect(allFunds.every((c) => c.incoherent)).toBe(true);
    expect(allFunds[0].years).toBe(6);
  });

  it('⚠⚠ the reported name is still the GOVERNMENT, and the scope is beside it', () => {
    // ⛔ The key is an implementation detail. A report that printed
    // "Mason City|all_funds" as a name would leak it into copy a reader sees.
    const split = seriesCoherence(masonCity(), { seriesKey: BY_SCOPE });
    for (const c of split.counties) {
      expect(c.name).toBe('Mason City');
      expect(c.name).not.toMatch(/\|/);
    }
  });

  it('⭐⭐ applySeriesFlags uses the SAME key, or the spread flag lands wrong', () => {
    // ⛔⛔ The spread flag is raised per GOVERNMENT-SCOPE, not per government.
    // Keyed on the name alone it would mark Mason City's audit year with a
    // finding about its waiver years — the very pooling this describe removes.
    const rows = masonCity().map((r) => ({ ...r, status: 'OK', flags: [] }));
    const after = applySeriesFlags(rows, { seriesKey: BY_SCOPE });
    const audit = after.find((r) => r.fy === 2018);
    expect(audit.flags).toEqual([]);
    expect(after.filter((r) => r.fundScope === 'all_funds')
      .every((r) => r.flags.includes(SERIES_FLAG.SPREAD))).toBe(true);
  });
});

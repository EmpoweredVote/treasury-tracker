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
  SERIES_PAGE_DEVIATION,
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
    expect(Object.keys(rev).sort())
      .toEqual(['incoherent', 'max', 'min', 'name', 'quantity', 'spread', 'years']);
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

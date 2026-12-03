import { describe, it, expect } from 'vitest';
import { buildIcicleLevels } from './icicleLevels';
import type { BudgetCategory } from '../types/budget';

/** A category, with optional children. */
const cat = (
  name: string, amount: number, subcategories?: BudgetCategory[],
): BudgetCategory => ({ name, amount, subcategories } as BudgetCategory);

/**
 * MODESTO salaries, FY2024 — a TWO-level tree: departments, then job titles with
 * no children of their own. `dataset_type='salaries'` has no `i` array at all.
 */
const parks = cat('Parks, Recreation & Neighborhoods', 7_700_000, [
  cat('Maintenance Worker II (26)', 1_600_000),
  cat('Recreation Coordinator (7)', 653_285),
]);
const police = cat('Modesto Police Department', 50_100_000, [
  cat('Police Officer (200)', 40_000_000),
]);
const TOTAL = 57_800_000;

describe('buildIcicleLevels', () => {
  it('renders one current level at the top of the tree', () => {
    const levels = buildIcicleLevels([police, parks], [], TOTAL);
    expect(levels).toHaveLength(1);
    expect(levels[0].isAncestor).toBe(false);
    expect(levels[0].segments.map((s) => s.category.name))
      .toEqual(['Modesto Police Department', 'Parks, Recreation & Neighborhoods']);
  });

  it('drilling one level deep leaves the children current and the roots ancestral', () => {
    const levels = buildIcicleLevels([police, parks], [parks], TOTAL);
    expect(levels.map((l) => l.isAncestor)).toEqual([true, false]);
    expect(levels[1].segments).toHaveLength(2);
    expect(levels[1].levelName).toBe('Parks, Recreation & Neighborhoods');
  });

  // ⚠ UAT 2026-08-22 (G2). Clicking a job title — a segment with no children —
  // used to make EVERY level ancestral: `isAncestor` was derived from "is this the
  // last item in navigationPath", and a childless last item contributes no level of
  // its own, so nothing was left current. The whole chart dimmed to 40% and read as
  // disabled, which is what Chris reported as "the icicle doesn't work".
  //
  // The deepest level actually RENDERED must stay current, whatever the path says.
  it('keeps the deepest rendered level current when the reader clicks a LEAF', () => {
    const leaf = parks.subcategories![0];
    const levels = buildIcicleLevels([police, parks], [parks, leaf], TOTAL);

    expect(levels).toHaveLength(2);
    expect(levels.map((l) => l.isAncestor)).toEqual([true, false]);
    expect(levels.some((l) => !l.isAncestor)).toBe(true);
  });

  it('marks the clicked leaf as the selected segment of that level', () => {
    const leaf = parks.subcategories![0];
    const levels = buildIcicleLevels([police, parks], [parks, leaf], TOTAL);
    const selected = levels[1].segments.filter((s) => s.isSelected);
    expect(selected.map((s) => s.category.name)).toEqual(['Maintenance Worker II (26)']);
  });

  it('normalises a level by the sum of the children it draws, not the parent total', () => {
    // Required for federal nets, where positive account bars sit under a parent
    // whose official total nets out offsetting receipts.
    const parent = cat('Agency', 100, [cat('A', 30), cat('B', 30)]);
    const levels = buildIcicleLevels([parent], [parent], 100);
    expect(levels[1].totalAmount).toBe(60);
    expect(levels[1].segments.map((s) => s.width)).toEqual([50, 50]);
  });

  it('reports whether each segment can be drilled into', () => {
    const levels = buildIcicleLevels([police, parks], [parks], TOTAL);
    expect(levels[1].segments.map((s) => s.hasChildren)).toEqual([false, false]);
    expect(levels[0].segments.map((s) => s.hasChildren)).toEqual([true, true]);
  });
});

/**
 * ── IOWA COUNTIES: NEGATIVE CHILDREN ──────────────────────────────────────
 *
 * No municipal tree in TT had ever carried a negative child. `width` is
 * `amount / levelTotal * 100`, so a negative drew as a negative-width slice and
 * pushed its positive siblings past 100%. The federal tree's answer is adopted:
 * a negative is LISTED with its real amount and NOT DRAWN, and the positives
 * normalise to fill the level.
 *
 * ⭐ THE REAL CASE, measured over all 7,128 in-window county-years: **78 carry a
 * negative sibling CATEGORY**. `polkFy2024` below is one of them, with the
 * published figures.
 *
 * ⚠⚠ `netPropertyTax` is SYNTHETIC and is labelled so on purpose. It models the
 * two property-tax deductions, which are LEAF children — `toDbNode` emits a
 * node whose children are all leaves as `i`, so those three render in
 * `LineItemsTable` and never reach `buildIcicleLevels` at all. It is kept
 * because it puts several negatives in one level, which no real row does.
 */
const netPropertyTax = cat('Net current property taxes', 21_926_199, [
  cat('Taxes levied on property', 22_400_000),
  cat('Less: uncollected delinquent', -180_000),
  cat('Less: credits to taxpayers', -293_801),
]);
const countyTotal = 21_926_199;

describe('negative children are listed, not drawn', () => {
  it('is UNCHANGED for a tree whose children are all positive', () => {
    // The regression guard. buildIcicleLevels is shared by every tree in the
    // app, so this must hold before anything below is worth having.
    const levels = buildIcicleLevels([police, parks], [parks], TOTAL);
    expect(levels[1].segments.map((s) => s.width)).toEqual([
      (1_600_000 / 2_253_285) * 100,
      (653_285 / 2_253_285) * 100,
    ]);
    for (const s of levels[1].segments) expect(s.isDrawn).toBe(true);
  });

  it('gives a negative child zero width and marks it as not drawn', () => {
    const levels = buildIcicleLevels([netPropertyTax], [netPropertyTax], countyTotal);
    const credits = levels[1].segments.find((s) => s.category.name === 'Less: credits to taxpayers');
    expect(credits!.width).toBe(0);
    expect(credits!.isDrawn).toBe(false);
  });

  it('normalises widths over the POSITIVE children only, so they fill the level', () => {
    const levels = buildIcicleLevels([netPropertyTax], [netPropertyTax], countyTotal);
    const drawn = levels[1].segments.filter((s) => s.isDrawn);
    expect(drawn).toHaveLength(1);
    expect(drawn.reduce((sum, s) => sum + s.width, 0)).toBeCloseTo(100, 6);
  });

  it('keeps the negative AMOUNT available to the reader', () => {
    // Not drawn is not hidden. The figure is still there to be listed.
    const levels = buildIcicleLevels([netPropertyTax], [netPropertyTax], countyTotal);
    const credits = levels[1].segments.find((s) => s.category.name === 'Less: credits to taxpayers');
    expect(credits!.category.amount).toBe(-293_801);
  });

  it('does not divide by zero when EVERY child is non-positive', () => {
    const allNegative = cat('Deductions only', -5, [cat('a', -3), cat('b', -2)]);
    const levels = buildIcicleLevels([allNegative], [allNegative], 100);
    for (const s of levels[1].segments) {
      expect(Number.isFinite(s.width)).toBe(true);
      expect(s.isDrawn).toBe(false);
    }
  });

  it('treats a zero-amount child as not drawn rather than as a 0%-wide slice', () => {
    const withZero = cat('Mixed', 100, [cat('real', 100), cat('empty', 0)]);
    const levels = buildIcicleLevels([withZero], [withZero], 100);
    const empty = levels[1].segments.find((s) => s.category.name === 'empty');
    expect(empty!.isDrawn).toBe(false);
    expect(empty!.width).toBe(0);
  });

  it('applies the same rule at the TOP level, not only when drilled in', () => {
    const levels = buildIcicleLevels(
      [cat('positive', 100), cat('negative', -40)], [], 60,
    );
    const neg = levels[0].segments.find((s) => s.category.name === 'negative');
    expect(neg!.isDrawn).toBe(false);
    expect(neg!.width).toBe(0);
    expect(levels[0].segments.find((s) => s.category.name === 'positive')!.width)
      .toBeCloseTo(100, 6);
  });
});

describe('the top-level denominator switches on a NEGATIVE, not on a zero', () => {
  // ⚠ The switch exists because `totalBudget` cannot size a level holding a
  // negative. A ZERO is different: it contributes nothing to the positive sum,
  // so `totalBudget` sizes that level perfectly well. Triggering on a zero
  // moves the widths of any tree with a $0 category whose children do not sum
  // to its stored total — which is not this change's business.

  it('keeps totalBudget when every child is positive and they do NOT sum to it', () => {
    const levels = buildIcicleLevels([cat('a', 30), cat('b', 30)], [], 100);
    expect(levels[0].segments.map((s) => s.width)).toEqual([30, 30]);
  });

  it('keeps totalBudget when a child is ZERO and the rest do not sum to it', () => {
    const levels = buildIcicleLevels([cat('a', 30), cat('b', 30), cat('z', 0)], [], 100);
    const drawn = levels[0].segments.filter((s) => s.isDrawn);
    expect(drawn.map((s) => s.width)).toEqual([30, 30]);
    expect(levels[0].segments.find((s) => s.category.name === 'z')!.isDrawn).toBe(false);
  });

  it('DOES switch to the positive sum when a child is negative', () => {
    const levels = buildIcicleLevels([cat('a', 100), cat('n', -40)], [], 60);
    expect(levels[0].segments.find((s) => s.category.name === 'a')!.width).toBeCloseTo(100, 6);
  });
});

/**
 * POLK COUNTY FY2024, revenue — the REAL shape this change exists for, with the
 * figures Iowa DOM published. `Delinquent property tax` is negative beside
 * eight positive siblings, and all nine are categories, so they do reach here.
 */
const polkFy2024 = cat('Subtotal revenues', 350_800_846, [
  cat('Net current property taxes', 204_410_471, [cat('Taxes levied on property', 209_588_308)]),
  cat('Delinquent property tax', -132_987),
  cat('Penalties, interest and costs', 1_504_792),
  cat('Other county taxes (TIF)', 8_788_240),
  cat('Intergovernmental', 87_547_160),
  cat('Licenses and permits', 1_199_247),
  cat('Charges for service', 17_409_196),
  cat('Use of money and property', 19_773_262),
  cat('Miscellaneous', 10_301_465),
]);

describe('Polk County FY2024 — the real negative-category row', () => {
  it('does not draw the negative delinquent-tax category', () => {
    const levels = buildIcicleLevels([polkFy2024], [polkFy2024], 350_800_846);
    const delinquent = levels[1].segments.find((s) => s.category.name === 'Delinquent property tax');
    expect(delinquent!.isDrawn).toBe(false);
    expect(delinquent!.width).toBe(0);
  });

  it('keeps the published figure on it, so the reader can still be told', () => {
    const levels = buildIcicleLevels([polkFy2024], [polkFy2024], 350_800_846);
    expect(levels[1].segments.find((s) => s.category.name === 'Delinquent property tax')!
      .category.amount).toBe(-132_987);
  });

  it('lets the eight positive siblings fill the level exactly', () => {
    const levels = buildIcicleLevels([polkFy2024], [polkFy2024], 350_800_846);
    const drawn = levels[1].segments.filter((s) => s.isDrawn);
    expect(drawn).toHaveLength(8);
    expect(drawn.reduce((sum, s) => sum + s.width, 0)).toBeCloseTo(100, 6);
  });

  it('would have pushed the biggest sibling OVER its true share before this change', () => {
    // Sanity on the premise: with the negative included in the denominator the
    // positives sum to more than 100% of it.
    const raw = polkFy2024.subcategories!.reduce((sum, c) => sum + c.amount, 0);
    const positives = polkFy2024.subcategories!
      .filter((c) => c.amount > 0).reduce((sum, c) => sum + c.amount, 0);
    expect(positives / raw).toBeGreaterThan(1);
  });
});

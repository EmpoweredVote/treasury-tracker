/**
 * The levels an icicle chart draws — moved out of BudgetIcicle.tsx so it can be
 * tested at all.
 *
 * This repo can run NO component tests (vitest is `environment: 'node'` and never
 * collects `.test.tsx`), and this function is where the chart decides which row a
 * reader can interact with. It was wrong for every leaf click in the product and
 * nothing could have caught it. Pure: no React, no DOM, no colour, no formatting.
 */
import type { BudgetCategory } from '../types/budget';

export interface BarSegment {
  category: BudgetCategory;
  path: BudgetCategory[];
  /** Percentage of its own level. Always 0 when `isDrawn` is false. */
  width: number;
  isSelected: boolean;
  hasChildren: boolean;
  /**
   * Whether this segment gets a slice.
   *
   * ⚠⚠ A NEGATIVE HAS NO WIDTH. Sized naively a negative child draws as a
   * negative-width slice and pushes its positive siblings past 100%, and the
   * level reads as broken.
   *
   * ⭐ THE REAL CASE, MEASURED over all 7,128 in-window Iowa county-years:
   * **78 of them carry a negative sibling CATEGORY.** Polk County FY2024 is the
   * worked example — under `Subtotal revenues`, `Delinquent property tax` is
   * **−$132,987** beside eight positive siblings. The column breakdown is 73x
   * `Delinquent property tax` in 936, 2x in 937, plus one each of
   * `General long-term debt`, `Miscellaneous` and `Non-program current`.
   *
   * ⚠ AN EARLIER VERSION OF THIS COMMENT NAMED THE WRONG CASE. It cited the two
   * property-tax deductions under `Net current property taxes` — which never
   * reach this function at all. `toDbNode` emits a node whose children are all
   * LEAVES as `i` (line items), not `c`, so those three land in
   * `LineItemsTable` with their real signed figures and no icicle code runs.
   * The mechanism here is right; only its stated trigger was fiction.
   *
   * The federal tree's answer, adopted here for every tree: a non-positive
   * child is LISTED with its real amount and NOT DRAWN, and the positives
   * normalise to fill the level. `isDrawn: false` is not `hidden` — the caller
   * still has `category.amount` and must show it.
   */
  isDrawn: boolean;
}

/**
 * ⚠ `categoryIndex` was REMOVED on 2026-10-10. It carried the ROOT category's
 * position down to every descendant so a whole branch could share one hue. The
 * icicle now colours by a segment's position in its OWN level, matching the card
 * grid below it, so nothing read the field any more — and a field documented as
 * "for colour cycling" that no colour reads is a lie waiting to be believed.
 */

export interface BarLevel {
  segments: BarSegment[];
  /** Ancestor levels are compressed and dimmed. */
  isAncestor: boolean;
  totalAmount: number;
  /** For accessibility. */
  levelName: string;
}

/** The sum of the children that will actually be drawn. */
function positiveSum(categories: BudgetCategory[]): number {
  return categories.reduce((sum, c) => (c.amount > 0 ? sum + c.amount : sum), 0);
}

/**
 * Width and drawn-ness for one child.
 *
 * ⚠ A zero is NOT DRAWN either. A 0%-wide slice is a segment a reader cannot
 * see, cannot click and cannot be told about; saying so explicitly lets the
 * caller list it instead.
 *
 * ⚠ `levelTotal <= 0` means nothing in this level can be drawn. Returning 0
 * rather than dividing keeps `width` finite — `0/0` is NaN and React writes
 * `width: NaN%`, which the browser drops silently.
 */
function sizing(c: BudgetCategory, levelTotal: number): { width: number; isDrawn: boolean } {
  if (!(c.amount > 0) || !(levelTotal > 0)) return { width: 0, isDrawn: false };
  return { width: (c.amount / levelTotal) * 100, isDrawn: true };
}

export function buildIcicleLevels(
  categories: BudgetCategory[],
  navigationPath: BudgetCategory[],
  totalBudget: number,
): BarLevel[] {
  const result: BarLevel[] = [];

  // ⚠⚠ THE TRIGGER IS A NEGATIVE, NOT A NON-POSITIVE, AND THE DIFFERENCE IS A
  // ZERO. `totalBudget` genuinely cannot size a level holding a negative. It
  // sizes a level holding a ZERO perfectly well, because a zero contributes
  // nothing to the positive sum either way — so switching on one would move the
  // widths of every existing tree that has a $0 category AND a stored total its
  // children do not sum to, which is none of this change's business.
  //
  // Caught in review: with `!(c.amount > 0)` a level of 30 + 30 + 0 against a
  // stored total of 100 rendered 50/50 instead of 30/30.
  const topPositive = positiveSum(categories);
  const topTotal = categories.some((c) => c.amount < 0) ? topPositive : totalBudget;

  result.push({
    segments: categories.map((c) => ({
      category: c,
      path: [c],
      ...sizing(c, topTotal),
      isSelected: navigationPath.length > 0 && navigationPath[0].name === c.name,
      hasChildren: (c.subcategories && c.subcategories.length > 0) || false,
    })),
    isAncestor: navigationPath.length > 0,
    totalAmount: totalBudget,
    levelName: 'Total Budget',
  });

  navigationPath.forEach((pathCat, pathIndex) => {
    const subcats = pathCat.subcategories || [];
    // A childless item contributes no level — this is what used to leave a leaf
    // click with no current level at all.
    if (subcats.length === 0) return;

    // Normalize by the sum of the children actually drawn, not the parent's stored
    // amount. Identical for trees where children sum to the parent (all municipal
    // data); required for federal nets, where positive account bars sit under a
    // parent whose official total nets out offsetting receipts.
    // ⚠ `positiveSum`, not the raw sum. With every child positive the two are
    // identical, so federal nets and every existing tree are untouched; with a
    // negative child present the raw sum would shrink the denominator and push
    // the positives past 100%.
    const childrenSum = positiveSum(subcats);
    const levelTotal = childrenSum > 0 ? childrenSum : pathCat.amount;

    result.push({
      segments: subcats.map((c) => ({
        category: c,
        path: [...navigationPath.slice(0, pathIndex + 1), c],
        ...sizing(c, levelTotal),
        isSelected: navigationPath[pathIndex + 1]?.name === c.name,
        hasChildren: (c.subcategories && c.subcategories.length > 0) || false,
      })),
      isAncestor: true,
      totalAmount: levelTotal,
      levelName: pathCat.name,
    });
  });

  // ⚠ THE DEEPEST LEVEL RENDERED IS ALWAYS THE CURRENT ONE.
  //
  // This used to be decided per path item — `isAncestor: pathIndex !== navigationPath
  // .length - 1` — which is only the same thing while the last item in the path has
  // children. Click a LEAF (any job title on the salaries tree, any node of a flat
  // source) and the last path item contributes no level, so no level was current:
  // every row dimmed to 40% and the chart read as disabled. Reported as "the icicle
  // doesn't work", UAT 2026-08-22 (G2).
  //
  // Deriving it from what was actually pushed cannot drift out of step with the
  // path the way the old rule did.
  if (result.length > 0) result[result.length - 1].isAncestor = false;

  return result;
}

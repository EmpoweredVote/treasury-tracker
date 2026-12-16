/**
 * The Monthly Treasury Statement tree builders.
 *
 * ⛔⛔ THESE EXIST BECAUSE THE FEDERAL YEAR CAME FROM OMB AND NOW SOMETIMES
 * DOES NOT. OMB publishes the account-level file once a year with the
 * President's Budget; Treasury publishes the closed fiscal year within weeks of
 * it closing. Between those two dates the newest federal year can only be read
 * from the MTS, and the MTS is SHALLOWER — budget functions with no subfunction
 * and no account beneath them.
 *
 * ⚠ So the depth difference is a FACT ABOUT THE PUBLISHERS, not a defect, and
 * the tests below pin it in both directions: the FY2025 reader must still
 * produce exactly what is live today, and the FY2026 function tree must come
 * out one level deep without anybody deciding that silently later.
 *
 * Both fixtures are REAL API payloads — `mts_table_9` at the two September
 * record dates, saved whole (33 rows each, rows == total-count, so neither is a
 * truncated page). Nothing here is hand-typed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fyEndDate, buildReceiptsTree, buildOutlayFunctionTree,
} from '../scripts/lib/federalMtsTree.mjs';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/federal');
const rowsAt = (d) => JSON.parse(readFileSync(resolve(DIR, `mts-t9-${d}.json`), 'utf8')).data;

const FY2026 = rowsAt('2026-09-30');
const FY2025 = rowsAt('2025-09-30');

// What the publisher PRINTS as its own totals, in four places that agree to the
// cent (T3 summary, T4 gross-minus-refunds, T5 by agency, T9 by function).
const T9_RECEIPTS_FY2026 = 5_403_326_758_960.81;
const T9_OUTLAYS_FY2026 = 7_395_799_983_313.23;

// ⚠ What the FY2025 statement printed for ITSELF. The FY2026 statement prints a
// DIFFERENT figure for the same year — see the restatement block at the bottom.
const FY2025_OWN_OUTLAY_TOTAL = 7_009_973_667_049.30;

describe('fyEndDate', () => {
  it('names the last day of a federal fiscal year', () => {
    expect(fyEndDate(2026)).toBe('2026-09-30');
    expect(fyEndDate(2025)).toBe('2025-09-30');
  });

  it('⭐ refuses anything that is not a four-digit year, because a bad date SILENTLY returns an empty page', () => {
    // The API answers a nonsense record_date with `{"data":[]}` and HTTP 200.
    // A loader that trusted it would report "0 rows" as though the year had no
    // data, which is the same output as a year the publisher has not filed.
    for (const bad of [null, undefined, '2026', 20.26, NaN, 196, 12026]) {
      expect(() => fyEndDate(bad)).toThrow();
    }
  });
});

describe('buildReceiptsTree', () => {
  it('⛔ still produces EXACTLY the FY2025 figure that is live in production', () => {
    // Moving this function out of loadFederalMTS.js must not move a published
    // number. 5,234,616,386,315.43 is what treasury.budgets carries today.
    const { total } = buildReceiptsTree(FY2025);
    expect(total).toBeCloseTo(5_234_616_386_315.43, 2);
  });

  it('reads FY2026 receipts to the publisher\'s own printed total', () => {
    const { tree, total, mtsTotal, excluded } = buildReceiptsTree(FY2026);
    // Nothing on the FY2026 receipt side is negative, so the visual total and
    // the section total are the same number.
    expect(excluded).toEqual([]);
    expect(mtsTotal).toBeCloseTo(T9_RECEIPTS_FY2026, 2);
    expect(total).toBeCloseTo(T9_RECEIPTS_FY2026, 2);
    expect(tree.reduce((s, n) => s + n.a, 0)).toBeCloseTo(total, 2);
  });

  it('keeps Social Insurance as the one branch with children', () => {
    const { tree } = buildReceiptsTree(FY2026);
    const withKids = tree.filter((n) => n.c?.length);
    expect(withKids.map((n) => n.n)).toEqual(['Social Insurance and Retirement Receipts']);
    expect(withKids[0].c.map((c) => c.n)).toEqual([
      'Employment and General Retirement', 'Unemployment Insurance', 'Other Retirement',
    ]);
    // A parent's amount is the sum of its own children, not a figure of its own.
    expect(withKids[0].a).toBeCloseTo(withKids[0].c.reduce((s, c) => s + c.a, 0), 2);
  });
});

describe('buildOutlayFunctionTree', () => {
  it('reconciles to the publisher\'s own net outlay total', () => {
    const { total, dropped, mtsTotal } = buildOutlayFunctionTree(FY2026);
    expect(mtsTotal).toBeCloseTo(T9_OUTLAYS_FY2026, 2);
    // Net outlays INCLUDE the negative lines. The bars cannot, so the two
    // together are what must tie — never the bars alone.
    expect(total + dropped.reduce((s, d) => s + d.value, 0)).toBeCloseTo(T9_OUTLAYS_FY2026, 2);
  });

  it('⛔⛔ is ONE level deep — the whole reason this builder exists', () => {
    // If this ever starts passing with children, the MTS gained subfunction
    // detail and the comparability note in data/federal-comparability.json is
    // now wrong. Fail loudly rather than quietly shipping a deeper year.
    const { tree } = buildOutlayFunctionTree(FY2026);
    expect(tree.length).toBeGreaterThan(0);
    for (const n of tree) expect(n.c).toBeUndefined();
  });

  it('carries the negative functions as DISCLOSURE, never as a bar', () => {
    const { tree, dropped } = buildOutlayFunctionTree(FY2026);
    // Commerce and Housing Credit nets below zero in FY2026 (loan repayments
    // exceed disbursements) and Undistributed Offsetting Receipts always does.
    expect(dropped.map((d) => d.name).sort()).toEqual([
      'Commerce and Housing Credit', 'Undistributed Offsetting Receipts',
    ]);
    for (const d of dropped) expect(d.value).toBeLessThan(0);
    for (const n of tree) expect(n.a).toBeGreaterThan(0);
  });

  it('names the budget functions, not the receipt sources', () => {
    const { tree } = buildOutlayFunctionTree(FY2026);
    const names = tree.map((n) => n.n);
    expect(names).toContain('National Defense');
    expect(names).toContain('Social Security');
    // The receipt side of the same table must not leak in.
    expect(names).not.toContain('Individual Income Taxes');
    expect(names).not.toContain('Total');
  });

  it('⭐ ties to FY2025 too, which is a cross-publisher check on the builder', () => {
    // FY2025's function tree in production comes from OMB's account-level file,
    // not from here. Running this builder over FY2025 therefore tests it against
    // a year nobody loads from the MTS.
    const { total, dropped } = buildOutlayFunctionTree(FY2025);
    const net = total + dropped.reduce((s, d) => s + d.value, 0);
    expect(net).toBeCloseTo(FY2025_OWN_OUTLAY_TOTAL, 2);
    // OMB Historical Table 1.1 puts FY2025 outlays at $7,011,105M. Treasury and
    // OMB are a documented ~0.02% apart on this figure; anything larger means a
    // parse error rather than a publisher difference.
    expect(Math.abs(net - 7_011_105e6) / 7_011_105e6).toBeLessThan(0.0005);
  });
});

describe('⛔⛔ a CLOSED federal year is still revised', () => {
  /**
   * Found by this suite on 2026-12-16, by a test that asserted the wrong thing:
   * it reconciled the FY2025 tree against the figure the FY2026 statement
   * prints for FY2025, and failed by $11,994,799.96.
   *
   * ⚠⚠ The builder was right and the expectation was wrong. Treasury revised
   * FY2025 outlays UP by $12.0M (0.00017%) after the year closed, and receipts
   * up by $85,715.48 — so "the fiscal year ended" is not "the figures are
   * final". A tree must reconcile against ITS OWN statement; anything else
   * fails for a reason that has nothing to do with the tree.
   *
   * ⭐ And it is why loading FY2026 does not disturb FY2025: the restatement is
   * six orders of magnitude below the figure, so the published FY2025 number
   * stands. If one of these deltas ever comes back large, that is a real event
   * — the kind the frozen-figure ledger exists to record — and not a rounding
   * difference to wave through.
   */
  const priorCol = (rows, marker) => {
    const sorted = [...rows].sort((a, b) => Number(a.src_line_nbr) - Number(b.src_line_nbr));
    const from = sorted.findIndex((r) => r.sequence_level_nbr === '1' && r.classification_desc === marker);
    const rest = marker === 'Receipts' ? sorted.slice(from, sorted.findIndex((r) => r.sequence_level_nbr === '1' && r.classification_desc === 'Net Outlays')) : sorted.slice(from);
    return Number(rest.find((r) => r.classification_desc === 'Total').prior_fytd_rcpt_outly_amt);
  };

  it('restates FY2025 outlays by $12.0M between the two statements', () => {
    const restated = priorCol(FY2026, 'Net Outlays');
    expect(restated).toBeCloseTo(7_009_985_661_849.26, 2);
    expect(restated - FY2025_OWN_OUTLAY_TOTAL).toBeCloseTo(11_994_799.96, 2);
    expect(Math.abs(restated - FY2025_OWN_OUTLAY_TOTAL) / restated).toBeLessThan(0.000_01);
  });

  it('restates FY2025 receipts by $85,715.48, and the LIVE figure still stands', () => {
    const restated = priorCol(FY2026, 'Receipts');
    const { total: asFiled } = buildReceiptsTree(FY2025);
    // 5,234,616,386,315.43 is the figure treasury.budgets publishes today.
    expect(asFiled).toBeCloseTo(5_234_616_386_315.43, 2);
    expect(restated - asFiled).toBeCloseTo(85_715.48, 2);
    expect(Math.abs(restated - asFiled) / restated).toBeLessThan(0.000_01);
  });
});

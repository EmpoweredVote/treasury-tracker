/**
 * Has a fiscal year actually ended?
 *
 * ⛔⛔ THE UNCLOSED-YEAR RULE USED TO BE ONE HARD-CODED NUMBER FOR THE WHOLE
 * FLEET — `const LAST_CLOSED_FY = 2025` in scripts/stampBudgetAxes.mjs — and a
 * number cannot answer this question, because when a fiscal year ends depends
 * on when it STARTED. On 2026-12-16:
 *
 *   start month 10 (the federal government)  FY2026 ended 2026-09-30  CLOSED
 *   start month  7 (a July–June city)        FY2026 ended 2026-06-30  CLOSED
 *   start month  1 (a calendar-year county)  FY2026 ends  2026-12-31  OPEN
 *
 * One constant marks all three the same, and it marked all three wrong: it
 * refused to stamp federal FY2026 as `actual` two and a half months after the
 * year closed, and it would have gone on refusing a June-year-end city's
 * FY2026 for another nine months.
 *
 * ⚠⚠ THE RULE ITSELF IS RIGHT AND MUST KEEP BITING. Several cities carry
 * FY2026 ADOPTED budgets; stamping one `actual` would publish a plan as a
 * result. The tests below pin both directions — what must now pass, and what
 * must still be refused.
 */
import { describe, it, expect } from 'vitest';

import { fiscalYearEndDate, hasFiscalYearClosed } from '../scripts/lib/fiscalYearClosed.mjs';

/** The day this rule was rewritten; the federal FY2026 close is 2.5 months behind it. */
const TODAY = new Date('2026-12-16T00:00:00Z');

describe('fiscalYearEndDate', () => {
  it('ends a fiscal year the month before it starts, in its own labelled year', () => {
    // A fiscal year is LABELLED by the calendar year it ENDS in, which is the
    // convention every loader in this repo writes.
    expect(fiscalYearEndDate(2026, 10)).toBe('2026-09-30'); // federal: Oct 2025 → Sep 2026
    expect(fiscalYearEndDate(2026, 7)).toBe('2026-06-30');  // Jul 2025 → Jun 2026
    expect(fiscalYearEndDate(2026, 4)).toBe('2026-03-31');
  });

  it('⭐ a January start ends in DECEMBER of the same year, not the month before it', () => {
    // The wrap-around is the one case an off-by-one gets wrong, and getting it
    // wrong would mark every calendar-year government's current year closed.
    expect(fiscalYearEndDate(2026, 1)).toBe('2026-12-31');
  });

  it('knows how long February is', () => {
    expect(fiscalYearEndDate(2024, 3)).toBe('2024-02-29'); // leap
    expect(fiscalYearEndDate(2025, 3)).toBe('2025-02-28');
  });

  it('⛔ refuses a start month outside 1–12 rather than computing nonsense', () => {
    for (const bad of [0, 13, -1, null, undefined, 7.5, '7']) {
      expect(() => fiscalYearEndDate(2026, bad)).toThrow();
    }
  });
});

describe('hasFiscalYearClosed', () => {
  it('⭐ federal FY2026 IS closed — it ended 2026-09-30', () => {
    expect(hasFiscalYearClosed(2026, 10, TODAY)).toBe(true);
  });

  it('⭐ a June-year-end FY2026 is closed too, which the old constant denied', () => {
    expect(hasFiscalYearClosed(2026, 7, TODAY)).toBe(true);
  });

  it('⛔⛔ a calendar-year FY2026 is NOT closed on 2026-12-16 — this must keep biting', () => {
    expect(hasFiscalYearClosed(2026, 1, TODAY)).toBe(false);
  });

  it('⛔ nothing in a future year is ever closed', () => {
    for (const month of [1, 7, 10]) {
      expect(hasFiscalYearClosed(2027, month, TODAY)).toBe(false);
      expect(hasFiscalYearClosed(2030, month, TODAY)).toBe(false);
    }
  });

  it('every past year is closed on every calendar', () => {
    for (const month of [1, 4, 7, 10]) {
      expect(hasFiscalYearClosed(2025, month, TODAY)).toBe(true);
      expect(hasFiscalYearClosed(1976, month, TODAY)).toBe(true);
    }
  });

  it('⚠ closes on the day AFTER the last day, never on it', () => {
    // A year is not over while its final day is still being lived.
    expect(hasFiscalYearClosed(2026, 1, new Date('2026-12-31T00:00:00Z'))).toBe(false);
    expect(hasFiscalYearClosed(2026, 1, new Date('2027-01-01T00:00:00Z'))).toBe(true);
    expect(hasFiscalYearClosed(2026, 10, new Date('2026-09-30T00:00:00Z'))).toBe(false);
    expect(hasFiscalYearClosed(2026, 10, new Date('2026-10-01T00:00:00Z'))).toBe(true);
  });

  it('⚠ treats a MISSING start month as the strictest case, not as January', () => {
    // A row with no fiscal calendar recorded must not be let through on a
    // guess. December 31 is the latest any labelled year can end, so assuming
    // it is the only assumption that cannot wave an open year past the gate.
    expect(hasFiscalYearClosed(2026, null, TODAY)).toBe(false);
    expect(hasFiscalYearClosed(2025, null, TODAY)).toBe(true);
  });
});

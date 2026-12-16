/**
 * Has a fiscal year actually ended?
 *
 * NO SHEBANG — library module under scripts/lib/.
 *
 * ⛔⛔⛔ THIS REPLACES A SINGLE HARD-CODED NUMBER THAT COULD NOT ANSWER THE
 * QUESTION. scripts/stampBudgetAxes.mjs enforces an unclosed-year rule — no row
 * may be `basis = actual` for a fiscal year that has not closed — and it did so
 * with `const LAST_CLOSED_FY = 2025` applied to every government in the fleet.
 *
 * ⚠⚠ But when a fiscal year ends depends on when it STARTED, and this database
 * stores that per row in `fiscal_year_start_month`. On 2026-12-16:
 *
 *     start month 10  (the federal government)  FY2026 ended 2026-09-30  CLOSED
 *     start month  7  (a July–June city)        FY2026 ended 2026-06-30  CLOSED
 *     start month  1  (a calendar-year county)  FY2026 ends  2026-12-31  OPEN
 *
 * One constant marks all three alike, and it marked all three wrong — it
 * refused federal FY2026 two and a half months after that year closed, and
 * would have gone on refusing a June-year-end city's FY2026 for another nine.
 *
 * ⚠ THE RULE ITSELF IS RIGHT AND MUST KEEP BITING. Several cities carry FY2026
 * ADOPTED budgets; stamping one `actual` would publish a plan as a result.
 * Making the test accurate is not the same as relaxing it, and
 * tests/fiscalYearClosed.test.mjs pins both directions.
 */

/** Days in a month, with February resolved for the year. */
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The last calendar day of a fiscal year, as `YYYY-MM-DD`.
 *
 * ⚠ A fiscal year is LABELLED by the calendar year it ENDS in — the convention
 * every loader here writes — so FY2026 starting in October began in October
 * 2025. The end month is therefore the month BEFORE the start month, in the
 * labelled year, and a January start wraps to December of that same year
 * rather than to the month before it.
 */
export function fiscalYearEndDate(fiscalYear, startMonth) {
  if (!Number.isInteger(fiscalYear)) {
    throw new Error(`fiscalYearEndDate: fiscalYear must be an integer, got ${JSON.stringify(fiscalYear)}`);
  }
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new Error(`fiscalYearEndDate: startMonth must be 1–12, got ${JSON.stringify(startMonth)}`);
  }
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const day = daysInMonth(fiscalYear, endMonth);
  return `${fiscalYear}-${String(endMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * True once a fiscal year is over.
 *
 * ⚠ A year closes on the day AFTER its last day: it is not over while its final
 * day is still being lived.
 *
 * ⚠⚠ A MISSING `startMonth` IS TREATED AS THE STRICTEST CASE, NOT AS JANUARY.
 * December 31 is the latest any labelled fiscal year can end, so assuming it is
 * the only assumption that cannot wave an open year past the gate. Defaulting
 * to a calendar year would be the same guess with a friendlier name and would
 * let a year through nine months early for a September-end government.
 */
export function hasFiscalYearClosed(fiscalYear, startMonth, today = new Date()) {
  const month = Number.isInteger(startMonth) && startMonth >= 1 && startMonth <= 12
    ? startMonth
    : 1; // unknown calendar → assume the latest possible end
  const end = fiscalYearEndDate(fiscalYear, month);
  // Lexicographic comparison is safe and exact on `YYYY-MM-DD`.
  return today.toISOString().slice(0, 10) > end;
}

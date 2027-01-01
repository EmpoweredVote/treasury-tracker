import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Guard: Allen TX's two rows are cited, dated, and the FY2026 revenue figure
 * matches the document that is now cited for it.
 *
 * ⛔ THE DEFECT. Allen was TT's thinnest North Texas entity — TWO rows, both
 * `source_url IS NULL` and `source_date IS NULL`, 2 of the fleet's remaining
 * 98 uncited. The URLs were sitting in `treasury.data_sources` the whole time,
 * joined to `treasury.budgets.data_source` BY NAME; the link never reached the
 * budget row.
 *
 * ⛔⛔ AND READING THE DOCUMENT BEFORE CITING IT IS WHAT FOUND THE SECOND
 * DEFECT. Allen's FY2025-2026 budget, page 43, states TOTAL OPERATING REVENUES
 * = $149,915,652. TT stored $149,970,918 — $55,266 high. Two line items had
 * been read from the WRONG COLUMN of a four-column table, in both cases where
 * the 2025-2026 BUDGET cell held a DASH:
 *
 *     Abandoned Property Revenue   19,276 taken from the 2023-24 ACTUAL column
 *     Reimbursements               35,990 taken from the 2024-25 ORIGINAL column
 *                                  ------
 *                                  55,266 = EXACTLY the gap, nothing left over
 *
 * ⚠ Citing a document while publishing a figure it contradicts is a FALSE
 * CITATION, which is worse than no citation — so the correction is not
 * separable from the citation, and these assertions cover both together.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');

/** ⛔⛔ READ THE ONE FILE, NOT THE WHOLE HISTORY — see tests/ohioAosAsOfDate.test.mjs. */
const MARKER = 'budget p43 TOTAL OPERATING REVENUES';
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
const own = files.filter((f) => readFileSync(join(MIGRATIONS, f), 'utf8').includes(MARKER));
const text = own.length === 1 ? readFileSync(join(MIGRATIONS, own[0]), 'utf8') : '';

describe('the arithmetic the correction rests on', () => {
  // ⚠ POSITIVE CONTROL — the twelve corrected top-level values really do sum
  // to the document's own stated total. If this fails, the migration's FENCE 4
  // is asserting something untrue and would refuse at apply time.
  const CORRECTED = {
    'PROPERTY TAXES': 71350793,
    'SALES TAX': 33088355,
    'TRANSFERS IN': 15136302,
    'CHARGES FOR SERVICE': 10222489,
    'FRANCHISE FEES': 8025897,
    'INTEREST EARNED': 3755918,
    'LICENSES & PERMITS': 3272200,
    'FINES & FORFEITURES': 2953599,
    'INTERGOVERNMENTAL': 1748722,
    MISCELLANEOUS: 275627,
    CONTRIBUTIONS: 85750,
    REIMBURSEMENTS: 0,
  };

  it('the twelve corrected categories sum to Allen\'s published total (positive control)', () => {
    const values = Object.values(CORRECTED);
    expect(values).toHaveLength(12);
    expect(values.reduce((a, b) => a + b, 0)).toBe(149915652);
  });

  // ⛔ The whole explanation in one assertion. If the gap were not exactly the
  // two wrong-column cells, something else is wrong with the row and zeroing
  // these two would be an adjustment to taste rather than a reading.
  it('the gap is exactly the two wrong-column cells, with nothing left over', () => {
    expect(149970918 - 149915652).toBe(55266);
    expect(19276 + 35990).toBe(55266);
  });

  it('the uncorrected row would NOT have tied (negative control)', () => {
    const asStored = { ...CORRECTED, MISCELLANEOUS: 294903, REIMBURSEMENTS: 35990 };
    expect(Object.values(asStored).reduce((a, b) => a + b, 0)).toBe(149970918);
    expect(Object.values(asStored).reduce((a, b) => a + b, 0)).not.toBe(149915652);
  });
});

describe('the migration cites, dates and corrects Allen', () => {
  // ⚠ POSITIVE CONTROL — exactly one migration owns this.
  it('found exactly one migration for Allen (positive control)', () => {
    expect(own, `expected 1 Allen migration, found ${own.length}`).toHaveLength(1);
    expect(text.length).toBeGreaterThan(500);
  });

  it('cites the ACFR at the URL that was fetched, and dates it from the statement head', () => {
    expect(text).toContain(
      'https://www.cityofallen.org/Documents/Departments/Finance/Financial%20Transparency/Other%20Documents/FY%202025%20Annual%20Comprehensive%20Financial%20Report.pdf',
    );
    // ⭐ "For the Year Ended September 30, 2025" is PRINTED on ACFR p95. This
    // date is read, not derived from a fiscal calendar.
    expect(text).toMatch(/source_date = date '2025-09-30'/);
  });

  /**
   * ⛔⛔ THE PUBLISHER'S OWN URL IS DEAD (404) — Allen's transparency page has
   * moved on to FY 2026-2027. The citation is an Archive CAPTURE, and
   * `scripts/lib/waybackCitation.mjs` can only verify one whose 14-digit
   * timestamp is EXACT and whose original URL is kept BYTE-FOR-BYTE. A
   * reformatted or timestamp-less archive URL silently becomes a different
   * capture — a different document at a different moment.
   */
  it('cites the budget as an exact Archive capture, original URL byte-for-byte', () => {
    const m = /https:\/\/web\.archive\.org\/web\/(\d{14})\/(https:\/\/cms3\.revize\.com\/\S+?\.pdf)/.exec(text);
    expect(m, 'the wayback citation is missing or not in capture form').not.toBeNull();
    expect(m[1], 'the capture timestamp must be the exact one that was fetched').toBe('20261012100725');
    expect(m[2]).toBe(
      'https://cms3.revize.com/revize/allentx/Documents/Departments/Finance/Financial%20Transparency/Budget/Adopted%20Budget/FY%202025-2026%20City%20of%20Allen%20Annual%20Budget.pdf',
    );
    // ⚠ Percent-encoded spaces must survive; decoding them asks the Archive
    // about a document that does not exist.
    expect(m[2]).toContain('%20');
  });

  /**
   * ⚠ A BUDGET IS NOT AN ACTUAL. The fleet's period-end convention was
   * measured over `basis = 'actual'` rows. An adopted budget is current as of
   * the day it was presented, NOT as of a year end it has not reached — so a
   * 2026-09-30 here would be a forward-dated claim about a figure.
   */
  it('dates the adopted budget from the document, never from the fiscal year end', () => {
    expect(text).toMatch(/source_date = date '2025-09-09'/);
    expect(text).not.toMatch(/source_date = date '2026-09-30'/);
  });

  it('pins the operating figure that must not move, before AND after', () => {
    const hits = text.match(/139420726/g) || [];
    expect(hits.length, 'the operating total must be fenced on both sides of the write')
      .toBeGreaterThanOrEqual(2);
    expect(text).toMatch(/Allen operating FY2025 moved to %/);
  });

  it('refuses unless the twelve categories sum to the published total', () => {
    const m = /sum\(amount\) into v_n, v_sum[\s\S]{0,400}?if v_sum <> (\w+) then/i.exec(text);
    expect(m, 'the sum fence is missing or restructured').not.toBeNull();
    expect(text).toMatch(/if v_n <> 12 then/);
    expect(text).toContain('149915652');
  });

  // ⛔ Each correction must be scoped BY THE VALUE IT REPLACES, so re-running
  // is a no-op and a later hand correction is never overwritten.
  it('scopes every corrected cell to the exact value it replaces', () => {
    expect(text).toMatch(/name = 'Abandoned Property Revenue' and amount = 19276/);
    expect(text).toMatch(/name = 'Reimbursements' and amount = 35990/);
    expect(text).toMatch(/name = 'REIMBURSEMENTS' and amount = 35990/);
    expect(text).toMatch(/name = 'MISCELLANEOUS' and amount = 294903/);
    expect(text).toMatch(/total_budget = v_rev_new\s*\n\s*where id = v_rev_id and total_budget = v_rev_old/);
  });

  // ⚠ Allen PUBLISHES these lines with a dash. A zero is the faithful
  // transcription; deleting the row would drop a line the city prints.
  it('zeroes the two cells rather than deleting their rows', () => {
    expect(text).not.toMatch(/delete\s+from\s+treasury\.budget_categories/i);
    expect(text).not.toMatch(/delete\s+from\s+treasury\.budgets/i);
  });

  it('refuses a single stamped date across both rows', () => {
    const m = /count\(distinct source_date\) into v_n[\s\S]{0,200}?if v_n <> (\d+) then/i.exec(text);
    expect(m, 'the distinct-date fence is missing or restructured').not.toBeNull();
    expect(Number(m[1]), 'two documents from two days must carry two dates').toBe(2);
  });

  it('refuses to leave either row uncited, undated or dated in the future', () => {
    expect(text).toMatch(/source_url is null or source_date is null or source_date > current_date/);
  });

  it('names which cells carried the correction, not only the total', () => {
    expect(text).toMatch(/did not take their corrected value/);
  });
});

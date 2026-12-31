import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { periodEndFor, utahMonthFor } from '../scripts/lib/loaderFiscalCalendars.mjs';

/**
 * Guard: Transparent Utah's as-of date is the END OF THE YEAR THE FIGURE
 * COVERS, never the day the loader ran.
 *
 * ⛔ THE DEFECT THIS LOCKS OUT. The loader had
 *
 *     const fetchDate = values['source-date'] || new Date().toISOString()...
 *     p_source_date: fetchDate,
 *
 * so all 539 stored rows claimed to be current as of 2026-06-20 — FY2014
 * figures included. `source_date` means "what is this figure current to"; a
 * fetch timestamp answers a different question.
 *
 * ⚠⚠ AND A BACKFILL ALONE WOULD NOT HAVE HELD. The RPC does
 * `source_date = COALESCE(p_source_date, source_date)`, so a loader that passes
 * a NON-NULL value OVERWRITES the stored date. Utah passed one on every write,
 * so the next `--rollup --confirm` would have re-stamped every corrected row.
 * (CA GCC was the opposite case: it passed nothing, so its backfill was safe.)
 * These assertions are about the loader, because that is where it decays.
 *
 * ⛔ NOTHING HERE TOUCHES BIGQUERY, and nothing may. Utah's source is an
 * unpartitioned public BigQuery dataset billed per byte scanned; a per-entity
 * query loop cost ~$132 in a day on 2026-06-19. Tests read text and call a pure
 * function.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const UTAH_LOADER = join(HERE, '..', 'scripts', 'loadUtahTransparency.js');

describe('periodEndFor derives the last day of a fiscal year', () => {
  it('handles a calendar year (fysm 1)', () => {
    expect(periodEndFor(2024, 1)).toBe('2024-12-31');
    expect(periodEndFor(2014, 1)).toBe('2014-12-31');
  });

  // ⭐ The case a single constant gets wrong: FY2024 ends in JUNE for a Utah
  // city and in DECEMBER for a Utah county.
  it('handles a July-June year (fysm 7)', () => {
    expect(periodEndFor(2024, 7)).toBe('2024-06-30');
    expect(periodEndFor(2014, 7)).toBe('2014-06-30');
  });

  it('handles the other months the fleet uses', () => {
    expect(periodEndFor(2025, 10)).toBe('2025-09-30'); // McKinney
    expect(periodEndFor(2025, 4)).toBe('2025-03-31');
  });

  // Date arithmetic, not string arithmetic: February has to be right.
  it('lands on the real last day across a leap year', () => {
    expect(periodEndFor(2024, 3)).toBe('2024-02-29');
    expect(periodEndFor(2023, 3)).toBe('2023-02-28');
  });

  it('returns null rather than a future date', () => {
    const asIf = new Date('2024-08-01T00:00:00Z');
    expect(periodEndFor(2024, 7, asIf)).toBe('2024-06-30');
    expect(periodEndFor(2025, 7, asIf)).toBeNull();
    expect(periodEndFor(2024, 1, asIf)).toBeNull();
  });

  it('refuses a month it cannot interpret', () => {
    expect(() => periodEndFor(2024, 0)).toThrow(/month 1-12/);
    expect(() => periodEndFor(2024, 13)).toThrow(/month 1-12/);
    expect(() => periodEndFor('nope', 7)).toThrow(/integer fiscal year/);
  });

  // ⚠ POSITIVE CONTROL — the two Utah calendars really are 7 and 1, from the
  // module that owns the statutes. If utahMonthFor changed, the expectations
  // above would be checking a calendar Utah does not use.
  it('matches the calendars utahMonthFor assigns (positive control)', () => {
    expect(utahMonthFor({ entity_type: 'city' })).toBe(7);
    expect(utahMonthFor({ entity_type: 'county' })).toBe(1);
    expect(periodEndFor(2024, utahMonthFor({ entity_type: 'city' }))).toBe('2024-06-30');
    expect(periodEndFor(2024, utahMonthFor({ entity_type: 'county' }))).toBe('2024-12-31');
  });
});

describe('the Utah loader no longer stamps the run date', () => {
  const src = readFileSync(UTAH_LOADER, 'utf8');

  it('read the loader and it still calls the RPC (positive control)', () => {
    expect(src.length).toBeGreaterThan(1000);
    expect(src).toMatch(/rpc\('treasury_sync_city_budget'/);
  });

  // ⛔ The exact line that caused it. `new Date()` must not reach source_date.
  it('has no fetch-date default', () => {
    expect(src).not.toMatch(/const fetchDate/);
    expect(src).not.toMatch(/p_source_date:\s*fetchDate/);
    expect(src).not.toMatch(/source-date'\]\s*\|\|\s*new Date\(\)/);
  });

  it('derives the period end at every write', () => {
    const calls = src.match(/p_source_date:[\s\S]{0,160}?periodEndFor\([^)]*utahMonthFor/g) || [];
    expect(calls.length, 'both RPC call sites must derive the date').toBe(2);
  });

  // The CLI override stays — a publisher that states its own date should win —
  // but it must be an override, not a default.
  it('keeps --source-date as an explicit override only', () => {
    expect(src).toMatch(/sourceDateOverride\s*=\s*values\['source-date'\]\s*\|\|\s*undefined/);
    expect(src).toMatch(/p_source_date:\s*sourceDateOverride/);
  });
});

describe('the migration corrects the stored rows', () => {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const text = files.map((f) => readFileSync(join(MIGRATIONS, f), 'utf8')).join('\n');

  it('replaces the fetch timestamp with a per-row period end', () => {
    expect(text).toMatch(/Transparent Utah/);
    expect(text).toMatch(/v_fetched constant date := date '2026-06-20'/);
    // ⚠ fiscal_year is BIGINT — make_date needs the cast or it dies at 42883.
    expect(text).toMatch(/make_date\(fiscal_year::int, 1, 1\)/);
    expect(text).toMatch(/make_date\(\(fiscal_year - 1\)::int, fiscal_year_start_month::int, 1\)/);
    expect(text).toMatch(/interval '1 year' - interval '1 day'/);
  });

  // ⭐ A correction that left ONE date would be the same defect with a new
  // number, so the migration refuses that outcome.
  //
  // ⛔ PIN THE COMPARISON, NOT THE MESSAGE. The first version of this asserted
  // only that the error text existed; relaxing the threshold to `< 0` disabled
  // the fence entirely and this test still passed. A message is not a check —
  // the same lesson as the cursor-resume guard in PR #527.
  it('refuses to leave a single date across the family', () => {
    const m = /select count\(distinct source_date\) into v_bad[\s\S]{0,200}?if v_bad < (\d+) then/i.exec(text);
    expect(m, 'the distinct-date fence is missing or restructured').not.toBeNull();
    expect(Number(m[1]), 'the threshold must still demand one date per year per calendar')
      .toBeGreaterThanOrEqual(20);
    expect(text).toMatch(/only % distinct source_date value\(s\)/);
  });

  it('proves no figure moved', () => {
    expect(text).toMatch(/Transparent Utah total moved/);
    expect(text).toMatch(/Transparent Utah row count moved/);
  });
});

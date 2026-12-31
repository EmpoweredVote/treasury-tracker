import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gccAsOfDate, GCC_YEARS, GCC_NEWEST_YEAR } from '../scripts/loadCASalaries.js';

/**
 * Guard: the CA Government Compensation family carries an AS-OF DATE, and keeps
 * carrying one.
 *
 * ⚠⚠ WHY A STATIC GUARD ON THE CALL SITES AND NOT JUST A UNIT TEST. There are
 * THREE writers of this family — loadCASalaries.js, sweepCASalaries.js and
 * sweepOCSalaries.js — and the RPC does
 * `source_date = COALESCE(p_source_date, source_date)`. So a writer that forgets
 * the parameter does NOT erase an existing date and does NOT fail: it simply
 * ships a NEW year dateless. Nothing turns red, because `dateless` is REPORTED
 * by verifyProvenanceGate.mjs and never ratcheted (`toBaseline` records only
 * {unregisteredRows, linkless}). A unit test of the helper would pass happily
 * while two of the three callers ignored it.
 *
 * ⛔ This is the same shape as the `p_source_url` note in loadCASalaries.js:
 * all three writers must pass it, or the next load re-creates the debt the
 * migration just paid.
 *
 * ⚠ It cannot assert on a live database — the gates run on pg_cron, not CI
 * (see scripts/verifyScheduledChecks.mjs). Both halves are read as text.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'scripts');
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');

const WRITERS = ['loadCASalaries.js', 'sweepCASalaries.js', 'sweepOCSalaries.js'];

describe('gccAsOfDate derives the period end', () => {
  it('is 31 December of the year itself', () => {
    expect(gccAsOfDate(2009)).toBe('2009-12-31');
    expect(gccAsOfDate(2024)).toBe('2024-12-31');
    expect(gccAsOfDate(2025)).toBe('2025-12-31');
  });

  // ⛔ NOT the fetch date. `Transparent Utah` carries a fetch timestamp
  // (2026-06-20) on FY2014 figures; this asserts GCC cannot acquire the same
  // defect by someone "simplifying" the helper to new Date().
  it('does not return today', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const y of [2009, 2017, 2025]) {
      expect(gccAsOfDate(y)).not.toBe(today);
    }
  });

  // ⚠ A future as-of date is the one error a reader cannot spot, so the helper
  // refuses rather than guesses. GCC publishes only closed years, so this is
  // defence, not a live case.
  it('returns null rather than a future date', () => {
    const asIf = new Date('2020-06-15T00:00:00Z');
    expect(gccAsOfDate(2019, asIf)).toBe('2019-12-31');
    expect(gccAsOfDate(2020, asIf)).toBeNull();
    expect(gccAsOfDate(2021, asIf)).toBeNull();
  });

  // The boundary is the day itself, not the day after.
  it('dates a year on its own last day', () => {
    expect(gccAsOfDate(2020, new Date('2020-12-31T00:00:00Z'))).toBe('2020-12-31');
    expect(gccAsOfDate(2020, new Date('2020-12-30T23:59:59Z'))).toBeNull();
  });

  // ⚠ POSITIVE CONTROL — every year the loaders will actually ask for resolves
  // to a real date. If GCC_YEARS were empty this file would otherwise pass
  // while proving nothing.
  it('dates every year the loaders can ask for (positive control)', () => {
    expect(GCC_YEARS.length).toBeGreaterThanOrEqual(17);
    expect(GCC_NEWEST_YEAR).toBeGreaterThanOrEqual(2025);
    for (const y of GCC_YEARS) {
      expect(gccAsOfDate(y), `year ${y} has no as-of date`).toBe(`${y}-12-31`);
    }
  });
});

describe('every GCC writer passes the as-of date', () => {
  const sources = new Map(WRITERS.map((f) => [f, readFileSync(join(SCRIPTS, f), 'utf8')]));

  // ⚠ POSITIVE CONTROL — all three files were read and all three really do call
  // the RPC. A renamed or deleted writer must fail here, not silently reduce
  // this suite to checking nothing.
  it('found all three writers and their RPC calls (positive control)', () => {
    for (const [name, src] of sources) {
      expect(src.length, `${name} is empty`).toBeGreaterThan(1000);
      expect(src, `${name} does not call the RPC`).toMatch(/rpc\('treasury_sync_city_budget'/);
      expect(src, `${name} does not pass p_source_url`).toMatch(/p_source_url:\s*gccCityExportUrl\(year\)/);
    }
  });

  it.each(WRITERS)('%s passes p_source_date: gccAsOfDate(year)', (name) => {
    const src = sources.get(name);
    expect(src).toMatch(/p_source_date:\s*gccAsOfDate\(year\)/);
  });

  it.each(WRITERS.slice(1))('%s imports the helper rather than redefining it', (name) => {
    const src = sources.get(name);
    // ⛔ parseCSV and gccCityExportUrl were each duplicated across these files
    // once before (see reference_ca_gcc_publicpay_salaries); a second copy of
    // the date rule is how the three drift apart again.
    expect(src).toMatch(/import\s*\{[^}]*gccAsOfDate[^}]*\}\s*from\s*'\.\/loadCASalaries\.js'/s);
    expect(src).not.toMatch(/function\s+gccAsOfDate/);
  });
});

describe('the backfill migration dates the family by period end', () => {
  /**
   * ⛔⛔ READ THE ONE FILE, NOT THE WHOLE HISTORY. This block used to run against
   * every migration concatenated. Once a SECOND as-of migration landed (MN OSA,
   * which also contains `set source_date = make_date(fiscal_year::int, ...)`),
   * replacing THIS file's derivation with a constant still matched — the
   * sibling satisfied the test. Caught by mutation, 2026-12-30.
   * ▶ A guard that reads a corpus proves something exists SOMEWHERE, which is
   * rarely the claim being made.
   */
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  // ⚠ The SOURCE NAME is not a unique marker — 20261113140000_ma_and_ca_citations
  // names it too. Key on this migration's own fence message instead.
  const own = files.filter((f) => readFileSync(join(MIGRATIONS, f), 'utf8')
    .includes('CA GCC family holds % row(s), expected 8165'));
  const text = own.length === 1 ? readFileSync(join(MIGRATIONS, own[0]), 'utf8') : '';

  it('found exactly one migration for this family (positive control)', () => {
    expect(own, `expected 1 CA GCC as-of migration, found ${own.length}`).toHaveLength(1);
    expect(text.length).toBeGreaterThan(500);
  });

  // ⚠ `fiscal_year` is BIGINT, and `make_date` takes integers — without the
  // cast the migration dies at apply time with 42883. A static text guard
  // cannot see that; the dry run against production is what caught it, and the
  // cast is pinned here so nobody "tidies" it away.
  it('derives Dec 31 of each row\'s own fiscal year, not a constant', () => {
    expect(text).toMatch(/set source_date = make_date\(fiscal_year::int, 12, 31\)/i);
  });

  // ⛔ Scoped to NULL so it never overwrites a date corrected by hand, and so
  // re-running the file is a no-op that still proves the end state.
  it('only fills a NULL date', () => {
    const m = /update treasury\.budgets[\s\S]*?;/i.exec(text.slice(text.indexOf('make_date(fiscal_year::int, 12, 31)') - 400));
    expect(m, 'could not read the UPDATE').not.toBeNull();
    expect(m[0]).toMatch(/and source_date is null/i);
  });

  it('refuses a future date and proves no figure moved', () => {
    expect(text).toMatch(/source_date > current_date/i);
    expect(text).toMatch(/CA GCC total moved/i);
    expect(text).toMatch(/CA GCC row count moved/i);
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { periodEndFor, monthForSource } from '../scripts/lib/loaderFiscalCalendars.mjs';

/**
 * Guard: Minnesota OSA's as-of date is the end of the year the figure covers,
 * never the day the loader ran.
 *
 * ⛔ THE DEFECT. All 21,794 stored rows carried `source_date = 2026-06-27` —
 * FY2012 figures included — because THREE writers defaulted to the current
 * date: `loadMNOSA.js` twice (the importEntity options default and the CLI
 * flag) and `loadMNOSABatch.js` once. 40x the size of the same defect in
 * Transparent Utah (PR #535).
 *
 * ⚠⚠ AND A BACKFILL ALONE WOULD NOT HOLD. The RPC does
 * `source_date = COALESCE(p_source_date, source_date)`, so a loader passing a
 * NON-NULL value OVERWRITES the stored date — the next batch run would
 * re-stamp every corrected row. These assertions are about the loaders,
 * because that is where it decays.
 *
 * ⚠ PERIOD END IS NOT A FLEET-WIDE RULE. Over a 1% sample of the dated fleet,
 * salaries use it 111/111 but operating and revenue only ~6% — most cite a
 * document or dataset date. This family qualifies because it is a final annual
 * report of a CLOSED calendar year, exactly like `Wisconsin DOR ...`, which is
 * already dated at period end. Do not generalise from this file.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'scripts');
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const MN_SOURCE = 'Minnesota Office of the State Auditor City/County Finances Report';
const WRITERS = ['loadMNOSA.js', 'loadMNOSABatch.js'];

describe('the Minnesota calendar gives 31 December', () => {
  // ⚠ POSITIVE CONTROL — the month comes from the module that holds the
  // statute (Minn. Stat. § 471.696; the County report is "For the Year Ended
  // December 31"), not from this test.
  it('resolves to the January calendar (positive control)', () => {
    expect(monthForSource(MN_SOURCE)).toBe(1);
  });

  it('dates every loaded fiscal year at its own year end', () => {
    for (const fy of [2012, 2017, 2020, 2023]) {
      expect(periodEndFor(fy, monthForSource(MN_SOURCE))).toBe(`${fy}-12-31`);
    }
  });

  it('does not return today', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const fy of [2012, 2023]) {
      expect(periodEndFor(fy, monthForSource(MN_SOURCE))).not.toBe(today);
    }
  });
});

describe('no Minnesota writer stamps the run date', () => {
  const sources = new Map(WRITERS.map((f) => [f, readFileSync(join(SCRIPTS, f), 'utf8')]));

  it('read both writers (positive control)', () => {
    for (const [name, src] of sources) {
      expect(src.length, `${name} is empty`).toBeGreaterThan(1000);
    }
    expect(sources.get('loadMNOSA.js')).toMatch(/rpc\('treasury_sync_city_budget'/);
    expect(sources.get('loadMNOSABatch.js')).toMatch(/importEntity/);
  });

  // ⛔ The exact shape that caused it. `new Date()` must not reach source_date
  // in either file, by any route.
  it.each(WRITERS)('%s has no fetch-date default', (name) => {
    const src = sources.get(name);
    expect(src).not.toMatch(/sourceDate\s*=\s*new Date\(\)/);
    expect(src).not.toMatch(/source-date'\]\s*\|\|\s*new Date\(\)/);
  });

  it('derives the period end from the fiscal year and the calendar authority', () => {
    const src = sources.get('loadMNOSA.js');
    expect(src).toMatch(
      /resolvedSourceDate\s*=\s*sourceDate\s*\|\|\s*periodEndFor\(fiscalYear,\s*monthForSource\(DATA_SOURCE_NAME\)\)/,
    );
    // ⛔ And the derived value must be what actually reaches the RPC — both
    // datasets. Passing `sourceDate` here would silently restore the defect.
    const calls = src.match(/importDataset\([^)]*sourceUrl,\s*resolvedSourceDate\)/g) || [];
    expect(calls.length, 'both operating and revenue must send the derived date').toBe(2);
  });

  it('keeps --source-date as an explicit override only', () => {
    const src = sources.get('loadMNOSA.js');
    expect(src).toMatch(/const sourceDate = values\['source-date'\] \|\| undefined;/);
    expect(sources.get('loadMNOSABatch.js')).toMatch(/sourceDate = undefined,/);
  });
});

describe('the migration corrects the stored rows', () => {
  /**
   * ⛔⛔ READ THE ONE FILE, NOT THE WHOLE HISTORY. These assertions used to run
   * against every migration concatenated, and that is NOT a guard: three
   * as-of migrations now share the line `set source_date = make_date(...)`,
   * so replacing THIS one's derivation with a constant still matched — the
   * sibling file satisfied the test. Caught by mutation, 2026-12-30.
   * ▶ A guard that reads a corpus proves something exists SOMEWHERE, which is
   * rarely the claim being made.
   */
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const own = files.filter((f) => readFileSync(join(MIGRATIONS, f), 'utf8')
    .includes("v_fetched constant date := date '2026-06-27'"));
  const text = own.length === 1 ? readFileSync(join(MIGRATIONS, own[0]), 'utf8') : '';

  // ⚠ POSITIVE CONTROL — exactly one migration owns this correction. Zero means
  // it was deleted; more than one means two files are fighting over the family.
  it('found exactly one migration for this family (positive control)', () => {
    expect(own, `expected 1 Minnesota OSA as-of migration, found ${own.length}`).toHaveLength(1);
    expect(text.length).toBeGreaterThan(500);
  });

  it('replaces the fetch timestamp with a per-year period end', () => {
    expect(text).toMatch(/Minnesota Office of the State Auditor City\/County Finances Report/);
    // ⚠ fiscal_year is BIGINT — make_date needs the cast or it dies at 42883.
    expect(text).toMatch(/set source_date = make_date\(fiscal_year::int, 12, 31\)/);
  });

  it('only touches rows that still hold the fetch timestamp', () => {
    const m = /update treasury\.budgets[\s\S]*?;/i.exec(text);
    expect(m, 'could not read the UPDATE').not.toBeNull();
    expect(m[0]).toMatch(/and source_date = v_fetched/i);
  });

  // ⛔ PIN THE COMPARISON, NOT THE MESSAGE — in PR #535 a threshold relaxed to
  // `< 0` disabled this exact fence while a message-only assertion still
  // passed. A message is not a check.
  it('refuses to leave a single date across the family', () => {
    const m = /select count\(distinct source_date\) into v_bad[\s\S]{0,200}?if v_bad < (\d+) then/i
      .exec(text);
    expect(m, 'the distinct-date fence is missing or restructured').not.toBeNull();
    expect(Number(m[1]), 'the threshold must still demand one date per fiscal year')
      .toBeGreaterThanOrEqual(12);
  });

  it('proves no figure moved and refuses a future date', () => {
    expect(text).toMatch(/Minnesota OSA total moved/);
    expect(text).toMatch(/Minnesota OSA row count moved/);
    expect(text).toMatch(/Minnesota OSA row\(s\) are undated, misdated, or dated in the future/);
  });
});

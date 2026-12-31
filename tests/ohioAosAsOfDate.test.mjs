import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { periodEndFor, ohioMonthFor } from '../scripts/lib/loaderFiscalCalendars.mjs';

/**
 * Guard: Ohio AOS's as-of date is the end of the period the figure covers,
 * never the day the loader ran — AND Cincinnati keeps its own calendar.
 *
 * ⛔ THE DEFECT. All 6,616 stored rows carried one of three load days
 * (2026-06-25, 2026-08-29, 2026-11-03), FY2016 figures included, because THREE
 * writers defaulted to the current date: `loadOhioAOS.js` twice (the importCity
 * options default and the CLI flag) and `loadOhioAOSBatch.js` once.
 *
 * ⚠⚠ AND A BACKFILL ALONE WOULD NOT HOLD. The RPC does
 * `source_date = COALESCE(p_source_date, source_date)`, so a loader passing a
 * NON-NULL value OVERWRITES the stored date — the next batch run would re-stamp
 * every corrected row. These assertions are about the loaders, because that is
 * where it decays.
 *
 * ⚠⚠ TWO CALENDARS. Ohio Rev. Code § 9.34 puts every political subdivision on
 * the calendar year EXCEPT school districts and the city of Cincinnati, which
 * runs July–June and IS in this data (20 rows, FY2016–2025). A flat 31 December
 * would be right 6,596 times and wrong on Ohio's third-largest city, so every
 * assertion below that touches the date also touches the exception.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, '..', 'scripts');
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const WRITERS = ['loadOhioAOS.js', 'loadOhioAOSBatch.js'];

describe('the Ohio calendars give two different period ends', () => {
  // ⚠ POSITIVE CONTROL — the months come from the module that holds the
  // statute, not from this test, and the two really are different.
  it('resolves § 9.34 to January for everyone and July for Cincinnati (positive control)', () => {
    expect(ohioMonthFor({ name: 'Columbus', state: 'OH' })).toBe(1);
    expect(ohioMonthFor({ name: 'Cleveland', state: 'OH' })).toBe(1);
    expect(ohioMonthFor({ name: 'Cincinnati', state: 'OH' })).toBe(7);
  });

  it('dates a calendar-year entity on 31 December of its own fiscal year', () => {
    for (const fy of [2016, 2020, 2025]) {
      expect(periodEndFor(fy, ohioMonthFor({ name: 'Columbus', state: 'OH' })))
        .toBe(`${fy}-12-31`);
    }
  });

  // ⛔ The whole reason this family cannot take a constant.
  it('dates Cincinnati on 30 June of its own fiscal year', () => {
    for (const fy of [2016, 2020, 2025]) {
      expect(periodEndFor(fy, ohioMonthFor({ name: 'Cincinnati', state: 'OH' })))
        .toBe(`${fy}-06-30`);
    }
  });

  it('does not return today', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const name of ['Columbus', 'Cincinnati']) {
      expect(periodEndFor(2016, ohioMonthFor({ name, state: 'OH' }))).not.toBe(today);
    }
  });
});

describe('no Ohio writer stamps the run date', () => {
  const sources = new Map(WRITERS.map((f) => [f, readFileSync(join(SCRIPTS, f), 'utf8')]));

  it('read both writers (positive control)', () => {
    for (const [name, src] of sources) {
      expect(src.length, `${name} is empty`).toBeGreaterThan(1000);
    }
    expect(sources.get('loadOhioAOS.js')).toMatch(/rpc\('treasury_sync_city_budget'/);
    expect(sources.get('loadOhioAOSBatch.js')).toMatch(/importCity/);
  });

  // ⛔ The exact shape that caused it. `new Date()` must not reach source_date
  // in either file, by any route.
  it.each(WRITERS)('%s has no fetch-date default', (name) => {
    const src = sources.get(name);
    expect(src).not.toMatch(/sourceDate\s*=\s*new Date\(\)/);
    expect(src).not.toMatch(/source-date'\]\s*\|\|\s*new Date\(\)/);
  });

  it('derives the period end from the fiscal year and the entity\'s own calendar', () => {
    const src = sources.get('loadOhioAOS.js');
    expect(src).toMatch(
      /const\s+resolvedSourceDate\s*=\s*sourceDate\s*\|\|\s*periodEndFor\(fiscalYear,\s*fiscalYearStartMonth\)/,
    );
    // ⛔ And the derived value must be what actually reaches the RPC. Passing
    // `sourceDate` here would silently restore the defect.
    expect(src).toMatch(/p_source_date:\s*resolvedSourceDate,/);
    expect(src).not.toMatch(/p_source_date:\s*sourceDate,/);
  });

  /**
   * ⛔⛔ THE DATE AND THE MONTH MUST COME FROM ONE CALL. If the RPC's
   * `p_fiscal_year_start_month` were computed separately from the month the
   * date is derived from, the two could disagree and Cincinnati would get a
   * December date beside a July calendar — the one error no reader can see,
   * because both halves look individually right.
   */
  it('reads the Ohio calendar exactly once, and sends that same value to the RPC', () => {
    const src = sources.get('loadOhioAOS.js');
    const reads = src.match(/ohioMonthFor\(\{\s*name:\s*entityName,\s*state:\s*'OH'\s*\}\)/g) || [];
    expect(reads.length, 'the entity calendar must be read once, not once per use').toBe(1);
    expect(src).toMatch(/const\s+fiscalYearStartMonth\s*=\s*ohioMonthFor\(\{\s*name:\s*entityName/);
    expect(src).toMatch(/p_fiscal_year_start_month:\s*fiscalYearStartMonth,/);
  });

  it('keeps --source-date as an explicit override only', () => {
    expect(sources.get('loadOhioAOS.js')).toMatch(/const sourceDate = values\['source-date'\] \|\| undefined;/);
    expect(sources.get('loadOhioAOSBatch.js')).toMatch(/sourceDate = undefined,/);
    expect(sources.get('loadOhioAOS.js')).toMatch(/sourceDate = undefined,/);
  });
});

describe('the migration corrects the stored rows', () => {
  /**
   * ⛔⛔ READ THE ONE FILE, NOT THE WHOLE HISTORY. Four as-of migrations now
   * share the same `set source_date = ...` shapes, so assertions run against
   * every migration concatenated prove only that SOMETHING somewhere contains
   * the line — a sibling file satisfies the test while this one is gutted.
   * Caught by mutation on PR #536, 2026-12-30.
   */
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  const own = files.filter((f) => readFileSync(join(MIGRATIONS, f), 'utf8')
    .includes('Ohio AOS holds % row(s), expected 6616'));
  const text = own.length === 1 ? readFileSync(join(MIGRATIONS, own[0]), 'utf8') : '';

  // ⚠ POSITIVE CONTROL — exactly one migration owns this correction. Zero means
  // it was deleted; more than one means two files are fighting over the family.
  it('found exactly one migration for this family (positive control)', () => {
    expect(own, `expected 1 Ohio AOS as-of migration, found ${own.length}`).toHaveLength(1);
    expect(text.length).toBeGreaterThan(500);
  });

  // ⚠ fiscal_year is BIGINT — make_date needs the cast or the migration dies at
  // apply time with 42883, which no static guard can see (PR #534).
  it('derives each row\'s own period end from its own calendar, not a constant', () => {
    expect(text).toMatch(/case when fiscal_year_start_month = 1/);
    expect(text).toMatch(/make_date\(fiscal_year::int, 1, 1\)/);
    expect(text).toMatch(/make_date\(\(fiscal_year - 1\)::int, fiscal_year_start_month::int, 1\)/);
    expect(text).toMatch(/\+ interval '1 year' - interval '1 day'/);
    // ⛔ A flat December would be wrong for Cincinnati and is how this decays.
    expect(text).not.toMatch(/set source_date = make_date\(fiscal_year::int, 12, 31\)/);
  });

  it('only touches rows that still hold one of the three fetch timestamps', () => {
    const m = /update treasury\.budgets[\s\S]*?;/i.exec(text);
    expect(m, 'could not read the UPDATE').not.toBeNull();
    expect(m[0]).toMatch(/and source_date = any \(v_fetched\)/i);
    for (const d of ['2026-06-25', '2026-08-29', '2026-11-03']) {
      expect(text, `fetch date ${d} is not in the scope array`).toContain(d);
    }
  });

  /**
   * ⛔ PIN THE COMPARISON, NOT THE MESSAGE — in PR #535 a threshold relaxed to
   * `< 0` disabled a fence while a message-only assertion still passed.
   * A message is not a check.
   */
  it('refuses unless Cincinnati landed on 30 June', () => {
    const m = /extract\(month from source_date\) = 6[\s\S]{0,300}?if v_june <> (\d+) then/i.exec(text);
    expect(m, 'the Cincinnati fence is missing or restructured').not.toBeNull();
    expect(Number(m[1]), 'the fence must still demand all 20 Cincinnati rows').toBe(20);
  });

  it('refuses unless every calendar-year row landed on 31 December', () => {
    expect(text).toMatch(
      /fiscal_year_start_month = 1\s*\n\s*and \(extract\(month from source_date\) <> 12 or extract\(day from source_date\) <> 31\)/,
    );
  });

  it('refuses to leave one date per calendar', () => {
    const m = /select count\(distinct source_date\) into v_bad[\s\S]{0,200}?if v_bad < (\d+) then/i
      .exec(text);
    expect(m, 'the distinct-date fence is missing or restructured').not.toBeNull();
    expect(Number(m[1]), 'ten fiscal years on two calendars is 20 values')
      .toBeGreaterThanOrEqual(20);
  });

  it('refuses a third calendar', () => {
    expect(text).toMatch(/fiscal_year_start_month not in \(1, 7\)/);
    expect(text).toMatch(/m\.name <> 'Cincinnati'/);
  });

  it('proves no figure moved and refuses a future date', () => {
    expect(text).toMatch(/source_date > current_date/);
    expect(text).toMatch(/Ohio AOS total moved/);
    expect(text).toMatch(/Ohio AOS row count moved/);
  });
});

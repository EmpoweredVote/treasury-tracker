import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OBJECT_ID,
  withObjectId,
  assertArcgisPagedReadIsWhole,
} from '../scripts/lib/arcgisPagedRead.mjs';

/**
 * THE THIRD TRANSPORT.
 *
 * `tests/pagedReadOrdering.test.mjs` defends PostgREST (`.range()`),
 * `tests/socrataOffsetOrdering.test.mjs` defends Socrata (`$offset`), and that
 * file ends by naming what it does NOT cover: ArcGIS `resultOffset` over
 * `orderByFields`, "the same fault in another transport". This is that guard.
 *
 * ⚠⚠ WHAT IS DIFFERENT HERE, AND WHY THE RULE IS DIFFERENT TOO.
 *
 * On Socrata the fix was the ORDER: page by `:id` or the publisher may hand
 * back page N and page N+1 ordered differently. On this ArcGIS service the
 * order is already total, measured 2026-12-28 — handed `orderByFields=Year`,
 * where all 111,819 rows of FY2024 tie, it still returned every row exactly
 * once and in ascending OBJECTID. The service appends its own `uniqueIdField`
 * to the sort.
 *
 * So the defect worth guarding is not a missing order. It is that the loader
 * SELECTED NO ID, and therefore could not have noticed if that behaviour ever
 * changed: the row count would still match `returnCountOnly`, the load would
 * still log success, and the total would be plausible and wrong. A read whose
 * correctness rests on an undocumented server-side tie-break, with nothing
 * checking it, is the same unwitnessed shape that hid occurrence #7 for months
 * of green cron runs.
 *
 * The invariant: an ArcGIS read that pages by `resultOffset` must ask for
 * OBJECTID and must assert that the ids it got back are distinct.
 */
describe('every ArcGIS resultOffset read carries its own witness', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));

  /**
   * Every file that could page an ArcGIS layer. Derived, not hard-coded.
   *
   * ⚠ Keyed on the SHAPE (`resultOffset`), never on a file name or a cursor
   * variable's spelling — `pagedReadOrdering.test.mjs` carries the scar from
   * having been keyed on the name `from`, which made a whole unordered pager
   * invisible rather than exempt.
   */
  function arcgisFiles() {
    const out = [];
    const dirs = [['scripts'], ['scripts', 'lib']];
    const fnDir = path.join(root, 'supabase', 'functions');
    if (existsSync(fnDir)) {
      for (const d of readdirSync(fnDir, { withFileTypes: true })) {
        if (d.isDirectory()) dirs.push(['supabase', 'functions', d.name]);
      }
    }
    for (const dir of dirs) {
      const d = path.join(root, ...dir);
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d)) {
        if (!/\.(mjs|js|ts)$/.test(f)) continue;
        const raw = readFileSync(path.join(d, f), 'utf8');
        // ⚠ Strip comments FIRST. This very file names OBJECTID a dozen times
        // in prose; a comment must never stand in for the code that sends it.
        const src = raw.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        if (!/resultOffset/.test(src)) continue;
        out.push({ rel: [...dir, f].join('/'), src });
      }
    }
    return out;
  }

  /** Does this source actually ASK the service for the object id? */
  const requestsObjectId = (src) => /withObjectId\s*\(/.test(src) || /(['"`])OBJECTID\1/.test(src);

  /** Does it check what came back? */
  const assertsWholeness = (src) => /assertArcgisPagedReadIsWhole\s*\(/.test(src);

  // ⚠ EXPLICIT TIMEOUTS: these walk the source tree, so their duration tracks
  // disk contention, not the code under test. Same reason as the sibling files.
  it('finds the ArcGIS pagers at all, so nothing here can pass vacuously', () => {
    const files = arcgisFiles();
    expect(files.length).toBeGreaterThan(0);
    expect(files.map((f) => f.rel)).toContain('scripts/loadLACountySalaries.js');
  }, 30_000);

  it('every resultOffset reader asks for OBJECTID in its outFields', () => {
    const offenders = arcgisFiles()
      .filter(({ src }) => !requestsObjectId(src))
      .map(({ rel }) => `${rel}: pages with resultOffset but never selects ${OBJECT_ID}`);
    expect(offenders, `unwitnessed ArcGIS reads: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  it('every resultOffset reader asserts the read is whole', () => {
    const offenders = arcgisFiles()
      .filter(({ src }) => !assertsWholeness(src))
      .map(({ rel }) => `${rel}: no assertArcgisPagedReadIsWhole on the paged read`);
    expect(offenders, `unchecked ArcGIS reads: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  /**
   * ⚠⚠ AND THE SCANNER MUST FAIL ON THE REAL DEFECT, not merely pass on the
   * fix. This is the loader's field list exactly as it stood before this
   * change: ten payload columns, no id, nothing to check.
   */
  it('rejects the outFields list this loader actually shipped', () => {
    const shipped = [
      "    outFields: [",
      "      'Department', 'Position_Title',",
      "      'Base_Earnings', 'Overtime_Earnings', 'Other_Earnings',",
      "      'Total_Earnings', 'Total_Benefits', 'Total_Compensation',",
      "      'Employee_Last_Name', 'Employee_First_Name',",
      "    ].join(','),",
      "    resultOffset: String(offset),",
      "    orderByFields: 'Department,Position_Title',",
    ].join('\n');
    expect(requestsObjectId(shipped)).toBe(false);
    expect(assertsWholeness(shipped)).toBe(false);
  }, 30_000);
});

describe('withObjectId', () => {
  it('adds the id when the caller forgot it', () => {
    expect(withObjectId(['Department', 'Total_Compensation']))
      .toEqual([OBJECT_ID, 'Department', 'Total_Compensation']);
  });

  it('does not add it twice', () => {
    expect(withObjectId(['OBJECTID', 'Department'])).toEqual(['OBJECTID', 'Department']);
  });

  it('takes a comma string as well as a list, and trims', () => {
    expect(withObjectId('Department, Total_Compensation'))
      .toEqual([OBJECT_ID, 'Department', 'Total_Compensation']);
  });
});

describe('assertArcgisPagedReadIsWhole', () => {
  const rows = (ids) => ids.map((id) => ({ OBJECTID: id, Total_Compensation: 1 }));

  it('passes a whole read', () => {
    expect(() => assertArcgisPagedReadIsWhole('FY2024', rows([1, 2, 3, 4]), 4)).not.toThrow();
  });

  /**
   * ⭐ THE CASE THE ROW COUNT CANNOT SEE. Four rows read, four rows expected,
   * and the publisher's count agrees — but row 2 came back twice and row 4
   * never came back at all. Every count in sight is right.
   */
  it('refuses a read whose pages overlap, though the count is exactly right', () => {
    const overlapping = rows([1, 2, 2, 3]);
    expect(overlapping.length).toBe(4); // the count agrees with the publisher
    expect(() => assertArcgisPagedReadIsWhole('FY2024', overlapping, 4))
      .toThrow(/only 3 distinct OBJECTID values/);
    expect(() => assertArcgisPagedReadIsWhole('FY2024', overlapping, 4))
      .toThrow(/1 row\(s\) were read twice/);
  });

  it('refuses rows that carry no OBJECTID at all', () => {
    const blind = [{ Total_Compensation: 1 }, { Total_Compensation: 2 }];
    expect(() => assertArcgisPagedReadIsWhole('FY2024', blind, 2))
      .toThrow(/came back with no OBJECTID/);
  });

  it('refuses a loop that stopped short of the published count', () => {
    expect(() => assertArcgisPagedReadIsWhole('FY2024', rows([1, 2, 3]), 111819))
      .toThrow(/publisher counts 111,819 rows but the paged read returned 3/);
  });

  it('does not exempt a single-page read', () => {
    expect(() => assertArcgisPagedReadIsWhole('FY2024', rows([7, 7]), 2))
      .toThrow(/read twice/);
  });

  it('skips the count comparison when no count was taken', () => {
    expect(() => assertArcgisPagedReadIsWhole('FY2024', rows([1, 2]), undefined)).not.toThrow();
  });
});

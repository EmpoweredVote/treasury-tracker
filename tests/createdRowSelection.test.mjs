import { describe, it, expect } from 'vitest';
import { appendIds, rowKey, selectCreatedRows, summarizeIdSelection } from '../scripts/lib/createdRowSelection.mjs';

/**
 * ⭐⭐ WHY `--fy` EXISTS. `--match` keys on `name, state :: data_source`, which
 * carries NO fiscal year, so it cannot express a load that EXTENDS an existing
 * series by one year — the entity and the source are already there for every
 * prior year.
 *
 * Measured on the live database 2026-10-31, sizing the CA FY2025 fleet load:
 *
 *   CA State Controller - Expenditures          10,453 rows,  10,425 FROZEN
 *   CA State Controller - Revenues              10,453 rows,  10,437 FROZEN
 *   CA State Controller - County Expenditures    1,188 rows,   1,188 FROZEN
 *   CA State Controller - County Revenues        1,188 rows,   1,188 FROZEN
 *
 * So `--match "CA State Controller - Expenditures"` selects ~10,900 rows
 * against a deficit of ~1,080 and refuses, correctly. `--ids` is the only
 * other selector and the loader never emits ids — the RPC returns
 * `rows_inserted`, not the row id — and 1,080 ids is ~39 KB of argv.
 *
 * ⚠ `--fy` NARROWS, it never widens. It is a filter on `--match` only, so it
 * cannot select a row no match already selected.
 */
const rows = [
  { id: 'a', name: 'Modesto', state: 'CA', data_source: 'CA State Controller - Expenditures', fiscal_year: 2024 },
  { id: 'b', name: 'Modesto', state: 'CA', data_source: 'CA State Controller - Expenditures', fiscal_year: 2025 },
  { id: 'c', name: 'Fresno', state: 'CA', data_source: 'CA State Controller - Revenues', fiscal_year: 2025 },
  { id: 'd', name: 'Fresno', state: 'CA', data_source: 'CA State Controller - Revenues', fiscal_year: 2024 },
  { id: 'e', name: 'Dover', state: 'DE', data_source: 'Somewhere Else', fiscal_year: 2025 },
];

describe('rowKey', () => {
  it('is the key --match substrings are tested against', () => {
    expect(rowKey(rows[0])).toBe('Modesto, CA :: CA State Controller - Expenditures');
  });
});

describe('selectCreatedRows', () => {
  it('selects by match substring when no year is given', () => {
    const out = selectCreatedRows({ rows, matches: ['CA State Controller'], ids: [], fiscalYears: [] });
    expect(out.selected.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(out.perMatch).toEqual([{ match: 'CA State Controller', count: 4 }]);
  });

  // ⭐ THE WHOLE POINT: one year of an existing series, which no substring can isolate.
  it('narrows every match to the given fiscal year', () => {
    const out = selectCreatedRows({ rows, matches: ['CA State Controller'], ids: [], fiscalYears: [2025] });
    expect(out.selected.map((r) => r.id)).toEqual(['b', 'c']);
    expect(out.perMatch).toEqual([{ match: 'CA State Controller', count: 2 }]);
  });

  // ⚠ The per-match count must report what the YEAR FILTER left, not what the
  // substring hit. Reporting the wider number would hide an over-broad match
  // inside a total that happens to reconcile — the thing this tool exists to
  // prevent.
  it('reports each match at its post-filter width', () => {
    const out = selectCreatedRows({
      rows, matches: ['Expenditures', 'Revenues'], ids: [], fiscalYears: [2025],
    });
    expect(out.perMatch).toEqual([
      { match: 'Expenditures', count: 1 },
      { match: 'Revenues', count: 1 },
    ]);
    expect(out.selected.map((r) => r.id)).toEqual(['b', 'c']);
  });

  it('accepts several years', () => {
    const out = selectCreatedRows({ rows, matches: ['CA State Controller'], ids: [], fiscalYears: [2024, 2025] });
    expect(out.selected).toHaveLength(4);
  });

  // ⚠⚠ A ROW WITH NO FISCAL YEAR IS NOT A ROW OF EVERY YEAR. The four
  // Virginia APA rows that blocked the LA registration on 2026-10-31 all
  // carried NULL on their own axes; a filter that waves those through files
  // somebody else's rows under your milestone.
  it('never matches a year filter on a row with no fiscal year', () => {
    const withNull = [...rows, { id: 'z', name: 'Nowhere', state: 'VA', data_source: 'Virginia APA Comparative Report', fiscal_year: null }];
    const out = selectCreatedRows({ rows: withNull, matches: ['Virginia APA'], ids: [], fiscalYears: [2025] });
    expect(out.selected).toEqual([]);
  });

  it('still selects a null-year row when no year filter is given', () => {
    const withNull = [...rows, { id: 'z', name: 'Nowhere', state: 'VA', data_source: 'Virginia APA Comparative Report', fiscal_year: null }];
    const out = selectCreatedRows({ rows: withNull, matches: ['Virginia APA'], ids: [], fiscalYears: [] });
    expect(out.selected.map((r) => r.id)).toEqual(['z']);
  });

  // ⚠ The DB returns a number and argv gives a string. Comparing them with ===
  // selects nothing and looks exactly like "the load wrote no rows".
  it('compares a string year from argv against a numeric column', () => {
    const out = selectCreatedRows({ rows, matches: ['CA State Controller'], ids: [], fiscalYears: ['2025'] });
    expect(out.selected.map((r) => r.id)).toEqual(['b', 'c']);
  });

  it('counts a row matched by two filters once, and says how many', () => {
    const out = selectCreatedRows({
      rows, matches: ['CA State Controller', 'Expenditures'], ids: [], fiscalYears: [2025],
    });
    expect(out.selected.map((r) => r.id)).toEqual(['b', 'c']);
    expect(out.overlap).toBe(1);
  });

  // ⚠⚠ `--fy` FILTERS MATCHES, NEVER IDS. An id names a row exactly; silently
  // dropping one because of a year filter would select fewer rows than the
  // operator named, which is the failure mode --ids was added to remove.
  it('leaves an explicitly named id alone whatever the year filter says', () => {
    const out = selectCreatedRows({ rows, matches: [], ids: ['a'], fiscalYears: [2025] });
    expect(out.selected.map((r) => r.id)).toEqual(['a']);
    expect(out.unknownIds).toEqual([]);
  });

  it('names an id that is not an unregistered row rather than dropping it', () => {
    const out = selectCreatedRows({ rows, matches: [], ids: ['a', 'nope'], fiscalYears: [] });
    expect(out.unknownIds).toEqual(['nope']);
  });

  it('selects nothing from nothing', () => {
    expect(selectCreatedRows({ rows, matches: [], ids: [], fiscalYears: [] }).selected).toEqual([]);
  });
});

/**
 * ⛔⛔ THE SPREAD-PUSH STACK BLOWUP. `registerCreatedRows.mjs --pending` read
 * every logged-unregistered row and appended its ids with
 * `idArgs.push(...loggedHere.map((r) => r.id))`. A spread call passes one
 * ARGUMENT PER ELEMENT, so the call frame grows with the load and V8 throws
 * `RangeError: Maximum call stack size exceeded` somewhere above ~125k.
 *
 * It never fired before because no single load was big enough: family A was
 * 18,884 rows. The Iowa by-fund load is ~138,300 — four datasets x three fund
 * scopes — and it died AFTER printing the full group listing, so the run looked
 * like it had worked until the last lines. Exit code was 0.
 *
 * ⚠ The threshold is a V8 implementation detail, not a documented limit: it
 * moves with stack depth and build. A load that passes today at 130k can fail
 * tomorrow in a deeper call frame. Never size an argument list by the data.
 */
describe('appendIds', () => {
  it('appends more ids than a spread call could pass as arguments', () => {
    const target = ['pre-existing'];
    const rows = Array.from({ length: 200_000 }, (_, i) => ({ id: `row-${i}` }));
    appendIds(target, rows);
    expect(target.length).toBe(200_001);
    expect(target[0]).toBe('pre-existing');
    expect(target[1]).toBe('row-0');
    expect(target[200_000]).toBe('row-199999');
  });

  it('leaves the target alone when there is nothing to append', () => {
    const target = ['a'];
    appendIds(target, []);
    expect(target).toEqual(['a']);
  });
});

/**
 * ⚠⚠ A 138,300-LINE DUMP SHOWS THE OPERATOR NOTHING. `registerCreatedRows`
 * printed one line per selected id, resolving each with `mine.find(...)` inside
 * the loop — O(n^2), about 1.9e10 comparisons for the Iowa by-fund load, and
 * an unreadable wall of output after it.
 *
 * The listing is NOT decoration: the file's own warning is that registering a
 * count without looking is how the wrong rows get filed under the wrong
 * milestone. So the check is kept and made legible — per-source totals with the
 * entity count and the year span, which is what an operator can actually
 * verify — and the per-id form stays for the small selections it was written
 * for.
 */
describe('summarizeIdSelection', () => {
  const mixed = [
    { id: 'a', name: 'AMES', state: 'IA', data_source: 'Iowa DOM Revenues — x', fiscal_year: 2019 },
    { id: 'b', name: 'ZWINGLE', state: 'IA', data_source: 'Iowa DOM Revenues — x', fiscal_year: 2025 },
    { id: 'c', name: 'AMES', state: 'IA', data_source: 'Iowa DOM Revenues — y', fiscal_year: 2021 },
    { id: 'd', name: 'AMES', state: 'IA', data_source: 'Iowa DOM Expenditures — z', fiscal_year: 2009 },
  ];

  it('groups by source with entity count and year span', () => {
    const out = summarizeIdSelection({ ids: ['a', 'b', 'c', 'd'], rows: mixed });
    expect(out).toEqual([
      { source: 'Iowa DOM Expenditures', count: 1, entities: 1, minFy: 2009, maxFy: 2009 },
      { source: 'Iowa DOM Revenues', count: 3, entities: 2, minFy: 2019, maxFy: 2025 },
    ]);
  });

  it('counts an entity once per source however many years it has', () => {
    const out = summarizeIdSelection({ ids: ['a', 'c'], rows: mixed });
    expect(out).toEqual([
      { source: 'Iowa DOM Revenues', count: 2, entities: 1, minFy: 2019, maxFy: 2021 },
    ]);
  });

  it('survives a selection far larger than a spread call could carry', () => {
    const rows = Array.from({ length: 150_000 }, (_, i) => ({
      id: `row-${i}`, name: `CITY${i % 940}`, state: 'IA',
      data_source: `Iowa DOM Source ${i % 4} — detail`, fiscal_year: 2009 + (Math.floor(i / 4) % 18),
    }));
    const out = summarizeIdSelection({ ids: rows.map((r) => r.id), rows });
    expect(out.length).toBe(4);
    expect(out.reduce((n, g) => n + g.count, 0)).toBe(150_000);
    expect(out[0].minFy).toBe(2009);
    expect(out[0].maxFy).toBe(2026);
  });

  it('reports a null fiscal year as null rather than inventing a span', () => {
    const out = summarizeIdSelection({
      ids: ['n'],
      rows: [{ id: 'n', name: 'X', state: 'IA', data_source: 'S — d', fiscal_year: null }],
    });
    expect(out).toEqual([{ source: 'S', count: 1, entities: 1, minFy: null, maxFy: null }]);
  });
});

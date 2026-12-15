import { describe, it, expect } from 'vitest';
import {
  parseReadFilter, applyReadFilter, unmatchedSources, describeReadFilter, readBudgetRowsByKey,
} from '../scripts/lib/budgetRead.mjs';

const COUNTY = 'Nebraska Auditor of Public Accounts — County Audit';
const COUNTY_GAAP = 'Nebraska Auditor of Public Accounts — County Audit (GAAP)';

/**
 * A stand-in for the PostgREST builder: chainable, thenable, and it REMEMBERS
 * every call. The memory is the point — these tests assert on which filter
 * reached which page, which is exactly what the offset defect hid.
 */
function fakeBudgets(pages) {
  const calls = { select: [], order: [], limit: [], gt: [], in: [], like: [], range: [] };
  let page = 0;
  const q = {
    select: (...a) => (calls.select.push(a), q),
    order: (...a) => (calls.order.push(a), q),
    limit: (...a) => (calls.limit.push(a), q),
    gt: (...a) => (calls.gt.push(a), q),
    in: (...a) => (calls.in.push(a), q),
    like: (...a) => (calls.like.push(a), q),
    range: (...a) => (calls.range.push(a), q),
    then: (res) => Promise.resolve({ data: pages[page++] ?? [], error: null }).then(res),
  };
  return { client: { schema: () => ({ from: () => q }) }, calls };
}

const rowsOf = (...ids) => ids.map((id) => ({ id, data_source: COUNTY }));

describe('parseReadFilter', () => {
  it('returns a filter that narrows nothing when no flag is given', () => {
    expect(parseReadFilter([])).toEqual({ sources: null, like: null });
  });

  it('collects repeated --source= into an exact-value list', () => {
    expect(parseReadFilter([`--source=${COUNTY}`, `--source=${COUNTY_GAAP}`]))
      .toEqual({ sources: [COUNTY, COUNTY_GAAP], like: null });
  });

  // ⚠⚠ NEVER SPLIT ON COMMAS. Wisconsin DOR towns are named PA-style —
  // `Lincoln, Adams County` — so a comma is a legitimate character INSIDE a
  // single data_source. Splitting would silently read two families that do not
  // exist and report zero rows for both.
  it('does NOT split a value on commas', () => {
    expect(parseReadFilter(['--source=Lincoln, Adams County']).sources)
      .toEqual(['Lincoln, Adams County']);
  });

  it('keeps --like= working, for a family whose exact values are not known yet', () => {
    expect(parseReadFilter(['--like=Nebraska%'])).toEqual({ sources: null, like: 'Nebraska%' });
  });

  // ⚠ verifyAxisStamps.mjs has always taken the SPACE form, and a dozen plans
  // in docs/superpowers invoke it that way. Both forms must keep working or
  // this change breaks runbooks that are already written down.
  it('accepts the space form of both flags', () => {
    expect(parseReadFilter(['--like', 'Nebraska%'])).toEqual({ sources: null, like: 'Nebraska%' });
    expect(parseReadFilter(['--source', COUNTY]).sources).toEqual([COUNTY]);
  });

  it('refuses a flag with no value rather than swallowing the next flag', () => {
    expect(() => parseReadFilter(['--source', '--dry-run'])).toThrow(/value/i);
    expect(() => parseReadFilter(['--like'])).toThrow(/value/i);
  });

  it('refuses an empty --like=, which matches nothing and reports it as clean', () => {
    expect(() => parseReadFilter(['--like='])).toThrow(/empty/i);
  });

  it('refuses --source= together with --like= rather than silently honouring one', () => {
    expect(() => parseReadFilter([`--source=${COUNTY}`, '--like=Nebraska%']))
      .toThrow(/--source.*--like|--like.*--source/);
  });

  it('refuses an empty or blank --source=, which would read nothing and look clean', () => {
    expect(() => parseReadFilter(['--source='])).toThrow(/empty/i);
    expect(() => parseReadFilter(['--source=   '])).toThrow(/empty/i);
  });

  it('dedupes repeated values so the row-count report cannot double-count', () => {
    expect(parseReadFilter([`--source=${COUNTY}`, `--source=${COUNTY}`]).sources).toEqual([COUNTY]);
  });

  it('ignores unrelated flags', () => {
    expect(parseReadFilter(['--dry-run', '--source=' + COUNTY, '-x']).sources).toEqual([COUNTY]);
  });
});

describe('applyReadFilter', () => {
  it('uses .in() for exact values — that is what reaches the data_source index', () => {
    const { client, calls } = fakeBudgets([[]]);
    applyReadFilter(client.schema().from(), { sources: [COUNTY, COUNTY_GAAP], like: null });
    expect(calls.in).toEqual([['data_source', [COUNTY, COUNTY_GAAP]]]);
    expect(calls.like).toEqual([]);
  });

  it('uses .like() when a pattern was given', () => {
    const { client, calls } = fakeBudgets([[]]);
    applyReadFilter(client.schema().from(), { sources: null, like: 'Nebraska%' });
    expect(calls.like).toEqual([['data_source', 'Nebraska%']]);
    expect(calls.in).toEqual([]);
  });

  it('applies nothing at all for an unnarrowed read', () => {
    const { client, calls } = fakeBudgets([[]]);
    applyReadFilter(client.schema().from(), { sources: null, like: null });
    expect(calls.in).toEqual([]);
    expect(calls.like).toEqual([]);
  });
});

describe('unmatchedSources', () => {
  // ⚠⚠ THE WHOLE REASON THIS EXISTS. An exact value fails CLOSED: a typo reads
  // zero rows, stamps nothing, and prints a clean "0 row(s) would change". A
  // LIKE prefix at least over-matches. This turns the silence into a name.
  it('names a requested source that returned no rows', () => {
    expect(unmatchedSources({ sources: [COUNTY, COUNTY_GAAP], like: null }, rowsOf('a', 'b')))
      .toEqual([COUNTY_GAAP]);
  });

  it('is empty when every requested source was seen', () => {
    const rows = [{ id: 'a', data_source: COUNTY }, { id: 'b', data_source: COUNTY_GAAP }];
    expect(unmatchedSources({ sources: [COUNTY, COUNTY_GAAP], like: null }, rows)).toEqual([]);
  });

  it('says nothing about a LIKE or an unnarrowed read — there is no claim to check', () => {
    expect(unmatchedSources({ sources: null, like: 'Nebraska%' }, [])).toEqual([]);
    expect(unmatchedSources({ sources: null, like: null }, [])).toEqual([]);
  });
});

describe('describeReadFilter', () => {
  it('names every exact value, so the narrowing is in the log', () => {
    const text = describeReadFilter({ sources: [COUNTY, COUNTY_GAAP], like: null });
    expect(text).toContain(COUNTY);
    expect(text).toContain(COUNTY_GAAP);
  });

  it('warns that a LIKE PATTERN cannot use the index on this database', () => {
    expect(describeReadFilter({ sources: null, like: 'Nebraska%' })).toMatch(/SEQUENTIAL SCAN/);
  });

  // ⚠ Postgres rewrites a wildcard-free LIKE to plain equality, which the index
  // serves — measured at 62 rows in 0.95s on 2026-12-14. Warning about a scan
  // there would be false, and a warning that is sometimes false gets scrolled past.
  it('does NOT claim a scan for a wildcard-free pattern', () => {
    expect(describeReadFilter({ sources: null, like: 'Nebraska APA — County Audit Report (GAAP basis)' }))
      .not.toMatch(/SEQUENTIAL SCAN/);
  });

  it('says plainly when nothing is narrowed', () => {
    expect(describeReadFilter({ sources: null, like: null })).toMatch(/whole|every|all/i);
  });
});

describe('readBudgetRowsByKey', () => {
  const opts = (filter) => ({ select: 'id, data_source', filter, pageSize: 2 });

  it('walks pages by key and returns every row', async () => {
    const { client, calls } = fakeBudgets([rowsOf('a', 'b'), rowsOf('c', 'd'), rowsOf('e')]);
    const rows = await readBudgetRowsByKey(client, opts({ sources: null, like: null }));
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(calls.gt).toEqual([['id', 'b'], ['id', 'd']]);
  });

  // ⛔⛔ THE DEFECT THIS REPLACES. A `.range()` sweep is a deep OFFSET scan:
  // Postgres walks and discards everything before each page, so the cost grows
  // page by page until the read dies mid-way having read most of a rationed
  // table. verifyAxisStamps.mjs did this until 2026-12-14.
  it('never pages by offset', async () => {
    const { client, calls } = fakeBudgets([rowsOf('a', 'b'), rowsOf('c')]);
    await readBudgetRowsByKey(client, opts({ sources: null, like: null }));
    expect(calls.range).toEqual([]);
    expect(calls.order).toEqual([['id'], ['id']]);
  });

  // ⚠⚠ A filter applied to page 1 and dropped afterwards reads the whole table
  // while reporting a narrowed row count — the worst of both.
  it('re-applies the filter to EVERY page, not just the first', async () => {
    const { client, calls } = fakeBudgets([rowsOf('a', 'b'), rowsOf('c')]);
    await readBudgetRowsByKey(client, opts({ sources: [COUNTY], like: null }));
    expect(calls.in).toEqual([['data_source', [COUNTY]], ['data_source', [COUNTY]]]);
  });

  it('stops on a short page without asking for another', async () => {
    const { client, calls } = fakeBudgets([rowsOf('a')]);
    const rows = await readBudgetRowsByKey(client, opts({ sources: null, like: null }));
    expect(rows).toHaveLength(1);
    expect(calls.gt).toEqual([]);
  });

  // ⚠ The guard the repo has needed four times: a cursor that fails to advance
  // re-reads a page rather than skipping one.
  it('refuses a page window that repeats an id', async () => {
    const { client } = fakeBudgets([rowsOf('a', 'b'), rowsOf('b', 'c'), rowsOf('d')]);
    await expect(readBudgetRowsByKey(client, opts({ sources: null, like: null })))
      .rejects.toThrow(/PAGING DEFECT/);
  });

  it('surfaces a query error instead of returning a short read as success', async () => {
    const q = { select: () => q, order: () => q, limit: () => q, gt: () => q, in: () => q, like: () => q,
      then: (res) => Promise.resolve({ data: null, error: { message: 'statement timeout' } }).then(res) };
    const client = { schema: () => ({ from: () => q }) };
    await expect(readBudgetRowsByKey(client, opts({ sources: null, like: null })))
      .rejects.toThrow(/statement timeout/);
  });
});

/**
 * ⚠⚠ THE CAP MUST NOT NAME A CAUSE IT CANNOT KNOW.
 *
 * Until 2026-12-14 the cap threw one message for every caller: "the key cursor
 * is not advancing, which means the page is being returned unfiltered". That
 * diagnosis was written for a NARROWED read, where no single data_source family
 * comes anywhere near a million rows, so hitting the cap really does mean the
 * filter never reached the query.
 *
 * It is simply FALSE for an unnarrowed read. stampBudgetAxes.mjs reads the WHOLE
 * of treasury.budgets through here (#480), and that table was at ~772k rows on
 * 2026-12-14 — roughly 200k from the cap. When it crosses, the stamper will die
 * pointing at a paging bug that does not exist, and send whoever reads it hunting
 * the wrong thing. The honest cause there is "the table grew; raise the cap".
 *
 * And the stuck-cursor claim was never this check's to make in the first place:
 * a cursor that fails to advance RE-READS a page, so it shows up as repeated ids
 * and the DISTINCT-ids assertion catches it by measurement. This cap only ever
 * knew that a lot of rows came back.
 */
describe('readBudgetRowsByKey — the row cap explains itself honestly', () => {
  // Pages that never run short, so the loop would go forever without the cap.
  const endlessPages = () => Array.from({ length: 6 }, (_, p) => [
    { id: `r${p}a`, data_source: COUNTY }, { id: `r${p}b`, data_source: COUNTY },
  ]);

  it('still FAILS CLOSED — a runaway read throws rather than returning what it got', async () => {
    const { client } = fakeBudgets(endlessPages());
    await expect(readBudgetRowsByKey(client, {
      select: 'id, data_source', filter: { sources: null, like: null }, pageSize: 2, limitRows: 2,
    })).rejects.toThrow(/refusing to continue past/);
  });

  it('blames the TABLE GROWING when the read was never narrowed', async () => {
    const { client } = fakeBudgets(endlessPages());
    const err = await readBudgetRowsByKey(client, {
      select: 'id, data_source', filter: { sources: null, like: null }, pageSize: 2, limitRows: 2,
    }).catch((e) => e);
    expect(err.message).toMatch(/grown|grew/i);
    expect(err.message).toMatch(/limitRows/);
    // ⚠ The point of the fix: it must NOT assert a paging defect it cannot see.
    expect(err.message).not.toMatch(/cursor is not advancing/);
  });

  // ⚠ These two must assert on a phrase the OLD message did not contain. A
  // first draft matched /filter/i and passed against the old text, because
  // "unfiltered" contains "filter" — a test that cannot fail proves nothing.
  it('blames the FILTER when the read was narrowed — no one family is that big', async () => {
    const { client } = fakeBudgets(endlessPages());
    const err = await readBudgetRowsByKey(client, {
      select: 'id, data_source', filter: { sources: [COUNTY], like: null }, pageSize: 2, limitRows: 2,
    }).catch((e) => e);
    expect(err.message).toMatch(/no single .*family/i);
    expect(err.message).not.toMatch(/grown|grew/i);
  });

  it('says the same for a LIKE-narrowed read', async () => {
    const { client } = fakeBudgets(endlessPages());
    const err = await readBudgetRowsByKey(client, {
      select: 'id, data_source', filter: { sources: null, like: 'Nebraska%' }, pageSize: 2, limitRows: 2,
    }).catch((e) => e);
    expect(err.message).toMatch(/no single .*family/i);
    expect(err.message).not.toMatch(/grown|grew/i);
  });

  // Regression guards: these two held before the change and must keep holding.
  it('names the cap it hit, so the number is in the message', async () => {
    const { client } = fakeBudgets(endlessPages());
    const err = await readBudgetRowsByKey(client, {
      select: 'id, data_source', filter: { sources: null, like: null }, pageSize: 2, limitRows: 4,
    }).catch((e) => e);
    expect(err.message).toContain('4');
  });
});

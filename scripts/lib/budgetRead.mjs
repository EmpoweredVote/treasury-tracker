/**
 * How a script narrows and pages a read of `treasury.budgets`.
 *
 * NO SHEBANG — see scripts/lib/budgetAxes.mjs. A `#!` on any module a test
 * imports breaks `npm test` on Windows (git rewrites to CRLF, Vite's shebang
 * strip does not match `\r`, and the suite dies with a SyntaxError naming no
 * file).
 *
 * ⛔⛔ TWO SEPARATE DEFECTS LIVE HERE, AND THEY COMPOUND.
 *
 * 1. PAGE BY KEY, NEVER BY OFFSET. A `.range()` sweep is a deep OFFSET scan:
 *    Postgres walks and discards everything before each page, so the cost grows
 *    page by page until the read dies with `canceling statement due to
 *    statement timeout` — partway through, having read most of a rationed table
 *    and written nothing. CLAUDE.md states the rule for this database.
 *
 * 2. ⚠⚠ A `LIKE 'prefix%'` FILTER CANNOT USE THE INDEX ON THIS DATABASE, so
 *    every page re-reads the whole table even when the filter is narrow. This
 *    is NOT because an index is missing — three lead with `data_source`:
 *      idx_budgets_data_source_gate (data_source)
 *      idx_budgets_data_source_id   (data_source, id) INCLUDE (...)
 *      idx_budgets_data_source_fy_id(data_source, fiscal_year, id)
 *    It is COLLATION. The database is `en_US.UTF-8` under the ICU provider
 *    (`datlocprovider = 'i'`), and a btree in a non-C collation cannot serve a
 *    prefix LIKE. Measured on the live table, 2026-12-14:
 *
 *      LIKE 'Nebraska Auditor of Public Accounts — Count%'
 *        -> Parallel Seq Scan on budgets   (cost=0.00..60755.18 rows=30)
 *      data_source IN (two exact values) + id > cursor
 *        -> Index Scan using idx_budgets_data_source_gate (cost=0.55..698.72)
 *           Index Cond: (data_source = ANY ('{...}'))
 *
 *    698 against 60,755, per page, with no DDL. So prefer `--source=` (exact,
 *    repeatable) over `--like=`. Adding a FOURTH index would NOT help unless it
 *    carried `text_pattern_ops`; the default-collation ones already exist and
 *    are already unusable by LIKE.
 *
 * ⚠⚠ BUT AN EXACT VALUE FAILS CLOSED. A typo reads zero rows, stamps nothing,
 * and prints a perfectly clean "0 row(s) would change" — whereas a LIKE prefix
 * at least over-matches, and over-matching is harmless here. `unmatchedSources`
 * exists for exactly this: it turns that silence into a named value, and every
 * caller must refuse to write when it returns anything.
 *
 * ⚠ Narrowing changes which rows are READ, never which are stamped. The
 * classification lives in each script's `planStamps` and nowhere else, so a
 * narrowed run can stamp no row a full run would not — only fewer.
 */

const FLAGS = { source: '--source', like: '--like' };

/**
 * Read `--source=` / `--source <v>` (repeatable, exact) and `--like=` /
 * `--like <v>` (one pattern) out of argv. Pure.
 *
 * @param {string[]} argv
 * @returns {{sources: string[]|null, like: string|null}}
 */
export function parseReadFilter(argv = []) {
  const sources = [];
  let like = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (typeof arg !== 'string') continue;

    for (const [kind, flag] of Object.entries(FLAGS)) {
      let value;
      if (arg.startsWith(`${flag}=`)) {
        value = arg.slice(flag.length + 1);
      } else if (arg === flag) {
        const next = argv[i + 1];
        // ⚠ Refuse to swallow the following FLAG as a value. `--source
        // --dry-run` would otherwise read a family named "--dry-run": zero
        // rows, no write, and a clean-looking report.
        if (typeof next !== 'string' || next.startsWith('--')) {
          throw new Error(`${flag} needs a value (got ${next === undefined ? 'nothing' : JSON.stringify(next)}).`);
        }
        value = next;
        i += 1;
      } else {
        continue;
      }

      if (value.trim() === '') {
        throw new Error(`${flag} is empty. An empty filter matches NO row and would be reported as a clean pass; omit the flag to read everything.`);
      }
      if (kind === 'source') {
        // ⚠⚠ NO COMMA SPLITTING. Wisconsin DOR towns are named PA-style —
        // `Lincoln, Adams County` — so a comma is a legitimate character
        // inside one data_source. Repeat the flag for a second value.
        if (!sources.includes(value)) sources.push(value);
      } else {
        like = value;
      }
      break;
    }
  }

  if (sources.length > 0 && like !== null) {
    throw new Error('--source= and --like= cannot be combined: one is an exact set and the other a pattern, and honouring either silently would misreport what was read.');
  }
  return { sources: sources.length > 0 ? sources : null, like };
}

/**
 * Apply the filter to a PostgREST query builder. `.in()` becomes
 * `data_source = ANY (...)`, which the existing index serves; `.like()` cannot
 * be served at all (see the header) and is kept only for a family whose exact
 * values are not yet known.
 */
export function applyReadFilter(q, filter) {
  if (filter?.sources) return q.in('data_source', filter.sources);
  if (filter?.like !== null && filter?.like !== undefined) return q.like('data_source', filter.like);
  return q;
}

/**
 * Which requested exact values returned NO row. Empty for a LIKE or an
 * unnarrowed read, where there is no claim to check.
 *
 * ⚠⚠ A caller that writes must refuse on a non-empty result. This is the whole
 * safety net for exact matching.
 */
export function unmatchedSources(filter, rows) {
  if (!filter?.sources) return [];
  const seen = new Set((rows ?? []).map((r) => r?.data_source));
  return filter.sources.filter((s) => !seen.has(s));
}

/** One line for the log, so the narrowing is always in the run's own output. */
export function describeReadFilter(filter) {
  if (filter?.sources) {
    return `⚠ READ NARROWED to ${filter.sources.length} exact data_source value(s) — `
      + 'every other family is UNREAD, so this run cannot speak for them:\n'
      + filter.sources.map((s) => `    ${s}`).join('\n');
  }
  if (filter?.like !== null && filter?.like !== undefined) {
    const wild = /[%_]/.test(filter.like);
    return `⚠ READ NARROWED to data_source LIKE ${JSON.stringify(filter.like)} — every other `
      + 'family is UNREAD, so this run cannot speak for them.\n'
      + (wild
        // ⚠ Only a pattern with a wildcard is unservable. Postgres rewrites a
        // wildcard-free LIKE to plain equality, which the index serves fine —
        // so warning about a scan there would be false, and a warning that is
        // sometimes false is one people learn to scroll past.
        ? '⚠⚠ A LIKE pattern cannot use the data_source index under this database\'s ICU '
          + 'collation, so every page is a SEQUENTIAL SCAN of the whole table: 60,755 against '
          + '698 per page, measured. Prefer --source=<exact value>, repeated.'
        : '  (no wildcard, so Postgres rewrites this to equality and the index serves it — '
          + 'but --source= says the same thing without depending on that rewrite.)');
  }
  return 'reading the WHOLE of treasury.budgets — every family, no narrowing.';
}

/**
 * Page `treasury.budgets` by key and return every matching row.
 *
 * ⚠ The DISTINCT-ids assertion is the guard against the paging defect that has
 * bitten this repo four times (reference_paged_reads_need_total_order). A key
 * cursor that fails to advance re-reads a page rather than skipping one, which
 * this catches before any caller acts on the rows.
 */
export async function readBudgetRowsByKey(client, {
  select, filter = { sources: null, like: null }, pageSize = 1000,
  schema = 'treasury', table = 'budgets', limitRows = 1000000,
} = {}) {
  const rows = [];
  let after = null;
  for (;;) {
    let q = client.schema(schema).from(table).select(select).order('id').limit(pageSize);
    // ⚠ Applied on EVERY page. A filter set once outside the loop would read
    // the whole table while reporting a narrowed row count.
    q = applyReadFilter(q, filter);
    if (after !== null) q = q.gt('id', after);

    const { data, error } = await q;
    if (error) throw new Error(`readBudgetRowsByKey: ${error.message}`);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
    after = page[page.length - 1].id;
    if (rows.length >= limitRows) {
      throw new Error(`readBudgetRowsByKey: refusing to continue past ${limitRows.toLocaleString()} rows — `
        + 'the key cursor is not advancing, which means the page is being returned unfiltered.');
    }
  }
  const ids = new Set(rows.map((r) => r.id));
  if (ids.size !== rows.length) {
    throw new Error(`PAGING DEFECT: ${rows.length} rows, ${ids.size} distinct ids`);
  }
  return rows;
}

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * REGRESSION GUARD for occurrence #7 of a bug this repo has now had seven
 * times — this one in the LIVE, WRITING path, not in a verifier.
 *
 * `tests/pagedReadOrdering.test.mjs` defends the PostgREST side: a
 * `.range(from, from + N)` loop must end its ordering on the primary key. This
 * file defends the same invariant over Socrata, where the transport is
 * `$offset` and the total order is the system column `:id`.
 *
 * ⛔⛔ WHAT HAPPENED. `supabase/functions/treasury-sync/index.ts` took the
 * order as an optional 4th parameter of `fetchAll()`, and the budget/salary
 * caller never passed it:
 *
 *     const rows = await fetchAll(ds.base_url, ds.dataset_id, filters);
 *
 * The transactions path THREE LINES ABOVE it was correct and even carried the
 * comment "Page by a TOTAL order (`:id`), never the date column". So every
 * `operating`, `revenue` and `salaries` Socrata source paged by `$offset`
 * alone, and the publisher was free to order page N and page N+1 differently.
 * `scripts/bulkLoadBudget.js`, the repo-side loader for the same tables, had
 * the same defect written more explicitly still — it passed a literal `null`.
 *
 * ⚠⚠ MEASURED ON LA CITY PAYROLL pay_year 2026 (`g9h8-fvhu`), 2026-12-16:
 *
 *     ORDERED ($order=:id)  73,107 rows  73,107 distinct :id  $5,347,612,942.18
 *     unordered, run 1      73,107 rows  60,654 distinct      $5,109,437,823.92
 *     unordered, run 2      73,107 rows  61,443 distinct      different again
 *     published figure                                        $5,368,680,157.13
 *
 * The ROW COUNT is right every time — only the membership is wrong — so the
 * published total was neither the true one nor reproducible. ⚠ pay_year 2024
 * tied EXACTLY three ways: a clean year proves nothing, and that is precisely
 * what kept this invisible.
 *
 * ⚠ WHAT THIS FILE DOES NOT COVER. Only Socrata's `$offset`. ArcGIS
 * (`resultOffset` + `orderByFields`) is now guarded separately by
 * `tests/arcgisPagedReadIsWhole.test.mjs` — the order there turned out to be
 * total already (the service tie-breaks on its own OBJECTID), so that guard
 * demands the WITNESS instead: select the id and check it is distinct. Bespoke
 * portal paging still has no guard at all.
 */
describe('every Socrata $offset read pages by a total order', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));

  /** Expressions that really are a total order over a Socrata dataset. */
  const TOTAL_ORDER = [/\borderFor\s*\(/, /\bSYSTEM_ROW_ID\b/, /(['"`]):id\1/, /^:id$/];
  const isTotalOrder = (expr) => TOTAL_ORDER.some((re) => re.test(expr));

  /** Every file that could page a Socrata dataset. Derived, not hard-coded. */
  function socrataFiles() {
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
        // ⚠ Strip line comments before anything looks at the text: a comment
        // saying `$order=:id` must never stand in for the code that sends it.
        const raw = readFileSync(path.join(d, f), 'utf8');
        const src = raw.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        if (!src.includes('$offset')) continue;
        out.push({ rel: [...dir, f].join('/'), src });
      }
    }
    return out;
  }

  it('finds the Socrata pagers at all, so nothing here can pass vacuously', () => {
    const files = socrataFiles();
    expect(files.length).toBeGreaterThan(0);
    // The live path must be among them, or this guard is watching the scripts
    // while the cron runs something else.
    expect(files.map((f) => f.rel)).toContain('supabase/functions/treasury-sync/index.ts');
  }, 30_000);

  /**
   * RULE 1 — a request that sends `$offset` must send `$order` too.
   *
   * `$offset` without `$order` is undefined by the publisher's own
   * documentation. This is the coarse rule; rule 2 says what the order may be.
   */
  it('every request that sends $offset also sends $order', () => {
    const offenders = [];
    for (const { rel, src } of socrataFiles()) {
      const offsets = (src.match(/\$offset/g) || []).length;
      const orders = (src.match(/\$order/g) || []).length;
      if (orders === 0) offenders.push(`${rel}: ${offsets} x $offset and NO $order at all`);
    }
    expect(offenders, `Socrata reads paging with no order: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  /**
   * RULE 2 — every `$order` value is `:id`, or a parameter rule 3 then pins.
   *
   * A shared fetch helper legitimately takes its order from the caller
   * (`p.set("$order", ord)`); anything else must be `:id` on the spot. The
   * date column is the specific wrong answer this invariant exists to refuse:
   * WeHo's `check_date` is TEXT in MM-DD-YYYY and does not even sort
   * chronologically.
   */
  it('every $order value is :id, or a parameter handed in by the caller', () => {
    const offenders = [];
    for (const { rel, src } of socrataFiles()) {
      for (const m of src.matchAll(/\$order['"]?\s*(?:,|:|=)\s*([^,;)\n}]+)/g)) {
        const expr = m[1].trim().replace(/^['"`\s]+/, '').replace(/[)'"`,\s]+$/, '');
        if (isTotalOrder(expr)) continue;
        // A bare identifier is a parameter or local threaded in from a caller;
        // rule 3 is what makes those safe. Anything else is a literal order.
        if (/^[A-Za-z_$][\w$]*$/.test(expr)) continue;
        offenders.push(`${rel}: $order <- ${expr}`);
      }
    }
    expect(offenders, `Socrata orders that are not :id: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  /**
   * ⭐⭐ RULE 3 — THE ONE THAT WOULD HAVE CAUGHT IT.
   *
   * Rules 1 and 2 were both satisfied the whole time the bug was live: the
   * helper set `$order` from its `ord` parameter, which is a bare identifier,
   * and the CALLER simply left the argument off. So find each helper that
   * feeds `$order` from one of its own parameters, work out which argument
   * position that is, and check what every call actually passes there.
   *
   * Omitted, `null` and `undefined` are the three spellings of the defect, and
   * the first two are the two that shipped.
   */
  function orderSlots(src) {
    const slots = [];
    for (const m of src.matchAll(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g)) {
      const [name, rawParams] = [m[1], m[2]];
      const params = rawParams.split(',').map((p) => p.trim().replace(/[?:].*$/, '').trim()).filter(Boolean);
      // Approximate the body as everything up to the next top-level function.
      const after = src.slice(m.index + m[0].length);
      const end = after.search(/\n(?:export\s+)?(?:async\s+)?function\s/);
      const body = end === -1 ? after : after.slice(0, end);
      const set = body.match(/\$order['"]?\s*(?:,|:|=)\s*([A-Za-z_$][\w$]*)/);
      if (!set) continue;
      const idx = params.indexOf(set[1]);
      if (idx >= 0) slots.push({ name, idx, arity: params.length });
    }
    return slots;
  }

  /** Split a call's argument list on top-level commas only. */
  function splitArgs(s) {
    const out = []; let depth = 0, cur = '', quote = null;
    for (const ch of s) {
      if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; cur += ch; continue; }
      if ('([{'.includes(ch)) depth++;
      if (')]}'.includes(ch)) depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  /** Text of the call's arguments, from the open paren to its match. */
  function callArgs(src, openIdx) {
    let depth = 0, quote = null;
    for (let i = openIdx; i < src.length; i++) {
      const ch = src[i];
      if (quote) { if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) return src.slice(openIdx + 1, i); }
    }
    return null;
  }

  it('finds the helpers whose $order comes from a parameter', () => {
    const found = socrataFiles().flatMap(({ rel, src }) => orderSlots(src).map((s) => `${rel}:${s.name}`));
    // treasury-sync's fetchPage is one of them, and it is the live path.
    expect(found).toContain('supabase/functions/treasury-sync/index.ts:fetchPage');
  }, 30_000);

  it('EVERY call to such a helper passes :id, never nothing and never null', () => {
    const offenders = [];
    for (const { rel, src } of socrataFiles()) {
      for (const { name, idx } of orderSlots(src)) {
        const callRe = new RegExp(`(?<![\\w$.])${name}\\s*\\(`, 'g');
        for (const c of src.matchAll(callRe)) {
          const open = c.index + c[0].length - 1;
          // Skip the definition itself.
          if (/function\s+$/.test(src.slice(Math.max(0, c.index - 20), c.index))) continue;
          const args = callArgs(src, open);
          if (args === null) continue;
          const parts = splitArgs(args);
          const got = parts[idx];
          if (got === undefined) {
            offenders.push(`${rel}: ${name}(...) omits the order argument (position ${idx})`);
          } else if (/^(null|undefined)$/.test(got)) {
            offenders.push(`${rel}: ${name}(...) passes ${got} as the order`);
          } else if (!isTotalOrder(got) && !/^[A-Za-z_$][\w$]*$/.test(got)) {
            offenders.push(`${rel}: ${name}(...) orders by ${got}`);
          }
        }
      }
    }
    expect(offenders, `Socrata pagers given no total order: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  /**
   * ⚠⚠ AND THE GUARD MUST FAIL ON THE REAL DEFECT, not merely pass on the fix.
   * These are the two call sites exactly as they were committed.
   */
  it('rejects the two call sites this bug actually shipped', () => {
    const edge = [
      'function fetchPage(baseUrl, did, off, lim, f, ord, sel) {',
      '  const p = new URLSearchParams();',
      '  p.set("$offset", String(off));',
      '  if (ord) p.set("$order", ord);',
      '}',
      'async function fetchAll(baseUrl, did, f) {',
      '  const pg = await fetchPage(baseUrl, did, off, 10000, f);',
      '}',
    ].join('\n');
    const slots = orderSlots(edge);
    expect(slots).toEqual([{ name: 'fetchPage', idx: 5, arity: 7 }]);
    const args = splitArgs(callArgs(edge, edge.indexOf('fetchPage(baseUrl, did, off, 10000, f)') + 'fetchPage'.length));
    expect(args[5]).toBeUndefined();

    const loader = 'fetchSocrataPage(ds.base_url, ds.dataset_id, offset, PAGE_SIZE, where, null)';
    expect(splitArgs(callArgs(loader, loader.indexOf('(')))[5]).toBe('null');
  }, 30_000);

  /**
   * ⭐ And the distinct-id guard must exist on BOTH copies. A guard protects
   * the read it wraps, not the file it lives in — occurrence #6 was missed
   * because the one that was present sat on a different read.
   */
  it('both copies of the paged read carry the distinct-id guard', () => {
    const lib = readFileSync(path.join(root, 'scripts', 'lib', 'socrataRowId.mjs'), 'utf8');
    const edge = readFileSync(path.join(root, 'supabase', 'functions', 'treasury-sync', 'index.ts'), 'utf8');
    for (const [label, src] of [['socrataRowId.mjs', lib], ['treasury-sync/index.ts', edge]]) {
      expect(src, `${label} is missing assertPagedReadIsWhole`).toContain('assertPagedReadIsWhole');
      expect(src, `${label} must count DISTINCT ids, not rows`).toMatch(/new Set\(rows\.map\(/);
      expect(src, `${label} must compare the distinct count to the row count`)
        .toMatch(/distinct === rows\.length/);
    }
  }, 30_000);
});

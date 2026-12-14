/**
 * SCOPE-01 harness database access — the only IO the three verify scripts do.
 *
 * NO SHEBANG — see scripts/lib/fundScope.mjs.
 *
 * Split out from scopeVerify.mjs so the detectors stay pure and unit-testable.
 * Read-only: nothing here writes.
 */

let _supabase = null;
export async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).');
    process.exit(1);
  }
  _supabase = createClient(url, key);
  return _supabase;
}

/**
 * Every budgets row with the fields the detectors need, plus the municipality's
 * name/state joined for readable output. Paged by key — the table is ~801k
 * rows (2026-12-14) and Supabase caps a single response.
 */
export async function fetchScopeRows(supabase) {
  const munis = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .schema('treasury').from('municipalities')
      .select('id, name, state, entity_type')
      // ⚠ ORDER BY THE PRIMARY KEY, ALWAYS, WHEN PAGING. See fetchScopeRows'
      // note below: this loop had NO ordering at all, which makes LIMIT/OFFSET
      // paging formally undefined. A municipality missed at a page boundary
      // silently becomes name '(unknown)' in every seam report.
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`fetch municipalities: ${error.message}`);
    if (!data?.length) break;
    for (const m of data) munis.set(m.id, m);
    if (data.length < 1000) break;
  }

  // ⚠ PAGED BY KEY (id > the last id seen), NEVER BY OFFSET. This read used
  // LIMIT/OFFSET over (municipality_id, fiscal_year, id). The table was ~80k
  // rows then and is ~801k now (2026-12-14), so each of ~800 pages re-walked
  // every row before it: pg_stat_statements showed 2,858 calls and 7.6 TB of
  // buffer hits, and `npm run register:rows` took over twenty minutes to print
  // its first line. Keyset paging on the primary key reads each row once.
  //
  // The id order is also a TOTAL order, which the 2026-08-18 note below needs:
  // paging over a non-total order can return a row twice and skip another.
  const rows = [];
  let lastId = null;
  for (;;) {
    let q = supabase
      .schema('treasury').from('budgets')
      // total_budget is cast to text in-query: it is `numeric` in Postgres, and some
      // rows carry more significant digits (e.g. 43283121.249999955, a float sum
      // baked in upstream) than a JS float64 round-trips through PostgREST's JSON
      // encoding without loss. frozenIdDigest hashes this value byte-for-byte
      // against a SQL-computed digest, so a lossy fetch here silently breaks that
      // invariant. Every consumer already does Number(r.total_budget) before doing
      // math with it, so returning a string here changes nothing downstream.
      .select('id, municipality_id, fiscal_year, dataset_type, period_label, fund_scope, basis, reporting_entity, total_budget::text, data_source')
      // ⚠ `.order('id')` IS LOAD-BEARING, NOT COSMETIC. On 2026-08-18 this read
      // paged over `.order('municipality_id').order('fiscal_year')`, which is
      // not a total order (79,840 of 79,939 rows tied). A duplicate and a miss
      // cancelled, rows.length stayed right while the row SET was wrong, and
      // verify-fund-scope.mjs reported "FIGURE DIGEST MOVED" on an unchanged
      // database. Paging on the primary key makes that impossible.
      .order('id')
      .limit(1000);
    if (lastId !== null) q = q.gt('id', lastId);
    const { data, error } = await q;
    if (error) throw new Error(`fetch budgets: ${error.message}`);
    if (!data?.length) break;
    for (const r of data) {
      const m = munis.get(r.municipality_id);
      rows.push({ ...r, name: m?.name ?? '(unknown)', state: m?.state ?? '', entity_type: m?.entity_type ?? '' });
    }
    lastId = data[data.length - 1].id;
    if (data.length < 1000) break;
  }

  // Callers have always received rows in (municipality_id, fiscal_year, id)
  // order, and seam/series reports print in it. Restore it in memory, the way
  // Postgres sorts: uuid as lowercase-hex text compares the same as its bytes,
  // and NULLs sort last.
  rows.sort(compareScopeRows);
  return rows;
}

const nullsLast = (a, b) => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return a < b ? -1 : 1;
};

/** (municipality_id, fiscal_year, id), ascending, NULLs last: the order fetchScopeRows returns. */
export function compareScopeRows(a, b) {
  return nullsLast(a.municipality_id, b.municipality_id)
    || nullsLast(a.fiscal_year, b.fiscal_year)
    || nullsLast(a.id, b.id);
}

/** Bucket tally straight from the table, so a harness never reports a predicted number. */
export function tally(rows) {
  const t = new Map();
  for (const r of rows) {
    if (!t.has(r.fund_scope)) t.set(r.fund_scope, { rows: 0, entities: new Set(), sources: new Set() });
    const g = t.get(r.fund_scope);
    g.rows += 1;
    g.entities.add(r.municipality_id);
    g.sources.add(r.data_source);
  }
  return [...t].map(([scope, g]) => ({
    scope, rows: g.rows, entities: g.entities.size, sources: g.sources.size,
  })).sort((a, b) => b.rows - a.rows);
}

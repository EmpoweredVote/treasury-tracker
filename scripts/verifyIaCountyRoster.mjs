/**
 * Detect a PARTIAL county load — a fiscal year live in the database holding
 * fewer (or more) than Iowa's 99 counties.
 *
 * NO SHEBANG — a test imports the pure helpers.
 *
 * Usage:
 *   node --env-file=.env scripts/verifyIaCountyRoster.mjs
 *
 * ── ⛔⛔ WHY THIS EXISTS ───────────────────────────────────────────────────
 *
 * `scripts/loadIaDomCounty.mjs` writes county by county with NO TRANSACTION and
 * NO COMPLETION MARKER. A run that dies part-way leaves that year holding a
 * fraction of its counties, and NOTHING NOTICES: every surviving row is
 * individually correct, every tree ties, every partition gate counts rows
 * rather than entities, and no conflict is logged. The statewide county
 * aggregate is quietly wrong.
 *
 * That is not hypothetical. The 2026-12-01/02 CITY sweep was killed by the
 * harness FOUR TIMES, and `scripts/verifyIaRoster.mjs` exists because of it.
 * The county families had no equivalent until this file; the load-time coverage
 * gate reads the SOURCE ZIP, so it only ever asserts that the publisher shipped
 * 99 counties — never that 99 rows were written.
 *
 * ── ⭐ THIS CHECK IS ABSOLUTE, AND THE CITY ONE CANNOT BE ─────────────────
 *
 * Cities are compared against their own `all_funds` roster because the roster
 * itself moves (935-946 cities by year). Iowa's counties are a fixed, statutory
 * 99 in every year of every dataset, so this asks for exactly 99 — which also
 * dodges the trap that bit the first version of the city checker, where a
 * series holding only a partial year had that year as its own median and
 * reported silence.
 */
import { createClient } from '@supabase/supabase-js';

import { COUNTY_DATASETS, COUNTY_IDS, FY_WINDOW_COUNTY } from './lib/iaDomCounty.mjs';

/** Iowa has 99 counties. Not a threshold — the number. */
export const COUNTY_ROSTER = 99;

/** `data_source` prefix → registry family id. Derived, never a second list. */
export const COUNTY_FAMILY_BY_PREFIX = Object.freeze(Object.fromEntries(
  COUNTY_IDS.map((id) => {
    const d = COUNTY_DATASETS[id];
    const side = d.side === 'revenue' ? 'rev' : 'exp';
    return [`Iowa DOM ${d.title}`, `ia-dom-county-${side}-${d.basis}`];
  }),
));

/** family id → the dataset id it came from, for the expected-years map. */
const DATASET_BY_FAMILY = Object.freeze(Object.fromEntries(
  COUNTY_IDS.map((id) => {
    const d = COUNTY_DATASETS[id];
    const side = d.side === 'revenue' ? 'rev' : 'exp';
    return [`ia-dom-county-${side}-${d.basis}`, id];
  }),
));

/** @param {string} source @returns {string|null} */
export function countyFamilyForSource(source) {
  const s = String(source ?? '');
  for (const [prefix, family] of Object.entries(COUNTY_FAMILY_BY_PREFIX)) {
    if (s.startsWith(prefix)) return family;
  }
  return null;
}

/**
 * Every (family, year) that does not hold exactly 99 counties.
 *
 * ⚠⚠ WALKS THE EXPECTED YEARS, NOT THE FOUND ONES. The worst partial load is
 * the one where a year never started, so there is no row to be short — a
 * checker that only walks what it finds reports silence on the biggest gap.
 * Pure, so the rule is testable without a database.
 *
 * @param {{family: string, fiscal_year: number, counties: number}[]} rows
 * @returns {{family: string, fy: number, counties: number, expected: number}[]}
 */
export function shortCountySeries(rows) {
  const found = new Map();
  for (const r of rows) found.set(`${r.family}\u0000${r.fiscal_year}`, r.counties);

  const out = [];
  for (const [family, datasetId] of Object.entries(DATASET_BY_FAMILY)) {
    for (const fy of FY_WINDOW_COUNTY[datasetId]) {
      const counties = found.get(`${family}\u0000${fy}`) ?? 0;
      if (counties !== COUNTY_ROSTER) {
        out.push({ family, fy, counties, expected: COUNTY_ROSTER });
      }
    }
  }
  return out.sort((a, b) => a.counties - b.counties || a.family.localeCompare(b.family) || a.fy - b.fy);
}

/**
 * Count DISTINCT counties per (family, year).
 *
 * ⚠⚠ NO UNFILTERED AGGREGATE. CLAUDE.md forbids `count(*)`/`sum()` over
 * treasury.budgets in production. This selects four narrow columns for rows
 * whose data_source carries the Iowa DOM county prefix and aggregates in JS.
 *
 * ⚠⚠ PAGED BY KEY, NEVER `.range()`. Offset paging over a table being written
 * re-reads and skips rows; this repo has broken that six times. Each page asks
 * for ids strictly greater than the last seen, under a total order on `id`.
 */
async function readCountyRoster(db, pageSize = 1000) {
  const counts = new Map();
  // ⚠ `id` is a uuid. The nil uuid sorts below every real one and is a valid
  // literal; an empty string is not, and Postgres rejects it outright.
  let lastId = '00000000-0000-0000-0000-000000000000';

  for (;;) {
    const { data, error } = await db
      .schema('treasury')
      .from('budgets')
      .select('id, fiscal_year, municipality_id, data_source')
      .like('data_source', 'Iowa DOM County %')
      .gt('id', lastId)
      .order('id', { ascending: true })
      .limit(pageSize);
    if (error) throw new Error(error.message);
    if (!data?.length) break;

    for (const r of data) {
      const family = countyFamilyForSource(r.data_source);
      if (family === null) continue;
      const k = `${family}\u0000${r.fiscal_year}`;
      if (!counts.has(k)) counts.set(k, { family, fiscal_year: r.fiscal_year, ids: new Set() });
      counts.get(k).ids.add(r.municipality_id);
    }

    lastId = data[data.length - 1].id;
    if (data.length < pageSize) break;
  }

  return [...counts.values()].map((c) => ({
    family: c.family, fiscal_year: c.fiscal_year, counties: c.ids.size,
  }));
}

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    console.error('✗ needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY — run with --env-file=.env');
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false } });

  const rows = await readCountyRoster(db);
  const hits = shortCountySeries(rows);
  const expected = Object.values(DATASET_BY_FAMILY)
    .reduce((n, id) => n + FY_WINDOW_COUNTY[id].length, 0);

  if (hits.length === 0) {
    process.stdout.write(
      `✅ no partial county roster — ${expected} (family, year) series, `
      + `all holding exactly ${COUNTY_ROSTER} counties.\n`,
    );
    return;
  }

  process.stdout.write(`✗ ${hits.length} of ${expected} county series do not hold 99:\n`);
  for (const h of hits) {
    process.stdout.write(
      `   ${h.family} FY${h.fy}: ${h.counties} counties (expected ${h.expected})`
      + `${h.counties === 0 ? '  ⛔ YEAR ENTIRELY ABSENT' : ''}\n`,
    );
  }
  process.exitCode = 1;
}

if (process.argv[1]?.endsWith('verifyIaCountyRoster.mjs')) main();

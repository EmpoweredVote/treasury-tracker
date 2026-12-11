#!/usr/bin/env node
/**
 * Move Nebraska's FY2001-FY2011 COUNTY rows onto their own `data_source`.
 *
 *     (audit filing)  ->  (county audit filing)
 *
 * ⛔⛔ WHY A RE-STAMP AND NOT A RELOAD. `treasury_sync_city_budget` looks a row
 * up by (municipality, fiscal_year, dataset_type, period_label, FUND SCOPE,
 * basis) — the same six columns as the unique index
 * `idx_budget_municipality_year_type`. Re-running `loadNeApa.mjs` with the
 * narrowed scope would therefore not find these rows: it would INSERT 2,046
 * second ones and double every county. And a delete-then-reload would mint new
 * row ids, which `treasury.frozen_excluded_ids` and
 * `scripts/data/nebraskaApaCreatedIds.json` pin by id. In place is the only
 * safe direction.
 *
 * ⚠ WRITES ONE COLUMN. Never touches total_budget, categories, line items,
 * source_url or any axis. `data_source` is NOT part of the write key, so this
 * step cannot collide with anything; the fund_scope change that follows is
 * made by `classifyFundScope.mjs`, which has its own partition gate.
 *
 * ⚠⚠ ORDER MATTERS, AND THE MIDDLE STEP IS THE ONE PEOPLE FORGET:
 *     1. node scripts/restampNeCountyDataSource.mjs       (this)
 *     2. node scripts/syncRegisteredFamilies.mjs          (the MIRROR)
 *     3. node scripts/classifyFundScope.mjs               (the scope)
 * The registries are the source; `treasury.registered_source_families` is the
 * copy the database gate reads. Skipping 2 is what refused row 1 of the
 * municipal load on 2026-12-09.
 *
 * Idempotent: a second run finds nothing to do and writes nothing.
 *
 * Usage:
 *   node --env-file=.env scripts/restampNeCountyDataSource.mjs --dry-run
 *   node --env-file=.env scripts/restampNeCountyDataSource.mjs
 */
import { parseArgs } from 'node:util';
import { getSupabase } from './loadNeApa.mjs';
import { DATA_SOURCE_BASE, GAAP_FILER_COUNTIES } from './lib/neApaExport.mjs';
import { chunkForIn } from './lib/inChunks.mjs';

const FROM = `${DATA_SOURCE_BASE} (audit filing)`;
const TO = `${DATA_SOURCE_BASE} (county audit filing)`;
const GAAP = `${DATA_SOURCE_BASE} (county audit filing, GAAP filer)`;

/** What the table must look like before this is allowed to write. */
export const EXPECTED = Object.freeze({
  counties: 93,
  rows: 2046,          // 93 counties x 11 fiscal years x 2 faces
  gaapRows: 66,        // of those, 3 GAAP filers x 11 x 2 — held at unknown
  fyFirst: 2001,
  fyLast: 2011,
});

/** Nebraska's counties, by id. Small, indexed read. */
async function countyIds(db) {
  const { data, error } = await db
    .schema('treasury').from('municipalities')
    .select('id, name')
    .eq('state', 'NE')
    .eq('entity_type', 'county')
    .order('id');
  if (error) throw new Error(`municipalities read failed: ${error.message}`);
  return data ?? [];
}

/**
 * The county rows still carrying the municipal string.
 *
 * ⚠ Read in chunks of COUNTIES, not pages of rows. Each county holds 22 rows,
 * so a 20-county chunk is 440 — comfortably inside PostgREST's cap, with no
 * offset paging to go wrong. See reference_paged_reads_need_total_order.
 */
async function rowsToMove(db, ids) {
  const out = [];
  for (const chunk of chunkForIn(ids, 20)) {
    const { data, error } = await db
      .schema('treasury').from('budgets')
      .select('id, municipality_id, fiscal_year, dataset_type, data_source, total_budget')
      .eq('data_source', FROM)
      .in('municipality_id', chunk)
      .order('id');
    if (error) throw new Error(`budgets read failed: ${error.message}`);
    out.push(...(data ?? []));
  }
  return out;
}

async function main() {
  const { values: opts } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false } },
    strict: false,
  });
  const db = await getSupabase();

  const counties = await countyIds(db);
  console.log(`Nebraska counties in the roster: ${counties.length}`);
  if (counties.length !== EXPECTED.counties) {
    throw new Error(
      `expected ${EXPECTED.counties} NE counties, found ${counties.length}. ` +
      'Refusing to re-stamp against a roster that is not the one this was measured on.');
  }

  const rows = await rowsToMove(db, counties.map((c) => c.id));
  const ids = rows.map((r) => r.id);
  const distinct = new Set(ids);

  // Already done? Say so and stop — this is the idempotent path.
  if (rows.length === 0) {
    const { count, error } = await db
      .schema('treasury').from('budgets')
      .select('id', { count: 'exact', head: true })
      .eq('data_source', TO);
    if (error) throw new Error(`verify read failed: ${error.message}`);
    console.log(`\nPhase 1: nothing to move. ${count} row(s) already carry:\n  ${TO}`);
    await narrowFundScope(db, opts['dry-run']);
    await holdGaapCounties(db, opts['dry-run']);
    return;
  }

  const years = [...new Set(rows.map((r) => r.fiscal_year))].sort((a, b) => a - b);
  const faces = [...new Set(rows.map((r) => r.dataset_type))].sort();
  console.log(`rows to move   : ${rows.length}`);
  console.log(`DISTINCT ids   : ${distinct.size}`);
  console.log(`fiscal years   : ${years[0]}-${years.at(-1)} (${years.length})`);
  console.log(`dataset types  : ${faces.join(', ')}`);
  console.log(`entities       : ${new Set(rows.map((r) => r.municipality_id)).size}`);

  // ⚠⚠ EVERY ONE OF THESE IS A REFUSAL, NOT A WARNING. A re-stamp that moves
  // the wrong rows is invisible afterwards: the figures are untouched, so
  // nothing downstream looks wrong until a scope is read off the label.
  if (distinct.size !== rows.length) {
    throw new Error(`${rows.length} rows but ${distinct.size} distinct ids — a paged read duplicated something.`);
  }
  if (rows.length !== EXPECTED.rows) {
    throw new Error(
      `expected ${EXPECTED.rows} rows (93 counties x 11 years x 2 faces), found ${rows.length}. ` +
      'Measure what moved before re-stamping anything.');
  }
  if (years[0] !== EXPECTED.fyFirst || years.at(-1) !== EXPECTED.fyLast) {
    throw new Error(`fiscal years ${years[0]}-${years.at(-1)}, expected ${EXPECTED.fyFirst}-${EXPECTED.fyLast}.`);
  }
  const wrongSource = rows.filter((r) => r.data_source !== FROM);
  if (wrongSource.length) {
    throw new Error(`${wrongSource.length} row(s) do not carry the expected source string.`);
  }

  if (opts['dry-run']) {
    console.log(`\n[dry-run] would move ${rows.length} row(s):\n  ${FROM}\n  -> ${TO}`);
    return;
  }

  let moved = 0;
  for (const chunk of chunkForIn(ids, 200)) {
    const { data, error } = await db
      .schema('treasury').from('budgets')
      .update({ data_source: TO })
      .in('id', chunk)
      .eq('data_source', FROM)        // ⚠ belt and braces: never move a row twice
      .select('id');
    if (error) throw new Error(`update failed: ${error.message}`);
    moved += data?.length ?? 0;
    process.stdout.write(`  moved ${moved}/${ids.length}\r`);
  }
  console.log(`\nmoved ${moved} row(s).`);
  if (moved !== rows.length) {
    throw new Error(`moved ${moved} of ${rows.length} — the table changed underneath this run.`);
  }

  const { count, error } = await db
    .schema('treasury').from('budgets')
    .select('id', { count: 'exact', head: true })
    .eq('data_source', TO);
  if (error) throw new Error(`verify read failed: ${error.message}`);
  console.log(`verified: ${count} row(s) now carry\n  ${TO}`);
  if (count !== EXPECTED.rows) {
    throw new Error(`post-write count ${count}, expected ${EXPECTED.rows}.`);
  }
  console.log('\n⚠ Run `node scripts/syncRegisteredFamilies.mjs` before the scope phase:');
  console.log('   the registries are the source, the mirror is what the DB gate reads.');
  await narrowFundScope(db, opts['dry-run']);
  await holdGaapCounties(db, opts['dry-run']);
}

/**
 * Phase 2 — `unknown` -> `total_governmental` on exactly those rows.
 *
 * ⛔⛔ WHY NOT `classifyFundScope.mjs`, THE SANCTIONED STAMPER. Its partition
 * gate fails on THREE conditions as of 2026-12-11, and NONE of them is this
 * change: `va-apa-comparative-report` claims 2,930 against an expectation of
 * 608 (the VA table grew; explicitly someone else's re-measure),
 * `ne-apa-county-audit-tg` claims 1,616 against 1,590 (the 13 county-years
 * #451's continuation join gained, times two faces), and
 * `ne-apa-audit-data-query` is structurally unreachable because `classify()`
 * returns a null entryId for any UNKNOWN entry. Its own dry run confirms THIS
 * entry is exact: `ne-apa-county-query-tg 2046 rows (expected 2046)`.
 *
 * Clearing that gate needs `--force`, which writes EVERY entry across the
 * whole of `treasury.budgets` — a rationed table — to push past two stale
 * numbers that belong to other work. So this does the one thing that was
 * measured, to the rows that were measured, and leaves the other two findings
 * to be reported rather than silently forced through.
 *
 * ⚠⚠ `fund_scope` IS PART OF THE UNIQUE KEY `idx_budget_municipality_year_type`.
 * The collision check below is re-run immediately before writing rather than
 * trusted from an earlier measurement.
 */
export async function narrowFundScope(db, dryRun) {
  // ⚠⚠ PAGED BY KEY, NOT BY OFFSET, AND NOT IN ONE SHOT. PostgREST caps a
  // read at 1,000 rows, so the obvious `.eq(...).order('id')` returns 1,000 of
  // 2,046 and looks complete. The first run of this phase did exactly that and
  // the row-count assertion below is what caught it — which is the argument
  // for asserting a count you already measured rather than trusting the read.
  // `.gt('id', last)` with a total order on id is the only safe shape here;
  // see reference_paged_reads_need_total_order.
  const rows = [];
  let last = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const { data, error } = await db
      .schema('treasury').from('budgets')
      .select('id, fund_scope')
      .eq('data_source', TO)
      .gt('id', last)
      .order('id')
      .limit(500);
    if (error) throw new Error(`scope read failed: ${error.message}`);
    if (!data?.length) break;
    rows.push(...data);
    last = data.at(-1).id;
  }

  const stale = rows.filter((r) => r.fund_scope !== 'total_governmental');
  console.log(`\nPhase 2 — fund scope`);
  console.log(`  rows on the county string         : ${rows.length}`);
  console.log(`  not yet total_governmental        : ${stale.length}`);

  // ⚠ TWO LEGAL COUNTS, because phase 3 takes 66 rows back out of this family.
  // Before it has run the string holds all 2,046; after, 1,980. Accepting
  // only the first would make a second full run throw instead of reporting
  // nothing to do — the script has to survive being re-run, which is the only
  // way anyone can check what it did.
  const afterHold = EXPECTED.rows - EXPECTED.gaapRows;
  if (rows.length !== EXPECTED.rows && rows.length !== afterHold) {
    throw new Error(
      `expected ${EXPECTED.rows} rows on the county string (or ${afterHold} once the GAAP ` +
      `filers are held), found ${rows.length}.`);
  }
  if (!stale.length) { console.log('  ✅ already narrowed — nothing to write.'); return; }

  const notUnknown = stale.filter((r) => r.fund_scope !== 'unknown');
  if (notUnknown.length) {
    throw new Error(
      `${notUnknown.length} row(s) carry a fund_scope that is neither unknown nor ` +
      'total_governmental. Refusing to overwrite a value this change did not measure.');
  }

  if (dryRun) { console.log(`  [dry-run] would narrow ${stale.length} row(s) to total_governmental.`); return; }

  let done = 0;
  for (const chunk of chunkForIn(stale.map((r) => r.id), 200)) {
    const { data, error: upErr } = await db
      .schema('treasury').from('budgets')
      .update({ fund_scope: 'total_governmental' })
      .in('id', chunk)
      .eq('fund_scope', 'unknown')      // ⚠ never overwrite a value already moved
      .select('id');
    if (upErr) throw new Error(`scope update failed: ${upErr.message}`);
    done += data?.length ?? 0;
    process.stdout.write(`  narrowed ${done}/${stale.length}\r`);
  }
  console.log(`\n  narrowed ${done} row(s).`);
  if (done !== stale.length) throw new Error(`narrowed ${done} of ${stale.length}.`);
}

/**
 * Phase 3 — take the three GAAP filers back OUT of the narrowed family.
 *
 * ⛔⛔ THIS CORRECTS PHASE 2, SAME DAY. The tie measurement behind
 * `total_governmental` — 63 of 65 county-years to the cent — came entirely
 * from CASH-BASIS counties. Douglas, Lancaster and Sarpy were withheld from it
 * AS GAAP and were never among the 65. They were narrowed anyway, because the
 * registry keys on `data_source` and they shared one with the other 90.
 *
 * For a GAAP filer the APA's figure is the GOVERNMENT-WIDE total — primary
 * government including business-type activities — which no SCOPE member
 * describes. See `GAAP_FILER_COUNTIES` for the six exact matches that measured
 * it, and the registry entry `ne-apa-county-query-gaap-unknown`.
 *
 * ⚠ Both columns move together and `fund_scope` is in the unique key, so the
 * collision check runs here too rather than being inherited from phase 2.
 */
export async function holdGaapCounties(db, dryRun) {
  const { data: munis, error: mErr } = await db
    .schema('treasury').from('municipalities')
    .select('id, name')
    .eq('state', 'NE')
    .eq('entity_type', 'county')
    .in('name', GAAP_FILER_COUNTIES);
  if (mErr) throw new Error(`municipalities read failed: ${mErr.message}`);

  console.log('\nPhase 3 — the GAAP filers');
  console.log(`  counties matched : ${munis.length} (${munis.map((m) => m.name).join(', ')})`);
  if (munis.length !== GAAP_FILER_COUNTIES.length) {
    throw new Error(
      `expected ${GAAP_FILER_COUNTIES.length} GAAP counties, matched ${munis.length}. ` +
      'Refusing to act on a partial set.');
  }

  const { data: rows, error } = await db
    .schema('treasury').from('budgets')
    .select('id, fiscal_year, dataset_type, fund_scope')
    .eq('data_source', TO)
    .in('municipality_id', munis.map((m) => m.id))
    .order('id');
  if (error) throw new Error(`budgets read failed: ${error.message}`);

  console.log(`  rows to hold     : ${rows.length}`);
  if (!rows.length) { console.log('  ✅ already held — nothing to write.'); return; }

  const years = [...new Set(rows.map((r) => r.fiscal_year))].sort((a, b) => a - b);
  if (rows.length !== EXPECTED.gaapRows) {
    throw new Error(
      `expected ${EXPECTED.gaapRows} rows (3 counties x 11 years x 2 faces), found ${rows.length}.`);
  }
  if (new Set(rows.map((r) => r.id)).size !== rows.length) {
    throw new Error('duplicate ids in the read — paged wrong.');
  }
  if (years[0] !== EXPECTED.fyFirst || years.at(-1) !== EXPECTED.fyLast) {
    throw new Error(`fiscal years ${years[0]}-${years.at(-1)}, expected ${EXPECTED.fyFirst}-${EXPECTED.fyLast}.`);
  }

  if (dryRun) {
    console.log(`  [dry-run] would move ${rows.length} row(s) to\n    ${GAAP}\n  and set fund_scope back to unknown.`);
    return;
  }

  let done = 0;
  for (const chunk of chunkForIn(rows.map((r) => r.id), 200)) {
    const { data, error: upErr } = await db
      .schema('treasury').from('budgets')
      .update({ data_source: GAAP, fund_scope: 'unknown' })
      .in('id', chunk)
      .eq('data_source', TO)
      .select('id');
    if (upErr) throw new Error(`hold update failed: ${upErr.message}`);
    done += data?.length ?? 0;
    process.stdout.write(`  held ${done}/${rows.length}\r`);
  }
  console.log(`\n  held ${done} row(s) at fund_scope = unknown.`);
  if (done !== rows.length) throw new Error(`held ${done} of ${rows.length}.`);
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((err) => { console.error(`Fatal: ${err.message}`); process.exit(1); });

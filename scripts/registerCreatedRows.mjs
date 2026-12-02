/**
 * Register the rows a milestone just created, so the frozen invariant keeps
 * reconciling. RUN THIS AFTER ANY LOAD THAT INSERTS BUDGET ROWS.
 *
 * NO SHEBANG — kept importable.
 *
 * ⚠ WHY THIS EXISTS. Three of the four times the frozen invariant has broken, the
 * cause was the same: a milestone inserted rows and nobody wrote down their ids.
 * The rule was documented and still missed, because it was a three-step chore —
 * find the ids, write a JSON file, edit scopeBaseline.json — done days after the
 * load, by which time the deficit is a mystery.
 *
 * This makes it ONE command, run at the moment the rows are new and their
 * provenance is obvious. It is the cause-side fix; the in-database weekly check
 * (treasury.run_frozen_invariant_check) is only the safety net.
 *
 * Usage:
 *   node scripts/registerCreatedRows.mjs
 *       Report whether anything is unregistered, and what it is.
 *
 *   node scripts/registerCreatedRows.mjs --milestone nc-charlotte
 *   # --match is REPEATABLE; the UNION must equal the deficit exactly:
 *   node scripts/registerCreatedRows.mjs --milestone knight-s2 \
 *     --match "City of Charlotte ACFR" --match "Mecklenburg County ACFR"
 *       Write scripts/data/ncCharlotteCreatedIds.json with the unregistered ids,
 *       append it to excluded_ids_files, and re-verify.
 *
 *   # --ids names rows EXACTLY, for a load that extends an existing series by a
 *   # year (where no --match substring can isolate the new rows):
 *   node scripts/registerCreatedRows.mjs --milestone la-city-sco-fy2025 \
 *     --ids c9a78d2f-...,eacbbae4-...
 *
 *   # --pending selects EXACTLY the rows the database logged as inserted and
 *   # nobody registered (treasury.unregistered_budget_rows). Preferred for any
 *   # load after 2026-11-09: no substring to guess, no ids to copy.
 *   node scripts/registerCreatedRows.mjs --milestone plano-fy2017-19 --pending
 *
 *   # --fy NARROWS --match to one or more fiscal years. This is how a FLEET-scale
 *   # series extension is registered: --ids cannot carry 1,080 ids (~39 KB of
 *   # argv) and the loader cannot emit them — treasury_sync_city_budget returns
 *   # rows_inserted, never the row id.
 *   node scripts/registerCreatedRows.mjs --milestone ca-sco-fy2025 \
 *     --match "CA State Controller" --fy 2025
 *
 * ⚠ It registers whatever is currently unaccounted for. Run it right after YOUR
 * load, not after someone else's — otherwise you file their rows under your name.
 * It always prints the breakdown by entity and source first so you can check that
 * what it is about to register is actually yours.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { getSupabase, fetchScopeRows } from './lib/scopeDb.mjs';
import { appendIds, rowKey, selectCreatedRows, summarizeIdSelection } from './lib/createdRowSelection.mjs';

/** Above this many ids the selection is shown per source, not per row. */
const ID_LISTING_MAX = 50;

const BASELINE = 'scripts/data/scopeBaseline.json';

/**
 * Rows the database logged as inserted that are in no exclusion list
 * (treasury.unregistered_budget_rows, migration 20261109200000). Paged by id,
 * like every other read here.
 */
async function fetchLoggedUnregistered(supabase) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .schema('treasury').from('unregistered_budget_rows')
      .select('id, name, state, fiscal_year, data_source')
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`fetch unregistered_budget_rows: ${error.message}`);
    if (!data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

const camel = (s) => s.replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^./, (c) => c.toLowerCase());

async function main() {
  const milestone = process.argv.includes('--milestone')
    ? process.argv[process.argv.indexOf('--milestone') + 1]
    : null;

  // ⚠⚠ PARSED AND VALIDATED BEFORE THE DATABASE IS TOUCHED. fetchScopeRows
  // reads every scope row and takes minutes; a typo in --fy used to fail after
  // that wait, or not at all when the deficit was already zero.
  const matchArgs = process.argv.reduce(
    (acc, a, i) => (a === '--match' && process.argv[i + 1] ? [...acc, process.argv[i + 1]] : acc), [],
  );
  // ⚠ REPEATABLE, and the ONLY selector that can name rows EXACTLY. `--match`
  // keys on `name, state :: data_source`, which carries NO fiscal year. That is
  // enough for a new entity, where the entity or the source is itself new — but
  // not for a load that EXTENDS an existing series by a year: the entity and
  // the source are already there for every prior year, so no substring selects
  // the new rows and nothing else. LA City's FY2025 State Controller pair was
  // the first such load, and `--match` could not register it at any width.
  //
  // ⚠ This does NOT relax the reconciliation guard below: the union must still
  // equal the deficit EXACTLY. `--ids` only lets the operator name rows
  // precisely instead of by substring, and every id must be a real, not-yet-
  // registered row — so a typo refuses outright rather than quietly selecting
  // fewer rows than the operator meant.
  const idArgs = process.argv.reduce(
    (acc, a, i) => (a === '--ids' && process.argv[i + 1] ? [...acc, ...process.argv[i + 1].split(',')] : acc), [],
  ).map((s) => s.trim()).filter(Boolean);
  // ⭐⭐ REPEATABLE, and it NARROWS `--match` — it never widens anything.
  //
  // `--ids` could technically register a series extension, but not at fleet
  // scale: the CA FY2025 load extends ~1,080 series at once, which is ~39 KB of
  // argv, and `treasury_sync_city_budget` returns `rows_inserted` and never the
  // row id, so the loader cannot produce the list in the first place. Measured
  // on the live database 2026-10-31 — 10,425 of 10,453 `CA State Controller -
  // Expenditures` rows are FROZEN, so the substring selects ten thousand rows
  // against a deficit of one thousand and this tool refuses, correctly.
  //
  // ⚠ It filters MATCHES ONLY, never `--ids`. See scripts/lib/createdRowSelection.mjs.
  const fyArgs = process.argv.reduce(
    (acc, a, i) => (a === '--fy' && process.argv[i + 1] ? [...acc, ...process.argv[i + 1].split(',')] : acc), [],
  ).map((s) => s.trim()).filter(Boolean);
  if (fyArgs.some((y) => !/^\d{4}$/.test(y))) {
    console.error(`\n✗ --fy takes four-digit fiscal years, got: ${fyArgs.join(', ')}`);
    process.exit(1);
  }
  // ⚠ A year filter with nothing to filter would select every unregistered row
  // of that year, whoever loaded it — the "you filed their rows under your
  // name" failure this tool warns about, with a narrower-looking flag.
  // ⭐ The insert log (migration 20261109200000) names new rows exactly, so the
  // usual path needs no --match or --ids at all.
  const pending = process.argv.includes('--pending');
  if (pending && (matchArgs.length || idArgs.length || fyArgs.length)) {
    console.error('\n✗ --pending selects every logged unregistered row on its own. Do not combine');
    console.error('  it with --match, --ids or --fy: a mixed selection is harder to check.');
    process.exit(1);
  }
  if (fyArgs.length && !matchArgs.length) {
    console.error('\n✗ --fy narrows --match and cannot select on its own. Add the --match that');
    console.error('  identifies YOUR rows, e.g. --match "CA State Controller" --fy 2025');
    process.exit(1);
  }

  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const excluded = new Set((baseline.excluded_ids_files ?? [])
    .flatMap((f) => JSON.parse(readFileSync(f, 'utf8'))));

  const supabase = await getSupabase();
  const rows = await fetchScopeRows(supabase);
  const nonExcluded = rows.filter((r) => !excluded.has(r.id));
  const deficit = nonExcluded.length - baseline.frozen_row_count;

  console.log(`non-excluded ${nonExcluded.length}  frozen_row_count ${baseline.frozen_row_count}  deficit ${deficit}\n`);

  if (deficit === 0) {
    console.log('✅ nothing to register — every row is accounted for.');
    return;
  }
  if (deficit < 0) {
    console.error(`✗ ${-deficit} frozen row(s) have VANISHED. This tool cannot help: a delete is `
      + 'as serious as an edit. Investigate before doing anything else.');
    process.exit(1);
  }

  // ⭐ The database's own record of what was inserted. Read it first: when it
  // explains the whole deficit there is nothing to guess.
  const logged = await fetchLoggedUnregistered(supabase);
  const nonExcludedIds = new Set(nonExcluded.map((r) => r.id));
  const loggedHere = logged.filter((r) => nonExcludedIds.has(r.id));
  if (logged.length) {
    console.log(`${logged.length} row(s) logged as inserted and unregistered (treasury.unregistered_budget_rows):\n`);
    const byGroup = new Map();
    for (const r of logged) {
      const k = `${r.name ?? '(unknown)'}, ${r.state ?? ''} FY${r.fiscal_year ?? '?'} :: ${(r.data_source ?? '(null)').split('—')[0].trim()}`;
      byGroup.set(k, (byGroup.get(k) ?? 0) + 1);
    }
    for (const [k, n] of [...byGroup.entries()].sort()) console.log(`  ${String(n).padStart(5)}  ${k}`);
    console.log('');
  }
  if (logged.length !== loggedHere.length) {
    // The view reads the in-database mirror; this checkout reads scopeBaseline.json.
    console.log(`⚠ ${logged.length - loggedHere.length} logged row(s) are already registered in this checkout but not in`);
    console.log('  the database mirror. Run node scripts/syncFrozenInvariantState.mjs after merging.\n');
  }

  if (pending) {
    if (!milestone) {
      console.error('✗ --pending needs --milestone <name> to know what file to write.');
      process.exit(1);
    }
    appendIds(idArgs, loggedHere);
    if (!idArgs.length) {
      console.error(`✗ The insert log names no unregistered row, but the deficit is ${deficit}.`);
      console.error('  These rows were inserted before the log existed (2026-11-09) or bypassed it.');
      console.error('  Register them with --match / --ids instead.');
      process.exit(1);
    }
  }

  // ⚠ Show WHAT is about to be registered before registering it. Registering a
  // count without looking is how the wrong rows get filed under the wrong
  // milestone and the accounting stops meaning anything.
  console.log(`${deficit} row(s) are unregistered. Newest-looking candidates by entity and source:\n`);
  const groups = new Map();
  for (const r of nonExcluded) {
    const key = `${r.name ?? '(unknown)'}, ${r.state ?? ''} :: ${(r.data_source ?? '(null)').split('—')[0].trim()}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  // Cannot know which rows are new without the frozen id list, so surface the
  // smallest groups — a fresh load is usually a small, distinct set.
  const ranked = [...groups.entries()].sort((a, b) => a[1] - b[1]).slice(0, 15);
  for (const [k, n] of ranked) console.log(`  ${String(n).padStart(5)}  ${k}`);
  if (loggedHere.length === deficit) {
    console.log('\n✅ The insert log explains the whole deficit. If those rows are your load:');
    console.log('   npm run register:rows -- --milestone <name> --pending\n');
  } else {
    console.log(`\n⚠ The insert log names ${loggedHere.length} of the ${deficit} row(s). The rest were inserted`);
    console.log('  before the log existed (2026-11-09) or bypassed it. Registering them requires');
    console.log('  knowing what you just loaded. If the deficit does not match your load, STOP.\n');
  }

  if (!milestone) {
    console.log('Pass --milestone <name> to register. Nothing written.');
    return;
  }

  if (!matchArgs.length && !idArgs.length) {
    console.error('✗ Refusing to guess. Registering by deficit alone would file arbitrary rows.');
    console.error('  Use --pending when the insert log names your rows (see above), or');
    console.error('  add a --match filter (entity or data_source substring) identifying YOUR rows,');
    console.error('  or --ids with their exact ids when the load extended an existing series,');
    console.error('  e.g. --milestone nc-charlotte --match "Charlotte, NC"');
    console.error('  For a series extended across a whole fleet, narrow a --match by year:');
    console.error('    --milestone ca-sco-fy2025 --match "CA State Controller" --fy 2025');
  }
  // ⚠ REPEATABLE. A milestone is not always one entity: the Knight campaign
  // loads Charlotte AND Mecklenburg County together, and its Florida session
  // loads four cities at once. With a single --match such a milestone cannot be
  // registered at all — no substring selects exactly those rows and nothing
  // else — and the only ways through would have been to register the entities
  // under separate milestone names (the SHARED-FILE bookkeeping that broke the
  // invariant across v2.27-v2.29) or to widen the match until it over-selected.
  //
  // The guard is UNCHANGED and is what matters: the UNION of the matches must
  // still equal the deficit exactly, and each match is reported separately so an
  // over-broad one is visible rather than hidden inside a total that happens to
  // add up.
  if (!matchArgs.length && !idArgs.length) process.exit(1);

  const { selected: mine, perMatch, unknownIds, overlap } = selectCreatedRows({
    rows: nonExcluded, matches: matchArgs, ids: idArgs, fiscalYears: fyArgs,
  });

  const inYears = fyArgs.length ? ` in FY${fyArgs.join(', FY')}` : '';
  for (const { match, count } of perMatch) {
    console.log(`\n--match "${match}"${inYears} selects ${count} row(s).`);
  }
  if (unknownIds.length) {
    console.error(`\n✗ --ids names ${unknownIds.length} id(s) that are not unregistered rows:`);
    for (const id of unknownIds) console.error(`    ${id}`);
    console.error('  Each is mistyped, already registered, or not a budget row. Refusing to write.');
    process.exit(1);
  }
  // ⚠⚠ OUTPUT IS NEVER SIZED BY THE DATA. Listing one line per id, with an
  // Array.find per line, was ~1.9e10 comparisons and 138,300 unreadable lines
  // on the Iowa by-fund load. Past ID_LISTING_MAX the same check is shown per
  // source — rows, distinct entities, year span — which is what an operator can
  // verify against the load they just ran. Small selections are unchanged.
  if (idArgs.length) {
    console.log(`\n--ids selects ${idArgs.length} row(s):`);
    if (idArgs.length <= ID_LISTING_MAX) {
      const byId = new Map(mine.map((r) => [r.id, r]));
      for (const id of idArgs) {
        const r = byId.get(id);
        console.log(`    ${id}  ${rowKey(r)}  FY${r.fiscal_year ?? '?'}`);
      }
    } else {
      for (const g of summarizeIdSelection({ ids: idArgs, rows: mine })) {
        const span = g.minFy === null ? 'FY?' : `FY${g.minFy}-FY${g.maxFy}`;
        console.log(`    ${String(g.count).padStart(7)}  ${g.source}  (${g.entities} entities, ${span})`);
      }
      console.log(`    (too many to list individually; --ids lists each at ${ID_LISTING_MAX} or fewer)`);
    }
  }
  if (overlap) console.log(`  (${overlap} row(s) matched more than one filter; counted once)`);
  console.log(`\nunion selects ${mine.length} row(s); deficit is ${deficit}.`);
  if (mine.length !== deficit) {
    console.error('✗ Those do not agree. Registering a set that does not reconcile is exactly the');
    console.error('  bookkeeping error this tool exists to prevent. Refusing to write.');
    // ⚠⚠ BEFORE BLAMING THE LOAD, CHECK THE TWO EXCLUSION LISTS. This tool reads
    // scopeBaseline.excluded_ids_files; the in-database frozen_invariant_status()
    // RPC reads treasury.frozen_excluded_ids. They are supposed to be one list.
    // On 2026-10-31 they differed by four LIVE rows belonging to an UNMERGED pull
    // request whose data was already in production — the rows were in the mirror
    // and their bookkeeping files existed only on that PR'"'"'s branch. The deficit
    // read four too high and this message read as if the load were wrong.
    console.error('');
    console.error('  If your match looks right, the two exclusion lists may have drifted:');
    console.error('    node scripts/diffFrozenExclusionMirror.mjs');
    console.error('  A file it reports ABSENT FROM THIS CHECKOUT usually belongs to an');
    console.error('  unmerged PR whose rows are already loaded. Register from a branch that');
    console.error('  has it, or merge that PR first. Never re-baseline to force agreement.');
    process.exit(1);
  }

  const file = `scripts/data/${camel(milestone)}CreatedIds.json`;
  writeFileSync(file, `${JSON.stringify(mine.map((r) => r.id).sort(), null, 2)}\n`);
  baseline.excluded_ids_files = [...baseline.excluded_ids_files, file];
  writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`\n✅ wrote ${file} and registered it in ${BASELINE}`);
  console.log('   Next: node scripts/syncFrozenInvariantState.mjs --set-baseline');
  console.log('   (only after the JS harness passes — see reference_frozen_figure_invariant)');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('registerCreatedRows.mjs')) await main();

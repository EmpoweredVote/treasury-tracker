/**
 * Stamp `transcription` on Nebraska APA budget rows — how the figure got off
 * the page and into the row.
 *
 * NO SHEBANG — a test imports this module, and a `#!` breaks `npm test` on
 * Windows. Run it as `node scripts/stampTranscription.mjs`.
 *
 * ⚠ Writes a direct UPDATE by primary key. It does NOT go through
 * `treasury_sync_city_budget`, which is not source-safe: that RPC never updates
 * `data_source` and will overwrite a row or silently insert a duplicate.
 *
 * ── ⛔⛔⛔ THE JOIN KEY IS THE DOCUMENT ──────────────────────────────────────
 *
 * `source_url`, not the entity name. #484's reader-facing register keys on
 * `${entity}|${state}|${fy}|${dataset}` and renders NOTHING when a name is a
 * character off — silently, with every test green. A `source_url` is the same
 * string the loader itself wrote onto the row, so this join cannot miss
 * quietly. Measured 2026-12-15: 2,166 of 2,166 register documents matched
 * exactly one live row apiece, 0 ambiguous, 0 unmatched.
 *
 * ⭐ AND SINCE 2026-12-16, A SECOND RULE THAT DOES NOT. The FY2001-11 county
 * query families have no document to join: their figures were parsed from the
 * APA's own CSV, so they are decided by `data_source`, exactly as the other
 * four axes are. See QUERY_ROUTE_TRANSCRIPTION in lib/neTranscription.mjs for
 * why that is not the false-born_digital mistake this module exists to prevent.
 * A row that somehow had BOTH kinds of evidence, disagreeing, makes planStamps
 * throw rather than let the argument order decide.
 *
 * ── ⚠⚠ WHY THE DEFAULT FILTER IS THE THIRTEEN FAMILIES ───────────────────────
 *
 * Every row this script can classify is a Nebraska APA filing, so a run with no
 * filter would read a rationed table end to end to stamp at most 29,500 rows.
 * The default narrows the READ only; the decision stays in `planStamps`, so a
 * narrowed run can stamp no row a full run would not — only fewer.
 *
 * Usage:
 *   node --env-file=.env scripts/stampTranscription.mjs --dry-run
 *   node --env-file=.env scripts/stampTranscription.mjs
 *   node --env-file=.env scripts/stampTranscription.mjs --verify
 *   node --env-file=.env scripts/stampTranscription.mjs --source='...one family...'
 *
 * ⚠⚠ PREFER `--source=` (exact, repeatable) OVER `--like=`. A prefix LIKE
 * cannot use the `data_source` index under this database's ICU collation, so it
 * sequentially scans the whole table on EVERY page: 60,755 against 698,
 * measured. scripts/lib/budgetRead.mjs holds the plans and the reasoning.
 */
import { readFileSync } from 'node:fs';

import {
  TRANSCRIPTION_VALUES, CENSUS_SOURCES, NE_APA_DOCUMENT_FAMILIES,
  QUERY_ROUTE_TRANSCRIPTION, buildUrlMap, planStamps, transcriptionForFamily,
} from './lib/neTranscription.mjs';
import {
  parseReadFilter, describeReadFilter, unmatchedSources, readBudgetRowsByKey,
} from './lib/budgetRead.mjs';

const PAGE_SIZE = 1000;
const CHUNK = 500;

/**
 * Every family this script can classify: nine read document by document, plus
 * the four FY2001-11 query families — two county, two municipal — decided by
 * their ROUTE.
 *
 * ⚠ The route families must be in the DEFAULT filter, not just reachable by
 * `--source=`. A classified family outside the default read is one `--verify`
 * never checks, which is how an axis quietly comes undone after a reload.
 */
export const NE_APA_FAMILIES = Object.freeze([
  ...NE_APA_DOCUMENT_FAMILIES,
  ...Object.keys(QUERY_ROUTE_TRANSCRIPTION),
]);

export function loadCensuses() {
  return CENSUS_SOURCES.map((s) => ({
    ...s,
    census: JSON.parse(readFileSync(s.file, 'utf8')),
  }));
}

let _supabase;
async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    // ⚠ A run that cannot reach its source must NOT look like a clean pass.
    // ⚠⚠ process.exitCode, NOT process.exit(): process.exit() aborts with a
    // libuv assertion on Windows AFTER the message prints, so the shell sees
    // 127 and a deliberate verdict reads as a crash.
    console.error('INCONCLUSIVE: no SUPABASE_SERVICE_KEY, so nothing was read or stamped.');
    process.exitCode = 2;
    return null;
  }
  _supabase = createClient(url, key);
  return _supabase;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const verify = process.argv.includes('--verify');
  const asked = parseReadFilter(process.argv.slice(2));
  const filter = (asked.sources || asked.like)
    ? asked
    : { sources: [...NE_APA_FAMILIES], like: null };

  const client = await getSupabase();
  if (!client) return;

  const map = buildUrlMap(loadCensuses());
  const byValue = {};
  for (const { value } of map.values()) byValue[value] = (byValue[value] ?? 0) + 1;
  console.log(`${map.size.toLocaleString()} document(s) classified from ${CENSUS_SOURCES.length} censuses:`);
  for (const [v, n] of Object.entries(byValue).sort()) console.log(`  ${String(n).padStart(6)}  ${v}`);

  const rows = await readBudgetRowsByKey(client, {
    select: 'id, data_source, source_url, transcription',
    filter,
    pageSize: PAGE_SIZE,
  });
  console.log(`\n${describeReadFilter(filter)}`);
  console.log(`read ${rows.length.toLocaleString()} budget row(s)`);

  // ⚠⚠ AN EXACT VALUE FAILS CLOSED. A typo'd --source reads zero rows, stamps
  // nothing and prints a perfectly clean "(nothing to do)". Refuse instead —
  // including under --dry-run, because a dry run that silently measured nothing
  // is what gets trusted before the real one.
  const missing = unmatchedSources(filter, rows);
  if (missing.length > 0) {
    console.error(`\n✗ ${missing.length} requested --source value(s) matched NO row:`);
    for (const m of missing) console.error(`    ${JSON.stringify(m)}`);
    console.error('\n  Nothing was stamped. An exact value that matches nothing is almost always');
    console.error('  a typo or a renamed family — and it would otherwise look like a clean pass.');
    process.exitCode = 1;
    return;
  }

  const changes = planStamps(rows, map, QUERY_ROUTE_TRANSCRIPTION);

  // What the table would say afterwards, for the row counts that prove the run.
  const after = {};
  for (const r of rows) {
    const hit = map.get(r.source_url);
    const route = transcriptionForFamily(r.data_source);
    const v = hit ? hit.value : (route ?? r.transcription ?? 'unknown');
    after[v] = (after[v] ?? 0) + 1;
  }
  console.log('\nthese rows would then carry:');
  for (const v of TRANSCRIPTION_VALUES) {
    if (after[v]) console.log(`  ${String(after[v]).padStart(6)}  ${v}`);
  }

  const counts = {};
  for (const c of changes) counts[`${c.transcription}  (${c.from})`] = (counts[`${c.transcription}  (${c.from})`] ?? 0) + 1;
  console.log(`\n${changes.length.toLocaleString()} row(s) would change:`);
  for (const [k, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(6)}  ${k}`);
  }
  if (changes.length === 0) console.log('  (nothing to do)');

  if (verify) {
    // ⛔⛔ A LOAD IS NOT A STAMP. Any delete-and-reinsert un-stamps its own rows
    // and no partition gate in the repo can see it, because the gates count by
    // `data_source` and never read an axis column.
    if (changes.length > 0) {
      console.error(`\n✗ ${changes.length} row(s) are classified and do not carry it. Re-run the stamper.`);
      process.exitCode = 1;
      return;
    }
    console.log('\n✅ every classified document carries exactly what its census says.');
    return;
  }

  if (dryRun) {
    console.log('\n--dry-run: no writes performed.');
    return;
  }

  // ⚠ Batched by explicit ID list, never by re-deriving the rule in SQL. The
  // classification lives in planStamps (unit-tested) and nowhere else.
  const byStamp = new Map();
  for (const c of changes) {
    if (!byStamp.has(c.transcription)) byStamp.set(c.transcription, []);
    byStamp.get(c.transcription).push(c.id);
  }

  let written = 0;
  for (const [value, ids] of byStamp) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const batch = ids.slice(i, i + CHUNK);
      const { error } = await client
        .schema('treasury')
        .from('budgets')
        .update({ transcription: value })
        .in('id', batch);
      if (error) throw new Error(`stamp ${value} batch at ${i}: ${error.message}`);
      written += batch.length;
      console.log(`  ...${written}/${changes.length}`);
    }
  }
  console.log(`\nstamped ${written.toLocaleString()} row(s).`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('stampTranscription.mjs')) await main();

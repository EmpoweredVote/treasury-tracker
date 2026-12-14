/**
 * Stamp `audit_grade` on budget rows whose `data_source` is in the audit-grade
 * registry.
 *
 * NO SHEBANG — a test imports this module, and a `#!` breaks `npm test` on Windows.
 *
 * ⚠ Writes a direct UPDATE by primary key. It does NOT go through
 * `treasury_sync_city_budget`, which is not source-safe: that RPC never updates
 * `data_source` and will overwrite a row or silently insert a duplicate.
 *
 * ⚠ Refuses to stamp any row lacking a `source_url`. A grade whose justifying
 * document cannot be retrieved is an unfalsifiable claim about a government's
 * books. The database enforces this too
 * (`budgets_graded_rows_need_a_source_url`); this keeps the script from even
 * attempting a write the constraint would reject.
 *
 * ⚠ Sources absent from the registry are LEFT ALONE, not defaulted. The MN OSA
 * City/County Finances Report is deliberately unregistered — its audit status is
 * unverified — so Duluth, Saint Paul, Ramsey County and Saint Louis County keep
 * `unknown`. Silence about assurance is the honest output.
 *
 * Usage:
 *   node scripts/stampAuditGrade.mjs --dry-run
 *   node scripts/stampAuditGrade.mjs
 *   node scripts/stampAuditGrade.mjs \
 *     --source='Nebraska Auditor of Public Accounts — County Audit Report (cash basis)' \
 *     --source='Nebraska Auditor of Public Accounts — County Audit Report (modified cash basis)' \
 *     --source='Nebraska Auditor of Public Accounts — County Audit Report (GAAP basis)'
 *   node scripts/stampAuditGrade.mjs --like='Nebraska%'   # slower, see below
 *
 * ⚠⚠ PREFER `--source=` (exact, repeatable) OVER `--like=`. A prefix LIKE
 * cannot use the `data_source` index under this database's ICU collation, so it
 * sequentially scans the whole table on EVERY page: 60,755 against 698 per page,
 * measured. scripts/lib/budgetRead.mjs holds the plans and the reasoning.
 *
 * Spec: .planning/KNIGHT-COMMUNITIES-SEEDING.md §3
 */

import { gradeFor } from './data/auditGradeRegistry.mjs';
import {
  parseReadFilter, describeReadFilter, unmatchedSources, readBudgetRowsByKey,
} from './lib/budgetRead.mjs';

const PAGE_SIZE = 1000;

/**
 * Decide which rows to stamp. Pure — no I/O, no mutation of the input.
 *
 * @param {{id: string, data_source?: string|null, source_url?: string|null}[]} rows
 * @returns {{id: string, audit_grade: string, entryId: string}[]}
 */
export function planStamps(rows) {
  const out = [];
  for (const row of rows) {
    const url = row?.source_url;
    if (typeof url !== 'string' || url.trim() === '') continue;
    // ⚠⚠ THE SECOND ARGUMENT IS WHAT MAKES A MIXED SOURCE GRADEABLE. Minnesota's
    // audit duty follows the entity's statutory class, not the source string, so
    // `gradeFor` needs the entity. A row with no context still classifies — the
    // branching entry falls back to its own WEAKER value — so an un-enriched
    // caller under-states assurance rather than inventing it.
    const { value, entryId } = gradeFor(row?.data_source, row?.context ?? null);
    // entryId is non-null ONLY when a real classification happened, so this
    // never stamps the unknown value.
    if (entryId === null) continue;
    out.push({ id: row.id, audit_grade: value, entryId });
  }
  return out;
}

let _supabase;
async function getSupabase() {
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
 * ⛔⛔ PAGED BY KEY, NOT BY OFFSET — and it used to be by offset, which is
 * almost certainly why this axis was never stamped at all.
 *
 * `treasury.budgets` passed 797,000 rows. A `.range()` sweep of it is a deep
 * OFFSET scan: Postgres walks and discards everything before each page, so the
 * cost grows page by page until the read dies with `canceling statement due to
 * statement timeout` — partway through, having read most of a rationed table
 * and written nothing. `stampAccountingBasis.mjs` was found doing exactly this
 * on 2026-12-08 and fixed the same way; this file had the identical defect in
 * two places, and the Nebraska county family it was meant to grade still read
 * `audit_grade: unknown` on all 1,616 rows.
 *
 * ⚠ A stamper that cannot finish does not announce itself. It leaves an axis
 * silently unset, which looks exactly like an axis nobody registered.
 *
 * ⚠⚠ The narrowing filter NARROWS THE READ ONLY, never the decision —
 * classification stays in `planStamps`. A whole-table read spends the daily
 * Disk IO budget this database is rationed by (ev-cto decision 0038).
 *
 * The cursor, the filter and the DISTINCT guard now live once, in
 * scripts/lib/budgetRead.mjs, rather than in a copy per script.
 */
async function readAllRows(client, filter) {
  return readBudgetRowsByKey(client, {
    select: 'id, data_source, source_url, audit_grade, municipality_id, fiscal_year',
    filter,
    pageSize: PAGE_SIZE,
  });
}

/** ⚠ Paged with a total order and DISTINCT ids asserted — the defect that has
 *  bitten four times (reference_paged_reads_need_total_order). */
async function readAllMunicipalities(client) {
  const rows = [];
  let after = null;
  for (;;) {
    let q = client
      .schema('treasury')
      .from('municipalities')
      .select('id, name, state, entity_type')
      .order('id')
      .limit(PAGE_SIZE);
    if (after !== null) q = q.gt('id', after);
    const { data, error } = await q;
    if (error) throw new Error(`readAllMunicipalities: ${error.message}`);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    after = page[page.length - 1].id;
    if (rows.length >= 1000000) {
      throw new Error('readAllMunicipalities: refusing to continue past 1,000,000 rows — '
        + 'the key cursor is not advancing.');
    }
  }
  const ids = new Set(rows.map((r) => r.id));
  if (ids.size !== rows.length) {
    throw new Error(`PAGING DEFECT: ${rows.length} municipalities, ${ids.size} distinct ids`);
  }
  return rows;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const filter = parseReadFilter(process.argv.slice(2));
  const client = await getSupabase();

  const rawRows = await readAllRows(client, filter);
  console.log(describeReadFilter(filter));
  console.log(`read ${rawRows.length.toLocaleString()} budget rows`);

  // ⚠⚠ AN EXACT VALUE FAILS CLOSED. A typo'd --source reads zero rows, grades
  // nothing, and prints a perfectly clean "(nothing to do)". Refuse instead —
  // including under --dry-run, because a dry run that silently measured
  // nothing is what gets trusted before the real one.
  const missing = unmatchedSources(filter, rawRows);
  if (missing.length > 0) {
    console.error(`\n✗ ${missing.length} requested --source value(s) matched NO row:`);
    for (const m of missing) console.error(`    ${JSON.stringify(m)}`);
    console.error('\n  Nothing was graded. An exact value that matches nothing is almost always a');
    console.error('  typo or a renamed family — and it would otherwise look like a clean pass.');
    // ⚠ process.exitCode, NOT process.exit() — process.exit() aborts with a
    // libuv assertion on Windows after the message prints, so the shell sees
    // 127 instead of 1. See scripts/captureFrozenSnapshot.mjs.
    process.exitCode = 1; return;
  }

  // ⚠ Entity context for the branching entries. Read ONCE and joined in memory —
  // a per-row lookup would be 200k+ round trips.
  const municipalities = await readAllMunicipalities(client);
  const byMuni = new Map(municipalities.map((m) => [m.id, m]));
  console.log(`read ${municipalities.length.toLocaleString()} municipalities`);

  const rows = rawRows.map((r) => {
    const m = byMuni.get(r.municipality_id);
    return m
      ? { ...r, context: { entityType: m.entity_type, name: m.name, state: m.state, fiscalYear: r.fiscal_year } }
      : r;
  });

  const planned = planStamps(rows);
  // Only write rows whose grade would actually change — a no-op UPDATE still
  // touches the row and is not free.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const changes = planned.filter((p) => byId.get(p.id)?.audit_grade !== p.audit_grade);

  const counts = {};
  for (const c of changes) counts[c.entryId] = (counts[c.entryId] ?? 0) + 1;

  console.log(`\n${planned.length.toLocaleString()} row(s) classify; ${changes.length.toLocaleString()} would change:`);
  for (const [entryId, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${entryId.padEnd(28)} ${String(n).padStart(7)}`);
  }
  if (Object.keys(counts).length === 0) console.log('  (nothing to do)');

  if (dryRun) {
    console.log('\n--dry-run: no writes performed.');
    return;
  }

  // ⚠ Batched by explicit ID list, NOT by re-deriving the match pattern in SQL.
  // The classification lives in planStamps (unit-tested) and nowhere else; a
  // WHERE data_source = ... here would be a second, untested copy of the rule
  // that could drift from the registry. Chunked because a URL-encoded `in`
  // list has a practical length limit.
  const CHUNK = 500;
  const byGrade = new Map();
  for (const c of changes) {
    if (!byGrade.has(c.audit_grade)) byGrade.set(c.audit_grade, []);
    byGrade.get(c.audit_grade).push(c.id);
  }

  let written = 0;
  for (const [grade, ids] of byGrade) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const batch = ids.slice(i, i + CHUNK);
      const { error } = await client
        .schema('treasury')
        .from('budgets')
        .update({ audit_grade: grade })
        .in('id', batch);
      if (error) throw new Error(`stamp ${grade} batch at ${i}: ${error.message}`);
      written += batch.length;
      console.log(`  ...${written}/${changes.length}`);
    }
  }
  console.log(`\nstamped ${written.toLocaleString()} row(s).`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('stampAuditGrade.mjs')) await main();

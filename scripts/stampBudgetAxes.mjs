#!/usr/bin/env node
/**
 * SCOPE-02 — stamp `basis` and `reporting_entity` onto treasury.budgets.
 *
 * Classification is PER SOURCE, so the unit of work is a data_source string,
 * never a row. Mirrors scripts/classifyFundScope.mjs, including its partition
 * gate: before writing anything, assert each entry claims exactly the row count
 * measured at plan time and that claimed + unknown = the table total.
 *
 * ⚠ Do NOT edit an EXPECTED_* number to make the gate pass. The gate failing
 * means a pattern changed behaviour or the table changed underneath, and either
 * needs explaining before a number moves.
 *
 * ── THE UNCLOSED-YEAR RULE ──────────────────────────────────────────────────
 * No row may be `actual` for a fiscal year that has not closed. Several cities
 * carry FY2026 adopted budgets; if a pattern ever claimed one as an actual this
 * would catch it before the write, not after.
 *
 * Usage:
 *   node scripts/stampBudgetAxes.mjs --dry-run
 *   node scripts/stampBudgetAxes.mjs
 *   node scripts/stampBudgetAxes.mjs --reset
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_KEY (source .env first).
 */

import { parseArgs } from 'node:util';
import {
  BASIS, BASIS_VALUES, REPORTING_ENTITY, REPORTING_ENTITY_VALUES,
  classifyAxis, validateAxisRegistry,
} from './lib/budgetAxes.mjs';
import { BASIS_REGISTRY } from './data/basisRegistry.mjs';
import { REPORTING_ENTITY_REGISTRY } from './data/reportingEntityRegistry.mjs';
import { chunkForIn } from './lib/inChunks.mjs';
import { readBudgetRowsByKey } from './lib/budgetRead.mjs';
import { EXPECTED_BASIS_ROWS, EXPECTED_REPORTING_ENTITY_ROWS } from './data/budgetAxisExpectations.mjs';
import { hasFiscalYearClosed, fiscalYearEndDate } from './lib/fiscalYearClosed.mjs';

// ⛔ EXPECTED_BASIS_ROWS and EXPECTED_REPORTING_ENTITY_ROWS MOVED OUT, to
// scripts/data/budgetAxisExpectations.mjs, beside the OTHER expectation table
// (fundScopeExpectations.mjs). They sat here behind this file's shebang, which
// a test may not import — so the two tables could never be compared, and the
// same stale-number bug landed four times. Re-exported so existing importers
// and the docs' described API keep working.
export { EXPECTED_BASIS_ROWS, EXPECTED_REPORTING_ENTITY_ROWS } from './data/budgetAxisExpectations.mjs';

// ⛔ `LAST_CLOSED_FY = 2025` used to live here, one number for the whole fleet.
// It is replaced by hasFiscalYearClosed(), which reads each row's own
// `fiscal_year_start_month` — see scripts/lib/fiscalYearClosed.mjs for what the
// constant got wrong and in which direction.

// ⚠⚠ Chunked by ENCODED LENGTH, not by member count — see scripts/lib/inChunks.mjs
// for the live run this cost (`write basis for ny-osc-municipal: Bad Request`,
// twenty-three families in).

let _supabase = null;
async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('Missing SUPABASE_SERVICE_KEY (set it in .env). Use --dry-run for a no-write pass.');
    process.exit(1);
  }
  _supabase = createClient(url, key);
  return _supabase;
}

/**
 * Every distinct (data_source, fiscal_year) with its row count, plus how many
 * rows of each source currently carry each `basis` / `reporting_entity` value
 * (so the write can skip rows that already carry their entry's value).
 *
 * ⛔ PAGED BY KEY through scripts/lib/budgetRead.mjs since 2026-12-14. This
 * read used an OFFSET window over (data_source, fiscal_year, id); at ~801k rows
 * every page re-walked every row before it. The shared reader holds the key
 * cursor and the DISTINCT-ids guard. The earlier total-order lesson still
 * applies and is satisfied by construction: the cursor is the primary key.
 * (Measured 2026-08: with NO order this read counted ~2/3 of a 217,722-row
 * table, a different 2/3 every run, while the total came out right.)
 */
async function fetchSourceYearCounts(supabase) {
  const rows = await readBudgetRowsByKey(supabase, {
    select: 'id, data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity',
  });
  const counts = new Map(); // data_source -> { rows, years, current: { basis, reporting_entity } }
  for (const r of rows) {
    if (!counts.has(r.data_source)) {
      counts.set(r.data_source, {
        rows: 0, years: new Map(), current: { basis: new Map(), reporting_entity: new Map() },
      });
    }
    const g = counts.get(r.data_source);
    g.rows += 1;
    // ⚠ Keyed by (fiscal_year, start month): the unclosed-year rule cannot be
    // answered by the year alone. See scripts/lib/fiscalYearClosed.mjs.
    const fyKey = `${r.fiscal_year}|${r.fiscal_year_start_month ?? ''}`;
    g.years.set(fyKey, (g.years.get(fyKey) ?? 0) + 1);
    for (const col of ['basis', 'reporting_entity']) {
      g.current[col].set(r[col], (g.current[col].get(r[col]) ?? 0) + 1);
    }
  }
  return counts;
}

function planAxis(counts, registry, legalValues, unknownValue, expected, axisName) {
  const byEntry = new Map();
  let unknownRows = 0;
  const unknownStrings = new Set();
  const violations = [];

  for (const [source, g] of counts) {
    const { value, entryId } = classifyAxis(source, registry, legalValues, unknownValue);
    if (!entryId) {
      unknownRows += g.rows;
      unknownStrings.add(source);
      continue;
    }
    if (!byEntry.has(entryId)) byEntry.set(entryId, { value, rows: 0, strings: [], stale: 0 });
    const e = byEntry.get(entryId);
    e.rows += g.rows;
    e.strings.push(source);
    // Rows of this source that do NOT already carry the entry's value.
    e.stale += g.rows - (g.current?.[axisName]?.get(value) ?? 0);

    // The unclosed-year rule, asked PER FISCAL CALENDAR. It used to compare
    // the year against one fleet-wide constant, which cannot be right for
    // everybody at once: on 2026-12-16 a September-end FY2026 has been closed
    // for two and a half months while a calendar-year FY2026 still has a
    // fortnight to run. See scripts/lib/fiscalYearClosed.mjs.
    if (axisName === 'basis' && value === BASIS.ACTUAL) {
      for (const [fyKey, n] of g.years) {
        const [fyStr, monthStr] = fyKey.split('|');
        const fy = Number(fyStr);
        const startMonth = monthStr === '' ? null : Number(monthStr);
        if (!hasFiscalYearClosed(fy, startMonth)) {
          violations.push({ source, fy, rows: n, entryId, startMonth });
        }
      }
    }
  }

  const mismatches = [];
  for (const [id, want] of Object.entries(expected)) {
    const got = byEntry.get(id)?.rows ?? 0;
    if (got !== want) mismatches.push({ id, want, got });
  }
  for (const id of byEntry.keys()) {
    if (!(id in expected)) mismatches.push({ id, want: 0, got: byEntry.get(id).rows });
  }

  return { byEntry, unknownRows, unknownStrings, mismatches, violations };
}

function report(axisName, plan, totalRows) {
  console.log(`\n── ${axisName} ──`);
  const claimed = [...plan.byEntry.values()].reduce((a, e) => a + e.rows, 0);
  for (const [id, e] of [...plan.byEntry].sort((a, b) => b[1].rows - a[1].rows)) {
    const stale = e.stale ? `  ⟵ ${e.stale} row(s) would change` : '';
    console.log(`  ${id.padEnd(26)} ${e.value.padEnd(22)} ${String(e.rows).padStart(6)} rows  ${e.strings.length} strings${stale}`);
  }
  console.log(`  ${'unknown'.padEnd(26)} ${''.padEnd(22)} ${String(plan.unknownRows).padStart(6)} rows  ${plan.unknownStrings.size} strings`);
  console.log(`  claimed ${claimed.toLocaleString()} + unknown ${plan.unknownRows.toLocaleString()} = ${(claimed + plan.unknownRows).toLocaleString()} / ${totalRows.toLocaleString()}`);
  return claimed;
}

/**
 * Write ONLY the rows that do not already carry their entry's value.
 *
 * ⚠ Until 2026-12-14 this rewrote every claimed row (~730k) on every run, even
 * when nothing changed — a large write against a rationed Disk IO budget
 * (CLAUDE.md, ev-cto decision 0038). `.neq(column, value)` narrows the UPDATE to
 * stale rows (both columns are NOT NULL, so neq cannot skip a NULL), and an
 * entry with no stale rows is not touched at all. The `data_source IN (...)`
 * filter uses idx_budgets_data_source_gate.
 */
async function writeAxis(supabase, column, plan) {
  let total = 0;
  for (const [id, e] of plan.byEntry) {
    if (!e.stale) continue;
    let n = 0;
    for (const chunk of chunkForIn(e.strings)) {
      const { error, count } = await supabase
        .schema('treasury').from('budgets')
        .update({ [column]: e.value }, { count: 'exact' })
        .in('data_source', chunk)
        .neq(column, e.value);
      if (error) throw new Error(`write ${column} for ${id}: ${error.message}`);
      n += count ?? 0;
    }
    total += n;
    console.log(`  wrote ${column}=${e.value} for ${id}: ${n} row(s) changed (planned ${e.stale})`);
  }
  if (!total) console.log(`  ${column}: nothing to change — every claimed row already carries its value`);
  return total;
}

async function main() {
  const { values: argv } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, reset: { type: 'boolean' }, force: { type: 'boolean' } },
  });

  for (const [name, reg, vals, unk] of [
    ['basis', BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN],
    ['reporting_entity', REPORTING_ENTITY_REGISTRY, REPORTING_ENTITY_VALUES, REPORTING_ENTITY.UNKNOWN],
  ]) {
    const v = validateAxisRegistry(reg, vals, unk);
    if (!v.ok) {
      console.error(`✗ ${name} registry invalid:`, JSON.stringify(v, null, 2));
      process.exit(1);
    }
  }

  const supabase = await getSupabase();

  if (argv.reset) {
    const { error } = await supabase.schema('treasury').from('budgets')
      .update({ basis: 'unknown', reporting_entity: 'unknown' })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw new Error(`reset: ${error.message}`);
    console.log('reset: every row back to unknown/unknown');
    return;
  }

  const counts = await fetchSourceYearCounts(supabase);
  const totalRows = [...counts.values()].reduce((a, g) => a + g.rows, 0);
  console.log(`read ${counts.size} distinct data_source strings over ${totalRows.toLocaleString()} rows`);

  const basisPlan = planAxis(counts, BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN, EXPECTED_BASIS_ROWS, 'basis');
  const entityPlan = planAxis(counts, REPORTING_ENTITY_REGISTRY, REPORTING_ENTITY_VALUES,
    REPORTING_ENTITY.UNKNOWN, EXPECTED_REPORTING_ENTITY_ROWS, 'reporting_entity');

  report('basis', basisPlan, totalRows);
  report('reporting_entity', entityPlan, totalRows);

  if (basisPlan.violations.length) {
    console.error(`\n✗ UNCLOSED-YEAR RULE: ${basisPlan.violations.length} source-year(s) would be stamped 'actual' for a fiscal year that has NOT ENDED YET:`);
    // ⚠ The message names the END DATE and the calendar it came from, because
    // "FY2026 is not closed" is not a fact on its own — it depends entirely on
    // the start month, and a reader who cannot see which one was used cannot
    // tell a correct refusal from a wrong one.
    for (const v of basisPlan.violations.slice(0, 20)) {
      const ends = v.startMonth
        ? `ends ${fiscalYearEndDate(v.fy, v.startMonth)} (starts month ${v.startMonth})`
        : 'NO fiscal_year_start_month recorded — treated as the latest possible end, 31 Dec';
      console.error(`    ${v.entryId}  FY${v.fy}  ${v.rows} rows  ${ends}  ${v.source}`);
    }
    process.exit(1);
  }

  const allMismatches = [...basisPlan.mismatches.map((m) => ({ axis: 'basis', ...m })),
    ...entityPlan.mismatches.map((m) => ({ axis: 'reporting_entity', ...m }))];
  if (allMismatches.length) {
    console.error('\n✗ PARTITION GATE FAILED — an entry did not claim what was measured:');
    for (const m of allMismatches) console.error(`    ${m.axis}/${m.id}: expected ${m.want}, got ${m.got}`);
    if (!argv.force) {
      console.error('  Fix the pattern, do NOT edit the expected number. --force overrides deliberately.');
      process.exit(1);
    }
    console.error('  --force given: proceeding despite the mismatches above.');
  } else {
    console.log('\n✅ partition gate: every entry claims exactly what was measured');
  }

  if (argv['dry-run']) {
    console.log('\n(dry run — nothing written)');
    return;
  }

  await writeAxis(supabase, 'basis', basisPlan);
  await writeAxis(supabase, 'reporting_entity', entityPlan);
  console.log('\n✅ written');
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });

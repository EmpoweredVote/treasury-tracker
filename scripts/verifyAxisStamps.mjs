#!/usr/bin/env node
/**
 * Assert that every row a registry CLAIMS actually CARRIES the value it claims.
 *
 * (Shebang is correct HERE — this is an entry-point script with a main guard.
 * It would NOT be correct in scripts/lib/, where it breaks the Vite transform
 * on a CRLF checkout; see tests/waSao.test.mjs. The logic lives in
 * scripts/lib/axisStamps.mjs so it can be unit-tested without a database.)
 *
 * ⚠⚠ READ scripts/lib/axisStamps.mjs FIRST for why this exists. In short: the
 * three partition gates count rows by `data_source` and never read the axis
 * column, so a delete-and-reinsert un-stamps its own rows and every gate in
 * the repo stays green over it.
 *
 * Usage:
 *   node scripts/verifyAxisStamps.mjs
 *   node scripts/verifyAxisStamps.mjs \
 *     --source 'Nebraska Auditor of Public Accounts — County Audit Report (cash basis)' \
 *     --source 'Nebraska Auditor of Public Accounts — County Audit Report (GAAP basis)'
 *   node scripts/verifyAxisStamps.mjs --like "WA State Auditor — Duvall%"
 *
 * ⛔⛔ THIS READ WAS OFFSET-PAGED UNTIL 2026-12-14. An offset window — a
 * `range` call over a from/to pair — is a deep OFFSET scan: Postgres walks and
 * discards everything before each page. `stampAccountingBasis.mjs` had been
 * fixed for the identical defect six days earlier while this copy went on doing
 * it. That is the argument for one implementation: scripts/lib/budgetRead.mjs
 * now holds the cursor, the filter and the DISTINCT guard for all three callers.
 *
 * ⚠ The sentence above deliberately avoids writing that call out in full:
 * tests/pagedReadOrdering.test.mjs greps the source for it and does not strip
 * block comments, so describing the defect in prose re-introduces it as a
 * finding. The gate is right to be literal; this is the cheaper side to bend.
 *
 * ⚠⚠ PREFER `--source` (exact, repeatable) OVER `--like`. A prefix LIKE cannot
 * use the `data_source` index under this database's ICU collation, so it
 * sequentially scans the whole table on EVERY page: 60,755 against 698, measured.
 */
import { pathToFileURL } from 'node:url';
import { AXES, unstampedRows, branchingEntryIds } from './lib/axisStamps.mjs';
import {
  parseReadFilter, describeReadFilter, unmatchedSources, readBudgetRowsByKey,
} from './lib/budgetRead.mjs';

const PAGE = 1000;

async function allRows(client, filter) {
  return readBudgetRowsByKey(client, {
    select: 'id,data_source,basis,reporting_entity,audit_grade,accounting_basis,fund_scope',
    filter,
    pageSize: PAGE,
  });
}

async function main() {
  const filter = parseReadFilter(process.argv.slice(2));

  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    // ⚠ A check that cannot reach its source must NOT look like a clean pass.
    // ⚠⚠ process.exitCode, NOT process.exit(). process.exit() aborts with a
    // libuv assertion on Windows — "!(handle->flags & UV_HANDLE_CLOSING)" —
    // AFTER the message prints, so the shell sees 127 and every caller reads a
    // deliberate verdict as a crash. Measured 2026-12-14 on all three branches
    // of this file; same lesson as scripts/captureFrozenSnapshot.mjs.
    console.error('INCONCLUSIVE: no SUPABASE_SERVICE_KEY, so no stamp was checked.');
    process.exitCode = 2; return;
  }
  const client = createClient(url, key);

  const rows = await allRows(client, filter);
  console.log(describeReadFilter(filter));
  console.log(`read ${rows.length.toLocaleString()} budget row(s)\n`);

  // ⚠⚠ A CHECK THAT READ NOTHING MUST NOT PRINT A TICK. An exact --source
  // fails closed: one typo reads zero rows and every axis then reports
  // "✅ every claimed row carries its entry's value" over an empty set. That is
  // the same false clean pass the missing-key branch above refuses, so it exits
  // the same way — INCONCLUSIVE (2), not pass (0) and not fail (1).
  const missing = unmatchedSources(filter, rows);
  if (missing.length > 0) {
    console.error(`INCONCLUSIVE: ${missing.length} requested --source value(s) matched NO row, `
      + 'so nothing was checked for them:');
    for (const m of missing) console.error(`    ${JSON.stringify(m)}`);
    process.exitCode = 2; return;
  }

  let bad = 0;
  for (const axis of AXES) {
    const miss = unstampedRows(rows, axis.registry, axis.legal, axis.unknown, axis.column);
    const skipped = branchingEntryIds(axis.registry);
    const note = skipped.length ? `  (not spoken for: ${skipped.join(', ')} — per-row branch)` : '';
    if (!miss.length) {
      console.log(`  ✅ ${axis.column.padEnd(17)} every claimed row carries its entry's value${note}`);
      continue;
    }
    bad += miss.length;
    console.log(`  ✗ ${axis.column.padEnd(17)} ${miss.length} row(s) CLASSIFY but do not carry it${note}`);
    const byEntry = new Map();
    for (const m of miss) {
      const k = `${m.entryId}: expected ${m.expected}, found ${m.actual}`;
      byEntry.set(k, (byEntry.get(k) ?? 0) + 1);
    }
    for (const [k, n] of [...byEntry].sort((a, b) => b[1] - a[1])) {
      console.log(`        ${String(n).padStart(6)}  ${k}`);
    }
    for (const m of miss.slice(0, 5)) console.log(`        e.g. ${m.dataSource}`);
  }

  if (bad) {
    console.error(`\n✗ ${bad} row(s) are claimed by a registry and do not carry the claim.`);
    console.error('  Re-run the stampers. A LOAD IS NOT A STAMP: any delete-and-reinsert');
    console.error('  un-stamps its own rows, and no partition gate can see it.');
    process.exitCode = 1; return;
  }
  console.log('\n✅ every row any registry claims carries exactly what it claims.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Guard: neither sync RPC may write to a budget row belonging to ANOTHER
 * data source.
 *
 * ⚠⚠ WHY A STATIC TEXT CHECK. As in `tests/definerFunctionGrants.test.mjs`:
 * this repo deliberately keeps no database credential in GitHub Actions
 * (PR #90), so CI cannot call these functions. The live proof is the dry run in
 * the PR; this holds the rule afterwards.
 *
 * ── WHAT IT IS PROTECTING ──────────────────────────────────────────────────
 *
 * `treasury_sync_transactions` and `treasury_sync_salary_tree` used to resolve
 * their target on `(municipality_id, fiscal_year, dataset_type)` with
 * `data_source` NOT in the key — narrower than every other write path in the
 * schema. Los Angeles carries `CA State Controller — Government Compensation`
 * salaries rows for FY2009–2016 under the same municipality and dataset_type as
 * `LA City Payroll`; West Hollywood carries them for FY2009–2025.
 *
 * ⛔⛔ For salaries this is not a wrong total. The function DELETEs the resolved
 * row's `budget_line_items` and `budget_categories` before rebuilding them, so a
 * foreign resolution destroys another publisher's whole stored tree. Measured in
 * a rolled-back dry run: an `LA City Payroll` sync at fiscal_year 2015 deleted
 * the GCC row's categories.
 *
 * ⚠ And the fix is NOT just "add data_source to the WHERE". That alone turns a
 * foreign match into a MISS, and a miss takes the INSERT branch — minting a
 * duplicate budget for the same year, which is the documented failure of
 * `treasury_sync_city_budget` (PR #110, 30,786 rows). The third branch, the
 * REFUSAL, is the point.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

function latestBodyOf(fn) {
  const create = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${fn}\\s*\\(`, 'i');
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const text = readFileSync(join(MIGRATIONS, files[i]), 'utf8');
    const m = create.exec(text);
    if (!m) continue;
    const open = text.indexOf('AS $function$', m.index);
    if (open === -1) return { file: files[i], body: null };
    const start = open + 'AS $function$'.length;
    const close = text.indexOf('$function$', start);
    return { file: files[i], body: close === -1 ? null : text.slice(start, close) };
  }
  return null;
}

const flat = (s) => s.replace(/\s+/g, ' ');
const TXN = latestBodyOf('treasury_sync_transactions');
const SAL = latestBodyOf('treasury_sync_salary_tree');

describe('a sync may only write to its own family\'s budget row', () => {
  it('found both function bodies (positive control)', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(TXN).not.toBeNull();
    expect(SAL).not.toBeNull();
    expect(TXN.body.length).toBeGreaterThan(1500);
    expect(SAL.body.length).toBeGreaterThan(1500);
  });

  it('reports nothing for a function that does not exist (vacuity control)', () => {
    expect(latestBodyOf('treasury_sync_nothing_like_this')).toBeNull();
  });

  for (const [label, fn] of [['transactions', () => TXN], ['salaries', () => SAL]]) {
    describe(label, () => {
      it('resolves its budget WITH data_source in the key', () => {
        // ⚠ Pin the whole predicate, not the words — a fragment match passes
        // against dead code. (That mistake was made, and caught by mutation
        // testing, in tests/cursorResumeCron.test.mjs on 2026-12-30.)
        expect(flat(fn().body)).toMatch(/AND dataset_type = (?:v_ds\.dataset_type|'salaries') AND data_source = v_ds\.name/i);
      });

      it('REFUSES when the slot is held by another source, naming it', () => {
        const f = flat(fn().body);
        expect(f).toMatch(/SELECT data_source INTO v_squatter FROM treasury\.budgets/i);
        expect(f).toMatch(/IF v_squatter IS NOT NULL THEN RAISE EXCEPTION/i);
        // the message must carry the other source, or it is unactionable
        expect(f).toMatch(/v_ds\.name, p_fiscal_year, v_squatter/i);
      });

      it('does not simply insert beside a foreign row (no silent duplicate)', () => {
        // The refusal must come BEFORE the INSERT, or a foreign slot mints a
        // second budget for the same (municipality, year, dataset_type).
        const b = fn().body;
        const raise = b.indexOf('v_squatter IS NOT NULL');
        const insert = b.indexOf('INSERT INTO treasury.budgets');
        expect(raise, 'no squatter check at all').toBeGreaterThan(-1);
        expect(insert, 'no budget insert found').toBeGreaterThan(-1);
        expect(raise).toBeLessThan(insert);
      });
    });
  }

  // ⛔⛔ THE ONE THAT MATTERS MOST. budget_categories are DELETED before the
  // rebuild, so the delete must sit downstream of the name-scoped lookup — if
  // it ever moves above it, a foreign row loses its tree.
  it('salaries deletes categories only AFTER resolving its own row', () => {
    const b = SAL.body;
    const lookup = b.indexOf('AND data_source = v_ds.name');
    const del = b.indexOf('DELETE FROM treasury.budget_line_items');
    expect(lookup, 'the salaries lookup is not name-scoped').toBeGreaterThan(-1);
    expect(del, 'no category delete found').toBeGreaterThan(-1);
    expect(
      lookup,
      'the DELETE runs before the name-scoped lookup — a foreign row would lose its tree',
    ).toBeLessThan(del);
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Guard: the two register sync RPCs must keep DERIVING their own as-of date.
 *
 * ⚠⚠ WHY A STATIC TEXT CHECK AND NOT A LIVE ONE. The same reason
 * `tests/definerFunctionGrants.test.mjs` gives: this repo deliberately keeps no
 * database credential in GitHub Actions (PR #90 moved the sync key into Vault
 * and deleted the service-role fallback), so a CI test cannot call the function.
 * The authoritative live proof is the dry run recorded in the PR, which called
 * both RPCs against production inside BEGIN/ROLLBACK. This guard holds the RULE
 * still afterwards.
 *
 * ── WHAT IT IS PROTECTING ──────────────────────────────────────────────────
 *
 * `20261230160000_register_source_dates.sql` stamped 82 rows with a rule, and
 * `20261230180000_registers_stamp_source_date_on_sync.sql` taught the loaders
 * the SAME rule so a live register maintains its own date. Those two must not
 * drift: the second was adopted only because, measured read-only against all 82
 * rows, it re-derived every stored date exactly (0 disagreements). An edit that
 * drops the clamp, or the future-date refusal, or the never-erase COALESCE,
 * would silently MOVE published dates on the next sync — a figure-adjacent
 * change with no migration and no review. Each assertion below names the
 * specific regression it catches.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');

const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

/**
 * The body of the LAST `CREATE OR REPLACE FUNCTION public.<fn>` in the
 * migration history — i.e. the definition that is live. Returns null when no
 * migration creates it, which the vacuity control below depends on.
 */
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

/** Whitespace is not meaning: `<  v_pe` and `< v_pe` are the same predicate. */
const flat = (s) => s.replace(/\s+/g, ' ');

const TXN = latestBodyOf('treasury_sync_transactions');
const SAL = latestBodyOf('treasury_sync_salary_tree');

describe('register sync RPCs derive their own as-of date', () => {
  // ⚠ POSITIVE CONTROL. A matcher that silently found nothing would make every
  // assertion below vacuous — the exact failure this repo hit three times in one
  // day (#519's comment-stripper ate every URL and passed). Pin that the scan
  // really reads the migrations and really extracted two substantial bodies.
  it('actually found both function bodies (positive control)', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(TXN, 'no migration creates public.treasury_sync_transactions').not.toBeNull();
    expect(SAL, 'no migration creates public.treasury_sync_salary_tree').not.toBeNull();
    expect(TXN.body.length).toBeGreaterThan(1500);
    expect(SAL.body.length).toBeGreaterThan(1500);
    // and the body really is the function, not a stray slice of header prose
    expect(TXN.body).toContain('treasury.transactions');
    expect(SAL.body).toContain('treasury.budget_categories');
  });

  // ⚠ VACUITY CONTROL — the other half. The control above proves the finder can
  // find; this proves it can also come back EMPTY, so "found it" means something.
  it('reports nothing for a function that does not exist (vacuity control)', () => {
    expect(latestBodyOf('treasury_sync_a_function_that_does_not_exist')).toBeNull();
  });

  describe('transactions — the last IN-PERIOD payment', () => {
    it('writes source_date at all', () => {
      expect(flat(TXN.body)).toMatch(/SET total_budget = v_total, source_date/i);
    });

    // ⛔ THE CLAMP. A bare max(payment_date) would publish a date OUTSIDE the
    // period the document claims to cover — West Hollywood FY2022-24 carries
    // 5,791 out-of-period payments and its true max is 2024-10-25, four months
    // past a year that ended 2024-06-30.
    it('bounds the derivation to the declared fiscal period', () => {
      const f = flat(TXN.body);
      expect(f).toMatch(/payment_date >= v_ps/i);
      expect(f).toMatch(/payment_date < v_pe/i);
    });

    // ⛔ NO FUTURE AS-OF DATE from a publisher's data-entry typo.
    it('refuses a payment date in the future', () => {
      expect(flat(TXN.body)).toMatch(/payment_date <= current_date/i);
    });

    it('never erases an existing date, and never writes onto another family', () => {
      const f = flat(TXN.body);
      expect(f).toMatch(/COALESCE\(v_as_of, b\.source_date\)/i);
      expect(f).toMatch(/b\.data_source = v_ds\.name/i);
    });
  });

  describe('salaries — the period end, once it has passed', () => {
    it('writes source_date at all', () => {
      expect(flat(SAL.body)).toMatch(/SET total_budget = p_total, source_date/i);
    });

    it('derives the period END, not the period start', () => {
      expect(flat(SAL.body)).toMatch(/interval '1 year' - interval '1 day'/i);
    });

    // ⛔⛔ THE ONE THAT MATTERS MOST. A salaries period end lands in the FUTURE
    // for a year still running. Clamping it to current_date would turn an "as
    // of" field into a RETRIEVAL TIMESTAMP — the defect Transparent Utah carries
    // live (source_date 2026-06-20 on FY2014 figures) and the one
    // scripts/lib/inglewoodFiscalCalendar.mjs was written about. The honest
    // answer for an in-progress year is no date at all.
    it('leaves an in-progress year DATELESS rather than clamping to today', () => {
      const f = flat(SAL.body);
      expect(f).toMatch(/IF v_as_of > current_date THEN v_as_of := NULL/i);
      expect(
        f,
        'a least(..., current_date) here would make source_date a fetch date',
      ).not.toMatch(/least\([^)]*current_date/i);
    });

    it('never erases an existing date, and never writes onto another family', () => {
      const f = flat(SAL.body);
      expect(f).toMatch(/COALESCE\(v_as_of, b\.source_date\)/i);
      expect(f).toMatch(/b\.data_source = v_ds\.name/i);
    });
  });
});

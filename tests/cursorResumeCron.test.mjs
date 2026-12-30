import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Guard: the transaction cursor-resume job must keep the three repairs that
 * made it safe to schedule at all.
 *
 * ⚠⚠ WHY A STATIC TEXT CHECK. The same reason as
 * `tests/definerFunctionGrants.test.mjs`: this repo keeps no database
 * credential in GitHub Actions (PR #90), so CI cannot call the function. The
 * live proof is the dry run recorded in the PR; this holds the rules afterwards.
 *
 * ── WHAT IT IS PROTECTING, AND WHY EACH ONE MATTERS ────────────────────────
 *
 * `treasury_continue_txn_sync()` sat unscheduled from the day it was written.
 * Measured 2026-12-30 before wiring it up:
 *
 *   1. IT COULD NOT AUTHENTICATE. It read its key from `treasury.sync_config`,
 *      whose only row PR #90 DELETED. The CROSS JOIN then matched nothing and
 *      the next line returned — indistinguishable from "no work to do".
 *      `sync_logs` carried 0 rows with triggered_by='cursor_resume'. Ever.
 *   2. ITS QUEUE HEAD WAS POISON. West Hollywood FY2018-19 carried the cursor
 *      `2018:20000` while declaring fiscal_years [2019]. The worker resolves a
 *      budget on (municipality_id, fiscal_year, dataset_type) and NOT on
 *      data_source, so obeying it would have written FY2018 rows into the
 *      FY2017-18 budget — a complete year, 20,570 rows, $126,384,123.60.
 *   3. IT COULD RACE THE ORCHESTRATOR, which returns a source to
 *      sync_status='idle' between every 20,000-row batch, so that column cannot
 *      tell "abandoned" from "mid-run". Only elapsed time can.
 *
 * Delete any one of these and the job goes back to being dangerous, dead, or
 * both — silently, because none of them raises at schedule time.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

/** The LAST migration creating a given function, with its body and full text. */
function latestOf(fn) {
  const create = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${fn}\\s*\\(`, 'i');
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const text = readFileSync(join(MIGRATIONS, files[i]), 'utf8');
    const m = create.exec(text);
    if (!m) continue;
    const open = text.indexOf('AS $function$', m.index);
    if (open === -1) return { file: files[i], text, body: null };
    const start = open + 'AS $function$'.length;
    const close = text.indexOf('$function$', start);
    return { file: files[i], text, body: close === -1 ? null : text.slice(start, close) };
  }
  return null;
}

const flat = (s) => s.replace(/\s+/g, ' ');
const FN = latestOf('treasury_continue_txn_sync');

describe('the cursor-resume job is safe to schedule', () => {
  // ⚠ POSITIVE CONTROL — without this every assertion below could be vacuous.
  it('actually found the function body (positive control)', () => {
    expect(files.length).toBeGreaterThan(20);
    expect(FN, 'no migration creates public.treasury_continue_txn_sync').not.toBeNull();
    expect(FN.body.length).toBeGreaterThan(800);
    expect(FN.body).toContain('net.http_post');
  });

  // ⚠ VACUITY CONTROL — the finder must also be able to come back empty.
  it('reports nothing for a function that does not exist (vacuity control)', () => {
    expect(latestOf('treasury_continue_a_function_that_does_not_exist')).toBeNull();
  });

  it('1 · reads its key from Vault, not from the deleted sync_config row', () => {
    const f = flat(FN.body);
    expect(f).toMatch(/vault\.decrypted_secrets/i);
    expect(
      f,
      'treasury.sync_config was emptied by PR #90 — reading it makes this a silent no-op',
    ).not.toMatch(/sync_config/i);
  });

  it('1b · RAISES on a missing key instead of returning quietly', () => {
    // The whole defect was that "cannot authenticate" and "nothing to do" were
    // the same observable. They must never be again.
    const f = flat(FN.body);
    expect(f).toMatch(/IF v_key IS NULL OR v_key = '' THEN RAISE EXCEPTION/i);
  });

  it('2 · validates a cursor against the source\'s declared fiscal_years', () => {
    const f = flat(FN.body);
    // ⚠⚠ PIN THE WHOLE PREDICATE, NOT ITS WORDS. An earlier version of this
    // test asserted only that `= ANY (v_ds.fiscal_years)` appeared somewhere,
    // and a mutation that rewrote the branch to `OR (false AND NOT (...))`
    // PASSED IT — the tokens were all still there, inside dead code. Token
    // presence is not liveness. Caught by mutation-testing this file.
    expect(f).toMatch(
      /OR \(v_ds\.fiscal_years IS NOT NULL AND NOT \(v_cursor_parts\[1\]::int = ANY \(v_ds\.fiscal_years\)\)\)/i,
    );
    // the shape of the cursor itself is checked too
    expect(f).toMatch(/array_length\(v_cursor_parts, 1\) <> 2/i);
    // and a refused cursor must be LOGGED, not silently dropped
    expect(f).toMatch(/treasury_log_sync_failure/i);
    expect(f).toMatch(/SET sync_cursor = NULL/i);
  });

  it('3 · will not resume a source that was synced in the last few minutes', () => {
    const f = flat(FN.body);
    const m = /last_synced_at < now\(\) - interval '(\d+) minutes'/i.exec(f);
    expect(m, 'the staleness guard is gone').not.toBeNull();

    // ⭐ PIN A FLOOR, NOT THE VALUE. The guard is tunable — it went 10 -> 3
    // minutes once the gap was actually measured — but it must stay above the
    // worst real inter-page gap or a resume tick can fire into a live
    // orchestrator run. MEASURED 2026-12-30 over 20 pages of the biggest source
    // in the fleet: avg gap 9.8s, MAX 56.5s. Two minutes is ~2x that worst case
    // and is the lowest value this guard may take without a fresh measurement.
    expect(
      Number(m[1]),
      `staleness guard is ${m[1]} minutes — the worst measured gap between pages `
      + 'of a live run was 56.5s, so anything under 2 minutes needs a new measurement first',
    ).toBeGreaterThanOrEqual(2);

    expect(
      f,
      'sync_status alone cannot tell "abandoned" from "between batches"',
    ).toMatch(/sync_status <> 'running'/i);
  });

  it('picks its source under a TOTAL order', () => {
    // Both current candidates are priority 0; a tie makes the pick arbitrary.
    expect(flat(FN.body)).toMatch(/ORDER BY ds\.priority DESC, ds\.name/i);
  });

  // ⚠ SCOPE: scheduling happens ONCE, in its own migration, while the function
  // is re-created by later ones (the guard interval was tuned 10 -> 3 minutes).
  // An earlier version of this test read only the newest migration that creates
  // the function, so it went red the moment the function was tuned without
  // re-scheduling — the test was wrong, not the change. Look across the whole
  // history instead.
  describe('the job stays scheduled across the migration history', () => {
    const texts = files.map((f) => ({ file: f, text: readFileSync(join(MIGRATIONS, f), 'utf8') }));
    const schedulers = texts.filter((t) => /cron\.schedule\('treasury-cursor-resume'/i.test(t.text));
    const unschedulers = texts.filter((t) => /cron\.unschedule\('treasury-cursor-resume'\)/i.test(t.text));

    it('some migration schedules it, and proves it is ACTIVE', () => {
      expect(schedulers.length, 'no migration schedules treasury-cursor-resume').toBeGreaterThan(0);
      // `cron.schedule` returning an id is not the same as a job that will run.
      const provesActive = schedulers.some((t) =>
        /from cron\.job\s+where jobname = 'treasury-cursor-resume' and active/i.test(flat(t.text)));
      expect(provesActive, 'nothing reads the job back to prove it is active').toBe(true);
    });

    it('nothing unschedules it without scheduling it again in the same migration', () => {
      const orphaned = unschedulers
        .filter((t) => !/cron\.schedule\('treasury-cursor-resume'/i.test(t.text))
        .map((t) => t.file);
      expect(orphaned, `these migrations unschedule the job and never restore it: ${orphaned.join(', ')}`)
        .toEqual([]);
    });
  });
});

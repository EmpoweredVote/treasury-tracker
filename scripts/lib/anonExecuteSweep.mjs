/**
 * Decision logic for the LIVE anon-EXECUTE sweep (watchlist #74 follow-up).
 *
 * ── The split, and why ─────────────────────────────────────────────────────
 *
 * The live scan happens INSIDE the database (treasury.run_anon_execute_sweep),
 * on pg_cron, where no credential has to travel and no rows cross the network —
 * the same rail the frozen-figure invariant moved onto after a service-role key
 * in GitHub Actions was ruled out (PR #90, frozen-invariant-watch.yml).
 *
 * This module is the other half: it decides what a verdict MEANS. It is pure,
 * takes no database handle, and therefore runs in the ordinary PR gate with no
 * credential — the same structure that makes definerFunctionGrants.mjs a real
 * CI guard rather than a script nobody runs.
 *
 * ── ⚠⚠ THE RULE THIS EXISTS TO ENCODE ─────────────────────────────────────
 *
 * A MISSING OR STALE VERDICT IS NOT A PASS.
 *
 * On 2026-09-21 the frozen-figure invariant was found to have failed on
 * 2026-09-07, -14 and -21 — three consecutive weeks, `ok = false` each time —
 * with nobody informed. The pg_cron job fired perfectly and wrote its verdict
 * into treasury.frozen_invariant_runs, which nothing in the repo reads, and the
 * workflow that would have opened an issue was disabled for want of a
 * credential. The check worked and reported into a void.
 *
 * So `surfaceVerdict` fails closed on absence as well as on failure: no verdict
 * row, or a verdict older than STALE_CYCLES cycles, is reported as a problem.
 * A sweep that quietly stops running must not look clean.
 *
 * ── ⚠ Caveat on the empty baseline ────────────────────────────────────────
 *
 * An empty baseline is read as INCONCLUSIVE (the seed never ran), not as "the
 * database is clean". In practice the baseline is never legitimately empty —
 * the shared project serves ev-accounts schemas whose functions are
 * intentionally anon-callable. If that ever changes and the baseline is pruned
 * to nothing, record a sentinel entry rather than teaching this to pass on
 * empty; a check that treats "no data" as "all good" is the defect above.
 */

/** The sweep's pg_cron cadence, in days. Keep in step with the cron schedule. */
export const CYCLE_DAYS = 7;

/**
 * How many cycles a verdict may age before it is treated as no verdict at all.
 * Two allows one missed run (a maintenance window, a paused project) without
 * crying wolf, while still catching a sweep that has genuinely stopped.
 */
export const STALE_CYCLES = 2;

const signatureOf = (r) => r.signature;
const isExposed = (r) => Boolean(r.anon_exec || r.authed_exec);

/**
 * Diff the live exposure set against the accepted baseline and name the actual
 * condition — reporting one condition for another is how the frozen invariant
 * stopped being read.
 *
 * ⚠ The baseline is keyed on signature, but a signature alone cannot say WHY a
 * row was accepted. Since 2026-12-14 each row also carries `accepted_anon_exec`:
 * the anon_exec value that was measured and accepted. A live row that is now
 * anon-callable where the baseline accepted authenticated-only is an
 * ANON ESCALATION and fails the sweep — otherwise a later GRANT ... TO PUBLIC
 * on an unchanged signature would read as "unchanged". The reverse (anon ->
 * authenticated-only) is good news, reported like BASELINE ENTRY GONE.
 * A row with no recorded value (pre-2026-12-14 JS fixtures) is not compared;
 * the database column is NOT NULL, so the live sweep always compares.
 *
 * ⚠⚠ THE GATE'S OWN COVERAGE, since 2026-12-14. anon_executable_functions()
 * scans a fixed set of schemas, and that set is — character for character —
 * what PostgREST serves (`pgrst.db_schemas` on the authenticator role).
 * Nothing tied the two together: that setting is role configuration, changed
 * from the dashboard, not by a migration and not in this repo. Widen it and
 * every function in the new schema becomes reachable over the API while
 * staying invisible to this sweep, which would go on reporting `unchanged`.
 * So when both lists are supplied they are compared:
 *   UNSCANNED EXPOSED SCHEMA — served but not scanned. A failure.
 *   SCANNED BUT NOT EXPOSED  — scanned but no longer served. Good news.
 * `exposedSchemas: null` means the setting could not be read, which is
 * INCONCLUSIVE — NOT an empty list, which would read as "PostgREST exposes
 * nothing" and turn every scanned schema into a benign note.
 *
 * @param {{live?: Array, baseline?: Array,
 *          exposedSchemas?: string[]|null, scannedSchemas?: string[]}} input
 *   live           — rows from treasury.anon_executable_functions()
 *   baseline       — rows from treasury.anon_execute_baseline
 *   exposedSchemas — treasury.pgrst_exposed_schemas(); null if unreadable,
 *                    undefined to skip the comparison
 *   scannedSchemas — treasury.anon_execute_scanned_schemas
 * @returns {{ok: boolean, detail: string, newExposures: string[], goneEntries: string[],
 *            escalated: string[], narrowed: string[],
 *            unscannedSchemas: string[], notExposedSchemas: string[]}}
 */
export function classifyVerdict({
  live = [], baseline = [], exposedSchemas, scannedSchemas,
} = {}) {
  const exposedRows = live.filter(isExposed);
  const exposed = exposedRows.map(signatureOf);
  const acceptedBySig = new Map(baseline.map((b) => [b.signature, b]));
  const exposedSet = new Set(exposed);

  const newExposures = exposed.filter((s) => !acceptedBySig.has(s)).sort();
  const goneEntries = baseline.map(signatureOf).filter((s) => !exposedSet.has(s)).sort();

  const escalated = [];
  const narrowed = [];
  for (const r of exposedRows) {
    const b = acceptedBySig.get(r.signature);
    if (!b || typeof b.accepted_anon_exec !== 'boolean') continue;
    const liveAnon = Boolean(r.anon_exec);
    if (liveAnon && !b.accepted_anon_exec) escalated.push(r.signature);
    if (!liveAnon && b.accepted_anon_exec) narrowed.push(r.signature);
  }
  escalated.sort();
  narrowed.sort();

  // The comparison only happens when BOTH lists are in hand. `undefined` on
  // either skips it, so a caller written before this existed is unaffected;
  // `null` on exposedSchemas is the distinct "could not read it" case below.
  const comparable = exposedSchemas !== undefined && scannedSchemas !== undefined;
  const schemaListUnreadable = comparable && exposedSchemas === null;
  const exposedSchemaSet = new Set(comparable && !schemaListUnreadable ? exposedSchemas : []);
  const scannedSchemaSet = new Set(scannedSchemas ?? []);
  const unscannedSchemas = comparable && !schemaListUnreadable
    ? [...exposedSchemaSet].filter((s) => !scannedSchemaSet.has(s)).sort() : [];
  const notExposedSchemas = comparable && !schemaListUnreadable
    ? [...scannedSchemaSet].filter((s) => !exposedSchemaSet.has(s)).sort() : [];

  const result = (ok, detail) => ({
    ok, detail, newExposures, goneEntries, escalated, narrowed,
    unscannedSchemas, notExposedSchemas,
  });

  if (baseline.length === 0 && exposed.length === 0) {
    return result(
      false,
      'No baseline recorded - nothing to compare against. This is INCONCLUSIVE, not a pass. ' +
        'Seed treasury.anon_execute_baseline from the current live state.',
    );
  }

  const failures = [];
  if (schemaListUnreadable) {
    failures.push(
      'SCHEMA LIST UNREADABLE: pgrst.db_schemas could not be read from the authenticator role, ' +
        'so this run could not check that the sweep covers everything PostgREST serves. ' +
        'That comparison did not happen; this is INCONCLUSIVE, not a pass.',
    );
  }
  if (unscannedSchemas.length > 0) {
    failures.push(
      `UNSCANNED EXPOSED SCHEMA: PostgREST serves ${unscannedSchemas.length} schema(s) this sweep ` +
        `does not look at: ${unscannedSchemas.join(', ')}. Every function in them is reachable over ` +
        'the API and invisible to this gate. Add each to treasury.anon_execute_scanned_schemas ' +
        'WITH A REASON and triage what it exposes, or narrow pgrst.db_schemas.',
    );
  }
  if (newExposures.length > 0) {
    failures.push(
      `NEW EXPOSURE: ${newExposures.length} function(s) are EXECUTE-able by anon or authenticated ` +
        `and are not in the accepted baseline: ${newExposures.join(', ')}. ` +
        'Close each with REVOKE EXECUTE ON FUNCTION <fn> FROM PUBLIC, anon, authenticated; ' +
        '(the grant comes from the PUBLIC default, so revoking anon alone is a no-op). ' +
        'If an entry is genuinely meant to be public, add it to the baseline WITH A REASON.',
    );
  }
  if (escalated.length > 0) {
    failures.push(
      `ANON ESCALATION: ${escalated.length} function(s) were accepted as authenticated-only and are ` +
        `now EXECUTE-able by anon: ${escalated.join(', ')}. Their baseline reason no longer holds. ` +
        'Revoke from PUBLIC and anon, or re-accept with a reason that covers anon.',
    );
  }
  if (failures.length > 0) return result(false, failures.join(' ‖ '));

  const notes = [];
  if (goneEntries.length > 0) {
    notes.push(
      `BASELINE ENTRY GONE: ${goneEntries.join(', ')} - no longer exposed. ` +
        'This is good news, not a failure. Prune the row so the baseline keeps meaning something.',
    );
  }
  if (narrowed.length > 0) {
    notes.push(
      `ANON GRANT NARROWED: ${narrowed.join(', ')} - accepted as anon-callable, now authenticated-only. ` +
        'Good news, not a failure. Set accepted_anon_exec = false on the row so a re-widening is caught.',
    );
  }
  if (notExposedSchemas.length > 0) {
    notes.push(
      `SCANNED BUT NOT EXPOSED: ${notExposedSchemas.join(', ')} - scanned by this sweep, no longer ` +
        'served by PostgREST. Harmless; prune the row from treasury.anon_execute_scanned_schemas ' +
        'so the list keeps meaning something.',
    );
  }
  if (notes.length > 0) return result(true, notes.join(' ‖ '));

  return result(true, 'unchanged');
}

/**
 * Decide what the orchestrator should act on, given the most recent verdict row
 * (or null if there is none). Fails closed on absence and on staleness.
 *
 * @param {{ok: boolean, detail: string, ran_at: string}|null} latest
 * @param {Date} now
 */
export function surfaceVerdict(latest, now = new Date()) {
  if (!latest) {
    return {
      ok: false,
      detail:
        'No anon-EXECUTE sweep has ever recorded a verdict. This is INCONCLUSIVE, not a pass - ' +
        'the sweep is not armed.',
      ageDays: null,
    };
  }

  const ranAt = new Date(latest.ran_at);
  const ageDays = (now.getTime() - ranAt.getTime()) / 86_400_000;
  const staleAfter = CYCLE_DAYS * STALE_CYCLES;

  if (ageDays > staleAfter) {
    return {
      ok: false,
      detail:
        `STALE VERDICT: the last anon-EXECUTE sweep ran ${ageDays.toFixed(1)} days ago ` +
        `(limit ${staleAfter}). The sweep has stopped running, so its last result means nothing. ` +
        `Check the pg_cron job. Last recorded detail: ${latest.detail}`,
      ageDays,
    };
  }

  return { ok: Boolean(latest.ok), detail: latest.detail, ageDays };
}

/**
 * An accepted exposure without a written reason is just a hidden hole. Enforced
 * here as well as by a NOT NULL + CHECK in the table, so a baseline assembled
 * in JS cannot skip the discipline either.
 */
export function assertBaselineHasReasons(baseline = []) {
  for (const entry of baseline) {
    if (typeof entry.reason !== 'string' || entry.reason.trim().length === 0) {
      throw new Error(
        `anon-execute baseline entry ${entry.signature} has no reason. ` +
          'Every accepted exposure must say why it is acceptable, with live evidence.',
      );
    }
  }
}

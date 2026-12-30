-- ════════════════════════════════════════════════════════════════════════════
-- Wire up the transaction cursor-resume cron — and REPAIR the function first,
-- because scheduling it as it stood would have wired up a guaranteed no-op.
--
-- `treasury_continue_txn_sync()` exists to resume a transactions sync that
-- stopped part-way: it reads `data_sources.sync_cursor` ("FY:offset"), and calls
-- the `treasury-sync` worker at that offset. Nothing in `cron.job` has ever
-- called it. This migration schedules it. It is NOT a one-line change, because
-- the function had THREE defects, each of which had to be measured.
--
-- ── ⛔ 1 · IT COULD NOT AUTHENTICATE, AND SAID NOTHING ──────────────────────
--
-- It read its API key with `CROSS JOIN treasury.sync_config sc WHERE sc.key =
-- 'sync_api_key'`. PR #90 (2026-08-27) rotated that key into Vault and DELETED
-- the row. A CROSS JOIN against an empty table yields NO ROWS, so the whole
-- SELECT found nothing, and the very next line is:
--
--     IF NOT FOUND THEN RETURN; END IF;
--
-- — which reads as "nothing to resume". Measured 2026-12-30:
--
--     treasury.sync_config rows .................. 0
--     vault secret `treasury_sync_api_key` ....... 1
--     sync_logs with triggered_by='cursor_resume'. 0   (none, ever)
--
-- ⚠⚠ So the function has been dead since 2026-08-27 and its failure mode was
-- INDISTINGUISHABLE from an empty queue. Scheduling it without this fix would
-- have produced a green cron job that does nothing — the worst shape, and the
-- same one `project_sync_failure_visibility` was written about. It now reads
-- Vault like cron jobs 5 and 6 do, and RAISES if the secret is missing, because
-- a job that cannot authenticate must not look like a job with no work.
--
-- ── ⛔⛔ 2 · ITS FIRST TICK WOULD HAVE WRITTEN TO THE WRONG BUDGET ──────────
--
-- The queue is "any enabled transactions source with a non-null cursor". Two
-- sources carry one today, and the second is poison:
--
--     LA City Checkbook ......................... 2027:100000  (live, correct)
--     West Hollywood Demand Register FY2018-19 .. 2018:20000   ⛔
--
-- That source declares `fiscal_years = [2019]`. Its cursor names **2018**. A
-- resume would therefore call the worker with `fiscal_year: 2018`, and
-- `treasury_sync_transactions` resolves its target on
-- `(municipality_id, fiscal_year, dataset_type)` — NOT on `data_source` — so it
-- would land on `West Hollywood Demand Register FY2017-18`, a DIFFERENT family's
-- budget, and recompute its `total_budget`.
--
-- ⚠ And there is nothing to resume: both rows are COMPLETE, matching the pinned
-- counts in `scripts/data/socrataRowCoverage.mjs` exactly —
--     FY2017-18  20,570 stored = 20,570 pinned   ($126,384,123.60)
--     FY2018-19  24,123 stored = 24,123 pinned   ($167,395,089.72)
-- The cursor is stale junk from a run that died, and acting on it would have
-- damaged a finished year. It is cleared below, by value, and the function now
-- VALIDATES a cursor against the source's own declared `fiscal_years` before
-- acting on it — a cursor that fails the check is cleared and LOGGED rather than
-- obeyed or silently skipped.
--
-- ⭐ This is the second half of the hazard PR #526 fenced. #526 stopped a sync
-- writing `source_date` onto another family's row; the `total_budget` half is
-- still open, and this migration does not close it either — it just refuses to
-- hand it a loaded cursor. See `project_sync_city_budget_not_source_safe`.
--
-- ── ⚠ 3 · IT COULD RACE THE ORCHESTRATOR ───────────────────────────────────
--
-- `treasury-sync-orchestrator` walks a source in 20,000-row batches, tracking
-- its offset IN MEMORY, and `treasury_sync_transactions` sets the source back to
-- `sync_status = 'idle'` at the end of EVERY batch. So `sync_status <> 'running'`
-- does not mean "no run in flight" — it is true in the gap between two batches
-- of a live orchestrator run. A resume tick landing in that gap would fire a
-- second concurrent worker against the same source and clobber the cursor.
--     Fixed with a staleness guard: only resume a source whose `last_synced_at`
-- is older than 10 minutes. Inter-batch gaps are seconds; a genuinely abandoned
-- sync is minutes. ⚠ This is also why the schedule is every 5 minutes rather
-- than every minute — the job is a SAFETY NET for a sync that died, not the
-- main path. The nightly orchestrator remains the primary mechanism and still
-- restarts a source from offset 0.
--
-- ── ⭐ VERIFIED: THE REPAIRED FUNCTION CALLED FOR REAL, INSIDE BEGIN/ROLLBACK
-- Nine probes, all green, counting `net.http_request_queue` to see whether a
-- request was actually fired (an uncommitted enqueue never reaches the pg_net
-- worker, so nothing was sent):
--
--   P  the poisoned West Hollywood cursor is CLEARED, LOGGED, and fires NOTHING
--   S  a source synced just now is SKIPPED, and its cursor is left alone
--   V  a valid, stale cursor fires EXACTLY ONE request and leaves the cursor
--      for the worker to advance
--   L  the REAL stalled LA cursor (2027:100000) resumes — one request
--   E  an empty queue is a quiet no-op, not an error
--
-- The migration's own fences were dry-run separately: the job appears as
-- `*/5 * * * *`, active, the stale cursor clears (1 row), the vault secret reads
-- back, and anon/authenticated hold no EXECUTE. Production re-read after both
-- rollbacks: no job, both cursors unchanged, live function still the old one.
--
-- ⏭ STILL NOT WATCHED, AND NAMED SO IT IS NOT LOST: this job writes no verdict
-- row, so `treasury.scheduled_check_status()` and
-- `scripts/lib/scheduledChecks.mjs` cannot tell you it has stopped running. Its
-- own failures land in `cron.job_run_details`, which nothing reads. That is the
-- same ABSENT/STALE blindness `judgeScheduledChecks` exists to catch, one level
-- down.
--
-- ── ⭐⭐ WHY RESUMING MATTERS — WATCHED HAPPENING, 2026-12-30 ──────────────
--
-- A manual orchestrator run of LA City Checkbook FY2027 was fired at 17:2x to
-- check PR #526's as-of date live. It DIED PART-WAY and was read back 9 minutes
-- later, settled and going nowhere:
--
--     sync_status  idle        batches 20 (= 5 worker calls x 4 pages)
--     sync_cursor  2027:100000     of 281,628 rows
--     source_date  2026-12-24  unchanged     total_budget unchanged
--
-- Nothing is coming to finish it. The year stays short until the next nightly
-- run starts again from offset zero — and a from-zero walk has to survive the
-- whole 281,628 rows in one invocation to help, which is the thing that just
-- failed. This is not a hypothetical about some future large source: it is the
-- biggest source in the fleet, today, and the mechanism built to recover it has
-- never run once.
--
-- ── WHY RESUMING MATTERS AT ALL ────────────────────────────────────────────
-- LA City Checkbook FY2027 is 281,628 rows and growing — about 15 orchestrator
-- batches. If a run dies at batch 9, today the cursor records the position and
-- NOTHING reads it; the year is only completed because the next nightly run
-- starts again from zero. That works until the source is big enough that a
-- from-zero walk cannot finish in one invocation, at which point the year never
-- completes and the published total is short. The cursor is the mechanism that
-- was built for exactly that, and it has never once run.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.treasury_continue_txn_sync()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'public'
AS $function$
DECLARE
  v_ds RECORD;
  v_cursor_parts text[];
  v_fy int;
  v_offset int;
  v_key text;
BEGIN
  -- ⛔ THE KEY COMES FROM VAULT (PR #90). A missing secret RAISES: a job that
  -- cannot authenticate must not be indistinguishable from a job with no work.
  SELECT decrypted_secret INTO v_key
    FROM vault.decrypted_secrets WHERE name = 'treasury_sync_api_key';
  IF v_key IS NULL OR v_key = '' THEN
    RAISE EXCEPTION
      'treasury_sync_api_key is not in vault — the cursor-resume job cannot '
      'authenticate, and returning quietly here would look exactly like an '
      'empty queue (it did, from 2026-08-27 until 2026-12-30)';
  END IF;

  -- ⚠ A TOTAL ORDER. `priority DESC` alone ties — both current sources are
  -- priority 0 — and a tie makes which source gets picked arbitrary.
  SELECT ds.id, ds.name, ds.sync_cursor, ds.fiscal_years
    INTO v_ds
    FROM treasury.data_sources ds
   WHERE ds.dataset_type = 'transactions'
     AND ds.is_enabled = true
     AND ds.sync_cursor IS NOT NULL
     AND ds.sync_status <> 'running'
     -- ⚠ NOT a race guard by itself: see the header. The orchestrator returns a
     -- source to 'idle' between every batch, so only elapsed time distinguishes
     -- "abandoned" from "mid-run".
     AND (ds.last_synced_at IS NULL OR ds.last_synced_at < now() - interval '10 minutes')
   ORDER BY ds.priority DESC, ds.name
   LIMIT 1;

  IF NOT FOUND THEN RETURN; END IF;

  v_cursor_parts := string_to_array(v_ds.sync_cursor, ':');

  -- ⛔⛔ VALIDATE BEFORE OBEYING. A cursor is just text, and a bad one is not a
  -- harmless no-op: the worker resolves its budget on
  -- (municipality_id, fiscal_year, dataset_type), so a cursor naming the wrong
  -- year writes into a DIFFERENT family's budget row. West Hollywood
  -- FY2018-19 carried `2018:20000` while declaring fiscal_years [2019], against
  -- two COMPLETE years. Clear it and log it — never act on it, and never drop
  -- it silently either, or the queue head stays poisoned and invisible.
  IF array_length(v_cursor_parts, 1) <> 2
     OR v_cursor_parts[1] !~ '^[0-9]{4}$'
     OR v_cursor_parts[2] !~ '^[0-9]+$'
     OR (v_ds.fiscal_years IS NOT NULL
         AND NOT (v_cursor_parts[1]::int = ANY (v_ds.fiscal_years)))
  THEN
    PERFORM treasury_log_sync_failure(
      v_ds.id, NULL,
      format('refusing cursor %L: it is malformed, or names a fiscal year this '
             'source does not declare (%s). Acting on it would sync one year '
             'into another year''s budget row, because the worker resolves its '
             'target on (municipality_id, fiscal_year, dataset_type) and not on '
             'data_source. Cursor cleared.',
             v_ds.sync_cursor, v_ds.fiscal_years::text),
      'cursor_resume_validate', 0, 'cursor_resume', 'error');
    UPDATE treasury.data_sources SET sync_cursor = NULL WHERE id = v_ds.id;
    RETURN;
  END IF;

  v_fy := v_cursor_parts[1]::int;
  v_offset := v_cursor_parts[2]::int;

  RAISE LOG 'treasury_continue_txn_sync: % FY% offset=%', v_ds.name, v_fy, v_offset;

  -- Fire the worker (pg_net is fire-and-forget; the worker and the RPC log their
  -- own outcome, which is why there is no success log written here).
  PERFORM net.http_post(
    url := 'https://kxsdzaojfaibhuzmclfq.supabase.co/functions/v1/treasury-sync',
    body := jsonb_build_object(
      'data_source_id', v_ds.id,
      'fiscal_year', v_fy,
      'offset', v_offset,
      'triggered_by', 'cursor_resume'
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-api-key', v_key
    ),
    timeout_milliseconds := 180000);
END;
$function$;

-- ⚠ Re-asserted after the create, as the watchlist-#61 guard requires for a
-- SECURITY DEFINER function in an exposed schema. Live ACL before this
-- migration was already {postgres, service_role}; CREATE OR REPLACE preserves
-- it, so this is a re-assertion, not a repair.
REVOKE EXECUTE ON FUNCTION public.treasury_continue_txn_sync() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_continue_txn_sync() TO service_role;

do $$
declare
  v_cleared int;
  v_jobid bigint;
  v_rows int;
begin
  -- ── Clear the poisoned cursor, BY VALUE ───────────────────────────────────
  -- Deliberate and reviewed rather than left for the function's own validator,
  -- so the first scheduled tick is a clean no-op instead of a logged failure.
  -- Matched on the exact value: if it has moved since this was written, it is no
  -- longer the thing that was measured and must not be touched.
  update treasury.data_sources
     set sync_cursor = null
   where name = 'West Hollywood Demand Register FY2018-19'
     and sync_cursor = '2018:20000';
  get diagnostics v_cleared = row_count;
  if v_cleared <> 1 then
    raise warning
      'the stale West Hollywood cursor was not cleared (matched % row(s)) — it '
      'has changed since this migration was written. The function validates '
      'cursors itself, so this is not fatal, but go and look.', v_cleared;
  end if;

  -- ── Schedule it ───────────────────────────────────────────────────────────
  perform cron.unschedule('treasury-cursor-resume')
    where exists (select 1 from cron.job where jobname = 'treasury-cursor-resume');
  select cron.schedule('treasury-cursor-resume', '*/5 * * * *',
                       'select public.treasury_continue_txn_sync()')
    into v_jobid;

  -- FENCE 1: the job exists and is active. `cron.schedule` returning an id is
  -- not the same as a job that will run.
  select count(*) into v_rows from cron.job
   where jobname = 'treasury-cursor-resume' and active;
  if v_rows <> 1 then
    raise exception 'treasury-cursor-resume is not scheduled and active (% row(s))', v_rows;
  end if;

  -- FENCE 2: ⛔ the key the job depends on must be readable RIGHT NOW. Without
  -- this, the migration succeeds and the job is dead on arrival — which is the
  -- exact failure this whole change exists to end.
  select count(*) into v_rows from vault.decrypted_secrets
   where name = 'treasury_sync_api_key'
     and decrypted_secret is not null and decrypted_secret <> '';
  if v_rows <> 1 then
    raise exception
      'treasury_sync_api_key is not readable from vault — scheduling this job '
      'would wire up something that cannot authenticate';
  end if;

  -- FENCE 3: ⛔ anon/authenticated must not hold EXECUTE. A REVOKE that cannot
  -- revoke does not error — it emits a NOTICE and succeeds — so read it back.
  if has_function_privilege('anon', 'public.treasury_continue_txn_sync()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.treasury_continue_txn_sync()', 'EXECUTE') then
    raise exception 'anon/authenticated can still EXECUTE treasury_continue_txn_sync()';
  end if;
  if not has_function_privilege('service_role', 'public.treasury_continue_txn_sync()', 'EXECUTE') then
    raise exception 'service_role lost EXECUTE on treasury_continue_txn_sync()';
  end if;

  raise notice
    'cursor-resume wired: job % every 5 minutes, vault key readable, % stale cursor(s) cleared',
    v_jobid, v_cleared;
end $$;

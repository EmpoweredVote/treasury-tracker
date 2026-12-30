-- ════════════════════════════════════════════════════════════════════════════
-- Cursor-resume: shorten the staleness guard from 10 minutes to 3.
--
-- `20261230200000` gave `treasury_continue_txn_sync()` a guard — refuse to
-- resume a source whose `last_synced_at` is newer than N minutes — so a resume
-- tick cannot fire a second worker against a source the orchestrator is still
-- walking. `sync_status` cannot answer that question, because
-- `treasury_sync_transactions` returns the source to `'idle'` after EVERY page.
-- Only elapsed time can. That part is unchanged and still right.
--
-- ⚠ WHAT WAS WRONG WAS THE NUMBER, AND THE SENTENCE THAT JUSTIFIED IT. That
-- migration says "Inter-batch gaps are seconds". That was an ASSUMPTION written
-- as a fact, and 10 minutes was picked around it with no measurement behind it.
--
-- ── MEASURED, from the real orchestrator run of 2026-12-30 ─────────────────
-- 20 pages of LA City Checkbook FY2027, the biggest source in the fleet:
--
--     page duration        avg 0.5s    max  2.9s
--     gap between pages    avg 9.8s    max 56.5s
--
-- So the worst real gap is nearly a MINUTE, not "seconds" — an order of
-- magnitude off the prose, though still well inside the 10-minute guard, so the
-- guard was never unsafe, only needlessly slow.
--
-- ⭐ 3 MINUTES is 3.2x the worst observed gap. The margin matters because the
-- gap is dominated by Socrata's response time, which is not ours and not
-- constant — a slow afternoon stretches it.
--
-- ⚠⚠ AND GOING LOWER THAN THIS BUYS NOTHING ON ITS OWN. The resume rate is
-- max(guard, schedule), and the schedule is `*/5`. At a 3-minute guard the
-- SCHEDULE is already the binding constraint, so every tick now resumes and a
-- 2-minute or 1-minute guard would change nothing except the safety margin.
-- ▶ To go faster than one 20,000-row batch per 5 minutes, change the SCHEDULE —
-- and re-read the measurement above before taking the guard under ~2 minutes.
--
-- Effect on the sync that prompted this: LA City Checkbook FY2027 sat at
-- 120,000 of 281,628. At one batch per 10 minutes that is ~80 minutes of ticks;
-- at one per 5 it is ~40. (Tonight's 03:07 orchestrator run may finish it
-- first — this job is the safety net, not the main path.)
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
     -- ⚠ NOT a race guard by itself: the orchestrator returns a source to
     -- 'idle' after every page, so only elapsed time distinguishes "abandoned"
     -- from "mid-run". ⭐ 3 minutes = 3.2x the worst gap MEASURED between pages
     -- of a real run (max 56.5s, avg 9.8s, 20 pages, 2026-12-30). See the
     -- header before changing it — and note the schedule, not this number, is
     -- what currently limits the resume rate.
     AND (ds.last_synced_at IS NULL OR ds.last_synced_at < now() - interval '3 minutes')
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

-- ⚠ Re-asserted after the create, as the watchlist-#61 guard requires.
REVOKE EXECUTE ON FUNCTION public.treasury_continue_txn_sync() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_continue_txn_sync() TO service_role;

do $$
declare
  v_rows int;
begin
  -- FENCE 1: the guard is really 3 minutes now, read back from the stored body
  -- rather than assumed from the text just sent.
  select count(*) into v_rows from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'treasury_continue_txn_sync'
     and p.prosrc like '%now() - interval ''3 minutes''%';
  if v_rows <> 1 then
    raise exception 'the staleness guard is not 3 minutes in the stored function body';
  end if;

  -- FENCE 2: ⛔ the guard must still EXIST. Replacing it with nothing would let
  -- a resume tick fire into a live orchestrator run.
  select count(*) into v_rows from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'treasury_continue_txn_sync'
     and p.prosrc like '%last_synced_at%';
  if v_rows <> 1 then
    raise exception 'the last_synced_at staleness guard is gone';
  end if;

  -- FENCE 3: the job that calls it is still scheduled and active.
  select count(*) into v_rows from cron.job
   where jobname = 'treasury-cursor-resume' and active;
  if v_rows <> 1 then
    raise exception 'treasury-cursor-resume is not scheduled and active (% row(s))', v_rows;
  end if;

  -- FENCE 4: ⛔ read the privilege back — a REVOKE that cannot revoke does not
  -- error, it emits a NOTICE and succeeds.
  if has_function_privilege('anon', 'public.treasury_continue_txn_sync()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.treasury_continue_txn_sync()', 'EXECUTE') then
    raise exception 'anon/authenticated can still EXECUTE treasury_continue_txn_sync()';
  end if;
  if not has_function_privilege('service_role', 'public.treasury_continue_txn_sync()', 'EXECUTE') then
    raise exception 'service_role lost EXECUTE on treasury_continue_txn_sync()';
  end if;

  raise notice 'cursor-resume staleness guard is now 3 minutes (was 10)';
end $$;

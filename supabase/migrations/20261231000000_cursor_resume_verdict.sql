-- ════════════════════════════════════════════════════════════════════════════
-- Give the cursor-resume job a verdict row — for the failure NOTHING ELSE SEES.
--
-- ⚠⚠ FIRST, A CORRECTION. I said three times today that "nothing reads
-- cron.job_run_details", so the cursor-resume job was unwatched. THAT IS WRONG,
-- and it was checked before building anything here:
--
--   * `ops.pg_cron_health(p_fail_window)` reads EVERY row of `cron.job` with NO
--     allowlist, joined to its newest run and its failures inside the window.
--   * ev-accounts runs `ev-job-health` daily at 13:00 and emails on a failing or
--     stale job. `scheduleIntervalMinutes()` in `backend/src/lib/jobHealthRules.ts`
--     line 276 reads `*/5 * * * *` as 5 minutes (`step(min) && hour === '*'`),
--     and `STALE_INTERVALS = 3`, so a stopped cursor-resume job is stale after
--     15 minutes and reported on the next daily pass.
--
-- So "the tick failed" and "the job stopped" were ALREADY covered the moment the
-- job was scheduled. A verdict row duplicating those would be noise.
--
-- ── ⭐ THE FAILURE THAT IS GENUINELY INVISIBLE ─────────────────────────────
--
-- `treasury_continue_txn_sync()` ends in `PERFORM net.http_post(...)`, and
-- pg_net is FIRE-AND-FORGET: it queues a request and returns. The function then
-- returns normally and pg_cron records `succeeded`.
--
-- So if the worker 401s (a rotated key, a warm isolate holding the old one), or
-- the edge function is down, or `treasury-sync` refuses the batch, EVERY tick
-- still looks perfect. `cron.job_run_details` says succeeded. `ops.pg_cron_health`
-- sees a healthy job. The cursor never moves and the queue never drains —
-- forever, silently. That is the same shape as the defect this whole thread
-- started from: a function that could not authenticate and looked idle.
--
-- ⛔ A job's exit status cannot speak for work it only ASKED for.
--
-- ── WHAT THIS CHECKS ───────────────────────────────────────────────────────
-- Not "did the tick run" (covered) but "is the queue DRAINING":
--
--   no source carries a pending cursor        -> ok, nothing to do
--   a cursor is pending AND at least one
--     cursor_resume run started in 30 minutes -> ok, it is landing
--   a cursor is pending AND NOT ONE
--     cursor_resume run in 30 minutes         -> ⛔ NOT OK
--   the pg_cron job is missing or inactive    -> ⛔ NOT OK
--
-- 30 minutes is six ticks at `*/5`, and the job's own 3-minute staleness guard
-- allows at most one resume per tick, so a draining queue produces several runs
-- in that window and a stalled one produces none. ⚠ The window is deliberately
-- much wider than one tick: alarming on a single missed tick would make this a
-- daily false alarm, and noise is how alarms get ignored.
--
-- ⚠ CADENCE. Daily at 04:30, asserted at 04:40 — after the 03:07 orchestrator
-- has had time to leave a cursor and the resume job has had time to work it.
-- This is a safety net on a safety net; checking it every five minutes would
-- cost more attention than the thing it guards.
--
-- ── ALSO FIXED HERE: `out-of-period` WAS NOT IN THE EXPECTED LIST ──────────
-- `scheduled_check_status()` has returned an `out-of-period` row since
-- 20261109100000, but `scripts/verifyScheduledChecks.mjs` listed only four
-- checks as EXPECTED. `judgeScheduledChecks` reports an ABSENT fault only for a
-- check that is EXPECTED, so if out-of-period had never recorded a verdict,
-- nothing would have said so — exactly the blindness that list exists to close.
-- Both it and `cursor-resume` are added to EXPECTED in this PR.
-- (It has a live verdict today, 2026-12-27, ok — so adding it is safe now.)
-- ════════════════════════════════════════════════════════════════════════════

-- ── the verdict table ───────────────────────────────────────────────────────
-- ⚠ RLS ON, NO POLICY — default deny, matching every other `*_runs` table
-- (measured: all five have relrowsecurity = true and zero policies). The
-- SECURITY DEFINER readers below are how anything sees it.
CREATE TABLE IF NOT EXISTS treasury.cursor_resume_runs (
  id                bigserial PRIMARY KEY,
  ran_at            timestamptz NOT NULL DEFAULT now(),
  pending_sources   int  NOT NULL,
  resumes_in_window int  NOT NULL,
  window_minutes    int  NOT NULL,
  oldest_pending    text,
  ok                boolean NOT NULL,
  detail            text NOT NULL
);

ALTER TABLE treasury.cursor_resume_runs ENABLE ROW LEVEL SECURITY;

-- ── the check ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION treasury.run_cursor_resume_check()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'public', 'pg_catalog'
AS $function$
declare
  v_window_minutes constant int := 30;
  v_pending  int;
  v_resumes  int;
  v_oldest   text;
  v_job_active boolean;
  v_ok boolean;
  v_detail text;
begin
  select count(*),
         string_agg(format('%s -> %s', ds.name, ds.sync_cursor), '; ' order by ds.name)
    into v_pending, v_oldest
    from treasury.data_sources ds
   where ds.dataset_type = 'transactions'
     and ds.is_enabled = true
     and ds.sync_cursor is not null;

  select count(*) into v_resumes
    from treasury.sync_logs l
   where l.triggered_by = 'cursor_resume'
     and l.started_at > now() - make_interval(mins => v_window_minutes);

  select exists (select 1 from cron.job j
                  where j.jobname = 'treasury-cursor-resume' and j.active)
    into v_job_active;

  if not v_job_active then
    v_ok := false;
    v_detail := 'the treasury-cursor-resume pg_cron job is MISSING OR INACTIVE, so a '
             || 'transactions sync that stops part-way will never be resumed. It was '
             || 'scheduled 2026-12-30 (PR #527) as */5 * * * *.';

  elsif v_pending = 0 then
    v_ok := true;
    v_detail := format(
      'Queue empty: no enabled transactions source carries a pending cursor. '
      || '%s cursor_resume run(s) started in the last %s minutes.',
      v_resumes, v_window_minutes);

  elsif v_resumes = 0 then
    v_ok := false;
    v_detail := format(
      '%s source(s) carry a PENDING CURSOR and NOT ONE cursor_resume run started in '
      || 'the last %s minutes, so the queue is not draining. ⚠ The job itself will '
      || 'look HEALTHY: treasury_continue_txn_sync ends in net.http_post, which is '
      || 'FIRE-AND-FORGET, so a 401 (rotated key, or a warm edge isolate holding the '
      || 'old one), a down edge function, or a refused batch all leave '
      || 'cron.job_run_details saying "succeeded" while nothing resumes. ▶ Check '
      || 'treasury.sync_logs for the newest cursor_resume rows and their '
      || 'error_message, and probe treasury-sync with {} — a 400 "data_source_id '
      || 'required" means auth PASSED, a 401 means it did not. Pending: %s',
      v_pending, v_window_minutes, v_oldest);

  else
    v_ok := true;
    v_detail := format(
      '%s source(s) pending and %s cursor_resume run(s) in the last %s minutes — the '
      || 'queue is draining. Pending: %s',
      v_pending, v_resumes, v_window_minutes, v_oldest);
  end if;

  insert into treasury.cursor_resume_runs
    (pending_sources, resumes_in_window, window_minutes, oldest_pending, ok, detail)
  values
    (v_pending, v_resumes, v_window_minutes, v_oldest, v_ok, v_detail);
end;
$function$;

-- ── the assert — its RAISE is what fails the pg_cron job and reaches a person ─
CREATE OR REPLACE FUNCTION treasury.assert_last_cursor_resume_ok()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'public', 'pg_catalog'
AS $function$
declare v_last treasury.cursor_resume_runs%rowtype;
begin
  select * into v_last from treasury.cursor_resume_runs order by ran_at desc, id desc limit 1;

  if not found then
    raise exception 'cursor-resume check: no verdict has ever been recorded. INCONCLUSIVE, not a pass.';
  end if;
  if v_last.ran_at < now() - interval '1 hour' then
    raise exception 'cursor-resume check: the newest verdict is from %, not from this run. Check the treasury-cursor-resume-check pg_cron job.',
      v_last.ran_at;
  end if;
  if not v_last.ok then
    raise exception 'cursor-resume check NOT OK (run at %): %', v_last.ran_at, v_last.detail;
  end if;
end;
$function$;

-- ── publish it in the status view ───────────────────────────────────────────
-- ⚠ Re-created WHOLE: the existing five rows are reproduced verbatim and the
-- sixth appended. 25 hours of slack for a daily check, matching
-- zero-baseline-tie.
CREATE OR REPLACE FUNCTION treasury.scheduled_check_status()
 RETURNS TABLE(check_name text, ran_at timestamp with time zone, ok boolean, stale boolean, detail text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'pg_catalog'
AS $function$
  (select 'frozen-invariant'::text, r.ran_at, r.ok, r.ran_at < now() - interval '8 days', r.detail
     from treasury.frozen_invariant_runs r order by r.ran_at desc, r.id desc limit 1)
  union all
  (select 'anon-execute-sweep'::text, r.ran_at, r.ok, r.ran_at < now() - interval '8 days', r.detail
     from treasury.anon_execute_runs r order by r.ran_at desc, r.id desc limit 1)
  union all
  (select 'transaction-trees'::text, r.ran_at, r.ok, r.ran_at < now() - interval '8 days', r.detail
     from treasury.transaction_tree_runs r order by r.ran_at desc, r.id desc limit 1)
  union all
  (select 'zero-baseline-tie'::text, r.ran_at, r.ok, r.ran_at < now() - interval '25 hours', r.detail
     from treasury.zero_baseline_tie_runs r order by r.ran_at desc, r.id desc limit 1)
  union all
  (select 'out-of-period'::text, r.ran_at, r.ok, r.ran_at < now() - interval '8 days', r.detail
     from treasury.out_of_period_runs r order by r.ran_at desc, r.id desc limit 1)
  union all
  (select 'cursor-resume'::text, r.ran_at, r.ok, r.ran_at < now() - interval '25 hours', r.detail
     from treasury.cursor_resume_runs r order by r.ran_at desc, r.id desc limit 1)
$function$;

-- ── ACL ─────────────────────────────────────────────────────────────────────
-- ⚠ All three are SECURITY DEFINER in `treasury`, which is PostgREST-exposed, so
-- the watchlist-#61 guard requires a PUBLIC-revoke at or after every create.
-- The live grant on the existing pair is {postgres, service_role}; this matches it.
REVOKE EXECUTE ON FUNCTION treasury.run_cursor_resume_check() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.run_cursor_resume_check() TO service_role;
REVOKE EXECUTE ON FUNCTION treasury.assert_last_cursor_resume_ok() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.assert_last_cursor_resume_ok() TO service_role;
REVOKE EXECUTE ON FUNCTION treasury.scheduled_check_status() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.scheduled_check_status() TO service_role;

do $$
declare
  v_jobid bigint;
  v_rows int;
  v_ok boolean;
  v_detail text;
begin
  -- ⭐ RUN IT ONCE NOW. A check whose first verdict waits for tomorrow's cron is
  -- ABSENT until then, and `judgeScheduledChecks` calls absent INCONCLUSIVE, not
  -- a pass — which would make the gate red the moment it is expected.
  perform treasury.run_cursor_resume_check();
  select r.ok, r.detail into v_ok, v_detail
    from treasury.cursor_resume_runs r order by r.ran_at desc, r.id desc limit 1;
  if v_ok is null then
    raise exception 'run_cursor_resume_check() recorded no verdict';
  end if;
  raise notice 'first cursor-resume verdict: ok=% — %', v_ok, v_detail;

  -- FENCE 1: the status view really returns the new row, and still returns the
  -- five that were there before. A re-created function that dropped one would
  -- silently stop watching it.
  select count(*) into v_rows from treasury.scheduled_check_status();
  if v_rows <> 6 then
    raise exception 'scheduled_check_status() returned % row(s), expected 6', v_rows;
  end if;
  select count(*) into v_rows from treasury.scheduled_check_status()
   where check_name in ('frozen-invariant','anon-execute-sweep','transaction-trees',
                        'zero-baseline-tie','out-of-period','cursor-resume');
  if v_rows <> 6 then
    raise exception 'scheduled_check_status() lost or renamed a check (% of 6 recognised)', v_rows;
  end if;

  -- FENCE 2: ⛔ the assert must PASS right now. If it raises here, the check is
  -- reporting a real problem and this migration should not pretend otherwise.
  perform treasury.assert_last_cursor_resume_ok();

  -- ── schedule ──────────────────────────────────────────────────────────────
  perform cron.unschedule('treasury-cursor-resume-check')
    where exists (select 1 from cron.job where jobname = 'treasury-cursor-resume-check');
  select cron.schedule('treasury-cursor-resume-check', '30 4 * * *',
                       'select treasury.run_cursor_resume_check()') into v_jobid;

  perform cron.unschedule('treasury-cursor-resume-assert')
    where exists (select 1 from cron.job where jobname = 'treasury-cursor-resume-assert');
  select cron.schedule('treasury-cursor-resume-assert', '40 4 * * *',
                       'select treasury.assert_last_cursor_resume_ok()') into v_jobid;

  -- FENCE 3: both jobs exist and are ACTIVE — `cron.schedule` returning an id is
  -- not the same as a job that will run.
  select count(*) into v_rows from cron.job
   where jobname in ('treasury-cursor-resume-check','treasury-cursor-resume-assert')
     and active;
  if v_rows <> 2 then
    raise exception 'expected 2 active cursor-resume check job(s), found %', v_rows;
  end if;

  -- FENCE 4: ⛔ RLS is really on the new table. `ENABLE ROW LEVEL SECURITY` does
  -- error when it cannot apply (42501), unlike REVOKE — but read it back anyway,
  -- because this table holds no secret and the guard is about the END STATE.
  select c.relrowsecurity into v_ok
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'treasury' and c.relname = 'cursor_resume_runs';
  if v_ok is not true then
    raise exception 'treasury.cursor_resume_runs has row-level security OFF';
  end if;

  -- FENCE 5: ⛔ read the privileges back — a REVOKE that cannot revoke does not
  -- error, it emits a NOTICE and succeeds.
  if has_function_privilege('anon', 'treasury.run_cursor_resume_check()', 'EXECUTE')
     or has_function_privilege('anon', 'treasury.assert_last_cursor_resume_ok()', 'EXECUTE')
     or has_function_privilege('anon', 'treasury.scheduled_check_status()', 'EXECUTE') then
    raise exception 'anon can still EXECUTE one of the cursor-resume check functions';
  end if;
  if not has_function_privilege('service_role', 'treasury.scheduled_check_status()', 'EXECUTE') then
    raise exception 'service_role lost EXECUTE on scheduled_check_status() — verify:watchdogs would break';
  end if;

  raise notice 'cursor-resume verdict wired: run 04:30, assert 04:40, published in scheduled_check_status()';
end $$;

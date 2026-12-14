-- =============================================================================
-- anon-EXECUTE baseline: remember WHICH grant was accepted, not just the name
-- =============================================================================
-- Created 2026-12-14. Follow-up from the PR #471 review.
--
-- ── The gap ────────────────────────────────────────────────────────────────
-- treasury.anon_execute_baseline keyed on signature alone, and the sweep's diff
-- never compared grants:
--     WHERE NOT EXISTS (SELECT 1 FROM treasury.anon_execute_baseline b
--                        WHERE b.signature = f.signature)
-- So a function accepted as authenticated-only (connect.caller_may_write(),
-- connect.search_connected_members(...), accepted by 20261214160000) could later
-- be granted to PUBLIC with the signature unchanged, and the sweep would say
-- "unchanged". The apply-time check in 20261214160000 refuses an anon grant once,
-- when it runs; nothing carried that fact forward.
--
-- #471 is the first baseline row whose justification IS the anon/authenticated
-- distinction, so this is where it starts to matter.
--
-- ── The fix ────────────────────────────────────────────────────────────────
--   1. accepted_anon_exec boolean NOT NULL on each baseline row, backfilled from
--      the live measurement (14 anon-callable, 6 authenticated-only on
--      2026-12-14; 0 entries gone).
--   2. The sweep reports ANON ESCALATION (ok = false) when a live row is
--      anon-callable but its baseline row accepted authenticated-only, and
--      ANON GRANT NARROWED (ok = true, good news) for the reverse.
--   3. NOT NULL with no default: every future baseline INSERT must state which
--      grant it accepts. Older migrations that INSERT (signature, reason) run
--      before this column exists, so a fresh replay is unaffected.
--
-- The pure decision logic in scripts/lib/anonExecuteSweep.mjs (classifyVerdict)
-- mirrors this and is tested in tests/anonExecuteSweep.test.mjs.
-- -----------------------------------------------------------------------------

-- =============================================================================
-- Part 1 -- the column, backfilled from the live measurement
-- =============================================================================
ALTER TABLE treasury.anon_execute_baseline
  ADD COLUMN IF NOT EXISTS accepted_anon_exec boolean;

-- A row the scanner no longer reports (BASELINE ENTRY GONE) is not exposed at
-- all; false is the safe value, so a later anon grant on it reads as escalation.
UPDATE treasury.anon_execute_baseline b
   SET accepted_anon_exec = coalesce(
         (SELECT f.anon_exec FROM treasury.anon_executable_functions() f
           WHERE f.signature = b.signature),
         false)
 WHERE b.accepted_anon_exec IS NULL;

ALTER TABLE treasury.anon_execute_baseline
  ALTER COLUMN accepted_anon_exec SET NOT NULL;

COMMENT ON COLUMN treasury.anon_execute_baseline.accepted_anon_exec IS
  'The anon_exec value (from treasury.anon_executable_functions()) that this row accepted. The sweep fails with ANON ESCALATION if a row accepted as false becomes anon-callable. No default: every INSERT must state it.';

-- =============================================================================
-- Part 2 -- the sweep compares the grant as well as the name
-- =============================================================================
CREATE OR REPLACE FUNCTION treasury.run_anon_execute_sweep()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = treasury, public, pg_catalog
AS $$
DECLARE
  v_live int; v_new text[]; v_gone text[]; v_escalated text[]; v_narrowed text[];
  v_ok boolean; v_detail text; v_baseline_n int;
  v_fail text[] := '{}'; v_note text[] := '{}';
BEGIN
  SELECT count(*) INTO v_live FROM treasury.anon_executable_functions();
  SELECT count(*) INTO v_baseline_n FROM treasury.anon_execute_baseline;

  SELECT coalesce(array_agg(f.signature ORDER BY f.signature), '{}') INTO v_new
    FROM treasury.anon_executable_functions() f
   WHERE NOT EXISTS (SELECT 1 FROM treasury.anon_execute_baseline b WHERE b.signature = f.signature);

  SELECT coalesce(array_agg(b.signature ORDER BY b.signature), '{}') INTO v_gone
    FROM treasury.anon_execute_baseline b
   WHERE NOT EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = b.signature);

  SELECT coalesce(array_agg(f.signature ORDER BY f.signature), '{}') INTO v_escalated
    FROM treasury.anon_executable_functions() f
    JOIN treasury.anon_execute_baseline b ON b.signature = f.signature
   WHERE f.anon_exec AND NOT b.accepted_anon_exec;

  SELECT coalesce(array_agg(f.signature ORDER BY f.signature), '{}') INTO v_narrowed
    FROM treasury.anon_executable_functions() f
    JOIN treasury.anon_execute_baseline b ON b.signature = f.signature
   WHERE NOT f.anon_exec AND b.accepted_anon_exec;

  IF v_baseline_n = 0 AND v_live = 0 THEN
    v_ok := false;
    v_detail := 'No baseline recorded - nothing to compare against. This is INCONCLUSIVE, not a pass.';
  ELSE
    IF array_length(v_new, 1) > 0 THEN
      v_fail := v_fail || format(
        'NEW EXPOSURE: %s function(s) are EXECUTE-able by anon or authenticated and are not in the accepted '
        'baseline: %s. Close each with REVOKE EXECUTE ON FUNCTION <fn> FROM PUBLIC, anon, authenticated (the '
        'grant comes from the PUBLIC default, so revoking anon alone is a no-op). If one is genuinely meant to '
        'be public, add it to treasury.anon_execute_baseline WITH A REASON and accepted_anon_exec.',
        array_length(v_new, 1), array_to_string(v_new, ', '));
    END IF;
    IF array_length(v_escalated, 1) > 0 THEN
      v_fail := v_fail || format(
        'ANON ESCALATION: %s function(s) were accepted as authenticated-only and are now EXECUTE-able by anon: '
        '%s. Their baseline reason no longer holds. Revoke from PUBLIC and anon, or re-accept with a reason '
        'that covers anon.',
        array_length(v_escalated, 1), array_to_string(v_escalated, ', '));
    END IF;
    IF array_length(v_gone, 1) > 0 THEN
      v_note := v_note || format(
        'BASELINE ENTRY GONE: %s - no longer exposed. This is good news, not a failure. '
        'Prune the row so the baseline keeps meaning something.', array_to_string(v_gone, ', '));
    END IF;
    IF array_length(v_narrowed, 1) > 0 THEN
      v_note := v_note || format(
        'ANON GRANT NARROWED: %s - accepted as anon-callable, now authenticated-only. Good news, not a '
        'failure. Set accepted_anon_exec = false on the row so a re-widening is caught.',
        array_to_string(v_narrowed, ', '));
    END IF;

    IF array_length(v_fail, 1) > 0 THEN
      v_ok := false; v_detail := array_to_string(v_fail || v_note, ' ‖ ');
    ELSIF array_length(v_note, 1) > 0 THEN
      v_ok := true;  v_detail := array_to_string(v_note, ' ‖ ');
    ELSE
      v_ok := true;  v_detail := 'unchanged';
    END IF;
  END IF;

  -- new_count counts every failing entry (new + escalated) so a dashboard that
  -- reads only the counts still sees an escalation as non-zero.
  INSERT INTO treasury.anon_execute_runs (live_count, new_count, gone_count, ok, detail)
  VALUES (v_live,
          coalesce(array_length(v_new, 1), 0) + coalesce(array_length(v_escalated, 1), 0),
          coalesce(array_length(v_gone, 1), 0),
          v_ok, v_detail);
END;
$$;

-- CREATE OR REPLACE keeps the ACL; re-asserted so the static guard sees it.
REVOKE EXECUTE ON FUNCTION treasury.run_anon_execute_sweep() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.run_anon_execute_sweep() TO service_role;

-- =============================================================================
-- Post-verify gate
-- =============================================================================
DO $$
DECLARE
  bad      int := 0;
  v_latest record;
  v_probe  text := 'treasury._anon_sweep_escalation_probe()';
  v_caught boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM treasury.anon_execute_baseline WHERE accepted_anon_exec IS NULL) THEN
    bad := bad + 1; RAISE WARNING 'a baseline row has no accepted_anon_exec';
  END IF;

  -- The two #471 rows must have been recorded as authenticated-only.
  IF (SELECT count(*) FROM treasury.anon_execute_baseline
       WHERE signature IN ('connect.caller_may_write()',
                           'connect.search_connected_members(p_term text, p_limit integer)')
         AND accepted_anon_exec = false) <> 2 THEN
    bad := bad + 1; RAISE WARNING 'the two connect.* rows from #471 are not recorded as authenticated-only';
  END IF;

  -- Positive control, rolled back: accept a probe as authenticated-only, grant
  -- it to PUBLIC, and the sweep must say ANON ESCALATION. The inner block's
  -- RAISE undoes the probe, the baseline row and the sweep's run row.
  BEGIN
    EXECUTE 'CREATE FUNCTION treasury._anon_sweep_escalation_probe() RETURNS int LANGUAGE sql AS $p$ SELECT 1 $p$';
    EXECUTE 'REVOKE EXECUTE ON FUNCTION treasury._anon_sweep_escalation_probe() FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION treasury._anon_sweep_escalation_probe() TO authenticated';
    INSERT INTO treasury.anon_execute_baseline (signature, reason, accepted_anon_exec)
    VALUES (v_probe, 'rolled-back probe', false);
    EXECUTE 'GRANT EXECUTE ON FUNCTION treasury._anon_sweep_escalation_probe() TO PUBLIC';
    PERFORM treasury.run_anon_execute_sweep();
    SELECT r.ok = false AND r.detail LIKE '%ANON ESCALATION%' || v_probe || '%'
      INTO v_caught
      FROM treasury.anon_execute_runs r ORDER BY r.ran_at DESC, r.id DESC LIMIT 1;
    RAISE EXCEPTION 'probe_rollback';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'probe_rollback' THEN RAISE; END IF;
  END;
  IF NOT coalesce(v_caught, false) THEN
    bad := bad + 1; RAISE WARNING 'positive control: an authenticated-only row granted to PUBLIC was NOT reported as ANON ESCALATION';
  END IF;
  IF to_regprocedure('treasury._anon_sweep_escalation_probe()') IS NOT NULL THEN
    bad := bad + 1; RAISE WARNING 'the probe function survived its rollback';
  END IF;

  -- The real sweep after the change must be clean.
  PERFORM treasury.run_anon_execute_sweep();
  SELECT r.ok, r.detail, r.new_count, r.gone_count INTO v_latest
    FROM treasury.anon_execute_runs r ORDER BY r.ran_at DESC, r.id DESC LIMIT 1;
  IF v_latest IS NULL OR NOT v_latest.ok OR v_latest.new_count <> 0 OR v_latest.gone_count <> 0 THEN
    bad := bad + 1; RAISE WARNING 'sweep after the change is not clean: %', v_latest.detail;
  END IF;

  IF has_function_privilege('anon', 'treasury.run_anon_execute_sweep()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'treasury.run_anon_execute_sweep()', 'EXECUTE') THEN
    bad := bad + 1; RAISE WARNING 'run_anon_execute_sweep() is exposed to anon/authenticated';
  END IF;

  IF bad > 0 THEN
    RAISE EXCEPTION 'anon-execute baseline grant-tracking migration: % checks failed (see warnings)', bad;
  END IF;

  RAISE NOTICE 'OK - baseline records accepted_anon_exec; escalation probe caught and rolled back; sweep clean';
END $$;

-- =============================================================================
-- anon-EXECUTE sweep: tie the SCANNED schema list to the EXPOSED one
-- =============================================================================
-- Created 2026-12-14. Follow-up from the #471 review, after #475.
--
-- ── The gap ────────────────────────────────────────────────────────────────
-- treasury.anon_executable_functions() decided its own coverage with a literal:
--
--     WHERE n.nspname IN ('public', 'civic_spaces', 'connect', 'empower',
--                         'inform', 'graphql_public', 'validation_quests',
--                         'treasury', 'civic')
--
-- That list is not arbitrary. It is, character for character, what PostgREST
-- serves over HTTP:
--
--     pgrst.db_schemas = public, civic_spaces, connect, empower, inform,
--                        graphql_public, validation_quests, treasury, civic
--
-- So the sweep scans exactly the API surface, which is the right scope. The
-- problem is that NOTHING TIED THE TWO TOGETHER. `pgrst.db_schemas` is role
-- configuration on `authenticator` (pg_db_role_setting), changed from the
-- Supabase dashboard or a CLI flag — NOT by a migration, NOT in this repo, and
-- with no review this gate would see. Add a schema there and every function in
-- it becomes callable over the API while remaining invisible to the sweep,
-- which would go on reporting `unchanged`.
--
-- ── Measured before building this (2026-12-14) ─────────────────────────────
-- The two lists AGREE today, so this is a guard against future drift, not a
-- repair. 12 functions in EV-owned schemas DO carry the PUBLIC EXECUTE grant
-- and are outside the sweep —
--     essentials (9), transparent_motivations (1), steward (1), listening (1)
--     — of which listening.current_user_is_participant(uuid) is SECURITY DEFINER
-- — but none of those four schemas is in `pgrst.db_schemas`, so anon has no
-- route to them over HTTP. They are correctly out of scope TODAY. They would
-- become in-scope, silently, the moment someone widened that setting.
--
-- ── The fix ────────────────────────────────────────────────────────────────
--   1. The scanned list becomes DATA (treasury.anon_execute_scanned_schemas),
--      one row per schema with a reason, so widening coverage is a reviewed
--      migration rather than an edit buried in a function body.
--   2. treasury.anon_executable_functions() reads that table. Its output must
--      not change: asserted below by digesting the signature set BEFORE and
--      AFTER, in this transaction, rather than against a hardcoded constant
--      that a replay on another database could not satisfy.
--   3. The sweep compares the two lists every run:
--        UNSCANNED EXPOSED SCHEMA  (FAIL) - PostgREST serves it, the gate does
--                                  not look at it. This is the drift.
--        SCANNED BUT NOT EXPOSED   (note) - harmless; prune the row.
--        SCHEMA LIST UNREADABLE    (FAIL) - the setting could not be read, so
--                                  the comparison did not happen. A check that
--                                  cannot reach its source must not look clean.
--
-- The pure decision logic in scripts/lib/anonExecuteSweep.mjs mirrors this and
-- is tested in tests/anonExecuteSweep.test.mjs.
-- -----------------------------------------------------------------------------

-- =============================================================================
-- Part 0 -- capture the scanner's current output, to prove it does not move
-- =============================================================================
CREATE TEMP TABLE _scanner_before ON COMMIT DROP AS
  SELECT signature FROM treasury.anon_executable_functions();

-- =============================================================================
-- Part 1 -- the scanned list becomes reviewable data
-- =============================================================================
CREATE TABLE IF NOT EXISTS treasury.anon_execute_scanned_schemas (
  schema_name text PRIMARY KEY,
  reason      text NOT NULL CHECK (btrim(reason) <> ''),
  added_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE treasury.anon_execute_scanned_schemas IS
  'Schemas treasury.anon_executable_functions() scans. Must mirror pgrst.db_schemas on the authenticator role; run_anon_execute_sweep() fails with UNSCANNED EXPOSED SCHEMA when PostgREST serves a schema absent from here.';

-- ⚠ Seeded from the literal this replaces, NOT from pgrst.db_schemas. Seeding
-- from the live setting would make the first comparison vacuously true and the
-- guard would prove nothing on the day it was installed.
INSERT INTO treasury.anon_execute_scanned_schemas (schema_name, reason) VALUES
  ('public',            'PostgREST default schema; serves the public API.'),
  ('civic_spaces',      'Served over the API (pgrst.db_schemas).'),
  ('connect',           'Served over the API (pgrst.db_schemas).'),
  ('empower',           'Served over the API (pgrst.db_schemas).'),
  ('inform',            'Served over the API (pgrst.db_schemas).'),
  ('graphql_public',    'Served over the API (pgrst.db_schemas).'),
  ('validation_quests', 'Served over the API (pgrst.db_schemas).'),
  ('treasury',          'Served over the API (pgrst.db_schemas); holds this sweep.'),
  ('civic',             'Served over the API (pgrst.db_schemas).')
ON CONFLICT (schema_name) DO NOTHING;

-- ⚠ No anon/authenticated grants, and RLS on with no policy. The sibling
-- baseline tables grant SELECT to anon and rely on RLS to withhold it; this
-- table is pure gate configuration with no reader-facing use, so it is given
-- nothing to withhold in the first place.
ALTER TABLE treasury.anon_execute_scanned_schemas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON treasury.anon_execute_scanned_schemas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON treasury.anon_execute_scanned_schemas TO service_role;

-- =============================================================================
-- Part 2 -- the scanner reads the table
-- =============================================================================
-- ⚠ Fully qualified: this function's search_path is pg_catalog, public — it
-- does not include treasury.
CREATE OR REPLACE FUNCTION treasury.anon_executable_functions()
RETURNS TABLE(signature text, secdef boolean, anon_exec boolean, authed_exec boolean, acl text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         p.prosecdef,
         has_function_privilege('anon', p.oid, 'EXECUTE'),
         has_function_privilege('authenticated', p.oid, 'EXECUTE'),
         COALESCE(p.proacl::text, '(null = built-in default: PUBLIC EXECUTE)')
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN (SELECT s.schema_name FROM treasury.anon_execute_scanned_schemas s)
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
     AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
     AND (has_function_privilege('anon', p.oid, 'EXECUTE')
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
   ORDER BY 1;
$function$;

-- CREATE OR REPLACE keeps the existing ACL ({postgres,service_role}, measured
-- before this ran), so this re-assertion changes nothing live. It is required
-- anyway: tests/definerFunctionGrants.test.mjs reads the migration TEXT and
-- demands a REVOKE at or after every create of a SECURITY DEFINER function in
-- an exposed schema — because a reader of the file cannot otherwise tell a
-- preserved ACL from a reset one. That gate caught this file missing it.
REVOKE EXECUTE ON FUNCTION treasury.anon_executable_functions() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.anon_executable_functions() TO service_role;

-- =============================================================================
-- Part 3 -- what PostgREST actually exposes
-- =============================================================================
-- Returns NULL, not an empty array, when the setting cannot be found. The
-- difference matters: '{}' would read as "PostgREST exposes nothing", which
-- would silently turn every scanned schema into a SCANNED BUT NOT EXPOSED note
-- and report ok = true. NULL is reported as INCONCLUSIVE instead.
CREATE OR REPLACE FUNCTION treasury.pgrst_exposed_schemas()
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
  WITH line AS (
    SELECT c AS cfg
      FROM pg_db_role_setting s
      JOIN pg_roles r ON r.oid = s.setrole
      CROSS JOIN LATERAL unnest(s.setconfig) AS c
     WHERE r.rolname = 'authenticator'
       AND c LIKE 'pgrst.db_schemas=%'
       -- A database-specific setting overrides the all-databases one (setdatabase = 0).
       AND (s.setdatabase = 0
            OR s.setdatabase = (SELECT d.oid FROM pg_database d WHERE d.datname = current_database()))
     ORDER BY (s.setdatabase <> 0) DESC
     LIMIT 1
  )
  SELECT array_agg(DISTINCT btrim(part) ORDER BY btrim(part))
    FROM line
    CROSS JOIN LATERAL unnest(
      string_to_array(regexp_replace(line.cfg, '^pgrst\.db_schemas\s*=\s*', ''), ',')) AS part
   WHERE btrim(part) <> '';
$function$;

COMMENT ON FUNCTION treasury.pgrst_exposed_schemas() IS
  'The schemas PostgREST serves, read from pgrst.db_schemas on the authenticator role. NULL when the setting cannot be read - which run_anon_execute_sweep() reports as INCONCLUSIVE, never as a pass.';

-- ⛔⛔ CREATE FUNCTION grants EXECUTE to PUBLIC by default, and this function
-- lives in `treasury`, which this very sweep scans. Without this revoke the
-- next run would report it as a NEW EXPOSURE — the gate catching the gate.
REVOKE EXECUTE ON FUNCTION treasury.pgrst_exposed_schemas() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION treasury.pgrst_exposed_schemas() TO service_role;

-- =============================================================================
-- Part 4 -- the sweep compares coverage against exposure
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
  v_exposed text[]; v_scanned text[]; v_unscanned text[]; v_not_exposed text[];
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

  -- Coverage: does the gate look at everything PostgREST serves?
  v_exposed := treasury.pgrst_exposed_schemas();
  SELECT coalesce(array_agg(s.schema_name ORDER BY s.schema_name), '{}') INTO v_scanned
    FROM treasury.anon_execute_scanned_schemas s;
  IF v_exposed IS NOT NULL THEN
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO v_unscanned
      FROM unnest(v_exposed) AS x WHERE x <> ALL (v_scanned);
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO v_not_exposed
      FROM unnest(v_scanned) AS x WHERE x <> ALL (v_exposed);
  END IF;

  IF v_baseline_n = 0 AND v_live = 0 THEN
    v_ok := false;
    v_detail := 'No baseline recorded - nothing to compare against. This is INCONCLUSIVE, not a pass.';
  ELSE
    IF v_exposed IS NULL THEN
      v_fail := v_fail || (
        'SCHEMA LIST UNREADABLE: pgrst.db_schemas could not be read from the authenticator role, so '
        'this run could not check that the sweep covers everything PostgREST serves. That comparison '
        'did not happen; this is INCONCLUSIVE, not a pass.');
    END IF;
    IF array_length(v_unscanned, 1) > 0 THEN
      v_fail := v_fail || format(
        'UNSCANNED EXPOSED SCHEMA: PostgREST serves %s schema(s) this sweep does not look at: %s. Every '
        'function in them is reachable over the API and invisible to this gate. Add each to '
        'treasury.anon_execute_scanned_schemas WITH A REASON and triage what it exposes, or narrow '
        'pgrst.db_schemas.',
        array_length(v_unscanned, 1), array_to_string(v_unscanned, ', '));
    END IF;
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
    IF array_length(v_not_exposed, 1) > 0 THEN
      v_note := v_note || format(
        'SCANNED BUT NOT EXPOSED: %s - scanned by this sweep, no longer served by PostgREST. Harmless; '
        'prune the row from treasury.anon_execute_scanned_schemas so the list keeps meaning something.',
        array_to_string(v_not_exposed, ', '));
    END IF;

    IF array_length(v_fail, 1) > 0 THEN
      v_ok := false; v_detail := array_to_string(v_fail || v_note, ' ‖ ');
    ELSIF array_length(v_note, 1) > 0 THEN
      v_ok := true;  v_detail := array_to_string(v_note, ' ‖ ');
    ELSE
      v_ok := true;  v_detail := 'unchanged';
    END IF;
  END IF;

  -- new_count counts every failing entry (new + escalated + unscanned schemas)
  -- so a dashboard that reads only the counts still sees a failure as non-zero.
  INSERT INTO treasury.anon_execute_runs (live_count, new_count, gone_count, ok, detail)
  VALUES (v_live,
          coalesce(array_length(v_new, 1), 0)
            + coalesce(array_length(v_escalated, 1), 0)
            + coalesce(array_length(v_unscanned, 1), 0),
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
  bad     int := 0;
  v_now   text;
  v_was   text;
  v_exp   text[];
  v_caught boolean;
  v_latest record;
BEGIN
  -- 1. The scanner's output must be IDENTICAL to before the rewrite. This is
  --    the whole safety property: coverage moved from a literal into a table
  --    and nothing else changed.
  SELECT md5(coalesce(string_agg(signature, E'\n' ORDER BY signature), '')) INTO v_was FROM _scanner_before;
  SELECT md5(coalesce(string_agg(signature, E'\n' ORDER BY signature), '')) INTO v_now
    FROM treasury.anon_executable_functions();
  IF v_was IS DISTINCT FROM v_now THEN
    bad := bad + 1;
    RAISE WARNING 'the scanner''s signature set CHANGED across the rewrite (% -> %)', v_was, v_now;
  END IF;

  -- 2. The setting must be readable, and must agree with the seed today.
  v_exp := treasury.pgrst_exposed_schemas();
  IF v_exp IS NULL THEN
    bad := bad + 1; RAISE WARNING 'pgrst.db_schemas could not be read';
  ELSIF EXISTS (SELECT 1 FROM unnest(v_exp) x
                 WHERE x NOT IN (SELECT schema_name FROM treasury.anon_execute_scanned_schemas))
     OR EXISTS (SELECT 1 FROM treasury.anon_execute_scanned_schemas s
                 WHERE s.schema_name <> ALL (v_exp)) THEN
    bad := bad + 1;
    RAISE WARNING 'the seeded scan list and pgrst.db_schemas disagree: scanned=% exposed=%',
      (SELECT array_agg(schema_name ORDER BY schema_name) FROM treasury.anon_execute_scanned_schemas), v_exp;
  END IF;

  -- 3. POSITIVE CONTROL, rolled back. Drop a schema from the scan list and the
  --    sweep must report UNSCANNED EXPOSED SCHEMA for it. A guard that has
  --    never been seen to fire is a guard nobody should trust.
  BEGIN
    DELETE FROM treasury.anon_execute_scanned_schemas WHERE schema_name = 'civic';
    PERFORM treasury.run_anon_execute_sweep();
    SELECT r.ok = false AND r.detail LIKE '%UNSCANNED EXPOSED SCHEMA%civic%'
      INTO v_caught
      FROM treasury.anon_execute_runs r ORDER BY r.ran_at DESC, r.id DESC LIMIT 1;
    RAISE EXCEPTION 'probe_rollback';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'probe_rollback' THEN RAISE; END IF;
  END;
  IF NOT coalesce(v_caught, false) THEN
    bad := bad + 1; RAISE WARNING 'positive control: removing a scanned schema was NOT reported as UNSCANNED EXPOSED SCHEMA';
  END IF;

  -- 4. POSITIVE CONTROL for the benign direction, rolled back.
  BEGIN
    INSERT INTO treasury.anon_execute_scanned_schemas (schema_name, reason)
    VALUES ('_rolled_back_probe', 'rolled-back probe');
    PERFORM treasury.run_anon_execute_sweep();
    SELECT r.ok = true AND r.detail LIKE '%SCANNED BUT NOT EXPOSED%_rolled_back_probe%'
      INTO v_caught
      FROM treasury.anon_execute_runs r ORDER BY r.ran_at DESC, r.id DESC LIMIT 1;
    RAISE EXCEPTION 'probe_rollback';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'probe_rollback' THEN RAISE; END IF;
  END;
  IF NOT coalesce(v_caught, false) THEN
    bad := bad + 1; RAISE WARNING 'positive control: an unexposed scanned schema was NOT reported as a note';
  END IF;
  IF EXISTS (SELECT 1 FROM treasury.anon_execute_scanned_schemas WHERE schema_name = '_rolled_back_probe') THEN
    bad := bad + 1; RAISE WARNING 'the probe row survived its rollback';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM treasury.anon_execute_scanned_schemas WHERE schema_name = 'civic') THEN
    bad := bad + 1; RAISE WARNING 'the deleted probe row did not come back after rollback';
  END IF;

  -- 5. The real sweep, after everything, must be clean.
  PERFORM treasury.run_anon_execute_sweep();
  SELECT r.ok, r.detail, r.new_count, r.gone_count INTO v_latest
    FROM treasury.anon_execute_runs r ORDER BY r.ran_at DESC, r.id DESC LIMIT 1;
  IF v_latest IS NULL OR NOT v_latest.ok OR v_latest.new_count <> 0 OR v_latest.gone_count <> 0 THEN
    bad := bad + 1; RAISE WARNING 'sweep after the change is not clean: %', v_latest.detail;
  END IF;

  -- 6. Neither new object may be reachable by anon or authenticated.
  IF has_function_privilege('anon', 'treasury.pgrst_exposed_schemas()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'treasury.pgrst_exposed_schemas()', 'EXECUTE') THEN
    bad := bad + 1; RAISE WARNING 'pgrst_exposed_schemas() is exposed to anon/authenticated';
  END IF;
  IF has_table_privilege('anon', 'treasury.anon_execute_scanned_schemas', 'SELECT')
     OR has_table_privilege('authenticated', 'treasury.anon_execute_scanned_schemas', 'SELECT') THEN
    bad := bad + 1; RAISE WARNING 'anon_execute_scanned_schemas is readable by anon/authenticated';
  END IF;

  IF bad > 0 THEN
    RAISE EXCEPTION 'anon-execute schema-coverage guard: % check(s) failed (see warnings)', bad;
  END IF;

  RAISE NOTICE 'OK - scanner output unchanged; scan list matches pgrst.db_schemas; both controls fired and rolled back; sweep clean';
END $$;

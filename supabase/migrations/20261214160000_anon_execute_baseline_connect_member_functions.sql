-- Accept two ev-accounts connect.* functions into the anon-EXECUTE baseline.
--
-- The 2026-12-14 sweep (anon-execute-sweep-assert, run 02:47 UTC) failed with
-- NEW EXPOSURE on:
--   connect.caller_may_write()
--   connect.search_connected_members(p_term text, p_limit integer)
--
-- Neither is callable by anon. The sweep reports a function EXECUTE-able by anon
-- OR authenticated, and both are granted to authenticated ON PURPOSE. Measured on
-- prod 2026-12-14 through treasury.anon_executable_functions():
--   both: secdef = true, anon_exec = false, authed_exec = true,
--         acl = {postgres=X, service_role=X, authenticated=X} (no PUBLIC, no anon).
--
--   connect.caller_may_write() — ev-accounts CC_0613. Zero
--     arguments: answers "may THIS caller write?" (account standing) for the
--     signed-in caller only, so Civic Spaces' RLS INSERT policies can refuse a
--     suspended account. A policy runs as the caller, so authenticated must
--     EXECUTE it; revoking it would make every member post fail.
--   connect.search_connected_members(text, integer) — ev-accounts CC_0612
--     (PR #2166). Signed-in member search; REVOKE FROM PUBLIC beside the CREATE.
--
-- Both are owned and governed by ev-accounts, so the right response here is to
-- record them as accepted (as 20261130150000 did for inform.published_season_ids),
-- not to revoke them.
--
-- Signature is the scanner's own text (treasury.anon_executable_functions()),
-- argument names included; that is the baseline's join key.

INSERT INTO treasury.anon_execute_baseline (signature, reason) VALUES
  ('connect.caller_may_write()',
   'Belongs to ev-accounts (CC_0613): Civic Spaces INSERT policies call it to refuse suspended accounts, so authenticated must EXECUTE it. Not anon (REVOKE FROM PUBLIC; GRANT to authenticated only, measured 2026-12-14). SECURITY DEFINER to read connect.connected_profiles; zero arguments, answers only about the caller. Governed by that repo. Accepted 2026-12-14 so this sweep alerts on CHANGE.'),
  ('connect.search_connected_members(p_term text, p_limit integer)',
   'Belongs to ev-accounts (CC_0612, PR #2166): signed-in member search. Not anon (REVOKE FROM PUBLIC; GRANT to authenticated only, measured 2026-12-14). Governed by that repo. Accepted 2026-12-14 so this sweep alerts on CHANGE.')
ON CONFLICT (signature) DO NOTHING;

-- Apply-time check: each row just accepted must match a function the scanner
-- actually reports, and neither may be anon-callable. A typo would leave the
-- alarm red AND add a row that reports as BASELINE ENTRY GONE; an anon grant
-- would mean this file accepted something it does not describe.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['connect.caller_may_write()',
                           'connect.search_connected_members(p_term text, p_limit integer)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s) THEN
      RAISE EXCEPTION 'baseline row matches no live anon-executable function: %', s;
    END IF;
    IF EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s AND f.anon_exec) THEN
      RAISE EXCEPTION 'function is EXECUTE-able by anon; this file accepts authenticated-only: %', s;
    END IF;
  END LOOP;
END $$;

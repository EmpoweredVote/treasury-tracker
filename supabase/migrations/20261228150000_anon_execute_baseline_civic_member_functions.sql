-- Accept two ev-accounts civic_spaces.* functions into the anon-EXECUTE baseline.
--
-- The 2026-12-21 and 2026-12-28 sweeps (anon-execute-sweep-assert) failed with
-- NEW EXPOSURE on:
--   civic_spaces.my_profile_standing()
--   civic_spaces.discoverable_members(p_term text, p_user_ids text[], p_limit integer)
--
-- Neither is callable by anon. The sweep reports a function EXECUTE-able by anon
-- OR authenticated, and both are granted to authenticated ON PURPOSE by ev-accounts
-- CA_0749 (REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated). Measured
-- on prod 2026-12-28: acl = {postgres=X, authenticated=X} (no PUBLIC, no anon).
-- CA_0749/CA_0750 replaced direct table reads that let members read each other's
-- account standing, so revoking these would break Civic Spaces, not secure it.
--
-- accepted_anon_exec = false: a later anon grant must fail the sweep.
-- Signature is the scanner's own text, argument names included (the join key).

INSERT INTO treasury.anon_execute_baseline (signature, reason, accepted_anon_exec) VALUES
  ('civic_spaces.my_profile_standing()',
   'Belongs to ev-accounts (CA_0749): a signed-in member reads their own account standing. Not anon (GRANT to authenticated only, measured 2026-12-28). SECURITY DEFINER to read civic_spaces.connected_profiles; zero arguments, answers only about the caller. Governed by that repo. Accepted 2026-12-28 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.discoverable_members(p_term text, p_user_ids text[], p_limit integer)',
   'Belongs to ev-accounts (CA_0749): signed-in member discovery, hides suspended members on the server and returns id, name, avatar and tier only, at most 50 rows. Not anon (GRANT to authenticated only, measured 2026-12-28). Governed by that repo. Accepted 2026-12-28 so this sweep alerts on CHANGE.',
   false)
ON CONFLICT (signature) DO NOTHING;

-- Apply-time check: each row must match a function the scanner reports, and
-- neither may be anon-callable.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['civic_spaces.my_profile_standing()',
                           'civic_spaces.discoverable_members(p_term text, p_user_ids text[], p_limit integer)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s) THEN
      RAISE EXCEPTION 'baseline row matches no live anon-executable function: %', s;
    END IF;
    IF EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s AND f.anon_exec) THEN
      RAISE EXCEPTION 'function is EXECUTE-able by anon; this file accepts authenticated-only: %', s;
    END IF;
  END LOOP;
END $$;

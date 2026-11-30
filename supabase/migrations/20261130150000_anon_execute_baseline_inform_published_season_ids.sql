-- Accept inform.published_season_ids() into the anon-EXECUTE baseline.
--
-- The 2026-11-30 sweep (anon-execute-sweep-assert, run 02:47 UTC) failed with
-- NEW EXPOSURE on inform.published_season_ids(). It is anon-callable ON PURPOSE:
-- ev-accounts migration CA_0439 (PR #1635, audit D4-01) added it so the read
-- policies on inform.politician_answers and inform.politician_context can hide
-- draft-season rows from anon and authenticated. A policy runs as the caller, so
-- the caller must be able to EXECUTE it; it is SECURITY DEFINER only because anon
-- cannot read inform.seasons, and it returns season ids alone. The function is
-- owned and governed by ev-accounts, so the right response here is to record it
-- as accepted, not to revoke it — revoking would make every anon read of those
-- two tables fail.
--
-- Signature is the scanner's own text (treasury.anon_executable_functions()),
-- argument names included; that is the baseline's join key.

INSERT INTO treasury.anon_execute_baseline (signature, reason) VALUES
  ('inform.published_season_ids()',
   'Belongs to ev-accounts (CA_0439, PR #1635, audit D4-01): read policies on inform.politician_answers and inform.politician_context call it to hide draft-season rows, so anon and authenticated must EXECUTE it. SECURITY DEFINER only to read inform.seasons; returns ids of non-draft seasons and nothing else. Governed by that repo. Accepted 2026-11-30 so this sweep alerts on CHANGE.')
ON CONFLICT (signature) DO NOTHING;

-- Apply-time check: the row just accepted must match a function the scanner
-- actually reports. A typo here would leave the alarm red AND add a row that
-- reports as BASELINE ENTRY GONE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f
                  WHERE f.signature = 'inform.published_season_ids()') THEN
    RAISE EXCEPTION 'baseline row matches no live anon-executable function: inform.published_season_ids()';
  END IF;
END $$;

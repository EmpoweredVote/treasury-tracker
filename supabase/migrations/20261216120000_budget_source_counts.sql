-- Rows per data_source in treasury.budgets, counted by the database from an index.
--
-- ── WHY ──────────────────────────────────────────────────────────────────────
--
-- scripts/classifyFundScope.mjs needs every distinct data_source with its row
-- count (the partition gate checks claimed + unknown = table total). It got
-- that map by reading EVERY ROW of treasury.budgets over PostgREST in 1,000-row
-- key pages: ~773 requests per run, each a heap read. job-health rule (l) on
-- 2026-12-16 flagged it: 1.8 GB read from disk in 5,606 calls (queryid
-- 2430262559181364739; 428,835 blocks read from disk, 10.9M from cache since
-- the 2026-12-08 reset, about 14 runs). The script runs after every load.
--
-- This function returns the same map in one call. The planner answers
-- `GROUP BY data_source` with an index-only scan of idx_budgets_data_source_gate
-- (btree(data_source), 25 MB) instead of the 430 MB heap. EXPLAIN on prod,
-- 2026-12-16:
--
--   Finalize GroupAggregate
--     -> Gather Merge
--          -> Partial GroupAggregate
--               -> Parallel Index Only Scan using idx_budgets_data_source_gate
--
-- ⚠ An index-only scan still visits the heap for pages not marked all-visible
-- (relallvisible 44,971 of 55,075 heap pages on 2026-12-16, so up to ~10k heap
-- pages). The stampers update this table often, which clears those bits until
-- autovacuum runs. Worst case it is still well under one heap read.
--
-- ── WHY jsonb AND NOT A SET OF ROWS ─────────────────────────────────────────
--
-- PostgREST on this project caps every response at db-max-rows = 1000, rpc
-- results included (see scripts/bulkLoadGateway.js). The table has ~1,700
-- distinct data_source strings, so a RETURNS TABLE would be cut off silently
-- and the partition gate would see too few rows. One jsonb object is one row.
--
-- ── ACCESS ──────────────────────────────────────────────────────────────────
--
-- SECURITY INVOKER: it reads with the caller's rights, and only service_role
-- may call it. EXECUTE is revoked from PUBLIC as well as anon and authenticated,
-- because the default grant is PUBLIC's (revoking anon alone is a no-op).

CREATE OR REPLACE FUNCTION treasury.budget_source_counts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_object_agg(s.data_source, s.n), '{}'::jsonb)
  FROM (
    SELECT b.data_source, count(*) AS n
    FROM treasury.budgets b
    GROUP BY b.data_source
  ) s
$$;

COMMENT ON FUNCTION treasury.budget_source_counts() IS
  'Rows per data_source in treasury.budgets as one jsonb object {data_source: rows}. Index-only scan of idx_budgets_data_source_gate. service_role only. Used by scripts/classifyFundScope.mjs.';

REVOKE EXECUTE ON FUNCTION treasury.budget_source_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION treasury.budget_source_counts() TO service_role;

-- Apply-time check: the grants are what this file says.
DO $$
BEGIN
  IF has_function_privilege('anon', 'treasury.budget_source_counts()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'treasury.budget_source_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'treasury.budget_source_counts() is executable by anon or authenticated';
  END IF;
  IF NOT has_function_privilege('service_role', 'treasury.budget_source_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'treasury.budget_source_counts() is not executable by service_role';
  END IF;
END
$$;

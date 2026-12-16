-- Rows per (data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity), counted by the database
-- from one covering index.
--
-- ── WHY ──────────────────────────────────────────────────────────────────────
--
-- scripts/stampBudgetAxes.mjs fetchSourceYearCounts() read EVERY ROW of
-- treasury.budgets through PostgREST in 1,000-row key pages (~800 requests a run)
-- to build those counts. pg_stat_statements (since the 2026-12-08 reset, read
-- 2026-12-16): queryid -1360939447613672816, 4,005 calls (~5 runs), 82,560 blocks
-- read from disk, 3.96M from cache. It is the same whole-table pattern as
-- classifyFundScope.mjs, fixed in 20261216120000_budget_source_counts.sql.
--
-- Unlike that one, a function ALONE would not help here: four of the five
-- columns live only in the heap, so `GROUP BY` all five plans as a full index
-- scan of idx_budgets_data_source_gate with a heap fetch for every row (EXPLAIN,
-- prod, 2026-12-16): one request instead of 800, but the same 430 MB heap read.
-- The covering index below turns it into an index-only scan.
--
-- ── THE INDEX ───────────────────────────────────────────────────────────────
--
-- ⚠ Built with CREATE INDEX CONCURRENTLY OUTSIDE this migration (2026-12-16), so
-- loads were never blocked; CONCURRENTLY cannot run inside the transaction a
-- migration runs in. The IF NOT EXISTS below records it and makes a replay on a
-- fresh database build it. Same pattern as 20261113120000.
--
-- Cost: one build (two heap passes). Every later INSERT maintains one more
-- index, and an UPDATE of reporting_entity or fiscal_year_start_month (the two
-- columns no other index held) is no longer a HOT update. basis and fiscal_year
-- were already indexed. btree deduplication keeps it small: ~1,700 sources and
-- 36 years give far fewer distinct keys than 800k rows.
--
-- ── WHY jsonb ───────────────────────────────────────────────────────────────
--
-- PostgREST caps every response at db-max-rows = 1000 (scripts/bulkLoadGateway.js),
-- and this returns thousands of groups. One jsonb array is one row. Each element
-- is [data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity, rows].
--
-- ── ACCESS ──────────────────────────────────────────────────────────────────
--
-- SECURITY INVOKER, service_role only; EXECUTE revoked from PUBLIC as well as
-- anon and authenticated (the default grant is PUBLIC's).

CREATE INDEX IF NOT EXISTS idx_budgets_source_axes
  ON treasury.budgets (data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity);

COMMENT ON INDEX treasury.idx_budgets_source_axes IS
  'Covering index for treasury.budget_axis_source_counts() (scripts/stampBudgetAxes.mjs): an index-only scan instead of a heap read.';

CREATE OR REPLACE FUNCTION treasury.budget_axis_source_counts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_array(
           g.data_source, g.fiscal_year, g.fiscal_year_start_month, g.basis, g.reporting_entity, g.n)), '[]'::jsonb)
  FROM (
    SELECT b.data_source, b.fiscal_year, b.fiscal_year_start_month, b.basis, b.reporting_entity, count(*) AS n
    FROM treasury.budgets b
    GROUP BY b.data_source, b.fiscal_year, b.fiscal_year_start_month, b.basis, b.reporting_entity
  ) g
$$;

COMMENT ON FUNCTION treasury.budget_axis_source_counts() IS
  'Rows per (data_source, fiscal_year, fiscal_year_start_month, basis, reporting_entity) in treasury.budgets as one jsonb array of [those five, rows]. Index-only scan of idx_budgets_source_axes. service_role only. Used by scripts/stampBudgetAxes.mjs.';

REVOKE EXECUTE ON FUNCTION treasury.budget_axis_source_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION treasury.budget_axis_source_counts() TO service_role;

-- Apply-time check: the grants are what this file says.
DO $$
BEGIN
  IF has_function_privilege('anon', 'treasury.budget_axis_source_counts()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'treasury.budget_axis_source_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'treasury.budget_axis_source_counts() is executable by anon or authenticated';
  END IF;
  IF NOT has_function_privilege('service_role', 'treasury.budget_axis_source_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'treasury.budget_axis_source_counts() is not executable by service_role';
  END IF;
END
$$;

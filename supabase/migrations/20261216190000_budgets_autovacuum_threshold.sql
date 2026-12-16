-- Vacuum treasury.budgets after ~2% of it changes, not ~20%.
--
-- ── WHY ──────────────────────────────────────────────────────────────────────
--
-- Two functions count this table from an index instead of reading every row:
-- treasury.budget_source_counts() (20261216120000) and
-- treasury.budget_axis_source_counts() (20261216150000). An index-only scan still
-- visits every table page that is not marked all-visible, and every load and
-- stamp clears those marks. Only VACUUM sets them again.
--
-- Postgres's default trigger is 20% of the table changed: about 160k rows on
-- this ~802k-row table. Autovacuum had not run on it since stats were reset, and
-- on 2026-12-16 only 63% of its pages were all-visible. Measured that day, a
-- manual VACUUM took the two functions from 25 MB and 159 MB read from disk to
-- 7.4 MB and 24 KB.
--
-- ── WHAT ────────────────────────────────────────────────────────────────────
--
-- Both triggers drop to 2% (~16k rows):
--   autovacuum_vacuum_scale_factor         updated or deleted rows (stamps)
--   autovacuum_vacuum_insert_scale_factor  inserted rows (loads)
-- The base thresholds (50 and 1,000 rows) stay at their defaults.
--
-- Cost: autovacuum runs after most large loads and stamps. It runs in the
-- background, throttled by the server's vacuum cost limit, and never blocks
-- reads or writes. Each run reads the pages changed since the last one, plus an
-- index pass when enough dead rows have piled up, rather than the whole table.
--
-- Lock: ALTER TABLE ... SET (storage parameters) takes SHARE UPDATE EXCLUSIVE,
-- the same lock VACUUM takes. It does not block SELECT, INSERT, UPDATE or DELETE.
--
-- Undo: ALTER TABLE treasury.budgets RESET (autovacuum_vacuum_scale_factor,
--                                           autovacuum_vacuum_insert_scale_factor);

ALTER TABLE treasury.budgets SET (
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_insert_scale_factor = 0.02
);

DO $$
DECLARE v_opts text[];
BEGIN
  SELECT reloptions INTO v_opts FROM pg_class WHERE oid = 'treasury.budgets'::regclass;
  IF NOT (v_opts @> ARRAY['autovacuum_vacuum_scale_factor=0.02',
                          'autovacuum_vacuum_insert_scale_factor=0.02']) THEN
    RAISE EXCEPTION 'treasury.budgets autovacuum settings not applied: %', v_opts;
  END IF;
END
$$;

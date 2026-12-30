-- Two covering indexes, so four checks stop reading whole tables from disk.
--
-- ── THE PROBLEM (ev-cto decision 0038; measured 2026-12-30) ─────────────────
--
--   treasury.run_zero_baseline_tie_check()      5.8 GB a run, every day (pg_cron)
--   treasury.transaction_period_distortion()    3.0 GB a run  ┐ all three run by
--   treasury.transaction_absent_months()        2.4 GB a run  ├ generateFiscalPeriodFlags.mjs
--   treasury.transaction_year_in_progress()     2.2 GB a run  ┘
--
-- The first reads all of `budget_categories` (3.7 GB) to total the root rows. The other three read all of
-- `transactions` (2.5 GB) because no index holds `amount` beside (budget_id, payment_date).
--
-- ── THE INDEXES ─────────────────────────────────────────────────────────────
--
-- Expected sizes, from the bytes per row on a local copy of the shape: about 450 MB and 330 MB. With them,
-- the same GROUP BY queries plan as index-only scans locally. No function changes.
--
-- `idx_transaction_date` (72 MB, budget_id + payment_date) stays: it is smaller, and queries that need only
-- the dates still use it.
--
-- ⚠ BUILD THEM WITH `CREATE INDEX CONCURRENTLY` OUTSIDE THIS MIGRATION FIRST, so loads are not blocked;
-- CONCURRENTLY cannot run inside a migration's transaction. IF NOT EXISTS then records them here and builds
-- them on a fresh database. Same pattern as 20261113120000. Then VACUUM both tables, because an index-only
-- scan is only cheap on pages marked all-visible.

create index if not exists idx_transaction_date_amount
  on treasury.transactions (budget_id, payment_date) include (amount);

create index if not exists idx_category_roots
  on treasury.budget_categories (budget_id, name) include (amount)
  where parent_id is null;

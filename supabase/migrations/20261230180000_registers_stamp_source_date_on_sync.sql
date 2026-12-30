-- ════════════════════════════════════════════════════════════════════════════
-- Registers maintain their OWN as-of date: stamp `source_date` on every sync.
--
-- `20261230160000_register_source_dates.sql` gave 82 check- and payroll-register
-- rows an as-of date, and named this as the follow-up it did NOT do:
--
--     "⏭ FOLLOW-UP, NOT DONE HERE: the register loaders should stamp
--      `source_date` on every sync so a live register maintains its own as-of
--      date. Until then this one date decays by design."
--
-- The one date was **LA City Checkbook FY2027** — a fiscal year that CONTAINS
-- TODAY (2026-07-01 → 2027-07-01). It was stamped 2026-12-24, its last in-period
-- payment, which was true the day it was written and goes stale every week the
-- cron runs. A backfill cannot fix that; only the write path can.
--
-- ── ⭐ WHY THIS IS IN THE RPC AND NOT IN THE LOADERS ────────────────────────
--
-- "The loaders" is FIVE call sites, not one:
--
--     treasury_sync_transactions   supabase/functions/treasury-sync/index.ts
--                                  scripts/bulkLoadTransactions.js
--                                  scripts/bulkLoadXLSX.js
--                                  scripts/loadBloomingtonCheckbook.js
--     treasury_sync_salary_tree    supabase/functions/treasury-sync/index.ts
--
-- Stamping in JavaScript would mean four edits today and a silent omission the
-- next time someone writes a fifth caller — the same shape as the defect
-- `reference_source_url_gate` records, where the loader writes the budget and a
-- SEPARATE script writes the link, so a new fiscal year ships uncited. These two
-- RPCs are the one place every register write already passes through, and they
-- already recompute `total_budget` from the stored rows on every call. The as-of
-- date is the same kind of fact, derived the same way, so it belongs beside it.
--
-- ⚠ This fixes the DATE half only. A brand-new fiscal year still ships with
-- `source_url` NULL until `citeNonStatementSources.mjs` runs — that is the
-- separate, already-known gap, and it is not addressed here.
--
-- ── THE RULE — IDENTICAL TO THE BACKFILL, AND MEASURED TO BE SO ─────────────
--
-- ⭐ TRANSACTIONS: the LAST IN-PERIOD PAYMENT, derived from the rows and CLAMPED
-- to the declared fiscal period. Registers really do carry out-of-period
-- payments (West Hollywood FY2022-24 holds 5,791 of them), so a bare
-- `max(payment_date)` would publish a date outside the period the document
-- claims to cover.
--
-- ⭐ SALARIES: the PERIOD END. Payroll rows carry no per-row date — the figures
-- live in `budget_categories`, not `transactions` — so there is nothing to
-- derive from, and the honest answer is the end of the period the document
-- describes (`scripts/lib/acfrGfLoad.mjs`: "an honest period end, never a
-- fabricated issue date").
--
-- ⭐⭐ THAT THE RULE HERE MATCHES THE RULE THERE IS MEASURED, NOT ASSERTED. The
-- derivation below was run read-only against all 82 rows the backfill stamped,
-- BEFORE this migration was written:
--
--     rows_checked 82 · null fiscal_year_start_month 0
--     transactions rows resolving to nothing 0 · DISAGREES WITH LIVE **0**
--
-- So the first sync of each register re-derives exactly the date it already
-- carries. If a later edit breaks the derivation, that zero becomes non-zero and
-- published dates move — which is what `tests/registerAsOfDateOnSync.test.mjs`
-- is for.
--
-- ── ⛔ WHAT THIS DELIBERATELY REFUSES TO DO ─────────────────────────────────
--
-- ⛔ NO FUTURE DATE, AND NO FETCH DATE WEARING AN AS-OF LABEL. A salaries period
-- end lands in the FUTURE for a year still running (Bloomington's CY2026 ends
-- 2026-12-31). Clamping it to `current_date` would turn the field into a
-- retrieval timestamp — exactly the defect `Transparent Utah` carries today,
-- with `source_date = 2026-06-20` on FY2014 figures, and exactly what
-- `scripts/lib/inglewoodFiscalCalendar.mjs` was written about. So an in-progress
-- salaries year is left DATELESS: we have nothing to derive from, and saying
-- nothing beats asserting a month that has not happened. The year-in-progress
-- banner is what tells the reader the year is incomplete.
--     Transactions do not need that exception — a payment that has happened is
-- evidence — but the filter still refuses `payment_date > current_date` so a
-- publisher's data-entry typo cannot push the as-of date into the future.
-- (Measured: 0 future-dated payments across all 44 transaction registers today.)
--
-- ⛔ NEVER ERASE A DATE. `coalesce(derived, existing)` — if a sync resolves to
-- nothing (an empty page, a period with no payments in it, a year still
-- running), the row KEEPS the date it has. A sync that learns nothing must not
-- un-publish what is already there.
--     ⚠ The NULL `fiscal_year_start_month` branch is DEFENSIVE AND UNREACHABLE
-- from an existing row — `treasury.require_fiscal_year_start_month()` refuses
-- the write, because that column once DEFAULTED to 1 and silently asserted a
-- January fiscal year for 16,839 MA rows (PR #67). Found by trying to exercise
-- it in the dry run, where the trigger raised. The branch stays because the
-- INSERT path would reach it from a data_sources row with no month, and it
-- costs nothing.
--
-- ⛔⛔ THE STAMP IS NAME-SCOPED, BECAUSE THE BUDGET LOOKUP IS NOT. Both RPCs
-- resolve their target with `(municipality_id, fiscal_year, dataset_type)` and
-- NOT by `data_source`, so a source CAN reach a budget row belonging to another
-- family. This is not hypothetical: Los Angeles carries
-- `CA State Controller — Government Compensation in California` salaries rows
-- for FY2009–2016 under the SAME municipality and dataset_type as
-- `LA City Payroll`, and West Hollywood carries them for FY2009–2025.
--     Measured: today no `(municipality_id, fiscal_year, dataset_type)` key
-- holds more than one budget row, and `LA City Payroll` declares fiscal_years
-- {2021…2026}, clear of the GCC years — so nothing collides right now. The
-- `CASE WHEN b.data_source = v_ds.name` guard below makes it so nothing CAN:
-- if the row that comes back belongs to another family, its date is left alone.
--
-- ⚠ NOT FIXED HERE, AND NAMED SO IT IS NOT LOST: the same lookup still lets a
-- sync overwrite a foreign row's `total_budget`. That is pre-existing behaviour
-- and a bigger decision than a provenance field, so this migration does not
-- change it — it only declines to add a second wrong fact on top of it.
--
-- ⚠ CONVERGENCE, NOT ATOMICITY. `treasury_sync_transactions` is called ONCE PER
-- PAGE by the edge function, so mid-load the date reflects the pages loaded so
-- far and rises as the rest arrive. It is correct once the load finishes, which
-- is the same contract `total_budget` has had all along.
--
-- ⚠ Both functions are re-created WHOLE (`CREATE OR REPLACE` cannot patch), so
-- the bodies below are the live definitions as read from production, changed
-- only where marked. The PUBLIC-revokes at the end re-assert the ACL the
-- watchlist-#61 guard requires at or after every create.
--
-- ── ⭐ VERIFIED: BOTH RPCs CALLED FOR REAL, INSIDE BEGIN/ROLLBACK ───────────
-- Twelve probes, all green, and every one of the 6 RPC calls returned
-- status=success — which is itself asserted, because the FIRST attempt at this
-- dry run passed `triggered_by = 'dryrun'`, hit `sync_logs_triggered_by_check`,
-- and every call fell into its own EXCEPTION handler. Three probes "passed"
-- while NOTHING had run. ▶ A harness needs a probe that proves the thing under
-- test executed at all.
--
--   A  LA City Checkbook FY2027, date vandalised to 2020-01-01  -> 2026-12-24
--      re-derived, and total_budget unmoved at 5,711,618,307.59   ⭐ the decay
--   B  McKinney Check Register FY2026, date NULLed              -> 2026-08-28
--      (the eleven-month year: the clamp, not the fiscal-year end)
--   C  an in-progress row given a date by hand, synced again    -> KEPT it
--   D  McKinney Payroll Register FY2025, date NULLed            -> 2025-09-30
--   E  LA City Payroll synced at fy2015 REACHES LA's `CA State Controller`
--      row (asserted, so E2 is not vacuous) and leaves it DATELESS
--   F  LA City Payroll at fy2027 creates the row and refuses the future date
--   G  fleet-wide dateless-but-cited still 25,194
--
-- Production re-read after the rollback: all three dates intact, the dry run's
-- row gone, 25,194 unchanged, ACL unchanged.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1/2 · TRANSACTIONS ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.treasury_sync_transactions(
  p_data_source_id uuid, p_fiscal_year integer, p_vendors jsonb,
  p_transactions jsonb, p_row_count integer, p_triggered_by text DEFAULT 'manual'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'public'
 SET statement_timeout TO '120s'
AS $function$
DECLARE
  v_ds treasury.data_sources%ROWTYPE;
  v_budget_id uuid;
  v_sync_log_id uuid;
  v_start_ts timestamptz := clock_timestamp();
  v_inserted int := 0;
  v_skipped int := 0;
  v_vendor_count int := 0;
  v_total numeric := 0;
  -- ⭐ NEW: the declared fiscal period, and the as-of date derived inside it.
  v_fysm int;
  v_ps date;
  v_pe date;
  v_as_of date;
BEGIN
  SELECT * INTO v_ds FROM treasury.data_sources WHERE id = p_data_source_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Data source not found'); END IF;

  INSERT INTO treasury.sync_logs (data_source_id, status, triggered_by, sync_params)
  VALUES (p_data_source_id, 'running', p_triggered_by, jsonb_build_object('fiscal_year', p_fiscal_year))
  RETURNING id INTO v_sync_log_id;
  UPDATE treasury.data_sources SET sync_status = 'running' WHERE id = p_data_source_id;

  IF v_ds.column_mapping->>'source_row_id_column' IS NOT NULL
     AND p_row_count > 0
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_transactions) t
        WHERE t->>'rid' IS NOT NULL AND t->>'rid' <> '')
  THEN
    RAISE EXCEPTION
      'Refusing % FY%: the source declares source_row_id_column %, but all % row(s) in this batch arrived with no row id. Inserting them would bypass ON CONFLICT entirely (the dedup index is partial on source_row_id IS NOT NULL) and duplicate the dataset. Update the caller -- Socrata system fields are only returned with $select=:*,*.',
      v_ds.name, p_fiscal_year, v_ds.column_mapping->>'source_row_id_column', p_row_count;
  END IF;

  SELECT id INTO v_budget_id FROM treasury.budgets
  WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year AND dataset_type = v_ds.dataset_type;
  IF v_budget_id IS NULL THEN
    INSERT INTO treasury.budgets (municipality_id, fiscal_year, dataset_type, total_budget, data_source, hierarchy, fiscal_year_start_month)
    VALUES (v_ds.municipality_id, p_fiscal_year, v_ds.dataset_type, 0, v_ds.name, ARRAY['department','vendor'], v_ds.fiscal_year_start_month)
    RETURNING id INTO v_budget_id;
  END IF;

  -- ⭐ NEW: the period comes from the BUDGET ROW's own fiscal_year_start_month,
  -- not the data source's. They are the same on creation, but the budget's is
  -- what later corrections write to (`fixAcfrFiscalYearStartMonth.mjs`), and it
  -- is the value every reader of this row sees.
  SELECT fiscal_year_start_month INTO v_fysm FROM treasury.budgets WHERE id = v_budget_id;
  IF v_fysm IS NOT NULL THEN
    v_ps := CASE WHEN v_fysm = 1
                 THEN make_date(p_fiscal_year::int, 1, 1)
                 ELSE make_date((p_fiscal_year - 1)::int, v_fysm::int, 1) END;
    v_pe := (v_ps + interval '1 year')::date;
  END IF;

  INSERT INTO treasury.vendors (name, municipality_id)
  SELECT v->>'n', v_ds.municipality_id FROM jsonb_array_elements(p_vendors) v
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_vendor_count = ROW_COUNT;

  INSERT INTO treasury.transactions (budget_id, vendor_id, amount, description, payment_date, payment_method,
    invoice_number, fund, expense_category, department, program, link_key, source_row_id)
  SELECT v_budget_id,
    (SELECT id FROM treasury.vendors WHERE name = t->>'vn' AND municipality_id = v_ds.municipality_id LIMIT 1),
    (t->>'a')::numeric, t->>'d',
    CASE WHEN t->>'dt' IS NOT NULL AND t->>'dt' != '' THEN (t->>'dt')::date ELSE NULL END,
    t->>'pm', t->>'inv', t->>'f', t->>'ec', t->>'dept', t->>'prog', t->>'lk',
    t->>'rid'
  FROM jsonb_array_elements(p_transactions) t
  ON CONFLICT (budget_id, source_row_id) WHERE source_row_id IS NOT NULL
  DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  v_skipped := p_row_count - v_inserted;

  -- ⭐ NEW: the as-of date rides the SCAN THAT ALREADY HAPPENS. The total was
  -- always recomputed from the stored rows here; the filtered max is a second
  -- aggregate over the same pass, so this costs no extra read. ⚠ The project
  -- runs on a daily Disk IO budget — adding a separate query here would not be
  -- free, and that is why this is one statement and not two.
  SELECT COALESCE(SUM(amount), 0),
         MAX(payment_date) FILTER (
           WHERE v_ps IS NOT NULL
             AND payment_date >= v_ps
             AND payment_date <  v_pe
             AND payment_date <= current_date)
    INTO v_total, v_as_of
    FROM treasury.transactions WHERE budget_id = v_budget_id;

  -- ⭐ NEW: `source_date` beside `total_budget`. COALESCE never erases; the CASE
  -- never writes onto a row belonging to another family (see the header).
  UPDATE treasury.budgets b
     SET total_budget = v_total,
         source_date  = CASE WHEN b.data_source = v_ds.name
                             THEN COALESCE(v_as_of, b.source_date)
                             ELSE b.source_date END
   WHERE b.id = v_budget_id;

  UPDATE treasury.sync_logs SET
    completed_at = clock_timestamp(), duration_ms = EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000,
    status = 'success', rows_fetched = p_row_count, rows_inserted = v_inserted, rows_skipped = v_skipped
  WHERE id = v_sync_log_id;
  UPDATE treasury.data_sources SET
    sync_status = 'idle', last_synced_at = now(), last_error = NULL, rows_synced = rows_synced + v_inserted
  WHERE id = p_data_source_id;

  RETURN jsonb_build_object(
    'status', 'success', 'budget_id', v_budget_id,
    'rows_fetched', p_row_count, 'rows_inserted', v_inserted, 'rows_skipped', v_skipped,
    'vendors_added', v_vendor_count, 'total_budget', v_total,
    'source_date', v_as_of,
    'duration_ms', EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000
  );
EXCEPTION WHEN OTHERS THEN
  IF v_sync_log_id IS NOT NULL THEN
    UPDATE treasury.sync_logs SET completed_at = clock_timestamp(),
      duration_ms = EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000,
      status = 'error', error_message = SQLERRM WHERE id = v_sync_log_id;
  END IF;
  UPDATE treasury.data_sources SET sync_status = 'error', last_error = SQLERRM WHERE id = p_data_source_id;
  RETURN jsonb_build_object('error', SQLERRM, 'rows_fetched', p_row_count);
END;
$function$;

-- ── 2/2 · SALARIES ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.treasury_sync_salary_tree(
  p_data_source_id uuid, p_fiscal_year integer, p_total numeric, p_tree jsonb,
  p_row_count integer, p_triggered_by text DEFAULT 'manual'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'treasury', 'public'
 SET statement_timeout TO '120s'
AS $function$
DECLARE
  v_ds treasury.data_sources%ROWTYPE;
  v_budget_id uuid;
  v_sync_log_id uuid;
  v_start_ts timestamptz := clock_timestamp();
  v_sort_idx int := 0;
  v_inserted int := 0;
  v_row_count int;
  v_dept jsonb;
  v_title jsonb;
  v_dept_id uuid;
  v_title_id uuid;
  -- ⭐ NEW: the declared fiscal period end, used as the as-of date.
  v_fysm int;
  v_ps date;
  v_as_of date;
BEGIN
  SELECT * INTO v_ds FROM treasury.data_sources WHERE id = p_data_source_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Data source not found'); END IF;

  INSERT INTO treasury.sync_logs (data_source_id, status, triggered_by, sync_params)
  VALUES (p_data_source_id, 'running', p_triggered_by, jsonb_build_object('fiscal_year', p_fiscal_year))
  RETURNING id INTO v_sync_log_id;
  UPDATE treasury.data_sources SET sync_status = 'running' WHERE id = p_data_source_id;

  -- Get or create budget
  SELECT id INTO v_budget_id FROM treasury.budgets
  WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year AND dataset_type = 'salaries';

  IF v_budget_id IS NOT NULL THEN
    DELETE FROM treasury.budget_line_items WHERE category_id IN (SELECT id FROM treasury.budget_categories WHERE budget_id = v_budget_id);
    DELETE FROM treasury.budget_categories WHERE budget_id = v_budget_id;
  ELSE
    INSERT INTO treasury.budgets (municipality_id, fiscal_year, dataset_type, total_budget, data_source,
      hierarchy, fiscal_year_start_month)
    VALUES (v_ds.municipality_id, p_fiscal_year, 'salaries', p_total, v_ds.name,
      ARRAY['department','title'], v_ds.fiscal_year_start_month)
    RETURNING id INTO v_budget_id;
  END IF;

  -- ⭐ NEW: the period END is the as-of date — but ONLY once the period has
  -- ended. A year still running would otherwise publish a date in the future,
  -- and clamping it to today would make this field a fetch timestamp. Left NULL
  -- instead: an in-progress payroll year has no honest as-of date to give.
  SELECT fiscal_year_start_month INTO v_fysm FROM treasury.budgets WHERE id = v_budget_id;
  IF v_fysm IS NOT NULL THEN
    v_ps := CASE WHEN v_fysm = 1
                 THEN make_date(p_fiscal_year::int, 1, 1)
                 ELSE make_date((p_fiscal_year - 1)::int, v_fysm::int, 1) END;
    v_as_of := (v_ps + interval '1 year' - interval '1 day')::date;
    IF v_as_of > current_date THEN v_as_of := NULL; END IF;
  END IF;

  -- Insert tree: departments
  FOR v_dept IN SELECT * FROM jsonb_array_elements(p_tree) LOOP
    INSERT INTO treasury.budget_categories (budget_id, name, amount, percentage, depth, sort_order, item_count)
    VALUES (v_budget_id, v_dept->>'n', (v_dept->>'a')::numeric,
            CASE WHEN p_total > 0 THEN ((v_dept->>'a')::numeric / p_total) * 100 ELSE 0 END,
            0, v_sort_idx, jsonb_array_length(v_dept->'c'))
    RETURNING id INTO v_dept_id;
    v_sort_idx := v_sort_idx + 1;

    -- Titles under department
    FOR v_title IN SELECT * FROM jsonb_array_elements(v_dept->'c') LOOP
      INSERT INTO treasury.budget_categories (budget_id, parent_id, name, amount, percentage, depth, sort_order, item_count)
      VALUES (v_budget_id, v_dept_id, v_title->>'n', (v_title->>'a')::numeric,
              CASE WHEN (v_dept->>'a')::numeric > 0 THEN ((v_title->>'a')::numeric / (v_dept->>'a')::numeric) * 100 ELSE 0 END,
              1, v_sort_idx, jsonb_array_length(v_title->'i'))
      RETURNING id INTO v_title_id;
      v_sort_idx := v_sort_idx + 1;

      -- Line items (employees)
      INSERT INTO treasury.budget_line_items (category_id, description, approved_amount, actual_amount, base_pay, benefits, overtime, other)
      SELECT v_title_id, i->>'d', (i->>'a')::numeric, (i->>'a')::numeric,
             (i->>'b')::numeric, (i->>'bf')::numeric, (i->>'o')::numeric, (i->>'x')::numeric
      FROM jsonb_array_elements(v_title->'i') i;

      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      v_inserted := v_inserted + v_row_count;
    END LOOP;
  END LOOP;

  -- ⭐ NEW: `source_date` beside `total_budget`, same two rules as above —
  -- COALESCE never erases, and the CASE never writes onto another family's row.
  UPDATE treasury.budgets b
     SET total_budget = p_total,
         source_date  = CASE WHEN b.data_source = v_ds.name
                             THEN COALESCE(v_as_of, b.source_date)
                             ELSE b.source_date END
   WHERE b.id = v_budget_id;

  UPDATE treasury.sync_logs SET
    completed_at = clock_timestamp(), duration_ms = EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000,
    status = 'success', rows_fetched = p_row_count, rows_inserted = v_inserted
  WHERE id = v_sync_log_id;
  UPDATE treasury.data_sources SET
    sync_status = 'idle', last_synced_at = now(), last_error = NULL, rows_synced = rows_synced + v_inserted
  WHERE id = p_data_source_id;

  RETURN jsonb_build_object(
    'status', 'success', 'budget_id', v_budget_id,
    'rows_fetched', p_row_count, 'rows_inserted', v_inserted,
    'total_budget', p_total, 'source_date', v_as_of,
    'duration_ms', EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000
  );
EXCEPTION WHEN OTHERS THEN
  IF v_sync_log_id IS NOT NULL THEN
    UPDATE treasury.sync_logs SET completed_at = clock_timestamp(),
      duration_ms = EXTRACT(EPOCH FROM (clock_timestamp() - v_start_ts)) * 1000,
      status = 'error', error_message = SQLERRM WHERE id = v_sync_log_id;
  END IF;
  UPDATE treasury.data_sources SET sync_status = 'error', last_error = SQLERRM WHERE id = p_data_source_id;
  RETURN jsonb_build_object('error', SQLERRM, 'rows_fetched', p_row_count);
END;
$function$;

-- ── ACL ─────────────────────────────────────────────────────────────────────
-- ⚠ `CREATE OR REPLACE` PRESERVES the existing ACL, so these are re-assertions
-- rather than repairs — the live grant before this migration was already
-- {postgres, service_role} with anon/authenticated holding nothing. They are
-- here because the watchlist-#61 guard (`tests/definerFunctionGrants.test.mjs`)
-- requires a PUBLIC-revoke AT OR AFTER every create of a SECURITY DEFINER
-- function in an exposed schema, which closes the gap where a later migration
-- re-creates one FRESH and resets its ACL to PUBLIC.
REVOKE EXECUTE ON FUNCTION public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text) TO service_role;

-- ⛔⛔ READ THE PRIVILEGE BACK. A REVOKE THAT CANNOT REVOKE DOES NOT ERROR — it
-- emits "NOTICE: no privileges could be revoked" and SUCCEEDS, because only the
-- grantor or a superuser can take a grant back. Asserting on "it did not raise"
-- has already reported a security fix that did nothing. These functions are
-- owned by `postgres`, which is the grantor, so the revoke bites — and this
-- block proves it in the same transaction rather than trusting that.
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text)',
    'public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text)'
  ] loop
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'anon can still EXECUTE % after the revoke', v_fn;
    end if;
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'authenticated can still EXECUTE % after the revoke', v_fn;
    end if;
    if not has_function_privilege('service_role', v_fn, 'EXECUTE') then
      raise exception 'service_role LOST EXECUTE on % — the sync would stop', v_fn;
    end if;
  end loop;

  raise notice
    'registers now stamp their own as-of date on every sync: transactions from the last in-period payment, salaries from the period end once it has passed';
end $$;

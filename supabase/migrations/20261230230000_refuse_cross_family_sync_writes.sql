-- ════════════════════════════════════════════════════════════════════════════
-- Close the cross-family write: a sync may only touch its OWN family's budget.
--
-- `treasury_sync_transactions` and `treasury_sync_salary_tree` resolve their
-- target with `(municipality_id, fiscal_year, dataset_type)` and NOTHING ELSE.
-- `data_source` is not in the key. That is narrower than every other write path
-- in the schema — `treasury_sync_city_budget` adds fund_scope/basis,
-- `treasury_sync_budget_tree` adds period_label AND data_source — so these two
-- are the only writers that can land on another family's row and never notice.
--
-- ⛔⛔ AND THE SALARIES CASE IS NOT "A WRONG TOTAL". Before writing anything,
-- `treasury_sync_salary_tree` does this to whatever row it resolved:
--
--     DELETE FROM treasury.budget_line_items WHERE category_id IN (...)
--     DELETE FROM treasury.budget_categories WHERE budget_id = v_budget_id
--
-- — and then rebuilds the tree from its own `p_tree`. On a foreign row that is
-- not a mislabelled figure, it is the destruction of another publisher's whole
-- stored tree, replaced by this source's. ⚠ I described this hazard as
-- "overwrites total_budget" three times today. That was understated: measured
-- here, in a rolled-back dry run, an `LA City Payroll` sync at fiscal_year 2015
-- DELETED the categories of Los Angeles's `CA State Controller — Government
-- Compensation in California` row before this change.
--
-- ── WHAT CAN REACH WHAT, MEASURED 2026-12-30 ───────────────────────────────
-- Los Angeles carries GCC salaries rows for FY2009–2016 under the SAME
-- municipality and dataset_type as `LA City Payroll`; West Hollywood carries
-- them for FY2009–2025. Nothing collides TODAY only because of where the
-- declared years happen to fall:
--
--     source x declared fiscal year pairs ....... 78
--     resolve to their OWN row .................. 78
--     resolve to a FOREIGN row ................... 0
--     resolve to nothing (would INSERT) .......... 0
--     budget rows the join can see .............. 107   <- the non-zero control
--
-- ⚠ Those 107-minus-78 rows are exactly the ones a widened `fiscal_years`, a
-- renamed source, or a newly loaded back-year would expose. The safety is in
-- the DATA, and data moves. This puts it in the CODE.
--
-- ── THE CHANGE ─────────────────────────────────────────────────────────────
-- Resolve on `(municipality_id, fiscal_year, dataset_type, data_source)`. Then:
--
--   * own row found      -> behave exactly as before
--   * slot empty         -> INSERT, exactly as before
--   * slot held by ANOTHER family -> ⛔ RAISE, naming both sources
--
-- ⚠⚠ THE THIRD BRANCH IS WHY THIS IS NOT JUST "ADD data_source TO THE WHERE".
-- Adding the column alone would turn a foreign match into a MISS, and a miss
-- takes the INSERT branch — producing a SECOND budget row for the same
-- (municipality, year, dataset_type). That is the documented failure mode of
-- `treasury_sync_city_budget`, where omitted axis parameters silently minted
-- duplicates across 30,786 rows (PR #110). Refusing is the only branch that is
-- neither a silent overwrite nor a silent duplicate.
--
-- The refusal surfaces: both functions catch their own exceptions, so it lands
-- in `sync_logs` with status 'error', sets `data_sources.last_error`, and the
-- RPC returns `{"error": ...}` rather than `success`.
--
-- ⚠ THE `source_date` NAME-GUARD FROM #526 IS KEPT, AND IS NOW REDUNDANT BY
-- CONSTRUCTION — `b.data_source = v_ds.name` cannot be false once the lookup
-- enforces it. It stays because removing a lock while adding a better one is
-- how both end up missing, and because it costs one branch. It is NOT dead
-- configuration pretending to be load-bearing: it guards the same door from
-- inside the UPDATE, where a future change to the lookup cannot reach it.
--
-- ⭐ VERIFIED — both RPCs called for real inside BEGIN/ROLLBACK; see the PR.
--   * LA City Payroll at fy2015 now REFUSES, and the GCC row's category count
--     and total_budget are UNCHANGED afterwards (before: categories deleted)
--   * every one of the 78 declared source-year pairs still resolves to its own
--     row, so no declared sync changes behaviour
--   * a fresh year still INSERTs
-- ════════════════════════════════════════════════════════════════════════════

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
  v_fysm int;
  v_ps date;
  v_pe date;
  v_as_of date;
  v_squatter text;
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

  -- ⭐ NEW: resolve this source's OWN row. `data_source` is part of the key now.
  SELECT id INTO v_budget_id FROM treasury.budgets
  WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year
    AND dataset_type = v_ds.dataset_type AND data_source = v_ds.name;

  IF v_budget_id IS NULL THEN
    -- ⛔⛔ NEW: is the slot held by ANOTHER family? Inserting beside it would
    -- mint a duplicate; overwriting it is what this migration exists to stop.
    SELECT data_source INTO v_squatter FROM treasury.budgets
    WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year
      AND dataset_type = v_ds.dataset_type
    LIMIT 1;
    IF v_squatter IS NOT NULL THEN
      RAISE EXCEPTION
        'Refusing % FY%: that (municipality, fiscal year, dataset_type) slot is '
        'held by %, a different data source. This RPC resolves its target '
        'WITHOUT data_source, so continuing would recompute another publisher''s '
        'total_budget under their label. Inserting beside it would create a '
        'duplicate budget for the same year. Decide which source owns this year '
        'before syncing it.',
        v_ds.name, p_fiscal_year, v_squatter;
    END IF;

    INSERT INTO treasury.budgets (municipality_id, fiscal_year, dataset_type, total_budget, data_source, hierarchy, fiscal_year_start_month)
    VALUES (v_ds.municipality_id, p_fiscal_year, v_ds.dataset_type, 0, v_ds.name, ARRAY['department','vendor'], v_ds.fiscal_year_start_month)
    RETURNING id INTO v_budget_id;
  END IF;

  -- The period comes from the BUDGET ROW's own fiscal_year_start_month, which is
  -- what later corrections write to and what every reader of this row sees.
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

  -- The as-of date rides the scan that already happens (#526).
  SELECT COALESCE(SUM(amount), 0),
         MAX(payment_date) FILTER (
           WHERE v_ps IS NOT NULL
             AND payment_date >= v_ps
             AND payment_date <  v_pe
             AND payment_date <= current_date)
    INTO v_total, v_as_of
    FROM treasury.transactions WHERE budget_id = v_budget_id;

  -- ⚠ The name-guard from #526 is now redundant by construction — the lookup
  -- above already enforces it — and is KEPT deliberately. See the header.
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
  v_fysm int;
  v_ps date;
  v_as_of date;
  v_squatter text;
BEGIN
  SELECT * INTO v_ds FROM treasury.data_sources WHERE id = p_data_source_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Data source not found'); END IF;

  INSERT INTO treasury.sync_logs (data_source_id, status, triggered_by, sync_params)
  VALUES (p_data_source_id, 'running', p_triggered_by, jsonb_build_object('fiscal_year', p_fiscal_year))
  RETURNING id INTO v_sync_log_id;
  UPDATE treasury.data_sources SET sync_status = 'running' WHERE id = p_data_source_id;

  -- ⭐ NEW: resolve this source's OWN row. ⛔⛔ THIS ONE MATTERS MOST — the
  -- branch below DELETES the resolved row's categories and line items before
  -- rebuilding them, so landing on a foreign row destroys another publisher's
  -- stored tree, not merely its total.
  SELECT id INTO v_budget_id FROM treasury.budgets
  WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year
    AND dataset_type = 'salaries' AND data_source = v_ds.name;

  IF v_budget_id IS NOT NULL THEN
    DELETE FROM treasury.budget_line_items WHERE category_id IN (SELECT id FROM treasury.budget_categories WHERE budget_id = v_budget_id);
    DELETE FROM treasury.budget_categories WHERE budget_id = v_budget_id;
  ELSE
    SELECT data_source INTO v_squatter FROM treasury.budgets
    WHERE municipality_id = v_ds.municipality_id AND fiscal_year = p_fiscal_year
      AND dataset_type = 'salaries'
    LIMIT 1;
    IF v_squatter IS NOT NULL THEN
      RAISE EXCEPTION
        'Refusing % FY%: that (municipality, fiscal year, salaries) slot is held '
        'by %, a different data source. This RPC resolves its target WITHOUT '
        'data_source, so continuing would DELETE that publisher''s '
        'budget_categories and budget_line_items and rebuild them from this '
        'source''s tree. Inserting beside it would create a duplicate budget for '
        'the same year. Decide which source owns this year before syncing it.',
        v_ds.name, p_fiscal_year, v_squatter;
    END IF;

    INSERT INTO treasury.budgets (municipality_id, fiscal_year, dataset_type, total_budget, data_source,
      hierarchy, fiscal_year_start_month)
    VALUES (v_ds.municipality_id, p_fiscal_year, 'salaries', p_total, v_ds.name,
      ARRAY['department','title'], v_ds.fiscal_year_start_month)
    RETURNING id INTO v_budget_id;
  END IF;

  -- The period END is the as-of date, but only once the period has ended (#526).
  SELECT fiscal_year_start_month INTO v_fysm FROM treasury.budgets WHERE id = v_budget_id;
  IF v_fysm IS NOT NULL THEN
    v_ps := CASE WHEN v_fysm = 1
                 THEN make_date(p_fiscal_year::int, 1, 1)
                 ELSE make_date((p_fiscal_year - 1)::int, v_fysm::int, 1) END;
    v_as_of := (v_ps + interval '1 year' - interval '1 day')::date;
    IF v_as_of > current_date THEN v_as_of := NULL; END IF;
  END IF;

  FOR v_dept IN SELECT * FROM jsonb_array_elements(p_tree) LOOP
    INSERT INTO treasury.budget_categories (budget_id, name, amount, percentage, depth, sort_order, item_count)
    VALUES (v_budget_id, v_dept->>'n', (v_dept->>'a')::numeric,
            CASE WHEN p_total > 0 THEN ((v_dept->>'a')::numeric / p_total) * 100 ELSE 0 END,
            0, v_sort_idx, jsonb_array_length(v_dept->'c'))
    RETURNING id INTO v_dept_id;
    v_sort_idx := v_sort_idx + 1;

    FOR v_title IN SELECT * FROM jsonb_array_elements(v_dept->'c') LOOP
      INSERT INTO treasury.budget_categories (budget_id, parent_id, name, amount, percentage, depth, sort_order, item_count)
      VALUES (v_budget_id, v_dept_id, v_title->>'n', (v_title->>'a')::numeric,
              CASE WHEN (v_dept->>'a')::numeric > 0 THEN ((v_title->>'a')::numeric / (v_dept->>'a')::numeric) * 100 ELSE 0 END,
              1, v_sort_idx, jsonb_array_length(v_title->'i'))
      RETURNING id INTO v_title_id;
      v_sort_idx := v_sort_idx + 1;

      INSERT INTO treasury.budget_line_items (category_id, description, approved_amount, actual_amount, base_pay, benefits, overtime, other)
      SELECT v_title_id, i->>'d', (i->>'a')::numeric, (i->>'a')::numeric,
             (i->>'b')::numeric, (i->>'bf')::numeric, (i->>'o')::numeric, (i->>'x')::numeric
      FROM jsonb_array_elements(v_title->'i') i;

      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      v_inserted := v_inserted + v_row_count;
    END LOOP;
  END LOOP;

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

-- ⚠ Re-asserted after each create, as the watchlist-#61 guard requires.
REVOKE EXECUTE ON FUNCTION public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text) TO service_role;

do $$
declare
  v_rows int;
  v_fn text;
begin
  -- FENCE 1: ⛔ every declared source-year pair must still resolve to its OWN
  -- row. If this is not 78/78, some sync is about to start refusing, and that
  -- must be a decision rather than a surprise at 03:07.
  select count(*) into v_rows
    from (
      select ds.name as ds_name, ds.dataset_type, ds.municipality_id,
             unnest(coalesce(ds.fiscal_years, array[]::int[])) as fy
        from treasury.data_sources ds
       where ds.dataset_type in ('transactions','salaries') and ds.is_enabled
    ) w
    join treasury.budgets b
      on b.municipality_id = w.municipality_id and b.fiscal_year = w.fy
     and b.dataset_type = w.dataset_type
   where b.data_source is distinct from w.ds_name;
  if v_rows <> 0 then
    raise exception
      '% declared source-year pair(s) resolve to a FOREIGN budget row and would '
      'now refuse to sync. Measured 0 on 2026-12-30 — look before proceeding.', v_rows;
  end if;

  -- FENCE 2: the resolution really is name-scoped in the STORED bodies.
  foreach v_fn in array array['treasury_sync_transactions','treasury_sync_salary_tree'] loop
    select count(*) into v_rows from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn
       and p.prosrc like '%AND data_source = v_ds.name%';
    if v_rows <> 1 then
      raise exception '%: the budget lookup is not scoped by data_source', v_fn;
    end if;
  end loop;

  -- FENCE 3: ⛔ read the privileges back — a REVOKE that cannot revoke does not
  -- error, it emits a NOTICE and succeeds.
  foreach v_fn in array array[
    'public.treasury_sync_transactions(uuid, integer, jsonb, jsonb, integer, text)',
    'public.treasury_sync_salary_tree(uuid, integer, numeric, jsonb, integer, text)'
  ] loop
    if has_function_privilege('anon', v_fn, 'EXECUTE')
       or has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'anon/authenticated can still EXECUTE %', v_fn;
    end if;
    if not has_function_privilege('service_role', v_fn, 'EXECUTE') then
      raise exception 'service_role LOST EXECUTE on % — the sync would stop', v_fn;
    end if;
  end loop;

  raise notice
    'cross-family writes refused: both sync RPCs now resolve on (municipality, fiscal_year, dataset_type, data_source)';
end $$;

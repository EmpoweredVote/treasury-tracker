-- ════════════════════════════════════════════════════════════════════════════
-- Transparent Utah: replace a FETCH TIMESTAMP with a real as-of date.
--
-- ⛔ THE DEFECT. All 539 Transparent Utah rows carry `source_date = 2026-06-20`
-- — the day the rollup ran. FY2014 figures claim to be current as of mid-2026.
-- It is not a stale date, it is the WRONG KIND of date: a fetch timestamp
-- answers "when did we look", and `source_date` claims "what is this figure
-- current to". The loader made it unmissable:
--
--     const fetchDate = values['source-date'] || new Date().toISOString()...
--     p_source_date: fetchDate,          // both call sites
--
-- ── WHAT IT SHOULD BE ──────────────────────────────────────────────────────
-- These rows are PUBLISHED ACTUALS (`derivation = 'published'`) rolled up from
-- the state's transaction database, one row per (entity, fiscal year, type).
-- A published actual for a closed year is current to the END OF THAT YEAR.
--
-- ⚠ AND UTAH NEEDS TWO ANSWERS, NOT ONE. The source carries both calendars,
-- which is why `utahMonthFor` exists:
--
--     10 cities    fiscal_year_start_month 7   July–June (Utah Code § 10-6-105)
--      5 counties  fiscal_year_start_month 1   calendar  (§ 17-36-3.5)
--
-- so FY2024 ends 2024-06-30 for Provo and 2024-12-31 for Utah County. A single
-- constant would be wrong for 10 of the 15 entities. The derivation below is
-- the one PR #526 put in `treasury_sync_salary_tree`, so the RPC, the loaders
-- and this migration cannot drift:
--
--     start = fysm = 1 ? Jan 1 of FY : month fysm of FY-1
--     end   = start + 1 year - 1 day
--
-- ⚠ PERIOD END IS THE RULE FOR PUBLISHED ACTUALS, NOT FOR EVERY ROW. Measured
-- over a 1% sample of the dated fleet (2026-12-30): salaries 111 of 111 use
-- period end; operating and revenue use it in only ~6%, the rest citing a
-- document or dataset date. This migration is scoped to ONE family that is
-- actuals throughout — it does not generalise, and it must not be widened
-- without measuring the family it would be widened to.
--
-- ⛔ NOTHING HERE TOUCHES BIGQUERY. The correction is derived entirely from
-- columns already stored (`fiscal_year`, `fiscal_year_start_month`). Utah's
-- source is a public BigQuery dataset that bills per byte scanned and is NOT
-- partitioned, so every query is a full scan; a loop over (entity, FY, type)
-- cost ~$132 in one day on 2026-06-19 and the loader was rebuilt around a
-- single ~$0.29 rollup scan with a manual confirm gate. See
-- docs/utah-bigquery-access.md. No source read is needed to fix a date we
-- wrote ourselves.
--
-- ── WHAT ELSE IS LEFT ALONE ────────────────────────────────────────────────
-- `Utah State ACFR — ...` is a DIFFERENT family (14 rows) and is not touched.
-- Several other families carry the same shape of defect — Minnesota OSA
-- (2026-06-27 across FY2012-2023), Ohio AOS (2026-06-25 across FY2016-2025),
-- CA State Controller, Iowa DOM, Michigan Treasury, NY OSC. They are NOT in
-- this migration; each needs its own measurement of what its date should mean.
--
-- ── IDEMPOTENT ──────────────────────────────────────────────────────────────
-- Scoped to rows that still hold the fetch timestamp, so re-running is a no-op
-- and a date corrected by hand later is never overwritten.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_source  constant text := 'Transparent Utah';
  v_fetched constant date := date '2026-06-20';
  v_rows_before   int;
  v_stamped       int;
  v_updated       int;
  v_total_before  numeric;
  v_total_after   numeric;
  v_rows_after    int;
  v_bad           int;
begin
  select count(*), count(*) filter (where source_date = v_fetched), sum(total_budget)
    into v_rows_before, v_stamped, v_total_before
    from treasury.budgets where data_source = v_source;

  -- FENCE 1: the family is the one that was measured — 539 rows, and either all
  -- 539 still carrying the fetch timestamp (fresh) or none of them (re-run).
  if v_rows_before <> 539 then
    raise exception 'Transparent Utah holds % row(s), expected 539 — re-read this migration before trusting it',
      v_rows_before;
  end if;
  if v_stamped not in (0, 539) then
    raise exception 'Transparent Utah has % row(s) still stamped %, expected 539 (fresh) or 0 (already applied)',
      v_stamped, v_fetched;
  end if;

  -- FENCE 2: both calendars are present and are the two the statutes give. If a
  -- third ever appears, the derivation has not been established for it.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (fiscal_year_start_month is null or fiscal_year_start_month not in (1, 7));
  if v_bad <> 0 then
    raise exception '% Transparent Utah row(s) have a fiscal calendar other than 1 or 7', v_bad;
  end if;

  update treasury.budgets
     set source_date = (
           (case when fiscal_year_start_month = 1
                 then make_date(fiscal_year::int, 1, 1)
                 else make_date((fiscal_year - 1)::int, fiscal_year_start_month::int, 1) end)
           + interval '1 year' - interval '1 day')::date
   where data_source = v_source
     and source_date = v_fetched;
  get diagnostics v_updated = row_count;

  -- FENCE 3: every stamped row was corrected, and nothing else was touched.
  if v_updated <> v_stamped then
    raise exception 'updated % row(s), expected % — the UPDATE did not match the pre-image',
      v_updated, v_stamped;
  end if;

  select count(*), sum(total_budget) into v_rows_after, v_total_after
    from treasury.budgets where data_source = v_source;

  -- FENCE 4: ⛔ NO FIGURE MOVED. This writes one date column.
  if v_rows_after <> v_rows_before then
    raise exception 'Transparent Utah row count moved % -> %', v_rows_before, v_rows_after;
  end if;
  if v_total_after is distinct from v_total_before then
    raise exception 'Transparent Utah total moved % -> %', v_total_before, v_total_after;
  end if;

  -- FENCE 5: no row still holds the fetch timestamp, every row is its own
  -- period end, and none is in the future. ⚠ The database is UTC, which only
  -- makes the future check stricter.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (source_date is null
       or source_date > current_date
       or source_date <> ((case when fiscal_year_start_month = 1
                                then make_date(fiscal_year::int, 1, 1)
                                else make_date((fiscal_year - 1)::int, fiscal_year_start_month::int, 1) end)
                          + interval '1 year' - interval '1 day')::date);
  if v_bad <> 0 then
    raise exception '% Transparent Utah row(s) are undated, misdated, or dated in the future', v_bad;
  end if;

  -- FENCE 6: ⭐ the date now VARIES, which is the whole point. One date across
  -- 12 fiscal years and two calendars was the defect; a correction that left a
  -- single value would be the same defect wearing a different number.
  select count(distinct source_date) into v_bad
    from treasury.budgets where data_source = v_source;
  if v_bad < 20 then
    raise exception 'Transparent Utah has only % distinct source_date value(s); expected one per fiscal year per calendar',
      v_bad;
  end if;

  raise notice 'Transparent Utah as-of: % row(s) corrected, % distinct dates, total % unchanged',
    v_updated, v_bad, v_total_after;
end $$;

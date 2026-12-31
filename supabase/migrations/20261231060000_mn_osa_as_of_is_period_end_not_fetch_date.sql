-- ════════════════════════════════════════════════════════════════════════════
-- Minnesota OSA: replace a FETCH TIMESTAMP with a real as-of date.
--
-- ⛔ THE DEFECT, the same shape PR #535 fixed for Transparent Utah but 40x the
-- size. All 21,794 Minnesota OSA rows carry `source_date = 2026-06-27` — the day
-- the loader ran. FY2012 figures claim to be current as of mid-2026.
--
--     10,897 operating + 10,897 revenue | FY2012–2023 | 943 entities
--     every row cited, every row dated, ONE distinct date
--
-- A fetch timestamp answers "when did we look"; `source_date` claims "what is
-- this figure current to". Three writers default to today:
--
--     loadMNOSA.js:562       sourceDate = new Date()...   (options default)
--     loadMNOSA.js:639       values['source-date'] || new Date()...
--     loadMNOSABatch.js:127  sourceDate = new Date()...   (options default)
--
-- ── WHAT IT SHOULD BE, AND THE PRECEDENT THAT SETTLES IT ───────────────────
-- Each row already cites a YEAR-SPECIFIC WORKBOOK — `cired_<YY>_data.xlsx` for
-- cities, `cored_<YY>` / `county_<YY>` for counties — so the citation is per
-- year and only the date is not. These are final figures for a CLOSED calendar
-- year; they do not change after it ends.
--
-- ⭐ `Wisconsin DOR County and Municipal Revenues and Expenditures` is the exact
-- structural precedent, and it is already correct: a state agency's annual
-- report of local government revenues and expenditures, the same
-- operating+revenue pair, the same `fiscal_year_start_month = 1`, ~1,921
-- entities a year — and its `source_date` is the PERIOD END, measured exactly
-- equal for all five of its years (FY2020 2020-12-31 … FY2024 2024-12-31).
-- Nebraska APA does the same with 21 distinct dates across FY2001–2011.
--
-- ⚠ PERIOD END IS NOT A FLEET-WIDE RULE, AND THIS WAS CHECKED RATHER THAN
-- ASSUMED. Over a 1% sample of the dated fleet (2026-12-30): salaries 111 of
-- 111 use period end, but operating and revenue use it in only ~6% of rows —
-- most cite a document or dataset date. This family qualifies because it is a
-- final annual report of a closed calendar year, like Wisconsin's, not because
-- the previous two migrations happened to land on period end.
--
-- Minnesota runs the calendar year by statute — Minn. Stat. § 471.696 for
-- cities and towns, and the OSA County Finances Report is published "For the
-- Year Ended December 31" (PR #63) — so every row's period end is 31 December
-- of its own fiscal year. Unlike Utah there is only ONE calendar here, and
-- FENCE 2 refuses if that ever stops being true.
--
-- ── WHAT IS LEFT ALONE ─────────────────────────────────────────────────────
-- Still carrying the same defect, each needing its own measurement of what its
-- date should mean: Ohio AOS (2026-06-25 across FY2016-2025), CA State
-- Controller, Iowa DOM, Michigan Treasury, NY OSC.
--
-- ── IDEMPOTENT ──────────────────────────────────────────────────────────────
-- Scoped to rows that still hold the fetch timestamp, so re-running is a no-op
-- and a date corrected by hand later is never overwritten.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_source  constant text := 'Minnesota Office of the State Auditor City/County Finances Report';
  v_fetched constant date := date '2026-06-27';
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

  -- FENCE 1: the family is the one that was measured.
  if v_rows_before <> 21794 then
    raise exception 'Minnesota OSA holds % row(s), expected 21794 — re-read this migration before trusting it',
      v_rows_before;
  end if;
  if v_stamped not in (0, 21794) then
    raise exception 'Minnesota OSA has % row(s) still stamped %, expected 21794 (fresh) or 0 (already applied)',
      v_stamped, v_fetched;
  end if;

  -- FENCE 2: ONE calendar, and it is January. Minnesota is calendar-year by
  -- statute; if a row ever arrives on another calendar, 31 December stops being
  -- its period end and this derivation is not established for it.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (fiscal_year_start_month is null or fiscal_year_start_month <> 1);
  if v_bad <> 0 then
    raise exception '% Minnesota OSA row(s) are not on the January calendar', v_bad;
  end if;

  update treasury.budgets
     set source_date = make_date(fiscal_year::int, 12, 31)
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

  -- FENCE 4: ⛔ NO FIGURE MOVED. This writes one date column. 21,794 rows is
  -- the largest date correction yet, so the control matters more, not less.
  if v_rows_after <> v_rows_before then
    raise exception 'Minnesota OSA row count moved % -> %', v_rows_before, v_rows_after;
  end if;
  if v_total_after is distinct from v_total_before then
    raise exception 'Minnesota OSA total moved % -> %', v_total_before, v_total_after;
  end if;

  -- FENCE 5: no row still holds the fetch timestamp, every row is 31 December
  -- of its OWN fiscal year, and none is in the future. ⚠ The database is UTC,
  -- which only makes the future check stricter.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (source_date is null
       or source_date > current_date
       or source_date <> make_date(fiscal_year::int, 12, 31));
  if v_bad <> 0 then
    raise exception '% Minnesota OSA row(s) are undated, misdated, or dated in the future', v_bad;
  end if;

  -- FENCE 6: ⭐ the date now VARIES — one per fiscal year, FY2012–2023. A
  -- correction that left a single value would be the same defect wearing a
  -- different number.
  select count(distinct source_date) into v_bad
    from treasury.budgets where data_source = v_source;
  if v_bad < 12 then
    raise exception 'Minnesota OSA has only % distinct source_date value(s); expected one per fiscal year',
      v_bad;
  end if;

  raise notice 'Minnesota OSA as-of: % row(s) corrected, % distinct dates, total % unchanged',
    v_updated, v_bad, v_total_after;
end $$;

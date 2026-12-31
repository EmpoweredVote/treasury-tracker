-- ════════════════════════════════════════════════════════════════════════════
-- Ohio AOS: replace THREE FETCH TIMESTAMPS with real as-of dates.
--
-- ⛔ THE DEFECT, the same shape as PR #535 (Utah) and PR #536 (Minnesota). All
-- 6,616 Ohio Auditor of State rows carry the day a loader ran:
--
--     2026-06-25   6,574 rows   the bulk load, FY2016–2025, 340 entities
--     2026-08-29       2 rows   one entity-year topped up
--     2026-11-03      40 rows   four entities topped up
--
--     3,297 operating + 3,297 revenue + the 22 top-ups | FY2016–2025 | 341 entities
--     every row cited, every row dated, THREE distinct dates for TEN fiscal years
--
-- So FY2016 figures claim to be current as of mid-2026. Three writers defaulted
-- to today:
--
--     loadOhioAOS.js:610        sourceDate = new Date()...   (importCity default)
--     loadOhioAOS.js:673        values['source-date'] || new Date()...
--     loadOhioAOSBatch.js:166   sourceDate = new Date()...   (options default)
--
-- ── WHAT IT SHOULD BE ───────────────────────────────────────────────────────
-- The END OF THE PERIOD THE FIGURE COVERS. Each row already cites a
-- year-specific workbook — `City_2024_GAAP_Summarized.XLSX`,
-- `County_2024_CASH_Summarized.XLSX` and four more per year — so the citation
-- was already per year and only the date was not. Every row is
-- `basis = 'actual'`: a closed year's final figures, which do not change after
-- the year ends.
--
-- ⭐⭐ AND THIS TIME THE CONVENTION WAS MEASURED ACROSS THE WHOLE FLEET, not
-- argued from one structural twin. Over every dated operating/revenue row with
-- `basis = 'actual'`, a known calendar and a fiscal year through 2025
-- (670,624 rows, measured 2026-12-31):
--
--     73,416 sit exactly on their own period end
--    597,208 carry a date in 2026
--          0 are ANYTHING ELSE
--
-- There is no third convention. The 597,208 are 1,602 families sharing only
-- THIRTY distinct dates between 2026-06-14 and 2026-12-03, on fiscal years back
-- to 1995 — thirty load days, not thirty publication dates. ⚠ This CORRECTS the
-- note in PR #536 that "operating and revenue use period end in only ~6% of
-- rows, most citing a document or dataset date": that 6% was measuring how much
-- of the fleet had been FIXED, not a rival convention. Period end is the only
-- as-of rule this fleet has ever used on purpose.
--
-- ── ⚠⚠ TWO CALENDARS, AND THE EXCEPTION IS A REAL CITY ──────────────────────
-- Ohio Rev. Code § 9.34 puts every political subdivision on the calendar year
-- EXCEPT school districts and the CITY OF CINCINNATI, which runs July–June.
-- Cincinnati is in this data: 20 rows, FY2016–2025. Dating the family flat at
-- 31 December would be right 6,596 times and WRONG on Ohio's third-largest
-- city, so the derivation reads each row's own `fiscal_year_start_month`:
--
--     month 1  → 31 December of the fiscal year        6,596 rows
--     month 7  → 30 June of the fiscal year               20 rows  (Cincinnati)
--
-- FENCE 2 refuses if a third calendar ever appears, and FENCE 6 proves the
-- Cincinnati rows really did take June and not December.
--
-- ── WHAT IS LEFT ALONE ──────────────────────────────────────────────────────
-- The same defect, now known to be ~597K rows across ~1,600 families and not
-- the six I had recorded. Named so far: CA State Controller, Iowa DOM, Michigan
-- Treasury F-65, NY OSC, Virginia APA Comparative Report, Georgia DCA, Florida
-- DFS, Pennsylvania DCED, Indiana Gateway. Each still needs its own calendar
-- evidence before its dates can be derived.
--
-- ── IDEMPOTENT ──────────────────────────────────────────────────────────────
-- Scoped to rows that still hold one of the three fetch timestamps, so
-- re-running is a no-op and a date corrected by hand later is never overwritten.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_source  constant text := 'Ohio Auditor of State Summarized Annual Financial Reports';
  v_fetched constant date[] := array[date '2026-06-25', date '2026-08-29', date '2026-11-03'];
  v_rows_before   int;
  v_stamped       int;
  v_updated       int;
  v_total_before  numeric;
  v_total_after   numeric;
  v_rows_after    int;
  v_bad           int;
  v_june          int;
begin
  select count(*), count(*) filter (where source_date = any (v_fetched)), sum(total_budget)
    into v_rows_before, v_stamped, v_total_before
    from treasury.budgets where data_source = v_source;

  -- FENCE 1: the family is the one that was measured.
  if v_rows_before <> 6616 then
    raise exception 'Ohio AOS holds % row(s), expected 6616 — re-read this migration before trusting it',
      v_rows_before;
  end if;
  if v_stamped not in (0, 6616) then
    raise exception 'Ohio AOS has % row(s) still stamped a fetch date, expected 6616 (fresh) or 0 (already applied)',
      v_stamped;
  end if;

  -- FENCE 2: ⚠⚠ EXACTLY TWO CALENDARS, and the July one is Cincinnati alone.
  -- § 9.34 establishes these two and nothing else. A third would mean a row
  -- whose period end this derivation has no authority to state.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (fiscal_year_start_month is null or fiscal_year_start_month not in (1, 7));
  if v_bad <> 0 then
    raise exception '% Ohio AOS row(s) are on neither the January nor the July calendar', v_bad;
  end if;

  select count(*) into v_bad
    from treasury.budgets b
    join treasury.municipalities m on m.id = b.municipality_id
   where b.data_source = v_source
     and b.fiscal_year_start_month = 7
     and m.name <> 'Cincinnati';
  if v_bad <> 0 then
    raise exception '% Ohio AOS row(s) claim the July calendar but are not Cincinnati — § 9.34 names only Cincinnati',
      v_bad;
  end if;

  update treasury.budgets
     set source_date = (
           (case when fiscal_year_start_month = 1
                 then make_date(fiscal_year::int, 1, 1)
                 else make_date((fiscal_year - 1)::int, fiscal_year_start_month::int, 1) end)
           + interval '1 year' - interval '1 day')::date
   where data_source = v_source
     and source_date = any (v_fetched);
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
    raise exception 'Ohio AOS row count moved % -> %', v_rows_before, v_rows_after;
  end if;
  if v_total_after is distinct from v_total_before then
    raise exception 'Ohio AOS total moved % -> %', v_total_before, v_total_after;
  end if;

  -- FENCE 5: no row still holds a fetch timestamp, every row sits on the end of
  -- ITS OWN period, and none is in the future. ⚠ The database is UTC, which
  -- only makes the future check stricter.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (source_date is null
       or source_date > current_date
       or source_date <> (
            (case when fiscal_year_start_month = 1
                  then make_date(fiscal_year::int, 1, 1)
                  else make_date((fiscal_year - 1)::int, fiscal_year_start_month::int, 1) end)
            + interval '1 year' - interval '1 day')::date);
  if v_bad <> 0 then
    raise exception '% Ohio AOS row(s) are undated, misdated, or dated in the future', v_bad;
  end if;

  -- FENCE 6: ⭐⭐ THE EXCEPTION SURVIVED, AS A PAIR OF CONTROLS. Cincinnati's 20
  -- rows must land on 30 June — and no calendar-year row may. A derivation
  -- flattened to 31 December passes nothing here, and so does one flattened to
  -- 30 June.
  select count(*) into v_june
    from treasury.budgets
   where data_source = v_source
     and fiscal_year_start_month = 7
     and extract(month from source_date) = 6
     and extract(day from source_date) = 30;
  if v_june <> 20 then
    raise exception 'expected Cincinnati''s 20 row(s) dated 30 June, found %', v_june;
  end if;

  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and fiscal_year_start_month = 1
     and (extract(month from source_date) <> 12 or extract(day from source_date) <> 31);
  if v_bad <> 0 then
    raise exception '% calendar-year Ohio AOS row(s) are not dated 31 December', v_bad;
  end if;

  -- FENCE 7: ⭐ the date now VARIES — ten fiscal years on two calendars is 20
  -- values. A correction that left one date per calendar, or one date overall,
  -- would be the same defect wearing a different number.
  select count(distinct source_date) into v_bad
    from treasury.budgets where data_source = v_source;
  if v_bad < 20 then
    raise exception 'Ohio AOS has only % distinct source_date value(s); expected one per fiscal year per calendar',
      v_bad;
  end if;

  raise notice 'Ohio AOS as-of: % row(s) corrected, % distinct dates (% Cincinnati on 30 June), total % unchanged',
    v_updated, v_bad, v_june, v_total_after;
end $$;

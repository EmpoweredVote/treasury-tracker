-- ════════════════════════════════════════════════════════════════════════════
-- Give the 8,165 CA Government Compensation rows their AS-OF DATE.
--
-- These rows are CITED but DATELESS: every one carries a `source_url`
-- (https://gcc.sco.ca.gov/RawExport/<year>_City.zip) and NOT ONE carries a
-- `source_date`, so the page renders a source chip with no "as of" beside it.
-- Measured on production 2026-12-30: 8,165 rows / 17 years (2009–2025) /
-- 483 municipalities / 0 linkless / 0 dated. It is the largest single slice of
-- the fleet-wide 25,194 cited-but-dateless rows.
--
-- ⚠ `dateless` is REPORTED by verifyProvenanceGate.mjs, not ratcheted
-- (`toBaseline` records only {unregisteredRows, linkless}), so nothing was red.
-- The defect is on the page, not in the gate.
--
-- ── WHAT DATE, AND WHY NOT THE ONE THAT WOULD BE EASY ──────────────────────
--
-- ⛔ NOT the date the file was fetched. `Transparent Utah` carries exactly that
-- mistake — `source_date = 2026-06-20` on its FY2014 figures, the day somebody
-- ran the loader — and it is still wrong. A fetch timestamp answers "when did we
-- look", which is not what an as-of date claims.
--
-- ✅ THE PERIOD END, which is the convention the fleet already keeps. Measured
-- over every salaries row that carries a date today:
--
--     Bloomington Annual Compensation   fysm 1    24 years, all N-12-31
--     LA City Payroll                   fysm 7    10 years, all N-06-30
--     McKinney Payroll Register         fysm 10    4 years, all N-09-30
--
-- Bloomington is the exact precedent: the same `fiscal_year_start_month = 1`,
-- the same calendar-year compensation shape, already dated N-12-31. GCC is
-- W-2-based CALENDAR-year compensation (that is why its fysm is 1, PR #61), so
-- the figures for year N are complete as of 31 December N.
--
-- This is also the rule PR #526 taught the salaries RPC: as-of = period end,
-- and NULL rather than a guess while a period is still running. All 17 GCC
-- years are closed — the newest is 2025 — so all 17 get a date and FENCE 4
-- refuses any that would land in the future.
--
-- ── IDEMPOTENT ──────────────────────────────────────────────────────────────
-- The UPDATE is scoped `WHERE source_date IS NULL`, so it never overwrites a
-- date somebody later corrects by hand, and re-running this file is a no-op
-- that still proves the end state. FENCE 1 accepts only the measured 8,165 or
-- 0 (already applied); any other number means the family changed shape since it
-- was measured, and this file should be re-read before it is trusted.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_source constant text :=
    'CA State Controller — Government Compensation in California (publicpay.ca.gov)';
  v_dateless_before int;
  v_updated         int;
  v_total_before    numeric;
  v_total_after     numeric;
  v_rows_before     int;
  v_rows_after      int;
  v_bad             int;
begin
  select count(*), count(*) filter (where source_date is null), sum(total_budget)
    into v_rows_before, v_dateless_before, v_total_before
    from treasury.budgets where data_source = v_source;

  -- FENCE 1: the family is the one that was measured.
  if v_rows_before <> 8165 then
    raise exception 'CA GCC family holds % row(s), expected 8165 — re-read this migration before trusting it',
      v_rows_before;
  end if;
  if v_dateless_before not in (0, 8165) then
    raise exception 'CA GCC family has % dateless row(s), expected 8165 (fresh) or 0 (already applied)',
      v_dateless_before;
  end if;

  -- ⚠ The whole family is one shape — 0 rows with fiscal_year_start_month <> 1
  -- (measured 2026-12-30). If that ever stops being true, December 31 stops
  -- being the period end and this derivation is wrong for the odd rows.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source and fiscal_year_start_month <> 1;
  if v_bad <> 0 then
    raise exception '% CA GCC row(s) are not calendar-year; Dec 31 is not their period end', v_bad;
  end if;

  update treasury.budgets
     set source_date = make_date(fiscal_year::int, 12, 31)
   where data_source = v_source
     and source_date is null;
  get diagnostics v_updated = row_count;

  -- FENCE 2: every dateless row was dated, and nothing else was touched.
  if v_updated <> v_dateless_before then
    raise exception 'updated % row(s), expected % — the UPDATE did not match the pre-image',
      v_updated, v_dateless_before;
  end if;

  select count(*), sum(total_budget) into v_rows_after, v_total_after
    from treasury.budgets where data_source = v_source;

  -- FENCE 3: ⛔ NO FIGURE MOVED. This migration writes one date column; if the
  -- family total or its row count moves, something else ran.
  if v_rows_after <> v_rows_before then
    raise exception 'CA GCC row count moved % -> %', v_rows_before, v_rows_after;
  end if;
  if v_total_after is distinct from v_total_before then
    raise exception 'CA GCC total moved % -> %', v_total_before, v_total_after;
  end if;

  -- FENCE 4: every date is 31 December of its OWN fiscal year, none is NULL,
  -- and none is in the future. ⚠ The database is UTC, so `current_date` can be
  -- tomorrow's date by Pacific time — that only makes this check stricter.
  select count(*) into v_bad
    from treasury.budgets
   where data_source = v_source
     and (source_date is null
       or source_date <> make_date(fiscal_year::int, 12, 31)
       or source_date > current_date);
  if v_bad <> 0 then
    raise exception '% CA GCC row(s) are undated, misdated, or dated in the future', v_bad;
  end if;

  raise notice 'CA GCC as-of dates: % row(s) dated, % total rows, family total % unchanged',
    v_updated, v_rows_after, v_total_after;
end $$;

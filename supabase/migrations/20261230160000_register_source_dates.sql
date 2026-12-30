-- ════════════════════════════════════════════════════════════════════════════
-- Check registers and payroll registers: give the source chip an AS-OF DATE.
--
-- 82 rows — 44 transaction registers and 38 payroll/compensation rows — carry a
-- `source_url` and a NULL `source_date`, so their chip renders the publisher's
-- name and link with no indication of what period the figures describe.
--
-- ⚠⚠ THE CHIP DOES RENDER. An earlier reading of this said these rows show no
-- source chip at all, citing a "three-field requirement". That is WRONG and was
-- checked both ways before this migration was written:
--   * `src/components/federal/SourceChip.tsx` takes `fetchDate` as OPTIONAL and
--     renders the pill without it, omitting only the "· as of <date>" clause.
--   * the live API returns `data_source_info` for a null-date row —
--     {"displayName":"McKinney Check Register FY2025", "url":"…ADID=2752",
--      "fetchedAt":null}
-- So this fixes a MISSING AS-OF DATE, not a missing chip. Saying otherwise
-- oversells the defect, and an oversold defect is how a cheap fix gets
-- prioritised over a real one.
--
-- ── THE RULE, AND WHY IT IS NOT THE FISCAL-YEAR END ─────────────────────────
--
-- ⭐ TRANSACTIONS: the LAST IN-PERIOD PAYMENT. Derived from the rows
-- themselves, then CLAMPED to the declared fiscal period.
--
-- ⚠⚠ THE CLAMP IS NOT DECORATION — registers really do carry out-of-period
-- payments, and a bare `max(payment_date)` would publish a date outside the
-- period the document claims to cover:
--     West Hollywood FY2022-24   max 2024-10-25  ->  clamped 2024-06-28  (5,791 out-of-period rows)
--     West Hollywood FY2025-26   max 2026-10-09  ->  clamped 2026-06-30  (6,393)
--     West Hollywood FY2016-17   max 2017-07-07  ->  clamped 2017-06-30  (1,629)
-- That out-of-period condition is already known and surfaced by
-- `treasury.transaction_period_distortion` — this migration must not restate it
-- as an as-of date.
--
-- ⚠ Equally, the fiscal-year end would be a CLAIM rather than a reading.
-- McKinney FY2026 is an ELEVEN-MONTH year — its register runs 2025-10-03 to
-- 2026-08-28 and September 2026 is absent, which TT already flags. Stamping
-- 2026-09-30 would assert a month the data does not contain, and would
-- contradict a banner the same row is showing. Derived-and-clamped gives
-- 2026-08-28, which is both true and self-correcting.
--
-- ⭐ SALARIES: the PERIOD END. Payroll and compensation rows carry no per-row
-- date — the figures live in `budget_categories`, not `transactions` — so there
-- is nothing to derive from and the honest answer is the end of the period the
-- document describes. That is the convention `scripts/lib/acfrGfLoad.mjs`
-- states: "an honest period end, never a fabricated issue date".
--
-- ⛔ NOT THE FETCH DATE. `Transparent Utah` salaries rows carry
-- `source_date = 2026-06-20` on FY2014 figures — a retrieval timestamp sitting
-- in a field the UI renders as "as of". That is the defect
-- `scripts/lib/inglewoodFiscalCalendar.mjs` was written about, and it is not
-- repeated here. (Those rows are out of scope and still wrong.)
--
-- ── THIS SETS A CONVENTION; NOTHING PRECEDED IT ─────────────────────────────
-- Measured before writing: ZERO rows with `dataset_type = 'transactions'`
-- carried a `source_date` anywhere in TT. There was no precedent to follow, so
-- the rule above is chosen rather than inherited, and it is written down here
-- because the next register loaded will need it.
--
-- ⚠⚠ ONE ROW WILL GO STALE, AND IT IS NAMED: LA City Checkbook FY2027. Its
-- period (2026-07-01 → 2027-07-01) contains today, so it is still growing and
-- its as-of date is true at the moment of writing and no longer. The row
-- already carries the YEAR-IN-PROGRESS banner (20261228120000), which is what
-- tells a reader the year is incomplete. ⏭ FOLLOW-UP, NOT DONE HERE: the
-- register loaders should stamp `source_date` on every sync so a live register
-- maintains its own as-of date. Until then this one date decays by design.
--
-- ⚠ SCOPE IS THE NAMED SLICE ONLY. Fleet-wide, 25,276 rows carry a URL with no
-- date (revenue 8,492 · operating 8,485 · salaries 8,203 · federal_agency 52 ·
-- transactions 44). This migration deliberately touches 82 of them and leaves
-- the rest, which want their own survey — 8,165 of the salaries figure is a
-- single family, CA's Government Compensation, whose calendar years make it the
-- obvious next piece.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_rows     bigint;
  v_stamped  bigint;
  v_expected constant bigint := 82;
  v_txn      constant bigint := 44;
  v_sal      constant bigint := 38;
  v_got      date;
begin
  -- The named families, and ONLY these. A LIKE pattern that wandered would
  -- stamp a date on a row nobody measured.
  create temp table tgt(
    budget_id    uuid primary key,
    data_source  text not null,
    fiscal_year  int  not null,
    dataset_type text not null,
    period_start date not null,
    period_end   date not null,
    src_date     date
  ) on commit drop;

  insert into tgt(budget_id, data_source, fiscal_year, dataset_type,
                  period_start, period_end)
  select b.id, b.data_source, b.fiscal_year, b.dataset_type,
         ps.d, (ps.d + interval '1 year')::date
    from treasury.budgets b
    cross join lateral (
      select case when b.fiscal_year_start_month = 1
                  then make_date(b.fiscal_year::int, 1, 1)
                  else make_date((b.fiscal_year - 1)::int,
                                 b.fiscal_year_start_month::int, 1) end as d
    ) ps
   where b.source_url is not null
     and b.source_date is null
     and (
       (b.dataset_type = 'transactions' and (
            b.data_source like 'Frisco Check Register%'
         or b.data_source = 'LA City Checkbook'
         or b.data_source like 'McKinney Check Register%'
         or b.data_source like 'Plano Check Register%'
         or b.data_source like 'West Hollywood Demand Register%'))
       or
       (b.dataset_type = 'salaries' and (
            b.data_source = 'Bloomington Annual Compensation'
         or b.data_source = 'LA City Payroll'
         or b.data_source like 'McKinney Payroll Register%'))
     );

  -- FENCE 1: the slice is exactly the one that was measured.
  select count(*) into v_rows from tgt;
  if v_rows <> v_expected then
    raise exception 'tgt holds % row(s), expected % — the table moved', v_rows, v_expected;
  end if;
  select count(*) into v_rows from tgt where dataset_type = 'transactions';
  if v_rows <> v_txn then
    raise exception '% transaction row(s), expected %', v_rows, v_txn;
  end if;
  select count(*) into v_rows from tgt where dataset_type = 'salaries';
  if v_rows <> v_sal then
    raise exception '% salaries row(s), expected %', v_rows, v_sal;
  end if;

  -- TRANSACTIONS — last payment INSIDE the declared period.
  update tgt t
     set src_date = s.last_in_period
    from (
      select t2.budget_id,
             max(x.payment_date) filter (
               where x.payment_date >= t2.period_start
                 and x.payment_date <  t2.period_end) as last_in_period
        from tgt t2
        join treasury.transactions x on x.budget_id = t2.budget_id
       where t2.dataset_type = 'transactions'
       group by t2.budget_id
    ) s
   where s.budget_id = t.budget_id;

  -- SALARIES — the period end (no per-row date exists to derive from).
  update tgt t
     set src_date = (t.period_end - interval '1 day')::date
   where t.dataset_type = 'salaries';

  -- FENCE 2: every target resolved to a date.
  select count(*) into v_rows from tgt where src_date is null;
  if v_rows <> 0 then
    raise exception '% row(s) resolved to no as-of date', v_rows;
  end if;

  -- FENCE 3: ⛔ no as-of date may fall outside the period it describes. This is
  -- the clamp, re-proved rather than assumed.
  select count(*) into v_rows from tgt
   where src_date < period_start or src_date >= period_end;
  if v_rows <> 0 then
    raise exception '% as-of date(s) fall outside their own fiscal period', v_rows;
  end if;

  -- FENCE 4: ⛔ no as-of date in the future.
  select count(*) into v_rows from tgt where src_date > current_date;
  if v_rows <> 0 then
    raise exception '% as-of date(s) are in the future', v_rows;
  end if;

  -- FENCE 5: ⭐ PINNED SPOT-CHECKS. These four are the cases where the rule
  -- actually bites, so they are asserted by value — a future change to the
  -- derivation that quietly reverts to max(payment_date) or to the fiscal-year
  -- end fails HERE, with the row named.
  select src_date into v_got from tgt
   where data_source = 'McKinney Check Register FY2026';
  if v_got is distinct from date '2026-08-28' then
    raise exception 'McKinney FY2026 (eleven-month year) resolved to %, expected 2026-08-28', v_got;
  end if;
  select src_date into v_got from tgt
   where data_source = 'West Hollywood Demand Register FY2022-24';
  if v_got is distinct from date '2024-06-28' then
    raise exception 'WeHo FY2022-24 resolved to %, expected the clamped 2024-06-28 (max payment is 2024-10-25)', v_got;
  end if;
  select src_date into v_got from tgt
   where data_source = 'West Hollywood Demand Register FY2025-26';
  if v_got is distinct from date '2026-06-30' then
    raise exception 'WeHo FY2025-26 resolved to %, expected the clamped 2026-06-30 (max payment is 2026-10-09)', v_got;
  end if;
  select src_date into v_got from tgt
   where data_source = 'McKinney Payroll Register FY2025';
  if v_got is distinct from date '2025-09-30' then
    raise exception 'McKinney Payroll FY2025 resolved to %, expected the period end 2025-09-30', v_got;
  end if;

  -- ── the stamp ─────────────────────────────────────────────────────────────
  -- ⚠ source_url is NOT touched. These rows already have one; only the as-of
  -- date is being added.
  update treasury.budgets b
     set source_date = t.src_date
    from tgt t
   where b.id = t.budget_id
     and b.source_date is null;
  get diagnostics v_stamped = row_count;
  if v_stamped <> v_expected then
    raise exception 'stamped % row(s), expected %', v_stamped, v_expected;
  end if;

  -- FENCE 6: nothing in the named families is left dateless.
  select count(*) into v_rows
    from treasury.budgets b
   where b.source_url is not null and b.source_date is null
     and (b.data_source like 'Frisco Check Register%'
       or b.data_source = 'LA City Checkbook'
       or b.data_source like 'McKinney Check Register%'
       or b.data_source like 'Plano Check Register%'
       or b.data_source like 'West Hollywood Demand Register%'
       or b.data_source = 'Bloomington Annual Compensation'
       or b.data_source = 'LA City Payroll'
       or b.data_source like 'McKinney Payroll Register%');
  if v_rows <> 0 then
    raise exception '% row(s) in the named families are still dateless', v_rows;
  end if;

  -- FENCE 7: ⚠ BLAST RADIUS. The fleet-wide dateless-but-cited count must fall
  -- by EXACTLY 82. Anything else means this migration reached rows it was never
  -- shown, or something else moved while it ran.
  select count(*) into v_rows from treasury.budgets b
   where b.source_url is not null and b.source_date is null;
  if v_rows <> 25276 - v_expected then
    raise exception
      'fleet-wide dateless-but-cited is % after the stamp, expected % (25,276 - %)',
      v_rows, 25276 - v_expected, v_expected;
  end if;

  raise notice
    '% row(s) given an as-of date: % transaction register(s) from their last in-period payment, % payroll row(s) from their period end',
    v_stamped, v_txn, v_sal;
end $$;

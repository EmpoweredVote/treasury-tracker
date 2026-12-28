-- ──────────────────────────────────────────────────────────────────────────
-- 3. A FISCAL YEAR THAT HAS NOT FINISHED YET.
-- ──────────────────────────────────────────────────────────────────────────
--
-- The third period rule, beside `transaction_period_distortion` (money paid
-- outside its own file's period) and `transaction_absent_months` (a CLOSED
-- period with months nothing accounts for), both defined in
-- 20261111120000_transaction_period_facts.sql.
--
-- ⚠⚠⚠ THAT MIGRATION ARGUED AGAINST EXACTLY THIS, AND THE OBJECTION IS GOOD:
--
--     "⚠ ONLY CLOSED PERIODS. A year still in progress is missing months
--      because it has not happened yet. Flagging that would put a banner on
--      every current year forever, which is how readers learn to skip
--      banners."
--
-- Every word of that is true OF THE ABSENT-MONTH CLAIM. "Nothing accounts for
-- these months" is defect-shaped: said about a year that has not reached those
-- months, it is simply false, and it would be said forever because a live year
-- is always missing its future.
--
-- ⭐ THIS RULE MAKES A DIFFERENT CLAIM, AND IT IS A CALENDAR FACT: the period
-- has not closed. It is not an accusation about the publisher, it cannot be
-- wrong while it is emitted, and it retires itself the day the period ends —
-- at which point `transaction_absent_months` takes over and asks the harder
-- question about what is actually missing.
--
-- ── ⚠⚠ WHY IT IS NEEDED AT ALL: THE PARTIAL YEAR BECOMES THE HEADLINE ─────
--
-- `latestDatasetYear()` in src/components/AlphaLanding.tsx picks an entity's
-- NEWEST year to show, and the entity page defaults the same way. So a live
-- year is not a quiet extra row at the end of a series — it is the figure a
-- reader sees first. Los Angeles FY2027 is the case in hand: the city has
-- published 281,628 payments totalling $5,711,618,307.59 through 2026-12-24,
-- which is six months of a twelve-month year, drawn beside FY2026's
-- $14,214,487,556.41. Without a sentence, that reads as spending halved.
--
-- ⚠ Until now TT held no in-progress transactions year at all, which is why
-- the gap could stay theoretical. West Hollywood FY2025-26 was the nearest
-- thing and its period closed on 2026-06-30.
--
-- ── ⚠ SCOPE: `transactions` ONLY, exactly like its two siblings ───────────
--
-- An ADOPTED BUDGET for the current year is a plan for a year that has not
-- happened, which is what an adopted budget IS. Only an actuals series reads
-- as a year's spending, so only an actuals series needs to say it is partway
-- through one.

create or replace function treasury.transaction_year_in_progress()
returns table (
  entity        text,
  state         text,
  fiscal_year   int,
  dataset_type  text,
  data_source   text,
  period_start  date,
  period_end    date,
  total         numeric,
  txn_sum       numeric,
  row_count     bigint,
  first_payment date,
  last_payment  date,
  months_in_period int,
  months_covered   int,
  -- ⚠ ELAPSED is not COVERED. Elapsed counts the months the calendar has
  -- reached; covered counts the months the file actually holds a payment in.
  -- They differ when a publisher lags, and the difference is the one thing a
  -- reader of a live figure most needs: LA's December is elapsed-and-covered
  -- only up to the 24th.
  months_elapsed   int,
  -- The entity's own OTHER complete years, so the copy can say what a full one
  -- looks like for this city. ⚠ A year cannot be its own control.
  complete_years      int[],
  complete_year_totals numeric[],
  sibling_budgets int,
  source_url      text
)
language sql
stable
security definer
set search_path to 'treasury', 'public', 'pg_catalog'
as $$
  with p as (
    select b.id, b.municipality_id, b.fiscal_year::int as fy, b.dataset_type,
           b.total_budget::numeric as total, b.data_source,
           m.name as entity, m.state,
           make_date(case when b.fiscal_year_start_month = 1 then b.fiscal_year::int
                          else (b.fiscal_year - 1)::int end,
                     b.fiscal_year_start_month::int, 1) as ps,
           (make_date(case when b.fiscal_year_start_month = 1 then b.fiscal_year::int
                          else (b.fiscal_year - 1)::int end,
                     b.fiscal_year_start_month::int, 1) + interval '1 year')::date as pe
      from treasury.budgets b
      join treasury.municipalities m on m.id = b.municipality_id
     where b.dataset_type = 'transactions'
       and b.fiscal_year_start_month is not null
       and b.fiscal_year is not null
  ),
  -- ⭐ ONE PASS over transactions, for the same reason the sibling function
  -- carries that note: a per-budget-per-month lateral timed out on LA's
  -- 750,000-row years.
  stats as (
    select t.budget_id,
           coalesce(sum(t.amount), 0) as txn_sum,
           count(*) as row_count,
           min(t.payment_date) as first_payment,
           max(t.payment_date) as last_payment
      from treasury.transactions t group by t.budget_id
  ),
  monthly as (
    select t.budget_id, date_trunc('month', t.payment_date)::date as mo
      from treasury.transactions t where t.payment_date is not null
     group by 1, 2
  ),
  covered as (
    select p.id, p.municipality_id, p.fy, p.total,
           count(*) filter (where mo.mo >= p.ps and mo.mo < p.pe)::int as months_covered
      from p left join monthly mo on mo.budget_id = p.id
     group by p.id, p.municipality_id, p.fy, p.total
  ),
  complete as (
    select c.municipality_id,
           array_agg(c.fy order by c.fy) as years,
           array_agg(c.total order by c.fy) as totals
      from covered c where c.months_covered = 12
     group by c.municipality_id
  )
  select
    p.entity, p.state, p.fy, p.dataset_type, p.data_source, p.ps, p.pe,
    p.total, s.txn_sum, s.row_count, s.first_payment, s.last_payment,
    12, cv.months_covered,
    -- Months the calendar has reached, counting the one now running.
    (((extract(year from current_date) - extract(year from p.ps)) * 12
      + (extract(month from current_date) - extract(month from p.ps))) + 1)::int,
    (select array_agg(y order by y) from unnest(cp.years) y where y <> p.fy),
    (select array_agg(t order by y) from unnest(cp.years, cp.totals) u(y, t) where y <> p.fy),
    (select count(*)::int from treasury.budgets sb
       where sb.municipality_id = p.municipality_id
         and sb.fiscal_year = p.fy and sb.dataset_type = p.dataset_type),
    case when ds.api_type = 'socrata' and ds.dataset_id is not null
         then ds.base_url || '/resource/' || ds.dataset_id || '.json'
         else ds.base_url end
  from p
  join covered cv on cv.id = p.id
  join stats s on s.budget_id = p.id
  left join complete cp on cp.municipality_id = p.municipality_id
  left join treasury.data_sources ds on ds.name = p.data_source
  -- ⚠⚠ OPEN PERIODS ONLY, and the exact complement of the sibling's
  -- `p.pe <= current_date`. A period that has STARTED and has NOT ENDED.
  -- A future year TT somehow held would be neither: it would say nothing
  -- rather than claim a year is partway through before it begins.
  where p.ps <= current_date
    and p.pe > current_date
    and p.total > 0
  order by p.entity, p.fy
$$;

revoke all on function treasury.transaction_year_in_progress() from public, anon, authenticated;
grant execute on function treasury.transaction_year_in_progress() to service_role;

-- ⚠ No data assertion here. This migration defines a rule; it asserts nothing
-- about what the rule currently finds, because on the day it is applied the
-- honest answer may be "nothing yet". The register and its `--check` are what
-- hold the measured rows, and `scripts/generateFiscalPeriodFlags.mjs` refuses
-- to let a register drift from this function.

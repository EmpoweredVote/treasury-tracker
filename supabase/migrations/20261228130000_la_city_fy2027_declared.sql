-- LA City Checkbook: declare FY2027, the first LIVE year TT publishes.
--
-- ⛔⛔ APPLY THIS AFTER THE LOAD, NOT BEFORE. The guard at the bottom refuses
-- unless `treasury.budgets` already holds FY2027, because the invariant this
-- file inherits from 20261108100000_la_city_fy2021_2023_2026_loaded.sql is
-- that a declaration names EXACTLY the years TT holds — no more, no fewer.
-- Applied early it fails closed, which is the correct behaviour and not a bug
-- to work around:
--
--     node scripts/bulkLoadTransactions.js --source "LA City Checkbook" --fy 2027
--
-- ── ⭐⭐ WHAT CHANGED SINCE THE LAST DECLARATION ───────────────────────────
--
-- 20261108100000 closed the FY2018–FY2026 gap and left FY2027 out ON PURPOSE,
-- in writing:
--
--     "It is still behind on FY2027 by design: that year is partial, grows
--      weekly, and would re-trigger `verify:out-of-period` every month the way
--      West Hollywood FY2025-26 does. Loading it is a deliberate choice
--      somebody should make, not a side effect of closing this gap."
--
-- Chris made that choice on 2026-12-28. What makes it safe to make now is the
-- third period rule, `treasury.transaction_year_in_progress` (migration
-- 20261228120000): a reader of LA's newest year is told, in a sentence built
-- from the measured row, that the year is six months in. Before that rule the
-- site would have drawn $5.71bn beside FY2026's $14.21bn with nothing saying
-- why — which is a 60% apparent fall in city spending, invented by a calendar.
--
-- ── MEASURED AT THE PUBLISHER, 2026-12-28 ─────────────────────────────────
--
--     FY       published rows    published total        payment dates
--     2027        281,628        $5,711,618,307.59      2026-07-01 … 2026-12-24
--
-- Asked as `$select=fiscal_year,count(1),sum(dollar_amount)&$group=fiscal_year`
-- — the PUBLISHER's arithmetic, not TT's. A tree built from TT's transactions
-- always ties to TT's transactions; that proves nothing on its own.
--
-- ⚠ Six months, and six months only: the publisher serves July–December 2026
-- for FY2027 and nothing dated outside 2026-07-01 – 2027-06-30 at all. So this
-- year is partial because it is DECEMBER, not because anything is missing.
--
-- ⚠⚠ THE WEEKLY CRON TAKES OVER FROM HERE. `fiscal_years` is what the
-- scheduler reads, so from this migration onward LA FY2027 syncs weekly like
-- every other declared year, and `scripts/data/socrataRowCoverage.mjs` holds
-- the baseline that proves TT still holds everything the city publishes.

update treasury.data_sources
   set fiscal_years = array[2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]
 where name = 'LA City Checkbook';

-- ⚠ The invariant, unchanged from the migration this one extends: the
-- declaration must name every year TT holds and no year it does not.
do $$
declare declared int[]; held int[];
begin
  select fiscal_years into declared
    from treasury.data_sources where name = 'LA City Checkbook';

  select array_agg(distinct fiscal_year order by fiscal_year) into held
    from treasury.budgets where data_source = 'LA City Checkbook';

  if declared is distinct from held then
    raise exception
      'LA City Checkbook declares % but TT holds % — a declaration must name exactly the years that exist. If FY2027 is absent, LOAD IT FIRST: node scripts/bulkLoadTransactions.js --source "LA City Checkbook" --fy 2027',
      declared, held;
  end if;
end $$;

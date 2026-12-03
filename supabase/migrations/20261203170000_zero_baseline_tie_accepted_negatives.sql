-- Let the zero-baseline-tie check accept a named negative total, for a time.
--
-- ⚠⚠ THIS IS NOT A BASELINE. The check's rule stays "zero negative headline
-- totals". This table names single ROWS a person has looked at, says why, and
-- says by when someone must look again. When review_by passes, the row stops
-- being accepted and the nightly check fails again on its own. Nothing here
-- raises a count, and treasury.totals_tie_status() is unchanged: it still
-- reports every negative, so `npm run verify:totals` still shows the row.
--
-- Only NEGATIVE totals can be accepted. Duplicate root labels are always a
-- loader bug (see 20261103194454) and are never accepted here.
--
-- First entry: Archer, Iowa, FY2014 actual revenue (all funds), total −$6,651.
-- Measured 2026-12-03 against the publisher's own file (data.iowa.gov dataset
-- 928, downloaded that day): the Miscellaneous line is published as −81,817.
-- Our row matches the publisher exactly; it is not a load error. It is the
-- ONLY city-year in the whole dataset whose total goes negative (43 city-years
-- carry a negative line). Archer's revenue is $46k–$146k in every other year,
-- and its FY2014 filing also has no General Government spending (≈$5k–$17k in
-- every other year), so a filing error by the city is the likeliest reading.
-- No auditor report for the year was found. Accepted while the city or the
-- Iowa Department of Management is asked what the −81,817 was.

create table if not exists treasury.zero_baseline_tie_accepted (
  budget_id    uuid        primary key references treasury.budgets(id) on delete cascade,
  reason       text        not null check (length(reason) >= 20),
  accepted_by  text        not null,
  accepted_on  date        not null default current_date,
  review_by    date        not null,
  check (review_by > accepted_on)
);
comment on table treasury.zero_baseline_tie_accepted is
  'Single budgets whose NEGATIVE headline total a person has checked and accepted until review_by. '
  'Read by run_zero_baseline_tie_check(); an entry past review_by no longer counts. Not a baseline.';

alter table treasury.zero_baseline_tie_accepted enable row level security;
revoke all on table treasury.zero_baseline_tie_accepted from public, anon, authenticated;

insert into treasury.zero_baseline_tie_accepted (budget_id, reason, accepted_by, review_by)
values (
  '3e05141d-409a-48dc-8319-efd741c37296',
  'Archer IA FY2014 actual revenue: publisher (data.iowa.gov 928) publishes Miscellaneous = -81,817, '
  || 'making the total -6,651. Matches the source; likely a city filing error. Asking the city / Iowa DOM.',
  'Chris (2026-12-03)',
  date '2027-01-15'
)
on conflict (budget_id) do nothing;

create or replace function treasury.run_zero_baseline_tie_check()
returns void
language plpgsql
security definer
set search_path to 'treasury', 'public', 'pg_catalog'
as $$
declare
  v_sources int; v_dup bigint; v_neg bigint; v_ok boolean; v_detail text; v_worst text;
  v_accepted bigint; v_accepted_list text;
begin
  -- Rows a person has accepted, still inside their review date, that are
  -- still negative. A row fixed since it was accepted simply drops out.
  drop table if exists _zbt_accepted;
  drop table if exists _zbt_status;
  create temp table _zbt_accepted on commit drop as
    select split_part(b.data_source, ' —', 1) as source, b.id, b.total_budget, a.review_by
      from treasury.zero_baseline_tie_accepted a
      join treasury.budgets b on b.id = a.budget_id
     where a.review_by >= current_date
       and b.total_budget < 0;

  select count(*),
         string_agg(format('%s (%s, review by %s)', id, total_budget, review_by), '; ' order by id)
    into v_accepted, v_accepted_list
    from _zbt_accepted;

  create temp table _zbt_status on commit drop as
    select s.source, s.duplicates,
           s.negatives - (select count(*) from _zbt_accepted x where x.source = s.source) as negatives
      from treasury.totals_tie_status() s;

  select count(*), coalesce(sum(duplicates),0), coalesce(sum(negatives),0)
    into v_sources, v_dup, v_neg
    from _zbt_status;

  if v_sources = 0 then
    v_ok := false;
    v_detail := 'totals_tie_status() returned no rows at all. The gate is checking NOTHING. '
             || 'INCONCLUSIVE, not a pass.';
  elsif v_dup + v_neg > 0 then
    select string_agg(format('%s (dup %s, neg %s)', source, duplicates, negatives), '; '
                      order by duplicates + negatives desc)
      into v_worst
      from _zbt_status
     where duplicates > 0 or negatives > 0;
    v_ok := false;
    v_detail := format(
      '%s duplicate root label(s) and %s negative headline total(s) across the fleet: %s. '
      || 'A breakdown that shows the reader one label twice can still tie to the dollar. '
      || 'Fix the loader; do NOT raise a baseline, and do NOT deduplicate by appending a code.',
      v_dup, v_neg, v_worst);
  else
    v_ok := true;
    v_detail := format('%s source(s) examined; 0 duplicate root labels, 0 negative totals.', v_sources);
  end if;

  if v_accepted > 0 then
    v_detail := v_detail || format(' Accepted negative total(s), not counted: %s.', v_accepted_list);
  end if;

  insert into treasury.zero_baseline_tie_runs (sources, duplicates, negatives, ok, detail)
  values (v_sources, v_dup, v_neg, v_ok, v_detail);
end;
$$;

-- ⛔ CREATE OR REPLACE keeps existing grants, but restate them: CREATE grants
-- EXECUTE to PUBLIC, and `npm run verify:grants` sweeps for exactly this.
revoke all on function treasury.run_zero_baseline_tie_check() from public, anon;

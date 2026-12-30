-- ════════════════════════════════════════════════════════════════════════════
-- McKinney Revenue FY2021–FY2025 — cite all five. Uncited 103 → 98, 36 → 35.
--
-- ⚠⚠ THIS IS THE EDIT TWO GUARDS EXISTED TO STOP, AND IT IS ONLY CORRECT NOW
-- BECAUSE THE THING THEY WERE GUARDING AGAINST HAS BEEN FIXED.
--
-- From 2026-12-29 these five were deliberately held uncited:
--
--   * `20261229120000_cite_sf_prosper.sql` carried a fence refusing any
--     `McKinney%` row, with the message "McKinney Revenue is a FIGURE defect,
--     not citation debt".
--   * `tests/sourceUrlCoverage.test.mjs` pinned the family at 5 and said
--     "Cite them after the figure repair, never before."
--
-- The URLs were never in doubt — they sit in `data_sources.base_url` and in
-- `scripts/processRevenuePDF.js`'s own SOURCES catalogue, all five answer with
-- a real PDF, and a bogus-id control 404s. That is precisely what made the edit
-- dangerous: it looked like a one-line copy. It was the FIGURE that was wrong,
-- in all five years, and a citation would have put a reader one click from a
-- document that contradicts the number beside it.
--
-- ⭐ PR #522 (migration 20261230120000) repaired all five figures and DELETED
-- the reader that produced them — poppler binds each money cell to the
-- PRECEDING printed row, so a parser patch was impossible and the extraction
-- METHOD had to change. That migration is APPLIED. Only now is this one safe.
--
-- ⛔⛔ AND THIS MIGRATION DOES NOT TAKE THAT ON TRUST. FENCE 4 asserts every
-- target row's `total_budget` equals its REPAIRED value before a single URL is
-- written. Run this against the pre-repair figures and it raises instead of
-- citing. The ordering the retired test enforced by hand is now enforced by
-- the write itself, which is the only form of that rule that cannot be
-- forgotten.
--
-- ── ⚠ THE FENCE IN 20261229120000 IS NOT EDITED, AND THAT IS DELIBERATE ─────
-- That migration is already applied and recorded in
-- `supabase_migrations.schema_migrations`. Its fence constrains only its OWN
-- `cite_pair` temp table, which will never be built again, so it is already
-- inert — it cannot block this migration. Rewriting an applied migration to
-- "retire" a guard would falsify the record of what was actually run against
-- production, for no behavioural gain. The guard is retired by its condition
-- being MET and superseded here, not by editing history.
--
-- ── source_date ─────────────────────────────────────────────────────────────
-- `<FY>-09-30`. McKinney's fiscal year starts in October
-- (`fiscal_year_start_month = 10`), so this is the fiscal-year END: the house
-- convention stated in `scripts/lib/acfrGfLoad.mjs` — "an honest period end,
-- never a fabricated issue date". All five years are past, so FENCE 3 passes.
-- Same convention, same state and same fiscal calendar as Prosper in
-- 20261229120000.
--
-- ⚠ NOT FIXED HERE: these rows still carry `data_source_id IS NULL`, a known
-- registry gap. And McKinney's Check Register / Payroll Register families
-- carry `source_url` but `source_date IS NULL`, so they render NO source chip
-- despite counting as cited — a separate defect, named so it is not lost.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_rows     bigint;
  v_before   bigint;
  v_cited    bigint;
  v_expected constant bigint := 5;
begin
  create temp table cite_pair(
    data_source  text not null,
    fiscal_year  int  not null,
    url          text not null,
    src_date     date not null,
    repaired_total numeric not null,
    primary key (data_source)
  ) on commit drop;

  insert into cite_pair values
    ('McKinney Revenue FY2021',2021,'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2255','2021-09-30',155226214),
    ('McKinney Revenue FY2022',2022,'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2458','2022-09-30',167415055),
    ('McKinney Revenue FY2023',2023,'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2545','2023-09-30',186230214),
    ('McKinney Revenue FY2024',2024,'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2636','2024-09-30',198067778),
    ('McKinney Revenue FY2025',2025,'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2716','2025-09-30',214220960);

  -- FENCE 1: the pair list is the size this migration claims.
  select count(*) into v_rows from cite_pair;
  if v_rows <> v_expected then
    raise exception 'cite_pair holds % row(s), expected %', v_rows, v_expected;
  end if;

  -- FENCE 2: every URL is an https publisher path. No file://, no local:.
  select count(*) into v_rows from cite_pair
   where url !~ '^https://[a-z0-9.-]+/.+';
  if v_rows <> 0 then
    raise exception '% citation(s) are not an https publisher path', v_rows;
  end if;

  -- FENCE 3: no source_date may land in the future.
  select count(*) into v_rows from cite_pair where src_date > current_date;
  if v_rows <> 0 then
    raise exception '% citation(s) carry a source_date in the future', v_rows;
  end if;

  -- ⭐⭐ FENCE 4: THE REPAIR MUST ALREADY BE LIVE. This is the retired test,
  -- rewritten as something the database enforces. Against the pre-repair
  -- totals (150,820,268 / 162,651,516 / 180,131,511 / 201,754,523 /
  -- 210,337,749) this raises and nothing is cited.
  select count(*) into v_rows
    from cite_pair p
    join treasury.budgets b
      on b.data_source = p.data_source
     and b.fiscal_year = p.fiscal_year
     and b.dataset_type = 'revenue'
   where b.total_budget = p.repaired_total;
  if v_rows <> v_expected then
    raise exception
      'only % of % McKinney row(s) carry their REPAIRED total — 20261230120000 '
      'has not been applied, and citing these against the old figures would '
      'point a reader at a document that contradicts them', v_rows, v_expected;
  end if;

  -- FENCE 5: ⚠ the URL is COPIED FROM THE REGISTRY, not rebuilt from a naming
  -- rule. Every cited address must equal the `data_sources.base_url` already
  -- recorded for that source, so a typo cannot publish a plausible-looking
  -- ArchiveCenter item that serves something else.
  select count(*) into v_rows
    from cite_pair p
    join treasury.data_sources ds
      on ds.name = p.data_source and ds.base_url = p.url;
  if v_rows <> v_expected then
    raise exception
      'only % of % citation(s) match the registry base_url for their source',
      v_rows, v_expected;
  end if;

  -- FENCE 6: all five target rows exist and are uncited RIGHT NOW.
  select count(*) into v_before
    from treasury.budgets b join cite_pair p
      on p.data_source = b.data_source
     and p.fiscal_year = b.fiscal_year
   where b.dataset_type = 'revenue' and b.source_url is null;
  if v_before <> v_expected then
    raise exception 'found % uncited target row(s), expected % — the table moved',
      v_before, v_expected;
  end if;

  -- ── the citation ──────────────────────────────────────────────────────────
  update treasury.budgets b
     set source_url  = p.url,
         source_date = p.src_date
    from cite_pair p
   where p.data_source = b.data_source
     and p.fiscal_year = b.fiscal_year
     and b.dataset_type = 'revenue'
     and b.source_url is null;
  get diagnostics v_cited = row_count;
  if v_cited <> v_expected then
    raise exception 'cited % budget(s), expected %', v_cited, v_expected;
  end if;

  -- FENCE 7: nothing uncited may remain in the family this closes.
  select count(*) into v_rows
    from treasury.budgets b
   where b.data_source like 'McKinney Revenue FY%'
     and b.source_url is null;
  if v_rows <> 0 then
    raise exception '% McKinney Revenue row(s) are still uncited', v_rows;
  end if;

  -- FENCE 8: ⭐ every newly cited budget must carry ALL THREE chip fields, or
  -- the reader still sees nothing. McKinney's own Check Register family is the
  -- cautionary case: it has a source_url and a NULL source_date, so it counts
  -- as cited and renders no chip.
  select count(*) into v_rows
    from treasury.budgets b join cite_pair p
      on p.data_source = b.data_source
     and p.fiscal_year = b.fiscal_year
   where b.dataset_type = 'revenue'
     and (b.source_url is null or b.source_date is null or b.data_source is null);
  if v_rows <> 0 then
    raise exception '% newly cited budget(s) would still render no source chip', v_rows;
  end if;

  -- FENCE 9: ⚠ BLAST RADIUS. Exactly five BUDGETS may hold these URLs. Unlike
  -- the SF/Prosper pay-down, each URL here serves exactly one budget, so there
  -- is no legitimate fan-out and count(distinct) must equal the join count.
  select count(distinct b.id) into v_rows
    from treasury.budgets b join cite_pair p on p.url = b.source_url;
  if v_rows <> v_expected then
    raise exception '% row(s) now hold these citations, expected %', v_rows, v_expected;
  end if;

  raise notice '% budget(s) newly cited: McKinney Revenue FY2021-FY2025', v_cited;
end $$;

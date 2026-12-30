-- ════════════════════════════════════════════════════════════════════════════
-- McKinney, TX — General Fund REVENUE: repair all five published figures.
--
--   FY2021   150,820,268  ->  155,226,214    +4,405,946   +2.92%
--   FY2022   162,651,516  ->  167,415,055    +4,763,539   +2.93%
--   FY2023   180,131,511  ->  186,230,214    +6,098,703   +3.39%
--   FY2024   201,754,523  ->  198,067,778    -3,686,745   -1.83%
--   FY2025   210,337,749  ->  214,220,960    +3,883,211   +1.85%
--
-- Every stored total was wrong, and so was almost every line item under it.
-- ════════════════════════════════════════════════════════════════════════════
--
-- ⛔⛔ WHAT WAS WRONG, AND WHY A TIE PROVED NOTHING.
--
-- The addresses were never in doubt: the five mckinneytexas.org ArchiveCenter
-- items sit in `data_sources.base_url` AND in processRevenuePDF.js's own
-- SOURCES catalogue, all five answer 200 with a real PDF, and a bogus-id
-- control 404s. The FIGURES were the defect.
--
-- Re-running the loader's OWN parser over those PDFs reproduces every stored
-- total to the dollar, 5/5, plus all 58 stored category leaves. That is NOT
-- corroboration — the stored total IS that parser's output, so the exercise is
-- the loader marking its own homework. The defect is invisible to it by
-- construction.
--
-- ⭐ THE INSTRUMENT THAT SEES IT: word coordinates plus the publisher's own
-- arithmetic. `pdftotext -layout` binds each money cell to the PRECEDING
-- printed row, so inside every category the amounts are shifted UP one line
-- against their labels, and the shift RESETS at each category header:
--
--     Licenses & Permits                 1,002,418 ...  1,405,445   <- Business Licenses'
--           Business Licenses and Permits 8,247,734 ... 6,700,000   <- Building Permits'
--           Building Permits                                        <- nothing at all
--
-- The parser then skipped `Licenses & Permits` as a category header (dropping
-- 1,405,445 with it), recorded Building Permits' money under Business
-- Licenses' name, and lost `Building Permits` entirely for want of a number.
-- The same thing happened in Charges and Fines and in Other Revenues, every
-- year. In FY2024 a printed SUBTOTAL landed on a detail line and was loaded as
-- a leaf, which is why that one year reads HIGH — the same class of defect as
-- `reference_publisher_total_row_doubles_a_figure`.
--
-- ⚠⚠ THE TWO READINGS ARE DECIDED BY THE BOOK, NOT BY PREFERRING A LIBRARY:
--     coordinates  1,405,445 + 6,700,000 + 1,569,400 + 1,352,000 = 11,026,845  == printed subtotal
--     -layout                  6,700,000 + 1,569,400 + 1,352,000 =  9,621,400  != printed subtotal
--
-- ── THE EVIDENCE FOR THE NEW FIGURES ────────────────────────────────────────
--
-- 1. THREE-WAY CROSS-FOOT, all five years, in BOTH stored columns (adopted and
--    end-of-year): detail rows to category subtotal, subtotals to printed
--    "Total Revenues", and "Total Revenues" + "Transfers" to printed "Total
--    Revenues and Transfers". `scripts/extractMcKinneyRevenue.py` REFUSES to
--    emit a tree that fails these, so an unverified figure cannot be loaded.
--    ⚠ One tolerated exception, reported not swallowed: McKinney's own FY2025
--    book prints "Total Other Revenues" end-of-year as 11,211,917 while its
--    own four detail rows sum to 11,211,918. That $1 is the publisher's
--    rounding in a column that is not published by TT; the ADOPTED column,
--    which becomes total_budget, foots exactly in all five years.
--
-- 2. A SECOND DOCUMENT per year. Every McKinney book restates the prior year's
--    adopted figure in its "Original Budget" column, so the books chain and
--    each new figure is witnessed by the NEXT year's book:
--        FY2022 book restates FY2021 as 155,226,214   MATCH
--        FY2023 book restates FY2022 as 167,415,055   MATCH
--        FY2024 book restates FY2023 as 186,230,214   MATCH
--        FY2025 book restates FY2024 as 198,067,778   MATCH
--
-- 3. NONE of the five OLD totals appears ANYWHERE in ANY of the five books
--    (563 distinct printed figures were searched). So they were never a
--    different column, a different vintage or a different scope. They were
--    extraction artifacts.
--
-- ── SCOPE IS UNCHANGED ──────────────────────────────────────────────────────
-- "Total Revenues", Transfers EXCLUDED. That is what these rows have always
-- meant: their stored roots summed to total_budget with no Transfers node. The
-- repair corrects figures WITHOUT silently re-scoping the series.
--
-- ── WHY THIS IS A MIGRATION AND NOT A RE-LOAD ───────────────────────────────
-- A re-load re-mints budgets.id and stales every id-keyed registry (#372 is
-- the worked example). The five budgets.id values below are PRESERVED; only
-- total_budget and the category tree are rewritten.
--
-- ── THE FROZEN INVARIANT IS NOT AFFECTED, AND THAT WAS MEASURED ─────────────
-- All five ids are in `scripts/data/liveSyncExcludedIds.json` and in the
-- `treasury.frozen_excluded_ids` mirror, so they sit OUTSIDE the digest.
-- 62,587 / 60098de6… cannot move, and NO `figureChanges.json` ledger entry is
-- wanted: a ledger entry on an excluded row is dead configuration that looks
-- load-bearing (the EV precedent, retired for exactly this reason). FENCE 1
-- below re-checks that in the database rather than trusting this paragraph.
--
-- ⚠ FOLLOW-UP, NOT FIXED HERE: these rows still carry source_url IS NULL and
-- data_source_id IS NULL. McKinney Revenue stays in the uncited baseline at 5.
-- Citing them is now UNBLOCKED by this repair and is a separate change.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_rows  bigint;
  v_total numeric;
begin

  -- ══ FENCE 1 — the frozen digest cannot move ═════════════════════════
  -- All five ids are live-sync excluded, so they sit OUTSIDE
  -- figures_frozen and NO figureChanges.json ledger entry is wanted.
  -- Verified here rather than trusted from the header comment.
  select count(*) into v_rows from treasury.frozen_excluded_ids
   where id in ('c7585134-26ea-436a-b8b5-2bcacc7c3538', 'ec29b588-3fb2-4f2f-b8cd-1e7ad69ade90', '261b2918-5b29-425c-899e-22b5de6fef81', 'bbb64f81-513b-45f7-8bdd-454b39238d8a', 'aa424012-de90-4f6e-b3c4-c01a94ea874f');
  if v_rows <> 5 then
    raise exception 'only % of 5 McKinney rows are frozen-excluded — a ledger entry must be written BEFORE any figure moves', v_rows;
  end if;

  -- ══ THE VERIFIED DATA ═══════════════════════════════════════════════
  -- 75 leaves + 25 printed category subtotals + 5 printed year totals,
  -- straight out of scripts/extractMcKinneyRevenue.py, which refuses to
  -- emit anything the book's own arithmetic rejects.
  -- `sort_order` is carried as DATA, not derived: it is the contiguous
  -- depth-first position the existing rows use (category, then its
  -- items, then the next category), in the order the book PRINTS them.
  create temp table mck_leaf(
    fiscal_year int, cat text, item text,
    sort_order int, amount numeric) on commit drop;
  create temp table mck_cat(
    fiscal_year int, cat text, sort_order int,
    printed_subtotal numeric) on commit drop;
  create temp table mck_year(
    fiscal_year int, budget_id uuid, old_total numeric,
    printed_total numeric, old_cat_rows int) on commit drop;

  insert into mck_year values
    (2021, 'c7585134-26ea-436a-b8b5-2bcacc7c3538', 150820268, 155226214, 17),
    (2022, 'ec29b588-3fb2-4f2f-b8cd-1e7ad69ade90', 162651516, 167415055, 17),
    (2023, '261b2918-5b29-425c-899e-22b5de6fef81', 180131511, 186230214, 16),
    (2024, 'bbb64f81-513b-45f7-8bdd-454b39238d8a', 201754523, 198067778, 16),
    (2025, 'aa424012-de90-4f6e-b3c4-c01a94ea874f', 210337749, 214220960, 17);

  insert into mck_cat values
    (2021, 'Taxes', 0, 115576487),
    (2021, 'Franchise Fees', 3, 16367013),
    (2021, 'Licenses & Permits', 5, 11026845),
    (2021, 'Charges and Fines', 10, 8599393),
    (2021, 'Other Revenues', 15, 3656476),
    (2022, 'Taxes', 0, 128406223),
    (2022, 'Franchise Fees', 3, 16664198),
    (2022, 'Licenses & Permits', 5, 10525245),
    (2022, 'Charges and Fines', 10, 7970949),
    (2022, 'Other Revenues', 15, 3848440),
    (2023, 'Taxes', 0, 139348980),
    (2023, 'Franchise Fees', 3, 17298962),
    (2023, 'Licenses & Permits', 5, 12357645),
    (2023, 'Charges and Fines', 10, 8974258),
    (2023, 'Other Revenues', 15, 8250369),
    (2024, 'Taxes', 0, 147229846),
    (2024, 'Franchise Fees', 3, 19036787),
    (2024, 'Licenses & Permits', 5, 14687545),
    (2024, 'Charges and Fines', 10, 9253120),
    (2024, 'Other Revenues', 15, 7860480),
    (2025, 'Taxes', 0, 157242105),
    (2025, 'Franchise Fees', 3, 20365602),
    (2025, 'Licenses & Permits', 5, 16503745),
    (2025, 'Charges and Fines', 10, 11108816),
    (2025, 'Other Revenues', 15, 9000692);

  insert into mck_leaf values
    (2021, 'Taxes', 'Property Taxes', 1, 88026487),
    (2021, 'Taxes', 'Sales & Use Taxes', 2, 27550000),
    (2021, 'Franchise Fees', 'Franchise Fees', 4, 16367013),
    (2021, 'Licenses & Permits', 'Business Licenses and Permits', 6, 1405445),
    (2021, 'Licenses & Permits', 'Building Permits', 7, 6700000),
    (2021, 'Licenses & Permits', 'Engineering Inspections', 8, 1569400),
    (2021, 'Licenses & Permits', 'Police/Fire Permits', 9, 1352000),
    (2021, 'Charges and Fines', 'General Government', 11, 1759994),
    (2021, 'Charges and Fines', 'Public Safety', 12, 4709699),
    (2021, 'Charges and Fines', 'Recreation', 13, 596700),
    (2021, 'Charges and Fines', 'Fines', 14, 1533000),
    (2021, 'Other Revenues', 'Intergovernmental', 16, 1398247),
    (2021, 'Other Revenues', 'Interest Income', 17, 670000),
    (2021, 'Other Revenues', 'Contributions & Donations', 18, 120728),
    (2021, 'Other Revenues', 'Sale of Property & Miscellaneous', 19, 1467501),
    (2022, 'Taxes', 'Property Taxes', 1, 93072578),
    (2022, 'Taxes', 'Sales & Use Taxes', 2, 35333645),
    (2022, 'Franchise Fees', 'Franchise Fees', 4, 16664198),
    (2022, 'Licenses & Permits', 'Business Licenses and Permits', 6, 1280245),
    (2022, 'Licenses & Permits', 'Building Permits', 7, 6100000),
    (2022, 'Licenses & Permits', 'Engineering Inspections', 8, 1850000),
    (2022, 'Licenses & Permits', 'Police/Fire Permits', 9, 1295000),
    (2022, 'Charges and Fines', 'General Government', 11, 1805994),
    (2022, 'Charges and Fines', 'Public Safety', 12, 4358755),
    (2022, 'Charges and Fines', 'Recreation', 13, 597300),
    (2022, 'Charges and Fines', 'Fines', 14, 1208900),
    (2022, 'Other Revenues', 'Intergovernmental', 16, 1449389),
    (2022, 'Other Revenues', 'Interest Income', 17, 575000),
    (2022, 'Other Revenues', 'Contributions & Donations', 18, 146751),
    (2022, 'Other Revenues', 'Sale of Property & Miscellaneous', 19, 1677300),
    (2023, 'Taxes', 'Property Taxes', 1, 98534232),
    (2023, 'Taxes', 'Sales & Use Taxes', 2, 40814748),
    (2023, 'Franchise Fees', 'Franchise Fees', 4, 17298962),
    (2023, 'Licenses & Permits', 'Business Licenses and Permits', 6, 1757645),
    (2023, 'Licenses & Permits', 'Building Permits', 7, 6700000),
    (2023, 'Licenses & Permits', 'Engineering Inspections', 8, 2700000),
    (2023, 'Licenses & Permits', 'Police/Fire Permits', 9, 1200000),
    (2023, 'Charges and Fines', 'General Government', 11, 2161537),
    (2023, 'Charges and Fines', 'Public Safety', 12, 4762121),
    (2023, 'Charges and Fines', 'Recreation', 13, 768400),
    (2023, 'Charges and Fines', 'Fines', 14, 1282200),
    (2023, 'Other Revenues', 'Intergovernmental', 16, 1489511),
    (2023, 'Other Revenues', 'Interest Income', 17, 3702000),
    (2023, 'Other Revenues', 'Contributions & Donations', 18, 187158),
    (2023, 'Other Revenues', 'Sale of Property & Miscellaneous', 19, 2871700),
    (2024, 'Taxes', 'Property Taxes', 1, 103938879),
    (2024, 'Taxes', 'Sales & Use Taxes', 2, 43290967),
    (2024, 'Franchise Fees', 'Franchise Fees', 4, 19036787),
    (2024, 'Licenses & Permits', 'Business Licenses and Permits', 6, 2048645),
    (2024, 'Licenses & Permits', 'Building Permits', 7, 7200000),
    (2024, 'Licenses & Permits', 'Engineering Inspections', 8, 4050000),
    (2024, 'Licenses & Permits', 'Police/Fire Permits', 9, 1388900),
    (2024, 'Charges and Fines', 'General Government', 11, 2144167),
    (2024, 'Charges and Fines', 'Public Safety', 12, 4896053),
    (2024, 'Charges and Fines', 'Recreation', 13, 765100),
    (2024, 'Charges and Fines', 'Fines', 14, 1447800),
    (2024, 'Other Revenues', 'Intergovernmental', 16, 1549905),
    (2024, 'Other Revenues', 'Interest Income', 17, 4346000),
    (2024, 'Other Revenues', 'Contributions & Donations', 18, 267875),
    (2024, 'Other Revenues', 'Sale of Property & Miscellaneous', 19, 1696700),
    (2025, 'Taxes', 'Property Taxes', 1, 111852009),
    (2025, 'Taxes', 'Sales & Use Taxes', 2, 45390096),
    (2025, 'Franchise Fees', 'Franchise Fees', 4, 20365602),
    (2025, 'Licenses & Permits', 'Business Licenses and Permits', 6, 2038745),
    (2025, 'Licenses & Permits', 'Building Permits', 7, 9000000),
    (2025, 'Licenses & Permits', 'Engineering Inspections', 8, 4000000),
    (2025, 'Licenses & Permits', 'Police/Fire Permits', 9, 1465000),
    (2025, 'Charges and Fines', 'General Government', 11, 2447330),
    (2025, 'Charges and Fines', 'Public Safety', 12, 6007186),
    (2025, 'Charges and Fines', 'Recreation', 13, 849500),
    (2025, 'Charges and Fines', 'Fines', 14, 1804800),
    (2025, 'Other Revenues', 'Intergovernmental', 16, 1812281),
    (2025, 'Other Revenues', 'Interest Income', 17, 5110000),
    (2025, 'Other Revenues', 'Contributions & Donations', 18, 369211),
    (2025, 'Other Revenues', 'Sale of Property & Miscellaneous', 19, 1709200);

  -- ══ FENCE 2 — the declared data foots, re-proved in SQL ═════════════
  -- (a) each category's leaves sum to the subtotal the book PRINTS
  select count(*) into v_rows from (
    select l.fiscal_year, l.cat from mck_leaf l
     join mck_cat c on c.fiscal_year = l.fiscal_year and c.cat = l.cat
     group by l.fiscal_year, l.cat, c.printed_subtotal
    having sum(l.amount) <> c.printed_subtotal) bad;
  if v_rows <> 0 then
    raise exception '% category(ies) do not sum to their printed subtotal', v_rows;
  end if;
  -- (b) each year's subtotals sum to the Total Revenues the book PRINTS
  select count(*) into v_rows from (
    select c.fiscal_year from mck_cat c
     join mck_year y on y.fiscal_year = c.fiscal_year
     group by c.fiscal_year, y.printed_total
    having sum(c.printed_subtotal) <> y.printed_total) bad;
  if v_rows <> 0 then
    raise exception '% year(s) do not sum to their printed Total Revenues', v_rows;
  end if;
  -- (c) the shape is the one that was measured
  select count(*) into v_rows from mck_leaf;
  if v_rows <> 75 then
    raise exception 'mck_leaf holds % rows, expected 75', v_rows;
  end if;
  select count(*) into v_rows from mck_cat;
  if v_rows <> 25 then
    raise exception 'mck_cat holds % rows, expected 25', v_rows;
  end if;

  -- ══ FENCE 3 — the live rows are the ones that were measured ═════════
  -- Each still carries its exact WRONG total. Re-application, or data
  -- that moved underneath, refuses here instead of overwriting
  -- something unexamined.
  select count(*) into v_rows from mck_year y
    join treasury.budgets b on b.id = y.budget_id
   where b.total_budget = y.old_total
     and b.data_source = 'McKinney Revenue FY' || y.fiscal_year
     and b.dataset_type = 'revenue';
  if v_rows <> 5 then
    raise exception 'only % of 5 McKinney rows still carry their measured pre-repair total — STOP, the table moved', v_rows;
  end if;

  -- ══ THE REPAIR ══════════════════════════════════════════════════════
  -- budgets.id is PRESERVED. A re-load would re-mint it and stale every
  -- id-keyed registry (#372). Only the tree and the total are rewritten.
  delete from treasury.budget_categories c
   using mck_year y where c.budget_id = y.budget_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 83 then
    raise exception 'deleted % category rows, expected 83', v_rows;
  end if;

  -- Roots: amount is the PRINTED subtotal, percentage against the year
  -- total, sort_order in printed order.
  insert into treasury.budget_categories
    (budget_id, parent_id, name, amount, percentage, item_count,
     sort_order, depth, actual_amount, link_key)
  select y.budget_id, null, c.cat, c.printed_subtotal,
         c.printed_subtotal / y.printed_total * 100,
         (select count(*) from mck_leaf l
           where l.fiscal_year = c.fiscal_year and l.cat = c.cat),
         c.sort_order, 0, 0, lower(c.cat)
    from mck_cat c join mck_year y on y.fiscal_year = c.fiscal_year;
  get diagnostics v_rows = row_count;
  if v_rows <> 25 then
    raise exception 'inserted % roots, expected 25', v_rows;
  end if;

  -- Leaves: parent resolved by (budget, name) against the roots above.
  insert into treasury.budget_categories
    (budget_id, parent_id, name, amount, percentage, item_count,
     sort_order, depth, actual_amount, link_key)
  select y.budget_id, p.id, l.item, l.amount,
         l.amount / c.printed_subtotal * 100, 1, l.sort_order,
         1, 0, lower(l.cat) || '|' || lower(l.item)
    from mck_leaf l
    join mck_year y on y.fiscal_year = l.fiscal_year
    join mck_cat  c on c.fiscal_year = l.fiscal_year and c.cat = l.cat
    join treasury.budget_categories p
      on p.budget_id = y.budget_id and p.depth = 0 and p.name = l.cat;
  get diagnostics v_rows = row_count;
  if v_rows <> 75 then
    raise exception 'inserted % leaves, expected 75 — a parent did not resolve', v_rows;
  end if;

  update treasury.budgets b set total_budget = y.printed_total
    from mck_year y where b.id = y.budget_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 5 then
    raise exception 'updated % totals, expected 5', v_rows;
  end if;

  -- ══ FENCE 4 — the STORED tree foots ═════════════════════════════════
  -- Re-proves against treasury.budget_categories what FENCE 2 proved
  -- against the declared data, so a slip in the INSERTs cannot survive.
  select count(*) into v_rows from (
    select p.id from treasury.budget_categories p
     join mck_year y on y.budget_id = p.budget_id
     join treasury.budget_categories c on c.parent_id = p.id
     where p.depth = 0
     group by p.id, p.amount having sum(c.amount) <> p.amount) bad;
  if v_rows <> 0 then
    raise exception '% stored category(ies) do not equal the sum of their leaves', v_rows;
  end if;
  select count(*) into v_rows from (
    select y.budget_id from mck_year y
     join treasury.budgets b on b.id = y.budget_id
     join treasury.budget_categories c
       on c.budget_id = y.budget_id and c.depth = 0
     group by y.budget_id, b.total_budget
    having sum(c.amount) <> b.total_budget) bad;
  if v_rows <> 0 then
    raise exception '% year(s): stored roots do not sum to total_budget', v_rows;
  end if;

  -- ══ FENCE 5 — no pre-repair total survives anywhere in the family ═══
  select count(*) into v_rows from treasury.budgets b
   where b.data_source like 'McKinney Revenue FY%'
     and b.total_budget in (select old_total from mck_year);
  if v_rows <> 0 then
    raise exception '% McKinney row(s) still carry a pre-repair total', v_rows;
  end if;

  select sum(printed_total) into v_total from mck_year;
  raise notice 'McKinney Revenue FY2021-FY2025 repaired: 5 totals (% across the five years), 25 categories, 75 leaves', v_total;
end $$;

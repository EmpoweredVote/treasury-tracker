-- 14 uncited budgets get the link a reader needs: San Francisco 8, Prosper 6.
-- Uncited census 117 -> 103, families 40 -> 36.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⛔ A TARGETED UPDATE, NEVER A RE-LOAD
-- ─────────────────────────────────────────────────────────────────────────────
-- Re-running these loaders would re-mint `budgets.id` and stale the id-keyed
-- frozen registry. #372 is the worked example. Nothing here touches a loader,
-- a tree, a figure or `treasury.data_sources`.
--
-- ⚠⚠ IT WRITES `source_date` AS WELL AS `source_url`, AND THAT IS NOT SCOPE
-- CREEP. The API requires ALL THREE of data_source, source_url and source_date
-- before it serves a source chip at all, so a URL with a null date would leave
-- these 14 pages exactly as blank as they are now — the pay-down would buy the
-- reader nothing. 20261111010000 sets both for the same reason. All 14 rows
-- have `source_date IS NULL` today, so nothing is overwritten.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⭐ WHAT EACH CITATION IS WORTH — MEASURED 2026-12-29, NOT ASSUMED
-- ─────────────────────────────────────────────────────────────────────────────
-- SAN FRANCISCO (8) — the stronger of the two, and NOT laptop-path debt.
--   `sourceUrlCoverage.mjs` filed these under "what remains of the laptop-path
--   backlog". That was wrong: their `data_sources` rows are a live Socrata
--   registry entry (api_type socrata, dataset xdgd-c79v), never a `file://`
--   path. They went uncited because `citeNonStatementSources.mjs` only reaches
--   the salaries/transactions dataset types; operating and revenue rows were
--   never in its scope.
--
--   ⛔⛔ THE REGISTERED HOST HAS MOVED AND ANSWERS 200 TO ANYTHING. SF's portal
--   is now data.sf.gov; `data.sfgov.org` serves an HTML meta-refresh page --
--   not a 3xx -- so a status-only probe of the registry address passes while
--   serving no data. The citation takes the NEW host in the repo's house form
--   for Socrata (`/d/<id>`, as Bloomington and Dallas already use).
--
--   ⭐ ALL EIGHT FIGURES WERE RE-DERIVED FROM THE PUBLISHER'S OWN API, not
--   eyeballed -- `sum(budget) group by fiscal_year, revenue_or_spending`:
--       FY2025 spending 15,917,870,152  revenue 15,917,870,147   TIE / TIE
--       FY2026 spending 15,990,860,523  revenue 15,990,860,523   TIE / TIE
--       FY2027 spending 16,851,826,113  revenue 16,851,826,113   TIE / TIE
--       FY2028 spending 17,215,010,270  revenue 17,215,010,270   TIE / TIE
--   ⚠ The $5 FY2025 spending/revenue gap is the PUBLISHER'S OWN and reproduces
--   from its API. It is not a TT defect and is not touched here.
--
-- PROSPER (6) — the ACFR serves both the operating and the revenue row of its
--   year, which is correct: one document, two lenses. Each PDF was downloaded
--   and its text searched for the stored total. All six FOUND verbatim:
--       FY2023 Item/489  operating 44,052,927   revenue  83,186,603
--       FY2024 Item/574  operating 49,027,952   revenue 101,863,293
--       FY2025 Item/682  operating 53,010,770   revenue 108,416,768
--   ⭐ A bogus-id control (Item/99999) returns 404, so the 200s mean something.
--
-- ─────────────────────────────────────────────────────────────────────────────
-- ⛔⛔ WHAT IS DELIBERATELY NOT HERE
-- ─────────────────────────────────────────────────────────────────────────────
-- McKINNEY REVENUE (5) WAS IN THIS MIGRATION AND WAS TAKEN BACK OUT. Not for
--   want of an address — it is the FIGURE.
--
--   The URL was never in doubt. `treasury.data_sources.base_url` already holds
--   the same five mckinneytexas.org ArchiveCenter items that
--   `scripts/processRevenuePDF.js` declares in its own SOURCES catalogue; all
--   five answer 200 with a real multi-megabyte PDF and a bogus-id control
--   (Item/999999) returns a 404 HTML page. Copying five strings one column
--   across would have closed the family.
--
--   ⚠⚠ THE RE-DERIVATION IS WHAT FAILED, AND IT FAILED WHERE A TIE IS BLIND.
--   Running the loader's OWN parser over those five PDFs today reproduces
--   every stored total to the dollar — 5 of 5, and all 58 stored
--   `budget_categories` leaves with them. That proves only that the loader is
--   deterministic: the stored total IS the parser's output, so the parser can
--   never disagree with it. Read the same page by WORD COORDINATES instead
--   (pdfplumber boxes, not `pdftotext -layout` lines) and McKinney's own
--   printed "Total Revenues" disagrees with all five:
--
--       FY2021  TT 150,820,268   printed 155,226,214    -4,405,946   -2.84%
--       FY2022  TT 162,651,516   printed 167,415,055    -4,763,539   -2.85%
--       FY2023  TT 180,131,511   printed 186,230,214    -6,098,703   -3.27%
--       FY2024  TT 201,754,523   printed 198,067,778    +3,686,745   +1.86%
--       FY2025  TT 210,337,749   printed 214,220,960    -3,883,211   -1.81%
--
--   The printed column cross-foots three ways in every year — detail rows to
--   their category subtotal, the five subtotals to Total Revenues, and Total
--   Revenues plus Transfers to Total Revenues and Transfers — so it is the
--   publisher's own arithmetic that disagrees with TT, not a reading of it.
--
--   ⭐⭐ AND A SECOND DOCUMENT CONFIRMS EACH YEAR. Every McKinney book restates
--   the PRIOR year's adopted figure in its `Original Budget` column, so the
--   five books chain against each other — four independent confirmations that
--   do not depend on reading the same page twice:
--       FY2022 book Original Budget FY20-21 = 155,226,214  = FY2021 adopted ✓
--       FY2023 book Original Budget FY21-22 = 167,415,055  = FY2022 adopted ✓
--       FY2024 book Original Budget FY22-23 = 186,230,214  = FY2023 adopted ✓
--       FY2025 book Original Budget FY23-24 = 198,067,778  = FY2024 adopted ✓
--   ⛔ NONE of TT's five stored totals appears anywhere in that chain — not as
--   an adopted figure, an original budget, an estimate or an actual. They are
--   not a different column, a different vintage or a different scope. They are
--   sums the parser built out of an incomplete set of rows.
--
--   ⚠⚠⚠ THE CAUSE IS THE TEXT LAYER, AND `pdftotext -layout` HIDES IT. In this
--   statement the label column and the money columns do not land on the same
--   extracted line, so `-layout` prints "Total Charges and Fines" carrying
--   what is really the Recreation row, and so on down the page. The parser's
--   blank-label continuation rule then drops one detail row out of each of
--   three categories — which is the four short years — and in FY2024 it took
--   the printed `Total Charges and Fines` SUBTOTAL, 9,253,120, as a leaf named
--   "Intergovernmental" inside Other Revenues, which is why that one year is
--   HIGH. Several surviving leaves also carry the neighbouring row's label.
--   Taxes and Franchise Fees are right in all five years; nothing else is.
--
--   ⛔ Citing these would have put a reader one click from a document that
--   contradicts the figure printed beside it. That is worse than no link. The
--   repair is a FIGURE repair — fix the parser against the coordinate read,
--   re-derive, flag the rows meanwhile — and the citation follows it.
--
-- LEONARDTOWN (6) stays linkless ON PURPOSE, and is named so the next pass
--   starts from a list rather than a re-survey. `leonardtown.somd.com` now 302s
--   EVERY path to the leonardtownmd.gov homepage — including a control file
--   that never existed (`Budget-FY1899.pdf`), which returns the same 200 and
--   the same 176,650 bytes as the three registered budget URLs. A status-only
--   probe would have cited all six to a homepage. The new domain's /budget and
--   /finance pages link no PDFs and /documents 404s. The Internet Archive does
--   hold captures, but FY2024 and FY2025 are image-only (~22 characters of
--   text) and FY2023's archived document shows a $2,667,305 General Fund
--   against TT's stored $6,094,754. Nothing confirmed the address, so nothing
--   is published.
--
-- CAMBRIDGE (8) is a REGISTRY GAP, not citation debt — the same class as the
--   4 ArcGIS LA_County_Employee_Salaries rows and the 1 LA County Open Data
--   row. There is no `treasury.data_sources` row named `cambridge-open-data`
--   at all, so the stamper has nothing to copy. That raises the known
--   unstampable set from 5 to 13. Fixing it means registering the source, not
--   writing a URL here.
--
-- SAN JOSÉ (8), RICHARDSON (3), FREMONT (4), BAKERSFIELD (4) remain blocked for
--   the reasons scripts/data/documentPublisherUrls.mjs already measured on
--   2026-11-11 — the city publishes ~90 per-section PDFs rather than the whole
--   book TT parsed (246 captures hashed, one matched); no capture exists; the
--   only capture is truncated; a Laserfiche cookie wall plus re-compressed
--   renditions. Nothing in this migration disturbs that verdict.
--
-- ⚠ The SF `data_sources.base_url` still reads `https://data.sfgov.org`, which
--   is the stale host described above. Repointing it is a `data_sources` write
--   and is left OUT of this change on purpose; it is logged as a follow-up.
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare
  v_rows    bigint;
  v_before  bigint;
  v_after   bigint;
  v_cited   bigint;
  v_expected constant bigint := 14;
begin
  create temp table cite_pair(
    data_source  text not null,
    dataset_type text not null,
    fiscal_year  int  not null,
    url          text not null,
    src_date     date not null,
    primary key (data_source, dataset_type, fiscal_year)
  ) on commit drop;

  insert into cite_pair values
    -- San Francisco — one Socrata dataset holds every year; source_date is the
    -- publisher's OWN data_as_of (2026-12-27), NOT a derived fiscal-year end.
    -- ⚠ FY2027 and FY2028 have not happened yet, so the house FY-end formula
    -- would have stamped a date in the FUTURE, claiming a document that does
    -- not exist. The live precedent for a forward year is Iowa DOM FY2027,
    -- which carries its publication date (2026-08-11) for the same reason.
    ('San Francisco Operating Budget','operating',2025,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Operating Budget','operating',2026,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Operating Budget','operating',2027,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Operating Budget','operating',2028,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Revenue Budget','revenue',2025,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Revenue Budget','revenue',2026,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Revenue Budget','revenue',2027,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    ('San Francisco Revenue Budget','revenue',2028,'https://data.sf.gov/d/xdgd-c79v','2026-12-27'),
    -- Prosper — one ACFR per year, cited by BOTH its operating and revenue row.
    -- October fiscal start, so source_date is the fiscal-year END, the house
    -- convention (scripts/lib/acfrGfLoad.mjs). All three years are past.
    ('Prosper ACFR FY2023','operating',2023,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/489','2023-09-30'),
    ('Prosper ACFR FY2024','operating',2024,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/574','2024-09-30'),
    ('Prosper ACFR FY2025','operating',2025,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/682','2025-09-30'),
    ('Prosper Revenue FY2023','revenue',2023,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/489','2023-09-30'),
    ('Prosper Revenue FY2024','revenue',2024,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/574','2024-09-30'),
    ('Prosper Revenue FY2025','revenue',2025,'https://www.prospertx.gov/ArchiveCenter/ViewFile/Item/682','2025-09-30');

  -- FENCE 1: the pair list itself must be the size this migration claims.
  select count(*) into v_rows from cite_pair;
  if v_rows <> v_expected then
    raise exception 'cite_pair holds % row(s), expected %', v_rows, v_expected;
  end if;

  -- FENCE 2: every URL must be an https publisher path. No file://, no local:.
  select count(*) into v_rows from cite_pair
   where url !~ '^https://[a-z0-9.-]+/.+';
  if v_rows <> 0 then
    raise exception '% citation(s) are not an https publisher path', v_rows;
  end if;

  -- FENCE 3: ⛔ no source_date may land in the future. This is the fence that
  -- would have caught an FY-end stamp on San Francisco FY2027/FY2028.
  select count(*) into v_rows from cite_pair where src_date > current_date;
  if v_rows <> 0 then
    raise exception '% citation(s) carry a source_date in the future', v_rows;
  end if;

  -- FENCE 4: ⛔⛔ NO McKINNEY ROW MAY BE CITED FROM HERE. Its five URLs probe
  -- clean and sit one column away in `data_sources.base_url`, so re-adding
  -- them is a one-line edit that looks like finishing the job. It is not: the
  -- figure is wrong in all five years (see the header). This fence makes that
  -- edit fail loudly instead of shipping a link to a contradicting document.
  select count(*) into v_rows from cite_pair where data_source like 'McKinney%';
  if v_rows <> 0 then
    raise exception
      '% McKinney row(s) present — McKinney Revenue is a FIGURE defect, not citation debt', v_rows;
  end if;

  -- FENCE 5: all 14 target rows must exist and be uncited RIGHT NOW. If the
  -- table moved under this migration, stop rather than cite something else.
  select count(*) into v_before
    from treasury.budgets b join cite_pair p
      on p.data_source = b.data_source
     and p.dataset_type = b.dataset_type
     and p.fiscal_year = b.fiscal_year
   where b.source_url is null;
  if v_before <> v_expected then
    raise exception 'found % uncited target row(s), expected % — the table moved',
      v_before, v_expected;
  end if;

  -- ── the repair ────────────────────────────────────────────────────────────
  update treasury.budgets b
     set source_url  = p.url,
         source_date = p.src_date
    from cite_pair p
   where p.data_source = b.data_source
     and p.dataset_type = b.dataset_type
     and p.fiscal_year = b.fiscal_year
     and b.source_url is null;
  get diagnostics v_cited = row_count;
  if v_cited <> v_expected then
    raise exception 'cited % budget(s), expected %', v_cited, v_expected;
  end if;

  -- FENCE 6: nothing uncited may remain in the four families this closes.
  -- ⚠ McKinney is NOT in this list on purpose — its five rows are meant to
  -- stay uncited, and asserting zero there would fail by design.
  select count(*) into v_after
    from treasury.budgets b
   where b.source_url is null
     and (b.data_source in ('San Francisco Operating Budget','San Francisco Revenue Budget')
          or b.data_source like 'Prosper ACFR FY%'
          or b.data_source like 'Prosper Revenue FY%');
  if v_after <> 0 then
    raise exception '% row(s) in the four closed families are still uncited', v_after;
  end if;

  -- FENCE 7: ⭐ every newly cited budget must carry ALL THREE chip fields, or
  -- the reader still sees nothing and this bought them nothing.
  select count(*) into v_rows
    from treasury.budgets b join cite_pair p
      on p.data_source = b.data_source
     and p.dataset_type = b.dataset_type
     and p.fiscal_year = b.fiscal_year
   where b.source_url is null or b.source_date is null or b.data_source is null;
  if v_rows <> 0 then
    raise exception '% newly cited budget(s) would still render no source chip', v_rows;
  end if;

  -- FENCE 8: ⚠ BLAST RADIUS. Exactly 14 BUDGETS may hold these URLs — no more.
  -- A larger number means the join reached rows this migration was never shown.
  --
  -- ⛔⛔ COUNT DISTINCT BUDGET IDS, NOT JOIN ROWS. Written as `count(*)` this
  -- fence FAILED its own dry run, and the failure was the fence's arithmetic,
  -- not the data: a document legitimately serves several rows, so `p.url =
  -- b.source_url` fans out. Eight cite_pair entries share San Francisco's one
  -- dataset URL and match 8 budgets (64), and each Prosper ACFR URL appears
  -- twice (operating + revenue) and matches 2 budgets (12) — 76 join rows for
  -- 14 budgets. A fence that cannot be satisfied by correct data is a fence
  -- that gets deleted under pressure later.
  select count(distinct b.id) into v_rows
    from treasury.budgets b join cite_pair p on p.url = b.source_url;
  if v_rows <> v_expected then
    raise exception '% row(s) now hold these citations, expected %', v_rows, v_expected;
  end if;

  raise notice '% budget(s) newly cited: San Francisco 8, Prosper 6', v_cited;
end $$;

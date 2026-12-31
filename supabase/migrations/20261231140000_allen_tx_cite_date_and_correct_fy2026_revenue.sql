-- ════════════════════════════════════════════════════════════════════════════
-- Allen, TX: cite and date both rows — and correct the FY2026 revenue figure
-- the citation turned out to contradict.
--
-- Allen is TT's thinnest North Texas entity: TWO rows, both `source_url IS
-- NULL` and `source_date IS NULL` (2 of the fleet's remaining 98 uncited).
-- Measured 2026-12-31.
--
-- ⭐ THE URLS WERE ALREADY IN THE DATABASE. `treasury.data_sources` carries a
-- `base_url` for each, joined to `treasury.budgets.data_source` BY NAME. The
-- link simply never reached the budget row. Nothing here was discovered by
-- guessing a URL: both documents were FETCHED and READ before being cited.
--
-- ── ROW 1: operating FY2025 — CLEAN, AND VERIFIED TO THE DOLLAR ────────────
--
--   url   https://www.cityofallen.org/.../FY 2025 Annual Comprehensive
--         Financial Report.pdf          fetched 2026-12-31 → 200, 8,388,127 B
--   date  2025-09-30
--
-- ⭐ The as-of date is PRINTED ON THE STATEMENT, not derived from a calendar.
-- ACFR page 95 (document page 89) is headed:
--
--   "City of Allen, Texas — General Fund Schedule of Revenues, Expenditures,
--    and Changes in Fund Balance - Budget and Actual
--    For the Year Ended September 30, 2025"
--
-- Its Actual column TOTAL EXPENDITURES reads 139,420,726 — EXACTLY the stored
-- `total_budget`. The figure is not touched here; it was checked and it holds.
--
-- ── ⚠⚠ ROW 2: revenue FY2026 — THE CITATION CONTRADICTED THE FIGURE ────────
--
-- The publisher's own URL for this document is DEAD (404, measured
-- 2026-12-31): Allen's transparency page has moved on to FY 2026-2027 and the
-- FY 2025-2026 budget is no longer served at any cityofallen.org or
-- cms3.revize.com path probed. The Internet Archive holds it, so the citation
-- is a CAPTURE — the form `scripts/lib/waybackCitation.mjs` already expects,
-- with the 14-digit timestamp kept exact and the original URL byte-for-byte:
--
--   url   https://web.archive.org/web/20261012100725/https://cms3.revize.com/
--         .../FY 2025-2026 City of Allen Annual Budget.pdf
--                                       fetched 2026-12-31 → 200, 92,674,327 B
--   date  2025-09-09
--
-- The date is the one the document carries on its cover ("Presented to Allen
-- City Council September 9, 2025") and on its transmittal letter. ⚠ This row
-- is an ADOPTED BUDGET, not an actual, so period end is NOT the rule here:
-- a budget is current as of the day it is presented, not as of a year end it
-- has not reached. The fleet's period-end convention was measured over
-- `basis = 'actual'` rows and does not reach this one.
--
-- ⛔⛔ AND READING THE DOCUMENT IS WHAT FOUND THE DEFECT. Page 43 states:
--
--   TOTAL OPERATING REVENUES  2025-2026 BUDGET column = $149,915,652
--
-- TT stores 149,970,918 — $55,266 HIGH (0.037%). Citing the document while
-- publishing a figure it contradicts would be a FALSE CITATION, so the
-- correction is not scope creep; it is what the citation requires.
--
-- ── ⭐⭐ THE $55,266 IS FULLY EXPLAINED, AND IT IS ONE DEFECT CLASS ─────────
--
-- The budget's revenue detail (pages 45–46) has four columns:
-- 2023-2024 ACTUAL | 2024-2025 ORIGINAL | 2024-2025 AMENDED | 2025-2026 BUDGET.
-- TWO line items were read from the WRONG COLUMN — in both cases the 2025-2026
-- BUDGET cell held a DASH, and a neighbouring column's number was taken:
--
--   Abandoned Property Revenue   19,276  -  -  -     stored 19,276 (ACTUAL)
--   Reimbursements                (174)  35,990  -  -  stored 35,990 (ORIGINAL)
--                                                    both BUDGET cells = $-
--
--   19,276 + 35,990 = 55,266  ← EXACTLY the gap, with nothing left over.
--
-- ⭐ THE OTHER TEN top-level categories tie to the document TO THE DOLLAR
-- (each value appears in the extracted text), so this is two cells, not a bad
-- extraction. After the correction the twelve sum to 149,915,652 — the
-- document's own stated total.
--
-- ⚠ The two items are set to ZERO, not deleted. Allen PUBLISHES these lines
-- with a dash; a zero is the faithful transcription and keeping the row keeps
-- the line visible. (See `reference_falsy_zero_eats_identifiers` — a zero is a
-- value, and the UI must not treat it as absence.)
--
-- ── NOT CHANGED HERE ───────────────────────────────────────────────────────
-- `fund_scope`, `basis`, `reporting_entity`, `audit_grade`, `accounting_basis`
-- and `transcription` remain 'unknown' on both rows. Each is its own
-- registered declaration with its own evidence rule, and none of them is what
-- this migration measured.
-- ⚠ `treasury.data_sources` still holds the DEAD cms3.revize.com base_url for
-- the revenue source. It is left alone deliberately: changing a data_source
-- changes what the sync fetches, and that is a separate decision.
--
-- ── IDEMPOTENT ─────────────────────────────────────────────────────────────
-- Every write is scoped by the value it replaces, so re-running is a no-op and
-- a later hand correction is never overwritten.
-- ════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_op_id    constant uuid := '3300f766-21c7-4590-a145-10a67b65fb84';
  v_rev_id   constant uuid := '82c47a83-45d4-453c-bdb1-f3931223503d';
  v_acfr_url constant text :=
    'https://www.cityofallen.org/Documents/Departments/Finance/Financial%20Transparency/Other%20Documents/FY%202025%20Annual%20Comprehensive%20Financial%20Report.pdf';
  v_bud_url  constant text :=
    'https://web.archive.org/web/20261012100725/https://cms3.revize.com/revize/allentx/Documents/Departments/Finance/Financial%20Transparency/Budget/Adopted%20Budget/FY%202025-2026%20City%20of%20Allen%20Annual%20Budget.pdf';
  v_rev_old  constant numeric := 149970918;
  v_rev_new  constant numeric := 149915652;
  v_n        int;
  v_total    numeric;
  v_sum      numeric;
  v_bad      int;
begin
  -- FENCE 1: the two rows are the ones that were measured, and still uncited.
  select count(*) into v_n
    from treasury.budgets
   where id in (v_op_id, v_rev_id);
  if v_n <> 2 then
    raise exception 'expected Allen''s 2 budget rows, found % — re-read this migration before trusting it', v_n;
  end if;

  select count(*) into v_n
    from treasury.budgets b
    join treasury.municipalities m on m.id = b.municipality_id
   where b.id in (v_op_id, v_rev_id)
     and m.name = 'Allen' and m.state = 'TX'
     and b.fiscal_year_start_month = 10;
  if v_n <> 2 then
    raise exception 'Allen identity check failed: % of 2 rows are Allen TX on an October calendar', v_n;
  end if;

  -- FENCE 2: ⛔ THE FIGURE THAT MUST NOT MOVE. The operating row was verified
  -- against ACFR page 95 to the dollar; if it is not what was measured, the
  -- document read no longer describes this row.
  select total_budget into v_total from treasury.budgets where id = v_op_id;
  if v_total <> 139420726 then
    raise exception 'Allen operating FY2025 is %, expected 139420726 (ACFR p95 Actual TOTAL EXPENDITURES)', v_total;
  end if;

  -- FENCE 3: the revenue row is either the pre-image or already corrected.
  select total_budget into v_total from treasury.budgets where id = v_rev_id;
  if v_total not in (v_rev_old, v_rev_new) then
    raise exception 'Allen revenue FY2026 is %, expected % (fresh) or % (already applied)',
      v_total, v_rev_old, v_rev_new;
  end if;

  -- ── CITE AND DATE ────────────────────────────────────────────────────────
  update treasury.budgets
     set source_url = v_acfr_url, source_date = date '2025-09-30'
   where id = v_op_id and source_url is null and source_date is null;

  update treasury.budgets
     set source_url = v_bud_url, source_date = date '2025-09-09'
   where id = v_rev_id and source_url is null and source_date is null;

  -- ── CORRECT THE TWO WRONG-COLUMN CELLS ───────────────────────────────────
  -- Each is scoped to the exact value it replaces.
  update treasury.budget_categories
     set amount = 0
   where budget_id = v_rev_id and name = 'Abandoned Property Revenue' and amount = 19276;

  update treasury.budget_categories
     set amount = 0
   where budget_id = v_rev_id and name = 'Reimbursements' and amount = 35990;

  update treasury.budget_categories
     set amount = 0
   where budget_id = v_rev_id and name = 'REIMBURSEMENTS' and amount = 35990;

  update treasury.budget_categories
     set amount = 275627
   where budget_id = v_rev_id and name = 'MISCELLANEOUS' and amount = 294903;

  update treasury.budgets
     set total_budget = v_rev_new
   where id = v_rev_id and total_budget = v_rev_old;

  -- FENCE 4: ⭐ THE TWELVE TOP-LEVEL CATEGORIES MUST SUM TO THE DOCUMENT'S OWN
  -- STATED TOTAL. This is the assertion that makes the correction a reading of
  -- Allen's budget rather than an adjustment to taste.
  select count(*), sum(amount) into v_n, v_sum
    from treasury.budget_categories
   where budget_id = v_rev_id and parent_id is null;
  if v_n <> 12 then
    raise exception 'Allen revenue FY2026 has % top-level categories, expected 12', v_n;
  end if;
  if v_sum <> v_rev_new then
    raise exception 'Allen revenue FY2026 top-level categories sum to %, expected % (budget p43 TOTAL OPERATING REVENUES)',
      v_sum, v_rev_new;
  end if;

  select total_budget into v_total from treasury.budgets where id = v_rev_id;
  if v_total <> v_rev_new then
    raise exception 'Allen revenue FY2026 total is % after the correction, expected %', v_total, v_rev_new;
  end if;

  -- FENCE 5: ⛔ THE OPERATING FIGURE STILL HAS NOT MOVED. This migration
  -- corrects ONE row's figure; the other is cited only.
  select total_budget into v_total from treasury.budgets where id = v_op_id;
  if v_total <> 139420726 then
    raise exception 'Allen operating FY2025 moved to % — this migration must not touch it', v_total;
  end if;

  -- FENCE 6: both rows are now cited AND dated, and neither date is in the
  -- future. ⚠ The database is UTC, which only makes the future check stricter.
  select count(*) into v_bad
    from treasury.budgets
   where id in (v_op_id, v_rev_id)
     and (source_url is null or source_date is null or source_date > current_date);
  if v_bad <> 0 then
    raise exception '% Allen row(s) are still uncited, undated, or dated in the future', v_bad;
  end if;

  -- FENCE 7: ⚠ THE DATES MUST DIFFER. A single stamped date across both rows
  -- is the fetch-date defect wearing a different number — these are two
  -- documents from two different days and must say so.
  select count(distinct source_date) into v_n
    from treasury.budgets where id in (v_op_id, v_rev_id);
  if v_n <> 2 then
    raise exception 'Allen''s 2 rows carry % distinct source_date value(s), expected 2', v_n;
  end if;

  -- FENCE 8: ⚠ the two zeroed cells really are zero, and MISCELLANEOUS really
  -- did drop. A no-op UPDATE would leave the sum wrong, but FENCE 4 only
  -- proves the TOTAL — this names which cells carry it.
  select count(*) into v_bad
    from treasury.budget_categories
   where budget_id = v_rev_id
     and ((name in ('Abandoned Property Revenue', 'Reimbursements', 'REIMBURSEMENTS') and amount <> 0)
       or (name = 'MISCELLANEOUS' and amount <> 275627));
  if v_bad <> 0 then
    raise exception '% Allen revenue cell(s) did not take their corrected value', v_bad;
  end if;

  -- ⚠ v_n now holds the DISTINCT-DATE count from FENCE 7, not the category
  -- count. Re-read what the notice actually claims rather than reusing it.
  select count(*) into v_n
    from treasury.budget_categories
   where budget_id = v_rev_id and parent_id is null;

  raise notice 'Allen: 2 row(s) cited and dated; revenue FY2026 % -> % (% top-level categories summing to %); operating FY2025 unchanged at %',
    v_rev_old, v_rev_new, v_n, v_sum, 139420726;
end $$;

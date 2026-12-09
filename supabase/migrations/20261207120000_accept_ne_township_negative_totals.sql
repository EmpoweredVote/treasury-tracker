-- Accept the two Nebraska township rows whose headline total is negative.
--
-- ⚠⚠ THIS IS NOT A BASELINE, and it does not teach the loader anything. The
-- check's rule stays "zero negative headline totals"; these are two named rows
-- a person has checked, with a date by which someone must look again. When
-- review_by passes they stop being accepted and the nightly check fails on its
-- own. treasury.totals_tie_status() is unchanged and still reports them, so
-- `npm run verify:totals` still shows both.
--
-- ── WHAT WAS CHECKED, 2026-12-06 ───────────────────────────────────────────
--
-- Re-fetched the publisher's own export for ALL ELEVEN figure years, straight
-- from POST nebraska.gov/auditor/reports/index.cgi (type=audit&csv=1&
-- subtype=Townships). Both negatives are the APA's OWN CELLS and our rows
-- match them to the cent:
--
--   Emerson Township, Harlan County FY2009
--     Expenditures = -4,851.94. Revenue is POSITIVE 6,939.55 — the negative is
--     on the SPENDING side, which is why the operating row goes negative.
--   Frenchtown Township, Antelope County FY2005
--     Property Tax -1,502.70, Intergovernmental 42.77, Other Revenue 1,059.66,
--     Total Revenue = -400.27. Expenditures are POSITIVE 5,113.10.
--
-- ── ⭐ WHY THIS IS NOT A FUMBLED CELL ──────────────────────────────────────
--
-- On BOTH rows the publisher's two identities hold exactly:
--     Total Revenue - Expenditures = Change in Fund Balance
--     Beginning Fund Balance + Change = Ending Fund Balance
-- and the FULL FY2001-FY2011 CHAIN JOINS AT EVERY SEAM — each year's beginning
-- balance equals the prior year's ending, with no exceptions, for both
-- townships. Those balances are filed in DIFFERENT years' exports, so they are
-- an independent witness. Zeroing either figure BREAKS the chain into the
-- following year. Emerson's fund balance ROSE 11,791.49 on 6,939.55 of
-- receipts, which is precisely what a negative expenditure means.
--
-- ── ⭐ AND BOTH HAVE NEIGHBOURS. A TYPO DOES NOT. ──────────────────────────
--
--   Antelope FY2005: Blaine Township ALSO prints a negative property tax
--     (-148.78, total revenue 69.03). Two of 24 townships, same county, same
--     year — a county property-tax reversal, not a slipped key.
--   Harlan FY2009: Emerson's FY2008 expenditures (13,630.41) are the county's
--     largest outside Orleans, and FY2008 + FY2009 = 8,778.47 sits squarely in
--     the county's normal band (peers 7,558 / 7,610 / 7,631 / 7,646 / 8,219).
--     That is the shape of an FY2008 OVERSTATEMENT REVERSED IN FY2009 — a
--     cash-basis correction the APA published itself.
--
-- ── ⛔⛔ WHY THE LOADER MUST *NOT* REFUSE A NEGATIVE ────────────────────────
--
-- Measured over ALL 11,734 entity-years the source carries (Townships 4,874,
-- Cities and Villages 5,837, Counties 1,023):
--
--     negative HEADLINE total     2   <- these two, both Waiver filings
--     negative revenue COMPONENT 55   <- of which 54 ALREADY SHIPPED, as a
--                                        four-way tree with a negative leaf
--
-- Adams County townships print one in nearly every year FY2001-07 (Denver,
-- Highland, Kenesaw, Roseland, Verona, West Blue, Logan, Little Blue, Hanover),
-- plus Marietta/Saunders, Garfield/Buffalo, Anderson/Phelps — AND the cities
-- Peru FY2004 and Utica FY2008. Negatives are a NORMAL FEATURE of this source.
-- A loader rule that refused one would not stop at these two rows; it would
-- start discarding real published figures, and it would do so silently.
--
-- The honest reading is that both rows are correct transcriptions of a
-- correction the township itself filed. They are accepted as such.

insert into treasury.zero_baseline_tie_accepted (budget_id, reason, accepted_by, review_by)
values
  (
    '8d4beb1e-4156-4eb8-9294-9b9986a3d52d',
    'Emerson Township, Harlan County NE FY2009 operating: the APA publishes Expenditures = -4,851.94 '
    || '(revenue is positive 6,939.55). Verified against the publisher''s own Townships export for all 11 '
    || 'figure years, 2026-12-06. Both APA identities hold and the FY2001-11 fund-balance chain joins at '
    || 'every seam, so the negative is load-bearing. FY2008 (13,630.41) + FY2009 = 8,778.47, in the '
    || 'county''s normal band: an FY2008 overstatement reversed in FY2009. Transcribed correctly.',
    'Chris (2026-12-06)',
    date '2027-06-30'
  ),
  (
    'a2e48472-0623-4d58-a3c1-0e6605e0dda0',
    'Frenchtown Township, Antelope County NE FY2005 revenue: the APA publishes Property Tax = -1,502.70, '
    || 'making the total -400.27 (expenditures are positive 5,113.10). Verified against the publisher''s own '
    || 'Townships export for all 11 figure years, 2026-12-06. Both APA identities hold and the FY2001-11 '
    || 'fund-balance chain joins at every seam. Blaine Township, same county and year, also prints a '
    || 'negative property tax (-148.78): a county property-tax reversal. Transcribed correctly.',
    'Chris (2026-12-06)',
    date '2027-06-30'
  )
on conflict (budget_id) do nothing;

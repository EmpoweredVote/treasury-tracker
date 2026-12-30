/**
 * How many budgets in each family cite NOTHING AT ALL.
 *
 * ⚠⚠⚠ THIS IS THE DEGENERATE CASE OF THE DEAD-CITATION DEFECT. A budget with a
 * broken `source_url` asks the reader to believe a figure and hands them a link
 * that fails; a budget with no `source_url` asks them to believe it and hands
 * them nothing. This table records 117 budgets in the second state, and as of
 * 2026-12-29 that is EXACTLY the live count — Sacramento's 28 were claimed
 * (see the note on the table below) and the baseline no longer sits above the
 * measurement. Either way it is around 0.02% of the
 * fleet (~585,300 rows: `pg_class.reltuples` for `treasury.budgets`, read
 * 2026-11-13) — so `verify:source-urls` failing on their EXISTENCE would be
 * red from the first run, and a gate that is red by design is a gate nobody
 * reads.
 *
 * ⚠ THE FLEET SIZE IS AN ESTIMATE ON PURPOSE. It used to say 585,666, taken
 * from a `count(*)` on `treasury.budgets` — 49,474 blocks, ~390 MB of the
 * shared project's daily Disk IO budget for one number in a comment. CLAUDE.md
 * forbids that aggregate now (ev-cto decision 0038); `pg_class.reltuples` is
 * what to read instead, and a percentage does not need the exact figure.
 *
 * ⭐ SO IT RATCHETS, exactly like the totals baselines, and for the reason
 * 20261104180000 gives: "Its baselines live in code ON PURPOSE — paying one
 * down is reviewed in a PR diff ... Mirroring them into a table would create a
 * second authority that can drift from the first."
 *
 * The gate's only assertion is that **nothing grew**. Paying one down is a
 * NOTICE; lowering the number here is the PR that records it.
 *
 * ⭐⭐ AND IT HAS BEEN PAID DOWN FIVE TIMES, THE LAST ONE BY 98.8%. The first
 * measurement was 24,960 across 75 families. #372 cited West Hollywood's 22
 * uncited budgets — 10 demand registers and 12 budget-detail years — which
 * removed THREE families outright, because every member of each was cited at
 * once.
 *
 * ⭐ 2026-11-11: 24,938 → 24,908, and SEVEN more families went to zero. Those
 * budgets had no citation because the only record of where their document came
 * from was a path on a contributor's laptop in `data_sources.base_url`; the
 * documents were found on their publishers and proven BYTE-IDENTICAL by sha256
 * to the file the loader parsed, so the citation is the strongest kind this
 * repo issues. Fresno General Fund Operating Budget (7), Plano Operating
 * Budget (9), Plano Revenue (4), Riverside General Fund Operating Budget (4),
 * Long Beach Operating + Revenue (2+2), Oakland General Purpose Fund Operating
 * Budget (2). See 20261111010000_laptop_paths_23_proven_documents.sql.
 *
 * ⭐ 2026-11-11, SAME DAY, SECOND PASS: 24,908 → 24,877, four more families to
 * zero — Anaheim General Fund Operating and Revenue, Santa Ana General Fund
 * Operating and Revenue — plus partial pay-downs in Fremont (8→2 each side),
 * Richardson (8→3) and San José (5→4 each side).
 *
 * ⭐⭐ AND THE LESSON IS CHEAPER THAN THE FIRST PASS'S. The pass above recorded
 * 28 documents as unreachable; re-asking the SAME six hosts the next day moved
 * 18 of them. Anaheim had never refused us — a bare curl had been refused, and
 * a browser-shaped request gets the PDF. Santa Ana had MOVED, to a domain that
 * answers and to a GCS bucket with no WAF at all. The other three really do
 * refuse everything, and the Internet Archive — offline the day before —
 * settled eleven of those. See
 * 20261111020000_laptop_paths_wayback_and_successor_hosts.sql.
 *
 * ⭐⭐ 2026-11-13: 24,877 → 24,806, and SEVEN families went to zero at once —
 * 71 budgets, every one of them a payment, payroll or compensation register.
 * #389 shipped `scripts/citeNonStatementSources.mjs`, which reads the address
 * out of `data_sources`, PROBES IT, and writes only the ones that answered;
 * it ran on 2026-11-12 and these are what it earned. Bloomington Annual
 * Compensation (24), LA City Payroll (10), Plano Check Register (10), Frisco
 * Check Register (9), LA City Checkbook (9), McKinney Check Register (5),
 * McKinney Payroll Register (4).
 *
 * ⚠⚠ AND A FAMILY REACHING ZERO IS THE ONE PAY-DOWN THAT HAS TO BE PROVED.
 * This file counts budgets that cite NOTHING, so a family drops out of the
 * census when its rows get cited — and equally when its rows are DELETED. The
 * two are indistinguishable from here, and lowering the baseline for the
 * second one would retire a debt by destroying what owed it. The check is the
 * family's ROW count, not its uncited count: all seven still hold exactly the
 * budgets the old baseline named (24, 10, 10, 9, 9, 5, 4), now with a
 * `source_url` each — 31 distinct URLs for 71 budgets, because a register's
 * landing page serves every year of it. Those five hosts were then asked:
 * 32 of 32 live, exit 0 each — checkregister.plano.gov, friscotexas.gov,
 * mckinneytexas.org, controllerdata.lacity.org, data.bloomington.in.gov.
 *
 * ⭐⭐⭐ 2026-11-13, SECOND PASS: 24,806 → 309 (→ 298 on 2026-11-14), and the four families that
 * were 97.5% of this file are gone. MA General Fund Expenditures (8,408), CA
 * publicpay (7,682), MA General Fund Revenues (6,663) and MA DLS General Fund
 * Revenue by Source (1,755) — 24,497 budgets cited in one migration. CA cites
 * the annual raw export the loader actually reads (16 URLs, live, and every
 * one of the 7,682 figures recomputed from the files: 7,682 of 7,682 tie). MA
 * cites the DLS Gateway per MUNICIPALITY-YEAR, 16,815 distinct URLs, one per
 * budget — the publisher takes its form inputs as query parameters, so there
 * was never a reason to settle for a landing page.
 *
 * ⛔⛔ ELEVEN MA BUDGETS WERE LEFT UNCITED ON PURPOSE, AND THEY ARE THE ONLY
 * MA ROWS LEFT IN THIS FILE. Every stored MA figure was compared to the
 * publisher's own printed total; 16,815 of 16,826 tie exactly.
 *
 * ⚠⚠⚠ THE REASON RECORDED HERE FOR TEN OF THEM WAS WRONG, AND 20261114090000
 * CORRECTED IT. This file used to say they were figures "the publisher no
 * longer prints" — six withdrawn, four restated downward. Measured 2026-11-14,
 * the ten revenue rows were never Schedule A figures at all: their category
 * trees are Tax Levy / State Aid / Local Receipts / All Other / **Enterprise &
 * CPA Funds**, which is `scrapeMaDLS.js`'s Revenue-by-Source report, whose
 * total is **Total Receipts**. They are stale portal-scrape rows at the wrong
 * FUND SCOPE sitting in a General Fund family — enterprise funds are by
 * definition not the General Fund — and they survived because TT's own
 * workbooks print 0 for exactly those municipality-years and the Excel loader
 * skips a zero rather than writing one.
 *
 * ⭐ FOUR have since been filed and now carry the publisher's General Fund
 * figure and tree (10 → 6, `20261114090000`).
 *
 * ⭐⭐ AND THE OTHER SIX LEFT THIS FILE TOO, WITHOUT A FIGURE BEING INVENTED
 * (`20261114100000`). They still have not filed, so there was no General Fund
 * figure to adopt and writing 0 would have published "this town collected
 * nothing" — a worse falsehood than the one being fixed. Nothing was wrong
 * with their NUMBERS, only with the label on them, so all three false claims
 * moved at once: `fund_scope` general_fund → all_funds, `data_source` → "MA
 * DLS Revenue by Source (Total Receipts)", and a citation to the report they
 * actually came from, tied 6/6 component-by-component first. ⭐ A cited row is
 * not citation debt, which is why the family is gone from the list below
 * rather than sitting at 6.
 *
 * ⚠ ABINGTON FY2025 IS A DIFFERENT CASE AND IS NOT A TT DEFECT: its stored
 * 69,061,344 matches docs/MA/GenFundExpenditures2025.xlsx to the dollar. The
 * publisher restated after the workbook was downloaded, which is a
 * refresh-the-workbook question. See 20261114090000_ma_four_filed_since.sql.
 *
 * That is what the ratchet is for: the number moves in a PR, with the reason
 * attached.
 *
 * ── ⚠ WHAT A "FAMILY" IS ───────────────────────────────────────────────────
 *
 * `familyOf()` in scripts/lib/sourceUrlProbe.mjs, and both of its
 * normalisations are load-bearing: the per-town prefix is dropped (the MA DLS
 * families carry one `data_source` per town, 351 of them, three times over) and
 * the fiscal year is stripped wherever it sits, including the middle of the
 * federal names. That collapses every distinct `data_source` string still
 * carrying an uncited budget to these 42 families — small enough that every
 * one is named here rather than hidden in a tail bucket, so a new uncited year
 * moves a COUNT a reviewer can see.
 *
 * ⚠ A key here must already BE a family: `familyOf(key) === key`. A raw
 * `data_source` pasted in — "Plano Check Register FY2026" — can never match
 * anything the census produces, so it would sit here as debt that cannot be
 * paid while its real family came back as `appeared`. Pinned by test.
 *
 * ── ⚠⚠ THE FOUR THAT WERE 97.5% OF IT ───────────────────────────────────────
 *
 * ⭐ PAID, on 2026-11-13. MA General Fund Expenditures (8,408), CA publicpay
 * (7,682), MA General Fund Revenues (6,663) and MA DLS Revenue by Source
 * (1,755) — 24,497 of those 24,508 budgets now carry a citation, and the
 * remaining 11 are figure defects named above rather than citation debt.
 *
 * ── ⭐⭐ AND THE FEDERAL 153, ON 2026-12-16 ─────────────────────────────────
 *
 * All eight US federal families, every member cited at once, so they are gone
 * from the table rather than lowered. 298 → 145 budgets, 50 → 42 families.
 *
 * ⚠⚠ IT WAS NOT PAID FOR ITS OWN SAKE. The federal family was being classified
 * on fund_scope / basis / audit_grade (SCOPE-01-RECON.md Task 15) when the
 * audit-grade stamper refused every row: `budgets_graded_rows_need_a_source_url`
 * is a CHECK CONSTRAINT, so a grade is not writable without a retrievable
 * document. ⭐ The citation debt and the provenance debt were the same debt,
 * which is a thing to look for in the families still listed below.
 *
 * ── ⭐⭐ AND SACRAMENTO'S 28, ON 2026-12-29 ────────────────────────────────
 *
 * Both Sacramento families, every member cited, so they too are gone from the
 * table rather than lowered. 145 → 117 budgets, 42 → 40 families.
 *
 * ⚠ What is left is 117 budgets across 40 families, none of them over 24, so
 * the next pay-down is one-by-one rather than wholesale: Bloomington's blocked
 * checkbook (24 + 11), and what remains of the laptop-path backlog —
 * San Francisco 8, San José 8, Bakersfield 4, Fremont 4, Richardson 3.
 *
 * ⚠ FIVE OF THE 117 CANNOT BE PAID BY THE STAMPER AT ALL, and they are named
 * here so nobody re-surveys them: the 4 `ArcGIS: …LA_County_Employee_Salaries`
 * rows and the 1 `LA County Open Data - Employee Salaries` row have NO
 * `data_sources` row of that name, so `citeNonStatementSources.mjs` has nothing
 * to copy. Measured 2026-12-29. That is a registry gap, not citation debt.
 *
 * ⚠ A targeted UPDATE on `source_url` only, NEVER a re-load: re-running a
 * loader re-mints `budgets.id` and stales the id-keyed frozen registry.
 * #372 is the worked example. See reference_source_url_never_verified.
 *
 * MEASURED 2026-11-13 against the live fleet, after 20261113140000.
 */
export const UNCITED_BASELINE = {
  families: {
    // ⭐⭐ THE EIGHT US FEDERAL FAMILIES — 153 budgets — ARE PAID, 2026-12-16,
    // and are removed from this table rather than lowered, because every
    // member of each was cited at once.
    //
    // ⚠⚠ IT WAS NOT PAID FOR ITS OWN SAKE, AND THAT IS WORTH RECORDING. The
    // federal family was being classified on fund_scope / basis / audit_grade
    // (SCOPE-01-RECON.md Task 15) when the audit-grade stamper refused every
    // row: `budgets_graded_rows_need_a_source_url` is a CHECK CONSTRAINT, so a
    // grade is not writable without a retrievable document. The citation debt
    // and the provenance debt turned out to be the same debt.
    //
    // ⭐ A targeted UPDATE on `source_url` only — never a re-load, which
    // re-mints budgets.id and stales the id-keyed frozen registry. Each family
    // took the DURABLE publisher page, not the version-stamped file Phase 51
    // repointed the metric chips away from:
    //   101 → whitehouse.gov/omb/…/supplemental-materials/   (PBD, both lenses)
    //    50 → whitehouse.gov/omb/…/historical-tables/        (Hist 2.1)
    //     2 → fiscaldata.treasury.gov/datasets/monthly-treasury-statement/…
    // ⭐⭐ SACRAMENTO'S 28 — BOTH FAMILIES — ARE PAID, and like the federal
    // eight they are REMOVED rather than lowered, because every member of each
    // is cited. Measured on the stored rows 2026-12-29, not taken from the
    // gate's notice:
    //
    //   Sacramento Operating Budget   14 rows  FY2013–FY2026  0 uncited  14 distinct URLs
    //   Sacramento Revenue Budget     14 rows  FY2013–FY2026  0 uncited  14 distinct URLs
    //
    // ⭐ 14 DISTINCT URLS, NOT ONE REPEATED — a citation per fiscal year, which
    // is the shape this family should have. A single URL across 14 years would
    // have been the laptop-path backlog paid with the wrong thing.
    //
    // ⚠⚠ THE CREDIT WAS 13 DAYS OLD. These rows were cited at some point before
    // 2026-12-16; the header of this file has described the resulting 145-vs-117
    // gap since then, and `verifyProvenanceGate` reported "better, linkless
    // 14→0" twice on every run in between. A ratchet sitting ABOVE the live
    // figure still holds — it just carries credit nobody claimed, and it hides
    // the next regression by exactly that much.
    "bloomington-open-data": 24,
    "Bloomington Public Contracts": 11,
    "cambridge-open-data": 8,
    "Leonardtown Operating Budget": 6,
    "McKinney Revenue": 5,
    "ArcGIS: https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/LA_County_Employee_Salaries/FeatureServer/0": 4,
    "Empowered Vote Financial Records": 4,
    "San Francisco Operating Budget": 4,
    "San Francisco Revenue Budget": 4,
    "San Jose General Fund Operating Budget": 4,
    "San Jose General Fund Revenue Budget": 4,
    "Prosper ACFR": 3,
    "Prosper Revenue": 3,
    "Richardson Operating Budget": 3,
    "Bakersfield Operating Budget": 2,
    "Bakersfield Revenue Budget": 2,
    "Fremont Operating Budget": 2,
    "Fremont Revenue Budget": 2,
    "Allen ACFR": 1,
    "Allen Revenue": 1,
    "Barnstable County Operating Budget": 1,
    "Beneficial State Bank": 1,
    "Bristol County Operating Budget": 1,
    "Celina ACFR": 1,
    "Celina Revenue": 1,
    "Dukes County Operating Budget": 1,
    "Frisco Revenue": 1,
    "Garland Operating Budget": 1,
    "LA County Open Data - Employee Salaries": 1,
    "Longview Operating Budget": 1,
    "Longview Revenue": 1,
    "Murphy Operating Budget": 1,
    "Norfolk County Operating Budget": 1,
    "platform exports": 1,
    "Plymouth County Operating Budget": 1,
    "Princeton Operating Budget": 1,
    "Sachse Operating Budget": 1,
    "San Diego Operating Budget": 1,
    "San Diego Revenue Budget": 1,
    "Wylie Operating Budget": 1,
  }
};

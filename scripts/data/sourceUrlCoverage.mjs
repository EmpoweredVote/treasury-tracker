/**
 * How many budgets in each family cite NOTHING AT ALL.
 *
 * ⚠⚠⚠ THIS IS THE DEGENERATE CASE OF THE DEAD-CITATION DEFECT. A budget with a
 * broken `source_url` asks the reader to believe a figure and hands them a link
 * that fails; a budget with no `source_url` asks them to believe it and hands
 * them nothing. This table records 98 budgets in the second state, and that
 * number takes effect on the stamp that follows this PR's merge — production
 * writes wait for merge, so until then the live count is 103. ⚠ A baseline
 * that sits ABOVE the live figure still "holds", it just carries credit
 * nobody claimed and hides the next regression by exactly that much, which is
 * what Sacramento's 28 did for 13 days. Either way it is around 0.02% of the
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
 * carrying an uncited budget to these 35 families — small enough that every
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
 * ── ⭐⭐ AND FOURTEEN MORE, ON 2026-12-29 ──────────────────────────────────
 *
 * San Francisco 8, Prosper 6 — four families, every member cited, so they
 * leave the table rather than being lowered. 117 → 103 budgets, 40 → 36
 * families. See 20261229120000_cite_sf_prosper.sql.
 *
 * ── ⭐⭐ AND FIVE MORE, ON 2026-12-30 ──────────────────────────────────────
 *
 * McKinney Revenue 5 — the whole family, so it leaves the table too.
 * 103 → 98 budgets, 36 → 35 families. See
 * 20261230140000_cite_mckinney_revenue.sql. ⚠ This one was NOT a stamping
 * job; it took a figure repair first, and the story is below because the
 * trap in it is the most expensive one this file records.
 *
 * ⛔⛔ MCKINNEY REVENUE'S 5 WERE IN THE 2026-12-29 PAY-DOWN AND WERE TAKEN
 * BACK OUT, AND THE REASON WAS NOT A MISSING URL — IT WAS THE FIGURE. The address was never in
 * question: `treasury.data_sources.base_url` already holds the same five
 * mckinneytexas.org ArchiveCenter URLs that `scripts/processRevenuePDF.js`
 * declares in its own SOURCES catalogue, and all five answer 200 with a real
 * PDF while a bogus-id control 404s. Citing them would have been a one-line
 * copy. ⚠⚠ IT WAS THE RE-DERIVATION THAT FAILED, AND IT FAILED IN THE
 * DIRECTION A TIE CANNOT SEE: run the loader's OWN parser over those five
 * PDFs today and it reproduces every stored total to the dollar, 5/5 — because
 * the stored total IS that parser's output, so the tie proves only that the
 * loader is deterministic. Read the same page by WORD COORDINATES instead and
 * McKinney's own printed "Total Revenues" line disagrees with all five:
 *
 *     FY2021  TT 150,820,268   printed 155,226,214    −4,405,946   −2.84%
 *     FY2022  TT 162,651,516   printed 167,415,055    −4,763,539   −2.85%
 *     FY2023  TT 180,131,511   printed 186,230,214    −6,098,703   −3.27%
 *     FY2024  TT 201,754,523   printed 198,067,778    +3,686,745   +1.86%
 *     FY2025  TT 210,337,749   printed 214,220,960    −3,883,211   −1.81%
 *
 * The printed column cross-foots three ways in every year — detail rows to
 * their category subtotal, the five subtotals to Total Revenues, and Total
 * Revenues plus Transfers to Total Revenues and Transfers — so the publisher's
 * own arithmetic is what disagrees with TT, not a reading of it.
 *
 * ⭐⭐ AND A SECOND DOCUMENT CONFIRMS EACH YEAR. Every McKinney book restates
 * the PRIOR year's adopted figure in its `Original Budget` column, so the five
 * books chain against each other — four confirmations that do not depend on
 * reading the same page twice: the FY2022 book carries 155,226,214 for FY20-21,
 * FY2023 carries 167,415,055, FY2024 carries 186,230,214 and FY2025 carries
 * 198,067,778, each equal to the prior book's adopted total. ⛔ NONE of TT's
 * five stored totals appears anywhere in that chain — not as an adopted figure,
 * an original budget, an estimate or an actual. They are not a different
 * column, vintage or scope; they are sums built from an incomplete row set.
 *
 * ⚠⚠⚠ THE CAUSE IS THE TEXT LAYER, AND `pdftotext -layout` HIDES IT. In this
 * statement the label column and the money columns do not land on the same
 * extracted line: `-layout` prints "Total Charges and Fines" carrying what is
 * really the Recreation row, and so on down the page. The parser's
 * blank-label continuation rule then drops one detail row out of each of
 * three categories (hence four years short), and in FY2024 it picked up the
 * printed `Total Charges and Fines` SUBTOTAL, 9,253,120, as a leaf named
 * "Intergovernmental" inside Other Revenues — a subtotal loaded as a line
 * item, which is why that one year is HIGH. Several surviving leaves also
 * carry the neighbouring row's label. Taxes and Franchise Fees are correct in
 * all five years; nothing else is.
 *
 * ⛔ So these 5 stayed in this table, and NOT because the link was missing. A
 * citation would have put a reader one click from a document that contradicts
 * the figure beside it, which is worse than no link at all.
 *
 * ── ✅ RESOLVED, AND THEN CITED — 2026-12-30 ───────────────────────────────
 *
 * PR #522 repaired all five figures and DELETED the `pdftotext` reader that
 * produced them (`parseMcKinneyFormat` is gone; `parsePDF` routes `mckinney`
 * to `scripts/extractMcKinneyRevenue.py`, which reads word boxes and REFUSES
 * to emit a tree the book's own arithmetic rejects). Applied to production the
 * same day: 5 totals, 25 categories, 75 leaves, `budgets.id` preserved.
 *
 * ⚠ The remedy first written here — "fix the parser against the coordinate
 * read" — was WRONG, and that is worth keeping. Poppler binds each money cell
 * to the PRECEDING printed row and the shift RESETS at every category header,
 * so the row association is destroyed before any JS sees it. There was nothing
 * in the text layer left to repair; the extraction METHOD had to change.
 *
 * ⭐ Only then were the 5 cited, by 20261230140000_cite_mckinney_revenue.sql,
 * which does not take the repair on trust: a fence asserts each row's
 * `total_budget` equals its REPAIRED value before any URL is written, so
 * citing these against the old figures is impossible rather than merely
 * discouraged. 103 → 98 budgets, 36 → 35 families.
 *
 * ⚠⚠ SAN FRANCISCO WAS NEVER LAPTOP-PATH DEBT, AND THIS FILE SAID IT WAS.
 * The note below used to list "San Francisco 8" as part of the laptop-path
 * backlog. Measured 2026-12-29, its `data_sources` rows are a live Socrata
 * registry entry (api_type socrata, dataset xdgd-c79v) — no `file://` path
 * anywhere. The 8 went uncited because `citeNonStatementSources.mjs` only
 * reaches salaries/transactions dataset types, so operating and revenue rows
 * were never in its scope. ⛔ The registered host had ALSO moved:
 * `data.sfgov.org` now serves an HTML meta-refresh rather than a 3xx, so it
 * answers 200 while serving no data and a status-only probe would call it
 * healthy. All 8 stored figures were re-derived from the publisher's API
 * before citing. The `data_sources.base_url` still reads the stale host — a
 * registry follow-up, deliberately not bundled into a source_url repair.
 *
 * ⚠ What is left is 96 budgets across 33 families (98/35 until Allen's two
 * were paid on 2026-12-31), none of them over 24, so the next pay-down is
 * one-by-one rather than wholesale: Bloomington's blocked checkbook (24 + 11),
 * and what remains of the laptop-path backlog —
 * San José 8, Bakersfield 4, Fremont 4, Richardson 3.
 *
 * ⚠⚠ THIRTEEN OF THE 98 CANNOT BE PAID BY THE STAMPER AT ALL — it was five
 * until 2026-12-29 — and they are named here so nobody re-surveys them. None
 * has a `data_sources` row of its name, so `citeNonStatementSources.mjs` has
 * nothing to copy:
 *   · 4  `ArcGIS: …LA_County_Employee_Salaries`
 *   · 1  `LA County Open Data - Employee Salaries`
 *   · 8  `cambridge-open-data`   ⭐ ADDED 2026-12-29. The only Cambridge rows
 *        in `data_sources` are the four MA DLS families, which are a different
 *        name and already cited. These 8 are a REGISTRY GAP, not citation
 *        debt, and the fix is to register the source — not to write a URL.
 *
 * ⛔⛔ LEONARDTOWN'S 6 ARE BLOCKED, NOT PENDING — AND A 200 IS WHY.
 * `leonardtown.somd.com` now 302s EVERY path to the leonardtownmd.gov
 * homepage, including `Budget-FY1899.pdf`, a control file that never existed,
 * which returns the same 200 and the same 176,650 bytes as all three
 * registered budget URLs. A status-only probe would have cited all six rows
 * to a homepage. The new domain's /budget and /finance pages link no PDFs and
 * /documents 404s. The Internet Archive holds captures, but FY2024 and FY2025
 * are image-only (~22 characters of extractable text) and FY2023's archived
 * document shows a $2,667,305 General Fund against TT's stored $6,094,754.
 * Nothing confirmed an address, so nothing was published. Measured 2026-12-29.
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
    // ⛔⛔ THE KEY USED TO BE WRITTEN `ArcGIS:https://…` — NO SPACE — AND SO IT
    // MATCHED NOTHING. The stored `data_source` is `ArcGIS: https://…` with a
    // space after the colon (read from `treasury.budgets` 2026-12-31: one row
    // group, 4 budgets, 0 cited). A key that matches nothing does not fail
    // loudly; it does BOTH halves of the wrong thing at once — it carries 4
    // budgets of credit that nobody can claim, AND it makes the real family
    // report as `never seen before`, which is the gate's word for a REGRESSION.
    // So this line was simultaneously hiding 4 budgets and inventing an alarm.
    // ⚠ The prose at the head of this file already wrote it WITH the space;
    // the prose was right and the key was the typo.
    "ArcGIS: https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/LA_County_Employee_Salaries/FeatureServer/0": 4,
    "Empowered Vote Financial Records": 4,
    "San Jose General Fund Operating Budget": 4,
    "San Jose General Fund Revenue Budget": 4,
    "Richardson Operating Budget": 3,
    "Bakersfield Operating Budget": 2,
    "Bakersfield Revenue Budget": 2,
    "Fremont Operating Budget": 2,
    "Fremont Revenue Budget": 2,
    // ⭐ ALLEN'S TWO ARE PAID, 2026-12-31 (#539, applied the same day), and are
    // REMOVED rather than lowered, because every member of each is cited:
    //   Allen ACFR      1 row  FY2025 operating  → cityofallen.org ACFR, as of 2025-09-30
    //   Allen Revenue   1 row  FY2026 revenue    → Archive capture, as of 2025-09-09
    // ⚠⚠ AND READING THE DOCUMENT BEFORE CITING IT MOVED A FIGURE. Allen's own
    // budget p43 states TOTAL OPERATING REVENUES $149,915,652; TT had stored
    // $149,970,918, because two line items were read from the WRONG COLUMN of a
    // four-column table wherever the BUDGET cell held a dash. The citation and
    // the correction shipped together — citing a document while publishing a
    // figure it contradicts is a FALSE citation, which is worse than none.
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

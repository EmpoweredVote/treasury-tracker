/**
 * Row counts each fund-scope registry entry is expected to claim.
 *
 * NO SHEBANG — data module under scripts/data/, imported by tests.
 *
 * Measured at SCOPE-01 Task 1 and recorded in SCOPE-01-RECON.md §1.2; these are
 * the numbers the partition gate in scripts/lib/fundScope.mjs enforces.
 *
 * ⚠⚠ DO NOT UPDATE A NUMBER HERE TO MAKE THE GATE PASS. A failure means either
 * a pattern changed behaviour or the table changed underneath. They are told
 * apart by MEASURING, never by assuming:
 *
 *   PATTERN BUG      the entry claims strings that are not its publisher's, or
 *                    a string is claimed by more than one entry. FIX THE
 *                    PATTERN; the count is a symptom.
 *   TABLE GREW       every claimed string is the entry's own, no string is
 *                    double-claimed, and the entity count reconciles with that
 *                    load's own record. RE-MEASURE, and say what moved it.
 *
 * The evidence a re-measurement must carry, in this order, is the house style
 * set by `in-gateway-afr`: rows / DISTINCT ids / strings / entities.
 * ⚠ DISTINCT ids is not decoration — a paged read over this table has silently
 * duplicated rows four times, and ids == rows is the guard that catches it.
 *
 * ⚠ This file lived inside scripts/classifyFundScope.mjs until 2026-10-06. It
 * moved because a test that imports it may not import a module carrying a
 * shebang (git rewrites to CRLF on Windows and Vite's shebang strip does not
 * match 
, which takes the whole suite down with a SyntaxError naming no file).
 */
export const EXPECTED_ROWS = Object.freeze({
  // ⭐ IOWA DOM FAMILIES B AND C — COMPLETE, swept 2026-12-01/02.
  // Measured after the last write, in the house style:
  //
  //   entry                                      rows    DISTINCT ids  strings  entities
  //   ia-dom-by-fund-actual-all-funds            12,210  12,210        13       942
  //   ia-dom-by-fund-actual-general-fund         12,208  12,208        13       942
  //   ia-dom-by-fund-actual-total-governmental   12,210  12,210        13       942
  //   ia-dom-by-fund-adopted-all-funds           33,929  33,929        36       946
  //   ia-dom-by-fund-adopted-general-fund        33,924  33,924        36       946
  //   ia-dom-by-fund-adopted-total-governmental  33,928  33,928        36       946
  //
  // rows == DISTINCT ids in all six, so no paged read duplicated anything.
  // These replace the pre-load ZEROS that stood here until the sweep ran: every
  // registry entry must carry an expectation, and before a row existed the only
  // honest number was 0. That zero was a forcing function — the gate failed the
  // moment the first row landed, which is exactly when a real figure could be
  // measured — and it did its job: all six failed here and were measured, never
  // predicted. The plan's ~46,100-per-scope estimate is arithmetic over city
  // counts and is NOT what is written here.
  //
  // STRINGS are one per (dataset, fiscal year): actual = 6 years of 923 + 7 of
  // 924 = 13; adopted = 18 years of 926 + 18 of 929 = 36. 923 FY2023 and
  // 926/929 FY2027 are deliberately absent — see iaDomByFundFamilies.mjs.
  //
  // ⚠ THE THREE SCOPES DO NOT CARRY EQUAL ROW COUNTS, AND MUST NOT. A city is
  // skipped rather than written as $0 when its tree for THAT scope is entirely
  // zero, so a city with money in all funds but nothing in its general fund is
  // written once, not twice. That is the -2 on actual general fund and the -5/-1
  // on adopted. Levelling these would mean publishing $0 rows asserting "spent
  // nothing" where the city simply did not file.
  'ia-dom-by-fund-actual-all-funds': 12210,
  'ia-dom-by-fund-actual-general-fund': 12208,
  'ia-dom-by-fund-actual-total-governmental': 12210,
  'ia-dom-by-fund-adopted-all-funds': 33929,
  'ia-dom-by-fund-adopted-general-fund': 33924,
  'ia-dom-by-fund-adopted-total-governmental': 33928,

  // ⭐⭐ IOWA DOM COUNTIES — 99 counties, 7,128 rows, added 2026-12-02.
  // MEASURED AFTER THE LAST WRITE, in house style:
  //
  //   family                      rows    DISTINCT ids  strings  entities  FY
  //   ia-dom-county-rev-actual    1,584   1,584         16       99        2010-2025
  //   ia-dom-county-rev-adopted   1,683   1,683         17       99        2010-2026
  //   ia-dom-county-exp-actual    1,584   1,584         16       99        2010-2025
  //   ia-dom-county-exp-adopted   2,277   2,277         23       99        2005-2027
  //
  // ⭐ `rows == DISTINCT ids` in all four, so no paged read duplicated
  // anything, and `strings` equals the year count EXACTLY (16/17/23), so no
  // year is missing and none is doubled. Every one carries 99 entities.
  //
  // ⚠ UNLIKE THE CITY FAMILIES THESE ARE PERFECT MULTIPLES: 99 x 16, 99 x 17,
  // 99 x 16, 99 x 23. The city counts are uneven because a city with nothing in
  // one scope is skipped rather than written as $0. No county-year in the
  // published data is all-zero, so nothing is skipped — the guard is still
  // there, it simply never fires.
  'ia-dom-county-rev-actual': 1584,
  'ia-dom-county-rev-adopted': 1683,
  'ia-dom-county-exp-actual': 1584,
  'ia-dom-county-exp-adopted': 2277,

  // ⚠ +10 and +2 against the Task 1 measurements of 10438 / 10446. The table
  // changed underneath, which the header permits once explained: SCOPE-02 Task 10
  // backfilled 12 State Controller rows (Fresno operating FY2020-24, Riverside
  // FY2023-24, Oakland FY2024, Santa Ana operating+revenue FY2023-24). Their ids
  // are committed in scripts/data/scope02CreatedIds.json, and querying that exact
  // id set by data_source gives 10 "CA State Controller - Expenditures" and 2
  // "CA State Controller - Revenues" — precisely the overage, with nothing left
  // over. Not a pattern change: both patterns are byte-identical to SCOPE-01's.
  // The gate had been failing on this since the backfill; the classifier was not
  // re-run afterwards.
  // ⚠ +4 each against 10448: LA-02 loaded the State Controller's already-published
  // FY2021-2024 for Los Angeles City (4 expenditure + 4 revenue rows). Those years
  // had been sitting under a `Socrata: https://data.lacity.org` label — the revenue
  // figures were the State Controller's all along, dollar-identical in all 4 years.
  // Verified against the live table: the two sources now count 10452 / 10452, exactly
  // +4 / +4, with nothing else moved. Evidence: LA-02-SCOPING.md §2.
  // ⚠ +1 each against 10452: the CA State Controller published FY2025 during
  // October 2026 and LA City's series was extended onto it (one expenditure +
  // one revenue row). The loader's totals tie to the dollar against an
  // independent SOQL sum of the same feed — $21,745,684,500 operating and
  // $23,522,739,106 revenue — and FY2022-FY2024 re-summed by that same method
  // reproduce the stored figures exactly, so the method is the loader's.
  // Verified live: 10453 / 10453, exactly +1 / +1, nothing else moved.
  // ⚠ This is a STATEWIDE year, not an LA one: 482 CA cities and 54 county
  // governments all ride this feed and are still at FY2024. When the rest of CA
  // is loaded these two numbers move again, by far more than one.
  // ⭐⭐ RE-MEASURED 2026-11-02, and this is the move the note directly above
  // PREDICTED ("when the rest of CA is loaded these two numbers move again, by
  // far more than one"). The CA FY2025 fleet load (#313, 7a89a4e8, 2026-10-31)
  // extended all four State Controller series onto FY2025; the gate was never
  // re-run afterwards, so it has been failing on this since that merge — not on
  // anything the Virginia work did.
  //
  // TABLE GREW, not a pattern bug, and the header's three conditions all hold:
  // every claimed string is the entry's own (1 string per city/county series),
  // no string is double-claimed (the partition closes exactly:
  // claimed 553,886 + unknown 31,745 = 585,631 / 585,631), and the entity count
  // reconciles with that load's own record (109/112 units, 3 parked).
  //
  //   entry                rows / DISTINCT ids / strings / entities   of which FY2025
  //   ca-sco-city-exp     10,932 / 10,932 / 1 / 480                             480
  //   ca-sco-city-rev     10,932 / 10,932 / 1 / 480                             480
  //   ca-sco-county-exp    1,245 /  1,245 / 1 /  57                              57
  //   ca-sco-county-rev    1,245 /  1,245 / 1 /  57                              57
  //   ca-sco-derived-tg    8,622 /  8,622 / 4 / 494                             972
  //
  // ⭐ THE ARITHMETIC TIES EXACTLY TO THE PRIOR BASELINE, which is what makes
  // this a re-measurement rather than a number nudged until green. Every one of
  // these entries holds its OLD pre-FY2025 count untouched:
  //   cities    10,452 pre-FY2025 (the figure the +4/+4 LA-02 note established)
  //             + 480 FY2025 = 10,932. The old 10,453 was 10,452 + LA City's
  //             single FY2025 row; the delta is the 479 cities that joined it.
  //   counties   1,188 pre-FY2025 (unchanged) + 57 FY2025 = 1,245.
  //   derived    7,650 pre-FY2025 — exactly SCOPE-04's own recorded figure
  //             below — + 972 FY2025 = 8,622. Old 7,652 = 7,650 + LA's 2.
  // Deltas +479 +479 +57 +57 +970 = 2,042, which is #313's own record to the
  // row: 1,072 new (480+480+57+57 less LA's 2 already present) + 970 derived.
  // ⚠ rows == DISTINCT ids on all five (reference_paged_reads_need_total_order).
  'ca-sco-city-exp': 10932,
  'ca-sco-city-rev': 10932,
  'ca-sco-county-exp': 1245,
  'ca-sco-county-rev': 1245,
  'state-acfr-gf': 1448,
  // SCOPE-04, measured from the ACTUAL post-write count, never the estimate.
  // 7,650 = 7,664 eligible − 8 quarantined − 6 excluded. Ids are committed in
  // scripts/data/scope04CreatedIds.json and proven an exact set match against the
  // rows carrying derivation='derived'.
  //
  // ⚠ DO NOT RUN THIS GATE WHILE A LOAD IS IN FLIGHT. Measured the hard way: run
  // mid-write, it reported eight entries OVER-MATCHING by a total of 27 rows —
  // including mn-osa +11 and oh-aos +2, in states SCOPE-04 does not touch at all.
  // Nothing was wrong with any pattern. Paging is LIMIT/OFFSET, so rows inserted
  // during the scan shift later pages and existing rows get counted twice. The
  // fabricated drift looked exactly like a real stale baseline, and the reasoning
  // that "this milestone is CA-only so it cannot have added MN rows" does NOT
  // exonerate the numbers — a racing read double-counts rows that were already
  // there. Re-run after the load: every entry matched exactly.
  // ⚠ +2 on 2026-10-30: LA City's FY2025 all_funds pair gained its derived
  // Total Governmental counterpart, so the scope toggle does not sit a year
  // behind All Funds. The derive run reported `wrote 2 · skipped-existing 7650
  // · failed 0` — it is idempotent on (muni, fy, dataset), so the 7,650
  // existing rows were untouched and keep their ids.
  // TG stays well under all_funds in both datasets and the ratio barely moves
  // (operating 55.9% -> 53.7%, revenue 49.0% -> 48.7% of all_funds).
  // 7,650 pre-FY2025 (the figure recorded just above) + 972 FY2025 = 8,622.
  // Re-measured 2026-11-02 with the four CA entries above; see that block.
  'ca-sco-derived-tg': 8622,
  // AUSTIN-TRAVIS-01, measured 2026-08-19: Austin 32 + Travis County 44. A NEW
  // family, so no pre-existing count moved.
  // Evidence: docs/superpowers/plans/AUSTIN-TRAVIS-01-SCOPE-RECON.md §1.
  'tx-local-acfr-gf': 76,
  // CO-SPRINGS-EPC-01, measured 2026-08-21: Colorado Springs 28 + El Paso
  // County 36. A NEW family, so no pre-existing count moved.
  // Evidence: docs/superpowers/plans/CO-SPRINGS-EPC-01-CLOSEOUT.md section 6.
  // ⚠ 64 -> 88 on 2026-08-30. Knight session 7b EXTENDED this family with the
  // City of Boulder (FY2016-FY2022, 7 years) and Boulder County (FY2021-FY2025,
  // 5 years) = 12 entity-years x 2 datasets = 24 rows. The pre-existing 64
  // (Colorado Springs 28 + El Paso County 36) did not move; this is a family
  // that GREW, which the header permits once explained. A partition count is a
  // measurement with a date, not a constant.
  'co-local-acfr-gf': 88,
  // ALASKA'S FIRST LOCAL ENTITY (2026-10-27). A NEW family, so no pre-existing
  // count moved — the AK STATE node's 40 rows stay with `state-acfr-gf`, a
  // different document, fiscal calendar (July-June) and units convention
  // (thousands). 26 = 13 entity-years x 2 datasets: Municipality of Anchorage
  // FY2012-FY2024.
  // ⚠ THE ELEVEN ABSENT YEARS ARE DOCUMENT GAPS, NOT FETCH FAILURES. muni.org
  // publishes FY2001-FY2011 as four section PDFs each, and every one is an
  // IMAGE-ONLY SCAN (1-48 chars/page against 2,482-2,805 for FY2012+). Declared
  // in scripts/lib/akAcfrSources.mjs and rejected at fetch time by
  // fetchAnchorage.mjs's chars/page guard. None is written as $0.
  // 2026-10-28: GREW from 26 to 139 with Alaska's six largest boroughs — the
  // same statement and column, so the family grew rather than a lookalike
  // appearing beside it (the co-local-acfr-gf precedent two entries up).
  //   Anchorage FY2012-2024                     13 yrs x 2 =  26
  //   Kenai Peninsula / Juneau / Ketchikan Gateway / Kodiak Island
  //                      FY2016-2025   4 x 10 yrs x 2 =  80
  //   Matanuska-Susitna  FY2016-2021, 2024-2025  8 yrs x 2 =  16
  //   Fairbanks North Star  8 revenue + 9 operating    =  17
  //                                                      ----
  //                                                       139
  // ⚠ THE SEVEN ABSENT ENTITY-YEAR-MODES ARE DOCUMENT GAPS, NOT FETCH
  // FAILURES — all 60 borough PDFs downloaded and passed every guard. Mat-Su
  // FY2022/FY2023 lose their column grid (verified identical in the borough's
  // OWN matsugov.us copies, so the damage is the publisher's); Fairbanks
  // FY2018 revenue has its section header absorb the first data row's value;
  // Fairbanks FY2019 splits labels and numbers into separate text blocks. Each
  // is declared in scripts/extractAkBorough.py with its cause. None is $0.
  //
  // ⭐ WAVE 1 (2026-10-28) adds 114 = 57 entity-years x 2 datasets:
  //   North Slope / Northwest Arctic / Petersburg / Wrangell
  //                      FY2016-2025   4 x 10 yrs x 2 =  80
  //   City and Borough of Sitka  FY2016-2025 less FY2018  9 yrs x 2 =  18
  //   Aleutians East     FY2016, FY2019-2025   8 yrs x 2 =  16
  //                                                      ----
  //                                               139 + 114 = 253
  // ⚠ ALEUTIANS EAST FY2017 AND FY2018 ARE NOT GAPS — the Federal Audit
  // Clearinghouse holds NO FILING for those years, because a single audit is
  // only filed in a year the auditee spends enough federal money to require
  // one. A year with no document is a coverage limit, not a failed read.
  // ⚠⚠ SITKA FY2018 IS A GAP, and the most dangerous kind: a CIPHERED TEXT
  // LAYER that extracts ~1,900 chars/page of wrong characters, so the fetcher's
  // image-scan density guard passes it and its AUDITEE-IDENTITY guard is what
  // rejected it. Declared in scripts/extractAkBorough.py. Not $0.
  //
  // ⭐⭐ WAVE 2 (2026-10-29) adds 56 = 28 entity-years x 2 datasets, COMPLETING
  // ALASKA'S COUNTY-EQUIVALENT LAYER — all 19 organized boroughs plus Anchorage:
  //   Bristol Bay Borough          FY2016-2025 less FY2024   9 yrs x 2 =  18
  //   Haines Borough               FY2016-2025 less FY2017   9 yrs x 2 =  18
  //   City and Borough of Yakutat  FY2020/21/23/24/25        5 yrs x 2 =  10
  //   Lake and Peninsula Borough   FY2016/17/21/22/23        5 yrs x 2 =  10
  //                                                            ----
  //                                                     253 + 56 = 309
  // ⚠⚠ TWO MORE CIPHERED TEXT LAYERS — Bristol Bay FY2024 and Yakutat FY2018,
  // the same defect as Sitka FY2018: ~1,700 chars/page of WRONG characters, so
  // the density guard passes and the auditee-identity guard is what rejects.
  // Declared, never $0.
  // ⚠ The other absent years are NOT gaps. FAC holds no filing for Haines
  // FY2017, Yakutat FY2016/17/19/22, or Lake and Peninsula FY2018/19/20/24/25.
  // ⏭ Alaska's CITY layer is a different question and is NOT in this count:
  // ~145 cities exist and FAC covers ~43 of them, with ragged year ranges.
  'ak-local-acfr-gf': 309,
  // HAWAII'S WHOLE LOCAL LAYER — the state has no municipalities at all, so
  // these four counties are all of it. 67 = Honolulu 20 (FY2016-FY2025 x 2) +
  // Maui 20 (FY2016-FY2025 x 2) + Kaua'i 18 (FY2016-FY2024 x 2) + Hawaii
  // County 9.
  // ⚠ HAWAII COUNTY IS 9, NOT 18, AND EVERY ABSENCE IS A DOCUMENT GAP rather
  // than a fetch failure — each declared with its measured cause in the GAPS
  // table of scripts/processHiCounties.js. FY2018 and FY2023 are IMAGE-ONLY
  // SCANS (238 and 250 chars/page against a healthy 1,779-2,208 across the
  // other 36 filings); FY2017 and FY2020 have DEGRADED OCR TEXT LAYERS that
  // the density guard passes (`COLTNTYOF HAWAII`, commas rendered as periods,
  // digits as brackets) and whose digits are misread, so repairing punctuation
  // would publish confident wrong money; FY2019 loses its REVENUE side only,
  // where `Other` prints `2,506 ,7 91` in three fragments. None is written as
  // $0, and the county's own site is 403 to every client so no second
  // publisher is reachable.
  // ⚠ Kaua'i and Hawaii County stop at FY2024 because they have NOT FILED
  // FY2025 — confirmed live against api.fac.gov on 2026-10-29, not inferred
  // from a stale bulk snapshot.
  // ⭐ CITY OF LOS ANGELES — the AUDITED series, 2026-10-31. 20 = 10 fiscal
  // years (FY2016-FY2025, the full span the Federal Audit Clearinghouse holds
  // for this filer) x 2 datasets. A NEW family, so no pre-existing count moved.
  // ⚠ Every one of the twenty ties to its own printed total at exactly $0;
  // scripts/extractLaCityAll.mjs is the gate and reports the delta per run.
  'la-city-acfr-gf': 20,
  'hi-local-acfr-gf': 67,
  // Knight session 7b — KANSAS'S FIRST LOCAL ENTITIES. A NEW family, so no
  // pre-existing count moved. 84 = 42 entity-years x 2 datasets: City of
  // Wichita FY2000-FY2025 less FY2001 and FY2008 (24 years) and Sedgwick County
  // FY2006-FY2024 less FY2019 (18 years).
  // ⚠ THE FOUR ABSENT YEARS ARE DOCUMENT GAPS, NOT FETCH FAILURES, and each is
  // declared in scripts/extractCoKsAll.mjs: Wichita FY2001 and FY2008 are
  // image-only scans; Sedgwick County FY2005 is a dead link in the county's own
  // archive; Sedgwick County FY2019's statement page carries a custom font
  // encoding under which NO NUMBER survives extraction. None is written as $0.
  // ⚠ This count WILL rise if the FY2019 recovery via FAC lands. Re-measure
  // with evidence then.
  'ks-local-acfr-gf': 84,
  // Knight session 7a (Michigan's first local entities), measured from the
  // ACTUAL post-write count on 2026-08-30. A NEW family, so no pre-existing
  // count moved. Detroit and Wayne County, FY2010-FY2025 with no gaps.
  //
  // ⚠ 64 EACH, NOT 128 BETWEEN THEM. Michigan is the first family in TT to write
  // TWO scopes for the same entity-year, so every filing produces one
  // general-fund row and one governmental-funds row per dataset type:
  //   32 entity-years x 2 dataset types = 64 rows per scope, 128 in total.
  // `treasury_sync_city_budget` keys on fund_scope + basis, so the two series
  // coexist rather than overwrite — the same keying that made
  // project_sync_city_budget_not_source_safe dangerous when scope was OMITTED.
  // ⭐ RE-MEASURED IN THE TABLE 2026-10-06, after the statewide F-65 sweep.
  // 64 each was the PILOT-ERA count from SCOPE-01 Task 1; the sweep landed
  // 1,856 units and the gate had been refusing to write ever since.
  //
  // PER HALF: 58,228 rows / 58,228 DISTINCT ids / 32 strings / 1,856 entities,
  // and ZERO of those strings is claimed by any other registry entry. The two
  // halves sum to 116,456 — the MI F-65 statewide total on record — and the
  // 1,856 entities reconcile with that sweep's own unit count exactly.
  //
  // NOT a pattern bug: the pattern is anchored ^...$ on the full Michigan
  // Treasury F-65 title and discriminates the two halves only by the literal
  // "general fund" vs "governmental funds". It cannot reach another publisher.
  // The table grew; the pattern did not change.
  'mi-treasury-f65-gf': 58228,
  'mi-treasury-f65-tg': 58228,
  // NC-DURHAM-AVL-01, measured 2026-08-25: City of Durham 32 + Durham County 42
  // + City of Asheville 28 + Buncombe County 36. A NEW family, so no
  // pre-existing count moved.
  // ⚠ This count moved TWICE after the first load, both times because a series
  // that looked complete was not. 116 -> 134: Asheville rose 10 -> 28 when nine
  // years the city had DELINKED (not deleted) were recovered from Wayback
  // snapshots of its own page. 134 -> 138: Buncombe rose 32 -> 36 when FY2009
  // and FY2010, recorded as "never published", turned out to sit under a FOURTH
  // naming convention (cafr09/cafr.pdf, cafr10/CAFR10.pdf) that is live on the
  // county's own host. Both times the partition gate REFUSED THE WRITE first.
  // Remaining exclusions are documented per entity in ncAcfrSources.mjs.
  // Evidence: docs/superpowers/plans/NC-DURHAM-AVL-01-CLOSEOUT.md section 6.
  'nc-local-acfr-gf': 210,
  // Knight session 6a (South Carolina's first two cities), measured from the
  // ACTUAL post-write count on 2026-08-30, never from an estimate. A NEW family,
  // so no pre-existing count moved.
  //
  // 38 = 19 entity-years x 2 datasets: City of Myrtle Beach FY2016-FY2025 (10)
  // and City of Columbia FY2016-FY2018 + FY2020-FY2025 (9).
  //
  // ⚠ THE MISSING YEAR IS COLUMBIA FY2019, AND IT IS ABSENT BY DECISION. Both
  // available copies of that ACFR are SCANS: the Federal Audit Clearinghouse
  // copy carries a defective OCR text layer (it renders `20 ,775,337` with an
  // embedded space and `State government` as `Slate government`), and the city's
  // own copy has no text layer at all — 1,900 characters across 169 pages. The
  // year is reported as a gap rather than written as $0, and it is NOT expected
  // to appear later unless someone decides money read off an image is
  // acceptable. If this count ever reads 40, that decision was made somewhere
  // and needs to be in the recon document, not in this number.
  // ⚠ 38 -> 74 on 2026-09-03: the South Carolina city wave 1 added City of
  // Charleston (FY2016-FY2025) and Town of Mount Pleasant (FY2018-FY2025),
  // 36 rows. The pre-existing 38 did not move.
  //
  // ⚠ THE PATTERN WAS INTERROGATED BEFORE THIS NUMBER WAS TOUCHED: 74 rows over
  // 74 distinct ids, 0 rows outside South Carolina, exactly 4 entities
  // (Charleston, Columbia, Mount Pleasant, Myrtle Beach), exactly 2 dataset
  // types, 74 distinct source strings, 0 duplicate (entity, year, dataset) keys,
  // and uniform general_fund / actual / audited_gaap. The family grew because a
  // load added members, not because a pattern widened past its evidence.
  //
  // ⚠⚠ `entity_type` is now city AND town — Mount Pleasant is a town in the
  // Census file and in its own filings, and that is part of its identity.
  // ⚠⚠ And the months are NOT uniform: Charleston is 1, the other three are 7.
  // ⚠ 74 -> 114 on 2026-09-03: city wave 2 added City of Rock Hill and City of
  // Greenville, FY2016-FY2025 each, 40 rows. 38 (session 6a) -> 74 (wave 1) ->
  // 114. No pre-existing count moved.
  //
  // ⚠ THE PATTERN WAS INTERROGATED FIRST: 114 rows over 114 DISTINCT ids, 0 rows
  // outside South Carolina, exactly 6 entities, 2 dataset types, 114 distinct
  // source strings, 0 duplicate (entity, year, dataset) keys, uniform
  // general_fund / actual / audited_gaap. 57 entity-years x 2 = 114, and the
  // per-entity year counts still read Columbia 9 (FY2019 absent by decision) and
  // Mount Pleasant 8 (no FAC filing before FY2018).
  //
  // ⚠⚠ Non-uniform BY DESIGN: entity_type is city AND town, and Charleston runs
  // a JANUARY fiscal year while the other five run July.
  //
  // ⚠ 114 -> 138 on 2026-09-03: city wave 3 added Town of Summerville and City
  // of Goose Creek, 6 years each, 24 rows. 38 (session 6a) -> 74 (wave 1) ->
  // 114 (wave 2) -> 138. No pre-existing count moved.
  //
  // ⚠ THE PATTERN WAS INTERROGATED FIRST, and a count is a MEASUREMENT WITH A
  // DATE: 138 rows over 138 DISTINCT ids, read PAGED with distinct-id ==
  // row-count asserted over all 269,960 rows; 0 rows outside South Carolina;
  // exactly 8 entities; 2 dataset types; 138 distinct source strings; 0
  // duplicate (entity, year, dataset) keys; 0 non-positive totals; uniform
  // general_fund / actual / audited_gaap. 69 entity-years x 2 = 138, and the
  // per-entity year counts read Columbia 9 (FY2019 absent by decision), Mount
  // Pleasant 8 (no FAC filing before FY2018), and Summerville 6 and Goose Creek
  // 6 (a Single Audit is filed only when federal awards reach $750k). The family
  // grew because a load added members, not because a pattern widened past its
  // evidence.
  //
  // ⚠⚠ AND SUMMERVILLE CARRIES **TWO** FISCAL MONTHS — the probe reads `months
  // 1/7` for that one entity, because the town moved from a December to a June
  // fiscal year inside the loaded window. That is the first entity in this
  // campaign to do so, it is correct, and a uniformity check over this family
  // must not treat it as a defect.
  //
  // ⚠ 138 -> 146 on 2026-09-03: City of North Charleston, FOUR years of ten
  // (FY2021, FY2022, FY2024, FY2025), 8 rows. No pre-existing count moved.
  //
  // ⚠ THE PATTERN WAS INTERROGATED FIRST: 146 rows over 146 DISTINCT ids, read
  // PAGED with distinct-id == row-count asserted across the whole table; 0 rows
  // outside South Carolina; exactly 9 entities; 2 dataset types; 146 distinct
  // source strings; 0 duplicate (entity, year, dataset) keys; 0 non-positive
  // totals; uniform general_fund / actual / audited_gaap.
  //
  // ⚠⚠ THIS FAMILY IS NOW DELIBERATELY RAGGED, and a uniformity check over it
  // must not read that as a defect. Year counts run 10, 10, 10, 9, 8, 6, 6, 4;
  // entity_type is city AND town; and the fiscal month is 1 for Charleston and
  // Goose Creek, 7 for four others, and BOTH for Summerville, which changed its
  // fiscal year inside the loaded window.
  //
  // ⚠ 146 -> 166 on 2026-09-03: City of Spartanburg, a FULL ten years
  // (FY2016-FY2025), 20 rows. No pre-existing count moved.
  //
  // ⚠ THE PATTERN WAS INTERROGATED FIRST: 166 rows over 166 DISTINCT ids, read
  // PAGED with distinct-id == row-count asserted across the whole table; 0 rows
  // outside South Carolina; exactly 10 entities; 2 dataset types; 166 distinct
  // source strings; 0 duplicate (entity, year, dataset) keys; 0 non-positive
  // totals; uniform general_fund / actual / audited_gaap.
  //
  // ⚠⚠ THE FAMILY IS DELIBERATELY RAGGED and a uniformity check must not read
  // that as a defect: year counts run 10, 10, 10, 10, 9, 8, 6, 6, 4;
  // entity_type is city AND town; the fiscal month is 1 for two entities, 7 for
  // five, and BOTH for Summerville, which changed its fiscal year mid-window.
  //
  // ⚠ 166 -> 206 on 2026-09-04 (wave 4): City of Sumter and City of Florence,
  // FY2016-FY2025 each, 20 rows apiece. No pre-existing count moved.
  //
  // ⚠⚠ THE FAMILY IS STILL DELIBERATELY RAGGED and a uniformity check must not
  // read that as a defect. MEASURED in the database after the write, not derived
  // from the roster: 206 rows over 206 DISTINCT ids and 12 distinct
  // municipality_ids, with year counts 10, 10, 10, 10, 10, 10, 10, 9, 8, 6, 6, 4
  // (Columbia is 9 — FY2019 exists only as defective scans; North Charleston is
  // 4 of 10). entity_type is city AND town; the fiscal month is 1 for two
  // entities, 7 for nine, and BOTH for Summerville, which changed its fiscal
  // year inside the loaded window.
  // ⚠ Wave 5 adds Town of Hilton Head Island — NINE years x 2 datasets = 18,
  // taking 206 to 224. Nine, not ten: FY2016 is absent at both publishers. And
  // nine, not eight: FY2020 has no federal filing and comes from the TOWN's own
  // publisher, the first year in this family sourced outside FAC.
  'sc-local-acfr-gf': 224,
  // Knight session 6b (Tennessee's first local entity), measured from the ACTUAL
  // post-write count on 2026-08-30. A NEW family, so no pre-existing count moved.
  // 20 = 10 fiscal years (FY2016-FY2025) x 2 datasets, ONE entity — Metro
  // Nashville is a consolidated government and is deliberately a single row in
  // `municipalities`, not a city plus a county (spec §4.5).
  'tn-local-acfr-gf': 20,
  // Knight session 3 (Florida DFS), measured from the ACTUAL post-write count on
  // 2026-08-29, never from an estimate. A NEW family, so no pre-existing count
  // moved: the gate reported every other entry unchanged in the same run.
  //
  // 190 = 95 entity-years x 2 datasets, across 28 source strings (14 fiscal years
  // x {Expenditure by Function, Revenue by Source}). The seven entities span
  // FY2012-FY2025 = 98 possible entity-years; THREE are absent because those
  // governments had not filed FY2025 when the workbooks were fetched — Miami-Dade,
  // Leon and Bradenton. 98 - 3 = 95.
  //
  // ⚠ THAT SHORTFALL IS THE NUMBER TO WATCH. FY2025 is still filling: 1,281
  // entities had filed statewide against 1,918 for FY2024. When those three file,
  // a re-run of the loader will legitimately raise this to as much as 196, and
  // that is a re-measurement, not a pattern bug — the same distinction
  // basisRegistry.mjs's `city-adopted-budget-doc` entry had to make for San
  // Francisco's cron sync. Check WHICH rows appeared before editing the number.
  // ⭐ RE-MEASURED IN THE TABLE 2026-10-06, after the FL DFS statewide sweep
  // (#132). 190 was the pilot-era count; the sweep landed 479 governments.
  // 12,764 rows / 12,764 DISTINCT ids / 34 strings / 479 entities, zero strings
  // claimed by any other entry. The 479 entities reconcile with that sweep's
  // own government count exactly. Pattern unchanged and still anchored on the
  // full "Florida DFS Annual Financial Report" title.
  'fl-dfs-afr': 12764,
  // The sixteen entity-published city/state ACFR families, measured 2026-08-19.
  // Evidence: docs/superpowers/plans/ACFR-GF-CLASSIFICATION-RECON.md.
  // 106 + 64 + 34 + 56 = 260. All NEW families; no pre-existing count moved.
  'or-city-acfr-gf': 106,       // Bend 36, Sherwood 22, Beaverton 12, Hillsboro 10,
                                // Tualatin 10, Cornelius 8, Tigard 8
  'az-muni-acfr-gf': 64,        // Tucson 20, Marana 12, Oro Valley 12, Sahuarita 12,
                                // South Tucson 8
  'seattle-city-acfr-gf': 34,
  'state-acfr-gf-by-name': 56,  // Minnesota 36, Ohio 12, Virginia 8
  // RE-MEASURED 2026-10-06: 286 -> 308, exactly +22, with nothing else moved.
  // The 22 are Redmond, WA (MCAG 0425) — 11 fiscal years x operating+revenue,
  // loaded this milestone. The pattern is byte-identical to the one that
  // measured 286: the table changed underneath, which this header permits once
  // explained. Evidence: docs/superpowers/specs/2026-10-06-redmond-duvall-
  // accounting-basis-design.md §2 and docs/superpowers/plans/REDMOND-RECON.md.
  //
  // ✅ CONFIRMED BY A PASSING SCOPED RUN: `--only wa-sao` reported
  // "claims exactly what Task 1 measured" and wrote 308 rows. The number is
  // therefore validated in place, not merely asserted.
  //
  // ✅ RESOLVED. This block used to warn that the UNSCOPED gate still failed on
  // six problems across five other entries (mi-treasury-f65, fl-dfs-afr, the
  // two pa-dced-clgs30 entries and in-county-acfr-tg). Those were re-measured
  // in 155c5e35 and the warning was already stale when phase 2 began; it is
  // cleared here rather than left standing, because a false "this gate is
  // known-red" note is how a real failure gets waved past.
  //
  // MEASURED 2026-10-06, unscoped, after Duvall: "every entry claims exactly
  // what Task 1 measured, nothing double-claimed, nothing lost" —
  // claimed 276,278 + unknown 10,781 = 287,059.
  //
  // ⚠ Do NOT clear a future failure with --force: that writes EVERY entry,
  // including the ones the gate is flagging as over-matching. `--only
  // <entryId>` exists for that — it writes one entry, and only when that entry
  // is itself clean and in no overlap.
  // RE-MEASURED 2026-10-06 (phase 2): 308 -> 328, exactly +20 = Duvall's
  // 10 fiscal years x operating+revenue. Same byte-identical pattern again.
  //
  // ⚠⚠ DUVALL'S SCOPE IS NOT INHERITED FROM THE ENTRY'S EVIDENCE. This entry
  // was evidenced on Spokane and Tacoma GAAP statements, which Duvall's
  // documents do not resemble — different caption, different column ORDER,
  // the memo column printed FIRST. The scope claim is re-established on
  // Duvall's own page in scripts/data/fundScopeRegistry.mjs; read that before
  // assuming the 20 new rows are covered by the old evidence.
  'wa-sao': 328,
  'mn-osa': 21794,
  'oh-aos': 6616,
  // ── MA DLS (MA-01) ────────────────────────────────────────────────────────
  // 8403 + 6663 + 1750 = 16,816, the whole MA DLS family.
  //
  // ⚠ 8403 IS DELIBERATELY THE POST-RELABEL COUNT, and the gate will FAIL at
  // 6843 until the 1,560 rows still labelled "MA DLS Schedule A — Special
  // Revenue Funds" are corrected to "MA General Fund Expenditures". That is the
  // intended ordering, enforced rather than remembered: classification is per
  // SOURCE STRING, so classifying first would require an entry whose pattern
  // matches a label MA-01-RECON.md §4a proves false — writing a wrong statement
  // into the audit trail of record. Fix the label, then this passes.
  //
  // Both counts were measured directly, not derived: the patterns were run
  // against all 3,824 distinct data_source strings before the entries were
  // written, matching 351 / 351 / 350 strings with zero over-match and zero
  // collision with an existing entry.
  // +5 and +5 for Cambridge (migration 20260818000400). Cambridge's FY2021-2025
  // rows were labelled 'cambridge-open-data' but are byte-identical to
  // docs/MA/GenFund{Expenditures,Revenues}{2021..2025}.xlsx on all 10 rows, so it
  // is the same DLS source as the other 350 municipalities wearing a third wrong
  // label. Before that fix ma-dls-gf-rev-by-source matched 350 strings, not 351 —
  // Cambridge was the missing one, which is what led to finding this.
  // Cambridge FY2026 is NOT included: revenue equals operating exactly
  // ($992,181,320), the balanced-adopted-budget signature, and no FY2026 workbook
  // exists. It stays 'cambridge-open-data' and stays unknown.
  // ⭐ RE-MEASURED 2026-12-02: 8,408 → 8,411. TABLE GREW; the pattern is
  // untouched. Distinguished from a pattern bug by the test this file's header
  // sets out, not by assumption:
  //
  //   ma-dls-gf-exp   8,411 rows / 8,411 DISTINCT ids / 351 strings / 351 entities
  //   ma-dls-gf-rev   8,412 rows / 8,412 DISTINCT ids / 351 strings / 351 entities
  //
  // STRINGS AND ENTITIES DID NOT MOVE — still 351 and 351, the same numbers
  // recorded above. So no new source string is claimed and no new municipality
  // appeared: the three rows are a new FISCAL YEAR for three towns already in
  // the entry. rows == DISTINCT ids, so no paged read duplicated anything, and
  // the revenue side is unmoved at its recorded 8,412, so nothing else drifted.
  //
  // ⭐⭐ RECONCILED AGAINST THAT LOAD'S OWN RECORD, which is what makes this a
  // measurement rather than a number chosen to make the gate pass:
  // scripts/data/maFy2025LateFilingsCreatedIds.json holds EXACTLY THREE ids,
  // and they are exactly the three rows carrying fund_scope `unknown` —
  //   Brockton FY2025  $569,559,551   e4226da8…
  //   Hopedale FY2025  $ 31,947,362   cf1a01a6…
  //   Orange   FY2025  $ 28,125,112   79daf347…
  // — with nothing left over on either side.
  //
  // ⚠ WHY IT SAT BROKEN FOR 18 DAYS. The rows were created 2026-11-14, cited
  // and correct, and were registered against the frozen invariant — so every
  // gate that counts ROWS stayed green and only the whole-table fund-scope gate
  // went red, which nothing runs on a schedule. It surfaced on 2026-12-02 only
  // because an unrelated Iowa load ran the same gate.
  //
  // ⚠ Basis is unaffected: `ma-dls-gf-exp` has no entry in basisRegistry or
  // auditGradeRegistry, so `unknown` is this family's normal state on those
  // axes and EXPECTED_BASIS_ROWS needs nothing.
  'ma-dls-gf-exp': 8411,
  // ⚠⚠ 6,663 → 8,412 on 2026-11-14 (20261114130000), because the former
  // `ma-dls-gf-rev-by-source` entry MERGED IN. Those 1,749 rows were never a
  // different product — same Schedule A report, same scope, same 11 root names,
  // same 351 municipalities, and all 8,412 rows already cited the identical
  // ScheduleA.GeneralFund URL on islAmountType=Revenues. They were split from
  // these only by load vintage (FY2021-2025 vs FY2002-2020).
  // MEASURED after the migration, not derived: 6,663 + 1,749 = 8,412, over one
  // continuous FY2002-2025 series, 351 distinct source strings.
  'ma-dls-gf-rev': 8412,
  // ⛔ `ma-dls-gf-rev-by-source` IS GONE (20261114130000) — merged into
  // ma-dls-gf-rev above, not deleted from the fleet. Do not re-add it: an
  // expectation whose registry entry no longer exists is a measurement of
  // nothing, dressed as a covered family. Nothing caught that until this merge,
  // so tests/fundScope.test.mjs now checks BOTH directions.
  // ⭐ MEASURED 2026-11-14 with the entry's own anchored pattern: 6 rows —
  // Hudson FY2024/FY2025, Holyoke FY2025, Florida FY2025, Gill FY2025,
  // Gosnold FY2025. ⚠ This number should NOT grow. It counts municipality-
  // years that never filed Schedule A and so kept a Revenue-by-Source figure;
  // when one of them files, the row moves BACK to a General Fund entry the way
  // 20261114090000 moved four of them, and this count goes DOWN.
  'ma-dls-rev-by-source-total-receipts': 6,
  // ⚠⚠ NEW 2026-09-11 alongside the fundScopeRegistry entry of the same id.
  // 106, MEASURED IN THE TABLE with the entry's own anchored pattern (106 rows /
  // 106 DISTINCT ids / 5 entities / FY2012-FY2025), not derived from the roster.
  // Expected to move to roughly 16,878 once the FY2012-FY2024 sweep commits;
  // re-measure then rather than pre-writing it.
  //
  // ✅ RESOLVED 2026-10-06 — the session this note asked for.
  // This file was INERT FROM #132 (2026-09) TO 2026-10-06: five entries carried
  // pilot-era counts or none at all while four statewide sweeps landed, so the
  // gate refused to write for roughly a month. It failed CLOSED and every
  // loader writes fund_scope directly, so NOTHING WAS EVER MIS-STAMPED — but a
  // gate that cannot run is measuring nothing, which is how an invariant stops
  // being read. All six problems are now re-measured above with evidence, and
  // tests/fundScope.test.mjs pins every one so the same drift is a test
  // failure rather than a silent refusal.
  // ⭐ RE-MEASURED IN THE TABLE 2026-09-12 after the statewide sweep:
  // 16,878 rows / 16,878 DISTINCT ids / 28 strings / 659 entities.
  // ⭐ MEASURED IN THE TABLE 2026-10-06. These three families had NO entry at
  // all, which the gate reports as "claims N rows but has no EXPECTED_ROWS
  // entry" — a different failure from a stale count and a worse one: an entry
  // with no expectation is claiming rows nobody ever measured.
  //
  // PA DCED statewide sweep (#133). The two halves are one sweep split by
  // scope, exactly like Michigan's:
  //   muni   50,034 rows / 50,034 DISTINCT ids / 20 strings / 2,553 entities
  //   county  1,044 rows /  1,044 DISTINCT ids / 20 strings /    66 entities
  // They sum to 51,078 rows across 2,619 governments, which is that sweep's
  // own recorded total. Zero strings claimed by another entry.
  // ⚠ The two patterns differ ONLY in "all funds" vs "governmental funds";
  // PA publishes both presentations, so the split is the publisher's, not ours.
  'pa-dced-clgs30-muni': 50034,
  'pa-dced-clgs30-county': 1044,
  // Indiana county ACFR route. 198 rows / 198 DISTINCT ids / 198 strings /
  // 17 entities — one string per county x fiscal year x mode, which is why
  // strings equals rows here and nowhere else in this table. The 17 entities
  // are the 17 GAAP-filing counties that route established.
  'in-county-acfr-tg': 198,
  'in-gateway-afr': 16878,
  // NY OSC city AFRs, loaded 2026-10-11 (Task 10). MEASURED against the live
  // table, not carried over from the plan's arithmetic. House style —
  // rows / DISTINCT ids / strings / entities:
  //
  //     ny-osc-city-general-fund        3294 / 3294 / 54 / 61
  //     ny-osc-city-total-governmental  3063 / 3063 / 54 / 61
  //
  // rows == DISTINCT ids on both, which is the guard against a paged read
  // duplicating rows. 54 strings each = 27 fiscal years x 2 datasets. All 61
  // entities appear in both scopes. 3294 + 3063 = 6357, equal to the loader's
  // own count of rows written. No string is claimed by more than one entry.
  //
  // ⚠ THE TWO SCOPES ARE DELIBERATELY UNEQUAL, unlike the Michigan halves
  // above. 3294 - 3063 = 231, and those 231 city-years are exactly the ones
  // whose total_governmental was refused because the `CS` fund prefix is
  // unresolved against the ARM. They are confined to FY1995-2000: General
  // Fund is 61 in all 27 years, while Total Governmental runs 35/38/44/45/45/47
  // (expenditure) and 34/38/43/44/44/44 (revenue) across FY1995-2000 and 61
  // everywhere after. The shortfalls sum to 112 + 119 = 231.
  // See scripts/data/nyOscFundPrefixes.mjs for why CS stays unregistered, and
  // do NOT "fix" the inequality by registering it on inference.
  'ny-osc-city-general-fund': 3294,
  'ny-osc-city-total-governmental': 3063,
  // NY OSC SCHOOL DISTRICT AFRs, loaded 2026-10-11. MEASURED against the live
  // table after the load, not carried over from the plan — the plan's estimate
  // was ~85,400 and the truth is 82,564. House style —
  // rows / DISTINCT ids / strings / entities:
  //
  //     ny-osc-school-general-fund        43163 / 43163 / 62 / 717
  //     ny-osc-school-total-governmental  39401 / 39401 / 62 / 714
  //
  // rows == DISTINCT ids on both, the guard against a paged read duplicating
  // rows. 62 strings each = 31 fiscal years x 2 datasets. 43163 + 39401 =
  // 82564, equal to the loader's own count of rows written.
  //
  // ⚠ THE TWO SCOPES ARE DELIBERATELY UNEQUAL, for the same reason as the
  // cities above but with a different retired prefix set. 43163 - 39401 =
  // 3762, and those 3,762 district-years are exactly the ones whose
  // total_governmental was refused because `CS`, `TN` or `B` is unresolved
  // against the district manual. Every one of them is FY1995-FY2012; the
  // measured per-year shortfall is 1995:928 1996:858 1997:295 1998:377
  // 1999:321 2000:331 2001:325, then 34/35/35/31/37/37/37/34/42 across
  // FY2002-FY2010, then 2011:1 and 2012:4, and ZERO from FY2013 onward — the
  // schema-era boundary. General Fund is never refused: `A` is unambiguous.
  //
  // ⚠ 714 entities on total_governmental, not 717. Belmont, South New Berlin
  // and Mayville School Districts carry a General Fund row but NO
  // total_governmental row in any year, because every year they filed contains
  // a retired prefix. That is the refusal rule working, not missing data.
  //
  // See scripts/data/nyOscSchoolFundPrefixes.mjs for why CS/TN/B stay
  // unregistered. ⚠ `CS` is retired in the CITY data over the same era and the
  // obvious CS->MS rename was tested there and DISPROVED — do NOT "fix" this
  // inequality by registering them on inference.
  'ny-osc-school-general-fund': 43163,
  'ny-osc-school-total-governmental': 39401,
  // ⏳ NY OSC TOWN / VILLAGE / COUNTY AFRs — finishing New York, 2026-10-19.
  // 933 towns + 561 villages + 57 counties, FY1995-FY2025.
  //
  // ⚠⚠ THESE SIX ARE PLACEHOLDERS UNTIL EACH CLASS IS LOADED AND MEASURED.
  // Zero is the truthful value for a family with no rows in the table, and it
  // is what makes the partition gate catch the load rather than wave it
  // through: a registry entry with no EXPECTED_ROWS at all is what
  // tests/fundScope.test.mjs refuses. Each line is replaced with the MEASURED
  // count in the same commit as its load, in the house style above —
  // rows / DISTINCT ids / strings / entities — never with the plan's
  // arithmetic. The districts' plan predicted ~85,400 and the truth was
  // 82,564; that gap is the reason this file does not accept predictions.
  //
  // Expect the two scopes to be UNEQUAL in every class, by the same mechanism
  // as the cities and districts: 1,630 entity-years carry a prefix the ARM
  // does not name, so their total_governmental is refused rather than summed
  // short. All 1,630 are FY1995-FY2001, and `CS` is nearly all of them —
  // Town 808 (CS 807, EB 3, T 1), Village 651 (CS 650, F 1, C 1), County 171
  // (CS 166, EB 5). General Fund is never refused: `A` is unambiguous.
  // ⚠ Do NOT "fix" the inequality by registering CS on inference. The
  // CS->MS rename was tested on the city archive and DISPROVED.
  // ✅ TOWNS LOADED 2026-10-19/20. MEASURED against the live table after the
  // load. House style — rows / DISTINCT ids / strings / entities:
  //
  //     ny-osc-town-general-fund        56960 / 56960 / 62 / 933
  //     ny-osc-town-total-governmental  55754 / 55754 / 62 / 933
  //
  // rows == DISTINCT ids on both. 62 strings each = 31 fiscal years x 2
  // datasets. 56960 + 55754 = 112714, equal to the loader's own count and to
  // its dry run. All 933 towns appear in both scopes, in all 31 years.
  //
  // ⚠ 56960 - 55754 = 1206 refused total_governmental cells: CS 1198, six
  // carrying CS and EB together, and T 2. All FY1995-FY2001.
  'ny-osc-town-general-fund': 56960,
  'ny-osc-town-total-governmental': 55754,
  // ✅ VILLAGES LOADED 2026-10-19. MEASURED against the live table after the
  // load. House style — rows / DISTINCT ids / strings / entities:
  //
  //     ny-osc-village-general-fund        33539 / 33539 / 62 / 561
  //     ny-osc-village-total-governmental  32518 / 32518 / 62 / 561
  //
  // rows == DISTINCT ids on both. 62 strings each = 31 fiscal years x 2
  // datasets. 33539 + 32518 = 66057, equal to the loader's own count and to
  // its dry run. All 561 villages appear in both scopes.
  //
  // ⚠ 33539 - 32518 = 1021 refused total_governmental cells: CS 1018, C 2,
  // and one cell carrying CS and F together. All FY1995-FY2001.
  //
  // ⚠⚠ FOUR VILLAGE-YEARS ARE ABSENT FROM BOTH SCOPES, and that is the point
  // of them: Schoharie FY2020, Kiryas Joel FY2021 and Middleburgh FY2021 each
  // file a FULL YEAR AND A SEVEN-MONTH STUB under one CALENDAR_YEAR, and
  // Bloomingburg FY2023 files a single 425-day period. Summing any of them
  // would publish more than twelve months as a year. See spec §6.
  'ny-osc-village-general-fund': 33539,
  'ny-osc-village-total-governmental': 32518,
  // ✅ COUNTIES LOADED 2026-10-19. MEASURED against the live table after the
  // load. House style — rows / DISTINCT ids / strings / entities:
  //
  //     ny-osc-county-general-fund        3532 / 3532 / 62 / 57
  //     ny-osc-county-total-governmental  3204 / 3204 / 62 / 57
  //
  // rows == DISTINCT ids on both, the guard against a paged read duplicating
  // rows. 62 strings each = 31 fiscal years x 2 datasets. 3532 + 3204 = 6736,
  // equal to the loader's own count of rows written and to its dry run.
  //
  // ⚠ THE TWO SCOPES ARE DELIBERATELY UNEQUAL. 3532 - 3204 = 328 refused
  // total_governmental cells: CS 319 (FY1995-2001) and EB 9 (FY2008-2012).
  // ⚠ 328, not 342. The 171 affected county-years do NOT multiply by two,
  // because a prefix is refused PER SECTION — a county-year carrying CS only
  // in its expenditure rows loses its expenditure total_governmental and
  // keeps its revenue one.
  // ⚠ All 57 counties appear in BOTH scopes, unlike the districts' 717/714:
  // no county filed a retired prefix in every year it filed.
  'ny-osc-county-general-fund': 3532,
  'ny-osc-county-total-governmental': 3204,
  // SCOPE-01-RECON.md §12, measured 2026-10-09 against the live table.
  // The cities' OWN portals, added to close 4 of the 21 scope seams. Four NEW
  // families, so no pre-existing count moved.
  //   rows / DISTINCT ids / strings / entities, the house style:
  //     sf-own-portal-exp   4 / 4 / 1 / 1   FY2025-2028 (the cron loads four years)
  //     sf-own-portal-rev   4 / 4 / 1 / 1   FY2025-2028
  //     sd-own-portal-exp   1 / 1 / 1 / 1   FY2025 only
  //     sd-own-portal-rev   1 / 1 / 1 / 1   FY2025 only
  // rows == distinct ids on all four, so no paged read duplicated anything.
  // ⚠ SF will GROW: the cron loads forward (FY2025-2028 today). A later count of
  // 5 or 6 is a family that grew, not a pattern bug — but MEASURE before saying so,
  // and check the new year still carries proprietary + fiduciary fund types, which
  // is the whole basis for all_funds here.
  // ⚠ SD is pinned at 1 each because FY2026 rows in the source CSV still carry an
  // EMPTY budget_cycle, so the loader's `adopted` filter returns nothing for them.
  // Confirmed still true 2026-10-09: ('26','') = 32,596 rows.
  // SCOPE-01-RECON.md §13, measured 2026-10-09. Issue #234: these 120 rows were
  // already classified general_fund, by the loaders, with NO registry entry
  // behind them. Adding the entries does not move a single row — it makes an
  // existing classification evidenced and auditable. Four NEW families:
  //     ms-local-acfr-gf   40 / 40 / 20 / 2   Biloxi 30 + Harrison County 10
  //     ky-lfucg-acfr-gf   20 / 20 / 20 / 1   Lexington-Fayette FY2016-2025
  //     nd-local-acfr-gf   34 / 34 / 34 / 2   Grand Forks city 20 + county 14
  //     sd-local-acfr-gf   26 / 26 / 26 / 2   Aberdeen 18 + Brown County 8
  // rows == distinct ids on all four. ⚠ `strings` equals rows here because each
  // data_source names its own entity AND fiscal year AND dataset — the same
  // shape as in-county-acfr-tg, not the one-string-per-family shape above.
  'ms-local-acfr-gf': 40,
  'ky-lfucg-acfr-gf': 20,
  'nd-local-acfr-gf': 34,
  'sd-local-acfr-gf': 26,
  'sf-own-portal-exp': 4,
  'sf-own-portal-rev': 4,
  'sd-own-portal-exp': 1,
  'sd-own-portal-rev': 1,
  // Virginia APA Comparative Report, measured 2026-11-02 — the first
  // `governmental_operating` family. House style, rows / DISTINCT ids / strings
  // / entities:  608 / 608 / 1 / 161.
  // One data_source string for the whole family (not the per-entity-year shape
  // the ACFR families use), and it splits evenly, which is why the total is a
  // round pairing rather than a residue:
  //     FY2023  operating 150 + revenue_local_only 150
  //     FY2024  operating 154 + revenue_local_only 154
  // Every entity-year carries BOTH faces — 161 entities across the two years
  // (150 in FY2023, 154 in FY2024), no row unpaired.
  // ⚠ 161 is TT's holding, not the report's coverage: the APA publishes 174
  // localities. The gap is entities TT has not onboarded, not rows dropped by
  // the loader, so a later onboarding wave moves this number legitimately.
  // ⭐ RE-MEASURED 2026-12-14: 608 -> 2,930. The TABLE GREW case, and the
  // "later wave" the note above said would move this number legitimately:
  //   2,930 rows / 2,930 DISTINCT ids / 1 string / 171 entities / FY2017-FY2025
  //   1,465 operating + 1,465 revenue, every entity-year paired.
  // The +2,322 are the 2026-12-03 loads: FY2017-FY2022 (ec0c030e), FY2025
  // (20f55838) and the FY2023 amended release (5ab5ea0d). Nothing else moved.
  'va-apa-comparative-report': 2930,

  // Nevada's FIRST local entities. 11 filings x 2 faces = 22:
  //     Reno           FY2021-FY2025            5 x 2 = 10
  //     Washoe County  FY2019,2020,2022-2025    6 x 2 = 12
  // ⚠ TWO FISCAL YEARS ARE DELIBERATELY ABSENT AND NEITHER IS A ZERO ROW.
  // Reno FY2017-FY2020 print the statement across TWO pages, which the
  // coordinate reader cannot yet span; Washoe FY2021 is published (its
  // directory answers 403, not 404) but its filename has not been found.
  // Both are declared in scripts/data/nvAcfrSources.mjs, so when either is
  // recovered this number moves for a stated reason.
  'nv-local-acfr-gf': 22,

  // ⭐ Iowa DOM family A — COMPLETE, loaded 2026-12-01; FY2023 filled 2026-12-01.
  //     operating  FY2007-2012 + FY2017-2018 + FY2023   8,494 rows / 947 cities
  //     revenue    FY2007-2018                         11,328 rows / 947 cities
  //
  // ⚠ RE-MEASURED 2026-12-02: 18,884 -> 19,822. Table grew, pattern unchanged in
  // kind. Expenditure 7,556 -> 8,494 (rows == DISTINCT ids == 8,494, 9 strings,
  // 947 entities, FY2007-FY2023); revenue unmoved at 11,328 (== DISTINCT ids,
  // 12 strings, 947 entities, FY2007-FY2018). The +938 is the FY2023 slot filled
  // from dataset 925 on branch feat/iowa-dom-families-bc, one row per city for
  // the 938 cities 925 carries that year — NOT a second copy of an existing year.
  // The `|23` alternation in this entry's pattern was added by that same commit,
  // so the entry claimed the rows from the moment they landed.
  // ⚠⚠ THE TWO DATASETS HOLD DIFFERENT YEARS ON PURPOSE. Operating carries
  // ZERO rows in FY2013-2016; revenue carries 3,768 there. The publisher's
  // expenditure export is missing up to 6 of 9 functions for up to 940 of 946
  // cities in those four years (~$6.4B, corroborated from the raw files AND
  // independently from the U.S. Census of Governments), while its revenue file
  // is complete. See the spec, sections 7.2.2 and 8.1. A future "fix" that
  // makes the two year ranges match would either drop sound revenue data or
  // publish a four-year spending crater that never happened.
  // ⚠ 18,884 and not 18,917 because 33 city-years are all-zero across both
  // datasets and are skipped rather than written as $0.
  'ia-dom-city-flat': 19822,
  // ⭐ NEBRASKA APA — Counties + Cities and Villages + Townships, FY2001-FY2011,
  // measured in the live table 2026-12-04 after the township load:
  //
  //     2,046  county    (93 x 11 years x 2 datasets)
  //     3,248  city
  //     8,426  village
  //     9,330  township
  //    23,050  total, both filing branches, which is what THIS pattern claims
  //
  // Both filing branches share one fund_scope entry — the audit/waiver split is
  // about assurance, not about which funds are in the figure.
  //
  // = 11,525 entity-years x 2 datasets (revenue + operating). The entity-year
  // counts are not (governments x 11) because the roster is the UNION of eleven
  // years and governments enter and leave it — Elkhorn was annexed by Omaha
  // after FY2007.
  //
  // ⚠⚠ THE TOWNSHIP FIGURE IS 9,330 AND NOT 9,748. 209 township-years report
  // every financial field as zero — revenue, expenditures, both fund balances
  // and capital assets — which is the publisher's placeholder for nothing
  // filed, not a government that spent $0. They are skipped; see isEmptyFiling
  // in scripts/lib/neApaExport.mjs. Counties and cities have ZERO such rows.
  //
  // ⭐ RE-MEASURED 2026-12-11: 23,050 -> 21,004. This is the PATTERN CHANGED
  // case, and deliberately so — the 2,046 COUNTY rows were split out onto
  // their own `(county audit filing)` string so their fund scope could be
  // narrowed to total_governmental. Nothing was loaded and nothing was
  // deleted; 21,004 + 2,046 = 23,050 exactly, and the entity counts partition
  // as cleanly (961 + 93 = 1,054 governments, every one of Nebraska's 93
  // counties in the county half).
  //
  //   entry                    rows    DISTINCT ids  strings  entities
  //   ne-apa-audit-data-query  21,004  21,004        2        961
  //
  // ⚠ This expectation remains STRUCTURALLY UNREACHABLE and that is not a
  // defect here: `classify()` in scripts/lib/fundScope.mjs returns a null
  // entryId for ANY entry whose scope is UNKNOWN, so the gate can never
  // attribute these rows to this id. The number is kept true anyway, because
  // the day this entry stops being `unknown` is the day it starts being read.
  'ne-apa-audit-data-query': 21004,

  // ⭐⭐⭐ NEBRASKA COUNTIES FY2001-FY2011 — the narrowing, 2026-12-11.
  //
  // Measured in the live table BEFORE the fund-scope stamp, house style:
  //
  //   entry                   rows   DISTINCT ids  strings  entities
  //   ne-apa-county-query-tg  2,046  2,046         1        93
  //
  // rows == DISTINCT ids, so no paged read duplicated anything. 2,046 is
  // 93 counties x 11 years x 2 faces (revenue + operating) EXACTLY, with no
  // county-year missing and none unpaired — which is itself the check that the
  // split took the whole county corpus and nothing else.
  //
  // ⛔⛔ CORRECTED 2026-12-11, SAME DAY: 2,046 -> 1,980. Three counties left
  // this entry, not because the table moved but because the measurement never
  // covered them. Douglas, Lancaster and Sarpy file GAAP, and for a GAAP filer
  // the APA's query figure is the GOVERNMENT-WIDE total rather than the
  // governmental-funds one. They were withheld from the 63-of-65 tie
  // measurement AS GAAP and were never in the 65 — then narrowed anyway,
  // because the registry keys on `data_source` and they shared one.
  //
  //   90 counties x 11 years x 2 faces = 1,980
  //    3 counties x 11 years x 2 faces =    66  -> the entry below
  //
  // ⚠ This is neither of the header's two cases. It is not PATTERN BUG (the
  // pattern was right for what it claimed) and not TABLE GREW (nothing was
  // loaded). It is a narrower claim replacing a wider one, which is why the
  // row count falls without a single row moving.
  'ne-apa-county-query-tg': 1980,

  // ⭐⭐ The three GAAP filers — Omaha, Lincoln and Papillion — held at
  // `unknown` because no SCOPE member describes "government-wide primary
  // government". 3 x 11 x 2 = 66, every county-year present and paired.
  //
  // ⚠ STRUCTURALLY UNREACHABLE, exactly like `ne-apa-audit-data-query` above:
  // `classify()` returns a null entryId for any UNKNOWN-scope entry, so the
  // partition gate can never attribute these rows to this id and will report
  // the expectation as unmatched. It is recorded because the fund-scope suite
  // requires every entry to carry one — a rule that exists so no entry can
  // claim rows nobody measured — and because the number is true.
  'ne-apa-county-query-gaap-unknown': 66,

  // ⭐ NEBRASKA COUNTIES FY2012+ — LOADED 2026-12-07, and this number is the
  // re-measurement the ZERO that stood here was put in place to force.
  //
  // The entry claimed 0 while the route was built but unloaded. That 0 was a
  // true count of the table, not a placeholder, and the gate duly failed on the
  // first load — "claims 1590 rows, MORE than the 0 Task 1 recorded". This is
  // the TABLE GREW case from the header, not the PATTERN BUG case, and it is
  // told apart by measuring rather than by assuming: the two claimed strings
  // are this publisher's own, neither is claimed by another entry, and the
  // entity count reconciles with the load's own record of 86 counties.
  //
  // Measured in the live table after the load, house style:
  //
  //   entry                   rows   DISTINCT ids  strings  entities
  //   ne-apa-county-audit-tg  1,590  1,590         2        86
  //
  // rows == DISTINCT ids, so no paged read duplicated anything. 795 revenue +
  // 795 operating = 1,590 across FY2012-FY2025, which is the 795 publishable
  // county-years of scripts/data/neAuditFy2012Readings.json carrying both
  // faces, none unpaired. The two strings are the cash and modified-cash
  // branches (1,534 / 56); the basis travels in the data_source because
  // treasury_sync_city_budget has no p_accounting_basis parameter.
  //
  // ⚠ 86 counties, not 93. The seven absent ones have no county-year that
  // survives the reader's gates — see the withheld tallies in the readings
  // file. A later sweep that recovers any of them moves this number
  // legitimately, and must re-measure rather than adjust it.
  //
  // ⭐⭐ RE-MEASURED 2026-12-11: 1,590 -> 1,616. That sentence anticipated
  // exactly this, and the sweep it describes is PR #451 — the DOWNWARD
  // continuation join, which gained 13 county-years and lost none. The number
  // was never re-measured when it landed, so the partition gate has been
  // failing on this entry ever since; it surfaced while narrowing the
  // FY2001-FY2011 county rows, which is unrelated work that had to step
  // around it.
  //
  // ⛔ TOLD APART BY MEASURING, NOT ASSUMING — this is the TABLE GREW case and
  // all three of the header's tests pass:
  //   1. both claimed strings are this publisher's own (the cash and
  //      modified-cash branches of "County Audit Report");
  //   2. neither string is claimed by any other entry — checked against the
  //      whole registry, one match each;
  //   3. the entity count reconciles with the load's own record.
  //
  // Measured in the live table, house style:
  //
  //   entry                   rows   DISTINCT ids  strings  entities
  //   ne-apa-county-audit-tg  1,616  1,616         2        87
  //
  // rows == DISTINCT ids, so no paged read duplicated anything. 808 revenue +
  // 808 operating = 1,616, none unpaired, and 0 rows carry a fund_scope other
  // than total_governmental. `scripts/data/neAuditFy2012Readings.json` — the
  // load's own record — holds 808 publishable county-years across 87 counties,
  // 780 cash + 28 modified cash, which is 1,560 + 56 rows live. Every number
  // reconciles in both directions.
  //
  // ⭐ 87 counties, not 86: the thirteenth gain brought HAMILTON in from zero
  // (6 county-years). Six counties still publish nothing — Boyd, Perkins and
  // Sherman fail the reader's gates, and Douglas, Lancaster and Sarpy are GAAP
  // filers, deliberately withheld as a different quantity.
  //
  // ⭐⭐⭐ RE-MEASURED 2026-12-11 AFTER THE GAAP LOAD: 1,616 -> 1,678, 87 -> 90
  // counties, 2 -> 3 strings. The three counties the note above calls
  // "deliberately withheld" are no longer withheld. They are Douglas (Omaha),
  // Lancaster (Lincoln) and Sarpy (Papillion) — 56.8% of Nebraska's county
  // population, with no county data since FY2011 — and they are published from
  // the GOVERNMENTAL FUNDS statement of their own GAAP audits, which is the
  // same column this entry's other 87 counties publish. The basis difference
  // rides on `accounting_basis` (`gaap`) and the audit grade on `audit_grade`
  // (`audited_gaap`), so the scope claim here is unchanged and true of all 90.
  //
  // ⛔ TOLD APART BY MEASURING, NOT ASSUMING — the TABLE GREW case again, and
  // all three of the header's tests pass:
  //   1. all three claimed strings are this publisher's own (the cash,
  //      modified-cash and GAAP branches of "County Audit Report");
  //   2. no string is claimed by any other entry — one match each against the
  //      whole registry;
  //   3. the entity count reconciles with the load's own record.
  //
  // Measured in the live table, house style:
  //
  //   entry                   rows   DISTINCT ids  strings  entities
  //   ne-apa-county-audit-tg  1,678  1,678         3        90
  //
  // rows == DISTINCT ids, so no paged read duplicated anything. 839 revenue +
  // 839 operating = 1,678, none unpaired, 0 rows carry a fund_scope other than
  // total_governmental and 0 are uncited. The two readings files — the load's
  // own record — hold 808 + 31 = 839 publishable county-years, 780 cash + 28
  // modified cash + 31 GAAP, which is 1,560 + 56 + 62 rows live. Every number
  // reconciles in both directions.
  //
  // ⚠ THREE counties still publish nothing: Boyd, Perkins and Sherman, which
  // fail the cash reader's gates. SEVEN GAAP county-years are also withheld —
  // 4 read but did not prove out, 3 carry no readable statement — and FOUR
  // more are scans, outside the born-digital scope. None is published with a
  // caveat; nothing in this family rests on a check that did not pass.
  //
  // ⭐ RE-MEASURED 2026-12-14: 1,678 -> 1,976, the TABLE GREW case. By load
  // date (exact data_source, so no prefix LIKE):
  //   cash 12-08 1,534 + 12-09 26 + modified cash 12-08 56 + GAAP 12-11 62
  //                                                       = 1,678 (the above)
  //   cash 12-12 +38 (#468) · cash 12-14 +256, modified cash 12-14 +4 (#470)
  //                                                       = +298 -> 1,976
  // All 1,058 rows of #465-#470 are registered (neApaDecemberLoadsCreatedIds).
  //
  // ⭐ RE-MEASURED 2026-12-16: 1,976 -> 1,978, the TABLE GREW case again, and
  // it is ONE county-year. House style, measured in the live table after the
  // write:
  //
  //   entry                   rows   DISTINCT ids  strings  entities
  //   ne-apa-county-audit-tg  1,978  1,978         3        90
  //
  // rows == DISTINCT ids, so no paged read duplicated anything. 0 rows carry a
  // fund_scope other than total_governmental and 0 are uncited. By exact
  // data_source: cash 1,856 + modified cash 60 + GAAP 62 = 1,978.
  //
  // The +2 is Dawes County FY2016 (revenue + operating), the one document in
  // the 1,302-document county census that had never been fetched: the APA's
  // audit query links it under a filename that 404s, while the APA's own
  // entity file search links the same report under a different one that
  // serves. See REPORT_LINK_CORRECTIONS in scripts/lib/neApaExport.mjs. The
  // reading needed no benefit of the doubt — its roll-forward is exact, its
  // receipt lines sum to its receipts, and both balance seams tie to the
  // cent against FY2015 and FY2017, which were read and published before this
  // document existed in the corpus. Both rows are registered
  // (neDawesFy2016CreatedIds).
  'ne-apa-county-audit-tg': 1978,

  // ⭐⭐ NEBRASKA MUNICIPALITIES FY2012+ — LOADED 2026-12-09, and these are the
  // re-measurement the ZEROES that stood here were put in place to force.
  //
  // ⛔⛔ TWO ENTRIES, NOT ONE, AND THAT IS THE WHOLE POINT OF THIS FAMILY.
  // Same publisher, same window, often the SAME GOVERNMENT in different years
  // — but a waiver form is ALL FUNDS and includes the village electric
  // utility, while an audit is governmental funds only. A government moves
  // between them as its filing obligation changes. One combined expectation
  // would make a village that switched filing type look like a scope drift.
  //
  // Measured in the live table after the load, house style:
  //
  //   entry                              rows   DISTINCT ids  strings  entities
  //   ne-apa-municipal-audit-tg          1,592  1,592         2        175
  //   ne-apa-municipal-waiver-all-funds  1,484  1,484         3        234
  //
  // rows == DISTINCT ids on both, so no paged read duplicated anything, and
  // 3,076 rows == 3,076 DISTINCT (municipality_id, fiscal_year, dataset_type,
  // fund_scope, basis) write keys. That last count is the one that matters
  // here: it is what proves the per-row fund scope held, and it is exactly
  // what would have collapsed — silently, through the RPC's INSERT branch —
  // had the loader passed one scope for the whole family.
  //
  // 796 audit-years + 742 waiver-years = 1,538 publishable, x2 datasets
  // (revenue + operating) = 3,076 rows over 386 governments, FY2012-FY2025.
  //
  // ⚠ The entity counts OVERLAP and must not be added: 175 + 234 = 409
  // against 386 distinct governments, because 23 of them filed BOTH kinds of
  // document across the window. Those 23 are the reason this family needed a
  // per-row scope at all.
  //
  // ⚠ 38 municipal-years that read OK are NOT here. They are audits whose
  // declared basis did not read, and an audit states its basis in the
  // auditor's opinion, so a missing one is a failed read rather than a silent
  // document. A later sweep that recovers any of them moves these numbers
  // legitimately, and must RE-MEASURE rather than adjust them.
  //
  // ── ⭐⭐⭐ RE-MEASURED 2026-12-11: 1,592 -> 2,166, THE GAAP MUNICIPALITIES ──
  //
  // 287 municipality-years across 69 governments were loaded from the GAAP
  // audits the cash sweep had refused — Bellevue, Grand Island, Norfolk,
  // Columbus, La Vista, Gretna, Papillion, Beatrice, Blair, Kearney, Hastings
  // and the city of Omaha among them. 287 x 2 datasets = 574 rows.
  //
  // ⛔ THE SCOPE ENTRY WAS WIDENED RATHER THAN FORKED, and all three of the
  // header's tests pass:
  //   1. all three claimed strings are this publisher's own (the cash,
  //      modified-cash and GAAP branches of "Municipal Audit Report");
  //   2. no string is claimed by any other entry — one match each against
  //      the whole registry (tests/neMunicipalRegistry.test.mjs);
  //   3. the entity count reconciles with the load's own record.
  // ⚠ `audit_grade` was NOT widened: `audited_ocboa` means "audited on a
  // basis other than GAAP", so the GAAP branch has an entry of its own.
  //
  // Measured in the live table after the load, house style:
  //
  //   entry                      rows   DISTINCT ids  strings  entities
  //   ne-apa-municipal-audit-tg  2,166  2,166         3        219
  //
  // rows == DISTINCT ids and 2,166 rows == 2,166 DISTINCT write keys, so no
  // paged read duplicated anything and the per-row fund scope held. 1,083
  // revenue + 1,083 operating = 2,166, none unpaired, 0 rows carry a
  // fund_scope other than total_governmental and 0 are uncited. The two
  // census files — the load's own record — hold 796 cash/modified-cash
  // audit-years + 287 GAAP = 1,083 publishable audit-years, which is 2,166
  // rows live. Every number reconciles in both directions.
  //
  // ⚠ 175 governments file cash or modified cash, 69 file GAAP, and 25 file
  // BOTH across the window — 175 + 69 - 25 = 219. A city that moved to GAAP
  // mid-series is ordinary here, which is why the basis is read per FILING
  // and never per publisher.
  //
  // ⛔ 428 of the 715 GAAP filings publish NOTHING: 226 carry no page this
  // reader can prove, 201 were read and failed one of the statement's own
  // identities, and ONE — Giltner FY2022 — is a filing whose statement covers
  // the year before. None is published with a caveat.
  //
  // ⭐ RE-MEASURED 2026-12-14: 2,166 -> 2,290, the TABLE GREW case. By load
  // date: cash 12-09 434 + modified cash 12-09 1,158 + GAAP 12-12 574 = 2,166
  // (the above); cash 12-12 +18 and modified cash 12-12 +106 = +124 -> 2,290.
  //
  // ── ⭐⭐ RE-MEASURED 2026-12-16: 2,290 -> 2,940, THE OCR'D SCANS ───────────
  //
  // ⚠⚠ THIS NUMBER WAS STALE FOR TWO DAYS AND THAT COST MORE THAN IT LOOKS.
  // The partition gate is whole-table, so a single wrong expectation makes
  // EVERY unscoped `classifyFundScope` run refuse — the check was effectively
  // off for the whole fleet until this was measured. A load that re-measures
  // its own entry is not optional bookkeeping; it is what keeps the gate alive
  // for everybody else.
  //
  // THE GROWTH IS ATTRIBUTED, NOT INFERRED. All 650 new rows are the ids in
  // `neMunicipalOcrFy20132025CreatedIds.json` — read back from the live table
  // id by id, not matched by substring:
  //
  //   650 ids in the file, 650 distinct, 650 found live
  //     170  Municipal Audit Report (cash basis)
  //     480  Municipal Audit Report (modified cash basis)
  //   132 governments · FY2012-FY2025 · 0 off total_governmental · 0 uncited
  //
  // 2,290 + 650 = 2,940, and 650 / 2 datasets = 325 municipality-years, which
  // is the OCR sweep's own yield. ⭐ The GAAP branch did not move at all, and
  // neither did the waiver entry (1,484, re-measured the same day) — which is
  // the corroboration, not a coincidence: OCR recovered AUDITS only, because
  // the 2,071 waiver scans all came back NO_FORM.
  //
  // Measured in the live table, house style:
  //
  //   entry                      rows   DISTINCT ids  strings  entities
  //   ne-apa-municipal-audit-tg  2,940  2,940         3        254
  //
  // rows == DISTINCT ids == 2,940 DISTINCT write keys, so no paged read
  // duplicated anything and the per-row fund scope held. 1,470 revenue +
  // 1,470 operating, none unpaired. 0 rows carry a fund_scope other than
  // total_governmental and 0 are uncited.
  //
  // ⭐ AND IT RECONCILES AGAINST THE LOAD'S OWN RECORD IN BOTH DIRECTIONS.
  // Running the census files through `isPublishable` itself — not a
  // hand-written filter — gives 1,183 cash/modified-cash audit-years + 287
  // GAAP = 1,470 publishable audit-years = 2,940 rows. Governments: 220 file
  // cash or modified cash, 69 file GAAP, 35 file BOTH across the window, so
  // 220 + 69 - 35 = 254. Every number lands on the measured one.
  //
  // ⚠ 742 publishable WAIVER-years sit in the same census and are NOT here —
  // they are the other entry, by design. See the two-entries note above.
  //
  // ⭐ The rows themselves were already complete: 0 of 2,940 carry `unknown`
  // on basis, accounting_basis, audit_grade or transcription. The #483 load
  // ran its stampers; only this expectation went un-re-measured.
  'ne-apa-municipal-audit-tg': 2940,
  'ne-apa-municipal-waiver-all-funds': 1484,

  // ⭐⭐ THE US FEDERAL UNIFIED BUDGET — classified 2026-12-16, having been
  // `unknown` on all three axes since the day it was loaded.
  //
  // ⛔⛔ THE FAMILY HAS NO SECOND ENTITY AND NO SECOND SCOPE, which makes this
  // the simplest expectation in the file and worth saying why rather than
  // leaving a bare number. There is one federal government, it publishes one
  // unified budget, and all three lenses (what it's for / who spends it /
  // where it came from) are three readings of that same budget. Nebraska needs
  // two entries because a village can change filing type between years;
  // nothing here can change.
  //
  // ⭐ RE-MEASURED 2026-12-16 AFTER THE FY2026 LOAD — 153 -> 156, house style:
  //
  //   entry                       rows  DISTINCT ids  strings  entities  cited
  //   us-federal-unified-budget   156   156           156      1         156
  //
  // +3 is exactly the FY2026 year: one revenue, one operating, one
  // federal_agency, so the lenses stay level at 52 / 52 / 52 (51 annual years
  // FY1976-FY2026 plus the Transition Quarter on each). The span is now
  // FY1976-FY2026 and every row carries a source_url.
  //
  // ⭐ strings == rows is not a defect here, it is the naming convention: every
  // year is its own `data_source` ("…FY1994 (OMB Public Budget Database)"), so
  // 153 rows carry 153 distinct strings. That is why `familyOf()` in
  // sourceUrlProbe.mjs strips the fiscal year out of the MIDDLE of federal
  // names — see the comment there.
  //
  // ⚠⚠ AND THE SAME NUMBER LIVES IN A SECOND TABLE —
  // `EXPECTED_BASIS_ROWS` in scripts/stampBudgetAxes.mjs, under the id
  // `us-federal-unified-budget` as well. BOTH were moved to 156 in the same
  // change. Updating one and not the other is what left the basis partition
  // gate red for two days after #490 and #491, and the gate is WHOLE-TABLE: a
  // stale entry does not fail its own family, it makes every unscoped run
  // refuse, for every family in the fleet.
  'us-federal-unified-budget': 156,

  // ⭐⭐ WISCONSIN DOR CMREB — the whole state, and the largest single-string
  // family in the table. Measured read-only in the live table 2026-12-16,
  // BEFORE anything was written, house style:
  //
  //   entry          rows    DISTINCT ids  strings  entities
  //   wi-dor-cmreb   19,212  19,212        1        1,928
  //
  // CY2020-CY2024 x 1,928 governments x {revenue, operating}, and the years are
  // level at 3,842 / 3,842 / 3,846 / 3,840 / 3,842. ⚠ They are NOT identical,
  // and that is correct rather than a load defect: village and town counts move
  // between years as towns incorporate (412 villages CY2020 -> 417 CY2024), so
  // the roster is a UNION across years. See reference_wisconsin_dor_cmreb.
  //
  // ⭐ strings == 1 here, against the federal family's strings == rows. Both are
  // naming conventions, not defects: WI puts the year in `fiscal_year` and keeps
  // one `data_source`, so a single anchored pattern claims all 19,212.
  //
  // ⚠⚠ AND THE SAME NUMBER LIVES IN A SECOND TABLE — `EXPECTED_BASIS_ROWS` in
  // scripts/data/budgetAxisExpectations.mjs, under this same id. Both were set
  // to 19,212 in the same change, and tests/wiDorFamily.test.mjs asserts the two
  // are equal so they cannot drift the way #490 and #491 did.
  'wi-dor-cmreb': 19212,
});

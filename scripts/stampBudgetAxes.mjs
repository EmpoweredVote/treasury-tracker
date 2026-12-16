#!/usr/bin/env node
/**
 * SCOPE-02 — stamp `basis` and `reporting_entity` onto treasury.budgets.
 *
 * Classification is PER SOURCE, so the unit of work is a data_source string,
 * never a row. Mirrors scripts/classifyFundScope.mjs, including its partition
 * gate: before writing anything, assert each entry claims exactly the row count
 * measured at plan time and that claimed + unknown = the table total.
 *
 * ⚠ Do NOT edit an EXPECTED_* number to make the gate pass. The gate failing
 * means a pattern changed behaviour or the table changed underneath, and either
 * needs explaining before a number moves.
 *
 * ── THE UNCLOSED-YEAR RULE ──────────────────────────────────────────────────
 * No row may be `actual` for a fiscal year that has not closed. Several cities
 * carry FY2026 adopted budgets; if a pattern ever claimed one as an actual this
 * would catch it before the write, not after.
 *
 * Usage:
 *   node scripts/stampBudgetAxes.mjs --dry-run
 *   node scripts/stampBudgetAxes.mjs
 *   node scripts/stampBudgetAxes.mjs --reset
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_KEY (source .env first).
 */

import { parseArgs } from 'node:util';
import {
  BASIS, BASIS_VALUES, REPORTING_ENTITY, REPORTING_ENTITY_VALUES,
  classifyAxis, validateAxisRegistry,
} from './lib/budgetAxes.mjs';
import { BASIS_REGISTRY } from './data/basisRegistry.mjs';
import { REPORTING_ENTITY_REGISTRY } from './data/reportingEntityRegistry.mjs';
import { chunkForIn } from './lib/inChunks.mjs';
import { readBudgetRowsByKey } from './lib/budgetRead.mjs';

/** Measured 2026-08-17. See plan Task 3 Step 1 for the query that produced them. */
export const EXPECTED_BASIS_ROWS = Object.freeze({
  // ⭐⭐ IOWA DOM — ALL THREE FAMILIES, measured 2026-12-02. Seven entries that
  // were ABSENT from this object, so each defaulted to 0 and this gate refused
  // to stamp a single Iowa row. Measured, never predicted, house style:
  //
  //   ia-dom-by-fund-actual-all-funds            12,210 / 12,210 ids / 13 strings / 942
  //   ia-dom-by-fund-actual-general-fund         12,208 / 12,208 ids / 13 strings / 942
  //   ia-dom-by-fund-actual-total-governmental   12,210 / 12,210 ids / 13 strings / 942
  //   ia-dom-by-fund-adopted-all-funds           33,929 / 33,929 ids / 36 strings / 946
  //   ia-dom-by-fund-adopted-general-fund        33,924 / 33,924 ids / 36 strings / 946
  //   ia-dom-by-fund-adopted-total-governmental  33,928 / 33,928 ids / 36 strings / 946
  //   ia-dom-city-flat                           19,822 / 19,822 ids / 21 strings / 947
  //
  // ⚠⚠ FAMILY A WAS NEVER STAMPED EITHER. All 19,822 `ia-dom-city-flat` rows
  // sat at basis `unknown` — the 18,884 merged in #423 as well as the 938
  // FY2023 rows this branch added — because this object never carried the key.
  // The fund-scope gate had its number and family A's scope was correct; only
  // basis was stranded. Found when the by-fund entries failed here for the same
  // reason, which is the forcing function working as designed.
  //
  // ⭐ WHY THIS MATTERS MORE THAN A COUNT. Families B and C exist to separate
  // ACTUAL spending from ADOPTED budget — 926/929 are self-reported budgets
  // "subject to amendment at any time", 923/924 are closed-year actuals. A row
  // left at basis `unknown` cannot say which it is, which is the one thing this
  // pair of families is for.
  //
  // ⚠ Stamping moves no money. It writes an axis, not a figure; the frozen
  // invariant is unchanged by it (verified after the run: 62,587 rows, digest
  // 60098de6…, unmoved).
  'ia-dom-by-fund-actual-all-funds': 12210,
  'ia-dom-by-fund-actual-general-fund': 12208,
  'ia-dom-by-fund-actual-total-governmental': 12210,
  'ia-dom-by-fund-adopted-all-funds': 33929,
  'ia-dom-by-fund-adopted-general-fund': 33924,
  'ia-dom-by-fund-adopted-total-governmental': 33928,
  'ia-dom-city-flat': 19822,

  // ⭐⭐ IOWA DOM COUNTIES — measured after the last write 2026-12-02:
  //   ia-dom-county-rev-actual    1,584 / 1,584 ids / 16 strings / 99 entities
  //   ia-dom-county-rev-adopted   1,683 / 1,683 ids / 17 strings / 99 entities
  //   ia-dom-county-exp-actual    1,584 / 1,584 ids / 16 strings / 99 entities
  //   ia-dom-county-exp-adopted   2,277 / 2,277 ids / 23 strings / 99 entities
  //
  // ⚠⚠ THESE KEYS MUST BE PRESENT BEFORE THE FIRST STAMP. A key absent from
  // this map defaults to 0 and the gate then refuses EVERY row of that family —
  // which is how all 19,822 `ia-dom-city-flat` rows sat at basis `unknown`
  // through an entire PR, including the 18,884 already merged.
  'ia-dom-county-rev-actual': 1584,
  'ia-dom-county-rev-adopted': 1683,
  'ia-dom-county-exp-actual': 1584,
  'ia-dom-county-exp-adopted': 2277,

  // ⚠ +10 and +2 against the 2026-08-17 measurements of 10438 / 10446 — the SAME
  // drift, from the same cause, that `classifyFundScope.mjs`'s EXPECTED_ROWS was
  // already corrected for. That file was updated and this one was not, so this
  // gate has been failing on these two entries ever since, independently of any
  // new entry.
  //
  // Cause: SCOPE-02 Task 10 backfilled 12 State Controller rows (Fresno
  // operating FY2020-24, Riverside FY2023-24, Oakland FY2024, Santa Ana
  // operating+revenue FY2023-24). Re-verified against the live table on
  // 2026-08-19 rather than taken on trust: selecting the 12 ids in
  // scripts/data/scope02CreatedIds.json returns exactly 12 rows, splitting
  // 10 "CA State Controller - Expenditures" + 2 "CA State Controller -
  // Revenues" — precisely the overage, with nothing left over. Neither pattern
  // changed; both are byte-identical to SCOPE-01's.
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
  // ⭐⭐ RE-MEASURED 2026-11-02 — the same five CA entries moved in BOTH gates,
  // from the same cause, and the full evidence is written once in
  // scripts/data/fundScopeExpectations.mjs rather than copied here. In short:
  // the CA FY2025 fleet load (#313, 7a89a4e8) extended all four State
  // Controller series onto FY2025 and neither gate was re-run, so both have
  // been failing since that merge. TABLE GREW, not a pattern bug — every
  // pre-FY2025 count is untouched and the five deltas sum to 2,042, which is
  // #313's own record to the row.
  //   ca-sco-city-exp   10,932 / 10,932 ids / 1 string / 480 entities (480 FY2025)
  //   ca-sco-city-rev   10,932 / 10,932 ids / 1 string / 480 entities (480 FY2025)
  //   ca-sco-county-*    1,245 /  1,245 ids / 1 string /  57 entities ( 57 FY2025)
  //   ca-sco-derived-tg  8,622 /  8,622 ids / 4 strings/ 494 entities (972 FY2025)
  // ⚠ basis is unaffected in MEANING by any of this: every new row is a closed
  // FY2025 actual on the same feed, which is what `actual` already asserted for
  // FY2003-FY2024. The number moved; the classification did not.
  'ca-sco-city-exp': 10932,
  'ca-sco-city-rev': 10932,
  // SCOPE-04 — the derived Total Governmental rows. basis='actual', INHERITED from
  // the parent all_funds rows (all 7,664 eligible were measured uniformly actual);
  // summing a subset of a row's own roots cannot change the basis of the figure.
  // 7,650 = 7,664 eligible − 8 quarantined − 6 excluded, from the post-write count.
  // ⚠ See the note in classifyFundScope.mjs EXPECTED_ROWS: never run this gate
  // while a load is in flight, or LIMIT/OFFSET paging invents drift.
  // ⚠ +2 on 2026-10-30, and the arithmetic above moves with it:
  // 7,652 = 7,666 eligible − 8 quarantined − 6 excluded. The +2 is LA City's
  // FY2025 derived pair, following its all_funds pair onto the State
  // Controller's newly published FY2025. basis stays 'actual', inherited from
  // the parent rows exactly as the original 7,650 were.
  // ⚠ +970 on 2026-11-02, and the arithmetic above moves once more with it:
  // 8,622 = 7,650 original + 2 LA FY2025 + 970 from the #313 fleet load. basis
  // stays 'actual', inherited from the parent rows exactly as the first 7,650
  // were — the derivation sums a subset of a row's own roots, which cannot
  // change the basis of the figure.
  'ca-sco-derived-tg': 8622,
  'ca-sco-county-exp': 1245,
  'ca-sco-county-rev': 1245,
  // RE-MEASURED 2026-10-06 (phase 2): 308 -> 328, exactly +20, with nothing
  // else moved. The 20 are Duvall, WA (MCAG 0391), the tenth WA SAO entity:
  // 10 fiscal years x operating+revenue, loaded this milestone. The earlier
  // 286 -> 308 was Redmond's 22 (11 years x 2) in phase 1.
  //
  // The pattern /^WA State Auditor — / is byte-identical to the one that
  // measured 286 and 308 — this is the table changing underneath, not a
  // pattern change, which is the case this file's header permits once
  // explained. The gate FIRED on the stale 308 the first time it ran after
  // the load, which is the whole point of pinning it.
  //
  // ⚠ Duvall's rows are CASH BASIS, which this axis cannot say: `basis` here
  // means actual-vs-adopted, and all 20 are `actual`. What they are measured
  // ON lives in `accounting_basis` — see scripts/data/accountingBasisRegistry.mjs.
  // Evidence: docs/superpowers/specs/2026-10-06-redmond-duvall-accounting-basis-design.md §2
  // and docs/superpowers/plans/DUVALL-RECON.md.
  'wa-sao': 328,
  'state-acfr-gf': 1448,
  'mn-osa': 21794,
  'oh-aos': 6616,
  // RE-MEASURED 2026-08-28: 165 -> 169. The four extra rows are San Francisco
  // FY2027 + FY2028 x {operating, revenue}, arriving from its ENABLED cron sync
  // between milestones. Strings (129) and entities (30) are unchanged, so the
  // pattern still claims exactly the right rows — there are simply more of them.
  // See the evidence block in scripts/data/basisRegistry.mjs.
  //
  // ⚠⚠ RE-MEASURED AGAIN 2026-08-29: 169 -> 171, ONE DAY LATER, and the cause is
  // the same shape as the previous +4 but a DIFFERENT city. The two extra rows
  // are `Los Angeles Operating Budget` FY2025 + FY2026, created by that source's
  // ENABLED cron sync at 03:07 UTC on 2026-08-29 — after session 2 verified the
  // frozen invariant green at 79,916.
  //
  // ATTRIBUTED EXACTLY, not inferred. Two independent measurements agree:
  //   (a) The frozen-invariant digest as an oracle. Excluding ids
  //       804fd360-8d0e-4ed2-ad17-3d4c67ad9e0f (FY2025, $19,340,363,947.28) and
  //       9d9205b9-f920-43c7-9452-a5b958df6e35 (FY2026, $20,853,668,993.02)
  //       reproduces scopeBaseline.figures_frozen byte-for-byte; no other pair
  //       in the candidate set does. Registered as
  //       scripts/data/laOperatingCronDriftCreatedIds.json.
  //   (b) This gate, arrived at from the opposite direction: exactly 2 rows of
  //       `Los Angeles Operating Budget` match this pattern, FY2025-FY2026.
  //
  // ⚠ The Knight session-3 Florida load ran in the same session and CANNOT be
  // the cause: its 190 rows carry no "Budget" in their source strings, so this
  // pattern cannot reach them, and they are counted separately under
  // `fl-dfs-afr` below.
  //
  // ⚠ THE STANDING LESSON, now observed twice in two days: a partition count is
  // a MEASUREMENT WITH A DATE, not a constant, and the milestone that trips over
  // an enabled sync's drift will be an UNRELATED one. Re-measure with evidence;
  // the "do NOT edit the expected number" rule is about a pattern claiming the
  // WRONG rows, not about the right rows becoming more numerous.
  //
  // ✅ RESOLVED 2026-08-29 (PR #111), and this count is BACK TO 169. Both halves
  // were done: `Los Angeles Operating Budget` is now `is_enabled = false`, so the
  // cron can no longer re-create rows here; and the two rows it had already made
  // were deleted by decision (migrations 20260829000000 + 20260829000100).
  //
  // ⚠ CORRECTED against the live DB before deleting: an earlier version of this
  // note said those rows were `basis: unknown`. They were `basis: adopted` —
  // which is WHY they landed in this partition at all. A row with `basis:
  // unknown` could not have moved this count. `fund_scope: unknown` is the
  // separate axis that kept them out of the rendered series.
  //
  // 171 -> 169 is a RETURN to the pre-drift measurement, not a new one. Deleting
  // was frozen-invariant NEUTRAL (79,916 / 90f009fe... before and after): the
  // ids were already in laOperatingCronDriftCreatedIds.json, so the digest had
  // always filtered them out. Backup:
  // .planning/backups/la-city/la-operating-cron-drift-fy2025-2026.json.gz.
  'city-adopted-budget-doc': 169,
  // AUSTIN-TRAVIS-01, measured 2026-08-19: Austin 32 + Travis County 44. A NEW
  // family, so no pre-existing count moved.
  // Evidence: docs/superpowers/plans/AUSTIN-TRAVIS-01-SCOPE-RECON.md §2.
  'tx-local-acfr-gf': 76,
  // CO-SPRINGS-EPC-01, measured 2026-08-21: Colorado Springs 28 + El Paso
  // County 36. A NEW family, so no pre-existing count moved.
  // Evidence: docs/superpowers/plans/CO-SPRINGS-EPC-01-CLOSEOUT.md section 6.
  // ⚠ 64 -> 88 on 2026-08-30: Knight session 7b extended this family with City
  // of Boulder (7 years) and Boulder County (5 years) = 24 rows. The
  // pre-existing 64 did not move.
  'co-local-acfr-gf': 88,
  // Knight session 7b — Kansas's FIRST local entities. A NEW family. 84 = 42
  // entity-years x 2 datasets (Wichita FY2000-2025 less FY2001/FY2008; Sedgwick
  // County FY2006-2024 less FY2019). The four absent years are DECLARED
  // document gaps, never written as $0 — see scripts/extractCoKsAll.mjs.
  'ks-local-acfr-gf': 84,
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
  // ACTUAL post-write count on 2026-08-30. A NEW family, so no pre-existing
  // count moved. 38 = 19 entity-years x 2 datasets: Myrtle Beach FY2016-FY2025
  // and Columbia FY2016-FY2018 + FY2020-FY2025.
  // ⚠ Columbia FY2019 is absent BY DECISION — both surviving copies of that
  // ACFR are scans and the only text layer is defective OCR. See the fuller note
  // on the same id in scripts/classifyFundScope.mjs.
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
  // ⚠ 114 -> 138 on 2026-09-03: city wave 3 added Town of Summerville and City
  // of Goose Creek, 6 years each, 24 rows. 38 -> 74 -> 114 -> 138, and no
  // pre-existing count moved.
  //
  // ⚠ THE PATTERN WAS INTERROGATED BEFORE THIS NUMBER WAS TOUCHED: 138 rows over
  // 138 DISTINCT ids, read PAGED with distinct-id == row-count asserted across
  // all 269,960 rows; 0 rows outside South Carolina; exactly 8 entities; 2
  // dataset types; 138 distinct source strings; 0 duplicate (entity, year,
  // dataset) keys; 0 non-positive totals; uniform general_fund / actual /
  // audited_gaap. 69 entity-years x 2 = 138, with Columbia 9 (FY2019 absent by
  // decision), Mount Pleasant 8, and Summerville and Goose Creek 6 each (a
  // Single Audit is filed only when federal awards reach $750k).
  //
  // ⚠⚠ SUMMERVILLE CARRIES TWO FISCAL MONTHS — 1 through FY2020 and 7 from
  // FY2022, because the town changed its fiscal year inside the loaded window.
  // Correct, and the first in this campaign; a uniformity check over this family
  // must not read it as a defect.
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
  // Indiana counties via their own audited ACFRs, waves 1 AND 2. MEASURED IN THE
  // DATABASE AFTER THE WRITE, never derived from the roster: 110 rows over 110
  // DISTINCT ids, 110 distinct source strings and 8 municipality_ids, splitting
  // 55 operating + 55 revenue, with fund_scope total_governmental / basis actual
  // / derivation published / audit_grade audited_gaap and fiscal month 1 uniform
  // across all 110, and 0 null-or-zero totals.
  //
  //   wave 1   Marion 10 · Hamilton 10 · Allen 9 · Lake 2        = 31 years
  //   wave 2   St. Joseph 6 · Elkhart 6 · Tippecanoe 6 · Hendricks 6 = 24 years
  //
  // ⚠⚠ THE PARTITION GATE FAILED CLOSED ON WAVE 2's FIRST STAMPER RUN —
  // `basis/in-county-acfr-tg: expected 62, got 110` — which is the gate working,
  // for the second wave running. That is what this number is for.
  //
  // ⚠⚠ THE SHORT YEAR COUNTS ARE THE POINT, NOT A DEFECT. Lake loads 2 of 8
  // filings and each wave-2 county 6 of 8-or-9, because the rest are SBOA
  // REGULATORY-BASIS reports with no governmental-funds statement in them.
  // Statewide, 459 of Indiana's 562 county filings are regulatory basis and only
  // 17 counties ever file GAAP — see IN_COUNTY_BASIS_GAPS. ⚠ AND THE GAAP WINDOW
  // OPENS AT FY2019 FOR EVERY COUNTY OUTSIDE THE TOP THREE, so a wave 3 cannot
  // assume ten years each. Re-measure this from the table; never add rows per
  // county per year.
  //
  // ⚠⚠ WAVE 3 (2026-09-08) TRIPPED IT A THIRD TIME — `basis/in-county-acfr-tg:
  // expected 110, got 156` — and the number below is again the MEASURED count,
  // read out of the table after the write, never derived from the roster.
  //
  //   wave 3   Vanderburgh 6 · Porter 5 · Johnson 6 · Monroe 6   = 23 years
  //
  // ⚠⚠ PORTER LOADS **FIVE** OF ITS SIX GAAP YEARS, AND THAT IS A FOURTH KIND OF
  // SHORTFALL: FY2022 is a DOCUMENT gap, not a coverage or a basis gap. The
  // filing exists, is GAAP and is unmodified — and its statements are IMAGES at
  // all three publishers that serve it (FAC, the Indiana State Board of
  // Accounts, and Porter County's own website, whose copy was produced by a
  // photocopier). 6+5+6+6 = 23, not 24. An expected count derived from
  // "four counties x six years" would have been 48 and would have been wrong.
  //
  // ⭐⭐ WAVE 4 (2026-09-08) COMPLETES THE FAMILY AT **198** — all seventeen
  // Indiana counties that have ever filed a GAAP audit, 99 county-years.
  // MEASURED IN THE TABLE after the write, like every count above it.
  //
  //   wave 4   Madison 6 · Clark 4 · Delaware 5 · LaPorte 2 · Vigo 4 = 21 years
  //
  // ⚠⚠ AND THE GATE FAILED CLOSED ON **BOTH** AXES THIS TIME — `expected 156,
  // got 198` twice, in one run. That is wave 3's lesson landing: there are FOUR
  // registries, and widening all four up front means both halves of this gate
  // now report the same number instead of one hiding behind the other.
  //
  // ⚠⚠ THE YEAR COUNTS ARE NOT UNIFORM AND MUST NOT BE DERIVED. Only Madison
  // runs FY2019-FY2024. Clark opens at FY2021 because its FY2019 and FY2020
  // filings are the only two `cash_basis` filings in the state; Delaware opens
  // at FY2020; and LaPorte and Vigo file GAAP for two and four years and then
  // REVERT to `other_basis`. "Five counties x six years" would have said 60 new
  // rows and 216 total. The answer is 42 and 198.
  'in-county-acfr-tg': 198,
  // Knight session 6b (Tennessee's first local entity), measured from the ACTUAL
  // post-write count on 2026-08-30. 20 = 10 fiscal years x 2 datasets, ONE
  // consolidated entity. See the fuller note on the same id in
  // scripts/classifyFundScope.mjs.
  'tn-local-acfr-gf': 20,
  // ⚠ MISSING ENTRY, added 2026-11-02 — not a number that moved, one that was
  // never written. The LA City AUDITED General Fund series (piece 2 of the
  // audit-grade milestone, 20 rows registered 2026-10-31, `0dce86f9`) got its
  // `fund_scope` expectation but never its `basis` one, so this gate has been
  // reading `expected 0, got 20` ever since. `fundScopeExpectations.mjs`
  // already carries 'la-city-acfr-gf': 20 and passes, which is what makes the
  // omission legible rather than ambiguous.
  // MEASURED IN THE TABLE 2026-11-02: 20 rows / 20 DISTINCT ids / 20 strings /
  // 1 entity, of which 2 are FY2025. `strings` equals rows here because each
  // data_source names its own fiscal year and dataset — the in-county-acfr-tg
  // shape, not the one-string-per-family shape.
  // basis='actual': these are the printed General Fund column of an audited,
  // closed-year ACFR. ⚠ This is the series that exists so a reader has
  // something to switch TO — see the LA note in basisRegistry.mjs; it is a
  // SECOND series beside the Controller's all-funds one, never a correction of
  // it, and the two will never agree.
  'la-city-acfr-gf': 20,
  // Florida DFS. Was 190 (Knight session 3, seven entities); re-measured
  // 2026-09-02 after the STATEWIDE sweep loaded every filing city and county.
  //
  // 12,764 = 6,382 entity-years x 2 datasets, over 34 source strings and 479
  // entities across FY2012-FY2025.
  //
  // ⚠ The PATTERN did not widen — it was interrogated before this number was
  // touched, which is the rule this gate exists to enforce: 0 rows outside
  // Florida, 0 rows of an entity type the family cannot contain (city and county
  // only), 0 dataset types beyond operating/revenue, and 0 duplicate
  // (entity, year, dataset) keys. The family grew because a load added members,
  // and that load reconciles to the registry BY DIGEST, member for member
  // (scripts/verifyFlStatewideLoad.mjs).
  //
  // ⚠ 6,382 rather than 6,396 entity-years: 14 are withheld because DFS's own
  // totals report contradicts its own detail report for them. See
  // scripts/data/flOracleDrift.mjs.
  'fl-dfs-afr': 12764,
  // Pennsylvania DCED form DCED-CLGS-30, statewide sweep, measured 2026-09-03.
  // Was absent entirely: the Knight session-5 load's 58 rows were never claimed
  // by a basis or reporting_entity entry, so Pennsylvania sat in the `unknown`
  // bucket and nothing noticed.
  //
  // 51,078 = 25,539 approved entity-years x 2 datasets, over exactly 40 source
  // strings = 10 fiscal years x 2 datasets x 2 SCOPES — DCED publishes a
  // municipal report that is all-funds and a county report that is
  // governmental, and the loader writes which one into the source string.
  //
  // ⚠ THE PATTERN WAS INTERROGATED BEFORE THIS NUMBER WAS WRITTEN, which is the
  // rule this gate exists to enforce: every row maps to a registry entity, each
  // row's fund_scope matches that entity's report, every row carries its own
  // entity's fiscal month (1, or 7 for Philadelphia), and the loaded set
  // reconciles to the registry BY DIGEST — 4aeb630dde9f86e85e3af72200ad30fa,
  // member for member (scripts/verifyPaStatewideLoad.mjs). The family grew
  // because a load added members, not because a pattern widened.
  'pa-dced-clgs30': 51078,
  // South Carolina RFA Local Government Finance Report, county blocks. Statewide
  // sweep, measured 2026-09-03 from the ACTUAL post-write count.
  //
  // Was absent entirely: the Knight session-6a load's 52 rows were never claimed
  // by a basis entry, so South Carolina sat in the `unknown` bucket and nothing
  // noticed — the same gap Pennsylvania carried until #133.
  //
  // 1,170 = 585 loadable county-years x 2 datasets, over exactly 26 source
  // strings = 13 fiscal years x 2 datasets, across all 46 counties.
  //
  // ⚠ 585 rather than 598 county-years: 13 are refused because the publisher
  // marks them not reported — by an asterisk in the column header (Clarendon
  // FY23/24, Jasper FY23/24, Kershaw FY21) or an `N` in the `County Info` matrix
  // (Allendale FY20/21/24, Hampton FY22, Orangeburg FY21, Williamsburg
  // FY22/23/24). Neither signal is a superset of the other, so a county-year is
  // trusted only when BOTH agree, and a refused year is ABSENT rather than $0.
  //
  // ⚠ THE PATTERN WAS INTERROGATED BEFORE THIS NUMBER WAS WRITTEN, which is the
  // rule this gate exists to enforce: 0 rows outside South Carolina, 0 rows of an
  // entity type the family cannot contain (county only), exactly 2 dataset types,
  // exactly 26 distinct source strings over exactly 46 entity ids, and 0 duplicate
  // (entity, year, dataset) keys. The loaded set also reconciles to the workbook
  // BY DIGEST — 8723ea9adbb20af36dbc3ff12a51e383, member for member
  // (scripts/verifyScStatewideLoad.mjs). The family grew because a load added
  // members, not because a pattern widened.
  //
  // ⚠ There is deliberately NO reporting_entity twin for this id: RFA never says
  // whether a county's component units are inside its County-only figures, so
  // those rows stay `unknown`. See scripts/data/reportingEntityRegistry.mjs.
  'sc-rfa-lgf': 1170,
  // Knight session 4 (Georgia DCA RLGF), measured from the ACTUAL post-write
  // count on 2026-08-29. A NEW family, so no pre-existing count moved.
  // 76 = 38 entity-years x 2 datasets, over 44 source strings — more strings per
  // row than Florida because the GA label carries the per-year AUDIT BRANCH as
  // well as the fiscal year.
  // ⚠ The 38 are not 4 entities x 10 years: DCA's own listing has no Macon-Bibb
  // FY2024 and no Milledgeville FY2018, and this load covers FY2016+ only
  // (FY2009-2015 is a different form generation). Those gaps are the
  // publisher's, not fetch failures.
  // ⚠ This count WILL rise when the FY2009-2015 follow-up or the statewide
  // sweep lands. Re-measure with evidence then; a partition count is a
  // measurement with a date, not a constant.
  //
  // ⭐ IT DID, AND NOBODY RE-MEASURED: 76 -> 12,611, RE-MEASURED IN THE TABLE
  // 2026-10-28. The statewide sweep (#274) landed on 2026-10-19 and this number
  // was not touched, so THIS GATE HAS BEEN FAILING CLOSED EVER SINCE —
  // `basis/ga-dca-rlgf: expected 76, got 12611` — which is why it is being
  // corrected from an unrelated Alaska milestone. A red gate blocks every
  // family's write, not just its own.
  //
  // ⚠ THE PATTERN WAS INTERROGATED BEFORE THIS NUMBER MOVED, which is the rule
  // this file's header enforces, and it is byte-identical to the one that
  // measured 76: 12,611 rows over 12,611 DISTINCT ids, 60 source strings
  // (= 10 fiscal years x 2 datasets x 3 audit-status suffixes), 689 Georgia
  // entities, 0 rows outside Georgia, exactly 2 dataset types, 0 duplicate
  // (entity, year, dataset) keys, 0 null-or-non-positive totals, and a single
  // fund_scope. The rows became more numerous; the pattern did not widen.
  //
  // ⭐ 12,611 -> 21,682 ON 2026-10-28, AND THE +9,071 IS THE V1 GENERATION
  // FINALLY BEING CLAIMED. FY2009-FY2015, loaded by #273, sat outside this
  // entry's FY2016+ anchor while carrying `basis = actual` written directly by
  // their loader — so the table asserted a basis no entry evidenced, and
  // `--reset` would have wiped it unrecoverably. The V1 form has now been read
  // (175 of 4,551 workbooks, 25 per fiscal year): 175/175 carry a "fiscal year
  // ended" caption and the instruction "* Use audit, if available", and a 1/40
  // dry run of the loader reports 1,026 form-vs-extract oracle checks run with
  // 0 failures. Evidence in basisRegistry.mjs.
  //
  // ⚠ THIS IS A RE-MEASUREMENT AFTER A PATTERN CHANGE, which this file's header
  // normally forbids — so the pattern was interrogated first, on both sides of
  // the boundary: 21,682 rows over 21,682 DISTINCT ids, 92 source strings, 695
  // Georgia entities, 0 rows outside Georgia, exactly 2 dataset types, 3 entity
  // types, FY2009-FY2025, 0 duplicate (entity, year, dataset) keys. The widened
  // range claims the 9,071 rows it was meant to and not one more: 12,611 +
  // 9,071 = 21,682, the whole Georgia family and nothing else.
  'ga-dca-rlgf': 21682,
  // Alaska — Anchorage (#298) and the six largest boroughs (#299), one family
  // across two fiscal calendars. MEASURED IN THE TABLE 2026-10-28, never
  // derived from the roster: 139 rows over 139 DISTINCT ids and 139 distinct
  // source strings, 7 entities, 0 rows outside Alaska, exactly 2 dataset types,
  // 0 duplicate (entity, year, dataset) keys, 0 null-or-non-positive totals,
  // and uniform general_fund / published.
  //
  // ⚠⚠ A NEW ENTRY FOR AN OLD FAMILY. These rows have been loaded since
  // 2026-10-28 and read `basis = unknown` the whole time, because the family
  // went into fundScopeRegistry.mjs and into no sibling registry — the same
  // "widened one registry of four" shape as `in-gateway-afr` above. The 139 is
  // the count of rows this entry newly claims; no pre-existing count moved.
  //
  // ⚠ THE FAMILY IS DELIBERATELY NON-UNIFORM and a uniformity check must not
  // read that as a defect: entity_type is city AND county (an Alaska borough is
  // a census SUMLEV 050 county-equivalent; Anchorage and Juneau are unified
  // city-boroughs), and the fiscal month is 1 for Anchorage and 7 for the six
  // boroughs. Year counts run 13, 10, 10, 10, 10, 8 and 9/8 — Fairbanks North
  // Star differs BETWEEN ITS TWO DATASETS, because FY2018 revenue is a declared
  // document gap while FY2018 expenditure loads. 139 is an odd number for that
  // reason alone.
  //
  // ⚠ 0 of the 139 carry a fiscal year after FY2025, so the unclosed-year rule
  // has nothing to catch here. Worth stating: two fiscal calendars in one
  // family is exactly the setting where it would.
  // ⚠ 139 -> 309 on 2026-10-29. NOT a pattern change: Alaska's wave 1 and wave 2
  // loads (#309, #310) added 170 rows and updated fundScopeExpectations.mjs
  // without updating THIS file, so the number here had been stale since. The
  // live count is 309 and matches scripts/data/fundScopeExpectations.mjs.
  'ak-local-acfr-gf': 309,
  // Hawaii's whole local layer — four counties, the state has no
  // municipalities at all. 67 = Honolulu 20 + Maui 20 + Kaua'i 18 + Hawaii
  // County 9. Hawaii County is 9 and not 18 because five of its FY-modes are
  // DOCUMENT GAPS (image-only scans and degraded OCR text layers), each
  // declared with its measured cause in scripts/processHiCounties.js.
  'hi-local-acfr-gf': 67,
  // Knight session 7a (Michigan Treasury F-65), measured from the ACTUAL
  // post-write count on 2026-08-30. A NEW family, so no pre-existing count
  // moved. 128 = 32 entity-years x 2 dataset types x 2 FUND SCOPES — Detroit and
  // Wayne County, FY2010-FY2025 with no gaps in either series.
  // ⚠ Unlike the fund-scope registry, basis does not split by scope: both series
  // are `actual`, so ONE entry claims all 128.
  //
  // ⭐ RE-MEASURED 2026-08-31: 128 -> 23,084, the Michigan STATEWIDE sweep. Same
  // family, same pattern, same publisher — 364 cities and counties instead of 2.
  // 23,084 = 5,771 entity-years x 2 dataset types x 2 fund scopes.
  //
  // ⚠ This is the case the standing lesson above describes: the pattern did not
  // widen and did not claim a row it should not; the right rows became more
  // numerous. The "do NOT edit the expected number" rule is about a pattern
  // reaching the WRONG rows. Verified before editing: 23,084 is the exact count
  // of `data_source LIKE 'Michigan Treasury Form F-65%'` in the live table, over
  // exactly 364 municipality_ids.
  //
  // ⭐ RE-MEASURED 2026-09-02: 23,084 -> 116,456, the Michigan TOWNSHIP and
  // VILLAGE sweep. Same family, same pattern, same publisher — the state's other
  // 1,493 general-purpose local governments. 116,456 = 23,084 + 93,372, and
  // 93,372 = 23,343 entity-years x 2 dataset types x 2 fund scopes.
  //
  // ⚠ Verified BEFORE editing, the same way and with the same questions asked of
  // the pattern rather than of the total: `data_source LIKE 'Michigan Treasury
  // Form F-65%'` selects exactly 116,456 rows over exactly 1,856
  // municipality_ids — the roster's own size — with ZERO rows outside Michigan,
  // ZERO rows of an entity type this family cannot contain, FY2010-FY2025, and
  // 64 distinct source names (2 faces x 16 years x 2 scopes). A widened pattern
  // shows up in those columns, not in the count.
  'mi-treasury-f65': 116456,
  // NY OSC city AFRs, measured 2026-10-11 against the live table after the
  // load. 6,357 rows / 6,357 DISTINCT ids / 108 strings / 61 entities. The
  // basis entry is ONE pattern covering BOTH fund scopes (the fund-scope
  // registry splits them into 3,294 general_fund + 3,063 total_governmental,
  // and 3294 + 3063 = 6357 — the two tables reconcile).
  // ⚠ The gate failed closed here first, `basis/ny-osc-city: expected 0, got
  // 6357`, because a new family defaults to 0 until it is measured. That is
  // the gate working, exactly as the header says. The number below is the
  // MEASURED count, not an edit to make a red gate green.
  'ny-osc-city': 6357,
  // NY OSC SCHOOL DISTRICT AFRs, loaded 2026-10-11 and MEASURED against the
  // live table — the plan estimated ~85,400 and the truth is 82,564. Like
  // `ny-osc-city` above, this basis entry is ONE pattern covering BOTH fund
  // scopes (the fund-scope registry splits them into 43,163 general_fund +
  // 39,401 total_governmental, and 43163 + 39401 = 82564 — the two tables
  // reconcile). 717 districts x 31 fiscal years FY1995-FY2025 x 2 datasets,
  // less the 3,762 total_governmental cells refused for a retired fund prefix
  // and the district-years where a district filed no revenue/expenditure
  // section at all.
  'ny-osc-school': 82564,
  // NY OSC TOWN / VILLAGE / COUNTY AFRs — finishing New York, 2026-10-19.
  // ⚠ ONE basis entry covering all THREE classes and both fund scopes, where
  // the fund-scope registry has six. The basis is identical across the three —
  // the same AFR, filed under the same manual, for a closed fiscal period —
  // and the fund-scope registry is split per class only because the
  // governmental FUND LIST differs by class.
  //
  // MEASURED against the live table after each class loads, never predicted.
  //     County    3532 general_fund +  3204 total_governmental =  6736  ✅
  //     Village  33539 general_fund + 32518 total_governmental = 66057  ✅
  //     Town     56960 general_fund + 55754 total_governmental = 112714  ✅
  //                                                       total =  185507
  'ny-osc-municipal': 185507,
  // The sixteen entity-published city/state ACFR families, measured 2026-08-19.
  // Evidence: docs/superpowers/plans/ACFR-GF-CLASSIFICATION-RECON.md §2.
  'or-city-acfr-gf': 106,
  'az-muni-acfr-gf': 64,
  'seattle-city-acfr-gf': 34,
  'state-acfr-gf-by-name': 56,
  // ⚠⚠ NEW ENTRY 2026-09-11, ahead of the Indiana Gateway statewide sweep.
  // 106 is the PRE-SWEEP count, MEASURED IN THE TABLE on 2026-09-11 with the
  // entry's own anchored pattern (106 rows / 106 DISTINCT ids / 5 entities /
  // FY2012-FY2025), never derived from the 660-government roster. The distinct-id
  // count is asserted alongside the row count because an unpaged read returns a
  // plausible number — see reference_paged_reads_need_total_order.
  //
  // ⚠ THIS NUMBER IS EXPECTED TO MOVE ONCE, TO ROUGHLY 16,878, when the
  // FY2012-FY2024 sweep commits (16,876 swept rows + Marion County's 2 FY2025
  // rows, which sit outside the loaded window and are not rewritten). DO NOT
  // pre-write that figure here: a partition count is a MEASUREMENT WITH A DATE,
  // and the load ceremony re-measures it in the table. If the post-load count is
  // not what the roster predicts, the DIFFERENCE is the finding.
  // ⭐ RE-MEASURED IN THE TABLE 2026-09-12, immediately after the FY2012-FY2024
  // statewide sweep: 16,705 rows / 16,705 DISTINCT ids / 28 strings / 659
  // entities / 0 non-Indiana / 0 wrong fund_scope or basis.
  //
  // ⚠ THE GATE'S OWN INSTRUCTION IS "fix the pattern, do NOT edit the expected
  // number", and that rule is for a pattern claiming the WRONG rows. It is not a
  // bar on re-measuring when the rows are right and there are simply more of
  // them — the same distinction basisRegistry's `city-adopted-budget-doc` entry
  // had to make for San Francisco's cron sync. The pattern was PROVED correct
  // before this number moved: 28 strings is exactly 14 fiscal years x 2
  // datasets, and it claims 0 rows outside Indiana.
  //
  // 106 -> 16,705 -> 16,878. The middle figure was the sweep with 173 rows
  // MISSING: the never-overwrite guard keyed on three columns where the RPC
  // keys on five, so it refused writes that could never have collided
  // (Bloomington 21, fourteen GAAP counties 152). Guard fixed, those years
  // re-run, and the deficit register:rows then reported was EXACTLY 173.
  // 16,878 = 16,876 swept rows + Marion County's 2 FY2025 rows, which sit
  // OUTSIDE the loaded window and were never rewritten.
  'in-gateway-afr': 16878,
  // ⚠ NEW ENTRY 2026-11-02 — Virginia APA Comparative Report, `basis = actual`.
  // MEASURED IN THE TABLE the same day, not derived from the APA's roster:
  // 608 rows / 608 DISTINCT ids / 1 string / 161 entities / FY2023-FY2024.
  // The distinct-id count is asserted beside the row count for the reason the
  // in-gateway-afr note gives — an unpaged read returns a plausible number
  // (reference_paged_reads_need_total_order).
  // It splits evenly, every entity-year carrying both faces:
  //     FY2023 operating 150 + revenue_local_only 150
  //     FY2024 operating 154 + revenue_local_only 154
  // ⚠ BOTH loaded fiscal years are CLOSED, which is what lets this be `actual`
  // at all: every Virginia locality closes June 30, and FY2024 ended
  // 2024-06-30. The unclosed-year rule at the top of this file is the gate that
  // would catch it otherwise.
  // ⚠ 608 is TT's holding, not the APA's coverage — the report carries 174
  // localities and TT holds 161 of them. A later onboarding wave moves this
  // number legitimately; re-measure, do not assume.
  // ⭐ RE-MEASURED 2026-12-14: 608 -> 2,930. The TABLE GREW case, and the
  // "later wave" the note above said would move this number legitimately:
  //   2,930 rows / 2,930 DISTINCT ids / 1 string / 171 entities / FY2017-FY2025
  //   1,465 operating + 1,465 revenue, every entity-year paired.
  // The +2,322 are the 2026-12-03 loads: FY2017-FY2022 (ec0c030e), FY2025
  // (20f55838) and the FY2023 amended release (5ab5ea0d). Nothing else moved.
  // All nine years are closed (June 30 year-end), so the unclosed-year rule holds.
  'va-apa-comparative-report': 2930,

  // Nevada's first local entities — 11 filings x 2 faces. Reno FY2021-FY2025
  // and Washoe County FY2019, FY2020, FY2022-FY2025. Two fiscal-year sets are
  // deliberately absent and NEITHER is a zero row: Reno FY2017-FY2020 print
  // the statement over two pages, and Washoe FY2021 is published but its
  // filename has not been found (403 on the directory, not 404). Both are
  // declared in scripts/data/nvAcfrSources.mjs.
  'nv-local-acfr-gf': 22,
  // ⭐ ADDED 2026-12-14 — three Nebraska APA basis entries that were registered
  // (2026-12-03, -07, -09) without an expectation here, so this gate has failed
  // on every run since and the stamper never ran. The loaders write `basis` on
  // the row; the 2026-12-14 dry run found 0 rows that would change, i.e. every
  // claimed row already carries its entry's value. Measured that day:
  //   ne-apa-audit-data-query      23,050 rows  (FY2001-FY2011 query family;
  //                                              the 23,050 registered 2026-12-07)
  //   ne-apa-municipal-actual       3,774 rows  (Municipal Audit Report, all bases,
  //                                              plus the waiver family)
  //   ne-apa-county-audit-actual    1,976 rows  (County Audit Report, all bases:
  //                                              1,678 by 12-11, +38 on 12-12 (#468),
  //                                              +260 on 12-14 (#470))
  'ne-apa-audit-data-query': 23050,
  //
  // ⛔⛔⛔ RE-MEASURED 2026-12-16, AND THE REASON IS THE WHOLE POINT OF THIS
  // BLOCK: THE SAME MISTAKE THE COMMENT ABOVE DESCRIBES HAPPENED AGAIN, TWO
  // DAYS LATER. #490 (Dawes FY2016) and #491 (the municipal re-measurement)
  // each re-measured their entry in scripts/data/fundScopeExpectations.mjs and
  // left the BASIS expectation here untouched. There are two expectation
  // tables, a load touches both families, and updating one looks complete.
  //
  // ⚠⚠ So this gate has been RED since 12-14 and the basis stamper has not run
  // since. Found only because the federal classification had to run it.
  //
  // ⭐ NEITHER DELTA NEEDED A NEW MEASUREMENT — both are arithmetic on figures
  // already measured and attributed in those two PRs:
  //
  //   ne-apa-municipal-actual   3,774 -> 4,424
  //     = 2,940 (ne-apa-municipal-audit-tg, re-measured in #491, where the
  //              +650 was attributed id-by-id to the OCR sweep's own
  //              neMunicipalOcrFy20132025CreatedIds.json)
  //     + 1,484 (ne-apa-municipal-waiver-all-funds, unmoved)
  //     and 4,424 is exactly what the stamper's own pattern claims.
  //
  //   ne-apa-county-audit-actual  1,976 -> 1,978
  //     = ne-apa-county-audit-tg after #490, the +2 being the Dawes County
  //       FY2016 revenue and operating rows (neDawesFy2016CreatedIds.json).
  //
  // ⚠ A FUTURE LOAD MUST RE-MEASURE BOTH TABLES. Grepping an entry id finds
  // only the table it sits in; the basis id ('…-actual') and the scope id
  // ('…-tg') are DIFFERENT STRINGS for the same rows, so a grep for one will
  // never surface the other.
  'ne-apa-municipal-actual': 4424,
  'ne-apa-county-audit-actual': 1978,

  // ⭐⭐ THE US FEDERAL UNIFIED BUDGET — `actual`, 153 rows, classified
  // 2026-12-16 after being `unknown` on all three axes since it was loaded.
  // Evidence: docs/superpowers/plans/SCOPE-01-RECON.md Task 15 §15.4, and
  // scripts/data/usFederalFamilies.mjs, which holds the one pattern all three
  // axes share. ⚠ Moves to 156 when FY2026 loads — see the matching note in
  // fundScopeExpectations.mjs, which is the OTHER table that has to move.
  'us-federal-unified-budget': 153,
});

export const EXPECTED_REPORTING_ENTITY_ROWS = Object.freeze({
  'mn-osa': 21794,
  'state-acfr-gf': 1448,
  // RE-MEASURED 2026-10-06: 286 -> 308, the same +22 Redmond rows explained in
  // EXPECTED_BASIS_ROWS above. Redmond is primary_government like every other
  // WA SAO entity: the SAO's bound statements present component units
  // discretely, and TT sums only the governmental funds column.
  //
  // RE-MEASURED 2026-10-06 (phase 2): 308 -> 328, the +20 being Duvall.
  // ⚠ Duvall's BARS statements state the same boundary differently and reach
  // the same answer: Note 1 says "Component units are required to be
  // disclosed but are not included in the financial statements", so the
  // General Fund column is the primary government and nothing else.
  'wa-sao': 328,
  // Florida DFS, re-measured 2026-09-02 after the statewide sweep. Same 12,764
  // rows as the basis entry above; primary_government because DFS publishes
  // discretely presented component units in their own twelfth fund column and TT
  // sums only the five governmental ones. ⚠ The exact OPPOSITE of mn-osa
  // directly above, which consolidates its component units into the same columns.
  'fl-dfs-afr': 12764,
  // PA DCED statewide — the same 51,078 rows as the basis entry above.
  // primary_government because neither DCED report publishes a component-unit
  // column, and the county report keeps proprietary, internal service and
  // fiduciary funds in blocks this loader never reads. ⚠ Also the exact opposite
  // of mn-osa, which consolidates component units into the same columns.
  'pa-dced-clgs30': 51078,
  // AUSTIN-TRAVIS-01. Evidence: AUSTIN-TRAVIS-01-SCOPE-RECON.md §3.
  'tx-local-acfr-gf': 76,
  // Knight session 7a (Michigan Treasury F-65), measured 2026-08-30. The same
  // 23,084 rows as the basis entry above; primary_government because the F-65
  // publishes discretely presented component units in their own column d and TT
  // reads only columns a and b. ⚠ ONE entry spans BOTH fund scopes — the entity
  // boundary is identical whether TT reads column a alone or a + b.
  //
  // ⭐ RE-MEASURED 2026-08-31 alongside the basis entry: 128 -> 23,084. The
  // column-d fact that justifies `primary_government` is a property of the FORM,
  // so it holds for all 364 filers exactly as it held for two.
  //
  // ⭐ RE-MEASURED 2026-09-02 alongside the basis entry: 23,084 -> 116,456, the
  // township and village sweep. The same reasoning carries a third time and for
  // the same reason: column d is a fact about the FORM every filer submits, so
  // it holds for 1,856 filers exactly as it held for 364 and for two.
  'mi-treasury-f65': 116456,
  // CO-SPRINGS-EPC-01, measured 2026-08-21: Colorado Springs 28 + El Paso
  // County 36. A NEW family, so no pre-existing count moved.
  // Evidence: docs/superpowers/plans/CO-SPRINGS-EPC-01-CLOSEOUT.md section 6.
  // ⚠ 64 -> 88 on 2026-08-30: Knight session 7b extended this family with City
  // of Boulder (7 years) and Boulder County (5 years) = 24 rows. The
  // pre-existing 64 did not move.
  'co-local-acfr-gf': 88,
  // Knight session 7b — Kansas's FIRST local entities. A NEW family. 84 = 42
  // entity-years x 2 datasets (Wichita FY2000-2025 less FY2001/FY2008; Sedgwick
  // County FY2006-2024 less FY2019). The four absent years are DECLARED
  // document gaps, never written as $0 — see scripts/extractCoKsAll.mjs.
  'ks-local-acfr-gf': 84,
  // ⚠⚠ NEW ENTRY 2026-09-11, ahead of the Indiana Gateway statewide sweep.
  // Same family and the same 106 as the basis entry above — one family, two
  // axes, and they must move together. MEASURED IN THE TABLE on 2026-09-11 with
  // the entry's own anchored pattern (106 rows / 106 DISTINCT ids / 5 entities /
  // FY2012-FY2025), never derived from the 660-government roster.
  //
  // ⚠⚠ EVERY ONE OF THOSE 106 ROWS CARRIED `reporting_entity = 'unknown'` until
  // this entry existed, because reportingEntityRegistry claimed the family with
  // nothing at all while auditGradeRegistry had claimed it since Knight session
  // 5. That is the "widened one registry of four" defect in a FIFTH place.
  //
  // ⚠ EXPECTED TO MOVE ONCE, TO ROUGHLY 16,878, when the FY2012-FY2024 sweep
  // commits. Re-measure in the table at load time; do not pre-write it.
  // ⭐ RE-MEASURED IN THE TABLE 2026-09-12, immediately after the FY2012-FY2024
  // statewide sweep: 16,705 rows / 16,705 DISTINCT ids / 28 strings / 659
  // entities / 0 non-Indiana / 0 wrong fund_scope or basis.
  //
  // ⚠ THE GATE'S OWN INSTRUCTION IS "fix the pattern, do NOT edit the expected
  // number", and that rule is for a pattern claiming the WRONG rows. It is not a
  // bar on re-measuring when the rows are right and there are simply more of
  // them — the same distinction basisRegistry's `city-adopted-budget-doc` entry
  // had to make for San Francisco's cron sync. The pattern was PROVED correct
  // before this number moved: 28 strings is exactly 14 fiscal years x 2
  // datasets, and it claims 0 rows outside Indiana.
  //
  // 106 -> 16,705 -> 16,878. The middle figure was the sweep with 173 rows
  // MISSING: the never-overwrite guard keyed on three columns where the RPC
  // keys on five, so it refused writes that could never have collided
  // (Bloomington 21, fourteen GAAP counties 152). Guard fixed, those years
  // re-run, and the deficit register:rows then reported was EXACTLY 173.
  // 16,878 = 16,876 swept rows + Marion County's 2 FY2025 rows, which sit
  // OUTSIDE the loaded window and were never rewritten.
  'in-gateway-afr': 16878,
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
  // Indiana counties, waves 1 and 2 — the same 110 rows as the basis entry
  // above, measured in the table after the write. `primary_government` because a
  // DISCRETELY PRESENTED component unit appears only in the government-wide
  // statements, never in a governmental-FUNDS total, while a BLENDED one is a
  // fund of the primary government and therefore is inside.
  // ⚠⚠ Uniquely well evidenced, because the auditors keep saying so. Wave 1:
  // Allen County QUALIFIED in all nine years for OMITTING component units it
  // should have presented discretely, Lake ADVERSE for omitting them entirely.
  // Wave 2 adds five more of the same shape — St. Joseph ADVERSE (FY2020) and
  // DISCLAIMED (FY2021) over two public libraries it left out, Elkhart QUALIFIED
  // (FY2020, FY2021) over four — plus three that name BUSINESS-TYPE ACTIVITIES
  // (Hendricks FY2020-FY2022). Wave 3 adds ONE more — Porter FY2019, ADVERSE for
  // unevidenced capital assets at the county AIRPORT and for omitting the county
  // PUBLIC LIBRARY. Eighteen of nineteen modified opinions across the three
  // waves land on units this scope does not report, and they land there because
  // modified-accrual fund statements report neither component units nor capital
  // assets. (The nineteenth is Allen FY2020, flagged `fund_level`.)
  // ⚠ MEASURED FROM THE TABLE after each write, like its basis twin.
  //
  // ⭐ WAVE 4 BRINGS IT TO 198 AND COMPLETES THE FAMILY. Ten more modifications
  // arrive with it — Clark in all four of its years, Madison in three, LaPorte
  // in both, Vigo in one — and ONE OF THEM IS THE FAMILY'S SECOND FUND-LEVEL
  // MODIFICATION: Clark FY2022, qualified on the Aggregate Remaining Fund
  // Information because the Jail Commissary fund's records were "unavailable to
  // be audited" as a result of an ongoing investigation. That is a governmental
  // fund, and its $2,019,288 of revenue and $2,446,254 of expenditure are inside
  // the loaded totals. Loaded as published, flagged, and printed at load time.
  'in-county-acfr-tg': 198,
  // Alaska — Anchorage (#298) and the six largest boroughs (#299). The same
  // 139 rows as the basis entry above, MEASURED IN THE TABLE 2026-10-28; one
  // family, four axes, and they must move together.
  //
  // `primary_government` because a discretely presented component unit appears
  // only in the government-wide statements under GASB 34, which six of the
  // seven say in their own words, and because the BLENDED side — the one that
  // can reach a fund — barely exists here: four of the seven report NO blended
  // unit at all, Anchorage's single one (CIVICVentures) is "accounted for as a
  // debt service fund", and Kenai Peninsula's is blended into the HOSPITAL,
  // itself a discrete component unit.
  //
  // ⚠ Anchorage's General Fund carries Education at 263,714,389 in FY2024 and
  // still belongs here: that is the MUNICIPALITY'S APPROPRIATION to a school
  // district it does not consolidate, not the district's own books.
  // ⚠ 139 -> 309 on 2026-10-29. NOT a pattern change: Alaska's wave 1 and wave 2
  // loads (#309, #310) added 170 rows and updated fundScopeExpectations.mjs
  // without updating THIS file, so the number here had been stale since. The
  // live count is 309 and matches scripts/data/fundScopeExpectations.mjs.
  'ak-local-acfr-gf': 309,
  // Hawaii's whole local layer — four counties, the state has no
  // municipalities at all. 67 = Honolulu 20 + Maui 20 + Kaua'i 18 + Hawaii
  // County 9. Hawaii County is 9 and not 18 because five of its FY-modes are
  // DOCUMENT GAPS (image-only scans and degraded OCR text layers), each
  // declared with its measured cause in scripts/processHiCounties.js.
  'hi-local-acfr-gf': 67,
  // The sixteen entity-published city/state ACFR families.
  // Evidence: ACFR-GF-CLASSIFICATION-RECON.md §3.
  'or-city-acfr-gf': 106,
  'az-muni-acfr-gf': 64,
  'seattle-city-acfr-gf': 34,
  'state-acfr-gf-by-name': 56,
  // ⚠ NEW ENTRY 2026-11-03 — Virginia APA, `incl_component_units`, the third
  // and last axis this family was missing. MEASURED IN THE TABLE the same day:
  // 608 rows / 608 DISTINCT ids / 1 string / 161 entities / FY2023-FY2024.
  // ⚠ It is 608, not 304: reporting_entity describes the whole family, so BOTH
  // dataset_types carry it. The fund-scope and basis entries are 608 for the
  // same reason; only the figure-changing B-1 backfill was revenue-only.
  // ⚠ 161 is TT's holding, not the APA's 174 localities. A later onboarding
  // wave moves this legitimately — re-measure, do not assume.
  // ⭐ RE-MEASURED 2026-12-14: 608 -> 2,930. The TABLE GREW case, and the
  // "later wave" the note above said would move this number legitimately:
  //   2,930 rows / 2,930 DISTINCT ids / 1 string / 171 entities / FY2017-FY2025
  //   1,465 operating + 1,465 revenue, every entity-year paired.
  // The +2,322 are the 2026-12-03 loads: FY2017-FY2022 (ec0c030e), FY2025
  // (20f55838) and the FY2023 amended release (5ab5ea0d). Nothing else moved.
  // ⚠ The 2,322 new rows were loaded WITHOUT this stamp (they read `unknown`;
  // verifyAxisStamps.mjs caught it 2026-12-14). The value covers all nine years:
  // reportingEntityRegistry.mjs records the re-run over all 1,465 operating rows.
  'va-apa-comparative-report': 2930,
  // ⚠ NEW ENTRIES 2026-11-03, measured in the table the same day. These retire
  // two of the reportingEntityRegistry header's three "no document" families.
  //   oh-aos             6,616 rows /  6,616 ids / 1 string / 341 entities / FY2016-FY2025
  //   ca-sco-city-exp   10,932 rows / 10,932 ids / 1 string / 480 entities / FY2003-FY2025
  //   ca-sco-city-rev   10,932 rows / 10,932 ids / 1 string / 480 entities / FY2003-FY2025
  //   ca-sco-county-exp  1,245 rows /  1,245 ids / 1 string /  57 entities / FY2003-FY2025
  // ⚠ The CA counts are the same numbers the basis gate above carries, RE-MEASURED
  // rather than copied across — they moved once already this week when the FY2025
  // fleet load landed, which is exactly how a copied number goes stale.
  // ✅ `ca-sco-county-rev` JOINED THEM ON 2026-11-03 and this file's comment used
  // to say it was "deliberately absent: its reconciliation cannot separate the
  // discretely presented component unit from its own residue". That was true of
  // STANISLAUS, whose ratio was 1.36. The County of Alameda FY2024 settles it at
  // a ratio of 3,873 — see the entry at the bottom of reportingEntityRegistry.mjs.
  //   ca-sco-county-rev  1,245 rows /  1,245 ids / 1 string /  57 entities / FY2003-FY2025
  // ⚠ 1,245 is MEASURED, not copied from ca-sco-county-exp beside it, even though
  // the two are the same number and the same 57 counties: three independent
  // counts agree (this gate's own `got`, the basis gate above, and a direct
  // count of the data_source in treasury.budgets). Copying is how these go stale.
  'oh-aos': 6616,
  'ca-sco-city-exp': 10932,
  'ca-sco-city-rev': 10932,
  'ca-sco-county-exp': 1245,
  'ca-sco-county-rev': 1245,

  // Nevada's first local entities — 11 filings x 2 faces. Reno FY2021-FY2025
  // and Washoe County FY2019, FY2020, FY2022-FY2025. Two fiscal-year sets are
  // deliberately absent and NEITHER is a zero row: Reno FY2017-FY2020 print
  // the statement over two pages, and Washoe FY2021 is published but its
  // filename has not been found (403 on the directory, not 404). Both are
  // declared in scripts/data/nvAcfrSources.mjs.
  'nv-local-acfr-gf': 22,
});

/** The last fiscal year that has closed. A row after this cannot be an actual. */
const LAST_CLOSED_FY = 2025;

// ⚠⚠ Chunked by ENCODED LENGTH, not by member count — see scripts/lib/inChunks.mjs
// for the live run this cost (`write basis for ny-osc-municipal: Bad Request`,
// twenty-three families in).

let _supabase = null;
async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error('Missing SUPABASE_SERVICE_KEY (set it in .env). Use --dry-run for a no-write pass.');
    process.exit(1);
  }
  _supabase = createClient(url, key);
  return _supabase;
}

/**
 * Every distinct (data_source, fiscal_year) with its row count, plus how many
 * rows of each source currently carry each `basis` / `reporting_entity` value
 * (so the write can skip rows that already carry their entry's value).
 *
 * ⛔ PAGED BY KEY through scripts/lib/budgetRead.mjs since 2026-12-14. This
 * read used an OFFSET window over (data_source, fiscal_year, id); at ~801k rows
 * every page re-walked every row before it. The shared reader holds the key
 * cursor and the DISTINCT-ids guard. The earlier total-order lesson still
 * applies and is satisfied by construction: the cursor is the primary key.
 * (Measured 2026-08: with NO order this read counted ~2/3 of a 217,722-row
 * table, a different 2/3 every run, while the total came out right.)
 */
async function fetchSourceYearCounts(supabase) {
  const rows = await readBudgetRowsByKey(supabase, {
    select: 'id, data_source, fiscal_year, basis, reporting_entity',
  });
  const counts = new Map(); // data_source -> { rows, years, current: { basis, reporting_entity } }
  for (const r of rows) {
    if (!counts.has(r.data_source)) {
      counts.set(r.data_source, {
        rows: 0, years: new Map(), current: { basis: new Map(), reporting_entity: new Map() },
      });
    }
    const g = counts.get(r.data_source);
    g.rows += 1;
    g.years.set(r.fiscal_year, (g.years.get(r.fiscal_year) ?? 0) + 1);
    for (const col of ['basis', 'reporting_entity']) {
      g.current[col].set(r[col], (g.current[col].get(r[col]) ?? 0) + 1);
    }
  }
  return counts;
}

function planAxis(counts, registry, legalValues, unknownValue, expected, axisName) {
  const byEntry = new Map();
  let unknownRows = 0;
  const unknownStrings = new Set();
  const violations = [];

  for (const [source, g] of counts) {
    const { value, entryId } = classifyAxis(source, registry, legalValues, unknownValue);
    if (!entryId) {
      unknownRows += g.rows;
      unknownStrings.add(source);
      continue;
    }
    if (!byEntry.has(entryId)) byEntry.set(entryId, { value, rows: 0, strings: [], stale: 0 });
    const e = byEntry.get(entryId);
    e.rows += g.rows;
    e.strings.push(source);
    // Rows of this source that do NOT already carry the entry's value.
    e.stale += g.rows - (g.current?.[axisName]?.get(value) ?? 0);

    // The unclosed-year rule.
    if (axisName === 'basis' && value === BASIS.ACTUAL) {
      for (const [fy, n] of g.years) {
        if (fy > LAST_CLOSED_FY) violations.push({ source, fy, rows: n, entryId });
      }
    }
  }

  const mismatches = [];
  for (const [id, want] of Object.entries(expected)) {
    const got = byEntry.get(id)?.rows ?? 0;
    if (got !== want) mismatches.push({ id, want, got });
  }
  for (const id of byEntry.keys()) {
    if (!(id in expected)) mismatches.push({ id, want: 0, got: byEntry.get(id).rows });
  }

  return { byEntry, unknownRows, unknownStrings, mismatches, violations };
}

function report(axisName, plan, totalRows) {
  console.log(`\n── ${axisName} ──`);
  const claimed = [...plan.byEntry.values()].reduce((a, e) => a + e.rows, 0);
  for (const [id, e] of [...plan.byEntry].sort((a, b) => b[1].rows - a[1].rows)) {
    const stale = e.stale ? `  ⟵ ${e.stale} row(s) would change` : '';
    console.log(`  ${id.padEnd(26)} ${e.value.padEnd(22)} ${String(e.rows).padStart(6)} rows  ${e.strings.length} strings${stale}`);
  }
  console.log(`  ${'unknown'.padEnd(26)} ${''.padEnd(22)} ${String(plan.unknownRows).padStart(6)} rows  ${plan.unknownStrings.size} strings`);
  console.log(`  claimed ${claimed.toLocaleString()} + unknown ${plan.unknownRows.toLocaleString()} = ${(claimed + plan.unknownRows).toLocaleString()} / ${totalRows.toLocaleString()}`);
  return claimed;
}

/**
 * Write ONLY the rows that do not already carry their entry's value.
 *
 * ⚠ Until 2026-12-14 this rewrote every claimed row (~730k) on every run, even
 * when nothing changed — a large write against a rationed Disk IO budget
 * (CLAUDE.md, ev-cto decision 0038). `.neq(column, value)` narrows the UPDATE to
 * stale rows (both columns are NOT NULL, so neq cannot skip a NULL), and an
 * entry with no stale rows is not touched at all. The `data_source IN (...)`
 * filter uses idx_budgets_data_source_gate.
 */
async function writeAxis(supabase, column, plan) {
  let total = 0;
  for (const [id, e] of plan.byEntry) {
    if (!e.stale) continue;
    let n = 0;
    for (const chunk of chunkForIn(e.strings)) {
      const { error, count } = await supabase
        .schema('treasury').from('budgets')
        .update({ [column]: e.value }, { count: 'exact' })
        .in('data_source', chunk)
        .neq(column, e.value);
      if (error) throw new Error(`write ${column} for ${id}: ${error.message}`);
      n += count ?? 0;
    }
    total += n;
    console.log(`  wrote ${column}=${e.value} for ${id}: ${n} row(s) changed (planned ${e.stale})`);
  }
  if (!total) console.log(`  ${column}: nothing to change — every claimed row already carries its value`);
  return total;
}

async function main() {
  const { values: argv } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, reset: { type: 'boolean' }, force: { type: 'boolean' } },
  });

  for (const [name, reg, vals, unk] of [
    ['basis', BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN],
    ['reporting_entity', REPORTING_ENTITY_REGISTRY, REPORTING_ENTITY_VALUES, REPORTING_ENTITY.UNKNOWN],
  ]) {
    const v = validateAxisRegistry(reg, vals, unk);
    if (!v.ok) {
      console.error(`✗ ${name} registry invalid:`, JSON.stringify(v, null, 2));
      process.exit(1);
    }
  }

  const supabase = await getSupabase();

  if (argv.reset) {
    const { error } = await supabase.schema('treasury').from('budgets')
      .update({ basis: 'unknown', reporting_entity: 'unknown' })
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw new Error(`reset: ${error.message}`);
    console.log('reset: every row back to unknown/unknown');
    return;
  }

  const counts = await fetchSourceYearCounts(supabase);
  const totalRows = [...counts.values()].reduce((a, g) => a + g.rows, 0);
  console.log(`read ${counts.size} distinct data_source strings over ${totalRows.toLocaleString()} rows`);

  const basisPlan = planAxis(counts, BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN, EXPECTED_BASIS_ROWS, 'basis');
  const entityPlan = planAxis(counts, REPORTING_ENTITY_REGISTRY, REPORTING_ENTITY_VALUES,
    REPORTING_ENTITY.UNKNOWN, EXPECTED_REPORTING_ENTITY_ROWS, 'reporting_entity');

  report('basis', basisPlan, totalRows);
  report('reporting_entity', entityPlan, totalRows);

  if (basisPlan.violations.length) {
    console.error(`\n✗ UNCLOSED-YEAR RULE: ${basisPlan.violations.length} source-years would be stamped 'actual' for a fiscal year after FY${LAST_CLOSED_FY}:`);
    for (const v of basisPlan.violations.slice(0, 20)) {
      console.error(`    ${v.entryId}  FY${v.fy}  ${v.rows} rows  ${v.source}`);
    }
    process.exit(1);
  }

  const allMismatches = [...basisPlan.mismatches.map((m) => ({ axis: 'basis', ...m })),
    ...entityPlan.mismatches.map((m) => ({ axis: 'reporting_entity', ...m }))];
  if (allMismatches.length) {
    console.error('\n✗ PARTITION GATE FAILED — an entry did not claim what was measured:');
    for (const m of allMismatches) console.error(`    ${m.axis}/${m.id}: expected ${m.want}, got ${m.got}`);
    if (!argv.force) {
      console.error('  Fix the pattern, do NOT edit the expected number. --force overrides deliberately.');
      process.exit(1);
    }
    console.error('  --force given: proceeding despite the mismatches above.');
  } else {
    console.log('\n✅ partition gate: every entry claims exactly what was measured');
  }

  if (argv['dry-run']) {
    console.log('\n(dry run — nothing written)');
    return;
  }

  await writeAxis(supabase, 'basis', basisPlan);
  await writeAxis(supabase, 'reporting_entity', entityPlan);
  console.log('\n✅ written');
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });

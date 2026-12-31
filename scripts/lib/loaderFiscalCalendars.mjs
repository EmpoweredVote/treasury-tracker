/**
 * The fiscal calendar each loader must pass to `treasury_sync_city_budget`,
 * with the authority for every value.
 *
 * ⚠ NO SHEBANG — a library, and `tests/waSao.test.mjs` fails the build if any
 * module a test imports starts with `#!`.
 *
 * ── Why this file exists ────────────────────────────────────────────────────
 * The RPC used to INSERT a literal `7` (PR #61 removed it). It now resolves the
 * month as: explicit parameter -> inherit the unanimous month of the same
 * (municipality_id, data_source) family -> REFUSE. Inheritance already covers a
 * new fiscal year for an entity we hold. What it cannot cover is a BRAND-NEW
 * (entity, data_source) pair, which now refuses — correctly, because nobody has
 * established that entity's calendar.
 *
 * This file is how a loader establishes it: one evidenced constant per source,
 * cited, in one place, so the next reader can check the claim rather than trust
 * the code.
 *
 * ⚠ EVERY VALUE HERE IS EVIDENCED. A source whose calendar could not be pinned
 * to a statute or the entity's own report is LISTED IN `UNWIRED` and left alone
 * rather than given a plausible default — the entire arc that produced this file
 * started with a plausible default.
 *
 * ⚠ AND A CONSTANT IS NOT ALWAYS ENOUGH. Two sources here need a function, not a
 * number, because a real jurisdiction carves an exception out of its own rule:
 * Ohio exempts the city of Cincinnati, and Utah splits by entity type. Both are
 * resolved through `scripts/lib/calendarYearLocalGov.mjs`, which owns those
 * carve-outs and their statutes, so the sweep and the loaders cannot drift apart.
 *
 * ⚠⚠ THIS FILE ONLY GOVERNS ONE OF THE TWO WRITE PATHS. It describes
 * `treasury_sync_city_budget`, which takes an explicit month. There is a SECOND
 * RPC — `treasury_sync_budget_tree` — which takes NO month parameter at all and
 * instead copies `fiscal_year_start_month` off the `treasury.data_sources` row:
 *
 *     INSERT INTO treasury.budgets (..., fiscal_year_start_month, ...)
 *     VALUES (..., v_ds.fiscal_year_start_month, ...)
 *
 * and BOTH columns are declared `NOT NULL DEFAULT 1`:
 *
 *     treasury.data_sources.fiscal_year_start_month  bigint NOT NULL DEFAULT 1
 *     treasury.budgets.fiscal_year_start_month       bigint NOT NULL DEFAULT 1
 *
 * So PR #61 removing the literal `7` from the other RPC did NOT end the class of
 * defect — it left a silent JANUARY on every loader that writes through the tree
 * RPC without setting the source row's month. That is what put 16,839
 * Massachusetts rows on a calendar fiscal year (see
 * `scripts/lib/maFiscalCalendar.mjs` and PR "fix(ma): July–June by statute").
 *
 * A loader that calls `treasury_sync_budget_tree` therefore cannot be wired by
 * adding an entry here. It must set `fiscal_year_start_month` on the
 * `data_sources` row it creates. `scripts/loadMaGFExcel.js` and
 * `scripts/loadMACountyBudget.js` are the worked examples.
 *
 * ⚠ The remaining `1`s outside Massachusetts have NOT been swept: CA 99 rows,
 * TX 71, IN 86, WA 336, CO 64, MD 6. CO/WA/IN are believed correct because those
 * states' localities genuinely run the calendar year — which means they are right
 * BY COINCIDENCE, the default having matched. None of the six is evidenced yet.
 */

import { exemptionFor, protectionFor } from './calendarYearLocalGov.mjs';

/**
 * Sources whose entire population shares one evidenced calendar.
 * `month` is what the loader passes as `p_fiscal_year_start_month`.
 */
export const SOURCE_CALENDARS = {
  'CA State Controller — Government Compensation in California (publicpay.ca.gov)': {
    month: 1,
    authority: 'SCO GCC reporting instructions — a W-2-based CALENDAR-year report; '
      + 'the instructions contain zero occurrences of "fiscal year". See PR #62.',
  },
  'Minnesota Office of the State Auditor City/County Finances Report': {
    month: 1,
    authority: 'Minn. Stat. § 471.696 (cities, towns); OSA County Finances Report '
      + '"For the Year Ended December 31" (counties). See PR #63.',
  },
  'Wisconsin DOR County and Municipal Revenues and Expenditures (unaudited MFR)': {
    month: 1,
    authority: 'Wisconsin municipalities run the calendar year (MAD-06). These rows '
      + 'were already stamped 1 by the loader itself, which post-stamped around '
      + 'the RPC hardcode; passing it removes the need for that workaround.',
  },
  'CA State Controller - County Expenditures': {
    month: 7,
    authority: 'Cal. Gov. Code § 29001 (County Budget Act) — "Budget year" is the '
      + 'fiscal year July 1 through June 30.',
  },
  'CA State Controller - County Revenues': {
    month: 7,
    authority: 'Cal. Gov. Code § 29001 (County Budget Act) — July 1 through June 30.',
  },
  'Virginia APA Comparative Report': {
    month: 7,
    // ⚠ This one took an extra step to establish, and the extra step MATTERED.
    // Va. Code § 15.2-2500 puts "every locality and school division" on July–June,
    // but its applicability clause reads on all counties and cities, on towns of
    // 3,500+ population, and on towns constituting a separate school division —
    // so the statute alone does NOT settle a small town. We hold 161 VA entities:
    // 93 counties + 34 cities (bound regardless of population) and 34 TOWNS.
    //
    // 32 of the towns are >= 3,500 and bound directly. The two below 3,500 were
    // checked individually rather than assumed:
    //   West Point (3,414) — one of only TWO Virginia towns with an independent
    //     school division, so § 15.2-2500 binds it "regardless of population".
    //   Wise (2,971) — no separate division, so settled by its OWN charter,
    //     § 4.2: "The fiscal year of the Town shall begin on July 1 of each year
    //     and end on June 30 of the following year."
    //     https://law.lis.virginia.gov/charters/wise/
    //
    // All 161 entities therefore run July–June, and all 608 stored rows already
    // read 7 — this wiring changes no data, it only stops the value depending on
    // the RPC's fallback.
    authority: 'Va. Code § 15.2-2500 (counties, cities, towns >= 3,500 and towns '
      + 'constituting a separate school division — covers 33 of our 34 towns, '
      + 'West Point via the school-division clause); Town of Wise charter § 4.2 '
      + 'for the one remaining town.',
  },
};

/**
 * Sources deliberately NOT wired, with the reason. Each still works for an
 * entity we already hold (the RPC inherits); each will REFUSE on a brand-new
 * entity, which is the correct outcome while its calendar is unestablished.
 */
export const UNWIRED = {
  // ⚠ Virginia used to sit here, and the reason it no longer does is worth
  // keeping: it was resolved by CHECKING, not by deciding the doubt was small.
  // The doubt was two towns out of 161 entities, and both turned out to be 7 —
  // but West Point is 7 for a reason that has nothing to do with its population,
  // and Wise is 7 only because its own charter says so. Wiring the source at 7
  // on the strength of "counties and cities are certainly 7" would have reached
  // the right answer by the wrong route, which is how the original hardcode
  // survived four milestones.
  'LA County Open Data - Employee Salaries':
    'The publishing period of this dataset is not stated in anything read so far. '
    + 'LA County itself is July–June, but a compensation extract may well be a '
    + 'calendar year, exactly as publicpay turned out to be. Unestablished.',
};

/**
 * The month for a source that needs no per-entity logic.
 * Throws rather than returning a default — a caller asking about an unknown
 * source has a bug, and a silent fallback is what this whole arc is about.
 */
export function monthForSource(source) {
  const entry = SOURCE_CALENDARS[source];
  if (!entry) {
    const why = UNWIRED[source];
    throw new Error(why
      ? `"${source}" is deliberately unwired: ${why}`
      : `no established fiscal calendar for data_source "${source}" — `
        + 'add it to SOURCE_CALENDARS with its authority, or to UNWIRED with its reason');
  }
  return entry.month;
}

/**
 * Ohio: calendar year for every political subdivision EXCEPT the city of
 * Cincinnati, which Ohio Rev. Code § 9.34 names explicitly and which runs
 * July–June. `entity` is `{ name, state }`.
 */
export const OHIO_SOURCE = 'Ohio Auditor of State Summarized Annual Financial Reports';

export function ohioMonthFor(entity) {
  const exempt = exemptionFor(entity);
  return exempt ? exempt.month : 1;
}

/**
 * Utah: counties run the calendar year (§ 17-36-3.5), municipalities run
 * July–June (§ 10-6-105). `entity` is `{ entity_type }`.
 *
 * Throws for any other type: the State Auditor says only that "SOME special
 * service districts" use the calendar year, which is not an establishment of
 * anything, so a district must be evidenced individually before it can load.
 */
export const UTAH_SOURCE = 'Transparent Utah';

export function utahMonthFor(entity) {
  const protectedType = protectionFor(UTAH_SOURCE, entity);
  if (protectedType) return protectedType.month;
  if (entity?.entity_type === 'county') return 1;
  throw new Error(`no established Utah fiscal calendar for entity_type `
    + `"${entity?.entity_type}" — § 17-36-3.5 covers counties and § 10-6-105 `
    + 'covers municipalities; anything else must be evidenced individually');
}

/**
 * Nebraska APA: FOUR calendars, and the two that differ are the two biggest
 * governments in the state.
 *
 *   counties                      July 1 – June 30        month 7
 *   cities 1st/2nd class, villages  October 1 – Sept 30   month 10
 *   Lincoln (primary class)       September 1 – Aug 31    month 9
 *   Omaha (metropolitan class)    January 1 – Dec 31      month 1
 *
 * ⚠⚠ THE TWO CARVE-OUTS ARE NOT A TECHNICALITY. Neb. Rev. Stat. § 16-701 and
 * § 17-701 put first-class cities, second-class cities and villages on October,
 * which is ~529 of Nebraska's 531 municipalities — so "Nebraska municipalities
 * run October" is true of everything except Omaha and Lincoln, which are the
 * largest and second-largest governments the load touches. Wiring a flat 10
 * would have been right 99.6% of the time and wrong on the two rows anyone
 * would look at first. This is the Virginia lesson in `UNWIRED` above, in the
 * other direction: there the doubt was two small towns and the answer was 7
 * anyway; here the doubt is two large cities and the answer is NOT 10.
 *
 * ⚠ Keyed by NAME, not by population. Nebraska's classes are population bands
 * (§ 14-101 metropolitan at 400,000+; primary at 100,000-400,000) and there is
 * exactly one city in each — Omaha and Lincoln. Bellevue, the third largest at
 * ~64,000, is a city of the first class and takes § 16-701's October with
 * everyone else. Keying on the band would make the calendar depend on a
 * population estimate that moves; keying on the name does not.
 *
 * ⭐⭐ TOWNSHIPS WERE UNWIRED AND ARE NOW EVIDENCED — July, 2026-12-04. They
 * REFUSED for a day, which was the correct state: Nebraska townships are named
 * in neither § 16-701 nor § 17-701, so the October that covers every other
 * municipality had no claim on them, and inheriting it would have been the
 * plausible default this whole file exists to prevent.
 *
 * ⚠ The evidence is the APA's own, not a statute — the regulator writing to the
 * township about that township's year. Three townships in three counties:
 *
 *   Adams Township, Gage County     "We have received and reviewed the audit
 *                                    waiver request for Adams Township for the
 *                                    fiscal year ended June 30, 2011."
 *   Albany Township, Harlan County  "fiscal year ended June 30, 2011"
 *   Bryan Township, Thurston County "This budget is for the Period July 1, 2010
 *                                    through June 30, 2011" / "COMPUTATION OF
 *                                    LIMIT FOR FISCAL YEAR 2010-2011"
 *
 * all at https://auditors.nebraska.gov/Budgets_Filed/<Name>_<County>_B<yy><yy>.pdf
 *
 * ⭐ So townships share the COUNTY calendar (July) and not the municipal one
 * (October), and the fiscal-year LABEL is the ENDING year, as it is for
 * counties. The filename suffix corroborates rather than contradicts: the
 * FY2011 row links B1112, the budget form for July 2011-June 2012, whose
 * PRIOR-YEAR ACTUAL column is the year ended June 30 2011 — which is the figure
 * the query publishes.
 */
export const NE_APA_SOURCE = 'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query';

/** The two charter cities that do not take § 16-701 / § 17-701's October. */
export const NE_CHARTER_CITY_MONTHS = Object.freeze({
  Omaha: 1,
  Lincoln: 9,
});

export function neApaMonthFor(entity) {
  const type = entity?.entity_type;
  // ⚠ Townships share the COUNTY calendar, not the municipal one. Evidenced
  // from the APA's own audit-waiver letters — see the note above.
  if (type === 'county' || type === 'township') return 7;
  if (type === 'city' || type === 'village') {
    const carveOut = NE_CHARTER_CITY_MONTHS[entity?.name];
    if (carveOut) return carveOut;
    return 10;
  }
  throw new Error(
    `no established Nebraska fiscal calendar for entity_type "${type}" — `
    + '§ 16-701 (cities of the first class) and § 17-701 (cities of the second class '
    + 'and villages) put municipalities on October; counties and townships run July, '
    + 'the counties from their own audit reports ("July 1 <Y-1> through June 30 <Y>") '
    + 'and the townships from the APA\'s audit-waiver letters ("the fiscal year ended '
    + 'June 30, <Y>"). Any other type must be evidenced before it can load');
}

/**
 * The LAST DAY of a fiscal year — the as-of date for a figure of PUBLISHED
 * ACTUALS covering that year.
 *
 * ⛔ WHY THIS EXISTS: `source_date` is "what is this figure current to", and the
 * easy wrong answer is the day the loader ran. `Transparent Utah` shipped
 * exactly that — `fetchDate = new Date()...` stamped on all 539 rows, so FY2014
 * figures claimed to be current as of 2026-06-20. A fetch timestamp answers
 * "when did we look", which tells a reader nothing about the figure.
 *
 * ⚠ THIS IS THE RULE FOR PUBLISHED ACTUALS, NOT FOR EVERY ROW. An ADOPTED
 * budget is as-of its ADOPTION, not its period end, and a figure taken from a
 * dated report is as-of that report's filing date. Measured over a 1% sample of
 * the dated fleet (2026-12-30): salaries 111 of 111 use period end, while
 * operating and revenue use it in only ~6% of rows — the rest cite a document
 * or a dataset date. Do not reach for this function without checking which kind
 * of figure you have.
 *
 * ⚠ Mirrors the derivation PR #526 put in `treasury_sync_salary_tree`, so the
 * RPC and the loaders cannot drift:
 *     start = fysm === 1 ? Jan 1 of FY : month `fysm` of FY-1
 *     end   = start + 1 year - 1 day
 *
 * Returns null rather than a future date — a silent future as-of date is the
 * one error a reader cannot spot.
 *
 * @param {number} fiscalYear
 * @param {number} fiscalYearStartMonth 1-12, from this module's own authorities
 * @param {Date}   [today] injectable for tests
 * @returns {string|null} ISO yyyy-mm-dd, or null if it has not happened yet
 */
export function periodEndFor(fiscalYear, fiscalYearStartMonth, today = new Date()) {
  const fy = Number(fiscalYear);
  const m = Number(fiscalYearStartMonth);
  if (!Number.isInteger(fy) || !Number.isInteger(m) || m < 1 || m > 12) {
    throw new Error(
      `periodEndFor needs an integer fiscal year and a month 1-12, got (${fiscalYear}, ${fiscalYearStartMonth})`);
  }
  const startYear = m === 1 ? fy : fy - 1;
  // One year on from the start, minus a day: Date handles the month rollover
  // and leap years, which hand-built month arithmetic does not.
  const end = new Date(Date.UTC(startYear + 1, m - 1, 1));
  end.setUTCDate(end.getUTCDate() - 1);
  const now = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  if (end > now) return null;
  return end.toISOString().slice(0, 10);
}

/**
 * Nebraska's GAAP-filing CITIES AND VILLAGES — reading the governmental-funds
 * statement of every municipal audit the cash sweep refused.
 *
 * NO SHEBANG — tests import from here. A `#!` on any module a test imports
 * breaks `npm test` on Windows (see the invariant in tests/waSao.test.mjs).
 *
 * ── WHY THIS EXISTS, AND WHY IT IS NOT THE COUNTY SWEEP ─────────────────────
 *
 * `sweepNeMunicipalFy2012.mjs` reads the CASH statement and marks every GAAP
 * filing `GAAP_BASIS` without reading it — 715 documents across 115
 * governments, Bellevue, Grand Island, Norfolk, Columbus, La Vista, Gretna,
 * Papillion, Beatrice and Blair among them. That refusal is correct and it
 * stays: a GAAP governmental-funds statement is a different quantity from a
 * cash-basis one and cross-foots just as well, so a cash reader that returned
 * one would publish two quantities under a single label.
 *
 * ⭐ So the GAAP half gets the reader built for Douglas, Lancaster and Sarpy
 * (`neGaapCountyStatement.mjs`) and its own census file. The STATEMENT is the
 * same statement; only the captions differ, and those differences now live in
 * that module with the measurements behind them.
 *
 * ⛔⛔ THE CENSUS SHAPE IS THE **MUNICIPAL** ONE, not the county sweep's.
 * `neMunicipalFy2012Export.mjs` is the one place that decides what a Nebraska
 * municipal row publishes as, and it reads `filingType` and `fundScope` off
 * every row. A row shaped like a county's would be judged by county rules.
 *
 * ⛔⛔⛔ AND THE FY ON THE FILING IS NOT THE YEAR THE STATEMENT COVERS.
 * Giltner's FY2022 document contains the FY2021 audit from cover to cover —
 * one filing in 255 dated ones, measured. Nothing inside that statement is
 * wrong, so no identity can catch it. Only the period it prints can, and this
 * is where the comparison belongs: the reader reports, the sweep judges.
 *
 * ⚠⚠ IT RECORDS WHAT THE DOCUMENTS SAY, NOT WHAT IS PUBLISHABLE. Every
 * refusal is written out with its reason, so the file is a census of all 715
 * rather than a highlight reel of the ones that read.
 *
 * ⛔⛔ THIS SWEEP OPENS PDFs; THE LOADER MUST NOT. The reading happens ONCE,
 * into a committed file, because a load that can only run on the machine
 * holding the corpus is a load nobody can reproduce or review.
 */
import fs from 'node:fs';
import { chooseGaapPage } from './neGaapCountySweep.mjs';
import { READINGS_FILE as CASH_READINGS } from './neMunicipalFy2012Export.mjs';
import { SCOPE } from './fundScope.mjs';

/** The committed reading set this sweep writes and the loader reads with `--file`. */
export const GAAP_READINGS_FILE = 'scripts/data/neGaapMunicipalReadings.json';

/** The status in the CASH municipal census that points at this corpus. */
export const SOURCE_STATUS = 'GAAP_BASIS';

/**
 * The documents this sweep covers: the cash municipal sweep's own refusals.
 *
 * ⭐ TAKEN FROM THAT FILE RATHER THAN FROM A LIST OF CITIES. Which
 * municipalities file GAAP is read out of each opinion paragraph by the cash
 * sweep, per filing and per year — a city that switches basis mid-series is
 * ordinary here. Deriving the corpus from the measurement keeps the two in
 * step; a hardcoded list would go stale the first time one did.
 *
 * ⛔ A GAAP filing that is not an AUDIT would be a contradiction — a waiver
 * form is a state-printed cash schedule with no opinion to declare a basis
 * in. Measured: all 715 are `Audit`. Anything else stops the sweep rather
 * than being quietly read as one.
 */
export function gaapDocuments(file = CASH_READINGS) {
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = payload.rows.filter((r) => r.status === SOURCE_STATUS);
  const odd = rows.filter((r) => r.filingType !== 'Audit');
  if (odd.length) {
    throw new Error(
      `${odd.length} GAAP municipal filing(s) are not audits (e.g. ${odd[0].name} `
      + `FY${odd[0].fy}, "${odd[0].filingType}"). A waiver form is a state-printed cash `
      + 'schedule with no opinion paragraph to declare a basis — refusing to read one '
      + 'with the GAAP statement reader.');
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.fy - b.fy);
}

/**
 * Read one municipality-year from page TEXT into the census row the loader sees.
 *
 * ⚠⚠ TAKES TEXT, NOT A PATH, so it can be tested. The corpus is 7,391 PDFs on
 * a drive that is not in this repository; anything taking a path is untestable
 * on a CI runner by construction, and the page-choosing and field-mapping
 * rules are exactly the part worth a test.
 */
export function readGaapMunicipalPages(pages, pointer) {
  const base = {
    name: pointer.name,
    county: pointer.county ?? null,
    fy: pointer.fy,
    filingType: pointer.filingType,
    url: pointer.url ?? null,
    file: pointer.file ?? null,
  };

  const { hits, clean, pick } = chooseGaapPage(pages, { fiscalYear: pointer.fy });

  if (!pick) {
    return {
      ...base,
      status: 'NO_STATEMENT',
      reason: `no page in ${pages.length} carries a readable GOVERNMENTAL FUNDS statement of `
        + 'revenues, expenditures and changes in fund balances',
      pages: pages.length,
    };
  }

  const r = pick.read;

  // ⛔⛔⛔ THE WRONG YEAR IS NOT A SMALL ERROR, AND IT IS THE ONE ERROR THE
  // ARITHMETIC CANNOT SEE. Every identity on Giltner's page holds, every
  // column sums — and the page is the FY2021 statement sitting in the FY2022
  // filing. Published, it would put one year's figures under the next year's
  // label in a series readers compare year over year.
  //
  // ⚠ Only where the statement SAYS what period it covers. A page that prints
  // no period and no dated balances is judged by its arithmetic as before —
  // silence is not evidence of a mismatch.
  if (r.periodEndYear != null && r.periodEndYear !== pointer.fy) {
    return {
      ...base,
      status: 'PERIOD_MISMATCH',
      reason: `the statement in this filing covers the year ended in ${r.periodEndYear}, `
        + `not FY${pointer.fy} — the figures are consistent but they are another year's`,
      periodEndYear: r.periodEndYear,
      statementPage: pick.page,
      pages: pages.length,
      candidatePages: hits.map((h) => h.page),
    };
  }

  const failed = r.arithmetic.anyFailed;
  const flags = [];
  // ⚠⚠ A RESTATEMENT TRAVELS WITH THE FIGURE. Flag it, never hide it.
  if (r.adjustments !== 0) flags.push('FUND_BALANCE_RESTATED');
  if (clean.length > 1) flags.push('SEVERAL_CANDIDATE_PAGES');

  return {
    ...base,
    status: failed ? 'UNPROVED' : 'OK',
    reason: failed
      ? 'read, but the statement\'s own arithmetic did not prove it: '
        + `${r.arithmetic.rollForward ? '' : 'the roll-forward does not close; '}`
        + `${r.arithmetic.netChangeTies ? '' : 'the net change it prints is not the one its own '
          + 'revenues, expenditures and other financing produce; '}`
        + `${r.arithmetic.columnsTie ? '' : 'the fund columns do not sum to the total column'}`
      : null,
    // ⛔⛔ PER ROW, as everywhere in this corpus. A municipal AUDIT publishes
    // the governmental funds and nothing else; the waiver half of the cash
    // census is `all_funds` and must never share a write key with it.
    fundScope: SCOPE.TOTAL_GOVERNMENTAL,
    scopeNote: null,
    // ⚠ `gaap` ONLY on a row that proved out. Stamping a failed row with a
    // basis would make it look as though it were merely waiting for a loader.
    accountingBasis: failed ? null : 'gaap',
    declaredBasis: 'gaap',
    // ⭐⭐ REVENUE IS REVENUES **PLUS** OTHER FINANCING, exactly as on the cash
    // route. The APA's own model is `Revenue - Expenditures = Change in Fund
    // Balance`, which only holds with other financing inside revenue.
    // Publishing the bare `Total revenues` row would understate every year a
    // city issued a bond and would NOT continue the series its neighbours are
    // in.
    revenue: failed ? null : r.revenue,
    revenueBy: 'the statement\'s Total revenues plus its other financing sources (uses)',
    corroborated: !failed,
    receipts: r.revenues,
    disbursements: failed ? null : r.expenditures,
    otherFinancing: r.otherFinancing,
    transfersIn: null,
    beginning: r.beginning,
    ending: r.ending,
    /** A prior-period adjustment inside the roll-forward. Not revenue. */
    adjustments: r.adjustments,
    // ⚠ NO DRILL-DOWN, AND THAT IS A GAP RATHER THAN A DECISION — the same
    // gap the three GAAP counties carry. The statement does print revenue
    // lines; this reader takes the total rows only. An empty leaf list makes
    // `revenueTreeFor` publish ONE true node instead of several unverified
    // ones, which is the right failure.
    receiptLeaves: [],
    leavesTie: null,
    periodEndYear: r.periodEndYear,
    statementPage: pick.page,
    /** The page the sideways continuation was joined from, when there was one. */
    joinedPage: pick.joinedPage ?? null,
    statementPageScanned: false,
    pages: pages.length,
    candidatePages: hits.map((h) => h.page),
    flags,
    arithmetic: {
      ranCount: 3,
      anyFailed: failed,
      rollForward: r.arithmetic.rollForward,
      netChangeTies: r.arithmetic.netChangeTies,
      columnsTie: r.arithmetic.columnsTie,
    },
  };
}

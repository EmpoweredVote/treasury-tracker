/**
 * Nebraska's three GAAP counties — reading the governmental-funds statement
 * of every document the cash sweep refused.
 *
 * NO SHEBANG — tests import from here. A `#!` on any module a test imports
 * breaks `npm test` on Windows (see the invariant in tests/waSao.test.mjs).
 *
 * ── WHY THIS IS A SECOND SWEEP AND NOT A BRANCH OF THE FIRST ────────────────
 *
 * `sweepNeAuditFy2012.mjs` reads the CASH statement — "STATEMENT OF RECEIPTS,
 * DISBURSEMENTS, AND CHANGES IN FUND BALANCES - GOVERNMENTAL FUNDS - CASH
 * BASIS" — and marks every GAAP filing `GAAP_BASIS` without reading it. That
 * refusal is correct and stays: pointed at a GAAP document its reader would
 * find a differently-titled statement or none, and a cash reader that returned
 * a GAAP figure would publish two quantities under one label.
 *
 * So the 38 GAAP county-years get their own reader (`neGaapCountyStatement.mjs`)
 * and their own file. Douglas (Omaha), Lancaster (Lincoln) and Sarpy
 * (Papillion) are 56.8% of Nebraska's county population and have had no county
 * data since FY2011.
 *
 * ⛔⛔ THIS SWEEP OPENS PDFs; THE LOADER MUST NOT. Same rule as the cash route:
 * the reading happens ONCE, into a committed file, because a load that can only
 * run on the machine holding the corpus is a load nobody can reproduce.
 *
 * ⚠⚠ IT RECORDS WHAT THE DOCUMENTS SAY, NOT WHAT IS PUBLISHABLE. UNPROVED and
 * NO_STATEMENT rows are written out with their reasons, so the file is a census
 * of all 38 rather than a highlight reel of the 31 that read cleanly.
 *
 * ⚠ THE ROW SHAPE IS THE CASH SWEEP'S ON PURPOSE. `isPublishable`,
 * `revenueTreeFor`, `operatingTreeFor` and `sourceDateFor` in
 * neAuditFy2012Export.mjs are the publishing rules for Nebraska counties, and
 * there should be ONE set of them. GAAP revenues land in `receipts` and GAAP
 * expenditures in `disbursements` so those rules apply unchanged — the names
 * are the cash route's vocabulary, and the `accountingBasis` on every row says
 * which statement the numbers actually came from.
 *
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readGaapGovernmentalFunds } from './neGaapCountyStatement.mjs';
import { READINGS_FILE as CASH_READINGS } from './neAuditFy2012Export.mjs';

/** The committed reading set this sweep writes and `loadNeAuditFy2012.mjs --file` reads. */
export const GAAP_READINGS_FILE = 'scripts/data/neGaapCountyReadings.json';

/** The status in the CASH readings file that points at this corpus. */
export const SOURCE_STATUS = 'GAAP_BASIS';

/**
 * The documents this sweep covers: the cash sweep's own refusals.
 *
 * ⭐ TAKEN FROM THAT FILE RATHER THAN FROM A COUNTY LIST. The three names are
 * known, but a hardcoded list would silently miss a fourth county that starts
 * filing GAAP — and `ACCOUNTING_BASIS_FOR` reads the basis out of each
 * opinion, so the cash sweep already knows, per filing, which documents these
 * are. Deriving the corpus from the measurement keeps the two in step.
 */
export function gaapDocuments(file = CASH_READINGS) {
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  return payload.rows
    .filter((r) => r.status === SOURCE_STATUS)
    .sort((a, b) => a.name.localeCompare(b.name) || a.fy - b.fy);
}

/** Every page of one PDF, as laid-out text. */
export function pagesOf(pdfPath, bin) {
  // ⚠⚠ POPPLER, NOT THE PATH BUILD. `resolvePdfToText` refuses rather than
  // falling back, because Git Bash's PATH `pdftotext` is Xpdf 4.00 and
  // DESYNCS COLUMNS under -layout — a reader fed that output would take a
  // figure from the wrong column and every identity would still hold.
  const text = execFileSync(bin, ['-layout', pdfPath, '-'], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return text.split('\f');
}

/**
 * Read one document into the record the loader will see.
 *
 * ⭐⭐ THE PAGE IS CHOSEN BY ITS ARITHMETIC, NOT BY ITS POSITION. A filing may
 * carry several pages this reader accepts — a prior-year comparative, a
 * restated statement — so the one whose own identities ALL hold is preferred.
 * When none does, the first hit is kept anyway, with the failure recorded, so
 * the census says "read and did not prove" rather than "not found".
 */
export function readOneGaap(pdfPath, pointer, bin) {
  const base = {
    name: pointer.name,
    county: pointer.county,
    fy: pointer.fy,
    filingType: pointer.filingType,
    url: pointer.url,
    file: pointer.file,
  };
  let pages;
  try {
    pages = pagesOf(pdfPath, bin);
  } catch (err) {
    return { ...base, status: 'UNREADABLE', reason: String(err.message).slice(0, 160) };
  }
  return readGaapPages(pages, pointer);
}

/**
 * The same reading, from page TEXT rather than from a file.
 *
 * ⚠⚠ SPLIT OUT SO IT CAN BE TESTED. The corpus is 1,302 PDFs on a drive that
 * is not in this repository, so anything that takes a path is untestable on a
 * CI runner by construction — and the page-choosing and field-mapping rules
 * below are exactly the part worth a test. `readOneGaap` is now only
 * "shell out to pdftotext, then this".
 */
export function readGaapPages(pages, pointer) {
  const base = {
    name: pointer.name,
    county: pointer.county,
    fy: pointer.fy,
    filingType: pointer.filingType,
    url: pointer.url,
    file: pointer.file,
  };

  const hits = [];
  pages.forEach((p, i) => {
    const read = readGaapGovernmentalFunds(p, { fiscalYear: pointer.fy });
    if (read) hits.push({ page: i + 1, read });
  });
  const clean = hits.filter((h) => !h.read.arithmetic.anyFailed);
  const pick = clean[0] ?? hits[0] ?? null;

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
  const failed = r.arithmetic.anyFailed;
  const flags = [];
  // ⚠⚠ A RESTATEMENT IS PART OF THE ROLL-FORWARD AND THE READER WILL NOT HIDE
  // IT. Lancaster FY2013 prints `Prior period adjustment 125,000` between its
  // two fund balances; the figure is right and the reader is entitled to know
  // the beginning balance was restated. Flag it, do not drop it.
  if (r.adjustments !== 0) flags.push('FUND_BALANCE_RESTATED');
  if (clean.length > 1) flags.push('SEVERAL_CANDIDATE_PAGES');

  return {
    ...base,
    status: failed ? 'UNPROVED' : 'OK',
    reason: failed
      ? `read, but the statement's own arithmetic did not prove it: `
        + `${r.arithmetic.rollForward ? '' : 'the roll-forward does not close; '}`
        + `${r.arithmetic.columnsTie ? '' : 'the fund columns do not sum to the total column'}`
      : null,
    // ⚠ `gaap` ONLY on a row that proved out. A row whose arithmetic failed is
    // not published, and stamping it with a basis would make it look as though
    // it were merely waiting for a loader.
    accountingBasis: failed ? null : 'gaap',
    declaredBasis: 'gaap',
    // ── the cash route's vocabulary, so one set of publishing rules applies ──
    // ⭐⭐ REVENUE IS REVENUES **PLUS** OTHER FINANCING, exactly as the cash
    // route's revenue is receipts plus other financing. The APA's own model is
    // `Revenue - Expenditures = Change in Fund Balance`, which only holds with
    // other financing inside revenue. Publishing the bare `Total revenues` row
    // here would understate every year a county issued a bond and would NOT
    // continue the series the other 86 counties are in.
    revenue: failed ? null : r.revenue,
    receipts: r.revenues,
    disbursements: failed ? null : r.expenditures,
    otherFinancing: r.otherFinancing,
    otherFinancingDerived: null,
    beginning: r.beginning,
    ending: r.ending,
    /** A prior-period adjustment inside the roll-forward. Not revenue. */
    adjustments: r.adjustments,
    // ⚠ NO DRILL-DOWN YET, AND THAT IS A GAP RATHER THAN A DECISION. The GAAP
    // statement does print revenue lines; this reader takes the total rows
    // only. An empty leaf list makes `revenueTreeFor` publish ONE true node
    // instead of several unverified ones, which is the right failure — but
    // Omaha deserves the split Adams County gets, and a later sweep should
    // give it one.
    receiptLeaves: [],
    leavesTie: null,
    statementPage: pick.page,
    pages: pages.length,
    candidatePages: hits.map((h) => h.page),
    flags,
    arithmetic: {
      ranCount: 2,
      anyFailed: failed,
      rollForward: r.arithmetic.rollForward,
      netChangeTies: r.arithmetic.netChangeTies,
      columnsTie: r.arithmetic.columnsTie,
    },
  };
}

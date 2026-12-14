/**
 * Nebraska APA FY2012+ county audit PDFs — what is publishable, and how.
 *
 * NO SHEBANG — library module, imported by the loader and by tests.
 *
 * ── THIS IS A SECOND SERIES, NOT A CONTINUATION ─────────────────────────────
 *
 * TT already holds Nebraska FY2001-FY2011 from the APA's query (23,050 rows,
 * `neApaExport.mjs`). This route covers FY2012-FY2025 and reads each county's
 * own audit PDF, because from FY2012 the query prints '*' in every financial
 * cell. The two routes never overlap in year, so they cannot collide — but
 * they are NOT the same measurement, and the differences are recorded on every
 * row rather than smoothed over:
 *
 *                       FY2001-FY2011 query        FY2012+ PDF
 *     accounting basis  unknown (no basis column)  READ from each opinion
 *     fund scope        unknown (varies by entity) total_governmental
 *     revenue split     4 publisher categories     the statement's own lines
 *     assurance         audit OR waiver            audit (all 1,302 rows)
 *
 * ⛔⛔ DO NOT BACKFILL EITHER DIRECTION. A county that declares modified cash
 * in FY2015 says nothing about FY2004, and ten counties are known to change
 * declared basis mid-series. See the matching warning in loadNeApa.mjs.
 *
 * ── ⭐⭐⭐ REVENUE IS RECEIPTS **PLUS** OTHER FINANCING ──────────────────────
 *
 * The APA's own model is `Revenue - Expenditures = Change in Fund Balance`,
 * which only holds if Revenue carries other financing sources (uses). Measured
 * over all 93 FY2011 counties — the one year where a document and a published
 * APA figure both exist — `TOTAL RECEIPTS` alone disagreed with the APA on nine
 * counties, and the whole difference was other financing, to the cent.
 *
 * An extractor that published TOTAL RECEIPTS would be reading the document
 * correctly and still producing a series that does not continue the FY2001-11
 * one. Ten county-years were understated that way before it was caught, worst
 * Washington FY2019 at $18,869,761 against a true $35,326,832.
 *
 * ── WHAT GETS PUBLISHED ─────────────────────────────────────────────────────
 *
 * ⚠⚠ ONLY `OK`, AND THAT IS THE DOCUMENT'S OWN ARITHMETIC TALKING. `OK` means
 * at least two independent checks on that page RAN, none failed, and the
 * revenue model itself is corroborated — not merely that nothing complained.
 * `UNCORROBORATED` is withheld (Chris, 2026-12-07): 107 county-years, three
 * whole counties, and the measured reason is usually that the statement runs
 * across two pages and this reader takes one. That is a known gap with a known
 * fix, recorded rather than quietly published.
 *
 * ⭐⭐ GAAP FILINGS ARE NO LONGER REFUSED, AS OF 2026-12-11. The cash sweep
 * still marks them `GAAP_BASIS` and still reads none of them — its reader
 * would be reading the wrong statement. A SECOND sweep
 * (`sweepNeGaapCounties.mjs`) reads the GOVERNMENTAL FUNDS statement of those
 * same documents with `neGaapCountyStatement.mjs` and writes its own readings
 * file, which this module's rules then publish under a third basis branch.
 *
 * ⚠⚠ SO `GAAP_BASIS` IN `neAuditFy2012Readings.json` IS A POINTER, NOT A
 * DEAD END. A row with that status is covered by the other file; it is not a
 * county-year nobody has.
 */
import { ACCOUNTING_BASIS, BASIS } from './budgetAxes.mjs';
import { SCOPE } from './fundScope.mjs';
import { SERIES_NOTES } from './neSeriesCoherence.mjs';

/**
 * ⚠⚠ THE PUBLISHER STRING CARRIES THE ACCOUNTING BASIS, AND IT HAS TO.
 *
 * `treasury_sync_city_budget` has no `p_accounting_basis` parameter — the axis
 * is stamped from `data_source` by ACCOUNTING_BASIS_REGISTRY. This route knows
 * the basis PER DOCUMENT, read from each filing's own opinion paragraph, and
 * the two values are not interchangeable: a cash-basis statement recognises
 * nothing until money moves, while "modified cash" here means cash plus
 * certificates of deposit maturing beyond 90 days carried at cost.
 *
 * One family carrying both would have to take a single value for all of them,
 * which would be a false claim about one group or the other. So the branch
 * travels in the string — the same device `neApaExport.mjs` uses for the
 * audit/waiver split, and Florida's convention before that.
 */
export const DATA_SOURCE_BASE =
  'Nebraska Auditor of Public Accounts — County Audit Report';

/**
 * The declared bases this route publishes, mapped to their data_source suffix.
 *
 * ⭐⭐⭐ `gaap` WAS ADDED 2026-12-11, AND IT IS A REVERSAL OF A DECISION THIS
 * FILE USED TO STATE. The header below still said "GAAP filings are refused
 * separately" because, until there was a reader for the GAAP statement,
 * admitting one would have published a different quantity under this label.
 * There is a reader now — `neGaapCountyStatement.mjs` — and it takes the
 * GOVERNMENTAL FUNDS statement, the same column the cash branches take.
 *
 * ⛔⛔ THE REFUSAL THAT MATTERED IS STILL HERE. It was never "GAAP is
 * unwelcome"; it was "a basis nobody read must not pick a family by default".
 * `unknown` still throws. What changed is that three counties' basis IS read.
 *
 * ⚠⚠ Douglas (Omaha), Lancaster (Lincoln) and Sarpy (Papillion) are 56.8% of
 * Nebraska's county population and have carried no county data since FY2011.
 * Their FY2001-FY2011 APA figure is the GOVERNMENT-WIDE total while every
 * other county's is governmental funds, so a FY2012+ series could continue
 * THEIR OWN HISTORY or be comparable with THE OTHER COUNTIES — not both.
 * Comparability was chosen (Chris, 2026-12-11); the difference is declared
 * here, on the basis axis, instead of being smoothed away.
 */
export const BASIS_BRANCHES = Object.freeze({
  [ACCOUNTING_BASIS.CASH]: 'cash basis',
  [ACCOUNTING_BASIS.MODIFIED_CASH]: 'modified cash basis',
  [ACCOUNTING_BASIS.GAAP]: 'GAAP basis',
});

/**
 * The publisher string for one county-year.
 *
 * ⚠⚠ THROWS on a basis this route does not publish, rather than defaulting.
 * `unknown` reaches here only through a bug — a row whose basis could not be
 * read is not `OK`. Defaulting would put a row carrying an unexamined basis
 * into a family whose whole purpose is to assert a known one.
 *
 * ⚠ `gaap` used to throw here too and no longer does; see BASIS_BRANCHES for
 * why that is a narrowing of the refusal rather than an abandonment of it.
 */
export function dataSourceFor(row) {
  const branch = BASIS_BRANCHES[row?.accountingBasis];
  if (!branch) {
    throw new Error(
      `${row?.name ?? '?'} FY${row?.fy ?? '?'}: accounting basis "${row?.accountingBasis}" ` +
      `is not one this route publishes (${Object.keys(BASIS_BRANCHES).join(', ')}). ` +
      'The basis decides the data_source, and the data_source is what stamps the ' +
      'accounting_basis axis — refusing to guess which family this belongs in.');
  }
  return `${DATA_SOURCE_BASE} (${branch})`;
}

/** Every data_source string this loader can write. Used by the never-overwrite guard. */
export const DATA_SOURCE_NAMES = Object.freeze(
  Object.values(BASIS_BRANCHES).map((b) => `${DATA_SOURCE_BASE} (${b})`));

/** The window this route covers. FY2011 and earlier belong to the query route. */
export const FIGURE_YEARS = Object.freeze({ first: 2012, last: 2025 });

/**
 * The committed reading set both the sweep and the loader name.
 *
 * ⚠ Declared HERE rather than in either script because both need it and
 * `scripts/*.mjs` entry points carry a `#!` shebang, which Vite mis-strips —
 * so a test may not import one. Library modules have no shebang; see the
 * import-shebang invariant in tests/waSao.test.mjs.
 */
export const READINGS_FILE = 'scripts/data/neAuditFy2012Readings.json';

/**
 * The APA's report link maps to a local file by its last path segment.
 *
 * ⚠ The link is percent-encoded; the file on disk is not. Decoding first is
 * what stops a county with an escaped character reading as one nobody fetched.
 */
export function localFileFor(reportUrl, index) {
  const tail = decodeURIComponent(String(reportUrl ?? '').split('/').pop() ?? '');
  if (!tail) return null;
  return index.get(tail.toLowerCase()) ?? null;
}

/**
 * ⭐ basis = ACTUAL. Every row is a filed, audited actual.
 */
export const NE_FY2012_BASIS = BASIS.ACTUAL;

/**
 * ⭐⭐ fund_scope = TOTAL_GOVERNMENTAL, AND UNLIKE THE QUERY ROUTE THIS ONE
 * CAN SAY SO.
 *
 * The figure is the `Total Governmental Funds` column of a statement headed
 * `... - GOVERNMENTAL FUNDS`, and the page's own title block is what
 * `findStatementPages` matches on. A page that does NOT name the scope raises
 * SCOPE_NOT_STATED_ON_PAGE, which is why this can be one value for the family
 * instead of varying by entity.
 *
 * ⚠ This is a REAL DIFFERENCE from the FY2001-FY2011 rows, which carry
 * `unknown` because that export has no fund dimension at all and a municipal
 * row silently excludes a separately-filed utility. Two scopes in one state is
 * the honest outcome; collapsing them to match would be a claim about one of
 * the two nobody measured.
 */
export const NE_FY2012_FUND_SCOPE = SCOPE.TOTAL_GOVERNMENTAL;

/**
 * The identity a row resolves by — the SAME key the query route uses, so the
 * two series land on one government rather than forking it.
 *
 * ⚠ The APA's own triple (type, county, name). The export carries no numeric
 * unit code, so this is the only stable identity available.
 */
export function sourceEntityKeyFor(row) {
  return `NE-APA-Counties-${row.county}-${row.name}`;
}

/**
 * Is this county-year publishable?
 *
 * ⛔ `OK` AND NOTHING ELSE. Every other status is a refusal with a reason, and
 * each one is a decision already taken rather than a case to re-argue here.
 */
export const PUBLISHABLE_STATUS = 'OK';

/**
 * ⭐⭐ DID THE PAGE'S OWN ARITHMETIC CORROBORATE THIS FIGURE?
 *
 * Two independent witnesses, and EITHER will do:
 *
 *   ACROSS the fund columns — the cross-foot. Recorded by its ABSENCE: the
 *     reader emits `COLUMNS_NOT_CROSS_FOOTED` when it could not look and
 *     `COLUMNS_DID_NOT_CROSS_FOOT` when it looked and disagreed, so neither
 *     flag means it ran and tied. The three states are exhaustive.
 *   DOWN the rows — the receipt leaves summing to the printed total.
 *
 * ⚠ EITHER, never both. A statement printing its Total column FIRST cannot
 * cross-foot BY CONSTRUCTION — its nonmajor funds sit inside the total with
 * no column of their own, so the displayed columns are short on purpose and
 * footing them would report a defect that is not there. Four county-years
 * read that way and are provably correct; the leaves are what speaks for them.
 */
export function pageArithmeticCorroborates(row) {
  const flags = row?.flags ?? [];
  const crossFooted = !flags.includes('COLUMNS_NOT_CROSS_FOOTED')
    && !flags.includes('COLUMNS_DID_NOT_CROSS_FOOT');
  return crossFooted || row?.leavesTie === true;
}

export function isPublishable(row) {
  if (row?.status !== PUBLISHABLE_STATUS) return false;
  if (row?.revenue == null || row?.disbursements == null) return false;
  if (!Object.prototype.hasOwnProperty.call(BASIS_BRANCHES, row?.accountingBasis ?? '')) {
    return false;
  }
  // ⛔⛔ ONLY FOR FIGURES WE MADE THE TEXT FOR. OCR fails quietly — Phelps
  // County FY2013 printed 10,268,751 and read as 40,268,751, one digit, and
  // plausible enough that nothing downstream blinked. The balance chain
  // caught that one, but the chain needs a NEIGHBOURING YEAR and a
  // government's first or only filing has none.
  //
  // ⚠⚠ THE REST OF THE CORPUS IS DELIBERATELY UNTOUCHED. Publisher-sourced
  // rows were read under a different standard and are live today; 78 county
  // rows carry `COLUMNS_NOT_CROSS_FOOTED` with no tying leaves, and
  // withholding them here would unpublish figures on a rule they were never
  // read under. That is a separate decision, not a side effect of this one.
  if ((row?.flags ?? []).includes('TEXT_LAYER_MADE_BY_US')) {
    return pageArithmeticCorroborates(row);
  }
  return true;
}

const centsToDollars = (c) => (c == null ? null : c / 100);

/** The node name for the other-financing component of revenue. */
export const OTHER_FINANCING_NODE = 'Other Financing Sources';

/**
 * How much other financing this row's revenue carries, however it was reached.
 *
 * ⚠ `otherFinancing` is the subtotal READ off the statement; `otherFinancingDerived`
 * is the amount the revenue model worked out from the net change or the fund
 * balances when no subtotal row was printed. Exactly one of them is set on a
 * publishable row, and `revenue - receipts` is the figure either way — so that
 * is what is used, rather than trusting whichever field happens to be present.
 */
export function otherFinancingOf(row) {
  if (row?.revenue == null || row?.receipts == null) return null;
  return row.revenue - row.receipts;
}

/**
 * The revenue tree for one county-year.
 *
 * ⭐⭐ THE DRILL-DOWN IS THE STATEMENT'S OWN RECEIPT LINES — Property Taxes,
 * Intergovernmental, Charges for Services and the rest — read at the very
 * column the total came from, plus one node for other financing where the
 * statement carries any.
 *
 * ⛔⛔ AND IT IS EMITTED ONLY WHEN IT ADDS UP TO THE PUBLISHED TOTAL. A tree of
 * receipt lines alone sums to TOTAL RECEIPTS, which is LESS than the revenue
 * published above it wherever other financing is non-zero — the reader would
 * see categories that look complete and are not. Same discipline as the query
 * route's `revenueBreakdownTies`: when the split cannot be made to tie, a
 * single true node beats four informative wrong ones.
 *
 * ⚠⚠ A NEGATIVE COMPONENT FALLS BACK TO TOTAL-ONLY. Other financing is
 * genuinely negative where a county passes money to a component unit (Dundy
 * FY2011, -$1,671,400). That figure is correct and belongs in the total, but a
 * negative slice has no meaning in an icicle — it cannot be drawn, and a
 * reader comparing slice widths would be misled. The total stays exact either
 * way; only the drill-down is withheld.
 */
export function revenueTreeFor(row) {
  const total = centsToDollars(row.revenue);
  const totalOnly = {
    tree: [{ n: 'Total Revenue/Receipts', a: total }],
    total,
    drillDown: false,
  };
  if (!row.receiptLeaves?.length || row.leavesTie !== true) return totalOnly;

  const other = otherFinancingOf(row);
  if (other == null) return totalOnly;

  const nodes = row.receiptLeaves.map((l) => ({ n: l.label, a: centsToDollars(l.cents) }));
  if (other !== 0) nodes.push({ n: OTHER_FINANCING_NODE, a: centsToDollars(other) });

  // ⚠ Every node must be real and non-negative, and they must sum to the
  // published total EXACTLY — in cents, never in dollars, because a float
  // comparison would wave through a rounding difference this check exists for.
  if (nodes.some((n) => n.a == null || n.a < 0)) return totalOnly;
  const sum = row.receiptLeaves.reduce((s, l) => s + l.cents, 0) + (other === 0 ? 0 : other);
  if (sum !== row.revenue) return totalOnly;

  const tree = nodes.filter((n) => n.a !== 0).sort((a, b) => b.a - a.a);

  // ⛔⛔ A BREAKDOWN THAT SHOWS THE READER ONE LABEL TWICE IS NOT PUBLISHABLE,
  // AND SUMMING CORRECTLY DOES NOT REDEEM IT. The municipal route published
  // Potter FY2012 with TEN roots under NINE names; it tied to the dollar, so
  // every check above passed it. No county trips this today — the measured
  // count is ZERO over 900 county trees — which is exactly why it belongs
  // here: the county route differs from the municipal one by documents, not
  // by rules, and the next corpus is the one nobody has measured.
  if (new Set(tree.map((n) => n.n)).size !== tree.length) return totalOnly;

  return { tree, total, drillDown: true };
}

/**
 * The operating tree — always one node.
 *
 * ⚠ A county's cash-basis statement prints disbursements BY FUND, not by
 * function, and the fund columns are the very thing the total column sums. A
 * "drill-down" built from them would re-cut the same figure by a dimension the
 * rest of TT reads as spending categories. See the flat-source limitation in
 * auto-memory reference_flat_source_icicle_limitation.
 */
export function operatingTreeFor(row) {
  const total = centsToDollars(row.disbursements);
  return {
    tree: [{ n: 'Total Disbursements', a: total }],
    total,
    drillDown: false,
  };
}

/**
 * The period the row describes — the last day of the county's fiscal year.
 *
 * ⚠ Nebraska counties close on JUNE 30. Taken from the loader's shared fiscal
 * calendar rather than hardcoded here, so the date and the
 * `fiscal_year_start_month` the RPC is told cannot drift apart.
 */
export function sourceDateFor(row, startMonth) {
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastDay = new Date(Date.UTC(row.fy, endMonth, 0)).getUTCDate();
  return `${row.fy}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * ⚠⚠ THE MILLEDGEVILLE RULE — the caveats that must travel with a figure.
 *
 * Every one of these rows is published; none is dropped for carrying a flag.
 * But a figure read off a scanned page, or assembled with help from a second
 * text extractor, is not the same evidence as one read clean, and the reader is
 * entitled to know which they are looking at. The copy never blames the county:
 * these describe how WE read the document, not how they wrote it.
 */
export const FLAG_NOTES = Object.freeze({
  READ_FROM_A_SCAN:
    'The statement page in this filing is a scanned image, so the figures were read from '
    + 'text recognition rather than from a digital text layer.',
  FIGURES_READ_FROM_DAMAGED_TEXT:
    'Some digits on this statement page came through the PDF text layer broken apart, so '
    + 'the figures were reassembled before being read.',
  FIGURE_SUPPLIED_BY_SECOND_READER:
    'Part of this statement was unreadable by the primary PDF text extractor and was read '
    + 'with a second one, which the row\'s own arithmetic then confirmed.',
  PAGE_READ_BY_SECOND_READER:
    'This statement page was read with a second PDF text extractor after the primary one '
    + 'could not produce a usable reading.',
  SEVERAL_CANDIDATE_PAGES:
    'This filing contains more than one page matching a governmental-funds cash statement; '
    + 'the one whose arithmetic the document itself confirms was used.',
  SCOPE_NOT_STATED_ON_PAGE:
    'The title on this statement page did not come through clearly enough to confirm it covers '
    + 'the county\'s governmental funds, so that scope was taken from the rest of the filing.',
  SECOND_READER_UNAVAILABLE:
    'Only one PDF text extractor could read this page, so the figures were not cross-checked '
    + 'against a second reading of the same page.',
  // ⭐⭐ RAISED BY THE GAAP SWEEP. A prior-period adjustment printed between
  // the two fund balances is part of the roll-forward, and the reader sums it
  // rather than ignoring it — Lancaster FY2013's $125,000 is what makes that
  // year close to the cent. ⚠ THE COPY DOES NOT BLAME THE COUNTY: restating a
  // beginning balance is ordinary accounting, the audited figure is the
  // restated one, and all this note says is that the year began from a figure
  // different from the one its predecessor ended on.
  FUND_BALANCE_RESTATED:
    'This filing restates the fund balance it started the year with, so the opening figure '
    + 'differs from the closing figure reported for the year before.',
  TRANSFERS_INSIDE_RECEIPTS:
    'This statement lists operating transfers among its receipts, so the receipts subtotal '
    + 'includes money moved between the county\'s own funds.',
  // ⭐⭐ THE CROSS-YEAR WITNESS'S CODES, SPREAD IN FROM THE MODULE THAT RAISES
  // THEM rather than retyped. Two copies of a note drift apart, and the copy
  // a reader sees would be the one to go stale.
  //
  // ⛔⛔ WITHOUT THIS THE FLAGS ARE SILENT. `flagNotesFor` drops any code it
  // has no note for — correctly, so an unknown code is never printed raw at a
  // reader — which means a flag raised in the sweep and not registered here
  // is indistinguishable from one never raised. That is the same failure as
  // `seriesCoherence` being built and never run, one layer further down.
  ...SERIES_NOTES,
});

/** The notes that belong beside one row's figure, in the order they were raised. */
export function flagNotesFor(row) {
  return (row?.flags ?? [])
    .filter((c) => FLAG_NOTES[c])
    .map((c) => ({ code: c, note: FLAG_NOTES[c] }));
}

export { centsToDollars };

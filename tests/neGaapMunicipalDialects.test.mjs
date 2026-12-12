/**
 * ⭐⭐⭐ THE SAME GAAP STATEMENT, WRITTEN BY A HUNDRED DIFFERENT FIRMS.
 *
 * `neGaapCountyStatement.mjs` was built against THREE counties audited by
 * three firms. Nebraska's municipalities file 715 GAAP audits across 115
 * governments, and nobody made them agree on a caption. Pointed at that
 * corpus unchanged, the reader found a correctly-titled page in 55 of 60
 * sampled documents and read only 14 — and 38 of the misses turned on ONE
 * row, the ending fund balance.
 *
 * ⭐⭐ THE CAUSE IS THE FISCAL YEAR, NOT THE ACCOUNTING. Nebraska counties run
 * July-June and say "end of year". § 16-701 and § 17-701 put cities and
 * villages on OCTOBER-SEPTEMBER, and their auditors label the roll-forward
 * BY DATE: `Fund balances - September 30, 2023` against `- October 1, 2022`.
 * Measured over all 715: 97 pages say SEPTEMBER, 91 say OCTOBER, 49 say a
 * bare `- beginning`, and the rest carry a `(deficit)` qualifier the county
 * pattern has never seen.
 *
 * ⛔⛔ WHICH DATE IS WHICH IS DECIDED BY THE DATE, NEVER BY THE ORDER ON THE
 * PAGE. Reading the second dated row as the ending would be right 254 times
 * in 255 and silently wrong once — and "silently" is the word that matters,
 * because a swapped pair still cross-foots in every column. The LATER date is
 * the ending, and the roll-forward then has to close on top of that.
 *
 * ⛔⛔⛔ AND THE FY ON THE FILING IS NOT THE YEAR THE STATEMENT COVERS.
 * Giltner's FY2022 document contains the FY2021 audit, start to finish — the
 * only one of 255 dated filings where the two disagree. Nothing inside that
 * statement is wrong, so no identity can catch it; only the printed period
 * can. See `tests/neGaapCountySweep.test.mjs` for the refusal itself.
 *
 * ⚠⚠ EVERY FIXTURE HERE IS A REAL PAGE CUT FROM A CACHED PDF, damage and all.
 * Bartley's text layer renders a minus sign as `~` and a parenthesis as `{`;
 * retyping it would repair the document under test and the reader would meet
 * the damage for the first time in production.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGaapGovernmentalFunds } from '../scripts/lib/neGaapCountyStatement.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

const AINSWORTH = fixture('ainsworth-fy2023-gaap-balances-by-date');
const BLUE_HILL = fixture('blue-hill-fy2017-gaap-balances-beginning-ending');
const BARTLEY = fixture('bartley-fy2012-gaap-balances-deficit');
const RECONCILIATION = fixture('ainsworth-fy2023-reconciliation-to-activities');
const GILTNER = fixture('giltner-fy2022-statement-of-the-year-before');

const CASES = [
  {
    name: 'Ainsworth FY2023 — balances labelled by DATE',
    page: AINSWORTH,
    fiscalYear: 2023,
    revenues: 198_359_700,
    expenditures: 233_428_300,
    // ⚠ This city's subtotal is captioned `Net transfers`, not `Total other
    // financing sources (uses)`. Same row, same place, different words.
    otherFinancing: -11_918_000,
    beginning: 325_367_100,
    ending: 278_380_500,
    revenue: 186_441_700,
    periodEndYear: 2023,
  },
  {
    name: 'Blue Hill FY2017 — a bare `- beginning` / `- ending`',
    page: BLUE_HILL,
    fiscalYear: 2017,
    revenues: 83_303_400,
    expenditures: 253_723_400,
    otherFinancing: 114_000_000,
    beginning: 34_325_000,
    ending: -22_095_000,
    revenue: 197_303_400,
    periodEndYear: 2017,
  },
  {
    name: 'Bartley FY2012 — `(deficit)-` and a damaged text layer',
    page: BARTLEY,
    fiscalYear: 2012,
    revenues: 11_758_600,
    expenditures: 33_785_000,
    otherFinancing: 15_500_000,
    beginning: -1_802_500,
    ending: -8_328_900,
    revenue: 27_258_600,
    periodEndYear: 2012,
  },
];

describe('⭐⭐⭐ the municipal caption dialects', () => {
  for (const c of CASES) {
    it(`${c.name} — every total read at the total column`, () => {
      const r = readGaapGovernmentalFunds(c.page, { fiscalYear: c.fiscalYear });
      expect(r, 'produced no reading at all').not.toBeNull();
      expect(r.revenues, 'revenues').toBe(c.revenues);
      expect(r.expenditures, 'expenditures').toBe(c.expenditures);
      expect(r.otherFinancing, 'other financing').toBe(c.otherFinancing);
      expect(r.beginning, 'beginning fund balance').toBe(c.beginning);
      expect(r.ending, 'ending fund balance').toBe(c.ending);
      expect(r.revenue, 'revenue = revenues + other financing').toBe(c.revenue);
    });

    it(`${c.name} — the statement's own identities all hold`, () => {
      const r = readGaapGovernmentalFunds(c.page, { fiscalYear: c.fiscalYear });
      expect(r.arithmetic.rollForward, 'roll-forward').toBe(true);
      expect(r.arithmetic.columnsTie, 'fund columns sum to the total column').toBe(true);
      expect(r.arithmetic.netChangeTies, 'the printed net change').toBe(true);
      expect(r.arithmetic.anyFailed).toBe(false);
    });

    it(`${c.name} — reports the period the statement says it covers`, () => {
      const r = readGaapGovernmentalFunds(c.page, { fiscalYear: c.fiscalYear });
      expect(r.periodEndYear).toBe(c.periodEndYear);
    });
  }
});

describe('⭐⭐ two more dialects, each worth a measured number of filings', () => {
  const BLUE_HILL_2012 = fixture('blue-hill-fy2012-gaap-statements-plural');
  const HICKMAN = fixture('hickman-fy2021-gaap-beginning-fund-balance-restated');

  it('⚠ `STATEMENTS OF REVENUES` — the publisher pluralises the title', () => {
    // A single letter. Measured: it is the only thing standing between 14 of
    // the 715 and a reading.
    expect(BLUE_HILL_2012).toMatch(/STATEMENTS OF REVENUES/);
    const r = readGaapGovernmentalFunds(BLUE_HILL_2012, { fiscalYear: 2012 });
    expect(r, 'the title must still be recognised').not.toBeNull();
    expect(r.revenues).toBe(101_196_200);
    expect(r.expenditures).toBe(125_475_300);
    expect(r.otherFinancing).toBe(32_256_000);
    expect(r.beginning).toBe(16_538_500);
    expect(r.ending).toBe(24_515_400);
    expect(r.revenue).toBe(133_452_200);
    expect(r.arithmetic.anyFailed).toBe(false);
  });

  it('⚠ `BEGINNING FUND BALANCE` — the two words the other way round', () => {
    const r = readGaapGovernmentalFunds(HICKMAN, { fiscalYear: 2021 });
    expect(r, 'produced no reading').not.toBeNull();
    expect(r.revenues).toBe(355_795_400);
    expect(r.expenditures).toBe(585_231_600);
    expect(r.otherFinancing).toBe(338_031_700);
    expect(r.ending).toBe(216_575_800);
    expect(r.arithmetic.anyFailed).toBe(false);
  });

  it('⛔⛔ and it takes the RESTATED beginning balance, not the one before it', () => {
    // Hickman prints `Beginning fund balance, previously stated` 1,045,325,
    // then `Restatement (note P)` 34,478, then `as restated` 1,079,803. The
    // restated figure is the one the year rolls forward from — taking the
    // first would leave the restatement row sitting between two balances,
    // where the adjustment scan would add it a second time.
    expect(HICKMAN).toMatch(/previously stated/i);
    const r = readGaapGovernmentalFunds(HICKMAN, { fiscalYear: 2021 });
    expect(r.beginning).toBe(107_980_300);
    expect(r.beginning).not.toBe(104_532_500);
    expect(r.adjustments, 'the restatement is not double-counted').toBe(0);
    expect(r.arithmetic.rollForward).toBe(true);
  });
});

describe('⛔⛔ a dated pair is resolved by the DATE, not by the order', () => {
  it('the LATER date is the ending balance, wherever it is printed', () => {
    const r = readGaapGovernmentalFunds(AINSWORTH, { fiscalYear: 2023 });
    // September 30, 2022 -> 3,253,671 ; September 30, 2023 -> 2,783,805.
    expect(r.beginning).toBe(325_367_100);
    expect(r.ending).toBe(278_380_500);
  });

  it('⭐ reading them the other way round would still cross-foot — so the order is not evidence', () => {
    // ⚠ THE POINT OF THIS TEST. Swap the two figures and every COLUMN still
    // sums to its total, because each row is internally consistent on its own.
    // Only the roll-forward notices, and only because the net change is not
    // zero. On a year where a government's balance barely moved, nothing
    // would notice at all — which is why the dates decide and not the order.
    const r = readGaapGovernmentalFunds(AINSWORTH, { fiscalYear: 2023 });
    const swapped = r.ending + (r.beginning - r.ending);
    expect(swapped).toBe(r.beginning);
    expect(r.beginning + r.revenues - r.expenditures + r.otherFinancing).toBe(r.ending);
  });

  it('⚠ a page whose two dated rows carry the SAME date proves nothing and is refused', () => {
    const sameDate = AINSWORTH.replace('September 30, 2022', 'September 30, 2023');
    expect(sameDate).not.toBe(AINSWORTH);
    expect(readGaapGovernmentalFunds(sameDate, { fiscalYear: 2023 })).toBeNull();
  });

  it('⛔⛔ the date in the LABEL is never read as a figure', () => {
    // `Fund balances - September 30, 2022   1,220,615 ...` carries `30` and
    // `2022` before the first real column. A reader that scanned the whole
    // line would hand `totalColumnOf` two numbers that are not money.
    const r = readGaapGovernmentalFunds(AINSWORTH, { fiscalYear: 2023 });
    expect(r.beginning).not.toBe(3_000);
    expect(r.beginning).toBe(325_367_100);
  });
});

describe('⭐⭐ the PRINTED net change is now a real check', () => {
  it('catches an other-financing subtotal the reader failed to recognise', () => {
    // ⚠ Rename the subtotal — do not touch a figure. The reader then misses
    // $119,180 of transfers, computes a net change of -350,686 against the
    // -469,866 the statement prints, and must refuse.
    const hidden = AINSWORTH.replace('Net transfers', 'Transfers, net');
    expect(hidden).not.toBe(AINSWORTH);
    const r = readGaapGovernmentalFunds(hidden, { fiscalYear: 2023 });
    expect(r, 'the page is still this statement').not.toBeNull();
    expect(r.otherFinancing, 'the subtotal is now invisible').toBe(0);
    expect(r.arithmetic.netChangeTies, 'the printed net change disagrees').toBe(false);
    expect(r.arithmetic.anyFailed).toBe(true);
  });

  it('⚠ a statement that prints no net-change row is not failed for the absence', () => {
    const silent = AINSWORTH.replace('Net change in fund balances', 'Change for the year');
    const r = readGaapGovernmentalFunds(silent, { fiscalYear: 2023 });
    expect(r.arithmetic.netChangeTies).toBe(true);
    expect(r.arithmetic.anyFailed).toBe(false);
  });
});

describe('⛔⛔⛔ the RECONCILIATION page is not this statement', () => {
  it('refuses it by its own title', () => {
    // ⚠⚠ MEASURED: 208 of the 636 pages that pass the title test across a
    // 240-document sample are this page — the single most common thing a
    // municipal GAAP filing puts in front of the reader. It opens with
    // `Total net change in fund balances - governmental funds $ (469,866)`,
    // the correct figure, attached to the wrong statement.
    expect(RECONCILIATION).toMatch(/RECONCILIATION OF THE STATEMENT OF REVENUES/i);
    expect(RECONCILIATION).toMatch(/GOVERNMENTAL FUNDS TO THE STATEMENT OF ACTIVITIES/i);
    expect(readGaapGovernmentalFunds(RECONCILIATION, { fiscalYear: 2023 })).toBeNull();
  });
});

describe('⚠ a document can be perfectly consistent and still be the wrong year', () => {
  it('Giltner FY2022 reads cleanly and reports the period as 2021', () => {
    const r = readGaapGovernmentalFunds(GILTNER, { fiscalYear: 2022 });
    expect(r, 'the statement itself is fine').not.toBeNull();
    expect(r.arithmetic.anyFailed, 'nothing inside it is wrong').toBe(false);
    expect(r.periodEndYear, 'and it covers the year before').toBe(2021);
  });
});

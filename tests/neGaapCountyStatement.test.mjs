/**
 * ⭐⭐⭐ READING NEBRASKA'S THREE GAAP COUNTIES — Douglas (Omaha), Lancaster
 * (Lincoln) and Sarpy (Papillion), 56.8% of the state's county population and
 * no county data at all after FY2011.
 *
 * ⛔⛔ THE CHOICE THIS IMPLEMENTS, AND IT WAS FORCED BY THE PUBLISHER. The
 * APA's FY2001-FY2011 figure for these three is the GOVERNMENT-WIDE total,
 * while the other 90 counties' is GOVERNMENTAL FUNDS. A FY2012+ series can
 * continue THEIR OWN HISTORY or be comparable with THE OTHER COUNTIES — not
 * both. Comparability was chosen (Chris, 2026-12-11), so this reads the
 * GOVERNMENTAL FUNDS statement, the same quantity the other 86 publish, and
 * declares the difference on `accounting_basis` instead: `gaap`, not `cash`.
 *
 * ⚠⚠ THERE IS NO ANSWER KEY AND THAT IS THE NORMAL CONDITION HERE. FY2012+
 * has documents and no published figures; the APA's own numbers measure the
 * other quantity, so they cannot score this one. Correctness rests on the
 * statement's own identities, exactly as the cash route's does.
 *
 * ⭐⭐ THE TOTAL COLUMN IS FOUND BY ARITHMETIC, NOT BY POSITION. On every total
 * row the fund columns must SUM to the total column, so the reader picks the
 * figure that its neighbours add up to. "Rightmost" would be a guess that a
 * prior-year column silently breaks — the Boyd FY2011 memorandum trap.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGaapGovernmentalFunds } from '../scripts/lib/neGaapCountyStatement.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

const CASES = [
  {
    name: 'Douglas FY2012',
    file: 'douglas-fy2012-gaap-governmental-funds',
    fiscalYear: 2012,
    revenues: 23_880_674_500,
    expenditures: 22_378_496_400,
    otherFinancing: -379_432_600,
    beginning: 10_163_850_300,
    ending: 11_286_595_800,
  },
  {
    name: 'Lancaster FY2012',
    file: 'lancaster-fy2012-gaap-governmental-funds',
    fiscalYear: 2012,
    revenues: 11_372_770_400,
    expenditures: 11_320_626_000,
    otherFinancing: -64_023_100,
    beginning: 5_414_939_600,
    ending: 5_403_060_900,
  },
  {
    name: 'Sarpy FY2012',
    file: 'sarpy-fy2012-gaap-governmental-funds',
    fiscalYear: 2012,
    revenues: 6_781_667_100,
    expenditures: 6_586_420_100,
    otherFinancing: -10_000_000,
    beginning: 3_832_158_100,
    ending: 4_017_405_100,
  },
];

describe('readGaapGovernmentalFunds — the three counties, three dialects', () => {
  for (const c of CASES) {
    it(`${c.name} reads every total at the total column`, () => {
      const r = readGaapGovernmentalFunds(fixture(c.file), { fiscalYear: c.fiscalYear });
      expect(r, `${c.name} produced no reading`).not.toBeNull();
      expect(r.revenues, 'revenues').toBe(c.revenues);
      expect(r.expenditures, 'expenditures').toBe(c.expenditures);
      expect(r.otherFinancing, 'other financing').toBe(c.otherFinancing);
      expect(r.beginning, 'beginning fund balance').toBe(c.beginning);
      expect(r.ending, 'ending fund balance').toBe(c.ending);
    });

    it(`${c.name} satisfies all three of the statement's own identities`, () => {
      // ⭐ These ARE the correctness argument — there is nothing else to check
      // against. revenues - expenditures = excess; + other financing = net
      // change; beginning + net change = ending.
      const r = readGaapGovernmentalFunds(fixture(c.file), { fiscalYear: c.fiscalYear });
      expect(r.arithmetic.excessTies, 'excess').toBe(true);
      expect(r.arithmetic.netChangeTies, 'net change').toBe(true);
      expect(r.arithmetic.rollForward, 'roll-forward').toBe(true);
      expect(r.arithmetic.anyFailed).toBe(false);
    });

    it(`${c.name} proves the total column by the fund columns summing to it`, () => {
      const r = readGaapGovernmentalFunds(fixture(c.file), { fiscalYear: c.fiscalYear });
      expect(r.arithmetic.columnsTie, 'the fund columns do not sum to the total').toBe(true);
    });
  }

  it('⛔⛔ reads a BRACE as a negative — Douglas FY2012 prints `{3,794,326}`', () => {
    // ⚠ Real damage in a born-digital file: the total other-financing row
    // renders its parentheses as braces, and the General column as
    // `!7 ,323,096}`. Retyping the fixture would repair it under test and the
    // reader would meet it for the first time in production.
    const raw = fixture('douglas-fy2012-gaap-governmental-funds');
    expect(raw).toMatch(/\{3,794,326\}/);
    const r = readGaapGovernmentalFunds(raw, { fiscalYear: 2012 });
    expect(r.otherFinancing).toBeLessThan(0);
  });

  it('⚠ refuses a page that is not this statement rather than guessing', () => {
    expect(readGaapGovernmentalFunds('', { fiscalYear: 2012 })).toBeNull();
    expect(readGaapGovernmentalFunds(fixture('adams-fy2011-apa-report'), { fiscalYear: 2011 }))
      .toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COUNTY_IDS, COUNTY_DATASETS, COUNTY_KEY_COL,
  money, mappedColumns, FY_WINDOW_COUNTY, inWindowCounty,
} from '../scripts/lib/iaDomCounty.mjs';
import { readZippedCsv } from '../scripts/lib/iaDom.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = path.join(ROOT, 'tests/fixtures/ia-county');

/**
 * ⚠⚠ TESTS READ THE COMMITTED FIXTURE, NEVER THE REAL ARCHIVE.
 *
 * The real archives land in `_acfr-work/ia-dom-county`, and `_acfr-work/` is
 * gitignored (.gitignore:164). A test that reads them passes on the author's
 * disk and is an ENOENT on a runner — a failure this repo has recorded four
 * times. The fixtures are byte extracts carrying one row per edge case; the
 * parity block at the bottom is the ONE place the real files are read, and it
 * SKIPS LOUDLY when they are absent.
 */
function fixture(id) {
  const lines = readFileSync(path.join(FIXTURES, `${id}.csv`), 'utf8').trim().split('\n');
  const header = lines[0].split(',');
  return {
    header,
    rows: lines.slice(1).map((l) => {
      const cells = l.split(',');
      return Object.fromEntries(header.map((h, i) => [h, cells[i]]));
    }),
  };
}

const ID_COLUMNS = new Set([
  'record_id', 'unique_line_id', 'fiscal_year', 'fiscal_year_end_date',
  'county_number', 'state_county_code', 'county_fips_code', 'county_name',
]);

describe('COUNTY_DATASETS — the declarative maps', () => {
  it('covers exactly the four county datasets', () => {
    expect(COUNTY_IDS).toEqual([936, 937, 938, 939]);
    expect(Object.keys(COUNTY_DATASETS).map(Number).sort()).toEqual([936, 937, 938, 939]);
  });

  it('keys EVERY dataset on county_fips_code, never county_number', () => {
    // 938 FY2012 publishes counties 1-9 as "1".."9" while every other year pads
    // to "01".."09" — 108 distinct county_number values for 99 counties. Keying
    // on it forks nine counties' histories while every total still ties.
    expect(COUNTY_KEY_COL).toBe('county_fips_code');
    for (const id of COUNTY_IDS) expect(COUNTY_DATASETS[id].keyCol).toBe('county_fips_code');
  });

  it('every mapped column exists in the real header, for all four datasets', () => {
    for (const id of COUNTY_IDS) {
      const { header } = fixture(id);
      for (const col of mappedColumns(COUNTY_DATASETS[id])) {
        expect(header, `${id}: ${col}`).toContain(col);
      }
    }
  });

  it('every numeric column in the file is mapped or explicitly excluded', () => {
    // The gate against a publisher adding a column we silently ignore.
    for (const id of COUNTY_IDS) {
      const { header } = fixture(id);
      const mapped = new Set(mappedColumns(COUNTY_DATASETS[id]));
      const unmapped = header.filter((c) => !ID_COLUMNS.has(c) && !mapped.has(c));
      expect(unmapped, `${id} has unmapped numeric columns`).toEqual([]);
    }
  });

  it('names the fund-balance columns as excluded rather than omitting them', () => {
    // Present, named, and deliberately not loaded — so a later reader can see
    // the choice was made rather than overlooked.
    expect(COUNTY_DATASETS[937].excluded).toEqual(['beginning_fund_balances', 'total_resources']);
    expect(COUNTY_DATASETS[939].excluded).toEqual(
      ['increase_decrease_in_reserves', 'total_ending_fund_balance', 'total_requirements'],
    );
    expect(COUNTY_DATASETS[936].excluded).toEqual([]);
    expect(COUNTY_DATASETS[938].excluded).toEqual([]);
  });

  it('carries the basis and side each dataset actually is', () => {
    expect(COUNTY_DATASETS[936]).toMatchObject({ side: 'revenue', basis: 'actual' });
    expect(COUNTY_DATASETS[937]).toMatchObject({ side: 'revenue', basis: 'adopted' });
    expect(COUNTY_DATASETS[938]).toMatchObject({ side: 'operating', basis: 'actual' });
    expect(COUNTY_DATASETS[939]).toMatchObject({ side: 'operating', basis: 'adopted' });
  });

  it('cites the catalogue landing page, never the expiring download URL', () => {
    for (const id of COUNTY_IDS) {
      expect(COUNTY_DATASETS[id].landingUrl).toBe(`https://data.iowa.gov/catalog/dataset/${id}`);
    }
  });
});

describe('money', () => {
  it('reads a blank cell as 0, not NaN', () => {
    expect(money('')).toBe(0);
    expect(money(null)).toBe(0);
    expect(money(undefined)).toBe(0);
    expect(money('  ')).toBe(0);
  });

  it('refuses a cell that is not a number', () => {
    expect(() => money('n/a')).toThrow(/not a number/);
  });

  it('keeps a negative figure negative', () => {
    expect(money('-535619')).toBe(-535619);
  });
});

describe('939 FY2005-2007: a column that did not exist yet', () => {
  it('publishes refunded_debt_escrow blank for those three years', () => {
    const { rows } = fixture(939);
    for (const fy of [2005, 2006, 2007]) {
      const row = rows.find((r) => Number(r.fiscal_year) === fy);
      expect(row.refunded_debt_escrow, `FY${fy}`).toBe('');
    }
  });

  it('is present from FY2008 on', () => {
    const row = fixture(939).rows.find((r) => Number(r.fiscal_year) === 2008);
    expect(row.refunded_debt_escrow).not.toBe('');
  });

  it('reads that blank as 0, so one map serves all 23 years', () => {
    const row = fixture(939).rows.find((r) => Number(r.fiscal_year) === 2005);
    expect(money(row.refunded_debt_escrow)).toBe(0);
  });
});

describe('fiscal-year windows', () => {
  it('admits the two years that were EARNED by measurement', () => {
    // Held back because 926/929 FY2027 was published, complete-looking and
    // wrong. Measured 2026-12-02 and admitted: 937 FY2026 has zero
    // uniformly-zero categories and +2.76% statewide; 939 FY2027 has two
    // uniformly-zero categories that are a 13-year policy transition, not a
    // cliff. See FY_WINDOW_COUNTY for the gradient.
    expect(inWindowCounty(937, 2026)).toBe(true);
    expect(inWindowCounty(939, 2027)).toBe(true);
  });

  it('admits the years that are in evidence', () => {
    expect(inWindowCounty(939, 2026)).toBe(true);
    expect(inWindowCounty(939, 2005)).toBe(true);
    expect(inWindowCounty(936, 2010)).toBe(true);
    expect(inWindowCounty(936, 2025)).toBe(true);
  });

  it('still excludes a year the publisher does not carry for that dataset', () => {
    // The ACTUAL datasets end at FY2025 and must not borrow the adopted window.
    expect(inWindowCounty(936, 2026)).toBe(false);
    expect(inWindowCounty(938, 2026)).toBe(false);
    expect(inWindowCounty(937, 2027)).toBe(false);
  });

  it('excludes a year the dataset does not publish at all', () => {
    expect(inWindowCounty(936, 2009)).toBe(false);
    expect(inWindowCounty(936, 2026)).toBe(false);
  });

  it('enumerates years rather than accepting any four digits', () => {
    for (const id of COUNTY_IDS) expect(Array.isArray(FY_WINDOW_COUNTY[id])).toBe(true);
  });

  it('THROWS on a dataset id that is not a county dataset', () => {
    expect(() => inWindowCounty(923, 2020)).toThrow(/923/);
  });
});

/**
 * ⭐ THE ONE PLACE THE REAL ARCHIVES ARE READ.
 *
 * Skips LOUDLY when `_acfr-work/ia-dom-county` is absent, which is always the
 * case in CI. Its job is to catch a fixture that has drifted into agreeing with
 * a wrong map — the failure a fixture-only suite cannot see.
 */
const REAL_DIR = path.join(ROOT, '_acfr-work/ia-dom-county');
const haveReal = existsSync(REAL_DIR) && readdirSync(REAL_DIR).some((f) => f.endsWith('.zip'));

describe.skipIf(!haveReal)('parity with the real archives', () => {
  it('finds no unmapped numeric column in the FULL files', () => {
    for (const id of COUNTY_IDS) {
      const header = Object.keys(readZippedCsv(path.join(REAL_DIR, `${id}.zip`))[0]);
      const mapped = new Set(mappedColumns(COUNTY_DATASETS[id]));
      expect(header.filter((c) => !ID_COLUMNS.has(c) && !mapped.has(c)), `${id}`).toEqual([]);
    }
  });

  it('finds the fixture header identical to the real header, column for column', () => {
    for (const id of COUNTY_IDS) {
      const real = Object.keys(readZippedCsv(path.join(REAL_DIR, `${id}.zip`))[0]);
      expect(fixture(id).header, `${id}`).toEqual(real);
    }
  });
});

if (!haveReal) {
  // eslint-disable-next-line no-console
  console.warn(
    '\n⚠ iaDomCountyMap: parity-with-real-archives SKIPPED — _acfr-work/ia-dom-county absent.\n'
    + '  Run `node scripts/fetchIaDomCounty.mjs` to exercise it before trusting the fixtures.\n',
  );
}

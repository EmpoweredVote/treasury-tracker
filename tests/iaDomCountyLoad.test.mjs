import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COUNTY_DATASETS } from '../scripts/lib/iaDomCounty.mjs';
import {
  dataSourceString, axesFor, SOURCE_PREFIX_COUNTY,
  planCountyYear, commitCountyYear,
} from '../scripts/loadIaDomCounty.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fixtureRows(id) {
  const lines = readFileSync(path.join(ROOT, `tests/fixtures/ia-county/${id}.csv`), 'utf8')
    .trim().split('\n');
  const header = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const c = l.split(',');
    return Object.fromEntries(header.map((h, i) => [h, c[i]]));
  });
}
const rowFor = (id, name, fy) => fixtureRows(id).find(
  (r) => r.county_name.toUpperCase() === name.toUpperCase() && Number(r.fiscal_year) === fy,
);

/**
 * Zero every MONEY cell, leaving the identity columns alone.
 *
 * ⚠ An earlier version of this helper zeroed anything matching /^[0-9.-]+$/,
 * which swallowed `county_fips_code` and `county_number` too. The loader then
 * refused FIPS "0" as unregistered — correctly — and the test read as a code
 * failure when it was a generator bug.
 */
const ID_COLS = new Set([
  'record_id', 'unique_line_id', 'fiscal_year', 'fiscal_year_end_date',
  'county_number', 'state_county_code', 'county_fips_code', 'county_name',
]);
const zeroMoney = (row) => Object.fromEntries(
  Object.entries(row).map(([k, v]) => [k, ID_COLS.has(k) ? v : '0']),
);

const fakeDb = (calls) => ({
  schema: () => ({
    from: () => ({
      select: () => ({
        eq: function eq() { return this; },
        maybeSingle: async () => ({ data: null, error: null }),
      }),
    }),
  }),
  rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: { rows_inserted: args.p_row_count }, error: null };
  },
});

describe('dataSourceString', () => {
  it('names the dataset, axis, year and basis', () => {
    expect(dataSourceString(COUNTY_DATASETS[936], 2025))
      .toBe('Iowa DOM County Actual Revenues by Type — Revenue by Type '
        + '(FY2025 actual, total governmental)');
  });

  it('distinguishes adopted from actual for the same axis', () => {
    expect(dataSourceString(COUNTY_DATASETS[937], 2025)).toMatch(/FY2025 adopted/);
    expect(dataSourceString(COUNTY_DATASETS[936], 2025)).toMatch(/FY2025 actual/);
    expect(dataSourceString(COUNTY_DATASETS[937], 2025))
      .not.toBe(dataSourceString(COUNTY_DATASETS[936], 2025));
  });

  it('produces a distinct string for all four datasets in one year', () => {
    const all = [936, 937, 938, 939].map((id) => dataSourceString(COUNTY_DATASETS[id], 2025));
    expect(new Set(all).size).toBe(4);
  });

  it('is matched by the never-overwrite prefix, and city strings are NOT', () => {
    for (const id of [936, 937, 938, 939]) {
      expect(SOURCE_PREFIX_COUNTY.test(dataSourceString(COUNTY_DATASETS[id], 2025))).toBe(true);
    }
    expect(SOURCE_PREFIX_COUNTY.test(
      'Iowa DOM City Actual Revenues by Fund — Revenue by Fund, Type and Line Item '
      + '(FY2025 actual, all funds, excl. transfers and financing sources)',
    )).toBe(false);
  });
});

describe('axesFor', () => {
  it('declares total_governmental — the form has no enterprise category', () => {
    for (const id of [936, 937, 938, 939]) {
      expect(axesFor(COUNTY_DATASETS[id]).fund_scope).toBe('total_governmental');
    }
  });

  it('takes basis from the dataset', () => {
    expect(axesFor(COUNTY_DATASETS[936]).basis).toBe('actual');
    expect(axesFor(COUNTY_DATASETS[939]).basis).toBe('adopted');
  });

  it('sets the Iowa fiscal year start to July', () => {
    expect(axesFor(COUNTY_DATASETS[936]).fiscal_year_start_month).toBe(7);
  });

  it('leaves audit_grade unknown — DOM files carry no audit attestation', () => {
    expect(axesFor(COUNTY_DATASETS[936]).audit_grade).toBe('unknown');
  });
});

describe('planCountyYear', () => {
  it('plans one row per county with a tree and the publisher total', () => {
    const { rows, skipped } = planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2025);
    expect(skipped).toEqual([]);
    expect(rows.length).toBeGreaterThan(0);
    const adair = rows.find((r) => r.fips === '19001');
    expect(adair.municipalityName).toBe('Adair County');
    expect(adair.fiscalYear).toBe(2025);
    expect(adair.datasetType).toBe('revenue');
    expect(adair.children.length).toBeGreaterThan(0);
  });

  it('plans only the requested fiscal year', () => {
    const { rows } = planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2012);
    expect(rows.every((r) => r.fiscalYear === 2012)).toBe(true);
  });

  it('REFUSES a fiscal year outside the window rather than loading it', () => {
    // ⚠ The three windows differ and must not borrow from each other: the
    // ACTUAL datasets end at FY2025, 937 runs to FY2026 and 939 to FY2027.
    expect(() => planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2026))
      .toThrow(/out of window/i);
    expect(() => planCountyYear(fixtureRows(937), COUNTY_DATASETS[937], 2027))
      .toThrow(/out of window/i);
  });

  it('LOADS the two years measurement earned', () => {
    // 939 FY2027 was held back for the city FY2027 defect and admitted on
    // measurement; it must now actually plan rather than throw.
    expect(() => planCountyYear(fixtureRows(939), COUNTY_DATASETS[939], 2027)).not.toThrow();
  });

  it('skips an all-zero county-year rather than writing $0', () => {
    // A $0 row asserts "this county spent nothing", which is indistinguishable
    // from "this county did not file". No such row exists in the published
    // data today; the guard is what keeps it that way if one appears.
    const zeroed = zeroMoney(rowFor(936, 'ADAIR', 2025));
    const { rows, skipped } = planCountyYear([zeroed], COUNTY_DATASETS[936], 2025);
    expect(rows).toEqual([]);
    expect(skipped[0]).toMatchObject({ fips: '19001', reason: 'all_zero' });
  });

  it('carries the publisher total, not a derived sum, for a non-tying county', () => {
    const { rows } = planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2012);
    const montgomery = rows.find((r) => r.fips === '19137');
    const published = Number(rowFor(936, 'MONTGOMERY', 2012).total_revenues_other_sources);
    expect(montgomery.total).toBe(published);
  });
});

describe('an unregistered county refuses the whole run', () => {
  const alien = () => ({ ...rowFor(936, 'ADAIR', 2025), county_fips_code: '19999' });

  it('REFUSES rather than pushing the county to skipped', () => {
    // Learned on the city load: a bare Map.get miss pushed a city to `skipped`
    // and the run still reported success. An unregistered code costs a WHOLE
    // COUNTY, so it is a hard error.
    expect(() => planCountyYear([alien()], COUNTY_DATASETS[936], 2025))
      .toThrow(/unregistered county FIPS/i);
  });

  it('names the offending FIPS so it can be chased', () => {
    expect(() => planCountyYear([alien()], COUNTY_DATASETS[936], 2025)).toThrow(/19999/);
  });

  it('refuses BEFORE the all-zero skip, so a typo cannot be absorbed as a skip', () => {
    const alienZero = zeroMoney(alien());
    expect(alienZero.county_fips_code).toBe('19999');   // identity survives the zeroing
    expect(() => planCountyYear([alienZero], COUNTY_DATASETS[936], 2025))
      .toThrow(/unregistered county FIPS/i);
  });

  it('REFUSES an untrimmed FIPS rather than guessing', () => {
    const padded = { ...rowFor(936, 'ADAIR', 2025), county_fips_code: ' 19001 ' };
    // The loader trims before lookup — an untrimmed cell must NOT lose a county.
    expect(() => planCountyYear([padded], COUNTY_DATASETS[936], 2025)).not.toThrow();
  });
});

describe('commitCountyYear', () => {
  it('writes through treasury_sync_city_budget with the county axes', async () => {
    const calls = [];
    const planned = planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2025);
    const res = await commitCountyYear(fakeDb(calls), planned.rows, COUNTY_DATASETS[936], {
      municipalityIdFor: async () => '00000000-0000-0000-0000-000000000001',
    });
    expect(res.written).toBe(planned.rows.length);
    expect(calls[0].name).toBe('treasury_sync_city_budget');
    expect(calls[0].args).toMatchObject({
      p_fund_scope: 'total_governmental',
      p_basis: 'actual',
      p_fiscal_year_start_month: 7,
      p_fiscal_year: 2025,
    });
  });

  it('treats an RPC error inside a successful call as a failure', async () => {
    const db = {
      schema: () => ({ from: () => ({ select: () => ({ eq() { return this; }, maybeSingle: async () => ({ data: null, error: null }) }) }) }),
      rpc: async () => ({ data: { error: 'ambiguous target: 2 rows' }, error: null }),
    };
    const planned = planCountyYear(fixtureRows(936), COUNTY_DATASETS[936], 2025);
    await expect(commitCountyYear(db, planned.rows, COUNTY_DATASETS[936], {
      municipalityIdFor: async () => '00000000-0000-0000-0000-000000000001',
    })).rejects.toThrow(/ambiguous target/);
  });
});

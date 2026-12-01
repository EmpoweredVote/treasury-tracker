import { describe, it, expect } from 'vitest';
import { BASIS } from '../scripts/lib/budgetAxes.mjs';
import {
  BY_FUND, BY_FUND_IDS, FY_WINDOW_BY_FUND, inWindowByFund,
} from '../scripts/lib/iaDomByFund.mjs';

describe('BY_FUND descriptors', () => {
  it('covers exactly the four by-fund datasets', () => {
    expect(BY_FUND_IDS).toEqual([923, 924, 926, 929]);
  });

  it('gives each dataset its OWN column names', () => {
    // ⚠ Family A's LEAF_KEY trap, fourfold. A shared constant here would
    // classify a whole dataset's rows under the wrong heading, silently.
    expect(BY_FUND[923].leafCol).toBe('line_item');
    expect(BY_FUND[926].leafCol).toBe('expense_line_item');
    expect(BY_FUND[924].leafCol).toBe('revenue_line_item');
    expect(BY_FUND[929].leafCol).toBe('revenue_line_item');

    expect(BY_FUND[923].moneyCol).toBe('expenditure_amount');
    expect(BY_FUND[924].moneyCol).toBe('revenue_amount');
    expect(BY_FUND[926].moneyCol).toBe('value');
    expect(BY_FUND[929].moneyCol).toBe('value');
  });

  it('gives each dataset its OWN city-code column', () => {
    // 929 names it bare `code`; keying on the name instead forks 10 cities.
    expect(BY_FUND[923].codeCol).toBe('city_id_code');
    expect(BY_FUND[924].codeCol).toBe('city_id_code');
    expect(BY_FUND[926].codeCol).toBe('city_code');
    expect(BY_FUND[929].codeCol).toBe('code');
  });

  it('gives 923 and 926 DIFFERENT financing categories for the same concept', () => {
    // Both mean "transfers out". A shared string fails to exclude on one side,
    // inflating that family by roughly 30%.
    expect(BY_FUND[923].finCategory).toBe('Other Financing Uses');
    expect(BY_FUND[926].finCategory).toBe('Transfers');
    expect(BY_FUND[924].finCategory).toBe('Other Financing Sources');
    expect(BY_FUND[929].finCategory).toBe('Other Financing Sources');
  });

  it('marks 923/924 as actual and 926/929 as adopted', () => {
    expect(BY_FUND[923].basis).toBe(BASIS.ACTUAL);
    expect(BY_FUND[924].basis).toBe(BASIS.ACTUAL);
    expect(BY_FUND[926].basis).toBe(BASIS.ADOPTED);
    expect(BY_FUND[929].basis).toBe(BASIS.ADOPTED);
  });

  it('marks each dataset as the operating or the revenue side', () => {
    expect(BY_FUND[923].side).toBe('operating');
    expect(BY_FUND[926].side).toBe('operating');
    expect(BY_FUND[924].side).toBe('revenue');
    expect(BY_FUND[929].side).toBe('revenue');
  });

  it('cites the stable catalogue landing page, never a download URL', () => {
    // The download endpoint 303-redirects to a signed URL expiring in 6 hours;
    // 227 rows once shipped a link that died in 30 seconds.
    for (const id of BY_FUND_IDS) {
      expect(BY_FUND[id].landingUrl).toBe(`https://data.iowa.gov/catalog/dataset/${id}`);
      expect(BY_FUND[id].landingUrl).not.toMatch(/rows\.csv|storage\.googleapis|X-Goog/);
    }
  });

  it('gives every descriptor a complete set of fields', () => {
    const required = [
      'id', 'title', 'landingUrl', 'side', 'basis',
      'codeCol', 'leafCol', 'midCol', 'moneyCol', 'finCategory', 'axis',
    ];
    for (const id of BY_FUND_IDS) {
      for (const field of required) {
        expect(BY_FUND[id][field], `${id}.${field}`).toBeTruthy();
      }
      expect(BY_FUND[id].id).toBe(id);
    }
  });
});

describe('FY_WINDOW_BY_FUND', () => {
  it('excludes FY2023 from 923 but NOT from 924', () => {
    // 923's FY2023 slot holds FY2024's dollars (935/938 cities identical to
    // the cent). The revenue file is clean and keeps the year.
    expect(inWindowByFund(923, 2023)).toBe(false);
    expect(inWindowByFund(924, 2023)).toBe(true);
  });

  it('keeps FY2024 and FY2025 in 923 — they are genuine', () => {
    expect(inWindowByFund(923, 2024)).toBe(true);
    expect(inWindowByFund(923, 2025)).toBe(true);
  });

  it('excludes FY2027 from BOTH 926 and 929', () => {
    // Proprietary is $0.00 in both; 929's Permanent Fund is zero too.
    expect(inWindowByFund(926, 2027)).toBe(false);
    expect(inWindowByFund(929, 2027)).toBe(false);
    expect(inWindowByFund(926, 2026)).toBe(true);
    expect(inWindowByFund(929, 2026)).toBe(true);
  });

  it('starts the adopted families at FY2009 and the actual ones at FY2019', () => {
    expect(inWindowByFund(926, 2009)).toBe(true);
    expect(inWindowByFund(926, 2008)).toBe(false);
    expect(inWindowByFund(923, 2019)).toBe(true);
    expect(inWindowByFund(923, 2018)).toBe(false);
  });

  it('covers FY2013-FY2016 in the adopted families — the recovered years', () => {
    for (const fy of [2013, 2014, 2015, 2016]) {
      expect(inWindowByFund(926, fy), `926 FY${fy}`).toBe(true);
      expect(inWindowByFund(929, fy), `929 FY${fy}`).toBe(true);
    }
  });

  it('does not share one window object between datasets', () => {
    // ⚠⚠ Family A was bitten by a tidier shared window. These differ on
    // purpose and a shared array re-admits a refused year.
    expect(FY_WINDOW_BY_FUND[923]).not.toBe(FY_WINDOW_BY_FUND[924]);
    expect(FY_WINDOW_BY_FUND[926]).not.toBe(FY_WINDOW_BY_FUND[929]);
    expect(FY_WINDOW_BY_FUND[923]).not.toEqual(FY_WINDOW_BY_FUND[924]);
  });

  it('THROWS on a dataset id it does not know', () => {
    expect(() => inWindowByFund(925, 2019)).toThrow(/925/);
  });
});

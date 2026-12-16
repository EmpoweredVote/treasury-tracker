/**
 * Which data_source a federal year's tree belongs to.
 *
 * ⛔⛔⛔ THE BUG THIS EXISTS TO PREVENT IS A DUPLICATE PUBLISHED YEAR, MONTHS
 * FROM NOW, WITH NOBODY WATCHING. The two function-lens loaders look their
 * data_source up by DIFFERENT api_type values — the OMB one by 'xlsx_download',
 * the MTS one by 'fiscal-data-api'. So when OMB finally publishes FY2026 and
 * someone runs the OMB loader, its lookup would MISS the MTS row that is
 * already there, insert a second data_source, and leave the US entity with TWO
 * `operating` budgets for FY2026. Both would be real; the page would show one
 * of them; which one is undefined.
 *
 * ⚠ The pre-delete in each loader does not save it. That deletes budgets by
 * `data_source_id`, so it only ever clears the loader's OWN rows — which is
 * exactly why the duplicate would survive.
 *
 * ⭐ So the claim is decided on (municipality, dataset_type, dataset_id) and
 * api_type is treated as something that CHANGES when a year is re-sourced,
 * never as part of the key.
 */
import { describe, it, expect } from 'vitest';
import { planDataSourceClaim } from '../scripts/lib/federalDataSource.mjs';

const want = {
  municipality_id: 'us', dataset_type: 'operating', dataset_id: 'fy2026',
  api_type: 'xlsx_download', name: 'US Federal Outlays by Function FY2026 (OMB Public Budget Database)',
};

describe('planDataSourceClaim', () => {
  it('inserts when the year has never been loaded', () => {
    expect(planDataSourceClaim([], want)).toEqual({ action: 'insert', id: null, handover: null });
  });

  it('updates in place when the same loader runs again', () => {
    const rows = [{ id: 'ds1', api_type: 'xlsx_download', name: 'US Federal Outlays by Function FY2026 (OMB Public Budget Database)' }];
    expect(planDataSourceClaim(rows, want)).toEqual({ action: 'update', id: 'ds1', handover: null });
  });

  it('⭐ TAKES OVER the row a different publisher left, rather than adding a second', () => {
    // The case that matters: FY2026 was read from the MTS in December, and OMB
    // publishes it in the spring.
    const rows = [{ id: 'ds1', api_type: 'fiscal-data-api', name: 'US Federal Outlays by Function FY2026 (MTS Table 9)' }];
    expect(planDataSourceClaim(rows, want)).toEqual({
      action: 'update',
      id: 'ds1',
      handover: { from: 'fiscal-data-api', to: 'xlsx_download' },
    });
  });

  it('takes over in the other direction too', () => {
    const rows = [{ id: 'ds1', api_type: 'xlsx_download', name: 'x' }];
    const mts = { ...want, api_type: 'fiscal-data-api' };
    expect(planDataSourceClaim(rows, mts).handover).toEqual({ from: 'xlsx_download', to: 'fiscal-data-api' });
  });

  it('⛔ REFUSES when the duplicate already exists — it will not guess which is real', () => {
    // If this is ever reached, the damage is already done and a loader picking
    // one silently is how it would stay done. Halt and make a person look.
    const rows = [
      { id: 'ds1', api_type: 'fiscal-data-api', name: 'a' },
      { id: 'ds2', api_type: 'xlsx_download', name: 'b' },
    ];
    expect(() => planDataSourceClaim(rows, want)).toThrow(/2 data_sources/i);
  });

  it('never matches across dataset_type or dataset_id — those ARE the key', () => {
    // A caller is expected to have filtered already; this pins that the plan
    // does not quietly widen the match if it has not.
    expect(() => planDataSourceClaim(
      [{ id: 'ds1', api_type: 'fiscal-data-api', dataset_type: 'revenue' }], want,
    )).toThrow(/dataset_type/);
    expect(() => planDataSourceClaim(
      [{ id: 'ds1', api_type: 'fiscal-data-api', dataset_id: 'fy2025' }], want,
    )).toThrow(/dataset_id/);
  });
});

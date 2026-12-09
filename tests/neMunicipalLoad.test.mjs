/**
 * ⭐⭐ The FY2012+ Nebraska MUNICIPAL loader.
 *
 * ⛔⛔⛔ THE ONE THING THAT CAN GO SILENTLY WRONG HERE.
 * `treasury_sync_city_budget` keys on (municipality_id, fiscal_year,
 * dataset_type, fund_scope, basis) and NEVER updates `data_source`. A loader
 * that passed ONE fund scope for this family would write every waiver row
 * under the audit's key — through the RPC's INSERT branch, which returns
 * `status: success`. Nothing would error and nothing would look wrong.
 *
 * So the tests below spend most of their weight on what is handed to the RPC,
 * not on what comes back from it.
 */
import { describe, it, expect } from 'vitest';
import {
  rosterEntryFor, findConflictingBudget, rpcArgsFor,
} from '../scripts/loadNeMunicipalFy2012.mjs';
import {
  DATA_SOURCE_NAMES, revenueTreeFor, operatingTreeFor,
} from '../scripts/lib/neMunicipalFy2012Export.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';
import { BASIS } from '../scripts/lib/budgetAxes.mjs';

const AUDIT = Object.freeze({
  name: 'Goehner', county: 'Seward County', fy: 2012, filingType: 'Audit',
  status: 'OK', fundScope: 'total_governmental', accountingBasis: 'modified_cash',
  revenue: 18_484_295, receipts: 18_484_295, disbursements: 8_097_933,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2012/Goehner_FY2012.pdf',
});

const WAIVER = Object.freeze({
  name: 'Abie', county: 'Butler County', fy: 2013, filingType: 'Waiver',
  status: 'OK', fundScope: 'all_funds', accountingBasis: 'unknown',
  revenue: 25_050_793, receipts: 25_050_793, disbursements: 24_538_931,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2013/Abie_FY2013.pdf',
});

const MUNI = { id: 'muni-1', name: 'Abie', entity_type: 'village' };

describe('⛔⛔⛔ the write key carries the ROW\'S fund scope, never a family constant', () => {
  it('⭐⭐ a waiver is written at all_funds and an audit at total_governmental', () => {
    const w = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    const a = rpcArgsFor({ muni: { ...MUNI, name: 'Goehner' }, row: AUDIT,
      datasetType: 'revenue', built: revenueTreeFor(AUDIT) });
    expect(w.p_fund_scope).toBe(SCOPE.ALL_FUNDS);
    expect(a.p_fund_scope).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    expect(w.p_fund_scope).not.toBe(a.p_fund_scope);
  });

  it('⛔⛔ and it is never omitted — omitting it asks for the unknown/unknown row', () => {
    // ⚠⚠ `p_fund_scope` and `p_basis` both DEFAULT to 'unknown' in the RPC. A
    // caller that leaves them out is asking for the row whose axes are still
    // unknown, which for this state is the FY2001-11 family. See auto-memory
    // project_sync_city_budget_not_source_safe — 30,786 rows were exposed by
    // exactly this across 16 call sites.
    for (const row of [AUDIT, WAIVER]) {
      const args = rpcArgsFor({ muni: MUNI, row, datasetType: 'revenue',
        built: revenueTreeFor(row) });
      expect(Object.prototype.hasOwnProperty.call(args, 'p_fund_scope')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(args, 'p_basis')).toBe(true);
      expect(args.p_fund_scope).not.toBe('unknown');
      expect(args.p_basis).toBe(BASIS.ACTUAL);
    }
  });

  it('⚠⚠ a NEBRASKA MUNICIPALITY closes on SEPTEMBER 30, not June 30', () => {
    // ⛔ § 16-701 and § 17-701 put cities and villages on OCTOBER; counties and
    // townships run July. The county loader's 7 would date every one of these
    // rows three months wrong, and `source_date` is what the out-of-period
    // gate reads.
    const args = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    expect(args.p_fiscal_year_start_month).toBe(10);
    expect(args.p_source_date).toBe('2013-09-30');
  });

  it('⭐ the data_source carries the document and the basis', () => {
    const w = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    expect(w.p_data_source_name).toMatch(/Municipal Waiver Filing \(basis not stated\)$/);
    expect(DATA_SOURCE_NAMES).toContain(w.p_data_source_name);
  });

  it('⚠ the published total is the reader\'s figure, and the row count matches the tree', () => {
    const built = operatingTreeFor(WAIVER);
    const args = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'operating', built });
    expect(args.p_total).toBe(245_389.31);
    expect(args.p_row_count).toBe(built.tree.length);
    expect(args.p_tree).toBe(built.tree);
    expect(args.p_source_url).toBe(WAIVER.url);
  });
});

describe('the never-overwrite guard', () => {
  const stub = (rows) => ({
    schema: () => ({
      from: () => ({
        select: () => ({
          eq: function eq() { return this; },
          limit: () => Promise.resolve({ data: rows, error: null }),
        }),
      }),
    }),
  });

  it('⚠ another publisher\'s row is a CONFLICT — the RPC would keep its stale label', () => {
    return findConflictingBudget(stub([{ id: 'b1', data_source: 'Some Other Publisher' }]),
      'm', 2013, 'revenue').then((c) => {
      expect(c).not.toBeNull();
      expect(c.data_source).toBe('Some Other Publisher');
    });
  });

  it('⭐⭐ ALL FIVE of our own families count as ours, including "basis not stated"', () => {
    // ⛔ A name the loader can write but the guard does not recognise makes our
    // OWN earlier row look like someone else's, and the family skips forever.
    // The waiver-with-no-basis family is the one most likely to be forgotten,
    // because it is the only label that names no basis at all.
    return Promise.all(DATA_SOURCE_NAMES.map((data_source) =>
      findConflictingBudget(stub([{ id: 'b1', data_source }]), 'm', 2013, 'revenue')
        .then((c) => expect(c, data_source).toBeNull())));
  });

  it('⚠ an empty slot is not a conflict', () => {
    return findConflictingBudget(stub([]), 'm', 2013, 'revenue')
      .then((c) => expect(c).toBeNull());
  });

  it('⛔ a lookup failure THROWS rather than reading as "no conflict"', () => {
    const broken = { schema: () => ({ from: () => ({ select: () => ({
      eq: function eq() { return this; },
      limit: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
    }) }) }) };
    return expect(findConflictingBudget(broken, 'm', 2013, 'revenue')).rejects.toThrow(/boom/);
  });
});

describe('⚠ identity — this loader is municipalities only', () => {
  it('⭐ resolves a real village from the committed roster', () => {
    const e = rosterEntryFor(WAIVER);
    expect(e).not.toBeNull();
    expect(e.name).toBe('Abie');
    expect(e.entityType).toBe('village');
  });

  it('⭐ and a real city', () => {
    expect(rosterEntryFor({ name: 'Ainsworth', county: 'Brown County' }).entityType).toBe('city');
  });

  it('⛔⛔ a COUNTY key does not resolve here — the subtype is part of the identity', () => {
    // ⚠ The county roster entries exist, under `NE-APA-Counties-…`. This
    // loader builds `NE-APA-Cities and Villages-…`, so a county cannot be
    // reached by it even by accident.
    expect(rosterEntryFor({ name: 'Adams County', county: 'Adams County' })).toBeNull();
  });

  it('⚠ an unknown government returns null rather than inventing one', () => {
    expect(rosterEntryFor({ name: 'Nowhere', county: 'Nope County' })).toBeNull();
  });
});

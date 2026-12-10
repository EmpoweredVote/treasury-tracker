import { describe, it, expect } from 'vitest';
import {
  readerFor, scopeFor, municipalRow, MUNICIPAL_AUDIT_SCOPE,
} from '../scripts/sweepNeMunicipalFy2012.mjs';
import { WAIVER_FORM_SCOPE } from '../scripts/lib/neWaiverForm.mjs';
import { COUNTY_TOTAL_FLOOR_CENTS, MUNICIPAL_TOTAL_FLOOR_CENTS }
  from '../scripts/lib/neAuditStatement.mjs';

describe('⛔⛔ the filing type picks the reader, and an unknown one REFUSES', () => {
  it('routes Waiver to the form reader and Audit to the statement reader', () => {
    expect(readerFor('Waiver').name).toBe('waiver');
    expect(readerFor('Audit').name).toBe('audit');
  });

  it('⛔⛔ refuses a filing type it does not know rather than defaulting', () => {
    // ⚠ A default would send a waiver form to the statement reader, which
    // produces NO_TOTALS — a SILENT loss dressed as an unreadable document.
    // That is exactly how 3,374 waiver filings read 0% for a month.
    for (const t of ['', null, undefined, 'Attestation', 'audit', 'WAIVER']) {
      expect(() => readerFor(t), JSON.stringify(t)).toThrow(/filing type/i);
    }
  });
});

describe('⛔⛔⛔ the two halves of this corpus do NOT share a fund scope', () => {
  it('a waiver is ALL FUNDS and a municipal audit is GOVERNMENTAL FUNDS', () => {
    // ⭐ This is the trap that makes a per-FAMILY scope wrong. The APA's waiver
    // form is titled "STATEMENT OF CASH RECEIPTS AND DISBURSEMENTS - ALL FUNDS"
    // and its columns include ENTERPRISE; a municipal audit publishes the same
    // governmental-funds statement a county does. Summing or charting the two
    // as one series would mix an electric utility into a general fund.
    expect(scopeFor('Waiver')).toBe(WAIVER_FORM_SCOPE);
    expect(scopeFor('Waiver')).toBe('all_funds');
    expect(scopeFor('Audit')).toBe(MUNICIPAL_AUDIT_SCOPE);
    expect(scopeFor('Audit')).toBe('total_governmental');
    expect(scopeFor('Waiver')).not.toBe(scopeFor('Audit'));
  });

  it('⛔ and refuses to name a scope for a filing type it does not know', () => {
    expect(() => scopeFor('Attestation')).toThrow(/filing type/i);
  });
});

describe('municipalRow normalises both readers into one census row', () => {
  const pointer = {
    name: 'Abie', county: 'Butler County', fiscalYear: 2013,
    filingType: 'Waiver', reportUrl: 'https://auditors.nebraska.gov/x/Abie_FY2013.pdf',
  };

  it('⭐ carries the scope on the ROW, because it varies inside this corpus', () => {
    const row = municipalRow({
      status: 'OK', receipts: 25050793, disbursements: 24538931,
      beginning: 10675218, ending: 11187080, fundScope: 'all_funds',
      accountingBasis: 'cash', declaredBasis: 'CASH', flags: [], formPage: 3,
      arithmetic: { ranCount: 2, anyFailed: false },
    }, pointer);
    expect(row.fundScope).toBe('all_funds');
    expect(row.filingType).toBe('Waiver');
    expect(row.statementPage).toBe(3);
  });

  it('⭐⭐ a waiver\'s revenue IS its Total Receipts — there is no second route', () => {
    // ⚠ The county reader adds `other financing` to receipts. The waiver form
    // has no such section: line 21 sums lines 4 THROUGH 20, so transfers are
    // already INSIDE the headline. Adding anything would double-count.
    const row = municipalRow({
      status: 'OK', receipts: 25050793, disbursements: 24538931,
      fundScope: 'all_funds', flags: [], arithmetic: { ranCount: 2, anyFailed: false },
      transfersIn: 2112872,
    }, pointer);
    expect(row.revenue).toBe(25050793);
    expect(row.transfersIn).toBe(2112872);
  });

  it('⚠ a reading that produced no figure keeps its status and carries no revenue', () => {
    const row = municipalRow(
      { status: 'NO_TOTALS', reason: 'Exhibit A page not found' }, pointer);
    expect(row.status).toBe('NO_TOTALS');
    expect(row.revenue ?? null).toBeNull();
    expect(row.reason).toMatch(/Exhibit A/);
    // ⚠ The pointer's own facts survive a failed read, so the census stays a
    // census — every document accounted for, not just the ones that worked.
    expect(row.name).toBe('Abie');
    expect(row.fy).toBe(2013);
    expect(row.url).toMatch(/Abie_FY2013/);
  });
});

describe('⛔⛔ the municipal sweep must not hand its villages a COUNTY floor', () => {
  it('⭐⭐ the audit reader is given the MUNICIPAL floor, explicitly', () => {
    // ⛔⛔ THIS IS THE DEFECT THE FIRST SWEEP SHIPPED WITH. `readAuditPdf`
    // defaults `floorCents` to the county's $100,000, and this sweep said
    // nothing — so 87 municipal readings were refused by a number derived over
    // counties. Measured against the APA's own published figures, that floor
    // sits above 1,500 of 5,837 real municipal years.
    expect(readerFor('Audit').opts.floorCents).toBe(MUNICIPAL_TOTAL_FLOOR_CENTS);
    expect(readerFor('Audit').opts.floorCents).not.toBe(COUNTY_TOTAL_FLOOR_CENTS);
  });

  it('⚠ the waiver reader is NOT given one — it does not take a floor', () => {
    // The waiver form is a different document with a different reader. Passing
    // it a county's constant would be the same mistake wearing a new name.
    expect(readerFor('Waiver').opts ?? {}).not.toHaveProperty('floorCents');
  });
});

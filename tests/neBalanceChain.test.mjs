/**
 * The cross-year balance chain — the only witness this corpus has from
 * OUTSIDE a single document.
 *
 * ⚠⚠ The assertions that matter here are the ones about what the chain
 * REFUSES to do. It exists to supply one missing piece of evidence; every way
 * it could instead paper over evidence that failed, or condemn a county on the
 * strength of a different county's document, is a test.
 *
 * ⚠ Every figure is a REAL reading taken from the FY2012+ county sweep
 * (scripts/data/neAuditFy2012Readings.json), not an invented shape.
 */
import { describe, it, expect } from 'vitest';
import {
  balanceChain, balancesConfirmedBy, applyChainCorroboration, chainSummary,
} from '../scripts/lib/neBalanceChain.mjs';

/** The derived-from-balances route — the only one the chain may speak to. */
const BALANCE_ROUTE = 'other financing derived from the fund balances, '
  + 'uncorroborated within this document';

const clean = { ranCount: 5, anyFailed: false };
const failed = { ranCount: 4, anyFailed: true };

/** Morrill County, as the sweep read it: FY2016 opens where FY2015 closed. */
const MORRILL = [
  { name: 'Morrill County', fy: 2015, status: 'UNCORROBORATED', beginning: 310373200,
    ending: 324061400, revenueBy: BALANCE_ROUTE, arithmetic: clean },
  { name: 'Morrill County', fy: 2016, status: 'OK', beginning: 324061400,
    ending: 308882700, revenueBy: 'the statement\'s own other-financing subtotal is nought',
    corroborated: true, arithmetic: clean },
];

describe('⭐ the chain links a filing to the one before it', () => {
  it('agrees where this year opens on last year\'s close', () => {
    const chain = balanceChain(MORRILL);
    expect(chain.get('Morrill County|2016').agrees).toBe(true);
    expect(chain.get('Morrill County|2016').priorFy).toBe(2015);
  });

  it('⚠ reports `null`, NOT false, where there is nothing to compare', () => {
    // No FY2014 filing at all, so FY2015 has no predecessor.
    expect(balanceChain(MORRILL).get('Morrill County|2015').agrees).toBeNull();
    // A balance this reader could not take is an ABSENCE of evidence, and must
    // not be allowed to look like a disagreement between two documents.
    const noEnd = [{ ...MORRILL[0], ending: null }, MORRILL[1]];
    expect(balanceChain(noEnd).get('Morrill County|2016').agrees).toBeNull();
  });

  it('⛔ a real disagreement is recorded with its delta, and refutes nothing', () => {
    const rows = [MORRILL[0], { ...MORRILL[1], beginning: 324061300 }];
    const link = balanceChain(rows).get('Morrill County|2016');
    expect(link.agrees).toBe(false);
    expect(link.delta).toBe(-100);
  });

  it('⚠ one cent apart is a disagreement — the chain never rounds a break away', () => {
    const rows = [MORRILL[0], { ...MORRILL[1], beginning: MORRILL[0].ending + 1 }];
    expect(balanceChain(rows).get('Morrill County|2016').agrees).toBe(false);
  });

  it('never crosses county lines', () => {
    const rows = [MORRILL[0], { ...MORRILL[1], name: 'Banner County' }];
    expect(balanceChain(rows).get('Banner County|2016').agrees).toBeNull();
  });

  it('counts what it can and cannot speak to', () => {
    expect(chainSummary(balanceChain(MORRILL)))
      .toEqual({ agree: 1, differ: 0, silent: 1, total: 2 });
  });
});

describe('⭐ either neighbour is a second document', () => {
  it('a FOLLOWING filing confirms a year that has no predecessor', () => {
    const { confirmed, reasons } = balancesConfirmedBy(balanceChain(MORRILL),
      'Morrill County', 2015);
    expect(confirmed).toBe(true);
    expect(reasons[0]).toMatch(/FY2016 filing opens on this one's closing balance/);
  });

  it('and a PRECEDING one confirms a year that has no successor', () => {
    const { confirmed, reasons } = balancesConfirmedBy(balanceChain(MORRILL),
      'Morrill County', 2016);
    expect(confirmed).toBe(true);
    expect(reasons[0]).toMatch(/opening balance matches the FY2015 filing/);
  });

  it('a county with no neighbour at all is unconfirmed, not refuted', () => {
    expect(balancesConfirmedBy(balanceChain([MORRILL[0]]), 'Morrill County', 2015).confirmed)
      .toBe(false);
  });
});

describe('⭐⭐ applying the witness', () => {
  it('upgrades the balance route when an outside filing confirms the balances', () => {
    const out = applyChainCorroboration(MORRILL);
    const fy15 = out.find((r) => r.fy === 2015);
    expect(fy15.status).toBe('OK');
    expect(fy15.corroborated).toBe(true);
    expect(fy15.corroboratedByChain).toBe(true);
    expect(fy15.revenueBy).toMatch(/FY2016 filing opens/);
  });

  it('⛔⛔ touches ONLY the balance route — nothing else is the chain\'s business', () => {
    const rows = [
      { ...MORRILL[0], revenueBy: 'other financing subtotal read, but nothing on the page tests it' },
      MORRILL[1],
    ];
    expect(applyChainCorroboration(rows).find((r) => r.fy === 2015).status)
      .toBe('UNCORROBORATED');
  });

  it('⛔⛔⛔ REFUSES a row whose own arithmetic FAILED — Banner FY2024/FY2025', () => {
    // The real case. Banner's fund balances do not roll forward inside its own
    // statement, and the chain was answering "but next year opens where this
    // one closes" — an outside agreement cannot settle an internal
    // contradiction.
    const banner = [
      { name: 'Banner County', fy: 2024, status: 'UNCORROBORATED', beginning: 149227600,
        ending: 173992200, revenueBy: BALANCE_ROUTE, arithmetic: failed },
      { name: 'Banner County', fy: 2025, status: 'UNCORROBORATED', beginning: 173992200,
        ending: 205093400, revenueBy: BALANCE_ROUTE, arithmetic: failed },
    ];
    // The balances DO agree across the two filings …
    expect(balanceChain(banner).get('Banner County|2025').agrees).toBe(true);
    // … and neither row may be published on the strength of it.
    for (const r of applyChainCorroboration(banner)) {
      expect(r.status).toBe('UNCORROBORATED');
      expect(r.corroboratedByChain).toBeUndefined();
    }
  });

  it('⚠ and refuses a row carrying NO arithmetic — unchecked is not the same as sound', () => {
    const rows = [{ ...MORRILL[0], arithmetic: null }, MORRILL[1]];
    expect(applyChainCorroboration(rows).find((r) => r.fy === 2015).status)
      .toBe('UNCORROBORATED');
    const missing = [{ ...MORRILL[0], arithmetic: undefined }, MORRILL[1]];
    expect(applyChainCorroboration(missing).find((r) => r.fy === 2015).status)
      .toBe('UNCORROBORATED');
  });

  it('⛔ refuses a row whose balances this reader could not take', () => {
    const rows = [{ ...MORRILL[0], beginning: null }, MORRILL[1]];
    expect(applyChainCorroboration(rows).find((r) => r.fy === 2015).status)
      .toBe('UNCORROBORATED');
  });

  it('⛔ a BREAK in the chain withholds evidence; it never downgrades a good row', () => {
    const rows = [MORRILL[0], { ...MORRILL[1], beginning: 1 }];
    const out = applyChainCorroboration(rows);
    expect(out.find((r) => r.fy === 2015).status).toBe('UNCORROBORATED');
    // FY2016 passed on its OWN arithmetic and stays exactly as it was.
    expect(out.find((r) => r.fy === 2016).status).toBe('OK');
  });

  it('mutates nothing', () => {
    const before = JSON.stringify(MORRILL);
    applyChainCorroboration(MORRILL);
    expect(JSON.stringify(MORRILL)).toBe(before);
  });
});

// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FederalContext, FederalAnnualSummaryRow, FederalContextMetric } from '../../types/budget';

/**
 * ⛔⛔ THE PANEL THAT EXPLAINED A YEAR NOBODY HAD SELECTED.
 *
 * `MethodologyPanel` read `annual_summary[annual_summary.length - 1]` — the
 * last row of an array the API serves in ASCENDING fiscal-year order, so always
 * the newest year TT holds. Phase 50 made `FederalLanding` period-aware and
 * left this component behind, so a reader on FY2015 got a page keyed to FY2015
 * and a box headed "How to read these numbers" quoting FY2026's total.
 *
 * ⚠⚠ NOTHING COULD HAVE CAUGHT IT, which is why this file exists. There was no
 * test for this component at all, and the defect is invisible to every data
 * gate in the repo: the figure it printed was real, correctly computed, and
 * correctly sourced — just attached to the wrong year. Only rendering it at two
 * different selected years and comparing can see that.
 *
 * ⚠ jsdom does NO LAYOUT. This asserts text and presence, never geometry.
 */

const loadFederalContext = vi.hoisted(() => vi.fn());
vi.mock('../../data/dataLoader', () => ({ loadFederalContext }));
vi.mock('./SourceChip', () => ({
  default: ({ sourceName }: { sourceName: string }) =>
    createElement('span', { 'data-chip': sourceName }, sourceName),
}));

const row = (fiscal_year: number, outlays: number): FederalAnnualSummaryRow => ({
  fiscal_year,
  receipts: outlays - 1e12,
  outlays,
  surplus_or_deficit: -1e12,
  mandatory: null,
  discretionary_defense: null,
  discretionary_nondefense: null,
  net_interest: null,
  source_name: `mts_fy${fiscal_year}`,
  source_url: `https://example.gov/fy${fiscal_year}`,
  source_date: `${fiscal_year}-09-30`,
});

const metric = (value: number): FederalContextMetric => ({
  value,
  as_of_date: '2026-09-30',
  label: 'disclosure',
  source_name: 'mts',
  source_url: 'https://example.gov/m',
  source_date: '2026-09-30',
});

/**
 * ⭐ ASCENDING, like the real payload. Measured 2026-12-29: the live API serves
 * 65 rows, FY1962 first and FY2026 last. A fixture in the other order would
 * make the old bug look like correct behaviour.
 */
const context = (): FederalContext => ({
  annual_summary: [row(1970, 1.0e11), row(2015, 3.7e12), row(2026, 7.011e12)],
  metrics: {
    // FY2015 and FY2026 carry disclosures; FY1970 carries none, as in the real
    // payload, where the earliest `_fy` disclosure metric is FY1976.
    excluded_function_a_fy2015: metric(-2.0e11),
    agency_offsets_b_fy2015: metric(-1.0e11),
    excluded_function_a_fy2026: metric(-5.0e11),
    agency_offsets_b_fy2026: metric(-3.0e11),
  },
  source_display_names: { mts_fy2015: 'MTS FY2015', mts_fy2026: 'MTS FY2026' },
});

describe('MethodologyPanel describes the SELECTED period', () => {
  let host: HTMLDivElement;
  let root: Root;
  let Panel: React.ComponentType<{ fiscalYear: number; periodLabel: string | null; isCurrent: boolean }>;

  beforeEach(async () => {
    loadFederalContext.mockReset();
    loadFederalContext.mockResolvedValue(context());
    Panel = (await import('./MethodologyPanel')).default;
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  /** Render, wait for the context promise, then open the disclosure. */
  const render = async (props: { fiscalYear: number; periodLabel?: string | null; isCurrent?: boolean }) => {
    await act(async () => {
      root.render(createElement(Panel, {
        fiscalYear: props.fiscalYear,
        periodLabel: props.periodLabel ?? null,
        isCurrent: props.isCurrent ?? false,
      }));
    });
    const button = host.querySelector('button');
    await act(async () => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    return host.textContent ?? '';
  };

  it('⛔ quotes the SELECTED year, not the newest row in the array', async () => {
    const text = await render({ fiscalYear: 2015 });
    expect(text).toContain('The official FY2015 total is');
    // The exact shape of the old bug: FY2026 is last in the array.
    expect(text).not.toContain('FY2026');
  });

  it('still quotes the newest year when the newest year is the one selected', async () => {
    const text = await render({ fiscalYear: 2026, isCurrent: true });
    expect(text).toContain('The official FY2026 total is');
    expect(text).not.toContain('FY2015');
  });

  it('⭐ the two renders disagree — which is the whole proof the panel is year-aware', async () => {
    const at2015 = await render({ fiscalYear: 2015 });
    await act(async () => root.unmount());
    host.remove();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const at2026 = await render({ fiscalYear: 2026 });
    expect(at2015).not.toBe(at2026);
  });

  it('cites the SELECTED year’s own source row', async () => {
    await render({ fiscalYear: 2015 });
    expect(host.querySelector('[data-chip]')?.getAttribute('data-chip')).toBe('MTS FY2015');
  });

  it('⛔ HIDES the disclosure section for a year with no disclosure metrics — never "$0.0B"', async () => {
    // FY1970 is before the earliest `_fy` metric. Summing an empty filter gives
    // 0, so keying to the selected year WITHOUT this guard would have replaced
    // one wrong figure with a fabricated one.
    const text = await render({ fiscalYear: 1970 });
    expect(text).not.toContain('Why the spending visual totals more');
    expect(text).not.toContain('$0.0B');
    // The year-independent prose still renders — the panel is not blanked.
    expect(text).toContain('What we count');
    expect(text).toContain('How deep the data goes');
  });

  it('⛔ shows no figures and no citation for the Transition Quarter, which has no summary row', async () => {
    const text = await render({ fiscalYear: 1976, periodLabel: 'FY1976 Transition Quarter' });
    expect(text).not.toContain('The official FY');
    expect(host.querySelector('[data-chip]')).toBeNull();
    expect(text).toContain('What we count');
  });

  it('⚠ explains the "this year so far" strip only when that strip is on screen', async () => {
    const historical = await render({ fiscalYear: 2015, isCurrent: false });
    expect(historical).not.toContain('Partial year');
    await act(async () => root.unmount());
    host.remove();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const current = await render({ fiscalYear: 2026, isCurrent: true });
    expect(current).toContain('Partial year');
  });
});

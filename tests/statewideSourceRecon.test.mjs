import { describe, it, expect } from 'vitest';

import { STATE_SOURCE_RECON, BULK_STATES, reconFor } from '../scripts/data/statewideSourceRecon.mjs';

/**
 * This registry exists so the next recon starts from evidence instead of a
 * cold survey — the same reason the Ohio outage entry records its Archive
 * negative. These guard the properties that make it trustworthy rather than
 * merely present.
 */

const VERDICTS = new Set(['loaded', 'bulk_file', 'bulk_api', 'partial_bulk',
  'per_entity_app', 'pdf_only', 'no_central', 'unprobed']);

describe('the recon registry is well formed', () => {
  it('covers all 50 states plus DC, exactly once each', () => {
    const states = STATE_SOURCE_RECON.map((s) => s.state);
    expect(new Set(states).size, 'a state is listed twice').toBe(states.length);
    expect(states).toHaveLength(51);
  });

  it('uses only the declared verdict vocabulary', () => {
    for (const s of STATE_SOURCE_RECON) {
      expect(VERDICTS.has(s.verdict), `${s.state}: unknown verdict "${s.verdict}"`).toBe(true);
    }
  });

  /**
   * ⚠ `probed` is the date a PERSON confirmed it. A verdict without one is
   * inherited belief — allowed for `loaded` (the load IS the evidence) and for
   * `unprobed` (that is the point), but a NEGATIVE verdict about a publisher
   * is a claim, and a claim needs a date.
   */
  it('dates every verdict that makes a claim about a publisher', () => {
    const undated = STATE_SOURCE_RECON.filter(
      (s) => !['loaded', 'unprobed'].includes(s.verdict) && !s.probed && !s.note,
    );
    expect(undated.map((s) => s.state), 'a negative verdict with neither a date nor a note').toEqual([]);
  });

  it('⛔ never records a bulk verdict without somewhere to get the bulk', () => {
    // A "bulk" claim with no URL cannot be acted on and cannot be checked.
    for (const s of BULK_STATES) {
      expect(s.url, `${s.state} is ${s.verdict} but names no url`).toMatch(/^https:\/\//);
      expect(s.probed, `${s.state} is ${s.verdict} but was never dated`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('⚠ names no agency for an unprobed state', () => {
    // Guessing an agency is how the first pass of this recon spent ten fetches
    // on 404s. An unprobed entry must start the next person clean.
    const guessed = STATE_SOURCE_RECON.filter((s) => s.verdict === 'unprobed' && s.agency);
    expect(guessed.map((s) => s.state)).toEqual([]);
  });
});

describe('what the registry currently says', () => {
  it('finds Connecticut as a bulk API with real figures behind it', () => {
    const ct = reconFor('ct');
    expect(ct.verdict).toBe('bulk_api');
    expect(ct.url).toContain('data.ct.gov');
    expect(ct.note).toMatch(/total_expenditures/);
  });

  it('keeps Illinois OUT of the bulk list despite its 9,200 filings', () => {
    // The trap this whole registry exists to record: a large mandatory
    // collection is not a bulk file.
    const il = reconFor('IL');
    expect(il.verdict).toBe('per_entity_app');
    expect(BULK_STATES.map((s) => s.state)).not.toContain('IL');
  });

  it('reports every loaded state as loaded', () => {
    for (const s of ['CA', 'FL', 'GA', 'IA', 'IN', 'MA', 'MI', 'MN', 'NY', 'OH', 'PA', 'UT', 'VA', 'HI', 'SC']) {
      expect(reconFor(s)?.verdict, s).toBe('loaded');
    }
  });

  it('returns null for something that is not a state', () => {
    expect(reconFor('ZZ')).toBeNull();
  });
});

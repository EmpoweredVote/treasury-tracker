import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STATE_SOURCE_RECON, BULK_STATES, UNFINISHED_STATES, reconFor,
} from '../scripts/data/statewideSourceRecon.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * This registry exists so the next recon starts from evidence instead of a
 * cold survey. These guard the properties that make it trustworthy rather than
 * merely present.
 */

const VERDICTS = new Set(['loaded_statewide', 'loaded_partial', 'bulk_file', 'bulk_api',
  'partial_bulk', 'per_entity_app', 'pdf_only', 'no_central', 'not_applicable', 'unprobed']);

const US = ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT '
  + 'NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');

describe('the recon registry is well formed', () => {
  it('covers all 50 states plus DC, exactly once each', () => {
    const states = STATE_SOURCE_RECON.map((s) => s.state);
    expect(new Set(states).size, 'a state is listed twice').toBe(states.length);
    expect([...states].sort()).toEqual([...US].sort());
  });

  it('uses only the declared verdict vocabulary', () => {
    for (const s of STATE_SOURCE_RECON) {
      expect(VERDICTS.has(s.verdict), `${s.state}: unknown verdict "${s.verdict}"`).toBe(true);
    }
  });

  /**
   * ⚠ `probed` is the date a PERSON confirmed it. A verdict without one is
   * inherited belief — fine for a loaded state (the load IS the evidence), but
   * a claim ABOUT A PUBLISHER needs a date or an explicit note saying where it
   * came from.
   */
  it('dates every verdict that makes a claim about a publisher', () => {
    const undated = STATE_SOURCE_RECON.filter(
      (s) => !s.verdict.startsWith('loaded') && s.verdict !== 'not_applicable'
        && !s.probed && !s.note,
    );
    expect(undated.map((s) => s.state)).toEqual([]);
  });

  it('⛔ never records a bulk verdict without somewhere to get the bulk', () => {
    for (const s of BULK_STATES) {
      expect(s.url, `${s.state} is ${s.verdict} but names no url`).toMatch(/^https:\/\//);
      expect(s.probed, `${s.state} is ${s.verdict} but was never dated`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('leaves nothing unprobed', () => {
    expect(STATE_SOURCE_RECON.filter((s) => s.verdict === 'unprobed').map((s) => s.state)).toEqual([]);
  });
});

/**
 * ⚠⚠ THE CORRECTION THIS FILE EXISTS TO HOLD. The first draft marked 15 states
 * "loaded" — conflating "the state is done" with "we onboarded a few cities by
 * hand months ago". Utah had 15 entities of roughly 280.
 */
describe('loaded does not mean finished', () => {
  it('separates a statewide load from a handful of entities', () => {
    expect(UNFINISHED_STATES.map((s) => s.state).sort()).toEqual(['SC', 'UT']);
    for (const s of UNFINISHED_STATES) {
      expect(s.verdict).toBe('loaded_partial');
      expect(s.note, `${s.state} must say WHY it is not finished`).toMatch(/\S/);
    }
  });

  it('records how few entities each unfinished state actually has', () => {
    for (const s of UNFINISHED_STATES) {
      expect(typeof s.entities, `${s.state} must carry a measured entity count`).toBe('number');
    }
  });

  it('⚠ keeps Utah out of the finished set despite a statewide SOURCE', () => {
    // The source is a public BigQuery table covering the state. The gap is
    // work not done, not data unavailable — and that is exactly the confusion
    // the two verdicts separate.
    expect(reconFor('UT').verdict).toBe('loaded_partial');
    expect(reconFor('UT').entities).toBeLessThan(50);
  });
});

describe('what the registry currently says', () => {
  it('⭐ records Wisconsin as LOADED — it was bulk_file for about six hours', () => {
    // This assertion read `bulk_file` with "only 2 entities are loaded" when the
    // registry was written on 2026-12-03. The sweep landed the same day (#440),
    // which is the point: ⚠⚠ A RECON VERDICT IS A MEASUREMENT WITH A DATE, and
    // the one entry most likely to go stale is the one the registry recommends
    // acting on. Merging it unchanged would have pointed the next reader at
    // finished work.
    const wi = reconFor('wi');
    expect(wi.verdict).toBe('loaded_statewide');
    expect(wi.entities).toBe(679);
    expect(wi.url).toMatch(/revenue\.wi\.gov/);
    // ⛔ The towns are the live question and must stay visible in the registry.
    expect(wi.note).toMatch(/TOWNS/);
  });

  it('⭐⭐ no state advertised as an unclaimed bulk win already has a loader', () => {
    // ⚠⚠ MISTAKE 1 IN THIS FILE'S OWN HEADER, MECHANISED. Wisconsin was written
    // off from a web search while scripts/loadWICMREB.js sat in the repo with
    // the bulk URL in its header and an --all flag.
    //
    // ⚠ An earlier version of this test asserted that no BULK_STATES entry is
    // `loaded_statewide`. That is VACUOUS — BULK_STATES is derived by filtering
    // on exactly that field, so it can never contain one. A guard computed from
    // the thing it checks cannot fail. This reads the FILESYSTEM instead, which
    // is the independent witness the lesson is about.
    const dir = path.join(ROOT, 'scripts');
    const files = readdirSync(dir).filter((f) => /^(load|seed|build).*\.(js|mjs)$/.test(f));
    for (const s of BULK_STATES) {
      const hits = files.filter((f) => new RegExp(`^(load|seed|build)[A-Z][a-z]*${s.state}[A-Z_]`).test(f)
        || new RegExp(`^(load|seed|build)${s.state}[A-Z_]`).test(f));
      expect(hits, `${s.state} is listed as an untaken bulk source, but ${hits.join(', ')} `
        + 'already exists — ask the repo before the web.').toEqual([]);
    }
  });

  it('finds Connecticut as a bulk API with real figures behind it', () => {
    const ct = reconFor('CT');
    expect(ct.verdict).toBe('bulk_api');
    expect(ct.url).toContain('data.ct.gov');
    expect(ct.note).toMatch(/total_expenditures/);
  });

  it('keeps Illinois OUT of the bulk list despite its 9,200 filings', () => {
    // The trap this registry exists to record: a large mandatory collection is
    // not a bulk file.
    expect(reconFor('IL').verdict).toBe('per_entity_app');
    expect(BULK_STATES.map((s) => s.state)).not.toContain('IL');
  });

  it('reports every genuinely statewide load as such', () => {
    for (const s of ['CA', 'FL', 'GA', 'IA', 'IN', 'MA', 'MI', 'MN', 'NY', 'OH', 'PA', 'VA', 'HI']) {
      expect(reconFor(s)?.verdict, s).toBe('loaded_statewide');
    }
  });

  it('returns null for something that is not a state', () => {
    expect(reconFor('ZZ')).toBeNull();
  });
});

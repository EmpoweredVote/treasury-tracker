/**
 * Guards on the geoid-keyed population backfill. The ones that matter prove it
 * REFUSES: a population written over a publisher's figure, or derived from the
 * wrong Census summary level, is wrong in a way no total would reveal.
 */
import { describe, it, expect } from 'vitest';
import {
  subcountyPopulations, countyPopulations, planPopulations, VINTAGE, POP_FIELD, STATE_FIPS,
} from '../scripts/backfillPopulations.mjs';

const row = (SUMLEV, STATE, COUNTY, PLACE, COUSUB, NAME, pop) => ({
  SUMLEV, STATE, COUNTY, PLACE, COUSUB, NAME, [POP_FIELD]: String(pop),
});

describe('⚠⚠ only whole governments, never their parts', () => {
  it('reads SUMLEV 162 places and 061 subdivisions, and NOTHING else', () => {
    const rows = [
      row('162', '19', '000', '21000', '00000', 'Des Moines city', 213096),
      row('061', '36', '053', '00000', '42422', 'Lincoln town', 1900),
      // 157 and 071 repeat a government once per county it spans. Admitting
      // either overwrites the whole place with one of its parts.
      row('157', '19', '043', '48000', '00000', 'McGregor city (pt.)', 400),
      row('071', '36', '053', '00000', '42422', 'Lincoln town (pt.)', 900),
      row('050', '36', '053', '00000', '00000', 'Madison County', 68000),
    ];
    const m = subcountyPopulations(rows);
    expect(m.size).toBe(2);
    expect(m.get('1921000')).toBe(213096);
    expect(m.get('3605342422')).toBe(1900);
    expect(m.get('1948000')).toBeUndefined();
  });

  it('builds county geoids from the national file at SUMLEV 050 only', () => {
    const m = countyPopulations([
      row('050', '36', '103', '00000', '00000', 'Suffolk County', 1535909),
      row('040', '36', '000', '00000', '00000', 'New York', 19800000),
    ]);
    expect(m.get('36103')).toBe(1535909);
    expect(m.size).toBe(1);
  });
});

describe("⚠⚠ a publisher's population is never overwritten", () => {
  const byGeoid = new Map([['5500100', 9999]]);

  it('keeps a non-zero figure — Wisconsin publishes its own', () => {
    // WI populations are DOA estimates printed by DOR in the CMREB workbook.
    // Replacing them would silently restate figures a reader can download.
    const { updates, kept } = planPopulations(
      [{ id: 'a', name: 'Abbotsford', population: 2310, geoid: '5500100' }], byGeoid);
    expect(updates).toEqual([]);
    expect(kept).toHaveLength(1);
  });

  it('--refresh overrides, but only when asked', () => {
    const { updates } = planPopulations(
      [{ id: 'a', name: 'Abbotsford', population: 2310, geoid: '5500100' }],
      byGeoid, { refresh: true });
    expect(updates[0].newPopulation).toBe(9999);
  });

  it('fills a zero and a null alike', () => {
    const { updates } = planPopulations([
      { id: 'a', name: 'Zero', population: 0, geoid: '5500100' },
      { id: 'b', name: 'Null', population: null, geoid: '5500100' },
    ], byGeoid);
    expect(updates).toHaveLength(2);
  });
});

describe('⚠ what it declines to guess', () => {
  const byGeoid = new Map([['3600106211', 2693], ['3699999999', 0]]);

  it('skips an entity with no geoid — NY school districts have none', () => {
    // 717 NY school districts are not places, subdivisions or counties, so the
    // PEP has no record of them. That is a correct absence, not a gap to fill.
    const { updates, skipped } = planPopulations(
      [{ id: 'a', name: 'Argyle Central School District', population: 0, geoid: null }], byGeoid);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toBe('no geoid');
  });

  it('⭐ skips a geoid the vintage does not name — a DISSOLVED government', () => {
    // 29 NY villages (Altmar, Forestville, Herrings) appear in the 2009 and
    // 2013 vintages and are gone by 2019. A current vintage cannot name them,
    // and inventing a figure would claim a government still exists.
    const { updates, skipped } = planPopulations(
      [{ id: 'a', name: 'Altmar', population: 0, geoid: '3600199999' }], byGeoid);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toMatch(new RegExp(`not in the ${VINTAGE} vintage`));
  });

  it('⚠ does NOT write a Census zero — that stamps a year without a measurement', () => {
    const { updates, skipped } = planPopulations(
      [{ id: 'a', name: 'Empty', population: 0, geoid: '3699999999' }], byGeoid);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toMatch(/Census reports 0/);
  });

  it('writes nothing when the figure already matches', () => {
    const { updates, kept } = planPopulations(
      [{ id: 'a', name: 'Berne', population: 2693, geoid: '3600106211' }], byGeoid, { refresh: true });
    expect(updates).toEqual([]);
    expect(kept).toHaveLength(1);
  });
});

describe('state FIPS', () => {
  it('covers all 50 states and DC, and maps the ones in play', () => {
    expect(Object.keys(STATE_FIPS)).toHaveLength(51);
    expect(STATE_FIPS.NY).toBe('36');
    expect(STATE_FIPS.IA).toBe('19');
    expect(STATE_FIPS.WI).toBe('55');
  });

  it('declares the vintage it is writing', () => {
    expect(VINTAGE).toBe(2024);
    expect(POP_FIELD).toBe('POPESTIMATE2024');
  });
});

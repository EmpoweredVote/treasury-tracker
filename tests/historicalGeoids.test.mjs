/**
 * Guards on the vintage-ladder backfill for DISSOLVED governments.
 *
 * ⚠⚠ The first test is the one that matters. An earlier version of
 * `indexVintage` merged SUMLEV 162 and 061 under one name key, so the
 * dissolved VILLAGE of Lyons matched the surviving TOWN of Lyons and would
 * have been written with the town's geoid and its 5,407 residents. Two
 * different governments, conflated, with every column looking plausible.
 */
import { describe, it, expect } from 'vitest';
import {
  indexVintage, planHistorical, bareName, latestPopField, LADDER, SUMLEV_FOR_TYPE,
} from '../scripts/backfillHistoricalGeoids.mjs';
import { BASIS, HISTORICAL_BASIS } from '../scripts/lib/geoid.mjs';

/** A village and a town that share a name — the real New York shape. */
const LYONS_ROWS = [
  { SUMLEV: '162', STATE: '36', COUNTY: '000', PLACE: '43962', COUSUB: '00000',
    NAME: 'Lyons village', POPESTIMATE2014: '3520' },
  { SUMLEV: '061', STATE: '36', COUNTY: '117', PLACE: '00000', COUSUB: '43973',
    NAME: 'Lyons town', POPESTIMATE2014: '5407' },
];

describe('⚠⚠⚠ a village and a town that share a name are TWO governments', () => {
  const idx = indexVintage(LYONS_ROWS, 2014);

  it('keeps summary levels apart instead of letting one win on name', () => {
    expect(idx['162'].get('lyons').geoid).toBe('3643962');
    expect(idx['061'].get('lyons').geoid).toBe('3611743973');
    expect(idx['162'].get('lyons').population).toBe(3520);
    expect(idx['061'].get('lyons').population).toBe(5407);
  });

  it('⭐ a dissolved VILLAGE resolves to the village, never the surviving town', () => {
    const { updates } = planHistorical(
      [{ id: 'a', name: 'Lyons', entity_type: 'village' }], [idx]);
    expect(updates[0].geoid).toBe('3643962');
    expect(updates[0].population).toBe(3520);
    expect(updates[0].basis).toBe(BASIS.placeHistorical);
  });

  it('a TOWN resolves to the town', () => {
    const { updates } = planHistorical(
      [{ id: 'a', name: 'Lyons', entity_type: 'town' }], [idx]);
    expect(updates[0].geoid).toBe('3611743973');
    expect(updates[0].basis).toBe(BASIS.mcdHistorical);
  });

  it('⚠ a village geoid is 7 digits and an MCD is 10 — the shape CHECK enforces it', () => {
    // This length difference is what made the bug visible before it shipped.
    expect(idx['162'].get('lyons').geoid).toHaveLength(7);
    expect(idx['061'].get('lyons').geoid).toHaveLength(10);
  });
});

describe('the ladder', () => {
  it('runs newest-first and EXCLUDES the current vintage', () => {
    // Anything V2024 can name is alive and belongs to backfillGeoids.mjs;
    // resolving it here would mislabel a live government as historical.
    expect(LADDER).toEqual([2019, 2014, 2013]);
    expect(LADDER).not.toContain(2024);
    expect([...LADDER]).toEqual([...LADDER].sort((a, b) => b - a));
  });

  it('takes the FIRST vintage that names the entity, so the figure is the latest', () => {
    const v2019 = indexVintage([{ SUMLEV: '162', STATE: '19', PLACE: '62985',
      NAME: 'Pioneer city', POPESTIMATE2019: '22' }], 2019);
    const v2014 = indexVintage([{ SUMLEV: '162', STATE: '19', PLACE: '62985',
      NAME: 'Pioneer city', POPESTIMATE2014: '29' }], 2014);
    const { updates } = planHistorical(
      [{ id: 'a', name: 'PIONEER', entity_type: 'city' }], [v2019, v2014]);
    expect(updates[0].population).toBe(22);
    expect(updates[0].year).toBe(2019);
  });

  it('records the YEAR, which is what makes the figure honest', () => {
    // "17 as of 2019" is true of a government that no longer exists; a bare 17
    // sitting beside 2024 figures would not be.
    const idx = indexVintage([{ SUMLEV: '162', STATE: '19', PLACE: '35760',
      NAME: 'Hepburn city', POPESTIMATE2019: '17' }], 2019);
    const { updates } = planHistorical(
      [{ id: 'a', name: 'HEPBURN', entity_type: 'city' }], [idx]);
    expect(updates[0]).toMatchObject({ population: 17, year: 2019 });
    expect(HISTORICAL_BASIS.has(updates[0].basis)).toBe(true);
  });
});

describe('⚠ what the ladder declines', () => {
  const idx = indexVintage([{ SUMLEV: '162', STATE: '19', PLACE: '62985',
    NAME: 'Pioneer city', POPESTIMATE2019: '22' }], 2019);

  it('a school district has no Census summary level at all', () => {
    const { updates, unresolved } = planHistorical(
      [{ id: 'a', name: 'Argyle Central School District', entity_type: 'school_district' }], [idx]);
    expect(updates).toEqual([]);
    expect(unresolved[0].why).toMatch(/no Census summary level/);
  });

  it('a name no vintage carries stays unresolved', () => {
    // Mount Sterling last filed FY2011 and predates the oldest ladder file.
    const { updates, unresolved } = planHistorical(
      [{ id: 'a', name: 'MOUNT STERLING', entity_type: 'city' }], [idx]);
    expect(updates).toEqual([]);
    expect(unresolved).toHaveLength(1);
  });

  it('never writes a zero population', () => {
    const zero = indexVintage([{ SUMLEV: '162', STATE: '19', PLACE: '00001',
      NAME: 'Empty city', POPESTIMATE2019: '0' }], 2019);
    const { updates, unresolved } = planHistorical(
      [{ id: 'a', name: 'Empty', entity_type: 'city' }], [zero]);
    expect(updates).toEqual([]);
    expect(unresolved[0].why).toMatch(/reports 0/);
  });

  it('ignores SUMLEV 157 and 071 — those are PARTS of a government', () => {
    const idx2 = indexVintage([
      { SUMLEV: '157', STATE: '19', PLACE: '48000', NAME: 'McGregor city (pt.)', POPESTIMATE2019: '400' },
      { SUMLEV: '071', STATE: '36', COUNTY: '117', COUSUB: '43973', NAME: 'Lyons town (pt.)', POPESTIMATE2019: '900' },
    ], 2019);
    expect(idx2['162'].size).toBe(0);
    expect(idx2['061'].size).toBe(0);
  });
});

describe('helpers', () => {
  it('bareName strips only the trailing type word', () => {
    expect(bareName('Pioneer city')).toBe('Pioneer');
    expect(bareName('Center Junction city')).toBe('Center Junction');
    expect(bareName('Iowa City city')).toBe('Iowa City');
  });

  it('latestPopField picks the newest estimate column', () => {
    expect(latestPopField({ POPESTIMATE2010: '1', POPESTIMATE2019: '2', NAME: 'x' }))
      .toBe('POPESTIMATE2019');
  });

  it('every mapped entity type is a place or a subdivision, nothing else', () => {
    expect(new Set(Object.values(SUMLEV_FOR_TYPE))).toEqual(new Set(['162', '061']));
    expect(SUMLEV_FOR_TYPE.school_district).toBeUndefined();
    expect(SUMLEV_FOR_TYPE.county).toBeUndefined();
  });
});

import { describe, it, expect } from 'vitest';

import { IA_DOM_ENTITIES } from '../scripts/data/iaDomEntities.mjs';
import { IA_COUNTY_ENTITIES } from '../scripts/data/iaDomCountyEntities.mjs';
import { countyKey, countyFipsForCityCounty, COUNTY_BY_KEY } from '../scripts/linkIaCountyIds.mjs';

describe('countyKey — the normalisation', () => {
  /**
   * ⚠⚠⚠ O'BRIEN COUNTY IS PUBLISHED FIVE DIFFERENT WAYS, and the fifth only
   * appears in the CITY file:
   *
   *   O'BRIEN    939, 937          county files, with apostrophe
   *   OBRIEN     936, 938          county files, no apostrophe
   *   Obrien     936 FY2018-21     title case
   *   O' Brien   —                 (not seen, but the shape exists)
   *   O' BRIEN   the city registry  APOSTROPHE THEN A SPACE
   *
   * Matching on trim+uppercase alone resolves four of them and leaves the
   * city-file spelling unmatched, which strands all EIGHT cities in that
   * county and leaves the county itself with no children.
   */
  it('collapses every published spelling of O\'Brien to one key', () => {
    const keys = ["O'BRIEN", 'OBRIEN', 'Obrien', "O' BRIEN", "o'brien", "  O'Brien  "]
      .map(countyKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('keeps multi-word counties distinct from each other', () => {
    expect(countyKey('BLACK HAWK')).not.toBe(countyKey('BUENA VISTA'));
    expect(countyKey('DES MOINES')).not.toBe(countyKey('VAN BUREN'));
  });

  it('does NOT collapse two different counties onto one key', () => {
    // The normalisation strips punctuation and spacing, which is only safe if
    // no two of the 99 collide once stripped.
    const keys = IA_COUNTY_ENTITIES.map((c) => countyKey(c.name.replace(/ County$/i, '')));
    expect(new Set(keys).size).toBe(99);
  });
});

describe('countyFipsForCityCounty', () => {
  it('resolves EVERY ONE of the 947 cities to a county', () => {
    const unresolved = IA_DOM_ENTITIES.filter((c) => !countyFipsForCityCounty(c.county));
    expect(unresolved.map((c) => `${c.cityCode} ${c.name} -> "${c.county}"`)).toEqual([]);
  });

  it("resolves the eight O'Brien cities specifically", () => {
    const obrien = IA_DOM_ENTITIES.filter((c) => countyKey(c.county) === countyKey("O'BRIEN"));
    expect(obrien).toHaveLength(8);
    for (const city of obrien) expect(countyFipsForCityCounty(city.county)).toBe('19141');
  });

  it('gives every one of the 99 counties at least one city', () => {
    // Iowa has no county without an incorporated city. A county with none is
    // the signature of a spelling that did not match.
    const used = new Set(IA_DOM_ENTITIES.map((c) => countyFipsForCityCounty(c.county)));
    expect(used.size).toBe(99);
  });

  it('returns undefined for a name that is not an Iowa county', () => {
    expect(countyFipsForCityCounty('NOT A COUNTY')).toBeUndefined();
    expect(countyFipsForCityCounty('')).toBeUndefined();
  });

  it('builds its lookup from the county registry, not a second hand-written list', () => {
    expect(COUNTY_BY_KEY.size).toBeGreaterThanOrEqual(99);
    expect(COUNTY_BY_KEY.get(countyKey('POLK'))).toBe('19153');
  });
});

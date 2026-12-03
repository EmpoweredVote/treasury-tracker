import { describe, it, expect } from 'vitest';

import { seedPayloads, POPULATION_YEAR, COUNTY_BASIS } from '../scripts/seedIaCounties.mjs';
import { IA_COUNTY_ENTITIES } from '../scripts/data/iaDomCountyEntities.mjs';

/**
 * ⚠ The real census file lives in gitignored `cache/`, so NO test may read it.
 * `seedPayloads` takes the map as an argument precisely so these stay pure.
 */
const censusFor = (entities, overrides = {}) => new Map(
  entities.map((e) => [e.fips, { name: overrides[e.fips]?.name ?? e.name, population: overrides[e.fips]?.population ?? 1000 }]),
);

describe('seedPayloads', () => {
  it('builds one row per county, typed county with a null parent', () => {
    const rows = seedPayloads(censusFor(IA_COUNTY_ENTITIES));
    expect(rows).toHaveLength(99);
    for (const r of rows) {
      expect(r.entity_type).toBe('county');
      expect(r.county_id).toBeNull();
      expect(r.state).toBe('IA');
    }
  });

  it('carries the publisher\'s FIPS through as the geoid, under the census basis', () => {
    const rows = seedPayloads(censusFor(IA_COUNTY_ENTITIES));
    const adair = rows.find((r) => r.name === 'Adair County');
    expect(adair.geoid).toBe('19001');
    expect(adair.geoid_basis).toBe(COUNTY_BASIS);
    expect(adair.population_year).toBe(POPULATION_YEAR);
  });

  it('REFUSES when a county is absent from the census file', () => {
    // A partial seed is worse than none: the loader would refuse mid-sweep
    // having already written part of a year.
    const short = new Map(censusFor(IA_COUNTY_ENTITIES));
    short.delete('19153');
    expect(() => seedPayloads(short)).toThrow(/not in the Census file/);
    expect(() => seedPayloads(short)).toThrow(/19153/);
  });

  it('REFUSES when the DOM name and the Census name disagree', () => {
    // ⭐ An independent check on the registry. If the publisher's spelling and
    // the Census Bureau's point at different counties, one of them is wrong,
    // and seeding either would mint a government under a wrong name.
    const wrong = censusFor(IA_COUNTY_ENTITIES, { 19141: { name: 'Obrien County' } });
    expect(() => seedPayloads(wrong)).toThrow(/names the wrong county/);
  });

  it("accepts O'Brien County, whose apostrophe the publisher drops in two files", () => {
    // The canonical name comes from the most recent fiscal year's spelling.
    // If that logic were wrong this county would be "Obrien County" and the
    // census check above would refuse it.
    const ob = IA_COUNTY_ENTITIES.find((e) => e.fips === '19141');
    expect(ob.name).toBe("O'Brien County");
    expect(() => seedPayloads(censusFor(IA_COUNTY_ENTITIES))).not.toThrow();
  });

  it('passes the census population through unchanged', () => {
    const rows = seedPayloads(censusFor(IA_COUNTY_ENTITIES, { 19153: { population: 504000 } }));
    expect(rows.find((r) => r.geoid === '19153').population).toBe(504000);
  });
});

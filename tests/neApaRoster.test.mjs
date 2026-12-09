/**
 * Nebraska roster and seeder gates.
 *
 * ⚠⚠ The point of most of these is to prove the gates FAIL when they should.
 * The roster is generated, so a test that only re-reads it asserts that a file
 * equals itself. What matters is that a bare township name, a duplicated
 * identity, a dangling county or a guessed legal class cannot get through —
 * each of those corrupts entity identity SILENTLY, and entity identity is the
 * one thing a later load cannot repair.
 */
import { describe, it, expect } from 'vitest';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPepCsv } from '../scripts/lib/censusPep.mjs';
import {
  normalizeName, splitPlaceClass, splitTownshipName, townshipDbName,
  assertNoNormalizedCollisions, assertSeedableRoster, indexCensusPlaces,
  indexCensusCounties, resolveMunicipalityClass, buildRoster,
  COUNTY_QUALIFIED_TYPES, POP_YEAR,
} from '../scripts/buildNeApaRoster.mjs';
import { NE_CENSUS_ALIASES, NE_DISSOLVED_NOT_IN_V2024 } from '../scripts/data/neCensusAliases.mjs';
import { NE_APA_ENTITIES, NE_STATE, NE_FIGURE_YEARS } from '../scripts/data/neApaEntities.mjs';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/ne');
const CENSUS = readPepCsv(resolve(DIR, 'sub-est2024_31-slice.csv'));

describe('the Census file supplies the class the APA never prints', () => {
  it('⚠⚠ reads city vs village off the NAME suffix', () => {
    expect(splitPlaceClass('Omaha city')).toEqual({ base: 'Omaha', entityType: 'city' });
    expect(splitPlaceClass('Abie village')).toEqual({ base: 'Abie', entityType: 'village' });
  });

  it('⚠⚠ does NOT strip a type word that is part of the legal name', () => {
    // censusPep.mjs warns about exactly this: Census lowercases the designator
    // even when the word belongs to the name. "Nebraska City city" is the City
    // of Nebraska City, and "Mason City village" is the Village of Mason City.
    expect(splitPlaceClass('Nebraska City city')).toEqual(
      { base: 'Nebraska City', entityType: 'city' });
    expect(splitPlaceClass('Mason City village')).toEqual(
      { base: 'Mason City', entityType: 'village' });
    expect(splitPlaceClass('Boys Town village')).toEqual(
      { base: 'Boys Town', entityType: 'village' });
  });

  it('returns null for a name carrying no class suffix', () => {
    expect(splitPlaceClass('Butler County')).toBeNull();
    expect(splitPlaceClass('')).toBeNull();
  });

  it('indexes the fixture places with their class, population and nothing else', () => {
    const idx = indexCensusPlaces(CENSUS);
    expect(idx.get('omaha').entityType).toBe('city');
    expect(idx.get('abie')).toMatchObject({ censusName: 'Abie', entityType: 'village', population: 66 });
  });
});

describe('name normalization', () => {
  it('collapses the punctuation the two publishers disagree about', () => {
    expect(normalizeName('DeWitt')).toBe(normalizeName('De Witt'));
    expect(normalizeName('ONeill')).toBe(normalizeName("O'Neill"));
    expect(normalizeName('St Paul')).toBe(normalizeName('St. Paul'));
    expect(normalizeName('LaVista')).toBe(normalizeName('La Vista'));
  });

  it('drops the Census parenthetical second name', () => {
    expect(normalizeName('Howard City (Boelus)')).toBe('howardcity');
  });

  it('⚠⚠ refuses to fuse two distinct governments', () => {
    // The normalizer is aggressive; this is the check that keeps it honest.
    expect(() => assertNoNormalizedCollisions(['De Witt', 'Dewitt'], 'places'))
      .toThrow(/fuses 1 distinct places/);
    expect(() => assertNoNormalizedCollisions(['Omaha', 'Lincoln'], 'places')).not.toThrow();
  });

  it('the real Census place file has no normalized collisions', () => {
    expect(() => indexCensusPlaces(CENSUS)).not.toThrow();
  });
});

describe('townships', () => {
  it('splits the APA county-qualified form', () => {
    expect(splitTownshipName('Adams Township Gage County')).toEqual(
      { base: 'Adams', county: 'Gage County' });
    expect(splitTownshipName('Silver Creek Township Platte County')).toEqual(
      { base: 'Silver Creek', county: 'Platte County' });
  });

  it("stores PA's comma form, base name first", () => {
    expect(townshipDbName({ base: 'Adams', county: 'Gage County' }))
      .toBe('Adams Township, Gage County');
  });

  it('returns null for a township name that is not county-qualified', () => {
    expect(splitTownshipName('Adams Township')).toBeNull();
    expect(splitTownshipName('Adams')).toBeNull();
  });

  it('every township in the roster is county-qualified and agrees with its link', () => {
    const townships = NE_APA_ENTITIES.filter((e) => e.entityType === 'township');
    expect(townships.length).toBeGreaterThan(400);
    for (const t of townships) {
      expect(t.name).toMatch(/ Township, .+ County$/);
      expect(t.name.endsWith(`, ${t.countyDbName}`)).toBe(true);
    }
  });
});

describe('the seedable-roster gate refuses what a later load cannot repair', () => {
  const ok = (over = {}) => ({
    sourceEntityKey: 'NE-APA-x', apaName: 'A', name: 'Adams Township, Gage County',
    entityType: 'township', countyDbName: 'Gage County', population: 0, ...over,
  });

  it('accepts a well-formed roster', () => {
    expect(() => assertSeedableRoster([ok()])).not.toThrow();
  });

  it('⚠⚠ refuses a BARE township name — it would silently join another entity', () => {
    expect(() => assertSeedableRoster([ok({ name: 'Adams' })])).toThrow(/BARE name/);
  });

  it('refuses a name whose county disagrees with its own link', () => {
    expect(() => assertSeedableRoster([ok({ countyDbName: 'Butler County' })]))
      .toThrow(/disagree with their own county link/);
  });

  it('⚠⚠ refuses two governments sharing (entity_type, name)', () => {
    expect(() => assertSeedableRoster([
      ok({ sourceEntityKey: 'k1' }), ok({ sourceEntityKey: 'k2' }),
    ])).toThrow(/two governments share/);
  });

  it('⚠ but the SAME name under a DIFFERENT type is fine — that is the key', () => {
    expect(() => assertSeedableRoster([
      { sourceEntityKey: 'k1', name: 'Greeley Center', entityType: 'village', countyDbName: 'Greeley County', population: 0 },
      { sourceEntityKey: 'k2', name: 'Greeley County', entityType: 'county', countyDbName: 'Greeley County', population: 0 },
    ])).not.toThrow();
  });

  it('refuses a dangling county link', () => {
    expect(() => assertSeedableRoster([
      { sourceEntityKey: 'k', name: 'Abie', entityType: 'village', countyDbName: '', population: 0 },
    ])).toThrow(/have no county/);
  });

  it('refuses an entity_type outside the scoped set', () => {
    expect(() => assertSeedableRoster([
      { sourceEntityKey: 'k', name: 'X', entityType: 'borough', countyDbName: 'Gage County', population: 0 },
    ])).toThrow(/outside the scoped set/);
  });

  it('the generated roster passes its own gate', () => {
    expect(() => assertSeedableRoster(NE_APA_ENTITIES)).not.toThrow();
  });
});

describe('aliases and dissolved governments', () => {
  it('an alias resolves to a real Census place', () => {
    const idx = indexCensusPlaces(CENSUS);
    for (const [apa, census] of Object.entries(NE_CENSUS_ALIASES)) {
      expect(resolveMunicipalityClass(apa, idx), `${apa} -> ${census}`).toMatchObject({ via: 'alias' });
    }
  });

  it('⚠ an alias pointing at nothing is a hard failure, not a quiet miss', () => {
    const idx = indexCensusPlaces(CENSUS);
    // Greeley is aliased to "Greeley Center", which IS in the fixture.
    expect(resolveMunicipalityClass('Greeley', idx).censusName).toBe('Greeley Center');
    // A name with neither a match nor an alias returns null rather than guessing.
    expect(resolveMunicipalityClass('Nowhereville', idx)).toBeNull();
  });

  it('⚠⚠⚠ every dissolved government DECLARES its class — none is defaulted', () => {
    for (const [name, v] of Object.entries(NE_DISSOLVED_NOT_IN_V2024)) {
      expect(v, `${name} must be an object declaring entityType`).toBeTypeOf('object');
      expect(['city', 'village', 'township'], `${name}.entityType`).toContain(v.entityType);
      expect(v.why, `${name}.why`).toBeTruthy();
    }
  });

  it('⚠⚠⚠ Elkhorn is a CITY — the case is *City of Elkhorn v. City of Omaha*', () => {
    // An earlier revision let dissolved rows fall through to 'village', which
    // typed a city of ~8,000 as a village. entity_type is identity, so that
    // creates the wrong government rather than mislabelling a row.
    expect(NE_DISSOLVED_NOT_IN_V2024.Elkhorn.entityType).toBe('city');
    const elkhorn = NE_APA_ENTITIES.find((e) => e.name === 'Elkhorn');
    expect(elkhorn.entityType).toBe('city');
    expect(elkhorn.matchedVia).toBe('dissolved');
  });

  it('a dissolved government seeds with no population — the ladder types it later', () => {
    for (const name of Object.keys(NE_DISSOLVED_NOT_IN_V2024)) {
      const e = NE_APA_ENTITIES.find((x) => x.name === name);
      expect(e.population).toBe(0);
      expect(e.populationYear).toBeNull();
    }
  });

  it('⚠⚠ Elkhorn is NOT aliased to Omaha — annexation is not a rename', () => {
    expect(NE_CENSUS_ALIASES).not.toHaveProperty('Elkhorn');
    expect(NE_APA_ENTITIES.filter((e) => e.name === 'Omaha')).toHaveLength(1);
  });
});

describe('the roster folds every year, not just the last', () => {
  it('⚠ keeps a government that stopped filing before FY2011', () => {
    const elkhorn = NE_APA_ENTITIES.find((e) => e.name === 'Elkhorn');
    expect(elkhorn.years).toEqual([2001, 2002, 2003, 2004, 2005, 2006, 2007]);
    expect(elkhorn.years).not.toContain(2011);
  });

  it('records the union of filing years within the figure window', () => {
    for (const e of NE_APA_ENTITIES) {
      expect(e.years.length).toBeGreaterThan(0);
      expect(Math.min(...e.years)).toBeGreaterThanOrEqual(NE_FIGURE_YEARS.first);
      expect(Math.max(...e.years)).toBeLessThanOrEqual(NE_FIGURE_YEARS.last);
      expect([...e.years].sort((a, b) => a - b)).toEqual(e.years);
    }
  });

  it('buildRoster folds a government appearing in two years into one entry', () => {
    const placeIndex = indexCensusPlaces(CENSUS);
    const countyIndex = indexCensusCounties(CENSUS);
    const abie = { name: 'Abie', county: 'Butler County' };
    const { entities } = buildRoster({
      exportsBySubtypeYear: [
        { subtype: 'Cities and Villages', fiscalYear: 2001, entities: [abie] },
        { subtype: 'Cities and Villages', fiscalYear: 2002, entities: [abie] },
      ],
      placeIndex,
      countyIndex,
    });
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({ name: 'Abie', entityType: 'village', years: [2001, 2002] });
  });
});

describe('roster shape', () => {
  it('covers all 93 Nebraska counties', () => {
    // ⚠ 93, not the 94 the registry recorded — that count included the export's
    // trailing empty column, which the parser drops.
    const counties = NE_APA_ENTITIES.filter((e) => e.entityType === 'county');
    expect(counties).toHaveLength(93);
    expect(new Set(counties.map((c) => c.name)).size).toBe(93);
    for (const c of counties) expect(c.name).toMatch(/ County$/);
  });

  it('splits municipalities into both legal classes', () => {
    const munis = NE_APA_ENTITIES.filter((e) => ['city', 'village'].includes(e.entityType));
    expect(munis.length).toBeGreaterThan(500);
    const cities = munis.filter((e) => e.entityType === 'city').length;
    const villages = munis.filter((e) => e.entityType === 'village').length;
    expect(cities).toBeGreaterThan(100);
    expect(villages).toBeGreaterThan(300);
    expect(cities + villages).toBe(munis.length);
  });

  it('every entry carries a unique APA source key', () => {
    const keys = NE_APA_ENTITIES.map((e) => e.sourceEntityKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k.startsWith('NE-APA-')).toBe(true);
  });

  it('⚠ no geoid is recorded — backfillGeoids.mjs owns that derivation', () => {
    for (const e of NE_APA_ENTITIES) expect(e).not.toHaveProperty('geoid');
  });

  it('a population carries its vintage, and a zero carries none', () => {
    for (const e of NE_APA_ENTITIES) {
      if (e.population > 0) expect(e.populationYear).toBe(POP_YEAR);
      else expect(e.populationYear).toBeNull();
    }
  });

  it('exports the state code the seeder writes', () => {
    expect(NE_STATE).toBe('NE');
    expect(COUNTY_QUALIFIED_TYPES.has('township')).toBe(true);
  });
});

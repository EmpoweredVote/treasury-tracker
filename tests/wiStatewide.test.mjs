/**
 * Wisconsin statewide roster and seeder gates.
 *
 * ⚠⚠ The point of most of these is to prove the gates FAIL when they should.
 * The roster is generated, so a test that only re-reads it asserts that a file
 * equals itself. What matters is that a town, a name collision or a dangling
 * county cannot get through — because each of those corrupts entity identity
 * silently, and entity identity is the one thing a later load cannot repair.
 */
import { describe, it, expect } from 'vitest';

import {
  WI_STATEWIDE_ENTITIES, WI_STATE, WI_CMREB_YEARS,
} from '../scripts/data/wiStatewideEntities.mjs';
import {
  dbNameFor, foldYears, assertSeedableIdentity, SEEDED_TYPES, CMREB_YEARS,
} from '../scripts/buildWiStatewideEntities.mjs';
import { assertSeedableRoster, FORBIDDEN_TYPES, WI_SOURCE } from '../scripts/seedWiStatewide.mjs';

const COUNTIES = WI_STATEWIDE_ENTITIES.filter((e) => e.entityType === 'county');
const MUNIS = WI_STATEWIDE_ENTITIES.filter((e) => e.entityType !== 'county');

describe('the roster covers what DOR publishes, minus the towns', () => {
  it('holds 679 governments: 190 cities, 417 villages, 72 counties', () => {
    expect(WI_STATEWIDE_ENTITIES).toHaveLength(679);
    expect(WI_STATEWIDE_ENTITIES.filter((e) => e.entityType === 'city')).toHaveLength(190);
    expect(WI_STATEWIDE_ENTITIES.filter((e) => e.entityType === 'village')).toHaveLength(417);
    expect(COUNTIES).toHaveLength(72);
  });

  it('⚠⚠ contains NO towns — 1,242 file, and they are held by decision', () => {
    // If this ever fails, the identity question was not resolved — it was
    // forgotten. 145 Wisconsin town names are shared across county lines.
    expect(WI_STATEWIDE_ENTITIES.filter((e) => FORBIDDEN_TYPES.has(e.entityType))).toEqual([]);
  });

  it('covers all five published CMREB years', () => {
    expect(WI_CMREB_YEARS).toEqual([2020, 2021, 2022, 2023, 2024]);
    expect(CMREB_YEARS).toEqual(WI_CMREB_YEARS);
  });

  it('every entity filed at least one year, and only real ones', () => {
    for (const e of WI_STATEWIDE_ENTITIES) {
      expect(e.fiscalYears.length).toBeGreaterThan(0);
      for (const y of e.fiscalYears) expect(WI_CMREB_YEARS).toContain(y);
      // ⚠ A missing year is a non-filing, never a zero — so the list must be
      // allowed to be short, but population must come from a year it filed.
      expect(e.fiscalYears).toContain(e.populationYear);
    }
  });

  it('⚠ village counts MOVE between years as towns incorporate', () => {
    // 412 villages filed in CY2020 and 417 in CY2024. A roster built from a
    // single year would silently omit the difference, which is why the build
    // unions across all five.
    const villages = WI_STATEWIDE_ENTITIES.filter((e) => e.entityType === 'village');
    const in2020 = villages.filter((e) => e.fiscalYears.includes(2020));
    const in2024 = villages.filter((e) => e.fiscalYears.includes(2024));
    expect(in2020.length).toBe(412);
    expect(in2024.length).toBe(417);
    expect(in2024.length).toBeGreaterThan(in2020.length);
  });
});

describe('⭐ identity rides the DOR key, not the name', () => {
  it('every sourceEntityKey is the DOR municipality code and is unique', () => {
    const keys = WI_STATEWIDE_ENTITIES.map((e) => e.sourceEntityKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^WI-DOR-\d+-\d+$/);
  });

  it('⭐⭐ absorbs the Marathon rename rather than forking the city', () => {
    // DOR printed "Marathon" through CY2023 and "Marathon City" in CY2024.
    // Keyed by name that is two entities with the history split between them,
    // and nothing fails — the Minnesota shape in lib/ensureMunicipality.mjs.
    const marathon = WI_STATEWIDE_ENTITIES.filter((e) => e.sourceEntityKey === 'WI-DOR-37-151');
    expect(marathon).toHaveLength(1);
    expect(marathon[0].name).toBe('Marathon City');
    // It kept every year, including the ones filed under the OLD name.
    expect(marathon[0].fiscalYears).toEqual([2020, 2021, 2022, 2023, 2024]);
    // And no second row survived under the old spelling.
    expect(WI_STATEWIDE_ENTITIES.filter((e) => e.name === 'Marathon')).toEqual([]);
  });

  it('the fold keeps the LATEST name and year for a renamed key', () => {
    const { entities, renames } = foldYears([
      { year: 2023, rows: [{ sourceEntityKey: 'WI-DOR-1-1', entityType: 'village', publishedName: 'OLD NAME', countyPublished: 'ADAMS', population: 10 }] },
      { year: 2024, rows: [{ sourceEntityKey: 'WI-DOR-1-1', entityType: 'village', publishedName: 'NEW NAME', countyPublished: 'ADAMS', population: 20 }] },
    ]);
    expect(entities).toHaveLength(1);
    expect(entities[0].name).toBe('New Name');
    expect(entities[0].population).toBe(20);
    expect(entities[0].populationYear).toBe(2024);
    expect(entities[0].fiscalYears).toEqual([2023, 2024]);
    expect(renames).toHaveLength(1);
    expect(renames[0]).toMatch(/Old Name.*New Name/);
  });
});

describe('names are built, not guessed', () => {
  it('a county gets the " County" suffix and a municipality does not', () => {
    expect(dbNameFor('county', 'DANE')).toBe('Dane County');
    expect(dbNameFor('city', 'MADISON')).toBe('Madison');
    expect(dbNameFor('village', 'DE FOREST')).toBe('De Forest');
  });

  it('the two entities WI already had keep the names they already have', () => {
    // Madison and Dane County carried budget rows before this sweep. A changed
    // name here would orphan them behind a second government.
    expect(WI_STATEWIDE_ENTITIES.find((e) => e.sourceEntityKey === 'WI-DOR-13-251')?.name)
      .toBe('Madison');
    expect(WI_STATEWIDE_ENTITIES.some((e) => e.name === 'Dane County' && e.entityType === 'county'))
      .toBe(true);
  });
});

describe('⚠⚠ the gates refuse what the database could not hold', () => {
  it('assertSeedableRoster REFUSES a town', () => {
    expect(() => assertSeedableRoster([
      { name: 'Lincoln', entityType: 'town', countyDbName: 'Adams County', sourceEntityKey: 'WI-DOR-1-2' },
    ])).toThrow(/town/i);
  });

  it('assertSeedableRoster REFUSES two governments with one name and type', () => {
    expect(() => assertSeedableRoster([
      { name: 'Lincoln', entityType: 'village', countyDbName: 'Adams County', sourceEntityKey: 'WI-DOR-1-2' },
      { name: 'LINCOLN', entityType: 'village', countyDbName: 'Polk County', sourceEntityKey: 'WI-DOR-9-3' },
    ])).toThrow(/share/i);
  });

  it('assertSeedableRoster REFUSES a municipality with no county', () => {
    expect(() => assertSeedableRoster([
      { name: 'Somewhere', entityType: 'village', countyDbName: '', sourceEntityKey: 'WI-DOR-1-2' },
    ])).toThrow(/county/i);
  });

  it('assertSeedableRoster PASSES the real roster', () => {
    expect(() => assertSeedableRoster(WI_STATEWIDE_ENTITIES)).not.toThrow();
  });

  it('assertSeedableIdentity REFUSES a case-insensitive collision', () => {
    // The database index is on lower(name) — "Lincoln" and "LINCOLN" are one row.
    expect(() => assertSeedableIdentity([
      { name: 'Lincoln', entityType: 'village', sourceEntityKey: 'a' },
      { name: 'LINCOLN', entityType: 'village', sourceEntityKey: 'b' },
    ])).toThrow(/collision/i);
  });

  it('assertSeedableIdentity ALLOWS one name across different types', () => {
    // Adams is a city, a town AND a county. entity_type is part of the key, so
    // these are three distinct governments and that is correct.
    expect(() => assertSeedableIdentity([
      { name: 'Adams', entityType: 'city', sourceEntityKey: 'a' },
      { name: 'Adams County', entityType: 'county', sourceEntityKey: 'b' },
    ])).not.toThrow();
  });
});

describe('the county link', () => {
  it('every municipality points at a county that is in the roster', () => {
    const countyNames = new Set(COUNTIES.map((c) => c.name));
    const dangling = MUNIS.filter((m) => !countyNames.has(m.countyDbName));
    expect(dangling.map((m) => `${m.name} -> ${m.countyDbName}`)).toEqual([]);
  });

  it('all 72 counties are named "<X> County"', () => {
    for (const c of COUNTIES) expect(c.name).toMatch(/ County$/);
  });

  it('declares the state node and the publisher', () => {
    expect(WI_STATE).toEqual({ name: 'Wisconsin', state: 'WI', entityType: 'state' });
    expect(WI_SOURCE).toBe('Wisconsin DOR CMREB');
    expect(SEEDED_TYPES).toEqual(['county', 'city', 'village']);
  });
});

describe('⚠ population is the publisher\'s, never derived', () => {
  it('no county population is the sum of its municipalities', () => {
    // The bulletin warns a county figure MAY EXCEED that sum, because cities
    // and villages straddle county lines. Any county matching the sum exactly
    // would suggest somebody computed it instead of reading it.
    const byCounty = new Map();
    for (const m of MUNIS) byCounty.set(m.countyDbName, (byCounty.get(m.countyDbName) || 0) + m.population);
    const derived = COUNTIES.filter((c) => byCounty.get(c.name) === c.population && c.population > 0);
    expect(derived.map((c) => c.name)).toEqual([]);
  });

  it('every population is a non-negative integer', () => {
    for (const e of WI_STATEWIDE_ENTITIES) {
      expect(Number.isInteger(e.population)).toBe(true);
      expect(e.population).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('⚠⚠ the publisher ships the same government twice', () => {
  it('WALDO is listed once for CY2023, though CMREB2023 prints it twice', async () => {
    const { WI_STATEWIDE_ENTITIES: ents } = await import('../scripts/data/wiStatewideEntities.mjs');
    const waldo = ents.find((e) => e.sourceEntityKey === 'WI-DOR-59-191');
    expect(waldo?.name).toBe('Waldo');
    expect(waldo.fiscalYears).toEqual([2020, 2021, 2022, 2023, 2024]);
  });

  it('no entity lists any year more than once', () => {
    // A repeated year inflates the intended row count without changing the key
    // SET, which is how verifyWiStatewideLoad printed two different digests
    // above a line reading ALL CHECKS PASS.
    for (const e of WI_STATEWIDE_ENTITIES) {
      expect(new Set(e.fiscalYears).size, `${e.name} lists a year twice`)
        .toBe(e.fiscalYears.length);
    }
  });

  it('foldYears collapses a repeated year rather than counting it twice', () => {
    const row = { sourceEntityKey: 'WI-DOR-1-1', entityType: 'village', publishedName: 'WALDO', countyPublished: 'ADAMS', population: 5 };
    const { entities } = foldYears([{ year: 2023, rows: [row, { ...row }] }]);
    expect(entities).toHaveLength(1);
    expect(entities[0].fiscalYears).toEqual([2023]);
  });
});

describe('the intended key set is sound', () => {
  it('expectedKeys has no repeats, so count and digest cannot disagree', async () => {
    const { expectedKeys, digestOf } = await import('../scripts/verifyWiStatewideLoad.mjs');
    const keys = expectedKeys();
    expect(new Set(keys).size).toBe(keys.length);
    // 6,768 = every entity-year in the roster x revenue + operating.
    const entityYears = WI_STATEWIDE_ENTITIES.reduce((s, e) => s + e.fiscalYears.length, 0);
    expect(keys.length).toBe(entityYears * 2);
    expect(digestOf(keys).count).toBe(keys.length);
  });

  it('digestOf is order-independent', async () => {
    const { digestOf } = await import('../scripts/verifyWiStatewideLoad.mjs');
    expect(digestOf(['b', 'a']).digest).toBe(digestOf(['a', 'b']).digest);
    expect(digestOf(['a', 'b']).digest).not.toBe(digestOf(['a', 'c']).digest);
  });
});

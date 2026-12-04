/**
 * Guards on the Iowa recasing. The important ones prove the gate REFUSES —
 * a recasing that quietly widens into a rename is how an entity forks.
 */
import { describe, it, expect } from 'vitest';
import {
  censusPlaceName, sameButForCase, placeNamesByGeoid, planRenames,
} from '../scripts/buildIaCityNameCasing.mjs';

describe('the Census name is the source, not a title-case rule', () => {
  it('strips the type word the Census appends', () => {
    expect(censusPlaceName('Ackley city')).toBe('Ackley');
    expect(censusPlaceName('McGregor city')).toBe('McGregor');
    expect(censusPlaceName('Some Place town')).toBe('Some Place');
  });

  it('⭐⭐ keeps the casing a title-case rule gets WRONG', () => {
    // This is the whole reason the spelling is read rather than derived.
    // `'MCGREGOR'.toLowerCase().replace(/(^|\s)(\w)/g, upper)` gives "Mcgregor".
    for (const [census, proper] of [
      ['McGregor city', 'McGregor'],
      ['McCausland city', 'McCausland'],
      ['Le Mars city', 'Le Mars'],
      ['LeClaire city', 'LeClaire'],
    ]) {
      expect(censusPlaceName(census)).toBe(proper);
    }
  });

  it('does not strip a type word that is part of the name', () => {
    // "Iowa City" is a city whose NAME ends in City; the Census writes
    // "Iowa City city" and only the trailing one may go.
    expect(censusPlaceName('Iowa City city')).toBe('Iowa City');
  });
});

describe('⚠⚠ the case-only gate', () => {
  const geoids = new Map([
    ['1948000', 'McGregor'],
    ['1970050', 'St. Lucas'],
    ['1921180', 'DeWitt'],
    ['1921000', 'Des Moines'],
  ]);

  it('recases what differs only in case', () => {
    const { updates } = planRenames(
      [{ id: 'a', name: 'MCGREGOR', geoid: '1948000' },
        { id: 'b', name: 'DES MOINES', geoid: '1921000' }], geoids);
    expect(updates.map((u) => u.newName)).toEqual(['McGregor', 'Des Moines']);
  });

  it('⛔ REFUSES a real rename — "ST LUCAS" is not "St. Lucas" recased', () => {
    // A period is not a case difference. Renaming here would move entity
    // identity, and treasury_ensure_municipality resolves on lower(name), so
    // the next Iowa sweep would MISS it and create a second St. Lucas.
    const { updates, skipped } = planRenames(
      [{ id: 'a', name: 'ST LUCAS', geoid: '1970050' }], geoids);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toMatch(/RENAME, not a recasing/);
  });

  it('⛔ REFUSES a respacing — "DE WITT" is not "DeWitt" recased', () => {
    const { updates, skipped } = planRenames(
      [{ id: 'a', name: 'DE WITT', geoid: '1921180' }], geoids);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toMatch(/RENAME/);
  });

  it('skips an entity with no geoid rather than guessing its spelling', () => {
    const { updates, skipped } = planRenames(
      [{ id: 'a', name: 'HEPBURN', geoid: null }], geoids);
    expect(updates).toEqual([]);
    expect(skipped[0].why).toMatch(/no geoid/);
  });

  it('skips a geoid the vintage does not name', () => {
    const { skipped } = planRenames(
      [{ id: 'a', name: 'NOWHERE', geoid: '1999999' }], geoids);
    expect(skipped[0].why).toMatch(/not a SUMLEV 162 place/);
  });

  it('leaves an already-correct name alone', () => {
    const { updates, unchanged } = planRenames(
      [{ id: 'a', name: 'McGregor', geoid: '1948000' }], geoids);
    expect(updates).toEqual([]);
    expect(unchanged).toHaveLength(1);
  });
});

describe('sameButForCase', () => {
  it('ignores case and incidental whitespace only', () => {
    expect(sameButForCase('DES MOINES', 'Des Moines')).toBe(true);
    expect(sameButForCase('DES  MOINES', 'Des Moines')).toBe(true);
    expect(sameButForCase('ST LUCAS', 'St. Lucas')).toBe(false);
    expect(sameButForCase('DE WITT', 'DeWitt')).toBe(false);
  });
});

describe('⚠ only SUMLEV 162 rows name a place', () => {
  it('ignores the 157 county-part rows that repeat a place name', () => {
    // A place spanning two counties appears once at 162 and once per county at
    // 157 with the SAME name. Admitting 157 would overwrite places with parts.
    const rows = [
      { SUMLEV: '162', STATE: '19', PLACE: '48000', NAME: 'McGregor city' },
      { SUMLEV: '157', STATE: '19', PLACE: '48000', NAME: 'McGregor city (pt.)' },
    ];
    const byGeoid = placeNamesByGeoid(rows);
    expect(byGeoid.size).toBe(1);
    expect(byGeoid.get('1948000')).toBe('McGregor');
  });
});

describe('⚠⚠ the eleven renames the recasing refused', () => {
  it('every declared rename is a RESPELLING, not a different place', async () => {
    const { RENAMES, assertAllRespellings } = await import('../scripts/applyIaCityRenames.mjs');
    expect(RENAMES).toHaveLength(11);
    expect(() => assertAllRespellings()).not.toThrow();
  });

  it('⛔ REFUSES a declared rename that is a different government', async () => {
    const { assertAllRespellings } = await import('../scripts/applyIaCityRenames.mjs');
    // The list is hand-written, so this is the gate on the hand.
    expect(() => assertAllRespellings([{ from: 'ST PAUL', to: 'Minneapolis' }]))
      .toThrow(/not respellings/);
  });

  it('⛔ REFUSES two renames targeting one name — that is a merge', async () => {
    const { assertAllRespellings } = await import('../scripts/applyIaCityRenames.mjs');
    expect(() => assertAllRespellings([
      { from: 'ST PAUL', to: 'St. Paul' },
      { from: 'SAINT PAUL', to: 'St. Paul' },
    ])).toThrow(/both target/);
  });

  it('treats Saint and St as one word, but not two different places', async () => {
    const { sameGovernment } = await import('../scripts/applyIaCityRenames.mjs');
    expect(sameGovernment('SAINT ANTHONY', 'St. Anthony')).toBe(true);
    expect(sameGovernment('ST LUCAS', 'St. Lucas')).toBe(true);
    expect(sameGovernment('DE WITT', 'DeWitt')).toBe(true);
    expect(sameGovernment('LEGRAND', 'Le Grand')).toBe(true);
    expect(sameGovernment('ST PAUL', 'St. Paul Park')).toBe(false);
    expect(sameGovernment('ST OLAF', 'St. Ansgar')).toBe(false);
  });

  it('⭐ every refused name is one the recasing gate would still refuse', async () => {
    const { RENAMES } = await import('../scripts/applyIaCityRenames.mjs');
    // If any of these became a mere recasing, it belongs in the other script
    // and this list should shrink — the two must not overlap.
    for (const r of RENAMES) expect(sameButForCase(r.from, r.to)).toBe(false);
  });
});

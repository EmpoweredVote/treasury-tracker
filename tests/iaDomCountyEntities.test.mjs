import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IA_COUNTY_ENTITIES, iaEntityByFips, IA_COUNTY_STATE,
} from '../scripts/data/iaDomCountyEntities.mjs';
import { titleCaseCounty, buildCountyEntities } from '../scripts/buildIaDomCountyEntities.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('the registry', () => {
  it('holds exactly 99 counties — Iowa has 99', () => {
    expect(IA_COUNTY_ENTITIES).toHaveLength(99);
    expect(IA_COUNTY_STATE).toBe('IA');
  });

  it('gives every county a 5-digit FIPS beginning 19', () => {
    for (const e of IA_COUNTY_ENTITIES) expect(e.fips, e.name).toMatch(/^19\d{3}$/);
  });

  it('is sorted by FIPS, so a rebuild with unchanged input is an unchanged file', () => {
    const fips = IA_COUNTY_ENTITIES.map((e) => e.fips);
    expect(fips).toEqual([...fips].sort());
  });

  it('maps no FIPS to two names and no name to two FIPS', () => {
    expect(new Set(IA_COUNTY_ENTITIES.map((e) => e.fips)).size).toBe(99);
    expect(new Set(IA_COUNTY_ENTITIES.map((e) => e.name)).size).toBe(99);
  });

  it('names counties in the house form', () => {
    expect(iaEntityByFips('19001').name).toBe('Adair County');
    expect(iaEntityByFips('19153').name).toBe('Polk County');
  });

  it('uses the geoid the publisher already supplies', () => {
    // county_fips_code IS the 5-digit GEOID treasury.municipalities.geoid stores.
    for (const e of IA_COUNTY_ENTITIES) expect(e.geoid).toBe(e.fips);
  });
});

describe('lookup', () => {
  it('finds a county by its exact FIPS string', () => {
    expect(iaEntityByFips('19001').name).toBe('Adair County');
  });

  it('does NOT silently accept an untrimmed key — the caller must trim', () => {
    // A bare Map.get that guesses is how a whole entity vanishes into `skipped`
    // while the run still reports success.
    expect(iaEntityByFips(' 19001 ')).toBeUndefined();
  });

  it('does NOT accept a numeric key, which would drop a leading zero elsewhere', () => {
    expect(iaEntityByFips(19001)).toBeUndefined();
  });

  it('returns undefined for a FIPS that is not an Iowa county', () => {
    expect(iaEntityByFips('19999')).toBeUndefined();
    expect(iaEntityByFips('27053')).toBeUndefined();
  });
});

describe('⚠⚠ county NAMES are unusable as identity — all four ways', () => {
  /**
   * Keying a load on the published name would fork counties while every total
   * still tied. Each case below is measured, not hypothetical.
   */

  it("keeps all of O'Brien's spellings against ONE county", () => {
    // 936 publishes OBRIEN and Obrien; 937 publishes O'BRIEN and Obrien;
    // 938 OBRIEN; 939 O'BRIEN. Four raw spellings, one county, FIPS 19141.
    const ob = iaEntityByFips('19141');
    expect(ob.name).toBe("O'Brien County");
    expect(ob.aliases).toEqual(expect.arrayContaining(["O'BRIEN", 'OBRIEN', 'Obrien']));
  });

  it('keeps both casings of an ordinary county', () => {
    // 936 flips to Title case in FY2018-FY2021; 937 in FY2026.
    expect(iaEntityByFips('19001').aliases).toEqual(expect.arrayContaining(['ADAIR', 'Adair']));
  });

  it('records county_number but never uses it as the key', () => {
    // 938 FY2012 publishes counties 1-9 as "1".."9"; every other year pads.
    const adair = iaEntityByFips('19001');
    expect(adair.countyNumber).toBe('01');
    expect(adair.countyNumberAliases).toEqual(expect.arrayContaining(['1']));
  });

  it('leaves no alias list empty — every county drifted at least once', () => {
    for (const e of IA_COUNTY_ENTITIES) expect(e.aliases.length, e.name).toBeGreaterThan(0);
  });
});

describe('titleCaseCounty', () => {
  it('capitalises after an apostrophe', () => {
    expect(titleCaseCounty("O'BRIEN")).toBe("O'Brien");
  });

  it('capitalises each word of a multi-word county', () => {
    expect(titleCaseCounty('CERRO GORDO')).toBe('Cerro Gordo');
    expect(titleCaseCounty('DES MOINES')).toBe('Des Moines');
    expect(titleCaseCounty('VAN BUREN')).toBe('Van Buren');
    expect(titleCaseCounty('BLACK HAWK')).toBe('Black Hawk');
  });

  it('normalises an already title-cased spelling rather than doubling it', () => {
    expect(titleCaseCounty('Adair')).toBe('Adair');
  });

  it('CANNOT invent the apostrophe, which is why the canonical spelling is chosen by year', () => {
    // "OBRIEN" title-cased is "Obrien" — wrong. The canonical name must come
    // from the spelling the publisher used most recently, not from casing rules.
    expect(titleCaseCounty('OBRIEN')).toBe('Obrien');
  });
});

/** ⭐ The generator itself, run against the real archives. Skips loudly. */
const REAL_DIR = path.join(ROOT, '_acfr-work/ia-dom-county');
const haveReal = existsSync(REAL_DIR) && readdirSync(REAL_DIR).some((f) => f.endsWith('.zip'));

describe.skipIf(!haveReal)('the generator, against the real archives', () => {
  it('reproduces the committed registry exactly', () => {
    // A rebuild with unchanged input must produce an unchanged file, or a real
    // publisher change cannot be told from generator drift in review.
    expect(buildCountyEntities(REAL_DIR)).toEqual([...IA_COUNTY_ENTITIES]);
  });
});

if (!haveReal) {
  // eslint-disable-next-line no-console
  console.warn('\n⚠ iaDomCountyEntities: generator parity SKIPPED — _acfr-work/ia-dom-county absent.\n');
}

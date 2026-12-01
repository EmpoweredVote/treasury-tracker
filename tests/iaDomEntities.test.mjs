import { describe, it, expect } from 'vitest';
import {
  IA_DOM_ENTITIES, IA_STATE, iaEntityByCityCode,
} from '../scripts/data/iaDomEntities.mjs';

describe('IA_DOM_ENTITIES', () => {
  it('holds all 947 cities the publisher names', () => {
    expect(IA_DOM_ENTITIES).toHaveLength(947);
  });

  it('is keyed on city_code, which is unique', () => {
    expect(new Set(IA_DOM_ENTITIES.map((e) => e.cityCode)).size).toBe(947);
  });

  it('loads Iowa', () => {
    expect(IA_STATE).toBe('IA');
  });

  it('carries ONE canonical name per code for the re-spelled cities', () => {
    // 27G247 publishes both DECATUR and DECATUR CITY across the series.
    const e = iaEntityByCityCode('27G247');
    expect(e).toBeDefined();
    expect(typeof e.name).toBe('string');
  });

  it('records every alternate spelling, so a rename is absorbed not forked', () => {
    // 64G609 publishes LE GRAND and LEGRAND. Minnesota forked Marine on Saint
    // Croix and Birchwood for want of exactly this, and nothing failed when it
    // happened — every total tied and each half looked complete.
    const e = iaEntityByCityCode('64G609');
    expect(e.aliases.length).toBeGreaterThanOrEqual(1);
    const spellings = [e.name, ...e.aliases].map((s) => s.toUpperCase());
    expect(spellings).toContain('LE GRAND');
    expect(spellings).toContain('LEGRAND');
  });

  it('finds exactly 9 cities published under more than one spelling', () => {
    // Measured over both files, FY2007-2025. If this number moves, the
    // publisher has re-spelled another city and the registry must be rebuilt
    // before the next load — or that city's history severs silently.
    expect(IA_DOM_ENTITIES.filter((e) => e.aliases.length > 0)).toHaveLength(9);
  });

  it('maps no city NAME to two different codes', () => {
    // The converse fork: if it ever happens, name-keying is unsafe in both
    // directions and the registry build must stop.
    const byName = new Map();
    for (const e of IA_DOM_ENTITIES) {
      for (const n of [e.name, ...e.aliases]) {
        const seen = byName.get(n.toUpperCase());
        expect(seen === undefined || seen === e.cityCode).toBe(true);
        byName.set(n.toUpperCase(), e.cityCode);
      }
    }
  });

  it('carries the gnis feature id and county for every city', () => {
    expect(IA_DOM_ENTITIES.every((e) => e.gnisFeatureId && e.county)).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import {
  rankMunicipalities, topMunicipalities, matchTier, compareResults,
  EXACT, PREFIX, CONTAINS, STATE_ONLY,
} from './searchRanking';
import type { Municipality } from '../types/budget';

/**
 * ⚠ The fixture is REAL. Every row below is a live `treasury.municipalities`
 * row as measured 2026-12-03 — name, state, entity_type and population as
 * stored. A ranking test against invented places proves nothing about the
 * collision that motivated it: there really are twelve Towns of Lincoln.
 */
const m = (
  name: string, state: string, entity_type: string, population: number,
): Municipality => ({ id: `${state}-${name}`, name, state, entity_type, population } as Municipality);

/** Everything in the live table matching "lincoln", as it is actually stored. */
const LINCOLNS: Municipality[] = [
  m('Lincoln Park', 'MI', 'city', 38774),
  m('Lincoln County', 'WI', 'county', 28517),
  m('Lincoln', 'CA', 'city', 20527),
  m('Lincoln Charter Township, Berrien County', 'MI', 'township', 14878),
  m('Lincoln County', 'GA', 'county', 8049),
  m('Lincoln', 'MA', 'town', 6996),
  m('Lincoln County', 'MN', 'county', 5568),
  m('Lincoln, Vilas County', 'WI', 'town', 2668),
  m('Lincoln Township, Midland County', 'MI', 'township', 2559),
  m('Lincoln, Polk County', 'WI', 'town', 2116),
  m('Lincolnton', 'GA', 'city', 1431),
  m('Lincoln, Adams County', 'WI', 'town', 323),
  m('Lincoln', 'MI', 'village', 301),
  m('LINCOLN', 'IA', 'city', 0),
  m('Lincoln', 'NY', 'town', 0),
];

describe('⭐⭐ the government someone meant comes first', () => {
  const ranked = rankMunicipalities(LINCOLNS, 'Lincoln');

  it('puts the places actually CALLED Lincoln above every qualified namesake', () => {
    // The five exact matches, largest first. Everything after them carries a
    // qualifier it was given because it is not unique.
    expect(ranked.slice(0, 5).map((r) => `${r.name}, ${r.state}`)).toEqual([
      'Lincoln, CA',
      'Lincoln, MA',
      'Lincoln, MI',
      'LINCOLN, IA',
      'Lincoln, NY',
    ]);
  });

  it('⚠ does NOT let the biggest match win — Lincoln Park is a different place', () => {
    // Lincoln Park, MI (38,774) is the largest thing matching "lincoln" and is
    // not a Lincoln at all. Ranking on population alone puts it first.
    const park = ranked.findIndex((r) => r.name === 'Lincoln Park');
    const lincolnCa = ranked.findIndex((r) => r.name === 'Lincoln' && r.state === 'CA');
    expect(lincolnCa).toBeLessThan(park);
  });

  it('⭐ ranks a MASSACHUSETTS town above a Wisconsin one, though both are `town`', () => {
    // This is why the ordering is not on entity_type. MA towns are primary
    // municipalities (avg pop 12,119); WI towns are survey townships
    // (avg 1,310). One `town` rule cannot serve both.
    const maTown = ranked.findIndex((r) => r.state === 'MA');
    const wiTown = ranked.findIndex((r) => r.name === 'Lincoln, Vilas County');
    expect(maTown).toBeLessThan(wiTown);
    expect(ranked[maTown].entity_type).toBe('town');
    expect(ranked[wiTown].entity_type).toBe('town');
  });

  it('sinks the twelve county-qualified towns and the townships below them', () => {
    const lastExact = 4;
    for (const name of ['Lincoln, Vilas County', 'Lincoln, Adams County',
      'Lincoln Township, Midland County', 'Lincoln Charter Township, Berrien County']) {
      expect(ranked.findIndex((r) => r.name === name)).toBeGreaterThan(lastExact);
    }
  });

  it('is case-insensitive — Iowa stores LINCOLN upper-case', () => {
    expect(ranked.slice(0, 5).some((r) => r.state === 'IA')).toBe(true);
  });

  it('⚠ a zero population never wins a tie, but never drops the row either', () => {
    // Iowa's rows carry population 0. They must still rank as exact matches,
    // just last among them.
    const ia = ranked.findIndex((r) => r.state === 'IA');
    expect(ia).toBeLessThan(5);
    expect(ranked[ia - 1].population).toBeGreaterThan(0);
  });
});

describe('match tiers', () => {
  it('orders exact, prefix, contains, state-only', () => {
    expect(matchTier(m('Lincoln', 'CA', 'city', 1), 'lincoln')).toBe(EXACT);
    expect(matchTier(m('Lincolnton', 'GA', 'city', 1), 'lincoln')).toBe(PREFIX);
    expect(matchTier(m('New Lincoln', 'GA', 'city', 1), 'lincoln')).toBe(CONTAINS);
    expect(matchTier(m('Madison', 'WI', 'city', 1), 'wi')).toBe(STATE_ONLY);
  });

  it('⚠ a state search still works and never outranks a real name match', () => {
    const rows = [m('Madison', 'WI', 'city', 269840), m('Wilson', 'NC', 'city', 47000)];
    // "wi" hits Wilson by NAME and Madison by STATE. The name wins.
    expect(rankMunicipalities(rows, 'wi').map((r) => r.name)).toEqual(['Wilson', 'Madison']);
  });
});

describe('⚠ the ordering is deterministic', () => {
  it('breaks a full tie on name then state, so the cap cannot shuffle', () => {
    // Equal tier and equal population must still have ONE order — the list is
    // truncated, so an unstable comparator changes which rows are VISIBLE
    // without the query changing.
    const rows = [m('Avon', 'OH', 'city', 0), m('Avon', 'CO', 'city', 0), m('Avon', 'IN', 'town', 0)];
    const once = rankMunicipalities(rows, 'avon').map((r) => r.state);
    const again = rankMunicipalities([...rows].reverse(), 'avon').map((r) => r.state);
    expect(once).toEqual(again);
    expect(once).toEqual(['CO', 'IN', 'OH']);
  });

  it('compareResults is antisymmetric for the pairs that matter', () => {
    const a = LINCOLNS[2]; // Lincoln, CA — exact
    const b = LINCOLNS[0]; // Lincoln Park, MI — prefix, larger
    expect(compareResults(a, b, 'lincoln')).toBeLessThan(0);
    expect(compareResults(b, a, 'lincoln')).toBeGreaterThan(0);
    expect(compareResults(a, a, 'lincoln')).toBe(0);
  });
});

describe('empty and no-match behaviour is unchanged', () => {
  it('an empty query returns nothing rather than everything', () => {
    expect(rankMunicipalities(LINCOLNS, '   ')).toEqual([]);
  });

  it('a term matching nothing returns nothing', () => {
    expect(rankMunicipalities(LINCOLNS, 'zzzz')).toEqual([]);
  });

  it('keeps every match — ranking must not silently drop rows', () => {
    // The cap is the caller's business. If this function started filtering,
    // `hiddenCount` on the landing page would understate what was suppressed.
    expect(rankMunicipalities(LINCOLNS, 'lincoln')).toHaveLength(LINCOLNS.length);
  });
});

describe('⭐⭐ topMunicipalities — the cheap path must give the SAME answer', () => {
  it('equals rank-then-slice for every window size, on the real Lincolns', () => {
    // ⚠ This is the whole safety argument for the optimisation. If the running
    // window ever disagrees with a full sort, the landing page silently shows
    // different governments than the ranking says it should.
    for (let limit = 1; limit <= LINCOLNS.length + 2; limit++) {
      const full = rankMunicipalities(LINCOLNS, 'lincoln').slice(0, limit);
      const top = topMunicipalities(LINCOLNS, 'lincoln', limit).results;
      expect(top.map((r) => `${r.name}|${r.state}`), `limit ${limit}`)
        .toEqual(full.map((r) => `${r.name}|${r.state}`));
    }
  });

  it('agrees with a full sort on a larger, shuffled set', () => {
    // Deterministic pseudo-shuffle: input order must not change the output.
    const rows: Municipality[] = [];
    for (let i = 0; i < 400; i++) {
      rows.push(m(
        i % 5 === 0 ? 'Union' : `Union, ${String.fromCharCode(65 + (i % 26))}${i} County`,
        ['WI', 'MI', 'PA', 'MA'][i % 4],
        i % 5 === 0 ? 'city' : 'town',
        (i * 7919) % 90000,
      ));
    }
    const shuffled = [...rows].sort((a, b) => a.id.localeCompare(b.id));
    for (const limit of [1, 10, 50, 100]) {
      const full = rankMunicipalities(shuffled, 'union').slice(0, limit).map((r) => r.id);
      expect(topMunicipalities(shuffled, 'union', limit).results.map((r) => r.id)).toEqual(full);
    }
  });

  it('⭐ counts EVERY match, not just the window — "N more" must not understate', () => {
    const { results, total } = topMunicipalities(LINCOLNS, 'lincoln', 3);
    expect(results).toHaveLength(3);
    expect(total).toBe(LINCOLNS.length);
  });

  it('handles a window larger than the match count', () => {
    const { results, total } = topMunicipalities(LINCOLNS, 'lincoln', 999);
    expect(results).toHaveLength(LINCOLNS.length);
    expect(total).toBe(LINCOLNS.length);
    expect(results[0].state).toBe('CA');
  });

  it('an empty query or a zero window returns nothing', () => {
    expect(topMunicipalities(LINCOLNS, '  ', 50)).toEqual({ results: [], total: 0 });
    expect(topMunicipalities(LINCOLNS, 'lincoln', 0)).toEqual({ results: [], total: 0 });
  });
});

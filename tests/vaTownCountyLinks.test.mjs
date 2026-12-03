import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';

import { indexPlaces, countyForPlace } from '../scripts/lib/censusPep.mjs';
import { placeCode, planTown, planLinks } from '../scripts/linkVaTownCounties.mjs';

/**
 * A minimal stand-in for `indexPlaces().partsByPlace`: PLACE code -> the
 * SUMLEV-157 rows for that place, one per county it reaches into.
 */
const parts = (spec) => new Map(Object.entries(spec).map(([place, rows]) => [
  place,
  rows.map(([county, pop]) => ({
    SUMLEV: '157', STATE: '51', COUNTY: county, PLACE: place, PRIMGEO_FLAG: '0', POPESTIMATE2024: String(pop),
  })),
]));

const COUNTIES = new Map([['195', 'wise-id'], ['135', 'nottoway-id'], ['187', 'warren-id'], ['005', 'alleghany-id']]);

describe('placeCode', () => {
  it('drops the state prefix from a 7-digit place geoid', () => {
    expect(placeCode('5107480')).toBe('07480');
  });

  it('drops it from a 5-digit county geoid too — the same key either way', () => {
    expect(placeCode('51195')).toBe('195');
  });
});

describe('planTown', () => {
  const idx = parts({
    '07480': [['195', 5400]],                 // sole part
    '29968': [['187', 15100]],                // sole part
    '99999': [['059', 9000], ['107', 4000]],  // straddles two counties
    '88888': [['999', 100]],                  // a county that is not loaded
  });

  it('fills a null county_id from a sole county part', () => {
    const got = planTown(idx, { name: 'Big Stone Gap', geoid: '5107480', county_id: null }, COUNTIES);
    expect(got.action).toBe('fill');
    expect(got.countyId).toBe('wise-id');
    expect(got.basis).toBe('sole county part');
  });

  it('reports a live link it reproduces as `agree`, not as another write', () => {
    const got = planTown(idx, { name: 'Front Royal', geoid: '5129968', county_id: 'warren-id' }, COUNTIES);
    expect(got.action).toBe('agree');
  });

  it('reports a live link it contradicts — this is what makes the 33 a CHECK', () => {
    // If the derivation ever disagrees with an independently established link,
    // the method is wrong. main() refuses the whole run on one of these.
    const got = planTown(idx, { name: 'Front Royal', geoid: '5129968', county_id: 'wise-id' }, COUNTIES);
    expect(got.action).toBe('disagree');
    expect(got.countyId).toBe('warren-id');
  });

  /**
   * ⚠ county_id holds ONE county. For a town in two, the largest-part
   * tie-break is a choice, not a fact, and a confidently wrong county page is
   * worse than an empty one.
   */
  it('REFUSES to fill a null for a town that straddles two counties', () => {
    const wide = new Map([...COUNTIES, ['059', 'fairfax-id']]);
    const got = planTown(idx, { name: 'Straddler', geoid: '5199999', county_id: null }, wide);
    expect(got.action).toBe('refuse');
    expect(got.reason).toMatch(/straddles 2 counties/);
  });

  it('still reports a straddler whose live link already matches as agree', () => {
    const wide = new Map([...COUNTIES, ['059', 'fairfax-id']]);
    const got = planTown(idx, { name: 'Straddler', geoid: '5199999', county_id: 'fairfax-id' }, wide);
    expect(got.action).toBe('agree');
  });

  it('refuses a town with no geoid rather than guessing from the name', () => {
    expect(planTown(idx, { name: 'Nameless', geoid: null, county_id: null }, COUNTIES).action).toBe('refuse');
  });

  it('refuses a county part that is not one of the loaded counties', () => {
    const got = planTown(idx, { name: 'Elsewhere', geoid: '5188888', county_id: null }, COUNTIES);
    expect(got.action).toBe('refuse');
    expect(got.reason).toMatch(/not one of the loaded VA counties/);
  });

  it('refuses a place the Census file has no 157 row for', () => {
    const got = planTown(idx, { name: 'Unknown', geoid: '5100001', county_id: null }, COUNTIES);
    expect(got.action).toBe('refuse');
  });
});

describe('planLinks', () => {
  it('buckets every town exactly once', () => {
    const idx = parts({ '07480': [['195', 5400]], '29968': [['187', 15100]] });
    const towns = [
      { name: 'Big Stone Gap', geoid: '5107480', county_id: null },
      { name: 'Front Royal', geoid: '5129968', county_id: 'warren-id' },
      { name: 'Nameless', geoid: null, county_id: null },
    ];
    const plan = planLinks(idx, towns, COUNTIES);
    expect(plan.fill).toHaveLength(1);
    expect(plan.agree).toHaveLength(1);
    expect(plan.refuse).toHaveLength(1);
    expect(plan.disagree).toHaveLength(0);
  });
});

/**
 * The real Census file is a gitignored cache download, so this runs where it
 * is present and skips where it is not.
 *
 * ⚠⚠ TWO THINGS BROKE CI HERE AND BOTH ARE INVISIBLE ON A DEVELOPER MACHINE:
 *
 * 1. `describe.skipIf` STILL EVALUATES THE SUITE BODY. It marks the tests
 *    skipped; it does not stop collection from running the factory. Reading the
 *    file at the top of the body therefore threw on a checkout without the
 *    cache — the suite FAILED instead of skipping. The read has to be lazy, and
 *    `beforeAll` does not run in a skipped suite.
 * 2. A RELATIVE path resolves against the CWD, not this file. Anchor it to
 *    `import.meta.url` like the loader tests do.
 *
 * Locally both were silent, because the file is there and the CWD is the repo
 * root. The green run said 271 files / 5,109 tests; CI said 269 passed, 1
 * failed. ⭐ A test that needs a gitignored fixture must be proven to SKIP, not
 * just proven to pass.
 */
const CENSUS = fileURLToPath(new URL('../cache/sub-est2024_51.csv', import.meta.url));
describe.skipIf(!existsSync(CENSUS))('against the real Census file', () => {
  let partsByPlace;
  beforeAll(() => { ({ partsByPlace } = indexPlaces(CENSUS)); });

  it('resolves the five towns this script exists to link, each from a SOLE part', () => {
    const expected = {
      '07480': '195', // Big Stone Gap -> Wise
      '07832': '135', // Blackstone    -> Nottoway
      '17440': '005', // Clifton Forge -> Alleghany
      '29968': '187', // Front Royal   -> Warren
      '81280': '161', // Vinton        -> Roanoke
    };
    for (const [place, fips] of Object.entries(expected)) {
      const got = countyForPlace(partsByPlace, place);
      expect(got, place).not.toBeNull();
      expect(got.countyFips, place).toBe(fips);
      expect(got.straddles, `${place} must not need a tie-break`).toBe(false);
    }
  });

  /**
   * ⚠⚠ Virginia's cities are independent of every county. If one ever resolved
   * INTO one of the 95, a sweep that "links VA municipalities" would invent a
   * containment the Commonwealth does not have.
   */
  it('puts no Virginia city inside a county', () => {
    // A real Virginia county is FIPS 001-199; an independent city's OWN
    // county-equivalent code is 510 and up.
    const cityRows = [];
    for (const rows of partsByPlace.values()) {
      for (const r of rows) if (/ city$/.test(r.NAME)) cityRows.push(r);
    }
    expect(cityRows).toHaveLength(38);
    expect(cityRows.filter((r) => Number(r.COUNTY) < 500).map((r) => `${r.NAME} -> ${r.COUNTY}`)).toEqual([]);
  });
});

/**
 * Tests for the shared-library banner resolution in wikiImage.ts.
 *
 * The point of these is the PAIRING. A banner URL and its credit are chosen from the same
 * record on purpose: CC BY / CC BY-SA require naming the author, so a banner that resolves
 * without its credit is a licence problem, and a credit that drifts onto the wrong slug
 * publishes the wrong author. Both failure modes are silent in the UI.
 *
 * ⚠ THE TABLES ARE NOW GENERATED (`npm run gen:banners`), WHICH CHANGES WHAT THESE CAN
 * PROVE. The old orphan checks — a credit with no banner, an override that matched the
 * default path — described a hand-kept table and cannot fail against a derived one. What
 * replaces them is a check on the DERIVATION: that every entry still names an author, that
 * no two places share an asset, and that the specific historical misattributions this file
 * was written around are still resolved correctly. Those are the assertions that would
 * notice if the generator read the wrong field.
 *
 * Only shared-library hits are exercised — those return before any network call, so these
 * tests never touch Wikipedia.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Municipality } from '../types/budget';
import { getHeroImage, getHeroBgPosition, STATE_NAMES } from './wikiImage';
import { STATE_BANNERS, COUNTY_BANNERS, CITY_BANNERS, FEDERAL_BANNER } from './banners.generated';

const BUCKET = 'https://kxsdzaojfaibhuzmclfq.storage.supabase.co/storage/v1/object/public/politician_photos';

const entity = (name: string, state: string, entity_type = 'city', geoid?: string): Municipality =>
  ({ name, state, entity_type, ...(geoid ? { geoid } : {}) }) as Municipality;

/**
 * ── ⛔⛔⛔ NO TEST IN THIS FILE MAY TOUCH THE NETWORK ───────────────────────
 *
 * The header above has claimed that since this file was written, and it was
 * FALSE. Two tests — Pawnee County and the no-geoid fall-through — deliberately
 * ask for a place that is NOT in the bucket, which is exactly the path that
 * ends in `fetch('https://en.wikipedia.org/api/rest_v1/...')`.
 *
 * ⛔ WHAT THAT COST, measured 2026-12-16 on PR #486: `build` is a REQUIRED
 * check, and it went RED twice on a branch that touched only `scripts/` and
 * `tests/`, then GREEN on the third run of the IDENTICAL SHA. Whoever is
 * pushing gets a failure in a file they never opened, and the error reads
 *
 *     AssertionError: the given combination of arguments (undefined and
 *     string) is invalid for this assertion
 *
 * which is vitest rejecting an ARGUMENT TYPE, not a comparison that came out
 * wrong — `getHeroImage` returned null, so `hero?.url` was `undefined`. That
 * reads like a real regression and is not one.
 *
 * ⚠⚠ THE GUARD IS NOT `?? ''`. Writing `expect(hero?.url ?? '')` — which the
 * no-geoid test two cases below already does — turns the failure green by
 * making the assertion VACUOUS: `''` contains nothing, so the test passes
 * while proving nothing at all. Stubbing is what lets these two cases keep
 * asserting something while never leaving the machine.
 *
 * `fetchWikiImage` reads exactly two things off the response, `.ok` and
 * `.json()`, so the stub is duck-typed rather than a real `Response` — no
 * dependency on what the test environment happens to provide.
 */
const WIKI_STUB_URL = 'https://upload.wikimedia.org/stubbed-fall-through.jpg';

const realFetch = globalThis.fetch;
let wikiFetch: ReturnType<typeof vi.fn>;

beforeEach(() => {
  wikiFetch = vi.fn(async () => ({
    ok: true,
    json: async () => ({ originalimage: { source: WIKI_STUB_URL } }),
  }));
  globalThis.fetch = wikiFetch as unknown as typeof fetch;
});

// ⚠ Restore the real one. A leaked stub would silently disarm any other suite
// that shares this worker.
afterEach(() => { globalThis.fetch = realFetch; });

describe('the generated catalog — every banner is attributed', () => {
  const everyEntry = () => [
    ...Object.entries(CITY_BANNERS),
    ...Object.entries(COUNTY_BANNERS),
    ...Object.entries(STATE_BANNERS),
    ['federal', FEDERAL_BANNER] as const,
  ];

  it('names an author in every credit — the generic string does not satisfy CC BY', () => {
    for (const [key, b] of everyEntry()) {
      expect(b.credit, key).toMatch(/via Wikimedia Commons$/);
      expect(b.credit, key).not.toBe('Wikimedia Commons');
      // "<author>, <licence>, via Wikimedia Commons" — three parts at least.
      expect(b.credit.split(', ').length, key).toBeGreaterThanOrEqual(3);
      // The author slot must not hold a licence. Not hypothetical: Essentials' registry
      // has lines where author and licence are written in the other order, and a
      // positional transcription would publish "CC BY-SA 4.0" as the photographer.
      expect(b.credit.split(', ')[0], key).not.toMatch(/^(CC BY|CC0|public domain)/i);
    }
  });

  it('keeps the modification out of the author and licence', () => {
    // 🔴 A modification must be INDICATED, and it must not be mistaken for part of the
    // licence. It travels in its own field so `credit` stays verbatim.
    for (const [key, b] of everyEntry()) {
      expect(b.credit, key).not.toMatch(/brightened|leveled|levelled/i);
    }
    expect(STATE_BANNERS.VA?.modification).toBe('brightened');
    expect(CITY_BANNERS['seattle|WA']?.modification).toBe('brightened');
  });

  it('keys every city as slug|STATE, so a shared slug cannot cross states', () => {
    for (const key of Object.keys(CITY_BANNERS)) {
      expect(key, key).toMatch(/^[a-z0-9.-]+\|[A-Z]{2}$/);
    }
  });

  it('keys every county as a 5-digit FIPS geoid', () => {
    for (const key of Object.keys(COUNTY_BANNERS)) {
      expect(key, key).toMatch(/^\d{5}$/);
    }
  });

  it('gives no two places the same asset', () => {
    // Two keys resolving to one file is how a city ends up showing another city's
    // photograph under its own name — the tier collision that moved the Seattle,
    // Portland, Austin and Miami frames down a level in the first place.
    //
    // ⚠ Cities and counties are checked SEPARATELY, because a county legitimately
    // appears in both tables: Essentials keeps King County under a name key for the
    // address path and under 53033 for the geoid path, and they are the same photograph.
    const cityPaths = Object.values(CITY_BANNERS).map((b) => b.path);
    expect(new Set(cityPaths).size, 'cities').toBe(cityPaths.length);
    const countyPaths = Object.values(COUNTY_BANNERS).map((b) => b.path);
    expect(new Set(countyPaths).size, 'counties').toBe(countyPaths.length);
  });

  it('keeps every path inside a known bucket prefix', () => {
    // A path points at a CSS background-image, which cannot onerror-fallback, so a typo
    // outside the library is a broken hero rather than a 404 we can recover from.
    for (const [key, b] of everyEntry()) {
      expect(b.path, key).toMatch(/^(cities|counties|states|national|la_county\/building_photos)\/[\w.-]+\.jpg$/);
    }
  });

  it('carries the operator’s focus rather than silently re-centring', () => {
    // A table that copies the filename and drops the focus re-centres every banner an
    // operator framed, and nothing errors. Counties are where almost all of them are.
    const withFocus = Object.values(COUNTY_BANNERS).filter((b) => b.focus);
    expect(withFocus.length).toBeGreaterThan(150);
    for (const [key, b] of Object.entries(COUNTY_BANNERS)) {
      if (b.focus) expect(b.focus, key).toMatch(/^-?[\d.]+(%|px) -?[\d.]+(%|px)$/);
    }
  });
});

describe('historical misattributions — each one cost a real correction', () => {
  it('serves Wisconsin under CC BY-SA 3.0 US, the jurisdiction port and not the bare licence', async () => {
    // 🔴 Essentials publishes the "US" in `license_note`, not in `license`. A generator
    // that drops license_note as "crop metadata" publishes the WRONG LICENCE IDENTIFIER
    // here — this is the assertion that caught it.
    const hero = await getHeroImage(entity('Wisconsin', 'WI', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/WI.jpg`);
    expect(hero?.credit).toBe('Dori, CC BY-SA 3.0 US, via Wikimedia Commons');
  });

  it('discloses the brightness lift where Essentials records one', async () => {
    const hero = await getHeroImage(entity('Virginia', 'VA', 'state'));
    expect(hero?.credit).toBe('Don.s.okeefe, CC BY-SA 3.0, via Wikimedia Commons');
    expect(hero?.modification).toBe('brightened');
  });

  it('credits Washington to the Hurricane Ridge photographer, not the Kerry Park one', async () => {
    // The state banner was RE-SHOT on 2026-08-14: states/WA.jpg was Daniel Schwen's
    // Kerry Park Seattle skyline, and that exact frame moved DOWN to cities/seattle.jpg.
    // Crediting WA to Schwen names the photographer of a different photo — one still in
    // the bucket, one tier below, which is why the stale credit looked plausible.
    const hero = await getHeroImage(entity('Washington', 'WA', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/WA.jpg`);
    expect(hero?.credit).toBe('Iamsridhar, CC BY-SA 3.0, via Wikimedia Commons');
    expect(hero?.credit).not.toContain('Daniel Schwen');
  });

  it('credits Rhode Island to boliyou, not the same-but-for-a-comma Soloviev file', async () => {
    // "Providence, RI skyline.jpg" (boliyou) is the bucket image; "Providence RI
    // skyline.jpg" (Quintin Soloviev) is a different photograph. Two files one comma
    // apart, resolved by image comparison rather than by name similarity.
    const hero = await getHeroImage(entity('Rhode Island', 'RI', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/RI.jpg`);
    expect(hero?.credit).toBe('boliyou, CC BY-SA 2.0, via Wikimedia Commons');
    expect(hero?.credit).not.toContain('Soloviev');
  });

  it('serves Texas the Chisos frame credited to Tlshands, not the Austin photographer', async () => {
    const hero = await getHeroImage(entity('Texas', 'TX', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/TX-v2.jpg`);
    expect(hero?.credit).toBe('Tlshands, CC BY-SA 3.0, via Wikimedia Commons');
    expect(hero?.credit).not.toContain('Sk5893');
  });

  it('follows the four states that were still on a superseded file', async () => {
    // 🔴 FOUND BY THIS CHANGE. Essentials moved GA, IN, MI and MO to a -v2.jpg by a
    // DIFFERENT photographer; the hand-kept table still named the old file and the old
    // author. Nothing could see it: the entry was internally consistent and the old
    // file still exists. The file and the credit now come from one record.
    const expected: Record<string, [string, string]> = {
      GA: ['states/GA-v2.jpg', 'anonymouse1, CC BY-SA 3.0, via Wikimedia Commons'],
      IN: ['states/IN-v2.jpg', 'Diego Delso, CC BY-SA 3.0, via Wikimedia Commons'],
      MI: ['states/MI-v2.jpg', 'Victoria Stauffenberg, Public Domain, via Wikimedia Commons'],
      MO: ['states/MO-v2.jpg', 'Heath Cajandig, CC BY 2.0, via Wikimedia Commons'],
    };
    for (const [abbr, [path, credit]] of Object.entries(expected)) {
      const hero = await getHeroImage(entity(STATE_NAMES[abbr]!, abbr, 'state'));
      expect(hero?.url, abbr).toBe(`${BUCKET}/${path}`);
      expect(hero?.credit, abbr).toBe(credit);
    }
  });

  it('serves Florida the Rookery Bay frame, so the state and Miami are not one photo', async () => {
    const hero = await getHeroImage(entity('Florida', 'FL', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/FL-v2.jpg`);
    expect(hero?.credit).toBe('RW at RookeryBay, CC BY-SA 4.0, via Wikimedia Commons');
    expect(hero?.credit).not.toContain('Euthman');
  });

  it('serves California the re-cropped frame under the unchanged credit', async () => {
    // Same photograph, so Brocken Inaglory stays. Only the crop moved.
    const hero = await getHeroImage(entity('California', 'CA', 'state'));
    expect(hero?.url).toBe(`${BUCKET}/states/CA-v2.jpg`);
    expect(hero?.credit).toBe('Brocken Inaglory, CC BY-SA 4.0, via Wikimedia Commons');
  });

  it('credits all 50 states, and leaves none on the generic string', async () => {
    expect(Object.keys(STATE_NAMES)).toHaveLength(50);
    const missing = Object.keys(STATE_NAMES).filter((a) => !STATE_BANNERS[a]);
    expect(missing).toEqual([]);
    for (const abbr of Object.keys(STATE_NAMES)) {
      const hero = await getHeroImage(entity(STATE_NAMES[abbr]!, abbr, 'state'));
      expect(hero?.credit, abbr).not.toBe('Wikimedia Commons');
    }
  });

  it('has no banner for a state that does not exist', () => {
    expect(Object.keys(STATE_BANNERS).filter((a) => !STATE_NAMES[a])).toEqual([]);
  });

  it('credits the federal banner', async () => {
    // ⚠ TT used to append "leveled and cropped" here. Essentials does not publish that
    // modification for this asset in any field we can read, and inventing one is the
    // same class of error as inventing a credit. Dropped deliberately; if the edit is
    // real, Essentials should record it in `license_note` where it can be read.
    const hero = await getHeroImage(entity('United States', 'US', 'federal'));
    expect(hero?.url).toBe(`${BUCKET}/national/us-capitol-banner-v2.jpg`);
    expect(hero?.credit).toBe('DiscoA340, CC BY-SA 4.0, via Wikimedia Commons');
  });
});

describe('getHeroImage — counties resolve by geoid', () => {
  it('serves an Indiana county its own banner, from its geoid', async () => {
    // 🔴 THE WHOLE POINT OF THIS CHANGE. All 92 Indiana counties had a credited banner
    // published from 2026-12-02 and TT showed none of them: the hand-kept table held
    // seven county keys in total, so every Indiana county fell through to an
    // UNCREDITED Wikipedia courthouse photograph.
    const hero = await getHeroImage(entity('Monroe County', 'IN', 'county', '18105'));
    expect(hero?.url).toBe(`${BUCKET}/counties/monroe-county-in.jpg`);
    expect(hero?.credit).toMatch(/via Wikimedia Commons$/);
    expect(hero?.credit).not.toBe('Wikimedia Commons');
  });

  it('serves a Nebraska county its own banner, from its geoid', async () => {
    const hero = await getHeroImage(entity('Lancaster County', 'NE', 'county', '31109'));
    expect(hero?.url).toBe(`${BUCKET}/counties/lancaster-county-ne.jpg`);
    expect(hero?.credit).toBe('Ammodramus, CC0, via Wikimedia Commons');
    expect(hero?.focus).toBe('50% 79%');
  });

  it('has no banner for Pawnee County, whose photograph was of Colorado', async () => {
    // 31133 was reviewed, chosen, and then withdrawn: the file is the Pawnee Buttes in
    // Weld County, COLORADO. It is `exhausted` upstream and nothing was ever uploaded.
    expect(COUNTY_BANNERS['31133']).toBeUndefined();
    const hero = await getHeroImage(entity('Pawnee County', 'NE', 'county', '31133'));
    // Falls through to the city name join and then to Wikipedia — never to a guess.
    // ⚠ Asserting the fall-through REACHED Wikipedia is what stops this passing
    // vacuously: without it, a bucket hit returning null would look identical.
    expect(wikiFetch).toHaveBeenCalled();
    expect(String(wikiFetch.mock.calls[0]?.[0])).toContain('en.wikipedia.org');
    expect(hero?.url).toBe(WIKI_STUB_URL);
    expect(hero?.url).not.toContain('/counties/');
  });

  it('⛔ returns NULL rather than a guess when Wikipedia cannot be reached', async () => {
    // The offline case, which is what went red in CI. A county with no bucket
    // entry and no reachable Wikipedia must answer null — never another
    // county's photograph, and never a thrown assertion.
    // ⚠ Arthur County, 31005. Checked against the generated table rather than
    // assumed: the first geoid tried here (Garden, 31069) DOES have a banner,
    // and this assertion is what caught it.
    expect(COUNTY_BANNERS['31005']).toBeUndefined();
    wikiFetch.mockImplementation(async () => { throw new Error('getaddrinfo ENOTFOUND'); });
    const hero = await getHeroImage(entity('Arthur County', 'NE', 'county', '31005'));
    expect(hero).toBeNull();
  });

  it('falls through rather than guessing when an entity carries no geoid', async () => {
    // ⚠ An older API response has no geoid. The county must then take the city name
    // path, and if that misses, the Wikipedia path — never another county's photograph.
    const hero = await getHeroImage(entity('Monroe County', 'IN', 'county'));
    // ⚠ Was `hero?.url ?? ''`, which passed whenever the lookup returned
    // nothing — including when the network was simply down. With the fetch
    // stubbed this can assert the real answer.
    expect(wikiFetch).toHaveBeenCalled();
    expect(hero?.url).toBe(WIKI_STUB_URL);
    expect(hero?.url).not.toContain('/counties/');
  });

  it('does not let one state’s county geoid serve another state', async () => {
    // The geoid carries the state in its first two digits, so a mismatched pair simply
    // resolves the geoid's own county. The key is exact; there is no name to confuse.
    const hero = await getHeroImage(entity('Adams County', 'NE', 'county', '18001'));
    expect(hero?.url).toBe(`${BUCKET}/counties/adams-county-in.jpg`);
  });

  it('still serves the older counties that live under cities/, by geoid', async () => {
    // King County and Kitsap County predate the counties/ tier. Essentials keeps them
    // in CURATED_COUNTY under 53033 / 53035 with their original paths.
    const king = await getHeroImage(entity('King County', 'WA', 'county', '53033'));
    expect(king?.url).toBe(`${BUCKET}/cities/king-county.jpg`);
    expect(king?.url).not.toContain('seattle');
    expect(king?.credit).toBe('Kpsudeep, CC BY-SA 4.0, via Wikimedia Commons');
    expect(king?.modification).toBe('brightened');
  });

  it('serves a county that has no geoid-keyed entry through its name, as before', async () => {
    // Dane County is in Essentials' CURATED_COUNTY (55025) and also under a name key.
    const hero = await getHeroImage(entity('Dane County', 'WI', 'county', '55025'));
    expect(hero?.url).toBe(`${BUCKET}/cities/dane-county.jpg`);
    expect(hero?.credit).toBe('Corey Coyle, CC BY 3.0, via Wikimedia Commons');
  });
});

describe('getHeroImage — cities still resolve by name', () => {
  it('serves Madison WI from the library, credited to its author', async () => {
    const hero = await getHeroImage(entity('Madison', 'WI'));
    expect(hero?.url).toBe(`${BUCKET}/cities/madison.jpg`);
    expect(hero?.credit).toBe('John Benson, CC BY 2.5, via Wikimedia Commons');
  });

  it('honours the versioned filename for Bend OR rather than the slug', async () => {
    const hero = await getHeroImage(entity('Bend', 'OR'));
    expect(hero?.url).toBe(`${BUCKET}/cities/bend-v2.jpg`);
    expect(hero?.url).not.toContain('/bend.jpg');
    expect(hero?.credit).toBe('Spencer Dahl, CC BY-SA 3.0, via Wikimedia Commons');
  });

  it('serves the four legacy la_county assets, which are not under cities/', async () => {
    const expected: Record<string, [string, string]> = {
      'Los Angeles': ['la_county/building_photos/0644000-skyline.jpg', 'Adoramassey, CC BY-SA 4.0, via Wikimedia Commons'],
      Pomona: ['la_county/building_photos/0658072.jpg', 'Cliffo, CC BY 2.5, via Wikimedia Commons'],
      Torrance: ['la_county/building_photos/0680000.jpg', 'Thurifer, CC BY-SA 4.0, via Wikimedia Commons'],
      Carson: ['la_county/building_photos/0611530.jpg', 'The Front Page Online, CC BY-SA 4.0, via Wikimedia Commons'],
    };
    for (const [name, [path, credit]] of Object.entries(expected)) {
      const hero = await getHeroImage(entity(name, 'CA'));
      expect(hero?.url, name).toBe(`${BUCKET}/${path}`);
      expect(hero?.credit, name).toBe(credit);
    }
  });

  it('slugifies multi-word names', async () => {
    const hero = await getHeroImage(entity('Long Beach', 'CA'));
    expect(hero?.url).toBe(`${BUCKET}/cities/long-beach.jpg`);
    expect(hero?.credit).toContain('Christophe.Finot');
  });

  it('is state-scoped, so a shared slug cannot serve the wrong city', () => {
    // Glendale CA is curated; Glendale AZ is not. The key carries the state.
    expect(CITY_BANNERS['glendale|CA']).toBeDefined();
    expect(CITY_BANNERS['glendale|AZ']).toBeUndefined();
  });

  it('shows nothing for the three banners Essentials publishes with no author', () => {
    // 🔴 A BANNER WE CANNOT CREDIT IS A BANNER WE CANNOT SHOW. The hand-kept table named
    // an author for all three; Essentials says it has none for them, and Essentials is
    // the source. They go to the Wikipedia path until an author is established.
    for (const key of ['portland|ME', 'springfield|MO', 'west-valley-city|UT']) {
      expect(CITY_BANNERS[key], key).toBeUndefined();
    }
  });

  it('leaves the still-uncovered WA entities out rather than inventing a slug', () => {
    // Inventing a slug points a CSS background-image at a 400, and a background-image
    // cannot onerror-fallback.
    for (const slug of ['tacoma', 'spokane', 'vancouver', 'bellevue', 'kent', 'everett']) {
      expect(CITY_BANNERS[`${slug}|WA`], slug).toBeUndefined();
    }
  });

  it('returns null for a nonprofit rather than a place banner', async () => {
    expect(await getHeroImage(entity('Empowered Vote', 'CA', 'nonprofit'))).toBeNull();
  });
});

describe('getHeroBgPosition — the crop belongs to the photograph', () => {
  it('returns the focus of the resolved image', async () => {
    const hero = await getHeroImage(entity('Lancaster County', 'NE', 'county', '31109'));
    expect(getHeroBgPosition(hero)).toBe('50% 79%');
  });

  it('returns null for an image with no focus, and for no image at all', async () => {
    const hero = await getHeroImage(entity('Wisconsin', 'WI', 'state'));
    expect(getHeroBgPosition(hero)).toBeNull();
    expect(getHeroBgPosition(null)).toBeNull();
  });
});

/**
 * Resolve a hero banner image for a municipality.
 *
 * Priority:
 *   1. entity.hero_image_url — an explicit per-entity override from the DB.
 *   2. The org's shared, licensed banner bucket (Supabase Storage) — the
 *      authoritative, QA'd, Wikimedia-sourced image library shared across
 *      Empowered Vote apps. All 50 states, the federal band, and a curated
 *      (growing) set of cities are covered. See docs/shared-banner-assets.md
 *      in the `essentials` repo; catalog source of truth is that repo's
 *      src/lib/buildingImages.js. We gate on a known-covered list rather than
 *      probing (a CSS background-image can't onerror-fallback), so uncovered
 *      places never point at a 404.
 *   3. Fallback: a live Wikipedia REST lookup, for places not yet in the
 *      bucket. Slower/unlicensed — retained only so coverage never regresses.
 *   4. null — the caller renders a neutral gradient.
 *
 * Results are cached in-memory so each entity is resolved at most once per
 * session.
 */

import type { Municipality } from '../types/budget';

/** A resolved hero banner + the attribution credit to display, if any. */
export interface HeroImage {
  url: string;
  /** Human credit line to surface (e.g. "Wikimedia Commons"), or null when
   *  the source is a DB override of unknown provenance. */
  credit: string | null;
  /**
   * A modification Essentials made to the licensor's image, e.g. "brightened", or null.
   * 🔴 CC BY and CC BY-SA ask that modifications be INDICATED. It is a separate field
   * rather than part of `credit` so that author and licence stay verbatim.
   */
  modification?: string | null;
  /**
   * The operator's crop, as a CSS background-position, or null for the centre.
   * 🔴 PART OF THE CROP, NOT DECORATION. Essentials' registry says so in capitals: a
   * table that carries the filename and drops the focus silently re-centres every
   * banner an operator framed. The hero box is a wide band, so the difference is large.
   */
  focus?: string | null;
}

const cache = new Map<string, HeroImage | null>();

/** State abbreviation → full name for Wikipedia article titles */
export const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas',
  CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming',
};

/**
 * Override Wikipedia article titles for cities where the standard article's
 * lead image is unrepresentative (e.g. Hollywood sign for all of Los Angeles).
 * Key format: "Name|STATE"
 *
 * Los Angeles is dormant as of 2026-09-11 — it now resolves from the bucket, so the
 * Wikipedia path is never reached for it. Kept rather than deleted: it costs nothing
 * and stays correct if that curated entry is ever withdrawn. Unlike a
 * background-position override, a stale entry here cannot mis-frame a live banner.
 */
const CITY_WIKI_OVERRIDES: Record<string, string> = {
  'Los Angeles|CA': 'Los Angeles skyline',
};

/**
 * Per-city CSS background-position overrides for when the default center crop
 * misses the subject (e.g. a skyline shot with foreground trees).
 * Key format: "Name|STATE"
 *
 * ⚠ AN OVERRIDE HERE IS TIED TO ONE IMAGE, NOT TO THE CITY. It is applied by
 * `getHeroBgPosition` regardless of which source won in `getHeroImage`, so a value
 * tuned for the Wikipedia fallback keeps being applied after that city gains a bucket
 * banner — silently re-framing a different photograph.
 *
 * Empty since 2026-09-11. 'Los Angeles|CA' held 'center 30%', tuned for the Wikipedia
 * article image back when LA had no curated asset. LA now serves
 * la_county/building_photos/0644000-skyline.jpg, which is 1600x520 (3.08:1) against a
 * 3.148:1 hero — it already fills the band with ~2% to spare and wants the default
 * centre. Removed rather than retuned: the bucket assets are pre-cropped for
 * `object-fit: cover`, so needing an override generally means the ASSET is wrong and
 * the fix belongs upstream in essentials, not here.
 */
/**
 * Returns a CSS background-position for a resolved hero, or null for the centre.
 *
 * 🔴 IT TAKES THE IMAGE, NOT THE ENTITY, AND THAT IS THE FIX. This used to read a
 * per-city override map keyed on the place name, which applied "regardless of which
 * source won in getHeroImage" — so a position tuned for a Wikipedia photograph kept
 * being applied after that city gained a bucket banner, framing the new image to a
 * target chosen for the old one. A crop belongs to a photograph; now it travels with it.
 *
 * The value comes from Essentials, where an operator set it on the rendered band. The
 * Wikipedia fallback carries none and keeps the centre crop it always had.
 */
export function getHeroBgPosition(hero: HeroImage | null): string | null {
  return hero?.focus ?? null;
}

/**
 * Build candidate Wikipedia article titles for a municipality.
 * Wikipedia uses different naming conventions depending on entity type:
 *   City: "Bloomington, Indiana"
 *   County: "Monroe County, Indiana"
 *   Township: "Perry Township, Monroe County, Indiana"
 */
function buildSearchTitles(entity: Municipality): string[] {
  const stateFull = STATE_NAMES[entity.state.toUpperCase()] ?? entity.state;
  const titles: string[] = [];

  const cityOverride = CITY_WIKI_OVERRIDES[`${entity.name}|${entity.state.toUpperCase()}`];
  if (cityOverride) {
    titles.push(cityOverride);
    return titles;
  }

  switch (entity.entity_type) {
    case 'county':
      // "Monroe County, Indiana"
      titles.push(`${entity.name}, ${stateFull}`);
      // Some counties don't include "County" in the name field
      if (!entity.name.toLowerCase().includes('county')) {
        titles.push(`${entity.name} County, ${stateFull}`);
      }
      break;
    case 'township':
      // "Perry Township, Monroe County, Indiana" — but we don't have the county
      // so try with and without "Township"
      titles.push(`${entity.name}, ${stateFull}`);
      if (!entity.name.toLowerCase().includes('township')) {
        titles.push(`${entity.name} Township, ${stateFull}`);
      }
      break;
    case 'state':
      // State entities: use just the state name (e.g. "Indiana")
      titles.push(entity.name);
      titles.push(`${entity.name} (state)`);
      return titles; // return early � state fallback to stateFull would duplicate
    default:
      // city, town, school_district, library, etc.
      titles.push(`${entity.name}, ${stateFull}`);
      break;
  }

  // Fallback: just the state (for very small entities with no Wikipedia page)
  titles.push(stateFull);

  return titles;
}

/**
 * Try fetching an image URL from Wikipedia for a given article title.
 * Returns the image URL or null if not found.
 */
async function fetchWikiImage(title: string): Promise<string | null> {
  try {
    const encoded = encodeURIComponent(title.replace(/ /g, '_'));
    const resp = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`,
      { headers: { 'Accept': 'application/json' } }
    );
    if (!resp.ok) return null;

    const data = await resp.json();
    // Prefer originalimage for higher resolution hero banners
    const url = data.originalimage?.source ?? data.thumbnail?.source ?? null;
    return url;
  } catch {
    return null;
  }
}

// ── Shared banner bucket (Empowered Vote org assets) ──

// ── Shared banner library (Empowered Vote org assets) ───────────────────────────────
//
// 🔴🔴 THIS USED TO BE ~530 LINES OF HAND-TRANSCRIBED CREDITS, AND TRANSCRIPTION
// PUBLISHED THE WRONG PHOTOGRAPHER TWICE — Washington on 2026-08-16, Texas on
// 2026-09-10. Essentials swaps a photograph behind a stable URL, so the snapshot went
// stale with no deploy, no commit and no 404 on our side: nothing could see it. TT ran
// three weeks crediting Texas to the previous banner's author.
//
// The tables below are now DERIVED from Essentials' published catalog by
// `npm run gen:banners`. Do not hand-edit banners.generated.ts, and do not copy credits
// out of Essentials' registry comments or another app's table — both have been wrong.
//
// ⚠ Four states were still pointing at a superseded file when the generator first ran
// (GA, IN, MI, MO all moved to a `-v2.jpg` by a DIFFERENT photographer). The file and
// the credit now come from one record, so they cannot drift apart again.
import {
  FEDERAL_BANNER,
  STATE_BANNERS,
  COUNTY_BANNERS,
  CITY_BANNERS,
  type SharedBanner,
} from './banners.generated';

/** Public, unauthenticated Supabase Storage base for the shared banner library.
 *  Lives in the same Supabase project this app already uses. */
const BANNER_BASE =
  'https://kxsdzaojfaibhuzmclfq.storage.supabase.co/storage/v1/object/public/politician_photos';

/**
 * The credit on the Wikipedia fallback. It names no author, which CC BY and CC BY-SA
 * require, so reaching it is a gap rather than a normal outcome.
 *
 * 🔴 IT USED TO SAY NOTHING REACHED IT, AND THE COUNTY TIER MADE THAT FALSE. Every one
 * of the 92 Indiana counties fell past the hand-kept table to this string, while a
 * credited banner for each sat published and unused. That is what this change fixes.
 * It stays as the safe default for a place the shared library does not cover.
 */
const WIKIMEDIA_CREDIT = 'Wikimedia Commons';

/** Turns a generated entry into the shape the hero renderer consumes. */
const heroOf = (b: SharedBanner): HeroImage => ({
  url: `${BANNER_BASE}/${b.path}`,
  credit: b.credit,
  modification: b.modification ?? null,
  focus: b.focus ?? null,
});

const toSlug = (name: string) => name.toLowerCase().trim().replace(/\s+/g, '-');

/**
 * Every curated place banner in the shared bucket, keyed "slug|STATE" — one entry
 * per banner carrying BOTH its filename and its credit.
 *
 * ONE TABLE ON PURPOSE. This was three parallel structures (a Set of covered keys,
 * a filename-override map and a credit map) that had to be edited in lockstep, which
 * is survivable at 20 entries and is how the next silent drift happens at 157. Here a
 * banner cannot exist without a credit, and a credit cannot outlive its banner, by
 * construction rather than by assertion.
 *
 * State-scoped so a shared slug (Glendale CA vs Glendale AZ, Portland OR vs Portland
 * ME, Springfield MA vs Springfield MO) can never serve the wrong city's photograph.
 * `file` is present only where the asset is NOT at `cities/<slug>.jpg`; essentials
 * versions or disambiguates a filename rather than overwriting, because an in-place
 * overwrite does not reliably purge the CDN.
 *
 * ── PROVENANCE ──────────────────────────────────────────────────────────────────
 * Transcribed 2026-09-10 from the essentials banner registry (`src/lib/
 * buildingImages.js`, `CURATED_LOCAL` + the credit comment blocks above it), which is
 * the operator-certified record of what was uploaded. Verbatim author and licence,
 * never reconstructed and never inferred from a filename — TT renders these lines as
 * public credits, so an error here is a wrong author on our site.
 *
 * Every one of the 157 assets was HEAD-probed on 2026-09-10 and returned 200/206, and
 * no two keys share a file. Never add a key ahead of an asset: a CSS background-image
 * pointed at a 400 cannot onerror-fallback.
 *
 * Re-deriving the table independently reproduced all 22 previously-published credits
 * unchanged, which is the main evidence the transcription is faithful.
 *
 * ── TWO NORMALISATIONS, both of source-notes rather than names ──────────────────
 * The registry writes two authors with a provenance note attached: "Wikimedia user
 * ASDFGH" (West Covina) and "Rgper22008 (Wikimedia Commons)" (South Tucson). The note
 * is dropped because this credit already ends in "via Wikimedia Commons"; the name is
 * untouched.
 *
 * ── MODIFICATIONS ARE DISCLOSED ─────────────────────────────────────────────────
 * CC BY / CC BY-SA ask that adaptations be indicated, so where the registry records an
 * edit it is carried into the credit: brightened (Seattle, King County, Union Grove),
 * leveled (Newton, Lynn) and both (San Diego). Cropping to the panoramic frame is
 * inherent to the format and is not called out per-image.
 *
 * ── WHAT IS ABSENT: NOTHING ─────────────────────────────────────────────────────
 * All 181 of the registry's state-scoped variants are here, every one with a named
 * author. There is no unattributed banner left to ship.
 *
 * It was 24 absent on 2026-09-10 and is 0 today, and none of that was fixed here:
 * essentials closed every gap TT reported (their #127, #128 and #129) — all 19
 * unattributed Utah banners recovered, all four la_county credits recovered, and both
 * reversed Georgia field orders fixed. That round trip — note out, fixes back,
 * re-transcribe — is the mechanism this table depends on, and it is strictly better
 * than guessing at a credit locally. When the registry cannot attribute an image, the
 * move is to say so upstream and leave the key out until it can.
 *
 * ⚠ SO THE "0 ABSENT" NUMBER IS A SNAPSHOT, NOT A PROPERTY. The registry keeps
 * growing. A future batch can arrive unattributed exactly as UT Wave 2 did, and the
 * count assertion in the tests is what will notice.
 */
/** Build a shared-bucket banner for entities we know are covered, else null.
 *  Returns the credit alongside the URL so per-image attribution can override the
 *  generic one — the two must be chosen together or a banner can be shown under the
 *  wrong author. */
function bucketBanner(entity: Municipality): HeroImage | null {
  switch (entity.entity_type) {
    case 'federal':
      return heroOf(FEDERAL_BANNER);

    case 'state': {
      const abbr = entity.state.toUpperCase();
      const b = STATE_BANNERS[abbr];
      return b ? heroOf(b) : null;
    }

    case 'nonprofit':
      return null;

    case 'county': {
      // 🔴 COUNTIES JOIN ON THE GEOID, NOT ON THE NAME. Essentials keys its county tier
      // by Census FIPS and `/treasury/cities` serves one per entity, so this is an exact
      // key with no slug guessing in it. A name join would miss by construction:
      // Essentials stores Palm Beach County as `palm-beach-fl` and Adams County as
      // `adams-county-ne`, so one slug rule cannot match both.
      //
      // ⚠ An entity with no geoid falls through to the city path and then to Wikipedia,
      // which is the old behaviour — never a guess at a different county's photograph.
      if (entity.geoid) {
        const b = COUNTY_BANNERS[entity.geoid];
        if (b) return heroOf(b);
      }
      return cityBanner(entity);
    }

    default:
      return cityBanner(entity);
  }
}

/** The name join, kept for cities because neither side holds a place key for them. */
function cityBanner(entity: Municipality): HeroImage | null {
  const b = CITY_BANNERS[`${toSlug(entity.name)}|${entity.state.toUpperCase()}`];
  return b ? heroOf(b) : null;
}

/**
 * Resolve a hero banner for a municipality: DB override → shared bucket →
 * Wikipedia fallback → null. Caches the result per session.
 */
export async function getHeroImage(entity: Municipality): Promise<HeroImage | null> {
  // 1. Explicit per-entity override from the DB always wins.
  if (entity.hero_image_url) return { url: entity.hero_image_url, credit: null };

  // 2. Non-geographic entities have no place banner — gradient fallback.
  if (entity.entity_type === 'nonprofit') return null;

  // 🔴 THE GEOID IS PART OF THE KEY BECAUSE IT IS PART OF THE ANSWER. A county now
  // resolves from its geoid, so two entities with the same name, state and type but
  // different geoids are different banners — and an entity that gains a geoid between
  // two calls must not be served the pre-geoid result. Caught by the fallback test,
  // which passed vacuously against a cache that could not tell the two apart.
  const cacheKey = `${entity.name}|${entity.state}|${entity.entity_type}|${entity.geoid ?? ''}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  // 3. Prefer the org's curated, licensed shared-bucket banner.
  const bucketHero = bucketBanner(entity);
  if (bucketHero) {
    cache.set(cacheKey, bucketHero);
    return bucketHero;
  }

  // 4. Fallback: live Wikipedia lookup for places not yet in the bucket.
  const titles = buildSearchTitles(entity);
  for (const title of titles) {
    const url = await fetchWikiImage(title);
    if (url) {
      const hero: HeroImage = { url, credit: WIKIMEDIA_CREDIT };
      cache.set(cacheKey, hero);
      return hero;
    }
  }

  // No image found — cache null to avoid retrying.
  cache.set(cacheKey, null);
  return null;
}

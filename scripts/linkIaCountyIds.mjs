/**
 * Link Iowa's 947 cities to their 99 counties via `treasury.municipalities.county_id`.
 *
 * NO SHEBANG — a test imports the pure helpers.
 *
 * Usage:
 *   node scripts/linkIaCountyIds.mjs            # dry run
 *   node scripts/linkIaCountyIds.mjs --commit   # write
 *
 * Linking is what gives a county page the list of cities inside it. Iowa's
 * cities carried `county_id` NULL until the counties existed to point at.
 *
 * ── ⚠⚠⚠ O'BRIEN COUNTY IS PUBLISHED FIVE DIFFERENT WAYS ──────────────────
 *
 * Four of them are in the county datasets and the FIFTH is only in the city
 * registry, with a space after the apostrophe:
 *
 *     O'BRIEN     939, 937            county files, apostrophe
 *     OBRIEN      936, 938            county files, no apostrophe
 *     Obrien      936 FY2018-FY2021   title case
 *     O' BRIEN    the CITY registry   APOSTROPHE THEN A SPACE
 *
 * Matching on trim+uppercase resolves four and misses the city spelling, which
 * strands all EIGHT cities in that county (Archer, Calumet, Hartley, Paullina,
 * Primghar, Sanborn, Sheldon, Sutherland) and leaves the county itself with no
 * children — a county page that looks like it governs nowhere.
 *
 * ⭐ So the key strips EVERYTHING that is not a letter. That is only safe
 * because no two of the 99 collide once stripped, which a test asserts rather
 * than assumes: `Black Hawk`/`Buena Vista`/`Cerro Gordo`/`Des Moines`/
 * `Palo Alto`/`Van Buren` all stay distinct.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { IA_DOM_ENTITIES } from './data/iaDomEntities.mjs';
import { IA_COUNTY_ENTITIES } from './data/iaDomCountyEntities.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Normalise a county name to a comparison key.
 *
 * ⚠ Strips every non-letter — punctuation, spacing and case all vary across
 * the five files. See the header for why `O' BRIEN` makes this necessary.
 *
 * @param {string} name
 * @returns {string}
 */
export function countyKey(name) {
  return String(name ?? '').toUpperCase().replace(/[^A-Z]/g, '');
}

/**
 * key -> county FIPS, built from the county registry's canonical names AND
 * every alias it recorded. Never a second hand-written list.
 */
export const COUNTY_BY_KEY = new Map();
for (const c of IA_COUNTY_ENTITIES) {
  COUNTY_BY_KEY.set(countyKey(c.name.replace(/ County$/i, '')), c.fips);
  for (const alias of c.aliases) COUNTY_BY_KEY.set(countyKey(alias), c.fips);
}

/**
 * @param {string} cityCountyName  the `county` field of a city registry entry
 * @returns {string | undefined} the 5-digit county FIPS
 */
export function countyFipsForCityCounty(cityCountyName) {
  const key = countyKey(cityCountyName);
  return key ? COUNTY_BY_KEY.get(key) : undefined;
}

function loadEnv() {
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of readFileSync(path.join(ROOT, f), 'utf8').split('\n')) {
        const [k, ...v] = line.split('=');
        if (k && v.length && !process.env[k.trim()]) process.env[k.trim()] = v.join('=').trim();
      }
    } catch { /* absent is fine */ }
  }
}

async function main() {
  const { values } = parseArgs({ options: { commit: { type: 'boolean', default: false } } });

  // ⚠⚠ RESOLVE EVERY CITY BEFORE WRITING ANY. A partial link is how a county
  // page silently shows SOME of its cities, which looks like data rather than
  // like a bug.
  const unresolved = IA_DOM_ENTITIES.filter((c) => !countyFipsForCityCounty(c.county));
  if (unresolved.length) {
    throw new Error(
      `Iowa county links: ${unresolved.length} cities do not resolve to a county — `
      + `${unresolved.slice(0, 5).map((c) => `${c.name} ("${c.county}")`).join(', ')}`
      + `${unresolved.length > 5 ? ', …' : ''}. Refusing a partial link.`,
    );
  }

  const byCounty = new Map();
  for (const city of IA_DOM_ENTITIES) {
    const fips = countyFipsForCityCounty(city.county);
    byCounty.set(fips, (byCounty.get(fips) ?? 0) + 1);
  }
  process.stdout.write(
    `Iowa county links: ${IA_DOM_ENTITIES.length} cities resolve to ${byCounty.size} counties, `
    + '0 unresolved.\n',
  );

  if (!values.commit) {
    process.stdout.write('   dry run — nothing written\n');
    return;
  }

  loadEnv();
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are required.');
  const db = createClient(url, key, { auth: { persistSession: false } });

  // county FIPS -> municipalities.id
  const { data: counties, error: cErr } = await db.schema('treasury').from('municipalities')
    .select('id, geoid').eq('state', 'IA').eq('entity_type', 'county');
  if (cErr) throw new Error(`county lookup: ${cErr.message}`);
  const idByFips = new Map(counties.map((c) => [c.geoid, c.id]));
  if (idByFips.size !== 99) {
    throw new Error(
      `Iowa county links: found ${idByFips.size} counties in the database, expected 99. `
      + 'Run scripts/seedIaCounties.mjs --commit first.',
    );
  }

  let linked = 0;
  let missing = 0;
  for (const city of IA_DOM_ENTITIES) {
    const countyId = idByFips.get(countyFipsForCityCounty(city.county));
    const { data: rows, error } = await db.schema('treasury').from('municipalities')
      .update({ county_id: countyId })
      .eq('state', 'IA')
      .eq('entity_type', 'city')
      .eq('name', city.name)
      .select('id');
    if (error) throw new Error(`link ${city.name}: ${error.message}`);
    if (!rows || rows.length === 0) missing += 1;
    else linked += rows.length;
  }

  process.stdout.write(`   linked ${linked} city rows, ${missing} city names not found\n`);
}

if (process.argv[1]?.endsWith('linkIaCountyIds.mjs')) main();

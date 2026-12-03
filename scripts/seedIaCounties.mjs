/**
 * NO SHEBANG — a test imports this module for its pure helpers, and the repo
 * forbids a shebang on anything a test imports (tests/waSao.test.mjs). It is
 * still run directly: `node scripts/seedIaCounties.mjs` needs no shebang.
 *
 * Creates Iowa's 99 county governments in treasury.municipalities.
 *
 * Usage:
 *   node scripts/seedIaCounties.mjs            # dry run, prints the payloads
 *   node scripts/seedIaCounties.mjs --commit   # write
 *
 * Idempotent: re-running updates the existing rows rather than duplicating.
 * Iowa previously held 947 cities and one state node and ZERO counties, so all
 * 99 of these are new and nothing here risks disturbing an existing row.
 *
 * ── ⚠⚠ WHY THIS IS A SEPARATE SCRIPT AND NOT THE LOADER'S JOB ─────────────
 *
 * `scripts/lib/ensureMunicipality.mjs` passes only name/state/entityType/
 * population/source/sourceEntityKey to `treasury_ensure_municipality` — it
 * carries **no geoid**. Counties minted through the loader's ordinary path
 * would land with `geoid` NULL and `population` 0, which breaks the geofence
 * match and every per-capita figure. `scripts/seedHiCounties.mjs` is the
 * precedent for doing it as a direct upsert instead, and this follows it.
 *
 * ── ⭐ THE GEOID IS NOT DERIVED, IT IS PUBLISHED ──────────────────────────
 *
 * Iowa DOM prints `county_fips_code` on every row of all four county datasets,
 * and it is already the 5-digit state+county GEOID (19001, 19003, …). Nothing
 * here computes a geoid; it is carried through from the publisher and then
 * CHECKED against the Census Bureau's own county list.
 *
 * ── ⚠ `entity_type` IS IDENTITY-LOAD-BEARING ─────────────────────────────
 *
 * `treasury_ensure_municipality` keys on it, so a wrong value MINTS A SECOND
 * GOVERNMENT rather than mislabelling this one. All 99 are plain `county`:
 * Iowa has no consolidated city-county, so none of the San Francisco /
 * Philadelphia / Honolulu reasoning applies.
 *
 * `county_id` is null for all 99 — these ARE the counties.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { IA_COUNTY_ENTITIES, IA_COUNTY_STATE } from './data/iaDomCountyEntities.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * US Census Bureau Population Estimates Program, Vintage 2025 —
 * `co-est2025-alldata.csv`, SUMLEV=050, STATE=19, POPESTIMATE2025.
 *
 * ⚠ Counties are nameable in every vintage, so the ladder's "newest vintage
 * that CAN name this government" rule resolves to simply the newest one here.
 */
export const COUNTY_POP_FILE = path.join(ROOT, 'cache/co-est2025-alldata.csv');
export const POPULATION_YEAR = 2025;
export const COUNTY_BASIS = 'census-pep-050-exact';

/**
 * Read the Census Bureau's Iowa county populations, keyed on the 5-digit FIPS.
 *
 * ⚠⚠ ZERO-PAD. `STATE` and `COUNTY` are printed without leading zeros in some
 * vintages; concatenating them raw yields `191` for Adair rather than `19001`.
 *
 * ⚠ This reads gitignored `cache/`, which is why NO TEST may call it. The
 * pure helpers below take the map as an argument so they stay testable.
 *
 * @param {string} [file]
 * @returns {Map<string, {name: string, population: number}>}
 */
export function readIaCountyPopulations(file = COUNTY_POP_FILE) {
  const text = readFileSync(file, 'latin1');
  const [head, ...lines] = text.split(/\r?\n/).filter((l) => l.trim());
  const cols = head.split(',');
  const ix = (n) => cols.indexOf(n);
  const out = new Map();
  for (const line of lines) {
    const f = line.split(',');
    if (f[ix('SUMLEV')] !== '050' || f[ix('STATE')] !== '19') continue;
    const fips = f[ix('STATE')].padStart(2, '0') + f[ix('COUNTY')].padStart(3, '0');
    out.set(fips, {
      name: f[ix('CTYNAME')].trim(),
      population: Number(f[ix(`POPESTIMATE${POPULATION_YEAR}`)]),
    });
  }
  return out;
}

/**
 * Build the 99 municipalities rows. PURE — takes the census map, touches no
 * disk and no database, so every decision above is testable.
 *
 * ⚠⚠ REFUSES rather than seeding a county the Census Bureau does not list, or
 * leaving one of the 99 unseeded. A partial seed is worse than none: the
 * loader would then refuse mid-sweep having already written part of a year.
 *
 * @param {Map<string, {name: string, population: number}>} censusByFips
 * @returns {object[]}
 */
export function seedPayloads(censusByFips) {
  const missing = IA_COUNTY_ENTITIES.filter((e) => !censusByFips.has(e.fips));
  if (missing.length) {
    throw new Error(
      `Iowa counties: ${missing.length} county FIPS are not in the Census file — `
      + `${missing.map((m) => `${m.fips} ${m.name}`).join(', ')}. `
      + 'Refusing to seed a partial roster.',
    );
  }
  if (IA_COUNTY_ENTITIES.length !== 99) {
    throw new Error(
      `Iowa counties: registry holds ${IA_COUNTY_ENTITIES.length}, expected 99.`,
    );
  }

  return IA_COUNTY_ENTITIES.map((e) => {
    const census = censusByFips.get(e.fips);
    // ⭐ An independent check on the registry: the publisher's name and the
    // Census Bureau's must agree, or one of the two is about the wrong county.
    if (census.name.toLowerCase() !== e.name.toLowerCase()) {
      throw new Error(
        `Iowa counties: FIPS ${e.fips} is "${e.name}" in the DOM registry and `
        + `"${census.name}" in the Census file. One of them names the wrong county.`,
      );
    }
    return {
      name: e.name,
      state: IA_COUNTY_STATE,
      entity_type: 'county',
      county_id: null,
      population: census.population,
      population_year: POPULATION_YEAR,
      geoid: e.geoid,
      geoid_basis: COUNTY_BASIS,
    };
  });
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
  const payloads = seedPayloads(readIaCountyPopulations());

  process.stdout.write(`Iowa counties: ${payloads.length} payloads built.\n`);
  process.stdout.write(
    `   e.g. ${payloads[0].name} geoid=${payloads[0].geoid} pop=${payloads[0].population}\n`
    + `        ${payloads[98].name} geoid=${payloads[98].geoid} pop=${payloads[98].population}\n`,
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

  let inserted = 0;
  let updated = 0;
  for (const p of payloads) {
    const { data: existing, error: lookupError } = await db.schema('treasury')
      .from('municipalities')
      .select('id')
      .eq('state', p.state)
      .eq('entity_type', p.entity_type)
      .eq('name', p.name)
      .maybeSingle();
    if (lookupError) throw new Error(`lookup ${p.name}: ${lookupError.message}`);

    if (existing) {
      const { error } = await db.schema('treasury').from('municipalities')
        .update({
          population: p.population,
          population_year: p.population_year,
          geoid: p.geoid,
          geoid_basis: p.geoid_basis,
        })
        .eq('id', existing.id);
      if (error) throw new Error(`update ${p.name}: ${error.message}`);
      updated += 1;
    } else {
      const { error } = await db.schema('treasury').from('municipalities').insert(p);
      if (error) throw new Error(`insert ${p.name}: ${error.message}`);
      inserted += 1;
    }
  }

  process.stdout.write(`   inserted ${inserted}, updated ${updated}\n`);
}

if (process.argv[1]?.endsWith('seedIaCounties.mjs')) main();

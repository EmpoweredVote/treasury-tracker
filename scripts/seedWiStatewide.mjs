/**
 * Create every Wisconsin city, village and county that files a CMREB report —
 * 679 governments — in `treasury.municipalities`, each linked to its county.
 *
 * NO SHEBANG — tests/wiStatewide.test.mjs imports from here, and a `#!` on any
 * module a test imports breaks `npm test` on Windows.
 *
 * Usage:
 *   node scripts/seedWiStatewide.mjs --dry-run
 *   node scripts/seedWiStatewide.mjs
 *
 * Mirrors scripts/seedPaStatewide.mjs. Three things are specific to Wisconsin.
 *
 * ── ⭐ 1. IDENTITY GOES THROUGH THE DOR'S OWN KEY, NOT THE NAME ─────────────
 *
 * PA and FL insert by name. This seeder calls `treasury_ensure_municipality`
 * with `p_source_entity_key = WI-DOR-<CountyCode>-<MuniCode>`, because the
 * roster build already caught DOR re-spelling one: **"Marathon" (CY2023) became
 * "Marathon City" (CY2024)**. Keyed by name that is a forked city with its
 * history split at the boundary and nothing failing — the exact Minnesota shape
 * scripts/lib/ensureMunicipality.mjs was written for. Keyed by the DOR code it
 * is a non-event.
 *
 * ── ⭐⭐ 2. EVERY TOWN MUST CARRY ITS COUNTY ────────────────────────────────
 *
 * 145 Wisconsin town names are shared across county lines (twelve Towns of
 * Lincoln) against UNIQUE (lower(name), state, entity_type), so a town is
 * seeded as `Lincoln, Adams County` — PA's form, which stores
 * `Franklin Township, Adams County` and qualifies all 1,547 of its townships.
 *
 * ⚠⚠ This seeder REFUSES a bare town name. An unqualified `Lincoln` would not
 * fail loudly: it would MATCH one of the twelve already seeded and silently
 * attach a second government's budget rows to the first one's entity. That is
 * worse than a crash, so it is checked before anything is written.
 *
 * ── ⚠ 3. A CITY OR VILLAGE MAY STRADDLE COUNTY LINES ───────────────────────
 *
 * CMREB prints one `CountyName` per row — the government's home county — and
 * the bulletin warns a county's population may exceed the sum of its
 * municipalities for exactly this reason. `county_id` therefore records the
 * home county as published; it is not a claim of exclusive territory, and no
 * population here is ever derived by addition.
 */

import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WI_STATEWIDE_ENTITIES, WI_STATE } from './data/wiStatewideEntities.mjs';
import { ensureMunicipality, assertNoNewForks } from './lib/ensureMunicipality.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The publisher string recorded against the DOR's stable unit id. */
export const WI_SOURCE = 'Wisconsin DOR CMREB';

/** Types whose name MUST end in ", <County> County" — see header note 2. */
export const COUNTY_QUALIFIED_TYPES = new Set(['town', 'township']);

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

/**
 * ⚠⚠ The roster gate, run before anything is written.
 *
 * The town check is the important one. A bare `Lincoln` does NOT fail loudly —
 * `resolveMunicipality` would match whichever Town of Lincoln was seeded first
 * and hang a second government's budget rows off it. Twelve governments would
 * silently become one, every total after the first overwriting the last, and
 * every figure would still tie against its own workbook row.
 */
export function assertSeedableRoster(entities) {
  const unqualified = entities.filter(
    (e) => COUNTY_QUALIFIED_TYPES.has(e.entityType) && !/, .+ County$/.test(e.name));
  if (unqualified.length) {
    throw new Error(
      `${unqualified.length} ${unqualified[0].entityType}(s) carry a BARE name — ` +
      `Wisconsin town names are not unique within the state (twelve Towns of Lincoln), ` +
      `so each must be seeded as "<Name>, <County> County". ` +
      `First offenders: ${unqualified.slice(0, 5).map((e) => `"${e.name}"`).join(', ')}`);
  }
  // ⚠ And the qualifier must name the county the entity is actually linked to,
  // or the name says one thing while `county_id` points somewhere else.
  const mismatched = entities.filter(
    (e) => COUNTY_QUALIFIED_TYPES.has(e.entityType) && !e.name.endsWith(`, ${e.countyDbName}`));
  if (mismatched.length) {
    throw new Error(
      `${mismatched.length} name(s) disagree with their own county link, e.g. ` +
      mismatched.slice(0, 3).map((e) => `"${e.name}" is linked to ${e.countyDbName}`).join(' · '));
  }
  const seen = new Map();
  for (const e of entities) {
    const k = `${e.entityType}|${e.name.toLowerCase()}`;
    if (seen.has(k)) {
      throw new Error(`two governments share (${e.entityType}, "${e.name}"): ` +
        `${seen.get(k)} and ${e.sourceEntityKey}`);
    }
    seen.set(k, e.sourceEntityKey);
  }
  const missingCounty = entities.filter((e) => e.entityType !== 'county' && !e.countyDbName);
  if (missingCounty.length) {
    throw new Error(`${missingCounty.length} government(s) have no county: ` +
      missingCounty.slice(0, 5).map((e) => e.name).join(', '));
  }
}

/**
 * Every WI row, paged on the PRIMARY KEY so the paging is deterministic —
 * see tests/pagedReadOrdering.test.mjs. ⚠ BATCHING IS NOT PAGING.
 */
async function readAllRows(db, state) {
  const PAGE = 1000;
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from('municipalities')
      .select('id, name, entity_type, population, population_year, county_id')
      .eq('state', state)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`read municipalities: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

export async function seed({ dryRun = false } = {}) {
  loadEnv();
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key && !dryRun) { console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).'); process.exit(1); }
  const url = process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co';
  const db = key ? createClient(url, key, { db: { schema: 'treasury' } }) : null;
  // treasury_ensure_municipality and detect_forked_entities live in `public`.
  const rpc = key ? createClient(url, key) : null;

  assertSeedableRoster(WI_STATEWIDE_ENTITIES);

  const counties = WI_STATEWIDE_ENTITIES.filter((e) => e.entityType === 'county');
  const munis = WI_STATEWIDE_ENTITIES.filter((e) => e.entityType !== 'county');
  const byType = new Map();
  for (const e of WI_STATEWIDE_ENTITIES) byType.set(e.entityType, (byType.get(e.entityType) || 0) + 1);

  console.log(`\nSeeding Wisconsin statewide — ${WI_STATEWIDE_ENTITIES.length} governments`
    + `${dryRun ? '  [dry-run]' : ''}`);
  console.log(`  ${[...byType].sort((a, b) => b[1] - a[1]).map(([t, c]) => `${c} ${t}`).join(', ')}`);
  console.log(`  ⭐ towns carry their county ("Lincoln, Adams County") — 145 names collide\n`);

  const existing = db ? await readAllRows(db, WI_STATE.state) : [];
  console.log(`  already in the table: ${existing.length} WI row(s) — `
    + `${existing.map((m) => `${m.name} (${m.entity_type})`).join(', ') || 'none'}\n`);

  const byKey = new Map();
  for (const m of existing) {
    const k = `${m.name.toLowerCase()}|${m.entity_type}`;
    if (byKey.has(k)) throw new Error(`more than one row for (${k}, WI)`);
    byKey.set(k, m);
  }

  const idByName = new Map();
  let created = 0; let updated = 0; let unchanged = 0;

  async function upsert(ent, countyId) {
    const prior = byKey.get(`${ent.name.toLowerCase()}|${ent.entityType}`);

    if (dryRun) {
      if (!prior) { created++; return `dry-${ent.sourceEntityKey}`; }
      const same = prior.population === ent.population
        && prior.population_year === ent.populationYear
        && (prior.county_id || null) === (countyId || null);
      if (same) unchanged++; else updated++;
      return prior.id;
    }

    // ⭐ Identity first, through the DOR key — this is what absorbs a rename.
    const { id } = await ensureMunicipality(rpc, {
      name: ent.name,
      state: WI_STATE.state,
      entityType: ent.entityType,
      population: ent.population,
      source: WI_SOURCE,
      sourceEntityKey: ent.sourceEntityKey,
    });

    if (!prior) created++;

    // The RPC settles identity and population; it does not take the county link
    // or the population's vintage, so those are stamped here.
    const want = {
      population: ent.population,
      population_year: ent.populationYear,
      county_id: countyId,
    };
    if (prior
      && prior.population === want.population
      && prior.population_year === want.population_year
      && (prior.county_id || null) === (countyId || null)) {
      unchanged++;
      return id;
    }
    const { error } = await db.from('municipalities').update(want).eq('id', id);
    if (error) throw new Error(`update ${ent.name}: ${error.message}`);
    if (prior) updated++;
    return id;
  }

  // ⚠ Counties FIRST — a municipality's county_id cannot point at a row that
  // does not exist yet.
  for (const ent of counties) idByName.set(ent.name, await upsert(ent, null));
  console.log(`  counties done: ${counties.length}`);

  let done = 0;
  for (const ent of munis) {
    const countyId = idByName.get(ent.countyDbName) ?? null;
    if (!countyId) {
      throw new Error(`${ent.name}: county "${ent.countyDbName}" was not seeded — ` +
        `refusing to create a municipality with a dangling county link.`);
    }
    await upsert(ent, countyId);
    if (++done % 100 === 0) console.log(`  ${done}/${munis.length} municipalities`);
  }

  console.log(`\n  created ${created} · updated ${updated} · unchanged ${unchanged}`);

  if (!dryRun) {
    // ⚠ A fork check that does not RUN reports health it never measured.
    await assertNoNewForks(rpc);
    console.log('  fork check: clean');
  }

  return { created, updated, unchanged, total: WI_STATEWIDE_ENTITIES.length };
}

async function main() {
  const { values: opts } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false } }, strict: false,
  });
  await seed({ dryRun: opts['dry-run'] });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

/**
 * Create every Nebraska government that files with the Auditor of Public
 * Accounts — 1,075 of them — in `treasury.municipalities`, each linked to its
 * county.
 *
 * NO SHEBANG — tests/neApaRoster.test.mjs imports from here, and a `#!` on any
 * module a test imports breaks `npm test` on Windows.
 *
 * Usage:
 *   node scripts/seedNeApa.mjs --dry-run
 *   node scripts/seedNeApa.mjs
 *
 * Mirrors scripts/seedWiStatewide.mjs. Three things are specific to Nebraska.
 *
 * ── ⭐⭐ 1. NEBRASKA IS GREENFIELD, AND THAT RAISES THE STAKES ──────────────
 *
 * `treasury.municipalities` held exactly ONE Nebraska row before this — the
 * state node. So nothing here is reconciling against existing entities; every
 * identity decision this seeder makes is the one TT will carry forever, and
 * `assertSeedableRoster` runs before a single write because identity is the one
 * class of mistake a later load cannot repair.
 *
 * ── ⭐ 2. IDENTITY GOES THROUGH THE APA'S KEY, NOT THE NAME ────────────────
 *
 * `p_source_entity_key = NE-APA-<subtype>-<county>-<name>`. The APA publishes
 * no numeric unit code, so this triple is the only stable identity available —
 * and it is stable in a way the name alone is not, because the TT name is the
 * CENSUS spelling ("De Witt", "O'Neill", "Howard City (Boelus)") while the APA
 * keeps its own ("DeWitt", "ONeill", "Boelus"). Keying on the name would mean
 * the roster and the loader had to agree on a transform forever; keying on the
 * APA triple means they only have to agree on the key.
 *
 * ── ⚠⚠ 3. TOWNSHIPS CARRY THEIR COUNTY, AND IT IS NOT OPTIONAL ─────────────
 *
 * Nebraska's APA prints townships already county-qualified ("Adams Township
 * Gage County"), which is why Nebraska has ZERO township name collisions where
 * Wisconsin has 145. This seeder stores PA's comma form, `Adams Township, Gage
 * County`, and REFUSES a bare township name.
 *
 * ⚠ A bare name would not fail loudly. Against
 * `UNIQUE (lower(name), state, entity_type)` it would MATCH an already-seeded
 * township of the same name and silently hang a second government's budget rows
 * off the first one's entity — worse than a crash, so it is checked up front.
 *
 * ── ⚠ GEOIDS ARE NOT SET HERE ──────────────────────────────────────────────
 *
 * Run `scripts/backfillGeoids.mjs` AFTER this. It selects the Census summary
 * level from `entity_type` (city/village -> 162 places, township -> 061 MCDs),
 * which is the rule that stopped a dissolved New York village being written
 * with the surviving town's geoid. Duplicating it here would be a second,
 * unverifiable copy. Expect townships to resolve ~71%: Census V2024 holds MCD
 * rows for only 20 of Nebraska's 93 counties, and a null geoid is the correct
 * answer for the rest.
 */

import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { NE_APA_ENTITIES, NE_STATE } from './data/neApaEntities.mjs';
import { assertSeedableRoster, NE_SOURCE, COUNTY_QUALIFIED_TYPES } from './buildNeApaRoster.mjs';
import { ensureMunicipality, assertNoNewForks } from './lib/ensureMunicipality.mjs';

export { NE_SOURCE, COUNTY_QUALIFIED_TYPES };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

/**
 * Every NE row, paged on the PRIMARY KEY so the paging is deterministic.
 * ⚠⚠ BATCHING IS NOT PAGING — see tests/pagedReadOrdering.test.mjs.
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

  assertSeedableRoster(NE_APA_ENTITIES);

  const counties = NE_APA_ENTITIES.filter((e) => e.entityType === 'county');
  const munis = NE_APA_ENTITIES.filter((e) => e.entityType !== 'county');
  const byType = new Map();
  for (const e of NE_APA_ENTITIES) byType.set(e.entityType, (byType.get(e.entityType) || 0) + 1);

  console.log(`\nSeeding Nebraska statewide — ${NE_APA_ENTITIES.length} governments`
    + `${dryRun ? '  [dry-run]' : ''}`);
  console.log(`  ${[...byType].sort((a, b) => b[1] - a[1]).map(([t, c]) => `${c} ${t}`).join(', ')}`);
  console.log('  ⭐ townships carry their county ("Adams Township, Gage County")');
  console.log('  ⭐ city/village split comes from the Census NAME suffix — the APA never says\n');

  const existing = db ? await readAllRows(db, NE_STATE) : [];
  console.log(`  already in the table: ${existing.length} NE row(s)`);

  const byKey = new Map();
  for (const m of existing) {
    const k = `${m.name.toLowerCase()}|${m.entity_type}`;
    if (byKey.has(k)) throw new Error(`more than one row for (${k}, NE)`);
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

    // ⭐ Identity first, through the APA key — this is what absorbs a
    // re-spelling on either side.
    const { id } = await ensureMunicipality(rpc, {
      name: ent.name,
      state: NE_STATE,
      entityType: ent.entityType,
      population: ent.population,
      source: NE_SOURCE,
      sourceEntityKey: ent.sourceEntityKey,
    });

    if (!prior) created++;

    // The RPC settles identity and population; it takes neither the county link
    // nor the population's vintage, so those are stamped here.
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
        'refusing to create a municipality with a dangling county link.');
    }
    await upsert(ent, countyId);
    if (++done % 200 === 0) console.log(`  ${done}/${munis.length} municipalities`);
  }

  console.log(`\n  created ${created} · updated ${updated} · unchanged ${unchanged}`);

  if (!dryRun) {
    // ⚠ A fork check that does not RUN reports health it never measured.
    await assertNoNewForks(rpc);
    console.log('  fork check: clean');
    console.log('\n  NEXT: node scripts/backfillGeoids.mjs --state NE --out <migration.sql>');
  }

  return { created, updated, unchanged, total: NE_APA_ENTITIES.length };
}

async function main() {
  const { values: opts } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false } }, strict: false,
  });
  await seed({ dryRun: opts['dry-run'] });
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

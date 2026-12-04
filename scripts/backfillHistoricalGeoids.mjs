/**
 * Resolve a DISSOLVED government by walking back to the newest Census vintage
 * that still names it, and record its geoid and last published population.
 *
 * NO SHEBANG — tests import from here.
 *
 *   node scripts/backfillHistoricalGeoids.mjs --state IA --dry-run
 *   node scripts/backfillHistoricalGeoids.mjs --state IA,NY --apply
 *
 * ── ⚠⚠ THE BLIND SPOT THIS CLOSES ──────────────────────────────────────────
 *
 * `backfillGeoids.mjs` reads Vintage 2024, and a 2024 file cannot name a
 * government that stopped existing before 2024. So the discipline that
 * protects every live entity — never write a geoid you cannot source — leaves
 * every DEAD one permanently null, and the gap reads as a coverage failure
 * rather than as a government that is gone.
 *
 * Measured 2026-12-04: Iowa's place count falls 946 (V2013) -> 940 (V2024),
 * and the six that vanish are exactly six of the eight Iowa cities with no
 * geoid. Each one also STOPPED FILING with Iowa DOM around the same year, so
 * two independent sources agree they dissolved:
 *
 *     Millville         last Census V2014   last filed FY2014
 *     Center Junction   last Census V2014   last filed FY2016
 *     Mount Union       last Census V2014   last filed FY2017
 *     Delphos           last Census V2019   last filed FY2018
 *     Pioneer           last Census V2019   last filed FY2020
 *     Hepburn           last Census V2019   last filed FY2022
 *
 * ── ⭐ WHAT IT WRITES, AND WHY THE YEAR MATTERS MORE THAN THE NUMBER ────────
 *
 * `geoid_basis` is `census-pep-162-historical` / `-061-historical`, NOT
 * `-exact`, so a live match and a dead one can never be counted as the same
 * thing. The population is the newest one the Census published for that
 * entity, and `population_year` says WHICH YEAR it is — "17 as of 2019" is a
 * true statement about a government that no longer exists, while a bare 17
 * beside a 2024 figure would be a false one.
 *
 * ⚠ It never touches an entity the CURRENT vintage can name. Those belong to
 * backfillGeoids.mjs, and resolving them here would mislabel a live government
 * as historical.
 */

import { readFileSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPepCsv } from './lib/censusPep.mjs';
import { BASIS } from './lib/geoid.mjs';
import { STATE_FIPS } from './backfillPopulations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Newest first. A government is resolved by the FIRST of these that names it,
 * so the figure is always the latest the Census ever published for it.
 *
 * ⚠ 2024 is deliberately absent: anything it names is not historical, and
 * belongs to backfillGeoids.mjs.
 */
export const LADDER = [2019, 2014, 2013];

/** Strip the Census type word. "Pioneer city" -> "Pioneer". */
export function bareName(name) {
  return String(name).replace(/\s+(city|town|village|borough)$/i, '').trim();
}

/** The newest POPESTIMATE column present on a row. */
export function latestPopField(row) {
  return Object.keys(row).filter((k) => /^POPESTIMATE\d{4}$/.test(k)).sort().pop();
}

/**
 * Which Census summary level a TT entity type IS. Mirrors backfillGeoids.mjs.
 *
 * ⚠⚠⚠ THIS SEPARATION IS THE WHOLE CORRECTNESS ARGUMENT, NOT A TIDINESS ONE.
 * In New York a VILLAGE and a TOWN routinely share a name and are two
 * different governments — the Village of Lyons dissolved in 2015, the Town of
 * Lyons did not. An index that merged 162 and 061 under one name matched the
 * dissolved village to the surviving town and would have given it the town's
 * geoid and its 5,407 residents. Caught before anything was written, because
 * the resulting geoid was ten digits where a village's must be seven.
 */
export const SUMLEV_FOR_TYPE = Object.freeze({
  city: '162', village: '162', borough: '162', municipality: '162',
  town: '061', township: '061',
});

/**
 * Index one vintage, KEPT APART BY SUMMARY LEVEL:
 * `{ '162': Map, '061': Map }`, each lower(bare name) -> {geoid, basis, …}.
 * ⚠ 157 and 071 are per-county PARTS of a government and are never indexed.
 */
export function indexVintage(rows, vintage) {
  const out = { 162: new Map(), '061': new Map() };
  for (const r of rows) {
    let geoid; let basis; let bucket;
    if (r.SUMLEV === '162') {
      geoid = `${r.STATE}${r.PLACE}`; basis = BASIS.placeHistorical; bucket = out[162];
    } else if (r.SUMLEV === '061') {
      geoid = `${r.STATE}${r.COUNTY}${r.COUSUB}`; basis = BASIS.mcdHistorical; bucket = out['061'];
    } else continue;
    const field = latestPopField(r);
    const population = Number(r[field]);
    const key = bareName(r.NAME).toLowerCase();
    // ⚠ First writer wins, so a duplicate name within one summary level cannot
    // silently pick the later row.
    if (!bucket.has(key)) {
      bucket.set(key, {
        geoid, basis, population, year: Number(field.slice(-4)), vintage, name: bareName(r.NAME),
      });
    }
  }
  return out;
}

/**
 * Resolve each entity against the ladder.
 * @returns {{updates: Array, unresolved: Array}}
 */
export function planHistorical(entities, ladderIndexes) {
  const updates = [];
  const unresolved = [];
  for (const e of entities) {
    const sumlev = SUMLEV_FOR_TYPE[e.entity_type];
    if (!sumlev) {
      // ⚠ A school district is not a place, a subdivision or a county. The PEP
      // has no record of it at all, in any vintage — a correct absence.
      unresolved.push({ ...e, why: `${e.entity_type} has no Census summary level` });
      continue;
    }
    const key = bareName(e.name).toLowerCase();
    let hit = null;
    for (const idx of ladderIndexes) {
      const found = idx[sumlev].get(key);
      if (found) { hit = found; break; }
    }
    if (!hit) { unresolved.push(e); continue; }
    if (!Number.isFinite(hit.population) || hit.population <= 0) {
      unresolved.push({ ...e, why: `V${hit.vintage} reports ${hit.population}` });
      continue;
    }
    updates.push({ ...e, ...hit });
  }
  return { updates, unresolved };
}

function loadEnv() {
  try {
    for (const line of readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* already in the environment */ }
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      state: { type: 'string' },
      apply: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: false,
  });
  if (!opts.state) { console.error('Pass --state IA or --state IA,NY'); process.exit(2); }
  loadEnv();

  const { createClient } = await import('@supabase/supabase-js');
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).'); process.exit(1); }
  const db = createClient(process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co',
    key, { db: { schema: 'treasury' } });

  const all = [];
  for (const state of opts.state.split(',').map((s) => s.trim().toUpperCase())) {
    const fips = STATE_FIPS[state];
    if (!fips) { console.error(`Unknown state ${state}`); process.exit(2); }

    const indexes = [];
    for (const v of LADDER) {
      const f = path.join(ROOT, 'cache', `sub-est${v}_${Number(fips)}.csv`);
      if (!existsSync(f)) {
        console.error(`Missing ${path.relative(ROOT, f)} — run: node scripts/fetchCensusVintages.mjs ${Number(fips)}`);
        process.exit(1);
      }
      indexes.push(indexVintage(readPepCsv(f), v));
    }

    // ⚠ Only entities the CURRENT vintage could not resolve.
    const { data: entities, error } = await db.from('municipalities')
      .select('id, name, state, entity_type, population, geoid')
      .eq('state', state).is('geoid', null).neq('entity_type', 'state')
      .order('id');
    if (error) throw new Error(`read ${state}: ${error.message}`);

    const { updates, unresolved } = planHistorical(entities ?? [], indexes);
    console.log(`\n${state}: ${entities.length} entities with no geoid`);
    console.log(`  resolved by the ladder  ${updates.length}`);
    console.log(`  still unresolved        ${unresolved.length}`);
    for (const u of updates) {
      console.log(`    ⭐ ${u.name} -> ${u.geoid} · ${u.population.toLocaleString()} (V${u.vintage}, ${u.year})`);
    }
    for (const u of unresolved.slice(0, 6)) {
      console.log(`    ⚠ ${u.name}${u.why ? `: ${u.why}` : ' — no vintage on the ladder names it'}`);
    }
    if (unresolved.length > 6) console.log(`    … and ${unresolved.length - 6} more`);
    all.push(...updates);
  }

  if (!opts.apply) { console.log('\nNot applied — pass --apply.'); return; }

  let done = 0; const failed = [];
  for (const u of all) {
    const { error } = await db.from('municipalities')
      .update({
        geoid: u.geoid,
        geoid_basis: u.basis,
        population: u.population,
        population_year: u.year,
      })
      .eq('id', u.id);
    if (error) failed.push(`${u.name}: ${error.message}`);
    else done++;
  }
  console.log(`\napplied ${done}/${all.length}; ${failed.length} failed`);
  failed.slice(0, 10).forEach((f) => console.error(`  ✗ ${f}`));
  if (failed.length) process.exitCode = 1;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

/**
 * Fill a municipality's population from the Census PEP, keyed on GEOID.
 *
 * NO SHEBANG — tests import from here.
 *
 * $0 — free bulk CSVs, no API, no key.
 *
 *   node scripts/backfillPopulations.mjs --state NY --dry-run
 *   node scripts/backfillPopulations.mjs --state NY,IA --out supabase/migrations/<ts>_pop.sql --apply
 *
 * ── WHY ROWS SIT AT ZERO AT ALL ─────────────────────────────────────────────
 *
 * `treasury_ensure_municipality` is SELECT-then-INSERT-IF-NOT-FOUND with NO
 * UPDATE branch, so a statewide sweep can only ever create entities at
 * population 0 — it cannot raise them afterwards. `loadIndianaPopulations.mjs`
 * records the same shape ("641 of Indiana's 660 governments sit at 0 after a
 * complete, correct load"). A separate update is the established fix, and
 * Census PEP is the established source: see loadMAPopulation.js,
 * loadORPopulation.js, loadTXPopulation.js, loadUTPopulation.js.
 *
 * ── ⭐⭐ KEYED ON GEOID, NOT ON NAME ────────────────────────────────────────
 *
 * Every per-state script before this one matched Census rows BY NAME, and each
 * had to solve the same problem again — loadMAPopulation.js carries a
 * `normalizeCensusName` built for one Manchester-by-the-Sea mismatch. Name
 * matching is also what forked two Minnesota cities
 * (scripts/lib/ensureMunicipality.mjs).
 *
 * That work is already done: 13,410 entities carry a verified, unique geoid,
 * and `geoid_basis` says exactly which Census record each one IS —
 *
 *     census-pep-162-exact          7 digits   STATE+PLACE      a place
 *     census-pep-061-*             10 digits   STATE+CNTY+SUB   a county subdivision
 *     census-pep-050-exact          5 digits   STATE+COUNTY     a county
 *
 * so the join is exact and needs no name rules at all.
 *
 * ── ⚠⚠ IT ONLY FILLS ZEROS ─────────────────────────────────────────────────
 *
 * A non-zero population is the PUBLISHER's figure — Wisconsin's are DOA
 * estimates printed by DOR in the CMREB workbook, and they are what that
 * source says about itself. Overwriting them with Census would silently
 * restate 1,926 figures nobody asked to change, and would make the column
 * disagree with the workbook a reader can download. Pass --refresh to override
 * deliberately; it is not the default.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPepCsv } from './lib/censusPep.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The vintage these figures come from, and what `population_year` records. */
export const VINTAGE = 2024;
export const POP_FIELD = `POPESTIMATE${VINTAGE}`;

export const STATE_FIPS = {
  AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10',
  DC: '11', FL: '12', GA: '13', HI: '15', ID: '16', IL: '17', IN: '18', IA: '19',
  KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27',
  MS: '28', MO: '29', MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35',
  NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42', RI: '44',
  SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53',
  WV: '54', WI: '55', WY: '56',
};

/**
 * geoid -> population, for one state's subcounty file.
 *
 * ⚠⚠ SUMLEV 162 AND 061 ONLY. 157 repeats a place once per county it spans and
 * 071 does the same for subdivisions; admitting either would overwrite a whole
 * government with one of its parts. The WI/GA fixtures record that trap.
 */
export function subcountyPopulations(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.SUMLEV === '162') out.set(`${r.STATE}${r.PLACE}`, Number(r[POP_FIELD]));
    else if (r.SUMLEV === '061') out.set(`${r.STATE}${r.COUNTY}${r.COUSUB}`, Number(r[POP_FIELD]));
  }
  return out;
}

/** geoid -> population for every county in the country. */
export function countyPopulations(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.SUMLEV !== '050') continue;
    out.set(`${r.STATE}${r.COUNTY}`, Number(r[POP_FIELD]));
  }
  return out;
}

/**
 * Decide what to write.
 * @returns {{updates: Array, skipped: Array, kept: Array}}
 */
export function planPopulations(entities, byGeoid, { refresh = false } = {}) {
  const updates = [];
  const skipped = [];
  const kept = [];
  for (const e of entities) {
    const current = e.population ?? 0;
    if (current > 0 && !refresh) { kept.push(e); continue; }
    if (!e.geoid) { skipped.push({ ...e, why: 'no geoid' }); continue; }
    const pop = byGeoid.get(e.geoid);
    if (pop === undefined) {
      skipped.push({ ...e, why: `geoid ${e.geoid} not in the ${VINTAGE} vintage` });
      continue;
    }
    // ⚠ A real zero is possible (an abolished or unpopulated government) and is
    // NOT a fill — writing it would claim a measurement that changes nothing
    // while stamping a population_year that says we checked.
    if (!Number.isFinite(pop) || pop <= 0) {
      skipped.push({ ...e, why: `Census reports ${pop} for ${e.geoid}` });
      continue;
    }
    if (pop === current) { kept.push(e); continue; }
    updates.push({ ...e, newPopulation: pop });
  }
  return { updates, skipped, kept };
}

function render(updates, meta) {
  const values = updates.map((u) => `  ('${u.id}'::uuid, ${u.newPopulation})`).join(',\n');
  return `-- Generated by scripts/backfillPopulations.mjs — do not hand-edit.
-- ${updates.length} population(s) from Census PEP ${VINTAGE} (${POP_FIELD}),
-- joined on geoid. States: ${meta.states.join(', ')}. Built ${meta.builtOn}.
--
-- ⚠ FILLS ZEROS ONLY. A non-zero population is the publisher's own figure and
-- is left alone; see the generator header.

UPDATE treasury.municipalities AS m
SET population = v.population, population_year = ${VINTAGE}
FROM (VALUES
${values}
) AS v(id, population)
WHERE m.id = v.id
  AND coalesce(m.population, 0) = 0;
`;
}

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  try {
    for (const line of readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* already in the environment */ }
}

async function readEntities(db, state) {
  const PAGE = 1000;
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from('municipalities')
      .select('id, name, state, entity_type, population, geoid, geoid_basis')
      .eq('state', state)
      .neq('entity_type', 'state')
      .order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(`read ${state}: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      state: { type: 'string' },
      out: { type: 'string' },
      apply: { type: 'boolean', default: false },
      refresh: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: false,
  });
  if (!opts.state) { console.error('Pass --state NY or --state NY,IA'); process.exit(2); }
  loadEnv();

  const states = opts.state.split(',').map((s) => s.trim().toUpperCase());
  const counties = countyPopulations(readPepCsv(path.join(ROOT, 'cache', 'co-est2024-alldata.csv')));

  const { createClient } = await import('@supabase/supabase-js');
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).'); process.exit(1); }
  const db = createClient(process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co',
    key, { db: { schema: 'treasury' } });

  const allUpdates = [];
  for (const state of states) {
    const fips = STATE_FIPS[state];
    if (!fips) { console.error(`Unknown state ${state}`); process.exit(2); }
    const sub = path.join(ROOT, 'cache', `sub-est2024_${Number(fips)}.csv`);
    if (!existsSync(sub)) {
      console.error(`Missing ${path.relative(ROOT, sub)} — fetch it first (free, no key).`);
      process.exit(1);
    }
    const byGeoid = new Map([
      ...subcountyPopulations(readPepCsv(sub)),
      ...counties,
    ]);

    const entities = await readEntities(db, state);
    const { updates, skipped, kept } = planPopulations(entities, byGeoid, { refresh: opts.refresh });
    console.log(`\n${state}: ${entities.length} entities`);
    console.log(`  fill     ${updates.length}`);
    console.log(`  kept     ${kept.length}  (publisher figure or already correct)`);
    console.log(`  skipped  ${skipped.length}`);
    for (const s of skipped.slice(0, 8)) console.log(`    ⚠ ${s.name}: ${s.why}`);
    if (skipped.length > 8) console.log(`    … and ${skipped.length - 8} more`);
    const big = [...updates].sort((a, b) => b.newPopulation - a.newPopulation).slice(0, 3);
    for (const b of big) console.log(`    ⭐ ${b.name} -> ${b.newPopulation.toLocaleString()}`);
    allUpdates.push(...updates);
  }

  if (opts.out) {
    writeFileSync(path.join(ROOT, opts.out),
      render(allUpdates, { states, builtOn: new Date().toISOString().slice(0, 10) }));
    console.log(`\nWrote ${opts.out} (${allUpdates.length} rows)`);
  }
  if (!opts.apply) { console.log('\nNot applied — pass --apply.'); return; }

  let done = 0; const failed = [];
  for (const u of allUpdates) {
    const { error } = await db.from('municipalities')
      .update({ population: u.newPopulation, population_year: VINTAGE })
      .eq('id', u.id);
    if (error) failed.push(`${u.name}: ${error.message}`);
    else if (++done % 500 === 0) console.log(`  ${done}/${allUpdates.length}`);
  }
  console.log(`\napplied ${done}/${allUpdates.length}; ${failed.length} failed`);
  failed.slice(0, 10).forEach((f) => console.error(`  ✗ ${f}`));
  if (failed.length) process.exitCode = 1;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

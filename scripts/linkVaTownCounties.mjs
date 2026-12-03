/**
 * Link Virginia's towns to the counties they sit in, via
 * `treasury.municipalities.county_id`.
 *
 * NO SHEBANG — a test imports the pure helpers.
 *
 *   node --env-file=.env scripts/linkVaTownCounties.mjs
 *   node --env-file=.env scripts/linkVaTownCounties.mjs --out supabase/migrations/<ts>_link_va_town_counties.sql
 *
 * Linking is what gives a county page the list of towns inside it. Same shape
 * as the Iowa linking in scripts/linkIaCountyIds.mjs.
 *
 * ── ⚠⚠ VIRGINIA IS NOT IOWA: THE CITIES MUST STAY NULL ─────────────────────
 *
 * All 38 Virginia cities are independent of any county — that is what an
 * "independent city" is — so `county_id` NULL on a VA city is the CORRECT
 * answer, not the same gap the towns had. Measured, not recalled: of the 38,
 * the Census county-part code is the city's OWN county-equivalent code in 38
 * cases and one of the 95 real counties in ZERO. A sweep that "fixed all the
 * nulls in VA" would invent 38 containments the Commonwealth does not have.
 *
 * ── WHERE THE COUNTY COMES FROM ────────────────────────────────────────────
 *
 * The APA's Comparative Report names the town and nothing else — it has no
 * county column — so the containment is taken from the Census SUB-EST file's
 * SUMLEV-157 rows, the same free bulk CSV the geoids came from. A 157 row is
 * one place's PART within one county; the whole-place 162 row cannot answer
 * this because its COUNTY field is always '000'.
 *
 * ── ⭐ THE DERIVATION IS CHECKED AGAINST WHAT IS ALREADY LIVE ───────────────
 *
 * 33 of the 38 towns were already linked by an earlier load. Those are not
 * skipped — they are RE-DERIVED and compared, and a single disagreement
 * refuses the whole run. That turns "this method looks right" into "this
 * method reproduces 33 independently-established answers", before it is
 * trusted on the 5 it is actually here to fill.
 *
 * ── ⚠ A STRADDLING TOWN IS NEVER FILLED FROM NULL ──────────────────────────
 *
 * Two VA towns (Farmville, Herndon) have more than one SUMLEV-157 part, and
 * `county_id` holds one county. Census sets no PRIMGEO_FLAG on them, so
 * `countyForPlace` falls back to the largest part by population — a CHOICE,
 * not a fact. Where that choice matches what is already live it is written as
 * the no-op it is; it is never used to fill a null. Null is a correct answer
 * for a town in two counties, a confidently wrong county is not.
 */
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

import { indexPlaces, countyForPlace } from './lib/censusPep.mjs';

const CENSUS_FILE = 'cache/sub-est2024_51.csv';
const CENSUS_URL = 'https://www2.census.gov/programs-surveys/popest/datasets/'
  + '2020-2024/cities/totals/sub-est2024_51.csv';

/** A VA geoid is state 51 + the 5-digit place or county code. */
export const placeCode = (geoid) => String(geoid ?? '').slice(2);

/**
 * Decide one town's county.
 *
 * @param {Map<string, object[]>} partsByPlace  from `indexPlaces`
 * @param {{name: string, geoid: string|null, county_id: string|null}} town
 * @param {Map<string, string>} idByCountyFips  3-digit county FIPS -> municipality id
 * @returns {{action: 'fill'|'agree'|'disagree'|'refuse', countyId?: string, basis?: string,
 *            parts?: number, reason?: string}}
 */
export function planTown(partsByPlace, town, idByCountyFips) {
  if (!town.geoid) return { action: 'refuse', reason: 'no geoid' };
  const got = countyForPlace(partsByPlace, placeCode(town.geoid));
  if (!got) return { action: 'refuse', reason: `no SUMLEV-157 part for place ${placeCode(town.geoid)}` };
  const countyId = idByCountyFips.get(got.countyFips);
  if (!countyId) {
    return { action: 'refuse', reason: `county FIPS ${got.countyFips} is not one of the loaded VA counties` };
  }
  if (town.county_id === countyId) {
    return { action: 'agree', countyId, basis: got.basis, parts: got.parts };
  }
  if (town.county_id != null) {
    return { action: 'disagree', countyId, basis: got.basis, parts: got.parts };
  }
  // ⚠ See the header: a straddler is reported, never filled.
  if (got.straddles) {
    return { action: 'refuse', reason: `straddles ${got.parts} counties and county_id holds one` };
  }
  return { action: 'fill', countyId, basis: got.basis, parts: got.parts };
}

/**
 * @param {Map<string, object[]>} partsByPlace
 * @param {object[]} towns
 * @param {Map<string, string>} idByCountyFips
 */
export function planLinks(partsByPlace, towns, idByCountyFips) {
  const out = { fill: [], agree: [], disagree: [], refuse: [] };
  for (const town of towns) {
    const plan = planTown(partsByPlace, town, idByCountyFips);
    out[plan.action].push({ town, ...plan });
  }
  return out;
}

/** Fetch the Census file on first use. Free bulk CSV, no key. */
async function ensureCensusFile() {
  if (existsSync(CENSUS_FILE)) return;
  mkdirSync('cache', { recursive: true });
  process.stderr.write(`fetching ${CENSUS_URL}\n`);
  const res = await fetch(CENSUS_URL);
  if (!res.ok) throw new Error(`${CENSUS_URL} -> ${res.status}`);
  writeFileSync(CENSUS_FILE, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  const args = process.argv.slice(2);
  const outPath = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;

  await ensureCensusFile();
  const { partsByPlace } = indexPlaces(CENSUS_FILE);

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are required.');
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data, error } = await db.schema('treasury').from('municipalities')
    .select('id, name, entity_type, geoid, county_id').eq('state', 'VA');
  if (error) throw new Error(`VA entity read: ${error.message}`);

  const counties = data.filter((m) => m.entity_type === 'county');
  const missingGeoid = counties.filter((c) => !c.geoid);
  if (missingGeoid.length) {
    throw new Error(`${missingGeoid.length} VA counties have no geoid — run backfillGeoids.mjs --state VA first.`);
  }
  const idByCountyFips = new Map(counties.map((c) => [placeCode(c.geoid), c.id]));
  const nameById = new Map(data.map((m) => [m.id, m.name]));
  const towns = data.filter((m) => m.entity_type === 'town')
    .sort((a, b) => a.name.localeCompare(b.name));

  const plan = planLinks(partsByPlace, towns, idByCountyFips);

  process.stdout.write(`Virginia town links — ${towns.length} towns, ${counties.length} counties\n`);
  process.stdout.write(`   reproduces an existing link: ${plan.agree.length}\n`);
  process.stdout.write(`   CONTRADICTS an existing link: ${plan.disagree.length}\n`);
  for (const d of plan.disagree) {
    process.stdout.write(`      ! ${d.town.name}: live ${nameById.get(d.town.county_id)} `
      + `vs derived ${nameById.get(d.countyId)} (${d.basis})\n`);
  }
  process.stdout.write(`   refused: ${plan.refuse.length}\n`);
  for (const r of plan.refuse) process.stdout.write(`      ? ${r.town.name}: ${r.reason}\n`);
  process.stdout.write(`   WOULD FILL: ${plan.fill.length}\n`);
  for (const f of plan.fill) {
    process.stdout.write(`      + ${f.town.name.padEnd(18)} -> ${nameById.get(f.countyId)} (${f.basis})\n`);
  }

  // ⚠⚠ ONE disagreement means the derivation is wrong, not that one town is.
  // Writing the rest anyway would ship a method that is known to be unreliable.
  if (plan.disagree.length) {
    throw new Error(`${plan.disagree.length} derived counties contradict a live link — refusing to write.`);
  }

  if (!outPath) {
    process.stdout.write('\n   no --out — nothing written\n');
    return;
  }
  if (!plan.fill.length) {
    process.stdout.write('\n   nothing to fill — no migration written\n');
    return;
  }

  // ⚠ The label goes ABOVE its tuple, never after it. A `--` comment runs to
  // the end of the line, so a trailing `,` appended by the join lands INSIDE
  // the comment and the VALUES list loses its separator.
  const values = plan.fill
    .map((f) => `  -- ${f.town.name} -> ${nameById.get(f.countyId)}\n`
      + `  ('${f.town.id}'::uuid, '${f.countyId}'::uuid)`)
    .join(',\n');
  writeFileSync(outPath, `-- Generated by scripts/linkVaTownCounties.mjs — do not hand-edit.
--
-- Links ${plan.fill.length} Virginia towns to the county each one sits in. The containment is
-- the Census SUB-EST SUMLEV-157 place-part county (${CENSUS_FILE},
-- ${CENSUS_URL}); the APA's
-- Comparative Report has no county column.
--
-- The same derivation reproduces all ${plan.agree.length} links that were already live and
-- contradicts none of them, which is why it is trusted on these ${plan.fill.length}.
-- Every one resolves from a SOLE county part — no largest-part tie-break is
-- used here. ${plan.refuse.length} town(s) refused.
--
-- ⚠ Virginia's 38 CITIES are independent of any county. county_id NULL is
-- correct for every one of them and this statement does not touch them.
--
-- Idempotent: re-applying sets the same values. Only rows still NULL are
-- written, so an existing link can never be overwritten by a re-run.

UPDATE treasury.municipalities AS m
SET county_id = v.county_id
FROM (VALUES
${values}
) AS v(id, county_id)
WHERE m.id = v.id
  AND m.county_id IS NULL;
`, 'utf8');
  process.stdout.write(`\n   wrote ${plan.fill.length} links to ${outPath}\n`);
}

if (process.argv[1]?.endsWith('linkVaTownCounties.mjs')) await main();

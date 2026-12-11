#!/usr/bin/env node
/**
 * Generic County Seed + Link Helper (Phase 52-03, PIPE-01)
 *
 * Seeds a county entity (entity_type='county') for ANY California county and
 * links its member cities via municipalities.county_id — one command, no
 * per-county code. Replaces the per-county scripts/seedLACountyLinks.js pattern.
 *
 * Membership is derived from the SCO ByTheNumbers `county` field (dataset
 * ju3w-4gxp), the SAME source the loader imports from, so the linked city set
 * matches what bulkLoadStateController.js loads for that county.
 *
 * Idempotent + collision-safe:
 *   - reuses an existing county entity (never duplicates it);
 *   - sets county_id only where it is NULL or already points at this county;
 *   - a city already linked to a DIFFERENT county is reported as skipped and is
 *     NOT repointed unless --force is passed.
 *   - linking never touches budget data (D-06): cities kept from other sources
 *     (Anaheim, Santa Ana, LA custom) still get attached to their county.
 *
 * Membership source (D-70-02): when --cities "A,B,C" is passed, the explicit member
 * list is used and the SCO Socrata fetch is bypassed entirely — required for states
 * with no SCO ByTheNumbers dataset (e.g. Utah). When --cities is absent, the original
 * CA SCO `county`-field derivation is used unchanged. Names in --cities must match the
 * exact treasury.municipalities.name (e.g. Utah cities carry the "City" suffix).
 *
 * Usage:
 *   SUPABASE_SERVICE_KEY=... node scripts/seedCountyLinks.js --county "Orange"
 *   SUPABASE_SERVICE_KEY=... node scripts/seedCountyLinks.js --county "Ventura" --dry-run
 *   SUPABASE_SERVICE_KEY=... node scripts/seedCountyLinks.js --county "Orange" --state CA --force
 *   SUPABASE_SERVICE_KEY=... node scripts/seedCountyLinks.js --county "Salt Lake" --state UT --cities "Salt Lake City,Sandy City,West Jordan City,West Valley City"
 *   # a county with NO incorporated cities — the entity is the whole job:
 *   SUPABASE_SERVICE_KEY=... node scripts/seedCountyLinks.js --county "Alpine" --no-cities
 */

import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';

import { ensureMunicipality } from './lib/ensureMunicipality.mjs';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY env var'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const EXPENDITURES_DATASET = 'ju3w-4gxp'; // SCO ByTheNumbers expenditures (same source as the loader)
const SOCRATA_HOST = 'https://bythenumbers.sco.ca.gov';

/** Fetch the distinct set of city entity_names the SCO assigns to a county. */
async function fetchCountyCityNames(county) {
  const where = `county='${String(county).replace(/'/g, "''")}'`;
  const params = new URLSearchParams({
    $select: 'entity_name',
    $group: 'entity_name',
    $where: where,
    $limit: '5000',
  });
  const url = `${SOCRATA_HOST}/resource/${EXPENDITURES_DATASET}.json?${params}`;
  console.log(`  Fetching county membership: ${url.substring(0, 130)}...`);
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) throw new Error(`Socrata ${resp.status}: ${await resp.text()}`);
  const rows = await resp.json();
  // Distinct, trimmed, non-empty entity names.
  const names = [...new Set(rows.map(r => (r.entity_name || '').trim()).filter(Boolean))];
  names.sort();
  return names;
}

async function main() {
  const { values } = parseArgs({
    options: {
      county: { type: 'string', short: 'c' },
      state: { type: 'string', short: 's' },
      cities: { type: 'string' },
      // ⚠⚠ AN INAPPLICABLE QUESTION IS NOT AN UNANSWERED ONE (#198, in county
      // form). Alpine, Mariposa and Trinity are California's three counties
      // with NO incorporated cities — which is exactly why this seed-and-link
      // helper, driven by city membership, never created them: Step 1 writes
      // the county entity and Step 2 then exits non-zero with "No member cities
      // resolved", leaving a real row behind a reported failure.
      //
      // Zero members is a FACT about those counties, not a failed lookup, and
      // the operator states it rather than the script inferring it from an
      // empty response — an empty response is also what a misspelled county
      // name returns.
      'no-cities': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      force: { type: 'boolean' },
    },
    strict: false,
  });

  const county = values.county;
  const state = (values.state || 'CA').toUpperCase();
  const citiesArg = values.cities;
  const noCities = values['no-cities'] ?? false;
  const dryRun = values['dry-run'] ?? false;
  const force = values.force ?? false;

  if (noCities && citiesArg && citiesArg.trim()) {
    console.error('--no-cities and --cities contradict each other. Pass one.');
    process.exit(1);
  }

  if (!county) {
    console.error('Usage: node scripts/seedCountyLinks.js --county "<Name>" [--state CA] [--dry-run] [--force]');
    process.exit(1);
  }

  const countyEntityName = `${county} County`;

  console.log('Generic County Seed + Link Helper');
  console.log('─'.repeat(55));
  console.log(`  County: ${county}  (entity: "${countyEntityName}")`);
  console.log(`  State:  ${state}`);
  if (dryRun) console.log('  [DRY RUN] No writes will be performed.');
  if (force) console.log('  [FORCE] Will repoint cities already linked to another county.');
  console.log('');

  // ── Step 1: Ensure the county entity exists (reuse if present) ───────────────
  console.log(`Step 1: County entity "${countyEntityName}" (${state}, entity_type=county)`);

  const { data: existingCounty, error: cErr } = await supabase
    .schema('treasury')
    .from('municipalities')
    .select('id, name')
    .eq('state', state)
    .eq('entity_type', 'county')
    .ilike('name', countyEntityName)
    .maybeSingle();
  if (cErr) { console.error('  County lookup failed:', cErr.message); process.exit(1); }

  let countyId = existingCounty?.id ?? null;

  if (countyId) {
    console.log(`  Reusing existing county entity [${countyId}]`);
  } else if (dryRun) {
    console.log(`  [DRY RUN] Would create county entity "${countyEntityName}"`);
  } else {
    const { id: newId } = await ensureMunicipality(supabase, {
      name: countyEntityName, state: state, entityType: 'county', population: 0,
    });
    countyId = newId;
    console.log(`  Created county entity [${countyId}]`);
  }

  // ── Step 2: Resolve member city set ──────────────────────────────────────────
  // D-70-02: an explicit --cities list bypasses the SCO Socrata fetch (which is
  // CA-only). When absent, derive membership from the SCO `county` field as before.
  let cityNames;
  if (noCities) {
    cityNames = [];
    console.log('\nStep 2: --no-cities — this county has no incorporated cities, so there is');
    console.log('        nothing to link. The county entity above is the whole job.');
  } else if (citiesArg && citiesArg.trim()) {
    cityNames = citiesArg.split(',').map(s => s.trim()).filter(Boolean);
    console.log(`\nStep 2: Member cities from --cities flag (${cityNames.length}): ${cityNames.join(', ')}`);
  } else {
    console.log(`\nStep 2: Member cities from SCO county='${county}'`);
    cityNames = await fetchCountyCityNames(county);
    console.log(`  ${cityNames.length} entity names returned by SCO for this county.`);
  }
  // ⚠ Still an ERROR when the operator did NOT say the county has none: an
  // empty response is also what a misspelled county name returns, and the
  // county entity has already been written by Step 1 at this point.
  if (cityNames.length === 0 && !noCities) {
    console.error(`  No member cities resolved for county='${county}'. Pass --cities "A,B,C", or`);
    console.error("  --no-cities if this county genuinely has none, or check the SCO 'county'");
    console.error('  field matches exactly.');
    process.exit(1);
  }

  // ── Step 3: Classify + link existing municipalities ──────────────────────────
  console.log(`\nStep 3: Link cities (county_id → ${countyId ?? '<new county>'})`);

  const { data: munis, error: mErr } = await supabase
    .schema('treasury')
    .from('municipalities')
    .select('id, name, county_id, entity_type')
    .eq('state', state)
    .in('name', cityNames);
  if (mErr) { console.error('  Municipality lookup failed:', mErr.message); process.exit(1); }

  const existingByName = new Map((munis || []).map(m => [m.name.toLowerCase(), m]));

  const toLink = [];        // county_id IS NULL → set
  const alreadyLinked = []; // county_id already == this county
  const linkedElsewhere = [];// county_id points at a different county
  const notInDb = [];       // SCO city not yet a municipality (load it first)

  for (const name of cityNames) {
    const m = existingByName.get(name.toLowerCase());
    if (!m) { notInDb.push(name); continue; }
    if (m.entity_type === 'county') continue; // never link a county to itself
    if (m.county_id === countyId) { alreadyLinked.push(m); continue; }
    if (m.county_id == null) { toLink.push(m); continue; }
    // linked elsewhere
    if (force) { toLink.push(m); } else { linkedElsewhere.push(m); }
  }

  if (!dryRun && countyId) {
    for (const m of toLink) {
      const { error: uErr } = await supabase
        .schema('treasury')
        .from('municipalities')
        .update({ county_id: countyId })
        .eq('id', m.id);
      if (uErr) { console.error(`    Link failed for ${m.name}:`, uErr.message); process.exit(1); }
    }
  }

  // ── Summary ──────────────────────────────────────────────────────────────────
  const verb = dryRun ? 'Would link' : 'Linked';
  console.log('');
  console.log(`  ${verb} (${toLink.length}): ${toLink.map(m => m.name).join(', ') || '(none)'}`);
  console.log(`  Already linked (${alreadyLinked.length}): ${alreadyLinked.map(m => m.name).join(', ') || '(none)'}`);
  console.log(`  Skipped — linked to another county (${linkedElsewhere.length}): ${linkedElsewhere.map(m => m.name).join(', ') || '(none)'}${linkedElsewhere.length && !force ? '  [use --force to repoint]' : ''}`);
  console.log(`  Not yet in DB — load budget first (${notInDb.length}): ${notInDb.join(', ') || '(none)'}`);

  console.log('\n' + '─'.repeat(55));
  console.log(dryRun ? 'Dry run complete — no writes performed.' : `Done. ${toLink.length} cities linked to ${countyEntityName}.`);
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(err => { console.error('Fatal:', err); process.exit(1); });

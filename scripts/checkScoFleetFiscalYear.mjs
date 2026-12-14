#!/usr/bin/env node
/**
 * Fleet-wide watch: is every California city and county loaded to the newest
 * fiscal year the CA State Controller (SCO) publishes? (issue #313)
 *
 * The older checkScoNewFiscalYear.mjs probes ONE entity (Los Angeles City).
 * When LA was loaded onto FY2025 (#312) its baseline moved and the 521 other
 * CA entities still at FY2024 went silent. One entity is the wrong probe for a
 * fleet, so this script compares the whole fleet against the Controller.
 *
 * What it measures:
 *   1. SCO's newest year on each of the four ByTheNumbers datasets (city/county
 *      expenditures and revenues). The "target" year is the newest year that
 *      ALL FOUR serve. A year on one side only is reported, never targeted:
 *      loading one side leaves Money In and Money Out ending on different years.
 *   2. The live public API, `/api/treasury/cities?state=CA&datasets=summary`
 *      (one request), for every CA city and county's newest loaded year.
 *      An entity is BEHIND when its newest year is older than the target.
 *   3. With --per-dataset, one `/budgets?fiscal_year=<target>` request per
 *      entity at the target year, to catch an entity that holds the target year
 *      on ONE side only (the summary's year list is a union across datasets,
 *      so it cannot see that).
 *
 * This reads only the public API and the SCO open-data API. It never touches
 * the database.
 *
 * ⚠ Needs direct internet: some sandboxes block bythenumbers.sco.ca.gov at
 * their egress proxy. GitHub-hosted runners do not.
 *
 * Usage:
 *   node scripts/checkScoFleetFiscalYear.mjs
 *   node scripts/checkScoFleetFiscalYear.mjs --per-dataset
 *   node scripts/checkScoFleetFiscalYear.mjs --api https://accounts-api.empowered.vote/api
 *   node scripts/checkScoFleetFiscalYear.mjs --target 2026   # test: prove the alarm fires
 *
 * Exit codes: 0 = every CA city/county is at the target year ·
 *             10 = at least one entity is behind (or one-sided at the target) ·
 *             2 = inconclusive (an API could not be reached — NOT "all clear").
 */

const SCO_DATASETS = {
  'city expenditures':   'ju3w-4gxp',
  'city revenues':       'rrtv-rsj9',
  'county expenditures': 'emxv-k8xv',
  'county revenues':     'uctr-c2j8',
};
// Entity types the Controller's city and county datasets cover. The state
// itself and nonprofits come from other sources and are not judged here.
const SCO_TYPES = new Set(['city', 'county']);

const argv = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const API = argOf('--api', 'https://accounts-api.empowered.vote/api').replace(/\/$/, '');
const PER_DATASET = argv.includes('--per-dataset');
const LIST_LIMIT = Number(argOf('--list', '40'));
// Test hook: pretend the Controller's target year is this one, to prove the
// alarm fires without waiting for SCO to publish. Never set it in the workflow.
const TARGET_OVERRIDE = argOf('--target', null);

const say = (line = '') => console.log(line);

async function getJson(url, label) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {   // SCO times out intermittently
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  throw new Error(`${label} ${url}: ${lastErr?.message ?? 'unknown error'} (after 3 attempts)`);
}

async function scoMaxYear(id) {
  const u = new URL(`https://bythenumbers.sco.ca.gov/resource/${id}.json`);
  u.searchParams.set('$select', 'max(fiscal_year) as max_fy');
  const [{ max_fy }] = await getJson(u, `SCO ${id}`);
  const n = Number(max_fy);
  if (!Number.isFinite(n)) throw new Error(`SCO ${id}: max(fiscal_year) was not a number (${max_fy})`);
  return n;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i]); }
  }));
  return results;
}

const stamp = new Date().toISOString();
let exitCode = 0;

try {
  // 1. What the Controller serves.
  const scoMax = {};
  for (const [label, id] of Object.entries(SCO_DATASETS)) scoMax[label] = await scoMaxYear(id);
  const target = TARGET_OVERRIDE ? Number(TARGET_OVERRIDE) : Math.min(...Object.values(scoMax));
  const newest = Math.max(...Object.values(scoMax));

  say(`[${stamp}] CA State Controller fleet fiscal-year watch`);
  say(`  SCO newest year per dataset: ${Object.entries(scoMax).map(([k, v]) => `${k}=FY${v}`).join(', ')}`);
  say(TARGET_OVERRIDE
    ? `  Target OVERRIDDEN to FY${target} by --target (test run, not the Controller's year)`
    : `  Target (served on all four datasets): FY${target}`);
  if (newest > target) {
    say(`  ** FY${newest} is published on SOME datasets only. Do NOT load it until all four serve it.`);
  }

  // 2. What we serve.
  const entities = await getJson(`${API}/treasury/cities?state=CA&datasets=summary`, 'Treasury API');
  if (!Array.isArray(entities) || entities.length === 0) {
    throw new Error(`Treasury API returned no CA entities (${typeof entities})`);
  }
  const fleet = entities
    .filter(e => SCO_TYPES.has(e.entity_type))
    .map(e => {
      const years = (e.dataset_summary?.years ?? []).map(Number).filter(Number.isFinite);
      return { id: e.id, name: e.name, type: e.entity_type, newest: years.length ? Math.max(...years) : null };
    });

  const tally = new Map();
  for (const e of fleet) {
    const k = e.newest ?? 'none';
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  say('');
  say(`  ${fleet.length} CA cities and counties on the live API (of ${entities.length} CA entities). Newest year held:`);
  for (const [fy, n] of [...tally].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    say(`    ${fy === 'none' ? 'no data ' : 'FY' + fy}  ${String(n).padStart(4)}${typeof fy === 'number' && fy < target ? '   <- BEHIND' : ''}`);
  }

  const behind = fleet.filter(e => e.newest !== null && e.newest < target);
  const noData = fleet.filter(e => e.newest === null);
  const byType = (list) => {
    const c = list.filter(e => e.type === 'city').length;
    return `${c} cities, ${list.length - c} counties`;
  };

  say('');
  if (behind.length) {
    exitCode = 10;
    say(`  *** ${behind.length} CA entities (${byType(behind)}) are BEHIND the Controller's FY${target}. ***`);
    for (const e of behind.slice(0, LIST_LIMIT)) say(`    - ${e.name} (${e.type}) newest FY${e.newest}`);
    if (behind.length > LIST_LIMIT) say(`    ... and ${behind.length - LIST_LIMIT} more`);
  } else {
    say(`  Every CA city and county with data holds FY${target} or later.`);
  }
  if (noData.length) {
    say(`  Note: ${noData.length} CA cities/counties hold no budget years at all (not counted as behind):`);
    for (const e of noData.slice(0, LIST_LIMIT)) say(`    - ${e.name} (${e.type})`);
  }

  // 3. Optional: one side only at the target year.
  if (PER_DATASET) {
    const atTarget = fleet.filter(e => e.newest !== null && e.newest >= target);
    const sides = await mapLimit(atTarget, 4, async (e) => {
      const rows = await getJson(`${API}/treasury/cities/${e.id}/budgets?fiscal_year=${target}`, `budgets ${e.name}`);
      const list = Array.isArray(rows) ? rows : (rows?.budgets ?? []);
      const types = new Set(list.map(b => b.dataset_type));
      return { e, operating: types.has('operating'), revenue: types.has('revenue') };
    });
    const oneSided = sides.filter(s => s.operating !== s.revenue);
    const neither = sides.filter(s => !s.operating && !s.revenue);
    say('');
    say(`  Per-dataset check at FY${target}: ${atTarget.length} entities checked.`);
    if (oneSided.length) {
      exitCode = 10;
      say(`  *** ${oneSided.length} hold FY${target} on ONE side only (Money In and Money Out end on different years): ***`);
      for (const s of oneSided.slice(0, LIST_LIMIT)) {
        say(`    - ${s.e.name} (${s.e.type}) operating=${s.operating ? 'yes' : 'NO'} revenue=${s.revenue ? 'yes' : 'NO'}`);
      }
    } else {
      say(`  None is one-sided at FY${target}.`);
    }
    if (neither.length) {
      say(`  Note: ${neither.length} hold a later year but no operating/revenue row at FY${target} (another source, e.g. adopted budgets):`);
      for (const s of neither.slice(0, LIST_LIMIT)) say(`    - ${s.e.name} (${s.e.type})`);
    }
  }

  if (exitCode === 10) {
    say('');
    say('  To catch up, see issue #313 for the full checklist. In short:');
    say(`    node scripts/bulkLoadStateController.js --fy ${target}   (in a retry loop; SCO times out)`);
    say('    then verifyAxisStamps.mjs / stampAuditGrade.mjs, registerCreatedRows.mjs --ids,');
    say('    deriveTotalGovernmental.mjs (update EXPECTED_ELIGIBLE deliberately), and check');
    say('    scripts/lib/caCityFiscalExceptions.mjs for non-July fiscal years.');
  }
} catch (err) {
  exitCode = 2;
  say(`[${stamp}] INCONCLUSIVE - ${err.message}`);
  say('  This is NOT "all clear". Re-run before drawing any conclusion.');
}

process.exit(exitCode);

/**
 * Reconcile the Wisconsin statewide load against the roster that drove it.
 *
 * NO SHEBANG — kept importable; tests import `expectedKeys` and `digestOf`.
 *
 * Usage:
 *   node scripts/verifyWiStatewideLoad.mjs
 *
 * ── ⚠⚠ RECONCILE BY DIGEST, NOT BY COUNT ───────────────────────────────────
 *
 * A matching total proves nothing: two errors that cancel produce the same
 * number as no errors at all. This computes an md5 over every
 * `<name>|<entity_type>|<fiscal_year>|<dataset_type>` the roster says should
 * exist and the same digest over what the database holds, and requires them
 * IDENTICAL. Same argument as verifyPaStatewideLoad.mjs.
 *
 * ── WHAT IT ASSERTS ────────────────────────────────────────────────────────
 *
 *   1. DIGEST     intended set == loaded set, member for member. A year an
 *                 entity did not file is NOT expected — a non-filing is never
 *                 a zero.
 *   2. NO EXTRAS  no duplicate (entity, year, dataset). That is the shape a
 *                 re-run takes if the RPC's axis pair starts disagreeing with
 *                 the family — see tests/syncCityBudgetAxisKey.test.mjs.
 *   3. ⚠⚠ AXES   every row stays `unknown`/`unknown`. This is NOT an oversight
 *                 being tolerated: `treasury_sync_city_budget` keys on
 *                 (municipality, year, dataset, fund_scope, basis), and the WI
 *                 CMREB family is wholly unknown/unknown. A row stamped with
 *                 real axes would make every future re-run INSERT a duplicate
 *                 beside it and report success. If this fires, the fix is to
 *                 stamp the WHOLE family and move the loader to REQUIRED — not
 *                 to stamp one row.
 *   4. MONTH      every row carries month 1. Wisconsin municipalities run the
 *                 calendar year; the RPC's historical default was 7, which
 *                 would mislabel every period on the page.
 *   5. CITATION   every row carries the source URL for ITS OWN year, and the
 *                 three years DOR retired carry the archived capture rather
 *                 than a live URL that 404s.
 *   6. NO ORPHANS the two pre-sweep entities (Madison, Dane County) still hold
 *                 their rows, under one id each.
 */

import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WI_STATEWIDE_ENTITIES } from './data/wiStatewideEntities.mjs';
import { DATA_SOURCE_NAME, sourceUrlForYear } from './loadWICMREB.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DATASETS = ['revenue', 'operating'];

/** The entities that existed before this sweep and must not have been orphaned. */
export const PRE_SWEEP = [['Madison', 'city'], ['Dane County', 'county']];

/**
 * Every `<name>|<entity_type>|<year>|<dataset>` the roster intends.
 * ⚠ Driven by each entity's OWN `fiscalYears`, not by the five-year window:
 * five villages incorporated mid-window and a sixth was renamed, so a
 * cross-product would demand rows for years that were never filed.
 */
export function expectedKeys(entities = WI_STATEWIDE_ENTITIES) {
  const keys = [];
  for (const e of entities) {
    for (const y of e.fiscalYears) {
      for (const d of DATASETS) keys.push(`${e.name}|${e.entityType}|${y}|${d}`);
    }
  }
  return keys;
}

/** Order-independent digest over a key set. */
export function digestOf(keys) {
  const sorted = [...keys].sort();
  return { digest: createHash('md5').update(sorted.join('\n')).digest('hex'), count: sorted.length };
}

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

/**
 * ⚠ Ordered by the PRIMARY KEY so `.range()` paging is deterministic. An
 * unordered paged read repeats and skips rows across pages while reporting the
 * right TOTAL — tests/pagedReadOrdering.test.mjs. ⭐⭐ BATCHING IS NOT PAGING.
 */
async function readLoadedRows(db) {
  const PAGE = 1000;
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.schema('treasury').from('budgets')
      .select('id, municipality_id, fiscal_year, dataset_type, fund_scope, basis, '
        + 'fiscal_year_start_month, source_url, total_budget')
      .eq('data_source', DATA_SOURCE_NAME)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`read budgets: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function readWiMunicipalities(db) {
  const PAGE = 1000;
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.schema('treasury').from('municipalities')
      .select('id, name, entity_type')
      .eq('state', 'WI')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`read municipalities: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

export async function verify() {
  loadEnv();
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).'); process.exit(1); }
  const db = createClient(process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co', key);

  const munis = await readWiMunicipalities(db);
  const nameById = new Map(munis.map((m) => [m.id, `${m.name}|${m.entity_type}`]));
  const rows = await readLoadedRows(db);

  const problems = [];

  // ── 1. DIGEST ──────────────────────────────────────────────────────────────
  const loadedKeys = [];
  for (const r of rows) {
    const who = nameById.get(r.municipality_id);
    if (!who) { problems.push(`budget ${r.id} belongs to a municipality that is not WI`); continue; }
    loadedKeys.push(`${who}|${r.fiscal_year}|${r.dataset_type}`);
  }
  const want = digestOf(expectedKeys());
  const got = digestOf(loadedKeys);

  console.log(`intended  ${want.count} rows  md5 ${want.digest}`);
  console.log(`loaded    ${got.count} rows  md5 ${got.digest}`);

  // ⚠⚠ THE DIGESTS DISAGREEING IS ITSELF THE FAILURE, whatever the set
  // comparison below goes on to find. This check used to live only inside the
  // `if`, so when the intended LIST held a repeat the sets matched, neither
  // branch fired, and the run printed two different md5s above a line reading
  // ALL CHECKS PASS. (The repeat was real: CMREB2023 ships WALDO twice, so the
  // roster counted CY2023 twice for it.) A gate that prints a mismatch and
  // passes is worse than no gate — it launders the discrepancy.
  if (want.digest !== got.digest) {
    problems.push(`DIGEST MISMATCH — intended ${want.count} rows / ${want.digest}, `
      + `loaded ${got.count} rows / ${got.digest}`);

    const intendedDupes = want.count - new Set(expectedKeys()).size;
    if (intendedDupes > 0) {
      problems.push(`${intendedDupes} INTENDED key(s) are listed more than once — the roster is `
        + 'double-counting an entity-year. Fix scripts/buildWiStatewideEntities.mjs, not the database.');
    }

    const wantSet = new Set(expectedKeys());
    const gotSet = new Set(loadedKeys);
    const missing = [...wantSet].filter((k) => !gotSet.has(k));
    const extra = [...gotSet].filter((k) => !wantSet.has(k));
    if (missing.length) problems.push(`${missing.length} intended row(s) MISSING, e.g. ${missing.slice(0, 5).join(' · ')}`);
    if (extra.length) problems.push(`${extra.length} loaded row(s) NOT INTENDED, e.g. ${extra.slice(0, 5).join(' · ')}`);
  }

  // ── 2. NO EXTRAS ───────────────────────────────────────────────────────────
  const seen = new Map();
  for (const k of loadedKeys) seen.set(k, (seen.get(k) || 0) + 1);
  const dupes = [...seen.entries()].filter(([, n]) => n > 1);
  if (dupes.length) {
    problems.push(`${dupes.length} DUPLICATE entity-year-dataset row(s), e.g. `
      + dupes.slice(0, 5).map(([k, n]) => `${k} x${n}`).join(' · '));
  }

  // ── 3. AXES ────────────────────────────────────────────────────────────────
  const stamped = rows.filter((r) => r.fund_scope !== 'unknown' || r.basis !== 'unknown');
  if (stamped.length) {
    const combos = [...new Set(stamped.map((r) => `${r.fund_scope}/${r.basis}`))];
    problems.push(`${stamped.length} of ${rows.length} row(s) are STAMPED (${combos.join(', ')}) — `
      + 'the WI CMREB family must be wholly unknown/unknown or every re-run duplicates. '
      + 'Stamp the WHOLE family and move the loader to REQUIRED in tests/syncCityBudgetAxisKey.test.mjs.');
  }

  // ── 4. MONTH ───────────────────────────────────────────────────────────────
  const wrongMonth = rows.filter((r) => r.fiscal_year_start_month !== 1);
  if (wrongMonth.length) {
    problems.push(`${wrongMonth.length} row(s) are not a January fiscal year — `
      + 'Wisconsin municipalities run the calendar year.');
  }

  // ── 5. CITATION ────────────────────────────────────────────────────────────
  const uncited = rows.filter((r) => !r.source_url);
  if (uncited.length) problems.push(`${uncited.length} row(s) carry NO source_url`);
  const misCited = rows.filter((r) => r.source_url && r.source_url !== sourceUrlForYear(r.fiscal_year));
  if (misCited.length) {
    problems.push(`${misCited.length} row(s) cite a URL that is not their own year's, e.g. `
      + misCited.slice(0, 3).map((r) => `CY${r.fiscal_year} -> ${r.source_url}`).join(' · '));
  }
  const archived = rows.filter((r) => r.source_url?.includes('web.archive.org'));
  console.log(`citations ${rows.length - archived.length} live DOR · ${archived.length} archived capture `
    + '(CY2020-CY2022, which DOR retired)');

  // ── 6. NO ORPHANS ──────────────────────────────────────────────────────────
  for (const [name, type] of PRE_SWEEP) {
    const hits = munis.filter((m) => m.name === name && m.entity_type === type);
    if (hits.length !== 1) {
      problems.push(`${name} (${type}) exists ${hits.length} time(s) — the sweep forked a `
        + 'pre-existing entity, orphaning its original rows.');
      continue;
    }
    const n = rows.filter((r) => r.municipality_id === hits[0].id).length;
    if (n === 0) problems.push(`${name} (${type}) holds NO CMREB rows after the sweep`);
  }

  console.log(`entities  ${munis.length} WI rows · ${new Set(rows.map((r) => r.municipality_id)).size} carrying CMREB data`);

  if (problems.length) {
    console.error(`\n${problems.length} PROBLEM(S):`);
    problems.forEach((p) => console.error(`  ✗ ${p}`));
    process.exitCode = 1;
    return { ok: false, problems };
  }
  console.log('\n✅ ALL CHECKS PASS — the loaded set is exactly the intended set.');
  return { ok: true, problems: [] };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) verify().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

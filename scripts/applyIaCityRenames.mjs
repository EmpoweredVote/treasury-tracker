/**
 * The eleven Iowa cities whose Census spelling differs from the stored one by
 * more than case — declared here, applied by migration, verified by this file.
 *
 * NO SHEBANG — tests import RENAMES from here.
 *
 *   node scripts/applyIaCityRenames.mjs      # verify the migration landed
 *
 * ── ⚠⚠ WHY THESE ARE NOT PART OF THE RECASING ──────────────────────────────
 *
 * `buildIaCityNameCasing.mjs` fixed 928 ALL-CAPS names by reading the Census
 * spelling and REFUSED these eleven, because a period and a space are not case
 * differences. That refusal was right. This is the follow-up it demanded, kept
 * separate so the recasing keeps its narrow guarantee.
 *
 * The list is written out in full rather than derived, so the change is visible
 * in review — the same reason `TYPE_MIGRATIONS` is declared literally in
 * seedPaStatewide.mjs.
 *
 * ── ⚠⚠⚠ WHY A MIGRATION AND NOT THIS SCRIPT ────────────────────────────────
 *
 * Two things, both learned by trying:
 *
 * 1. `treasury.municipality_aliases` is not writable through PostgREST
 *    ("permission denied for table"), so a script cannot create the alias.
 * 2. `treasury.guard_alias_is_not_an_entity()` enforces "a name is an entity or
 *    an alias, never both", so the alias CANNOT be written before the rename —
 *    the opposite of the safe-looking order. Between the rename and the alias
 *    the publisher's spelling resolves to nothing, so the two must share a
 *    TRANSACTION. That is what the migration gives and a loop of PostgREST
 *    calls cannot.
 *
 * ⭐ The first attempt failed at the alias insert, BEFORE any rename, and left
 * nothing half-applied. Alias-first was the wrong order and still the safe one
 * to have tried.
 *
 * See supabase/migrations/20261204034704_ia_city_renames_with_aliases.sql.
 *
 * ── WHY THE ALIAS MATTERS ──────────────────────────────────────────────────
 *
 * `treasury_ensure_municipality` resolves on lower(name), then on
 * lower(alias_name). Iowa DOM still publishes `ST LUCAS`. Without the alias the
 * next sweep takes the CREATE branch and mints a second St. Lucas, with the
 * city's history split across two entities and nothing failing — the Minnesota
 * fork (scripts/lib/ensureMunicipality.mjs) with a different cause.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The publisher that still prints the old spelling. */
export const ALIAS_SOURCE = 'Iowa Department of Management';

/**
 * `from` is what Iowa DOM prints and what TT stored until 2026-12-04.
 * `to` is the Census place name for the geoid this entity is already matched to.
 */
export const RENAMES = Object.freeze([
  { from: 'ST PAUL', to: 'St. Paul' },
  { from: 'ST ANSGAR', to: 'St. Ansgar' },
  { from: 'ST LUCAS', to: 'St. Lucas' },
  { from: 'ST OLAF', to: 'St. Olaf' },
  { from: 'ST DONATUS', to: 'St. Donatus' },
  { from: 'ST MARYS', to: 'St. Marys' },
  { from: 'SAINT CHARLES', to: 'St. Charles' },
  { from: 'SAINT ANTHONY', to: 'St. Anthony' },
  { from: 'LEGRAND', to: 'Le Grand' },
  { from: 'LUVERNE', to: 'Lu Verne' },
  { from: 'DE WITT', to: 'DeWitt' },
]);

/**
 * Two names are the same government once punctuation and spacing are set aside
 * and `Saint`/`St` are treated as one word.
 *
 * ⚠ This is deliberately NOT a fuzzy matcher. It exists to assert that every
 * DECLARED rename is a respelling; it never chooses one.
 */
export function sameGovernment(a, b) {
  const norm = (s) => String(s).toLowerCase()
    .replace(/\bsaint\b/g, 'st')
    .replace(/[^a-z0-9]/g, '');
  return norm(a) === norm(b);
}

/** ⚠ Every declared rename must be a respelling, not a different place. */
export function assertAllRespellings(renames = RENAMES) {
  const bad = renames.filter((r) => !sameGovernment(r.from, r.to));
  if (bad.length) {
    throw new Error(`${bad.length} declared rename(s) are not respellings: `
      + bad.map((r) => `"${r.from}" -> "${r.to}"`).join(', '));
  }
  const seen = new Set();
  for (const r of renames) {
    const k = r.to.toLowerCase();
    if (seen.has(k)) throw new Error(`two renames both target "${r.to}"`);
    seen.add(k);
  }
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
  loadEnv();
  assertAllRespellings();

  const { createClient } = await import('@supabase/supabase-js');
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) { console.error('Missing SUPABASE_SERVICE_KEY (set it in .env).'); process.exit(1); }
  const db = createClient(process.env.SUPABASE_URL || 'https://kxsdzaojfaibhuzmclfq.supabase.co',
    key, { db: { schema: 'treasury' } });

  const problems = [];
  for (const r of RENAMES) {
    const { data: to } = await db.from('municipalities')
      .select('id, name').eq('state', 'IA').eq('entity_type', 'city')
      .eq('name', r.to).maybeSingle();
    if (!to) { problems.push(`"${r.to}" does not exist — the migration has not run`); continue; }

    // ⚠ The old name surviving as its own row is the fork this guards against.
    const { data: old } = await db.from('municipalities')
      .select('id').eq('state', 'IA').eq('entity_type', 'city')
      .eq('name', r.from).maybeSingle();
    if (old) problems.push(`"${r.from}" still exists as a SEPARATE entity (${old.id}) — forked`);

    const { data: alias } = await db.from('municipality_aliases')
      .select('municipality_id').eq('state', 'IA').eq('entity_type', 'city')
      .eq('alias_name', r.from).maybeSingle();
    if (!alias) {
      problems.push(`"${r.from}" has NO alias — the next Iowa sweep would create a duplicate`);
    } else if (alias.municipality_id !== to.id) {
      problems.push(`alias "${r.from}" points at a different entity`);
    }
  }

  if (problems.length) {
    console.error(`${problems.length} problem(s):`);
    problems.forEach((p) => console.error(`  ✗ ${p}`));
    process.exit(1);
  }
  console.log(`✅ all ${RENAMES.length} renames applied, each resolvable by its old spelling.`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

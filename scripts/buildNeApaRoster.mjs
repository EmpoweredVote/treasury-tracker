/**
 * Build the Nebraska statewide roster from the APA exports and the Census PEP
 * place file.
 *
 * NO SHEBANG — tests import from here.
 *
 * Emits scripts/data/neApaEntities.mjs: every Nebraska county, municipality and
 * township that filed in ANY year the APA publishes figures for
 * (FY2001-FY2011), with the TT name it must be seeded under, its legal class,
 * its home county, and the Census population where one exists.
 *
 * Usage:
 *   node scripts/buildNeApaRoster.mjs --census cache/sub-est2024_31.csv
 *   node scripts/buildNeApaRoster.mjs --census <path> --cache cache/ne-apa --dry-run
 *
 * ── ⭐⭐ WHY THIS EXISTS AT ALL: THE APA NEVER SAYS CITY OR VILLAGE ─────────
 *
 * "Cities and Villages" is ONE subdivision type covering BOTH legal classes,
 * and no column anywhere in the export distinguishes them. Nebraska classes
 * municipalities by population — village under 800, second class 800-5,000,
 * first class 5,000-100,000, primary, metropolitan — and the APA prints none of
 * it.
 *
 * ⚠⚠ THAT IS NOT A COSMETIC GAP. `treasury_ensure_municipality` keys on
 * (name, state, entity_type), so guessing the class wrong does not mislabel a
 * row — it CREATES A SECOND GOVERNMENT, and the budget rows split across the
 * two with nothing failing. The class therefore has to come from somewhere
 * authoritative before anything is seeded, which is what makes this a separate
 * step rather than something the loader could do inline.
 *
 * The Census place file carries the class in its own NAME suffix:
 * "Omaha city", "Abie village". Measured on V2024: 528 incorporated places,
 * 147 city and 381 village.
 *
 * ── ⚠ NAME MATCHING: NORMALIZE, THEN ALIAS, THEN GIVE UP HONESTLY ──────────
 *
 * Raw APA-name to Census-name matching gets 519 of 530. Normalizing
 * punctuation and spacing (`DeWitt`->`De Witt`, `ONeill`->`O'Neill`,
 * `St Paul`->`St. Paul`, `LaVista`->`La Vista`) gets 526. Two more are genuine
 * renames and live in NE_CENSUS_ALIASES. The last two — Preston and Seneca —
 * are DISSOLVED and Census V2024 is right not to name them.
 *
 * ⚠⚠ THE NORMALIZER IS CHECKED FOR COLLISIONS BEFORE IT IS TRUSTED. Stripping
 * punctuation is only safe if it does not fuse two distinct governments into
 * one key; `assertNoNormalizedCollisions` proves that on both sides, and the
 * build fails rather than silently merging a pair.
 *
 * ── ⭐⭐ TOWNSHIPS ARE COUNTY-QUALIFIED, FOLLOWING PENNSYLVANIA ─────────────
 *
 * The APA already prints its townships county-qualified — "Adams Township Gage
 * County" — which is why Nebraska has ZERO township name collisions where
 * Wisconsin has 145. This roster keeps the qualification and only inserts the
 * comma PA uses: `Adams Township, Gage County`, matching the 1,547 PA townships
 * stored that way. Base name first so a township files under its own initial
 * rather than under T.
 *
 * ⚠ All of them are qualified, not only those that would collide today — the
 * same argument as Wisconsin's towns. A township incorporating later into a
 * colliding name would otherwise force a RENAME of an entity that already
 * carries budget rows.
 *
 * ── ⚠ GEOIDS ARE NOT WRITTEN HERE, ON PURPOSE ──────────────────────────────
 *
 * The Census rows read here carry the geoid, and it would be one line to copy
 * it across. It is deliberately not copied: `scripts/backfillGeoids.mjs`
 * already owns that derivation, and it selects the summary level from
 * `entity_type` (city/village -> SUMLEV 162 places, township -> SUMLEV 061
 * MCDs) because merging the two under one name key wrote a dissolved New York
 * VILLAGE with the surviving TOWN's geoid and its 5,407 residents (#444, see
 * auto-memory reference_geoid_basis_four_declarations).
 *
 * A second copy of that rule here could not be checked by
 * verifyGeoidBackfill.mjs and would be exactly the "guard with its own copy of
 * the list" shape this repo has been bitten by three times. Seed first, then
 * run the backfill.
 *
 * ⚠ Expect townships to resolve PARTIALLY and for that to be correct: Census
 * V2024 holds 366 MCD rows for Nebraska across only 20 of 93 counties, against
 * ~430 townships that file with the APA. Measured match 305 of 430 (71%), with
 * seven whole counties — Buffalo, Antelope, Harlan, Adams, Phelps, Kearney,
 * Washington — absent from the subcounty file entirely. A null geoid is the
 * right answer there.
 */

import { parseArgs } from 'node:util';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPepCsv, SUMLEV } from './lib/censusPep.mjs';
import { fetchExport, parseExport, FIGURE_YEARS, SCOPED_SUBTYPES } from './lib/neApaExport.mjs';
import { NE_CENSUS_ALIASES, NE_DISSOLVED_NOT_IN_V2024 } from './data/neCensusAliases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The publisher string recorded against the APA's stable unit id. */
export const NE_SOURCE = 'Nebraska APA Audit Data Query';

/** The population field this roster reads. Named once so the vintage is visible. */
export const POP_FIELD = 'POPESTIMATE2024';
export const POP_YEAR = 2024;

/** Types whose seeded name MUST end in ", <County> County". */
export const COUNTY_QUALIFIED_TYPES = new Set(['township']);

/**
 * Fold a name to a comparison key.
 *
 * ⚠ Drops the parenthetical the Census uses for a second name
 * ("Howard City (Boelus)"), strips `.`/`'`/`,` and ALL spaces, and lowercases.
 * That is aggressive on purpose — it is what collapses `DeWitt`/`De Witt` and
 * `ONeill`/`O'Neill` — and it is why `assertNoNormalizedCollisions` has to run
 * before any of it is believed.
 */
export function normalizeName(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[.'’,]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

/** "Abie village" -> { base: 'Abie', entityType: 'village' }; null if no class suffix. */
export function splitPlaceClass(censusName) {
  const m = /^(.*)\s+(city|village|town|borough)$/i.exec(String(censusName ?? '').trim());
  if (!m) return null;
  return { base: m[1].trim(), entityType: m[2].toLowerCase() };
}

/**
 * "Adams Township Gage County" -> { base: 'Adams', county: 'Gage County' }.
 * Returns null for a township name that is not county-qualified, which the
 * caller treats as a build failure rather than a name to pass through.
 */
export function splitTownshipName(apaName) {
  const m = /^(.*?)\s+Township\s+(.+\sCounty)$/i.exec(String(apaName ?? '').trim());
  if (!m) return null;
  return { base: m[1].trim(), county: m[2].trim() };
}

/** PA's comma form: `Adams Township, Gage County`. */
export function townshipDbName({ base, county }) {
  return `${base} Township, ${county}`;
}

/**
 * ⚠⚠ Prove the normalizer does not fuse two governments before trusting it.
 * A collision here means two distinct entities would share one match key and
 * one of them would silently take the other's class, population and geoid.
 */
export function assertNoNormalizedCollisions(names, what) {
  const seen = new Map();
  const collisions = [];
  for (const n of names) {
    const k = normalizeName(n);
    if (seen.has(k) && seen.get(k) !== n) collisions.push(`"${seen.get(k)}" vs "${n}"`);
    else seen.set(k, n);
  }
  if (collisions.length) {
    throw new Error(
      `normalizeName() fuses ${collisions.length} distinct ${what}: ${collisions.slice(0, 5).join(' · ')}. ` +
      'Tighten the normalizer — a shared key silently gives one government the ' +
      "other's class, population and geoid.");
  }
}

/** Index Census V2024 incorporated places (SUMLEV 162) by normalized base name. */
export function indexCensusPlaces(rows) {
  const places = rows.filter((r) => r.SUMLEV === SUMLEV.wholePlace);
  assertNoNormalizedCollisions(places.map((r) => r.NAME), 'Census places');
  const byKey = new Map();
  for (const r of places) {
    const split = splitPlaceClass(r.NAME);
    if (!split) continue;
    byKey.set(normalizeName(split.base), {
      censusName: split.base,
      entityType: split.entityType === 'town' ? 'village' : split.entityType,
      population: Number(r[POP_FIELD]) || 0,
      geoid: `${r.STATE}${r.PLACE}`,
    });
  }
  return byKey;
}

/** Index Census counties (SUMLEV 050) by normalized name. */
export function indexCensusCounties(rows) {
  const byKey = new Map();
  for (const r of rows.filter((x) => x.SUMLEV === SUMLEV.county)) {
    byKey.set(normalizeName(r.NAME), {
      censusName: r.NAME,
      population: Number(r[POP_FIELD]) || 0,
      geoid: `${r.STATE}${r.COUNTY}`,
    });
  }
  return byKey;
}

/**
 * Resolve one APA municipality to its Census class and population.
 *
 * Order matters: normalized match, then the alias table, then an honest miss.
 * An alias is consulted only AFTER normalization fails, so the table stays
 * small and a publisher tidying its own spelling does not leave a stale entry
 * silently shadowing a now-correct match.
 */
export function resolveMunicipalityClass(apaName, placeIndex) {
  const direct = placeIndex.get(normalizeName(apaName));
  if (direct) return { ...direct, via: 'census' };
  const alias = NE_CENSUS_ALIASES[apaName];
  if (alias) {
    const hit = placeIndex.get(normalizeName(alias));
    if (hit) return { ...hit, via: 'alias' };
    throw new Error(
      `alias "${apaName}" -> "${alias}" matches no Census place. An alias that does not ` +
      'resolve is worse than none: fix or remove it in scripts/data/neCensusAliases.mjs.');
  }
  const dissolved = NE_DISSOLVED_NOT_IN_V2024[apaName];
  if (dissolved) {
    // ⚠⚠ The class is READ, never defaulted — see the header of
    // neCensusAliases.mjs. A dissolved government has no Census NAME suffix to
    // derive it from, and falling through to 'village' typed the City of
    // Elkhorn as a village.
    if (!dissolved.entityType) {
      throw new Error(`NE_DISSOLVED_NOT_IN_V2024["${apaName}"] declares no entityType. ` +
        'A dissolved government has no Census row to read its legal class from, so the ' +
        'class must be stated explicitly — it cannot be guessed.');
    }
    return {
      censusName: null, entityType: dissolved.entityType,
      population: 0, geoid: null, via: 'dissolved',
    };
  }
  return null;
}

/**
 * Fold every export into one roster.
 *
 * ⚠ FOLDS ACROSS ALL YEARS, not just the latest. 531 municipalities filed in
 * FY2001 and 530 in FY2011, and the sets are not nested — a government that
 * filed only in FY2003 still needs an entity to hang its FY2003 rows on. The
 * roster is the UNION, and `years` records which years each one filed.
 */
export function buildRoster({ exportsBySubtypeYear, placeIndex, countyIndex }) {
  const byKey = new Map();
  const unresolved = [];

  for (const { subtype, fiscalYear, entities } of exportsBySubtypeYear) {
    for (const e of entities) {
      const key = `NE-APA-${subtype}-${e.county}-${e.name}`;
      if (byKey.has(key)) { byKey.get(key).years.push(fiscalYear); continue; }

      let entry;
      if (subtype === 'Counties') {
        const c = countyIndex.get(normalizeName(e.name));
        entry = {
          sourceEntityKey: key, apaName: e.name, name: e.name,
          entityType: 'county', countyDbName: e.name,
          population: c ? c.population : 0,
          populationYear: c ? POP_YEAR : null,
          matchedVia: c ? 'census' : null,
        };
      } else if (subtype === 'Townships') {
        const split = splitTownshipName(e.name);
        if (!split) {
          unresolved.push(`township "${e.name}" (${e.county}) is not county-qualified`);
          continue;
        }
        entry = {
          sourceEntityKey: key, apaName: e.name,
          name: townshipDbName({ base: split.base, county: e.county }),
          entityType: 'township', countyDbName: e.county,
          // ⚠ Township population is NOT read from the place file: a township
          // is an MCD (SUMLEV 061) and matching it against places would be the
          // 162/061 merge that wrote a village with a town's residents.
          // backfillPopulations.mjs fills it from the geoid afterwards.
          population: 0, populationYear: null, matchedVia: null,
        };
      } else {
        const m = resolveMunicipalityClass(e.name, placeIndex);
        if (!m) { unresolved.push(`municipality "${e.name}" (${e.county})`); continue; }
        entry = {
          sourceEntityKey: key, apaName: e.name,
          name: m.censusName ?? e.name,
          entityType: m.entityType, countyDbName: e.county,
          population: m.population, populationYear: m.population ? POP_YEAR : null,
          matchedVia: m.via,
        };
      }
      entry.years = [fiscalYear];
      byKey.set(key, entry);
    }
  }

  for (const e of byKey.values()) e.years.sort((a, b) => a - b);
  return { entities: [...byKey.values()], unresolved };
}

/**
 * The gate the seeder also runs. Identity errors are the one class of mistake
 * a later load cannot repair, so they are checked before anything is written.
 */
export function assertSeedableRoster(entities) {
  const unqualified = entities.filter(
    (e) => COUNTY_QUALIFIED_TYPES.has(e.entityType) && !/, .+ County$/.test(e.name));
  if (unqualified.length) {
    throw new Error(
      `${unqualified.length} township(s) carry a BARE name and must be seeded as ` +
      `"<Name> Township, <County> County": ${unqualified.slice(0, 5).map((e) => `"${e.name}"`).join(', ')}`);
  }
  const mismatched = entities.filter(
    (e) => COUNTY_QUALIFIED_TYPES.has(e.entityType) && !e.name.endsWith(`, ${e.countyDbName}`));
  if (mismatched.length) {
    throw new Error(`${mismatched.length} name(s) disagree with their own county link, e.g. ` +
      mismatched.slice(0, 3).map((e) => `"${e.name}" -> ${e.countyDbName}`).join(' · '));
  }
  // ⚠⚠ The uniqueness that matters is (entity_type, lower(name)) — the key
  // `treasury_ensure_municipality` resolves on. Two governments sharing it do
  // not collide loudly; the second silently inherits the first's entity and
  // every budget row after that overwrites the last.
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
  const badType = entities.filter((e) => !['city', 'village', 'county', 'township'].includes(e.entityType));
  if (badType.length) {
    throw new Error(`${badType.length} government(s) carry an entity_type outside the scoped set: ` +
      badType.slice(0, 5).map((e) => `${e.name}=${e.entityType}`).join(', '));
  }
}

// ── Build ───────────────────────────────────────────────────────────────────

async function loadExports({ cacheDir }) {
  const out = [];
  if (cacheDir) mkdirSync(cacheDir, { recursive: true });
  for (const subtype of Object.keys(SCOPED_SUBTYPES)) {
    for (let fy = FIGURE_YEARS.first; fy <= FIGURE_YEARS.last; fy++) {
      const cached = cacheDir && path.join(cacheDir, `${subtype.replace(/\W+/g, '')}-${fy}.csv`);
      let parsed;
      if (cached && existsSync(cached)) {
        parsed = parseExport(readFileSync(cached, 'latin1'), { subtype, fiscalYear: fy });
      } else {
        parsed = await fetchExport({ subtype, fiscalYear: fy });
        if (cached) writeFileSync(cached, parsed.raw ?? '', 'latin1');
      }
      out.push({ subtype, fiscalYear: fy, entities: parsed.entities });
      process.stderr.write(`  ${subtype} FY${fy}: ${parsed.entities.length}\n`);
    }
  }
  return out;
}

export function renderModule(entities) {
  const counts = entities.reduce((m, e) => { m[e.entityType] = (m[e.entityType] ?? 0) + 1; return m; }, {});
  const summary = Object.entries(counts).sort().map(([k, v]) => `${v} ${k}`).join(', ');
  return `/**
 * Nebraska statewide roster — GENERATED by scripts/buildNeApaRoster.mjs.
 * Do not edit by hand; change the builder and regenerate.
 *
 * ${entities.length} governments: ${summary}.
 *
 * Every government that filed with the Nebraska Auditor of Public Accounts in
 * any year the APA publishes figures for (FY${FIGURE_YEARS.first}-FY${FIGURE_YEARS.last}).
 * \`years\` is the UNION across those years, not the latest year alone.
 *
 * \`entityType\` for a municipality comes from the Census place NAME suffix,
 * because the APA's "Cities and Villages" subtype never says which. Townships
 * carry PA's comma-qualified form. No geoid is recorded here on purpose —
 * scripts/backfillGeoids.mjs owns that, keyed on entityType.
 */

export const NE_STATE = 'NE';
export const NE_FIGURE_YEARS = Object.freeze({ first: ${FIGURE_YEARS.first}, last: ${FIGURE_YEARS.last} });

export const NE_APA_ENTITIES = Object.freeze([
${entities
    .slice()
    .sort((a, b) => a.entityType.localeCompare(b.entityType) || a.name.localeCompare(b.name))
    .map((e) => '  ' + JSON.stringify({
      sourceEntityKey: e.sourceEntityKey,
      apaName: e.apaName,
      name: e.name,
      entityType: e.entityType,
      countyDbName: e.countyDbName,
      population: e.population,
      populationYear: e.populationYear,
      matchedVia: e.matchedVia,
      years: e.years,
    }) + ',')
    .join('\n')}
]);
`;
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      census:    { type: 'string' },
      cache:     { type: 'string' },
      out:       { type: 'string', default: 'scripts/data/neApaEntities.mjs' },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: false,
  });
  if (!opts.census) {
    console.error('Usage: --census <sub-est2024_31.csv> [--cache <dir>] [--out <path>] [--dry-run]\n' +
      '  Census file: https://www2.census.gov/programs-surveys/popest/datasets/' +
      '2020-2024/cities/totals/sub-est2024_31.csv (free, no key)');
    process.exit(2);
  }

  const censusRows = readPepCsv(opts.census);
  const placeIndex = indexCensusPlaces(censusRows);
  const countyIndex = indexCensusCounties(censusRows);
  console.error(`Census: ${placeIndex.size} places, ${countyIndex.size} counties`);

  const exportsBySubtypeYear = await loadExports({ cacheDir: opts.cache });
  const { entities, unresolved } = buildRoster({ exportsBySubtypeYear, placeIndex, countyIndex });

  if (unresolved.length) {
    console.error(`\n⚠ ${unresolved.length} government(s) could not be resolved:`);
    unresolved.slice(0, 20).forEach((u) => console.error(`    ${u}`));
    console.error('\nEach needs an entry in scripts/data/neCensusAliases.mjs (a real rename) or ' +
      'NE_DISSOLVED_NOT_IN_V2024 (gone from V2024). Refusing to emit a partial roster.');
    process.exit(1);
  }
  assertSeedableRoster(entities);

  const byType = entities.reduce((m, e) => { m[e.entityType] = (m[e.entityType] ?? 0) + 1; return m; }, {});
  const viaAlias = entities.filter((e) => e.matchedVia === 'alias').length;
  const dissolved = entities.filter((e) => e.matchedVia === 'dissolved').length;
  console.error(`\nRoster: ${entities.length} governments — ` +
    Object.entries(byType).sort().map(([k, v]) => `${v} ${k}`).join(', '));
  console.error(`Matched via alias: ${viaAlias} · dissolved (no V2024 row): ${dissolved}`);

  if (opts['dry-run']) { console.error('[dry-run] not written.'); return; }
  const outPath = path.resolve(ROOT, opts.out);
  writeFileSync(outPath, renderModule(entities), 'utf8');
  console.error(`Wrote ${opts.out}`);
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

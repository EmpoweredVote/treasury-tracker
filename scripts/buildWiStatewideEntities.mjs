/**
 * Build the Wisconsin statewide roster from the DOR CMREB workbooks.
 *
 * NO SHEBANG — tests import from here.
 *
 * Emits scripts/data/wiStatewideEntities.mjs: every Wisconsin CITY, VILLAGE and
 * COUNTY that appears in any published CMREB year, with the DOR's own stable
 * unit id, its county, and the population DOR printed in that entity's latest
 * year.
 *
 * Usage:
 *   node scripts/buildWiStatewideEntities.mjs --dir _wi-recon
 *
 * ── ⭐⭐ TOWNS ARE COUNTY-QUALIFIED, FOLLOWING PENNSYLVANIA ──────────────────
 *
 * Wisconsin reuses town names across county lines relentlessly: measured on
 * CY2024, 1,242 town rows carry only 1,008 distinct names. 145 are shared —
 * TWELVE Towns of Lincoln, eight Washingtons, seven Scotts, seven Unions —
 * covering 379 rows, against `UNIQUE (lower(name), state, entity_type)`.
 *
 * This repo had already solved that, for a state with the same problem:
 *
 *     PA stores `Franklin Township, Adams County`  (sixteen of them)
 *
 * ⚠ The first pass recorded "no precedent exists" and held the towns back. That
 * was wrong — it had searched only for a PARENTHETICAL qualifier and missed the
 * comma form sitting in 1,547 PA rows.
 *
 * ⭐ PA also settles HOW FAR to apply it, and the answer is measured, not
 * stylistic: **1,547 of 1,547 townships are qualified — the whole class —
 * while only 158 of 949 boroughs and 20 of 56 cities are.** So a class whose
 * names collide SYSTEMATICALLY is qualified UNIFORMLY; a class that collides
 * occasionally is qualified only where needed. WI towns are PA townships.
 *
 * ⚠⚠ SO ALL 1,242 ARE QUALIFIED, NOT ONLY THE 145 THAT COLLIDE TODAY. If only
 * collisions were qualified, a town incorporating later into a colliding name
 * would force a RENAME of an entity that already carries budget rows — which is
 * the Marathon fork hazard below, applied to live history. Uniform is the only
 * form that is stable against the next CMREB year.
 *
 * ⭐ BASE NAME FIRST, not "Town of Lincoln". WI cities and villages are stored
 * bare (`Madison`, `Friendship`), and a "Town of …" prefix files all 1,242
 * under T, away from their own county's other governments. PA's form sorts well
 * for exactly this reason — the class word trails. `entity_type` carries the
 * legal class.
 *
 * ✅ MEASURED before adopting: `<Name>, <County> County` yields 1,242 distinct
 * names for 1,242 towns — ZERO collisions, zero clashes with any WI city,
 * village or county name, longest 35 chars. **It needs no migration and no
 * index change.** ⚠ 25 read `Adams, Adams County`; accurate, and PA is the same.
 *
 * ── ⭐ `sourceEntityKey` IS THE JOIN KEY, NEVER `name` ───────────────────────
 *
 * `WI-DOR-<CountyCode>-<MuniCode>` is the DOR's own municipality code. Measured
 * across all four sheets of CY2024: 1,921 rows, 1,921 distinct keys, zero
 * collisions — unique statewide INCLUDING the towns. Passing it to
 * `treasury_ensure_municipality` is what makes a DOR re-spelling a non-event
 * rather than a forked city; see scripts/lib/ensureMunicipality.mjs for the two
 * Minnesota incidents that motivated it.
 *
 * ── ⚠ Population is DOR's, not Census ───────────────────────────────────────
 *
 * The CMREB `Population` column is a Wisconsin DOA estimate for the reporting
 * year. Taken as printed from the entity's LATEST published year. The bulletin
 * warns a county figure may exceed the sum of its municipalities because some
 * cities and villages straddle county lines, so nothing here is derived.
 */

import ExcelJS from 'exceljs';
import { parseArgs } from 'node:util';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  sheetFor, headerMap, dataRows, cellText, cellNum, titleCase,
} from './loadWICMREB.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The years this roster is built from, oldest first. */
export const CMREB_YEARS = [2020, 2021, 2022, 2023, 2024];

/** Every general-purpose Wisconsin government that files a CMREB report. */
export const SEEDED_TYPES = ['county', 'city', 'village', 'town'];

/**
 * ⚠ The class whose names are qualified with their county, following PA's
 * townships. See the header for why this is the whole class and not just the
 * 145 names that collide today.
 */
export const COUNTY_QUALIFIED_TYPES = new Set(['town']);

/**
 * "DANE" -> "Dane County"; a city or village keeps its own name; a TOWN carries
 * its county, because 145 town names are shared across county lines.
 *
 * @param {string} entityType
 * @param {string} published        the name as DOR prints it
 * @param {string} [countyPublished] DOR's county name — REQUIRED for a town
 */
export function dbNameFor(entityType, published, countyPublished) {
  const t = titleCase(published);
  if (entityType === 'county') return `${t} County`;
  if (!COUNTY_QUALIFIED_TYPES.has(entityType)) return t;
  if (!countyPublished) {
    throw new Error(
      `a ${entityType} needs its county to be named — "${t}" alone is not unique in Wisconsin`);
  }
  return `${t}, ${titleCase(countyPublished)} County`;
}

/**
 * Read one workbook into a flat list of {key, entityType, name, county, population}.
 * Uses the loader's own sheet/header/row helpers so the roster can never be
 * built from a layout the loader would refuse.
 */
export async function readYear(file, entityTypes = SEEDED_TYPES) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const out = [];
  const duplicates = [];
  for (const entityType of entityTypes) {
    const ws = sheetFor(wb, entityType);
    const cols = headerMap(ws);
    const seen = new Map();
    for (const row of dataRows(ws, cols)) {
      const countyCode = cellNum(row.getCell(cols.get('CountyCode')));
      const muniCode = cellNum(row.getCell(cols.get('MuniCode')));
      if (!Number.isFinite(countyCode) || !Number.isFinite(muniCode)) {
        throw new Error(
          `${path.basename(file)} ${ws.name}: a row has no CountyCode/MuniCode — ` +
          `the stable key is not derivable, refusing to build a name-keyed roster.`);
      }
      const population = cellNum(row.getCell(cols.get('Population')));
      const sourceEntityKey = `WI-DOR-${countyCode}-${muniCode}`;
      const revenue = cellNum(row.getCell(cols.get('Subtotal-General Revenues')));
      const expenditure = cellNum(row.getCell(cols.get('Sub-total Expenditure')));

      // ── ⚠⚠ THE PUBLISHER SHIPS THE SAME GOVERNMENT TWICE ─────────────────
      //
      // CMREB2023 lists WALDO (village, Sheboygan) on two rows and, on the
      // Towns sheet, key 37-76 likewise. Both pairs are byte-identical, so
      // nothing is at stake in the figures — but the roster must not count the
      // year twice, and the next one may NOT be identical. A pair that
      // disagrees is a genuine ambiguity about which row is the government's
      // actual filing, and there is no basis here for choosing. Refuse it.
      const prior = seen.get(sourceEntityKey);
      if (prior) {
        if (prior.revenue !== revenue || prior.expenditure !== expenditure) {
          throw new Error(
            `${path.basename(file)} ${ws.name}: ${sourceEntityKey} ` +
            `("${prior.publishedName}") appears twice with DIFFERENT figures — ` +
            `revenue ${prior.revenue.toLocaleString()} vs ${revenue.toLocaleString()}, ` +
            `expenditure ${prior.expenditure.toLocaleString()} vs ${expenditure.toLocaleString()}. ` +
            `Which row is the filing cannot be decided here; re-probe the workbook.`);
        }
        duplicates.push(`${ws.name} ${sourceEntityKey} "${prior.publishedName}" (identical figures)`);
        continue;
      }
      const entry = {
        sourceEntityKey,
        entityType,
        publishedName: cellText(row.getCell(cols.get('Municipality'))),
        countyPublished: cellText(row.getCell(cols.get('CountyName'))),
        population: Number.isFinite(population) ? population : 0,
        revenue,
        expenditure,
      };
      seen.set(sourceEntityKey, entry);
      out.push(entry);
    }
  }
  return { rows: out, duplicates };
}

/**
 * Fold every year into one roster, latest year winning on name and population.
 *
 * ⚠ The village and town counts MOVE between years (412 villages in CY2020,
 * 417 in CY2024) because Wisconsin towns incorporate as villages. A roster built
 * from one year would silently omit the others, so this unions across all of
 * them and records which years each entity actually filed.
 */
export function foldYears(perYear) {
  const byKey = new Map();
  const renames = [];
  const typeChanges = [];
  for (const { year, rows } of perYear) {
    for (const r of rows) {
      const prior = byKey.get(r.sourceEntityKey);
      const name = dbNameFor(r.entityType, r.publishedName, r.countyPublished);
      if (prior) {
        if (prior.name !== name) {
          renames.push(`${r.sourceEntityKey}: "${prior.name}" (CY${prior.latestYear}) -> "${name}" (CY${year})`);
        }
        // ⭐ A town that incorporates as a village changes SHEET, so the same
        // DOR key appears under two entity types. The latest year is the
        // entity's current legal class; record the change rather than let the
        // fold hide it.
        if (prior.entityType !== r.entityType) {
          typeChanges.push(`${r.sourceEntityKey} ${name}: ${prior.entityType} (CY${prior.latestYear}) -> ${r.entityType} (CY${year})`);
        }
      }
      byKey.set(r.sourceEntityKey, {
        sourceEntityKey: r.sourceEntityKey,
        name,
        entityType: r.entityType,
        countyDbName: `${titleCase(r.countyPublished)} County`,
        population: r.population,
        populationYear: year,
        latestYear: year,
        // ⚠ A year must appear ONCE. readYear already collapses the rows the
        // publisher ships twice, but this is the invariant the roster's
        // consumers actually depend on: verifyWiStatewideLoad derives one
        // intended budget row per (entity, year, dataset) from this list, so a
        // repeated year silently inflates the expected count — which is
        // exactly how a verifier came to print two different digests and
        // report success.
        fiscalYears: [...new Set([...(prior?.fiscalYears ?? []), year])],
      });
    }
  }
  const entities = [...byKey.values()];
  for (const e of entities) {
    if (new Set(e.fiscalYears).size !== e.fiscalYears.length) {
      throw new Error(`${e.sourceEntityKey} (${e.name}) lists a year twice: ${e.fiscalYears.join(', ')}`);
    }
  }
  return { entities, renames, typeChanges };
}

/**
 * ⚠⚠ The gate that makes this roster safe to seed: every (lower(name),
 * entity_type) pair must be UNIQUE, because that is exactly what the database
 * enforces. If a future CMREB year incorporates a village whose name already
 * belongs to another village, this fails HERE — at build time, with both names
 * in hand — rather than as a confusing upsert collision mid-load.
 */
export function assertSeedableIdentity(entities) {
  const seen = new Map();
  const clashes = [];
  for (const e of entities) {
    const k = `${e.entityType}|${e.name.toLowerCase()}`;
    if (seen.has(k)) {
      clashes.push(`${e.entityType} "${e.name}": ${seen.get(k).sourceEntityKey} and ${e.sourceEntityKey}`);
    }
    seen.set(k, e);
  }
  if (clashes.length) {
    throw new Error(
      `${clashes.length} name collision(s) — municipalities_name_ci_state_type_uniq would ` +
      `collapse these into one government:\n  ${clashes.join('\n  ')}\n` +
      `Resolve the identity question before seeding; do NOT drop the duplicates.`);
  }
}

function render(entities, meta) {
  const sorted = [...entities].sort(
    (a, b) => a.entityType.localeCompare(b.entityType) || a.name.localeCompare(b.name));
  const body = sorted.map((e) => '  ' + JSON.stringify({
    sourceEntityKey: e.sourceEntityKey,
    name: e.name,
    entityType: e.entityType,
    countyDbName: e.countyDbName,
    population: e.population,
    populationYear: e.populationYear,
    fiscalYears: e.fiscalYears,
  })).join(',\n');

  const counts = SEEDED_TYPES.map(
    (t) => `${t} ${sorted.filter((e) => e.entityType === t).length}`).join(' · ');

  return `/**
 * Wisconsin statewide roster — every city, village, town and county in the DOR
 * CMREB workbooks for CY${CMREB_YEARS[0]}-CY${CMREB_YEARS.at(-1)}.
 *
 * ⚠⚠ GENERATED by scripts/buildWiStatewideEntities.mjs. Do not hand-edit;
 * change the generator and re-run it against the workbooks.
 *
 * NO SHEBANG — tests import this module.
 *
 * Built ${meta.builtOn} from ${CMREB_YEARS.length} workbooks: ${counts} = ${sorted.length} governments.
 *
 * ⭐⭐ EVERY TOWN CARRIES ITS COUNTY — \`Lincoln, Adams County\` — because 145
 * town names are shared across county lines (twelve Towns of Lincoln) and the
 * unique index is (lower(name), state, entity_type). This follows PA, which
 * stores \`Franklin Township, Adams County\` and qualifies 1,547 of 1,547
 * townships. ⚠ The whole class is qualified, not only today's collisions — see
 * the generator's header for why that is the stable choice.
 *
 * ⭐ \`sourceEntityKey\` is the DOR's own municipality code and the join key.
 * \`name\` is NOT stable across years; the key is.
 *
 * ⚠ \`population\` is a Wisconsin DOA estimate printed by DOR for
 * \`populationYear\`, that entity's latest filed year. Not Census, not derived.
 *
 * ⚠ \`fiscalYears\` lists only the years the entity actually appears in. Village
 * counts move between years as towns incorporate; a missing year is a
 * non-filing, never a zero.
 */

export const WI_CMREB_YEARS = ${JSON.stringify(CMREB_YEARS)};

export const WI_STATE = { name: 'Wisconsin', state: 'WI', entityType: 'state' };

export const WI_STATEWIDE_ENTITIES = [
${body},
];
`;
}

async function main() {
  const { values: opts } = parseArgs({
    options: { dir: { type: 'string', default: '_wi-recon' }, out: { type: 'string' } },
    strict: false,
  });

  const perYear = [];
  const allDuplicates = [];
  for (const year of CMREB_YEARS) {
    const file = path.join(ROOT, opts.dir, `CMREB${year}.xlsx`);
    const { rows, duplicates } = await readYear(file);
    perYear.push({ year, rows });
    allDuplicates.push(...duplicates.map((d) => `CY${year} ${d}`));
    console.log(`CY${year}: ${rows.length} governments from ${path.basename(file)}`
      + (duplicates.length ? `  ⚠ ${duplicates.length} duplicate row(s) collapsed` : ''));
  }

  if (allDuplicates.length) {
    console.log(`\n⚠⚠ ${allDuplicates.length} row(s) the PUBLISHER shipped twice:`);
    allDuplicates.forEach((d) => console.log(`  ${d}`));
  }

  const { entities, renames, typeChanges } = foldYears(perYear);

  if (renames.length) {
    console.log(`\n⚠ ${renames.length} name change(s) absorbed by the stable key:`);
    renames.forEach((r) => console.log(`  ${r}`));
  }
  if (typeChanges.length) {
    console.log(`\n⚠ ${typeChanges.length} entity-type change(s) — a town that incorporated:`);
    typeChanges.forEach((r) => console.log(`  ${r}`));
  }

  assertSeedableIdentity(entities);

  for (const t of SEEDED_TYPES) {
    console.log(`${t}: ${entities.filter((e) => e.entityType === t).length}`);
  }
  console.log(`TOTAL ${entities.length} governments, all identities unique.`);

  const out = opts.out ?? path.join(ROOT, 'scripts', 'data', 'wiStatewideEntities.mjs');
  writeFileSync(out, render(entities, { builtOn: new Date().toISOString().slice(0, 10) }));
  console.log(`\nWrote ${path.relative(ROOT, out)}`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });

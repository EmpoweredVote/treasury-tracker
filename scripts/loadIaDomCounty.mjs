/**
 * Load the Iowa DOM county datasets — 936, 937, 938, 939.
 *
 * NO SHEBANG — imported by tests.
 *
 * Usage:
 *   node scripts/loadIaDomCounty.mjs --dataset 936            # dry run
 *   node scripts/loadIaDomCounty.mjs --dataset 936 --commit   # write
 *   node scripts/loadIaDomCounty.mjs --dataset 936 --fy 2025 --commit
 *
 * Spec: docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

import { readZippedCsv } from './lib/iaDom.mjs';
import {
  COUNTY_DATASETS, COUNTY_IDS, FY_WINDOW_COUNTY, inWindowCounty, money,
} from './lib/iaDomCounty.mjs';
import { buildCountyTree } from './lib/iaDomCountyTree.mjs';
import {
  tieGate, blockingTieFailures, coverageGate, identityGate, perYearIdentity,
} from './lib/iaDomCountyGates.mjs';
import { iaEntityByFips, IA_COUNTY_STATE } from './data/iaDomCountyEntities.mjs';
import { sourceDateForCounty, DEFAULT_DIR } from './fetchIaDomCounty.mjs';
import { toDbNode } from './loadIaDomByFund.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';

export { DEFAULT_DIR };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Matches every county source string and NOT the city families'.
 *
 * ⚠ Used by the never-overwrite guard: a row whose `data_source` does not match
 * this was written by something else and is preserved, not replaced.
 */
export const SOURCE_PREFIX_COUNTY = /^Iowa DOM County (?:Actual|Budgeted) (?:Revenues|Expenditures) by /;

/** Reader-facing wording. The DB token is not reader copy. */
const SCOPE_LABEL = 'total governmental';

/**
 * The `data_source` string for one (dataset, fiscal year).
 *
 * ⚠ The registry patterns in `scripts/data/iaDomCountyFamilies.mjs` match on
 * exactly this output. They build their samples by CALLING this function, never
 * by retyping the string.
 *
 * @param {typeof COUNTY_DATASETS[936]} descriptor
 * @param {number} fiscalYear
 * @returns {string}
 */
export function dataSourceString(descriptor, fiscalYear) {
  return `Iowa DOM ${descriptor.title} — ${descriptor.axis} `
    + `(FY${fiscalYear} ${descriptor.basis}, ${SCOPE_LABEL})`;
}

/**
 * The axis stamps for one dataset.
 *
 * ⚠ `fund_scope` is `total_governmental`, NOT `all_funds`. The county budget
 * form has no enterprise, proprietary or business-type category anywhere in its
 * ten service areas; claiming `all_funds` would assert coverage the form does
 * not have.
 *
 * ⚠ `audit_grade` is a CONSIDERED `unknown`: Iowa Code ch. 11 audits are filed
 * with the Auditor of State, while these datasets come from the Department of
 * Management and carry no audit attestation.
 *
 * @param {typeof COUNTY_DATASETS[936]} descriptor
 */
export function axesFor(descriptor) {
  return Object.freeze({
    basis: descriptor.basis,
    fund_scope: 'total_governmental',
    derivation: 'derived',
    fiscal_year_start_month: 7,       // Iowa county FY runs 1 July - 30 June
    reporting_entity: 'unknown',
    accounting_basis: 'unknown',
    audit_grade: 'unknown',
  });
}

/**
 * Plan the writes for ONE (dataset, fiscal year). Writes nothing.
 *
 * @param {Record<string,string>[]} allRows  every row of the dataset
 * @param {typeof COUNTY_DATASETS[936]} descriptor
 * @param {number} fy
 * @param {{sourceDate?: string}} [opts]
 * @returns {{rows: object[], skipped: {fips: string, name: string, reason: string}[]}}
 */
export function planCountyYear(allRows, descriptor, fy, opts = {}) {
  if (!inWindowCounty(descriptor.id, fy)) {
    throw new Error(
      `Iowa DOM county: dataset ${descriptor.id} FY${fy} is out of window. `
      + 'FY_WINDOW_COUNTY is the authority on which years may load; a year is '
      + 'admitted because it was MEASURED sound, never because it was published.',
    );
  }

  const rows = [];
  const skipped = [];
  const sourceName = dataSourceString(descriptor, fy);

  for (const raw of allRows) {
    if (Number(raw.fiscal_year) !== fy) continue;

    // ⚠⚠ TRIM BEFORE LOOKUP. `iaEntityByFips` is a bare Map.get that refuses to
    // guess, so an untrimmed cell would lose a WHOLE COUNTY silently.
    const fips = String(raw[descriptor.keyCol] ?? '').trim();
    const entity = iaEntityByFips(fips);

    // ⚠⚠ REFUSE BEFORE THE ALL-ZERO SKIP. On the city load an unregistered code
    // was pushed to `skipped` and the run still reported success. Ordering this
    // first is what stops a typo being absorbed as a legitimate skip.
    if (!entity) {
      throw new Error(
        `Iowa DOM county: dataset ${descriptor.id} FY${fy} — unregistered county FIPS `
        + `"${fips}" (${raw.county_name ?? 'no name'}). Re-run `
        + 'scripts/buildIaDomCountyEntities.mjs; refusing rather than dropping a county.',
      );
    }

    const tree = buildCountyTree(raw, descriptor);

    // A $0 row asserts "this county spent nothing", which is indistinguishable
    // from "this county did not file". No such row exists in the published data
    // today; the guard is what keeps it that way if one appears.
    if (tree.total === 0 && tree.children.every((c) => c.amount === 0)) {
      skipped.push({ fips, name: entity.name, reason: 'all_zero' });
      continue;
    }

    rows.push({
      fips,
      municipalityName: entity.name,
      state: IA_COUNTY_STATE,
      geoid: entity.geoid,
      fiscalYear: fy,
      datasetType: descriptor.side === 'revenue' ? 'revenue' : 'operating',
      total: tree.total,
      children: tree.children,
      sourceName,
      sourceUrl: descriptor.landingUrl,
      sourceDate: opts.sourceDate ?? null,
    });
  }

  return { rows, skipped };
}

/**
 * Write one planned year.
 *
 * @param {object} db                      supabase client
 * @param {object[]} planned               rows from `planCountyYear`
 * @param {typeof COUNTY_DATASETS[936]} descriptor
 * @param {{municipalityIdFor: (row: object) => Promise<string>}} deps
 */
export async function commitCountyYear(db, planned, descriptor, deps) {
  const axes = axesFor(descriptor);
  let written = 0;
  let conflicts = 0;

  for (const row of planned) {
    const municipalityId = await deps.municipalityIdFor(row);

    const { data: existing, error: lookupError } = await db.schema('treasury')
      .from('budgets')
      .select('data_source')
      .eq('municipality_id', municipalityId)
      .eq('fiscal_year', row.fiscalYear)
      .eq('dataset_type', row.datasetType)
      .eq('fund_scope', axes.fund_scope)
      .eq('basis', axes.basis)
      .maybeSingle();

    if (lookupError) {
      throw new Error(
        `Iowa DOM county: never-overwrite lookup failed for ${row.municipalityName} `
        + `FY${row.fiscalYear}: ${lookupError.message}. `
        + 'Refusing to write — an unreadable guard is not a passed guard.',
      );
    }

    if (existing && !SOURCE_PREFIX_COUNTY.test(String(existing.data_source ?? ''))) {
      conflicts += 1;
      process.stdout.write(
        `   SKIP ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} — `
        + `"${existing.data_source}" preserved (never-overwrite)\n`,
      );
      continue;
    }

    const tree = row.children.map(toDbNode);
    const { data: result, error } = await db.rpc('treasury_sync_city_budget', {
      p_municipality_id: municipalityId,
      p_fiscal_year: row.fiscalYear,
      p_dataset_type: row.datasetType,
      p_total: row.total,
      p_tree: tree,
      p_row_count: tree.length,
      p_data_source_name: row.sourceName,
      p_source_url: row.sourceUrl,
      p_source_date: row.sourceDate,
      p_fund_scope: axes.fund_scope,
      p_basis: axes.basis,
      p_derivation: axes.derivation,
      p_fiscal_year_start_month: axes.fiscal_year_start_month,
    });

    // ⚠⚠ THE RPC REPORTS FAILURE INSIDE A SUCCESSFUL CALL — its guards return
    // jsonb carrying `error`, so supabase-js hands back error:null. Checking
    // only the transport error counts a REFUSED write as written.
    const verdict = classifySyncResult(error ? null : result);
    if (!verdict.ok) {
      throw new Error(
        `Iowa DOM county: ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} `
        + `[${verdict.kind}]: ${error?.message ?? verdict.message}`,
      );
    }
    written += 1;
  }

  return { written, conflicts, skipped: 0 };
}

/**
 * Read one dataset's archive and run every gate over it. Writes nothing.
 *
 * @param {number} id
 * @param {string} [dir]
 */
export function gateReportCounty(id, dir = DEFAULT_DIR) {
  const descriptor = COUNTY_DATASETS[id];
  const rows = readZippedCsv(path.join(dir, `${id}.zip`));

  const tie = tieGate(rows, descriptor);
  const expectedChecks = rows.length * Object.keys(descriptor.parents).length;
  // ⚠ A gate that declines a check is a failed gate, not a passed one.
  if (tie.checked !== expectedChecks) {
    throw new Error(
      `Iowa DOM county: tie gate performed ${tie.checked} checks, expected `
      + `${expectedChecks} (${rows.length} rows x ${Object.keys(descriptor.parents).length} `
      + 'parents). A skipped check is not a passed check.',
    );
  }

  // ⚠⚠ COUNT DISTINCT COUNTIES PER YEAR, NOT ROWS PER YEAR. A year holding one
  // county twice and another not at all still counts 99 and would pass.
  const byFy = {};
  const inWindow = [];
  for (const r of rows) {
    const fy = Number(r.fiscal_year);
    if (!inWindowCounty(id, fy)) continue;
    inWindow.push(r);
    (byFy[fy] ??= new Set()).add(String(r[descriptor.keyCol] ?? '').trim());
  }

  return {
    rows: rows.length,
    tie,
    blocking: blockingTieFailures(tie.failures),
    coverage: coverageGate(Object.fromEntries(
      Object.entries(byFy).map(([fy, set]) => [fy, set.size]),
    )),
    // ⚠ PER YEAR. A dataset-wide identityGate reports every county that appears
    // in more than one year as a duplicate — all 99 on a healthy 16-year file.
    identity: perYearIdentity(inWindow, descriptor),
  };
}

function loadEnv() {
  for (const f of ['.env', '.env.local']) {
    try {
      for (const line of readFileSync(path.join(ROOT, f), 'utf8').split('\n')) {
        const [k, ...v] = line.split('=');
        if (k && v.length && !process.env[k.trim()]) process.env[k.trim()] = v.join('=').trim();
      }
    } catch { /* absent is fine */ }
  }
}

/**
 * Resolve the municipality id for a planned row.
 *
 * ⚠ Looks up by (state, entity_type, name) and REFUSES a miss. It never
 * creates: the 99 counties are seeded by scripts/seedIaCounties.mjs, which
 * carries the geoid and population that `ensureMunicipality` cannot.
 */
function makeMunicipalityIdFor(db) {
  const cache = new Map();
  return async (row) => {
    if (cache.has(row.fips)) return cache.get(row.fips);
    const { data, error } = await db.schema('treasury').from('municipalities')
      .select('id')
      .eq('state', row.state)
      .eq('entity_type', 'county')
      .eq('name', row.municipalityName)
      .maybeSingle();
    if (error) throw new Error(`Iowa DOM county: lookup ${row.municipalityName}: ${error.message}`);
    if (!data) {
      throw new Error(
        `Iowa DOM county: ${row.municipalityName} (${row.fips}) is not in treasury.municipalities. `
        + 'Run scripts/seedIaCounties.mjs --commit first; this loader never creates entities, '
        + 'because the geoid and population would be lost.',
      );
    }
    cache.set(row.fips, data.id);
    return data.id;
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      dataset: { type: 'string' },
      fy: { type: 'string' },
      dir: { type: 'string', default: DEFAULT_DIR },
      commit: { type: 'boolean', default: false },
    },
  });

  const ids = values.dataset ? [Number(values.dataset)] : [...COUNTY_IDS];

  for (const id of ids) {
    const descriptor = COUNTY_DATASETS[id];
    const report = gateReportCounty(id, values.dir);
    process.stdout.write(
      `\n=== ${id} ${descriptor.title} ===\n`
      + `rows ${report.rows}  tie checks ${report.tie.checked}  `
      + `known failures ${report.tie.failures.length}  BLOCKING ${report.blocking.length}\n`
      + `coverage hits ${report.coverage.length}  distinct counties `
      + `${report.identity.distinctCounties} over ${report.identity.years} years  `
      + `duplicate (county,year) ${report.identity.duplicates.length}\n`,
    );
    if (report.blocking.length) {
      throw new Error(
        `Iowa DOM county: ${id} has ${report.blocking.length} NEW tie failure(s): `
        + `${report.blocking.map((f) => `${f.county} FY${f.fy} ${f.parent} Δ${f.delta.toFixed(0)}`).join('; ')}`,
      );
    }
    if (report.coverage.length) {
      throw new Error(
        `Iowa DOM county: ${id} coverage — ${report.coverage.map((c) => `FY${c.fy}=${c.count}`).join(', ')} `
        + `(expected ${99} counties in every in-window year).`,
      );
    }
    if (!values.commit) {
      process.stdout.write('   dry run — nothing written\n');
      continue;
    }

    loadEnv();
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are required.');
    const db = createClient(url, key, { auth: { persistSession: false } });
    const municipalityIdFor = makeMunicipalityIdFor(db);

    const rows = readZippedCsv(path.join(values.dir, `${id}.zip`));
    const years = values.fy
      ? [Number(values.fy)]
      : FY_WINDOW_COUNTY[id].slice();

    const sourceDate = sourceDateForCounty(id, values.dir);

    // ⛔ Ask the gate's question for every year this run will write, before the
    // first one. Built from the SAME `dataSourceString` the planner stamps onto
    // each row. ⚠ Wired here rather than inside commitCountyYear: that function
    // is exported and exercised with stub clients.
    // See scripts/lib/registeredFamilies.mjs.
    const families = [...new Set(years.map((fy) => dataSourceString(descriptor, fy)))];
    if (!(await preflightFamilies(db, families))) process.exit(1);

    let written = 0;
    let conflicts = 0;

    for (const fy of years) {
      const planned = planCountyYear(rows, descriptor, fy, { sourceDate });

      // ⚠⚠ THE IDENTITY GATE IS PER YEAR, NOT PER DATASET. Two writes landing
      // on one entity IN THE SAME YEAR is the fork this guards against; the
      // same county appearing once in each of sixteen years is the whole point
      // of the load. Accumulating across years reported all 99 counties as
      // duplicates on the first full run — the gate was wrong, not the data.
      const identity = identityGate(planned.rows.map((r) => r.fips));
      if (identity.duplicates.length) {
        throw new Error(
          `Iowa DOM county: ${id} FY${fy} plans ${identity.duplicates.length} duplicate county `
          + `id(s): ${identity.duplicates.join(', ')}. Refusing before any write.`,
        );
      }

      const res = await commitCountyYear(db, planned.rows, descriptor, { municipalityIdFor });
      written += res.written;
      conflicts += res.conflicts;
      process.stdout.write(
        `   FY${fy}: ${res.written} written, ${res.conflicts} conflicts, `
        + `${planned.skipped.length} skipped, ${identity.count} counties\n`,
      );
    }

    process.stdout.write(`   TOTAL ${written} rows, ${conflicts} conflicts\n`);
  }
}

if (process.argv[1]?.endsWith('loadIaDomCounty.mjs')) main();

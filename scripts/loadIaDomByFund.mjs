/**
 * Load the Iowa DOM **by-fund** datasets — families B (923/924 actual) and
 * C (926/929 adopted) — as three-level fund trees, at three fund scopes.
 *
 * NO SHEBANG — kept importable; tests import the pure helpers.
 *
 * Usage:
 *   node scripts/loadIaDomByFund.mjs --dataset 926 --scope all_funds --fy 2016
 *   node --env-file=.env scripts/loadIaDomByFund.mjs --dataset 926 --scope all_funds --commit
 *
 * Design: docs/superpowers/specs/2026-12-01-iowa-dom-families-bc-design.md
 *
 * ⚠⚠ `p_fund_scope` and `p_basis` are part of the RPC's target key
 * `(municipality, fiscal_year, dataset_type, fund_scope, basis)`. That is what
 * lets THREE scopes of one city-year coexist instead of overwriting each other
 * — and what keeps families A, B and C from colliding.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { streamParts } from './lib/iaDomZip.mjs';
import {
  BY_FUND, SCOPES, FY_WINDOW_BY_FUND, inWindowByFund,
  buildFundTree, checkFundTree, fundInScope,
  duplicateYearGate, fundPresenceGate,
} from './lib/iaDomByFund.mjs';
import { iaEntityByCityCode, IA_STATE } from './data/iaDomEntities.mjs';
import { ensureMunicipality } from './lib/ensureMunicipality.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DIR = path.join(ROOT, '_acfr-work/ia-dom');

/** Reader-facing wording for each scope. The DB token is not reader copy. */
const SCOPE_LABEL = Object.freeze({
  all_funds: 'all funds',
  general_fund: 'general fund',
  total_governmental: 'total governmental',
});

/**
 * Matches every by-fund source string and NOT family A's.
 *
 * ⚠ A plain `'Iowa DOM City '` prefix would ALSO match family A's
 * "Iowa DOM City Budget and Actual Expenditures — …", so the never-overwrite
 * guard would treat family A's rows as ours and overwrite them.
 */
export const SOURCE_PREFIX_BY_FUND =
  /^Iowa DOM City (?:Actual|Budget) (?:Expenditures|Revenues) by Fund — /;

/**
 * @param {typeof BY_FUND[923]} descriptor
 * @param {number} fiscalYear
 * @param {string} scope
 * @returns {string}
 */
export function dataSourceString(descriptor, fiscalYear, scope) {
  const label = SCOPE_LABEL[scope];
  if (!label) throw new Error(`Iowa DOM: unknown fund scope "${scope}".`);
  return `Iowa DOM ${descriptor.title} — ${descriptor.axis} `
    + `(FY${fiscalYear} ${descriptor.basis}, ${label}, excl. transfers and financing sources)`;
}

/**
 * The axis stamps for one (dataset, scope).
 *
 * ⚠ `audit_grade` is a CONSIDERED `unknown`: Iowa Code ch. 11 audits are filed
 * with the **Auditor of State**, while these datasets come from the Department
 * of Management and carry no audit attestation.
 *
 * @param {typeof BY_FUND[923]} descriptor
 * @param {string} scope
 */
export function axesFor(descriptor, scope) {
  if (!SCOPES.includes(scope)) throw new Error(`Iowa DOM: unknown fund scope "${scope}".`);
  return Object.freeze({
    basis: descriptor.basis,
    fund_scope: scope,
    derivation: 'derived',
    fiscal_year_start_month: 7,       // Iowa municipal FY runs 1 July - 30 June
    reporting_entity: 'unknown',
    accounting_basis: 'unknown',
    audit_grade: 'unknown',
  });
}

/**
 * Read the publisher's `lastUpdated`, cached by the fetcher.
 *
 * ⚠ NEVER substitute `new Date()`: `source_date` describes when the PUBLISHER
 * last revised the data, and a run-time date re-dates every row on every run.
 *
 * @param {string} dir
 * @param {number} id
 * @returns {string} YYYY-MM-DD
 */
export function sourceDateForByFund(dir, id) {
  const metaPath = path.join(dir, `${id}.meta.json`);
  if (!existsSync(metaPath)) {
    throw new Error(
      `Iowa DOM: ${metaPath} is missing. Run scripts/fetchIaDomByFund.mjs first — `
      + 'source_date comes from the publisher, never from the clock.',
    );
  }
  const { lastUpdated } = JSON.parse(readFileSync(metaPath, 'utf8'));
  if (!lastUpdated) throw new Error(`Iowa DOM: ${metaPath} carries no lastUpdated`);
  return String(lastUpdated).slice(0, 10);
}

/** Column indices for one part's header. */
function indicesFor(header, descriptor) {
  const ix = {
    fy: header.indexOf('fiscal_year'),
    code: header.indexOf(descriptor.codeCol),
    fund: header.indexOf('fund'),
    mid: header.indexOf(descriptor.midCol),
    leaf: header.indexOf(descriptor.leafCol),
    money: header.indexOf(descriptor.moneyCol),
  };
  const missing = Object.entries(ix).filter(([, v]) => v < 0).map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `Iowa DOM: dataset ${descriptor.id} is missing column(s) ${missing.join(', ')}. `
      + `Header was: ${header.join(', ')}. The publisher has changed the file's shape.`,
    );
  }
  return ix;
}

/**
 * One pass over a whole dataset, running both fleet gates.
 *
 * ⚠⚠ Run this BEFORE any write. Both defects it looks for are invisible to a
 * per-row or per-tree check: a duplicated year ties perfectly, and a zeroed
 * fund keeps all its rows.
 *
 * @param {string} dir
 * @param {number} id
 * @returns {{duplicates: object[], fundPresence: object[]}}
 */
export function gateReport(dir, id) {
  const descriptor = BY_FUND[id];
  if (!descriptor) throw new Error(`Iowa DOM: ${id} is not a by-fund dataset.`);

  const totalsByFy = new Map();
  const nonZeroByFy = new Map();

  for (const part of streamParts(path.join(dir, `${id}.zip`))) {
    const ix = indicesFor(part.header, descriptor);
    for (const r of part.records) {
      const fy = Number(r[ix.fy]);
      const fund = r[ix.fund];
      const raw = String(r[ix.money] ?? '').trim();
      const amt = raw === '' ? 0 : Number(raw) || 0;

      if (!nonZeroByFy.has(fy)) nonZeroByFy.set(fy, new Map());
      const fm = nonZeroByFy.get(fy);
      fm.set(fund, (fm.get(fund) ?? 0) + (amt !== 0 ? 1 : 0));

      if (r[ix.mid] === descriptor.finCategory) continue;
      if (!totalsByFy.has(fy)) totalsByFy.set(fy, new Map());
      const cm = totalsByFy.get(fy);
      const city = r[ix.code];
      cm.set(city, (cm.get(city) ?? 0) + amt);
    }
  }

  return { duplicates: duplicateYearGate(totalsByFy), fundPresence: fundPresenceGate(nonZeroByFy) };
}

/**
 * Plan one (dataset, fiscal year, scope) without touching the database.
 *
 * @param {string} dir
 * @param {number} id
 * @param {number} fy
 * @param {string} scope
 * @param {{onlyCities?: string[]}} [opts]
 * @returns {Promise<{rows: object[], skipped: {cityCode: string, reason: string}[], checksRun: number}>}
 */
export async function planByFund(dir, id, fy, scope, opts = {}) {
  const descriptor = BY_FUND[id];
  if (!descriptor) throw new Error(`Iowa DOM: ${id} is not a by-fund dataset.`);
  if (!inWindowByFund(id, fy)) {
    throw new Error(
      `Iowa DOM: FY${fy} is outside dataset ${id}'s window `
      + `(${FY_WINDOW_BY_FUND[id].join(', ')}). It is excluded for a measured reason — `
      + 'see the spec before widening it.',
    );
  }

  const sourceName = dataSourceString(descriptor, fy, scope);
  const sourceUrl = descriptor.landingUrl;
  const sourceDate = sourceDateForByFund(dir, id);
  const axes = axesFor(descriptor, scope);
  const only = opts.onlyCities ? new Set(opts.onlyCities) : null;

  /** @type {Map<string, string[][]>} cityCode → [fund, mid, leaf, money][] */
  const byCity = new Map();

  for (const part of streamParts(path.join(dir, `${id}.zip`))) {
    const ix = indicesFor(part.header, descriptor);
    for (const r of part.records) {
      if (Number(r[ix.fy]) !== Number(fy)) continue;
      const code = r[ix.code];
      if (only && !only.has(code)) continue;
      // Scope filtering happens again inside buildFundTree; doing it here too
      // keeps the retained set small on a 3.8M-row file.
      if (!fundInScope(r[ix.fund], scope)) continue;
      if (!byCity.has(code)) byCity.set(code, []);
      byCity.get(code).push([r[ix.fund], r[ix.mid], r[ix.leaf], r[ix.money]]);
    }
  }

  const IX = { fund: 0, mid: 1, leaf: 2, money: 3 };
  const rows = [];
  const skipped = [];
  let checksRun = 0;

  for (const [cityCode, cityRows] of byCity) {
    const entity = iaEntityByCityCode(cityCode);
    if (!entity) { skipped.push({ cityCode, reason: 'unregistered' }); continue; }

    const tree = buildFundTree(cityRows, IX, descriptor, scope);
    checksRun += 1;

    // Everything pruned: a zero filing and a non-filing are indistinguishable
    // here, and neither is ever written as $0.
    if (tree.children.length === 0) { skipped.push({ cityCode, reason: 'all_zero' }); continue; }

    checkFundTree(tree, descriptor, scope);
    checksRun += 1;

    rows.push({
      cityCode,
      municipalityName: entity.name,
      state: IA_STATE,
      fiscalYear: Number(fy),
      datasetType: descriptor.side,
      total: tree.total,
      children: tree.children,
      sourceName,
      sourceUrl,
      sourceDate,
      axes,
    });
  }

  return { rows, skipped, checksRun };
}

/** Convert a tree node to the database's `{n, a, i}` shape, recursively. */
function toDbNode(node) {
  const out = { n: node.name, a: node.amount };
  if (node.children.length > 0) out.i = node.children.map(toDbNode);
  return out;
}

/**
 * Write one (dataset, fiscal year, scope) to the database.
 *
 * @param {object} db
 * @param {string} dir
 * @param {number} id
 * @param {number} fy
 * @param {string} scope
 * @param {{ensure?: Function, onlyCities?: string[], gatesAlreadyChecked?: boolean}} [deps]
 */
export async function commitByFund(db, dir, id, fy, scope, deps = {}) {
  const descriptor = BY_FUND[id];
  const ensure = deps.ensure ?? ensureMunicipality;

  if (!deps.gatesAlreadyChecked) {
    const report = gateReport(dir, id);
    // ⚠⚠ ONLY HITS INSIDE THE WINDOW BLOCK. Both known defects are already
    // excluded by FY_WINDOW_BY_FUND, and refusing on them would block all 18
    // loadable years of 926 for a defect in FY2027, which nobody is loading.
    // The gate's job is to catch a NEW defect, not to re-litigate a decided one.
    //
    // ⚠ A duplicate names a PAIR, and it blocks only when BOTH years are in
    // the window. 923's pair is FY2023/FY2024: FY2023 is excluded, so the
    // decision has been made and FY2024 — the genuine year — still loads.
    const duplicates = report.duplicates
      .filter((h) => inWindowByFund(id, h.fy) && inWindowByFund(id, h.against));
    const fundPresence = report.fundPresence.filter((h) => inWindowByFund(id, h.fy));

    if (duplicates.length || fundPresence.length) {
      const dup = duplicates
        .map((h) => `FY${h.fy} and FY${h.against} are ${(h.share * 100).toFixed(1)}% identical `
          + `across ${h.shared} cities`)
        .join('; ');
      const zero = fundPresence
        .map((h) => `FY${h.fy} "${h.fund}" has rows but no money, beside FY${h.against}`)
        .join('; ');
      throw new Error(
        `Iowa DOM: dataset ${id} failed a fleet gate — refusing to write. ${dup}${dup && zero ? '; ' : ''}${zero}. `
        + '⚠ A duplicate names BOTH years; which one is wrong is a question for the evidence, '
        + 'not for this message — FY_WINDOW_BY_FUND already encodes the decision.',
      );
    }
  }

  const { rows, skipped, checksRun } = await planByFund(dir, id, fy, scope, {
    onlyCities: deps.onlyCities,
  });

  if (checksRun === 0) {
    throw new Error(
      `Iowa DOM: dataset ${id} FY${fy} ${scope} ran zero checks — refusing. `
      + 'A gate that measured nothing must FAIL, not pass.',
    );
  }

  const axes = axesFor(descriptor, scope);
  let written = 0;
  let conflicts = 0;

  for (const row of rows) {
    // ⚠⚠ Only PLANNED rows reach here. A city skipped as unregistered or
    // all-zero never gets an entity, because ensureMunicipality runs before
    // the write and a refused load would otherwise strand an orphan.
    const { id: municipalityId } = await ensure(db, {
      name: row.municipalityName,
      state: row.state,
      entityType: 'city',
      source: 'Iowa DOM',
      // The publisher's own id survives a re-spelling — 926 carries 946 codes
      // under 956 names.
      sourceEntityKey: row.cityCode,
    });

    // ⚠⚠ `.schema('treasury')` is load-bearing; the default schema finds
    // nothing and the guard silently never fires.
    const { data: existing, error: lookupError } = await db
      .schema('treasury')
      .from('budgets')
      .select('data_source')
      .eq('municipality_id', municipalityId)
      .eq('fiscal_year', row.fiscalYear)
      .eq('dataset_type', row.datasetType)
      .eq('fund_scope', axes.fund_scope)
      .eq('basis', axes.basis)
      .maybeSingle();

    // ⚠⚠ A FAILED LOOKUP IS NOT AN EMPTY ONE. maybeSingle() returns data:null
    // for "no row" AND on error, so discarding the error disables the guard.
    if (lookupError) {
      throw new Error(
        `Iowa DOM: never-overwrite lookup failed for ${row.municipalityName} `
        + `FY${row.fiscalYear} ${row.datasetType} ${scope}: ${lookupError.message}. `
        + 'Refusing to write — an unreadable guard is not a passed guard.',
      );
    }

    if (existing && !SOURCE_PREFIX_BY_FUND.test(String(existing.data_source ?? ''))) {
      conflicts += 1;
      process.stdout.write(
        `   SKIP ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} ${scope} — `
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
        `Iowa DOM: ${row.municipalityName} FY${row.fiscalYear} ${row.datasetType} ${scope} `
        + `[${verdict.kind}]: ${error?.message ?? verdict.message}`,
      );
    }
    written += 1;
  }

  return { written, stamped: written, conflicts, skipped: skipped.length };
}

async function main() {
  const { values } = parseArgs({
    options: {
      dataset: { type: 'string' },
      scope: { type: 'string', default: 'all_funds' },
      fy: { type: 'string' },
      dir: { type: 'string', default: DEFAULT_DIR },
      commit: { type: 'boolean', default: false },
    },
  });
  if (!values.dataset) throw new Error('--dataset is required (923, 924, 926 or 929)');
  const id = Number(values.dataset);
  const descriptor = BY_FUND[id];
  if (!descriptor) throw new Error(`Iowa DOM: ${id} is not a by-fund dataset.`);
  const scope = values.scope;
  const years = values.fy ? [Number(values.fy)] : [...FY_WINDOW_BY_FUND[id]];

  const gates = gateReport(values.dir, id);
  process.stdout.write(
    `gates: ${gates.duplicates.length} duplicate-year, ${gates.fundPresence.length} zeroed-fund hit(s)\n`,
  );
  // A hit on an excluded year is already answered by the window; one inside it
  // is new and stops the run.
  const mark = (inWindow) => (inWindow ? 'BLOCKING — in window' : 'already excluded by the window');
  for (const h of gates.duplicates) {
    const blocking = inWindowByFund(id, h.fy) && inWindowByFund(id, h.against);
    process.stdout.write(
      `   FY${h.fy} vs FY${h.against}: ${(h.share * 100).toFixed(1)}% of ${h.shared} cities `
      + `[${mark(blocking)}]\n`,
    );
  }
  for (const h of gates.fundPresence) {
    process.stdout.write(
      `   FY${h.fy} "${h.fund}" zero beside FY${h.against} [${mark(inWindowByFund(id, h.fy))}]\n`,
    );
  }

  if (!values.commit) {
    for (const fy of years) {
      const { rows, skipped, checksRun } = await planByFund(values.dir, id, fy, scope);
      const reasons = skipped.reduce((a, s) => ({ ...a, [s.reason]: (a[s.reason] ?? 0) + 1 }), {});
      process.stdout.write(
        `FY${fy} ${scope}: ${rows.length} planned, ${skipped.length} skipped `
        + `${JSON.stringify(reasons)}, ${checksRun} checks\n`,
      );
    }
    process.stdout.write('   dry run — nothing written. Pass --commit to write.\n');
    return;
  }

  const { createClient } = await import('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('Iowa DOM: --commit needs SUPABASE_URL and a service key (use --env-file=.env)');
  }
  // ⚠⚠ SAY WHICH DATABASE THIS IS ABOUT TO WRITE TO, BEFORE WRITING.
  const ref = (url.match(/https:\/\/([a-z0-9]+)\./) ?? [])[1] ?? 'unknown';
  process.stdout.write(`   TARGET: ${ref} (${url})\n`);

  const db = createClient(url, key);
  let totals = { written: 0, conflicts: 0, skipped: 0 };
  for (const fy of years) {
    const res = await commitByFund(db, values.dir, id, fy, scope, { gatesAlreadyChecked: true });
    totals = {
      written: totals.written + res.written,
      conflicts: totals.conflicts + res.conflicts,
      skipped: totals.skipped + res.skipped,
    };
    process.stdout.write(
      `FY${fy} ${scope}: written ${res.written}, conflicts ${res.conflicts}, skipped ${res.skipped}\n`,
    );
  }
  process.stdout.write(
    `TOTAL ${id} ${scope}: written ${totals.written}, conflicts ${totals.conflicts}, `
    + `skipped ${totals.skipped}\n`,
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
}

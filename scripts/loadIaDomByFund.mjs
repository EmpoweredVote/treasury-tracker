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

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { streamParts } from './lib/iaDomZip.mjs';
import {
  BY_FUND, SCOPES, FY_WINDOW_BY_FUND, inWindowByFund,
  buildFundTree, checkFundTree, fundInScope, money,
  duplicateYearGate, fundPresenceGate, cityFundZeroGate,
} from './lib/iaDomByFund.mjs';
import { iaEntityByCityCode, IA_STATE } from './data/iaDomEntities.mjs';
import { ensureMunicipality } from './lib/ensureMunicipality.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';
import { preflightFamilies } from './lib/registeredFamilies.mjs';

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
  const { lastUpdated, zipBytes } = JSON.parse(readFileSync(metaPath, 'utf8'));
  if (!lastUpdated) throw new Error(`Iowa DOM: ${metaPath} carries no lastUpdated`);

  // ⚠⚠ BIND THE DATE TO THE BYTES IT DESCRIBES. The fetcher writes the .zip
  // BEFORE the .meta.json so a crash cannot leave a NEW date on OLD bytes. That
  // ordering says nothing about the mirror image: a successful download followed
  // by a failed or skipped catalogue fetch leaves the PREVIOUS run's lastUpdated
  // beside the NEW archive, and every row of the load is then stamped a
  // source_date the publisher never gave those bytes.
  //
  // A source date is provenance. Checking the archive's own length makes the
  // mismatch loud rather than invisible.
  //
  // ⚠ A meta written before zipBytes existed carries no field; it is accepted
  // rather than failed, so this does not strand a cache that is already correct.
  if (zipBytes !== undefined && zipBytes !== null) {
    const zipPath = path.join(dir, `${id}.zip`);
    const actual = existsSync(zipPath) ? statSync(zipPath).size : null;
    if (actual !== Number(zipBytes)) {
      throw new Error(
        `Iowa DOM: ${metaPath} is STALE — it describes a ${zipBytes}-byte archive but `
        + `${zipPath} is ${actual === null ? 'missing' : `${actual} bytes`}. The date in this `
        + 'meta belongs to different bytes. Re-run scripts/fetchIaDomByFund.mjs; never stamp '
        + 'source_date from a meta that does not match the file it came with.',
      );
    }
  }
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
  // fy → city → fund → {rows, nonZero}. See cityFundZeroGate: the statewide
  // presence gate cannot see ONE city's fund being zeroed.
  const cityFundByFy = new Map();
  let financingRows = 0;

  for (const part of streamParts(path.join(dir, `${id}.zip`))) {
    const ix = indicesFor(part.header, descriptor);
    for (const r of part.records) {
      const fy = Number(r[ix.fy]);
      const fund = String(r[ix.fund] ?? '').trim();
      // ⚠⚠ `money()` THROWS on a cell it cannot parse; it must not be a
      // coercion to zero. If a future vintage changes the format ("1,234",
      // "$1,234"), every cell would read zero, fundPresenceGate would find no
      // non-zero neighbours, duplicateYearGate would skip every city as
      // zero-on-both-sides, and the run would print a CONFIDENT CLEAN BILL OF
      // HEALTH over a file it could not read — on the one check that can see
      // the FY2027 shape.
      const amt = money(r[ix.money]);

      if (!nonZeroByFy.has(fy)) nonZeroByFy.set(fy, new Map());
      const fm = nonZeroByFy.get(fy);
      fm.set(fund, (fm.get(fund) ?? 0) + (amt !== 0 ? 1 : 0));

      const isFin = String(r[ix.mid] ?? '').trim() === descriptor.finCategory;

      // ⚠ ROWS count whatever the category, because the question is whether the
      // fund is PRESENT. MONEY counts only outside the financing category: a
      // surviving transfer row is not evidence that a fund still spends, and
      // that narrower shape is exactly what the statewide gate would miss.
      if (!cityFundByFy.has(fy)) cityFundByFy.set(fy, new Map());
      const cityFunds = cityFundByFy.get(fy);
      const cityKey = String(r[ix.code] ?? '').trim();
      if (!cityFunds.has(cityKey)) cityFunds.set(cityKey, new Map());
      const slots = cityFunds.get(cityKey);
      if (!slots.has(fund)) slots.set(fund, { rows: 0, nonZero: 0 });
      const slot = slots.get(fund);
      slot.rows += 1;
      if (!isFin && amt !== 0) slot.nonZero += 1;

      if (isFin) { financingRows += 1; continue; }
      if (!totalsByFy.has(fy)) totalsByFy.set(fy, new Map());
      const cm = totalsByFy.get(fy);
      const city = r[ix.code];
      cm.set(city, (cm.get(city) ?? 0) + amt);
    }
  }

  // ⚠⚠ THE TIE CANNOT CATCH A WRONG FINANCING CATEGORY. A mis-set string
  // inflates the root and the children by the same ~30% and ties perfectly,
  // and checkFundTree compares node names against that same wrong string. The
  // only evidence available is that the category exists in the file at all.
  if (financingRows === 0) {
    throw new Error(
      `Iowa DOM: dataset ${id}'s financing category "${descriptor.finCategory}" matches no row `
      + 'in the file. Either the publisher renamed it or the descriptor is wrong — and a wrong '
      + 'one leaves every internal transfer in the totals while every tree still ties.',
    );
  }

  return {
    duplicates: duplicateYearGate(totalsByFy),
    fundPresence: fundPresenceGate(nonZeroByFy),
    cityFundZero: cityFundZeroGate(cityFundByFy),
  };
}

/**
 * The one pair whose duplication has been RESOLVED by evidence, so it must not
 * block the genuine year beside it.
 *
 * 923's FY2023 slot holds FY2024's dollars, corroborated three ways (spec
 * §8.1): an anchor regression on the raw files, dataset 925 as a third
 * instrument, and ten audited ACFRs putting FY2023→FY2024 growth at +7.29%
 * where the two slots show ~0%. FY2023 is out of the window; FY2024 is genuine
 * and loads.
 *
 * ⚠ Entries here are per-pair, never per-dataset — a NEW duplicate anywhere in
 * 923 still blocks.
 */
export const DECIDED_DUPLICATE_PAIRS = Object.freeze({ 923: Object.freeze([[2023, 2024]]) });

/**
 * Narrow a gate report to the hits that must stop a load.
 *
 * ⚠⚠ A DUPLICATE BLOCKS WHEN **EITHER** YEAR IS IN THE WINDOW, not both. The
 * gate names a PAIR and cannot say which side is wrong — that took three
 * independent channels for 923. Requiring both would drop precisely the shape
 * the next defect of this class will take: both documented defects sit in the
 * NEWEST year of their extract, and the excluded year is by construction the
 * newest, so "in-window year duplicated against an out-of-window one" is the
 * modal case. A both-in-window rule would publish the in-window year carrying
 * its partner's dollars — anti-goal §4, reached by rule.
 *
 * ⚠ `fundPresenceGate` is different and filters on its single year: a presence
 * hit names one year, and that year either loads or does not.
 *
 * @param {number} id
 * @param {{duplicates: object[], fundPresence: object[]}} report
 */
export function blockingHits(id, report) {
  const decided = DECIDED_DUPLICATE_PAIRS[id] ?? [];
  const isDecided = (a, b) => decided.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

  return {
    duplicates: report.duplicates.filter((h) => !isDecided(h.fy, h.against)
      && (inWindowByFund(id, h.fy) || inWindowByFund(id, h.against))),
    fundPresence: report.fundPresence.filter((h) => inWindowByFund(id, h.fy)),
    // ⚠ Like fundPresence, a rate hit names ONE year and that year either loads
    // or does not — so an out-of-window year never blocks an in-window one.
    cityFundZero: (report.cityFundZero ?? []).filter((h) => inWindowByFund(id, h.fy)),
  };
}

/** One message for both callers, so the printed verdict and the enforced one cannot diverge. */
function gateRefusal(id, blocking) {
  const dup = blocking.duplicates
    .map((h) => `FY${h.fy} and FY${h.against} are ${(h.share * 100).toFixed(1)}% identical `
      + `across ${h.shared} cities`)
    .join('; ');
  const zero = blocking.fundPresence
    .map((h) => `FY${h.fy} "${h.fund}" has rows but no money, beside FY${h.against}`)
    .join('; ');
  const cfz = (blocking.cityFundZero ?? [])
    .map((h) => `FY${h.fy} zeroed ${h.hits} of ${h.pairs} (city, fund) pairs `
      + `(${(h.pct * 100).toFixed(2)}%, mostly "${h.worstFund}" at ${h.worstCount})`)
    .join('; ');
  const parts = [dup, zero, cfz].filter(Boolean).join('; ');
  return `Iowa DOM: dataset ${id} failed a fleet gate — refusing to write. `
    + `${parts}. `
    + '⚠ A duplicate names BOTH years; which one is wrong is a question for the evidence, not '
    + 'for this message. Resolve it, then record the pair in DECIDED_DUPLICATE_PAIRS and exclude '
    + 'the bad year from FY_WINDOW_BY_FUND.';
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
      // ⚠⚠ TRIM THE CODE TOO. The fund cell below carries a long warning about
      // what an untrimmed value costs — one scope, silently. An untrimmed CODE
      // costs a WHOLE CITY: `iaEntityByCityCode` is a bare Map.get, so " 01G001 "
      // misses, the city is pushed to `skipped` as unregistered, and the run
      // still reports success. The asymmetry was the bug.
      const code = String(r[ix.code] ?? '').trim();
      if (only && !only.has(code)) continue;
      // Scope filtering happens again inside buildFundTree; doing it here too
      // keeps the retained set small on a 3.8M-row file.
      // ⚠⚠ TRIM, exactly as buildFundTree does. Untrimmed, a padded
      // "General Fund " survives into all_funds and total_governmental — the
      // trim inside buildFundTree rescues those — but vanishes from
      // general_fund with NO error and NO `skipped` entry, because a lower
      // city count at that scope is also the normal outcome.
      if (!fundInScope(String(r[ix.fund] ?? '').trim(), scope)) continue;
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

/**
 * Convert a tree node to the database's node shape, recursively.
 *
 * ⚠⚠ `_treasury_insert_tree` READS TWO DIFFERENT KEYS, and they are not
 * interchangeable:
 *
 *   `c` — child CATEGORIES. The function recurses into them, inserting one
 *         treasury.budget_categories row per node.
 *   `i` — LINE ITEMS. These do NOT recurse. Each is inserted straight into
 *         treasury.budget_line_items as
 *         `(description, approved_amount, actual_amount) = (i->>'d', i->>'aa', i->>'a')`.
 *
 * So a line item's label lives under `d`, NOT under `n`. Emitting `i` at
 * every level writes the inner nodes in as line items whose description is
 * NULL — a NOT NULL violation that fires on the first city, which is how
 * this was found. nyOsc.mjs builds the same fund → program → line item
 * shape; this follows it.
 */
export function toDbNode(node) {
  const out = { n: node.name, a: node.amount };
  if (node.children.length === 0) return out;

  // A node whose children are themselves parents is a category; a node whose
  // children are all leaves carries them as line items.
  if (node.children.some((c) => c.children.length > 0)) {
    out.c = node.children.map(toDbNode);
  } else {
    out.i = node.children.map((c) => ({ d: c.name, a: c.amount }));
  }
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
    const blocking = blockingHits(id, gateReport(dir, id));
    if (blocking.duplicates.length || blocking.fundPresence.length) {
      throw new Error(gateRefusal(id, blocking));
    }
  }

  const { rows, skipped, checksRun } = await planByFund(dir, id, fy, scope, {
    onlyCities: deps.onlyCities,
  });

  // ⚠⚠ AN UNREGISTERED CODE IS NEWS, NOT NOISE. The entity registry is asserted
  // to cover 100% of the codes these four files carry, so a code it does not
  // know means the publisher changed something — a city incorporated, a code
  // was re-issued, a cell got padded. Continuing would drop that city from
  // Treasury Tracker entirely while the run printed success, with the only
  // signal a count in a summary nobody asserts on.
  //
  // ⚠ Checked BEFORE the zero-checks refusal below: when every city in a year
  // is unknown, "ran zero checks" is true but says nothing about why.
  const unregistered = skipped.filter((s) => s.reason === 'unregistered');
  if (unregistered.length) {
    throw new Error(
      `Iowa DOM: dataset ${id} FY${fy} ${scope} — ${unregistered.length} unregistered city `
      + `code(s): ${unregistered.map((s) => s.cityCode).join(', ')}. `
      + 'The registry is asserted to cover every code in these files, so this is a change at '
      + 'the publisher, not a tolerable skip. Add them to scripts/data/iaDomEntities.mjs.',
    );
  }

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
  // ⚠⚠⚠ ONE SOURCE OF TRUTH FOR THE VERDICT. An earlier version computed the
  // blocking set here for PRINTING and then passed `gatesAlreadyChecked: true`
  // to every commit, so the gate enforced nothing on the one path that writes
  // — while printing "BLOCKING" at the operator. Both the message and the
  // refusal now come from `blocking`.
  const blocking = blockingHits(id, gates);
  const isBlocking = (hit) => blocking.duplicates.includes(hit) || blocking.fundPresence.includes(hit);
  const mark = (hit) => (isBlocking(hit) ? 'BLOCKING' : 'already answered by the window');

  process.stdout.write(
    `gates: ${gates.duplicates.length} duplicate-year, ${gates.fundPresence.length} zeroed-fund hit(s)`
    + `, ${blocking.duplicates.length + blocking.fundPresence.length} blocking\n`,
  );
  for (const h of gates.duplicates) {
    process.stdout.write(
      `   FY${h.fy} vs FY${h.against}: ${(h.share * 100).toFixed(1)}% of ${h.shared} cities [${mark(h)}]\n`,
    );
  }
  for (const h of gates.fundPresence) {
    process.stdout.write(`   FY${h.fy} "${h.fund}" zero beside FY${h.against} [${mark(h)}]\n`);
  }
  if (blocking.duplicates.length || blocking.fundPresence.length) {
    throw new Error(gateRefusal(id, blocking));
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

  // ⛔ Ask the gate's question for every year this run will write, before the
  // first one. Built from the SAME `dataSourceString` the planner stamps onto
  // each row, so the preflight and the write cannot name different families.
  // ⚠ Wired in the CLI, not inside commitByFund: that function is exported and
  // exercised with stub clients, which were never built to answer this.
  // See scripts/lib/registeredFamilies.mjs.
  const families = [...new Set(years.map((fy) => dataSourceString(descriptor, fy, scope)))];
  if (!(await preflightFamilies(db, families))) process.exit(1);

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

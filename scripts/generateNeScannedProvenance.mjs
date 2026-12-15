/**
 * Build the reader-facing register of Nebraska figures that were read from a
 * SCANNED page, and of who made the characters.
 *
 * ⚠⚠ NO SHEBANG, DELIBERATELY — `tests/neScannedProvenance.test.mjs` imports
 * this module, and Vite's shebang strip mangles a `#!` in anything a test pulls
 * in. Run it as `node scripts/generateNeScannedProvenance.mjs`.
 *
 * ── ⛔⛔⛔ WHY THIS EXISTS: THE FLAG WAS CLAIMED AND NEVER SHIPPED ──────────
 *
 * Two places asserted that this note already reached readers:
 *
 *   loadNeMunicipalFy2012.mjs  "⚠ N published municipal-year(s) were read from
 *                              SCANNED pages and carry that note with the
 *                              figure (flag it, do not drop it)."
 *   auditGradeRegistry.mjs     "...those carry READ_FROM_A_SCAN and
 *                              SCOPE_NOT_STATED_ON_PAGE to the reader beside
 *                              the figure."
 *
 * Both were FALSE. `rpcArgsFor` passes total, tree, data_source, source_url,
 * source_date, start month, fund_scope and basis — there is no notes or flags
 * parameter, `derivation` reads 'published' on every loaded row, and
 * `READ_FROM_A_SCAN` appeared nowhere under `src/`. Measured 2026-12-15, after
 * 650 rows of OCR-derived figures went live and nothing on the page said so.
 *
 * ⭐ A claim in a comment is not an implementation. Both sentences were written
 * by someone who believed it; neither was checked against the page.
 *
 * ── ⭐⭐ TWO FACTS, AND THEY ARE NOT THE SAME CLAIM ────────────────────────
 *
 *   READ_FROM_A_SCAN       the statement page is an IMAGE. Says nothing about
 *                          who turned it into characters.
 *   TEXT_LAYER_MADE_BY_US  WE did, with local Tesseract. A far stronger thing
 *                          to tell a reader, and the one that must never be
 *                          silent — the figure's digits are our machine's
 *                          reading of a picture.
 *
 * So this register carries `transcriber`, and `figureFlagRules.ts` writes two
 * different sentences from it. Collapsing them would either overclaim about the
 * publisher's own scans or underclaim about ours.
 *
 * ── ⛔⛔ THE ENTITY NAME IS THE TRAP ───────────────────────────────────────
 *
 * `figureFlags` is keyed `${entity}|${state}|${fy}|${dataset}` and the entity
 * must equal `treasury.municipalities.name` EXACTLY, or the lookup misses and
 * the banner renders NOTHING — silently, with every test still green. The
 * census carries the APA's OWN name ("Ainsworth", "Box Butte County"), which is
 * not necessarily the database's. So the name comes from the ROSTER, the same
 * object both loaders resolve through, never from the census row.
 *
 * ⚠ `--verify` re-reads every emitted name back out of production and fails on
 * the first one that does not exist. Run it after any roster rebuild.
 *
 * Usage:
 *   node scripts/generateNeScannedProvenance.mjs
 *   node --env-file=.env scripts/generateNeScannedProvenance.mjs --verify
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { ROSTER_BY_KEY } from './loadNeApa.mjs';
import { neApaMonthFor } from './lib/loaderFiscalCalendars.mjs';
import * as County from './lib/neAuditFy2012Export.mjs';
import * as Municipal from './lib/neMunicipalFy2012Export.mjs';

export const OUT_FILE = 'src/data/neScannedSourceYears.json';

/** The publisher, named once. */
export const SOURCE_NAME = 'Nebraska Auditor of Public Accounts';

/**
 * ⚠ Both datasets carry the note, because both figures were read off the same
 * scanned page. Flagging only revenue would leave a reader on the operating
 * tab with no idea, and the page is the thing that was an image.
 */
export const DATASETS = ['revenue', 'operating'];

/** `treasury-tracker` when we made the characters, else the publisher's copy. */
export function transcriberFor(row) {
  return (row?.flags ?? []).includes('TEXT_LAYER_MADE_BY_US')
    ? 'treasury-tracker'
    : 'publisher';
}

/** Stable, unique, and readable in a diff. */
export function idFor({ entity, fiscalYear, datasetType }) {
  const slug = entity.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return `ne-apa-scanned-source-${slug}-${fiscalYear}-${datasetType}`;
}

/**
 * One corpus → register rows.
 *
 * ⚠ Only PUBLISHABLE rows. A withheld reading is not on any page, so a banner
 * for it would key on a figure that does not render.
 */
export function rowsForCorpus({ census, mod, corpus }) {
  const out = [];
  let evaluated = 0;
  for (const row of census.rows) {
    if (!mod.isPublishable(row)) continue;
    evaluated += 1;
    if (!(row.flags ?? []).includes('READ_FROM_A_SCAN')) continue;

    const entry = ROSTER_BY_KEY.get(mod.sourceEntityKeyFor(row));
    if (!entry) {
      throw new Error(`${row.name} FY${row.fy}: not in the roster (key `
        + `"${mod.sourceEntityKeyFor(row)}") — rebuild it with scripts/buildNeApaRoster.mjs. `
        + 'Refusing to emit a flag keyed on a name the database may not carry.');
    }
    const startMonth = neApaMonthFor({ entity_type: entry.entityType, name: entry.name });
    for (const datasetType of DATASETS) {
      out.push({
        id: idFor({ entity: entry.name, fiscalYear: row.fy, datasetType }),
        entity: entry.name,
        state: 'NE',
        fiscalYear: row.fy,
        datasetType,
        corpus,
        filingType: row.filingType ?? 'Audit',
        transcriber: transcriberFor(row),
        // ⚠ The document itself, not a search page. Probed 2026-12-15: these
        // answer 206 with application/pdf.
        documentUrl: row.url,
        sourceName: SOURCE_NAME,
        sourceDate: mod.sourceDateFor(row, startMonth),
        statementPage: row.statementPage ?? null,
        // ⚠⚠ THE SECOND FACT auditGradeRegistry.mjs CLAIMS REACHES READERS.
        // Text recognition did not recover the caption naming WHICH FUNDS the
        // statement covers — so the reader is owed that, not just "this is a
        // scan". Shipping only the first would leave that claim half-false.
        scopeNotStated: (row.flags ?? []).includes('SCOPE_NOT_STATED_ON_PAGE'),
        loaded: true,
        readerFacing: true,
      });
    }
  }
  return { rows: out, evaluated };
}

export function buildRegister({ county, municipal }) {
  const c = rowsForCorpus({ census: county, mod: County, corpus: 'county' });
  const m = rowsForCorpus({ census: municipal, mod: Municipal, corpus: 'municipal' });
  const rows = [...c.rows, ...m.rows];

  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.id)) {
      throw new Error(`duplicate register id ${r.id} — two rows would claim one key`);
    }
    seen.add(r.id);
  }
  return {
    $comment: 'GENERATED by scripts/generateNeScannedProvenance.mjs — do not hand-edit. '
      + 'Every Nebraska APA figure TT publishes whose statement page is an IMAGE, and who '
      + 'turned that image into characters.',
    rule: 'ne-apa-scanned-source',
    dataSource: SOURCE_NAME,
    measuredOn: new Date().toISOString().slice(0, 10),
    evaluated: c.evaluated + m.evaluated,
    rows,
  };
}

async function verifyNames(rows) {
  const { getSupabase } = await import('./loadNeApa.mjs');
  const supabase = await getSupabase();
  const names = [...new Set(rows.map((r) => r.entity))];
  const { data, error } = await supabase.schema('treasury').from('municipalities')
    .select('name').eq('state', 'NE').in('name', names);
  if (error) throw new Error(`municipality lookup failed: ${error.message}`);
  const live = new Set((data ?? []).map((d) => d.name));
  const missing = names.filter((n) => !live.has(n));
  console.log(`\n--verify: ${names.length} distinct entity name(s); `
    + `${names.length - missing.length} found in treasury.municipalities (NE)`);
  if (missing.length) {
    console.error('⛔ THESE NAMES DO NOT EXIST — their banners would render NOTHING:');
    missing.slice(0, 25).forEach((n) => console.error(`    ✗ ${n}`));
    process.exit(1);
  }
  console.log('  every emitted name resolves — no banner can key on a name the DB lacks.');
}

async function main() {
  const county = JSON.parse(readFileSync(County.READINGS_FILE, 'utf8'));
  const municipal = JSON.parse(readFileSync(Municipal.READINGS_FILE, 'utf8'));
  const register = buildRegister({ county, municipal });

  const byT = {};
  const years = new Set();
  for (const r of register.rows) {
    byT[`${r.corpus}/${r.transcriber}`] = (byT[`${r.corpus}/${r.transcriber}`] ?? 0) + 1;
    years.add(`${r.entity}|${r.fiscalYear}`);
  }
  console.log(`NE scanned-source register — ${register.rows.length} row(s) over `
    + `${years.size} entity-year(s), from ${register.evaluated} published reading(s)`);
  for (const [k, v] of Object.entries(byT).sort()) console.log(`  ${String(v).padStart(5)}  ${k}`);

  if (process.argv.includes('--verify')) await verifyNames(register.rows);

  writeFileSync(OUT_FILE, `${JSON.stringify(register, null, 1)}\n`, 'utf8');
  console.log(`\nwrote ${OUT_FILE}`);
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

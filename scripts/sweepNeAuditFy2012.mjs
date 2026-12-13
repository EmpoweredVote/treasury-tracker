#!/usr/bin/env node
/**
 * Sweep the Nebraska APA's FY2012+ county audit PDFs into a durable reading set.
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────
 *
 * From FY2012 the APA's query publishes '*' in every financial cell and keeps
 * the numbers inside each county's own audit PDF (see `parsePointerExport`).
 * So a figure for FY2012+ costs a PDF read, and the corpus is 1,302 documents
 * on a drive that is not in this repository.
 *
 * ⚠⚠ THE LOADER MUST NOT DEPEND ON THAT DRIVE. A load that can only run on one
 * machine is a load nobody can reproduce or review. This script does the
 * reading ONCE and writes `scripts/data/neAuditFy2012Readings.json`, which is
 * committed; the loader reads that file and never opens a PDF.
 *
 * ⛔⛔ IT RECORDS WHAT THE DOCUMENTS SAY, NOT WHAT IS PUBLISHABLE. Every status
 * is kept — SCAN, GAAP_BASIS, UNCORROBORATED and the rest — so the file is a
 * census of the corpus rather than a filtered highlight reel, and the decision
 * about what to publish lives in ONE place (`neAuditFy2012Export.mjs`) where it
 * can be read and argued with. A sweep that silently dropped the refusals would
 * make the publish set look like the whole truth.
 *
 * Usage:
 *   node scripts/sweepNeAuditFy2012.mjs --pdf-dir ne-apa-pdf
 *   node scripts/sweepNeAuditFy2012.mjs --pdf-dir ne-apa-pdf --fy 2012 --out /tmp/x.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  readAuditPdf, receiptLeaves, leavesTie, preferOcrCopy,
} from './lib/neAuditStatement.mjs';
import { balanceChain, applyChainCorroboration, chainSummary } from './lib/neBalanceChain.mjs';
import { applySeriesFlags, seriesSummary } from './lib/neSeriesCoherence.mjs';
import { parsePointerExport, POINTER_YEARS } from './lib/neApaExport.mjs';
import { READINGS_FILE, localFileFor } from './lib/neAuditFy2012Export.mjs';

export const DEFAULT_OUT = READINGS_FILE;
export const CACHE_DIR = 'cache/ne-apa';

/**
 * Every pointer row for one subtype across the FY2012+ window.
 *
 * ⚠ Reads the CACHED export bytes. It does not hit the APA — the cache is what
 * the figure loader already fetched and gated.
 */
export function pointerRows({ subtype = 'Counties', years = null, cacheDir = CACHE_DIR } = {}) {
  const want = years ?? Array.from(
    { length: POINTER_YEARS.last - POINTER_YEARS.first + 1 },
    (_, i) => POINTER_YEARS.first + i);
  const out = [];
  for (const fiscalYear of want) {
    const file = path.join(cacheDir, `${subtype.replace(/\s+/g, '')}-${fiscalYear}.csv`);
    if (!fs.existsSync(file)) {
      throw new Error(`Missing cached export ${file} — fetch it with loadNeApa.mjs first`);
    }
    const { entities } = parsePointerExport(fs.readFileSync(file, 'utf8'),
      { subtype, fiscalYear });
    for (const e of entities) out.push({ ...e, fiscalYear });
  }
  return out;
}

/**
 * Read one document into the record the loader will see.
 *
 * ⚠ The receipt LEAVES are taken from the very page `readAuditPdf` chose, not
 * from a page re-derived here. See `statementText` — a tree measured off a
 * different page from the one that publishes is the defect that already bit
 * `measureNeFundTree.mjs`.
 */
export function readOne(pdfPath, pointer) {
  const r = readAuditPdf(pdfPath, {});
  const base = {
    name: pointer.name,
    county: pointer.county,
    fy: pointer.fiscalYear,
    filingType: pointer.filingType,
    url: pointer.reportUrl,
    status: r.status,
    reason: r.reason ?? null,
  };
  if (!r.reading) return base;

  const leaves = receiptLeaves(r.statementText, r.reading);
  return {
    ...base,
    accountingBasis: r.accountingBasis ?? null,
    declaredBasis: r.declaredBasis ?? null,
    revenue: r.revenue ?? null,
    revenueBy: r.revenueBy ?? null,
    corroborated: r.corroborated === true,
    receipts: r.receipts ?? null,
    disbursements: r.disbursements ?? null,
    otherFinancing: r.otherFinancing ?? null,
    otherFinancingDerived: r.otherFinancingDerived ?? null,
    beginning: r.beginning ?? null,
    ending: r.ending ?? null,
    // ⚠ `leavesTie` is null when there are no leaves at all, which is NOT the
    // same as leaves that fail to add up. Both are kept distinguishable.
    receiptLeaves: leaves,
    leavesTie: leavesTie(leaves, r.reading.receipts),
    statementPage: r.statementPage ?? null,
    // ⚠ WHICH SEAM, IF ANY, THE FIGURE WAS ASSEMBLED ACROSS. `joinedPage` is
    // the SIDEWAYS break (more fund columns overleaf); `tailPage` is the
    // DOWNWARD one (the net change and balances overleaf). Same principle as
    // `repairedBySecondReader` below: a figure assembled from two pages must
    // never be indistinguishable from one read straight off a single page, or
    // nobody auditing this census can tell which is which.
    joinedPage: r.joinedPage ?? null,
    tailPage: r.tailPage ?? null,
    statementPageScanned: r.statementPageScanned ?? null,
    // ⚠ `?? null` and NOT `|| null`: `false` here is a real answer — "the
    // publisher produced this text layer" — and `||` would flatten it to
    // `null`, which claims nobody looked.
    textLayerMadeHere: r.textLayerMadeHere ?? null,
    secondReaderAgreed: r.secondReaderAgreed ?? null,
    flags: (r.flags ?? []).map((f) => f.code),
    arithmetic: r.arithmetic
      ? {
        ranCount: r.arithmetic.ranCount,
        anyFailed: r.arithmetic.anyFailed,
        rollForward: r.arithmetic.rollForward ?? null,
        netChangeTies: r.arithmetic.netChangeTies ?? null,
        modelTiesToBalances: r.arithmetic.modelTiesToBalances ?? null,
      }
      : null,
  };
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      'pdf-dir': { type: 'string', default: 'ne-apa-pdf' },
      // ⭐⭐ WHERE OUR OWN OCR OUTPUT LIVES, and deliberately WITHOUT a
      // default. A filing that arrived as a scan is only read through the
      // text layer we made for it when this is passed, so the previous
      // command line keeps producing the previous census.
      'ocr-dir': { type: 'string' },
      subtype: { type: 'string', default: 'Counties' },
      fy: { type: 'string' },
      out: { type: 'string', default: DEFAULT_OUT },
      limit: { type: 'string' },
    },
    strict: false,
  });

  const dir = opts['pdf-dir'];
  if (!fs.existsSync(dir)) {
    console.error(`PDF directory "${dir}" not found.`);
    process.exit(2);
  }
  const index = new Map();
  for (const f of fs.readdirSync(dir)) index.set(f.toLowerCase(), f);

  // ⚠ A MISSING --ocr-dir IS FINE; A WRONG ONE IS NOT. Passing a path that
  // does not exist would silently read every scan from the original again and
  // report a census that looks like the OCR did nothing.
  const ocrDir = opts['ocr-dir'] ?? null;
  if (ocrDir && !fs.existsSync(ocrDir)) {
    console.error(`OCR directory "${ocrDir}" not found.`);
    process.exit(2);
  }
  if (ocrDir) {
    const n = fs.readdirSync(ocrDir).filter((f) => f.toLowerCase().endsWith('.pdf')).length;
    console.log(`  ⭐ preferring OUR OCR copies where they exist — ${n} file(s) in ${ocrDir}`);
  }

  const years = opts.fy ? [Number(opts.fy)] : null;
  let pointers = pointerRows({ subtype: opts.subtype, years });
  if (opts.limit) pointers = pointers.slice(0, Number(opts.limit));

  console.log(`NE FY2012+ sweep — "${opts.subtype}", ${pointers.length} pointer row(s), ` +
    `${index.size} file(s) in ${dir}`);

  const rows = [];
  let missing = 0; let failed = 0;
  for (let i = 0; i < pointers.length; i++) {
    const p = pointers[i];
    if ((i + 1) % 50 === 0) console.error(`  ...${i + 1}/${pointers.length}`);
    const file = localFileFor(p.reportUrl, index);
    if (!file) {
      missing += 1;
      rows.push({ name: p.name, county: p.county, fy: p.fiscalYear, filingType: p.filingType,
        url: p.reportUrl, status: 'NOT_FETCHED', reason: 'no local copy of this document' });
      continue;
    }
    try {
      rows.push({ ...readOne(preferOcrCopy(file, { pdfDir: dir, ocrDir }), p), file });
    } catch (err) {
      failed += 1;
      rows.push({ name: p.name, county: p.county, fy: p.fiscalYear, filingType: p.filingType,
        url: p.reportUrl, file, status: 'UNREADABLE', reason: String(err.message).slice(0, 160) });
    }
  }

  // ⭐ The cross-year witness, applied at CORPUS level — see neBalanceChain.mjs
  // for why it cannot live inside `readAuditPdf`.
  const chain = balanceChain(rows);
  const final = applyChainCorroboration(rows, { chain });

  // ⭐⭐⭐ THE CROSS-YEAR WITNESS, AND IT RUNS LAST ON PURPOSE.
  //
  // ⛔⛔ `seriesCoherence` existed and was correct for this whole arc, and
  // nothing ran it — so a reading that took ONE FUND'S COLUMN published
  // unmarked. The balance check inside the reader cannot see that shape: a
  // single-column reading takes its BALANCES from that column too, so the
  // document agrees with itself while disagreeing with the government. Only
  // the other years can tell.
  //
  // ⚠ AFTER the chain, because the chain promotes UNCORROBORATED rows to OK
  // and those newly published figures must be witnessed like any other. Run
  // before it and they would be invisible to this.
  //
  // ⚠⚠ IT FLAGS. It changes no status and no figure — Hall County FY2025 is a
  // TRUE reading this check marks, so a gate here would delete real data.
  const flagged = applySeriesFlags(final);

  const payload = {
    generatedAt: new Date().toISOString().slice(0, 10),
    subtype: opts.subtype,
    window: { first: POINTER_YEARS.first, last: POINTER_YEARS.last },
    source: 'Nebraska Auditor of Public Accounts, per-entity audit PDFs linked from '
      + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
    reader: 'scripts/lib/neAuditStatement.mjs + scripts/lib/neBalanceChain.mjs',
    documents: pointers.length,
    chain: chainSummary(chain),
    series: seriesSummary(flagged),
    rows: flagged,
  };
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');

  const st = {};
  for (const r of final) st[r.status] = (st[r.status] ?? 0) + 1;
  console.log(`\nwrote ${opts.out}`);
  console.log('status:', JSON.stringify(st, null, 1));
  console.log(`missing locally: ${missing} · unreadable: ${failed}`);
  console.log('chain:', JSON.stringify(chainSummary(chain)));
  console.log('series:', JSON.stringify(seriesSummary(flagged)));
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

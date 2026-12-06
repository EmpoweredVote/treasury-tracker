#!/usr/bin/env node
/**
 * ⭐⭐ MEASURE OCR AGAINST THE ONLY ANSWER KEY THAT EXISTS.
 *
 * ⚠⚠ THE SAMPLE IS NOT TWENTY ARBITRARY SCANS. It is every FY2011 document
 * that `readAuditPdf` refuses as `SCAN` — eighteen of them — because FY2011 is
 * the only year the APA published figures for, so these are the ONLY scans
 * anywhere in this corpus whose OCR'd reading can be SCORED rather than
 * believed. Twenty FY2012+ scans could only ever be checked against
 * themselves, which is the very thing the Banner County lesson says proves
 * nothing.
 *
 * ⛔⛔ THIS PUBLISHES NOTHING AND CHANGES NOTHING. `SCAN` documents are still
 * refused by the corpus sweep. This script exists so that the question "could
 * they be read, and would the reading be right?" has a measured answer instead
 * of an opinion.
 *
 * ⚠ The reader stays BLIND: `readAuditPdf` is handed a path and the OCR'd
 * text, never an expected figure. The answers are loaded afterwards and
 * compared.
 *
 * ⚠ Tesseract and poppler are LOCAL and FREE. No API, no spend.
 *
 * Usage:
 *   node scripts/measureNeOcrSample.mjs [--first 5] [--last 30] [--jobs 6]
 *                                       [--cache <dir>] [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseExport } from './lib/neApaExport.mjs';
import { readAuditPdf, damagedFigureShare } from './lib/neAuditStatement.mjs';
import { ocrPdfPages, resolveTesseract, resolvePdfToPpm } from './lib/neAuditOcr.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const FIRST = Number(arg('--first', 5));
const LAST = Number(arg('--last', 30));
const JOBS = Number(arg('--jobs', 6));
const CACHE = arg('--cache', null);
const JSON_OUT = arg('--json', null);
const FY = 2011;

const PDF_DIR = path.join('cache', `ne-fy${FY}`, 'pdf');
const EXPORT_CSV = path.join('cache', 'ne-apa', `Counties-${FY}.csv`);

for (const [what, bin] of [['tesseract', resolveTesseract()], ['pdftoppm', resolvePdfToPpm()]]) {
  if (!bin) {
    console.error(`${what} not found. Set NE_TESSERACT / NE_PDFTOPPM, or install it.`);
    process.exit(1);
  }
}

const { entities } = parseExport(fs.readFileSync(EXPORT_CSV, 'utf8'),
  { subtype: 'Counties', fiscalYear: FY });

// ⭐ DERIVED, NOT TYPED. Ask the reader itself which documents it calls SCAN,
// so the sample cannot drift away from what the reader actually refuses.
const targets = [];
for (const e of entities) {
  if (!e.reportUrl) continue;
  const file = path.join(PDF_DIR, path.basename(e.reportUrl));
  if (!fs.existsSync(file)) continue;
  const probe = readAuditPdf(file, { fiscalYear: FY, scanProbe: false, secondReader: false });
  if (probe.status === 'SCAN') targets.push({ e, file, docPages: probe.pages });
}
console.error(`${targets.length} FY${FY} documents the reader refuses as SCAN`);

const rows = [];
let done = 0;
async function work(t) {
  const started = Date.now();
  let text = null;
  let ocrError = null;
  try { text = await ocrPdfPages(t.file, { first: FIRST, last: LAST, cacheDir: CACHE }); }
  catch (err) { ocrError = String(err.message).slice(0, 120); }

  const expected = {
    receipts: t.e.totalRevenue, disbursements: t.e.expenditures,
    beginning: t.e.beginningFundBalance, ending: t.e.endingFundBalance,
  };
  const row = {
    name: t.e.name, docPages: t.docPages, secs: +((Date.now() - started) / 1000).toFixed(1),
    ocrError, expected, status: 'OCR_FAILED',
  };

  if (text != null) {
    // ⚠⚠ THE SAME ENTRY POINT BORN-DIGITAL DOCUMENTS GO THROUGH. A scorer
    // written specially for this measurement could flatter itself; this one
    // cannot, because it is the production reader with its text supplied.
    const read = readAuditPdf(t.file, { fiscalYear: FY, text, scanProbe: true, secondReader: false });
    Object.assign(row, {
      status: read.status,
      reason: read.reason ?? null,
      statementPage: read.statementPage ?? null,
      flags: (read.flags ?? []).map((f) => f.code),
      arithmetic: read.arithmetic ?? null,
      got: {
        receipts: read.revenue ?? null, disbursements: read.disbursements ?? null,
        beginning: read.beginning ?? null, ending: read.ending ?? null,
      },
      damage: read.evidence ? +damagedFigureShare(read.evidence).toFixed(2) : null,
    });
    if (read.status === 'OK' || read.status === 'UNCORROBORATED') {
      row.match = {
        receipts: read.revenue === expected.receipts,
        disbursements: read.disbursements === expected.disbursements,
      };
      row.totalsMatch = row.match.receipts && row.match.disbursements;
      const rel = (g, x) => (g == null || !x ? 0 : Math.abs(g - x) / x);
      row.worstError = Math.max(rel(read.revenue, expected.receipts),
        rel(read.disbursements, expected.disbursements));
    }
  }
  rows.push(row);
  console.error(`  [${++done}/${targets.length}] ${row.name.padEnd(20)} ${String(row.status).padEnd(16)} ${row.secs}s`);
}

const queue = [...targets];
await Promise.all(Array.from({ length: JOBS }, async () => {
  while (queue.length) await work(queue.shift());
}));
rows.sort((a, b) => a.name.localeCompare(b.name));

const d = (c) => (c == null ? '—' : `$${(c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
const mark = (ok) => (ok == null ? ' ' : ok ? '✓' : '✗');

console.log(`\n═══ OCR of the ${rows.length} FY${FY} SCAN documents — pages ${FIRST}-${LAST}, 300dpi ═══\n`);
console.log('  county              status            page   receipts         vs APA          disbursements    vs APA');
for (const r of rows) {
  console.log(`  ${r.name.replace(' County', '').padEnd(18)} ${String(r.status).padEnd(17)} ` +
    `${String(r.statementPage ?? '—').padStart(4)}   ${d(r.got?.receipts).padStart(14)} ${mark(r.match?.receipts)}   ` +
    `${d(r.expected.receipts).padStart(14)}   ${d(r.got?.disbursements).padStart(14)} ${mark(r.match?.disbursements)}   ` +
    `${d(r.expected.disbursements).padStart(14)}`);
}

console.log('\nStatus mix:');
const tally = rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(3)}  ${k}`);

const read = rows.filter((r) => r.totalsMatch !== undefined);
const right = read.filter((r) => r.totalsMatch);
console.log(`\n  ${read.length}/${rows.length} produced a figure; ⭐ ${right.length} reproduce BOTH APA totals EXACTLY`);

// ⭐⭐ EXACT MATCH BADLY UNDERSTATES THIS, and saying so is the point of the
// line below: it counts a $1 rounding difference the same as a $1M miss.
const worst = read.length ? Math.max(...read.map((r) => r.worstError)) : 0;
console.log(`  ⭐ worst error BY MATERIALITY across every figure produced: ${(worst * 100).toFixed(3)}%`);
for (const r of read.filter((x) => !x.totalsMatch)) {
  console.log(`  ⚠ ${r.name.replace(' County', '')}: got ${d(r.got.receipts)} / ${d(r.got.disbursements)}` +
    `  APA ${d(r.expected.receipts)} / ${d(r.expected.disbursements)}  (${(r.worstError * 100).toFixed(3)}%)`);
}

const ok = read.filter((r) => r.status === 'OK');
const unc = read.filter((r) => r.status === 'UNCORROBORATED');
console.log('\n⭐⭐ Does the self-check still predict correctness ON OCR?');
console.log(`  OK             ${ok.filter((r) => r.totalsMatch).length}/${ok.length} exact`);
console.log(`  UNCORROBORATED ${unc.filter((r) => r.totalsMatch).length}/${unc.length} exact`);

const dam = rows.map((r) => r.damage).filter((x) => x != null);
if (dam.length) {
  console.log(`\n  damagedFigureShare on the evidence line: ${dam.map((x) => `${(x * 100).toFixed(0)}%`).join(' ')}`);
  console.log('  ⚠ That is what `-c preserve_interword_spaces=1` buys. Without it the');
  console.log('    column gaps collapse and every one of these would read 100%.');
}

const flags = rows.flatMap((r) => r.flags ?? []).reduce((a, f) => { a[f] = (a[f] || 0) + 1; return a; }, {});
console.log('\nFlags every one of these readings would carry:');
for (const [k, v] of Object.entries(flags)) console.log(`  ${String(v).padStart(3)}  ${k}`);
console.log('\n⛔ NONE OF THESE FIGURES IS PUBLISHED. The corpus sweep still refuses');
console.log('   every SCAN document. This script measures; it does not load.\n');

if (JSON_OUT) { fs.writeFileSync(JSON_OUT, JSON.stringify(rows, null, 2)); console.log(`Full results: ${JSON_OUT}`); }

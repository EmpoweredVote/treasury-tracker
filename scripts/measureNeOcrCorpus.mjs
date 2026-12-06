#!/usr/bin/env node
/**
 * ⭐⭐ OCR EVERY SCANNED COUNTY AUDIT IN FY2012-FY2025, AND SAY WHAT CAME BACK.
 *
 * ⛔⛔⛔ THIS PUBLISHES NOTHING AND LOADS NOTHING. The corpus sweep
 * (`measureNeApaCorpus.mjs`) still refuses every `SCAN` document. Whether
 * these readings belong in the published set is a DECISION, and this script
 * exists so that the decision can be made against measurements instead of
 * guesses.
 *
 * ⚠⚠ AND THERE IS NO ANSWER KEY HERE. FY2012+ has documents and no published
 * figures — that is the whole reason this route exists. Everything below is
 * READABILITY, not accuracy. The only year that can score OCR is FY2011
 * (`measureNeOcrSample.mjs`), where 11 of 18 read and 8 matched the APA
 * exactly with a worst material error of 0.000%. Reading the status mix below
 * as an accuracy rate would be exactly the mistake the blind-extractor rule
 * exists to prevent.
 *
 * ⭐ THE ONE EXTERNAL WITNESS AVAILABLE is a county's OWN born-digital years.
 * A scanned year that lands far below the same county's typeset years is worth
 * a look, and the series check is run over the merged set at the end.
 *
 * ⚠ Tesseract and poppler are LOCAL and FREE. No API, no spend.
 *
 * Usage:
 *   node scripts/measureNeOcrCorpus.mjs --cache <dir> [--corpus corpus.json]
 *                   [--first 5] [--last 20] [--jobs 6] [--limit N] [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { readAuditPdf, damagedFigureShare, PUBLISHED_SCOPE } from './lib/neAuditStatement.mjs';
import { ocrPdfPages, resolveTesseract, resolvePdfToPpm } from './lib/neAuditOcr.mjs';
import { seriesCoherence, SERIES_LOW_RATIO } from './lib/neSeriesCoherence.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const FIRST = Number(arg('--first', 5));
const LAST = Number(arg('--last', 20));
const JOBS = Number(arg('--jobs', 6));
const LIMIT = Number(arg('--limit', 0));
const CACHE = arg('--cache', null);
const CORPUS = arg('--corpus', null);
const JSON_OUT = arg('--json', null);

for (const [what, bin] of [['tesseract', resolveTesseract()], ['pdftoppm', resolvePdfToPpm()]]) {
  if (!bin) { console.error(`${what} not found. Set NE_TESSERACT / NE_PDFTOPPM.`); process.exit(1); }
}

// ⭐ DERIVED, NOT TYPED. Ask the reader itself which documents it refuses, so
// this set cannot drift away from what the sweep actually skips.
const lines = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
const targets = [];
for (const line of lines) {
  const [name, fy, url] = line.split('\t');
  const file = path.join(DIR, path.basename(url));
  if (!fs.existsSync(file)) continue;
  let probe;
  try { probe = readAuditPdf(file, { fiscalYear: +fy, scanProbe: false, secondReader: false }); }
  catch { continue; }
  if (probe.status === 'SCAN') targets.push({ name, fy: +fy, url, file, docPages: probe.pages });
}
const queue = LIMIT ? targets.slice(0, LIMIT) : targets;
console.error(`${targets.length} SCAN documents; running ${queue.length}, pages ${FIRST}-${LAST}, ${JOBS} workers`);

const rows = [];
let done = 0;
const started = Date.now();
async function work(t) {
  const t0 = Date.now();
  let text = null; let ocrError = null;
  try { text = await ocrPdfPages(t.file, { first: FIRST, last: LAST, cacheDir: CACHE }); }
  catch (err) { ocrError = String(err.message).slice(0, 120); }

  const row = { name: t.name, fy: t.fy, url: t.url, docPages: t.docPages,
    secs: +((Date.now() - t0) / 1000).toFixed(1), ocrError, status: 'OCR_FAILED' };

  if (text != null) {
    // ⚠⚠ The SAME entry point born-digital documents go through.
    const read = readAuditPdf(t.file, { fiscalYear: t.fy, text, scanProbe: true, secondReader: false });
    Object.assign(row, {
      status: read.status, reason: read.reason ?? null,
      statementPage: read.statementPage ?? null,
      flags: (read.flags ?? []).map((f) => f.code),
      arithmetic: read.arithmetic ?? null,
      revenue: read.revenue ?? null, disbursements: read.disbursements ?? null,
      damage: read.evidence ? +damagedFigureShare(read.evidence).toFixed(2) : null,
    });
  }
  rows.push(row);
  done += 1;
  if (done % 10 === 0 || done === queue.length) {
    const per = (Date.now() - started) / done / 1000;
    const left = ((queue.length - done) * per / 60).toFixed(0);
    console.error(`  …${done}/${queue.length}  ${per.toFixed(1)}s/doc  ~${left} min left`);
  }
}

const q = [...queue];
await Promise.all(Array.from({ length: JOBS }, async () => { while (q.length) await work(q.shift()); }));
rows.sort((a, b) => a.name.localeCompare(b.name) || a.fy - b.fy);

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(0)}%` : '—');
const d = (c) => (c == null ? '—' : `$${(c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);
const produced = (r) => r.status === 'OK' || r.status === 'UNCORROBORATED';

console.log(`\n═══ OCR of ${rows.length} SCANNED county audits, FY2012-FY2025 ═══\n`);
console.log(PUBLISHED_SCOPE.split('\n').map((l) => `  ${l}`.trimEnd()).join('\n'));
console.log('\n⛔⛔ NONE OF THIS IS PUBLISHED. The corpus sweep still refuses every one');
console.log('   of these documents. This measures whether they COULD be read.\n');
console.log('⚠⚠ AND A FIGURE PRODUCED IS NOT A FIGURE VERIFIED. FY2012+ has no');
console.log('   published answer. The only scored OCR is FY2011: 11 of 18 read,');
console.log('   8 exact, worst material error 0.000%.\n');

console.log('Status mix:');
const tally = rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(v).padStart(5)}  ${pct(v, rows.length).padStart(4)}  ${k}`);
}
const p = rows.filter(produced);
console.log(`\n  ⭐ ${p.length}/${rows.length} (${pct(p.length, rows.length)}) would yield a figure`);
console.log(`     of those, OK ${p.filter((r) => r.status === 'OK').length}` +
  `, UNCORROBORATED ${p.filter((r) => r.status === 'UNCORROBORATED').length}`);

console.log('\n  by year:');
for (let fy = 2012; fy <= 2025; fy++) {
  const y = rows.filter((r) => r.fy === fy);
  if (!y.length) continue;
  console.log(`    ${fy}  ${String(y.length).padStart(4)} scans   ${String(y.filter(produced).length).padStart(4)} read  ${pct(y.filter(produced).length, y.length).padStart(5)}`);
}

console.log('\nFlags these readings would carry:');
const byCode = rows.flatMap((r) => r.flags ?? []).reduce((a, f) => { a[f] = (a[f] || 0) + 1; return a; }, {});
for (const [k, v] of Object.entries(byCode).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(5)}  ${k}`);

const dam = rows.map((r) => r.damage).filter((x) => x != null);
if (dam.length) {
  const hi = dam.filter((x) => x >= 0.20).length;
  console.log(`\n  damagedFigureShare on the evidence line: ${hi}/${dam.length} at or above 20%`);
  console.log(`  median ${(dam.sort((a, b) => a - b)[Math.floor(dam.length / 2)] * 100).toFixed(0)}%`);
}

// ⭐⭐ THE ONE EXTERNAL WITNESS: the same county's own typeset years.
if (CORPUS && fs.existsSync(CORPUS)) {
  const born = JSON.parse(fs.readFileSync(CORPUS, 'utf8'))
    .filter((r) => r.status === 'OK' || r.status === 'UNCORROBORATED');
  const ocr = rows.filter(produced).map((r) => ({ ...r, ocr: true }));
  const { outliers } = seriesCoherence([...born, ...ocr]);
  const fromOcr = outliers.filter((o) => ocr.some((r) => r.name === o.name && r.fy === o.fy));
  console.log('\n═══ EACH OCR\'D YEAR AGAINST ITS OWN COUNTY\'S TYPESET YEARS ═══\n');
  console.log('  ⚠⚠ A FLAG IS NOT A VERDICT. The rule only looks DOWN, and a county');
  console.log('     that genuinely shrank produces the same output as a mis-read.');
  console.log(`     Cut: below ${SERIES_LOW_RATIO}x of the county's median.\n`);
  console.log(`  OCR'd years joined to the series   ${ocr.length}`);
  console.log(`  ⭐ flagged against their own county  ${fromOcr.length}` +
    `  (${pct(fromOcr.length, ocr.length)})`);
  console.log(`  born-digital years flagged for comparison  ${outliers.length - fromOcr.length}\n`);
  for (const o of fromOcr.slice(0, 40)) {
    console.log(`   ${(o.name.replace(' County', '') + ' FY' + o.fy).padEnd(24)}` +
      `${o.quantity.padEnd(15)}${o.ratio.toFixed(2)}x  ${d(o.value).padStart(14)}  county median ${d(o.median)}`);
  }
  if (!fromOcr.length) {
    console.log('   (none) — ⚠ every OCR\'d year sits inside the range its own county');
    console.log('   already publishes. That is REASSURING, not proof: the check only');
    console.log('   looks down, and it cannot see a reading that is wrong by a little.');
  }
}

console.log(`\n  ${((Date.now() - started) / 60000).toFixed(1)} min wall across ${JOBS} workers, $0 — tesseract and poppler are local.`);
console.log('\n⛔ Nothing here has been loaded. Publishing any of it is a separate decision.\n');

if (JSON_OUT) { fs.writeFileSync(JSON_OUT, JSON.stringify(rows, null, 2)); console.log(`Full results: ${JSON_OUT}`); }

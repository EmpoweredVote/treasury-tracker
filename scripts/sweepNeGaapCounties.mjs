#!/usr/bin/env node
/**
 * Sweep Nebraska's three GAAP counties into a durable reading set — CLI.
 *
 * ⚠⚠ A THIN ENTRY POINT ON PURPOSE. Every rule worth testing — which page is
 * kept, what the fields are called, when a reading is withheld — lives in
 * scripts/lib/neGaapCountySweep.mjs, because a module carrying a  cannot
 * be imported by a test (Vite mis-strips the shebang; see tests/waSao.test.mjs).
 * Read that header before changing anything here.
 *
 * ⛔⛔ THIS OPENS PDFs; THE LOADER MUST NOT. The reading happens ONCE, into a
 * committed file, because a load that can only run on the machine holding the
 * corpus is a load nobody can reproduce or review.
 *
 * Usage:
 *   node scripts/sweepNeGaapCounties.mjs --pdf-dir ne-apa-pdf
 *   node scripts/sweepNeGaapCounties.mjs --pdf-dir ne-apa-pdf --entity "Sarpy County"
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolvePdfToText, preferOcrCopy } from './lib/neAuditStatement.mjs';
import { applySeriesFlags, seriesSummary } from './lib/neSeriesCoherence.mjs';
import { READINGS_FILE as CASH_READINGS } from './lib/neAuditFy2012Export.mjs';
import {
  GAAP_READINGS_FILE, SOURCE_STATUS, gaapDocuments, readOneGaap,
} from './lib/neGaapCountySweep.mjs';

async function main() {
  const { values: opts } = parseArgs({
    options: {
      'pdf-dir': { type: 'string', default: 'ne-apa-pdf' },
      // See the municipal GAAP sweep: a scanned filing only declares GAAP once
      // OUR text layer has been read, so it enters this census already
      // depending on that copy. Pass this whenever the cash sweep had one.
      'ocr-dir': { type: 'string' },
      entity: { type: 'string' },
      fy: { type: 'string' },
      from: { type: 'string', default: CASH_READINGS },
      out: { type: 'string', default: GAAP_READINGS_FILE },
    },
    strict: false,
  });

  const dir = opts['pdf-dir'];
  if (!fs.existsSync(dir)) {
    console.error(`PDF directory "${dir}" not found.`);
    process.exit(2);
  }
  const ocrDir = opts['ocr-dir'] ?? null;
  if (ocrDir && !fs.existsSync(ocrDir)) {
    console.error(`OCR directory "${ocrDir}" not found.`);
    process.exit(2);
  }
  if (ocrDir) {
    const n = fs.readdirSync(ocrDir).filter((f) => f.toLowerCase().endsWith('.pdf')).length;
    console.log(`  ⭐ preferring OUR OCR copies where they exist — ${n} file(s) in ${ocrDir}`);
  }
  const bin = resolvePdfToText();

  let docs = gaapDocuments(opts.from);
  const total = docs.length;
  if (opts.entity) docs = docs.filter((d) => d.name.toLowerCase() === opts.entity.toLowerCase());
  if (opts.fy) docs = docs.filter((d) => d.fy === Number(opts.fy));
  if (!docs.length) {
    console.error(`No GAAP documents matched (${total} in ${opts.from}).`);
    process.exit(1);
  }

  const counties = [...new Set(docs.map((d) => d.name))];
  console.log(`NE GAAP county sweep — ${docs.length} document(s), ${counties.length} ` +
    `counties: ${counties.join(', ')}`);
  console.log(`pdftotext: ${bin}\n`);

  const rows = [];
  for (const d of docs) {
    const pdfPath = d.file ? preferOcrCopy(d.file, { pdfDir: dir, ocrDir }) : '';
    if (!d.file || !fs.existsSync(pdfPath)) {
      rows.push({ name: d.name, county: d.county, fy: d.fy, filingType: d.filingType,
        url: d.url, file: d.file ?? null, status: 'NOT_FETCHED',
        reason: 'no local copy of this document' });
      continue;
    }
    rows.push(readOneGaap(pdfPath, d, bin));
  }

  // ⭐⭐ THE CROSS-YEAR WITNESS. With no published figure to check against,
  // this is the only check that sees more than one document — does a county's
  // year sit in the series it produced in its other years? It FLAGS and never
  // refuses (see neSeriesCoherence.mjs: Hall County FY2025 is a TRUE reading
  // it marks).
  //
  // ⚠ Keyed on the NAME alone, which is correct HERE and is not in general:
  // every row in this file shares one fund scope and one accounting basis, so
  // there is nothing to pool wrongly. The cash corpus lives in another file
  // and cannot mix in.
  const flagged = applySeriesFlags(rows);

  const payload = {
    generatedAt: new Date().toISOString().slice(0, 10),
    subtype: 'Counties',
    accountingBasis: 'gaap',
    source: 'Nebraska Auditor of Public Accounts, per-entity audit PDFs linked from '
      + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
    reader: 'scripts/lib/neGaapCountyStatement.mjs',
    derivedFrom: `${opts.from} (status ${SOURCE_STATUS})`,
    documents: docs.length,
    series: seriesSummary(flagged),
    rows: flagged,
  };
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');

  const st = {};
  for (const r of flagged) st[r.status] = (st[r.status] ?? 0) + 1;
  console.log(`wrote ${opts.out}`);
  console.log('status:', JSON.stringify(st));
  console.log('series:', JSON.stringify(seriesSummary(flagged)));
  for (const r of flagged) {
    const rev = r.revenue == null ? '—' : `$${(r.revenue / 100).toLocaleString('en-US')}`;
    console.log(`  ${r.name.padEnd(17)} FY${r.fy}  ${r.status.padEnd(12)} ` +
      `p${String(r.statementPage ?? '-').padStart(3)}  rev ${rev}` +
      `${r.flags?.length ? `  [${r.flags.join(', ')}]` : ''}`);
  }
}

// ⛔⛔⛔ IMPORTING A SCRIPT MUST NOT RUN IT (#459). A bare `main()` here would
// fire the moment a test imported `readOneGaap`, and this one shells out to
// pdftotext over a corpus that is not in the repository.
const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

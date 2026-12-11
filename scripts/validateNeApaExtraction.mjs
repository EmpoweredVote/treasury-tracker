#!/usr/bin/env node
/**
 * Measure whether a blind PDF extractor can reproduce FY2011 Nebraska county
 * figures that the APA's query already published.
 *
 * ⭐⭐ THIS IS THE MILESTONE, AND IT IS NOT "EXTRACT FY2012".
 *
 * FY2012+ has documents and no figures. FY2011 has BOTH. So FY2011 is the only
 * year where an extractor can be scored rather than believed, and an extractor
 * that cannot reproduce a known year has no business being pointed at an
 * unknown one. See .planning/NE-FY2012-PDF-RECON.md.
 *
 * ⚠⚠ THE EXPECTED FIGURE IS NEVER SHOWN TO THE EXTRACTOR. `readAuditPdf` takes
 * a path and nothing else. This script loads the answers AFTERWARDS and
 * compares. Any shortcut that let the reader see the answer — "find this number
 * in the text" — would score 100% and mean nothing.
 *
 * ⚠ Reads the CACHED export and the CACHED PDFs. Hits no network and no
 * database. Fetch first:
 *     node scripts/neFy2011DocList.mjs > cache/ne-fy2011/doc-list.tsv
 *     sh scripts/fetchNeAuditPdfs.sh cache/ne-fy2011/doc-list.tsv cache/ne-fy2011/pdf 4
 *
 * Usage:  node scripts/validateNeFy2011Extraction.mjs [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseExport } from './lib/neApaExport.mjs';
import { readAuditPdf, resolvePdfToText } from './lib/neAuditStatement.mjs';

const FYARG = process.argv.indexOf('--fy');
const FY = FYARG > -1 ? Number(process.argv[FYARG + 1]) : 2011;
const EXPORT_CSV = path.join('cache', 'ne-apa', 'Counties-' + FY + '.csv');
const PDF_DIR = path.join('cache', 'ne-fy' + FY, 'pdf');

/** Producer/creator, to see whether readability tracks the firm's toolchain. */
function producerOf(pdfPath) {
  try {
    const bin = resolvePdfToText().replace(/pdftotext\.exe$/i, 'pdfinfo.exe');
    const out = execFileSync(bin, [pdfPath], { encoding: 'utf8' });
    const grab = (k) => (out.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1] ?? '').trim();
    return grab('Producer') || grab('Creator') || '(none)';
  } catch {
    return '(unknown)';
  }
}

const dollars = (c) => (c == null ? 'null' : (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }));

function main() {
  const jsonAt = process.argv.indexOf('--json');
  const jsonOut = jsonAt > -1 ? process.argv[jsonAt + 1] : null;

  const { entities } = parseExport(fs.readFileSync(EXPORT_CSV, 'utf8'),
    { subtype: 'Counties', fiscalYear: FY });

  const rows = [];
  for (const e of entities) {
    if (!e.reportUrl) continue;
    const file = path.join(PDF_DIR, path.basename(e.reportUrl));
    if (!fs.existsSync(file)) {
      rows.push({ name: e.name, status: 'NOT_FETCHED', url: e.reportUrl });
      continue;
    }

    // ── the blind read ──────────────────────────────────────────────────────
    const read = readAuditPdf(file, { fiscalYear: FY });
    // ── only now are the answers consulted ──────────────────────────────────
    const expected = { receipts: e.totalRevenue, disbursements: e.expenditures,
      beginning: e.beginningFundBalance, ending: e.endingFundBalance };

    const row = {
      name: e.name,
      apaProduced: /APA_Reports/.test(e.reportUrl),
      producer: producerOf(file),
      status: read.status,
      reason: read.reason ?? null,
      pages: read.pages ?? null,
      statementPage: read.statementPage ?? null,
      arithmetic: read.arithmetic ?? null,
      got: { receipts: read.revenue ?? null, disbursements: read.disbursements ?? null,
        beginning: read.beginning ?? null, ending: read.ending ?? null },
      expected,
      evidence: read.evidence ?? null,
      url: e.reportUrl,
    };
    if (read.status === 'OK' || read.status === 'UNCORROBORATED') {
      row.match = {
        receipts: read.revenue === expected.receipts,
        disbursements: read.disbursements === expected.disbursements,
        beginning: read.beginning != null ? read.beginning === expected.beginning : null,
        ending: read.ending != null ? read.ending === expected.ending : null,
      };
      row.totalsMatch = row.match.receipts && row.match.disbursements;
    }
    rows.push(row);
  }

  report(rows);
  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify(rows, null, 2));
    console.log(`\nFull results: ${jsonOut}`);
  }
}

const tally2 = (list, f) =>
  list.reduce((a, r) => { const k = f(r); a[k] = (a[k] || 0) + 1; return a; }, {});

function report(rows) {
  const n = rows.length;
  const tally = (f) => tally2(rows, f);

  console.log(`\n═══ NE FY${FY} county extraction — ${n} documents ═══\n`);

  console.log('Read status:');
  for (const [k, v] of Object.entries(tally((r) => r.status)).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(v).padStart(3)}  ${k}`);
  }

  const read = rows.filter((r) => r.totalsMatch !== undefined);
  const matched = read.filter((r) => r.totalsMatch);
  const missed = read.filter((r) => !r.totalsMatch);

  console.log(`\nOf ${n} documents, ${read.length} produced a figure.`);
  console.log(`  ⭐ ${matched.length} reproduce BOTH totals exactly  ` +
    `(${n ? ((matched.length / n) * 100).toFixed(0) : 0}% of all documents, ` +
    `${read.length ? ((matched.length / read.length) * 100).toFixed(0) : 0}% of those read)`);
  console.log(`  ⚠ ${missed.length} produced a figure that is WRONG`);

  // ⭐⭐ THE NUMBER THAT DECIDES WHETHER FY2012 IS POSSIBLE. In FY2012 there is
  // no answer to compare against, so the ONLY signal available is the
  // document's own arithmetic. If "corroborated" does not predict "correct",
  // the self-check is worthless and a FY2012 figure cannot be trusted at all.
  const ok = read.filter((r) => r.status === 'OK');
  const okRight = ok.filter((r) => r.totalsMatch).length;
  const unc = read.filter((r) => r.status === 'UNCORROBORATED');
  const uncRight = unc.filter((r) => r.totalsMatch).length;
  console.log('\n⭐⭐ Does the self-check predict correctness? (the FY2012 question)');
  console.log(`  status OK (arithmetic corroborated):  ${okRight}/${ok.length} correct` +
    `${ok.length ? ` — ${((okRight / ok.length) * 100).toFixed(1)}%` : ''}`);
  console.log(`  status UNCORROBORATED:                ${uncRight}/${unc.length} correct` +
    `${unc.length ? ` — ${((uncRight / unc.length) * 100).toFixed(1)}%` : ''}`);
  if (ok.length && okRight < ok.length) {
    console.log('  ⛔ A CORROBORATED READING WAS WRONG. The self-check does not gate.');
  }

  // ⭐⭐ THE DELIVERABLE. In FY2012 nothing can be compared, so the only choice
  // available is WHICH SELF-CHECKS TO DEMAND before publishing a figure. Each
  // row is a candidate gate: how many counties it would publish, and how often
  // it would be right. Precision is bought with coverage, and this says the
  // exchange rate.
  //
  // ⚠⚠ THESE RULES WERE TUNED AGAINST THESE ANSWERS, so this table flatters
  // itself. Run `--fy 2010` for the same table on a year the rules have never
  // seen; that one is the number to quote.
  const gates = {
    'any figure produced': () => true,
    'ranCount>=2, none failed': (r) => r.arithmetic.ranCount >= 2 && !r.arithmetic.anyFailed,
    'ranCount>=4, none failed': (r) => r.arithmetic.ranCount >= 4 && !r.arithmetic.anyFailed,
    'columnsAgree': (r) => r.arithmetic.columnsAgree === true,
    'netChangeTies': (r) => r.arithmetic.netChangeTies === true,
    'netChangeTies + columnsAgree': (r) =>
      r.arithmetic.netChangeTies === true && r.arithmetic.columnsAgree === true,
  };
  console.log('\n⭐⭐ WHAT EACH GATE WOULD PUBLISH, AND HOW OFTEN IT WOULD BE RIGHT');
  console.log(`  ${'gate'.padEnd(30)} ${'publishes'.padStart(9)} ${'correct'.padStart(8)} ${'precision'.padStart(10)} ${'of ' + n}`);
  for (const [label, f] of Object.entries(gates)) {
    const passed = read.filter(f);
    const right = passed.filter((r) => r.totalsMatch).length;
    console.log(`  ${label.padEnd(30)} ${String(passed.length).padStart(9)} ${String(right).padStart(8)} ` +
      `${(passed.length ? `${((right / passed.length) * 100).toFixed(1)}%` : '—').padStart(10)} ` +
      `${`${((right / n) * 100).toFixed(0)}%`.padStart(5)}`);
  }

  const apa = rows.filter((r) => r.apaProduced);
  const firm = rows.filter((r) => !r.apaProduced);
  const rate = (g) => {
    const got = g.filter((r) => r.totalsMatch).length;
    return `${got}/${g.length}${g.length ? ` (${((got / g.length) * 100).toFixed(0)}%)` : ''}`;
  };
  console.log(`\nBy producer of the document:`);
  console.log(`  APA's own reports:   ${rate(apa)}`);
  console.log(`  Private audit firms: ${rate(firm)}`);

  if (missed.length) {
    // ⭐⭐ THE SHAPE OF A MISMATCH SAYS WHOSE FAULT IT IS. A parse error hits
    // one figure at random. A DEFINITIONAL difference — the audit's fund
    // population not being the APA's — characteristically leaves one side
    // exact and moves the other by a whole fund.
    const shape = (r) => (r.match.receipts ? 'receipts OK, disbursements differ'
      : r.match.disbursements ? 'disbursements OK, receipts differ'
        : 'both differ');
    console.log('\n⚠ WRONG FIGURES — the dangerous ones, a number WAS produced:');
    for (const [k, v] of Object.entries(tally2(missed, shape)).sort((a, b) => b[1] - a[1])) {
      console.log(`  ${String(v).padStart(3)}  ${k}`);
    }
    console.log('');
    for (const r of missed.slice(0, 25)) {
      const dR = r.got.receipts != null ? r.got.receipts - r.expected.receipts : null;
      const dD = r.got.disbursements != null ? r.got.disbursements - r.expected.disbursements : null;
      console.log(`  ${r.name} [${r.status}]  ${shape(r)}`);
      console.log(`     receipts      got ${dollars(r.got.receipts)}  expected ${dollars(r.expected.receipts)}  Δ ${dollars(dR)}`);
      console.log(`     disbursements got ${dollars(r.got.disbursements)}  expected ${dollars(r.expected.disbursements)}  Δ ${dollars(dD)}`);
    }
  }

  const noFigure = rows.filter((r) => r.totalsMatch === undefined);
  if (noFigure.length) {
    console.log(`\nNo figure produced (${noFigure.length}) — these are safe failures, not wrong answers:`);
    for (const r of noFigure.slice(0, 25)) {
      console.log(`  ${r.name.padEnd(22)} ${r.status.padEnd(14)} ${r.reason ?? ''}`);
    }
  }
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main();

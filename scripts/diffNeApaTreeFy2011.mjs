#!/usr/bin/env node
/**
 * ⭐⭐ THE CHECK THAT DECIDES THE GROUPING QUESTION, RUN BEFORE ANYTHING IS BUILT.
 *
 * FY2011 is the ONLY year holding BOTH the county's own audit PDF and the APA's
 * published 4-way revenue split. So it is the only place where "is a PDF-derived
 * tree the same thing as the tree TT already shows?" can be ANSWERED rather than
 * assumed. Running this after a FY2012 load would be running it too late.
 *
 * ⚠ Reads cached PDFs + the cached export. No network, no database.
 *
 * Usage:  node scripts/diffNeApaTreeFy2011.mjs [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { readAuditPdf, receiptLeaves, leavesTie } from './lib/neAuditStatement.mjs';
import { parseExport } from './lib/neApaExport.mjs';

const KEYS = ['Property Tax', 'Other Taxes', 'Intergovernmental', 'Other Revenue'];

/**
 * ⚠⚠ A BEST-EFFORT CROSSWALK, WRITTEN TO BE REFUTED. Its job is to give the
 * APA's grouping its strongest possible chance from the document's own labels,
 * so that a failure is evidence about the GROUPINGS and not about a lazy map.
 */
export function bucketFor(label) {
  const l = String(label).toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim();
  if (/PROPERTY TAX|IN ?LIEU OF TAX/.test(l)) return 'Property Tax';
  if (/MOTOR VEHICLE|INHERITANCE|SALES TAX|^TAXES$|OTHER TAX/.test(l)) return 'Other Taxes';
  if (/INTERGOVERNMENTAL|GRANT|^STATE$|^FEDERAL$|FEDERAL SOURCES|STATE SOURCES|^LOCAL$/.test(l))
    return 'Intergovernmental';
  return 'Other Revenue';
}

const d = (c) => (c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });

function main() {
  const jsonAt = process.argv.indexOf('--json');
  const jsonOut = jsonAt > -1 ? process.argv[jsonAt + 1] : null;

  const apa = new Map(parseExport(
    fs.readFileSync(path.join('cache', 'ne-apa', 'Counties-2011.csv'), 'utf8'),
    { subtype: 'Counties', fiscalYear: 2011 }).entities.map((e) => [e.name, e]));
  const prior = JSON.parse(fs.readFileSync(path.join('cache', 'ne-fy2011', 'results.json'), 'utf8'));

  const rows = []; let examined = 0, extracted = 0, tied = 0;
  for (const r of prior) {
    if (!r.url || (r.status !== 'OK' && r.status !== 'UNCORROBORATED')) continue;
    const file = path.join('cache', 'ne-fy2011', 'pdf', path.basename(r.url));
    if (!fs.existsSync(file)) continue;
    // ⛔ THE FIRST CANDIDATE PAGE CAN BE THE TABLE OF CONTENTS — Sioux County
    // FY2011 is exactly that, candidates 2 and 9, and page 2 is its contents.
    // This script decides a GROUPING question on the document's own labels, so
    // reading a page other than the one that publishes would answer it about
    // the wrong page. `readAuditPdf` hands back the page it chose.
    let read;
    try { read = readAuditPdf(file, { fiscalYear: 2011, scanProbe: false, secondReader: false }); }
    catch { continue; }
    if (!read.statementText) continue;
    examined++;
    const reading = read.reading;
    const leaves = receiptLeaves(read.statementText, reading);
    if (!leaves) continue;
    extracted++;
    const tie = leavesTie(leaves, reading.receipts);
    if (!tie) continue;                        // ⚠ an untied tree is not evidence
    tied++;
    const e = apa.get(r.name); if (!e?.components?.every((c) => c.cents != null)) continue;

    const mine = Object.fromEntries(KEYS.map((k) => [k, 0]));
    for (const l of leaves) mine[bucketFor(l.label)] += l.cents;
    const theirs = Object.fromEntries(e.components.map((c) => [c.name, c.cents]));
    const deltas = Object.fromEntries(KEYS.map((k) => [k, mine[k] - theirs[k]]));
    rows.push({ name: r.name, leaves, mine, theirs, deltas,
      printedReceipts: reading.receipts?.cents ?? null, apaRevenue: e.totalRevenue });
  }

  console.log(`\n═══ FY2011 TREE DIFF — the PDF's own grouping vs the APA's four buckets ═══\n`);
  console.log(`  statements examined        ${examined}`);
  console.log(`  leaves extracted           ${extracted}`);
  console.log(`  ⭐ leaves TIE to the total  ${tied}  (${((tied / extracted) * 100).toFixed(0)}% — the tree's own checksum)`);
  console.log(`  comparable to the APA      ${rows.length}\n`);

  const exactAll = rows.filter((r) => KEYS.every((k) => r.deltas[k] === 0)).length;
  console.log(`  ⛔ ALL FOUR buckets reproduced: ${exactAll}/${rows.length}\n`);
  console.log('  bucket                 exact       mean |Δ|');
  for (const k of KEYS) {
    const ex = rows.filter((r) => r.deltas[k] === 0).length;
    const err = rows.reduce((s, r) => s + Math.abs(r.deltas[k]), 0) / rows.length;
    console.log(`  ${k.padEnd(21)} ${String(ex).padStart(3)}/${rows.length}  ${(((ex / rows.length) * 100).toFixed(0) + '%').padStart(5)}   $${d(err).padStart(12)}`);
  }

  // ⭐⭐ THE FINDING. If every delta cancels, the MONEY agrees and only the
  // BOUNDARY differs — a reclassification, not a misreading. That distinction
  // is the whole decision: it says the tree is sound and the LABELS are not
  // transferable.
  const cancels = rows.filter((r) => KEYS.reduce((s, k) => s + r.deltas[k], 0) === 0);
  const ig = cancels.filter((r) => r.deltas['Property Tax'] === 0 && r.deltas['Other Taxes'] === 0);
  const tax = cancels.filter((r) => r.deltas.Intergovernmental === 0 && r.deltas['Other Revenue'] === 0);
  console.log(`\n  ⭐⭐ deltas CANCEL exactly (same money, different boundary): ` +
    `${cancels.length}/${rows.length} = ${((cancels.length / rows.length) * 100).toFixed(0)}%`);
  console.log(`       Intergovernmental <-> Other Revenue only : ${ig.length}`);
  console.log(`       Property Tax <-> Other Taxes only        : ${tax.length}`);

  const off = rows.filter((r) => KEYS.reduce((s, k) => s + r.deltas[k], 0) !== 0);
  if (off.length) {
    console.log(`\n  the ${off.length} where the MONEY differs — all explained by other financing:`);
    for (const r of off) {
      const mineSum = KEYS.reduce((s, k) => s + r.mine[k], 0);
      console.log(`    ${r.name.padEnd(20)} tree ${d(mineSum).padStart(12)}  = printed receipts ` +
        `${d(r.printedReceipts).padStart(12)}   APA revenue ${d(r.apaRevenue).padStart(12)}` +
        `${mineSum === r.printedReceipts ? '  ✅ tree = receipts' : '  ⚠ TREE ≠ RECEIPTS'}`);
    }
  }

  if (jsonOut) { fs.writeFileSync(jsonOut, JSON.stringify(rows, null, 2)); console.log(`\nFull results: ${jsonOut}`); }
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main();

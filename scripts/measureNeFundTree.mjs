#!/usr/bin/env node
/**
 * Measure the FUND TREE — the statement read ACROSS, by fund column.
 *
 * Chris chose this grouping over the line-item one 2026-12-04: the statement
 * is a MATRIX (receipt items down, funds across) and this is the axis the
 * document is actually built from.
 *
 * ⭐⭐ Its checksum is NOT NEW. The per-fund figures ARE `receipts.parts`,
 * already verified against the printed totals by `receiptColumnsTie` and
 * `disbursementColumnsTie`. Nothing extra has to be trusted to publish it.
 *
 * ⚠⚠ A TIE IS NOT AN ACCURACY RATE. It says the decomposition reconstructs
 * the printed totals, not that the totals are the APA's quantity. Those are
 * separate claims and only FY2011 can score the second one.
 *
 * ⚠ Reads cached PDFs only. No network, no database. Takes no expected value.
 *
 * Usage:  node scripts/measureNeFundTree.mjs <pdf-dir> <results.json|doclist.tsv> <label>
 */
import fs from 'node:fs'; import path from 'node:path';
import { pdfToLayoutText, splitPages, findStatementPages, readStatementPage,
  fundTree, fundTreeTies } from './lib/neAuditStatement.mjs';
const [dir, listFile, label] = process.argv.slice(2);
const rows = listFile.endsWith('.json')
  ? JSON.parse(fs.readFileSync(listFile,'utf8')).filter(r=>r.url)
  : fs.readFileSync(listFile,'utf8').split(/\r?\n/).slice(1).filter(Boolean)
      .map(l=>{const [name,fy,url]=l.split('\t');return {name,fy:+fy,url};});
let n=0, built=0, bothTie=0, recTie=0, allNamed=0;
const names={}, perDoc=[];
for (const r of rows) {
  const f = path.join(dir, path.basename(r.url));
  if (!fs.existsSync(f)) continue;
  let pages; try { pages = splitPages(pdfToLayoutText(f)); } catch { continue; }
  const hit = findStatementPages(pages)[0]; if (!hit) continue;
  n++;
  const reading = readStatementPage(hit.page, { fiscalYear: r.fy ?? 2011 });
  const t = fundTree(hit.page, reading); if (!t) continue;
  built++;
  const ties = fundTreeTies(t, reading);
  if (ties.receipts) recTie++;
  if (ties.receipts && ties.disbursements) bothTie++;
  if (ties.named === ties.funds) allNamed++;
  perDoc.push(t.length);
  if (ties.receipts) for (const x of t) { const k=(x.fund||'(unnamed)').toUpperCase().replace(/[^A-Z ]/g,'').replace(/\s+/g,' ').trim(); names[k]=(names[k]||0)+1; }
}
const pc=(a,b)=>b?((a/b)*100).toFixed(0)+'%':'—';
console.log(`\n=== FUND TREE — ${label} ===`);
console.log(`  statements           ${n}`);
console.log(`  fund trees built     ${built}`);
console.log(`  ⭐ receipts tie       ${recTie}  ${pc(recTie,built)}`);
console.log(`  ⭐ BOTH sides tie     ${bothTie}  ${pc(bothTie,built)}`);
console.log(`  every fund NAMED     ${allNamed}  ${pc(allNamed,built)}`);
perDoc.sort((a,b)=>a-b);
console.log(`  funds per county     min ${perDoc[0]} median ${perDoc[Math.floor(perDoc.length/2)]} max ${perDoc[perDoc.length-1]}`);
const e=Object.entries(names).sort((a,b)=>b[1]-a[1]);
console.log(`  DISTINCT fund names  ${e.length}`);
console.log('  top 16:');
for (const [k,v] of e.slice(0,16)) console.log(`   ${String(v).padStart(4)}  ${k}`);
console.log(`  names appearing once: ${e.filter(x=>x[1]===1).length}`);

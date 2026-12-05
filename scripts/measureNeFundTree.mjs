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
 * ⭐⭐ IT MEASURES THE READINGS THAT PUBLISH, through `readAuditPdf` — the same
 * entry point the corpus report uses. Every denominator below is therefore the
 * GATE's, not the corpus's, and the documents outside it are named at the end
 * rather than dropped. It used to pick its own page and could land on a table
 * of contents; see the comment at the loop.
 *
 * Usage:  node scripts/measureNeFundTree.mjs <pdf-dir> <results.json|doclist.tsv> <label>
 *                                            [--json per-document-out.json]
 */
import fs from 'node:fs'; import path from 'node:path';
import { readAuditPdf, fundTree, fundTreeTies } from './lib/neAuditStatement.mjs';
const argv = process.argv.slice(2);
const jsonAt = argv.indexOf('--json');
const jsonOut = jsonAt > -1 ? argv[jsonAt + 1] : null;
// ⚠ `indexOf` returns -1 when the flag is absent, and `i !== jsonAt + 1` then
// drops argv[0] — the pdf directory — so the script read the LABEL as its file
// list. Guard the absent case explicitly.
const [dir, listFile, label] = argv.filter((a, i) =>
  jsonAt < 0 ? true : (i !== jsonAt && i !== jsonAt + 1));
const rows = listFile.endsWith('.json')
  ? JSON.parse(fs.readFileSync(listFile,'utf8')).filter(r=>r.url)
  : fs.readFileSync(listFile,'utf8').split(/\r?\n/).slice(1).filter(Boolean)
      .map(l=>{const [name,fy,url]=l.split('\t');return {name,fy:+fy,url};});
let n=0, built=0, bothTie=0, recTie=0, allNamed=0, grouped=0, missing=0;
const names={}, groups={}, perDoc=[], docs=[], notGated={};
for (const r of rows) {
  const f = path.join(dir, path.basename(r.url));
  if (!fs.existsSync(f)) { missing++; continue; }
  // ⭐⭐ THE PAGE THAT PUBLISHES, NOT THE FIRST PAGE THAT MATCHES.
  //
  // ⛔ This script used to open the PDF itself and take
  // `findStatementPages(pages)[0]`, which on these documents can be the TABLE
  // OF CONTENTS — the same defect already fixed in `neGateResidueAudit.mjs`.
  // A measurement script that reads a different page from the publishing path
  // is measuring something nobody ships. `readAuditPdf` applies the real
  // selection rules (every candidate read, a corroborated one preferred, a
  // genuine disagreement refused as AMBIGUOUS) and hands back the page it
  // chose, so the decomposition below is of the published figure by
  // construction rather than by coincidence.
  //
  // ⚠ `scanProbe: false` — the provenance probe costs a `pdfimages` pass and
  // nothing here reports it. Which readings came off a raster is the residue
  // audit's question, not this one's.
  let read;
  try { read = readAuditPdf(f, { fiscalYear: r.fy ?? 2011, scanProbe: false, secondReader: false }); }
  catch { read = { status: 'UNREADABLE' }; }
  // ⚠ A document that yields no figure yields no fund tree either, and the
  // reason is TALLIED rather than swallowed — the old `continue` made the
  // denominator shrink silently.
  if (!read.statementText) { notGated[read.status]=(notGated[read.status]||0)+1; continue; }
  n++;
  const reading = read.reading;
  const t = fundTree(read.statementText, reading); if (!t) continue;
  built++;
  const ties = fundTreeTies(t, reading);
  if (ties.receipts) recTie++;
  if (ties.receipts && ties.disbursements) bothTie++;
  if (ties.named === ties.funds) allNamed++;
  perDoc.push(t.length);
  if (t.some((x)=>x.group)) grouped++;
  const norm=(s)=>String(s).toUpperCase().replace(/[^A-Z ]/g,'').replace(/\s+/g,' ').trim();
  if (ties.receipts) for (const x of t) {
    names[norm(x.fund||'(unnamed)')]=(names[norm(x.fund||'(unnamed)')]||0)+1;
    if (x.group) groups[norm(x.group)]=(groups[norm(x.group)]||0)+1;
  }
  if (jsonOut) docs.push({ name:r.name, fy:r.fy ?? 2011, file:path.basename(f),
    receiptsTie:ties.receipts, bothTie:ties.receipts&&ties.disbursements,
    funds:t.map((x)=>({ fund:x.fund, group:x.group, receipts:x.receipts,
      disbursements:x.disbursements })) });
}
const pc=(a,b)=>b?((a/b)*100).toFixed(0)+'%':'—';
console.log(`\n=== FUND TREE — ${label} ===`);
console.log(`  gated readings       ${n}`);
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
// ⭐⭐ A SPANNING CAPTION IS A FUND *TYPE*, NOT A FUND NAME. Reported on its
// own so it can never be mistaken for part of a name again — which is exactly
// what "SPECIAL REVENUE ROAD" was.
const g=Object.entries(groups).sort((a,b)=>b[1]-a[1]);
console.log(`  documents with a GROUP header  ${grouped}  ${pc(grouped,built)}`);
for (const [k,v] of g.slice(0,10)) console.log(`   ${String(v).padStart(4)}  [group] ${k}`);
// ⚠⚠ THE DOCUMENTS THAT PRODUCED NO FIGURE, NAMED. Every percentage above is
// over GATED readings; this says what is outside that denominator, so the
// coverage claim cannot be read as a claim about the corpus.
const ng=Object.entries(notGated).sort((a,b)=>b[1]-a[1]);
if (ng.length || missing) {
  console.log(`\n  outside the gate — NOT measured above:`);
  for (const [k,v] of ng) console.log(`   ${String(v).padStart(4)}  ${k}`);
  if (missing) console.log(`   ${String(missing).padStart(4)}  NOT_FETCHED`);
}
if (jsonOut) { fs.writeFileSync(jsonOut, JSON.stringify(docs,null,1)); console.log(`\n  wrote ${docs.length} documents to ${jsonOut}`); }

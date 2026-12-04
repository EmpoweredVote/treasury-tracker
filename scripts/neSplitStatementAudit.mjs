#!/usr/bin/env node
/**
 * What is in the publish set that the document's own arithmetic CANNOT check?
 *
 * ⭐⭐ THE QUESTION THIS EXISTS TO ASK. Box Butte County FY2021 reached the gate
 * reporting a $6.4M county whose real total receipts were $10,899,308, and it
 * did so by passing `excessTies` and `netChangeTies` while the COLUMN check
 * could not run at all. A check that returns `null` is not a check that
 * passed, but a gate counting "nothing failed" treats them the same. That is
 * the second time a single gate has been blind here — `netChangeTies` was
 * structurally private-firm-only — so this asks directly rather than trusting
 * the gate.
 *
 * Two findings, and they are NOT the same size:
 *
 *   1. ⚠ MORE THAN ONE STATEMENT PAGE. Mostly a false alarm: the TABLE OF
 *      CONTENTS lists the statement's title, so it matches `findStatementPages`.
 *      `readAuditPdf` ALREADY reads every candidate, prefers one the document
 *      corroborates, and returns AMBIGUOUS when two corroborated pages
 *      disagree. Reported for visibility, not as a defect.
 *   2. ⛔ A GATED READING WHOSE COLUMNS CANNOT BE CHECKED. This is the real
 *      residue. It happens when the TOTAL COLUMN IS LEFTMOST — Pawnee County
 *      heads its statement `Total Governmental Funds | General | Road-Bridge |
 *      Special Road` — because `receiptColumnsTie` sums the columns to the
 *      total's LEFT, and there are none. The figure is not shown to be wrong;
 *      it rests on two checks instead of four or five, and nothing says so.
 *
 * ⚠ Reads cached PDFs and a cached results JSON. No network, no database,
 * and no expected value.
 *
 * Usage:  node scripts/neSplitStatementAudit.mjs --results <corpus.json>
 *                                                [--dir ne-apa-pdf]
 *                                                [--list <doclist.tsv>]
 *                                                [--skip-pages]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pdfToLayoutText, splitPages, findStatementPages }
  from './lib/neAuditStatement.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const RESULTS = arg('--results', null);
const SKIP_PAGES = process.argv.includes('--skip-pages');
if (!RESULTS) { console.error('--results <corpus.json> is required'); process.exit(2); }

/** The composite gate measured on FY2011/FY2010 — what we would publish. */
const gated = (r) => {
  const a = r?.arithmetic;
  if (!a || r.status !== 'OK') return false;
  return a.netChangeTies === true || (r.apaProduced && a.ranCount >= 5 && !a.anyFailed);
};

const rows = JSON.parse(fs.readFileSync(RESULTS, 'utf8'));
const inGate = rows.filter(gated);

// ── 2. the real residue, and it needs no PDF ────────────────────────────
const unchecked = inGate.filter((r) => r.arithmetic.receiptColumnsTie === null);
console.log(`\n═══ GATED READINGS WITH NO COLUMN CHECK ═══\n`);
console.log(`  in the gate                      ${inGate.length}`);
console.log(`  ⛔ columns could not be checked   ${unchecked.length}` +
  `  (${((unchecked.length / inGate.length) * 100).toFixed(1)}%)`);
const ran = {};
for (const r of inGate) ran[r.arithmetic.ranCount] = (ran[r.arithmetic.ranCount] || 0) + 1;
console.log(`  checks that actually ran:        ` +
  Object.entries(ran).sort().map(([k, v]) => `${k}→${v}`).join('  '));
console.log('');
for (const r of unchecked) {
  console.log(`   ⛔ ${(r.name + ' FY' + r.fy).padEnd(28)} ranCount ${r.arithmetic.ranCount}` +
    `   receipts $${(r.revenue / 100).toLocaleString('en-US')}`);
}
if (unchecked.length) {
  console.log(`\n  ⚠ These are NOT shown to be wrong. They rest on fewer checks than`);
  console.log(`    the other ${inGate.length - unchecked.length}, and the gate does not currently say so.`);
}

// ── 1. multi-candidate pages, for visibility ────────────────────────────
if (SKIP_PAGES) process.exit(0);
const byKey = new Map(rows.map((r) => [`${r.name}|${r.fy}`, r]));
const docs = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
let n = 0, multi = 0, multiGated = 0, done = 0;
const list = [];
for (const line of docs) {
  const [name, fy, url] = line.split('\t');
  const file = path.join(DIR, path.basename(url));
  if (!fs.existsSync(file)) continue;
  let pages;
  try { pages = splitPages(pdfToLayoutText(file)); } catch { continue; }
  const hits = findStatementPages(pages);
  if (!hits.length) continue;
  n++;
  if (hits.length > 1) {
    multi++;
    const r = byKey.get(`${name}|${fy}`);
    if (gated(r)) { multiGated++; list.push(`${name} FY${fy}  ${hits.length} candidates  ${r.status}`); }
  }
  if (++done % 200 === 0) console.error(`  …${done}/${docs.length}`);
}
console.log(`\n═══ MORE THAN ONE CANDIDATE STATEMENT PAGE ═══\n`);
console.log(`  documents with a statement       ${n}`);
console.log(`  more than one candidate page     ${multi}  (${((multi / n) * 100).toFixed(1)}%)`);
console.log(`  of those, inside the gate        ${multiGated}`);
console.log(`\n  ⚠ A second candidate is USUALLY THE TABLE OF CONTENTS, which lists`);
console.log(`    the statement's title. \`readAuditPdf\` reads every candidate, prefers`);
console.log(`    one the document corroborates, and returns AMBIGUOUS when two`);
console.log(`    corroborated pages disagree — so this is visibility, not a defect.`);
for (const s of list) console.log(`     ${s}`);

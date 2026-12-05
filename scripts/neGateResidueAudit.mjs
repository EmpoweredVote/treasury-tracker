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
 * Three findings, and they are NOT the same size:
 *
 *   1. ⛔ A GATED READING WHOSE COLUMNS CANNOT BE CROSS-FOOTED. Five of them,
 *      and the cause is NOT a misread: these counties print Total Governmental
 *      Funds as their FIRST column and show only their MAJOR funds beside it.
 *      Chris, 2026-12-04: **flag them, do not exclude them.** `readingFlags`
 *      now emits the caveat and `measureNeApaCorpus.mjs` stores it beside the
 *      figure, so this section should report flags, never surprises.
 *   2. ⛔ A GATED READING OFF A SCANNED PAGE. The born-digital gate counts
 *      CHARACTERS PER PAGE, and OCR output is dense text, so a scan with an
 *      OCR layer sails straight through it. Fifteen do. The scope is
 *      born-digital only, so this is the line nobody knew was being crossed.
 *   3. ⚠ MORE THAN ONE STATEMENT PAGE. Mostly a false alarm: the TABLE OF
 *      CONTENTS lists the statement's title, so it matches `findStatementPages`.
 *      `readAuditPdf` ALREADY reads every candidate, prefers one the document
 *      corroborates, and returns AMBIGUOUS when two corroborated pages
 *      disagree. Reported for visibility, not as a defect.
 *
 * ⚠ Reads cached PDFs and a cached results JSON. No network, no database,
 * and no expected value.
 *
 * Usage:  node scripts/neGateResidueAudit.mjs --results <corpus.json>
 *                                             [--dir ne-apa-pdf]
 *                                             [--list <doclist.tsv>]
 *                                             [--skip-scans] [--skip-pages]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pdfToLayoutText, splitPages, findStatementPages, readAuditPdf }
  from './lib/neAuditStatement.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const RESULTS = arg('--results', null);
const SKIP_PAGES = process.argv.includes('--skip-pages');
const SKIP_SCANS = process.argv.includes('--skip-scans');
if (!RESULTS) { console.error('--results <corpus.json> is required'); process.exit(2); }

/** The composite gate measured on FY2011/FY2010 — what we would publish. */
const gated = (r) => {
  const a = r?.arithmetic;
  if (!a || r.status !== 'OK') return false;
  return a.netChangeTies === true || (r.apaProduced && a.ranCount >= 5 && !a.anyFailed);
};

const rows = JSON.parse(fs.readFileSync(RESULTS, 'utf8'));
const inGate = rows.filter(gated);
const fileFor = (r) => path.join(DIR, path.basename(r.url));
const money = (c) => '$' + (c / 100).toLocaleString('en-US');

// ── 1. columns that cannot be cross-footed ──────────────────────────────
//
// ⚠ A results file written before `readingFlags` existed carries no `flags`,
// so re-read the document rather than reporting an empty list. ⛔ It MUST be
// re-read through `readAuditPdf` and not through the first candidate page:
// Pawnee FY2014's first candidate is its TABLE OF CONTENTS, and reading that
// one reports `no-row` — a flag describing a page the reading never used.
const unchecked = [];
for (const r of inGate) {
  if (Array.isArray(r.flags) && r.flags.length) { unchecked.push({ r, flags: r.flags }); continue; }
  if (Array.isArray(r.flags) || r.arithmetic.receiptColumnsTie !== null) continue;
  const f = fileFor(r);
  if (!fs.existsSync(f)) continue;
  const flags = readAuditPdf(f, { fiscalYear: r.fy }).flags ?? [];
  if (flags.length) unchecked.push({ r, flags });
}

console.log(`\n═══ GATED READINGS WHOSE COLUMNS CANNOT BE CROSS-FOOTED ═══\n`);
console.log(`  in the gate                      ${inGate.length}`);
console.log(`  ⛔ columns not cross-footed       ${unchecked.length}` +
  `  (${((unchecked.length / inGate.length) * 100).toFixed(1)}%)`);
const ran = {};
for (const r of inGate) ran[r.arithmetic.ranCount] = (ran[r.arithmetic.ranCount] || 0) + 1;
console.log(`  checks that actually ran:        ` +
  Object.entries(ran).sort().map(([k, v]) => `${k}→${v}`).join('  '));
console.log('');
for (const { r, flags } of unchecked) {
  for (const fl of flags) {
    console.log(`   ⛔ ${(r.name + ' FY' + r.fy).padEnd(28)} ${fl.code}  ${fl.reason}` +
      `   ran ${fl.checksThatRan}   receipts ${money(r.revenue)}`);
  }
}
if (unchecked.length) {
  console.log(`\n  ⚠ These are NOT shown to be wrong, and they are NOT excluded.`);
  console.log(`    Each carries the flag above, which must travel with the figure.`);
}

// ── 2. scanned statement pages ──────────────────────────────────────────
//
// ⛔⛔ THE BORN-DIGITAL GATE MEASURES CHARACTERS, AND OCR PRODUCES CHARACTERS.
// `readAuditPdf` calls a document a SCAN below 400 chars/page. A scan carrying
// an OCR text layer is far above that, so it is read as if it were typeset.
// `pdfimages -list` answers what the character count cannot: a full-page
// bilevel image IS a scan, whatever text sits on top of it.
//
// ⚠ A COUPLE OF SCANNED PAGES IS NORMAL — a signed opinion letter or an
// exhibit, inside an otherwise typeset report. The document is a scan when
// MOST of it is images, which is why this counts pages rather than asking
// "any".
const PDFIMAGES = process.env.NE_PDFIMAGES ?? path.join(
  process.env.LOCALAPPDATA ?? '', 'Microsoft/WinGet/Packages',
  'oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe',
  'poppler-25.07.0/Library/bin/pdfimages.exe');

/** Pages carrying a full-page raster, by number. */
export function scannedPages(file, bin = PDFIMAGES) {
  let txt;
  try {
    txt = execFileSync(bin, ['-list', file],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch { return null; }
  const pages = new Set();
  for (const line of txt.split(/\r?\n/).slice(2)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 9 || p[2] !== 'image') continue;
    // A full page at 150-400 dpi. A logo or a signature image is far smaller.
    if (Number(p[3]) >= 1000 && Number(p[4]) >= 1200) pages.add(Number(p[0]));
  }
  return pages.size;
}

if (!SKIP_SCANS && fs.existsSync(PDFIMAGES)) {
  const scans = [];
  let probed = 0;
  for (const r of inGate) {
    const f = fileFor(r);
    if (!fs.existsSync(f)) continue;
    probed++;
    const n = scannedPages(f);
    // ⚠ 10 pages, not "any": the 1-3 bucket is a signed letter in a typeset
    // report, and 245 of the gated documents are in it.
    if (n != null && n >= 10) scans.push({ r, n });
  }
  console.log(`\n═══ GATED READINGS OFF A SCANNED DOCUMENT ═══\n`);
  console.log(`  probed                           ${probed}`);
  console.log(`  ⛔ 10+ full-page rasters          ${scans.length}` +
    `  (${((scans.length / probed) * 100).toFixed(1)}%)`);
  console.log('');
  for (const { r, n } of scans.sort((a, b) => a.r.fy - b.r.fy)) {
    console.log(`   ⛔ ${(r.name + ' FY' + r.fy).padEnd(28)} ${String(n).padStart(3)} scanned pages` +
      `   ran ${r.arithmetic.ranCount}   colTie ${String(r.arithmetic.receiptColumnsTie).padEnd(5)}` +
      `   receipts ${money(r.revenue)}`);
  }
  console.log(`\n  ⚠ The stated scope is BORN-DIGITAL ONLY. These were read through an`);
  console.log(`    OCR text layer, which the chars-per-page gate cannot see.`);
} else if (!SKIP_SCANS) {
  console.log(`\n⚠ pdfimages not found at ${PDFIMAGES} — set NE_PDFIMAGES or pass --skip-scans.`);
}

// ── 3. multi-candidate pages, for visibility ────────────────────────────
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

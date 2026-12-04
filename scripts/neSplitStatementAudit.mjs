#!/usr/bin/env node
/**
 * How many county statements are SPLIT ACROSS TWO PAGES — and is any of them
 * in the set we would publish?
 *
 * ⛔⛔ A SPLIT STATEMENT IS THE MOST DANGEROUS SHAPE IN THIS CORPUS. Page one
 * carries some of the fund columns and NO grand total; the total lives on page
 * two with the rest. A reader that takes the first statement page reports one
 * fund column as the county, and page one is internally consistent, so
 * `excessTies` and `netChangeTies` BOTH PASS on it. Box Butte County FY2021
 * came back as a $6.4M county whose real total receipts are $10,899,308.
 *
 * ⭐ What catches it is the COLUMN check — the columns present do not account
 * for the figure read as the total. That is the second time a single gate has
 * been blind here (`netChangeTies` was silently private-firm-only), so this
 * script asks the question directly rather than trusting the gate.
 *
 * ⚠ Reads cached PDFs only. No network, no database. Takes no expected value.
 *
 * Usage:  node scripts/neSplitStatementAudit.mjs [--dir ne-apa-pdf]
 *                                                [--list <doclist.tsv>]
 *                                                [--results <corpus.json>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pdfToLayoutText, splitPages, findStatementPages }
  from './lib/neAuditStatement.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const RESULTS = arg('--results', null);

/** The composite gate measured on FY2011/FY2010 — what we would publish. */
const gated = (r) => {
  const a = r?.arithmetic;
  if (!a || r.status !== 'OK') return false;
  return a.netChangeTies === true || (r.apaProduced && a.ranCount >= 5 && !a.anyFailed);
};
const byKey = new Map();
if (RESULTS) {
  for (const r of JSON.parse(fs.readFileSync(RESULTS, 'utf8'))) byKey.set(`${r.name}|${r.fy}`, r);
}

const rows = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
let n = 0, split = 0, splitGated = 0, done = 0;
const offenders = [];
for (const line of rows) {
  const [name, fy, url] = line.split('\t');
  const file = path.join(DIR, path.basename(url));
  if (!fs.existsSync(file)) continue;
  let pages;
  try { pages = splitPages(pdfToLayoutText(file)); } catch { continue; }
  const hits = findStatementPages(pages);
  if (!hits.length) continue;
  n++;
  if (hits.length > 1) {
    split++;
    const r = byKey.get(`${name}|${fy}`);
    const g = gated(r);
    if (g) splitGated++;
    offenders.push({ name, fy: +fy, pages: hits.length, status: r?.status ?? '?', gated: g });
  }
  if (++done % 200 === 0) console.error(`  …${done}/${rows.length}`);
}

console.log(`\n═══ SPLIT STATEMENTS — ${n} documents with a statement page ═══\n`);
console.log(`  more than one statement page   ${split}  (${((split / n) * 100).toFixed(1)}%)`);
console.log(`  ⛔ of those, inside the gate    ${splitGated}`);
if (!RESULTS) console.log('  (pass --results <corpus.json> to test them against the gate)');
console.log('');
for (const o of offenders.sort((a, b) => Number(b.gated) - Number(a.gated) ||
  a.name.localeCompare(b.name) || a.fy - b.fy)) {
  console.log(`   ${o.gated ? '⛔ GATED' : '        '}  ${(o.name + ' FY' + o.fy).padEnd(28)}` +
    ` ${o.pages} pages   ${o.status}`);
}

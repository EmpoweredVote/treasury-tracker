#!/usr/bin/env node
/**
 * Measure READABILITY of the NE APA county audit corpus FY2012-FY2025.
 *
 * ⚠⚠ THIS MEASURES WHETHER A FIGURE COULD BE PRODUCED, NOT WHETHER IT IS
 * RIGHT. FY2012+ carries no published figures to compare against — that is the
 * whole reason this route exists. The ONLY year that can score correctness is
 * FY2011 (`validateNeApaExtraction.mjs`). Reading a status tally here as an
 * accuracy rate would be exactly the mistake the blind-extractor rule exists
 * to prevent.
 *
 * ⚠ Reads cached PDFs only. No network, no database.
 *
 * Usage:  node scripts/measureNeApaCorpus.mjs [--dir ne-apa-pdf] [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { readAuditPdf, PUBLISHED_SCOPE } from './lib/neAuditStatement.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const JSON_OUT = arg('--json', null);

const rows = [];
const lines = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
let done = 0;
for (const line of lines) {
  const [name, fy, url] = line.split('\t');
  const file = path.join(DIR, path.basename(url));
  if (!fs.existsSync(file)) { rows.push({ name, fy: +fy, status: 'NOT_FETCHED', url }); continue; }
  let r;
  try { r = readAuditPdf(file, { fiscalYear: +fy }); }
  catch (e) { r = { status: 'UNREADABLE', reason: String(e.message).slice(0, 80) }; }
  rows.push({
    name, fy: +fy, url,
    apaProduced: /APA_Reports/.test(url),
    status: r.status, reason: r.reason ?? null,
    // ⭐ The caveats that must travel with the figure. Stored beside it so a
    // loader reading this file cannot publish a flagged reading bare.
    flags: r.flags ?? [],
    // ⚠ The VERDICT as well as the flag: false means "looked, the statement
    // page is typeset" and null means "never looked". An empty `flags` array
    // cannot tell those apart, and that difference is the whole lesson here.
    statementPageScanned: r.statementPageScanned ?? null,
    // ⚠ Same three-way distinction as the line above, for the same reason:
    // `true` means a SECOND extractor read this page and agreed, `false` that
    // it disagreed, `null` that no second reading was taken. An absent
    // READERS_DISAGREE flag cannot tell the first case from the third.
    secondReaderAgreed: r.secondReaderAgreed ?? null,
    // ⭐⭐ THE BASIS THE AUDITOR DECLARED, in the database's own vocabulary.
    //
    // ⚠⚠ This row is built field by field rather than spread, which is the
    // right call — it is a stable file format, not a dump of whatever the
    // reader happens to return. The cost is that a NEW field on the verdict
    // reaches nothing until it is named HERE. `accountingBasis` was carried
    // correctly by the reader and absent from all 905 figure-yielding rows of
    // this file, which is wiring that looks finished and goes nowhere.
    //
    // ⚠ `declaredBasis` is the document's own wording and `basisDeclaredBy`
    // the family of words that decided it, kept beside the mapped value so a
    // verdict taken from a page CAPTION is never mistaken for one taken from
    // the auditor's opinion.
    accountingBasis: r.accountingBasis ?? null,
    declaredBasis: r.declaredBasis ?? null,
    basisDeclaredBy: r.basisDeclaredBy ?? null,
    statementPage: r.statementPage ?? null,
    pages: r.pages ?? null,
    arithmetic: r.arithmetic ?? null,
    revenue: r.revenue ?? null, disbursements: r.disbursements ?? null,
  });
  if (++done % 100 === 0) console.error(`  …${done}/${lines.length}`);
}

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(0)}%` : '—');
const produced = (r) => r.status === 'OK' || r.status === 'UNCORROBORATED';
const gated = (r) => r.arithmetic?.netChangeTies === true;

console.log(`\n═══ NE APA county corpus FY2012-FY2025 — ${rows.length} documents ═══`);
// ⭐ Printed from `PUBLISHED_SCOPE`, never paraphrased here. The previous
// scope sentence survived as a comment for as long as it did precisely
// because it was written down in several places and revised in none.
console.log('');
console.log(PUBLISHED_SCOPE.split('\n').map((l) => `  ${l}`.trimEnd()).join('\n'));
console.log('\n⚠ A FIGURE PRODUCED IS NOT A FIGURE VERIFIED. No FY2012+ answer exists.\n');
console.log('  year     n   produced     gate(netChangeTies)   SCAN   no stmt');
for (let fy = 2012; fy <= 2025; fy++) {
  const y = rows.filter((r) => r.fy === fy);
  const p = y.filter(produced), g = y.filter(gated);
  const sc = y.filter((r) => r.status === 'SCAN').length;
  // ⚠ GAAP_BASIS counts HERE. Those 38 documents used to read NO_STATEMENT
  // because their title did not match a cash form; they now refuse explicitly
  // on the basis their own auditor declares. Leaving them out would show this
  // column dropping by 38 with no rise in `produced` — a refusal dressed as
  // an improvement.
  const ns = y.filter((r) => r.status === 'NO_STATEMENT' || r.status === 'NO_TOTALS'
    || r.status === 'GAAP_BASIS').length;
  console.log(`  ${fy}  ${String(y.length).padStart(4)}   ${String(p.length).padStart(3)} ${pct(p.length, y.length).padStart(5)}` +
    `        ${String(g.length).padStart(3)} ${pct(g.length, y.length).padStart(5)}` +
    `        ${String(sc).padStart(4)}  ${String(ns).padStart(6)}`);
}
const all = rows, p = all.filter(produced), g = all.filter(gated);
console.log(`\n  TOTAL ${String(all.length).padStart(4)}   ${String(p.length).padStart(3)} ${pct(p.length, all.length).padStart(5)}` +
  `        ${String(g.length).padStart(3)} ${pct(g.length, all.length).padStart(5)}`);

console.log('\nStatus mix:');
const tally = all.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(v).padStart(5)}  ${pct(v, all.length).padStart(4)}  ${k}`);
}
const apa = all.filter((r) => r.apaProduced), firm = all.filter((r) => r.apaProduced === false);
console.log('\nBy producer — the gap that IS the work:');
console.log(`  APA's own reports:   ${apa.filter(produced).length}/${apa.length} produced (${pct(apa.filter(produced).length, apa.length)}),` +
  ` ${apa.filter(gated).length} gated`);
console.log(`  Private audit firms: ${firm.filter(produced).length}/${firm.length} produced (${pct(firm.filter(produced).length, firm.length)}),` +
  ` ${firm.filter(gated).length} gated`);

// ⭐⭐ FLAGGED, NOT EXCLUDED (Chris, 2026-12-04). A reading whose columns cannot
// be cross-footed stays in the set and carries its caveat. Printing the count
// here means the caveat cannot go quiet the way the `null` check did.
const flagged = all.filter((r) => r.flags?.length);
console.log('\nFlags carried by the figures (these are PUBLISHED, with the caveat):');
if (!flagged.length) console.log('  none');
const byCode = flagged.reduce((a, r) => {
  for (const f of r.flags) {
    const k = `${f.code}  ${f.reason}`;
    (a[k] ??= []).push(`${r.name.replace(' County', '')} FY${r.fy}`);
  }
  return a;
}, {});
for (const [k, where] of Object.entries(byCode).sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${String(where.length).padStart(5)}  ${k}`);
  // ⚠ SCAN_CHECK_UNAVAILABLE fires on EVERY reading when poppler's pdfimages
  // is missing, which is the point — but it must not bury the report.
  console.log(`         ${where.slice(0, 30).join(', ')}` +
    (where.length > 30 ? ` … and ${where.length - 30} more` : ''));
}

if (JSON_OUT) { fs.writeFileSync(JSON_OUT, JSON.stringify(rows, null, 2)); console.log(`\nFull results: ${JSON_OUT}`); }

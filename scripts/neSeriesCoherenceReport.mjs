#!/usr/bin/env node
/**
 * ⭐⭐ Ask each county's OWN HISTORY about each of its published years.
 *
 * ⚠⚠ THIS IS A REPORT AND NOTHING IT PRINTS IS A VERDICT. Hall County FY2025
 * publishes $100,344,029 against three prior years of $51-55M and that figure
 * is CORRECT — a Courthouse Project fund took in $42.2M, every other fund
 * matches FY2024 and the row cross-foots. The check exists to make somebody
 * LOOK, which is a different job from deciding.
 *
 * ⚠ Reads the JSON `measureNeApaCorpus.mjs --json` writes. No network, no
 * database, no PDFs — so it costs nothing to run after any sweep.
 *
 * Usage:  node scripts/neSeriesCoherenceReport.mjs <corpus.json>
 */
import fs from 'node:fs';
import { seriesCoherence, SERIES_LOW_RATIO, SERIES_SPREAD_MAX, SERIES_MIN_YEARS,
  SERIES_PAGE_DEVIATION } from './lib/neSeriesCoherence.mjs';
import { PUBLISHED_SCOPE } from './lib/neAuditStatement.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/neSeriesCoherenceReport.mjs <corpus.json>');
  process.exit(1);
}
const rows = JSON.parse(fs.readFileSync(file, 'utf8'));

// ⭐ A gated reading is one that produced a figure. The report is about what
// is PUBLISHED, so it says so rather than leaving the denominator implied.
const gated = rows.filter((r) => r.status === 'OK' || r.status === 'UNCORROBORATED');

console.log(`\n═══ SCOPE — what is published ═══\n`);
console.log(PUBLISHED_SCOPE.split('\n').map((l) => `  ${l}`.trimEnd()).join('\n'));

const { outliers, counties, pageMoves } = seriesCoherence(gated);

const d = (c) => (c == null ? '—' : `$${(c / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`);

console.log(`\n═══ A YEAR FAR BELOW ITS OWN COUNTY'S OTHER YEARS ═══\n`);
console.log(`  published county-years examined   ${gated.length}`);
console.log(`  ⭐ below ${SERIES_LOW_RATIO}x of the county's median   ${outliers.length}`);
console.log('');
console.log(`  ⚠ THE RULE ONLY LOOKS DOWN, and that is measured, not chosen. Over the`);
console.log(`    APA's own FY2001-FY2011 figures — 2,046 real county-years — the`);
console.log(`    smallest ratio ever observed is 0.489x and the largest is 6.422x.`);
console.log(`    A low cut at 0.45x flags NONE of them; a high cut at 2.0x would`);
console.log(`    flag FORTY-NINE correct county-years. A county can multiply its`);
console.log(`    revenue; it cannot run far below its own base operations.`);
console.log('');
if (!outliers.length) console.log('  (none)');
for (const o of outliers) {
  console.log(`   ${(o.name.replace(' County', '') + ' FY' + o.fy).padEnd(24)}` +
    `${o.quantity.padEnd(15)}${o.ratio.toFixed(2)}x   ${d(o.value).padStart(14)}` +
    `   county median ${d(o.median)}`);
}

const bad = counties.filter((c) => c.incoherent);
console.log(`\n═══ A COUNTY WHOSE YEARS CANNOT ALL BE RIGHT ═══\n`);
console.log(`  ⭐⭐ THIS SAYS NOTHING ABOUT WHICH YEAR IS WRONG, and that is the`);
console.log(`     honest claim. A leave-one-out median only works while MOST of a`);
console.log(`     county's years are right; where most are broken the median is`);
console.log(`     broken with them and the rule above sees nothing.`);
console.log('');
console.log(`  counties with ${SERIES_MIN_YEARS}+ published years   ${new Set(counties.map((c) => c.name)).size}`);
console.log(`  ⛔ series spanning more than ${SERIES_SPREAD_MAX}x   ${bad.length}`);
console.log('');
console.log(`  ⚠ The widest GENUINE series in the APA's own figures spans 7.15x —`);
console.log(`    and it is VALLEY COUNTY, the most volatile county in Nebraska.`);
console.log('');
if (!bad.length) console.log('  (none)');
for (const c of bad) {
  console.log(`   ${c.name.replace(' County', '').padEnd(18)}${c.quantity.padEnd(15)}` +
    `${(Number.isFinite(c.spread) ? c.spread.toFixed(1) + 'x' : 'a published 0').padStart(14)}` +
    `   ${d(c.min)} … ${d(c.max)}  over ${c.years} years`);
}

console.log(`\n═══ A STATEMENT THAT MOVED WITHIN ITS DOCUMENT ═══\n`);
console.log(`  ⭐ Webster County FY2017 is why this exists: its figure came off`);
console.log(`     PAGE 27 — a combining schedule for the General Fund, whose title`);
console.log(`     OCR had mangled — while every other Webster year reads page 10`);
console.log(`     or 11. The page number alone would have said something differed.`);
console.log('');
console.log(`  ⚠⚠ MEASURED over 767 published county-years: a county's statement`);
console.log(`     page is stable but NOT sharply so. 8.1% move by more than one`);
console.log(`     page and the largest BENIGN move is SEVEN — Nance, whose report`);
console.log(`     genuinely runs between pages 46 and 54. So the cut is ${SERIES_PAGE_DEVIATION}.`);
console.log('');
console.log(`  moved by more than ${SERIES_PAGE_DEVIATION} pages   ${pageMoves.length}`);
if (!pageMoves.length) {
  console.log(`\n  (none) — ⚠ AND THAT IS THE EXPECTED RESULT, not a clean bill of`);
  console.log(`  health. Webster FY2017 is now refused for its combining title, so`);
  console.log(`  this check has no catch to its name. It is a guard against the case`);
  console.log(`  recurring, and it is reported so nobody mistakes it for a detector.`);
}
for (const p of pageMoves) {
  console.log(`   ${(p.name.replace(' County', '') + ' FY' + p.fy).padEnd(24)}` +
    `page ${String(p.page).padStart(3)}   this county usually ${p.usual}   (${p.moved} away)`);
}
console.log('');

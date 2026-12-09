#!/usr/bin/env node
/**
 * Are two fund NAMES the same fund? Evidence, not intuition.
 *
 * ⭐⭐ THE QUESTION THIS ANSWERS IS A MERGE DECISION, AND A WRONG MERGE IS
 * INVISIBLE. Fusing two names that are really two funds silently doubles a
 * county's road spending; splitting one fund into two makes it appear to halve
 * and restart. Neither leaves a trace in any total, because the column figures
 * are unchanged either way — so the decision has to be argued from the
 * documents before anything is stored under a merged name.
 *
 * Three independent tests, all run per candidate pair:
 *
 *   1. ⭐ CO-OCCURRENCE. If one statement carries BOTH names as separate
 *      columns, they are two funds in that county and the merge is refused
 *      outright. This is the only test that can give a hard NO.
 *   2. ⭐ SUCCESSION. Within one county, do the names occupy the same slot in
 *      different years — A for a run of years, then B, never both? That is
 *      what a rename looks like.
 *   3. ⭐ CONTINUITY ACROSS THE SEAM. At the year the name changes, does the
 *      money carry over at a scale consistent with the surrounding years? A
 *      rename keeps the series going; two different funds do not.
 *
 * ⚠⚠ A NAME THAT DIFFERS ONLY BY A SPANNING CAPTION IS NOT A SECOND FUND.
 * `fundTree` reports a caption sitting over several columns as `group`, not as
 * part of the name, precisely because "Special Revenue Road" is the Road fund
 * with its TYPE glued on. This script reads that field and says so.
 *
 * ⚠ Reads the per-document JSON that `measureNeFundTree.mjs --json` writes.
 * No network, no database, no PDFs.
 *
 * Usage:  node scripts/neFundNameDiligence.mjs <fundtree.json> [<fundtree.json> …]
 *                                              [--pair "A|B"]
 */
import fs from 'node:fs';

const argv = process.argv.slice(2);
const pairAt = argv.indexOf('--pair');
const PAIRS = pairAt > -1
  ? [argv[pairAt + 1].split('|').map((s) => s.trim().toUpperCase())]
  : [['SPECIAL REVENUE ROAD', 'ROAD FUND'], ['GENERAL', 'GENERAL FUND'],
    ['ROAD', 'ROAD FUND'], ['INHERITANCE', 'INHERITANCE FUND'],
    ['INHERITANCE TAX', 'INHERITANCE TAX FUND'],
    ['NONMAJOR FUNDS', 'NONMAJOR GOVERNMENTAL FUNDS']];
const files = argv.filter((a, i) => pairAt < 0 || (i !== pairAt && i !== pairAt + 1));

const norm = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z ]/g, '')
  .replace(/\s+/g, ' ').trim();

/** Every corroborated document, as { county, fy, funds:[{name, group, receipts}] }. */
const docs = [];
for (const f of files) {
  for (const d of JSON.parse(fs.readFileSync(f, 'utf8'))) {
    // ⚠ Only documents whose columns reconstruct the printed total. A name
    // read off a statement that does not tie is a name off an unverified
    // reading, and it must not vote on a merge.
    if (!d.receiptsTie) continue;
    docs.push({ county: d.name, fy: d.fy,
      funds: d.funds.map((x) => ({ name: norm(x.fund), group: norm(x.group),
        receipts: x.receipts })) });
  }
}
docs.sort((a, b) => a.county.localeCompare(b.county) || a.fy - b.fy);
console.log(`\ncorroborated documents: ${docs.length}` +
  `  (${new Set(docs.map((d) => d.county)).size} counties, ` +
  `FY${Math.min(...docs.map((d) => d.fy))}-FY${Math.max(...docs.map((d) => d.fy))})`);

const money = (c) => (c == null ? '        —' : (c / 100).toLocaleString('en-US',
  { maximumFractionDigits: 0 }).padStart(11));

for (const [A, B] of PAIRS) {
  console.log(`\n${'='.repeat(72)}\n  "${A}"   vs   "${B}"\n${'='.repeat(72)}`);

  // ── 1. co-occurrence ──────────────────────────────────────────────────
  const both = docs.filter((d) =>
    d.funds.some((f) => f.name === A) && d.funds.some((f) => f.name === B));
  console.log(`\n  1. CO-OCCURRENCE — one statement carrying both as separate columns`);
  if (both.length) {
    console.log(`     ⛔ ${both.length} document(s). These are TWO FUNDS. Do not merge.`);
    for (const d of both.slice(0, 8)) console.log(`        ${d.county} FY${d.fy}`);
  } else {
    console.log(`     ✅ none — no county ever prints both in the same year`);
  }

  // ── 2. succession within a county ─────────────────────────────────────
  const byCounty = new Map();
  for (const d of docs) {
    const a = d.funds.find((f) => f.name === A);
    const b = d.funds.find((f) => f.name === B);
    if (!a && !b) continue;
    if (!byCounty.has(d.county)) byCounty.set(d.county, []);
    byCounty.get(d.county).push({ fy: d.fy, which: a ? 'A' : 'B',
      receipts: (a ?? b).receipts, group: (a ?? b).group });
  }
  const switchers = [];
  for (const [county, years] of byCounty) {
    years.sort((x, y) => x.fy - y.fy);
    const seen = new Set(years.map((y) => y.which));
    if (seen.size === 2) switchers.push([county, years]);
  }
  console.log(`\n  2. SUCCESSION — counties using each name, and those that switch`);
  console.log(`     counties with "${A}" only : ` +
    [...byCounty].filter(([, y]) => y.every((x) => x.which === 'A')).length);
  console.log(`     counties with "${B}" only : ` +
    [...byCounty].filter(([, y]) => y.every((x) => x.which === 'B')).length);
  console.log(`     counties that SWITCH      : ${switchers.length}`);

  // ── 3. continuity across the seam ─────────────────────────────────────
  console.log(`\n  3. CONTINUITY — the money at the year the name changes`);
  if (!switchers.length) {
    console.log('     (no county switches, so there is no seam to test)');
  }
  for (const [county, years] of switchers.slice(0, 10)) {
    console.log(`\n     ${county}`);
    let prev = null;
    for (const y of years) {
      const flip = prev && prev.which !== y.which;
      const ratio = flip && prev.receipts ? (y.receipts / prev.receipts) : null;
      console.log(`       FY${y.fy}  ${y.which === 'A' ? A : B}`.padEnd(46) +
        money(y.receipts) +
        (y.group ? `   [group ${y.group}]` : '') +
        (flip ? `   ⭐ NAME CHANGES HERE  ×${ratio?.toFixed(2)}` : ''));
      prev = y;
    }
  }
}

// ── What the spanning-caption field says about these names ──────────────
console.log(`\n${'='.repeat(72)}\n  SPANNING CAPTIONS — a fund TYPE read off the statement itself\n${'='.repeat(72)}`);
const byGroup = {};
for (const d of docs) for (const f of d.funds) {
  if (!f.group) continue;
  const k = `${f.group}  ▸  ${f.name || '(unnamed)'}`;
  byGroup[k] = (byGroup[k] || 0) + 1;
}
for (const [k, v] of Object.entries(byGroup).sort((a, b) => b[1] - a[1]).slice(0, 20)) {
  console.log(`   ${String(v).padStart(4)}  ${k}`);
}

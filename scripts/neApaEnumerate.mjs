#!/usr/bin/env node
/**
 * Enumerate the NE APA audit corpus for the years the query publishes NO
 * figures for (FY2012+), caching the raw export bytes exactly as served.
 *
 * ⚠⚠ WHY THIS CANNOT USE `parseExport`. That function runs
 * `assertYearHasFigures`, which REFUSES any year whose financial cells are all
 * '*' — and FY2012-FY2025 are exactly that (TRAP 3). The refusal is correct
 * for a LOADER and wrong for an ENUMERATOR: here the report link is the
 * payload and the suppressed figures are expected. So this walks the same
 * primitives (`assertNonEmptyExport` -> `assertTransposedLayout` ->
 * `readColumn`) and SKIPS only the figures assert. It must never be used to
 * load a figure, which is why it writes a doc list and nothing else.
 *
 * ⚠ TRAP 2 still applies: an empty export is HTTP 200 with 15 newlines, so
 * `assertNonEmptyExport` runs first and a zero-entity year is a FAILURE.
 *
 * Paced, resumable, read-only: a cached year is never re-fetched.
 *
 * Usage:  node scripts/neApaEnumerate.mjs [--subtype Counties] [--from 2012] [--to 2025] [--delay 4]
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  NE_APA_ENDPOINT, SCOPED_SUBTYPES, assertNonEmptyExport, assertTransposedLayout,
  readColumn, FIELD_LABELS,
} from './lib/neApaExport.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const SUBTYPE = arg('--subtype', 'Counties');
const FROM = Number(arg('--from', 2012));
const TO = Number(arg('--to', 2025));
const DELAY = Number(arg('--delay', 4)) * 1000;
const CACHE = path.join('cache', 'ne-apa');

if (!Object.prototype.hasOwnProperty.call(SCOPED_SUBTYPES, SUBTYPE)) {
  throw new Error(`"${SUBTYPE}" is not a scoped subtype — ⚠ a wrong one returns 200 and an EMPTY body.`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exportFor(fy) {
  const file = path.join(CACHE, `${SUBTYPE.replace(/ /g, '')}-${fy}.csv`);
  if (fs.existsSync(file)) return { text: fs.readFileSync(file, 'utf8'), cached: true };
  const res = await fetch(NE_APA_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ type: 'audit', csv: '1', year: String(fy), subtype: SUBTYPE }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for "${SUBTYPE}" FY${fy}`);
  const text = await res.text();
  assertNonEmptyExport(text, { subtype: SUBTYPE, fiscalYear: fy });
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(file, text);
  return { text, cached: false };
}

/** Columns without the figures assert. Report links only — never a figure. */
function columnsOf(text, fy) {
  const rows = assertNonEmptyExport(text, { subtype: SUBTYPE, fiscalYear: fy });
  assertTransposedLayout(rows, { subtype: SUBTYPE, fiscalYear: fy });
  const width = Math.max(...rows.slice(0, FIELD_LABELS.length).map((r) => r.length));
  const out = [];
  for (let c = 1; c < width; c++) { const r = readColumn(rows, c); if (r) out.push(r); }
  return out;
}

const main = async () => {
  const rows = [];
  console.log(`\n═══ NE APA "${SUBTYPE}" FY${FROM}-FY${TO} ═══\n`);
  console.log(`  year   entities   w/ report   suppressed   filing types`);
  for (let fy = FROM; fy <= TO; fy++) {
    const { text, cached } = await exportFor(fy);
    const cols = columnsOf(text, fy);
    const withUrl = cols.filter((e) => e.reportUrl);
    const suppressed = cols.filter((e) => e.totalRevenue == null).length;
    const types = [...new Set(cols.map((e) => e.filingType).filter(Boolean))].sort();
    console.log(`  ${fy}  ${String(cols.length).padStart(8)}   ${String(withUrl.length).padStart(9)}` +
      `   ${String(suppressed).padStart(10)}   ${types.join(', ')}${cached ? '' : '   (fetched)'}`);
    for (const e of withUrl) rows.push({ fy, name: e.name, filingType: e.filingType, url: e.reportUrl });
    if (!cached && fy < TO) await sleep(DELAY);
  }

  const out = path.join(CACHE, `doclist-${SUBTYPE.replace(/ /g, '')}-${FROM}-${TO}.tsv`);
  // ⚠⚠ THE HEADER ROW IS LOAD-BEARING. `fetchNeAuditPdfs.sh` reads the list
  // with `tail -n +2` to skip a header, so a list written WITHOUT one loses
  // its first document silently — the fetcher reports 1,301 of 1,301 and the
  // missing county looks like a county that was never in the corpus. Caught
  // before the first fetch; the column names must match `neApaDocList.mjs`.
  fs.writeFileSync(out,
    ['name\tfy\turl', ...rows.map((r) => `${r.name}\t${r.fy}\t${r.url}`)].join('\n') + '\n');
  const uniq = new Set(rows.map((r) => r.url));
  console.log(`\n  ${rows.length} entity-years carry a report; ${uniq.size} DISTINCT urls.`);
  if (uniq.size < rows.length) {
    console.log(`  ⚠ ${rows.length - uniq.size} entity-years SHARE a url with another year ` +
      `— a multi-year audit, which is one document answering TWO years.`);
  }
  console.log(`  -> ${out}`);
};
// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main();

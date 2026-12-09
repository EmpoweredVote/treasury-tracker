#!/usr/bin/env node
/**
 * What IS this fund? Read the county's own definition out of Note 1.
 *
 * ⭐⭐ THE QUESTION THIS ANSWERS. `neFundNameDiligence.mjs` can tell whether two
 * NAMES behave like one fund — co-occurrence, succession, continuity — but it
 * reads only the statement's column headings, so it can never say what either
 * fund IS. "ROAD FUND" and "SPECIAL ROAD FUND" look like a spelling variant and
 * are not: 17 counties print both side by side. The difference is written down,
 * in the audit itself, and nobody had read it.
 *
 *   PAWNEE COUNTY FY2014, NOTE 1(B):
 *     Road-Bridge Fund. This fund is used to account for costs associated
 *     with the repair and maintenance of roads and bridges.
 *     Special Road Fund. This fund is used to accumulate funds for future
 *     road and bridge projects.
 *
 * ⭐ ONE IS THE OPERATING FUND, THE OTHER IS A RESERVE. Pawnee's own
 * transfer schedule shows money moving BETWEEN them in both directions
 * ($250,000 to Special Road, $125,000 back) — two funds, not two names.
 *
 * ⚠⚠ THE DEFINITION IS PER COUNTY AND PER YEAR. Richardson calls its Road Fund
 * "primarily funded by State tax receipts"; Brown calls its "repair and
 * maintenance of the County roads and bridges"; Wheeler says "a special revenue
 * fund that accounts for receipts and disbursements for the maintenance,
 * construction, and improvements for the roads of the County." They are the
 * same KIND of fund, described three ways, and a merge rule has to survive all
 * three. Nothing here normalises anything — it reports what each county wrote.
 *
 * ⚠ Not every audit carries the note. Measured on a 21-document sample,
 * 10 do. A county with no note is reported as NO NOTE, never as "no funds".
 *
 * ⚠ Reads cached PDFs only. No network, no database, no AI, no expected value.
 *
 * Usage:  node scripts/neFundDescriptions.mjs [--dir ne-apa-pdf]
 *                                             [--list <doclist.tsv>]
 *                                             [--fund "SPECIAL ROAD"]
 *                                             [--county "Pawnee County"]
 *                                             [--json out.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pdfToLayoutText } from './lib/neAuditStatement.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const DIR = arg('--dir', 'ne-apa-pdf');
const LIST = arg('--list', path.join('cache', 'ne-apa', 'doclist-Counties-2012-2025.tsv'));
const FUND = (arg('--fund', null) ?? '').toUpperCase();
const COUNTY = arg('--county', null);
const JSON_OUT = arg('--json', null);

/**
 * Where the fund definitions begin.
 *
 * ⚠ FOUR WORDINGS, because the APA's own template changed and the private
 * firms each have their own. Missing one looks exactly like "this county does
 * not define its funds", so they are listed rather than generalised.
 */
const ANCHORS = [
  /reports the following (?:major )?governmental funds?\s*:/i,
  /reports the following major funds?\s*:/i,
  /following are (?:the )?(?:County'?s )?major (?:governmental )?funds?\s*:/i,
  /major (?:governmental )?funds? (?:of the County )?(?:are|include)\s*:/i,
  // The private-firm template: "The following funds are considered major
  // funds:" then "General Fund as previously described."
  /following funds? are considered major funds?\s*:/i,
  // Older template: fund TYPES rather than named funds, which still defines
  // what a Special Revenue fund is where a county's road fund is one.
  /following fund types are used by the County\s*:/i,
];

/** Where they end — the next note, or the non-major / fund-balance discussion. */
const STOP =
  /additional (?:non-?major )?(?:governmental )?fund types|designates fund balances|^NOTE\s+\d|Use of Estimates|also reports (?:custodial|fiduciary|agency)/i;

/**
 * A fund heading, in either printed shape.
 *
 *   `Road Fund. This fund is used to account for…`   (name and text on one line)
 *   `Road Fund`  /  `This fund is used to account…`  (name on its own line)
 *
 * ⚠ The trailing `Fund(s)` is required. Without it the first sentence of a
 * description — "This fund is used to accumulate…" — parses as a heading.
 *
 * ⚠⚠ AND THAT IS STILL NOT ENOUGH. Measured on the first full sweep, the rule
 * below also harvested `THE EMPHASIS IN FUND`, `THE FOLLOWING FUNDS`,
 * `RECEIPTS, DISBURSEMENTS, AND CHANGES IN FUND` and `THIS IS THE COUNTY'S
 * PRIMARY OPERATING FUND` as fund NAMES — prose that happens to run into the
 * word. `NOT_A_NAME` rejects the sentence openers.
 */
const NOT_A_NAME =
  /^(?:The|This|These|Those|It|Receipts|Disbursements|Statement|Combin|Notes|Changes|All|Such|Each)\b/i;
const HEADING = /^([A-Z][A-Za-z0-9&'’/,\-\s]{1,60}?\s[Ff]unds?)\s*[.:]?\s*(.*)$/;

const rows = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).slice(1).filter(Boolean)
  .map((l) => { const [name, fy, url] = l.split('\t'); return { name, fy: +fy, url }; })
  .filter((r) => !COUNTY || r.name === COUNTY);

/**
 * The fund definitions one document carries, or null if it carries none.
 *
 * ⚠ NOT exported. This module sweeps the corpus at import time, so importing
 * it from a test would run 1,300 PDFs through pdftotext. If this rule ever
 * needs a fixture test, move it to `scripts/lib/` first — the same reason
 * `neApaExport.mjs` carries no shebang.
 */
function fundDescriptions(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const start = lines.findIndex((l) => ANCHORS.some((a) => a.test(l)));
  if (start < 0) return null;
  const out = [];
  let current = null;
  for (const line of lines.slice(start + 1, start + 40)) {
    if (STOP.test(line)) break;
    if (!line) continue;
    // ⚠ A page break drops a running head and a page number into the middle of
    // the block. They are not headings and not description.
    if (/^[-–—\s]*\d+[-–—\s]*$/.test(line)) continue;
    if (/^[A-Z][A-Z\s,.']+$/.test(line) && !/FUNDS?$/i.test(line)) continue;
    const m = HEADING.exec(line);
    if (m && !NOT_A_NAME.test(m[1])) {
      current = { fund: m[1].replace(/\s+/g, ' ').trim(), text: m[2].trim() };
      out.push(current);
    } else if (current) {
      current.text = `${current.text} ${line}`.trim();
    }
  }
  return out.length ? out : null;
}

const docs = [];
let n = 0, withNote = 0, done = 0;
for (const r of rows) {
  const f = path.join(DIR, path.basename(r.url));
  if (!fs.existsSync(f)) continue;
  n++;
  let text; try { text = pdfToLayoutText(f); } catch { continue; }
  const funds = fundDescriptions(text);
  if (funds) withNote++;
  docs.push({ ...r, funds });
  if (++done % 100 === 0) console.error(`  …${done}/${rows.length}`);
}

console.log(`\n═══ FUND DEFINITIONS FROM THE AUDITS' OWN NOTE 1 ═══\n`);
console.log(`  documents read                   ${n}`);
console.log(`  carrying a fund-definition note  ${withNote}  (${((withNote / n) * 100).toFixed(0)}%)`);

if (FUND) {
  const hits = [];
  for (const d of docs) {
    for (const f of d.funds ?? []) {
      if (f.fund.toUpperCase().includes(FUND)) hits.push({ ...d, ...f });
    }
  }
  console.log(`\n═══ "${FUND}" — ${hits.length} definitions, ` +
    `${new Set(hits.map((h) => h.name)).size} counties ═══\n`);
  // ⭐ Group by the WORDS, so one county repeating itself for twelve years
  // counts once and a county that says something DIFFERENT stands out.
  const byText = new Map();
  for (const h of hits) {
    const key = `${h.fund}||${h.text.replace(/\s+/g, ' ').toLowerCase()}`;
    if (!byText.has(key)) byText.set(key, { fund: h.fund, text: h.text, where: [] });
    byText.get(key).where.push(`${h.name.replace(' County', '')} FY${h.fy}`);
  }
  for (const v of [...byText.values()].sort((a, b) => b.where.length - a.where.length)) {
    console.log(`  ▸ ${v.fund}   (${v.where.length} filings, ` +
      `${new Set(v.where.map((w) => w.split(' FY')[0])).size} counties)`);
    console.log(`      ${v.text || '(no text on the same line)'}`);
    console.log(`      ${v.where.slice(0, 8).join(', ')}${v.where.length > 8 ? ' …' : ''}\n`);
  }
} else {
  const tally = {};
  for (const d of docs) for (const f of d.funds ?? []) {
    const k = f.fund.toUpperCase();
    tally[k] = (tally[k] ?? 0) + 1;
  }
  const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  console.log(`  distinct fund names defined      ${sorted.length}\n`);
  for (const [k, v] of sorted.slice(0, 40)) console.log(`   ${String(v).padStart(4)}  ${k}`);
  console.log(`\n  ⚠ Pass --fund "<text>" to read the definitions themselves.`);
}

if (JSON_OUT) {
  fs.writeFileSync(JSON_OUT, JSON.stringify(docs, null, 1));
  console.log(`\nFull results: ${JSON_OUT}`);
}

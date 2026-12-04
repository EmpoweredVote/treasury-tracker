#!/usr/bin/env node
/**
 * Probe a state's local-government financial reporting page for a BULK FILE.
 *
 * The tool behind `scripts/data/statewideSourceRecon.mjs`. That file holds the
 * findings and the runbook; this one performs steps 2-4 of it so a re-probe is
 * mechanical rather than remembered.
 *
 * ⛔⛔ STEP 0 IS NOT IN HERE AND IS THE ONE THAT MATTERS MOST:
 *
 *     git grep -il <state> -- scripts && ls scripts/load*
 *
 * Wisconsin was written off from a web search while `scripts/loadWICMREB.js`
 * sat in this directory with the bulk URL in its header. ⭐ THE REPO IS A
 * BETTER WITNESS ABOUT A PUBLISHER THAN A SEARCH RESULT IS. Ask it first.
 *
 * ⚠ And do not GUESS a deep URL. A batch of ten guessed agency URLs returned
 * eight 404s and two 403s. Search for the page, then probe what you found.
 *
 * Usage:
 *   node scripts/probeStateSource.mjs --url <url> [--url <url> …]
 *   node scripts/probeStateSource.mjs --socrata data.ct.gov,data.nj.gov
 *   node scripts/probeStateSource.mjs --asset data.ct.gov/ej6f-y2wf
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DIR = mkdtempSync(join(tmpdir(), 'stateprobe-'));

/**
 * ⚠ curl, never node's fetch. #394 measured hosts that refuse node outright
 * while serving curl, so a node 403 is a fact about node. The browser UA and
 * Sec-Fetch headers are needed by several state sites that 403 a bare client.
 */
function get(url, file, extra = []) {
  try {
    const out = execFileSync('curl', [
      '-sSL', '--max-time', '45', '-o', file,
      '-w', '%{http_code}|%{content_type}|%{size_download}|%{url_effective}',
      '-A', 'Mozilla/5.0', '-H', 'Sec-Fetch-Mode: navigate', '-H', 'Sec-Fetch-Dest: document',
      ...extra, url,
    ], { encoding: 'utf8', timeout: 60000 });
    return out.trim().split('|');
  } catch (e) {
    return ['000', 'error', '0', String(e.message).slice(0, 70)];
  }
}

/** Bulk-file link shapes. Zero hits across an agency's own pages IS the finding. */
const BULK = /(?:href|src)="([^"]*\.(?:csv|xlsx?|zip|json|txt|accdb|mdb)(?:\?[^"]*)?)"/gi;

/**
 * ⚠⚠ ALSO LOOK IN THE JAVASCRIPT. Nebraska's query form renders as a viewer
 * and carries a hidden `csv` field its script sets before submitting — the
 * export is invisible in the rendered page and in the link greps above.
 */
const JS_EXPORT = /(csv|xlsx?|export|download)['"]?\s*[,).\]]|getElementById\(['"]csv['"]\)/i;

/** ⭐ What a file actually is. A themed 404 arrives as 200 text/html. */
function magic(file) {
  try {
    const b = readFileSync(file).subarray(0, 8);
    const hex = b.toString('hex');
    if (hex.startsWith('504b')) return 'PK — zip/xlsx ✅';
    if (hex.startsWith('d0cf11e0a1b11ae1')) return 'OLE — legacy .xls/.mdb ✅';
    if (b.toString('utf8').trimStart().toLowerCase().startsWith('<!doctype')) return 'HTML ⛔ not a file';
    if (hex.startsWith('25504446')) return 'PDF';
    return `unknown (${hex.slice(0, 16)})`;
  } catch { return 'unreadable'; }
}

async function probePages(urls) {
  for (const url of urls) {
    const file = join(DIR, `p${Math.random().toString(36).slice(2, 8)}.bin`);
    const [code, ctype, bytes, final] = get(url, file);
    let html = '';
    try { html = readFileSync(file, 'utf8'); } catch { /* binary */ }
    const links = [...new Set([...html.matchAll(BULK)].map((m) => m[1]))];
    console.log(`\n${code}  ${String(bytes).padStart(8)}B  ${String(ctype).split(';')[0]}  ${url}`);
    if (final && final !== url) console.log(`     ⚠ redirected to ${final}`);
    console.log(`     magic: ${magic(file)}`);
    console.log(`     bulk links: ${links.length}`);
    for (const l of links.slice(0, 6)) console.log(`        -> ${l.slice(0, 120)}`);
    if (!links.length && JS_EXPORT.test(html)) {
      console.log('     ⚠⚠ NO LINK, BUT THE PAGE SCRIPT MENTIONS AN EXPORT — read the JS (the Nebraska case).');
    }
    const title = /<title>([^<]*)<\/title>/i.exec(html);
    if (title) console.log(`     <title> ${title[1].trim().slice(0, 90)}`);
  }
}

/** ⭐⭐ A CATALOG HIT IS NOT A DATASET. Always report `type`. */
async function probeSocrata(domains) {
  const QUERIES = ['local government financial', 'municipal revenues expenditures',
    'city county annual financial report'];
  for (const domain of domains) {
    const seen = new Map();
    let reachable = false;
    for (const q of QUERIES) {
      const file = join(DIR, 'cat.json');
      get(`https://api.us.socrata.com/api/catalog/v1?domains=${domain}&q=${encodeURIComponent(q)}&limit=8`, file);
      try {
        const j = JSON.parse(readFileSync(file, 'utf8'));
        if (j.resultSetSize === undefined) continue;
        reachable = true;
        for (const r of (j.results || [])) {
          if (!/(financ|revenue|expenditure|budget|audit|fiscal)/i.test(r.resource.name)) continue;
          seen.set(r.resource.id, `${r.resource.type}|${r.resource.name.slice(0, 70)}`);
        }
      } catch { /* not a Socrata domain */ }
    }
    console.log(`${domain.padEnd(26)} ${reachable ? `${seen.size} candidate(s)` : 'NOT A SOCRATA DOMAIN'}`);
    for (const [id, label] of seen) console.log(`     ${id}  ${label}`);
  }
}

/** Confirm one asset is a real table: assetType, column count, row count. */
async function probeAsset(ref) {
  const [domain, id] = ref.split('/');
  const file = join(DIR, 'asset.json');
  get(`https://${domain}/api/views/${id}.json`, file);
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    const type = j.assetType || j.viewType || '(dataset)';
    console.log(`${ref}\n  name: ${j.name}\n  assetType: ${type}`);
    if (type === 'href') {
      console.log('  ⛔⛔ A BOOKMARK, NOT A DATASET — no rows, no SODA endpoint. (the Washington case)');
      return;
    }
    const cols = (j.columns || []).map((c) => c.fieldName);
    console.log(`  columns (${cols.length}): ${cols.join(', ').slice(0, 400)}`);
    const cnt = join(DIR, 'count.json');
    get(`https://${domain}/resource/${id}.json?$select=count(1)`, cnt);
    console.log(`  rows: ${readFileSync(cnt, 'utf8').trim().slice(0, 80)}`);
  } catch (e) { console.log(`  could not read asset: ${e.message}`); }
}

const args = process.argv.slice(2);
const pick = (flag) => args.reduce((acc, a, i) => (args[i - 1] === flag ? [...acc, a] : acc), []);
const urls = pick('--url');
const socrata = pick('--socrata').flatMap((s) => s.split(','));
const assets = pick('--asset');

if (!urls.length && !socrata.length && !assets.length) {
  console.error('Usage: --url <url>… | --socrata <domain,…> | --asset <domain>/<id>');
  process.exit(1);
}
if (socrata.length) await probeSocrata(socrata);
if (assets.length) for (const a of assets) await probeAsset(a);
if (urls.length) await probePages(urls);
writeFileSync(join(DIR, '.keep'), '');

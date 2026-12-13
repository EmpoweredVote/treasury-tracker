/**
 * Sweep the Nebraska APA's FY2012+ MUNICIPAL filings into a durable reading set.
 *
 * ⚠⚠ NO SHEBANG, DELIBERATELY. `tests/neMunicipalSweep.test.mjs` imports this
 * module, and Vite's shebang strip mangles a `#!` line in anything a test
 * pulls in — the invariant `tests/waSao.test.mjs` guards. Run it with
 * `node scripts/sweepNeMunicipalFy2012.mjs`, as the county sweep's own
 * commands do; nothing invokes either file directly.
 *
 * ⛔ That paragraph used to read "vitest tolerates a shebang in a file it does
 * not transform", which was wrong and shipped red: `tests/waSao.test.mjs`
 * caught it the moment this module gained a test. `sweepNeAuditFy2012.mjs`
 * still carries one only because nothing imports it.
 *
 * ── ⭐⭐⭐ THIS CORPUS HAS TWO HALVES THAT ARE NOT THE SAME DOCUMENT ────────
 *
 * Counties file one thing: an audit, 1,302 of them, 100% Filing Type "Audit".
 * Municipalities file TWO, and the split is almost even:
 *
 *     Audit    4,020 entity-years   an auditor's governmental-funds statement
 *     Waiver   3,375 entity-years   the APA's own pre-printed Exhibit A form
 *
 * ⛔⛔ THEY DO NOT SHARE A FUND SCOPE, AND THAT IS THE TRAP THIS FILE EXISTS TO
 * KEEP OPEN TO VIEW. The waiver form is titled "STATEMENT OF CASH RECEIPTS AND
 * DISBURSEMENTS - ALL FUNDS" and its columns include ENTERPRISE — water, sewer,
 * electric. A municipal audit publishes the same GOVERNMENTAL FUNDS statement a
 * county does. Charting the two as one series would mix an electric utility
 * into a general fund, silently, with every arithmetic check still passing.
 *
 * So the scope is carried PER ROW, not per family, and `scopeFor` is the one
 * place that decides it.
 *
 * ⚠⚠ THE FILING TYPE COMES FROM THE APA'S EXPORT, NOT FROM THE PDF. It is the
 * publisher's own label, read out of the cached `Filing Type` row. Guessing it
 * from the document would be a classifier nobody asked for, and getting it
 * wrong sends a waiver form to the statement reader — which answers NO_TOTALS,
 * a SILENT loss dressed as an unreadable document. That is precisely how 3,374
 * waiver filings measured 0% readable for a month: the figures were in plain
 * text the whole time, and only the anchor was wrong.
 *
 * ⚠ THE LOADER MUST NOT DEPEND ON THE I: DRIVE. As with the county sweep, this
 * reads 7,390 PDFs ONCE and writes a committed census; the loader reads that
 * file and never opens a PDF.
 *
 * ⛔ IT RECORDS WHAT THE DOCUMENTS SAY, NOT WHAT IS PUBLISHABLE. Every status is
 * kept, so the file is a census rather than a highlight reel.
 *
 * Usage:
 *   node scripts/sweepNeMunicipalFy2012.mjs --pdf-dir ne-apa-muni-pdf
 *   node scripts/sweepNeMunicipalFy2012.mjs --pdf-dir ne-apa-muni-pdf --fy 2013 --out /tmp/x.json
 *   node scripts/sweepNeMunicipalFy2012.mjs --pdf-dir ne-apa-muni-pdf --limit 200
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readAuditPdf, receiptLeaves, leavesTie, MUNICIPAL_TOTAL_FLOOR_CENTS,
  preferOcrCopy } from './lib/neAuditStatement.mjs';
import { readWaiverForm, WAIVER_FORM_SCOPE } from './lib/neWaiverForm.mjs';
import { balanceChain, applyChainCorroboration, chainSummary } from './lib/neBalanceChain.mjs';
import { applySeriesFlags, seriesSummary } from './lib/neSeriesCoherence.mjs';
import { parsePointerExport, POINTER_YEARS } from './lib/neApaExport.mjs';
import { localFileFor } from './lib/neAuditFy2012Export.mjs';

export const DEFAULT_OUT = 'scripts/data/neMunicipalFy2012Readings.json';
export const CACHE_DIR = 'cache/ne-apa';
export const SUBTYPE = 'Cities and Villages';

/**
 * ⭐ A municipal AUDIT is the county statement in a smaller government — the
 * same governmental-funds scope, read by the same module.
 */
export const MUNICIPAL_AUDIT_SCOPE = 'total_governmental';

/**
 * Which reader a filing type gets.
 *
 * ⛔⛔ NO DEFAULT BRANCH, DELIBERATELY. An unrecognised label must stop the
 * sweep rather than be read by whichever reader happens to be first: the APA
 * publishes at least one third kind ("Attestation Report" appears in a report
 * URL), and sending that to either reader would produce a figure nobody chose.
 *
 * ⭐⭐ EACH READER CARRIES ITS OWN OPTIONS, and for the audit reader that
 * includes the plausibility floor. `readAuditPdf` defaults `floorCents` to the
 * COUNTY floor, which is right for the corpus it was written against and wrong
 * for this one: $100,000 sits above 1,500 of the APA's own 5,837 published
 * municipal years. A sweep that says nothing gets a county's judgement of a
 * village, which is what the first run of this file did to 87 readings.
 */
export function readerFor(filingType) {
  if (filingType === 'Waiver') return { name: 'waiver', read: readWaiverForm, opts: {} };
  if (filingType === 'Audit') {
    return { name: 'audit', read: readAuditPdf, opts: { floorCents: MUNICIPAL_TOTAL_FLOOR_CENTS } };
  }
  throw new Error(
    `unknown filing type ${JSON.stringify(filingType)} — refusing to guess a reader. `
    + 'The APA publishes this label itself; a new value means the export changed.');
}

/** The fund scope that filing type publishes. See the header — they differ. */
export function scopeFor(filingType) {
  if (filingType === 'Waiver') return WAIVER_FORM_SCOPE;
  if (filingType === 'Audit') return MUNICIPAL_AUDIT_SCOPE;
  throw new Error(
    `unknown filing type ${JSON.stringify(filingType)} — refusing to name a fund scope.`);
}

/**
 * Normalise either reader's output into ONE census row.
 *
 * ⚠⚠ A WAIVER'S REVENUE IS ITS `Total Receipts`, FULL STOP. The county reader
 * adds `other financing` to receipts; the waiver form has no such section,
 * because line 21 sums lines 4 THROUGH 20 and the transfers are already INSIDE
 * the headline. Adding anything here would double-count them. `transfersIn` is
 * reported beside the figure instead, never netted out — see neWaiverForm.mjs.
 *
 * ⚠ A reading that produced no figure still becomes a row. The census accounts
 * for every document, not just the ones that worked.
 */
export function municipalRow(reading, pointer) {
  const base = {
    name: pointer.name,
    county: pointer.county ?? null,
    fy: pointer.fiscalYear,
    filingType: pointer.filingType,
    url: pointer.reportUrl ?? null,
    status: reading?.status ?? 'UNREADABLE',
    reason: reading?.reason ?? null,
  };
  if (reading?.receipts == null) return base;

  const isWaiver = pointer.filingType === 'Waiver';
  // The county reader already computes `revenue` (receipts + other financing)
  // and says HOW in `revenueBy`; the waiver form has only the one route.
  const revenue = isWaiver ? reading.receipts : (reading.revenue ?? null);
  return {
    ...base,
    // ⛔⛔ PER ROW. The two halves of this corpus do not share a scope.
    fundScope: reading.fundScope ?? scopeFor(pointer.filingType),
    scopeNote: reading.scopeNote ?? null,
    accountingBasis: reading.accountingBasis ?? null,
    declaredBasis: reading.declaredBasis ?? null,
    revenue,
    revenueBy: isWaiver
      ? 'the form\'s own Total Receipts (line 21), which already includes transfers in'
      : (reading.revenueBy ?? null),
    corroborated: reading.corroborated === true || reading.status === 'OK',
    receipts: reading.receipts ?? null,
    disbursements: reading.disbursements ?? null,
    otherFinancing: isWaiver ? null : (reading.otherFinancing ?? null),
    // ⚠ Inside `receipts`, not removed from it. Reported so a reader can see
    // how much of a village's headline is its own money moving between funds.
    transfersIn: isWaiver ? (reading.transfersIn ?? null) : null,
    beginning: reading.beginning ?? null,
    ending: reading.ending ?? null,
    // ⚠ Named `statementPage` for BOTH, so a loader handling the two families
    // never has to ask which it is holding. The waiver reader calls its own
    // `formPage`; this is the same claim about the same thing.
    statementPage: reading.statementPage ?? reading.formPage ?? null,
    statementPageScanned: reading.statementPageScanned ?? reading.formPageScanned ?? null,
    // ⚠ `?? null`, never `|| null`: `false` is a real answer here — "the
    // publisher produced this text layer" — and `||` would flatten it to
    // `null`, which claims nobody looked.
    textLayerMadeHere: reading.textLayerMadeHere ?? null,
    joinedPage: reading.joinedPage ?? null,
    tailPage: reading.tailPage ?? null,
    flags: (reading.flags ?? []).map((f) => (typeof f === 'string' ? f : f.code)),
    arithmetic: reading.arithmetic ?? null,
  };
}

/** Pointer rows for the municipal subtype, from the CACHED exports. */
export function pointerRows({ years = null, cacheDir = CACHE_DIR } = {}) {
  const want = years ?? Array.from(
    { length: POINTER_YEARS.last - POINTER_YEARS.first + 1 },
    (_, i) => POINTER_YEARS.first + i);
  const out = [];
  for (const fiscalYear of want) {
    const file = path.join(cacheDir, `${SUBTYPE.replace(/\s+/g, '')}-${fiscalYear}.csv`);
    if (!fs.existsSync(file)) {
      throw new Error(`Missing cached export ${file} — fetch it with loadNeApa.mjs first`);
    }
    const { entities } = parsePointerExport(fs.readFileSync(file, 'utf8'),
      { subtype: SUBTYPE, fiscalYear });
    for (const e of entities) out.push({ ...e, fiscalYear });
  }
  return out;
}

/** Read one document with the reader its filing type names. */
export function readOne(pdfPath, pointer) {
  const { read, opts } = readerFor(pointer.filingType);
  const r = read(pdfPath, { ...opts });
  const row = municipalRow(r, pointer);
  if (row.revenue == null || pointer.filingType !== 'Audit') return row;
  // ⚠ Leaves come from the very page the reader CHOSE — a tree measured off a
  // page other than the one that publishes is the defect that bit
  // measureNeFundTree.mjs. Only the audit half has a receipts breakdown; the
  // waiver form's lines 4-20 are a fixed schedule, not a county's own captions.
  const leaves = receiptLeaves(r.statementText, r.reading);
  return { ...row, receiptLeaves: leaves, leavesTie: leavesTie(leaves, r.reading?.receipts) };
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      'pdf-dir': { type: 'string', default: 'ne-apa-muni-pdf' },
      // ⭐⭐ Our own OCR output, and deliberately WITHOUT a default — see the
      // county sweep. The previous command line keeps producing the previous
      // census.
      'ocr-dir': { type: 'string' },
      out: { type: 'string', default: DEFAULT_OUT },
      fy: { type: 'string', multiple: true },
      limit: { type: 'string' },
    },
  });
  const dir = opts['pdf-dir'];
  const years = opts.fy?.length ? opts.fy.map(Number) : null;
  let pointers = pointerRows({ years });
  if (opts.limit) pointers = pointers.slice(0, Number(opts.limit));

  const index = new Map();
  for (const f of fs.readdirSync(dir)) index.set(f.toLowerCase(), f);

  // ⚠ A MISSING --ocr-dir IS FINE; A WRONG ONE IS NOT. A path that does not
  // exist would silently read every scan from the original and report a
  // census that looks like the OCR did nothing.
  const ocrDir = opts['ocr-dir'] ?? null;
  if (ocrDir && !fs.existsSync(ocrDir)) {
    console.error(`OCR directory "${ocrDir}" not found.`);
    process.exit(2);
  }
  if (ocrDir) {
    const n = fs.readdirSync(ocrDir).filter((f) => f.toLowerCase().endsWith('.pdf')).length;
    console.log(`  ⭐ preferring OUR OCR copies where they exist — ${n} file(s) in ${ocrDir}`);
  }

  const types = {};
  for (const p of pointers) types[p.filingType] = (types[p.filingType] ?? 0) + 1;
  console.log(`NE municipal sweep — "${SUBTYPE}", ${pointers.length} pointer row(s), `
    + `${index.size} file(s) in ${dir}`);
  console.log('filing types:', JSON.stringify(types));
  // ⛔ Refuse the whole run on an unknown label rather than discovering it 4,000
  // documents in. `readerFor` throws, and this makes it throw EARLY.
  for (const t of Object.keys(types)) readerFor(t);

  const rows = [];
  let missing = 0; let failed = 0;
  for (let i = 0; i < pointers.length; i += 1) {
    const p = pointers[i];
    if ((i + 1) % 100 === 0) console.error(`  ...${i + 1}/${pointers.length}`);
    const file = localFileFor(p.reportUrl, index);
    if (!file) {
      missing += 1;
      rows.push(municipalRow({ status: 'NOT_FETCHED', reason: 'no local copy of this document' }, p));
      continue;
    }
    try {
      rows.push({ ...readOne(preferOcrCopy(file, { pdfDir: dir, ocrDir }), p), file });
    } catch (err) {
      failed += 1;
      rows.push({
        ...municipalRow({ status: 'UNREADABLE', reason: String(err.message).slice(0, 160) }, p),
        file,
      });
    }
  }

  // ⭐ The cross-year witness. It applies to BOTH halves — a waiver form prints
  // a beginning and an ending balance on lines 3 and 24, so a village's closing
  // balance is testable against its own next filing exactly as a county's is.
  const chain = balanceChain(rows);
  const final = applyChainCorroboration(rows, { chain });

  // ⭐⭐⭐ THE CROSS-YEAR WITNESS, AND IT RUNS LAST ON PURPOSE.
  //
  // ⛔⛔ `seriesCoherence` existed and was correct for this whole arc, and
  // nothing ran it — so a reading that took ONE FUND'S COLUMN published
  // unmarked. The balance check inside the reader cannot see that shape: a
  // single-column reading takes its BALANCES from that column too, so the
  // document agrees with itself while disagreeing with the government. Only
  // the other years can tell.
  //
  // ⚠ AFTER the chain, because the chain promotes UNCORROBORATED rows to OK
  // and those newly published figures must be witnessed like any other. Run
  // before it and they would be invisible to this.
  //
  // ⚠⚠ IT FLAGS. It changes no status and no figure — Hall County FY2025 is a
  // TRUE reading this check marks, so a gate here would delete real data.
  // ⛔⛔⛔ KEYED ON THE FUND SCOPE AS WELL AS THE NAME, because THIS corpus
  // has two halves that do not publish the same quantity. A waiver form is
  // `all_funds` and includes the electric utility; a municipal audit is
  // `total_governmental` and does not. Mason City files six waiver years of
  // $156,901 to $2,129,688 and ONE audit year of $84,842 — pooled, that is a
  // 25x spread and the village is told its years cannot all be right. They
  // can: two of them are measuring different things.
  //
  // ⭐ `fundScope.areComparable` already requires EQUAL scopes. This is that
  // same rule, applied to a government's own history.
  //
  // ⚠ The county sweep passes no key and is right not to: counties publish
  // one scope, so the name alone IS the series there.
  const flagged = applySeriesFlags(final, { seriesKey: (r) => `${r.name}|${r.fundScope}` });
  const payload = {
    generatedAt: new Date().toISOString().slice(0, 10),
    subtype: SUBTYPE,
    window: { first: POINTER_YEARS.first, last: POINTER_YEARS.last },
    source: 'Nebraska Auditor of Public Accounts, per-entity filings linked from '
      + 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
    reader: 'scripts/lib/neWaiverForm.mjs (Waiver) + scripts/lib/neAuditStatement.mjs (Audit)',
    // ⛔⛔ Recorded so nobody has to re-derive it: the two halves differ.
    fundScopes: { Waiver: scopeFor('Waiver'), Audit: scopeFor('Audit') },
    documents: pointers.length,
    filingTypes: types,
    chain: chainSummary(chain),
    series: seriesSummary(flagged),
    rows: flagged,
  };
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(payload, null, 1)}\n`, 'utf8');

  const st = {};
  const byType = {};
  for (const r of final) {
    st[r.status] = (st[r.status] ?? 0) + 1;
    const k = `${r.filingType}/${r.status}`;
    byType[k] = (byType[k] ?? 0) + 1;
  }
  console.log(`\nwrote ${opts.out}`);
  console.log('status:', JSON.stringify(st, null, 1));
  console.log('by filing type:', JSON.stringify(byType, null, 1));
  console.log(`missing locally: ${missing} · unreadable: ${failed}`);
  console.log('chain:', JSON.stringify(chainSummary(chain)));
  console.log('series:', JSON.stringify(seriesSummary(flagged)));
}

const isMain = process.argv[1]
  && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) main().catch((e) => { console.error('Fatal:', e.message); process.exit(2); });

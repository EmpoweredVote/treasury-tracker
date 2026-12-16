/**
 * How a Nebraska APA figure got from a printed page into `treasury.budgets` —
 * the `transcription` axis, and the rules for deciding it.
 *
 * NO SHEBANG — a test imports this module, and a `#!` breaks `npm test` on
 * Windows (git rewrites to CRLF, Vite's shebang strip does not match `\r`).
 *
 * ── ⛔⛔⛔ WHY THIS EXISTS ──────────────────────────────────────────────────
 *
 * PR #484 put the scanned-source note in front of READERS: 2,166 banners, each
 * saying whether a machine of ours turned a picture into digits. It did nothing
 * for anything reading the API, which still could not tell an OCR'd figure from
 * one lifted out of a digital file. This axis is that same fact, on the row.
 *
 * The banner and this column are two statements about ONE document, so
 * `tests/neTranscription.test.mjs` asserts they agree document for document. If
 * they ever diverge, the page and the API are telling a reader two stories.
 *
 * ── ⚠⚠ THE FAILURE MODE IS A FALSE `born_digital` ─────────────────────────
 *
 * The cash and modified-cash censuses reject a GAAP filing BEFORE they open the
 * statement page: those rows carry a status and a reason, and no `flags`, no
 * `statementPage`, no `statementPageScanned`. Measured 2026-12-15: all 969
 * municipal and 41 county `GAAP_BASIS` rows are shaped this way.
 *
 * Reading "no scan flag" off such a row and writing `born_digital` would
 * publish a measurement nobody made. So the evidence test is NOT the absence of
 * a flag — it is `statementPageScanned` being DEFINED, which only happens once
 * the reader has actually looked at the page.
 *
 * ⭐ That is why the county GAAP census classifies NOTHING. It has no
 * `statementPageScanned` on any row, so its 31 entity-years (62 live rows) keep
 * `unknown`, which here means "we never looked" — the honest answer.
 */
import * as County from './neAuditFy2012Export.mjs';
import * as Municipal from './neMunicipalFy2012Export.mjs';
import { GAAP_READINGS_FILE as GAAP_COUNTY_FILE } from './neGaapCountySweep.mjs';
import { GAAP_READINGS_FILE as GAAP_MUNICIPAL_FILE } from './neGaapMunicipalSweep.mjs';
// ⚠ The FY2001-11 query route. Imported for its NAMES, not its loader: the
// strings are built here from the same constants `dataSourceFor` writes, so a
// renamed branch moves this rule with it instead of orphaning it silently.
import { DATA_SOURCE_NAMES as QUERY_ROUTE_FAMILIES } from './neApaExport.mjs';

/** ⚠ MUST equal the database CHECK constraint, value for value. */
export const TRANSCRIPTION = Object.freeze({
  /** The publisher's file carried real text; nothing was recognised. */
  BORN_DIGITAL: 'born_digital',
  /** The page is an image. Its text layer arrived inside the file. */
  SCAN_PUBLISHER_TEXT: 'scan_publisher_text',
  /** The page is an image. WE produced the characters, with local Tesseract. */
  SCAN_OUR_OCR: 'scan_our_ocr',
  /** The page is an image and who transcribed it is not established. */
  SCAN_TEXT_UNKNOWN: 'scan_text_unknown',
  /** Nobody looked. The column default, and never a classifier result. */
  UNKNOWN: 'unknown',
});

export const TRANSCRIPTION_VALUES = Object.freeze([
  TRANSCRIPTION.BORN_DIGITAL,
  TRANSCRIPTION.SCAN_PUBLISHER_TEXT,
  TRANSCRIPTION.SCAN_OUR_OCR,
  TRANSCRIPTION.SCAN_TEXT_UNKNOWN,
  TRANSCRIPTION.UNKNOWN,
]);

/**
 * The four censuses that between them account for every live NE APA row.
 *
 * ⚠ All four, not the two the banner reads. The GAAP filings are loaded by a
 * different reader, and leaving them out would have left 636 live rows looking
 * unmeasured when 574 of them were measured.
 */
export const CENSUS_SOURCES = Object.freeze([
  Object.freeze({ file: Municipal.READINGS_FILE, label: 'municipal cash/modified' }),
  Object.freeze({ file: County.READINGS_FILE, label: 'county cash/modified' }),
  Object.freeze({ file: GAAP_MUNICIPAL_FILE, label: 'municipal GAAP' }),
  Object.freeze({ file: GAAP_COUNTY_FILE, label: 'county GAAP' }),
]);

/**
 * The families whose rows are classified ONE DOCUMENT AT A TIME, by a census.
 *
 * ⚠ Declared here so the route rule below can be tested against it: no family
 * may ever appear in both. A page that was actually read must never have its
 * reading replaced by a sentence about the route it arrived on.
 */
export const NE_APA_DOCUMENT_FAMILIES = Object.freeze([
  ...Municipal.DATA_SOURCE_NAMES,
  ...County.DATA_SOURCE_NAMES,
]);

/**
 * ── ⭐⭐ THE SECOND KIND OF EVIDENCE: THE ROUTE, NOT THE PAGE ───────────────
 *
 * Everything above answers "what did the reader see on the page?". The APA's
 * FY2001-FY2011 figures have no page to see.
 *
 * `loadNeApa.mjs` parses a CSV the APA serves from its own Audit (Actual) Data
 * Query (`POST type=audit&csv=1&year=…`). `sourceUrlFor` then cites either the
 * report the query links for that entity-year or, when it links none, the query
 * page itself. ⚠⚠ THE CITATION DOES NOT CHANGE WHERE THE DIGITS CAME FROM:
 * in both cases the figure was parsed out of a CSV and no character was ever
 * recognised. That is precisely `born_digital` — "the publisher's file carried
 * real text; nothing was recognised".
 *
 * ⚠⚠ AND IT IS NOT THE "no flag means born_digital" MISTAKE THIS MODULE
 * FORBIDS. That mistake reads born_digital out of MISSING evidence about a page
 * nobody opened. This reads it out of a POSITIVE fact about how the loader
 * works, which is why it keys on `data_source` — as the other four axes do —
 * and not on a document.
 *
 * ⚠ WHAT A READER OF THESE 23,050 ROWS SHOULD KNOW. 2,702 of them cite a PDF
 * that NOBODY READ (2,020 /Audits_Filed/, 606 /Budgets_Filed/, 74
 * /APA_Reports/, 2 at the site root); the other 20,348 cite the query page,
 * which is not a document at all. So `born_digital` here describes the path OUR
 * figure took, and makes NO claim about whether the cited PDF is itself an
 * image. Measured 2026-12-16.
 *
 * ── ⭐ THE WHOLE ROUTE, NOT A HAND-KEPT LIST ───────────────────────────────
 *
 * Counties were decided first (2,046 rows), the municipal pair second (21,004),
 * both on this same argument (Chris, 2026-12-16). Rather than keep enumerating
 * them, this now derives from `DATA_SOURCE_NAMES` — "every data_source string
 * this loader can write" — because the claim is about the LOADER: every family
 * it writes was parsed from `fetchExport`'s CSV. That is true by construction,
 * not by anyone remembering to add a line.
 *
 * ⚠⚠ AND THAT IS WHY THE TEST ENUMERATES ALL FOUR BY NAME. If the loader ever
 * grows a fifth branch it would be swept in here silently; the test fails
 * instead, and a person decides whether the route argument really covers it.
 *
 * ⛔⛔ DO NOT "FIX" THIS BACK INTO AN EXPLICIT LIST. The derivation looks like
 * an oversight — it is the opposite. Both forms were put to Chris with that
 * exact risk spelled out, and the derived one was kept (2026-12-16): the
 * alternative is a list that goes stale silently, which is the failure this
 * module has already had twice on OTHER axes (accounting_basis in October,
 * transcription in December, each shipped to a column nothing served).
 * Recorded here because the next person to read this will reach for the list.
 */
export const QUERY_ROUTE_TRANSCRIPTION = Object.freeze(
  Object.fromEntries(QUERY_ROUTE_FAMILIES.map((f) => [f, TRANSCRIPTION.BORN_DIGITAL])));

/**
 * One `data_source` → what the ROUTE entitles us to say about every row on it.
 *
 * Returns `null` for a family nobody has decided, which is every family not
 * listed above. `null` is not `unknown`: it licenses no claim at all, so the
 * stamper leaves those rows exactly as it found them.
 *
 * @param {string|null|undefined} dataSource
 * @returns {string|null}
 */
export function transcriptionForFamily(dataSource) {
  if (typeof dataSource !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(QUERY_ROUTE_TRANSCRIPTION, dataSource)
    ? QUERY_ROUTE_TRANSCRIPTION[dataSource]
    : null;
}

/**
 * One census row → what we are entitled to say about its document.
 *
 * Returns `null` when the row carries no evidence either way. `null` is not
 * `unknown`: it means this row licenses no claim, so the stamper must leave the
 * live row exactly as it found it.
 *
 * @param {object|null} row
 * @returns {string|null}
 */
export function transcriptionFor(row) {
  // ⛔⛔ THE EVIDENCE TEST. Not `!flags.includes('READ_FROM_A_SCAN')` — a row the
  // reader never opened has no flags at all and would pass that test as
  // "born digital", which is a measurement we did not make.
  const scanned = row?.statementPageScanned;
  if (scanned === undefined || scanned === null) return null;
  if (scanned !== true) return TRANSCRIPTION.BORN_DIGITAL;

  const flags = row?.flags ?? [];
  if (flags.includes('TEXT_LAYER_MADE_BY_US')) return TRANSCRIPTION.SCAN_OUR_OCR;
  if (flags.includes('READ_FROM_A_SCAN')) return TRANSCRIPTION.SCAN_PUBLISHER_TEXT;
  // ⚠ No row in the corpus is shaped this way today. If one appears it must not
  // quietly become a claim about who did the reading.
  return TRANSCRIPTION.SCAN_TEXT_UNKNOWN;
}

/**
 * Every census → one map from document URL to the verdict on that document.
 *
 * ⚠⚠ THE JOIN KEY IS THE DOCUMENT, NOT THE ENTITY. `figureFlags` keys on an
 * entity NAME and renders nothing when the name is a character off (#484). A
 * `source_url` is the same string the loader wrote onto the row, so this join
 * cannot miss silently — and it was measured exact: 2,166 of 2,166 register
 * rows matched one live row apiece, 0 ambiguous, 0 unmatched.
 *
 * @param {{file: string, label?: string, census: {rows: object[]}}[]} censuses
 * @returns {Map<string, {value: string, from: string}>}
 */
export function buildUrlMap(censuses) {
  const map = new Map();
  for (const { file, label, census } of censuses) {
    const from = label ?? file;
    for (const row of census?.rows ?? []) {
      const url = row?.url;
      if (typeof url !== 'string' || url === '') continue;
      const value = transcriptionFor(row);
      if (value === null) continue;
      const seen = map.get(url);
      if (seen && seen.value !== value) {
        // ⚠ Two readings of one document that disagree is a finding, not a
        // tie to break. Picking one would make the axis depend on census order.
        throw new Error(`two censuses disagree about ${url}: `
          + `${seen.from} says ${seen.value}, ${from} says ${value}. `
          + 'Resolve the reading before stamping anything.');
      }
      if (!seen) map.set(url, { value, from });
    }
  }
  return map;
}

/**
 * Live rows + the map → the writes to make. Pure: no I/O, no mutation.
 *
 * ⚠ A row whose document is absent from the map is LEFT ALONE, never defaulted.
 * Silence about provenance is the honest output for a document nobody read.
 *
 * ⭐ TWO KINDS OF EVIDENCE, AND THE DOCUMENT IS THE STRONGER ONE. A row may be
 * classified by the census that read its page, or by the route its figures
 * arrived on (`routes`), or by neither. When BOTH speak and they DISAGREE this
 * throws: one row cannot carry two accounts of where its digits came from, and
 * resolving it by argument order would make the axis depend on call order.
 *
 * Measured 2026-12-16, both halves separately before either was written:
 * 0 of the 2,046 county and 0 of the 21,004 municipal query-route rows appear
 * in the 4,370-document census map, so today nothing has both. This guard is
 * for the day that stops being true.
 *
 * @param {{id: string, data_source?: string|null, source_url?: string|null,
 *          transcription?: string|null}[]} rows
 * @param {Map<string, {value: string, from: string}>} map
 * @param {Record<string, string>} [routes] data_source → value. Optional, so
 *   every existing caller keeps its exact behaviour.
 * @returns {{id: string, transcription: string, from: string}[]}
 */
export function planStamps(rows, map, routes = {}) {
  const out = [];
  for (const row of rows ?? []) {
    const url = row?.source_url;
    const hit = (typeof url === 'string' && url !== '') ? map.get(url) : undefined;

    const routeValue = Object.prototype.hasOwnProperty.call(routes, row?.data_source ?? '')
      ? routes[row.data_source]
      : null;

    if (hit && routeValue !== null && hit.value !== routeValue) {
      throw new Error(
        `row ${row.id} has two accounts that disagree: the document ${url} was read as `
        + `${hit.value} (${hit.from}), while its route ${JSON.stringify(row.data_source)} says `
        + `${routeValue}. Resolve which one describes this figure before stamping anything.`);
    }

    const decided = hit
      ? { value: hit.value, from: hit.from }
      : (routeValue !== null ? { value: routeValue, from: `route: ${row.data_source}` } : null);

    if (!decided) continue;
    if (row.transcription === decided.value) continue;
    out.push({ id: row.id, transcription: decided.value, from: decided.from });
  }
  return out;
}

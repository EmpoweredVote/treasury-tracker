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
 * @param {{id: string, source_url?: string|null, transcription?: string|null}[]} rows
 * @param {Map<string, {value: string, from: string}>} map
 * @returns {{id: string, transcription: string, from: string}[]}
 */
export function planStamps(rows, map) {
  const out = [];
  for (const row of rows ?? []) {
    const url = row?.source_url;
    if (typeof url !== 'string' || url === '') continue;
    const hit = map.get(url);
    if (!hit) continue;
    if (row.transcription === hit.value) continue;
    out.push({ id: row.id, transcription: hit.value, from: hit.from });
  }
  return out;
}

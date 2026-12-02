/**
 * Fetch the Iowa DOM **by-fund** datasets — families B (923/924) and C
 * (926/929) — and cache them for the loader and the gates.
 *
 * NO SHEBANG — kept importable; tests import the pure helpers.
 *
 * Usage:
 *   node scripts/fetchIaDomByFund.mjs                 # all four
 *   node scripts/fetchIaDomByFund.mjs --dataset 926   # one
 *
 * Design: docs/superpowers/specs/2026-12-01-iowa-dom-families-bc-design.md §5.3
 *
 * ── ⚠⚠ THE DOWNLOAD URL IS NOT THE CITATION ────────────────────────────────
 *
 * `https://idh-be.iowa.gov/api/v1/datasets/<id>/rows.csv` 303-redirects to a
 * SIGNED `storage.googleapis.com` URL carrying `X-Goog-Expires=21599` — six
 * hours. Rows are cited to the dataset's stable catalogue landing page, which
 * lives in `BY_FUND` and is NOT redeclared here: a landing URL that drifted
 * between fetcher and loader would stamp rows with a citation the fetch never
 * used.
 *
 * ⚠ These payloads are ~425-637 MB and multi-part. Family A's
 * `assertSingleCsvZip` refuses them correctly; this module accepts them.
 *
 * ⚠ The cache is `_acfr-work/ia-dom/` (a junction to `G:`), NOT
 * `_acfr-work/ia/`, which holds the Iowa STATE ACFR corpus.
 */

import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BY_FUND, BY_FUND_IDS } from './lib/iaDomByFund.mjs';
import { csvEntryNames } from './lib/iaDomZip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** ⭐ Derived from BY_FUND — one source of truth (pre-flight ruling T2/T5). */
export const DATASET_IDS_BY_FUND = BY_FUND_IDS;

/** ⭐ Also derived. Never a literal, never the download URL. */
export const LANDING_URL_BY_FUND = Object.freeze(
  Object.fromEntries(BY_FUND_IDS.map((id) => [id, BY_FUND[id].landingUrl])),
);

/** The publisher's whole-dataset catalogue, used for `lastUpdated`. */
export const CATALOG_URL = 'https://idh-be.iowa.gov/api/v1/datasets?limit=2000';

export const DEFAULT_DIR = path.join(ROOT, '_acfr-work/ia-dom');

/**
 * @param {number} id
 * @returns {string}
 * @throws {Error} when `id` is not a by-fund dataset
 */
export function downloadUrlByFund(id) {
  if (!BY_FUND[id]) {
    throw new Error(
      `Iowa DOM: ${id} is not a by-fund dataset (expected one of ${BY_FUND_IDS.join(', ')}). `
      + 'Datasets 925/928 are family A and fetch through scripts/fetchIowaDom.mjs.',
    );
  }
  return `https://idh-be.iowa.gov/api/v1/datasets/${id}/rows.csv`;
}

/**
 * Assert a downloaded payload is a ZIP holding at least one CSV, and name them.
 *
 * ⚠ Checked by MAGIC BYTES, never by the `.csv` path the endpoint serves them
 * under.
 *
 * @param {Buffer} buf
 * @returns {string[]} CSV entry names, in part order
 * @throws {Error}
 */
export function assertMultiPartCsvZip(buf) {
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(
      'Iowa DOM: payload is not a ZIP (missing PK\\x03\\x04 magic bytes). '
      + 'The endpoint serves application/zip under a .csv path; do not trust the extension.',
    );
  }
  const names = csvEntryNames(buf);
  if (names.length === 0) {
    throw new Error('Iowa DOM: the ZIP holds no CSV entry.');
  }
  return names;
}

/**
 * Download one dataset's ZIP to `<dir>/<id>.zip`.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {Promise<{zipPath: string, entries: string[]}>}
 */
export async function fetchByFundDataset(id, dir = DEFAULT_DIR) {
  const url = downloadUrlByFund(id);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Iowa DOM: HTTP ${res.status} from ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const entries = assertMultiPartCsvZip(buf);
  mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, `${id}.zip`);
  writeFileSync(zipPath, buf);
  return { zipPath, entries };
}

/**
 * Read the publisher's `lastUpdated` for a dataset and cache it.
 *
 * ⚠ `source_date` comes from this, never from `new Date()`, which would
 * re-date every row on every run.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {Promise<{lastUpdated: string, title: string, numRows: number}>}
 */
export async function fetchByFundMeta(id, dir = DEFAULT_DIR) {
  const res = await fetch(CATALOG_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Iowa DOM catalogue: HTTP ${res.status} from ${CATALOG_URL}`);
  const body = await res.json();
  const rows = Array.isArray(body) ? body : body.data;
  const entry = rows.find((r) => Number(r.id) === Number(id));
  if (!entry) throw new Error(`Iowa DOM: dataset ${id} is not in the catalogue`);
  if (!entry.lastUpdated) throw new Error(`Iowa DOM: dataset ${id} has no lastUpdated`);

  // ⚠⚠ BIND THE META TO THE BYTES IT SITS BESIDE. Writing the .zip first (see
  // main()) stops a NEW date landing on OLD bytes. It does nothing about the
  // mirror image — a good download followed by a failed or skipped catalogue
  // fetch leaves the PREVIOUS run's lastUpdated beside the NEW archive, and the
  // loader then stamps source_date from a meta that describes different bytes.
  // Recording the length is what lets `sourceDateForByFund` refuse.
  const zipPath = path.join(dir, `${id}.zip`);
  const zipBytes = existsSync(zipPath) ? statSync(zipPath).size : null;

  const meta = {
    lastUpdated: entry.lastUpdated, title: entry.title, numRows: entry.numRows, zipBytes,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

async function main() {
  const { values } = parseArgs({
    options: { dataset: { type: 'string' }, out: { type: 'string', default: DEFAULT_DIR } },
  });
  const wanted = values.dataset ? [Number(values.dataset)] : [...BY_FUND_IDS];

  for (const id of wanted) {
    // ⚠⚠ ORDER IS LOAD-BEARING. The ZIP lands FIRST, then the metadata. The
    // other way round, a failed download leaves the OLD <id>.zip beside a NEW
    // lastUpdated, and the next load stamps every row with a source_date the
    // publisher never asserted for those bytes — the "never substitute the
    // clock" rule defeated by sequencing rather than by a wrong call.
    const { zipPath, entries } = await fetchByFundDataset(id, values.out);
    const meta = await fetchByFundMeta(id, values.out);
    process.stdout.write(
      `${id} (${BY_FUND[id].title}): ${entries.length} part(s) -> ${zipPath}, `
      + `publisher lastUpdated ${meta.lastUpdated}, ${meta.numRows} rows\n`,
    );
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
}

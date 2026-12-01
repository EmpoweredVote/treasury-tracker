/**
 * Fetch the Iowa DOM city filing datasets (family A: 925 expenditures, 928
 * revenue) and cache them for the loader and the gates.
 *
 * NO SHEBANG — kept importable; tests import the pure helpers.
 *
 * Usage:
 *   node scripts/fetchIowaDom.mjs                    # both datasets
 *   node scripts/fetchIowaDom.mjs --dataset revenue  # one
 *
 * ── ⚠⚠ THE DOWNLOAD URL IS NOT THE CITATION ────────────────────────────────
 *
 * `https://idh-be.iowa.gov/api/v1/datasets/<id>/rows.csv` 303-redirects to a
 * SIGNED `storage.googleapis.com` URL carrying `X-Goog-Expires=21599` — six
 * hours. Citing it would ship rows whose source link is dead the same day; 227
 * rows once shipped a link that expired in 30 seconds. Rows are cited to
 * LANDING_URL, which is a stable HTML page (verified HTTP 200 on 2026-11-30).
 *
 * ⚠ The endpoint serves `application/zip` despite the `.csv` path, and has been
 * observed answering both with a 303 and with the bytes directly. Both are
 * handled, and the payload is checked by its MAGIC BYTES rather than trusted on
 * its extension.
 *
 * ⚠ The cache is `_acfr-work/ia-dom/`, NOT `_acfr-work/ia/` — that directory
 * already holds the Iowa STATE ACFR corpus (IA2002-IA2025 PDFs/text) from an
 * earlier load, and sharing it would put a routine cleanup one `rm` away from
 * destroying 24 years of fetched state filings.
 *
 * ⚠ `source_date` comes from the publisher's own `lastUpdated`, captured here
 * into `<id>.meta.json`. The loader must never substitute `new Date()`, which
 * would re-date every row on every run.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Publisher dataset ids, per TT dataset type. */
export const DATASET_IDS = Object.freeze({ operating: 925, revenue: 928 });

/** The stable, citable landing page for each dataset. NEVER the download URL. */
export const LANDING_URL = Object.freeze({
  operating: 'https://data.iowa.gov/catalog/dataset/925',
  revenue: 'https://data.iowa.gov/catalog/dataset/928',
});

/** The publisher's whole-dataset catalogue, used for `lastUpdated`. */
export const CATALOG_URL = 'https://idh-be.iowa.gov/api/v1/datasets?limit=2000';

export const DEFAULT_DIR = path.join(ROOT, '_acfr-work/ia-dom');

/** @param {number} id @returns {string} */
export function downloadUrl(id) {
  return `https://idh-be.iowa.gov/api/v1/datasets/${id}/rows.csv`;
}

/**
 * Assert a downloaded payload really is a ZIP holding exactly one CSV.
 *
 * @param {Buffer} buf
 * @returns {string} the single CSV entry's name
 * @throws {Error} when the payload is not a ZIP, or holds other than one CSV
 */
export function assertSingleCsvZip(buf) {
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(
      'Iowa DOM: payload is not a ZIP (missing PK\\x03\\x04 magic bytes). '
      + 'The endpoint serves application/zip under a .csv path; do not trust the extension.',
    );
  }
  const names = [];
  for (let i = 0; i + 4 <= buf.length; i += 1) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;      // central directory header
    const nameLen = buf.readUInt16LE(i + 28);
    names.push(buf.toString('utf8', i + 46, i + 46 + nameLen));
  }
  const csvs = names.filter((n) => n.toLowerCase().endsWith('.csv'));
  if (csvs.length !== 1) {
    throw new Error(
      `Iowa DOM: expected exactly one CSV in the ZIP, found ${csvs.length} (${names.join(', ')}). `
      + 'Family A reads a single file; a multi-part payload belongs to family B.',
    );
  }
  return csvs[0];
}

/**
 * Read the publisher's `lastUpdated` for a dataset and cache it.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {Promise<{lastUpdated: string}>}
 */
export async function fetchDatasetMeta(id, dir = DEFAULT_DIR) {
  const res = await fetch(CATALOG_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Iowa DOM catalogue: HTTP ${res.status} from ${CATALOG_URL}`);
  const body = await res.json();
  const rows = Array.isArray(body) ? body : body.data;
  const entry = rows.find((r) => Number(r.id) === Number(id));
  if (!entry) throw new Error(`Iowa DOM: dataset ${id} is not in the catalogue`);
  if (!entry.lastUpdated) throw new Error(`Iowa DOM: dataset ${id} has no lastUpdated`);

  const meta = { lastUpdated: entry.lastUpdated, title: entry.title, numRows: entry.numRows };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

/**
 * Download one dataset's ZIP to `<dir>/<id>.zip`.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {Promise<{zipPath: string, entry: string}>}
 */
export async function fetchDataset(id, dir = DEFAULT_DIR) {
  const res = await fetch(downloadUrl(id), { redirect: 'follow' });
  if (!res.ok) throw new Error(`Iowa DOM: HTTP ${res.status} from ${downloadUrl(id)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const entry = assertSingleCsvZip(buf);
  mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, `${id}.zip`);
  writeFileSync(zipPath, buf);
  return { zipPath, entry };
}

async function main() {
  const { values } = parseArgs({
    options: {
      dataset: { type: 'string' },
      out: { type: 'string', default: DEFAULT_DIR },
    },
  });
  const wanted = values.dataset ? [values.dataset] : Object.keys(DATASET_IDS);
  for (const dataset of wanted) {
    const id = DATASET_IDS[dataset];
    if (!id) throw new Error(`Iowa DOM: unknown dataset ${dataset}`);
    // ⚠⚠ ORDER IS LOAD-BEARING. The ZIP lands FIRST, then the metadata. The
    // other way round, a failed download leaves the OLD <id>.zip beside a NEW
    // lastUpdated, and the next load stamps every row with a source_date the
    // publisher never asserted for those bytes — the "never substitute the
    // clock" rule defeated by sequencing rather than by a wrong call.
    const { zipPath, entry } = await fetchDataset(id, values.out);
    const meta = await fetchDatasetMeta(id, values.out);
    process.stdout.write(
      `${dataset} (${id}): ${entry} -> ${zipPath}, publisher lastUpdated ${meta.lastUpdated}\n`,
    );
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  main().catch((err) => { process.stderr.write(`${err.message}\n`); process.exitCode = 1; });
}

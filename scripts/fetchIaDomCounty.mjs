/**
 * Fetch the Iowa DOM **county** datasets — 936, 937, 938, 939.
 *
 * NO SHEBANG — imported by tests.
 *
 * Usage:
 *   node scripts/fetchIaDomCounty.mjs                # all four
 *   node scripts/fetchIaDomCounty.mjs --dataset 936  # one
 *
 * Design: docs/superpowers/specs/2026-12-02-iowa-dom-counties-design.md
 *
 * ── ⚠⚠ THE CATALOGUE URL NEEDS ITS TRAILING SLASH ─────────────────────────
 *
 * `https://idh-be.iowa.gov/api/v1/datasets?limit=2000` **301-redirects** to the
 * same URL with a trailing slash. `fetch` follows redirects, but a client that
 * does not — curl without `-L`, most notably — reads **zero bytes while
 * reporting success**, which reads exactly like an empty catalogue rather than
 * like a redirect. Diagnosed 2026-12-02 after a 0-byte response was briefly
 * mistaken for a WAF block. The slash is in the constant so nothing has to
 * remember.
 *
 * ── ⚠ SINGLE-CSV, UNLIKE THE CITY BY-FUND ARCHIVES ────────────────────────
 *
 * Each county archive holds ONE csv (the city by-fund files ship 4-5 parts).
 * `assertSingleCsvZip` refuses a multi-part payload rather than silently
 * reading part one and losing the rest.
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COUNTY_IDS, COUNTY_DATASETS } from './lib/iaDomCounty.mjs';
import { csvEntryNames } from './lib/iaDomZip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** ⭐ Derived, never a second literal list. */
export const DATASET_IDS_COUNTY = Object.freeze([...COUNTY_IDS]);

/** ⭐ Also derived. Never a literal, never the download URL. */
export const LANDING_URL_COUNTY = Object.freeze(
  Object.fromEntries(COUNTY_IDS.map((id) => [id, COUNTY_DATASETS[id].landingUrl])),
);

/** ⚠ The trailing slash is load-bearing — see the header. */
export const CATALOG_URL = 'https://idh-be.iowa.gov/api/v1/datasets/?limit=2000';

export const DEFAULT_DIR = path.join(ROOT, '_acfr-work/ia-dom-county');

/**
 * @param {number} id
 * @returns {string}
 * @throws {Error} when `id` is not a county dataset
 */
export function downloadUrlCounty(id) {
  if (!COUNTY_DATASETS[id]) {
    throw new Error(
      `Iowa DOM: ${id} is not a county dataset (expected one of ${COUNTY_IDS.join(', ')}). `
      + 'Datasets 923/924/926/929 are the city by-fund families and fetch through '
      + 'scripts/fetchIaDomByFund.mjs.',
    );
  }
  return `https://idh-be.iowa.gov/api/v1/datasets/${id}/rows.csv`;
}

/**
 * Assert a downloaded payload is a ZIP holding EXACTLY ONE CSV, and name it.
 *
 * ⚠ Checked by MAGIC BYTES, never by the `.csv` path the endpoint serves them
 * under — the endpoint's own path says `rows.csv` while the body is a ZIP.
 *
 * @param {Buffer} buf
 * @returns {string[]} the single CSV entry name, in an array
 */
export function assertSingleCsvZip(buf) {
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(
      'Iowa DOM county: payload is not a ZIP (magic bytes). The endpoint may have '
      + 'served an error page with a 200.',
    );
  }
  const entries = csvEntryNames(buf);
  if (entries.length === 0) {
    throw new Error('Iowa DOM county: archive holds no CSV entry.');
  }
  if (entries.length > 1) {
    throw new Error(
      `Iowa DOM county: archive holds ${entries.length} CSV entries (${entries.join(', ')}). `
      + 'These datasets are single-part; reading only the first would silently drop the rest.',
    );
  }
  return entries;
}

/**
 * Download one dataset's ZIP to `<dir>/<id>.zip`.
 *
 * ⚠ The ZIP is written BEFORE the meta (see `main`), so a crash cannot leave a
 * NEW date describing OLD bytes.
 *
 * @param {number} id
 * @param {string} [dir]
 */
export async function fetchCountyDataset(id, dir = DEFAULT_DIR) {
  const url = downloadUrlCounty(id);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Iowa DOM county: HTTP ${res.status} from ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const entries = assertSingleCsvZip(buf);
  mkdirSync(dir, { recursive: true });
  const zipPath = path.join(dir, `${id}.zip`);
  writeFileSync(zipPath, buf);
  return { zipPath, entries, bytes: buf.length };
}

/**
 * Read the publisher's `lastUpdated` for a dataset and cache it beside the ZIP.
 *
 * ⚠ `source_date` comes from this, never from `new Date()`, which would re-date
 * every row on every run.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {Promise<{lastUpdated: string, title: string, numRows: number, zipBytes: number|null}>}
 */
export async function fetchCountyMeta(id, dir = DEFAULT_DIR) {
  const res = await fetch(CATALOG_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Iowa DOM catalogue: HTTP ${res.status} from ${CATALOG_URL}`);
  const body = await res.json();
  const rows = Array.isArray(body) ? body : (body.data ?? body.datasets ?? []);
  const entry = rows.find((r) => Number(r.id) === Number(id));
  if (!entry) throw new Error(`Iowa DOM county: dataset ${id} is not in the catalogue`);
  if (!entry.lastUpdated) throw new Error(`Iowa DOM county: dataset ${id} has no lastUpdated`);

  // ⚠⚠ BIND THE META TO THE BYTES IT SITS BESIDE. Writing the .zip first stops
  // a NEW date landing on OLD bytes. It does nothing about the mirror image — a
  // good download followed by a failed catalogue fetch leaves the PREVIOUS
  // run's lastUpdated beside the NEW archive. Recording the length is what lets
  // `sourceDateForCounty` refuse.
  const zipPath = path.join(dir, `${id}.zip`);
  const zipBytes = existsSync(zipPath) ? statSync(zipPath).size : null;

  const meta = {
    lastUpdated: entry.lastUpdated, title: entry.title, numRows: entry.numRows, zipBytes,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}

/**
 * The `source_date` for a dataset: the publisher's revision date, as YYYY-MM-DD.
 *
 * @param {number} id
 * @param {string} [dir]
 * @returns {string}
 * @throws {Error} when the meta is missing, dateless, or describes other bytes
 */
export function sourceDateForCounty(id, dir = DEFAULT_DIR) {
  const metaPath = path.join(dir, `${id}.meta.json`);
  if (!existsSync(metaPath)) {
    throw new Error(
      `Iowa DOM county: no ${id}.meta.json in ${dir}. Run scripts/fetchIaDomCounty.mjs — `
      + 'source_date must come from the publisher, never from the clock.',
    );
  }
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  if (!meta.lastUpdated) {
    throw new Error(`Iowa DOM county: ${id}.meta.json has no lastUpdated.`);
  }

  // A meta written before zipBytes existed is accepted; one that CLAIMS a size
  // and disagrees with the archive beside it is refused.
  if (meta.zipBytes != null) {
    const zipPath = path.join(dir, `${id}.zip`);
    const actual = existsSync(zipPath) ? statSync(zipPath).size : null;
    if (actual !== meta.zipBytes) {
      throw new Error(
        `Iowa DOM county: ${id}.meta.json records zipBytes=${meta.zipBytes} but ${id}.zip is `
        + `${actual} bytes. The date describes a different archive; re-fetch rather than `
        + 'stamping source_date from it.',
      );
    }
  }

  return String(meta.lastUpdated).slice(0, 10);
}

async function main() {
  const { values } = parseArgs({
    options: { dataset: { type: 'string' }, out: { type: 'string', default: DEFAULT_DIR } },
  });
  const wanted = values.dataset ? [Number(values.dataset)] : [...COUNTY_IDS];

  for (const id of wanted) {
    // ⚠ ZIP FIRST, meta second.
    const { zipPath, entries, bytes } = await fetchCountyDataset(id, values.out);
    const meta = await fetchCountyMeta(id, values.out);
    process.stdout.write(
      `${id}  ${bytes} bytes  ${entries[0]}  lastUpdated=${meta.lastUpdated}\n  -> ${zipPath}\n`,
    );
  }
}

if (process.argv[1]?.endsWith('fetchIaDomCounty.mjs')) main();

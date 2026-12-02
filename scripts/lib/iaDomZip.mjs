/**
 * Streaming reader for the Iowa DOM **multi-part** publisher ZIPs.
 *
 * NO SHEBANG — kept importable. A `#!` on any module a test imports breaks
 * `npm test` on Windows.
 *
 * Design: docs/superpowers/specs/2026-12-01-iowa-dom-families-bc-design.md §5.3
 *
 * ── ⚠⚠ WHY THIS EXISTS BESIDE `iaDom.mjs`'s `readZippedCsv` ────────────────
 *
 * Family A's reader asserts a ZIP holds exactly ONE CSV, and that assertion is
 * correct for datasets 925/928. The by-fund datasets are far larger and the
 * publisher splits them:
 *
 *   923 → 4 parts (425 MB)   926 → 5 parts (637 MB)
 *   924 → 5 parts (628 MB)   929 → 5 parts (581 MB)
 *
 * ⚠⚠ EVERY PART REPEATS THE HEADER ROW. Treating only the first part as having
 * one silently consumes a real data row from each later part — four lost rows
 * that no total would reveal, because the tree sums whatever it is given.
 *
 * ── ⚠⚠ ENTRY SIZES COME FROM THE CENTRAL DIRECTORY ─────────────────────────
 *
 * The publisher STREAMS these archives, so local file headers carry
 * 0xFFFFFFFF placeholders and the real sizes live in the central directory (or,
 * past 4 GB, in a ZIP64 extra field). Trusting the local header makes
 * `subarray` clamp SILENTLY to the end of the buffer, appending the archive's
 * own central directory and EOCD to the CSV to be parsed as rows.
 *
 * ⚠ The central directory is located through the EOCD record, never by scanning
 * the file for a 0x02014b50 signature. A scan can match those four bytes inside
 * entry data and desynchronise the walk.
 *
 * ⚠ Entries are read one at a time through a file descriptor rather than by
 * loading the archive. A 637 MB `readFileSync` plus its decoded string is close
 * to 1.5 GB of resident memory for no benefit; per-entry reads hold ~130 MB.
 */

import { openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const ZIP64_SENTINEL = 0xFFFFFFFF;

/** Largest EOCD record: 22 fixed bytes plus a comment of up to 65535. */
const EOCD_MAX = 22 + 0xFFFF;

/**
 * Read `length` bytes at `position`.
 *
 * @param {number} fd
 * @param {number} position
 * @param {number} length
 * @returns {Buffer}
 */
function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const n = readSync(fd, buf, read, length - read, position + read);
    if (n === 0) break;
    read += n;
  }
  if (read !== length) {
    throw new Error(
      `Iowa DOM ZIP: wanted ${length} bytes at ${position} but got ${read}. The archive is truncated.`,
    );
  }
  return buf;
}

/**
 * Locate and read the central directory via the EOCD record.
 *
 * @param {number} fd
 * @param {number} size
 * @returns {Buffer}
 */
function readCentralDirectory(fd, size) {
  const tailLen = Math.min(size, EOCD_MAX);
  const tail = readAt(fd, size - tailLen, tailLen);

  const eocd = findEocd(tail);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdOffset === ZIP64_SENTINEL || cdSize === ZIP64_SENTINEL) {
    throw new Error(
      'Iowa DOM ZIP: the archive uses a ZIP64 end of central directory. '
      + 'This reader cannot locate its entries; the publisher files are well under 4 GB.',
    );
  }
  return readAt(fd, cdOffset, cdSize);
}

/**
 * Walk the central directory, returning every `.csv` entry, in name order.
 *
 * @param {Buffer} cd
 * @returns {{name: string, method: number, compressedSize: number, localOffset: number}[]}
 */
function csvEntries(cd) {
  const out = [];
  let i = 0;
  while (i + 46 <= cd.length && cd.readUInt32LE(i) === SIG_CENTRAL) {
    const method = cd.readUInt16LE(i + 10);
    let compressedSize = cd.readUInt32LE(i + 20);
    const nameLen = cd.readUInt16LE(i + 28);
    const extraLen = cd.readUInt16LE(i + 30);
    const commentLen = cd.readUInt16LE(i + 32);
    let localOffset = cd.readUInt32LE(i + 42);
    const name = cd.toString('utf8', i + 46, i + 46 + nameLen);

    if (compressedSize === ZIP64_SENTINEL || localOffset === ZIP64_SENTINEL) {
      // The real values live in the ZIP64 extra field (tag 0x0001). Its members
      // appear in a FIXED order and only when their 32-bit slot is sentinelled,
      // so uncompressed size is read and discarded before compressed size.
      const extraStart = i + 46 + nameLen;
      const uncompressedSentinelled = cd.readUInt32LE(i + 24) === ZIP64_SENTINEL;
      let found = false;
      let p = extraStart;
      while (p + 4 <= extraStart + extraLen) {
        const tag = cd.readUInt16LE(p);
        const len = cd.readUInt16LE(p + 2);
        if (tag === 0x0001) {
          let q = p + 4;
          if (uncompressedSentinelled) q += 8;
          if (compressedSize === ZIP64_SENTINEL) { compressedSize = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (localOffset === ZIP64_SENTINEL) { localOffset = Number(cd.readBigUInt64LE(q)); }
          found = true;
          break;
        }
        p += 4 + len;
      }
      if (!found) {
        throw new Error(
          `Iowa DOM ZIP: entry "${name}" carries a ZIP64 size sentinel with no 0x0001 extra field, `
          + 'so this reader cannot size it. Reading it anyway would append the archive\'s own '
          + 'trailer to the CSV and parse it as rows.',
        );
      }
    }

    if (name.toLowerCase().endsWith('.csv')) {
      out.push({ name, method, compressedSize, localOffset });
    }
    i += 46 + nameLen + extraLen + commentLen;
  }
  // ⚠ Sorted by NAME, not by central-directory order. The parts are
  // `..._part_0001.csv` onward and must be read in that order.
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/**
 * Locate the EOCD record within a buffer that ends the archive.
 *
 * @param {Buffer} buf
 * @returns {number} offset of the EOCD signature
 * @throws {Error} when there is none
 */
function findEocd(buf) {
  for (let i = buf.length - 22; i >= 0; i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw new Error(
    'Iowa DOM ZIP: no end of central directory record — this payload is not a ZIP. '
    + 'The endpoint serves application/zip under a .csv path; do not trust the extension.',
  );
}

/**
 * List the CSV entry names in an in-memory archive, in part order.
 *
 * Shares the central-directory walk with the streaming path, so there is only
 * one ZIP parser in this repo to keep correct.
 *
 * @param {Buffer} buf  the whole archive
 * @returns {string[]}
 */
export function csvEntryNames(buf) {
  const eocd = findEocd(buf);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset === ZIP64_SENTINEL || cdSize === ZIP64_SENTINEL) {
    throw new Error('Iowa DOM ZIP: the archive uses a ZIP64 end of central directory.');
  }
  return csvEntries(buf.subarray(cdOffset, cdOffset + cdSize)).map((e) => e.name);
}

/**
 * Read one entry's bytes and decode them.
 *
 * @param {number} fd
 * @param {{method: number, compressedSize: number, localOffset: number, name: string}} entry
 * @returns {string}
 */
function entryText(fd, entry) {
  // The local header's NAME and EXTRA lengths may differ from the central
  // directory's, so the data offset is computed from the local header itself.
  const lh = readAt(fd, entry.localOffset, 30);
  if (lh.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Iowa DOM ZIP: no local header for "${entry.name}" at ${entry.localOffset}.`);
  }
  const nameLen = lh.readUInt16LE(26);
  const extraLen = lh.readUInt16LE(28);
  const raw = readAt(fd, entry.localOffset + 30 + nameLen + extraLen, entry.compressedSize);
  const text = entry.method === 0 ? raw.toString('utf8') : inflateRawSync(raw).toString('utf8');
  return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

/**
 * Parse CSV text into records, lazily.
 *
 * ⚠ A bare `split(',')` is wrong here: publisher city strings contain commas
 * inside quotes, which would shift every later column by one and file a city's
 * money under the wrong heading.
 *
 * @param {string} text
 * @returns {Generator<string[]>}
 */
export function* csvRecords(text) {
  let field = '';
  let record = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { record.push(field); field = ''; continue; }
    if (ch === '\r') continue;
    if (ch === '\n') { record.push(field); yield record; field = ''; record = []; continue; }
    field += ch;
  }
  // A trailing newline leaves nothing pending; anything else is a final record.
  if (field !== '' || record.length > 0) { record.push(field); yield record; }
}

/**
 * Stream every CSV part of a publisher ZIP, in name order.
 *
 * Each yielded part carries **its own header**, because every part repeats it.
 *
 * @param {string} zipPath
 * @returns {Generator<{name: string, header: string[], records: Generator<string[]>}>}
 */
export function* streamParts(zipPath) {
  const fd = openSync(zipPath, 'r');
  try {
    const { size } = fstatSync(fd);
    const entries = csvEntries(readCentralDirectory(fd, size));

    for (const entry of entries) {
      const records = csvRecords(entryText(fd, entry));
      const first = records.next();
      if (first.done) continue;              // an empty part has no header
      yield { name: entry.name, header: first.value, records };
    }
  } finally {
    // Runs on normal completion AND when a consumer abandons the generator.
    closeSync(fd);
  }
}

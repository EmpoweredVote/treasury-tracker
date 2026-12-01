import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { streamParts, csvRecords } from '../scripts/lib/iaDomZip.mjs';

/**
 * Build a STORED ZIP in memory, so the ZIP64 sentinel case can be constructed
 * exactly rather than hunted for in a real 637 MB publisher file.
 *
 * `sentinel: true` writes 0xFFFFFFFF as the central-directory compressed size
 * with NO 0x0001 extra field — the shape that makes a naive reader clamp
 * `subarray` to the end of the buffer and append the archive's own trailer to
 * the CSV.
 */
function storedZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(e.content, 'utf8');

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8);               // method: STORED
    lh.writeUInt32LE(data.length, 18);    // compressed size
    lh.writeUInt32LE(data.length, 22);    // uncompressed size
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);              // extra length
    locals.push(lh, name, data);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 10);              // method: STORED
    ch.writeUInt32LE(e.sentinel ? 0xFFFFFFFF : data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30);              // extra length
    ch.writeUInt16LE(0, 32);              // comment length
    ch.writeUInt32LE(offset, 42);         // local header offset
    centrals.push(ch, name);

    offset += 30 + name.length + data.length;
  }

  const localBuf = Buffer.concat(locals);
  const centralBuf = Buffer.concat(centrals);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localBuf.length, 16);

  return Buffer.concat([localBuf, centralBuf, eocd]);
}

/** Write a built ZIP to a temp file and return its path. */
function zipFile(entries) {
  const dir = mkdtempSync(path.join(tmpdir(), 'iadomzip-'));
  const p = path.join(dir, 'test.zip');
  writeFileSync(p, storedZip(entries));
  return p;
}

const readAll = (zipPath) => [...streamParts(zipPath)].map((part) => ({
  name: part.name,
  header: part.header,
  rows: [...part.records],
}));

describe('streamParts', () => {
  it('yields every CSV part, each with its own header', () => {
    // ⚠ The publisher splits 923/924/926/929 into 4-5 parts and EVERY part
    // repeats the header. Treating only part 1 as having one discards a real
    // data row from each later part.
    const zipPath = zipFile([
      { name: 'rows_part_0001.csv', content: 'fiscal_year,city_name\n2019,ADAIR\n2019,AMES\n' },
      { name: 'rows_part_0002.csv', content: 'fiscal_year,city_name\n2020,BOONE\n' },
    ]);

    const parts = readAll(zipPath);

    expect(parts).toHaveLength(2);
    expect(parts[0].name).toBe('rows_part_0001.csv');
    expect(parts[0].header).toEqual(['fiscal_year', 'city_name']);
    expect(parts[0].rows).toEqual([['2019', 'ADAIR'], ['2019', 'AMES']]);
    expect(parts[1].header).toEqual(['fiscal_year', 'city_name']);
    expect(parts[1].rows).toEqual([['2020', 'BOONE']]);
  });

  it('yields parts in name order regardless of central-directory order', () => {
    const zipPath = zipFile([
      { name: 'rows_part_0002.csv', content: 'a\n2\n' },
      { name: 'rows_part_0001.csv', content: 'a\n1\n' },
    ]);

    expect(readAll(zipPath).map((p) => p.name))
      .toEqual(['rows_part_0001.csv', 'rows_part_0002.csv']);
  });

  it('parses quoted fields containing commas', () => {
    // A publisher city string with an embedded comma shifts every later column
    // by one under a bare split(','), filing money under the wrong heading.
    const zipPath = zipFile([{
      name: 'p.csv',
      content: 'city_name,fund,value\n"CEDAR RAPIDS, CITY OF",General Fund,100\n',
    }]);

    expect(readAll(zipPath)[0].rows)
      .toEqual([['CEDAR RAPIDS, CITY OF', 'General Fund', '100']]);
  });

  it('strips a byte-order mark from each part', () => {
    // A BOM left on part 2 makes its first header cell unmatchable, so every
    // column index for that part resolves to -1.
    const zipPath = zipFile([
      { name: 'p1.csv', content: '﻿fiscal_year,value\n2019,1\n' },
      { name: 'p2.csv', content: '﻿fiscal_year,value\n2020,2\n' },
    ]);

    for (const part of readAll(zipPath)) {
      expect(part.header[0]).toBe('fiscal_year');
    }
  });

  it('ignores non-CSV entries', () => {
    const zipPath = zipFile([
      { name: 'readme.txt', content: 'not data' },
      { name: 'p.csv', content: 'a\n1\n' },
    ]);

    expect(readAll(zipPath).map((p) => p.name)).toEqual(['p.csv']);
  });

  it('THROWS when a CSV entry cannot be sized', () => {
    // ZIP64 sentinel with no 0x0001 extra field. Reading it anyway makes
    // subarray clamp silently to the end of the buffer, appending the
    // archive's own central directory and EOCD to the CSV as rows.
    const zipPath = zipFile([{ name: 'p.csv', content: 'a\n1\n', sentinel: true }]);

    expect(() => readAll(zipPath)).toThrow(/ZIP64|cannot size/i);
  });

  it('THROWS when the payload is not a ZIP', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'iadomzip-'));
    const p = path.join(dir, 'notazip.zip');
    writeFileSync(p, Buffer.from('fiscal_year,value\n2019,1\n', 'utf8'));

    expect(() => readAll(p)).toThrow(/not a ZIP|end of central directory/i);
  });
});

describe('csvRecords', () => {
  it('unescapes doubled quotes inside a quoted field', () => {
    expect([...csvRecords('a\n"say ""hi"" now"\n')])
      .toEqual([['a'], ['say "hi" now']]);
  });

  it('does not emit a trailing empty record for a final newline', () => {
    expect([...csvRecords('a,b\n1,2\n')]).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('keeps an empty trailing field', () => {
    // A blank money cell is the publisher's "no money" in several vintages;
    // dropping the field would shift nothing but lose the column's presence.
    expect([...csvRecords('a,b\n1,\n')]).toEqual([['a', 'b'], ['1', '']]);
  });
});

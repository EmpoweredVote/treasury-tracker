/**
 * Build STORED ZIPs in memory for tests.
 *
 * NO SHEBANG, and not a `.test.mjs` file, so vitest does not collect it.
 *
 * The publisher's by-fund archives are multi-part and STORED, and the ZIP64
 * sentinel case cannot be found in a real file on demand — it has to be
 * constructed. Shared by tests/iaDomZip.test.mjs and tests/iaDomByFundFetch.test.mjs.
 */

/**
 * @param {{name: string, content: string, sentinel?: boolean}[]} entries
 * @returns {Buffer} a complete ZIP: local headers, central directory, EOCD
 */
export function storedZip(entries) {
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
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, name, data);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 10);              // method: STORED
    // `sentinel` writes the ZIP64 marker with NO 0x0001 extra field — the
    // shape that makes a naive reader clamp and append the archive's trailer.
    ch.writeUInt32LE(e.sentinel ? 0xFFFFFFFF : data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt32LE(offset, 42);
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

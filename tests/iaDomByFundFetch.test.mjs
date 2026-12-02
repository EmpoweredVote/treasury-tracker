import { describe, it, expect } from 'vitest';
import { BY_FUND, BY_FUND_IDS } from '../scripts/lib/iaDomByFund.mjs';
import {
  DATASET_IDS_BY_FUND, LANDING_URL_BY_FUND, downloadUrlByFund, assertMultiPartCsvZip,
  fetchByFundMeta,
} from '../scripts/fetchIaDomByFund.mjs';
import { mkdtempSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { storedZip } from './helpers/storedZip.mjs';

describe('provenance constants', () => {
  it('derives its dataset ids from BY_FUND rather than redeclaring them', () => {
    // Pre-flight ruling T2/T5: one source of truth. A second list drifts.
    expect(DATASET_IDS_BY_FUND).toEqual(BY_FUND_IDS);
  });

  it('derives its landing URLs from BY_FUND', () => {
    for (const id of BY_FUND_IDS) {
      expect(LANDING_URL_BY_FUND[id]).toBe(BY_FUND[id].landingUrl);
    }
  });

  it('cites the catalogue landing page, never the download URL', () => {
    // The download endpoint 303-redirects to a signed storage.googleapis.com
    // URL carrying X-Goog-Expires=21599 — six hours. 227 rows once shipped a
    // link that was dead in 30 seconds.
    for (const id of BY_FUND_IDS) {
      expect(LANDING_URL_BY_FUND[id]).toBe(`https://data.iowa.gov/catalog/dataset/${id}`);
      expect(downloadUrlByFund(id)).not.toBe(LANDING_URL_BY_FUND[id]);
      expect(downloadUrlByFund(id)).toMatch(/idh-be\.iowa\.gov.*rows\.csv$/);
    }
  });

  it('THROWS on a dataset id that is not a by-fund dataset', () => {
    expect(() => downloadUrlByFund(925)).toThrow(/925/);
  });
});

describe('assertMultiPartCsvZip', () => {
  it('accepts a multi-part payload and returns every CSV entry name', () => {
    // Family A's assertSingleCsvZip refuses these by design; 923 ships 4 parts
    // and 924/926/929 ship 5.
    const buf = storedZip([
      { name: 'rows_part_0001.csv', content: 'a\n1\n' },
      { name: 'rows_part_0002.csv', content: 'a\n2\n' },
      { name: 'rows_part_0003.csv', content: 'a\n3\n' },
    ]);

    expect(assertMultiPartCsvZip(buf))
      .toEqual(['rows_part_0001.csv', 'rows_part_0002.csv', 'rows_part_0003.csv']);
  });

  it('accepts a single-part payload', () => {
    // Nothing guarantees the publisher keeps splitting a given dataset.
    const buf = storedZip([{ name: 'rows.csv', content: 'a\n1\n' }]);
    expect(assertMultiPartCsvZip(buf)).toEqual(['rows.csv']);
  });

  it('THROWS when the payload is not a ZIP', () => {
    // The endpoint serves application/zip under a .csv path; the extension is
    // not evidence, the magic bytes are.
    expect(() => assertMultiPartCsvZip(Buffer.from('fiscal_year,value\n2019,1\n')))
      .toThrow(/not a ZIP/i);
  });

  it('THROWS when the ZIP holds no CSV at all', () => {
    const buf = storedZip([{ name: 'readme.txt', content: 'nothing here' }]);
    expect(() => assertMultiPartCsvZip(buf)).toThrow(/no CSV/i);
  });

  it('returns entry names in part order', () => {
    const buf = storedZip([
      { name: 'rows_part_0002.csv', content: 'a\n2\n' },
      { name: 'rows_part_0001.csv', content: 'a\n1\n' },
    ]);

    expect(assertMultiPartCsvZip(buf)).toEqual(['rows_part_0001.csv', 'rows_part_0002.csv']);
  });
});

/**
 * ⚠⚠ THE META MUST DESCRIBE THE BYTES IT WAS WRITTEN BESIDE. The fetcher writes
 * the .zip BEFORE the .meta.json so a crash cannot leave a NEW date on OLD
 * bytes. Nothing protected the mirror image: a successful download followed by a
 * failed or skipped catalogue fetch leaves the PREVIOUS run's lastUpdated beside
 * the NEW archive, and every row is stamped a source_date the publisher never
 * gave those bytes. Recording the archive's length lets the loader refuse.
 */
describe('fetchByFundMeta records the archive it describes', () => {
  it('writes zipBytes matching the .zip on disk', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'iadommeta-'));
    const zip = storedZip([{ name: 'rows_part_0001.csv', content: 'a\n1\n' }]);
    writeFileSync(path.join(dir, '926.zip'), zip);

    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => [{ id: 926, lastUpdated: '2026-08-04T13:52:18-05:00', title: 'T', numRows: 1 }],
    });
    try {
      const meta = await fetchByFundMeta(926, dir);
      expect(meta.zipBytes).toBe(zip.length);
      const onDisk = JSON.parse(readFileSync(path.join(dir, '926.meta.json'), 'utf8'));
      expect(onDisk.zipBytes).toBe(statSync(path.join(dir, '926.zip')).size);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('records null when no archive is there to describe', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'iadommeta-'));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => [{ id: 926, lastUpdated: '2026-08-04T13:52:18-05:00', title: 'T', numRows: 1 }],
    });
    try {
      const meta = await fetchByFundMeta(926, dir);
      expect(meta.zipBytes).toBe(null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

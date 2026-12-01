import { describe, it, expect } from 'vitest';
import {
  DATASET_IDS, LANDING_URL, downloadUrl, assertSingleCsvZip,
} from '../scripts/fetchIowaDom.mjs';

describe('fetchIowaDom', () => {
  it('cites the stable landing page, never the expiring download URL', () => {
    // The download redirects to a signed googleapis URL with
    // X-Goog-Expires=21599 — six hours. 227 rows once shipped a link that
    // died in 30 seconds.
    expect(LANDING_URL.operating).toBe('https://data.iowa.gov/catalog/dataset/925');
    expect(LANDING_URL.revenue).toBe('https://data.iowa.gov/catalog/dataset/928');
    for (const url of Object.values(LANDING_URL)) {
      expect(url).not.toMatch(/idh-be|storage\.googleapis|X-Goog/);
    }
  });

  it('maps each dataset to the publisher id', () => {
    expect(DATASET_IDS).toEqual({ operating: 925, revenue: 928 });
  });

  it('builds the documented download URL', () => {
    expect(downloadUrl(925)).toBe('https://idh-be.iowa.gov/api/v1/datasets/925/rows.csv');
  });

  it('REFUSES a payload that is not a ZIP, despite the .csv path', () => {
    // The endpoint serves application/zip under a .csv path. Trusting the
    // extension would hand raw bytes to the CSV parser.
    expect(() => assertSingleCsvZip(Buffer.from('fiscal_year,city_code\n2023,x\n'))).toThrow(/zip/i);
  });

  it('accepts a ZIP whose single entry is a CSV, returning that entry name', () => {
    const zip = zipWithEntries(['city_budget_and_actual_expenditures_925_rows.csv']);
    expect(assertSingleCsvZip(zip)).toBe('city_budget_and_actual_expenditures_925_rows.csv');
  });

  it('REFUSES a ZIP carrying more than one CSV, rather than guessing', () => {
    const zip = zipWithEntries(['a.csv', 'b.csv']);
    expect(() => assertSingleCsvZip(zip)).toThrow(/one/i);
  });
});

/**
 * Build a minimal, structurally valid ZIP central directory carrying the given
 * entry names with stored (uncompressed) empty content.
 */
function zipWithEntries(names) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const name of names) {
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30 + n.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(n.length, 26);
    n.copy(local, 30);
    locals.push(local);

    const central = Buffer.alloc(46 + n.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    n.copy(central, 46);
    centrals.push(central);
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

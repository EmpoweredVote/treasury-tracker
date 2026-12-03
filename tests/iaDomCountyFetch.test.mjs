import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { COUNTY_IDS, COUNTY_DATASETS } from '../scripts/lib/iaDomCounty.mjs';
import {
  DATASET_IDS_COUNTY, LANDING_URL_COUNTY, CATALOG_URL,
  downloadUrlCounty, assertSingleCsvZip, sourceDateForCounty,
} from '../scripts/fetchIaDomCounty.mjs';
import { storedZip } from './helpers/storedZip.mjs';

describe('provenance constants', () => {
  it('derives its dataset ids from COUNTY_DATASETS rather than redeclaring them', () => {
    // One source of truth. A second list drifts.
    expect(DATASET_IDS_COUNTY).toEqual(COUNTY_IDS);
  });

  it('derives its landing URLs from COUNTY_DATASETS', () => {
    for (const id of COUNTY_IDS) {
      expect(LANDING_URL_COUNTY[id]).toBe(COUNTY_DATASETS[id].landingUrl);
    }
  });

  it('cites the catalogue landing page, never the download URL', () => {
    // The download endpoint 303-redirects to a signed storage URL that expires
    // in hours. 227 rows once shipped a link dead in 30 seconds.
    for (const id of COUNTY_IDS) {
      expect(LANDING_URL_COUNTY[id]).toBe(`https://data.iowa.gov/catalog/dataset/${id}`);
      expect(downloadUrlCounty(id)).not.toBe(LANDING_URL_COUNTY[id]);
      expect(downloadUrlCounty(id)).toMatch(/idh-be\.iowa\.gov.*rows\.csv$/);
    }
  });

  it('THROWS on a dataset id that is not a county dataset', () => {
    expect(() => downloadUrlCounty(923)).toThrow(/923/);
    expect(() => downloadUrlCounty(925)).toThrow(/not a county dataset/);
  });

  it('points the catalogue URL at the trailing-slash form', () => {
    // ⚠ Without it the endpoint 301-redirects and a client that does not follow
    // redirects reads ZERO bytes while reporting success.
    expect(CATALOG_URL).toMatch(/\/datasets\/\?limit=/);
  });
});

describe('assertSingleCsvZip', () => {
  it('accepts a single-CSV archive and returns its entry name', () => {
    // The county archives ship ONE csv each, unlike the city by-fund files
    // which are multi-part.
    const buf = storedZip([{ name: 'county_rows.csv', content: 'a\n1\n' }]);
    expect(assertSingleCsvZip(buf)).toEqual(['county_rows.csv']);
  });

  it('REFUSES a payload that is not a zip, by magic bytes', () => {
    expect(() => assertSingleCsvZip(Buffer.from('<html>nope</html>')))
      .toThrow(/not a ZIP/i);
  });

  it('REFUSES an archive holding no CSV at all', () => {
    const buf = storedZip([{ name: 'readme.txt', content: 'hi' }]);
    expect(() => assertSingleCsvZip(buf)).toThrow(/no CSV/i);
  });

  it('REFUSES a multi-part archive rather than silently reading part one', () => {
    const buf = storedZip([
      { name: 'rows_part_0001.csv', content: 'a\n1\n' },
      { name: 'rows_part_0002.csv', content: 'a\n2\n' },
    ]);
    expect(() => assertSingleCsvZip(buf)).toThrow(/2 CSV/);
  });
});

describe('sourceDateForCounty — the date is bound to the bytes', () => {
  const withMeta = (meta, zipContent) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ia-county-'));
    writeFileSync(path.join(dir, '936.zip'), zipContent);
    writeFileSync(path.join(dir, '936.meta.json'), JSON.stringify(meta));
    return dir;
  };

  it('returns the publisher lastUpdated when the meta describes these bytes', () => {
    const dir = withMeta({ lastUpdated: '2026-08-10T16:10:45.031355-05:00', zipBytes: 5 }, 'abcde');
    expect(sourceDateForCounty(936, dir)).toBe('2026-08-10');
  });

  it('REFUSES when the meta describes a DIFFERENT archive', () => {
    // A good download followed by a failed catalogue fetch leaves the previous
    // run's lastUpdated beside the new archive. Without this the loader stamps
    // source_date from a meta describing different bytes.
    const dir = withMeta({ lastUpdated: '2026-08-10T16:10:45.031355-05:00', zipBytes: 999 }, 'abcde');
    expect(() => sourceDateForCounty(936, dir)).toThrow(/zipBytes/);
  });

  it('REFUSES a meta with no lastUpdated rather than substituting today', () => {
    const dir = withMeta({ zipBytes: 5 }, 'abcde');
    expect(() => sourceDateForCounty(936, dir)).toThrow(/lastUpdated/);
  });

  it('accepts a meta predating the zipBytes field, for backward compatibility', () => {
    const dir = withMeta({ lastUpdated: '2026-08-10T16:10:45.031355-05:00' }, 'abcde');
    expect(sourceDateForCounty(936, dir)).toBe('2026-08-10');
  });
});

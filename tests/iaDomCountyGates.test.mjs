import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COUNTY_DATASETS, COUNTY_COUNT, COUNTY_IDS } from '../scripts/lib/iaDomCounty.mjs';
import {
  tieGate, KNOWN_TIE_FAILURES, blockingTieFailures, coverageGate, identityGate, perYearIdentity,
} from '../scripts/lib/iaDomCountyGates.mjs';
import { readZippedCsv } from '../scripts/lib/iaDom.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readCsv(file) {
  const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const header = lines[0].split(',');
  return lines.slice(1).map((l) => {
    const cells = l.split(',');
    return Object.fromEntries(header.map((h, i) => [h, cells[i]]));
  });
}
const fixtureRows = (id) => readCsv(path.join(ROOT, `tests/fixtures/ia-county/${id}.csv`));

describe('tieGate — parent equals the sum of its children', () => {
  it('PERFORMS every check and reports how many it ran', () => {
    // ⚠⚠ A SKIPPED CHECK IS NOT A PASSED CHECK. The prototype that preceded
    // this gate reported "100% clean" over 297 checks it never performed,
    // because it skipped any row with a blank cell. `checked` must equal
    // rows x parents exactly, and 939 FY2005-2007 are the rows that prove it.
    for (const id of COUNTY_IDS) {
      const rows = fixtureRows(id);
      const parents = Object.keys(COUNTY_DATASETS[id].parents).length;
      expect(tieGate(rows, COUNTY_DATASETS[id]).checked, `${id}`).toBe(rows.length * parents);
    }
  });

  it('checks 939 FY2005 even though refunded_debt_escrow is blank', () => {
    const fy2005 = fixtureRows(939).filter((r) => Number(r.fiscal_year) === 2005);
    expect(fy2005).toHaveLength(1);
    const r = tieGate(fy2005, COUNTY_DATASETS[939]);
    expect(r.checked).toBe(2);        // both parents, not zero
    expect(r.failures).toEqual([]);   // and it ties, with the blank read as 0
  });

  it('finds no failure in either BUDGETED dataset', () => {
    for (const id of [937, 939]) {
      expect(tieGate(fixtureRows(id), COUNTY_DATASETS[id]).failures, `${id}`).toEqual([]);
    }
  });

  it('finds exactly the twelve known publisher failures across 936 and 938', () => {
    const found = [936, 938].flatMap(
      (id) => tieGate(fixtureRows(id), COUNTY_DATASETS[id]).failures,
    );
    expect(found).toHaveLength(12);
    expect(found.map((f) => `${f.dataset} ${f.county} FY${f.fy}`)).toEqual(
      expect.arrayContaining([
        '936 MONTGOMERY FY2012', '936 MARSHALL FY2015', '936 WAYNE FY2011',
        '936 GUTHRIE FY2017', '936 WINNEBAGO FY2012',
        '938 LUCAS FY2014', '938 WINNEBAGO FY2012', '938 WAYNE FY2011',
      ]),
    );
  });

  it('reports the level and the signed delta, not just that something failed', () => {
    const f = tieGate(fixtureRows(936), COUNTY_DATASETS[936]).failures
      .find((x) => x.county === 'MARSHALL' && x.parent === 'subtotal_revenues');
    expect(f.delta).toBeCloseTo(-1831, 0);
  });

  it('tolerates rounding under $1 but not above it', () => {
    const d = COUNTY_DATASETS[936];
    const base = fixtureRows(936).find((r) => r.county_name === 'ADAIR');
    const nudge = (by) => ({ ...base, miscellaneous: String(Number(base.miscellaneous) + by) });
    expect(tieGate([nudge(0.5)], d).failures).toEqual([]);
    expect(tieGate([nudge(2)], d).failures).toHaveLength(1);
  });
});

describe('KNOWN_TIE_FAILURES / blockingTieFailures', () => {
  it('records all twelve, each with its dataset, county, year and level', () => {
    expect(KNOWN_TIE_FAILURES).toHaveLength(12);
    for (const k of KNOWN_TIE_FAILURES) {
      expect(k).toMatchObject({
        dataset: expect.any(Number),
        county: expect.any(String),
        fy: expect.any(Number),
        parent: expect.any(String),
      });
    }
  });

  it('blocks NOTHING on the real published files', () => {
    const found = [936, 938].flatMap(
      (id) => tieGate(fixtureRows(id), COUNTY_DATASETS[id]).failures,
    );
    expect(blockingTieFailures(found)).toEqual([]);
  });

  it('BLOCKS a failure that is not on the known list', () => {
    const invented = { dataset: 936, county: 'STORY', fy: 2023, parent: 'subtotal_revenues', delta: 99 };
    expect(blockingTieFailures([invented])).toHaveLength(1);
  });

  it('blocks a known county-year that fails at a DIFFERENT level', () => {
    // Montgomery FY2012 is known to fail at three levels. A fourth would be new.
    const drifted = { dataset: 936, county: 'MARSHALL', fy: 2015, parent: 'net_current_property_taxes', delta: 5 };
    expect(blockingTieFailures([drifted])).toHaveLength(1);
  });
});

describe('coverageGate', () => {
  it('flags a year that does not hold all 99 counties', () => {
    expect(coverageGate({ 2024: 99, 2025: 98 })).toEqual([{ fy: 2025, count: 98 }]);
  });

  it('passes a complete set', () => {
    expect(coverageGate({ 2024: COUNTY_COUNT, 2025: COUNTY_COUNT })).toEqual([]);
  });

  it('flags a year holding MORE than 99 — a duplicate is not coverage', () => {
    expect(coverageGate({ 2025: 108 })).toEqual([{ fy: 2025, count: 108 }]);
  });

  it('reports nothing for a dataset with no years in window rather than throwing', () => {
    expect(coverageGate({})).toEqual([]);
  });
});

describe('identityGate', () => {
  it('catches the same FIPS written twice', () => {
    expect(identityGate(['19001', '19003', '19001']).duplicates).toEqual(['19001']);
  });

  it('passes 99 distinct FIPS codes', () => {
    const fips = Array.from({ length: 99 }, (_, i) => `19${String(i * 2 + 1).padStart(3, '0')}`);
    const r = identityGate(fips);
    expect(r.duplicates).toEqual([]);
    expect(r.count).toBe(99);
  });

  it('would have caught the county_number fork, had it been used as the key', () => {
    // 938 FY2012 publishes ADAIR as county_number "1" and every other year as
    // "01". Keyed on that, ADAIR writes under two identities and the gate sees
    // 100 entities where 99 exist.
    const r = identityGate([...Array.from({ length: 99 }, (_, i) => `19${String(i * 2 + 1).padStart(3, '0')}`), 'ADAIR-alt']);
    expect(r.count).toBe(100);
  });
});

/** ⭐ The one place the FULL files are read. Skips loudly when absent. */
const REAL_DIR = path.join(ROOT, '_acfr-work/ia-dom-county');
const haveReal = existsSync(REAL_DIR) && readdirSync(REAL_DIR).some((f) => f.endsWith('.zip'));

describe.skipIf(!haveReal)('parity with the real archives', () => {
  it('performs rows x parents checks on every dataset, skipping none', () => {
    for (const id of COUNTY_IDS) {
      const rows = readZippedCsv(path.join(REAL_DIR, `${id}.zip`));
      const parents = Object.keys(COUNTY_DATASETS[id].parents).length;
      expect(tieGate(rows, COUNTY_DATASETS[id]).checked, `${id}`).toBe(rows.length * parents);
    }
  });

  it('finds exactly twelve failures in the full files, and blocks none', () => {
    const found = COUNTY_IDS.flatMap(
      (id) => tieGate(readZippedCsv(path.join(REAL_DIR, `${id}.zip`)), COUNTY_DATASETS[id]).failures,
    );
    expect(found).toHaveLength(12);
    expect(blockingTieFailures(found)).toEqual([]);
  });

  it('finds every year of every dataset holding exactly 99 counties', () => {
    for (const id of COUNTY_IDS) {
      const byFy = {};
      for (const r of readZippedCsv(path.join(REAL_DIR, `${id}.zip`))) {
        byFy[r.fiscal_year] = (byFy[r.fiscal_year] ?? 0) + 1;
      }
      expect(coverageGate(byFy), `${id}`).toEqual([]);
    }
  });
});

if (!haveReal) {
  console.warn('\n⚠ iaDomCountyGates: parity-with-real-archives SKIPPED — _acfr-work/ia-dom-county absent.\n');
}

describe('perYearIdentity — the check the dry-run report must show', () => {
  /**
   * ⚠⚠ IDENTITY IS A PER-YEAR QUESTION. Running identityGate across a whole
   * dataset reports every county that appears in more than one year as a
   * duplicate — i.e. all 99 on a perfectly healthy 16-year file. That mistake
   * already fired once during this load and blocked a complete dataset; the
   * refusal path was fixed and this is the reporting path.
   */
  it('reports NO duplicates for a healthy multi-year dataset', () => {
    for (const id of COUNTY_IDS) {
      const r = perYearIdentity(fixtureRows(id), COUNTY_DATASETS[id]);
      expect(r.duplicates, `${id}`).toEqual([]);
    }
  });

  it('counts the distinct counties, not the row count', () => {
    // ⚠ 939's fixture is the one with repeats — ADAIR in six separate years
    // plus POLK once. 936's ten rows are ten DIFFERENT counties, so it cannot
    // tell these two numbers apart and is the wrong fixture for this.
    const rows = fixtureRows(939);
    const r = perYearIdentity(rows, COUNTY_DATASETS[939]);
    expect(rows.length).toBeGreaterThan(r.distinctCounties);
    expect(r.distinctCounties).toBe(2);          // ADAIR and POLK
    expect(r.years).toBe(7);                     // 2005-2008, 2025, 2026, 2027
  });

  it('CATCHES one county written twice in the SAME year', () => {
    const rows = fixtureRows(936).filter((r) => Number(r.fiscal_year) === 2025);
    const r = perYearIdentity([...rows, rows[0]], COUNTY_DATASETS[936]);
    expect(r.duplicates).toEqual([{ fy: 2025, fips: rows[0].county_fips_code }]);
  });

  it('does NOT flag the same county appearing once in each of many years', () => {
    // ADAIR sits in six of 939's fixture years. That is the load working, and
    // it is exactly what a dataset-wide identityGate would call 5 duplicates.
    const adair = fixtureRows(939).filter((r) => r.county_fips_code === '19001');
    expect(adair.length).toBe(6);
    expect(perYearIdentity(adair, COUNTY_DATASETS[939]).duplicates).toEqual([]);
    // The contrast that names the bug this function exists to avoid:
    expect(identityGate(adair.map((r) => r.county_fips_code)).duplicates).toEqual(['19001']);
  });
});

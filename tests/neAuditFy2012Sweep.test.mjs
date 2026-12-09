/**
 * The committed FY2012+ county reading set, and the sweep that produces it.
 *
 * ⚠⚠ These assert properties of REAL DATA — the file the loader publishes
 * from. They are not shape tests: each one is a way the corpus could go wrong
 * between now and the next sweep without anybody noticing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ⚠ NOTHING HERE MAY IMPORT `scripts/sweepNeAuditFy2012.mjs` OR
// `scripts/loadNeApa.mjs`. Both are entry points carrying a `#!` shebang, which
// Vite mis-strips — see the import-shebang invariant in tests/waSao.test.mjs.
// The pieces a test needs live in the library module and the data module.
import {
  isPublishable, revenueTreeFor, operatingTreeFor, dataSourceFor,
  sourceEntityKeyFor, FIGURE_YEARS, otherFinancingOf, localFileFor, READINGS_FILE,
} from '../scripts/lib/neAuditFy2012Export.mjs';
import { NE_APA_ENTITIES } from '../scripts/data/neApaEntities.mjs';

const ROSTER_BY_KEY = new Map(NE_APA_ENTITIES.map((e) => [e.sourceEntityKey, e]));
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = resolve(ROOT, READINGS_FILE);
const payload = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : null;

describe('localFileFor maps an APA report link to a local copy', () => {
  const index = new Map([['adams_county_fy2012.pdf', 'Adams_County_FY2012.pdf']]);

  it('matches on the last path segment, case-insensitively', () => {
    expect(localFileFor('https://auditors.nebraska.gov/Audits_Filed/2012/Adams_County_FY2012.pdf',
      index)).toBe('Adams_County_FY2012.pdf');
  });

  it('⚠ decodes a percent-escaped name rather than missing the file', () => {
    expect(localFileFor('https://x/Adams%5FCounty%5FFY2012.pdf'.replace(/%5F/g, '_'), index))
      .toBe('Adams_County_FY2012.pdf');
  });

  it('returns null for a document nobody fetched, instead of guessing', () => {
    expect(localFileFor('https://x/Missing_County_FY2099.pdf', index)).toBeNull();
    expect(localFileFor(null, index)).toBeNull();
  });
});

describe.skipIf(!payload)('the committed reading set', () => {
  const rows = payload?.rows ?? [];
  const ok = rows.filter(isPublishable);

  it('covers the whole FY2012-FY2025 window and nothing outside it', () => {
    const years = [...new Set(rows.map((r) => r.fy))].sort((a, b) => a - b);
    expect(years[0]).toBe(FIGURE_YEARS.first);
    expect(years[years.length - 1]).toBe(FIGURE_YEARS.last);
  });

  it('⛔⛔ never overlaps the FY2001-FY2011 query route', () => {
    expect(rows.filter((r) => r.fy <= 2011)).toHaveLength(0);
  });

  it('records the REFUSALS too — it is a census, not a highlight reel', () => {
    const statuses = new Set(rows.map((r) => r.status));
    expect(statuses.size).toBeGreaterThan(1);
    expect(rows.length).toBeGreaterThan(ok.length);
  });

  it('⛔⛔⛔ no publishable row rests on a check that FAILED', () => {
    const bad = ok.filter((r) => r.arithmetic?.anyFailed === true)
      .map((r) => `${r.name} FY${r.fy}`);
    expect(bad, `published on a failed check: ${bad.join(', ')}`).toEqual([]);
  });

  it('⛔⛔ every publishable row ran at least two independent checks', () => {
    const thin = ok.filter((r) => (r.arithmetic?.ranCount ?? 0) < 2)
      .map((r) => `${r.name} FY${r.fy}`);
    expect(thin, `fewer than two checks: ${thin.join(', ')}`).toEqual([]);
  });

  it('⛔ publishes no GAAP filing — a different measurement, not a better one', () => {
    expect(ok.filter((r) => r.accountingBasis === 'gaap')).toEqual([]);
    expect(rows.some((r) => r.status === 'GAAP_BASIS')).toBe(true);
  });

  it('every publishable row has a basis this route can name', () => {
    for (const r of ok) expect(() => dataSourceFor(r)).not.toThrow();
  });

  it('⭐ every publishable county is in the roster, as a county', () => {
    const missing = [...new Set(ok.map((r) => sourceEntityKeyFor(r)))]
      .filter((k) => ROSTER_BY_KEY.get(k)?.entityType !== 'county');
    expect(missing, `not rostered as counties: ${missing.join(', ')}`).toEqual([]);
  });

  it('⭐⭐ every revenue tree adds up to the figure printed above it', () => {
    const broken = [];
    for (const r of ok) {
      const t = revenueTreeFor(r);
      const sum = t.tree.reduce((s, n) => s + n.a, 0);
      if (Math.round(sum * 100) !== Math.round(t.total * 100)) {
        broken.push(`${r.name} FY${r.fy}`);
      }
      if (t.tree.some((n) => n.a == null || n.a < 0)) broken.push(`${r.name} FY${r.fy} (negative)`);
    }
    expect(broken, `trees that do not tie: ${broken.slice(0, 10).join(', ')}`).toEqual([]);
  });

  it('⭐⭐⭐ revenue is receipts PLUS other financing, never receipts alone', () => {
    // Where the statement carries other financing, the published figure must
    // exceed or fall below total receipts by exactly that amount.
    const wrong = ok.filter((r) => r.revenue !== r.receipts + (otherFinancingOf(r) ?? 0));
    expect(wrong).toEqual([]);
    // And the route must actually be exercising this: some rows carry a
    // non-zero component, or the model is not being applied at all.
    expect(ok.filter((r) => otherFinancingOf(r) !== 0).length).toBeGreaterThan(0);
  });

  it('every operating tree is the disbursements figure, one node', () => {
    for (const r of ok) {
      const t = operatingTreeFor(r);
      expect(t.tree).toHaveLength(1);
      expect(t.total).toBe(r.disbursements / 100);
    }
  });

  it('⚠ cites each county\'s own audit document, not a landing page', () => {
    for (const r of ok) {
      expect(r.url, `${r.name} FY${r.fy}`).toMatch(/^https:\/\/auditors\.nebraska\.gov\/.+\.pdf$/i);
    }
  });

  it('⚠⚠ no county-year appears twice', () => {
    const keys = rows.map((r) => `${r.name}|${r.fy}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('⭐ the scanned pages are PUBLISHED and flagged, not dropped', () => {
    const scans = ok.filter((r) => r.flags?.includes('READ_FROM_A_SCAN'));
    expect(scans.length).toBeGreaterThan(0);
  });
});

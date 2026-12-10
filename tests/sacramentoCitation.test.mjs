import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flowCsvUrl, ALL_FISCAL_YEARS, GITHUB_BASE } from '../scripts/loadSacramentoCSV.js';

/**
 * ⛔ Sacramento wrote 28 budget rows with NO `source_url` while holding the exact
 * CSV URL it had just read. `treasury_sync_budget_tree` takes no `p_source_url`
 * — unlike `treasury_sync_city_budget` — so the citation has to be stamped after
 * the insert, and nobody had.
 *
 * ⭐⭐ THE CITATION IS THE URL THE LOADER ACTUALLY FETCHED, never one rebuilt
 * afterwards. 227 rows once shipped a link that expired in 30 seconds
 * ([[reference_source_url_never_verified]]); a URL that just returned bytes is
 * the one piece of provenance this loader can prove. These tests pin the
 * derivation and pin that there is only ONE place a URL can come from.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = readFileSync(
  path.resolve(__dirname, '../scripts/loadSacramentoCSV.js'), 'utf8',
);

describe('the Sacramento CSV URL derivation', () => {
  it('turns a four-digit fiscal year into the publisher two-digit filename', () => {
    // ⚠ The repo names files FY13.csv … FY26.csv. A four-digit year here would
    // 404 every load, and the loader treats a failed fetch as "skipped" — so it
    // would report success-shaped output while writing nothing.
    expect(flowCsvUrl(2013)).toBe(`${GITHUB_BASE}/FY13.csv`);
    expect(flowCsvUrl(2026)).toBe(`${GITHUB_BASE}/FY26.csv`);
  });

  it('gives every published year its own URL', () => {
    const urls = ALL_FISCAL_YEARS.map(flowCsvUrl);
    expect(new Set(urls).size, 'two fiscal years share a CSV URL').toBe(ALL_FISCAL_YEARS.length);
    expect(ALL_FISCAL_YEARS.length).toBe(14);
  });

  it('builds a well-formed https URL with no doubled separator', () => {
    for (const fy of ALL_FISCAL_YEARS) {
      const u = flowCsvUrl(fy);
      expect(() => new URL(u), `FY${fy} is not a URL: ${u}`).not.toThrow();
      expect(u.startsWith('https://'), `FY${fy}`).toBe(true);
      expect(u.slice('https://'.length).includes('//'), `FY${fy} has a doubled slash: ${u}`).toBe(false);
    }
  });
});

describe('the loader cites what it read', () => {
  it('has exactly one place a source URL can come from', () => {
    // ⚠ If a second literal appears, the stamped citation and the fetched bytes
    // can drift apart — which is the defect that cannot be seen from the row.
    // Comments are stripped first: the header docstring quotes the URL template
    // on purpose, and documentation is not a second code path.
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const literals = code.match(/https:\/\/raw\.githubusercontent\.com[^'"`\s]*/g) || [];
    expect(literals.length, `expected one base URL, found: ${JSON.stringify(literals)}`).toBe(1);
    expect(literals[0]).toBe(GITHUB_BASE);
  });

  it('stamps the URL variable it fetched, not a rebuilt one', () => {
    // The update must use the captured value. Re-deriving would pass every test
    // above and still be wrong the day the publisher moves a file.
    expect(SRC).toMatch(/source_url:\s*csvUrl\b/);
    expect(SRC, 'the fetched URL is captured from fetchFlowCSV').toMatch(/url:\s*csvUrl\s*\}\s*=\s*await fetchFlowCSV/);
  });

  it('never clobbers a citation another publisher already set', () => {
    // `.is('source_url', null)` in the WHERE clause is the never-overwrite rule,
    // enforced by the database rather than by a read-then-write race.
    expect(SRC).toMatch(/\.is\('source_url',\s*null\)/);
  });

  it('keys the stamp on the budget_id the RPC returned', () => {
    // ⚠⚠ NOT on (municipality_id, fiscal_year, dataset_type). That match can
    // reach a row some OTHER data source wrote for the same city and year, and
    // stamping it would attribute Sacramento's CSV to another publisher's
    // figures. The RPC hands back the row it just wrote; use it.
    expect(SRC).toMatch(/budget_id/);
    expect(SRC).not.toMatch(/\.eq\('municipality_id',\s*ds\.municipality_id\)/);
  });

  it('stamps no source_date, because the publisher gives none', () => {
    // raw.githubusercontent serves an ETag and no Last-Modified, so any date
    // would be invented. MA already runs 16,826 cited rows with no source_date;
    // a wrong date is worse than an absent one.
    expect(SRC).not.toMatch(/source_date:/);
  });
});

describe('the module is safe to import', () => {
  it('does not exit or build a client at import time', () => {
    // ⚠ A top-level `process.exit(1)` takes the whole vitest worker down with
    // "process.exit unexpectedly called with 1" — which is how this file would
    // have failed before the loader was made importable.
    expect(SRC).not.toMatch(/^if \(!SUPABASE_KEY\) \{/m);
    expect(SRC).not.toMatch(/^const supabase = createClient\(/m);
  });

  /**
   * ⛔⛔⛔ THE ONE THAT MATTERS, AND IT IS BEHAVIOURAL ON PURPOSE.
   *
   * The two assertions above are text matches. They passed while importing this
   * module STILL RAN THE ENTIRE LOADER, because the file ended in a bare
   * `main().catch(...)` — and `loadEnv()` reads .env off disk, so clearing
   * SUPABASE_* from the environment does not make an import safe. All 28
   * Sacramento datasets were written to the live database that way, during what
   * was meant to be a check that the module imports cleanly.
   *
   * A test that asserts a property by reading the source can only ever agree
   * with what the source says about itself. This one runs it.
   *
   * ⚠ SAFE BY CONSTRUCTION: the child is given an explicit unroutable
   * SUPABASE_URL and a dummy key. `loadEnv()` only fills a variable that is
   * UNSET, so these win over .env, and the first thing the loader does is a
   * database call — which fails against 127.0.0.1:1 before any CSV is fetched
   * and long before anything could be written.
   */
  it('runs NOTHING when imported — proven by importing it', () => {
    const out = execFileSync(
      process.execPath,
      ['-e', "import('./scripts/loadSacramentoCSV.js').then(() => console.log('IMPORT_ONLY'))"],
      {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          ...process.env,
          SUPABASE_URL: 'http://127.0.0.1:1',
          SUPABASE_SERVICE_KEY: 'not-a-real-key',
          SUPABASE_SERVICE_ROLE_KEY: 'not-a-real-key',
        },
      },
    );
    expect(out.trim(), 'importing the loader produced output — main() ran').toBe('IMPORT_ONLY');
  }, 70_000);
});

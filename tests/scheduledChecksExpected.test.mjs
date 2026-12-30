import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Guard: every check published by `treasury.scheduled_check_status()` must also
 * be named in `verifyScheduledChecks.mjs`'s EXPECTED list.
 *
 * ⚠⚠ WHY THIS MATTERS, AND WHY IT IS A TEXT CHECK. `judgeScheduledChecks`
 * reports an ABSENT fault only for a check that is EXPECTED. A check that is
 * returned by the status function but missing from EXPECTED is therefore
 * invisible the moment it stops recording verdicts — "simply missing from a
 * list nobody counts", which is the failure that module was written about.
 *
 * ⛔ Measured 2026-12-30: `out-of-period` had been in the status function since
 * 20261109100000 and was NOT in EXPECTED. It had a live verdict throughout, so
 * nothing was unwatched in fact — but nothing would have said so if it had
 * stopped.
 *
 * It cannot import EXPECTED: `scripts/verifyScheduledChecks.mjs` runs its query
 * at module scope, so importing it would EXECUTE it (see
 * reference_import_runs_the_loader). Both sides are read as text instead.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'supabase', 'migrations');
const VERIFIER = join(HERE, '..', 'scripts', 'verifyScheduledChecks.mjs');

const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

/** The check names in the LAST migration that defines the status function. */
function publishedChecks() {
  const create = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+treasury\.scheduled_check_status\s*\(/i;
  for (let i = files.length - 1; i >= 0; i -= 1) {
    const text = readFileSync(join(MIGRATIONS, files[i]), 'utf8');
    const m = create.exec(text);
    if (!m) continue;
    const body = text.slice(m.index);
    const names = [...body.matchAll(/select\s+'([a-z0-9-]+)'::text/gi)].map((x) => x[1]);
    return { file: files[i], names: [...new Set(names)] };
  }
  return null;
}

/** The EXPECTED array literal, read as text. */
function expectedList() {
  const src = readFileSync(VERIFIER, 'utf8');
  const m = /const EXPECTED = \[([\s\S]*?)\]/.exec(src);
  if (!m) return null;
  return [...m[1].matchAll(/'([a-z0-9-]+)'/gi)].map((x) => x[1]);
}

const PUBLISHED = publishedChecks();
const EXPECTED = expectedList();

describe('every published scheduled check is also EXPECTED', () => {
  // ⚠ POSITIVE CONTROL — both parsers must actually have found something, or
  // comparing two empty sets passes while checking nothing.
  it('parsed both sides (positive control)', () => {
    expect(PUBLISHED, 'no migration defines treasury.scheduled_check_status').not.toBeNull();
    expect(EXPECTED, 'could not read the EXPECTED list').not.toBeNull();
    expect(PUBLISHED.names.length).toBeGreaterThanOrEqual(6);
    expect(EXPECTED.length).toBeGreaterThanOrEqual(6);
    // names we know are there
    expect(PUBLISHED.names).toContain('frozen-invariant');
    expect(EXPECTED).toContain('frozen-invariant');
  });

  it('no published check is missing from EXPECTED', () => {
    const missing = PUBLISHED.names.filter((n) => !EXPECTED.includes(n));
    expect(
      missing,
      `published by scheduled_check_status() but not EXPECTED, so a stop would go unreported: ${missing.join(', ')}`,
    ).toEqual([]);
  });

  it('no EXPECTED check is missing from the status function', () => {
    // The other direction matters too: an EXPECTED name the function never
    // returns is permanently ABSENT, which turns the gate red forever.
    const orphaned = EXPECTED.filter((n) => !PUBLISHED.names.includes(n));
    expect(
      orphaned,
      `EXPECTED but never published, so the gate would be red forever: ${orphaned.join(', ')}`,
    ).toEqual([]);
  });
});

describe('the cursor-resume verdict is wired', () => {
  const text = files
    .map((f) => readFileSync(join(MIGRATIONS, f), 'utf8'))
    .join('\n');

  it('records a verdict, asserts it, and schedules both halves', () => {
    expect(text).toMatch(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+treasury\.run_cursor_resume_check/i);
    expect(text).toMatch(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+treasury\.assert_last_cursor_resume_ok/i);
    expect(text).toMatch(/cron\.schedule\('treasury-cursor-resume-check'/i);
    expect(text).toMatch(/cron\.schedule\('treasury-cursor-resume-assert'/i);
  });

  // ⛔ A new table in a PostgREST-exposed schema must have RLS on. This is also
  // covered fleet-wide by tests/exposedTableRls.test.mjs; named here so the
  // reason travels with the feature.
  it('enables row-level security on the verdict table', () => {
    expect(text).toMatch(/ALTER TABLE treasury\.cursor_resume_runs ENABLE ROW LEVEL SECURITY/i);
  });

  // ⭐ The check must judge the QUEUE, not the job's exit status — pg_net is
  // fire-and-forget, so a tick that achieves nothing still reports success.
  it('judges whether the queue is draining, not whether the tick ran', () => {
    const m = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+treasury\.run_cursor_resume_check[\s\S]*?\$function\$([\s\S]*?)\$function\$/i.exec(text);
    expect(m, 'could not read run_cursor_resume_check body').not.toBeNull();
    const body = m[1].replace(/\s+/g, ' ');
    expect(body).toMatch(/triggered_by = 'cursor_resume'/i);
    expect(body).toMatch(/sync_cursor is not null/i);
    expect(body).toMatch(/jobname = 'treasury-cursor-resume' and j\.active/i);
  });
});

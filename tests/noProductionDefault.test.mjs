import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ⛔⛔ NOTHING MAY DEFAULT TO A DATABASE.
 *
 * Until 2026-12-09, 435 sites across 433 files read:
 *
 *   const SUPABASE_URL = process.env.SUPABASE_URL || 'https://<prod>.supabase.co';
 *
 * so a script run with no .env did not fail — it silently resolved to the LIVE
 * database. 211 of those files WRITE. The audit that found it was looking at
 * something else entirely: the 250 empty `catch {}` blocks lint reported once
 * scripts/ was linted (PR #454). The catches turned out to be correct — 245 of
 * them guard `readFileSync('.env.local')`, whose only failure is "not there" —
 * and the defect was the line AFTER each one.
 *
 * ⭐ Removing the default needed no new control flow. supabase-js already
 * refuses: `supabaseUrl is required.` for an undefined or empty URL, exactly as
 * it already threw `supabaseKey is required.` for a missing key. The fix was a
 * deletion; this test is what keeps it deleted.
 *
 * ⚠ This scans the EXECUTABLE trees only. Historical plans under docs/ and
 * .planning/ still show the old line, and that is correct — they are records of
 * what was done, not instructions. They are also the likeliest place someone
 * copies it from, so if this test ever fails on a brand-new file, check whether
 * it was pasted out of a plan.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TREES = ['scripts', 'tests', 'e2e', 'src', 'supabase'];

/** This file quotes the forbidden shapes on purpose, so it cannot scan itself. */
const SELF = 'tests/noProductionDefault.test.mjs';

function sourceFiles(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (/\.(mjs|js|cjs|ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const FILES = TREES
  .flatMap((t) => sourceFiles(path.join(ROOT, t)))
  .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
  .filter((rel) => rel !== SELF);

/**
 * An env var falling back to a hardcoded http(s) endpoint. Deliberately NOT
 * pinned to one project ref: a default pointing at ANY database is the defect,
 * including a staging one somebody adds later believing it is safer.
 */
const ENV_URL_FALLBACK = /process\.env\.[A-Za-z_][A-Za-z0-9_]*\s*(?:\|\||\?\?)\s*['"`](https?:\/\/[^'"`/]+)/;

/**
 * ⚠ Defaulting to a PUBLIC READ-ONLY API is a different thing from defaulting
 * to a database, and this test must not conflate them — a check that reports
 * seven things nobody will act on is a check somebody switches off.
 *
 * These three hosts serve published data to anyone, with no key and no write
 * path; CLAUDE.md says in as many words that `npm run dev` with no .env reads
 * the live public API. A default here costs a reader nothing.
 *
 * Allowed by HOST, not by file and line, so the list does not rot every time a
 * file moves. Anything else — a Supabase project, a new service, a staging
 * database — fails and asks a person to decide.
 */
const PUBLIC_READ_HOSTS = new Set([
  'https://accounts-api.empowered.vote',
  'https://ev-accounts-api.onrender.com',
  'https://essentials.empowered.vote',
]);

/**
 * "A key exists" is not "a client is safe to build". Four modules constructed
 * at module scope on the key alone, so with a key and no URL they threw at
 * IMPORT — which is a vitest worker dying, not a readable error.
 */
const KEY_ALONE_CLIENT = /(?:^|[^&|\w])(?:[A-Za-z_][A-Za-z0-9_]*KEY|key)\s*\?\s*createClient\(/;

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

describe('no script may default to a database', () => {
  it('has a non-empty corpus to scan', () => {
    // ⚠ A scan that matches nothing passes by having nothing to assert. If the
    // walker breaks, every test below goes green while checking zero files.
    expect(FILES.length, 'source walk found almost nothing — the walker is broken')
      .toBeGreaterThan(900);
  });

  it('detects the shape it is looking for', () => {
    // ⚠ The positive control. Without it, a typo in the regex is indistinguishable
    // from a clean repo.
    const planted = "const SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';";
    expect(ENV_URL_FALLBACK.test(planted), 'the detector does not match the defect it exists for')
      .toBe(true);
    expect(KEY_ALONE_CLIENT.test('const db = SUPABASE_KEY ? createClient(URL, SUPABASE_KEY);')).toBe(true);
    expect(KEY_ALONE_CLIENT.test('const db = (KEY && URL) ? createClient(URL, KEY);'),
      'the fixed form must NOT be reported, or the ratchet cries wolf').toBe(false);
  });

  it('finds no env var falling back to a hardcoded endpoint', () => {
    const hits = [];
    for (const rel of FILES) {
      const src = read(rel);
      src.split('\n').forEach((line, i) => {
        const m = line.match(ENV_URL_FALLBACK);
        if (m && !PUBLIC_READ_HOSTS.has(m[1])) hits.push(`${rel}:${i + 1}  ${line.trim()}`);
      });
    }
    expect(hits, `an env var defaults to a hardcoded endpoint:\n  ${hits.join('\n  ')}`)
      .toEqual([]);
  });

  it('still allows exactly the three public read APIs, and knows it', () => {
    // ⚠ The allowlist must stay EARNED. If one of these hosts stops being used
    // this fails and asks for the entry to go, so the list cannot quietly grow
    // into a place where a real default hides.
    const used = new Set();
    for (const rel of FILES) {
      for (const line of read(rel).split('\n')) {
        const m = line.match(ENV_URL_FALLBACK);
        if (m && PUBLIC_READ_HOSTS.has(m[1])) used.add(m[1]);
      }
    }
    expect([...used].sort(), 'an allowlisted host is no longer used — remove it')
      .toEqual([...PUBLIC_READ_HOSTS].sort());
  });

  it('never builds a client from a key alone', () => {
    const hits = [];
    for (const rel of FILES) {
      const src = read(rel);
      src.split('\n').forEach((line, i) => {
        if (KEY_ALONE_CLIENT.test(line)) hits.push(`${rel}:${i + 1}  ${line.trim()}`);
      });
    }
    expect(hits, `a client is built on the key alone, so a missing URL throws at import:\n  ${hits.join('\n  ')}`)
      .toEqual([]);
  });
});

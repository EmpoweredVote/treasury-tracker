import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chunkForIn, IN_MAX_COUNT, IN_MAX_ENCODED } from '../scripts/lib/inChunks.mjs';

/**
 * ── THE DEFECT THIS FILE EXISTS FOR ────────────────────────────────────────
 *
 * `scripts/stampBudgetAxes.mjs` wrote its classification axes in chunks of 200
 * data_source strings and died partway through a live run:
 *
 *     wrote basis=actual for ny-osc-city (6357 rows)
 *     Error: write basis for ny-osc-municipal: Bad Request
 *
 * PostgREST sends `.in(...)` as a URL QUERY STRING, so what costs is a chunk's
 * ENCODED LENGTH, never its member count. The `ny-osc-municipal` strings
 * average 104 characters and carry an em dash and two commas apiece — each one
 * encodes to well over 200 bytes — so 200 of them exceed the request-line
 * limit and the server refuses the whole update. 200 of the `state-acfr-gf`
 * strings, averaging 75 characters, fit; that is why the same constant worked
 * for twenty families and failed for the twenty-first.
 *
 * ⚠⚠ THE FAILURE MODE IS A PARTIAL WRITE, NOT A CLEAN ONE. The run had already
 * committed twenty-three families when it threw. Nothing was left WRONG that
 * time — the remaining families already held the values the run would have
 * rewritten — but a sweep that stops in the middle of a partitioned write is
 * one changed value away from leaving the table disagreeing with the registry,
 * which is the whole condition the partition gate exists to prevent.
 *
 * Found 2026-10-28 running the SCOPE-02 stamper for the Alaska basis entry.
 */

/** Shaped like the strings that actually broke it. */
const NY = (n) => Array.from({ length: n }, (_, i) =>
  `New York OSC Town Annual Financial Report — Revenues, General Fund (FY${2000 + (i % 26)} actual, self-reported) #${i}`);

/** Shaped like the strings that fit, so the fix must not over-split them. */
const SHORT = (n) => Array.from({ length: n }, (_, i) => `src-${i}`);

const encodedCost = (chunk) => chunk.reduce((a, s) => a + encodeURIComponent(s).length + 3, 0);

describe('chunkForIn — a chunk is bounded by ENCODED LENGTH, not member count', () => {
  it('⭐ splits the strings that broke the live run', () => {
    const chunks = chunkForIn(NY(372));
    expect(chunks.length).toBeGreaterThan(2); // count-only chunking gave 2
    for (const c of chunks) expect(encodedCost(c)).toBeLessThanOrEqual(IN_MAX_ENCODED);
  });

  it('⭐⭐ loses nothing and duplicates nothing, in the original order', () => {
    // The property that matters most. A chunker that dropped a string would
    // leave those rows unstamped and SILENT — the partition gate reads the
    // registry, not the table, so it could not catch it.
    const input = NY(372);
    expect(chunkForIn(input).flat()).toEqual(input);
    const short = SHORT(1000);
    expect(chunkForIn(short).flat()).toEqual(short);
  });

  it('still respects the member-count cap for short strings', () => {
    const chunks = chunkForIn(SHORT(1000));
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(IN_MAX_COUNT);
    // Short strings are nowhere near the byte budget, so the count cap governs
    // and the chunking is unchanged from what it always was.
    expect(chunks.length).toBe(Math.ceil(1000 / IN_MAX_COUNT));
  });

  it('never emits an empty chunk', () => {
    for (const n of [0, 1, 2, 199, 200, 201, 372, 1000]) {
      for (const c of chunkForIn(NY(n))) expect(c.length).toBeGreaterThan(0);
    }
    expect(chunkForIn([])).toEqual([]);
  });

  it('gives a single over-budget string a chunk of its own rather than dropping it', () => {
    // It cannot be split, and refusing it silently would be the one outcome
    // worse than a Bad Request.
    const huge = 'x'.repeat(IN_MAX_ENCODED * 2);
    const chunks = chunkForIn(['a', huge, 'b']);
    expect(chunks.flat()).toEqual(['a', huge, 'b']);
    expect(chunks.some((c) => c.length === 1 && c[0] === huge)).toBe(true);
  });

  it('honours caller-supplied bounds', () => {
    expect(chunkForIn(SHORT(10), 3).map((c) => c.length)).toEqual([3, 3, 3, 1]);
    expect(chunkForIn(SHORT(10), 100, 1).length).toBe(10);
  });
});

/**
 * ⭐⭐ AND THE HELPER ONLY HELPS WHERE IT IS CALLED.
 *
 * ⛔ `scripts/sweepCASalaries.js` sent its whole cohort in ONE `.in()` —
 * 449 municipality UUIDs, an ~18 KB request line — and the proxy in front of
 * PostgREST dropped it. Measured against production on 2026-12-28:
 *
 *     300 ids  ~11.2 KB  ok
 *     400 ids  ~14.9 KB  TypeError: fetch failed
 *     483 ids  ~18.0 KB  TypeError: fetch failed
 *
 * ⚠⚠ IT FAILS AS A `TypeError`, NOT A 4xx, so the message does not say what
 * is wrong, and a statewide run of that sweep could not work for ANY year.
 * The `--county` runs that built the existing fleet never hit it, because one
 * county's cohort is small — the bug waited for the first whole-state ask.
 *
 * This file already existed, already tested, already used by three other
 * scripts, and its header already said the bound is ENCODED LENGTH rather
 * than member count. The sweep simply never called it. So the guard below is
 * not about chunking being hard; it is about a helper being easy to not use.
 */
describe('every cohort-sized .in() goes through the chunker', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));

  /**
   * ⚠ Keyed on the SHAPE: `.in(<column>, <identifier>)`, where the identifier
   * is a variable rather than an inline literal. An inline array is visibly
   * bounded at the call site; a variable is where an unbounded cohort hides.
   */
  const COHORT_IN = /\.in\(\s*['"][\w]+['"]\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g;

  /**
   * ⚠⚠ SCOPED TO THE GCC WRITERS, AND THE SCOPE IS AN ADMISSION.
   *
   * Run over all of `scripts/`, this scan returns 72 call sites. Most pass a
   * variable called `chunk`, `batch` or `slice` — they ARE bounded, by a
   * hand-rolled loop rather than by `chunkForIn`, and rewriting seventy
   * scripts is a separate piece of work with its own risk. Widening this guard
   * without doing that work would just teach the next person to add a file to
   * an ignore list.
   *
   * ⬜ So what is NOT covered: every other paginated `.in()` in this repo.
   * They are bounded today by code nothing checks.
   */
  const SCOPE = new Set([
    'scripts/sweepCASalaries.js',
    'scripts/sweepOCSalaries.js',
    'scripts/loadCASalaries.js',
  ]);

  function scriptsWithCohortIn() {
    const out = [];
    for (const dir of [['scripts'], ['scripts', 'lib']]) {
      const d = path.join(root, ...dir);
      for (const f of readdirSync(d)) {
        if (!/\.(mjs|js)$/.test(f)) continue;
        if (!SCOPE.has([...dir, f].join('/'))) continue;
        const raw = readFileSync(path.join(d, f), 'utf8');
        const src = raw.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
        const vars = [...src.matchAll(new RegExp(COHORT_IN.source, 'g'))].map((m) => m[1]);
        if (vars.length) out.push({ rel: [...dir, f].join('/'), src, vars });
      }
    }
    return out;
  }

  it('finds the cohort queries at all, so this cannot pass vacuously', () => {
    const found = scriptsWithCohortIn();
    expect(found.length).toBeGreaterThan(0);
    expect(found.map((f) => f.rel)).toContain('scripts/sweepCASalaries.js');
  }, 30_000);

  /**
   * ⚠ A VISIBLY BOUNDED LIST IS NOT A COHORT. `auditFederalSources.mjs` passes
   * `FEDERAL_REGISTRY_KEYS`, five short strings declared as a literal three
   * lines up — chunking that would be ceremony, and a guard that demanded it
   * would train people to silence this file. What this catches is the list
   * whose SIZE IS NOT VISIBLE AT THE CALL SITE, which is where 449 hid.
   */
  const boundedLiteral = (src, name) =>
    new RegExp(`const\\s+${name}\\s*=\\s*\\[`).test(src);

  const chunkLoop = (src, name) =>
    new RegExp(`for\\s*\\(\\s*const\\s+${name}\\s+of\\s+chunkForIn\\(`).test(src);

  it('⛔ each one is a chunk, or a list whose size you can see', () => {
    const offenders = [];
    for (const { rel, src, vars } of scriptsWithCohortIn()) {
      for (const v of new Set(vars)) {
        if (chunkLoop(src, v) || boundedLiteral(src, v)) continue;
        offenders.push(`${rel}: .in(..., ${v}) is neither chunked nor a bounded literal`);
      }
    }
    expect(offenders, `unchunked cohort queries: ${offenders.join(' | ')}`).toEqual([]);
  }, 30_000);

  it('⚠⚠ and the guard must reject the call exactly as it shipped', () => {
    // scripts/sweepCASalaries.js, before 2026-12-28.
    const shipped = [
      "  const cohortIds = cities.map(c => c.id);",
      "  const { data: existingSal, error: exErr } = await supabase",
      "    .schema('treasury')",
      "    .from('budgets')",
      "    .in('municipality_id', cohortIds);",
    ].join('\n');
    const vars = [...shipped.matchAll(new RegExp(COHORT_IN.source, 'g'))].map((m) => m[1]);
    expect(vars).toEqual(['cohortIds']);
    // Neither escape hatch applies: it is not chunked, and `cities.map(...)`
    // is not a literal whose length a reader can see.
    expect(chunkLoop(shipped, 'cohortIds')).toBe(false);
    expect(boundedLiteral(shipped, 'cohortIds')).toBe(false);
  }, 30_000);
});

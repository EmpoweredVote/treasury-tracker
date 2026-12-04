import type { Municipality } from '../types/budget';

/**
 * Rank entity search results so the government someone meant comes first.
 *
 * ── ⚠⚠ WHY THIS EXISTS: THE CAP MADE IT A VISIBILITY BUG, NOT A TASTE ONE ───
 *
 * `AlphaLanding` filtered on a substring, did NOT sort, and then truncated to
 * the first 50 rows. Order was therefore whatever order the index happened to
 * arrive in, and once a term matched more than 50 governments the survivors
 * were arbitrary. Measured 2026-12-03:
 *
 *     "union"       59 matches     "washington"  56     "franklin"  54
 *
 * all over the cap. So a real city could be absent from its own search, which
 * reads as missing coverage rather than as a ranking problem. Wisconsin's 1,249
 * towns pushed several common names past that line.
 *
 * ── ⭐⭐ RANK ON MATCH QUALITY, NOT ON `entity_type` ─────────────────────────
 *
 * The obvious fix — "cities first, townships last" — is WRONG HERE, because
 * `entity_type` does not mean the same thing in every state. Measured over the
 * live table:
 *
 *     MA  town        306 entities   avg pop 12,119   (Brookline is one)
 *     WI  town      1,247 entities   avg pop  1,310   (unincorporated)
 *     MI  township  1,240 entities   max pop 101,359  (Clinton Charter Twp)
 *
 * A Massachusetts town IS the primary municipality; a Wisconsin town is a
 * survey township. One `town` rule cannot serve both, and demoting the type
 * would bury 306 real municipalities to fix 1,247 small ones.
 *
 * ⭐ What separates them cleanly is the NAME the publisher gives them. The
 * governments someone means when they type "Lincoln" are the ones actually
 * CALLED Lincoln — `Lincoln, CA`, `Lincoln, MA`. The subordinate ones carry a
 * qualifier they were given precisely because they are not unique:
 * `Lincoln, Adams County`, `Lincoln Township, Somerset County`. So an exact
 * name match sorts first and the rest follow by population, and the WI/MA
 * ambiguity never has to be resolved.
 *
 * ⚠ Population is the tiebreak, never the primary key: `Lincoln Park, MI`
 * (38,774) is the largest thing matching "Lincoln" and is a DIFFERENT PLACE.
 * Ranking on size alone puts it above `Lincoln, CA`.
 */

/** Lower sorts first. */
export const EXACT = 0;
export const PREFIX = 1;
export const CONTAINS = 2;
export const STATE_ONLY = 3;

/**
 * How well `m` answers `query`, which must already be lower-cased and trimmed.
 *
 * ⚠ A state-only hit ranks last rather than being dropped: the search box
 * accepts a state as well as a name, and "WI" should still list Wisconsin's
 * governments — just never above something genuinely named "Wi…".
 */
export function matchTier(m: Pick<Municipality, 'name' | 'state'>, query: string): number {
  const name = m.name.toLowerCase();
  if (name === query) return EXACT;
  if (name.startsWith(query)) return PREFIX;
  if (name.includes(query)) return CONTAINS;
  // Nothing in the NAME matched, so this row is here on its state alone —
  // `matches()` guarantees one of the two hit.
  return STATE_ONLY;
}

/** True when this entity matches at all — the same test the filter uses. */
export function matches(m: Pick<Municipality, 'name' | 'state'>, query: string): boolean {
  return m.name.toLowerCase().includes(query) || m.state.toLowerCase().includes(query);
}

/**
 * Order search results best-first.
 *
 * ⚠ Deterministic to the last field. An unstable comparator reorders rows
 * between keystrokes for equally-ranked results, and — because the list is
 * truncated — can change WHICH results are visible without the query changing.
 */
export function compareResults(
  a: Municipality,
  b: Municipality,
  query: string,
): number {
  const tier = matchTier(a, query) - matchTier(b, query);
  if (tier !== 0) return tier;

  // Bigger government first within a tier. A null or 0 population (Iowa's rows
  // carry 0) must not win the comparison, so it sorts last among equals.
  const pop = (b.population ?? 0) - (a.population ?? 0);
  if (pop !== 0) return pop;

  // ⚠ Case-INSENSITIVE on the name. Iowa stores "LINCOLN" and New York stores
  // "Lincoln"; they are the same name, so they must tie here and be separated
  // by state rather than by whichever casing the publisher happened to use.
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    || a.state.localeCompare(b.state);
}

/** Filter + rank in one pass. `query` is trimmed and lower-cased here. */
export function rankMunicipalities<T extends Municipality>(
  municipalities: readonly T[],
  rawQuery: string,
): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  return municipalities
    .filter((m) => matches(m, q))
    .sort((a, b) => compareResults(a, b, q));
}

/**
 * The best `limit` results, plus how many matched in total.
 *
 * ⚠⚠ WHY NOT JUST `rankMunicipalities().slice()`. The caller renders at most a
 * few dozen rows, but a one-character query matches most of the index, and
 * sorting all of it on every keystroke is the expensive part. Measured on a
 * 14,214-row index (2026-12-03):
 *
 *     query   matches   filter only   full sort   this
 *     "a"      13,740       0.84 ms     21.0 ms    2.8 ms
 *     "l"      11,845       0.77 ms     17.4 ms    1.6 ms
 *
 * A full sort crosses a 16.7 ms frame on single letters. This keeps a running
 * best-`limit` instead, which is O(n) in the match count, and its output is
 * byte-identical to sorting everything and slicing — asserted in the tests.
 *
 * ⭐ `total` is counted, never estimated: the landing page shows "N more", and
 * an approximate count there would misstate coverage.
 */
export function topMunicipalities<T extends Municipality>(
  municipalities: readonly T[],
  rawQuery: string,
  limit: number,
): { results: T[]; total: number } {
  const q = rawQuery.trim().toLowerCase();
  if (!q || limit <= 0) return { results: [], total: 0 };

  const best: T[] = [];
  let total = 0;
  for (const m of municipalities) {
    if (!matches(m, q)) continue;
    total++;
    if (best.length < limit) {
      best.push(m);
      // Only worth ordering once the window is full; until then the tail is
      // sorted in one go below.
      if (best.length === limit) best.sort((a, b) => compareResults(a, b, q));
      continue;
    }
    if (compareResults(m, best[limit - 1], q) >= 0) continue;
    // Insert into the window, keeping it ordered.
    best[limit - 1] = m;
    for (let i = limit - 1; i > 0 && compareResults(best[i], best[i - 1], q) < 0; i--) {
      const swap = best[i];
      best[i] = best[i - 1];
      best[i - 1] = swap;
    }
  }
  if (best.length < limit) best.sort((a, b) => compareResults(a, b, q));
  return { results: best, total };
}

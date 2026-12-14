/**
 * SCOPE-01 fund-scope matching.
 *
 * Given a `treasury.budgets.data_source` string and the source→scope registry,
 * return which funds that source's figures cover. Pure: no DB, no filesystem, no
 * network — so the rule that decides whether a figure is comparable to another
 * city's is testable without a database.
 *
 * NO SHEBANG — a `#!` on any module a test imports breaks `npm test` on Windows,
 * and a test guards it (commit 40aa706, and see tests/waSao.test.mjs).
 *
 * ── The failure direction ────────────────────────────────────────────────────
 * THE DEFAULT IS UNKNOWN, and `unknown` is a correct outcome rather than a
 * shortfall. A scope is only ever asserted by an entry that carries the document
 * it was reconciled against. No matching entry, a null `data_source`, an entry
 * with no evidence, placeholder evidence, a match pattern that throws — every one
 * of them yields `unknown`. Nothing is classified by absence, because the
 * destructive direction here is "declare two figures comparable", not "skip".
 *
 * That last property is the whole point. Treasury Tracker's enterprise/ISF name
 * heuristic was validated on exactly ONE city; making an unevidenced entry
 * structurally incapable of reaching the database is what stops that heuristic
 * becoming a fact about MN OSA, Ohio AOS or Transparent Utah.
 *
 * Spec: docs/superpowers/specs/2026-08-16-scope-01-design.md
 * Evidence of record: docs/superpowers/plans/SCOPE-01-RECON.md
 */

/**
 * Which funds a figure covers.
 *
 * ⚠ These values are mirrored by the `budgets_fund_scope_check` CHECK constraint
 * on `treasury.budgets`. A value here that the constraint does not know is a
 * write that fails in production, so a test asserts the two sets are equal.
 *
 * ── A `special_revenue` value existed briefly and was removed ────────────────
 * It was added for `X — MA DLS Schedule A — Special Revenue Funds`, on the
 * strength of that source string. The string is wrong: docs/MA/ holds only
 * GenFundExpenditures/GenFundRevenues extracts, and those 1,560 rows equal
 * `Total Expenditures` in the General Fund file exactly. No row was ever
 * special_revenue. Dropped 2026-08-17 (RECON §4.4).
 *
 * The lesson is the one this module exists to enforce, so it is recorded rather
 * than quietly erased: a scope was inferred from a `data_source` label, which is
 * precisely what `classify()` refuses to let a registry entry do. Read a loader's
 * actual input before believing what its source string calls itself.
 *
 * ── `governmental_operating` was added 2026-11-02, for Virginia ──────────────
 * The VA APA Comparative Report publishes a scope none of the other three names:
 * general government OPERATING activity, with capital projects (Exhibit D), debt
 * service (Exhibit E) and enterprise (Exhibit F) each reported separately and
 * excluded. It is NOT `total_governmental` — D and E are governmental-fund
 * outflows that label would assert are included — and NOT `general_fund`, since
 * the school operating fund is inside it.
 *
 * ⚠ It is added to the vocabulary but deliberately NOT to NON_COMPARABLE_SCOPES.
 * Two VA localities ARE comparable with each other: same publisher, same Notes,
 * same definitions, 161 of them in TT. `areComparable()` already refuses a
 * governmental_operating figure against a total_governmental one by requiring
 * the scopes to be EQUAL, so the blanket flag would buy nothing and would print
 * "not compared across places" on 608 rows that are comparable among themselves.
 * Declaring two figures incomparable without evidence is the same error as
 * declaring them comparable without evidence.
 */
export const SCOPE = Object.freeze({
  GENERAL_FUND: 'general_fund',
  GOVERNMENTAL_OPERATING: 'governmental_operating',
  TOTAL_GOVERNMENTAL: 'total_governmental',
  ALL_FUNDS: 'all_funds',
  UNKNOWN: 'unknown',
});

/** Every legal `fund_scope` value, i.e. the CHECK constraint's set. */
export const SCOPE_VALUES = Object.freeze(Object.values(SCOPE));

/**
 * Scopes that must never appear in a cross-entity comparison.
 *
 * Currently just `unknown`. Kept as a LIST behind `isComparableScope()` rather
 * than collapsed to `scope !== 'unknown'` at each call site, because the set has
 * already changed once this milestone and SCOPE-02 introduces genuine fund slices
 * (a category-level `fund_type`). One definition, one place to extend.
 */
export const NON_COMPARABLE_SCOPES = Object.freeze([SCOPE.UNKNOWN]);

/** True when a scope may be compared across entities. */
export function isComparableScope(scope) {
  return SCOPE_VALUES.includes(scope) && !NON_COMPARABLE_SCOPES.includes(scope);
}

/**
 * May these two figures be drawn against each other?
 *
 * Composes the two axes that decide it: the FUND SCOPE (which funds the figure
 * covers) and the ACCOUNTING BASIS (how it was measured). Neither excuses the
 * other.
 *
 * ── ⚠⚠ THE RULE IS "REFUSE ONLY WHEN BOTH ARE KNOWN AND DIFFERENT" ──────────
 *
 * The inverse is a trap worth naming, because it is the phrasing that sounds
 * more rigorous. "Comparable only if both are known and equal" is defensible
 * in the abstract and catastrophic in practice: `accounting_basis` starts at
 * 100% `unknown` and will stay mostly unknown for a long time — `audit_grade`
 * is 68% unknown today — so that rule would switch off cross-entity comparison
 * across nearly the whole site on the day it shipped.
 *
 * So the gate fires only on a PROVEN mismatch (Duvall cash vs Redmond GAAP;
 * Brown County SD modified cash vs Aberdeen SD GAAP) and is otherwise
 * invisible. This is the same failure-direction discipline the rest of this
 * module uses, pointed at the other error: never declare two figures
 * comparable without evidence, and never declare them INcomparable without
 * evidence either.
 *
 * ⚠ `cash` vs `modified_cash` is also a refusal. "Both non-GAAP, therefore
 * comparable" is the same mistake one level down.
 *
 * @param {{scope: string, accountingBasis?: string|null}} a
 * @param {{scope: string, accountingBasis?: string|null}} b
 * @returns {boolean}
 */
export function isComparablePair(a, b) {
  if (!a || !b) return false;
  if (!isComparableScope(a.scope) || !isComparableScope(b.scope)) return false;
  // ⚠ ADDED 2026-11-02. Until now this function checked only that each scope was
  // individually comparable and then compared the BASES, so it returned true for
  // general_fund against all_funds — the exact claim this module exists to
  // refuse. It has no runtime consumer (SCOPE-02 Task note: "unused elsewhere"),
  // which is why the gap survived; adding a fifth scope value would have widened
  // it. The fund scope is half the predicate's own documented contract.
  if (a.scope !== b.scope) return false;
  const known = (v) => typeof v === 'string' && v !== '' && v !== 'unknown';
  // Absence never blocks. See the warning above.
  if (!known(a.accountingBasis) || !known(b.accountingBasis)) return true;
  return a.accountingBasis === b.accountingBasis;
}

/**
 * @typedef {object} Evidence
 * @property {string} document The independent document reconciled against
 * @property {string} figures  The figures that matched, written out
 */

/**
 * @typedef {object} RegistryEntry
 * @property {string} id                 Stable identifier, unique in the registry
 * @property {RegExp} match              Tested against `data_source`
 * @property {string} scope              One of SCOPE_VALUES
 * @property {Evidence|null} evidence    null means unevidenced, which cannot classify
 */

/**
 * Is this real evidence, or an object left behind as a TODO?
 *
 * Requires both fields to be non-empty after trimming. Without this, the evidence
 * rule would be satisfied by the SHAPE of an object rather than by a
 * reconciliation having actually happened — `evidence: {}` would classify.
 */
function hasEvidence(entry) {
  const e = entry?.evidence;
  if (!e || typeof e !== 'object') return false;
  return typeof e.document === 'string' && e.document.trim() !== ''
      && typeof e.figures === 'string' && e.figures.trim() !== '';
}

/** Is `match` something we can safely call `.test()` on? */
function isUsableMatcher(match) {
  return !!match && typeof match.test === 'function';
}

/**
 * Classify one `data_source` string.
 *
 * Returns the FIRST matching entry's scope, so precedence is the registry's
 * declaration order and a specific pattern can be placed ahead of a general one.
 *
 * @param {string|null|undefined} dataSource
 * @param {RegistryEntry[]} registry
 * @returns {{scope: string, entryId: string|null}} `entryId` is non-null ONLY when
 *   a real classification happened, so a caller can count classifications without
 *   re-deriving the rule.
 */
export function classify(dataSource, registry) {
  const unknown = { scope: SCOPE.UNKNOWN, entryId: null };

  if (typeof dataSource !== 'string' || dataSource.trim() === '') return unknown;
  if (!Array.isArray(registry) || registry.length === 0) return unknown;

  for (const entry of registry) {
    if (!isUsableMatcher(entry?.match)) continue;

    let matched;
    try {
      matched = entry.match.test(dataSource);
    } catch {
      // A malformed pattern blocks its own family and nothing else. Swallowing
      // here is deliberate: the alternative is one bad entry unclassifying the
      // entire table, and validateRegistry() is what surfaces the entry itself.
      continue;
    }
    if (!matched) continue;

    // Matched -- but an unevidenced claim is not allowed to reach the database,
    // whatever its `scope` field says. This is the safety property.
    if (!hasEvidence(entry)) return unknown;
    if (!SCOPE_VALUES.includes(entry.scope)) return unknown;
    if (entry.scope === SCOPE.UNKNOWN) return unknown;

    return { scope: entry.scope, entryId: entry.id };
  }

  return unknown;
}

/**
 * Check the registry is well-formed. Run by the verification harness (Task 8) so a
 * bad entry is caught before it classifies 20,000 rows rather than after.
 *
 * An entry whose declared scope is `unknown` is exempt from the evidence rule —
 * it records "this family is known to be unclassified", and there is nothing to
 * reconcile to.
 *
 * @param {RegistryEntry[]} registry
 * @returns {{ok: boolean, unevidenced: string[], duplicateIds: string[],
 *            badScopes: string[], badMatches: string[], missingIds: number}}
 */
export function validateRegistry(registry) {
  const result = {
    ok: true, unevidenced: [], duplicateIds: [], badScopes: [], badMatches: [], missingIds: 0,
  };
  if (!Array.isArray(registry)) {
    result.ok = false;
    return result;
  }

  const seen = new Set();
  for (const entry of registry) {
    const id = entry?.id;
    if (typeof id !== 'string' || id.trim() === '') {
      result.missingIds += 1;
    } else if (seen.has(id)) {
      if (!result.duplicateIds.includes(id)) result.duplicateIds.push(id);
    } else {
      seen.add(id);
    }

    if (!isUsableMatcher(entry?.match)) result.badMatches.push(id);
    if (!SCOPE_VALUES.includes(entry?.scope)) result.badScopes.push(id);
    else if (entry.scope !== SCOPE.UNKNOWN && !hasEvidence(entry)) result.unevidenced.push(id);
  }

  result.ok = result.unevidenced.length === 0 && result.duplicateIds.length === 0
    && result.badScopes.length === 0 && result.badMatches.length === 0
    && result.missingIds === 0;
  return result;
}

/**
 * Assert the patterns partition the table the way Task 1 measured.
 *
 * ── `opts.only` — writing ONE entry while another is broken ──────────────────
 *
 * The partition is computed over the WHOLE table either way; `only` changes
 * which problems BLOCK, never which are detected. A problem naming the selected
 * entry — wrong count, no expectation, or an overlap it participates in — still
 * blocks. Everything else moves to `deferred`, is printed, and does not stop a
 * write scoped to the selected entry's own sources.
 *
 * ⚠ THIS IS NOT A QUIET `--force`. `--force` writes EVERY entry including the
 * broken ones; `--only` writes exactly one entry and only when that entry is
 * itself clean. The distinction matters because the whole-corpus gate can sit
 * red for a long time on drift the current milestone did not create and cannot
 * adjudicate — which is how Redmond came to publish 22 General Fund rows under
 * `fund_scope='unknown'`, telling readers "we have not verified which funds
 * this figure covers" about figures that had been re-derived and audited.
 * Holding one milestone's correctness hostage to another's bookkeeping is a
 * worse failure than scoping the write.
 */
/**
 * Audit rows that ALREADY carry a scope against the registry.
 *
 * ⚠⚠ THE PARTITION GATE CANNOT SEE THIS. It balances `claimed + unknown =
 * total`, which holds whether or not a CLASSIFIED row was claimed by anyone. So
 * 120 rows sat at `general_fund` with no entry behind them (issue #234) and no
 * harness noticed: the registry's guarantee — that an unevidenced claim is
 * structurally incapable of reaching the database — was enforced on the
 * classifier's write path, and the loaders do not use that path.
 *
 * Two findings, deliberately separated because they mean different things:
 *
 *   unclaimed   a classified row whose data_source matches NO entry. Its scope
 *               rests on nothing a reader can check. This is #234's shape.
 *   mismatched  an entry claims the source but for a DIFFERENT scope than the
 *               table holds — a stale stamp, i.e. the registry was corrected and
 *               the table never re-run.
 *
 * Rows at `unknown` are never reported. An honest unknown is the point of the
 * bucket, not a defect.
 *
 * @param rows [{data_source, fund_scope}]
 * @returns {{unclaimed: {dataSource, scope, rows}[], mismatched: {dataSource, stored, registry, rows}[]}}
 */
export function auditClassified(rows, registry) {
  const unclaimed = new Map();
  const mismatched = new Map();

  for (const r of rows ?? []) {
    const stored = r?.fund_scope;
    if (!stored || stored === SCOPE.UNKNOWN) continue;

    const { scope } = classify(r.data_source, registry);
    if (scope === SCOPE.UNKNOWN) {
      const k = `${r.data_source}\u0000${stored}`;
      if (!unclaimed.has(k)) unclaimed.set(k, { dataSource: r.data_source, scope: stored, rows: 0 });
      unclaimed.get(k).rows += 1;
    } else if (scope !== stored) {
      const k = `${r.data_source}\u0000${stored}\u0000${scope}`;
      if (!mismatched.has(k)) {
        mismatched.set(k, { dataSource: r.data_source, stored, registry: scope, rows: 0 });
      }
      mismatched.get(k).rows += 1;
    }
  }

  const byRows = (a, b) => b.rows - a.rows || a.dataSource.localeCompare(b.dataSource);
  return {
    unclaimed: [...unclaimed.values()].sort(byRows),
    mismatched: [...mismatched.values()].sort(byRows),
  };
}

/**
 * Compare a PREDICTED scope tally against one MEASURED from the table.
 *
 * ⚠ A number printed after a write must be a measurement, not a forecast.
 * `classifyFundScope.mjs` used to print a tally computed from what the registry
 * CLAIMS, under the heading "verify in SQL" — and the SQL did not match:
 * predicted `general_fund 77,792 / unknown 10,771`, measured `77,912 / 10,651`.
 * The write updates matched rows and leaves everything else alone, so the two
 * disagree by however many rows carry a scope no entry claims. That count is not
 * constant, which makes the discrepancy read like drift (see issue #234).
 *
 * A verification instruction nobody can satisfy trains people to skip
 * verification, which is the same defect class as a harness that false-alarms.
 *
 * Scopes present on one side only count as zero on the other, so a bucket that
 * drops to zero shows as a delta instead of vanishing from the report.
 *
 * @returns {{ok: boolean, deltas: {scope, predicted, measured, delta}[]}}
 *          deltas are non-zero only, largest absolute difference first.
 */
export function compareTallies(predicted = {}, measured = {}) {
  const scopes = new Set([...Object.keys(predicted), ...Object.keys(measured)]);
  const deltas = [];
  for (const scope of scopes) {
    const p = Number(predicted[scope] ?? 0);
    const m = Number(measured[scope] ?? 0);
    if (p !== m) deltas.push({ scope, predicted: p, measured: m, delta: m - p });
  }
  deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.scope.localeCompare(b.scope));
  return { ok: deltas.length === 0, deltas };
}

export function checkPartition({ byEntry, unknownRows, overlaps }, totalRows, opts = {}) {
  const EXPECTED_ROWS = opts.expected ?? {};
  const only = opts.only ?? null;
  const unreachable = new Set((opts.registry ?? [])
    .filter((e) => e?.scope === SCOPE.UNKNOWN).map((e) => e.id));
  const problems = [];
  let claimed = 0;

  for (const [id, g] of byEntry) {
    claimed += g.rows;
    const want = EXPECTED_ROWS[id];
    if (want === undefined) {
      problems.push(`entry "${id}" claims ${g.rows} rows but has no EXPECTED_ROWS entry — add it to the recon doc first`);
    } else if (g.rows > want) {
      problems.push(`entry "${id}" claims ${g.rows} rows, MORE than the ${want} Task 1 recorded — OVER-MATCHING, fix the pattern`);
    } else if (g.rows < want) {
      problems.push(`entry "${id}" claims ${g.rows} rows, FEWER than the ${want} Task 1 recorded — pattern too narrow, or rows changed`);
    }
  }
  for (const id of Object.keys(EXPECTED_ROWS)) {
    // ⚠ An expectation of EXACTLY 0 means "registered, not yet loaded": the
    // registry entry and its pattern have shipped but the loader has not run.
    // Without this, adding a registry entry ahead of its load breaks the gate
    // for EVERY family — which is how someone reaches for --force, and a gate
    // that cannot run is measuring nothing. A non-zero expectation that
    // matched nothing is still a problem, which is the case this must not
    // weaken.
    if (EXPECTED_ROWS[id] === 0) continue;
    // ⚠ An entry whose scope is UNKNOWN can never appear in byEntry: classify()
    // returns a null entryId for it, so its rows land in `unknownRows`. Its
    // expectation is recorded anyway (every entry must carry one, and the
    // number is true), and fundScopeExpectations.mjs documents such entries as
    // STRUCTURALLY UNREACHABLE. Reporting them as unmatched held the gate red
    // on every run (until 2026-12-14). Skipped only when the caller passes the
    // registry, so the skip is decided by the entry's own scope, never by a
    // list someone has to keep in step.
    if (unreachable.has(id)) continue;
    if (!byEntry.has(id)) problems.push(`EXPECTED_ROWS has "${id}" but no source matched it`);
  }
  if (claimed + unknownRows !== totalRows) {
    problems.push(`claimed ${claimed} + unknown ${unknownRows} = ${claimed + unknownRows}, not the table's ${totalRows}`);
  }
  for (const o of overlaps) {
    problems.push(`"${o.src}" matches ${o.hits.length} entries [${o.hits.join(', ')}] — "${o.hits[0]}" wins and shadows the rest`);
  }

  if (!only) return { ok: problems.length === 0, problems, deferred: [], claimed };

  // A problem BLOCKS only if it names the selected entry. The id is matched as
  // a whole word so "wa-sao" cannot be shadowed by a longer id containing it.
  const re = new RegExp(`(^|[^a-z0-9-])${only.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9-]|$)`);
  const blocking = problems.filter((m) => re.test(m));
  const deferred = problems.filter((m) => !re.test(m));
  if (!byEntry.has(only)) {
    blocking.push(`--only "${only}" matches no registry entry that claimed any row`);
  }
  return { ok: blocking.length === 0, problems: blocking, deferred, claimed };
}

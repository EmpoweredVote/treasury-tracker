/**
 * Which source families are registered, and the patterns the database uses to
 * ask the same question.
 *
 * NO SHEBANG — a test imports this module, and a shebang in scripts/lib/
 * breaks the Vite transform on a CRLF checkout (see tests/waSao.test.mjs).
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * A loader writes rows, the axis columns default to `unknown` because no
 * registry entry matches the new `data_source`, and no gate reads the axis
 * columns at load time. Hawaii shipped that way twice. Measured 2026-11-01:
 * 1,302 rows are `unknown` on all four axes, nobody having chosen that.
 *
 * ── ⚠⚠⚠ THE FOUR RULES THIS GETS WRONG IF YOU CHANGE IT CARELESSLY ─────────
 *
 * 1. IT TESTS FOR A MATCH, NEVER FOR A NON-`unknown` VALUE. 24,778 rows are
 *    honestly `unknown` on audit grade and that is CORRECT — SCOPE-01
 *    classified 33.2% as unknown rather than guess. A family whose considered,
 *    cited answer is `unknown` is REGISTERED. This is why the module does not
 *    reuse `budgetAxes.matchFor()`, which returns `{entryId: null}` for an
 *    `unknown` entry and so cannot tell "nothing matched" from "something
 *    matched and the answer is unknown".
 *
 * 2. THREE AXES, NOT FOUR. Measured across all 5,929 live families: only 62
 *    (1.0%), 62 rows of 585,631, match all four. `accounting_basis` has five
 *    entries, covers 374 families, and is `unknown` on 99.94% of rows. An
 *    all-four gate refuses every loader in the repo — a shutdown, not a gate.
 *    The active three pass for 1,966 families / 530,717 rows (90.6%).
 *
 * 3. POSTGRES TAKES THE PATTERNS VERBATIM. `~` uses ARE, not bare POSIX ERE,
 *    so `(?:…)`, `\d{4}`, escaped parens and the em dash all work unchanged.
 *    Only the JS `i` flag needs expressing, as an inline `(?i)`. Translating
 *    the patterns would add exactly the drift surface the gate exists to
 *    prevent: a pattern that silently fails to match is a green check over
 *    unlabelled data.
 *
 * 4. ⛔⛔ THE REGISTRIES ARE THE SOURCE. THE MIRROR IS WHAT THE GATE READS.
 *    `treasury.registered_source_families` is a COPY of these files, pushed
 *    by `syncRegisteredFamilies.mjs`, which somebody has to remember to run.
 *    A check that asks THESE FILES answers a different question from the
 *    gate, and the difference is invisible until a load is refused.
 *
 *    Measured 2026-12-09: seven Nebraska municipal entries were added, the
 *    suite went green, the dry run came back clean, and the gate refused
 *    row 1 of 3,076 because the mirror had never been synced. Rule 2 of
 *    this very file — "a preflight that disagrees with the gate is worse
 *    than no preflight" — was already written down. It was written before
 *    the mirror existed, and nothing re-asked the question when it arrived.
 *
 *    ⭐ So `assertRegisteredFamilies` reads the mirror for any family that
 *    is NEW, and `preflightFamilies` is the shape a loader calls. Add the
 *    call, not a copy of the check: a copy closes the hole for one loader
 *    out of the forty that call the RPC, and looks like a fix.
 */

import { AUDIT_GRADE_REGISTRY } from '../data/auditGradeRegistry.mjs';
import { FUND_SCOPE_REGISTRY } from '../data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../data/basisRegistry.mjs';
import { ACCOUNTING_BASIS_REGISTRY } from '../data/accountingBasisRegistry.mjs';

/**
 * The axes the gate requires. `accounting_basis` is deliberately absent —
 * see rule 2 above. It is still mirrored and still reported, just not required.
 */
export const ACTIVE_AXES = Object.freeze(['audit_grade', 'fund_scope', 'basis']);

const REGISTRIES = Object.freeze({
  audit_grade: AUDIT_GRADE_REGISTRY,
  fund_scope: FUND_SCOPE_REGISTRY,
  basis: BASIS_REGISTRY,
  accounting_basis: ACCOUNTING_BASIS_REGISTRY,
});

/**
 * The id of the entry matching `dataSource` on each axis, or null.
 *
 * @param {string} dataSource
 * @param {Record<string, Array<{id: string, match: RegExp}>>} [registries]
 * @returns {{audit_grade: string|null, fund_scope: string|null,
 *            basis: string|null, accounting_basis: string|null}}
 */
export function matchedAxes(dataSource, registries = REGISTRIES) {
  const out = {};
  const name = typeof dataSource === 'string' ? dataSource.trim() : '';
  for (const axis of Object.keys(registries)) {
    out[axis] = null;
    if (!name) continue;
    for (const entry of registries[axis] ?? []) {
      if (!(entry?.match instanceof RegExp)) continue;
      let hit;
      // A malformed pattern blocks its own family and nothing else — the same
      // rule budgetAxes.matchFor follows.
      try { hit = entry.match.test(name); } catch { continue; }
      if (hit) { out[axis] = entry.id; break; }
    }
  }
  return out;
}

/** The ACTIVE axes this family fails. Empty means registered. */
export function missingAxes(dataSource, registries = REGISTRIES) {
  const m = matchedAxes(dataSource, registries);
  return ACTIVE_AXES.filter((axis) => m[axis] == null);
}

/**
 * Every registry entry as a row the database can match with `~`.
 * @returns {Array<{axis: string, entry_id: string, pattern: string}>}
 */
export function mirrorRows(registries = REGISTRIES) {
  const rows = [];
  for (const [axis, registry] of Object.entries(registries)) {
    for (const entry of registry ?? []) {
      if (!(entry?.match instanceof RegExp)) continue;
      rows.push({ axis, entry_id: entry.id, pattern: patternFor(entry) });
    }
  }
  return rows;
}

/**
 * One JS RegExp as the one Postgres pattern the mirror stores for it.
 *
 * ⚠ NAMED, because two things now need it and a second copy of this
 * three-line encoding is exactly how a mirrored pattern drifts from the
 * pattern it was mirrored from.
 */
function patternFor(entry) {
  return (entry.match.flags.includes('i') ? '(?i)' : '') + entry.match.source;
}

const mirrorKey = (r) => `${r.axis}\u0000${r.entry_id}`;

/**
 * Every registry entry that CLAIMS this family name, keyed by axis.
 *
 * ⚠⚠ Unlike `matchedAxes`, this does NOT stop at the first hit. The gate asks
 * `EXISTS (SELECT 1 FROM registered_source_families WHERE name ~ pattern)`,
 * so on each axis ANY mirrored claimant is enough — stopping at the first
 * would refuse a family the gate accepts.
 */
function claimantsFor(name, registries = REGISTRIES) {
  const out = {};
  for (const [axis, registry] of Object.entries(registries)) {
    out[axis] = [];
    for (const entry of registry ?? []) {
      if (!(entry?.match instanceof RegExp)) continue;
      let hit;
      // A malformed pattern blocks its own family and nothing else — the
      // same rule matchedAxes follows.
      try { hit = entry.match.test(name); } catch { continue; }
      if (hit) out[axis].push({ axis, entry_id: entry.id, pattern: patternFor(entry) });
    }
  }
  return out;
}

/**
 * ⭐⭐⭐ WOULD THE GATE ACCEPT THESE FAMILIES? Asked of the DATABASE MIRROR,
 * which is the only copy the gate reads.
 *
 * ⛔⛔ WHAT THIS EXISTS FOR, 2026-12-09. The registries under scripts/data/
 * are the SOURCE; `treasury.registered_source_families` is the COPY the gate
 * matches against, and `syncRegisteredFamilies.mjs` is the only thing that
 * moves one to the other. Seven Nebraska municipal entries were added, the
 * suite went green, the dry run came back clean — and a 3,076-row load was
 * refused on row 1, because nobody had run the sync. Every check in the repo
 * had asked the registries. None had asked the mirror.
 *
 * ⚠⚠ IT EVALUATES THE REPO'S OWN RegExp OBJECTS AND COMPARES PATTERNS AS
 * STRINGS. It never rebuilds a RegExp from a mirrored pattern. That matters:
 * a mirrored pattern carries a leading `(?i)` that Postgres understands and
 * `new RegExp` throws on, so a rebuild has to decode it, and a rebuild that
 * silently failed would make every case-insensitive entry look like it claims
 * nothing — the same silence this function exists to remove.
 *
 * ⚠ THREE AXES, NOT FOUR, because the gate uses three. `accounting_basis` is
 * `unknown` on 99.94% of rows and some families are deliberately absent from
 * it. Checking it here would refuse families the gate ACCEPTS, which is the
 * inverse harm and corrodes the check just as fast.
 *
 * ⚠ A name NO registry entry claims is not this function's business — that is
 * `familyRefusalReason`. This one asks only whether the answers the repo
 * already has have reached the database.
 *
 * @param {string[]} names every data_source the caller may write
 * @param {{axis:string, entry_id:string, pattern:string}[]} mirror as READ
 *   FROM THE DATABASE. Passing `mirrorRows()` compares the registries with
 *   themselves, which is the one check that can never fail.
 * @returns {{ok: boolean, missing: {axis:string,entry_id:string,drifted:boolean}[],
 *            message: string|null}}
 */
export function checkMirrorFor(names, mirror, registries = REGISTRIES) {
  const have = new Map((Array.isArray(mirror) ? mirror : []).map((r) => [mirrorKey(r), r]));
  const missing = [];
  const reported = new Set();

  for (const name of (Array.isArray(names) ? names : [names]).filter(Boolean)) {
    const claims = claimantsFor(name, registries);
    for (const axis of ACTIVE_AXES) {
      const list = claims[axis] ?? [];
      if (!list.length) continue;
      // ⭐ ANY mirrored claimant satisfies the axis, as it does for the gate.
      if (list.some((e) => have.get(mirrorKey(e))?.pattern === e.pattern)) continue;
      for (const e of list) {
        const k = mirrorKey(e);
        if (reported.has(k)) continue;
        reported.add(k);
        // ⚠ A pattern that DRIFTED is as bad as one absent and harder to see:
        // the entry_id is there and looks right while the gate matches on a
        // stale regex.
        missing.push({ axis, entry_id: e.entry_id, drifted: have.has(k) });
      }
    }
  }

  if (!missing.length) return { ok: true, missing: [], message: null };
  return {
    ok: false,
    missing,
    message: `${missing.length} registry entr(ies) claiming a family about to be written `
      + 'are not in the database mirror, so the write gate would refuse every row:\n'
      + missing.map((m) => `    ${m.axis}/${m.entry_id}${m.drifted ? ' (PATTERN DRIFTED)' : ''}`)
        .join('\n')
      + '\n  Run: node scripts/syncRegisteredFamilies.mjs',
  };
}

/**
 * The mirror as the database actually holds it.
 *
 * ⚠⚠ A SHORT READ IS WORSE THAN A CRASH — it would report drift that is not
 * there, which is the loudest possible false alarm and the fastest way to
 * get a gate switched off. So the row count is asserted against an exact
 * count, the same discipline syncRegisteredFamilies.mjs applies.
 *
 * ⚠ NOT PAGED, deliberately: one row per registry entry, ~130 today. Paging
 * would need an ordering chain ending on a column this table does not have
 * (its key is the composite axis+entry_id).
 */
export async function readRegistryMirror(client) {
  const { data, error, count } = await client.schema('treasury')
    .from('registered_source_families')
    .select('axis,entry_id,pattern', { count: 'exact' })
    .order('axis').order('entry_id');
  if (error) throw new Error(`registry mirror read failed: ${error.message}`);
  if (typeof count === 'number' && (data ?? []).length !== count) {
    throw new Error(`registry mirror read truncated: ${(data ?? []).length} of ${count} rows `
      + '— refusing to judge the mirror on a short read');
  }
  return data ?? [];
}

/**
 * Why this family may not be written, or null if it may.
 *
 * ⚠⚠ GRANDFATHERING IS DELIBERATE. The goal is that a loader cannot write
 * rows for a family NO registry entry matches; the non-goal is draining the
 * existing backlog. Only 1,966 of 5,929 live families (33.2%) match all three
 * active axes today, so a bare rule would refuse 2,150 existing families on
 * their next write — including a run whose whole purpose is to fix bad data.
 * A family already present in the database is let through, and its debt is
 * held flat by the provenance ratchet instead.
 *
 * ⭐ This does NOT weaken the enumerated-year design. "… (FY2026 actual, GAAP
 * basis)" is a different `data_source` string, so a year outside a registry's
 * window is a NEW family and is refused — which is exactly why the years are
 * enumerated rather than written `FY\d{4}`.
 *
 * @param {string} dataSource
 * @param {{exists?: boolean, fiscalYears?: number[]}} opts
 *   `exists` — is this data_source already in treasury.budgets?
 * @returns {string|null} the refusal, ready to print, or null to proceed
 */
export function familyRefusalReason(dataSource, opts = {}) {
  const name = typeof dataSource === 'string' ? dataSource.trim() : '';
  if (!name) return 'refusing to write a row with a blank data_source.';
  if (opts.exists) return null;

  const missing = missingAxes(name, opts.registries);
  if (missing.length === 0) return null;

  return [
    `unregistered source family: ${name}`,
    `  unmatched: ${missing.join(', ')}`,
    '',
    '  Nothing was written. This family has never been classified, so its rows',
    '  would publish with no provenance label and no gate would notice.',
    '',
    `  Add an entry to each of: ${missing.map((a) => `scripts/data/${AXIS_FILE[a]}`).join(', ')}`,
    '  then run: node scripts/syncRegisteredFamilies.mjs',
    '',
    suggestEntry(name, opts.fiscalYears ?? []),
  ].join('\n');
}

/**
 * ⭐⭐⭐ THROW BEFORE A LOADER SPENDS ANYTHING, IF THE GATE WOULD REFUSE.
 *
 * ⚠⚠⚠ CALL THIS FIRST — before fetching, scanning or downloading. For
 * `loadUtahTransparency.js --rollup` that means before the BigQuery scan,
 * which is billed. A refusal after the scan has already cost money, and the
 * operator, with nothing written, re-runs it.
 *
 * It asks the SAME TWO QUESTIONS THE GATE ASKS, in the gate's order:
 *
 *   1. Is this family already in treasury.budgets? Then it is grandfathered
 *      and nothing else is checked — the goal is that a loader cannot write a
 *      family NO registry matches, not draining the backlog.
 *   2. For a NEW family: do the three active axes match — in the repo
 *      registries AND in the database mirror the gate actually reads?
 *
 * ⛔⛔ STEP 2's SECOND HALF WAS MISSING UNTIL 2026-12-09, and that is the
 * whole reason this function was rewritten. It checked the repo registries
 * only. Seven Nebraska municipal entries were added, this preflight said
 * "registered" — correctly, of the repo — and the gate refused all 3,076
 * rows, because `syncRegisteredFamilies.mjs` had not been run and the mirror
 * the gate reads did not have them.
 *
 * ⚠⚠ THE RULE WAS ALREADY WRITTEN DOWN HERE: "a preflight that disagrees
 * with the gate is worse than no preflight, because it teaches people the
 * check is noise." It was written before the mirror existed, and nothing
 * re-asked the question when the mirror arrived. A rule in a comment is not
 * a control.
 *
 * ⚠⚠ THIS IS A COURTESY, NEVER THE ENFORCEMENT. The RPC refuses too. Do not
 * drop that half on the grounds that every current loader calls this: the
 * whole premise is the loader written next year by someone who never read it.
 *
 * @param {object|null} client supabase client, or null to check the repo only
 * @param {string} dataSource the family about to be written
 * @param {{fiscalYears?: number[], registries?: object,
 *          warn?: (msg: string) => void}} [opts]
 */
export async function assertRegisteredFamily(client, dataSource, opts = {}) {
  return assertRegisteredFamilies(client, [dataSource], opts);
}

/**
 * ⭐⭐ The same question for every family one loader can write, with ONE
 * mirror read instead of one per name.
 *
 * ⚠ A loader that writes five families — as the Nebraska municipal route
 * does — would otherwise read the mirror five times to learn one fact.
 *
 * @param {object|null} client
 * @param {string[]} names every data_source this loader can write
 * @param {{fiscalYears?: number[], registries?: object,
 *          warn?: (msg: string) => void}} [opts]
 */
export async function assertRegisteredFamilies(client, names, opts = {}) {
  const warn = typeof opts.warn === 'function' ? opts.warn : ((m) => console.warn(m));
  const list = (Array.isArray(names) ? names : [names]);
  const newFamilies = [];

  for (const dataSource of list) {
    // A blank name is wrong whatever the probe says, so it is checked first.
    const blank = typeof dataSource !== 'string' || dataSource.trim() === '';
    if (blank) throw new Error(familyRefusalReason(dataSource, opts));

    let exists = false;
    if (client) {
      const { data, error } = await client.schema('treasury').from('budgets')
        .select('id').eq('data_source', dataSource).limit(1);
      // ⚠⚠ A FAILED PROBE MUST NOT BECOME A FALSE REFUSAL. Without the family's
      // presence we cannot tell grandfathered from new, and defaulting to "new"
      // would tell someone re-running a long-standing loader that their source
      // "has never been classified" — wrong, alarming, and caused by a
      // connection blip. The RPC is the real gate and still applies, so the
      // preflight stands aside rather than guessing.
      if (error || !Array.isArray(data)) continue;
      exists = data.length > 0;
    }

    const reason = familyRefusalReason(dataSource, { ...opts, exists });
    if (reason) throw new Error(reason);
    // ⚠ Grandfathered families never reach the mirror check — the gate skips
    // the registry test for them entirely, so asking would refuse a re-run of
    // a long-standing loader during somebody else's unsynced work.
    if (!exists) newFamilies.push(dataSource);
  }

  if (!client || !newFamilies.length) return;

  let mirror;
  try {
    mirror = await readRegistryMirror(client);
  } catch (err) {
    // ⚠⚠ STAND ASIDE, BUT SAY SO. The same reasoning as the existence probe:
    // a connection blip must not read as drift. Silence, though, is the shape
    // of every defect this check was born from, so an inconclusive answer is
    // spoken rather than swallowed.
    warn(`⚠ could not read the registry mirror (${err.message}). The write gate reads `
      + 'that mirror, so it may still refuse these families. Check with: '
      + 'node scripts/syncRegisteredFamilies.mjs --check');
    return;
  }

  const verdict = checkMirrorFor(newFamilies, mirror, opts.registries);
  if (!verdict.ok) throw new Error(verdict.message);
}

/**
 * ⭐⭐ THE SHAPE A LOADER NEEDS: ask, print the answer either way, and hand
 * back a verdict rather than taking the decision.
 *
 * ⚠⚠ THIS WRAPPER LIVED IN ONE LOADER FIRST. Twenty lines of printing and an
 * exit code — nothing clever — which is exactly the kind of code that gets
 * copied into the next loader with one line quietly different. The check
 * belongs in one place and so does the way a loader asks it.
 *
 * ⛔ IT NEVER CALLS `process.exit`. That decision is the caller's, and an
 * abrupt exit while supabase-js still holds a socket trips a libuv assertion
 * on Windows and reports 127 instead of 1 — a measured failure in this repo
 * (see syncRegisteredFamilies.mjs), not a hypothetical.
 *
 * ⚠ It REPORTS rather than throws so a dry run can go on to the other half of
 * its rehearsal. A rehearsal that stopped here would hide the entity
 * resolution and the never-overwrite guard, which are the two things a dry
 * run exists to exercise.
 *
 * @param {object|null} client
 * @param {string[]} names every data_source this loader can write
 * @param {{log?: Function, error?: Function, warn?: Function,
 *          fiscalYears?: number[], registries?: object}} [opts]
 * @returns {Promise<boolean>} true when the gate would accept every name
 */
export async function preflightFamilies(client, names, opts = {}) {
  const log = typeof opts.log === 'function' ? opts.log : ((m) => console.log(m));
  const err = typeof opts.error === 'function' ? opts.error : ((m) => console.error(m));
  const list = (Array.isArray(names) ? names : [names]);
  try {
    // ⚠ An inconclusive mirror read warns rather than refuses, and the
    // warning goes to the LOADER's stream. On console.warn it would land
    // somewhere the operator may not be watching — the same silence in a
    // different costume.
    await assertRegisteredFamilies(client, list, { warn: err, ...opts });
    const count = `all ${list.length} famil${list.length === 1 ? 'y' : 'ies'}`;
    // ⛔⛔ SAY WHICH QUESTION WAS ACTUALLY ANSWERED. Without a client the
    // mirror — the only thing the gate matches against — was never read, so
    // claiming the gate's check here would be the very sentence the municipal
    // dry run printed before the gate refused row 1 of 3,076. Several loaders
    // hold a null client until --commit, so this is a real path, not a corner.
    log(client
      ? `  preflight: ${count} pass the same check the write gate applies`
      : `  preflight: ${count} match the registries in this repo. ⚠ NO CLIENT, so the `
        + 'database mirror the gate actually matches against was NOT CHECKED — run '
        + 'node scripts/syncRegisteredFamilies.mjs --check');
    return true;
  } catch (e) {
    err(`\n⛔ ${e.message}`);
    return false;
  }
}

const AXIS_FILE = Object.freeze({
  audit_grade: 'auditGradeRegistry.mjs',
  fund_scope: 'fundScopeRegistry.mjs',
  basis: 'basisRegistry.mjs',
  accounting_basis: 'accountingBasisRegistry.mjs',
});

/** Regex-escape a literal family name. */
function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The paste-ready registry entry a refusal hands back.
 *
 * ⚠ The two blanks are deliberate and are the whole point: the machine fills
 * in what it knows (the exact family name, the years actually present in this
 * load) and leaves the value and the evidence to a human, because asserting
 * "audited" means naming the opinion you read. `validateAxisRegistry` enforces
 * that an entry whose value is not `unknown` carries evidence.
 *
 * ⚠⚠ The years are ENUMERATED, never `FY\d{4}`. A bare year class grades a
 * future filing the moment it loads, off a document nobody has opened.
 */
export function suggestEntry(dataSource, fiscalYears = []) {
  const years = [...new Set(fiscalYears)].filter(Number.isFinite).sort((a, b) => a - b);
  const name = escapeRe(dataSource);

  // ⚠ REPLACE EVERY OCCURRENCE. Several real family names carry the year
  // twice ("… FY2024 actual (FY2024 basis)"); substituting only the first
  // leaves a hard-coded year behind, so the entry matches one year while
  // claiming a window.
  const substituted = years.length
    ? name.replace(/FY\d{4}/g, `FY(?:${years.join('|')})`)
    : name;
  const didSubstitute = substituted !== name;
  const pattern = `/^${substituted}$/`;

  // ⚠⚠ The note only appears if a year class was actually written. A
  // "Years read" comment beside a pattern with no year in it says the window
  // was enumerated when nothing was — a lie in the one artifact whose whole
  // job is to be checkable.
  let yearNote = '';
  if (didSubstitute) {
    yearNote = `  // Years read: ${years.join(', ')}. ENUMERATE them — a bare FY\\d{4}\n`
      + '  // would grade a future filing off a document nobody has opened.\n';
  } else if (years.length) {
    // ⚠ The name carries no year, so one entry covers every year of this
    // family — there is nothing to enumerate and claiming otherwise would be
    // the lie this branch exists to avoid. Say what IS true: which years this
    // load held, and that the answer must therefore be year-invariant.
    yearNote = `  // Years in this load: ${years.join(', ')}. This family's name carries no\n`
      + '  // year, so ONE entry answers for every year — only correct if the answer\n'
      + '  // really is a property of the publisher rather than of one document.\n';
  }
  return [
    '{',
    `  id: '<short-kebab-id>',`,
    `  match: ${pattern},`,
    yearNote + `  value: TODO,   // one of the axis's legal values`,
    '  evidence: {',
    `    document: '',  // what you read, where it came from, and any caveat`,
    `    figures: '',   // the proof, and anything that corroborates it`,
    '  },',
    '},',
  ].join('\n');
}

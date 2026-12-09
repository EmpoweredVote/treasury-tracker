/**
 * The preflight: the same answer the RPC will give, before a loader spends
 * anything.
 *
 * ⚠⚠⚠ WHY IT EXISTS AT ALL. A refusal at write time arrives AFTER the loader
 * has done its expensive work. `loadUtahTransparency.js --rollup` bills a
 * BigQuery scan BEFORE it writes, so an armed gate over an unregistered Utah
 * gives scan → pay → refuse → write nothing, and an operator with nothing to
 * show for it re-runs. The 2026-06-19 incident was 622 jobs and ~21.2 TiB in
 * ten hours, ≈ $132, on an unfunded nonprofit.
 *
 * ⚠⚠ THE PREFLIGHT MUST AGREE WITH THE GATE. A preflight that says yes where
 * the RPC says no is worse than none — it teaches people the check is noise.
 * So it applies the SAME two rules: the three active axes must match, UNLESS
 * the family already exists in the database (grandfathered).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import {
  familyRefusalReason, assertRegisteredFamily, assertRegisteredFamilies,
  checkMirrorFor, mirrorRows, preflightFamilies,
} from '../scripts/lib/registeredFamilies.mjs';

/** A client whose existence probe behaves as told. */
function stubClient(result) {
  return {
    schema: () => ({
      from: () => ({
        select: () => ({ eq: () => ({ limit: async () => result }) }),
      }),
    }),
  };
}

const REGISTERED = 'Ohio Auditor of State Summarized Annual Financial Reports';
const UNKNOWN_FAMILY = 'Wisconsin DOR Municipal Report';

describe('familyRefusalReason', () => {
  it('passes a family registered on all three active axes', () => {
    expect(familyRefusalReason(REGISTERED, { exists: false })).toBeNull();
  });

  it('refuses a family no registry entry matches', () => {
    const r = familyRefusalReason(UNKNOWN_FAMILY, { exists: false });
    expect(r).toBeTruthy();
    expect(r).toContain(UNKNOWN_FAMILY);
  });

  it('names exactly which axes are unmatched', () => {
    const r = familyRefusalReason(UNKNOWN_FAMILY, { exists: false });
    expect(r).toContain('audit_grade');
    expect(r).toContain('fund_scope');
    expect(r).toContain('basis');
  });

  // ⚠⚠ GRANDFATHERING. The gate's goal is that a loader cannot write rows for
  // a family no registry matches; its non-goal is draining the backlog. A
  // bare three-axis rule would refuse 2,150 existing families on their next
  // write — including a run whose whole purpose is to FIX bad data. Measured:
  // only 1,966 of 5,929 families (33.2%) pass all three today.
  it('lets an already-present family through, so existing data stays fixable', () => {
    expect(familyRefusalReason(UNKNOWN_FAMILY, { exists: true })).toBeNull();
  });

  // ⭐ And the enumerated-year design still bites, because a new year is a new
  // data_source STRING and therefore a new family.
  it('still refuses a year outside a registry\'s enumerated window', () => {
    const read = 'Los Angeles ACFR — General Fund Revenue by Source (FY2023 actual, GAAP basis)';
    const unread = 'Los Angeles ACFR — General Fund Revenue by Source (FY2026 actual, GAAP basis)';
    expect(familyRefusalReason(read, { exists: false })).toBeNull();
    expect(familyRefusalReason(unread, { exists: false })).toBeTruthy();
  });

  it('hands back a paste-ready entry, not just a complaint', () => {
    const r = familyRefusalReason(UNKNOWN_FAMILY, { exists: false, fiscalYears: [2023, 2024] });
    expect(r).toContain('match:');
    expect(r).toContain('evidence:');
    expect(r).toMatch(/2023/);
  });

  it('refuses a blank or missing family name rather than passing it', () => {
    for (const bad of ['', '   ', null, undefined]) {
      expect(familyRefusalReason(bad, { exists: false }), String(bad)).toBeTruthy();
    }
  });

  // ⚠ accounting_basis is NOT required — it has 5 entries and is unknown on
  // 99.94% of rows. Requiring it would refuse every loader in the repo.
  it('does not require accounting_basis', () => {
    expect(familyRefusalReason('CA State Controller - Revenues', { exists: false })).toBeNull();
  });
});

describe('assertRegisteredFamily', () => {
  it('throws for a new unregistered family', async () => {
    await expect(assertRegisteredFamily(stubClient({ data: [], error: null }), UNKNOWN_FAMILY))
      .rejects.toThrow(/unregistered source family/);
  });

  it('passes a family the probe finds', async () => {
    await expect(assertRegisteredFamily(stubClient({ data: [{ id: 'x' }], error: null }), UNKNOWN_FAMILY))
      .resolves.toBeUndefined();
  });

  // ⚠⚠ A TRANSIENT PROBE FAILURE MUST NOT BECOME A FALSE REFUSAL. If the
  // existence query errors, the preflight cannot tell a grandfathered family
  // from a new one — and defaulting to "new" would tell someone re-running a
  // long-standing loader that their source "has never been classified",
  // which is both wrong and alarming. The RPC is the real gate and still
  // applies, so the right move is to stand aside.
  it('stands aside when the existence probe fails, rather than refusing', async () => {
    const broken = stubClient({ data: null, error: { message: 'connection reset' } });
    await expect(assertRegisteredFamily(broken, UNKNOWN_FAMILY)).resolves.toBeUndefined();
  });

  it('still refuses a blank name even when the probe fails', async () => {
    const broken = stubClient({ data: null, error: { message: 'connection reset' } });
    await expect(assertRegisteredFamily(broken, '')).rejects.toThrow(/blank data_source/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// ⛔⛔⛔ THE PREFLIGHT ASKED THE WRONG SOURCE, AND THAT IS WHY IT AGREED WITH
// NOBODY.
//
// What happened, 2026-12-09. The axis registries under scripts/data/ have a
// MIRROR in the database — `treasury.registered_source_families` — and THAT
// is what the gate inside `treasury_sync_city_budget` matches against. The
// repo registries are only the source the mirror is pushed FROM, by
// `syncRegisteredFamilies.mjs`, which somebody has to remember to run.
//
// `assertRegisteredFamily` read the REPO registries. So for seven freshly
// added Nebraska municipal entries it answered "registered" — correctly, of
// the repo — while the gate, reading a mirror nobody had synced, refused
// every row. The suite was green, the dry run was clean, and a 3,076-row
// load died on row 1.
//
// ⚠⚠ THIS MODULE'S OWN DOC COMMENT ALREADY FORBADE IT: "a preflight that
// disagrees with the gate is worse than no preflight, because it teaches
// people the check is noise." The rule was written down and the code did not
// follow it — the mirror did not exist when the rule was written, and
// nothing re-asked the question when it arrived.
//
// ⭐ So the preflight asks the mirror. Every loader that already calls it
// gets the check without being edited, which is the whole reason it lives
// here and not in one loader.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * A client that answers BOTH queries the preflight makes: the existence probe
 * against treasury.budgets and the mirror read against
 * treasury.registered_source_families.
 */
function stubWithMirror({ probe = { data: [], error: null }, mirror = [], mirrorError = null }) {
  return {
    schema: () => ({
      from: (table) => (table === 'registered_source_families'
        ? {
          select: () => ({
            order: () => ({
              order: async () => (mirrorError
                ? { data: null, error: mirrorError, count: null }
                : { data: mirror, error: null, count: mirror.length }),
            }),
          }),
        }
        : { select: () => ({ eq: () => ({ limit: async () => probe }) }) }),
    }),
  };
}

/** A client whose mirror read is told exactly what to return. */
function mirrorClient(read, probe = { data: [], error: null }) {
  return {
    schema: () => ({
      from: (table) => (table === 'registered_source_families'
        ? { select: () => ({ order: () => ({ order: read }) }) }
        : { select: () => ({ eq: () => ({ limit: async () => probe }) }) }),
    }),
  };
}

// The family the load actually died on: the LAST of five, and the only one
// whose label names no basis at all.
const NE_MUNI = 'Nebraska Auditor of Public Accounts — Municipal Waiver Filing (basis not stated)';
const OHIO = 'Ohio Auditor of State Summarized Annual Financial Reports';

/** The mirror as it stood the moment the load was refused: our seven absent. */
const staleMirror = () => mirrorRows().filter((r) => !/^ne-apa-municipal-/.test(r.entry_id));

describe('⛔⛔⛔ checkMirrorFor — would the GATE accept this family, not would the repo', () => {
  it('⭐ passes when the mirror holds what the registries say', () => {
    expect(checkMirrorFor([NE_MUNI], mirrorRows()).ok).toBe(true);
  });

  it('⛔⛔ REFUSES when the entries claiming it were never synced', () => {
    const v = checkMirrorFor([NE_MUNI], staleMirror());
    expect(v.ok).toBe(false);
    // ⚠ It must NAME the entries. "stale" alone leaves the operator nowhere.
    expect(v.missing.map((m) => m.entry_id)).toContain('ne-apa-municipal-waiver-all-funds');
    expect(v.message).toMatch(/syncRegisteredFamilies/);
  });

  it('⛔ a pattern that DRIFTED is as bad as one absent, and harder to see', () => {
    const bent = mirrorRows().map((r) => (r.entry_id === 'ne-apa-municipal-waiver-all-funds'
      ? { ...r, pattern: 'SOMETHING ELSE ENTIRELY' } : r));
    const v = checkMirrorFor([NE_MUNI], bent);
    expect(v.ok).toBe(false);
    expect(v.missing.some((m) => m.drifted)).toBe(true);
  });

  it('⚠ an empty or missing mirror refuses rather than passing vacuously', () => {
    expect(checkMirrorFor([NE_MUNI], []).ok).toBe(false);
    expect(checkMirrorFor([NE_MUNI], null).ok).toBe(false);
  });

  it("⚠⚠ drift ELSEWHERE is not this load's business", () => {
    // ⭐ A preflight that refused over another family's half-finished work is
    // a preflight somebody turns off. `syncRegisteredFamilies.mjs --check` is
    // the whole-repo question; this is the narrow one.
    const otherDrift = mirrorRows().filter((r) => !/^ia-dom-/.test(r.entry_id));
    expect(checkMirrorFor([NE_MUNI], otherDrift).ok).toBe(true);
  });

  // ⚠⚠⚠ THE AXES MUST BE THE GATE'S THREE, NOT ALL FOUR. accounting_basis has
  // no entry for "(basis not stated)" ON PURPOSE — nobody could tell what
  // basis those forms used, and registering them would dress that as a
  // classification somebody made. The gate does not look at that axis. A
  // preflight that did would refuse a family the gate ACCEPTS, which is the
  // inverse harm and just as corrosive.
  it('⭐⭐ ignores accounting_basis, because the gate does', () => {
    const noAcct = mirrorRows().filter((r) => r.axis !== 'accounting_basis');
    expect(checkMirrorFor([NE_MUNI], noAcct).ok).toBe(true);
  });

  it('⚠ checks every name it is given, not just the first', () => {
    expect(checkMirrorFor([OHIO], staleMirror()).ok).toBe(true);
    expect(checkMirrorFor([OHIO, NE_MUNI], staleMirror()).ok).toBe(false);
  });

  // ⚠⚠ An axis is satisfied by ANY mirrored entry that claims the name, not
  // by the first one the registry happens to list. The gate asks
  // `EXISTS (… WHERE p_data_source_name ~ r.pattern)`, so a second claiming
  // entry that IS mirrored is a pass. Refusing there would make the preflight
  // stricter than the gate on a shape the gate is relaxed about.
  it('⭐ one mirrored claimant per axis is enough, as it is for the gate', () => {
    // ⚠ A SYNTHETIC REGISTRY, because no real axis currently has two entries
    // claiming one name — and manufacturing that in the live registries to
    // suit a test would be the tail wagging the dog.
    const two = (a, b) => [{ id: a, match: /^ACME Reports$/ }, { id: b, match: /ACME/ }];
    const registries = {
      audit_grade: two('ag-first', 'ag-second'),
      fund_scope: two('fs-first', 'fs-second'),
      basis: two('b-first', 'b-second'),
    };
    const only = (suffix) => Object.entries(registries).flatMap(([axis, list]) => list
      .filter((e) => e.id.endsWith(suffix))
      .map((e) => ({ axis, entry_id: e.id, pattern: e.match.source })));

    expect(checkMirrorFor(['ACME Reports'], only('second'), registries).ok).toBe(true);
    expect(checkMirrorFor(['ACME Reports'], only('first'), registries).ok).toBe(true);
    expect(checkMirrorFor(['ACME Reports'], [], registries).ok).toBe(false);
  });

  // ⛔⛔ THE ONE PLACE THIS IS DELIBERATELY STRICTER THAN THE GATE.
  // A mirror row whose entry the registries no longer contain WOULD satisfy
  // the gate today — `~` matches whatever the mirror holds. But the
  // registries are the source, so the next `syncRegisteredFamilies.mjs`
  // DELETES that row. Passing on it would green-light a load whose family is
  // one sync away from unregistered, and the refusal costs nothing to clear:
  // run the sync and the real entries land.
  it('⚠⚠ a mirror row the repo no longer has is not coverage, though the gate would take it', () => {
    const orphan = mirrorRows()
      .filter((r) => /^ne-apa-municipal-/.test(r.entry_id))
      .map((r) => ({ ...r, entry_id: `${r.entry_id}-deleted-from-the-registries` }));
    const v = checkMirrorFor([NE_MUNI], [...staleMirror(), ...orphan]);
    expect(v.ok).toBe(false);
    expect(v.message).toMatch(/syncRegisteredFamilies/);
  });
});

describe('⛔⛔ assertRegisteredFamily asks the mirror for a NEW family', () => {
  it('⛔⛔⛔ throws when the repo says registered and the mirror has not been synced', async () => {
    // ⭐ THE REGRESSION TEST FOR 2026-12-09. Before this, the repo answer was
    // the only answer and this resolved.
    await expect(assertRegisteredFamily(
      stubWithMirror({ mirror: staleMirror() }), NE_MUNI))
      .rejects.toThrow(/syncRegisteredFamilies/);
  });

  it('⭐ resolves once the mirror holds them', async () => {
    await expect(assertRegisteredFamily(
      stubWithMirror({ mirror: mirrorRows() }), NE_MUNI)).resolves.toBeUndefined();
  });

  // ⚠⚠ GRANDFATHERING COMES FIRST, exactly as in the gate: an existing family
  // skips the whole registry check, so the mirror is never read. A preflight
  // that read it anyway would refuse a re-run of a long-standing loader during
  // somebody else's unsynced work.
  it('⭐⭐ never even READS the mirror for a family that already exists', async () => {
    let touched = false;
    const client = {
      schema: () => ({
        from: (table) => {
          if (table === 'registered_source_families') touched = true;
          return {
            select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'x' }], error: null }) }) }),
          };
        },
      }),
    };
    await expect(assertRegisteredFamily(client, NE_MUNI)).resolves.toBeUndefined();
    expect(touched).toBe(false);
  });

  // ⚠⚠ A FAILED MIRROR READ MUST NOT BECOME A FALSE REFUSAL — the same
  // reasoning as the existence probe. But it must not be SILENT either.
  // Silence is the shape of every defect this arc turned up.
  it('⚠ stands aside when the mirror cannot be read, and says so out loud', async () => {
    const warned = [];
    await expect(assertRegisteredFamily(
      stubWithMirror({ mirrorError: { message: 'connection reset' } }),
      NE_MUNI, { warn: (m) => warned.push(m) })).resolves.toBeUndefined();
    expect(warned.join('\n')).toMatch(/mirror/i);
  });

  it('⚠ a short mirror read is inconclusive, never a verdict', async () => {
    // ⭐ PostgREST caps rows. Judging the mirror on a truncated read would
    // report drift that is not there — the loudest possible false alarm.
    const warned = [];
    const client = mirrorClient(async () => ({
      data: mirrorRows().slice(0, 3), error: null, count: 999,
    }));
    await expect(assertRegisteredFamily(client, NE_MUNI, { warn: (m) => warned.push(m) }))
      .resolves.toBeUndefined();
    expect(warned.join('\n')).toMatch(/truncat/i);
  });

  it('⭐ reads the mirror ONCE for a whole family list, not once per name', async () => {
    let reads = 0;
    const client = mirrorClient(async () => {
      reads += 1;
      return { data: mirrorRows(), error: null, count: mirrorRows().length };
    });
    await assertRegisteredFamilies(client, [NE_MUNI,
      'Nebraska Auditor of Public Accounts — Municipal Audit Report (cash basis)']);
    expect(reads).toBe(1);
  });

  it('⚠ and still refuses a family the REPO does not know, before any mirror read', async () => {
    let touched = false;
    const client = {
      schema: () => ({
        from: (table) => {
          if (table === 'registered_source_families') touched = true;
          return { select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) };
        },
      }),
    };
    await expect(assertRegisteredFamily(client, UNKNOWN_FAMILY))
      .rejects.toThrow(/unregistered source family/);
    expect(touched).toBe(false);
  });
});

describe('⭐⭐ preflightFamilies — the shape a LOADER needs, so none of them re-writes it', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⚠⚠ THE FIRST FIX PUT THIS WRAPPER IN ONE LOADER. Twenty lines of printing
  // and an exit code — nothing clever — and that is exactly the kind of code
  // that gets copied into the next loader with one line quietly different.
  // The check belongs in one place and so does the way a loader asks it.
  //
  // ⛔ IT RETURNS A VERDICT AND NEVER EXITS. A library that calls
  // `process.exit` takes a decision that is the caller's, and on Windows an
  // abrupt exit while supabase-js still holds a socket trips a libuv
  // assertion and reports 127 — a gate CI cannot act on. That is a measured
  // failure in this repo, not a hypothetical (syncRegisteredFamilies.mjs).
  // ─────────────────────────────────────────────────────────────────────────

  const sink = () => { const lines = []; const fn = (m) => lines.push(String(m)); fn.lines = lines; return fn; };

  it('⭐ returns true and says so when the mirror holds the families', async () => {
    const log = sink();
    const ok = await preflightFamilies(
      stubWithMirror({ mirror: mirrorRows() }), [NE_MUNI], { log, error: sink() });
    expect(ok).toBe(true);
    expect(log.lines.join('\n')).toMatch(/preflight/i);
  });

  it('⛔⛔ returns FALSE and prints the refusal when the mirror is stale', async () => {
    const error = sink();
    const ok = await preflightFamilies(
      stubWithMirror({ mirror: staleMirror() }), [NE_MUNI], { log: sink(), error });
    expect(ok).toBe(false);
    expect(error.lines.join('\n')).toMatch(/syncRegisteredFamilies/);
  });

  it('⚠ it REPORTS rather than throws, so a dry run can go on to its other half', async () => {
    // ⭐ A rehearsal that stopped here would hide the entity resolution and
    // the never-overwrite guard — the two things a dry run exists to exercise.
    await expect(preflightFamilies(
      stubWithMirror({ mirror: staleMirror() }), [NE_MUNI], { log: sink(), error: sink() }))
      .resolves.toBe(false);
  });

  it('⚠⚠ an unreadable mirror stands aside, says so in the LOADER\'s stream, and passes', async () => {
    // ⛔ It must not refuse — a connection blip is not drift, and a preflight
    // that cries stale on a flaky network is one somebody disables.
    // ⚠ But it must not be silent either, and the warning has to come out
    // where the loader's other output goes. On console.warn it lands in a
    // stream the operator may not be watching, which is the same silence in a
    // different costume.
    const warn = sink();
    const ok = await preflightFamilies(
      stubWithMirror({ mirrorError: { message: 'connection reset' } }),
      [NE_MUNI], { log: sink(), error: warn });
    expect(ok).toBe(true);
    expect(warn.lines.join('\n')).toMatch(/mirror/i);
  });

  // ───────────────────────────────────────────────────────────────────────
  // ⛔⛔ WITH NO CLIENT IT MUST NOT CLAIM TO HAVE ASKED THE GATE.
  //
  // Several loaders hold a null client until --commit (loadPaStatewide.mjs
  // builds one only then). Passing that null here used to print "all N
  // families pass the same check the write gate applies" — while the mirror,
  // which is the ONLY thing the gate actually matches against, had not been
  // read at all. That is the same sentence the municipal dry run printed
  // before the gate refused row 1 of 3,076.
  //
  // ⚠ It still runs the registry half and still returns a verdict: a repo
  // check is worth having, it just is not the gate's check and must not be
  // described as it.
  // ───────────────────────────────────────────────────────────────────────
  it('⛔⛔ with NO client it says the mirror was not checked, and never claims the gate', async () => {
    const log = sink();
    const ok = await preflightFamilies(null, [NE_MUNI], { log, error: sink() });
    expect(ok).toBe(true);
    const said = log.lines.join('\n');
    expect(said).toMatch(/mirror/i);
    expect(said).toMatch(/not checked|no client/i);
    expect(said, 'a clientless preflight cannot have applied the write gate\'s check')
      .not.toMatch(/the same check the write gate applies/);
  });

  it('⭐ WITH a client it does say so, so the two cases are tellable apart', async () => {
    const log = sink();
    await preflightFamilies(
      stubWithMirror({ mirror: mirrorRows() }), [NE_MUNI], { log, error: sink() });
    expect(log.lines.join('\n')).toMatch(/the same check the write gate applies/);
  });

  it("⛔ the module never calls process.exit — that decision is the caller's", () => {
    const src = readFileSync(
      path.join(ROOT, 'scripts/lib/registeredFamilies.mjs'), 'utf8');
    // ⚠ A CALL, not the word: this module’s doc comment legitimately NAMES
    // process.exit in order to say it must never call it — the same shape as
    // the post-load advice that has to quote the broad --like it warns against.
    expect(src).not.toMatch(/process\.exit\s*\(/);
    // ⭐ and the ban is not vacuous: the word IS there, in that comment.
    expect(src).toMatch(/process\.exit/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// ⭐⭐ ONE IMPLEMENTATION, AND A REACH THAT ONLY EVER GROWS.
//
// A shared guard is two claims, and only one of them is about code:
//
//   1. there is ONE implementation of "would the gate accept this family";
//   2. the loaders that ask it keep asking it.
//
// Neither is self-enforcing. The first fix for 2026-12-09 was a COPY of the
// check inside loadNeMunicipalFy2012.mjs, which looked like a fix and closed
// the hole for one loader out of forty. The second copy is the one nobody
// notices, because by then the shape is familiar.
// ═══════════════════════════════════════════════════════════════════════════

describe('⛔⛔ the mirror question has exactly one implementation', () => {
  const scriptsSrc = () => {
    const out = [];
    const walk = (dir) => {
      for (const e of readdirSync(dir)) {
        const full = path.join(dir, e);
        if (statSync(full).isDirectory()) { walk(full); continue; }
        if (!/\.(mjs|js)$/.test(e)) continue;
        out.push({ rel: path.relative(ROOT, full).replace(/\\/g, '/'), src: readFileSync(full, 'utf8') });
      }
    };
    walk(path.join(ROOT, 'scripts'));
    return out;
  };

  // The two files whose job IS the mirror: the shared preflight that reads it
  // and the sync script that writes it.
  const MAY_QUERY_THE_MIRROR = new Set([
    'scripts/lib/registeredFamilies.mjs',
    'scripts/syncRegisteredFamilies.mjs',
  ]);

  it('⛔⛔⛔ no loader queries the mirror table itself', () => {
    // ⚠ A scanner that silently stops matching is worse than no scanner — the
    // exact failure the Florida verifier made when it printed "Oracle green"
    // after measuring nothing.
    expect(scriptsSrc().length, 'the walker found no scripts').toBeGreaterThan(100);
    // ⚠ A QUERY, not the word. loadNeMunicipalFy2012.mjs names the table in a
    // comment that explains why it no longer reads it — the same shape as the
    // post-load advice that must quote the broad --like it warns against.
    const queriers = scriptsSrc()
      .filter(({ src }) => /from\(\s*['"`]registered_source_families['"`]/.test(src))
      .map(({ rel }) => rel)
      .filter((rel) => !MAY_QUERY_THE_MIRROR.has(rel))
      .sort();
    expect(queriers, 'a second copy of the mirror check appeared. The question belongs in '
      + 'scripts/lib/registeredFamilies.mjs — call preflightFamilies() instead, so the next '
      + 'loader gets it without being edited.').toEqual([]);
  });

  it('⭐ and the guard is not vacuous — the shared module really does read it', () => {
    const lib = readFileSync(path.join(ROOT, 'scripts/lib/registeredFamilies.mjs'), 'utf8');
    expect(lib).toMatch(/from\(\s*'registered_source_families'/);
  });
});

describe('⚠⚠ the reach of the preflight is a RATCHET, measured 2026-12-09', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⚠ WHAT IS AND IS NOT CLAIMED HERE. All 40 files under scripts/ that call
  // `treasury_sync_city_budget` now run this preflight (measured 2026-12-09;
  // it was five). What the preflight buys, on top of the gate: a dry run that
  // does not say "clean" when the load would refuse every row, and a refusal
  // before the expensive work rather than on row 1 of 3,076.
  //
  // ⛔ IT IS NOT A CLAIM THAT NOTHING CAN GO WRONG. The gate is in the
  // DATABASE and remains the thing that actually refuses; this is a
  // better-timed, better-worded question asked ahead of it.
  //
  // ⚠⚠ A COUNT WOULD BE THE WRONG SHAPE. `expect(n).toBeGreaterThan(39)`
  // passes while the wrong forty ask. Names are what an operator can act on —
  // the same reason the mirror refusal lists entry ids instead of saying
  // "stale".
  // ─────────────────────────────────────────────────────────────────────────

  // ─────────────────────────────────────────────────────────────────────────
  // ⭐⭐ 2026-12-09, SECOND PASS: THE LIST IS NOW DERIVED, NOT TYPED.
  //
  // The version above named five files. It went green while thirty-five
  // loaders wrote unpreflighted, because a hardcoded list cannot know about a
  // loader nobody added to it — and the loader written next year is exactly
  // the one nobody adds. The gate migration said so in 2026-11:
  // "a JS-side guard would be 34 edits with nothing stopping the 35th loader."
  //
  // So the list is now COMPUTED from the repo: every file under scripts/ that
  // calls the RPC must wire the preflight, or name itself in EXEMPT with a
  // reason. Loader #41 goes red on the day it is written.
  // ─────────────────────────────────────────────────────────────────────────

  const RPC_CALL = /\.rpc\(\s*['"]treasury_sync_city_budget['"]/;

  const scriptsUnder = (dir) => {
    const out = [];
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === 'node_modules') continue;
        out.push(...scriptsUnder(full));
      } else if (/\.(mjs|js)$/.test(name)) {
        out.push(full);
      }
    }
    return out;
  };

  const callers = scriptsUnder(path.join(ROOT, 'scripts'))
    .filter((f) => RPC_CALL.test(readFileSync(f, 'utf8')))
    .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
    .sort();

  /**
   * Files that call the RPC and deliberately do NOT preflight, each with the
   * reason. An exemption is a claim about the file, so the suite checks that
   * the file still exists and still calls the RPC — a stale exemption that
   * silently covers a rewritten loader is the failure mode this guards.
   */
  const EXEMPT = new Map([]);

  it('found the RPC callers at all', () => {
    // ⚠ Non-vacuity. A scan that matches nothing makes every test below pass
    // by having nothing to assert — the same shape as the --like='%Municipal%'
    // lesson. 40 call sites were measured on 2026-12-09.
    expect(callers.length, 'the RPC-caller scan found almost nothing; the pattern or the '
      + 'scripts/ layout changed, and this ratchet is now asserting about an empty set')
      .toBeGreaterThanOrEqual(35);
  });

  for (const [rel, reason] of EXEMPT) {
    it(`exemption for ${rel} is still about a real caller`, () => {
      expect(existsSync(path.join(ROOT, rel)), `${rel} is exempt but gone; drop the exemption`)
        .toBe(true);
      expect(RPC_CALL.test(readFileSync(path.join(ROOT, rel), 'utf8')),
        `${rel} is exempt from the preflight but no longer calls the RPC; drop the exemption`)
        .toBe(true);
      expect(typeof reason === 'string' && reason.length > 20,
        `${rel} needs a real reason, not a placeholder`).toBe(true);
    });
  }

  const PREFLIGHTS = callers.filter((rel) => !EXEMPT.has(rel));

  /**
   * ⚠⚠ AN IMPORT *AND* AN AWAITED CALL, never just the name.
   *
   * ⛔ The first version of this matched the name anywhere in the file, and
   * loadNeMunicipalFy2012.mjs would have satisfied it on a DOC COMMENT that
   * explains why the check moved out of that file. A guard that a comment can
   * satisfy is a guard that stops working the moment somebody writes about it.
   */
  const calls = (rel) => {
    const src = readFileSync(path.join(ROOT, rel), 'utf8');
    const imports = /from '\.\/lib\/registeredFamilies\.mjs'/.test(src);
    const invokes = /await\s+(assertRegisteredFamil(?:y|ies)|preflightFamilies)\s*\(/.test(src);
    return imports && invokes;
  };

  for (const rel of PREFLIGHTS) {
    it(`${rel} asks before it writes`, () => {
      // ⚠ The list is derived, so this fires for a loader that DROPPED the
      // call and for one that never had it — a file added after this was
      // written. The message has to read correctly in both cases, because the
      // second is the one it exists for.
      expect(calls(rel), `${rel} calls treasury_sync_city_budget without the shared preflight.\n`
        + "  Add:   import { preflightFamilies } from './lib/registeredFamilies.mjs';\n"
        + '         if (!(await preflightFamilies(client, families))) process.exit(1);\n'
        + '  Build `families` from the SAME expression the write passes to\n'
        + '  p_data_source_name, so the two cannot name different families.\n'
        + '  The gate still refuses an unregistered family either way — what is lost\n'
        + '  without this is a dry run that stops saying "clean" for a load that would\n'
        + '  refuse every row, and a refusal before the expensive work.\n'
        + '  If skipping it is deliberate, add the file to EXEMPT above with the reason.')
        .toBe(true);
    });
  }
});

/**
 * ⭐⭐ The FY2012+ Nebraska MUNICIPAL loader.
 *
 * ⛔⛔⛔ THE ONE THING THAT CAN GO SILENTLY WRONG HERE.
 * `treasury_sync_city_budget` keys on (municipality_id, fiscal_year,
 * dataset_type, fund_scope, basis) and NEVER updates `data_source`. A loader
 * that passed ONE fund scope for this family would write every waiver row
 * under the audit's key — through the RPC's INSERT branch, which returns
 * `status: success`. Nothing would error and nothing would look wrong.
 *
 * So the tests below spend most of their weight on what is handed to the RPC,
 * not on what comes back from it.
 */
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import {
  rosterEntryFor, findConflictingBudget, rpcArgsFor, POST_LOAD_ADVICE,
} from '../scripts/loadNeMunicipalFy2012.mjs';
import {
  DATA_SOURCE_NAMES, revenueTreeFor, operatingTreeFor,
} from '../scripts/lib/neMunicipalFy2012Export.mjs';
import { SCOPE } from '../scripts/lib/fundScope.mjs';
import { BASIS } from '../scripts/lib/budgetAxes.mjs';
import { mirrorRows, checkMirrorFor } from '../scripts/lib/registeredFamilies.mjs';

const AUDIT = Object.freeze({
  name: 'Goehner', county: 'Seward County', fy: 2012, filingType: 'Audit',
  status: 'OK', fundScope: 'total_governmental', accountingBasis: 'modified_cash',
  revenue: 18_484_295, receipts: 18_484_295, disbursements: 8_097_933,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2012/Goehner_FY2012.pdf',
});

const WAIVER = Object.freeze({
  name: 'Abie', county: 'Butler County', fy: 2013, filingType: 'Waiver',
  status: 'OK', fundScope: 'all_funds', accountingBasis: 'unknown',
  revenue: 25_050_793, receipts: 25_050_793, disbursements: 24_538_931,
  url: 'https://auditors.nebraska.gov/Audits_Filed/2013/Abie_FY2013.pdf',
});

const MUNI = { id: 'muni-1', name: 'Abie', entity_type: 'village' };

describe('⛔⛔⛔ the write key carries the ROW\'S fund scope, never a family constant', () => {
  it('⭐⭐ a waiver is written at all_funds and an audit at total_governmental', () => {
    const w = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    const a = rpcArgsFor({ muni: { ...MUNI, name: 'Goehner' }, row: AUDIT,
      datasetType: 'revenue', built: revenueTreeFor(AUDIT) });
    expect(w.p_fund_scope).toBe(SCOPE.ALL_FUNDS);
    expect(a.p_fund_scope).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    expect(w.p_fund_scope).not.toBe(a.p_fund_scope);
  });

  it('⛔⛔ and it is never omitted — omitting it asks for the unknown/unknown row', () => {
    // ⚠⚠ `p_fund_scope` and `p_basis` both DEFAULT to 'unknown' in the RPC. A
    // caller that leaves them out is asking for the row whose axes are still
    // unknown, which for this state is the FY2001-11 family. See auto-memory
    // project_sync_city_budget_not_source_safe — 30,786 rows were exposed by
    // exactly this across 16 call sites.
    for (const row of [AUDIT, WAIVER]) {
      const args = rpcArgsFor({ muni: MUNI, row, datasetType: 'revenue',
        built: revenueTreeFor(row) });
      expect(Object.prototype.hasOwnProperty.call(args, 'p_fund_scope')).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(args, 'p_basis')).toBe(true);
      expect(args.p_fund_scope).not.toBe('unknown');
      expect(args.p_basis).toBe(BASIS.ACTUAL);
    }
  });

  it('⚠⚠ a NEBRASKA MUNICIPALITY closes on SEPTEMBER 30, not June 30', () => {
    // ⛔ § 16-701 and § 17-701 put cities and villages on OCTOBER; counties and
    // townships run July. The county loader's 7 would date every one of these
    // rows three months wrong, and `source_date` is what the out-of-period
    // gate reads.
    const args = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    expect(args.p_fiscal_year_start_month).toBe(10);
    expect(args.p_source_date).toBe('2013-09-30');
  });

  it('⭐ the data_source carries the document and the basis', () => {
    const w = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'revenue',
      built: revenueTreeFor(WAIVER) });
    expect(w.p_data_source_name).toMatch(/Municipal Waiver Filing \(basis not stated\)$/);
    expect(DATA_SOURCE_NAMES).toContain(w.p_data_source_name);
  });

  it('⚠ the published total is the reader\'s figure, and the row count matches the tree', () => {
    const built = operatingTreeFor(WAIVER);
    const args = rpcArgsFor({ muni: MUNI, row: WAIVER, datasetType: 'operating', built });
    expect(args.p_total).toBe(245_389.31);
    expect(args.p_row_count).toBe(built.tree.length);
    expect(args.p_tree).toBe(built.tree);
    expect(args.p_source_url).toBe(WAIVER.url);
  });
});

describe('the never-overwrite guard', () => {
  const stub = (rows) => ({
    schema: () => ({
      from: () => ({
        select: () => ({
          eq: function eq() { return this; },
          limit: () => Promise.resolve({ data: rows, error: null }),
        }),
      }),
    }),
  });

  it('⚠ another publisher\'s row is a CONFLICT — the RPC would keep its stale label', () => {
    return findConflictingBudget(stub([{ id: 'b1', data_source: 'Some Other Publisher' }]),
      'm', 2013, 'revenue').then((c) => {
      expect(c).not.toBeNull();
      expect(c.data_source).toBe('Some Other Publisher');
    });
  });

  it('⭐⭐ ALL FIVE of our own families count as ours, including "basis not stated"', () => {
    // ⛔ A name the loader can write but the guard does not recognise makes our
    // OWN earlier row look like someone else's, and the family skips forever.
    // The waiver-with-no-basis family is the one most likely to be forgotten,
    // because it is the only label that names no basis at all.
    return Promise.all(DATA_SOURCE_NAMES.map((data_source) =>
      findConflictingBudget(stub([{ id: 'b1', data_source }]), 'm', 2013, 'revenue')
        .then((c) => expect(c, data_source).toBeNull())));
  });

  it('⚠ an empty slot is not a conflict', () => {
    return findConflictingBudget(stub([]), 'm', 2013, 'revenue')
      .then((c) => expect(c).toBeNull());
  });

  it('⛔ a lookup failure THROWS rather than reading as "no conflict"', () => {
    const broken = { schema: () => ({ from: () => ({ select: () => ({
      eq: function eq() { return this; },
      limit: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
    }) }) }) };
    return expect(findConflictingBudget(broken, 'm', 2013, 'revenue')).rejects.toThrow(/boom/);
  });
});

describe('⚠ identity — this loader is municipalities only', () => {
  it('⭐ resolves a real village from the committed roster', () => {
    const e = rosterEntryFor(WAIVER);
    expect(e).not.toBeNull();
    expect(e.name).toBe('Abie');
    expect(e.entityType).toBe('village');
  });

  it('⭐ and a real city', () => {
    expect(rosterEntryFor({ name: 'Ainsworth', county: 'Brown County' }).entityType).toBe('city');
  });

  it('⛔⛔ a COUNTY key does not resolve here — the subtype is part of the identity', () => {
    // ⚠ The county roster entries exist, under `NE-APA-Counties-…`. This
    // loader builds `NE-APA-Cities and Villages-…`, so a county cannot be
    // reached by it even by accident.
    expect(rosterEntryFor({ name: 'Adams County', county: 'Adams County' })).toBeNull();
  });

  it('⚠ an unknown government returns null rather than inventing one', () => {
    expect(rosterEntryFor({ name: 'Nowhere', county: 'Nope County' })).toBeNull();
  });
});

describe('⛔⛔⛔ the mirror preflight — the check I did not run, caught by the gate', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⛔⛔ WHAT HAPPENED, 2026-12-09. The four axis registries under
  // scripts/data/ have a MIRROR in the database — `registered_source_families`
  // — so the DB can ask the same question the loaders ask. Adding registry
  // entries is not enough; `syncRegisteredFamilies.mjs` has to push them.
  //
  // I added seven entries, ran the full suite green, dry-ran against
  // production clean, and started a 3,076-row load. It refused on the FIRST
  // row. Nothing was written, because the database-side gate did its job.
  //
  // ⚠⚠ NO TEST COULD HAVE CAUGHT IT, because the mirror lives in the
  // database and the registries live in the repo — they are only ever
  // compared by a script somebody has to remember to run. The dry run could
  // have: it already talks to the database, resolves every government and
  // exercises the never-overwrite guard. It just never asked this.
  //
  // ⭐ So the preflight asks it, and asks it for THIS LOADER'S FAMILIES
  // rather than for the whole mirror: a drift somewhere else in the repo is
  // real, but it is not this load's business to refuse over.
  // ─────────────────────────────────────────────────────────────────────────

  const row = (axis, entry_id, pattern) => ({ axis, entry_id, pattern });

  /** The mirror as it stood when the load was refused: our seven absent. */
  const staleMirror = () => mirrorRows().filter((r) => !/^ne-apa-municipal-/.test(r.entry_id));

  it('⛔⛔ REFUSES when one of this loader\'s families is missing from the mirror', () => {
    const v = checkMirrorFor(DATA_SOURCE_NAMES, staleMirror());
    expect(v.ok).toBe(false);
    // ⚠ It must name the entries, not just say "stale" — the operator's next
    // move is to look at them.
    expect(v.missing.map((m) => m.entry_id)).toContain('fund_scope/ne-apa-municipal-audit-tg'
      .split('/')[1]);
    expect(v.message).toMatch(/syncRegisteredFamilies/);
  });

  it('⭐ PASSES on the real mirror contents', () => {
    expect(checkMirrorFor(DATA_SOURCE_NAMES, mirrorRows()).ok).toBe(true);
  });

  it('⚠⚠ drift ELSEWHERE in the repo is not this load\'s business', () => {
    // ⭐ A loader that refused over another family's drift would be a loader
    // nobody could run during someone else's half-finished work — and the
    // pressure that creates is how a gate gets disabled. `--check` on the
    // sync script is the whole-repo question; this is the narrow one.
    const otherDrift = mirrorRows().filter((r) => !/^ia-dom-/.test(r.entry_id));
    expect(checkMirrorFor(DATA_SOURCE_NAMES, otherDrift).ok).toBe(true);
  });

  it('⛔ a PATTERN that drifted is as bad as one that is absent', () => {
    // ⚠ The gate matches on the mirrored pattern, so a mirror holding an OLD
    // regex refuses the family just as surely — and is harder to see, because
    // the entry_id is present and looks right.
    //
    // ⚠⚠ THIS CASE USED TO BEND `ne-apa-municipal-cash`, WHICH IS AN
    // ACCOUNTING_BASIS ENTRY, and it passed because the loader's own copy of
    // this check looked at all four axes. The gate looks at THREE —
    // accounting_basis is `unknown` on 99.94% of rows and some families are
    // deliberately absent from it, so requiring it would refuse families the
    // gate ACCEPTS. The shared check matches the gate, so the drift has to be
    // on an axis the gate actually reads. Accounting-basis drift is real and
    // is `syncRegisteredFamilies.mjs --check`'s business, not a load's.
    const bent = mirrorRows().map((r) => (r.entry_id === 'ne-apa-municipal-audit-tg'
      ? row(r.axis, r.entry_id, 'SOMETHING ELSE ENTIRELY') : r));
    const v = checkMirrorFor(DATA_SOURCE_NAMES, bent);
    expect(v.ok).toBe(false);
    expect(v.missing.map((m) => m.entry_id)).toContain('ne-apa-municipal-audit-tg');
  });

  it('⚠ an empty mirror refuses rather than passing vacuously', () => {
    expect(checkMirrorFor(DATA_SOURCE_NAMES, []).ok).toBe(false);
    expect(checkMirrorFor(DATA_SOURCE_NAMES, null).ok).toBe(false);
  });

  it('⭐⭐ and it covers EVERY family the loader can write, not just the first', () => {
    // ⛔ The refusal fired on "(basis not stated)" — the LAST family a
    // careless check would reach, because it is the only label naming no
    // basis. A preflight that stopped at the first match would have passed
    // and let the load fail in production again.
    for (const name of DATA_SOURCE_NAMES) {
      // ⚠ `mirrorRows` encodes case-insensitivity as a leading `(?i)`, which
      // Postgres reads and `new RegExp` rejects. The loader decodes it; so
      // must this, or the test would quietly compare a different set.
      const without = mirrorRows().filter((r) => {
        const ci = r.pattern.startsWith('(?i)');
        const re = new RegExp(ci ? r.pattern.slice(4) : r.pattern, ci ? 'i' : '');
        return !re.test(name);
      });
      expect(checkMirrorFor([name], without).ok, name).toBe(false);
    }
  });
});

describe('⛔⛔ the post-load advice must name EVERY axis the RPC leaves unset', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⛔⛔ WHAT WENT WRONG, 2026-12-09. `treasury_sync_city_budget` writes
  // `fund_scope` and `basis` — they are in its lookup key — and writes
  // NEITHER `audit_grade` NOR `accounting_basis`. Both are stamped from
  // `data_source` afterwards.
  //
  // This loader's closing advice named only `accounting_basis`. The 3,076
  // rows it had just written sat at `audit_grade: unknown`, and the advice
  // read as though the load were finished. It was caught by querying the live
  // table, which is the wrong way round — the loader should have said so.
  //
  // ⚠⚠ AN OMISSION IN ADVICE IS INVISIBLE. A wrong instruction gets
  // corrected the first time somebody runs it; a missing one just leaves an
  // axis unset, which looks exactly like an axis nobody registered. That is
  // the same shape as the stamper that could not finish and said nothing.
  // ─────────────────────────────────────────────────────────────────────────

  it('⭐⭐ names BOTH stampers, not just the accounting basis', () => {
    expect(POST_LOAD_ADVICE).toMatch(/stampAuditGrade\.mjs/);
    expect(POST_LOAD_ADVICE).toMatch(/stampAccountingBasis\.mjs/);
  });

  it('⭐⭐ names the TRANSCRIPTION stamper — the axis the RPC also cannot set', () => {
    // Added 2026-12-15 with the axis itself. The same omission as above would
    // leave every newly loaded row saying `unknown` about how its page was
    // read, while the figures it describes are live.
    expect(POST_LOAD_ADVICE).toMatch(/stampTranscription\.mjs/);
  });

  it('⛔⛔⛔ tells the operator to REGISTER the rows — the step this load MISSED', () => {
    // ⚠⚠ Measured 2026-12-15: the municipal OCR load wrote 650 rows and none
    // of them were registered, so the frozen-figure harness read "650 row(s)
    // unaccounted for" — a load that looks finished and is not. The advice
    // named the stampers and said nothing about this, which is exactly the
    // omission the block above was written about, repeated one step later.
    expect(POST_LOAD_ADVICE).toMatch(/register:rows|registerCreatedRows\.mjs/);
    expect(POST_LOAD_ADVICE).toMatch(/--pending/);
  });

  it('⚠ and says which axes the RPC does set, so the list reads as complete', () => {
    // ⭐ The operator needs to know the enumeration is exhaustive, or they are
    // left wondering what else is unset.
    expect(POST_LOAD_ADVICE).toMatch(/fund_scope/);
    expect(POST_LOAD_ADVICE).toMatch(/basis/);
  });

  it('⛔⛔ the --like it suggests is NARROW — a broad one costs the IO budget', () => {
    // ⚠ Measured 2026-12-09: '%Municipal%' also matches ~70,000 Pennsylvania
    // DCED and Wisconsin DOR rows. `--like` narrows the READ and never the
    // decision, so a broad pattern is not wrong — it is a whole-table-sized
    // read of treasury.budgets charged to the daily Disk IO budget.
    // ⚠ The broad pattern IS allowed to appear — the advice quotes it in order
    // to warn against it, and a test banning the string outright would delete
    // the warning. What must never happen is the broad one being offered as a
    // command to RUN, so every `--like=` that is part of an invocation is
    // checked, and prose is left alone.
    const invocations = POST_LOAD_ADVICE.split('\n')
      .filter((l) => /--like=/.test(l) && !/NOT --like/.test(l));
    expect(invocations.length).toBeGreaterThan(0);
    for (const line of invocations) {
      expect(line, line).toContain("--like='Nebraska Auditor of Public Accounts — Municipal%'");
    }
    expect(POST_LOAD_ADVICE).toMatch(/NOT --like='%Municipal%'/);
  });

  it('⚠⚠ warns that 558 rows STAY unknown, so their silence is not read as a failure', () => {
    // ⛔ Without this the next operator sees 1,116 unstamped rows and
    // "fixes" them — registering the family would dress "nobody could tell"
    // as a classification somebody made.
    expect(POST_LOAD_ADVICE).toMatch(/basis not stated/);
    expect(POST_LOAD_ADVICE).toMatch(/by design|deliberately/i);
  });

  it('⭐ every command it prints is a script that actually exists', () => {
    for (const m of POST_LOAD_ADVICE.matchAll(/scripts\/[\w./-]+\.mjs/g)) {
      expect(existsSync(path.join(ROOT, m[0])), m[0]).toBe(true);
    }
  });
});

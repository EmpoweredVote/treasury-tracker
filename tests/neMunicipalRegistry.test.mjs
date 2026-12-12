/**
 * ⭐⭐ The four axes for the FY2012+ Nebraska MUNICIPAL families.
 *
 * ⛔⛔ A loader can write a perfect row and still publish a lie, because three
 * of the four axes are not written by the loader at all — they are STAMPED
 * FROM `data_source` by the registries. A family absent from a registry stays
 * `unknown`; a family matched by the WRONG entry inherits another publisher's
 * measurement. Both are silent.
 */
import { describe, it, expect } from 'vitest';
import { DATA_SOURCE_NAMES, dataSourceFor, auditGradeFor, fundScopeFor }
  from '../scripts/lib/neMunicipalFy2012Export.mjs';
import { ACCOUNTING_BASIS_REGISTRY } from '../scripts/data/accountingBasisRegistry.mjs';
import { AUDIT_GRADE_REGISTRY } from '../scripts/data/auditGradeRegistry.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';
import { BASIS_REGISTRY } from '../scripts/data/basisRegistry.mjs';
import {
  classifyAxis, ACCOUNTING_BASIS, ACCOUNTING_BASIS_VALUES,
  AUDIT_GRADE, AUDIT_GRADE_VALUES, BASIS, BASIS_VALUES,
} from '../scripts/lib/budgetAxes.mjs';
import { SCOPE, classify as classifyScope } from '../scripts/lib/fundScope.mjs';

const AUDIT_CASH = 'Nebraska Auditor of Public Accounts — Municipal Audit Report (cash basis)';
const AUDIT_MOD = 'Nebraska Auditor of Public Accounts — Municipal Audit Report (modified cash basis)';
const WAIVER_CASH = 'Nebraska Auditor of Public Accounts — Municipal Waiver Filing (cash basis)';
const WAIVER_MOD = 'Nebraska Auditor of Public Accounts — Municipal Waiver Filing (modified cash basis)';
const WAIVER_NONE = 'Nebraska Auditor of Public Accounts — Municipal Waiver Filing (basis not stated)';

const AUDITS = [AUDIT_CASH, AUDIT_MOD];
const WAIVERS = [WAIVER_CASH, WAIVER_MOD, WAIVER_NONE];

// ⚠ Fund scope has its OWN classifier: its registry entries carry `scope`,
// not `value`, so `classifyAxis` reads undefined off every one of them and
// returns unknown for the whole registry.
const scopeOf = (s) => { const r = classifyScope(s, FUND_SCOPE_REGISTRY); return { value: r.scope, entryId: r.entryId }; };
const gradeOf = (s) => classifyAxis(s, AUDIT_GRADE_REGISTRY, AUDIT_GRADE_VALUES, AUDIT_GRADE.UNKNOWN);
const basisOf = (s) => classifyAxis(s, BASIS_REGISTRY, BASIS_VALUES, BASIS.UNKNOWN);
const acctOf = (s) => classifyAxis(
  s, ACCOUNTING_BASIS_REGISTRY, ACCOUNTING_BASIS_VALUES, ACCOUNTING_BASIS.UNKNOWN);

describe('⛔⛔⛔ fund scope — the axis this corpus cannot take as a constant', () => {
  it('⭐⭐ a waiver is ALL FUNDS and an audit is TOTAL GOVERNMENTAL', () => {
    for (const s of AUDITS) expect(scopeOf(s).value, s).toBe(SCOPE.TOTAL_GOVERNMENTAL);
    for (const s of WAIVERS) expect(scopeOf(s).value, s).toBe(SCOPE.ALL_FUNDS);
  });

  it('⚠⚠ the registry and the loader must agree, or the row contradicts its own label', () => {
    // ⛔ The loader passes `p_fund_scope` into the write key; the stamper
    // later classifies the same row from its `data_source`. If those two
    // disagree the stamper rewrites the axis and the row silently moves.
    const rows = [
      { filingType: 'Audit', fundScope: SCOPE.TOTAL_GOVERNMENTAL, accountingBasis: 'cash' },
      { filingType: 'Audit', fundScope: SCOPE.TOTAL_GOVERNMENTAL, accountingBasis: 'modified_cash' },
      { filingType: 'Waiver', fundScope: SCOPE.ALL_FUNDS, accountingBasis: 'cash' },
      { filingType: 'Waiver', fundScope: SCOPE.ALL_FUNDS, accountingBasis: 'modified_cash' },
      { filingType: 'Waiver', fundScope: SCOPE.ALL_FUNDS, accountingBasis: 'unknown' },
    ];
    for (const r of rows) {
      const row = { ...r, name: 'X', fy: 2020 };
      expect(scopeOf(dataSourceFor(row)).value, dataSourceFor(row)).toBe(fundScopeFor(row));
    }
  });

  it('⛔ and NO municipal entry may claim a COUNTY or FY2001-11 string', () => {
    // ⚠⚠ "Municipal Audit Report" and "County Audit Report" differ by one
    // word. A regex anchored loosely would classify the county family too,
    // and the counties are TOTAL_GOVERNMENTAL for an entirely different
    // reason — the mistake would be invisible because the value agrees.
    expect(scopeOf('Nebraska Auditor of Public Accounts — County Audit Report (cash basis)').entryId)
      .toBe('ne-apa-county-audit-tg');
    expect(scopeOf('Nebraska Auditor of Public Accounts — Audit (Actual) Data Query (waiver filing)').value)
      .toBe(SCOPE.UNKNOWN);
  });
});

describe('⭐ audit grade — a waiver must not claim the audit it replaced', () => {
  it('an audit is AUDITED_OCBOA, a waiver is SELF_REPORTED_UNAUDITED', () => {
    for (const s of AUDITS) expect(gradeOf(s).value, s).toBe(AUDIT_GRADE.AUDITED_OCBOA);
    for (const s of WAIVERS) expect(gradeOf(s).value, s).toBe(AUDIT_GRADE.SELF_REPORTED_UNAUDITED);
  });

  it('⚠ the registry agrees with the loader\'s own grade', () => {
    for (const filingType of ['Audit', 'Waiver']) {
      const row = { name: 'X', fy: 2020, filingType,
        accountingBasis: 'cash',
        fundScope: filingType === 'Audit' ? SCOPE.TOTAL_GOVERNMENTAL : SCOPE.ALL_FUNDS };
      expect(gradeOf(dataSourceFor(row)).value).toBe(auditGradeFor(row));
    }
  });

  it('⛔⛔ no municipal string may be graded audited_gaap', () => {
    // These statements are cash or modified cash by their own opinion
    // paragraphs. AUDITED_GAAP would assert a basis the documents deny.
    for (const s of [...AUDITS, ...WAIVERS]) {
      expect(gradeOf(s).value, s).not.toBe(AUDIT_GRADE.AUDITED_GAAP);
    }
  });
});

describe('basis — every row is a filed actual', () => {
  it('all five families classify ACTUAL', () => {
    for (const s of [...AUDITS, ...WAIVERS]) expect(basisOf(s).value, s).toBe(BASIS.ACTUAL);
  });
});

describe('⛔⛔⛔ accounting basis — and the family that is DELIBERATELY ABSENT', () => {
  it('the four declared families classify to what their documents say', () => {
    expect(acctOf(AUDIT_CASH).value).toBe(ACCOUNTING_BASIS.CASH);
    expect(acctOf(WAIVER_CASH).value).toBe(ACCOUNTING_BASIS.CASH);
    expect(acctOf(AUDIT_MOD).value).toBe(ACCOUNTING_BASIS.MODIFIED_CASH);
    expect(acctOf(WAIVER_MOD).value).toBe(ACCOUNTING_BASIS.MODIFIED_CASH);
  });

  it('⭐⭐⭐ "basis not stated" matches NO ENTRY, and that is the design', () => {
    // ⚠⚠ `stampAccountingBasis.planStamps` skips a row whose `entryId` is
    // null, leaving the axis alone. So these 558 rows keep `unknown` — which
    // is exactly what their documents support, because a waiver form often
    // never states a basis at all.
    //
    // ⛔ Registering the family with an explicit `unknown` VALUE would look
    // identical in the database and be a different claim: it would dress
    // "nobody could tell" as a classification somebody made. Silence about
    // how a figure was measured is the honest output.
    const { value, entryId } = acctOf(WAIVER_NONE);
    expect(entryId).toBeNull();
    expect(value).toBe(ACCOUNTING_BASIS.UNKNOWN);
  });

  it('⚠ no entry in the whole registry claims a value of `unknown`', () => {
    // ⭐ The invariant the case above relies on: the stamper can never write
    // `unknown` from a match, so an unknown row is always an unexamined one.
    for (const e of ACCOUNTING_BASIS_REGISTRY) {
      expect(e.value, e.id).not.toBe(ACCOUNTING_BASIS.UNKNOWN);
    }
  });

  it('⛔ and the municipal entries do not reach the COUNTY family', () => {
    expect(acctOf('Nebraska Auditor of Public Accounts — County Audit Report (cash basis)').entryId)
      .toBe('ne-apa-county-audit-cash');
  });
});

describe('⚠⚠ every string the loader can write is covered on all four axes', () => {
  it('no family is left to be discovered in production', () => {
    // ⚠ SIX since 2026-12-11 — the GAAP audit branch. The count is asserted
    // so that adding a family without registering it fails HERE rather than
    // at the database gate on row 1 of a load.
    expect(DATA_SOURCE_NAMES).toHaveLength(6);
    for (const s of DATA_SOURCE_NAMES) {
      expect(scopeOf(s).entryId, `fund scope: ${s}`).not.toBeNull();
      expect(gradeOf(s).entryId, `audit grade: ${s}`).not.toBeNull();
      expect(basisOf(s).entryId, `basis: ${s}`).not.toBeNull();
      // ⚠ accounting basis is the ONE axis with a deliberate gap — see above.
      if (!s.endsWith('(basis not stated)')) {
        expect(acctOf(s).entryId, `accounting basis: ${s}`).not.toBeNull();
      }
    }
  });
});

describe('⛔⛔⛔ the match must be ANCHORED AT BOTH ENDS — an alternation trap', () => {
  // ─────────────────────────────────────────────────────────────────────────
  // ⚠⚠⚠ FOUND BY PROBING MY OWN REGEX. `|` HAS THE LOWEST PRECEDENCE IN A
  // JS REGEX, so writing
  //
  //     /^Publisher — Family \((?:cash|modified cash) basis|basis not stated\)$/
  //
  // does NOT mean "(cash basis), (modified cash basis) or (basis not stated)".
  // It means EITHER `^Publisher — Family \((?:cash|modified cash) basis`,
  // with no end anchor, OR `basis not stated\)$`, with no START anchor.
  //
  // ⛔⛔ The second alternative matches ANY publisher's string ending in
  // "(basis not stated)" — a different state's family would be stamped
  // all_funds, self_reported_unaudited and actual, as a Nebraska village.
  // Every one of those claims would be false and none would be visible.
  //
  // ⚠ The happy-path tests above ALL PASSED with the broken pattern, because
  // the strings they feed it are the ones it is supposed to match. Only a
  // string it must REFUSE can tell the two apart.
  // ─────────────────────────────────────────────────────────────────────────

  const MUNICIPAL_IDS = [
    'ne-apa-municipal-audit-tg', 'ne-apa-municipal-waiver-all-funds',
    'ne-apa-municipal-audit-report', 'ne-apa-municipal-waiver-filing',
    'ne-apa-municipal-actual', 'ne-apa-municipal-cash', 'ne-apa-municipal-modified-cash',
  ];

  const entries = [...FUND_SCOPE_REGISTRY, ...AUDIT_GRADE_REGISTRY,
    ...BASIS_REGISTRY, ...ACCOUNTING_BASIS_REGISTRY]
    .filter((e) => MUNICIPAL_IDS.includes(e.id));

  it('all seven municipal entries exist and are found', () => {
    expect(entries.map((e) => e.id).sort()).toEqual([...MUNICIPAL_IDS].sort());
  });

  it('⛔⛔ none matches another publisher\'s string that merely ENDS the same way', () => {
    for (const e of entries) {
      for (const s of [
        'Totally Unrelated Publisher — Something (basis not stated)',
        'Iowa Department of Management — City Budget (cash basis)',
        'X (modified cash basis)',
      ]) {
        expect(e.match.test(s), `${e.id} must refuse ${JSON.stringify(s)}`).toBe(false);
      }
    }
  });

  it('⛔ nor one of ours with anything appended — the END anchor must bind', () => {
    for (const e of entries) {
      for (const s of DATA_SOURCE_NAMES) {
        expect(e.match.test(`${s} TRAILING GARBAGE`),
          `${e.id} must refuse a suffixed ${JSON.stringify(s)}`).toBe(false);
      }
    }
  });

  it('⚠ and every municipal pattern literally carries both anchors', () => {
    // ⭐ A structural check beside the behavioural ones: the behavioural
    // tests can only probe strings somebody thought of.
    for (const e of entries) {
      const src = e.match.source;
      expect(src.startsWith('^'), `${e.id} needs a start anchor`).toBe(true);
      expect(src.endsWith('$'), `${e.id} needs an end anchor`).toBe(true);
      // ⛔ A top-level `|` is the trap itself: every alternation must sit
      // inside a group, or the anchors do not apply to all of its branches.
      let depth = 0;
      for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (c === '\\') { i++; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === '|' && depth === 0) {
          throw new Error(`${e.id}: top-level | in ${src} — anchors bind only one branch`);
        }
      }
    }
  });
});

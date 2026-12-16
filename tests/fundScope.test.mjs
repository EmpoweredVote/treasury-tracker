import { describe, it, expect } from 'vitest';
import {
  classify, validateRegistry, compareTallies, auditClassified, SCOPE, SCOPE_VALUES,
  NON_COMPARABLE_SCOPES, isComparableScope, isComparablePair,
} from '../scripts/lib/fundScope.mjs';
import { FUND_SCOPE_REGISTRY } from '../scripts/data/fundScopeRegistry.mjs';

// The pattern is ANCHORED to the exact string. An earlier draft of the plan used
// /^CA State Controller/i, which also claims the 7,682 publicpay.ca.gov salaries
// rows the Modesto reconciliation never covered -- SCOPE-01-RECON.md §1.3.
const reg = [
  { id: 'ca-sco-city-exp', match: /^CA State Controller - Expenditures$/, scope: SCOPE.ALL_FUNDS,
    evidence: { document: 'Modesto FY2024 ACFR', figures: '291,641,122 + 296,400,946 = 588,042,068' } },
  { id: 'no-evidence', match: /^Plausible Source/i, scope: SCOPE.GENERAL_FUND, evidence: null },
];

describe('classify', () => {
  it('matches a source to its registered scope', () => {
    expect(classify('CA State Controller - Expenditures', reg))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ca-sco-city-exp' });
  });

  it('does NOT let the CA SCO entry claim the publicpay salaries source', () => {
    // Same office, same prefix, unrelated program, dataset_type='salaries', and NOT
    // covered by the Modesto reconciliation. Regression test for RECON §1.3 -- the
    // over-matching this milestone exists to prevent.
    expect(classify('CA State Controller — Government Compensation in California (publicpay.ca.gov)', reg))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
  });

  it('returns unknown for a source no entry matches', () => {
    expect(classify('Some New Loader FY2027', reg))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
  });

  it('REFUSES to classify from an entry with no evidence', () => {
    // The safety property. An entry that asserts a scope without a reconciliation
    // is exactly the guess this milestone exists to prevent, so it classifies as
    // unknown no matter what its `scope` field claims.
    expect(classify('Plausible Source 2024', reg))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
  });

  it('treats placeholder evidence as no evidence', () => {
    // `evidence: {}` left behind as a TODO must not be able to classify either --
    // otherwise the evidence rule is satisfied by the SHAPE of an object rather
    // than by a reconciliation having happened.
    const placeholders = [
      { id: 'p1', match: /^P1$/, scope: SCOPE.GENERAL_FUND, evidence: {} },
      { id: 'p2', match: /^P2$/, scope: SCOPE.GENERAL_FUND, evidence: { document: 'TODO', figures: '' } },
      { id: 'p3', match: /^P3$/, scope: SCOPE.GENERAL_FUND, evidence: { document: '   ', figures: 'x' } },
    ];
    for (const s of ['P1', 'P2', 'P3']) {
      expect(classify(s, placeholders)).toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
    }
  });

  it('returns unknown for null/empty data_source rather than throwing', () => {
    expect(classify(null, reg).scope).toBe(SCOPE.UNKNOWN);
    expect(classify('', reg).scope).toBe(SCOPE.UNKNOWN);
    expect(classify(undefined, reg).scope).toBe(SCOPE.UNKNOWN);
    expect(classify('   ', reg).scope).toBe(SCOPE.UNKNOWN);
  });

  it('returns unknown for a missing or empty registry rather than throwing', () => {
    expect(classify('CA State Controller - Expenditures', []).scope).toBe(SCOPE.UNKNOWN);
    expect(classify('CA State Controller - Expenditures', undefined).scope).toBe(SCOPE.UNKNOWN);
  });

  it('takes the FIRST matching entry so precedence is explicit', () => {
    const overlapping = [
      { id: 'specific', match: /^CA State Controller - Revenues/i, scope: SCOPE.ALL_FUNDS, evidence: { document: 'd', figures: 'f' } },
      { id: 'general', match: /^CA State Controller/i, scope: SCOPE.ALL_FUNDS, evidence: { document: 'd', figures: 'f' } },
    ];
    expect(classify('CA State Controller - Revenues', overlapping).entryId).toBe('specific');
  });

  it('never returns an entryId alongside an unknown scope', () => {
    // The invariant the classifier and Task 5's tally both rely on: a non-null
    // entryId means a real classification happened, always.
    for (const s of ['Plausible Source 2024', 'nothing matches this', '', null]) {
      const r = classify(s, reg);
      if (r.scope === SCOPE.UNKNOWN) expect(r.entryId).toBeNull();
    }
  });

  it('does not let a throwing match pattern take the whole classifier down', () => {
    // A malformed entry blocks its own family and nothing else. Same failure
    // direction as caRecon: nothing is waved through by absence.
    const hostile = [
      { id: 'boom', match: { test() { throw new Error('bad pattern'); } }, scope: SCOPE.ALL_FUNDS, evidence: { document: 'd', figures: 'f' } },
      { id: 'fine', match: /^Good Source$/, scope: SCOPE.GENERAL_FUND, evidence: { document: 'd', figures: 'f' } },
    ];
    expect(classify('Good Source', hostile)).toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'fine' });
  });
});

describe('the SF / SD own-portal budget sources (SCOPE-01-RECON §12)', () => {
  // These four sources arrived unclassified and produced 4 of the 21 scope seams
  // on 2026-10-09: FY2024 SCO actuals (all_funds) meeting an FY2025 row at
  // `unknown`. Both publishers' own data reconciles to the dollar and both carry
  // PROPRIETARY funds (Enterprise, Internal Service) -- so neither is
  // general_fund, and neither is total_governmental either.
  it('classifies all four as all_funds', () => {
    for (const src of [
      'San Francisco Operating Budget', 'San Francisco Revenue Budget',
      'San Diego Operating Budget', 'San Diego Revenue Budget',
    ]) {
      expect(classify(src, FUND_SCOPE_REGISTRY).scope, src).toBe(SCOPE.ALL_FUNDS);
    }
  });

  it('does NOT claim a differently-named source from the same cities', () => {
    // The over-matching guard this registry exists to enforce. A pattern like
    // /^San Francisco/ would claim any future SF loader no reconciliation covers.
    for (const src of [
      'San Francisco Salaries', 'San Diego Salaries',
      'San Francisco Capital Budget', 'San Diego Adopted Budget',
      'CA State Controller - Expenditures',
    ]) {
      const got = classify(src, FUND_SCOPE_REGISTRY);
      // String() because an unmatched source returns entryId null, and toMatch(null) throws
      // -- which would make this pass for the wrong reason the moment it stopped matching.
      expect(String(got.entryId), src).not.toMatch(/^(sf|sd)-own-portal/);
    }
  });
});

describe('compareTallies — what was predicted vs what the table holds', () => {
  // #235. classifyFundScope.mjs printed a post-write tally computed from what the
  // REGISTRY CLAIMS, under the heading "verify in SQL", and the SQL did not match:
  // predicted general_fund 77,792 / unknown 10,771, measured 77,912 / 10,651. The
  // gap is rows classified but claimed by no entry (#234), so it is not constant —
  // it reads like drift. A number printed after a write must be a measurement.
  it('reports no discrepancy when the table matches the prediction', () => {
    const r = compareTallies(
      { general_fund: 10, all_funds: 5, unknown: 2 },
      { general_fund: 10, all_funds: 5, unknown: 2 },
    );
    expect(r.ok).toBe(true);
    expect(r.deltas).toEqual([]);
  });

  it('reports the signed delta per scope, largest first', () => {
    const r = compareTallies(
      { general_fund: 77792, unknown: 10771 },
      { general_fund: 77912, unknown: 10651 },
    );
    expect(r.ok).toBe(false);
    expect(r.deltas).toEqual([
      { scope: 'general_fund', predicted: 77792, measured: 77912, delta: 120 },
      { scope: 'unknown', predicted: 10771, measured: 10651, delta: -120 },
    ]);
  });

  it('still reports when the TOTALS agree but the distribution does not', () => {
    // The actual #235 shape: the two sides balance, so a total-only check passes
    // while every bucket is wrong.
    const r = compareTallies(
      { general_fund: 100, unknown: 50 },
      { general_fund: 120, unknown: 30 },
    );
    expect(r.ok).toBe(false);
    expect(r.deltas.map((d) => d.delta)).toEqual([20, -20]);
  });

  it('treats a scope missing from one side as zero, not as absent', () => {
    // A scope that drops to zero must show as a delta, not vanish from the report.
    const r = compareTallies({ all_funds: 7 }, {});
    expect(r.deltas).toEqual([{ scope: 'all_funds', predicted: 7, measured: 0, delta: -7 }]);
  });
});

describe('the session-8 local ACFR families (SCOPE-01-RECON §13)', () => {
  // #234. 120 rows carried a general_fund that NO registry entry claimed — they
  // were written at load time, bypassing the registry whose stated guarantee is
  // that an unevidenced claim is "structurally incapable of reaching the
  // database". The scopes were right; the evidence was missing.
  const SOURCES = [
    'City of Biloxi ACFR — General Fund Revenue by Source (FY2022 actual, GAAP basis)',
    'Harrison County ACFR — General Fund Expenditure by Function (FY2023 actual, GAAP basis)',
    'Lexington-Fayette Urban County Government ACFR — General Fund Revenue by Source (FY2024 actual, GAAP basis)',
    'City of Grand Forks ACFR — General Fund Expenditure by Function (FY2024 actual, GAAP basis)',
    'Grand Forks County ACFR — General Fund Revenue by Source (FY2024 actual, GAAP basis)',
    'City of Aberdeen ACFR — General Fund Expenditure by Function (FY2024 actual, GAAP basis)',
    'Brown County ACFR — General Fund Revenue by Source (FY2024 actual, modified cash basis)',
  ];

  it('classifies all seven entities as general_fund', () => {
    for (const src of SOURCES) {
      expect(classify(src, FUND_SCOPE_REGISTRY).scope, src).toBe(SCOPE.GENERAL_FUND);
    }
  });

  it('does NOT claim the Total Governmental column of the same statements', () => {
    // Every reconciliation in RECON §13 reads the General Fund column and the
    // Total Governmental column off the SAME page, because the $0 tie gate is
    // blind to a wrong-column read. A future Total Governmental loader for these
    // same entities must NOT inherit general_fund from these entries.
    for (const src of [
      'City of Biloxi ACFR — Total Governmental Expenditure by Function (FY2022 actual, GAAP basis)',
      'Brown County ACFR — Total Governmental Revenue by Source (FY2024 actual, modified cash basis)',
    ]) {
      expect(classify(src, FUND_SCOPE_REGISTRY).scope, src).toBe(SCOPE.UNKNOWN);
    }
  });

  it('keeps Aberdeen SD and Brown County SD on their own basis wording', () => {
    // Aberdeen is GAAP; Brown County, its own parent county, is modified cash.
    // The pattern spells both out rather than allowing either word for either
    // entity, so a basis that silently changed would stop matching and show up
    // as a row-count drift instead of being absorbed.
    expect(classify('City of Aberdeen ACFR — General Fund Revenue by Source (FY2024 actual, modified cash basis)',
      FUND_SCOPE_REGISTRY).scope).toBe(SCOPE.UNKNOWN);
    expect(classify('Brown County ACFR — General Fund Revenue by Source (FY2024 actual, GAAP basis)',
      FUND_SCOPE_REGISTRY).scope).toBe(SCOPE.UNKNOWN);
  });
});

describe('auditClassified — can the gate SEE an unevidenced classification?', () => {
  // #234 part 2. The partition gate balances `claimed + unknown = total`, which
  // is true whether or not a CLASSIFIED row was claimed by anyone — so 120 rows
  // sat general_fund with no entry behind them and no harness noticed. The
  // registry's guarantee ("structurally incapable of reaching the database") was
  // enforced on the write path only, and the loaders do not use it.
  const reg2 = [
    { id: 'e1', match: /^Known Source$/, scope: SCOPE.GENERAL_FUND,
      evidence: { document: 'doc', figures: '1 = 1' } },
  ];

  it('is silent when every classified row is claimed', () => {
    const r = auditClassified([
      { data_source: 'Known Source', fund_scope: SCOPE.GENERAL_FUND },
      { data_source: 'Nobody Claims This', fund_scope: SCOPE.UNKNOWN },
    ], reg2);
    expect(r.unclaimed).toEqual([]);
    expect(r.mismatched).toEqual([]);
  });

  it('reports a CLASSIFIED row no entry claims', () => {
    const r = auditClassified([
      { data_source: 'Loader Wrote This', fund_scope: SCOPE.GENERAL_FUND },
      { data_source: 'Loader Wrote This', fund_scope: SCOPE.GENERAL_FUND },
    ], reg2);
    expect(r.unclaimed).toEqual([
      { dataSource: 'Loader Wrote This', scope: SCOPE.GENERAL_FUND, rows: 2 },
    ]);
  });

  it('does NOT report unknown rows — an honest unknown is the point', () => {
    const r = auditClassified([{ data_source: 'Anything', fund_scope: SCOPE.UNKNOWN }], reg2);
    expect(r.unclaimed).toEqual([]);
  });

  it('reports a row whose stored scope DISAGREES with the entry that claims it', () => {
    // A stale stamp: the registry was corrected but the table was never re-run.
    const r = auditClassified([
      { data_source: 'Known Source', fund_scope: SCOPE.ALL_FUNDS },
    ], reg2);
    expect(r.mismatched).toEqual([
      { dataSource: 'Known Source', stored: SCOPE.ALL_FUNDS, registry: SCOPE.GENERAL_FUND, rows: 1 },
    ]);
    expect(r.unclaimed).toEqual([]);
  });
});

describe('SCOPE', () => {
  it('matches the treasury.budgets CHECK constraint exactly', () => {
    // Drift between this enum and the constraint is a write that fails in
    // production, so the two are asserted equal rather than assumed so.
    expect([...SCOPE_VALUES].sort()).toEqual(
      ['all_funds', 'general_fund', 'governmental_operating', 'total_governmental', 'unknown'],
    );
    expect(Object.values(SCOPE).sort()).toEqual([...SCOPE_VALUES].sort());
  });

  it('no longer carries special_revenue', () => {
    // Added for the MA "Schedule A — Special Revenue Funds" label, then dropped
    // when that label turned out to describe General Fund data -- RECON §4.4.
    // Asserted rather than merely deleted, so a re-add has to be deliberate and
    // has to come with a source that genuinely needs it.
    expect(SCOPE.SPECIAL_REVENUE).toBeUndefined();
    expect(SCOPE_VALUES).not.toContain('special_revenue');
  });
});

describe('validateRegistry', () => {
  it('rejects an entry claiming a scope with no evidence', () => {
    const r = validateRegistry(reg);
    expect(r.ok).toBe(false);
    expect(r.unevidenced).toEqual(['no-evidence']);
  });

  it('accepts a registry where every non-unknown entry is evidenced', () => {
    expect(validateRegistry([reg[0]]).ok).toBe(true);
  });

  it('rejects duplicate entry ids', () => {
    const dup = [reg[0], { ...reg[0] }];
    const r = validateRegistry(dup);
    expect(r.ok).toBe(false);
    expect(r.duplicateIds).toEqual(['ca-sco-city-exp']);
  });

  it('rejects a scope value the CHECK constraint would refuse', () => {
    const r = validateRegistry([
      { id: 'bad-scope', match: /^x$/, scope: 'enterprise', evidence: { document: 'd', figures: 'f' } },
    ]);
    expect(r.ok).toBe(false);
    expect(r.badScopes).toEqual(['bad-scope']);
  });

  it('rejects an entry whose match is not a usable pattern', () => {
    const r = validateRegistry([
      { id: 'bad-match', match: 'CA State Controller', scope: SCOPE.ALL_FUNDS, evidence: { document: 'd', figures: 'f' } },
    ]);
    expect(r.ok).toBe(false);
    expect(r.badMatches).toEqual(['bad-match']);
  });

  it('exempts an explicitly-unknown entry from the evidence rule', () => {
    // An entry may record "this family is known to be unclassified" without a
    // reconciliation -- there is nothing to reconcile to.
    const r = validateRegistry([
      { id: 'known-unclassified', match: /^x$/, scope: SCOPE.UNKNOWN, evidence: null },
    ]);
    expect(r.ok).toBe(true);
  });

  it('accepts an empty registry, which is the pre-Task-4 state', () => {
    expect(validateRegistry([]).ok).toBe(true);
  });
});

describe('comparability', () => {
  it('treats unknown as non-comparable', () => {
    expect([...NON_COMPARABLE_SCOPES]).toEqual(['unknown']);
    expect(isComparableScope(SCOPE.UNKNOWN)).toBe(false);
  });

  it('treats the four whole-entity totals as comparable', () => {
    expect(isComparableScope(SCOPE.GENERAL_FUND)).toBe(true);
    expect(isComparableScope(SCOPE.GOVERNMENTAL_OPERATING)).toBe(true);
    expect(isComparableScope(SCOPE.TOTAL_GOVERNMENTAL)).toBe(true);
    expect(isComparableScope(SCOPE.ALL_FUNDS)).toBe(true);
  });

  it('does not treat an unrecognised value as comparable', () => {
    expect(isComparableScope('enterprise')).toBe(false);
    expect(isComparableScope(undefined)).toBe(false);
  });
});

describe('isComparablePair — the fund scope is half the predicate', () => {
  const row = (scope, accountingBasis) => ({ scope, accountingBasis });

  it('REFUSES two different scopes, whatever the basis says', () => {
    // ⚠ This is the regression. Before 2026-11-02 the function checked only that
    // each scope was individually comparable and then compared the BASES, so
    // every one of these returned true -- a General Fund figure declared
    // comparable to an All Funds one, which is the precise claim this module
    // exists to refuse. Nothing calls it at runtime, so nothing caught it.
    expect(isComparablePair(row('general_fund', 'gaap'), row('all_funds', 'gaap'))).toBe(false);
    expect(isComparablePair(row('general_fund', 'gaap'), row('total_governmental', 'gaap')))
      .toBe(false);
    expect(isComparablePair(row('governmental_operating', 'gaap'), row('total_governmental', 'gaap')))
      .toBe(false);
    // and with the basis absent on both sides, where the basis check cannot help
    expect(isComparablePair(row('general_fund', null), row('all_funds', null))).toBe(false);
  });

  it('still permits the same scope on the same basis', () => {
    expect(isComparablePair(row('general_fund', 'gaap'), row('general_fund', 'gaap'))).toBe(true);
    expect(isComparablePair(
      row('governmental_operating', 'unknown'), row('governmental_operating', 'gaap'),
    )).toBe(true); // absence never blocks -- the documented rule, unchanged
  });

  it('still refuses a PROVEN basis mismatch at the same scope', () => {
    expect(isComparablePair(row('general_fund', 'cash'), row('general_fund', 'gaap'))).toBe(false);
    expect(isComparablePair(row('general_fund', 'cash'), row('general_fund', 'modified_cash')))
      .toBe(false);
  });

  it('still refuses unknown on either side', () => {
    expect(isComparablePair(row('unknown', 'gaap'), row('unknown', 'gaap'))).toBe(false);
  });
});

describe('the shipped registry', () => {
  it('validates -- no entry claims a scope without evidence', () => {
    // The gate that keeps a guess out of the database. If this fails, someone
    // added an entry ahead of its reconciliation.
    expect(validateRegistry(FUND_SCOPE_REGISTRY)).toMatchObject({
      ok: true, unevidenced: [], duplicateIds: [], badScopes: [], badMatches: [], missingIds: 0,
    });
  });

  it('classifies each reconciled source', () => {
    // One assertion per evidenced entry. Each pairs with a numbered section of
    // SCOPE-01-RECON.md; adding one here without adding one there is the thing
    // the evidence rule exists to make impossible.
    expect(classify('CA State Controller - Expenditures', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ca-sco-city-exp' });   // §2.1
    expect(classify('CA State Controller - Revenues', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ca-sco-city-rev' });   // §4.1
    expect(classify('CA State Controller - County Expenditures', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ca-sco-county-exp' }); // §4.2
    expect(classify('CA State Controller - County Revenues', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ca-sco-county-rev' }); // §4.3
    expect(classify('Utah State ACFR — General Fund (FY2020 actual, GAAP basis)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'state-acfr-gf' }); // §4.5
    expect(classify('Connecticut State ACFR — General Fund Revenue (FY2024 actual, GAAP basis)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'state-acfr-gf' }); // §4.5
    expect(classify('WA State Auditor — Spokane Annual Financial Report FY2019 (General Fund, Revenue by Source)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'wa-sao' });        // §4.6
    expect(classify('WA State Auditor — Kitsap County Annual Financial Report FY2011 (General Fund, Expenditure by Function)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'wa-sao' });        // §4.6
    expect(classify('Minnesota Office of the State Auditor City/County Finances Report', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.TOTAL_GOVERNMENTAL, entryId: 'mn-osa' });  // §4.7
    expect(classify('Ohio Auditor of State Summarized Annual Financial Reports', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.TOTAL_GOVERNMENTAL, entryId: 'oh-aos' });  // §4.8
    // MA DLS — MA-01-RECON.md §4, §4a, §4b. Per-town labels, so these patterns
    // are end-anchored on the family suffix rather than the whole string.
    expect(classify('Leyden — MA General Fund Expenditures', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'ma-dls-gf-exp' });
    expect(classify('Acton — MA General Fund Revenues', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.GENERAL_FUND, entryId: 'ma-dls-gf-rev' });
  });

  it('leaves the MERGED-AWAY "General Fund Revenue by Source" label unclassified', () => {
    // 20261114130000. Those 1,749 rows were Schedule A General Fund revenue all
    // along, split from ma-dls-gf-rev by load vintage (FY2021-2025) and nothing
    // else: same report, same scope, same 11 root names, same 351 municipalities,
    // and every row on BOTH sides already cited the identical
    // ScheduleA.GeneralFund URL on islAmountType=Revenues. They were merged in,
    // and the entry that matched this string was deleted rather than left
    // matching an empty set.
    //
    // ⚠ Same scope either way, so nothing a reader sees changed — which is
    // exactly why only a test can keep the dead pattern from creeping back.
    expect(classify('Adams — MA DLS General Fund Revenue by Source', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
    expect(FUND_SCOPE_REGISTRY.map((e) => e.id)).not.toContain('ma-dls-gf-rev-by-source');
    // ⛔ The report this label NAMED is real and still has its own entry, at the
    // all_funds scope it actually carries. Deleting the wrong label must not
    // delete the right one.
    expect(classify('Hudson — MA DLS Revenue by Source (Total Receipts)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.ALL_FUNDS, entryId: 'ma-dls-rev-by-source-total-receipts' });
  });

  it('leaves the FALSE "Special Revenue Funds" label UNCLASSIFIED, deliberately', () => {
    // MA-01-RECON.md §4a proves those 1,560 rows carry figures byte-identical to
    // the GENERAL FUND expenditure workbook, so the label is wrong. No pattern is
    // written for it: classification is per SOURCE STRING, so matching this one
    // would put a statement the recon disproves into the audit trail of record.
    // The label gets corrected in the database; the registry never learns it.
    expect(classify('Acushnet — MA DLS Schedule A — Special Revenue Funds', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
  });

  it('anchors the MA patterns to the family suffix, not a bare town name', () => {
    // ` — MA General Fund Expenditures$` must not be loosened to something like
    // /MA General Fund/ , which would also claim the Revenues family and the
    // DLS-by-source family and silently merge three entries into one.
    const exp = FUND_SCOPE_REGISTRY.find((e) => e.id === 'ma-dls-gf-exp');
    expect(exp.match.test('Natick — MA General Fund Expenditures')).toBe(true);
    expect(exp.match.test('Natick — MA General Fund Revenues')).toBe(false);
    expect(exp.match.test('Natick — MA DLS General Fund Revenue by Source')).toBe(false);
    // and it must not match a town whose NAME ends in the family string
    expect(exp.match.test('MA General Fund Expenditures')).toBe(false);
  });

  it('every total_governmental entry states its reporting entity', () => {
    // The dimension fund_scope cannot express (RECON §4.7). SCOPE-02 adds a
    // `reporting_entity` column; until then, each entry at this level must say
    // where it stands, so the SCOPE-02 migration has its inputs already written
    // down rather than needing every source re-probed.
    // ⚠ SCOPE-04 adds the third, and it is the first DERIVED one: `ca-sco-derived-tg`
    // is Treasury Tracker's own arithmetic over CA State Controller components, not
    // a figure any government published at this level. That is precisely why the
    // `derivation` column exists — `total_governmental` alone now spans two
    // epistemically different kinds of figure, and this list is the place that fact
    // is hardest to overlook.
    // ⚠ `fl-dfs-afr` (Knight session 3) joins on 2026-08-29. It is the first at
    // this level whose scope is read off SEPARATE PUBLISHED FUND COLUMNS rather
    // than off a statement heading, so it is also the first whose reporting
    // entity is settled by which columns TT declined to sum.
    // ⚠ `mi-treasury-f65-tg` (Knight session 7a) joins on 2026-08-30 as the
    // SECOND derived entry at this level, and the first derived one whose
    // components are separate PUBLISHED COLUMNS rather than TT's own arithmetic
    // over fund-level rows: the F-65 instructions enumerate column a + column b
    // as exactly the governmental funds, so the derivation is a two-column sum
    // the publisher defined. It is also the first family in TT to carry two
    // scopes from one loader, which is why its label — and therefore its
    // registry entry — is scope-specific.
    // ⚠⚠ `ne-apa-municipal-audit-tg` joins on 2026-12-09, and it is the first at
    // this level whose OWN STATE holds a sibling family at a DIFFERENT scope from
    // the SAME publisher and the same filing window: the APA's municipal WAIVER
    // form is `all_funds` and includes the village electric utility, while this
    // one is governmental funds only. PA's two reports (above) differ by report;
    // these two differ by WHICH DOCUMENT A GOVERNMENT WAS REQUIRED TO FILE, which
    // can change year to year for one village. That is why the reporting-entity
    // measurement below was re-run against the municipal corpus instead of being
    // inherited from `ne-apa-county-audit-tg`.
    const totGov = FUND_SCOPE_REGISTRY.filter((e) => e.scope === SCOPE.TOTAL_GOVERNMENTAL);
    // ⚠ `pa-dced-clgs30-county` joins on 2026-09-03. It is the first at this level
    // whose SIBLING in the same state sits at a DIFFERENT scope: DCED publishes two
    // separate reports, and the municipal one is all_funds. That is why the PA
    // entries are report-specific rather than one Pennsylvania entry.
    // ⚠ `in-county-acfr-tg` joins on 2026-09-08. It is the first at this level
    // read from a government's OWN AUDITED ACFR rather than from a state
    // publisher's compilation, and the first whose reporting-entity boundary is
    // itself the subject of an audit modification: Allen County is QUALIFIED in
    // all nine loaded years for omitting four fire protection districts from its
    // discretely presented component units, and Lake County ADVERSE for omitting
    // its component units entirely. Both concern a column this scope does not
    // report, which is precisely why the boundary has to be stated.
    // ⚠ `ny-osc-city-total-governmental` joins on 2026-10-10. It is the first at
    // this level whose reporting entity is UNKNOWN on evidence rather than for
    // want of probing: the ARM hands the inclusion decision to each local
    // government ("a decision will have to be made as to whether the library
    // meets the criteria for inclusion in the reporting entity"), and the CB
    // Housing Authority prefix shows some of the 61 cities fold a legally
    // separate component unit in as a fund while others do not. One answer
    // cannot cover the family, which is itself the finding.
    // ⚠ `ny-osc-school-total-governmental` joins on 2026-10-11, and its
    // reporting entity is UNKNOWN for the same reason: nothing in the district
    // AFR establishes whether a district consolidates its component units.
    // ⚠ `ny-osc-{town,village,county}-total-governmental` join on 2026-10-19,
    // finishing New York. Same filing, same manual, same UNKNOWN reporting
    // entity — but three entries rather than one, because the governmental
    // fund list genuinely differs by class. A town adds B/DA/DB and the S_
    // special districts; a county adds D/DM and must EXCLUDE bare `S`
    // (Workers' Compensation, proprietary, one letter from the governmental
    // S_ family); a village has neither block. One entry could not state
    // three different fund lists, and sharing the cities' entry would have
    // published evidence that says "All 61 cities" over a town's figure.
    // ⚠ `ia-dom-by-fund-{actual,adopted}-total-governmental` join on 2026-12-01.
    // They are the first at this level derived by EXCLUDING a named fund rather
    // than by summing included ones: Iowa DOM publishes an explicit `fund`
    // column whose seven values split cleanly into six governmental plus
    // `Proprietary Fund`, so total_governmental is "all funds less Proprietary".
    // That direction matters — a fund the publisher ADDS would land inside this
    // scope by default, which is why checkFundTree refuses an unrecognised fund
    // carrying money instead of letting "not Proprietary" absorb it.
    // ⚠ Reporting entity is UNKNOWN on evidence, as with NY OSC. The filing is a
    // fund-level budget certification carrying no component-unit disclosure, and
    // Iowa cities with separate utility or hospital boards may or may not report
    // them here; nothing in either dataset settles it. TWO entries, not one,
    // because actual (923/924) and adopted (926/929) are different filings from
    // different publisher tables and must not share an evidence statement.
    // ⚠ The four `ia-dom-county-*` entries join on 2026-12-02, and they reach
    // this scope by a THIRD route — neither summing included funds (NY OSC) nor
    // excluding a named one (the Iowa city families). The county form simply
    // publishes one view: ten service areas with no enterprise, proprietary or
    // business-type category anywhere, so there is no fund axis to sum over or
    // exclude from. FOUR entries, not one, because actual (936/938) and adopted
    // (937/939) are different filings and revenue and expenditure are different
    // publisher tables; they must not share an evidence statement.
    // ⚠ `ne-apa-county-audit-tg` joins on 2026-12-07 by a FOURTH route: the
    // statement itself is headed "- GOVERNMENTAL FUNDS" and prints a "Total
    // Governmental Funds" column, so the scope is read off the page rather than
    // summed, excluded or inferred from a single published view.
    // ⚠ `ne-apa-county-query-tg` joins on 2026-12-11 by a FIFTH route, and it is
    // the only one that reaches the scope WITHOUT READING A STATEMENT AT ALL.
    // The APA's FY2001-FY2011 query publishes a summary table with no fund
    // dimension, so the scope is established through the OVERLAP: in FY2010 and
    // FY2011 the same county-years have both a query figure and the county's
    // own report, and 63 of 65 readable ones tie TO THE CENT against receipts +
    // other financing. What the report covers is therefore what the query
    // figure covers. ⛔ Nebraska's FY2001-FY2011 MUNICIPAL rows keep `unknown` —
    // same state, same query, two scopes — because the municipal evidence is a
    // separately-filed utility and a county files none.
    // ⚠ `wi-dor-cmreb` joins on 2026-12-16 by a SIXTH route: the publisher
    // SAYS THE SCOPE IN ONE SENTENCE. Bulletin No. 124 §II opens "Line data for
    // each county and municipality are the amounts in the governmental fund
    // types", and fixes both edges under it — "Contains the activities of the
    // capital project and special assessment funds", "Does not include county
    // enterprises". No summing, no excluding, no overlap argument.
    // ⭐ The workbook then PROVES the exclusion arithmetically, which is what a
    // sentence cannot do: the trailing "Propriety Funds" columns sit outside
    // both totals, and adding them breaks the subtotal tie on 1,921 of 1,921
    // governments in CY2020 and again in CY2024. They are 24-41% of the
    // governmental total outside the towns, so it is not a rounding question.
    // ⛔ This is also the clearest case of `governmental_operating` being the
    // WRONG neighbour: Virginia excludes capital projects and debt service, and
    // Wisconsin names capital projects as included and puts debt service inside
    // its own `Sub-total Expenditure`. One entry, because one string covers all
    // 1,928 governments and all five years. RECON §16.3.
    expect(totGov.map((e) => e.id).sort()).toEqual(['ca-sco-derived-tg', 'fl-dfs-afr', 'ia-dom-by-fund-actual-total-governmental', 'ia-dom-by-fund-adopted-total-governmental', 'ia-dom-county-exp-actual', 'ia-dom-county-exp-adopted', 'ia-dom-county-rev-actual', 'ia-dom-county-rev-adopted', 'in-county-acfr-tg', 'mi-treasury-f65-tg', 'mn-osa', 'ne-apa-county-audit-tg', 'ne-apa-county-query-tg', 'ne-apa-municipal-audit-tg', 'ny-osc-city-total-governmental', 'ny-osc-county-total-governmental', 'ny-osc-school-total-governmental', 'ny-osc-town-total-governmental', 'ny-osc-village-total-governmental', 'oh-aos', 'pa-dced-clgs30-county', 'wi-dor-cmreb']);
    for (const e of totGov) {
      expect(e.evidence.figures, e.id).toMatch(/REPORTING ENTITY|reporting-entity/);
    }
  });

  it('does not let state-acfr-gf claim the Texas or CAFR variants', () => {
    // Texas calls its principal operating fund the General REVENUE Fund, and the
    // pre-GASB-34 rows are a different statement on a different basis. Both are
    // one word away from the state pattern and neither is evidenced -- RECON §1.5.
    expect(classify('Texas State ACFR — General Revenue Fund (FY2015 actual, GAAP basis)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
    expect(classify('Wisconsin State CAFR — General Fund Revenue (FY2000 actual, pre-GASB-34 combined statement basis)', FUND_SCOPE_REGISTRY))
      .toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
    // ...and it must not reach down to city/county ACFRs either. Tucson IS
    // classified now — by `az-muni-acfr-gf`, on its own evidence
    // (ACFR-GF-CLASSIFICATION-RECON.md) — so the assertion this test needs to
    // make is about WHICH entry claims it, not whether anything does. A city
    // ACFR being swept up by the STATE pattern would still be the bug.
    const tucson = classify(
      'City of Tucson ACFR — General Fund Expenditure by Function (FY2018 actual, GAAP basis)',
      FUND_SCOPE_REGISTRY,
    );
    expect(tucson.entryId).not.toBe('state-acfr-gf');
    expect(tucson.entryId).toBe('az-muni-acfr-gf');
  });

  it('records that ca-sco-county-rev is the one entry without a dollar tie', () => {
    // Not a behavioural assertion -- a tripwire. If a future reader wonders which
    // classifications are weakest, this is the list, and it should stay at one.
    // RECON §4.3 states what would overturn it.
    const noDollarTie = FUND_SCOPE_REGISTRY
      .filter((e) => /NOT a dollar tie/.test(e.evidence?.figures ?? ''))
      .map((e) => e.id);
    expect(noDollarTie).toEqual(['ca-sco-county-rev']);
  });

  it('leaves every other measured family UNKNOWN until Task 4', () => {
    // One representative string per family from RECON §1.2, so a pattern added
    // later cannot quietly start claiming a family that owes evidence.
    for (const s of [
      'CA State Controller — Government Compensation in California (publicpay.ca.gov)',
      // 'Virginia APA Comparative Report' moved OUT of this list on 2026-11-02,
      // the same way the MA DLS and ACFR-GF families did: it is now evidenced,
      // by the APA's own "Notes to the Comparative Report", and is asserted
      // below to be claimed by `va-apa-comparative-report`.
      'Transparent Utah',
      // The three MA DLS families moved OUT of this list when MA-01 evidenced
      // them; 'Acushnet — MA DLS Schedule A — Special Revenue Funds' stays
      // unclassified on purpose and has its own test above.
      'Wisconsin State CAFR — General Fund Revenue (FY2000 actual, pre-GASB-34 combined statement basis)',
      // The sixteen city/state ACFR families moved OUT of this list when
      // ACFR-GF-CLASSIFICATION-RECON.md evidenced them — same reason the three
      // MA DLS families did above. The representative string that used to sit
      // here, 'City of Tucson ACFR — General Fund Expenditure by Function', is
      // now asserted in the state-acfr-gf over-reach test to be claimed by
      // `az-muni-acfr-gf`.
      'Texas State ACFR — General Revenue Fund (FY2015 actual, GAAP basis)',
      'King County ACFR General Fund Operating (GAAP actuals)',
      'Sacramento Operating Budget',
      'bloomington-open-data',
      'Gresham All Funds Requirements FY2025',
    ]) {
      expect(classify(s, FUND_SCOPE_REGISTRY), s).toEqual({ scope: SCOPE.UNKNOWN, entryId: null });
    }
  });

  it('claims the Virginia APA family as governmental_operating, and nothing near it', () => {
    expect(classify('Virginia APA Comparative Report', FUND_SCOPE_REGISTRY)).toEqual({
      scope: SCOPE.GOVERNMENTAL_OPERATING, entryId: 'va-apa-comparative-report',
    });

    // ⚠ ANCHORED BOTH ENDS. TT already holds Virginia entities whose names
    // collide with North Carolina's (`Mecklenburg County`, `Charlotte County,
    // VA`, `Charlottesville`) — see the nc-local-acfr-gf warning above — and a
    // Virginia ACFR load is a live possibility. None of these may be claimed:
    for (const s of [
      'Virginia APA Comparative Report 2024',
      'Amended Virginia APA Comparative Report',
      'Mecklenburg County ACFR — General Fund Expenditure by Function',
      'State of Virginia ACFR — General Fund Revenue (FY2025 actual, GAAP basis)',
    ]) {
      expect(classify(s, FUND_SCOPE_REGISTRY).entryId, s).not.toBe('va-apa-comparative-report');
    }
  });

  it('has a stable, unique id per entry', () => {
    const ids = FUND_SCOPE_REGISTRY.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z0-9-]+$/.test(id))).toBe(true);
  });
});

// ── `--only <entryId>`: scoping a write without weakening the partition ──────
//
// The whole-corpus gate can be held red for YEARS by an entry nobody on the
// current milestone can adjudicate — Redmond shipped with fund_scope='unknown'
// for exactly that reason, which made the site tell readers "we have not
// verified which funds this figure covers" about 22 rows whose General Fund
// column had been independently re-derived and audited.
//
// `--only` must therefore let one clean entry be written while OTHER entries
// are broken, WITHOUT becoming a quiet --force: a problem involving the
// selected entry still blocks.
import { checkPartition } from '../scripts/lib/fundScope.mjs';

describe('checkPartition --only scoping', () => {
  // Local expectations: the pure function takes them as a parameter so the
  // library carries no milestone's row counts.
  const EXP = { 'wa-sao': 308, 'mi-treasury-f65-gf': 64 };
  const partition = (rowsById) => ({
    byEntry: new Map(Object.entries(rowsById).map(([id, rows]) => [id, { scope: 'general_fund', sources: [`src-${id}`], rows }])),
    unknownRows: 0,
    overlaps: [],
  });

  it('still blocks when the SELECTED entry is the one that is wrong', () => {
    // wa-sao claims more than expected -> must block even under --only.
    const r = checkPartition(partition({ 'wa-sao': 999999 }), 999999, { only: 'wa-sao', expected: EXP });
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(/wa-sao/);
  });

  it('does NOT block on a problem that belongs to a DIFFERENT entry', () => {
    // A foreign entry drifting must not hold the selected one hostage.
    const r = checkPartition(
      partition({ 'wa-sao': 308, 'mi-treasury-f65-gf': 58228 }), 58536, { only: 'wa-sao', expected: EXP });
    expect(r.ok).toBe(true);
    expect(r.deferred.join(' ')).toMatch(/mi-treasury-f65-gf/);
  });

  it('blocks on an overlap that involves the selected entry', () => {
    const p = partition({ 'wa-sao': 308 });
    p.overlaps = [{ src: 'WA State Auditor — x', hits: ['wa-sao', 'other'], rows: 1 }];
    const r = checkPartition(p, 308, { only: 'wa-sao', expected: EXP });
    expect(r.ok).toBe(false);
  });

  it('without --only, behaves exactly as before — any problem blocks', () => {
    const r = checkPartition(partition({ 'wa-sao': 308, 'mi-treasury-f65-gf': 58228 }), 58536, { expected: EXP });
    expect(r.ok).toBe(false);
  });
});

// ── Expectations the gate can never match ─────────────────────────────────
//
// classify() returns a null entryId for any entry whose scope is UNKNOWN, so
// those rows land in `unknownRows` and can never be attributed to the entry.
// fundScopeExpectations.mjs records two such entries on purpose
// (ne-apa-audit-data-query, ne-apa-county-query-gaap-unknown) and documents
// them as STRUCTURALLY UNREACHABLE — and until 2026-12-14 the gate reported
// both as "no source matched" on every run, so it could never pass.

describe('checkPartition skips expectations for unknown-scope entries', () => {
  const partition = (rowsById) => ({
    byEntry: new Map(Object.entries(rowsById).map(([id, rows]) => [id, { scope: 'general_fund', sources: [`src-${id}`], rows }])),
    unknownRows: 0,
    overlaps: [],
  });
  const registry = [
    { id: 'wa-sao', scope: 'general_fund' },
    { id: 'held-unknown', scope: 'unknown' },
    { id: 'real-but-missing', scope: 'general_fund' },
  ];

  it('does not report an unknown-scope entry as unmatched when given the registry', () => {
    const r = checkPartition(partition({ 'wa-sao': 308 }), 308, {
      expected: { 'wa-sao': 308, 'held-unknown': 66 }, registry,
    });
    expect(r.ok).toBe(true);
  });

  it('still reports a NON-unknown entry that matched nothing', () => {
    const r = checkPartition(partition({ 'wa-sao': 308 }), 308, {
      expected: { 'wa-sao': 308, 'held-unknown': 66, 'real-but-missing': 12 }, registry,
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(/real-but-missing/);
    expect(r.problems.join(' ')).not.toMatch(/held-unknown/);
  });

  it('without the registry, behaves exactly as before', () => {
    const r = checkPartition(partition({ 'wa-sao': 308 }), 308, {
      expected: { 'wa-sao': 308, 'held-unknown': 66 },
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join(' ')).toMatch(/held-unknown/);
  });

  it('the two documented Nebraska entries are unknown-scope in the real registry', () => {
    for (const id of ['ne-apa-audit-data-query', 'ne-apa-county-query-gaap-unknown']) {
      const e = FUND_SCOPE_REGISTRY.find((x) => x.id === id);
      expect(e, id).toBeDefined();
      expect(e.scope, id).toBe('unknown');
    }
  });
});

// ── The EXPECTED_ROWS table must describe the table as it is TODAY ───────────
//
// classifyFundScope was INERT from #132 (2026-09) to 2026-10-06: five entries
// carried pilot-era counts while four statewide sweeps landed, so the gate
// refused to write and measured nothing for a month. It failed CLOSED, so no
// row was mis-stamped — but a gate that cannot run is not a gate.
//
// These pin the re-measured values so the same drift is a test failure next
// time rather than a silent refusal nobody reads.
import { EXPECTED_ROWS } from '../scripts/data/fundScopeExpectations.mjs';

describe('EXPECTED_ROWS covers every statewide family', () => {
  it('carries the re-measured counts for the four 2026 statewide sweeps', () => {
    // Each number was measured in the live table with the entry's own anchored
    // pattern, with DISTINCT ids equal to the row count and zero strings
    // claimed by any other entry. Entity counts independently reconcile with
    // each sweep's own record.
    expect(EXPECTED_ROWS['mi-treasury-f65-gf']).toBe(58228);   // 1,856 units
    expect(EXPECTED_ROWS['mi-treasury-f65-tg']).toBe(58228);   // 1,856 units
    expect(EXPECTED_ROWS['fl-dfs-afr']).toBe(12764);           // 479 govts
    expect(EXPECTED_ROWS['pa-dced-clgs30-muni']).toBe(50034);  // 2,553 munis
    expect(EXPECTED_ROWS['pa-dced-clgs30-county']).toBe(1044); // 66 counties
    expect(EXPECTED_ROWS['in-county-acfr-tg']).toBe(198);      // 17 counties
  });

  it('keeps the two Michigan halves equal — they are one sweep split by scope', () => {
    // 58,228 x 2 = 116,456, the MI F-65 statewide total. If these ever diverge,
    // one scope lost rows the other kept.
    expect(EXPECTED_ROWS['mi-treasury-f65-gf']).toBe(EXPECTED_ROWS['mi-treasury-f65-tg']);
  });

  it('keeps the two Pennsylvania halves summing to the sweep total', () => {
    expect(EXPECTED_ROWS['pa-dced-clgs30-muni'] + EXPECTED_ROWS['pa-dced-clgs30-county'])
      .toBe(51078);
  });

  it('gives EVERY registry entry an expectation, so none can claim unmeasured', () => {
    const missing = FUND_SCOPE_REGISTRY
      .map((e) => e.id)
      .filter((id) => EXPECTED_ROWS[id] === undefined);
    expect(missing, `registry entries with no EXPECTED_ROWS: ${missing.join(', ')}`).toEqual([]);
  });

  it('and leaves NO expectation behind when a registry entry goes', () => {
    // ⚠⚠ THE OTHER DIRECTION, AND IT WAS NOT CHECKED UNTIL 2026-11-14. The test
    // above catches a registry entry nobody measured. Nothing caught a
    // MEASUREMENT OF NOTHING — an expectation whose entry had been deleted or
    // renamed, counting rows no pattern will ever claim again. It reads as a
    // covered family in a file whose whole job is to say what is covered.
    //
    // Found while merging ma-dls-gf-rev-by-source into ma-dls-gf-rev
    // (20261114130000): removing the entry would have left its 1,749-row
    // expectation sitting here, and every gate would still have been green.
    const ids = new Set(FUND_SCOPE_REGISTRY.map((e) => e.id));
    const orphans = Object.keys(EXPECTED_ROWS).filter((id) => !ids.has(id));
    expect(orphans, `EXPECTED_ROWS with no registry entry: ${orphans.join(', ')}`).toEqual([]);
  });
});

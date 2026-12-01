import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceNameFor, planYear, AXES } from '../scripts/loadIaStatewide.mjs';

const FIXTURE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ia',
);
const EMPTY_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)), 'fixtures/ia-empty',
);

describe('sourceNameFor', () => {
  it('names the scope and both exclusions, as PA and MI do', () => {
    expect(sourceNameFor({ dataset: 'operating', fiscalYear: 2018 })).toBe(
      'Iowa DOM City Budget and Actual Expenditures — Expenditure by Function '
      + '(FY2018 actual, all funds, excl. transfers and financing sources)',
    );
  });

  it('names the revenue side with its own form title', () => {
    expect(sourceNameFor({ dataset: 'revenue', fiscalYear: 2018 })).toBe(
      'Iowa DOM City Budget and Actual Revenue — Revenue by Source '
      + '(FY2018 actual, all funds, excl. transfers and financing sources)',
    );
  });
});

describe('planYear', () => {
  it('writes only sound city-years, each with exactly 9 leaves', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.children.length === 9)).toBe(true);
  });

  it('skips the short and all-zero cities, with a reason for each', async () => {
    const { skipped } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every((s) => typeof s.reason === 'string' && s.reason)).toBe(true);
    expect(skipped.map((s) => s.reason)).toContain('short');
    expect(skipped.map((s) => s.reason)).toContain('all_zero');
  });

  it('never writes a skipped city as $0', async () => {
    const { rows, skipped } = await planYear(FIXTURE_DIR, 2018, 'operating');
    const written = new Set(rows.map((r) => r.cityCode));
    expect(skipped.some((s) => written.has(s.cityCode))).toBe(false);
  });

  it('loads the side that exists when a city is in one dataset only', async () => {
    // 80G753 is in the operating fixture and not the revenue one. Planning
    // revenue must simply not mention it, never synthesise a zero tree.
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'revenue');
    expect(rows.some((r) => r.cityCode === '80G753')).toBe(false);
  });

  it('counts the checks it ran, so a no-op year can be refused', async () => {
    const { checksRun } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(checksRun).toBeGreaterThan(0);
  });

  it('REFUSES a year outside the dataset window', async () => {
    await expect(planYear(FIXTURE_DIR, 2014, 'operating')).rejects.toThrow(/window/i);
  });

  it('ties every planned root to the sum of its own leaves', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    for (const r of rows) {
      const sum = r.children.reduce((a, c) => a + c.amount, 0);
      expect(Math.abs(sum - r.total)).toBeLessThan(0.5);
    }
  });
});

describe('AXES', () => {
  it('declares all_funds — the revenue file includes enterprise, measured at 1.082', () => {
    expect(AXES.fund_scope).toBe('all_funds');
  });

  it('declares actual, not adopted', () => {
    expect(AXES.basis).toBe('actual');
  });

  it('declares derived — the root is published rows LESS the excluded leaves', () => {
    expect(AXES.derivation).toBe('derived');
  });

  it('leaves audit_grade and accounting_basis UNKNOWN — no evidence exists yet', () => {
    // Iowa Code ch. 11 splits audits by population, but this filing goes to the
    // Department of Management while the audit goes to the Auditor of State.
    // An entry is created when its evidence is, never before.
    expect(AXES.audit_grade).toBe('unknown');
    expect(AXES.accounting_basis).toBe('unknown');
  });

  it('starts the fiscal year in July, read from the file not hardcoded', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows[0].axes.fiscal_year_start_month).toBe(7);
  });

  it('carries a sourceDate on every planned row, or the chip will not render', async () => {
    // The MA family had source_url on all 16,826 rows and source_date on none;
    // one `&&` in the API then cost 24,573 budgets their source chip.
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.sourceDate)).toBe(true);
  });

  it('cites the landing page on every planned row', async () => {
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating');
    expect(rows.every((r) => r.sourceUrl === 'https://data.iowa.gov/catalog/dataset/925')).toBe(true);
  });
});

describe('the tie oracle can actually fail', () => {
  it('catches a leaf amount that disagrees with the publisher row it came from', async () => {
    // Guard against the tie being tautological. buildTree maps leaves to
    // amounts; the oracle re-reads `actual` off the publisher rows, filtered
    // by the exclusion set. Corrupt one leaf and the two paths must disagree.
    const { buildTree, checkTree, classifyCityYear } = await import('../scripts/lib/iaDom.mjs');
    const { oracleTotal } = await import('../scripts/loadIaStatewide.mjs');
    const rows = [
      ...['General Government', 'Public Safety', 'Public Works', 'Health and Social Services',
        'Culture and Recreation', 'Community and Economic Development', 'Debt Service',
        'Capital Projects', 'Business Type / Enterprise'].map((f) => ({ function: f, actual: '10' })),
      { function: 'Transfers Out Total', actual: '999' },
    ];
    const { leaves } = classifyCityYear(rows, 'operating');
    const tree = buildTree(leaves, 'operating');
    tree.children[0].amount += 1;              // a mis-mapped column
    tree.total = oracleTotal(rows, 'operating');
    expect(() => checkTree(tree, 'operating')).toThrow(/tie/i);
  });

  it('excludes the transfer row from the oracle total too', async () => {
    const { oracleTotal } = await import('../scripts/loadIaStatewide.mjs');
    const rows = [{ function: 'Public Safety', actual: '10' },
      { function: 'Transfers Out Total', actual: '999' }];
    expect(oracleTotal(rows, 'operating')).toBe(10);
  });
});

describe('commitYear', () => {
  const fakeDb = (existing = []) => {
    const calls = { rpc: [], ensure: [], selected: 0, schemas: [] };
    return {
      calls,
      schema(name) { calls.schemas.push(name); return this; },
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { calls.selected += 1; return { data: existing.shift() ?? null }; },
        };
      },
      async rpc(name, args) { calls.rpc.push({ name, args }); return { data: { rows_inserted: 9 }, error: null }; },
    };
  };
  const ensure = (calls) => async (_db, arg) => { calls.push(arg); return { id: `m-${arg.sourceEntityKey}` }; };

  it('REFUSES a year in which zero checks ran', async () => {
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = fakeDb();
    await expect(commitYear(db, EMPTY_DIR, 2018, 'operating', { ensure: ensure(db.calls.ensure) }))
      .rejects.toThrow(/no checks|zero checks/i);
  });

  it('stamps every written row with BOTH source_url and source_date', async () => {
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = fakeDb();
    const { written } = await commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure: ensure(db.calls.ensure) });
    expect(written).toBeGreaterThan(0);
    expect(db.calls.rpc).toHaveLength(written);
    expect(db.calls.rpc.every((c) => c.args.p_source_url && c.args.p_source_date)).toBe(true);
  });

  it('passes the publisher city_code as sourceEntityKey so a rename cannot fork', async () => {
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = fakeDb();
    await commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure: ensure(db.calls.ensure) });
    expect(db.calls.ensure.length).toBeGreaterThan(0);
    expect(db.calls.ensure.every((c) => c.sourceEntityKey && c.state === 'IA')).toBe(true);
  });

  it('passes fund_scope and basis — they are part of the RPC target key', async () => {
    // Omitting them defaults both to 'unknown', so a re-run matches nothing and
    // INSERTS a duplicate of every row instead of updating it.
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = fakeDb();
    await commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure: ensure(db.calls.ensure) });
    expect(db.calls.rpc.every((c) => c.args.p_fund_scope === 'all_funds'
      && c.args.p_basis === 'actual'
      && c.args.p_derivation === 'derived'
      && c.args.p_fiscal_year_start_month === 7)).toBe(true);
  });

  it('never overwrites a budget belonging to another publisher', async () => {
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = fakeDb([{ data_source: 'City of Des Moines Open Data' }]);
    const { written, conflicts } = await commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure: ensure(db.calls.ensure) });
    expect(conflicts).toBe(1);
    expect(db.calls.rpc).toHaveLength(written);
  });
});

describe('the never-overwrite guard reaches the right schema', () => {
  it('queries treasury.budgets, not the default schema', async () => {
    // budgets lives in the `treasury` schema. Querying the default schema
    // finds nothing, so the guard never fires and the loader would overwrite
    // another publisher's rows while looking entirely successful.
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const calls = { rpc: [], ensure: [], selected: 0, schemas: [] };
    const db = {
      calls,
      schema(name) { calls.schemas.push(name); return this; },
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() { calls.selected += 1; return { data: null }; },
        };
      },
      async rpc(name, args) { calls.rpc.push({ name, args }); return { data: { rows_inserted: 9 }, error: null }; },
    };
    const ensure = async (_d, a) => ({ id: `m-${a.sourceEntityKey}` });
    // ⚠⚠ USE FIXTURE_DIR, never `new URL(...).pathname.replace(/^\//, '')`.
    // On Windows that turns `/C:/repo/...` into `C:/repo/...` — still absolute,
    // so it passes locally. On Linux it turns `/home/runner/...` into
    // `home/runner/...` — RELATIVE, and the fixture is not found. It passed on
    // this machine and failed in CI for exactly that reason.
    await commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure });
    expect(calls.schemas).toContain('treasury');
  });
});

describe('code-review fixes', () => {
  const nameFor = (fy, ds) => (ds === 'operating'
    ? `Iowa DOM City Budget and Actual Expenditures — Expenditure by Function (FY${fy} actual, all funds, excl. transfers and financing sources)`
    : `Iowa DOM City Budget and Actual Revenue — Revenue by Source (FY${fy} actual, all funds, excl. transfers and financing sources)`);

  it('registers EVERY revenue year the revenue window admits, FY2013-16 included', async () => {
    // The revenue file is sound in FY2013-2016; only expenditure is defective.
    // One shared year alternation silently dropped 3,776 revenue rows to
    // unknown on all three axes.
    const regs = await Promise.all([
      import('../scripts/data/fundScopeRegistry.mjs').then((m) => m.FUND_SCOPE_REGISTRY),
      import('../scripts/data/basisRegistry.mjs').then((m) => m.BASIS_REGISTRY),
      import('../scripts/data/auditGradeRegistry.mjs').then((m) => m.AUDIT_GRADE_REGISTRY),
    ]);
    const { FY_WINDOW } = await import('../scripts/lib/iaDom.mjs');
    for (const reg of regs) {
      for (const fy of FY_WINDOW.revenue) {
        expect(reg.some((e) => e.match.test(nameFor(fy, 'revenue'))), `revenue FY${fy}`).toBe(true);
      }
      for (const fy of FY_WINDOW.operating) {
        expect(reg.some((e) => e.match.test(nameFor(fy, 'operating'))), `operating FY${fy}`).toBe(true);
      }
      // and the expenditure defect years must still be refused
      for (const fy of [2013, 2014, 2015, 2016]) {
        expect(reg.some((e) => e.match.test(nameFor(fy, 'operating'))), `operating FY${fy}`).toBe(false);
      }
    }
  });

  it('REFUSES a write the RPC rejected inside a successful call', async () => {
    // treasury_sync_city_budget reports failure in the payload, not as a
    // transport error. Counting it as written is the bulkLoadStateController
    // defect: a success line with a quietly smaller number.
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = {
      schema() { return this; },
      from() { return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: null, error: null }; } }; },
      async rpc() { return { data: { error: 'ambiguous target: two rows' }, error: null }; },
    };
    const ensure = async (_d, a) => ({ id: `m-${a.sourceEntityKey}` });
    await expect(commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure }))
      .rejects.toThrow(/ambiguous target/);
  });

  it('REFUSES when the never-overwrite lookup itself fails', async () => {
    // A failed select yields data=null, which looks exactly like "no existing
    // row" — so the guard passes and another publisher's budget is overwritten.
    const { commitYear } = await import('../scripts/loadIaStatewide.mjs');
    const db = {
      schema() { return this; },
      from() { return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: null, error: { message: 'permission denied' } }; } }; },
      async rpc() { return { data: { rows_inserted: 9 }, error: null }; },
    };
    const ensure = async (_d, a) => ({ id: `m-${a.sourceEntityKey}` });
    await expect(commitYear(db, FIXTURE_DIR, 2018, 'operating', { ensure }))
      .rejects.toThrow(/permission denied/);
  });
});

describe('the pilot wave', () => {
  it('names exactly 6 cities: 4 large, 2 small', async () => {
    const { PILOT_CITY_CODES } = await import('../scripts/loadIaStatewide.mjs');
    expect(PILOT_CITY_CODES).toHaveLength(6);
    // Des Moines, Cedar Rapids, Davenport, Iowa City — the four largest — plus
    // Le Roy and Berkley, the two smallest non-zero FY2018 spenders, so the
    // small-city path is exercised rather than assumed.
    expect(PILOT_CITY_CODES).toContain('77G717');
    expect(PILOT_CITY_CODES).toContain('27G252');
  });

  it('every pilot code is a city the registry knows', async () => {
    const { PILOT_CITY_CODES } = await import('../scripts/loadIaStatewide.mjs');
    const { iaEntityByCityCode } = await import('../scripts/data/iaDomEntities.mjs');
    expect(PILOT_CITY_CODES.every((c) => iaEntityByCityCode(c))).toBe(true);
  });

  it('plans only the pilot cities when onlyCities is given', async () => {
    const { planYear, PILOT_CITY_CODES } = await import('../scripts/loadIaStatewide.mjs');
    const { rows } = await planYear(FIXTURE_DIR, 2018, 'operating', { onlyCities: ['77G717'] });
    expect(rows.map((r) => r.cityCode)).toEqual(['77G717']);
    expect(PILOT_CITY_CODES).toContain('77G717');
  });
});

import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BY_FUND } from '../scripts/lib/iaDomByFund.mjs';
import {
  dataSourceString, axesFor, sourceDateForByFund, planByFund, commitByFund, SOURCE_PREFIX_BY_FUND,
  blockingHits, gateReport, toDbNode,
} from '../scripts/loadIaDomByFund.mjs';
import { storedZip } from './helpers/storedZip.mjs';

const HEADER_926 = 'unique_line_id,city_code,gnis_feature_id,city_name,fiscal_year,'
  + 'expense_line_item,expenditure_program,fund,value';

const line = (id, code, name, fy, leaf, mid, fund, value) =>
  `${id},${code},0,${name},${fy},${leaf},${mid},${fund},${value}`;

/**
 * A cache dir holding a fixture 926.zip and its meta.
 * @param {string[]} rows  data lines, header is added
 */
function fixtureDir(rows, { lastUpdated = '2026-08-04T13:52:18.643260-05:00' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'iadomload-'));
  writeFileSync(
    path.join(dir, '926.zip'),
    storedZip([{ name: 'rows_part_0001.csv', content: `${HEADER_926}\n${rows.join('\n')}\n` }]),
  );
  writeFileSync(
    path.join(dir, '926.meta.json'),
    JSON.stringify({ lastUpdated, title: 'City Budget Expenditures by Fund', numRows: rows.length }),
  );
  return dir;
}

/** Two years of clean rows for one registered city (01G001 = ADAIR). */
const cleanRows = () => [
  line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
  line('a2', '01G001', 'ADAIR', 2013, 'Streets', 'Public Works', 'General Fund', 50),
  line('a3', '01G001', 'ADAIR', 2013, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 400),
  line('a4', '01G001', 'ADAIR', 2013, 'Regular Transfers Out', 'Transfers', 'General Fund', 70),
  line('b1', '01G001', 'ADAIR', 2014, 'Police', 'Public Safety', 'General Fund', 111),
  line('b2', '01G001', 'ADAIR', 2014, 'Streets', 'Public Works', 'General Fund', 55),
  line('b3', '01G001', 'ADAIR', 2014, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 404),
];

describe('dataSourceString', () => {
  it('names the dataset, the axis, the year, the basis and the scope', () => {
    expect(dataSourceString(BY_FUND[926], 2013, 'all_funds')).toBe(
      'Iowa DOM City Budget Expenditures by Fund — Expenditure by Fund, Program and Line Item '
      + '(FY2013 adopted, all funds, excl. transfers and financing sources)',
    );
  });

  it('uses reader-facing scope wording, not the database token', () => {
    expect(dataSourceString(BY_FUND[923], 2019, 'general_fund'))
      .toContain('(FY2019 actual, general fund,');
    expect(dataSourceString(BY_FUND[929], 2020, 'total_governmental'))
      .toContain('(FY2020 adopted, total governmental,');
  });

  it('starts with the never-overwrite prefix', () => {
    for (const id of [923, 924, 926, 929]) {
      expect(dataSourceString(BY_FUND[id], 2019, 'all_funds')).toMatch(SOURCE_PREFIX_BY_FUND);
    }
  });
});

describe('axesFor', () => {
  it('carries the scope and the family basis', () => {
    expect(axesFor(BY_FUND[926], 'general_fund')).toMatchObject({
      basis: 'adopted', fund_scope: 'general_fund', fiscal_year_start_month: 7,
    });
    expect(axesFor(BY_FUND[923], 'all_funds')).toMatchObject({
      basis: 'actual', fund_scope: 'all_funds',
    });
  });

  it('declares audit_grade unknown — DOM is not the Auditor of State', () => {
    expect(axesFor(BY_FUND[926], 'all_funds').audit_grade).toBe('unknown');
  });
});

describe('sourceDateForByFund', () => {
  it('takes the date from the publisher, not the clock', () => {
    const dir = fixtureDir(cleanRows());
    expect(sourceDateForByFund(dir, 926)).toBe('2026-08-04');
  });

  it('THROWS when the fetcher has not run', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'iadomload-'));
    expect(() => sourceDateForByFund(dir, 926)).toThrow(/fetchIaDomByFund|missing/i);
  });
});

describe('planByFund', () => {
  it('excludes the financing category and scopes the total', async () => {
    const dir = fixtureDir(cleanRows());

    const all = await planByFund(dir, 926, 2013, 'all_funds');
    expect(all.rows).toHaveLength(1);
    expect(all.rows[0].total).toBe(550);          // 100 + 50 + 400, transfers dropped

    const gf = await planByFund(dir, 926, 2013, 'general_fund');
    expect(gf.rows[0].total).toBe(150);

    const gov = await planByFund(dir, 926, 2013, 'total_governmental');
    expect(gov.rows[0].total).toBe(150);          // Proprietary dropped
  });

  it('REFUSES a fiscal year outside the window', async () => {
    const dir = fixtureDir(cleanRows());
    await expect(planByFund(dir, 926, 2027, 'all_funds')).rejects.toThrow(/2027/);
  });

  it('writes a city present in this dataset but absent from its counterpart', async () => {
    // ⚠ Review Focus 3, stated precisely. Rosters drift 938-946 ACROSS the four
    // files, so a city can have expenditure rows and no revenue rows. That is
    // NOT a half-written row: each dataset writes its own `dataset_type`, so
    // the expenditure row stands alone and is correct. The thing that would be
    // a defect — an entity created for a city that is then skipped — is covered
    // by the ensure() test below.
    const dir = fixtureDir(cleanRows());
    const { rows, skipped } = await planByFund(dir, 926, 2014, 'all_funds');

    expect(rows).toHaveLength(1);
    expect(rows[0].datasetType).toBe('operating');
    expect(skipped).toEqual([]);
  });

  it('skips a city the entity registry does not know', async () => {
    // ⚠ Review Focus 3. Rosters drift 938-946 across the four files.
    const dir = fixtureDir([
      ...cleanRows(),
      line('z1', '99G999', 'NOWHERE', 2013, 'Police', 'Public Safety', 'General Fund', 10),
    ]);

    const { rows, skipped } = await planByFund(dir, 926, 2013, 'all_funds');

    expect(rows.map((r) => r.cityCode)).toEqual(['01G001']);
    expect(skipped).toContainEqual({ cityCode: '99G999', reason: 'unregistered' });
  });

  it('resolves a city by CODE, not by name', async () => {
    // 926 carries 946 codes under 956 names. Keying on the name forks the ten
    // cities published under two spellings, and every total still ties.
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('a2', '01G001', 'ADAIR CITY', 2013, 'Streets', 'Public Works', 'General Fund', 50),
    ]);

    const { rows } = await planByFund(dir, 926, 2013, 'all_funds');

    expect(rows).toHaveLength(1);
    expect(rows[0].total).toBe(150);
  });

  it('skips an all-zero city-year rather than writing $0', async () => {
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 0),
    ]);

    const { rows, skipped } = await planByFund(dir, 926, 2013, 'all_funds');

    expect(rows).toHaveLength(0);
    expect(skipped[0].reason).toBe('all_zero');
  });

  it('trims the fund cell before scoping, so general_fund loses nothing', async () => {
    // ⚠⚠ planByFund pre-filters on the RAW cell while buildFundTree trims
    // before the same test. A padded "General Fund " therefore survives into
    // all_funds and total_governmental (the trim inside buildFundTree rescues
    // them) but vanishes from general_fund — with no error and no `skipped`
    // entry, because a lower city count at that scope is also the normal
    // outcome. 01G003 is FONTANELLE.
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('b1', '01G003', 'FONTANELLE', 2013, 'Police', 'Public Safety', 'General Fund ', 250),
    ]);

    for (const scope of ['all_funds', 'general_fund', 'total_governmental']) {
      const { rows } = await planByFund(dir, 926, 2013, scope);
      expect(rows.map((r) => r.cityCode).sort(), scope).toEqual(['01G001', '01G003']);
    }
  });

  it('carries the landing page and the publisher date onto every row', async () => {
    const dir = fixtureDir(cleanRows());
    const { rows } = await planByFund(dir, 926, 2013, 'all_funds');

    expect(rows[0].sourceUrl).toBe('https://data.iowa.gov/catalog/dataset/926');
    expect(rows[0].sourceDate).toBe('2026-08-04');
  });
});

describe('gateReport', () => {
  it('THROWS on a money cell it cannot parse, rather than reading it as zero', async () => {
    // ⚠⚠ Coercing to 0 gives a CONFIDENT CLEAN BILL OF HEALTH over a file the
    // gate could not read: every cell reads zero, so fundPresenceGate finds no
    // non-zero neighbours and duplicateYearGate skips every city as
    // zero-on-both-sides. The load would still fail closed later, but the gate
    // verdict — the only check that can see the FY2027 shape — would be a lie.
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', '"1,234"'),
    ]);

    expect(() => gateReport(dir, 926)).toThrow(/not a number|shape/i);
  });

  it('THROWS when the financing category matches no row in the file', async () => {
    // ⚠⚠ The tie CANNOT catch a wrong finCategory: a mis-set category inflates
    // the root and the children by the same amount and ties perfectly. Nothing
    // else stands between that and publication, so the category is checked to
    // exist. Here 926's rows use 923's string, so 926's "Transfers" matches
    // nothing and ~30% of internal transfers would stay in every city.
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('a2', '01G001', 'ADAIR', 2013, 'Out', 'Other Financing Uses', 'General Fund', 70),
    ]);

    expect(() => gateReport(dir, 926)).toThrow(/Transfers/);
  });

  it('accepts a file whose financing category is present', async () => {
    const dir = fixtureDir(cleanRows());
    expect(() => gateReport(dir, 926)).not.toThrow();
  });
});

describe('blockingHits', () => {
  const dup = (fy, against) => ({ fy, against, share: 0.997, shared: 937 });

  it('blocks a duplicate when EITHER year is in the window', () => {
    // 926's window ends at FY2026, so FY2027 is out — but FY2026 is in.
    const out = blockingHits(926, { duplicates: [dup(2027, 2026)], fundPresence: [] });
    expect(out.duplicates).toHaveLength(1);
  });

  it('does NOT block the one DECIDED pair — 923 FY2023/FY2024', () => {
    // Corroborated three ways: FY2023 holds FY2024's dollars, FY2024 is
    // genuine, and the window already drops FY2023. Blocking here would cost
    // a good year.
    const out = blockingHits(923, { duplicates: [dup(2024, 2023)], fundPresence: [] });
    expect(out.duplicates).toEqual([]);
  });

  it('blocks a NEW duplicate in 923 even though that dataset has a decided pair', () => {
    const out = blockingHits(923, { duplicates: [dup(2022, 2021)], fundPresence: [] });
    expect(out.duplicates).toHaveLength(1);
  });

  it('blocks a zeroed fund inside the window and not outside it', () => {
    const inside = blockingHits(926, { duplicates: [], fundPresence: [{ fy: 2016, fund: 'Proprietary Fund', against: 2015 }] });
    const outside = blockingHits(926, { duplicates: [], fundPresence: [{ fy: 2027, fund: 'Proprietary Fund', against: 2026 }] });
    expect(inside.fundPresence).toHaveLength(1);
    expect(outside.fundPresence).toEqual([]);
  });

  it('reports the real files as blocking NOTHING', () => {
    // Both documented defects are already excluded by their windows, so a
    // clean run today must have an empty blocking set — otherwise the sweep
    // could never start.
    expect(blockingHits(923, { duplicates: [dup(2024, 2023)], fundPresence: [] }))
      .toEqual({ duplicates: [], fundPresence: [], cityFundZero: [] });
  });
});

describe('commitByFund', () => {
  const fakeDb = (calls) => ({
    schema: () => ({
      from: () => ({
        select: () => ({
          eq: function eq() { return this; },
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
    // `rows_inserted` is what classifySyncResult requires; a payload without
    // it is malformed and fails closed, which is the point of that helper.
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { rows_inserted: args.p_row_count }, error: null };
    },
  });

  it('refuses the whole run when a gate returns a hit', async () => {
    // A duplicated year must stop the load before anything is written, not be
    // filtered quietly out of it.
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('a9', '01G001', 'ADAIR', 2013, 'Regular Transfers Out', 'Transfers', 'General Fund', 5),
      line('b1', '01G001', 'ADAIR', 2014, 'Police', 'Public Safety', 'General Fund', 100),
    ]);
    const calls = [];

    await expect(
      commitByFund(fakeDb(calls), dir, 926, 2013, 'all_funds', { ensure: async () => ({ id: 1 }) }),
    ).rejects.toThrow(/duplicate|identical/i);

    expect(calls).toHaveLength(0);
  });

  it('REFUSES when only the PARTNER year of a duplicate is out of window', async () => {
    // ⚠⚠⚠ The shape the next defect of this class will take. Both documented
    // defects sit in the NEWEST year of their extract, and the excluded year is
    // by construction the newest — so "in-window year duplicated against an
    // out-of-window one" is the modal case, and a both-in-window filter drops
    // precisely it. The gate names a PAIR; which year is wrong takes evidence.
    const dir = fixtureDir([
      ...cleanRows(),
      line('y1', '01G001', 'ADAIR', 2026, 'Police', 'Public Safety', 'General Fund', 777),
      line('z1', '01G001', 'ADAIR', 2027, 'Police', 'Public Safety', 'General Fund', 777),
    ]);
    const calls = [];

    await expect(
      commitByFund(fakeDb(calls), dir, 926, 2026, 'all_funds', { ensure: async () => ({ id: 1 }) }),
    ).rejects.toThrow(/2026|2027/);

    expect(calls).toHaveLength(0);
  });

  it('ignores a gate hit on a year the window already excludes', async () => {
    // ⚠⚠ 926 really does carry a FY2027 zeroed-fund hit, and FY2027 is already
    // out of the window for that reason. Refusing on it would block all 18
    // loadable years for a defect in a year nobody is loading. The gate exists
    // to catch a NEW defect, not to re-litigate a decided one.
    const dir = fixtureDir([
      ...cleanRows(),
      line('p1', '01G001', 'ADAIR', 2027, 'Police', 'Public Safety', 'General Fund', 10),
      line('p2', '01G001', 'ADAIR', 2027, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 0),
      line('p3', '01G001', 'ADAIR', 2026, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 500),
    ]);
    const calls = [];

    const res = await commitByFund(fakeDb(calls), dir, 926, 2013, 'all_funds', {
      ensure: async () => ({ id: 1 }),
    });

    expect(res.written).toBe(1);
  });

  it('still refuses a gate hit that lands INSIDE the window', async () => {
    const dir = fixtureDir([
      line('a1', '01G001', 'ADAIR', 2013, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 0),
      line('a2', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('a9', '01G001', 'ADAIR', 2013, 'Regular Transfers Out', 'Transfers', 'General Fund', 5),
      line('b1', '01G001', 'ADAIR', 2014, 'Sewer', 'Business Type/Enterprise', 'Proprietary Fund', 500),
      line('b2', '01G001', 'ADAIR', 2014, 'Police', 'Public Safety', 'General Fund', 222),
    ]);
    const calls = [];

    await expect(
      commitByFund(fakeDb(calls), dir, 926, 2013, 'all_funds', { ensure: async () => ({ id: 1 }) }),
    ).rejects.toThrow(/Proprietary Fund/);

    expect(calls).toHaveLength(0);
  });

  it('does NOT create an entity for a city it will skip', async () => {
    // ⚠⚠ ensureMunicipality runs before the write, so a refused load strands
    // orphan entities — family A left BERKLEY behind with 0 budgets.
    //
    // ⚠ This used an UNREGISTERED code until commitByFund started refusing
    // those outright. The guarantee is unchanged and still worth a test; it is
    // asserted here through the skip reason that still exists, `all_zero`.
    // BRIDGEWATER (01G002) files nothing but zeros, so it is pruned to an empty
    // tree and never written.
    const dir = fixtureDir([
      ...cleanRows(),
      line('z1', '01G002', 'BRIDGEWATER', 2013, 'Police', 'Public Safety', 'General Fund', 0),
    ]);
    const ensured = [];
    const calls = [];

    await commitByFund(fakeDb(calls), dir, 926, 2013, 'all_funds', {
      ensure: async (_db, arg) => { ensured.push(arg.sourceEntityKey); return { id: 1 }; },
    });

    expect(ensured).toEqual(['01G001']);
    expect(ensured).not.toContain('01G002');
  });

  it('strands no entity when it refuses an unregistered code', async () => {
    // The refusal is only worth having if it fires BEFORE ensureMunicipality.
    const dir = fixtureDir([
      ...cleanRows(),
      line('z1', '99G999', 'NOWHERE', 2013, 'Police', 'Public Safety', 'General Fund', 10),
    ]);
    const ensured = [];

    await expect(
      commitByFund(fakeDb([]), dir, 926, 2013, 'all_funds', {
        ensure: async (_db, arg) => { ensured.push(arg.sourceEntityKey); return { id: 1 }; },
      }),
    ).rejects.toThrow(/99G999/);

    expect(ensured).toEqual([]);
  });

  it('passes fund_scope and basis to the RPC', async () => {
    // They are part of the RPC's target key; omitting them defaults both to
    // unknown, so a re-run matches nothing and INSERTS a duplicate.
    const dir = fixtureDir(cleanRows());
    const calls = [];

    await commitByFund(fakeDb(calls), dir, 926, 2013, 'general_fund', {
      ensure: async () => ({ id: 1 }),
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].args).toMatchObject({
      p_fund_scope: 'general_fund', p_basis: 'adopted', p_fiscal_year: 2013,
    });
    expect(calls[0].args.p_source_url).toBe('https://data.iowa.gov/catalog/dataset/926');
  });
});

describe('toDbNode — the database tree shape', () => {
  // ⚠⚠ `_treasury_insert_tree` reads TWO DIFFERENT KEYS. `c` holds child
  // CATEGORIES and recurses; `i` holds LINE ITEMS and inserts straight into
  // treasury.budget_line_items, reading the label from `d` — NOT from `n`.
  // Emitting `i` at every level sends the programs in as line items with a
  // null description, which is a NOT NULL violation on the first city.
  // nyOsc.mjs builds the same fund -> program -> line item shape; follow it.
  const fund = {
    name: 'General Fund',
    amount: 300,
    children: [{
      name: 'Public Safety',
      amount: 300,
      children: [
        { name: 'Police', amount: 200, children: [] },
        { name: 'Fire', amount: 100, children: [] },
      ],
    }],
  };

  it('puts child categories under `c`, never under `i`', () => {
    const node = toDbNode(fund);
    expect(node).toEqual({
      n: 'General Fund',
      a: 300,
      c: [{
        n: 'Public Safety',
        a: 300,
        i: [{ d: 'Police', a: 200 }, { d: 'Fire', a: 100 }],
      }],
    });
  });

  it('gives every line item a `d`, because description is NOT NULL', () => {
    const items = toDbNode(fund).c[0].i;
    expect(items.every((i) => typeof i.d === 'string' && i.d.length > 0)).toBe(true);
  });

  it('emits the two-level general_fund shape with items at the top node', () => {
    const program = fund.children[0];
    expect(toDbNode(program)).toEqual({
      n: 'Public Safety',
      a: 300,
      i: [{ d: 'Police', a: 200 }, { d: 'Fire', a: 100 }],
    });
  });

  it('emits a childless node bare, with neither `c` nor `i`', () => {
    expect(toDbNode({ name: 'Orphan', amount: 5, children: [] }))
      .toEqual({ n: 'Orphan', a: 5 });
  });
});

/**
 * ⚠⚠ A CITY THE REGISTRY DOES NOT KNOW IS A LOST CITY, NOT A SMALL NUMBER.
 * `planByFund` pushes {reason:'unregistered'} and continues, and nothing gated
 * on the count — so an Iowa city that incorporates next vintage, or a code cell
 * the publisher pads, is dropped while the run reports success. The only signal
 * was a number in a summary nobody asserts on.
 *
 * ⚠ Note the asymmetry this closes: the FUND cell was trimmed with a seven-line
 * comment about silent loss, while the CODE cell — whose failure mode is losing
 * a whole city rather than one scope — was passed to the lookup raw.
 */
describe('unregistered city codes', () => {
  const padded = () => [
    line('p1', ' 01G001 ', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
  ];

  it('trims a padded code so the city is still found', async () => {
    const dir = fixtureDir(padded());
    const { rows, skipped } = await planByFund(dir, 926, 2013, 'all_funds');
    expect(skipped).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0].municipalityName).toBe('ADAIR');
  });

  it('refuses to commit when a code is genuinely unknown', async () => {
    const dir = fixtureDir([
      line('u1', '99G999', 'NOWHERE', 2013, 'Police', 'Public Safety', 'General Fund', 100),
      line('u2', '01G001', 'ADAIR', 2013, 'Police', 'Public Safety', 'General Fund', 100),
    ]);
    await expect(
      commitByFund({}, dir, 926, 2013, 'all_funds', {
        gatesAlreadyChecked: true,
        ensure: async () => ({ id: 'm1' }),
      }),
    ).rejects.toThrow(/unregistered/i);
  });

  it('names the unknown codes in the refusal', async () => {
    const dir = fixtureDir([
      line('u1', '99G999', 'NOWHERE', 2013, 'Police', 'Public Safety', 'General Fund', 100),
    ]);
    await expect(
      commitByFund({}, dir, 926, 2013, 'all_funds', {
        gatesAlreadyChecked: true,
        ensure: async () => ({ id: 'm1' }),
      }),
    ).rejects.toThrow(/99G999/);
  });
});

/**
 * ⚠⚠ OLD BYTES BESIDE A NEW DATE, THE OTHER WAY ROUND. The fetcher writes
 * `<id>.zip` BEFORE `<id>.meta.json` so a crash cannot leave a new date on old
 * bytes. That ordering does nothing about the mirror image: a successful
 * download followed by a failed (or skipped) catalogue fetch leaves the PREVIOUS
 * run's `lastUpdated` sitting beside the new archive, and every row of the load
 * is stamped `source_date` the publisher never gave those bytes.
 *
 * A date is provenance, not decoration — this repo has shipped a wrong one
 * before. Binding the meta to the archive's byte length makes the mismatch
 * loud instead of invisible.
 */
describe('sourceDateForByFund binds the date to the bytes', () => {
  it('refuses when the meta describes a different archive', () => {
    const dir = fixtureDir(cleanRows());
    writeFileSync(
      path.join(dir, '926.meta.json'),
      JSON.stringify({ lastUpdated: '2026-08-04T13:52:18-05:00', zipBytes: 999999 }),
    );
    expect(() => sourceDateForByFund(dir, 926)).toThrow(/stale|byte|mismatch/i);
  });

  it('accepts a meta whose byte length matches the archive', () => {
    const dir = fixtureDir(cleanRows());
    const bytes = statSync(path.join(dir, '926.zip')).size;
    writeFileSync(
      path.join(dir, '926.meta.json'),
      JSON.stringify({ lastUpdated: '2026-08-04T13:52:18-05:00', zipBytes: bytes }),
    );
    expect(sourceDateForByFund(dir, 926)).toBe('2026-08-04');
  });

  it('still accepts a meta written before zipBytes existed', () => {
    const dir = fixtureDir(cleanRows());
    expect(sourceDateForByFund(dir, 926)).toBe('2026-08-04');
  });
});

describe('blockingHits — the city/fund rate gate', () => {
  const rate = (fy) => ({
    fy, pct: 0.138, hits: 907, pairs: 6572, worstFund: 'Proprietary Fund', worstCount: 794,
  });

  it('blocks a rate hit inside the window', () => {
    const out = blockingHits(926, { duplicates: [], fundPresence: [], cityFundZero: [rate(2016)] });
    expect(out.cityFundZero).toHaveLength(1);
  });

  it('does not block one outside the window', () => {
    // 926 FY2027 is the measured 13.78% defect — already excluded by the
    // window, so it must not block the years that DO load.
    const out = blockingHits(926, { duplicates: [], fundPresence: [], cityFundZero: [rate(2027)] });
    expect(out.cityFundZero).toEqual([]);
  });

  it('tolerates a report from before this gate existed', () => {
    expect(blockingHits(926, { duplicates: [], fundPresence: [] }).cityFundZero).toEqual([]);
  });
});

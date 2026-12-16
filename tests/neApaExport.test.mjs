/**
 * Nebraska APA export reader gates.
 *
 * ⚠⚠ The point of most of these is to prove the gates FAIL when they should.
 * Every fixture here is a REAL slice of a real export, cut by the generator in
 * the PR description — not a hand-typed shape. Four of the five traps this
 * module exists for are silent: an empty export, a transposed read, a
 * suppressed year and a duplicate column all produce plausible output rather
 * than an error, so the assertions that matter are the ones about throwing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseCsv, parseMoney, parseReportLink, parseExport, readColumn,
  pickCanonicalDuplicate, sourceUrlFor, assertNonEmptyExport,
  assertTransposedLayout, fetchExport, parsePointerExport,
  REPORT_LINK_CORRECTIONS, correctReportLink,
  FIELD_LABELS, REVENUE_COMPONENTS, EMPTY_EXPORT_BODY, FIGURE_YEARS,
  SCOPED_SUBTYPES, NE_APA_LANDING, centsToDollars,
  DATA_SOURCE_BASE, DATA_SOURCE_NAMES, dataSourceFor, isEmptyFiling,
} from '../scripts/lib/neApaExport.mjs';
import { neApaMonthFor } from '../scripts/lib/loaderFiscalCalendars.mjs';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/ne');
const fx = (n) => readFileSync(resolve(DIR, n), 'latin1');

const CITIES_2011 = fx('cities-fy2011.csv');
const COUNTIES_2011 = fx('counties-fy2011.csv');
const SUPPRESSED_2023 = fx('cities-fy2023-suppressed.csv');
const DUP_2004 = fx('cities-fy2004-duplicate.csv');
const DUP_2010 = fx('cities-fy2010-duplicate.csv');
const EMPTY = fx('empty-export.csv');
// Four columns cut verbatim from the cached FY2016 Counties export: the labels
// and Dakota / Dawes / Dawson, so the correction has a real neighbour on each
// side of it.
const COUNTIES_2016_DAWES = fx('counties-fy2016-dawes.csv');

describe('TRAP 2 — an empty export is a failure, not an empty result', () => {
  it('the fixture is byte-exactly what the publisher sends: 15 newlines', () => {
    expect(EMPTY).toBe(EMPTY_EXPORT_BODY);
    expect(EMPTY.length).toBe(15);
    expect([...EMPTY].every((c) => c === '\n')).toBe(true);
  });

  it('throws, naming the wrong-subtype cause, rather than returning []', () => {
    expect(() => assertNonEmptyExport(EMPTY, { subtype: 'Cities', fiscalYear: 2011 }))
      .toThrow(/EMPTY export/i);
    expect(() => assertNonEmptyExport(EMPTY, { subtype: 'Cities', fiscalYear: 2011 }))
      .toThrow(/"Cities and Villages", not "Cities"/);
  });

  it('parseExport refuses it too — the gate is not optional at the entry point', () => {
    expect(() => parseExport(EMPTY, { subtype: 'Cities', fiscalYear: 2011 })).toThrow(/EMPTY/i);
  });

  it('refuses the form page the endpoint serves for a GET', () => {
    expect(() => assertNonEmptyExport('<!DOCTYPE HTML>\n<html lang="en">', {}))
      .toThrow(/FORM PAGE/i);
  });

  it('⚠ a wrong subtype cannot even be requested', async () => {
    await expect(fetchExport({ subtype: 'Cities', fiscalYear: 2011 }))
      .rejects.toThrow(/not a scoped subdivision type/);
  });
});

describe('TRAP 1 — the export is transposed', () => {
  it('reads entities from COLUMNS: 6 municipalities out of a 16-row file', () => {
    const rows = parseCsv(CITIES_2011);
    expect(rows.length).toBe(FIELD_LABELS.length);
    const { entities } = parseExport(CITIES_2011, { subtype: 'Cities and Villages', fiscalYear: 2011 });
    expect(entities).toHaveLength(6);
    expect(entities.map((e) => e.name)).toEqual(
      ['Abie', 'Adams', 'Ainsworth', 'Albion', 'Alda', 'Alliance']);
  });

  it('⚠ a ROW-WISE read would see one record — that is the silent failure', () => {
    const rows = parseCsv(CITIES_2011);
    // What a naive reader does: treat row 0 as a header and row 1 as a record.
    expect(rows[0][0]).toBe('County');
    expect(rows[1][0]).toBe('Type of Subdivision');
    // It would find 6 "columns" of a single "record" and throw nothing at all.
    expect(rows[1].slice(1).every((v) => v === 'Cities and Villages')).toBe(true);
  });

  it('asserts the field labels by NAME and names every mismatch', () => {
    const rows = parseCsv(CITIES_2011);
    expect(() => assertTransposedLayout(rows, {})).not.toThrow();
    const reshaped = rows.map((r) => [...r]);
    reshaped[10][0] = 'Total Revenue';          // a plausible publisher rename
    expect(() => assertTransposedLayout(reshaped, { subtype: 'Cities and Villages', fiscalYear: 2011 }))
      .toThrow(/row 10: expected "Total Revenue\/Receipts", found "Total Revenue"/);
  });

  it('refuses a file whose labels are in row 0 instead of column 0', () => {
    const transposedBack = parseCsv(CITIES_2011)[0].map((v) => [v]);
    expect(() => assertTransposedLayout(transposedBack, {})).toThrow(/field labels do not match/);
  });
});

describe("TRAP 3 — '*' is suppression, never zero", () => {
  it('parseMoney maps * and empty to null, and real money to integer cents', () => {
    expect(parseMoney('*')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('0.00')).toBe(0);          // a real zero is NOT null
    expect(parseMoney('2790.00')).toBe(279000);
    expect(parseMoney('39653.74')).toBe(3965374);
    expect(parseMoney('-2721.00')).toBe(-272100);
    expect(parseMoney('1,234.50')).toBe(123450);
  });

  it('⚠⚠ integer cents, because real rows tie in cents and BREAK in floats', () => {
    // Amherst, Buffalo County, FY2001 — a row whose four components tie to its
    // printed total exactly, and whose float sum does not. Four such rows were
    // found in FY2001 Cities and Villages alone. A float reader with no
    // tolerance rejects a GOOD row; a float reader with a tolerance accepts a
    // mis-parse. Integer cents needs neither.
    const parts = ['22106.02', '2000.00', '33480.80', '199739.64'];
    const printed = '257326.46';
    expect(parts.reduce((s, v) => s + Number(v), 0)).not.toBe(Number(printed));
    expect(parts.reduce((s, v) => s + parseMoney(v), 0)).toBe(parseMoney(printed));
  });

  it('refuses FY2023, where every financial cell is *', () => {
    expect(() => parseExport(SUPPRESSED_2023, { subtype: 'Cities and Villages', fiscalYear: 2023 }))
      .toThrow(/carries NO DATA/);
    expect(() => parseExport(SUPPRESSED_2023, { subtype: 'Cities and Villages', fiscalYear: 2023 }))
      .toThrow(new RegExp(`FY${FIGURE_YEARS.first}-FY${FIGURE_YEARS.last} ONLY`));
  });

  it('⚠⚠⚠ a *-as-zero reader would pass every tie gate — prove the trap is real', () => {
    const rows = parseCsv(SUPPRESSED_2023);
    const zeroish = (raw) => (String(raw).trim() === '*' ? 0 : Number(raw) || 0);
    const col = 1;
    const comps = REVENUE_COMPONENTS.map((l) => zeroish(rows[FIELD_LABELS.indexOf(l)][col]));
    const total = zeroish(rows[10][col]);
    // 0 + 0 + 0 + 0 === 0: the identity holds perfectly and means nothing.
    expect(comps.reduce((a, b) => a + b, 0)).toBe(total);
    // The real reader refuses instead.
    expect(readColumn(rows, col).totalRevenue).toBeNull();
  });
});

describe('TRAP 4 — duplicate columns for one entity-year', () => {
  it('FY2010 Murray: an all-zero Waiver beside a real Audit — keeps the Audit', () => {
    const { entities, duplicatesResolved } = parseExport(
      DUP_2010, { subtype: 'Cities and Villages', fiscalYear: 2010 });
    expect(duplicatesResolved).toEqual([{ key: 'Murray|Cass County', columns: 2 }]);
    const murray = entities.find((e) => e.name === 'Murray');
    expect(murray.filingType).toBe('Audit');
    expect(centsToDollars(murray.totalRevenue)).toBe(502789);
    expect(entities).toHaveLength(2);           // folded to one row, not dropped
  });

  it('⚠ FY2004 Duncan: BOTH non-zero, identical totals, different breakdowns', () => {
    const rows = parseCsv(DUP_2004);
    const cols = [1, 2, 3].map((c) => readColumn(rows, c)).filter(Boolean);
    const duncans = cols.filter((c) => c.name === 'Duncan');
    expect(duncans).toHaveLength(2);
    // The totals are the SAME, so "keep the bigger" cannot choose.
    expect(duncans[0].totalRevenue).toBe(duncans[1].totalRevenue);
    expect(duncans[0].expenditures).toBe(duncans[1].expenditures);
    // Exactly one has components that sum to that shared total.
    expect(duncans.filter((d) => d.revenueBreakdownTies)).toHaveLength(1);
  });

  it('FY2004 Duncan resolves on ARITHMETIC, and picks the Audit column', () => {
    const { entities } = parseExport(DUP_2004, { subtype: 'Cities and Villages', fiscalYear: 2004 });
    const duncan = entities.find((e) => e.name === 'Duncan');
    expect(duncan.filingType).toBe('Audit');
    expect(duncan.revenueBreakdownTies).toBe(true);
    expect(centsToDollars(duncan.componentSum)).toBe(210580);
    expect(centsToDollars(duncan.totalRevenue)).toBe(210580);
  });

  it('refuses rather than guessing when two columns both tie', () => {
    const tie = (name) => ({
      name, county: 'X County', filingType: 'Audit',
      totalRevenue: 100, componentSum: 100, revenueBreakdownTies: true,
    });
    expect(() => pickCanonicalDuplicate([tie('Dup'), tie('Dup')], { fiscalYear: 2004 }))
      .toThrow(/2 of them tie .* cannot choose/s);
  });

  it('refuses when NONE ties — an unseen third shape stops the run', () => {
    const broken = (filingType) => ({
      name: 'Dup', county: 'X County', filingType,
      totalRevenue: 100, componentSum: 90, revenueBreakdownTies: false,
    });
    expect(() => pickCanonicalDuplicate([broken('Audit'), broken('Waiver')], { fiscalYear: 2006 }))
      .toThrow(/0 of them tie/);
  });
});

describe('TRAP 5 — the Waiver revenue breakdown broke in FY2004', () => {
  it('flags per row whether the components tie to the printed total', () => {
    const { entities } = parseExport(CITIES_2011, { subtype: 'Cities and Villages', fiscalYear: 2011 });
    for (const e of entities) {
      const sum = e.components.reduce((s, c) => s + c.cents, 0);
      expect(e.revenueBreakdownTies).toBe(sum === e.totalRevenue);
    }
  });

  it('⚠ the TOTAL is trustworthy even where the split is not', () => {
    const { entities } = parseExport(CITIES_2011, { subtype: 'Cities and Villages', fiscalYear: 2011 });
    // Total - Expenditures = Change in Fund Balance held on all 6,868 measured
    // columns, including every row whose four-way split is incomplete.
    for (const e of entities) {
      expect(e.totalRevenue - e.expenditures).toBe(e.changeInFundBalance);
      expect(e.beginningFundBalance + e.changeInFundBalance).toBe(e.endingFundBalance);
    }
  });

  it('Abie FY2011 ties and reproduces the published figures exactly', () => {
    const { entities } = parseExport(CITIES_2011, { subtype: 'Cities and Villages', fiscalYear: 2011 });
    const abie = entities.find((e) => e.name === 'Abie');
    expect(abie.county).toBe('Butler County');
    expect(abie.filingType).toBe('Waiver');
    expect(abie.revenueBreakdownTies).toBe(true);
    expect(abie.components.map((c) => [c.name, centsToDollars(c.cents)])).toEqual([
      ['Property Tax', 2790], ['Other Taxes', 1757],
      ['Intergovernmental', 15774], ['Other Revenue', 29072],
    ]);
    expect(centsToDollars(abie.totalRevenue)).toBe(49393);
    expect(centsToDollars(abie.expenditures)).toBe(52114);
    expect(centsToDollars(abie.changeInFundBalance)).toBe(-2721);
  });
});

describe('source_url — cite the report, or say it is the dataset', () => {
  it('⚠ the link cell is an EXCEL FORMULA, not a URL', () => {
    expect(parseReportLink('=HYPERLINK("https://auditors.nebraska.gov/Audits_Filed/Abie_FY2011.pdf")'))
      .toBe('https://auditors.nebraska.gov/Audits_Filed/Abie_FY2011.pdf');
    expect(parseReportLink('')).toBeNull();
    expect(parseReportLink('n/a')).toBeNull();
  });

  it('uses the per-entity audit report when the export links one', () => {
    const { entities } = parseExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 });
    const adams = entities.find((e) => e.name === 'Adams County');
    const src = sourceUrlFor(adams);
    expect(src.cited).toBe('report');
    expect(src.url).toMatch(/^https:\/\/auditors\.nebraska\.gov\//);
    expect(src.sourceNote).toBeNull();
  });

  it('counties FY2011 are 100% report-cited', () => {
    const { entities } = parseExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 });
    expect(entities.every((e) => sourceUrlFor(e).cited === 'report')).toBe(true);
  });

  it('falls back to the dataset, recording the exact POST that reproduces it', () => {
    const src = sourceUrlFor({
      name: 'Ainsworth', county: 'Brown County', fiscalYear: 2005,
      typeOfSubdivision: 'Cities and Villages', reportUrl: null,
    });
    expect(src.cited).toBe('dataset');
    expect(src.url).toBe(NE_APA_LANDING);
    expect(src.sourceNote).toContain('type=audit&csv=1&year=2005');
    expect(src.sourceNote).toContain('column "Ainsworth" (Brown County)');
  });

  it('⚠⚠ never DERIVES a report URL — a missing link means a missing document', () => {
    const src = sourceUrlFor({
      name: 'Ainsworth', county: 'Brown County', fiscalYear: 2005,
      typeOfSubdivision: 'Cities and Villages', reportUrl: null,
    });
    // Ainsworth_FY2005.pdf was probed and returns 404 text/html. The one thing
    // this must never do is construct it anyway.
    expect(src.url).not.toMatch(/Ainsworth_FY2005/);
    expect(src.url).not.toMatch(/\.pdf$/);
  });
});

describe('the filing type travels in the data_source string', () => {
  const MUNI = 'Cities and Villages';

  it('splits the two branches, Florida-style', () => {
    expect(dataSourceFor({ filingType: 'Audit', typeOfSubdivision: MUNI }))
      .toBe(`${DATA_SOURCE_BASE} (audit filing)`);
    expect(dataSourceFor({ filingType: 'Waiver', typeOfSubdivision: MUNI }))
      .toBe(`${DATA_SOURCE_BASE} (waiver filing)`);
    expect(DATA_SOURCE_NAMES).toContain(dataSourceFor({ filingType: 'Audit', typeOfSubdivision: MUNI }));
  });

  it('⭐⭐ a COUNTY gets its OWN family — a village is not a small county', () => {
    // ⛔⛔ THE BLOCKER THIS CLEARS. Until now `Counties` and `Cities and
    // Villages` both produced `(audit filing)`, so 2,046 county rows and 6,136
    // municipal ones shared one string and NO registry could tell them apart.
    // That is why the FY2001-11 fund scope had to stay `unknown` for everyone:
    // the municipal evidence (a separately-filed utility) decided the value for
    // counties, which file no utility at all.
    expect(dataSourceFor({ filingType: 'Audit', typeOfSubdivision: 'Counties' }))
      .toBe(`${DATA_SOURCE_BASE} (county audit filing)`);
    expect(dataSourceFor({ filingType: 'Audit', typeOfSubdivision: 'Townships' }))
      .toBe(`${DATA_SOURCE_BASE} (audit filing)`);
    // ⚠ FOUR, not three: Douglas, Lancaster and Sarpy file GAAP and their
    // query figure is the GOVERNMENT-WIDE total, so they carry a fourth string
    // and are held at `unknown`. See GAAP_FILER_COUNTIES.
    expect(DATA_SOURCE_NAMES).toHaveLength(4);
  });

  it('⛔ REFUSES a county WAIVER rather than inventing a family for it', () => {
    // Measured FY2001-FY2011: counties filed 1,023 audits and ZERO waivers.
    // If one ever appears it is a different level of assurance AND a scope
    // nobody has measured — the county total_governmental finding rests on
    // audited statements. Refusing is the correct answer, not a new string.
    expect(() => dataSourceFor({
      filingType: 'Waiver', typeOfSubdivision: 'Counties', name: 'X', county: 'X County', fiscalYear: 2011,
    })).toThrow(/county .*waiver/i);
  });

  it('⚠⚠ THROWS on an unknown filing type rather than defaulting', () => {
    // A third value landing silently in whichever branch the default chose
    // would be a wrong claim about assurance — the one thing the audit-grade
    // registry exists never to overstate.
    expect(() => dataSourceFor({
      filingType: 'Review', typeOfSubdivision: MUNI, name: 'X', county: 'Y County', fiscalYear: 2011,
    })).toThrow(/unrecognised Filing Type "Review"/);
    expect(() => dataSourceFor({ filingType: null, typeOfSubdivision: MUNI })).toThrow(/refusing to guess/);
    expect(() => dataSourceFor({ typeOfSubdivision: MUNI })).toThrow(/unrecognised Filing Type/);
  });

  it('⚠⚠ THROWS on an unknown SUBDIVISION TYPE too — the county branch depends on it', () => {
    // ⛔ A county row arriving without its subdivision type would otherwise
    // fall silently into the municipal family and inherit a scope measured on
    // utilities it does not have. The default is the bug, so there is none.
    expect(() => dataSourceFor({ filingType: 'Audit' })).toThrow(/subdivision type/i);
    expect(() => dataSourceFor({ filingType: 'Audit', typeOfSubdivision: 'School Districts' }))
      .toThrow(/subdivision type/i);
  });

  it('every real fixture row produces one of the registered families', () => {
    for (const fx of [CITIES_2011, COUNTIES_2011]) {
      const { entities } = parseExport(fx, { fiscalYear: 2011 });
      for (const e of entities) expect(DATA_SOURCE_NAMES).toContain(dataSourceFor(e));
    }
  });

  it('⭐ and every COUNTY fixture row lands in the county family', () => {
    const { entities } = parseExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 });
    expect(entities.length, 'an empty fixture would make the loop vacuous').toBeGreaterThan(0);
    for (const e of entities) {
      expect(dataSourceFor(e)).toBe(`${DATA_SOURCE_BASE} (county audit filing)`);
    }
  });

  it('⭐ counties in the fixture are all AUDIT filings — 100% statewide', () => {
    const { entities } = parseExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 });
    expect(entities.every((e) => e.filingType === 'Audit')).toBe(true);
  });

  it('⚠ municipalities carry BOTH, which is why one family would not do', () => {
    const { entities } = parseExport(CITIES_2011, { subtype: 'Cities and Villages', fiscalYear: 2011 });
    const types = new Set(entities.map((e) => e.filingType));
    expect(types).toContain('Audit');
    expect(types).toContain('Waiver');
  });
});

describe('TRAP 6 — an all-zero row is a non-filing, not a $0 government', () => {
  const row = (over = {}) => ({
    totalRevenue: 0, expenditures: 0, beginningFundBalance: 0,
    endingFundBalance: 0, capitalAssets: 0,
    components: [{ cents: 0 }, { cents: 0 }, { cents: 0 }, { cents: 0 }],
    ...over,
  });

  it('treats every-field-zero as empty', () => {
    expect(isEmptyFiling(row())).toBe(true);
  });

  it('⚠⚠ KEEPS a genuine quiet year — no activity but a real fund balance', () => {
    // Nine township-years look all-zero on revenue and expenditure yet hold
    // money. Testing those two fields alone would have discarded nine true
    // filings, so the fund balances are part of the test.
    expect(isEmptyFiling(row({ beginningFundBalance: 150000, endingFundBalance: 150000 }))).toBe(false);
    expect(isEmptyFiling(row({ endingFundBalance: 1 }))).toBe(false);
    expect(isEmptyFiling(row({ capitalAssets: 500 }))).toBe(false);
  });

  it('keeps anything with real activity', () => {
    expect(isEmptyFiling(row({ totalRevenue: 100 }))).toBe(false);
    expect(isEmptyFiling(row({ expenditures: 100 }))).toBe(false);
  });

  it('⚠⚠⚠ a SUPPRESSED field is not a zero — TRAP 3 must not sneak in here', () => {
    // '*' parses to null. If null counted as empty, every FY2012+ row would
    // look like a non-filing instead of failing loudly.
    expect(isEmptyFiling(row({ totalRevenue: null }))).toBe(false);
    expect(isEmptyFiling(row({ endingFundBalance: null }))).toBe(false);
  });

  it('⚠ the all-zero shape is TOWNSHIP-ONLY in the real fixtures', () => {
    for (const [fx, sub] of [[COUNTIES_2011, 'Counties'], [CITIES_2011, 'Cities and Villages']]) {
      const { entities } = parseExport(fx, { subtype: sub, fiscalYear: 2011 });
      expect(entities.some(isEmptyFiling), `${sub} should have no all-zero rows`).toBe(false);
    }
  });

  it('⚠⚠ 0 == 0+0+0+0, so the tie gate would wave an empty row straight through', () => {
    // This is why isEmptyFiling runs BEFORE assertTies, not after.
    const empty = row();
    const componentSum = empty.components.reduce((s, c) => s + c.cents, 0);
    expect(componentSum).toBe(empty.totalRevenue);
    expect(empty.totalRevenue - empty.expenditures).toBe(0);
  });
});

describe('the Nebraska fiscal calendar', () => {
  it('counties and townships run July; municipalities October', () => {
    expect(neApaMonthFor({ entity_type: 'county', name: 'Adams County' })).toBe(7);
    expect(neApaMonthFor({ entity_type: 'township', name: 'Adams Township, Gage County' })).toBe(7);
    expect(neApaMonthFor({ entity_type: 'village', name: 'Abie' })).toBe(10);
    expect(neApaMonthFor({ entity_type: 'city', name: 'Alliance' })).toBe(10);
  });

  it('⚠⚠ the two charter cities are carved out — they are the biggest two', () => {
    // A flat 10 would be right 99.6% of the time and wrong on the two rows
    // anyone looks at first.
    expect(neApaMonthFor({ entity_type: 'city', name: 'Omaha' })).toBe(1);
    expect(neApaMonthFor({ entity_type: 'city', name: 'Lincoln' })).toBe(9);
  });

  it('⭐ townships take the COUNTY month, not the municipal one', () => {
    // Evidenced from the APA's own audit-waiver letters ("the fiscal year
    // ended June 30, 2011"), NOT inherited from § 17-701's October.
    expect(neApaMonthFor({ entity_type: 'township', name: 'X Township, Y County' }))
      .toBe(neApaMonthFor({ entity_type: 'county', name: 'Y County' }));
    expect(neApaMonthFor({ entity_type: 'township', name: 'X Township, Y County' }))
      .not.toBe(neApaMonthFor({ entity_type: 'village', name: 'Abie' }));
  });

  it('still REFUSES a type nobody has evidenced', () => {
    expect(() => neApaMonthFor({ entity_type: 'school_district', name: 'X' }))
      .toThrow(/must be evidenced before it can load/);
    expect(() => neApaMonthFor({ entity_type: undefined })).toThrow();
  });
});

describe('scope', () => {
  it('covers exactly the three decided subdivision types', () => {
    expect(Object.keys(SCOPED_SUBTYPES)).toEqual(['Cities and Villages', 'Counties', 'Townships']);
  });

  it('⚠⚠ excludes the proprietary COMPANION filings that would double a figure', () => {
    expect(SCOPED_SUBTYPES).not.toHaveProperty('Cities and Villages - Utilities');
    expect(SCOPED_SUBTYPES).not.toHaveProperty('County Proprietary Funds');
  });

  it('excludes school districts by decision', () => {
    expect(SCOPED_SUBTYPES).not.toHaveProperty('School Districts');
  });

  it("'Cities and Villages' carries no entity_type — Census supplies the split", () => {
    expect(SCOPED_SUBTYPES['Cities and Villages']).toBeNull();
    expect(SCOPED_SUBTYPES.Counties).toBe('county');
    expect(SCOPED_SUBTYPES.Townships).toBe('township');
  });
});

describe('the CSV reader itself', () => {
  it('⚠⚠ keeps the quotes inside an UNQUOTED =HYPERLINK cell — the real shape', () => {
    // This is how the APA actually writes it: no surrounding quotes, because
    // the URL has no comma. A reader that opens a quoted field on any `"`
    // returns `=HYPERLINK(https://x/y.pdf)` here — still a string with a URL in
    // it, so nothing throws and every report citation is lost.
    const rows = parseCsv('Link to Report if Available,=HYPERLINK("https://x/y.pdf"),\n');
    expect(rows[0][1]).toBe('=HYPERLINK("https://x/y.pdf")');
    expect(parseReportLink(rows[0][1])).toBe('https://x/y.pdf');
  });

  it('still honours a properly quoted field containing a comma', () => {
    const rows = parseCsv('a,"Islamorada, Village of Islands",c\n1,2,3\n');
    expect(rows[0]).toEqual(['a', 'Islamorada, Village of Islands', 'c']);
    expect(rows[1]).toEqual(['1', '2', '3']);
  });

  it('unescapes a doubled quote inside a quoted field', () => {
    expect(parseCsv('"say ""hi""",b\n')[0]).toEqual(['say "hi"', 'b']);
  });

  it('every county in the FY2011 fixture resolves its report link', () => {
    const { entities } = parseExport(COUNTIES_2011, { subtype: 'Counties', fiscalYear: 2011 });
    expect(entities.length).toBeGreaterThan(0);
    expect(entities.every((e) => e.reportUrl?.startsWith('https://'))).toBe(true);
  });

  it('keeps every column width equal across the real fixture', () => {
    const rows = parseCsv(CITIES_2011);
    const widths = new Set(rows.map((r) => r.length));
    expect(widths.size).toBe(1);
  });
});

describe('⛔⛔ the one publisher link that is dead AT THE PUBLISHER', () => {
  // The APA's query prints a Dawes County FY2016 link that 404s (`…Letter.pdf`).
  // Its OWN entity file search prints a different string for the same document
  // — `…Letter..pdf`, two dots — and that one serves 1,358,794 bytes of
  // `application/pdf`. Both pages are the publisher's; only one link works.
  const DEAD = 'https://auditors.nebraska.gov/APA_Reports/2016/'
    + 'CO23-09062016-July_1_2015_through_June_30_2016_Audit_Report_and_Management_Letter.pdf';
  const LIVE = 'https://auditors.nebraska.gov/APA_Reports/2016/'
    + 'CO23-09062016-July_1_2015_through_June_30_2016_Audit_Report_and_Management_Letter..pdf';

  it('⭐ names EVERY correction, so a second one cannot be added quietly', () => {
    // ⛔⛔ THIS IS THE TRIPWIRE, NOT A RESTATEMENT. A correction is a URL no
    // publisher page prints, so each one must be fetched and argued for by
    // hand. If this test is failing because an entry was added, the question
    // to answer is "was that URL fetched?", not "how do I make it pass?".
    expect(Object.keys(REPORT_LINK_CORRECTIONS)).toEqual([DEAD]);
    expect(REPORT_LINK_CORRECTIONS[DEAD]).toBe(LIVE);
  });

  it('every correction is an https auditors.nebraska.gov URL that CHANGES something', () => {
    for (const [from, to] of Object.entries(REPORT_LINK_CORRECTIONS)) {
      expect(from).toMatch(/^https:\/\/auditors\.nebraska\.gov\//);
      expect(to).toMatch(/^https:\/\/auditors\.nebraska\.gov\//);
      expect(to).not.toBe(from);
    }
  });

  it('swaps the dead link for the live one', () => {
    expect(correctReportLink(DEAD)).toBe(LIVE);
  });

  it('⚠ leaves EVERY other value exactly as it found it', () => {
    expect(correctReportLink(LIVE)).toBe(LIVE);
    expect(correctReportLink('https://auditors.nebraska.gov/Audits_Filed/2016/Dakota_County_FY2016.pdf'))
      .toBe('https://auditors.nebraska.gov/Audits_Filed/2016/Dakota_County_FY2016.pdf');
    expect(correctReportLink(null)).toBeNull();
    expect(correctReportLink('')).toBe('');
  });

  it('⚠⚠ a key the table does not OWN cannot reach it — no prefix, no suffix match', () => {
    // The table is keyed on the WHOLE string on purpose. A looser match would
    // rewrite Dawes FY2017's link too, and nobody fetched that one.
    expect(correctReportLink(`${DEAD}?x=1`)).toBe(`${DEAD}?x=1`);
    expect(correctReportLink(DEAD.replace('CO23', 'CO24'))).toBe(DEAD.replace('CO23', 'CO24'));
  });

  it('⭐⭐ the reader hands the LIVE url to everything downstream', () => {
    const { entities } = parsePointerExport(COUNTIES_2016_DAWES,
      { subtype: 'Counties', fiscalYear: 2016 });
    const dawes = entities.find((e) => e.name === 'Dawes County');
    expect(dawes.reportUrl).toBe(LIVE);
    // `sourceUrlFor` is what writes `source_url` onto the row. A fix that
    // stopped short of here would cite the 404 on every published figure.
    expect(sourceUrlFor(dawes)).toEqual({ url: LIVE, cited: 'report', sourceNote: null });
  });

  it('⚠ the counties either side of it in the same real export are untouched', () => {
    const { entities } = parsePointerExport(COUNTIES_2016_DAWES,
      { subtype: 'Counties', fiscalYear: 2016 });
    expect(entities.find((e) => e.name === 'Dakota County').reportUrl)
      .toBe('https://auditors.nebraska.gov/Audits_Filed/2016/Dakota_County_FY2016.pdf');
    expect(entities.find((e) => e.name === 'Dawson County').reportUrl)
      .toBe('https://auditors.nebraska.gov/APA_Reports/2017/'
        + 'CO24-01062017-July_1_2015_through_June_30_2016_Audit_Report_and_Management_Letter.pdf');
  });
});

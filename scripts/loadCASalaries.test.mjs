/**
 * Behavioral unit tests for normalizeDeptLabel and parseMoney
 * exported from scripts/loadCASalaries.js (Phase 55 — SAL-02 gap closure).
 *
 * Run with: npx vitest run scripts/loadCASalaries.test.mjs
 *
 * CRITICAL: Set a dummy SUPABASE_SERVICE_KEY BEFORE the import to prevent
 * the top-level guard (`if (!SUPABASE_KEY) process.exit(1)`) from killing
 * the test runner.
 */

process.env.SUPABASE_SERVICE_KEY =
  process.env.SUPABASE_SERVICE_KEY || 'test-key-not-used';

import { describe, it } from 'vitest';
import assert from 'node:assert/strict';

import {
  normalizeDeptLabel, parseMoney, parseCSV, assertEveryRecordIsWhole,
  GCC_FIELD_COUNT, GCC_NEWEST_YEAR, GCC_YEARS, gccCityExportUrl,
} from './loadCASalaries.js';

// ── normalizeDeptLabel ─────────────────────────────────────────────────────────
//
// Gap requirement: lock in the exact label gap-closure behavior so regressions
// in the expansion map or acronym-preservation logic are caught immediately.

describe('normalizeDeptLabel — approved high-confidence token expansions', () => {

  it('expands "Pw Sust" to "Public Works Sustainability"', () => {
    // pw → "Public Works", sust → "Sustainability"
    assert.equal(normalizeDeptLabel('Pw Sust'), 'Public Works Sustainability');
  });

  it('expands "Pw Trsp" to "Public Works Transportation"', () => {
    // pw → "Public Works", trsp → "Transportation"
    assert.equal(normalizeDeptLabel('Pw Trsp'), 'Public Works Transportation');
  });

  it('expands "Hum Res" to "Human Resources"', () => {
    // hum → "Human", res → "Resources"
    assert.equal(normalizeDeptLabel('Hum Res'), 'Human Resources');
  });

  it('expands "City Cnl" to "City Council"', () => {
    // city → title-cased "City", cnl → "Council"
    assert.equal(normalizeDeptLabel('City Cnl'), 'City Council');
  });

  it('expands "Admin Services" to "Administrative Services"', () => {
    // admin → "Administrative", Services → title-cased "Services"
    assert.equal(normalizeDeptLabel('Admin Services'), 'Administrative Services');
  });

});

describe('normalizeDeptLabel — genuinely ambiguous codes left as-reported', () => {

  it('leaves "Com Eng" as "Com Eng" (no expansion for "com" or "eng")', () => {
    // Neither "com" nor "eng" is in the approved expansion map.
    // Each token is title-cased individually.
    assert.equal(normalizeDeptLabel('Com Eng'), 'Com Eng');
  });

  it('leaves "Pd Sustainability" as "Pd Sustainability" (not a PW expansion)', () => {
    // "pd" is not in the map; title-cased → "Pd".
    // "Sustainability" → title-cased → "Sustainability".
    assert.equal(normalizeDeptLabel('Pd Sustainability'), 'Pd Sustainability');
  });

  it('leaves "Citycnl2" as "Citycnl2" (fused ambiguous token, not expanded)', () => {
    // Single token; not in map; not all-caps 2-4 chars; not a roman numeral.
    // title-case of "citycnl2" → "Citycnl2".
    assert.equal(normalizeDeptLabel('Citycnl2'), 'Citycnl2');
  });

});

describe('normalizeDeptLabel — preserves already-clean multi-word names', () => {

  it('preserves "Public Safety" unchanged', () => {
    // "Public" and "Safety" are ordinary words; title-cased they produce themselves.
    assert.equal(normalizeDeptLabel('Public Safety'), 'Public Safety');
  });

  it('preserves "Community Development" unchanged', () => {
    assert.equal(normalizeDeptLabel('Community Development'), 'Community Development');
  });

});

describe('normalizeDeptLabel — preserves roman numerals and short all-caps acronyms', () => {

  it('preserves roman numeral token "II" as uppercase "II"', () => {
    // ROMAN_NUMERAL regex matches "II"; tok.toUpperCase() keeps it "II".
    // Here it appears as a suffix in a job-title-style dept label.
    assert.equal(normalizeDeptLabel('Dispatcher II'), 'Dispatcher II');
  });

  it('preserves all-caps acronym "IT" without lowercasing', () => {
    // /^[A-Z0-9]{2,4}$/ matches "IT" — it is returned as-is.
    assert.equal(normalizeDeptLabel('IT'), 'IT');
  });

  it('preserves "IT" when mixed with other words: "IT Services" → "IT Services"', () => {
    assert.equal(normalizeDeptLabel('IT Services'), 'IT Services');
  });

  it('a bare roman numeral token "IV" in context: "Class IV" → "Class IV"', () => {
    // ROMAN_NUMERAL matches "iv" case-insensitively; toUpperCase → "IV".
    assert.equal(normalizeDeptLabel('Class IV'), 'Class IV');
  });

});

/**
 * ⛔⛔ PUNCTUATION IS A WORD BOUNDARY — THE CAPITALS AFTER IT ARE THE PUBLISHER'S.
 *
 * The old implementation split on whitespace only and Title Cased each token as
 * a single word, so `/`, `-` and `+` did not end a word and every capital after
 * the first character was lowercased. Measured over the GCC exports before the
 * fix: 23,370 of 352,237 records in 2025, 1,176 distinct labels, 155 cities.
 *
 * ⚠ No total was ever wrong — this is display text. The reason it still matters
 * is that this function's whole contract is to leave what the publisher wrote
 * alone unless an APPROVED expansion applies (D-01).
 *
 * Every `published` string below is a real value from a real export, not a
 * shape I invented to pass.
 */
describe('normalizeDeptLabel — a capital the publisher wrote survives punctuation', () => {

  it('⭐ keeps the capitals in "City Manager/City Clerk" (Anderson, 2024 + 2025)', () => {
    assert.equal(normalizeDeptLabel('City Manager/City Clerk'), 'City Manager/City Clerk');
  });

  it('⭐ keeps the capitals in "Police/Police/Public Safe" (Banning, 51 records in 2024)', () => {
    // ⚠ Truncated mid-word by the PUBLISHER's field width, not by us. We store
    // what was filed; what we must not do is also de-capitalise it.
    assert.equal(normalizeDeptLabel('Police/Police/Public Safe'), 'Police/Police/Public Safe');
  });

  it('⭐ keeps the capital after a hyphen: "Part-Time (Seasonal)" (Alturas)', () => {
    assert.equal(normalizeDeptLabel('Part-Time (Seasonal)'), 'Part-Time (Seasonal)');
  });

  it('⭐ keeps the capital after a hyphen: "Ecd-Economic Development" (Apple Valley)', () => {
    assert.equal(normalizeDeptLabel('Ecd-Economic Development'), 'Ecd-Economic Development');
  });

  it('⭐ keeps the capital after a plus: "Recreation Services - Temp+N1225" (Alhambra)', () => {
    assert.equal(
      normalizeDeptLabel('Recreation Services - Temp+N1225'),
      'Recreation Services - Temp+N1225',
    );
  });

  it('⭐ keeps capitals through dots and slashes: Azusa\'s compound label', () => {
    assert.equal(
      normalizeDeptLabel('Cons.Svcs.-Customer Service/Meter Reader'),
      'Cons.Svcs.-Customer Service/Meter Reader',
    );
  });

  it('⭐⭐ leaves an ALL-CAPS label alone, because every one in this source is an acronym', () => {
    // ⚠ I first wrote this test the other way round — asserting that a shouted
    // label gets Title Cased — and it FAILED, which sent me to the data. Of the
    // 4,445 distinct labels in the 2025 export, 4,425 are mixed case, ZERO are
    // all-lowercase, and all 20 all-caps ones are acronyms. There is no
    // shouting here to normalise, so re-casing all-caps only ever does damage.
    assert.equal(normalizeDeptLabel('IT'), 'IT');
    assert.equal(normalizeDeptLabel('DWP'), 'DWP');
    assert.equal(normalizeDeptLabel('P.D.'), 'P.D.');
    assert.equal(normalizeDeptLabel('S/MUC'), 'S/MUC');
    // ⚠ "PW FP&B" is NOT in this list: `pw` is an APPROVED whole-token
    // expansion that long predates this fix, so it becomes "Public Works FP&B"
    // — and the acronym after the space still survives untouched.
    assert.equal(normalizeDeptLabel('PW FP&B'), 'Public Works FP&B');
  });

  it('⛔ "LAFCO" survives — the old 2-to-4-char acronym test mangled it to "Lafco"', () => {
    // A real 2025 label, and the single all-caps one longer than four
    // characters. /^[A-Z0-9]{2,4}$/ did not match it, so it was Title Cased.
    assert.equal(normalizeDeptLabel('LAFCO'), 'LAFCO');
  });

  it('⛔ an internal capital survives: "McKinley", "MacArthur"', () => {
    // Title Case would give "Mckinley"/"Macarthur". Same defect as the slash
    // case, quieter: a capital the publisher wrote, removed.
    assert.equal(normalizeDeptLabel('McKinley Park'), 'McKinley Park');
    assert.equal(normalizeDeptLabel('MacArthur Annex'), 'MacArthur Annex');
  });

  it('still re-cases a run that is entirely lowercase', () => {
    // The one case where the publisher expressed no preference.
    assert.equal(normalizeDeptLabel('parks and recreation'), 'Parks And Recreation');
    assert.equal(normalizeDeptLabel('police/fire'), 'Police/Fire');
  });

  it('preserves an acronym that sits AFTER a separator, not just at the start', () => {
    assert.equal(normalizeDeptLabel('Records/HR'), 'Records/HR');
    assert.equal(normalizeDeptLabel('HR/GIS'), 'HR/GIS');
  });

  it('preserves a roman numeral after a separator', () => {
    assert.equal(normalizeDeptLabel('Dispatcher-II'), 'Dispatcher-II');
  });

  it('leaves the separators themselves exactly as published, including doubles', () => {
    // Azusa files "Finance/Purchasing & A//G" — the empty segment is theirs.
    assert.equal(
      normalizeDeptLabel('Finance/Purchasing & A//G'),
      'Finance/Purchasing & A//G',
    );
  });

  it('⛔⛔ does NOT widen the abbreviation map to sub-tokens', () => {
    // `admin` expands only as a WHOLE whitespace token. Expanding it inside
    // "Hr/Admin" would be a NEW guess about what the publisher meant, which is
    // exactly what D-01 forbids — so the case is fixed and nothing else is.
    assert.equal(normalizeDeptLabel('Hr/Admin'), 'Hr/Admin');
    assert.equal(normalizeDeptLabel('Pw/Sust'), 'Pw/Sust');
    // …while the whole-token expansions are untouched.
    assert.equal(normalizeDeptLabel('Admin Services'), 'Administrative Services');
    assert.equal(normalizeDeptLabel('Pw Sust'), 'Public Works Sustainability');
  });

  it('⚠⚠ rejects the exact output the OLD implementation produced', () => {
    // A mutation guard. If someone restores the whole-token Title Case pass,
    // these are the strings that would come back, and this test goes red.
    const oldBehaviour = (raw) => raw.trim().split(/\s+/)
      .map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()).join(' ');

    for (const published of [
      'City Manager/City Clerk',
      'Part-Time (Seasonal)',
      'Ecd-Economic Development',
      'Police/Police/Public Safe',
    ]) {
      assert.notEqual(
        normalizeDeptLabel(published),
        oldBehaviour(published),
        `${published}: still producing the old mangled form`,
      );
      assert.equal(normalizeDeptLabel(published), published);
    }
  });

});

describe('normalizeDeptLabel — empty / whitespace / null input returns "UNKNOWN"', () => {

  it('empty string "" → "UNKNOWN"', () => {
    assert.equal(normalizeDeptLabel(''), 'UNKNOWN');
  });

  it('whitespace-only "   " → "UNKNOWN"', () => {
    assert.equal(normalizeDeptLabel('   '), 'UNKNOWN');
  });

  it('null → "UNKNOWN"', () => {
    assert.equal(normalizeDeptLabel(null), 'UNKNOWN');
  });

  it('undefined → "UNKNOWN"', () => {
    assert.equal(normalizeDeptLabel(undefined), 'UNKNOWN');
  });

});

// ── parseMoney ────────────────────────────────────────────────────────────────
//
// Gap requirement: lock in WR-01 fix — thousands separators must be stripped
// before parsing so "1,234.56" is not silently truncated to 1 by parseFloat.

describe('parseMoney — WR-01: thousands separators stripped, not truncated', () => {

  it('"1,234.56" → 1234.56 (not truncated to 1)', () => {
    // WR-01 core case: parseFloat("1,234.56") would give 1; Number(stripped) gives 1234.56
    assert.equal(parseMoney('1,234.56'), 1234.56);
  });

  it('"$1,000" → 1000 (dollar sign and comma both stripped)', () => {
    assert.equal(parseMoney('$1,000'), 1000);
  });

  it('plain integer string "150535676" → 150535676 (no separator, no truncation)', () => {
    assert.equal(parseMoney('150535676'), 150535676);
  });

});

describe('parseMoney — empty, null, and undefined inputs return 0', () => {

  it('"" → 0', () => {
    assert.equal(parseMoney(''), 0);
  });

  it('null → 0', () => {
    assert.equal(parseMoney(null), 0);
  });

  it('undefined → 0', () => {
    assert.equal(parseMoney(undefined), 0);
  });

});

describe('parseMoney — non-numeric input returns 0', () => {

  it('"abc" → 0', () => {
    assert.equal(parseMoney('abc'), 0);
  });

});

// ── parseCSV — the newline inside a quoted field ─────────────────────────────
//
// ⛔⛔ THE DEFECT THESE PIN. `parseCSV` split on `\n` and parsed each line on
// its own, so a record with a newline inside a quoted field became two
// fragments, and BOTH were dropped without a word:
//
//   fragment A  the quote opens and never closes, so the rest of the line
//               collapses into one field and `row.length < 21` discards it
//   fragment B  starts mid-field, so EmployerName lands on a number and
//               matches no city
//
// Measured against gcc.sco.ca.gov's own files on 2026-12-28:
//
//   2025_City.csv  352,237 records  352,239 physical lines  2 split records
//   2024_City.csv  346,132 records  346,132 physical lines  0
//
// Both are Brisbane — "Head Lifeguard" ($9,195) and "Facility Attendant"
// ($20,208), $29,403 of a $19,892,242 city. ⚠ 2024 being clean is the point:
// nothing already published is wrong, and a loader that worked for sixteen
// years was not thereby correct. It had not met this input yet.

/** The real shape, cut down: a quoted field carrying a newline. */
const EMBEDDED = [
  'Year,EmployerType,EmployerName,DepartmentOrSubdivision,Position',
  '2025,City,Brisbane,Aquatics,"Head Lifeguard (Part',
  'Time)"',
  '2025,City,Brisbane,Parks And Recreation,Lifeguard',
].join('\n');

describe('parseCSV reads records, not lines', () => {
  it('a newline inside a quoted field stays inside the record', () => {
    const rows = parseCSV(EMBEDDED);
    // 1 header + 2 data records, NOT 1 + 3 lines.
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[1], ['2025', 'City', 'Brisbane', 'Aquatics', 'Head Lifeguard (Part\nTime)']);
    assert.deepEqual(rows[2], ['2025', 'City', 'Brisbane', 'Parks And Recreation', 'Lifeguard']);
  });

  it('⚠ the record keeps its EmployerName, which is how the city is matched', () => {
    // Fragment B used to put a NUMBER here, so the row matched no city at all
    // and its pay left the file in silence.
    for (const row of parseCSV(EMBEDDED).slice(1)) {
      assert.equal(row[2], 'Brisbane');
    }
  });

  it('still handles the ordinary cases: quoted commas and escaped quotes', () => {
    const rows = parseCSV('a,b\n"1,234.56","he said ""hi"""\n');
    assert.deepEqual(rows[1], ['1,234.56', 'he said "hi"']);
  });

  it('a blank line is not a record', () => {
    assert.equal(parseCSV('a,b\n1,2\n\n3,4\n').length, 3);
  });

  it('⭐ and the money in a wrapped record survives the round trip', () => {
    // The whole point: $9,195 that used to vanish.
    const csv = 'Year,T,EmployerName,D,P,e,j,o,mn,mx,b,reg,ot,lump,other,TotalWages'
      + '\n2025,City,Brisbane,Aquatics,"Head Lifeguard (Part\nTime)",,,,,,,8415,780,0,0,9195\n';
    const row = parseCSV(csv)[1];
    assert.equal(parseMoney(row[15]), 9195);
  });
});

describe('assertEveryRecordIsWhole', () => {
  const whole = [Array(GCC_FIELD_COUNT).fill('h'), Array(GCC_FIELD_COUNT).fill('x')];

  it('passes a file whose records all carry 29 fields', () => {
    assert.doesNotThrow(() => assertEveryRecordIsWhole('2025', whole, GCC_FIELD_COUNT));
  });

  it('⛔ REFUSES a short row instead of skipping it', () => {
    // `row.length < 21` used to `continue` here. Measured on both exports:
    // every logical record has exactly 29 fields, so a short one is a parse
    // failure and never a publisher quirk.
    const torn = [...whole, Array(5).fill('frag')];
    assert.throws(
      () => assertEveryRecordIsWhole('2025', torn, GCC_FIELD_COUNT),
      /1 of 2 records do not carry 29 fields/,
    );
  });

  it('⚠ names what it costs, not just that it failed', () => {
    try {
      assertEveryRecordIsWhole('2025', [...whole, ['a']], GCC_FIELD_COUNT);
      assert.fail('expected a refusal');
    } catch (e) {
      assert.match(e.message, /pay vanishes from its city's total/);
    }
  });
});

describe('the newest GCC year is written in ONE place', () => {
  it('⛔ the year list is derived from it, never typed', () => {
    // Two hard-coded `[2009…2024]` arrays — one per sweep — are why TT sat a
    // year behind while 2025_City.zip was public: `GCC_YEARS.filter(y => y <=
    // endYear)` returns nothing for a year that is not in the array.
    assert.equal(GCC_YEARS[0], 2009);
    assert.equal(GCC_YEARS.at(-1), GCC_NEWEST_YEAR);
    assert.equal(GCC_YEARS.length, GCC_NEWEST_YEAR - 2009 + 1);
    assert.ok(GCC_YEARS.includes(2025), 'the 2025 export is published and must be loadable');
  });

  it('the citation URL follows the year', () => {
    assert.equal(
      gccCityExportUrl(GCC_NEWEST_YEAR),
      'https://gcc.sco.ca.gov/RawExport/2025_City.zip',
    );
  });
});

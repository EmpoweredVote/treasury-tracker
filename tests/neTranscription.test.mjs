import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  TRANSCRIPTION, TRANSCRIPTION_VALUES, CENSUS_SOURCES,
  QUERY_ROUTE_TRANSCRIPTION, NE_APA_DOCUMENT_FAMILIES,
  transcriptionFor, transcriptionForFamily, buildUrlMap, planStamps,
} from '../scripts/lib/neTranscription.mjs';

/**
 * ⛔⛔⛔ WHAT THIS AXIS IS FOR, AND THE ONE WAY IT GOES WRONG.
 *
 * PR #484 put the scanned-source note in front of READERS. It did nothing for
 * anything reading the API, which still cannot tell a figure OCR'd off an image
 * from one lifted out of a digital file. This axis is that fact, on the row.
 *
 * ⚠⚠ THE FAILURE MODE IS A FALSE `born_digital`. The cash censuses reject GAAP
 * filings BEFORE they ever open the statement page, so those rows carry no
 * `flags`, no `statementPage` and no `statementPageScanned`. Reading "no scan
 * flag" off one of them and writing `born_digital` would be a measurement we
 * never made, published as if we had. `statementPageScanned` being DEFINED is
 * the only evidence that the reader actually looked.
 */
describe('the classifier — what one census row licenses us to say', () => {
  it('⛔⛔ a page the reader never opened classifies as NOTHING, not born_digital', () => {
    // Shape of a real GAAP_BASIS row: a status and a reason, and no evidence.
    expect(transcriptionFor({
      status: 'GAAP_BASIS',
      reason: 'the auditor declares a GAAP basis',
    })).toBeNull();
    expect(transcriptionFor({ status: 'NO_FORM' })).toBeNull();
    expect(transcriptionFor({})).toBeNull();
    expect(transcriptionFor(null)).toBeNull();
  });

  it('a page the reader opened and found to be real text is born_digital', () => {
    expect(transcriptionFor({ statementPageScanned: false, flags: [] }))
      .toBe(TRANSCRIPTION.BORN_DIGITAL);
  });

  it('⛔⛔ a page WE ran OCR over says so — the strongest claim, never silent', () => {
    expect(transcriptionFor({
      statementPageScanned: true,
      flags: ['READ_FROM_A_SCAN', 'TEXT_LAYER_MADE_BY_US'],
    })).toBe(TRANSCRIPTION.SCAN_OUR_OCR);
  });

  it('a scan whose text layer arrived in the file is NOT credited to us', () => {
    expect(transcriptionFor({ statementPageScanned: true, flags: ['READ_FROM_A_SCAN'] }))
      .toBe(TRANSCRIPTION.SCAN_PUBLISHER_TEXT);
  });

  it('⚠ a scan with no transcriber established says exactly that', () => {
    // Defensive: no row in the corpus is shaped this way today. If one appears,
    // it must not quietly become a claim about who read it.
    expect(transcriptionFor({ statementPageScanned: true, flags: [] }))
      .toBe(TRANSCRIPTION.SCAN_TEXT_UNKNOWN);
  });

  it('⚠ never emits a value the database would refuse', () => {
    // The CHECK constraint is the final authority; this list must equal it.
    expect(TRANSCRIPTION_VALUES).toEqual([
      'born_digital', 'scan_publisher_text', 'scan_our_ocr', 'scan_text_unknown', 'unknown',
    ]);
    for (const row of [
      { statementPageScanned: false },
      { statementPageScanned: true, flags: ['READ_FROM_A_SCAN'] },
      { statementPageScanned: true, flags: ['READ_FROM_A_SCAN', 'TEXT_LAYER_MADE_BY_US'] },
      { statementPageScanned: true, flags: [] },
    ]) {
      expect(TRANSCRIPTION_VALUES).toContain(transcriptionFor(row));
    }
  });

  it('⚠ `unknown` is the absence of a reading, so the classifier never returns it', () => {
    // It is the column default. A classifier that could RETURN it would make an
    // unread page indistinguishable from a read one, which is the whole defect.
    const everything = [
      {}, { status: 'GAAP_BASIS' }, { statementPageScanned: false },
      { statementPageScanned: true, flags: ['READ_FROM_A_SCAN'] },
    ].map(transcriptionFor);
    expect(everything).not.toContain(TRANSCRIPTION.UNKNOWN);
  });
});

describe('the map over the four REAL censuses', () => {
  const censuses = CENSUS_SOURCES.map((s) => ({
    ...s,
    census: JSON.parse(readFileSync(s.file, 'utf8')),
  }));
  const map = buildUrlMap(censuses);

  it('⛔⛔ the COUNTY GAAP census classifies nothing — it never scored a page', () => {
    // 62 live rows depend on this staying true. That census has no
    // `statementPageScanned` on any row, so every one of its documents must
    // stay `unknown`. If this ever goes green by accident, 31 county-years get
    // a provenance nobody measured.
    const county = censuses.find((c) => c.file.includes('neGaapCountyReadings'));
    expect(county.census.rows.some((r) => 'statementPageScanned' in r)).toBe(false);
    const classified = county.census.rows.filter((r) => transcriptionFor(r) !== null);
    expect(classified).toEqual([]);
  });

  it('the MUNICIPAL GAAP census classifies born_digital and nothing else', () => {
    const muni = censuses.find((c) => c.file.includes('neGaapMunicipalReadings'));
    const values = new Set(muni.census.rows.map(transcriptionFor).filter((v) => v !== null));
    expect([...values]).toEqual([TRANSCRIPTION.BORN_DIGITAL]);
  });

  it('⚠⚠ refuses to build when two census rows claim ONE document differently', () => {
    const conflicting = [
      { file: 'a', rows: [{ url: 'https://x/y.pdf', statementPageScanned: false }] },
      { file: 'b', rows: [{ url: 'https://x/y.pdf', statementPageScanned: true, flags: ['READ_FROM_A_SCAN'] }] },
    ].map((c) => ({ file: c.file, census: { rows: c.rows } }));
    expect(() => buildUrlMap(conflicting)).toThrow(/https:\/\/x\/y\.pdf/);
  });

  it('⚠ a document read twice to the SAME verdict is not a conflict', () => {
    const agreeing = [
      { file: 'a', census: { rows: [{ url: 'https://x/y.pdf', statementPageScanned: false }] } },
      { file: 'b', census: { rows: [{ url: 'https://x/y.pdf', statementPageScanned: false }] } },
    ];
    expect(buildUrlMap(agreeing).get('https://x/y.pdf').value)
      .toBe(TRANSCRIPTION.BORN_DIGITAL);
  });

  /**
   * ⭐ THE CROSS-CHECK THAT MATTERS: the row axis and the reader-facing banner
   * must be the same claim. `src/data/neScannedSourceYears.json` is what ships
   * to readers; if this axis disagreed with it, the page and the API would be
   * telling two different stories about one figure.
   */
  it('⛔⛔⛔ AGREES, document for document, with what the BANNER tells readers', () => {
    const register = JSON.parse(readFileSync('src/data/neScannedSourceYears.json', 'utf8'));
    const expected = { 'treasury-tracker': TRANSCRIPTION.SCAN_OUR_OCR, publisher: TRANSCRIPTION.SCAN_PUBLISHER_TEXT };
    const disagreed = [];
    for (const r of register.rows) {
      const got = map.get(r.documentUrl);
      if (got?.value !== expected[r.transcriber]) {
        disagreed.push(`${r.id}: banner says ${r.transcriber}, axis says ${got?.value ?? '(absent)'}`);
      }
    }
    expect(disagreed.slice(0, 10)).toEqual([]);
  });
});

describe('planStamps — what gets written', () => {
  const map = new Map([
    ['https://x/scan.pdf', { value: TRANSCRIPTION.SCAN_OUR_OCR, from: 'test' }],
    ['https://x/text.pdf', { value: TRANSCRIPTION.BORN_DIGITAL, from: 'test' }],
  ]);

  it('⛔⛔ leaves a row whose document we never read ALONE, never defaulting it', () => {
    const planned = planStamps([
      { id: '1', source_url: 'https://x/never-seen.pdf', transcription: 'unknown' },
    ], map);
    expect(planned).toEqual([]);
  });

  it('plans only rows whose value would actually change', () => {
    const planned = planStamps([
      { id: '1', source_url: 'https://x/scan.pdf', transcription: 'unknown' },
      { id: '2', source_url: 'https://x/text.pdf', transcription: 'born_digital' },
    ], map);
    expect(planned).toEqual([{ id: '1', transcription: TRANSCRIPTION.SCAN_OUR_OCR, from: 'test' }]);
  });

  it('⚠ a row with no source_url cannot be joined, so it is left alone', () => {
    expect(planStamps([{ id: '1', source_url: null, transcription: 'unknown' }], map)).toEqual([]);
    expect(planStamps([{ id: '1', transcription: 'unknown' }], map)).toEqual([]);
  });

  it('⚠⚠ a row already carrying a DIFFERENT value is re-stamped, not skipped', () => {
    // A re-read that changes a verdict must reach the row. Silence here is how
    // an axis goes stale while every count still looks right.
    const planned = planStamps([
      { id: '1', source_url: 'https://x/scan.pdf', transcription: 'born_digital' },
    ], map);
    expect(planned).toEqual([{ id: '1', transcription: TRANSCRIPTION.SCAN_OUR_OCR, from: 'test' }]);
  });
});

/**
 * ── ⭐⭐ THE SECOND KIND OF EVIDENCE: THE ROUTE, NOT THE PAGE ───────────────
 *
 * Everything above answers "what did the reader see on the page?". The FY2001-
 * FY2011 APA rows have no page to see. `loadNeApa.mjs` parses a CSV the APA
 * serves from its own query (`type=audit&csv=1&year=…`); `sourceUrlFor` then
 * cites either the report the query links or the query page itself. Either
 * way the FIGURE came out of a CSV, and no character was ever recognised.
 *
 * So these rows are classified by their `data_source`, exactly as the other
 * four axes are, and NOT by a document join. The claim is about the route.
 *
 * ⚠⚠ THIS IS NOT THE "no flag means born_digital" MISTAKE the module forbids.
 * That mistake reads born_digital out of MISSING evidence about a page nobody
 * opened. This reads it out of a POSITIVE fact about how the loader works. The
 * two must never be allowed to blur, which is what these tests are for.
 */
describe('the query route — rows whose figures never touched a page', () => {
  it('classifies ALL FOUR NE query families as born_digital', () => {
    // ⚠ Was two. The municipal pair was added 2026-12-16 (Chris) on the same
    // argument, after the county pair had been written and verified. Naming
    // them here means a family quietly dropped from the map fails this test.
    const BASE = 'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query';
    expect(new Set(Object.keys(QUERY_ROUTE_TRANSCRIPTION))).toEqual(new Set([
      `${BASE} (county audit filing)`,
      `${BASE} (county audit filing, GAAP filer)`,
      `${BASE} (audit filing)`,
      `${BASE} (waiver filing)`,
    ]));
    for (const family of Object.keys(QUERY_ROUTE_TRANSCRIPTION)) {
      expect(transcriptionForFamily(family)).toBe(TRANSCRIPTION.BORN_DIGITAL);
    }
  });

  it('⛔⛔ claims NOTHING about a family nobody decided', () => {
    // An undecided family must read as undecided. ⚠ The municipal `(audit
    // filing)` and `(waiver filing)` families used to be the example here;
    // they are now decided, so the principle needs a family that is not.
    expect(transcriptionForFamily('Some Other Publisher — Whatever')).toBeNull();
    expect(transcriptionForFamily(
      'Nebraska Auditor of Public Accounts — Audit (Actual) Budget Query (adopted)')).toBeNull();
    expect(transcriptionForFamily(null)).toBeNull();
    expect(transcriptionForFamily(undefined)).toBeNull();
  });

  it('⛔⛔ never answers for a family the CENSUSES classify document by document', () => {
    // The FY2012+ routes read real pages, and a page there can be a scan. If a
    // family rule ever covered one of them it would flatten 2,166 individual
    // readings into one sentence about a route.
    for (const family of NE_APA_DOCUMENT_FAMILIES) {
      expect(transcriptionForFamily(family)).toBeNull();
    }
    expect(NE_APA_DOCUMENT_FAMILIES.length).toBeGreaterThan(0);
  });

  it('⚠ never emits a value the database would refuse', () => {
    for (const value of Object.values(QUERY_ROUTE_TRANSCRIPTION)) {
      expect(TRANSCRIPTION_VALUES).toContain(value);
    }
  });

  it('⚠ never emits `unknown` — that is the absence of a decision, not one', () => {
    expect(Object.values(QUERY_ROUTE_TRANSCRIPTION)).not.toContain(TRANSCRIPTION.UNKNOWN);
  });
});

describe('planStamps with both kinds of evidence', () => {
  const COUNTY_QUERY =
    'Nebraska Auditor of Public Accounts — Audit (Actual) Data Query (county audit filing)';
  const map = new Map([
    ['https://x/scan.pdf', { value: TRANSCRIPTION.SCAN_OUR_OCR, from: 'test census' }],
  ]);

  it('stamps a query-route row from its FAMILY when no census read its document', () => {
    // Measured 2026-12-16: 1,484 of the 2,046 county rows cite the query page
    // itself, which is not a document any census could ever have read.
    const planned = planStamps([{
      id: '1',
      data_source: COUNTY_QUERY,
      source_url: 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
      transcription: 'unknown',
    }], map, QUERY_ROUTE_TRANSCRIPTION);
    expect(planned).toEqual([{
      id: '1',
      transcription: TRANSCRIPTION.BORN_DIGITAL,
      from: `route: ${COUNTY_QUERY}`,
    }]);
  });

  it('⛔⛔ leaves a row alone when NEITHER its document nor its family is known', () => {
    expect(planStamps([{
      id: '1',
      data_source: 'Some Other Publisher — Whatever',
      source_url: 'https://x/never-seen.pdf',
      transcription: 'unknown',
    }], map, QUERY_ROUTE_TRANSCRIPTION)).toEqual([]);
  });

  it('⛔⛔⛔ REFUSES when the document and the route disagree about one row', () => {
    // Today no row has both (measured 2026-12-16: 0 of 2,046 county query rows
    // appear in the 4,370-document census map). If that ever changes, one row
    // carries two contradictory claims — a finding, never a tie to break, and
    // never something the write order silently decides.
    expect(() => planStamps([{
      id: '1',
      data_source: COUNTY_QUERY,
      source_url: 'https://x/scan.pdf',
      transcription: 'unknown',
    }], map, QUERY_ROUTE_TRANSCRIPTION)).toThrow(/disagree/i);
  });

  it('⚠ a document and a route that AGREE are not a conflict', () => {
    const agreeing = new Map([
      ['https://x/text.pdf', { value: TRANSCRIPTION.BORN_DIGITAL, from: 'test census' }],
    ]);
    const planned = planStamps([{
      id: '1',
      data_source: COUNTY_QUERY,
      source_url: 'https://x/text.pdf',
      transcription: 'unknown',
    }], agreeing, QUERY_ROUTE_TRANSCRIPTION);
    expect(planned).toHaveLength(1);
    expect(planned[0].transcription).toBe(TRANSCRIPTION.BORN_DIGITAL);
  });

  it('⚠ a query-route row that already carries the value is not re-written', () => {
    expect(planStamps([{
      id: '1',
      data_source: COUNTY_QUERY,
      source_url: 'https://www.nebraska.gov/auditor/reports/index.cgi?audit=1',
      transcription: 'born_digital',
    }], map, QUERY_ROUTE_TRANSCRIPTION)).toEqual([]);
  });

  it('⛔ a row with NO data_source cannot be routed, so it is left alone', () => {
    expect(planStamps([{
      id: '1', source_url: 'https://x/never-seen.pdf', transcription: 'unknown',
    }], map, QUERY_ROUTE_TRANSCRIPTION)).toEqual([]);
  });

  it('⚠⚠ omitting the route map changes nothing for the document path', () => {
    // The third argument is optional so every existing caller keeps its exact
    // behaviour; a route rule can only ADD rows, never alter a page reading.
    const row = {
      id: '1', data_source: COUNTY_QUERY, source_url: 'https://x/scan.pdf', transcription: 'unknown',
    };
    expect(planStamps([row], map)).toEqual([
      { id: '1', transcription: TRANSCRIPTION.SCAN_OUR_OCR, from: 'test census' },
    ]);
  });
});

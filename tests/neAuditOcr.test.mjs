/**
 * ⭐⭐ Turning a scanned county audit upright.
 *
 * ⚠⚠ The fixtures here are REAL tesseract output from the cached FY2011 PDFs,
 * not hand-typed noise. That matters: the whole claim being tested is that
 * genuine OCR of a sideways page and genuine OCR of an upright one fall into
 * two populations that do not overlap, and invented gibberish would prove
 * nothing about where the real boundary sits.
 *
 * ⛔ Nothing in this module publishes a figure. See its header.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  wordLineShare, ROTATED_WORD_SHARE, parseOsdRotation, betterOf,
  assemblePages, resolveBin,
} from '../scripts/lib/neAuditOcr.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) =>
  readFileSync(resolve(here, 'fixtures/ne/statements', `${name}.txt`), 'utf8');

describe('telling a sideways page from an unreadable one', () => {
  it('⛔⛔ Loup FY2011 page 9 is a LANDSCAPE table inside a portrait page', () => {
    // Real `--psm 6` output. The page is a perfectly good scan that nobody
    // turned round, and it reads as noise:
    //
    //     ~e   Rit
    //     as | &E      B'2' 2g 'slp
    //
    // Five of the eighteen FY2011 scans hide their statement this way.
    const sideways = fixture('loup-fy2011-ocr-sideways-page');
    expect(wordLineShare(sideways)).toBeLessThan(ROTATED_WORD_SHARE);
  });

  it('⭐ an upright OCR of the same corpus is nowhere near the cut', () => {
    const upright = fixture('dawes-fy2011-ocr-caption-row-in-title');
    expect(wordLineShare(upright)).toBeGreaterThan(ROTATED_WORD_SHARE);
  });

  it('⚠⚠ the cut is DERIVED, and the margin is what is asserted', () => {
    // MEASURED over all 463 cached pages of the sample, the share is sharply
    // bimodal: 10 known sideways pages span 5%-23%, 11 known upright pages
    // span 80%-100%, and NOTHING lands between. The cut is not a tidy number
    // picked for looking reasonable — it sits near the middle of a 58-point
    // empty band, which is the only thing that justifies it.
    expect(ROTATED_WORD_SHARE).toBe(0.50);
    expect(ROTATED_WORD_SHARE).toBeGreaterThan(0.23);   // above every sideways page
    expect(ROTATED_WORD_SHARE).toBeLessThan(0.80);      // below every upright one

    const sideways = wordLineShare(fixture('loup-fy2011-ocr-sideways-page'));
    const upright = wordLineShare(fixture('dawes-fy2011-ocr-caption-row-in-title'));
    expect(upright - sideways).toBeGreaterThan(0.5);
  });

  it('says nothing about a page with no lines at all', () => {
    // ⚠ A page past the end of a document. `null` means "no opinion" and must
    // not be read as a low score, or the sweep would try to rotate blank air.
    expect(wordLineShare('')).toBeNull();
    expect(wordLineShare('   \n  \n')).toBeNull();
  });
});

describe('what the orientation detector said', () => {
  it('⭐ reads tesseract --psm 0, which is where the angle comes from', () => {
    // Real OSD output for Loup page 9.
    const osd = [
      'Page number: 0',
      'Orientation in degrees: 270',
      'Rotate: 90',
      'Orientation confidence: 9.37',
      'Script: Latin',
    ].join('\n');
    expect(parseOsdRotation(osd)).toBe(90);
  });

  it('⚠ treats a missing or unusable answer as "do not turn it"', () => {
    expect(parseOsdRotation('')).toBe(0);
    expect(parseOsdRotation('Rotate: 0\n')).toBe(0);
    expect(parseOsdRotation('Orientation confidence: 0.00')).toBe(0);
    expect(parseOsdRotation(null)).toBe(0);
  });

  it('⚠ normalises a full turn to no turn', () => {
    expect(parseOsdRotation('Rotate: 360')).toBe(0);
  });
});

describe('the guard that makes the threshold safe', () => {
  it('⭐⭐ keeps the turned page ONLY when it reads more like prose', () => {
    // ⚠⚠ This is why the cut above can be a cheap trigger rather than a
    // verdict: the threshold decides whether to LOOK, and this decides what to
    // KEEP. The worst case of a wrong rotation is wasted CPU.
    const noise = fixture('loup-fy2011-ocr-sideways-page');
    const prose = fixture('dawes-fy2011-ocr-caption-row-in-title');
    expect(betterOf(noise, prose)).toBe(prose);
  });

  it('⛔ and REFUSES a turn that made the page worse', () => {
    const noise = fixture('loup-fy2011-ocr-sideways-page');
    const prose = fixture('dawes-fy2011-ocr-caption-row-in-title');
    expect(betterOf(prose, noise)).toBe(prose);
  });

  it('⚠ an empty turned page never displaces a real one', () => {
    const prose = fixture('dawes-fy2011-ocr-caption-row-in-title');
    expect(betterOf(prose, '')).toBe(prose);
  });
});

describe('a page index still means a page number', () => {
  it('⛔⛔ pads the pages BEFORE the swept range', () => {
    // ⚠⚠ The series page-movement check and every "this county files on page
    // 9" fact in this project rest on this. An off-by-four would be invisible
    // in a figure that happened to be right — which is the worst kind of
    // defect this corpus produces.
    const pages = assemblePages(new Map([[5, 'five'], [6, 'six']]));
    const split = pages.split('\f');
    expect(split).toHaveLength(6);
    expect(split[0]).toBe('');        // page 1, never rendered
    expect(split[4]).toBe('five');    // page 5 sits at index 4
    expect(split[5]).toBe('six');
  });

  it('returns nothing for a document that yielded no pages', () => {
    expect(assemblePages(new Map())).toBe('');
  });
});

describe('finding the binaries', () => {
  it('prefers the environment variable over the built-in hints', () => {
    const got = resolveBin(['/hint/one'], 'NE_TEST_BIN',
      { env: { NE_TEST_BIN: '/from/env' }, exists: () => true });
    expect(got).toBe('/from/env');
  });

  it('⚠ ignores an environment variable pointing at nothing', () => {
    // ⛔ A stale path in the environment must not shadow a working install.
    const got = resolveBin(['/hint/one'], 'NE_TEST_BIN',
      { env: { NE_TEST_BIN: '/gone' }, exists: (p) => p === '/hint/one' });
    expect(got).toBe('/hint/one');
  });

  it('⚠⚠ returns null rather than throwing, so a caller can SAY it is missing', () => {
    expect(resolveBin(['/hint/one'], 'NE_TEST_BIN', { env: {}, exists: () => false })).toBeNull();
  });
});

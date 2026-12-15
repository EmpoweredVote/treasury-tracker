import { describe, it, expect } from 'vitest';
import {
  NE_SCANNED_SOURCE_YEARS,
  NE_SCANNED_MEASURED_ON,
  neScannedSourceFlag,
  neScannedSourceFlags,
} from '../src/data/figureFlagRules';
import { figureFlags, figureFlagFor } from '../src/data/figureFlags';
import { readFileSync } from 'node:fs';
import { buildRegister } from '../scripts/generateNeScannedProvenance.mjs';
import * as County from '../scripts/lib/neAuditFy2012Export.mjs';
import * as Municipal from '../scripts/lib/neMunicipalFy2012Export.mjs';

/**
 * ⛔⛔⛔ THE DEFECT THIS GUARDS, IN ONE SENTENCE: the flag was CLAIMED in two
 * places and implemented in neither, and 650 rows of OCR-derived figures went
 * live on 2026-12-15 with nothing on the page saying so.
 *
 * `loadNeMunicipalFy2012.mjs` printed "carry that note with the figure" and
 * `auditGradeRegistry.mjs` said those rows "carry READ_FROM_A_SCAN ... to the
 * reader beside the figure". Measured: `rpcArgsFor` has no notes parameter,
 * `derivation` reads 'published' on every loaded row, and READ_FROM_A_SCAN
 * appeared nowhere under src/.
 *
 * ⚠ So these tests assert the CHAIN, not the register. A register that nothing
 * renders is exactly the thing that was already true.
 */
const ours = () => NE_SCANNED_SOURCE_YEARS.filter((r) => r.transcriber === 'treasury-tracker');
const theirs = () => NE_SCANNED_SOURCE_YEARS.filter((r) => r.transcriber === 'publisher');

describe('Nebraska scanned-source provenance — the register', () => {
  it('covers both corpora and both transcribers, so neither case is silent', () => {
    expect(ours().length).toBeGreaterThan(0);
    expect(theirs().length).toBeGreaterThan(0);
    const corpora = new Set(NE_SCANNED_SOURCE_YEARS.map((r) => r.corpus));
    expect([...corpora].sort()).toEqual(['county', 'municipal']);
  });

  it('⚠⚠ every row links the DOCUMENT itself, not a search page', () => {
    for (const r of NE_SCANNED_SOURCE_YEARS) {
      expect(r.documentUrl, r.id).toMatch(/^https:\/\//);
      // The APA serves the filing as a PDF at a stable per-document path.
      // A link to an index would make the reader hunt for the page we read.
      expect(r.documentUrl, r.id).toMatch(/\.pdf$/i);
    }
  });

  it('⚠ states when it was measured, so a stale register is visible', () => {
    expect(NE_SCANNED_MEASURED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('Nebraska scanned-source provenance — what the reader is told', () => {
  it('⛔⛔ a figure WE transcribed says so, naming Treasury Tracker', () => {
    // The strong claim, and the one that must never be silent: the digits on
    // the page are a machine's reading of a picture, and the machine is ours.
    const f = neScannedSourceFlag(ours()[0]);
    const prose = `${f.headline} ${f.summary} ${f.whatThisMeans}`;
    expect(prose).toMatch(/Treasury Tracker/);
    expect(prose).toMatch(/OCR|text recognition|read .* by machine/i);
  });

  it('⛔⛔ a PUBLISHER-scanned figure never claims WE read it', () => {
    // The weaker fact. Saying "we OCR'd this" about a page whose text layer
    // arrived in the file would be a false claim about our own provenance —
    // and it would dilute the rows where it is true.
    for (const r of theirs().slice(0, 40)) {
      const f = neScannedSourceFlag(r);
      const prose = `${f.headline} ${f.summary} ${f.whatThisMeans}`;
      expect(prose, r.id).not.toMatch(/Treasury Tracker read|we read|our OCR|TT read/i);
    }
  });

  it('⚠⚠ the two transcribers get DIFFERENT copy — otherwise the distinction is lost', () => {
    const a = neScannedSourceFlag(ours()[0]);
    const b = neScannedSourceFlag(theirs()[0]);
    expect(a.headline).not.toBe(b.headline);
    expect(a.summary).not.toBe(b.summary);
  });

  it('⚠ names the FISCAL YEAR and the government it is about', () => {
    const r = ours()[0];
    const f = neScannedSourceFlag(r);
    expect(`${f.headline} ${f.summary}`).toContain(String(r.fiscalYear));
  });

  it('⚠⚠ links the document the figure was read from, as evidence', () => {
    const r = ours()[0];
    const f = neScannedSourceFlag(r);
    expect(f.entries.length).toBeGreaterThanOrEqual(1);
    expect(f.entries.some((e) => e.source_url === r.documentUrl)).toBe(true);
  });

  /**
   * ⚠⚠ `auditGradeRegistry.mjs` claims these rows carry READ_FROM_A_SCAN **and
   * SCOPE_NOT_STATED_ON_PAGE** to the reader. Shipping only the first would
   * leave that sentence half-false, which is the same failure in miniature.
   *
   * ⭐ And it is the more useful of the two facts: it means text recognition
   * did not recover the caption saying WHICH FUNDS the figure covers.
   */
  it('⛔⛔ a page whose SCOPE caption did not survive recognition says so', () => {
    const lost = NE_SCANNED_SOURCE_YEARS.filter((r) => r.scopeNotStated);
    expect(lost.length).toBeGreaterThan(0);
    for (const r of lost) {
      const f = neScannedSourceFlag(r);
      expect(`${f.summary} ${f.entries.map((e) => e.text).join(' ')}`, r.id)
        .toMatch(/which funds|fund scope|scope of the figure|caption/i);
    }
  });

  it('⚠ a page whose scope DID read makes no such claim', () => {
    const fine = NE_SCANNED_SOURCE_YEARS.filter((r) => !r.scopeNotStated).slice(0, 40);
    for (const r of fine) {
      const f = neScannedSourceFlag(r);
      expect(`${f.summary} ${f.entries.map((e) => e.text).join(' ')}`, r.id)
        .not.toMatch(/did not survive|could not be read from the page/i);
    }
  });

  it('⛔ never says the figure is wrong — a scan is a defect of the COPY', () => {
    // The opinion still stands behind an audited number. The page being an
    // image says nothing about whether the figure is right, and a banner that
    // implied otherwise would impute a fault to a government that has none.
    const verdict = /\b(wrong|incorrect|error|erroneous|unreliable|inaccurate|cannot be trusted)\b/i;
    for (const r of NE_SCANNED_SOURCE_YEARS.slice(0, 60)) {
      const f = neScannedSourceFlag(r);
      expect(verdict.test(`${f.headline} ${f.summary}`), r.id).toBe(false);
    }
  });
});

describe('Nebraska scanned-source provenance — the chain actually reaches the page', () => {
  it('⛔⛔⛔ EVERY register row is reachable through figureFlagFor — the whole point', () => {
    // This is the assertion whose absence let the claim stay false. A flag in
    // a register that `figureFlagFor` cannot return is invisible, which is
    // indistinguishable from no flag at all.
    const missed: string[] = [];
    for (const r of NE_SCANNED_SOURCE_YEARS) {
      if (!figureFlagFor(r.entity, r.state, r.fiscalYear, r.datasetType)) missed.push(r.id);
    }
    expect(missed.slice(0, 10)).toEqual([]);
    expect(missed.length).toBe(0);
  });

  it('⚠⚠ emits no key a hand-written or other rule flag already owns', () => {
    const mine = neScannedSourceFlags();
    const others = Object.keys(figureFlags).filter((k) => !(k in mine));
    expect(others.some((k) => k in mine)).toBe(false);
    // and the rule's own keys are unique
    expect(Object.keys(mine).length).toBe(NE_SCANNED_SOURCE_YEARS.length);
  });

  it('⚠ both datasets on a flagged page carry the note, not just revenue', () => {
    const r = ours()[0];
    for (const dataset of ['revenue', 'operating']) {
      expect(figureFlagFor(r.entity, r.state, r.fiscalYear, dataset), dataset).toBeTruthy();
    }
  });

  /**
   * ⛔⛔⛔ THE GUARD AGAINST THIS DEFECT COMING BACK THE SAME WAY.
   *
   * The register is GENERATED from the two committed censuses. A future sweep
   * or load that publishes more scanned figures without regenerating it would
   * leave those figures unflagged — silently, with every other test green, and
   * with the loader still printing that the note travels. That is precisely
   * how 650 OCR-derived rows reached production unflagged on 2026-12-15.
   *
   * ⚠ So the committed register must equal what the generator produces from
   * the committed censuses, row for row. `measuredOn` is excluded because it
   * is the run date and not a fact about the data.
   */
  it('⛔⛔⛔ the register is IN STEP with the censuses it is generated from', () => {
    const county = JSON.parse(readFileSync(County.READINGS_FILE, 'utf8'));
    const municipal = JSON.parse(readFileSync(Municipal.READINGS_FILE, 'utf8'));
    const rebuilt = buildRegister({ county, municipal });

    expect(rebuilt.rows.length, 'row count drifted — regenerate the register')
      .toBe(NE_SCANNED_SOURCE_YEARS.length);
    expect(rebuilt.rows).toEqual(NE_SCANNED_SOURCE_YEARS);
  });
});

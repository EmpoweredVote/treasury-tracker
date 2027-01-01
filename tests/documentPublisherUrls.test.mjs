import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PROVEN_DOCUMENT_URLS,
  documentKey,
  publisherUrlFor,
} from '../scripts/data/documentPublisherUrls.mjs';

/**
 * ⚠⚠⚠ TEN LOADERS USED TO RECORD A CONTRIBUTOR'S HARD DISK AS PROVENANCE.
 *
 *     base_url: 'file://' + pdfAbsPath.replace(/[\\]/g, '/'),
 *
 * 51 of those reached production (86 rows, 11 cities) and nothing noticed
 * until #381, because no gate had ever read `base_url`. #382 repaired 23 of
 * them — but a data repair alone would not have held: the next run of any of
 * those loaders re-mints the laptop path straight over it, which is exactly
 * what `loadWICMREB.js` would have done to the Wisconsin citations in #379.
 *
 * So these pin the two halves of the fix: the registry is PROVEN, and a loader
 * that cannot find a document in it STOPS rather than falling back.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url));

describe('PROVEN_DOCUMENT_URLS', () => {
  it('is not empty (positive control)', () => {
    // Every assertion below iterates the map; an empty one would pass vacuously.
    expect(Object.keys(PROVEN_DOCUMENT_URLS).length).toBeGreaterThan(20);
  });

  it('⛔ records only https PUBLISHER urls — never another local path', () => {
    for (const [key, v] of Object.entries(PROVEN_DOCUMENT_URLS)) {
      expect(v.url, key).toMatch(/^https:\/\/[a-z0-9.-]+\/.+/i);
      expect(v.url, key).not.toMatch(/^file:/);
      expect(v.url, key).not.toMatch(/^local:/);
    }
  });

  it('⭐ carries the PROOF, not just the link', () => {
    // A URL with no digest is an assertion; a URL with one is a measurement.
    for (const [key, v] of Object.entries(PROVEN_DOCUMENT_URLS)) {
      expect(v.sha256, key).toMatch(/^[0-9a-f]{64}$/);
      expect(v.bytes, key).toBeGreaterThan(1000);
      expect(v.provenOn, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('⚠ gives each document ONE url, and each url ONE document', () => {
    const urls = Object.values(PROVEN_DOCUMENT_URLS).map((v) => v.url);
    expect(new Set(urls).size).toBe(urls.length);
    const digests = Object.values(PROVEN_DOCUMENT_URLS).map((v) => v.sha256);
    expect(new Set(digests).size).toBe(digests.length);
  });

  it('keys on a repo-relative docs/ path', () => {
    for (const key of Object.keys(PROVEN_DOCUMENT_URLS)) {
      expect(key).toMatch(/^docs\/[^/]+\/.+/);
    }
  });
});

describe('documentKey', () => {
  it.each([
    ['C:\\treasury-tracker\\docs\\Fresno\\fy2024-adopted-budget.pdf', 'docs/Fresno/fy2024-adopted-budget.pdf'],
    ['/c/treasury-tracker/docs/Fresno/fy2024-adopted-budget.pdf', 'docs/Fresno/fy2024-adopted-budget.pdf'],
    ['docs/Fresno/fy2024-adopted-budget.pdf', 'docs/Fresno/fy2024-adopted-budget.pdf'],
    ['./docs/Fresno/fy2024-adopted-budget.pdf', 'docs/Fresno/fy2024-adopted-budget.pdf'],
  ])('normalises %s', (input, expected) => {
    expect(documentKey(input)).toBe(expected);
  });
});

describe('publisherUrlFor', () => {
  it('resolves a proven document from an absolute Windows path', () => {
    // ⚠ The loaders pass `path.resolve(...)`, so Windows separators are the
    // normal case, not an edge one.
    expect(publisherUrlFor('C:\\treasury-tracker\\docs\\Fresno\\fy2024-adopted-budget.pdf'))
      .toBe('https://www.fresno.gov/wp-content/uploads/2023/10/FY-2023-2024-Adopted-Budget.pdf');
  });

  it('⛔⛔ THROWS for a document whose publisher URL is not proven', () => {
    // ⚠ This case used to name a FREMONT document, and the second pass proved
    // it — which is the right reason for a test to need editing. Bakersfield
    // is one of the 10 still outstanding: the document is found (Laserfiche
    // DocView id 1957514) and still cannot be fetched, because WebLink's
    // download link is built at runtime behind a cookie check.
    // The old behaviour here was to write `file://` + the operator's path.
    expect(() => publisherUrlFor('docs/Bakersfield/fy2024-25-adopted-budget.pdf'))
      .toThrow(/No PROVEN publisher URL/);
  });

  it('⚠⚠ an archive citation must carry the publisher URL inside it', () => {
    // Eleven entries cite web.archive.org, because fremont.gov, cor.net and
    // sanjoseca.gov answer an identical 466-byte WAF page to every client we
    // have — curl, full browser headers, and real headless Chromium alike.
    // That is only defensible while the publisher's own URL rides along in the
    // link, so a bare `/web/<ts>/` form is not allowed here.
    const archived = Object.entries(PROVEN_DOCUMENT_URLS).filter(([, v]) => v.archived);
    expect(archived.length).toBeGreaterThan(0);
    for (const [key, v] of archived) {
      expect(v.url, key).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}id_\/https?:\/\/.+/);
      expect(v.publisher, key).toMatch(/^https:\/\/[a-z0-9.-]+\/.+/i);
      expect(v.url, key).toContain(v.publisher);
      expect(v.publisher, key).not.toContain('web.archive.org');
    }
  });

  it('⭐ never cites an archive for a document the publisher still serves', () => {
    // The other half of the rule, from scripts/lib/ncAcfrSources.mjs. Anaheim
    // and Santa Ana were proven against their own hosts on the same day, so an
    // archive link for either would be a shortcut, not a necessity.
    //
    // ⚠⚠ `deadSince` IS EXEMPT, AND THE EXEMPTION IS THE POINT. This rule reads
    // "still serves". A document the publisher has DELETED is the one case
    // where an archive citation is not a shortcut but the only honest option
    // left — so excluding a whole city by name would have locked Plano's two
    // 404s out of the only repair available to them.
    for (const [key, v] of Object.entries(PROVEN_DOCUMENT_URLS)) {
      if (!v.url.includes('web.archive.org')) continue;
      if (v.deadSince) continue;
      expect(key, `${key} is archived but its host answers us`)
        .not.toMatch(/^docs\/(Anaheim|Santa Ana|Fresno|Long Beach|Oakland|Plano|Riverside)\//);
    }
  });

  it('⚠ the error tells the next person what to actually do', () => {
    // A throw that only says "missing" invites the fallback back in.
    let msg = '';
    try { publisherUrlFor('docs/Nowhere/x.pdf'); } catch (e) { msg = e.message; }
    expect(msg).toMatch(/sha256/);
    expect(msg).toMatch(/documentPublisherUrls\.mjs/);
    expect(msg).toMatch(/may NOT fall back/);
  });
});

/**
 * ⛔⛔ A URL PROVEN ONCE IS NOT A URL THAT STILL RESOLVES.
 *
 * Plano deleted two Program of Service books between 2026-11-11, the day their
 * sha256 was matched against the publisher's own bytes, and 2026-12-31, when a
 * person happened to look. `provenOn` is a date, not a promise. Without the
 * guard below, the next run of `processPlanoOperating.js` would write a 404
 * into production as provenance — the #381 defect with a better-looking URL.
 *
 * ⚠ These pin BEHAVIOUR, not a comment. #484 is the case where a claim written
 * into two files reached no reader at all; `deadSince` is read by
 * `publisherUrlFor()` precisely so it cannot become that.
 */
describe('deadSince — a proven URL the publisher has since removed', () => {
  const dead = Object.entries(PROVEN_DOCUMENT_URLS).filter(([, v]) => v.deadSince);

  it('the registry currently records at least one (positive control)', () => {
    // ⚠ Every assertion below iterates `dead`; an empty list passes vacuously,
    // and this suite's whole subject would silently stop being tested.
    expect(dead.length).toBeGreaterThan(0);
  });

  it('⛔⛔ REFUSES to hand a loader a URL known to be dead', () => {
    for (const [key] of dead) {
      expect(() => publisherUrlFor(key), key).toThrow(/is DEAD/);
    }
  });

  it('names the date, the URL and the refusal to substitute', () => {
    const [key, v] = dead[0];
    let msg = '';
    try { publisherUrlFor(key); } catch (e) { msg = e.message; }
    expect(msg).toContain(v.deadSince);
    expect(msg).toContain(v.url);
    // ⚠ The two wrong ways out, both named so neither looks like initiative.
    expect(msg).toMatch(/Do NOT delete deadSince/);
    expect(msg).toMatch(/do NOT substitute a\s+different document/);
  });

  it('⭐ KEEPS the sha256 — it is the only way to recognise the document now', () => {
    // The bytes are gone from the publisher and from the Internet Archive. If a
    // copy ever surfaces, this hash is what proves it is the file TT parsed,
    // and deleting it with the dead URL would throw that away for good.
    for (const [key, v] of dead) {
      expect(v.sha256, key).toMatch(/^[0-9a-f]{64}$/);
      expect(v.bytes, key).toBeGreaterThan(0);
    }
  });

  it('⚠ cannot claim a document died before it was proven', () => {
    for (const [key, v] of dead) {
      expect(v.deadSince, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(v.provenOn, key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(v.deadSince >= v.provenOn, `${key}: deadSince precedes provenOn`).toBe(true);
    }
  });

  it('⚠ a LIVE sibling on the same host still resolves (negative control)', () => {
    // Without this, a bug that threw for every Plano document would pass every
    // assertion above. The 2021-22 book was 200 and byte-identical on
    // 2026-12-31, and it must keep working.
    expect(publisherUrlFor('docs/Plano/2021-22 Program of Service - Operating Budget (PDF).pdf'))
      .toMatch(/^https:\/\/content\.civicplus\.com\/api\/assets\/tx-plano\//);
  });
});

/**
 * ⛔⛔ THE REGRESSION GUARD. Repairing the 51 rows in the database buys nothing
 * if a loader can still mint the 52nd.
 */
describe('no loader may mint a local path as provenance', () => {
  const dir = join(ROOT, 'scripts');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));

  it('actually read the loaders (positive control)', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('⚠⚠⚠ never assigns base_url or source_url a file:// or local: literal', () => {
    const offenders = [];
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8');
      // ⚠ Strip line comments first: this file and the registry both DESCRIBE
      // the old pattern, and a guard that cannot tell prose from code would
      // either fail on its own documentation or be silenced by deleting it.
      const bare = src.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
      for (const m of bare.matchAll(/(base_url|source_url|p_source_url)\s*:\s*'(file:\/\/|local:)/g)) {
        offenders.push(`${f}: ${m[1]} <- ${m[2]}`);
      }
    }
    expect(offenders, `loaders writing a local path as provenance:\n  ${offenders.join('\n  ')}`)
      .toEqual([]);
  });
});

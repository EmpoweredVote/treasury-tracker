// Offline unit tests for the VA APA Comparative Report loader (Phase 79 — VASRC-01).
// Run: npx vitest run scripts/loadVAComparativeReport.test.mjs
//
// Asserts against the recon sample (_va-recon/fy2024-comparative-report.xlsx). That file is
// gitignored; when absent (fresh clone), the data-backed tests SKIP rather than fail, but the
// pure-helper tests always run.

import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import ExcelJS from 'exceljs';
import {
  cellNum,
  buildExpenditureTree,
  buildRevenueTree,
  localityPopulation,
  findLocalityRowInSection,
  findHeaderRow,
  townPopulationFromExhibitA,
  DATA_SOURCE_NAME,
  detectLayout,
  headerCells,
  normaliseLegacyLabel,
  buildIntergovernmentalBranches,
  exhibitARowFor,
} from './loadVAComparativeReport.js';
import { enumerateRoster } from './loadVAComparativeReportBatch.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SAMPLE = join(__dirname, '..', '_va-recon', 'fy2024-comparative-report.xlsx');
const HAVE_SAMPLE = existsSync(SAMPLE);

let wb = null;
async function workbook() {
  if (wb) return wb;
  wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(SAMPLE);
  return wb;
}

const allAmountsFinite = (tree) =>
  tree.every((n) => typeof n.a === 'number' && Number.isFinite(n.a) && (!n.c || allAmountsFinite(n.c)));

// ── Pure helpers (always run) ────────────────────────────────────────────────
test('cellNum reads numbers and formula .result, rejects derived/text', () => {
  assert.equal(cellNum({ value: 863578347 }), 863578347);
  assert.equal(cellNum({ value: { result: 158591 } }), 158591);
  assert.ok(Number.isNaN(cellNum({ value: { formula: 'A1/B1' } }))); // no cached numeric result
  assert.ok(Number.isNaN(cellNum({ value: { richText: [{ text: 'Per Capita' }] } })));
  assert.ok(Number.isNaN(cellNum(null)));
});

test('DATA_SOURCE_NAME is the durable APA label', () => {
  assert.equal(DATA_SOURCE_NAME, 'Virginia APA Comparative Report');
});

// ── Data-backed tests (skip if the recon sample is absent) ───────────────────
test('Alexandria FY2024 expenditure total ties to the report', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const { tree, total } = buildExpenditureTree(await workbook(), 'Alexandria');
  assert.ok(Math.abs(total - 863578347) <= 1, `expenditure total ${total} != 863578347`);
  assert.ok(tree.length >= 8 && tree.length <= 9, `function count ${tree.length}`);
  assert.ok(allAmountsFinite(tree), 'all expenditure amounts finite');
  const publicSafety = tree.find((n) => /public safety/i.test(n.n));
  assert.ok(publicSafety && publicSafety.c && publicSafety.c.length >= 4, 'Public Safety has activity children');
});

// ⚠⚠ THE EXPECTED TOTAL AND THE TREE SHAPE BOTH CHANGED ON 2026-11-02, when
// Exhibit B-1 intergovernmental aid was added. This test asserted 874,230,660 —
// Alexandria's "Total LOCAL Revenue" — and that figure is still correct for
// Exhibit B alone; it is simply no longer what this loader publishes, because
// publishing it as a locality's revenue understated it by everything the
// Commonwealth and the federal government sent. The new figure is Exhibit A's
// own "Total Revenue", which buildRevenueTree asserts against on every call.
// ⚠ The top level is now ORIGIN (Local / Commonwealth / Federal). General
// Property Taxes moved DOWN a level, under Local Revenue — so the breakout
// assertion below reaches through that branch rather than scanning the top.
test('Alexandria FY2024 revenue ties to Exhibit A + property-tax breakout survives', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const { tree, total, statedTotal } = buildRevenueTree(await workbook(), 'Alexandria');
  assert.ok(Math.abs(total - 1077863081) <= 1, `revenue total ${total} != 1077863081`);
  assert.equal(statedTotal, total, 'tree total equals Exhibit A "Total Revenue"');
  assert.ok(allAmountsFinite(tree), 'all revenue amounts finite');

  const origins = tree.map((n) => n.n).sort();
  assert.deepEqual(origins, [
    'Local Revenue', 'Revenue from the Commonwealth', 'Revenue from the Federal Government',
  ], `origins ${origins.join(' | ')}`);
  assert.equal(tree.reduce((s, n) => s + n.a, 0), total, 'origins sum to the total');

  const local = tree.find((n) => n.n === 'Local Revenue');
  assert.ok(Math.abs(local.a - 874230660) <= 1, `local branch ${local.a} != 874230660`);
  const gpt = local.c.find((n) => /general property taxes/i.test(n.n));
  assert.ok(gpt && gpt.c && gpt.c.length >= 4, 'General Property Taxes expanded into sub-sources');
  // No single-child node equal to itself (collapse rule).
  assert.ok(!tree.some((n) => n.c && n.c.length === 1), 'no single-child top-level revenue node');
});

test('no derived per-capita/percent value leaks into a tree amount', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const exp = buildExpenditureTree(await workbook(), 'Alexandria');
  const amounts = [];
  const walk = (t) => t.forEach((n) => { amounts.push(n.a); if (n.c) walk(n.c); });
  walk(exp.tree);
  // 285.3854... is Alexandria's General Government Admin per-capita (Exhibit C col 4) — must NOT appear.
  assert.ok(!amounts.some((a) => Math.abs(a - 285.3854254024503) < 0.001), 'per-capita value leaked as amount');
  // All expenditure amounts are whole-dollar magnitudes (>= 1000), never small per-capita/percent figures.
  assert.ok(amounts.every((a) => Math.abs(a) >= 1000), 'no sub-$1000 derived figures as amounts');
});

test('population comes from Exhibit H July estimate', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  assert.equal(localityPopulation(w, 'Alexandria'), 158591);
  assert.equal(localityPopulation(w, 'Falls Church'), 15675);
});

test('Falls Church parses cleanly (loader generalizes beyond row 1)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  const exp = buildExpenditureTree(w, 'Falls Church');
  const rev = buildRevenueTree(w, 'Falls Church');
  assert.ok(exp.total > 0 && rev.total > 0, 'non-zero totals');
  assert.ok(allAmountsFinite(exp.tree) && allAmountsFinite(rev.tree), 'all amounts finite');
});

// ── Phase 80: roster segmentation + section-aware homonym safety ──────────────
test('enumerateRoster segments Exhibit C into 38 cities / 95 counties / 37 towns', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const r = enumerateRoster(await workbook());
  assert.equal(r.cities.length, 38, `cities ${r.cities.length}`);
  assert.equal(r.counties.length, 95, `counties ${r.counties.length}`);
  assert.equal(r.towns.length, 37, `towns ${r.towns.length}`);
  assert.equal(r.cities[0], 'Alexandria');
  // "Total"/"Grand Total" summary rows (numeric col-1) must NOT leak into the roster.
  assert.ok(!r.cities.includes('Total') && !r.counties.includes('Total') && !r.towns.includes('Grand Total'));
  // Homonyms appear in BOTH the cities and counties lists.
  for (const h of ['Fairfax', 'Richmond', 'Franklin', 'Roanoke']) {
    assert.ok(r.cities.includes(h) && r.counties.includes(h), `${h} in both city + county rosters`);
  }
});

test('homonym safety: county totals differ from same-named city (section-scoped lookup)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  for (const name of ['Fairfax', 'Richmond']) {
    const city = buildExpenditureTree(w, name, 0).total;   // §0 = cities
    const county = buildExpenditureTree(w, name, 1).total;  // §1 = counties
    assert.ok(city > 0 && county > 0, `${name} both sections have data`);
    assert.notEqual(city, county, `${name} county total must differ from city total`);
  }
  // Population is likewise section-distinct.
  assert.notEqual(localityPopulation(w, 'Fairfax', 0), localityPopulation(w, 'Fairfax', 1));
});

test('section scoping: a town-only name resolves in §2 but not §0/§1', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  const ws = w.getWorksheet('Exhibit C');
  const hdr = findHeaderRow(ws);
  // "Abingdon" is the first town (§2) — present there, absent from cities (§0) and counties (§1).
  assert.ok(findLocalityRowInSection(ws, hdr, 'Abingdon', 2), 'Abingdon found in towns section');
  assert.throws(() => findLocalityRowInSection(ws, hdr, 'Abingdon', 0), /not found in section 0/);
  assert.throws(() => findLocalityRowInSection(ws, hdr, 'Abingdon', 1), /not found in section 1/);
});

test('absent locality (chronic late-filer) yields total 0, never NaN', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  // Accomack County ships with zero data + an uncached total formula in FY2023+FY2024.
  const exp = buildExpenditureTree(w, 'Accomack', 1);
  const rev = buildRevenueTree(w, 'Accomack', 1);
  assert.equal(exp.total, 0, 'absent expenditure total is 0');
  assert.equal(rev.total, 0, 'absent revenue total is 0');
  assert.ok(!Number.isNaN(exp.total) && !Number.isNaN(rev.total), 'never NaN');
});

test('backward-compat: section-less calls unchanged (Phase 79 global path)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  assert.ok(Math.abs(buildExpenditureTree(w, 'Alexandria').total - 863578347) <= 1);
  // ⚠ 874,230,660 was the Exhibit-B-only figure this returned before the B-1
  // load; the section-less path still resolves the same locality, it now just
  // returns its WHOLE revenue. The point of this test is the lookup path, not
  // the magnitude — so it asserts both, to keep proving the two paths agree.
  assert.ok(Math.abs(buildRevenueTree(w, 'Alexandria').total - 1077863081) <= 1);
  assert.equal(buildRevenueTree(w, 'Alexandria').total, buildRevenueTree(w, 'Alexandria', 0).total);
  assert.equal(localityPopulation(w, 'Alexandria'), 158591);
});

// ── Phase 81: town segmentation, population fallback, bare-name safety ────────
test('enumerateRoster towns: 37 towns including Abingdon + Wytheville, no Total/Grand Total', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const r = enumerateRoster(await workbook());
  assert.equal(r.towns.length, 37, `towns ${r.towns.length}`);
  assert.ok(r.towns.includes('Abingdon'), 'includes Abingdon');
  assert.ok(r.towns.includes('Wytheville'), 'includes Wytheville');
  assert.ok(!r.towns.includes('Total'), 'excludes "Total"');
  assert.ok(!r.towns.includes('Grand Total'), 'excludes "Grand Total"');
});

test('town population fallback: Leesburg resolves from Exhibit A (finite > 0)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  // Exhibit H has no town section — localityPopulation must fall back to Exhibit A.
  const pop = localityPopulation(w, 'Leesburg', 2);
  assert.ok(typeof pop === 'number' && Number.isFinite(pop) && pop > 0,
    `Leesburg population from Exhibit A is finite > 0, got ${pop}`);
  // Also verify directly via townPopulationFromExhibitA helper.
  const popDirect = townPopulationFromExhibitA(w, 'Leesburg', 2);
  assert.ok(typeof popDirect === 'number' && popDirect > 0,
    `townPopulationFromExhibitA Leesburg finite > 0, got ${popDirect}`);
});

test('cities + counties still get Exhibit H population (unchanged path)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  // Alexandria (city §0) — must match Exhibit H expected value.
  assert.equal(localityPopulation(w, 'Alexandria', 0), 158591, 'Alexandria Exhibit H unchanged');
  // Falls Church (city §0).
  assert.equal(localityPopulation(w, 'Falls Church', 0), 15675, 'Falls Church Exhibit H unchanged');
  // Fairfax County (§1) — should resolve from Exhibit H (non-null).
  const fairfaxPop = localityPopulation(w, 'Fairfax', 1);
  assert.ok(typeof fairfaxPop === 'number' && fairfaxPop > 0, `Fairfax County pop ${fairfaxPop}`);
});

test('absent-from-both town returns null without throwing', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  const pop = localityPopulation(w, 'NonExistentTownXYZ', 2);
  assert.equal(pop, null, 'absent town returns null');
  const popDirect = townPopulationFromExhibitA(w, 'NonExistentTownXYZ', 2);
  assert.equal(popDirect, null, 'townPopulationFromExhibitA absent returns null');
});

test('bare-name safety: no town name equals any city name (zero collisions)', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const r = enumerateRoster(await workbook());
  const citySet = new Set(r.cities.map((n) => n.toLowerCase()));
  const collisions = r.towns.filter((t) => citySet.has(t.toLowerCase()));
  assert.equal(collisions.length, 0, `town/city bare-name collisions: ${collisions.join(', ')}`);
});

test('town/county overlap: Orange resolves distinct trees at §2 vs "Orange County" at §1', { skip: !HAVE_SAMPLE && 'recon sample absent' }, async () => {
  const w = await workbook();
  // Town of Orange is §2 (bare name "Orange"); county is stored as "Orange County" (display name)
  // but the XLSX match name is bare "Orange" in §1.
  const townExp = buildExpenditureTree(w, 'Orange', 2);
  const countyExp = buildExpenditureTree(w, 'Orange', 1);
  assert.ok(townExp.total > 0, `town Orange has expenditure data`);
  assert.ok(countyExp.total > 0, `Orange County has expenditure data`);
  assert.notEqual(townExp.total, countyExp.total, 'town and county totals are distinct (section-scoped)');
});

// ── FY2017-2022 "legacy" layout ─────────────────────────────────────────────
//
// The APA changed the workbook's header geometry at FY2023. These assert that
// the SAME tree-building code reads the older family, that the publisher's own
// checks actually run on it, and that modern behaviour did not move.
const LEGACY = join(__dirname, '..', '_va-recon', 'fy2017-amended.xlsx');
const LEGACY22 = join(__dirname, '..', '_va-recon', 'fy2022-comparative-report.xlsx');
const FY25AMD = join(__dirname, '..', '_va-recon', 'fy2025-amended.xlsx');
const HAVE_LEGACY = existsSync(LEGACY);
const HAVE_LEGACY22 = existsSync(LEGACY22);
const HAVE_FY25AMD = existsSync(FY25AMD);

const books = new Map();
async function book(path) {
  if (books.has(path)) return books.get(path);
  const w = new ExcelJS.Workbook();
  await w.xlsx.readFile(path);
  books.set(path, w);
  return w;
}

test('normaliseLegacyLabel strips layout artefacts and keeps meaning', () => {
  // The trailing "Amount" is the stacked header's own word, not part of the label.
  assert.equal(normaliseLegacyLabel('General Government Administration (Exhibit C-1) Amount'),
    'General Government Administration (Exhibit C-1)');
  // A group heading that modern files carry in a separate row.
  assert.equal(normaliseLegacyLabel('General Property Taxes Real Property'), 'Real Property');
  assert.equal(normaliseLegacyLabel('Revenue from Use of Money and Property Interest'), 'Interest');
  // A group own total is labelled just "Total" under the heading - re-attach it,
  // or the published node is the bare string "Total".
  assert.equal(normaliseLegacyLabel('General Property Taxes Total Amount'),
    'Total General Property Taxes');
  // These two are the Exhibit B-1 branch boundary and must SURVIVE.
  assert.equal(normaliseLegacyLabel('From the Commonwealth Payments in Lieu of Taxes'),
    'From the Commonwealth Payments in Lieu of Taxes');
  assert.equal(normaliseLegacyLabel('From the Federal Government Payments in Lieu of Taxes'),
    'From the Federal Government Payments in Lieu of Taxes');
  // A publisher rename is not an artefact - it stays as the source year wrote it.
  assert.equal(normaliseLegacyLabel('Health and Welfare (Exhibit C-5) Amount'),
    'Health and Welfare (Exhibit C-5)');
});

test('detectLayout reads the name column off the sheet, both families',
  { skip: !(HAVE_LEGACY && HAVE_SAMPLE) && 'samples absent' }, async () => {
    const legacy = await book(LEGACY);
    const modern = await workbook();
    for (const [wbk, sheet, col, isLegacy] of [
      [legacy, 'Exhibit C', 3, true], [legacy, 'Exhibit A', 5, true],
      [modern, 'Exhibit C', 2, false], [modern, 'Exhibit A', 4, false],
    ]) {
      const ws = wbk.getWorksheet(sheet);
      const got = detectLayout(ws, findHeaderRow(ws));
      assert.equal(got.nameCol, col, `${sheet} name column`);
      assert.equal(got.legacy, isLegacy, `${sheet} family`);
    }
  });

test('legacy headerCells drops the spacer columns the merged group heading fills',
  { skip: !HAVE_LEGACY && 'legacy sample absent' }, async () => {
    const ws = (await book(LEGACY)).getWorksheet('Exhibit B');
    const labels = headerCells(ws, findHeaderRow(ws)).map((h) => h.label);
    // exceljs reports a merged value in EVERY covered cell, so without the
    // header-row guard every other column comes back labelled "General Property
    // Taxes" - eleven phantom money columns interleaved with the real ones.
    assert.equal(labels.filter((l) => l === 'General Property Taxes').length, 0,
      `phantom spacer columns: ${labels.join(' | ')}`);
    assert.ok(labels.includes('Real Property'), 'real leaf survived');
    assert.ok(labels.includes('Total Local Revenue'), 'stop column survived');
    // The tallest stack must not be decapitated by the compose window.
    assert.ok(labels.includes('Permits, Privilege Fees, and Regulatory Licenses'),
      `tall stack truncated: ${labels.find((l) => /Regulatory Licenses/.test(l))}`);
  });

test('legacy FY2017 trees tie to the publisher own totals, all three sections',
  { skip: !HAVE_LEGACY && 'legacy sample absent' }, async () => {
    const wbk = await book(LEGACY);
    for (const [name, section] of [['Alexandria', 0], ['Fairfax', 1], ['Leesburg', 2]]) {
      const { total: exp } = buildExpenditureTree(wbk, name, section);
      const { total: rev, statedTotal } = buildRevenueTree(wbk, name, section);
      assert.ok(exp > 0, `${name} expenditure`);
      // statedTotal null means Exhibit A independent check SILENTLY DID NOT RUN.
      assert.notEqual(statedTotal, null, `${name}: Exhibit A check did not run`);
      assert.ok(Math.abs(rev - statedTotal) <= 1, `${name}: ${rev} vs Exhibit A ${statedTotal}`);
    }
  });

test('legacy homonym safety: Fairfax city and county are different governments',
  { skip: !HAVE_LEGACY && 'legacy sample absent' }, async () => {
    const wbk = await book(LEGACY);
    const city = buildExpenditureTree(wbk, 'Fairfax', 0).total;
    const county = buildExpenditureTree(wbk, 'Fairfax', 1).total;
    assert.ok(city > 0 && county > 0);
    assert.ok(county > city * 10, `county ${county} should dwarf city ${city}`);
  });

test('legacy Exhibit B-1 stops before the Memo Only on-behalf columns',
  { skip: !HAVE_LEGACY && 'legacy sample absent' }, async () => {
    const branches = buildIntergovernmentalBranches(await book(LEGACY), 'Alexandria', 0);
    assert.equal(branches.length, 2);
    const names = branches.flatMap((b) => [b.n, ...(b.c || []).map((c) => c.n)]);
    // Note 1.B: money the state spent directly that never entered the locality
    // books. Exhibit A excludes it; summing to the end of the sheet would not.
    assert.equal(names.filter((n) => /on behalf|memo only/i.test(n)).length, 0,
      `on-behalf column read as revenue: ${names.join(' | ')}`);
    // The two branches must stay distinct - stripping the group heading would
    // collapse both "Payments in Lieu of Taxes" columns into one label.
    assert.notEqual(branches[0].a, branches[1].a);
  });

test('legacy enumerateRoster finds the whole roster (it returned three empty lists)',
  { skip: !HAVE_LEGACY && 'legacy sample absent' }, async () => {
    const roster = enumerateRoster(await book(LEGACY));
    assert.equal(roster.cities.length, 38, 'cities');
    assert.equal(roster.counties.length, 95, 'counties');
    assert.ok(roster.towns.length >= 37, `towns ${roster.towns.length}`);
    assert.ok(roster.cities.includes('Alexandria') && roster.counties.includes('Accomack'));
  });

test('FY2022 is the legacy family too, and its roster and trees read',
  { skip: !HAVE_LEGACY22 && 'FY2022 sample absent' }, async () => {
    const wbk = await book(LEGACY22);
    assert.equal(enumerateRoster(wbk).counties.length, 95);
    const { total, statedTotal } = buildRevenueTree(wbk, 'Alexandria', 0);
    assert.notEqual(statedTotal, null);
    assert.ok(Math.abs(total - statedTotal) <= 1);
  });

test('FY2025-amended: the inserted FIPS Code column is never read as money',
  { skip: !HAVE_FY25AMD && 'FY2025 amended sample absent' }, async () => {
    const wbk = await book(FY25AMD);
    const ws = wbk.getWorksheet('Exhibit B1');
    const labels = headerCells(ws, findHeaderRow(ws)).map((h) => h.label);
    assert.equal(labels.filter((l) => /fips/i.test(l)).length, 0,
      `FIPS column exposed: ${labels.join(' | ')}`);
    // Before the exclusion this threw: the three-digit code joined the
    // Commonwealth leaves and they stopped summing to the publisher total.
    const { total, statedTotal } = buildRevenueTree(wbk, 'Alexandria', 0);
    assert.notEqual(statedTotal, null);
    assert.ok(Math.abs(total - statedTotal) <= 1, `${total} vs ${statedTotal}`);
  });

// ── FY2025: the eleven counties the amendment added ─────────────────────────
//
// Exhibit B's "Revenue from Use of Money and Property" group — Interest,
// Rental and Sale of Property, and its own subtotal — is BLANK for exactly the
// 11 counties the October 2026 amendment added, so Exhibit B's Total Local
// Revenue falls $283k-$4.08m short of Exhibit A's Local Revenue. Both exhibits
// are internally consistent; they disagree with each other.
//
// ⚠ These assert the REFUSAL. 145 of the 156 filed localities load; if a
// future change to the tree builders ever makes one of these eleven return a
// total instead of throwing, TT would be publishing a local revenue figure
// that one of the publisher's own two tables contradicts, and no other gate
// would see it.
const FY25_REFUSING = ['Brunswick', 'Buckingham', 'Floyd', 'Isle of Wight', 'King & Queen',
  'Lee', 'Northumberland', 'Pulaski', 'Richmond', 'Russell', 'Sussex'];

test('FY2025-amended: the eleven counties with a blank money-and-property group REFUSE',
  { skip: !HAVE_FY25AMD && 'FY2025 amended sample absent' }, async () => {
    const wbk = await book(FY25AMD);
    for (const name of FY25_REFUSING) {
      assert.throws(
        () => buildRevenueTree(wbk, name, 1),
        /Exhibit A "Total Revenue"/,
        `${name} must refuse — Exhibit B and Exhibit A disagree on its local revenue`,
      );
    }
  });

test('FY2025-amended: the gap is ENTIRELY local — Exhibit B-1 ties at exactly $0',
  { skip: !HAVE_FY25AMD && 'FY2025 amended sample absent' }, async () => {
    const wbk = await book(FY25AMD);
    const a = wbk.getWorksheet('Exhibit A');
    const aCells = headerCells(a, findHeaderRow(a));
    for (const name of FY25_REFUSING) {
      const hit = exhibitARowFor(wbk, name, 1);
      const get = (re) => {
        const c = aCells.find((h) => re.test(h.label));
        return c ? cellNum(hit.row.getCell(c.col)) : null;
      };
      const stated = [/^from the commonwealth$/i, /^federal pass-through$/i, /^direct federal aid$/i]
        .reduce((s, re) => s + (get(re) || 0), 0);
      const built = buildIntergovernmentalBranches(wbk, name, 1).reduce((s, n) => s + n.a, 0);
      assert.ok(Math.abs(stated - built) <= 1,
        `${name}: intergovernmental should tie, got ${built} vs Exhibit A ${stated}`);
    }
  });

test('FY2025-amended: the 145 that tie still load — the refusal is not blanket',
  { skip: !HAVE_FY25AMD && 'FY2025 amended sample absent' }, async () => {
    const wbk = await book(FY25AMD);
    // One carried over from the original, and two the amendment ADDED that are
    // clean — every city and town it added ties.
    for (const [name, section] of [['Albemarle', 1], ['Roanoke', 0], ['Richlands', 2]]) {
      const { total, statedTotal } = buildRevenueTree(wbk, name, section);
      assert.notEqual(statedTotal, null, `${name}: Exhibit A check did not run`);
      assert.ok(Math.abs(total - statedTotal) <= 1, `${name}: ${total} vs ${statedTotal}`);
    }
  });

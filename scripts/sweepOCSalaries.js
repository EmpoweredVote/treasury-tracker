#!/usr/bin/env node
/**
 * OC Salary Sweep — Phase 55 Plan 55-03
 *
 * Loads GCC salary data for all 34 Orange County cities across the full year range
 * (2009–2024), downloading each year's ZIP exactly ONCE and processing all cities
 * from that single download.
 *
 * Strategy (efficiency-first):
 *   OUTER LOOP: year (2009–2024, 16 ZIPs total)
 *   INNER LOOP: city (34 OC cities per year)
 *   → 16 ZIP downloads total instead of 34×16=544
 *
 * Cities read FROM THE DB (not hard-coded): municipalities with county_id = OC entity.
 *
 * Writes only p_dataset_type='salaries' — additive, never touches operating/revenue rows.
 * Gap cities (no rows in that year's CSV) get no salaries row — documented (D-06).
 *
 * Usage:
 *   node scripts/sweepOCSalaries.js [--dry-run] [--start-year 2020] [--end-year 2024]
 *   node scripts/sweepOCSalaries.js --dry-run --start-year 2024 --end-year 2024
 */

import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
// ⚠ 4eaa20c0 added the CALL to twelve loaders and this import to nine of them,
// so `monthForSource(...)` below threw a ReferenceError on every write. The
// value is month 1, on the SCO GCC instructions — a W-2-based CALENDAR-year
// report, which contain zero occurrences of "fiscal year" (PR #62).
import { monthForSource } from './lib/loaderFiscalCalendars.mjs';
import { execSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
// Shared helpers (single source of truth — see loadCASalaries.js).
import {
  normalizeDeptLabel, parseMoney, gccCityExportUrl, gccAsOfDate,
  parseCSV, assertEveryRecordIsWhole, GCC_FIELD_COUNT, GCC_YEARS, GCC_NEWEST_YEAR,
} from './loadCASalaries.js';
import { preflightFamilies } from './lib/registeredFamilies.mjs';
import { classifySyncResult } from './lib/rpcResult.mjs';

// ── Env / Supabase setup ─────────────────────────────────────────────────────

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(1); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── GCC constants ────────────────────────────────────────────────────────────

const GCC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const GCC_ZIP_URL = (year) => `https://gcc.sco.ca.gov/RawExport/${year}_City.zip`;

// OC County entity ID (Phase 54)
const OC_COUNTY_ID = '65e7c643-5829-4821-9537-f8595bce61ab';

const DATA_SOURCE_NAME = 'CA State Controller — Government Compensation in California (publicpay.ca.gov)';

// ── GCC CSV field indices (0-based, from 55-SPIKE-FINDINGS.md) ───────────────

const COL_EMPLOYER_NAME   = 2;
const COL_DEPT            = 3;
const COL_POSITION        = 4;
const COL_REGULAR_PAY     = 11;
const COL_OVERTIME_PAY    = 12;
const COL_LUMP_SUM_PAY    = 13;
const COL_OTHER_PAY       = 14;
const COL_TOTAL_WAGES     = 15;
const COL_TOTAL_BENEFITS  = 20;

// ── CSV parser ───────────────────────────────────────────────────────────────

// ⛔⛔ NO LOCAL COPY ANY MORE — see the matching note in sweepCASalaries.js and
// the measurement in loadCASalaries.js. One defect, three copies, because the
// parser was the one helper this file did not import from the "single source
// of truth" it already imported three others from.
// ── ZIP extractor ─────────────────────────────────────────────────────────────

function extractCsvFromZipSync(zipBuffer) {
  let offset = 0;
  while (offset + 30 < zipBuffer.length) {
    const sig = zipBuffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const gpFlag      = zipBuffer.readUInt16LE(offset + 6);
    const compression = zipBuffer.readUInt16LE(offset + 8);
    const compSize    = zipBuffer.readUInt32LE(offset + 18);
    const fnLen       = zipBuffer.readUInt16LE(offset + 26);

    // Streamed entry (general-purpose bit 3): sizes live in a trailing data descriptor,
    // not the local header this extractor reads. Fail loudly rather than mis-extract (WR-03).
    if (gpFlag & 0x08) {
      const namePeek = zipBuffer.slice(offset + 30, offset + 30 + fnLen).toString('utf8');
      throw new Error(`ZIP entry ${namePeek} uses a data descriptor (streamed); compSize is in the trailing descriptor and is unsupported by this extractor.`);
    }
    const extraLen    = zipBuffer.readUInt16LE(offset + 28);
    const fileName    = zipBuffer.slice(offset + 30, offset + 30 + fnLen).toString('utf8');
    const dataStart   = offset + 30 + fnLen + extraLen;
    const compressedData = zipBuffer.slice(dataStart, dataStart + compSize);
    if (fileName.toLowerCase().endsWith('.csv')) {
      let uncompressed;
      if (compression === 0) { uncompressed = compressedData; }
      else if (compression === 8) { uncompressed = inflateRawSync(compressedData); }
      else { throw new Error(`Unsupported ZIP compression method ${compression}`); }
      return { fileName, data: uncompressed };
    }
    offset = dataStart + compSize;
  }
  throw new Error('No .csv file found in ZIP archive');
}

// ── Download + parse year ZIP → all-city row map ────────────────────────────

/**
 * Download the year ZIP, parse the CSV, and build a map of
 * city name (lower-cased) → array of row arrays.
 * Returns the map so inner loop can slice per-city without re-downloading.
 */
function downloadAndIndexYear(year, cacheDir) {
  const cachePath = path.join(cacheDir, `${year}_City.zip`);

  // Use cached file if present (from a prior interrupted run)
  let zipBuf;
  if (fs.existsSync(cachePath)) {
    console.log(`  [cache hit] ${cachePath}`);
    zipBuf = fs.readFileSync(cachePath);
  } else {
    const url = GCC_ZIP_URL(year);
    console.log(`  Downloading ${url} ...`);
    try {
      zipBuf = execSync(
        `curl -s -A "${GCC_UA}" "${url}"`,
        { maxBuffer: 120 * 1024 * 1024, timeout: 180_000 }
      );
    } catch (err) {
      throw new Error(`curl download failed for ${year}: ${err.message}`, { cause: err });
    }
    // Write atomically (temp file + rename) so an interrupted run can never leave a
    // truncated/partial ZIP that later becomes a silent cache hit (WR-02).
    const tmpPath = `${cachePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, zipBuf);
    fs.renameSync(tmpPath, cachePath);
    console.log(`  Downloaded + cached (${(zipBuf.length / 1024 / 1024).toFixed(1)} MB)`);
  }

  // Validate the ZIP integrity for BOTH sources (cache hit + fresh download). The
  // cache-hit branch previously skipped this, so a truncated/partial cached file from a
  // killed prior run would throw deep in the extractor or yield an empty CSV → every
  // city silently gapped (WR-02).
  if (zipBuf.length < 1000 || zipBuf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Cached/downloaded ZIP for ${year} is not a valid ZIP (${zipBuf.length} bytes)`);
  }

  const { fileName, data } = extractCsvFromZipSync(zipBuf);
  const csvText = data.toString('utf8');
  console.log(`  Parsed ${fileName} (${(csvText.length / 1024 / 1024).toFixed(1)} MB)`);

  const rows = parseCSV(csvText);
  if (rows.length < 2) return new Map();

  // ⛔ Before indexing anything: a short row is a parse failure, not a quirk.
  // The silent `row.length < 21` skip that used to sit here is what let two
  // Brisbane positions leave the 2025 file with nothing to show for it.
  assertEveryRecordIsWhole(String(year), rows, GCC_FIELD_COUNT);

  // Build a map: city name (lower) → rows (skip header row 0)
  const cityMap = new Map();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const name = (row[COL_EMPLOYER_NAME] || '').trim().toLowerCase();
    if (!name) continue;
    if (!cityMap.has(name)) cityMap.set(name, []);
    cityMap.get(name).push(row);
  }

  console.log(`  Indexed ${cityMap.size} distinct employers in ${year}`);
  return cityMap;
}

// ── Tree builder ─────────────────────────────────────────────────────────────

function buildTree(rows) {
  const depts = new Map();
  for (const row of rows) {
    const dept = normalizeDeptLabel(row[COL_DEPT]); // expand approved abbreviations (D-01: no fabrication)
    const pos  = (row[COL_POSITION] || 'Unknown Position').trim() || 'Unknown Position';
    const totalWages    = parseMoney(row[COL_TOTAL_WAGES]);
    const totalBenefits = parseMoney(row[COL_TOTAL_BENEFITS]);
    const totalComp     = totalWages + totalBenefits;
    if (totalComp === 0) continue;
    const base  = parseMoney(row[COL_REGULAR_PAY]);
    const ot    = parseMoney(row[COL_OVERTIME_PAY]);
    const lump  = parseMoney(row[COL_LUMP_SUM_PAY]);
    const other = parseMoney(row[COL_OTHER_PAY]);
    const otOth = ot + lump + other;
    if (!depts.has(dept)) depts.set(dept, new Map());
    const posMap = depts.get(dept);
    if (!posMap.has(pos)) {
      posMap.set(pos, { total: 0, count: 0, sumBase: 0, sumOtOth: 0, sumBenefits: 0 });
    }
    const entry = posMap.get(pos);
    entry.total       += totalComp;
    entry.count       += 1;
    entry.sumBase     += base;
    entry.sumOtOth    += otOth;
    entry.sumBenefits += totalBenefits;
  }
  let grandTotal = 0;
  const tree = [];
  for (const [deptName, posMap] of depts) {
    let deptTotal = 0;
    const children = [];
    for (const [posName, entry] of posMap) {
      const count = entry.count;
      deptTotal += entry.total;
      const m = {
        avgBase:          count > 0 ? Math.round(entry.sumBase     / count) : 0,
        avgOvertimeOther: count > 0 ? Math.round(entry.sumOtOth    / count) : 0,
        avgBenefits:      count > 0 ? Math.round(entry.sumBenefits / count) : 0,
        count,
      };
      children.push({ n: `${posName} (${count})`, a: entry.total, m });
    }
    children.sort((a, b) => b.a - a.a);
    grandTotal += deptTotal;
    tree.push({ n: deptName, a: deptTotal, c: children });
  }
  tree.sort((a, b) => b.a - a.a);
  return { tree, total: grandTotal };
}

// ── Supabase sync ─────────────────────────────────────────────────────────────

async function syncCityYear(municipalityId, year, rows, dryRun) {
  const { tree, total } = buildTree(rows);
  const deptCount = tree.length;
  const posCount  = tree.reduce((s, d) => s + d.c.length, 0);
  const rowCount  = rows.length;

  if (dryRun) {
    console.log(`    [dry-run] ${deptCount} depts, ${posCount} positions, ${rowCount} records, total $${Math.round(total).toLocaleString()}`);
    return { total: Math.round(total), rowCount, deptCount, posCount };
  }

  const { data, error } = await supabase.rpc('treasury_sync_city_budget', {
    p_municipality_id:  municipalityId,
    p_fiscal_year:      year,
    p_dataset_type:     'salaries',
    p_total:            total,
    p_tree:             tree,
    p_row_count:        rowCount,
    p_data_source_name: DATA_SOURCE_NAME,
    // ⭐ The file this row was built from. See gccCityExportUrl in loadCASalaries.js.
    p_source_url:       gccCityExportUrl(year),
    // ⭐ What the figure is CURRENT TO — the calendar year's end, not the day we
    // fetched. See gccAsOfDate in loadCASalaries.js.
    p_source_date:      gccAsOfDate(year),
    // GCC is a W-2-based CALENDAR-year report, so month 1 — not the 7 the
    // RPC used to hardcode. Authority in lib/loaderFiscalCalendars.mjs.
    p_fiscal_year_start_month: monthForSource(DATA_SOURCE_NAME),
  });

  if (error) {
    console.error(`    RPC error: ${error.message}`);
    return null;
  }
  // ⚠⚠ The transport error is not the refusal — see lib/rpcResult.mjs.
  // ⚠ Returns null rather than throwing: the caller records a per-city gap
  // and sets hadFailures, and the run exits non-zero on that. Throwing killed
  // the sweep at the first refusal and skipped every remaining city.
  const outcome = classifySyncResult(data);
  if (!outcome.ok) {
    console.error(`    RPC refused: ${outcome.message}`);
    return null;
  }

  console.log(`    Wrote salaries: ${deptCount} depts, ${posCount} positions, ${rowCount} records, total $${Math.round(total).toLocaleString()}`);
  return { total: Math.round(total), rowCount, deptCount, posCount, dbRows: data?.rows_inserted };
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const { values } = parseArgs({
    options: {
      'dry-run':    { type: 'boolean' },
      'start-year': { type: 'string' },
      'end-year':   { type: 'string' },
    },
    strict: false,
  });

  const dryRun    = values['dry-run'] ?? false;
  const startYear = values['start-year'] ? Number(values['start-year']) : 2009;
  const endYear   = values['end-year']   ? Number(values['end-year'])   : GCC_NEWEST_YEAR;
  // Reject non-numeric bounds. A NaN bound would silently yield an empty year list, so
  // the sweep "completes" having done nothing and reports every city as a gap (WR-04).
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear > endYear) {
    console.error('Invalid --start-year/--end-year range (must be integers, start <= end)');
    process.exit(1);
  }
  const years     = GCC_YEARS.filter(y => y >= startYear && y <= endYear);

  console.log('\nOC Salary Sweep — Phase 55 Plan 55-03');
  console.log(`  Years: ${years[0]}–${years[years.length-1]} (${years.length} ZIPs to download)`);
  console.log(`  Dry run: ${dryRun}`);
  console.log(`  Source: ${DATA_SOURCE_NAME}\n`);

  // ⛔ Before the ZIP downloads, and before the dry run can report "clean". The
  // registries are the SOURCE; treasury.registered_source_families is the COPY
  // the gate matches with `~`, and they drift silently. See
  // scripts/lib/registeredFamilies.mjs.
  if (!(await preflightFamilies(supabase, [DATA_SOURCE_NAME]))) process.exit(1);

  // Step 1: Read OC cities FROM DB
  console.log('Fetching OC cities from DB...');
  const { data: cities, error: cityErr } = await supabase
    .schema('treasury')
    .from('municipalities')
    .select('id,name')
    .eq('county_id', OC_COUNTY_ID)
    .eq('entity_type', 'city')
    .order('name');

  if (cityErr) { console.error('Failed to fetch OC cities:', cityErr.message); process.exit(1); }
  // Guard against a no-error/null-data response (PostgREST/schema edge cases) so we emit a
  // clear message instead of an opaque "Cannot read properties of null" stack trace (WR-06).
  if (!cities || cities.length === 0) { console.error(`No OC cities found for county_id ${OC_COUNTY_ID}`); process.exit(1); }
  console.log(`Found ${cities.length} OC cities in DB:\n  ${cities.map(c=>c.name).join(', ')}\n`);

  // Step 2: Create temp cache dir (for ZIPs)
  const cacheDir = path.join(os.tmpdir(), 'gcc-salary-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`ZIP cache dir: ${cacheDir}\n`);

  // Step 3: Coverage tracking
  // cityResults[cityName] = { years: [{year, total, rowCount, deptCount, posCount}], gap: [] }
  const cityResults = {};
  for (const c of cities) {
    cityResults[c.name] = { id: c.id, covered: [], gaps: [] };
  }

  let totalSalaryRows = 0;
  let totalDownloads = 0;
  // Track non-D-06 failures (download errors, sync RPC errors) so a partially-loaded
  // DB exits non-zero. A genuine "not in GCC source for this year" gap is NOT a failure (WR-05).
  let hadFailures = false;

  // Step 4: OUTER LOOP = year; INNER LOOP = city (efficient: 16 downloads, not 544)
  for (const year of years) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`Year ${year}`);

    let cityMap;
    try {
      cityMap = downloadAndIndexYear(year, cacheDir);
      totalDownloads++;
    } catch (err) {
      console.error(`  ERROR downloading ${year}: ${err.message}`);
      hadFailures = true;
      // Mark all cities as gapped for this year
      for (const c of cities) {
        cityResults[c.name].gaps.push({ year, reason: `Download failed: ${err.message}` });
      }
      continue;
    }

    // INNER LOOP: cities
    for (const city of cities) {
      const cityKey = city.name.trim().toLowerCase();
      const rows = cityMap.get(cityKey) || [];

      if (rows.length === 0) {
        console.log(`  ${city.name} (${year}): no records — gap (D-06)`);
        cityResults[city.name].gaps.push({ year, reason: 'Not in GCC source for this year' });
        continue;
      }

      console.log(`  ${city.name} (${year}): ${rows.length.toLocaleString()} records`);
      const result = await syncCityYear(city.id, year, rows, dryRun);

      if (result) {
        cityResults[city.name].covered.push({ year, ...result });
        totalSalaryRows += result.rowCount;
      } else {
        cityResults[city.name].gaps.push({ year, reason: 'Sync RPC error' });
        hadFailures = true;
      }

      // Politeness: brief pause between cities within a year (no extra downloads)
      await new Promise(r => setTimeout(r, 50));
    }

    // Pause between year downloads to be gentle on source
    if (year !== years[years.length - 1]) {
      console.log(`\n  [pause 2s between year downloads]`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  // Step 5: Summary output
  console.log('\n\n' + '='.repeat(60));
  console.log('SWEEP COMPLETE');
  console.log('='.repeat(60));

  const covered = cities.filter(c => cityResults[c.name].covered.length > 0);
  const gapped  = cities.filter(c => cityResults[c.name].covered.length === 0);

  console.log(`\nCovered cities: ${covered.length}`);
  console.log(`Gap cities:     ${gapped.length}`);
  console.log(`Total downloads: ${totalDownloads} ZIPs`);
  console.log(`Total salary records processed: ${totalSalaryRows.toLocaleString()}`);

  console.log('\n--- COVERED ---');
  for (const c of covered) {
    const r = cityResults[c.name];
    const years = r.covered.map(x => x.year).sort();
    const grandTotal = r.covered.reduce((s,x) => s + (x.total||0), 0);
    console.log(`  ${c.name}: ${years.length} years (${years[0]}–${years[years.length-1]}), total comp $${Math.round(grandTotal).toLocaleString()}`);
  }

  if (gapped.length > 0) {
    console.log('\n--- GAPS ---');
    for (const c of gapped) {
      console.log(`  ${c.name}: no GCC coverage found`);
    }
  }

  // Write results JSON for coverage doc generation
  const resultPath = path.join(cacheDir, 'sweep-results.json');
  fs.writeFileSync(resultPath, JSON.stringify({ cities: cityResults, covered: covered.map(c=>c.name), gapped: gapped.map(c=>c.name) }, null, 2));
  console.log(`\nResults saved to: ${resultPath}`);

  if (hadFailures) {
    console.error('\nCompleted with failures (download or sync RPC errors) — DB load is INCOMPLETE.');
    process.exit(1);
  }

  return { cityResults, covered, gapped };
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(err => { console.error('Fatal:', err); process.exit(1); });

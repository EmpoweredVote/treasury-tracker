#!/usr/bin/env node
/**
 * Revenue PDF Extractor — McKinney, Allen, Frisco
 *
 * Extracts General Fund revenue data from operating budget PDFs using
 * pdftotext + regex. No AI/Haiku API calls.
 *
 * Handles two PDF formats:
 *   "mckinney" — "STATEMENT OF GENERAL FUND REVENUES" (McKinney, Allen FY<=2025)
 *                Columns: Actual FY-2 | Actual FY-1 | Orig Budget | EOY Estimate | Adopted Budget
 *   "frisco"   — "GENERAL FUND SCHEDULE OF REVENUES" (Frisco, Allen FY2026)
 *                Columns: Actual FY-2 | Actual FY-1 | Orig Budget | Revised | Adopted Budget
 *
 * Usage:
 *   node scripts/processRevenuePDF.js                        # all cities/years
 *   node scripts/processRevenuePDF.js --city McKinney        # one city
 *   node scripts/processRevenuePDF.js --city McKinney --fy 2025
 *   node scripts/processRevenuePDF.js --dry-run
 */

import { execSync, spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './lib/pythonBin.mjs';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const TMP = process.env.TEMP || process.env.TMP || 'C:/tmp';

// ── Supabase ──────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_KEY) { console.error('Missing SUPABASE_SERVICE_KEY'); process.exit(2); }
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── PDF source catalogue ──────────────────────────────────────────────────────
// Each entry: { city, fiscalYear, url, format }
// format: 'mckinney' = Statement of GF Revenues; 'frisco' = GF Schedule of Revenues
const SOURCES = [
  // McKinney — FY2021-FY2025 budget PDFs, consistent "Statement of GF Revenues" format
  { city: 'McKinney', fy: 2021, url: 'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2255', format: 'mckinney' },
  { city: 'McKinney', fy: 2022, url: 'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2458', format: 'mckinney' },
  { city: 'McKinney', fy: 2023, url: 'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2545', format: 'mckinney' },
  { city: 'McKinney', fy: 2024, url: 'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2636', format: 'mckinney' },
  { city: 'McKinney', fy: 2025, url: 'https://www.mckinneytexas.org/ArchiveCenter/ViewFile/Item/2716', format: 'mckinney' },
  // Allen — FY2026 adopted budget PDF contains Actual FY23+FY24 and Budget FY25+FY26
  // We load FY2026 (Adopted) with FY24 actuals as actual_amount
  { city: 'Allen', fy: 2026, url: 'https://cms3.revize.com/revize/allentx/Documents/Departments/Finance/Financial%20Transparency/Budget/Adopted%20Budget/FY%202025-2026%20City%20of%20Allen%20Annual%20Budget.pdf', format: 'allen' },
  // Frisco — FY2026 adopted budget PDF contains Actual FY23+FY24 and Budget FY25+FY26
  { city: 'Frisco', fy: 2026, url: 'https://www.friscotexas.gov/DocumentCenter/View/39479/Budget-Fiscal-Year-26-PDF', format: 'frisco' },
  // Longview — FY2026 proposed budget "Summary of Revenues by Departments - General"
  { city: 'Longview', fy: 2026, url: 'https://www.longviewtexas.gov/DocumentCenter/View/16182/Summary-of-Revenues-by-Dept-GF', format: 'longview' },
];

// ── Money parser ──────────────────────────────────────────────────────────────
function parseMoney(raw) {
  if (!raw) return null;
  const t = raw.trim().replace(/\s/g, '');
  if (!t || t === '-' || t === '--') return null;
  const neg = t.startsWith('(');
  const n = parseFloat(t.replace(/[$()\s,]/g, ''));
  if (isNaN(n)) return null;
  return neg ? -n : n;
}

// ── Download a URL to a temp file ─────────────────────────────────────────────
async function downloadPDF(url, dest) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/pdf,*/*' },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' downloading ' + url);
  await pipeline(res.body, createWriteStream(dest));
}

// ── McKinney format reader ────────────────────────────────────────────────────
// "STATEMENT OF GENERAL FUND REVENUES"
//
// ⛔⛔ THERE IS NO `parseMcKinneyFormat` ANY MORE, AND THAT IS DELIBERATE.
//
// A `pdftotext -layout` parser lived here from the first load until
// 2026-12-29, and all five published McKinney revenue figures were WRONG the
// whole time — FY2021-23 and FY2025 short by $3.9M-$6.1M, FY2024 HIGH by
// $3,686,745. Almost every line item under them was wrong too, carrying a
// NEIGHBOURING row's money under its own name.
//
// ⚠⚠ THE TEXT LAYER IS NOT RECOVERABLE, SO A PARSER PATCH CANNOT FIX IT.
// Poppler binds each money cell to the PRECEDING printed row, so inside every
// category the amounts are shifted UP one line against their labels, and the
// shift RESETS at each category header:
//
//     Licenses & Permits                 1,002,418 ...  1,405,445   <- Business Licenses'
//           Business Licenses and Permits 8,247,734 ... 6,700,000   <- Building Permits'
//           Building Permits                                        <- nothing at all
//
// The row association is destroyed before any JavaScript sees it. The old
// parser's blank-label continuation rule was an attempt to cope with the
// symptom, and it is what silently DROPPED one detail row from each of three
// categories, every year.
//
// ⭐ The replacement reads WORD COORDINATES and refuses to emit anything the
// publisher's own arithmetic rejects. See scripts/extractMcKinneyRevenue.py —
// it carries the full evidence, including the cross-foot that decides between
// the two readings without having to prefer one library over another.
//
// ⚠ DO NOT "restore" a pdftotext path for McKinney as a fallback. A fallback
// that silently produces wrong figures is exactly the failure being removed.

const MCKINNEY_EXTRACTOR = fileURLToPath(
  new URL('./extractMcKinneyRevenue.py', import.meta.url));

// ⚠⚠ THE INTERPRETER IS RESOLVED, NEVER NAMED. On Windows a bare `python`
// is the Microsoft Store ALIAS STUB: it prints an install advert and exits
// non-zero, which reads as a parse failure. `resolvePython()` probes for a
// real version string, rejects that stub and honours $PYTHON; it is guarded by
// tests/waSao.test.mjs and already used by ~15 scripts. A second copy of this
// logic is how the two drift apart.
//
// ⚠ Several sibling loaders (processBakersfield.js, processFremont.js) still
// hardcode `python` on win32 and therefore CANNOT run on a machine where the
// alias stub is active. Not changed here — out of scope for this repair — but
// it is the same trap.

function parseMcKinneyCoords(filePath) {
  let raw;
  try {
    const out = spawnSync(resolvePython(),
      [MCKINNEY_EXTRACTOR, filePath],
      { maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
    if (out.status !== 0) throw Object.assign(new Error('extractor exited ' + out.status), { stderr: out.stderr });
    raw = out.stdout;
  } catch (e) {
    // The extractor exits non-zero when the book's own cross-foots fail. That
    // is a REFUSAL to publish an unverified figure, not a crash to work around.
    console.error('  McKinney extractor refused this PDF:');
    console.error('  ' + String(e.stderr || e.message).trim().split('\n').join('\n  '));
    return null;
  }

  const data = JSON.parse(raw);

  // Flatten to the row shape buildTree() consumes. `department` is the printed
  // revenue category, `category` the line item beneath it — the same mapping
  // the previous reader used, so the stored tree keeps its shape.
  const rows = [];
  for (const cat of data.categories) {
    for (const item of cat.items) {
      rows.push({
        department:      cat.name,
        category:        item.name,
        approved_amount: item.amount,
        actual_amount:   item.eoy,
        fund: 'General Fund',
      });
    }
  }

  return {
    rows,
    fiscalYear: data.fiscal_year,
    colInfo: {
      colCount:   data.columns.count,
      adoptedIdx: data.columns.adopted_index,
      eoyIdx:     data.columns.end_of_year_index,
    },
    // Carried for the load log: the figure the book PRINTS, which buildTree's
    // own total must equal. Checked at the call site.
    printedTotal: data.total_revenues,
  };
}

// ── Frisco format parser ──────────────────────────────────────────────────────
// "GENERAL FUND SCHEDULE OF REVENUES"
// Columns: Actual FY-2 | Actual FY-1 | Orig Budget | Revised | Adopted Budget
//
// Frisco uses deeply-indented (>10 spaces) subtotal lines for each category:
//   "           Ad Valorem Tax  114,380,038 ... 151,126,852"
//   "                     Other Taxes  2,505,743 ... 2,871,214"
//   "                                      83,987,442 ... 92,482,247"  ← continuation
// We ONLY capture those deeply-indented TOP_CAT subtotal lines.
// The continuation overwrite (not null-guard) is needed because Frisco puts the
// real adopted total on the second line, not the first.
function parseFriscoFormat(lines) {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('GENERAL FUND SCHEDULE OF REVENUES')) continue;
    for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
      if (/FY\s*\d{2}/.test(lines[j])) { start = i; break; }
    }
    if (start >= 0) break;
  }
  if (start < 0) return null;

  const sectionLines = [];
  for (let i = start; i < lines.length && sectionLines.length < 200; i++) {
    const t = lines[i].trim();
    if (sectionLines.length > 5 && (
      /^GENERAL FUND SUMMARY EXPENDITURE/.test(t) ||
      /^EXPENDITURES\b/.test(t)
    )) break;
    sectionLines.push(lines[i]);
  }

  // Detect column positions from first data row with 4+ comma-grouped numbers
  const commaNumRe = /\d{1,3}(?:,\d{3})+/g;
  let colPositions = null;
  for (const line of sectionLines.slice(3, 50)) {
    const matches = [...line.matchAll(commaNumRe)];
    if (matches.length >= 4) {
      colPositions = matches.map(m => m.index);
      break;
    }
  }
  if (!colPositions) return null;

  const adoptedIdx = colPositions.length - 1;
  const eoyIdx     = colPositions.length - 2;

  function getLabel(line) {
    const m = /\$\s*\d|\(\s*\d|\d{1,3}(?:,\d{3})+/.exec(line);
    return line.slice(0, m ? m.index : line.length)
      .replace(/\s+[-\d.]+%?\s*$/, '').trim();
  }

  // Frisco subtotals use compact spacing that breaks zone-midpoint assignment.
  // We only need adoptedIdx (last value) and eoyIdx (second-to-last value).
  function extractLastNValues(line) {
    const all = [...line.matchAll(/\(?\$? ?\d{1,3}(?:,\d{3})+\s*\)?/g)].map(m => parseMoney(m[0]));
    const result = new Array(colPositions.length).fill(null);
    if (all.length >= 1) result[adoptedIdx] = all[all.length - 1];
    if (all.length >= 2) result[eoyIdx]     = all[all.length - 2];
    return result;
  }

  let adoptedFY = null;
  for (const line of sectionLines.slice(0, 15)) {
    for (const m of line.matchAll(/FY\s*(\d{2})/g)) {
      const suffix = parseInt(m[1], 10);
      const fy = suffix < 50 ? 2000 + suffix : 1900 + suffix;
      if (!adoptedFY || fy > adoptedFY) adoptedFY = fy;
    }
  }

  const TOP_CATS = new Set(['Ad Valorem Tax', 'Other Taxes', 'Permits/Licenses', 'Fees', 'Other']);

  const rows = [];
  let pendingRow = null;
  // Frisco layout: some subtotals have the adopted/EOY columns on a blank-label line
  // BEFORE the label line (e.g. Fees: blank line has cols[3,4], label line has cols[0,1,2]).
  // We buffer those orphan blank-line values and merge when the deep-indent TOP_CAT label arrives.
  let blankLineBuffer = null;

  function flushPending() {
    if (!pendingRow) return;
    const adopted = pendingRow.values[adoptedIdx] ?? null;
    const actual  = pendingRow.values[eoyIdx]     ?? null;
    if ((adopted !== null || actual !== null) && !(adopted === 0 && actual === 0)) {
      rows.push({
        department:      'General Fund Revenue',
        category:        pendingRow.cat,
        approved_amount: adopted,
        actual_amount:   actual,
        fund: 'General Fund',
      });
    }
    pendingRow = null;
  }

  for (const line of sectionLines) {
    const t = line.trim();
    if (!t) continue;
    if (/^GENERAL FUND SCHEDULE OF REVENUES|City of Frisco|Annual Budget|^Page \d+|Return to Top|CITY OF/.test(t)) continue;
    if (/\bActual\b|\bBudget\b|\bAdopted\b|\bRevised\b|\bOriginal\b/.test(t) && !/\d{5,}/.test(t)) continue;
    if (/^FY\s*\d{2}/.test(t) && !/\d{5,}/.test(t)) continue;

    const values  = extractLastNValues(line);
    const hasData = values.some(v => v !== null);
    const label   = getLabel(line);

    if (!label && hasData) {
      if (pendingRow) {
        // Continuation after label: OVERWRITE (e.g. Other Taxes — line 2 has real totals)
        for (let i = 0; i < values.length; i++) {
          if (values[i] !== null) pendingRow.values[i] = values[i];
        }
      } else {
        // Blank-label before label: buffer for look-ahead merge (e.g. Fees — adopted cols before label)
        blankLineBuffer = values;
      }
      continue;
    }

    // Labeled line — capture buffer before resetting, then flush prior pending
    const buffered = blankLineBuffer;
    blankLineBuffer = null;
    flushPending();

    if (!label) continue;
    if (/^Total\b/.test(label)) break;

    const isDeepIndent = /^ {10,}/.test(line);

    // Only capture deeply-indented TOP_CAT lines (the authoritative subtotals)
    if (!isDeepIndent || !TOP_CATS.has(label)) continue;

    pendingRow = { cat: label, values };
    // Merge look-ahead buffer with OVERWRITE priority — the buffer holds the real
    // adopted/EOY totals when those columns appear on the blank line before the label.
    if (buffered) {
      for (let i = 0; i < buffered.length; i++) {
        if (buffered[i] !== null) pendingRow.values[i] = buffered[i];
      }
    }
  }
  flushPending();

  return { rows, fiscalYear: adoptedFY, colInfo: { colCount: colPositions.length, adoptedIdx, eoyIdx } };
}

// ── Allen format parser ───────────────────────────────────────────────────────
// "REVENUE - DETAIL"
// Columns: 2023-2024 ACTUAL | 2024-2025 ORIGINAL | 2024-2025 AMENDED | 2025-2026 BUDGET
// ALL_CAPS no-data labels are category/dept headers.
// Subtotal lines contain "SUBTOTAL" and are skipped.
// Items use ~14-space indent.
function parseAllenFormat(lines) {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('REVENUE - DETAIL')) continue;
    for (let j = i; j < Math.min(i + 15, lines.length); j++) {
      // Allen uses ACTUAL/ORIGINAL/AMENDED/BUDGET headers on the same or nearby line
      if (/\b(ACTUAL|ORIGINAL|BUDGET)\b/.test(lines[j])) { start = i; break; }
    }
    if (start >= 0) break;
  }
  if (start < 0) return null;

  const sectionLines = [];
  for (let i = start; i < lines.length && sectionLines.length < 300; i++) {
    const t = lines[i].trim();
    if (sectionLines.length > 10 && (
      /^EXPENDITURE\s*-\s*DETAIL/.test(t) ||
      /^TOTAL REVENUES\b/.test(t) ||
      /^Total Revenues\b/.test(t) ||
      /^TOTAL OPERATING REVENUE\b/.test(t)
    )) break;
    sectionLines.push(lines[i]);
  }

  // Count columns from first row with 4 comma-grouped numbers (for colInfo display only)
  const commaNumRe = /\d{1,3}(?:,\d{3})+/g;
  let colCount = 4;
  for (const line of sectionLines.slice(3, 60)) {
    const matches = [...line.matchAll(commaNumRe)];
    if (matches.length >= 4) { colCount = matches.length; break; }
  }

  const adoptedIdx = colCount - 1;
  const eoyIdx     = colCount - 2;

  function getLabel(line) {
    const m = /\$\s*\d|\(\s*\d|\d{1,3}(?:,\d{3})+/.exec(line);
    return line.slice(0, m ? m.index : line.length)
      .replace(/\s+[-\d.]+%?\s*$/, '').trim();
  }

  // Allen items span two page sections with different column positions.
  // We always take last value = adopted, second-to-last = EOY — simpler and correct.
  function extractLastNValues(line) {
    const all = [...line.matchAll(/\(?\$? ?\d{1,3}(?:,\d{3})+\s*\)?/g)].map(m => parseMoney(m[0]));
    const result = new Array(colCount).fill(null);
    if (all.length >= 1) result[adoptedIdx] = all[all.length - 1];
    if (all.length >= 2) result[eoyIdx]     = all[all.length - 2];
    return result;
  }

  // Adopted fiscal year: look for 4-digit year pattern in header area
  let adoptedFY = null;
  for (const line of sectionLines.slice(0, 5)) {
    for (const m of line.matchAll(/(\d{4})-\d{4}/g)) {
      const fy = parseInt(m[1], 10) + 1;
      if (!adoptedFY || fy > adoptedFY) adoptedFY = fy;
    }
  }
  // Allen header uses "ACTUAL/ORIGINAL/AMENDED/BUDGET" without year numbers —
  // adoptedFY will be null; main() falls back to src.fy

  // SUBTOTAL (anywhere in label) and TOTAL REVENUES are skipped
  const SKIP_RE = /SUBTOTAL|^TOTAL\b|^REVENUES$/i;

  let currentDept = 'General Fund Revenue';
  const rows = [];
  let pendingRow = null;

  function flushPending() {
    if (!pendingRow) return;
    const adopted = pendingRow.values[adoptedIdx] ?? null;
    const actual  = pendingRow.values[eoyIdx]     ?? null;
    if ((adopted !== null || actual !== null) && !(adopted === 0 && actual === 0)) {
      rows.push({
        department:      pendingRow.dept,
        category:        pendingRow.cat,
        approved_amount: adopted,
        actual_amount:   actual,
        fund: 'General Fund',
      });
    }
    pendingRow = null;
  }

  for (const line of sectionLines) {
    const t = line.trim();
    if (!t) continue;
    // Skip page headers, section labels, and year-range header lines
    if (/^REVENUE\s*-\s*DETAIL|CITY OF ALLEN|Annual BUDGET|^Page \d+|Return to Top/.test(t)) continue;
    if (/^REVENUE$|^GENERAL FUND$/.test(t)) continue;
    if (/\d{4}-\d{4}/.test(t) && !/\d{6,}/.test(t)) continue;
    if (/\bACTUAL\b|\bBUDGET\b|\bAMENDED\b|\bORIGINAL\b/.test(t) && !/\d{5,}/.test(t)) continue;
    if (/^\d+\s/.test(t)) continue;  // page-number lines like "46  CITY OF ALLEN..."

    const values  = extractLastNValues(line);
    const hasData = values.some(v => v !== null);
    const label   = getLabel(line);

    if (!label && hasData) {
      if (pendingRow) {
        for (let i = 0; i < values.length; i++) {
          if (values[i] !== null && pendingRow.values[i] === null)
            pendingRow.values[i] = values[i];
        }
      }
      continue;
    }

    flushPending();

    if (!label) continue;
    if (SKIP_RE.test(label)) {
      // "NEXT_CAT  SUBTOTAL  $..." — update currentDept to the next section name
      const m = /^([A-Z][A-Z\s&/-]+?)\s+SUBTOTAL\b/i.exec(label);
      if (m) currentDept = m[1].trim();
      continue;
    }

    // ALL_CAPS no-data lines are department/category headers
    if (!hasData && /^[A-Z][A-Z\s&/-]+$/.test(label)) {
      currentDept = label;
      continue;
    }

    if (!hasData) continue;

    pendingRow = { dept: currentDept, cat: label, values };
  }
  flushPending();

  return { rows, fiscalYear: adoptedFY, colInfo: { colCount, adoptedIdx, eoyIdx } };
}

// ── Longview format parser ────────────────────────────────────────────────────
// "Summary of Revenues by Departments- General"
// 3-page PDF, digital text.  pdftotext -layout produces a severely fragmented
// layout: 8+ numeric columns per row cause values to wrap onto extra lines.
//
// PDF has 8 data columns:
//   [0]2023-24 Actual  [1]2024-25 Budget  [2]2024-25 YrEnd  [3]Over/Under
//   [4]%change  [5]2025-26 Proposed  [6]$Chg  [7]%Chg
//
// Character positions (from pdftotext -layout header analysis):
//   - 2023-24 Actual  ≈ pos 51-70  (leftmost dollar value)
//   - 2025-26 Proposed ≈ pos 130-148
//   - $Chg             ≈ pos 150-160 (rightmost, SKIP — it's a difference, not a total)
//
// Strategy:
//   1. Detect "Total [Dept]" label lines.
//   2. Read that line + the NEXT non-empty line into a "window".
//   3. In the window, find the number nearest to pos 130-148 as proposed.
//   4. The leftmost number ≥ 1,000 is actual (to skip small percentage-column values).
//   5. Special case dept 0: "Revenues" header has all 8 columns clean on one line.
//   6. Grand total line (contains 94,401,252) → actual / proposed for verification only.
function parseLongviewFormat(lines) {
  // Department number -> human name
  const DEPT_MAP = {
    '0':   'General Revenue',
    '102': 'City Secretary',
    '200': 'Municipal Court',
    '210': 'Police',
    '224': 'Fire',
    '225': 'Code Compliance',
    '350': 'Planning & Zoning',
    '352': 'Building Inspection',
    '520': 'Recreation',
    '531': 'Library',
    '600': 'Environmental Health',
    '601': 'PIP',
    '604': 'Animal Services',
    '704': 'Information Services',
    '850': 'Interfund Transfers',
    '851': 'Interfund Transfers',
  };

  // Find the start of revenue table (title line)
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('Summary of Revenues by Departments')) { start = i; break; }
  }
  if (start < 0) return null;

  // Adopted FY: look for "NNNN-NN Proposed" in header area (spans first 3 pages)
  let adoptedFY = null;
  for (let i = start; i < Math.min(start + 30, lines.length); i++) {
    const m = lines[i].match(/(\d{4})-(\d{2})\s+Proposed/);
    if (m) {
      const suffix = parseInt(m[2], 10);
      adoptedFY = suffix < 50 ? 2000 + suffix : 1900 + suffix;
      break;
    }
  }
  if (!adoptedFY) {
    for (let i = start; i < Math.min(start + 30, lines.length); i++) {
      const ms = [...lines[i].matchAll(/20\d{2}-(\d{2})/g)];
      if (ms.length >= 2) {
        const suffix = parseInt(ms[ms.length - 1][1], 10);
        adoptedFY = suffix < 50 ? 2000 + suffix : 1900 + suffix;
        break;
      }
    }
  }

  // Find number at or near target character position in a line.
  // Returns { value, pos } or null.
  // Find number nearest to targetPos within tolerance, respecting right boundary.
  function numNear(line, targetPos, tolerance) {
    let best = null, bestDist = Infinity;
    for (const m of line.matchAll(/\(?\$? ?(\d{1,3}(?:,\d{3})+)\s*\)?/g)) {
      if (m.index > proposedRight) continue;  // skip $ Chg / % Chg columns
      const dist = Math.abs(m.index - targetPos);
      if (dist <= tolerance && dist < bestDist) {
        bestDist = dist;
        best = { value: parseMoney(m[0]), pos: m.index };
      }
    }
    return best;
  }

  // Find leftmost number ≥ minAbs in a line (actual column is leftmost).
  function firstLargeNum(line, minAbs) {
    for (const m of line.matchAll(/\(?\$? ?(\d{1,3}(?:,\d{3})+)\s*\)?/g)) {
      const v = parseMoney(m[0]);
      if (v !== null && Math.abs(v) >= minAbs) return { value: v, pos: m.index };
    }
    return null;
  }

  // Extract just the name portion from a "Total ..." line (text before first number).
  // e.g. "Total City Secretary                   2,588,050  ..." -> "City Secretary"
  function extractTotalName(rest) {
    const m = /\d{1,3}(?:,\d{3})/.exec(rest);
    const name = m ? rest.slice(0, m.index) : rest;
    return name.trim();
  }

  // Proposed column position — calibrated from page header "2025-26" year label.
  // Page 1 & 2: pos ~140.  Page 3: pos ~131.  Defaults to 139 until first header seen.
  // The "$ Chg" column sits 8-12 chars after proposed; we cap the right edge of the search
  // window to keep proposed and $ Chg columns from colliding.
  let proposedPos   = 139;
  let proposedRight = 155;   // right boundary: numbers at pos > proposedRight are $ Chg / % Chg
  const PROPOSED_TOL = 14;  // tight tolerance to avoid capturing adjacent columns

  // Detect proposed column position from a year-header line.
  function calibrateProposedPos(line) {
    const m = line.match(/\b2025-26\b/);
    if (m) {
      proposedPos   = m.index;
      proposedRight = proposedPos + 16;
    }
  }

  const rows = [];
  let currentDept = 'General Revenue';

  // Helper: is this line a page/section header to skip?
  function isSkippable(t) {
    if (!t) return true;
    if (/Summary of Revenues by Departments/i.test(t)) return true;
    // "Page N of N" as standalone (not embedded in a data line with money values)
    if (/^Page \d+ of \d+$/.test(t)) return true;
    // Line that contains "Page N of N" in the middle (corrupted pagination e.g. "...536Page 3 of 3...")
    if (/Page \d+ of \d+/.test(t)) return true;
    if (/City of Longview/i.test(t)) return true;
    // "General Fund:" header row — skip only when it carries NO money values
    // (the header row itself has no numbers; continuation data rows start with "General Fund:")
    if (/General Fund:/i.test(t) && !/\d{1,3},\d{3}/.test(t)) return true;
    // Column header line: contains type words but no money values
    if (/\bActual\b|\bProposed\b|\bBudget\b|\bEst\b/.test(t) && !/\d{1,3},\d{3}/.test(t)) return true;
    // Year-range header line (e.g. "2023-24  2024-25 ...") — year patterns but no money values
    if (/\b20\d{2}-\d{2}\b/.test(t) && !/\d{1,3},\d{3}/.test(t)) return true;
    return false;
  }

  // Helper: find the next data line after index i, skipping blanks and page headers.
  // Returns { line, index } or null if none found within maxLook lines.
  function nextDataLine(fromIdx, maxLook = 8) {
    for (let j = fromIdx; j < Math.min(fromIdx + maxLook, lines.length); j++) {
      const l = lines[j].replace(/\r/, '');
      if (isSkippable(l.trim())) continue;
      return { line: l, index: j };
    }
    return null;
  }

  for (let i = start; i < lines.length; i++) {
    const line = lines[i].replace(/\r/, '');
    const t    = line.trim();

    // Stop at grand total line
    if (/Total General Revenues/i.test(t) || /Total General Fund/i.test(t)) break;

    // Calibrate proposed column from year-range header lines (must use full line for positions)
    if (/\b20\d{2}-\d{2}\b/.test(t) && !/\d{1,3},\d{3}/.test(t)) calibrateProposedPos(line);

    // Skip page headers and column-header lines
    if (isSkippable(t)) continue;

    // Department number detection.
    // Dept numbers appear in two formats:
    //   (a) standalone:  "                210\n"            -> t === '210'
    //   (b) with data:   "                210    235,485..." -> t starts with '210 '
    // Also handles "850/851" slash notation.
    //
    // IMPORTANT: department header lines are indented ≤ 25 chars.  Data rows that happen
    // to start with "0" (an account code suffix like "0  2,000  ...") sit at column 70+.
    // Guard on leading-space count to avoid false dept detection.
    const leadingSpaces = line.length - line.trimStart().length;
    const deptNum = t.split(/\s+/)[0];  // first token before any spaces/numbers
    const slashNum = deptNum.split('/')[0];
    if (leadingSpaces <= 25 && DEPT_MAP[deptNum]) {
      currentDept = DEPT_MAP[deptNum];
      // If the line also contains numbers, it may be a data continuation — don't skip
      // (we'll fall through to subsequent checks below)
      if (/^\d+$/.test(t) || /^\d+\/\d+$/.test(t)) continue;  // pure dept-number line
    } else if (leadingSpaces <= 25 && DEPT_MAP[slashNum]) {
      currentDept = DEPT_MAP[slashNum];
      if (/^\d+\/\d+$/.test(t)) continue;
    }

    // "General Fund:" data line under dept 0 — captures the main General Fund revenue aggregation.
    // This line appears at the top of each page as a rollup; only the FIRST occurrence (page 1,
    // dept 0 context) is captured as a revenue line item.
    if (/^General Fund:/i.test(t) && currentDept === 'General Revenue' && rows.length === 0) {
      const proposed = numNear(line, proposedPos, PROPOSED_TOL);
      const actual   = firstLargeNum(line, 10000);
      if (proposed && proposed.value > 0) {
        rows.push({
          department:      'General Revenue',
          category:        'General Fund Revenue',
          approved_amount: proposed.value,
          actual_amount:   actual ? actual.value : null,
          fund: 'General Fund',
        });
      }
      continue;
    }

    // "Revenues" header for dept 0 — all 8 columns present on one line.
    // Use it only once (when still in General Revenue dept before dept 0 marker).
    if (/^\s+Revenues\s/.test(line) && currentDept === 'General Revenue') {
      const proposed = numNear(line, proposedPos, PROPOSED_TOL);
      const actual   = firstLargeNum(line, 10000); // Actual is ~32M, can't miss it
      if (proposed && actual && proposed.value > 0) {
        rows.push({
          department:      'General Revenue',
          category:        'Tax & Franchise Revenue',
          approved_amount: proposed.value,
          actual_amount:   actual.value,
          fund: 'General Fund',
        });
      }
      continue;
    }

    // "Total [Dept Name]" subtotal lines
    const totalMatch = /^\s+Total\s+(.+)/.exec(line);
    if (totalMatch) {
      const cat = extractTotalName(totalMatch[1]);
      if (/General Revenues|General Fund/i.test(cat)) break;
      // Skip internal dept-0 subtotals (Miscelaneous, Franchise Tax) — already covered by Revenues
      if (currentDept === 'General Revenue' && /Miscellaneous|Miscelaneous|Franchise/i.test(cat)) continue;

      // Look for proposed value on THIS line first
      let proposed = numNear(line, proposedPos, PROPOSED_TOL);
      let actual   = firstLargeNum(line, 1000);

      // If proposed not found (line is split), scan forward — skip blanks AND page headers
      if (!proposed) {
        const cont = nextDataLine(i + 1, 12);
        if (cont) {
          const nl = cont.line;
          // Don't consume a new "Total", dept-number-only, or "Total General" line
          if (!/^\s+Total\s/.test(nl) && !/Total General/i.test(nl)) {
            proposed = numNear(nl, proposedPos, PROPOSED_TOL);
            if (!actual) actual = firstLargeNum(nl, 1000);
          }
        }
      }

      // If still no proposed, look back to the last data line ABOVE the Total.
      // This handles cases where the Total row is immediately after the last line-item
      // (e.g. Total Information Services — the data sits at lines[i-1]).
      if (!proposed) {
        for (let j = i - 1; j >= Math.max(0, i - 6); j--) {
          const prev = (lines[j] || '').replace(/\r/, '');
          const pt = prev.trim();
          if (!pt) continue;
          // Stop if we hit another Total line or a dept-number header
          if (/^\s+Total\s/.test(prev)) break;
          if (/^\d+$/.test(pt) || /^\d+\/\d+$/.test(pt)) break;
          const p = numNear(prev, proposedPos, PROPOSED_TOL);
          if (p) {
            proposed = p;
            if (!actual) actual = firstLargeNum(prev, 1000);
            break;
          }
        }
      }

      if (proposed && proposed.value !== null && proposed.value !== 0) {
        rows.push({
          department:      currentDept,
          category:        cat,
          approved_amount: proposed.value,
          actual_amount:   actual ? actual.value : null,
          fund: 'General Fund',
        });
      }
      continue;
    }
  }

  const colInfo = { colCount: 8, adoptedIdx: 5, eoyIdx: 0 };
  return { rows, fiscalYear: adoptedFY, colInfo };
}

// ── Parse a PDF file ──────────────────────────────────────────────────────────
function parsePDF(filePath, format) {
  // ⚠⚠ McKinney is read by WORD COORDINATES and never by pdftotext. Its
  // text layer binds money cells to the wrong printed row; see the tombstone
  // above parseMcKinneyCoords. Routed BEFORE the pdftotext call so no
  // -layout text is produced for it even by accident.
  if (format === 'mckinney') return parseMcKinneyCoords(filePath);

  let text;
  try {
    text = execSync('pdftotext -layout "' + filePath + '" -', {
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
    });
  } catch (e) {
    console.error('  pdftotext error:', e.message.slice(0, 200));
    return null;
  }
  const lines = text.split('\n');
  if (format === 'longview') return parseLongviewFormat(lines);
  if (format === 'allen')    return parseAllenFormat(lines);
  if (format === 'frisco')   return parseFriscoFormat(lines);
  // ⚠ No silent default. An unknown format used to fall through to the
  // McKinney parser, which is how a wrong reader reaches a new city.
  throw new Error('parsePDF: unknown format ' + JSON.stringify(format));
}

// ── Build JSON tree ───────────────────────────────────────────────────────────
function buildTree(rows) {
  const tree = new Map();
  let total = 0;
  for (const row of rows) {
    const approved = Number(row.approved_amount) || 0;
    const actual   = row.actual_amount != null ? Number(row.actual_amount) : null;
    if (approved === 0 && (actual === null || actual === 0)) continue;
    const dept = row.department || 'Unknown';
    const cat  = row.category   || 'General';
    if (!tree.has(dept)) tree.set(dept, new Map());
    if (!tree.get(dept).has(cat)) tree.get(dept).set(cat, []);
    // ⚠ a -> actual_amount, aa -> approved_amount (see scripts/buildBudgetTree.mjs).
    tree.get(dept).get(cat).push({ d: cat, a: actual, aa: approved, f: row.fund || null, e: null });
    total += approved;
  }
  const jsonTree = [];
  for (const [deptName, cats] of tree) {
    let deptTotal = 0;
    const children = [];
    for (const [catName, items] of cats) {
      const catTotal = items.reduce((s, i) => s + i.a, 0);
      deptTotal += catTotal;
      children.push({ n: catName, a: catTotal, i: items });
    }
    children.sort((a, b) => b.a - a.a);
    jsonTree.push({ n: deptName, a: deptTotal, c: children });
  }
  jsonTree.sort((a, b) => b.a - a.a);
  return { jsonTree, total };
}

// ── Upsert data_source ────────────────────────────────────────────────────────
async function upsertDataSource(muniId, city, fiscalYear, url) {
  const src = {
    name:            city + ' Revenue FY' + fiscalYear,
    api_type:        'pdf_download',
    dataset_type:    'revenue',
    dataset_id:      'fy' + fiscalYear,
    base_url:        url,
    fiscal_years:    [fiscalYear],
    municipality_id: muniId,
  };
  const { data: existing } = await supabase.schema('treasury').from('data_sources')
    .select('id')
    .eq('municipality_id', muniId)
    .eq('api_type', 'pdf_download')
    .eq('dataset_id', 'fy' + fiscalYear)
    .eq('dataset_type', 'revenue')
    .maybeSingle();
  if (existing?.id) {
    const { data } = await supabase.schema('treasury').from('data_sources')
      .update(src).eq('id', existing.id).select().single();
    return data;
  }
  const { data } = await supabase.schema('treasury').from('data_sources')
    .insert(src).select().single();
  return data;
}

// ── Main ───────────────────────────────────────────────────────────────────────
async function main() {
  const { values: opts } = parseArgs({
    options: {
      city:      { type: 'string' },
      fy:        { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: false,
  });

  const dryRun     = opts['dry-run'];
  const filterCity = opts.city?.toLowerCase();
  const filterFY   = opts.fy ? parseInt(opts.fy, 10) : null;

  // Load municipalities
  const { data: munis } = await supabase.schema('treasury').from('municipalities')
    .select('id, name').in('name', ['McKinney', 'Allen', 'Frisco', 'Longview']);
  const muniMap = Object.fromEntries((munis || []).map(m => [m.name, m.id]));

  const sources = SOURCES.filter(s =>
    (!filterCity || s.city.toLowerCase() === filterCity) &&
    (!filterFY   || s.fy === filterFY)
  );

  let totalRows = 0;

  for (const src of sources) {
    const muniId = muniMap[src.city];
    if (!muniId) { console.error('Municipality not found: ' + src.city); continue; }

    console.log('── ' + src.city + ' FY' + src.fy + ' (' + src.format + ') ──────────────────────────────────────');

    // Download PDF
    const tmpFile = path.join(TMP, src.city.toLowerCase() + '_fy' + src.fy + '.pdf');
    process.stdout.write('  Downloading... ');
    try {
      await downloadPDF(src.url, tmpFile);
      console.log('done');
    } catch (e) {
      console.error('\n  Download failed: ' + e.message);
      continue;
    }

    // Parse
    const parsed = parsePDF(tmpFile, src.format);
    if (!parsed || !parsed.rows.length) {
      console.error('  Parse failed or no rows found');
      continue;
    }

    const { rows, fiscalYear, colInfo } = parsed;
    const { jsonTree, total } = buildTree(rows);

    // ⚠⚠ THE TREE MUST EQUAL THE FIGURE THE BOOK PRINTS.
    // Where the reader knows the publisher's own total (McKinney), the number
    // about to be published is checked against it rather than trusted. The
    // defect this guards against published five wrong McKinney totals for
    // years precisely because nothing ever compared the two.
    if (parsed.printedTotal != null && total !== parsed.printedTotal) {
      console.error('  REFUSING ' + src.city + ' FY' + (fiscalYear ?? src.fy)
        + ': tree totals ' + total.toLocaleString()
        + ' but the book prints ' + parsed.printedTotal.toLocaleString()
        + ' (delta ' + (total - parsed.printedTotal).toLocaleString() + ')');
      continue;
    }

    // Use the fiscal year from the PDF, not the source catalogue (they may differ for multi-year PDFs)
    const loadFY = fiscalYear ?? src.fy;

    console.log('  Fiscal year loaded:  ' + loadFY);
    console.log('  Columns detected:    ' + colInfo.colCount + ' (Adopted[' + colInfo.adoptedIdx + '] EOY[' + colInfo.eoyIdx + '])');
    console.log('  Line items parsed:   ' + rows.length);
    console.log('  Total revenue:       $' + Math.round(total).toLocaleString());
    for (const dept of jsonTree) {
      console.log('    ' + dept.n + ': $' + Math.round(dept.a).toLocaleString() + ' (' + dept.c.length + ' items)');
    }

    if (dryRun) { console.log('  (dry-run — skipping DB)\n'); continue; }
    if (!loadFY) { console.error('  No fiscal year — skipping\n'); continue; }

    const ds = await upsertDataSource(muniId, src.city, loadFY, src.url);
    if (!ds?.id) { console.error('  data_source upsert failed'); continue; }
    console.log('  data_source: ' + ds.id);

    const { error: delErr } = await supabase.schema('treasury').from('budgets')
      .delete().eq('data_source_id', ds.id).eq('fiscal_year', loadFY);
    if (delErr) { console.error('  Clear failed:', delErr.message); continue; }

    const { data: rpcResult, error: rpcErr } = await supabase.rpc('treasury_sync_budget_tree', {
      p_data_source_id: ds.id,
      p_fiscal_year:    loadFY,
      p_dataset_type:   'revenue',
      p_total:          total,
      p_tree:           jsonTree,
      p_row_count:      rows.length,
      p_triggered_by:   'bulk_load',
    });

    if (rpcErr)           { console.error('  RPC error:', rpcErr.message); continue; }
    if (rpcResult?.error) { console.error('  RPC error (returned):', rpcResult.error); continue; }

    const inserted = rpcResult?.rows_inserted ?? 0;
    console.log('  Loaded ' + inserted + ' rows for FY' + loadFY + '\n');
    totalRows += inserted;
  }

  console.log('\nDone. Total rows loaded: ' + totalRows);
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(e => { console.error('Fatal:', e.message); process.exit(2); });

#!/usr/bin/env node
/**
 * Bulk PDF Loader for Treasury Tracker
 *
 * Downloads ACFR PDFs, renders each page to PNG via pdftoimg-js + @napi-rs/canvas,
 * sends each page to Claude Haiku vision API for classification and budget extraction,
 * and bulk-inserts validated rows via the treasury_sync_budget_tree RPC.
 *
 * Uses SHA-256-keyed disk cache under cache/pdf-render/ to skip re-rendering on re-runs.
 *
 * Usage:
 *   node scripts/bulkLoadPDF.js --list
 *   node scripts/bulkLoadPDF.js --source "Allen ACFR FY2025"
 *   node scripts/bulkLoadPDF.js --pdf <url-or-path> --city Allen --fiscal-year 2025
 *   node scripts/bulkLoadPDF.js --pdf <path> --render-only           # Plan 01: just render to cache
 *   node scripts/bulkLoadPDF.js --source "Allen ACFR FY2025" --dry-run
 *   node scripts/bulkLoadPDF.js --source "Allen ACFR FY2025" --quiet
 *   node scripts/bulkLoadPDF.js --source "Allen ACFR FY2025" --confidence-threshold 80
 *
 * Env vars:
 *   SUPABASE_URL              - Supabase project URL (default: project URL)
 *   SUPABASE_SERVICE_KEY      - Service role key (or SUPABASE_SERVICE_ROLE_KEY)
 *   ANTHROPIC_API_KEY         - Anthropic API key (Plan 02 onwards)
 *
 * Exit codes:
 *   0 = all pages loaded clean
 *   1 = completed with flagged pages (review log written)
 *   2 = fatal failure
 */

import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { listAllSourcesResult } from './lib/listAllSources.mjs';
// ── Config ──────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_KEY) {
  console.error('Missing SUPABASE_SERVICE_KEY env var');
  process.exit(2);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── Constants ────────────────────────────────────────────────────────────────
const CACHE_ROOT = path.join('cache', 'pdf-render');
const DEFAULT_CONFIDENCE_THRESHOLD = 70;
// 150 DPI equivalent: PDF default is 72 DPI; scale=2.08 ≈ 150 DPI
// Using scale=2 (≈144 DPI) — sufficient for ACFR table text readability
const RENDER_DPI = 150;
const RENDER_SCALE = 2.08; // scale factor that approximates RENDER_DPI

// ── Download / read PDF ──────────────────────────────────────────────────────
/**
 * Download PDF from URL or read from local file path.
 * @param {string} input - http(s) URL or local file path (with optional file:// prefix)
 * @returns {Promise<Buffer>}
 */
async function downloadOrReadPDF(input) {
  if (typeof input !== 'string' || !input.trim()) {
    console.error('Config error: --pdf or ds.base_url missing');
    process.exit(2);
  }

  if (input.startsWith('http')) {
    console.log('  Downloading PDF: ' + input);
    const resp = await fetch(input, { redirect: 'follow' });
    if (!resp.ok) {
      console.error('Download failed: ' + input + ' — HTTP ' + resp.status);
      process.exit(2);
    }
    // Warn on unexpected content-type (some CDNs return generic type for valid PDFs)
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('pdf') && !contentType.includes('octet-stream')) {
      console.warn('  Warning: unexpected content-type "' + contentType + '" — continuing (may still be valid PDF)');
    }
    return Buffer.from(await resp.arrayBuffer());
  }

  // Local file path — handle file:// URL prefix and POSIX/Windows path forms
  let filePath = input;
  if (input.startsWith('file://')) {
    filePath = decodeURIComponent(input.replace(/^file:\/\/\/?/, '').replace(/\//g, path.sep || '\\'));
  }
  console.log('  Reading local PDF: ' + filePath);
  return await fs.readFile(filePath);
}

// ── SHA-256 hash of PDF buffer ───────────────────────────────────────────────
/**
 * Compute SHA-256 hash of PDF buffer for cache key.
 * @param {Buffer} buffer
 * @returns {string} - full 64-char hex string
 */
function hashPDF(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// ── Render PDF pages to PNG ──────────────────────────────────────────────────
/**
 * Render every page of pdfBuffer to PNG, caching results keyed by pdfHash.
 * On cache hit (directory exists with PNGs), skips re-rendering.
 *
 * @param {Buffer} pdfBuffer
 * @param {string} pdfHash - SHA-256 hex string (used as cache directory name)
 * @param {string} cacheDir - absolute or relative path to the cache directory
 * @param {{ quiet?: boolean }} [opts]
 * @returns {Promise<string[]>} - sorted array of absolute/relative PNG file paths
 */
async function renderPDFPages(pdfBuffer, pdfHash, cacheDir, opts = {}) {
  const dir = cacheDir || path.join(CACHE_ROOT, pdfHash);
  await fs.mkdir(dir, { recursive: true });

  // Cache hit detection: directory exists and contains PNG files
  const existing = await fs.readdir(dir).catch(() => []);
  const pngFiles = existing.filter(f => f.startsWith('page-') && f.endsWith('.png')).sort();
  if (pngFiles.length > 0) {
    console.log('  Cache hit: ' + pngFiles.length + ' pages already rendered at ' + dir);
    return pngFiles.map(f => path.join(dir, f));
  }

  // Render via pdftoimg-js
  // pdfToImg returns string[] of base64 DataURL strings (data:image/png;base64,...)
  const { pdfToImg } = await import('pdftoimg-js');

  console.log('  Rendering PDF pages to PNG (scale=' + RENDER_SCALE + ' ≈ ' + RENDER_DPI + ' DPI)...');

  // pdftoimg-js v2 does not expose a concurrency parameter — it renders pages
  // internally via pdfjs-dist. To control memory on 200-page ACFRs, we render
  // in chunks of RENDER_CONCURRENCY pages and write each chunk to disk before
  // continuing. This keeps no more than RENDER_CONCURRENCY decoded pages in RAM
  // at once (per research §Pitfall 6).

  // First, get page count by rendering page 1 to learn total pages
  // pdftoimg-js does not expose a page count API directly; render all at once
  // and process the resulting array. For very large PDFs, this trades memory for
  // simplicity — the typical ACFR is 150-250 pages at ~200-400KB/page PNG.
  // TODO Plan 01 performance: if OOM occurs in production, switch to chunk approach
  //   using pages: { startPage: i, endPage: i + RENDER_CONCURRENCY - 1 } per chunk.

  let dataUrls;
  try {
    dataUrls = await pdfToImg(new Uint8Array(pdfBuffer), {
      imgType: 'png',
      scale: RENDER_SCALE,
      background: 'white',
      pages: 'all',
    });
  } catch (err) {
    console.error('  pdftoimg-js render failed: ' + err.message);
    process.exit(2);
  }

  // Ensure array (pdfToImg returns string | string[] depending on pages option)
  if (!Array.isArray(dataUrls)) {
    dataUrls = [dataUrls];
  }

  // Write each PNG to disk with zero-padded 3-digit page numbers (sortable)
  const pageFiles = [];
  for (let i = 0; i < dataUrls.length; i++) {
    const pageNum = String(i + 1).padStart(3, '0');
    const filePath = path.join(dir, 'page-' + pageNum + '.png');

    // Strip data URL prefix: "data:image/png;base64," → raw base64 string
    const base64 = dataUrls[i].replace(/^data:image\/\w+;base64,/, '');
    await fs.writeFile(filePath, Buffer.from(base64, 'base64'));
    pageFiles.push(filePath);

    if (!opts.quiet) {
      process.stdout.write('\r  rendered ' + (i + 1) + '/' + dataUrls.length + ' pages');
    }
  }
  if (!opts.quiet) console.log('');

  return pageFiles;
}

// ── Extraction prompt ────────────────────────────────────────────────────────
const EXTRACTION_PROMPT_BASE = `Analyze this page from a government Annual Comprehensive Financial Report (ACFR).

First, classify this page as one of: budget_table, narrative, chart, cover, table_of_contents, notes, statistical, other.

If the page type is "budget_table", extract all budget line items you can see.
Return ONLY valid JSON with this exact structure:
{
  "page_type": "budget_table",
  "confidence": 85,
  "reason": "Clear budget comparison table with department/fund/adopted/actual columns",
  "section_heading": "Public Safety",
  "rows": [
    { "department": "Public Safety", "category": "Police Department", "approved_amount": 18500000, "actual_amount": 17832000, "fiscal_year": 2025, "fund": "General Fund" }
  ]
}

If the page is NOT a budget_table, return:
{ "page_type": "narrative", "confidence": 95, "reason": "Text-only page with no tabular budget data", "section_heading": null, "rows": [] }

Note: A 'Context: Current ACFR section is "<name>".' line may appear below. If present, use that section name as the department for any row that does not have its own department/header label.

Rules:
- confidence: 0-100, your certainty that the extracted data is accurate
- approved_amount and actual_amount: numeric dollars only (no $ or commas), null if not visible
- fiscal_year: 4-digit year from the table or document header, null if unclear
- fund: fund name if labeled, null if not shown
- section_heading: if a major ACFR section header is visible on this page (e.g. "Public Safety", "Public Works", "General Government", "Culture and Recreation"), return the heading text; otherwise return null. This is used to attribute department for budget rows on subsequent pages that lack an explicit department column.
- Extract ALL rows visible — do not summarize or aggregate
- Return ONLY the JSON object, no other text`;

/**
 * Build the per-page extraction prompt, optionally injecting the current section context
 * and/or revenue-specific guidance.
 * @param {string|null} sectionContext
 * @param {string} [datasetType] - 'revenue' triggers revenue-context injection
 * @returns {string}
 */
function buildExtractionPrompt(sectionContext, datasetType) {
  let prompt = EXTRACTION_PROMPT_BASE;

  // Revenue context injection: guide Haiku to recognize revenue tables
  // (tax collections, fees, intergovernmental transfers, etc.) and use the
  // correct column mapping (approved_amount = budgeted revenue, actual_amount = actual receipts).
  if (datasetType === 'revenue') {
    prompt = prompt.replace(
      'Extract ALL rows visible',
      'This PDF contains REVENUE data. Classify pages with revenue tables (tax collections, fees, intergovernmental, charges for services, grants, fines, etc.) as budget_table. Use "approved_amount" for budgeted revenue and "actual_amount" for actual receipts. Extract ALL rows visible'
    );
  }

  if (!sectionContext) return prompt;
  return prompt + '\n\nContext: Current ACFR section is "' + sectionContext + '". Apply as department for rows without an explicit department header.';
}

// ── Lazy Anthropic client ────────────────────────────────────────────────────
let anthropic = null;

// ── Helper: strip markdown fences from Haiku JSON output ────────────────────
/**
 * Strip optional ```json or ``` fences from Haiku text output, then JSON.parse().
 * @param {string} text
 * @returns {object}
 */
function extractJSON(text) {
  if (typeof text !== 'string') throw new Error('extractJSON: expected string, got ' + typeof text);
  const cleaned = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  return JSON.parse(cleaned);
}

// ── Helper: validate Haiku extraction result shape ───────────────────────────
const VALID_PAGE_TYPES = new Set(['budget_table', 'narrative', 'chart', 'cover', 'table_of_contents', 'notes', 'statistical', 'other']);

/**
 * Validate that Haiku returned the expected schema.
 * Returns { ok: true } or { ok: false, reason: string } — does NOT throw.
 * @param {object} obj
 * @param {number} pageNum
 * @returns {{ ok: boolean, reason?: string }}
 */
function validateExtractionResult(obj, _pageNum) {
  if (!obj || typeof obj !== 'object') return { ok: false, reason: 'Schema violation: result is not an object' };
  if (typeof obj.page_type !== 'string' || !VALID_PAGE_TYPES.has(obj.page_type))
    return { ok: false, reason: 'Schema violation: page_type invalid (' + obj.page_type + ')' };
  if (typeof obj.confidence !== 'number' || obj.confidence < 0 || obj.confidence > 100)
    return { ok: false, reason: 'Schema violation: confidence must be number 0-100' };
  if (typeof obj.reason !== 'string')
    return { ok: false, reason: 'Schema violation: reason must be a string' };
  if (!Array.isArray(obj.rows))
    return { ok: false, reason: 'Schema violation: rows must be an array' };
  if ('section_heading' in obj && obj.section_heading !== null && (typeof obj.section_heading !== 'string' || obj.section_heading.trim() === '')) {
    return { ok: false, reason: 'Schema violation: section_heading must be null or non-empty string' };
  }
  return { ok: true };
}

// ── Haiku vision call with retry/backoff ─────────────────────────────────────
/**
 * Call Claude Haiku with a PNG image (base64) and return structured extraction result.
 * Retries up to 3 times on API errors with exponential backoff (1s, 2s, 4s + jitter).
 * On 3rd failure returns null (hard error — logged by caller).
 *
 * @param {string} base64 - base64-encoded PNG
 * @param {number} pageNum
 * @param {string} prompt - extraction prompt text (built via buildExtractionPrompt)
 * @param {object} [opts]
 * @returns {Promise<{page_type: string, confidence: number, reason: string, rows: object[]}|null>}
 */
async function callHaikuWithRetry(base64, pageNum, prompt, opts = {}) {
  if (!anthropic) {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.error('Missing ANTHROPIC_API_KEY env var (Haiku vision)');
      process.exit(2);
    }
    anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
  }

  const MAX_ATTEMPTS = 3;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 8192,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64 } },
            { type: 'text', text: prompt },
          ],
        }],
      });
      if (response.stop_reason === 'max_tokens') {
        return {
          page_type: 'other',
          confidence: 0,
          reason: 'max_tokens_truncation: response truncated, JSON incomplete',
          rows: [],
        };
      }
      const text = response.content?.[0]?.text;
      if (!text) throw new Error('Haiku returned no text content');
      const parsed = extractJSON(text);
      const validated = validateExtractionResult(parsed, pageNum);
      if (!validated.ok) {
        return { page_type: 'other', confidence: 0, reason: 'malformed_haiku_output: ' + validated.reason, rows: [] };
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS) {
        const backoffMs = (2 ** (attempt - 1)) * 1000; // 1s, 2s, 4s
        const jitter = Math.floor(Math.random() * 250);
        await new Promise(r => setTimeout(r, backoffMs + jitter));
        if (!opts.quiet) console.warn('  page ' + pageNum + ' Haiku retry ' + attempt + '/' + MAX_ATTEMPTS + ': ' + err.message);
      }
    }
  }
  console.error('  page ' + pageNum + ' Haiku FAILED after ' + MAX_ATTEMPTS + ' attempts: ' + lastErr?.message);
  return null;
}

// ── Full PDF pipeline ─────────────────────────────────────────────────────────
/**
 * Full PDF → render → Haiku per-page → confidence routing → budget tree → RPC pipeline.
 *
 * @param {object} ds - data_sources row (id, name, base_url, dataset_type, fiscal_years)
 * @param {object} [opts]
 * @param {string} [opts.pdf] - override PDF URL/path (for ad-hoc --pdf mode)
 * @param {string} [opts.city] - city name for review log slug
 * @param {number} [opts.fiscalYear] - fiscal year (CLI source of truth)
 * @param {number} [opts.confidenceThreshold] - min confidence to include in DB load
 * @param {boolean} [opts.dryRun] - skip RPC + delete; print tree summary
 * @param {boolean} [opts.quiet] - suppress per-page progress output
 * @returns {Promise<{ totalPages, budgetTablePages, rowsLoaded, flaggedPages, reviewLogPath, exitCode }>}
 */
async function processPDF(ds, opts = {}) {
  const fiscalYear = parseInt(opts.fiscalYear, 10);
  if (Number.isNaN(fiscalYear)) {
    console.error('Config error: --fiscal-year required (integer)');
    process.exit(2);
  }
  const threshold = Number.isFinite(opts.confidenceThreshold) ? opts.confidenceThreshold : DEFAULT_CONFIDENCE_THRESHOLD;
  const citySlug = (ds.name || opts.city || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const reviewLogPath = path.join('logs', 'review-' + citySlug + '-' + today + '.jsonl');

  // Step 1: Render pages (cache hit if already rendered)
  const pdfInput = opts.pdf || ds.base_url;
  const pdfBuffer = await downloadOrReadPDF(pdfInput);
  const pdfHash = hashPDF(pdfBuffer);
  const cacheDir = path.join(CACHE_ROOT, pdfHash);
  const pageFiles = await renderPDFPages(pdfBuffer, pdfHash, cacheDir, { quiet: opts.quiet });
  const totalPages = pageFiles.length;
  console.log('  Processing ' + totalPages + ' pages with Haiku...');

  // Step 2: Per-page Haiku loop
  const budgetRows = [];
  const flaggedPages = [];
  let budgetTablePages = 0;
  let haikuFatal = false;
  // currentSection tracks the most-recently-seen ACFR section heading across pages,
  // so rows on continuation pages (which lack their own department header) can be
  // attributed to the correct section. Scoped per processPDF call — resets per document.
  let currentSection = null;

  for (let i = 0; i < pageFiles.length; i++) {
    const pageNum = i + 1;
    const pngBuffer = await fs.readFile(pageFiles[i]);
    const base64 = pngBuffer.toString('base64');
    const prompt = buildExtractionPrompt(currentSection, ds.dataset_type);
    const result = await callHaikuWithRetry(base64, pageNum, prompt, opts);

    if (result === null) {
      haikuFatal = true;
      if (!opts.quiet) console.log('Page ' + pageNum + '/' + totalPages + ' — HAIKU FAIL');
      continue;
    }

    if (!opts.quiet) {
      console.log('Page ' + pageNum + '/' + totalPages + ' — ' + result.page_type + ' — ' + result.confidence + '% confidence — ' + result.rows.length + ' rows extracted');
    }

    // Update section context from this page's section_heading (before page_type check,
    // so even non-budget pages that carry a heading advance the context forward)
    if (result && result.section_heading) {
      currentSection = result.section_heading;
    }

    if (result.page_type !== 'budget_table') continue; // silently skip non-budget pages
    budgetTablePages++;

    if (result.confidence < threshold) {
      flaggedPages.push({
        page_number: pageNum,
        confidence: result.confidence,
        reason: result.reason || '(no reason given)',
        extracted_data_attempt: result.rows,
      });
      continue;
    }

    // Confident budget_table — override fiscal_year with CLI value (source of truth)
    // Apply currentSection fallback for rows lacking an explicit department
    for (const row of result.rows) {
      if (!row.department && currentSection) {
        row.department = currentSection;
      }
      budgetRows.push({ ...row, fiscal_year: fiscalYear });
    }
  }

  // Step 3: Write review log if any flagged pages
  if (flaggedPages.length > 0) {
    await fs.mkdir('logs', { recursive: true });
    const lines = flaggedPages.map(p => JSON.stringify(p)).join('\n') + '\n';
    await fs.writeFile(reviewLogPath, lines);
    console.log('  Flagged ' + flaggedPages.length + ' pages — review log: ' + reviewLogPath);
  }

  // Step 4: Build budget tree (compact-key shape: n, a, c, i — same as bulkLoadBudget.js)
  const tree = new Map();
  let total = 0;
  for (const row of budgetRows) {
    const approved = Number(row.approved_amount) || 0;
    const actual = row.actual_amount != null ? Number(row.actual_amount) : null;
    if (approved === 0 && (actual === null || actual === 0)) continue;
    const cat = row.department || 'Unknown';
    const sub = row.category || 'General';
    if (!tree.has(cat)) tree.set(cat, new Map());
    if (!tree.get(cat).has(sub)) tree.get(cat).set(sub, []);
    // ⚠ a -> actual_amount, aa -> approved_amount (see scripts/buildBudgetTree.mjs).
    tree.get(cat).get(sub).push({ d: sub, a: actual, aa: approved, f: row.fund || null, e: null });
    total += approved;
  }
  const jsonTree = [];
  for (const [catName, subs] of tree) {
    let catTotal = 0;
    const children = [];
    for (const [subName, items] of subs) {
      const subTotal = items.reduce((s, i) => s + i.a, 0);
      catTotal += subTotal;
      children.push({ n: subName, a: subTotal, i: items });
    }
    children.sort((a, b) => b.a - a.a);
    jsonTree.push({ n: catName, a: catTotal, c: children });
  }
  jsonTree.sort((a, b) => b.a - a.a);

  // Step 5: Dry-run early exit
  if (opts.dryRun) {
    console.log('  (dry run — skipping RPC and DB delete)');
    console.log('  tree summary: ' + jsonTree.length + ' departments, total $' + Math.round(total).toLocaleString());
    for (const dept of jsonTree.slice(0, 3)) {
      console.log('    ' + dept.n + ': $' + Math.round(dept.a).toLocaleString() + ' (' + dept.c.length + ' categories)');
    }
    const exitCode = haikuFatal ? 2 : (flaggedPages.length > 0 ? 1 : 0);
    return { totalPages, budgetTablePages, rowsLoaded: 0, flaggedPages: flaggedPages.length, reviewLogPath: flaggedPages.length > 0 ? reviewLogPath : null, exitCode };
  }

  // Step 6: Truncate-and-reload
  const { error: delErr } = await supabase.schema('treasury').from('budgets').delete().eq('data_source_id', ds.id).eq('fiscal_year', fiscalYear);
  if (delErr) { console.error('  truncate failed: ' + delErr.message); process.exit(2); }
  console.log('  cleared existing budget rows for FY' + fiscalYear);

  // Step 7: RPC load
  const { data, error } = await supabase.rpc('treasury_sync_budget_tree', {
    p_data_source_id: ds.id,
    p_fiscal_year: fiscalYear,
    p_dataset_type: ds.dataset_type || 'operating',
    p_total: total,
    p_tree: jsonTree,
    p_row_count: budgetRows.length,
    p_triggered_by: 'bulk_load',
  });
  if (error) { console.error('  RPC error: ' + error.message); process.exit(2); }
  // RPC may return { error, rows_inserted } or just rows_inserted — check both
  if (data?.error) { console.error('  RPC returned error: ' + data.error); process.exit(2); }
  const rowsLoaded = data?.rows_inserted || 0;
  console.log('  inserted ' + rowsLoaded + ' line items');

  const exitCode = haikuFatal ? 2 : (flaggedPages.length > 0 ? 1 : 0);
  return { totalPages, budgetTablePages, rowsLoaded, flaggedPages: flaggedPages.length, reviewLogPath: flaggedPages.length > 0 ? reviewLogPath : null, exitCode };
}

// ── CLI entry point ───────────────────────────────────────────────────────────
async function main() {
  const { values } = parseArgs({
    options: {
      source: { type: 'string', short: 's' },
      pdf: { type: 'string' },
      city: { type: 'string' },
      'fiscal-year': { type: 'string' },
      list: { type: 'boolean', short: 'l' },
      'dry-run': { type: 'boolean' },
      'render-only': { type: 'boolean' },
      quiet: { type: 'boolean', short: 'q' },
      'confidence-threshold': { type: 'string' },
    },
    strict: false,
  });

  // ── --render-only: download + render to cache, no Haiku, no DB ─────────────
  if (values['render-only']) {
    if (!values.pdf) {
      console.error('--render-only requires --pdf <url-or-path>');
      process.exit(2);
    }
    console.log('PDF render-only mode');
    const buf = await downloadOrReadPDF(values.pdf);
    const hash = hashPDF(buf);
    const dir = path.join(CACHE_ROOT, hash);
    const pages = await renderPDFPages(buf, hash, dir, { quiet: values.quiet });
    console.log('Rendered ' + pages.length + ' pages to ' + dir + ' (PDF hash: ' + hash + ')');
    process.exit(0);
  }

  // ── --list: show available PDF data sources ─────────────────────────────────
  if (values.list) {
    const { data: sources, error } = await listAllSourcesResult(supabase);
    if (error) { console.error('Failed to list sources: ' + error.message); process.exit(2); }
    const pdfSources = (sources || []).filter(s => s.api_type === 'pdf_download');
    if (pdfSources.length === 0) {
      console.log('No PDF data sources configured. Run seedPDFDataSources.js first.');
    } else {
      console.log('\nAvailable PDF data sources:\n');
      for (const s of pdfSources) {
        const fy = Array.isArray(s.fiscal_years) ? s.fiscal_years[0] : (s.fiscal_year || '?');
        console.log('  ' + s.name + ' (' + s.dataset_type + ', FY' + fy + ')');
      }
    }
    // Allow background async handles (Anthropic SDK, Supabase WS) to settle before
    // calling process.exit — prevents Windows libuv UV_HANDLE_CLOSING assertion
    // that manifests on Node 24 + win32 when both SDKs are imported at module level.
    await new Promise(r => setTimeout(r, 50));
    process.exit(0);
  }

  // ── Resolve data source and fiscal year ────────────────────────────────────
  let ds;

  if (values.source) {
    // Path A: --source lookup from data_sources
    const { data: sources, error } = await listAllSourcesResult(supabase);
    if (error) { console.error('Failed to list sources: ' + error.message); process.exit(2); }
    const matches = (sources || []).filter(s =>
      s.api_type === 'pdf_download' &&
      s.name.toLowerCase().includes(values.source.toLowerCase())
    );
    if (matches.length === 0) {
      console.log('No matching PDF sources found. Use --list to see available sources.');
      process.exit(2);
    }
    if (matches.length > 1) {
      console.log('Ambiguous --source "' + values.source + '" matches multiple sources:');
      for (const m of matches) console.log('  ' + m.name);
      process.exit(2);
    }
    const { data: fullDs, error: cfgErr } = await supabase.rpc('treasury_get_data_source_config', {
      p_data_source_id: matches[0].id,
    });
    if (cfgErr || !fullDs) {
      console.error('Config not found for ' + matches[0].name + (cfgErr ? ': ' + cfgErr.message : ''));
      process.exit(2);
    }
    ds = fullDs;
  } else if (values.pdf) {
    // Path B: ad-hoc --pdf mode (dry-run only until Plan 03 seeder runs)
    if (!values['dry-run']) {
      console.error('Ad-hoc --pdf invocation requires --dry-run (add data_sources row via seedPDFDataSources.js for live load)');
      process.exit(2);
    }
    ds = {
      id: null,
      name: (values.city || 'Unknown') + ' ACFR FY' + (values['fiscal-year'] || '?'),
      base_url: values.pdf,
      dataset_type: 'operating',
      fiscal_years: [parseInt(values['fiscal-year'] || '2025', 10)],
    };
  } else {
    console.error('Usage: --source <name> | --pdf <url> --city <name> --fiscal-year <year> [--dry-run]');
    process.exit(2);
  }

  // Resolve fiscal year
  const rawFY = values['fiscal-year'] || (Array.isArray(ds.fiscal_years) ? String(ds.fiscal_years[0]) : null);
  if (!rawFY) {
    console.error('Config error: --fiscal-year required (or set in data_sources.fiscal_years)');
    process.exit(2);
  }
  const fiscalYear = parseInt(rawFY, 10);

  // Resolve confidence threshold
  const rawThreshold = values['confidence-threshold'];
  const confidenceThreshold = rawThreshold ? parseInt(rawThreshold, 10) : DEFAULT_CONFIDENCE_THRESHOLD;
  if (Number.isNaN(confidenceThreshold) || confidenceThreshold < 0 || confidenceThreshold > 100) {
    console.error('Config error: --confidence-threshold must be 0-100');
    process.exit(2);
  }

  // Run pipeline
  const result = await processPDF(ds, {
    pdf: values.pdf,
    city: values.city,
    fiscalYear,
    confidenceThreshold,
    dryRun: values['dry-run'],
    quiet: values.quiet,
  });

  // End-of-run summary (always printed)
  console.log('');
  console.log('=== Summary ===');
  console.log('  Source:           ' + ds.name);
  console.log('  Pages processed:  ' + result.totalPages);
  console.log('  Budget tables:    ' + result.budgetTablePages);
  console.log('  Rows loaded:      ' + (values['dry-run'] ? '0 (dry run)' : result.rowsLoaded));
  console.log('  Pages flagged:    ' + result.flaggedPages);
  if (result.reviewLogPath) {
    console.log('  Review log:       ' + result.reviewLogPath);
  }
  console.log('  Exit code:        ' + result.exitCode);
  process.exit(result.exitCode);
}

// ⛔ ENTRY-POINT GUARD. A bare call here runs on `import`, not only on
// `node <file>` — which is how a "does it import cleanly?" check once ran a
// full loader against production. Keep the call inside it.
const isMain = process.argv[1] && import.meta.filename === process.argv[1];
if (isMain) main().catch(err => { console.error('Fatal:', err); process.exit(2); });

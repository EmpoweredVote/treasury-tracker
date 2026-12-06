/**
 * ⭐⭐ READING A SCANNED COUNTY AUDIT, AND NOTHING ELSE.
 *
 * ⛔⛔ NOTHING HERE IS PUBLISHED. This module turns page images into text so
 * that `readAuditPdf` can be MEASURED against the APA's FY2011 answers; it is
 * not wired into the corpus sweep and no figure in the published set comes
 * through it. `SCAN` documents are still refused. Promoting any of this to a
 * source of published figures is a decision, not a consequence of the code
 * existing — see `PUBLISHED_SCOPE` in `neAuditStatement.mjs`.
 *
 * ⚠ Tesseract and poppler are LOCAL and FREE. No API, no spend.
 *
 * ── ⭐ `-c preserve_interword_spaces=1` IS LOAD-BEARING ───────────────────
 *
 * Without it tesseract collapses the gaps between columns. Every
 * position-based rule in the reader then fails, and `damagedFigureShare`
 * reads 100% — so every scan would carry a false
 * `FIGURES_READ_FROM_DAMAGED_TEXT`. With it, the column geometry these
 * right-aligned statements depend on survives, and damage on the eight
 * readings measured so far is 0% on every one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

const TESSERACT_HINTS = [
  'C:/Program Files/Tesseract-OCR/tesseract.exe',
  '/usr/bin/tesseract',
  '/usr/local/bin/tesseract',
];

const PDFTOPPM_HINTS = [
  'C:/Users/Chris/AppData/Local/Microsoft/WinGet/Packages/oschwartz10612.Poppler_Microsoft.Winget.Source_8wekyb3d8bbwe/poppler-25.07.0/Library/bin/pdftoppm.exe',
  '/usr/bin/pdftoppm',
  '/usr/local/bin/pdftoppm',
];

/** @returns the binary's path, or null — never a throw, so a caller can SAY it is missing. */
export function resolveBin(hints, envKey, { env = process.env, exists = fs.existsSync } = {}) {
  if (env[envKey] && exists(env[envKey])) return env[envKey];
  for (const h of hints) if (exists(h)) return h;
  return null;
}

export const resolveTesseract = (o) => resolveBin(TESSERACT_HINTS, 'NE_TESSERACT', o);
export const resolvePdfToPpm = (o) => resolveBin(PDFTOPPM_HINTS, 'NE_PDFTOPPM', o);

/**
 * ⭐⭐ IS THIS PAGE'S TEXT PROSE, OR IS IT NOISE?
 *
 * The share of non-blank lines carrying a real word — four letters or more.
 * A page of a county audit is mostly words; a page the OCR could not read at
 * all is mostly punctuation and stray capitals.
 */
export function wordLineShare(text) {
  const lines = String(text ?? '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return null;
  return lines.filter((l) => /[A-Za-z]{4,}/.test(l)).length / lines.length;
}

/**
 * ⚠⚠ MEASURED over all 463 cached pages of the FY2011 scan sample, the share
 * above is sharply BIMODAL:
 *
 *     the 10 known SIDEWAYS pages    5% … 23%
 *     the 11 known upright pages    80% … 100%
 *
 * Nothing at all lands between them. The cut sits 27 points above the worst
 * sideways page and 30 below the best upright one, near the middle of a
 * 58-point empty band.
 *
 * ⭐ And it only decides whether to LOOK. What is KEPT is decided by
 * `betterOf`, which compares the two readings — so a misfiring orientation
 * detector cannot make a page worse than leaving it alone.
 */
export const ROTATED_WORD_SHARE = 0.50;

/** `Rotate: 90` out of `tesseract --psm 0`, or 0 when it says nothing useful. */
export function parseOsdRotation(osdText) {
  const n = Number(String(osdText ?? '').match(/^Rotate:\s*(\d+)/m)?.[1] ?? 0);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
}

/**
 * ⭐⭐ KEEP THE TURNED PAGE ONLY IF IT IS ACTUALLY BETTER.
 *
 * ⚠ This is the guard that lets the threshold above be a cheap trigger rather
 * than a verdict. A page is only ever replaced by one that reads MORE like
 * prose than it did, so the worst case of a wrong rotation is wasted CPU.
 */
export function betterOf(original, turned) {
  return (wordLineShare(turned) ?? 0) > (wordLineShare(original) ?? 0) ? turned : original;
}

const ROTATE_PY = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, '')), 'neAuditOcrRotate.py');

/**
 * OCR one rendered page, turning it upright first where it needs it.
 *
 * ⚠⚠ ROTATE THE IMAGE, THEN `--psm 6` — NOT `--psm 1`. psm 1 turns the page
 * by itself, but it also re-segments and REORDERS the blocks: on Perkins
 * County it emitted the `RECEIPTS` body BEFORE the title, which breaks "the
 * title is the first few lines" that `findStatementPages` rests on. Rotating
 * the image keeps the one mode whose column spacing the reader depends on.
 */
export async function ocrImage(png, { tesseract, python = 'py', dir = path.dirname(png) } = {}) {
  const bin = tesseract ?? resolveTesseract();
  if (!bin) throw new Error('tesseract not found');
  const read = async (file) => (await run(bin,
    [file, 'stdout', '--psm', '6', '-c', 'preserve_interword_spaces=1'],
    { maxBuffer: 1 << 28 })).stdout;

  const upright = await read(png);
  if ((wordLineShare(upright) ?? 1) >= ROTATED_WORD_SHARE) return { text: upright, rotated: 0 };

  // ⭐ Tesseract's own orientation detector, asked only about a page that
  // already looks unreadable.
  let deg = 0;
  try {
    const osd = await run(bin, [png, 'stdout', '--psm', '0'], { maxBuffer: 1 << 24 });
    deg = parseOsdRotation(osd.stdout);
  } catch {
    // ⚠ OSD DECLINES ON A NEARLY EMPTY PAGE, and that is an answer rather
    // than an error: there is nothing on it to stand upright.
    return { text: upright, rotated: 0 };
  }
  if (!deg) return { text: upright, rotated: 0 };

  const turnedPath = path.join(dir, `turned-${path.basename(png)}`);
  try {
    await run(python, ['-3', '-I', ROTATE_PY, png, turnedPath, String(deg)], { maxBuffer: 1 << 24 });
    const turned = await read(turnedPath);
    const kept = betterOf(upright, turned);
    return { text: kept, rotated: kept === turned ? deg : 0 };
  } catch {
    return { text: upright, rotated: 0 };      // no python/PIL — say so by doing nothing
  } finally {
    fs.rmSync(turnedPath, { force: true });
  }
}

/**
 * OCR a page range of one PDF and return the pages joined by form feeds, in
 * the shape `splitPages` expects.
 *
 * ⭐ THE CACHE IS PER PAGE, NOT PER DOCUMENT. OCR is the expensive step and
 * the page RANGE is the thing most likely to be revised, so widening a sweep
 * must cost only the pages it adds. Re-OCR'ing 468 pages to answer one
 * question cost 25 minutes that a cache would have made free.
 */
export async function ocrPdfPages(pdfPath, {
  first = 5, last = 20, cacheDir = null, pdftoppm, tesseract, python = 'py', dpi = 300 } = {}) {
  const ppm = pdftoppm ?? resolvePdfToPpm();
  if (!ppm) throw new Error('pdftoppm not found');

  const cdir = cacheDir ? path.join(cacheDir, path.basename(pdfPath, '.pdf')) : null;
  if (cdir) fs.mkdirSync(cdir, { recursive: true });
  const cfile = (n) => (cdir ? path.join(cdir, `p${String(n).padStart(3, '0')}.txt`) : null);

  const byPage = new Map();
  const missing = [];
  for (let n = first; n <= last; n++) {
    const f = cfile(n);
    if (!f || !fs.existsSync(f)) { missing.push(n); continue; }
    byPage.set(n, fs.readFileSync(f, 'utf8'));
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neocr-'));
  try {
    for (const n of missing) {
      // ⚠ A page number past the end of the document is a NORMAL outcome of
      // sweeping a fixed range, not a failure of the document. pdftoppm exits
      // non-zero for it, and letting that throw lost Pierce County — 26 pages,
      // swept to 30 — AFTER it had already been read correctly.
      let png = null;
      try {
        await run(ppm, ['-r', String(dpi), '-gray', '-png', '-f', String(n), '-l', String(n),
          pdfPath, path.join(dir, 'p')], { maxBuffer: 1 << 28 });
        png = fs.readdirSync(dir).find((f) => /^p-?\d+\.png$/.test(f));
      } catch { png = null; }
      if (!png) { if (cfile(n)) fs.writeFileSync(cfile(n), ''); byPage.set(n, ''); continue; }

      const src = path.join(dir, png);
      const { text } = await ocrImage(src, { tesseract, python, dir });
      if (cfile(n)) fs.writeFileSync(cfile(n), text);
      fs.rmSync(src, { force: true });
      byPage.set(n, text);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return assemblePages(byPage);
}

/**
 * ⚠⚠ PAD THE PAGES BEFORE `first` SO AN INDEX STILL MEANS A PAGE NUMBER.
 *
 * The series page-movement check and every "this county files on page 9" fact
 * in this project depend on that, and an off-by-four would be invisible in a
 * figure that happened to be right.
 */
export function assemblePages(byPage) {
  if (!byPage.size) return '';
  const maxPage = Math.max(...byPage.keys());
  const pages = [];
  for (let i = 1; i <= maxPage; i++) pages.push(byPage.get(i) ?? '');
  return pages.join('\f');
}

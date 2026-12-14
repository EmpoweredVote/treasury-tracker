#!/usr/bin/env python3
"""
OCR the Nebraska APA filings that have no usable text layer.

A filing under 400 characters per page is `status: 'SCAN'` in the censuses —
no text layer worth reading. This script gives those documents a text layer of
OUR OWN making, so the existing reader can be pointed at them unchanged.

── WHY IT WRITES A SEARCHABLE PDF AND NOT A .txt ──────────────────────────

The reader does not read text, it reads LAYOUT: right-aligned figures, the
column a total sits in, the caption stack above it. `pdftotext -layout`
reconstructs that from glyph coordinates, and Tesseract can write exactly the
same thing — an invisible text layer over the page image. So this script
emits a PDF, and every downstream step (both extractors, the second-reader
check, the sweep, the loader) runs byte-for-byte as it already does.

Emitting .txt instead would quietly kill the second-reader check, which
compares two INDEPENDENT extractors over the same PDF.

── ⛔⛔ ORIENTATION IS THE TRAP, AND Tesseract's OWN DETECTOR WALKS INTO IT ──

These audits scan the governmental-funds statement SIDEWAYS on a portrait
page. Get the rotation wrong and OCR does not fail — it returns confident
gibberish (`WSWUdIe}s SIU} JO Led jeiHayu!`), which is a text layer that reads
as a document with no statement in it rather than as an error.

Tesseract's own OSD (`--psm 0`) CANNOT BE TRUSTED HERE. Measured on Loup
County FY2012 page 10, it answers `Rotate: 90` at 200dpi and `Rotate: 270` at
100dpi — the same page, two different answers, and the low-resolution one is
wrong. It also costs about as much as a full OCR pass, so it buys nothing.

What IS reliable is Tesseract's own mean word confidence, which collapses when
the page is read the wrong way up. Same page, four rotations:

    0°  46.9      90° 84.5      180° 48.0      270° 50.9

and on pages that really are upright it sits at 90-95 at 0°. So this script
OCRs at 0°, and only when confidence falls below ACCEPT_CONFIDENCE does it pay
for the other three. Upright pages — the majority — cost one pass.

⚠ The confidence comes from the SAME run that writes the page PDF: Tesseract
takes `tsv pdf` together, so choosing a rotation is free once the pass is done.

Usage:
  py -3 -I scripts/ocrNeScans.py --census scripts/data/neAuditFy2012Readings.json \
      --pdf-dir ne-apa-pdf --out-dir "I:/Empowered Vote/Treasury Tracker/ne-apa-ocr" \
      --workers 6 [--window 25] [--limit N]

⚠ WRITE THE OUTPUT TO I:. One OCR'd page costs ~300 KB and the 283 county
documents came to 2.6 GB; the municipal pile is twelve times larger. C: has
been as low as 2.9 GB free on this machine, so the output and the per-page
temporary files both belong on the big disk. The temp directory is opened
beside the OUTPUT for exactly that reason, not beside the source.

⭐ It is RESUMABLE and idempotent: a document whose output already exists is
skipped, so a run that dies at hour three resumes where it stopped. Measured
twice over: the county pass was stopped by the harness at 130/283 and again at
241/283, and resumed both times with no truncated output and no lost work.

── HOW MANY WORKERS ───────────────────────────────────────────────────────
MEASURED, not estimated: two workers peak at 449 MB total — about 225 MB each,
Tesseract dominating. An earlier GUESS of 300-600 MB per worker was roughly
double the truth and should not be repeated. On a 16 GB machine 4 workers is
comfortable; 6 is fine when little else is running.

── WHAT THE COUNTY PASS YIELDED (283 scans, 2026-12-12) ───────────────────
    122  43.1%  OK                 94  33.2%  UNCORROBORATED
     35  12.4%  NO_STATEMENT       29  10.2%  NO_TOTALS
      3   1.1%  GAAP_BASIS

⭐⭐ AND THE CHECK THAT MATTERS: of 432 figures recovered, 382 cross-foot
against their own column parts, 43 do not — and every one of the 43 was
already UNCORROBORATED. ZERO figures the reader called OK failed the
cross-foot. See `ocrCrossFoot` in the session notes; Phelps County FY2013
printed total disbursements of 10,268,751 and OCR read 40,268,751, a single
digit, silently wrong, and a plausible enough number that nothing else
blinked. The cross-foot caught it. The balance chain caught it independently.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor, as_completed

import cv2
import fitz  # PyMuPDF
import numpy as np
from PIL import Image

TESSERACT = os.environ.get(
    'TESSERACT_EXE', r'C:\Program Files\Tesseract-OCR\tesseract.exe')

# Render resolution. 200dpi is what the confidence figures above were measured
# at; 100dpi measurably degrades orientation choice.
DPI = 200

# Below this mean word confidence, the page is re-read at the other three
# rotations. Measured separation is wide — upright pages score 90-95, a page
# read the wrong way up scores 42-51 — so this sits in open space.
ACCEPT_CONFIDENCE = 70.0

# Rotations tried, in order, as PIL `rotate` arguments (counter-clockwise
# degrees). -90 is a 90° CLOCKWISE turn, which is what an upright reading of
# these sideways statements needs.
ROTATIONS = [0, -90, 90, 180]

# ⭐⭐ THE PROVENANCE MARKER, STAMPED INTO EVERY PDF THIS SCRIPT WRITES.
#
# The reader's existing `READ_FROM_A_SCAN` flag says the page was a raster
# image. It does NOT say who turned that image into text. The APA publishes
# plenty of scans it OCR'd itself; these are scans WE OCR'd, and a reader
# weighing the figure deserves to know which chain it came down — ours is the
# weaker one.
#
# ⚠ IT TRAVELS WITH THE FILE, not with the directory. Detecting "our OCR" by
# looking at the path would be wrong the moment a file is copied, and these
# files are on a removable drive.
#
# ⚠ ASCII ONLY, and one distinctive token. `pdfinfo` output is what the reader
# greps, and a token that cannot collide with a real publisher's name is worth
# more than a readable sentence.
OCR_MARKER = ('TreasuryTrackerOCR/1 (local Tesseract; '
              'text layer not from the publisher)')


def deskew(pil_image):
    """Straighten a scan that was fed through the scanner a degree or two off.

    ⭐ THIS IS NOT COSMETIC. `pdftotext -layout` decides which words share a
    ROW from their vertical position. A 1° skew over a 2,200px page drifts the
    left edge ~38px against the right — more than a line height — so a row's
    LABEL lands on one text line and its FIGURES on another, and a reader
    looking for `Total receipts` followed by money finds a label with no money
    after it. Measured on Loup County FY2012 p11: 0.83° off, and the title
    `STATEMENT OF CASH RECEIPTS, DISBURSEMENTS, AND CHANGES IN CASH BASIS FUND
    BALANCES` was being interleaved with the county name until it was removed.

    The angle is found by projection profile: rotate the thresholded ink, sum
    each row, and take the angle whose row-sums change most sharply from line
    to line — which is the angle at which text lines are straightest.
    """
    gray = np.array(pil_image.convert('L'))
    small = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    ink = cv2.threshold(small, 0, 255,
                        cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)[1]
    centre = (ink.shape[1] / 2, ink.shape[0] / 2)

    def sharpness(angle):
        rot = cv2.warpAffine(
            ink, cv2.getRotationMatrix2D(centre, angle, 1.0),
            (ink.shape[1], ink.shape[0]), flags=cv2.INTER_NEAREST)
        profile = rot.sum(axis=1).astype(np.float64)
        return float(((profile[1:] - profile[:-1]) ** 2).sum())

    coarse = max(np.arange(-3.0, 3.01, 0.25), key=sharpness)
    angle = max(np.arange(coarse - 0.3, coarse + 0.301, 0.02), key=sharpness)
    if abs(angle) < 0.05:
        return pil_image, 0.0
    full = np.array(pil_image.convert('L'))
    straight = cv2.warpAffine(
        full, cv2.getRotationMatrix2D(
            (full.shape[1] / 2, full.shape[0] / 2), float(angle), 1.0),
        (full.shape[1], full.shape[0]),
        flags=cv2.INTER_CUBIC, borderValue=255)
    return Image.fromarray(straight), round(float(angle), 2)


def mean_confidence(tsv_path):
    """Tesseract's own mean word confidence for a page, 0 when it read nothing."""
    total, count = 0.0, 0
    try:
        with open(tsv_path, 'r', encoding='utf-8', errors='replace') as fh:
            next(fh, None)  # header
            for line in fh:
                parts = line.rstrip('\n').split('\t')
                if len(parts) < 12:
                    continue
                text = parts[11].strip()
                try:
                    conf = float(parts[10])
                except ValueError:
                    continue
                if text and conf > 0:
                    total += conf
                    count += 1
    except OSError:
        return 0.0
    return (total / count) if count else 0.0


def ocr_page(png_path, work_dir, page_no):
    """OCR one page image, choosing the rotation its own confidence endorses.

    Returns (pdf_path, confidence, rotation) for the best reading found.
    """
    best = None
    base_img = Image.open(png_path)
    for rot in ROTATIONS:
        img = base_img if rot == 0 else base_img.rotate(rot, expand=True)
        # ⚠ Deskew INSIDE the rotation loop, not before it: the skew that
        # matters is the one left over once the page is the right way up.
        img, _angle = deskew(img)
        rot_png = os.path.join(work_dir, f'p{page_no}_{rot}.png')
        img.save(rot_png)
        stem = os.path.join(work_dir, f'p{page_no}_{rot}')
        try:
            subprocess.run(
                [TESSERACT, rot_png, stem, '--psm', '6', 'tsv', 'pdf'],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (subprocess.CalledProcessError, OSError):
            continue
        conf = mean_confidence(stem + '.tsv')
        if best is None or conf > best[1]:
            best = (stem + '.pdf', conf, rot)
        # ⭐ The whole point of the threshold: an upright page stops here and
        # never pays for the other three rotations.
        if conf >= ACCEPT_CONFIDENCE:
            break
    return best


def ocr_document(args_tuple):
    """OCR one PDF into a searchable PDF. Returns a result dict."""
    src, dst, window = args_tuple
    name = os.path.basename(src)
    if os.path.exists(dst):
        return {'file': name, 'status': 'SKIPPED_EXISTS'}
    try:
        doc = fitz.open(src)
    except Exception as err:  # noqa: BLE001 - a corrupt PDF must not kill the run
        return {'file': name, 'status': 'UNREADABLE', 'error': str(err)[:160]}

    n_pages = doc.page_count
    last = n_pages if window <= 0 else min(window, n_pages)
    out = fitz.open()
    confs, rotated = [], 0
    with tempfile.TemporaryDirectory(dir=os.path.dirname(dst)) as work:
        for i in range(last):
            png = os.path.join(work, f'r{i}.png')
            try:
                doc[i].get_pixmap(dpi=DPI, colorspace=fitz.csGRAY).save(png)
            except Exception:  # noqa: BLE001
                continue
            best = ocr_page(png, work, i)
            if best is None:
                continue
            pdf_path, conf, rot = best
            confs.append(conf)
            if rot != 0:
                rotated += 1
            try:
                with fitz.open(pdf_path) as page_pdf:
                    out.insert_pdf(page_pdf)
            except Exception:  # noqa: BLE001
                continue
        # ⚠ Stamp BEFORE saving. This is the only record that the text in this
        # file is ours rather than the publisher's, and a figure read from an
        # unstamped file would be published as though the APA had produced the
        # characters.
        out.set_metadata({'producer': OCR_MARKER, 'creator': OCR_MARKER,
                          'keywords': OCR_MARKER})
        tmp_dst = dst + '.partial'
        out.save(tmp_dst)
        out.close()
        doc.close()
    # ⚠ Rename only once the whole document is written, so an interrupted run
    # never leaves a TRUNCATED pdf that the resume logic would then skip.
    os.replace(tmp_dst, dst)
    return {
        'file': name, 'status': 'OK', 'pages': last, 'of_pages': n_pages,
        'rotated': rotated,
        'meanConfidence': round(sum(confs) / len(confs), 1) if confs else 0.0,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--census', required=True)
    ap.add_argument('--pdf-dir', required=True)
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--window', type=int, default=25,
                    help='OCR only the first N pages (0 = all). The statement '
                         'sits at or before page 25 in 99%% of readable filings.')
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--status', default='SCAN')
    ap.add_argument('--report', default='')
    opts = ap.parse_args()

    with open(opts.census, 'r', encoding='utf-8') as fh:
        rows = json.load(fh)['rows']
    targets = [r for r in rows if r.get('status') == opts.status and r.get('file')]
    if opts.limit:
        targets = targets[:opts.limit]
    os.makedirs(opts.out_dir, exist_ok=True)

    jobs = []
    for r in targets:
        src = os.path.join(opts.pdf_dir, r['file'])
        if not os.path.exists(src):
            continue
        jobs.append((src, os.path.join(opts.out_dir, r['file']), opts.window))

    print(f'OCR {len(jobs)} {opts.status} document(s) -> {opts.out_dir}')
    print(f'  window={opts.window or "all"} pages · {opts.workers} worker(s) · '
          f'{DPI}dpi · accept>={ACCEPT_CONFIDENCE}')
    sys.stdout.flush()

    results, done = [], 0
    with ProcessPoolExecutor(max_workers=opts.workers) as pool:
        futures = {pool.submit(ocr_document, j): j for j in jobs}
        for fut in as_completed(futures):
            results.append(fut.result())
            done += 1
            if done % 10 == 0 or done == len(jobs):
                print(f'  ...{done}/{len(jobs)}', flush=True)

    by_status = {}
    for r in results:
        by_status[r['status']] = by_status.get(r['status'], 0) + 1
    ok = [r for r in results if r['status'] == 'OK']
    print('\nstatus:', json.dumps(by_status, indent=1))
    if ok:
        print(f'pages OCR\'d: {sum(r["pages"] for r in ok):,}')
        print(f'pages needing rotation: {sum(r["rotated"] for r in ok):,}')
        print('mean confidence: '
              f'{sum(r["meanConfidence"] for r in ok) / len(ok):.1f}')
    if opts.report:
        with open(opts.report, 'w', encoding='utf-8') as fh:
            json.dump({'results': results}, fh, indent=1)
        print(f'wrote {opts.report}')


if __name__ == '__main__':
    main()

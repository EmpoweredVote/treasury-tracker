"""Rotate a PNG clockwise by N degrees.

Tesseract's OSD reports `Rotate: N` meaning "turn the image N degrees
CLOCKWISE to stand it upright".

For an exact quarter turn this uses transpose(), which MOVES the pixels and
does not interpolate between them. rotate() runs an affine transform and
resamples, and these pages are already an upsample of a 200ppi scan — a second
resampling softens the small digits that the figures are made of. Only a
non-quarter angle, which OSD does not produce, falls through to rotate().
"""
import sys
from PIL import Image

src, dst, deg = sys.argv[1], sys.argv[2], int(sys.argv[3]) % 360
im = Image.open(src)
exact = {90: Image.Transpose.ROTATE_270,    # PIL names turns COUNTER-clockwise
         180: Image.Transpose.ROTATE_180,
         270: Image.Transpose.ROTATE_90}
im = im.transpose(exact[deg]) if deg in exact else im.rotate(-deg, expand=True)
im.save(dst)

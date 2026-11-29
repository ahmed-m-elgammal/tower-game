#!/usr/bin/env python3
"""Process raw sumi-e artgen PNGs into game sprites: white->alpha, trim, resize.

Same recipe as the original process_sumi_assets.py (Session 2 art pass):
soft white-threshold alpha so watercolor washes keep their paper feel.
"""

import os
import sys

from PIL import Image

RAW = os.path.join(os.path.dirname(__file__), "..", "artgen", "raw")
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "env")

# name -> (max_height_px, white_threshold, chroma_tol)
JOBS = {
    "prop-lantern.png": (384, 235, 28),
    "prop-banner.png": (512, 235, 28),
    "prop-pine.png": (448, 228, 40),
}


def white_to_alpha(im: Image.Image, threshold: int, chroma_tol: int = 28) -> Image.Image:
    """Corner-sampled background removal: anything close to the corner color
    (slightly tinted off-white backgrounds) becomes transparent with a soft
    halo ramp so watercolor edges keep their painterly feel."""
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    corners = [px[0, 0][:3], px[w - 1, 0][:3], px[0, h - 1][:3], px[w - 1, h - 1][:3]]
    br = tuple(sum(c[i] for c in corners) // 4 for i in range(3))
    NEAR = 14.0
    FAR = 52.0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            d = ((r - br[0]) ** 2 + (g - br[1]) ** 2 + (b - br[2]) ** 2) ** 0.5
            if d <= NEAR:
                px[x, y] = (r, g, b, 0)
            elif d < FAR:
                t = (d - NEAR) / (FAR - NEAR)
                px[x, y] = (r, g, b, int(255 * t ** 0.8))
    return im


def trim(im: Image.Image, pad: int = 6) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(im.width, r + pad)
    b = min(im.height, b + pad)
    return im.crop((l, t, r, b))


def main() -> None:
    for name, (max_h, thr, ctol) in JOBS.items():
        src = os.path.join(RAW, name)
        if not os.path.exists(src):
            print(f"[skip] {name} missing")
            continue
        im = Image.open(src)
        im = white_to_alpha(im, thr, ctol)
        im = trim(im)
        if im.height > max_h:
            w = round(im.width * max_h / im.height)
            im = im.resize((w, max_h), Image.LANCZOS)
        dst = os.path.join(OUT, name)
        im.save(dst)
        print(f"[ok] {name}: {im.size} -> {dst}")


if __name__ == "__main__":
    sys.exit(main())

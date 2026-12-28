"""
Makes public/models/forest/{turf,mud,stone}.webp, what the ground is made of, from the textures credited in
public/models/CREDITS.md. They are fetched from Poly Haven if the folder doesn't have them yet.

  uv run --python 3.13 --with numpy --with pillow art/ground.py <folder for the downloads>

Terrain.tsx multiplies its own colors by these, so each is evened out to the same middle tone and keeps only some of its
color. Fine photographic grain is smoothed into dabs, to sit beside models that have none. The relief is lit here, once,
from where the sun always is, which costs nothing when the game draws it.
"""
import os
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageFilter

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../public/models/forest")
SIZE = 1024
# The sun in Scene.tsx, as seen on a texture whose top is north: right, up, and out of the ground
SUN = np.array([30, 20, 60]) / 70
# The middle tone everything is brought to (linear). Terrain.tsx divides by it.
MIDDLE = 0.4
# Which texture, how much of its own color and contrast it keeps, and how deep its relief is
MADE_OF = {
    "turf": ("forrest_ground_01", 0.55, 1.0, 0.8),
    "mud": ("brown_mud_03", 0.4, 0.55, 0.55),
    "stone": ("river_small_rocks", 0.6, 1.25, 0.9),
}


def fetch(name, kind):
    file = os.path.join(SRC, f"{name}_{kind}_1k.jpg")
    if not os.path.exists(file):
        # The site turns away Python's own name for itself.
        ask = urllib.request.Request(f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{name}/{name}_{kind}_1k.jpg", headers={"User-Agent": "curl/8"})
        with urllib.request.urlopen(ask) as r, open(file, "wb") as f:
            f.write(r.read())
    return Image.open(file).convert("RGB")


def tiled(img, change):
    """Changes a picture as if it went on past its edges, so that it still repeats without a seam."""
    n, pad = img.width, 32
    big = Image.new("RGB", (n + 2 * pad, n + 2 * pad))
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            big.paste(img, (pad + x * n, pad + y * n))
    return change(big).crop((pad, pad, pad + n, pad + n))


def broad(a, sigma):
    """What is left of a picture seen from far off. It wraps round at the edges."""
    f = np.fft.fftfreq(a.shape[0])
    k = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.stack([np.fft.ifft2(np.fft.fft2(a[..., c]) * k).real for c in range(a.shape[2])], -1)


for out, (name, color, contrast, relief) in MADE_OF.items():
    dabs = tiled(fetch(name, "diff"), lambda i: i.filter(ImageFilter.MedianFilter(5)))
    a = (np.asarray(dabs) / 255) ** 2.2
    # Large light and dark patches are what gives the repeating away.
    a = a / broad(a, 90)
    gray = a.mean(2, keepdims=True)
    a = gray + (a - gray) * color
    n = np.asarray(tiled(fetch(name, "nor_gl"), lambda i: i.filter(ImageFilter.GaussianBlur(1)))) / 127.5 - 1
    n = n / np.linalg.norm(n, axis=2, keepdims=True)
    lit = np.clip(n @ SUN, 0, None)[..., None] / SUN[2]
    a = a**contrast * (1 + (lit - 1) * relief)
    a = np.clip(a / a.mean() * MIDDLE, 0, 1) ** (1 / 2.2)
    file = f"{OUT}/{out}.webp"
    Image.fromarray((a * 255).round().astype("uint8")).save(file, quality=72, method=6)
    print("ART", os.path.basename(file), os.path.getsize(file) // 1024, "KB")

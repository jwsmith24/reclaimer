"""Makes the textures that the models and the ground are drawn with. Run from the repo root:

    uv run --python 3.13 --with numpy --with pillow art/surfaces.py

Writes public/models/surfaces.webp and ground.webp: a row for each layer, with its shade on the left (half gray leaves
the model's own color as it is) and its height on the right, from which the game works out how it catches the light.
Everything repeats without a seam. Grain runs along x. `SURFACES` in kit.py has the same layers in the same order.
Name one of the two files after the script to make only that.
"""
import sys

import numpy as np
from PIL import Image

OUT = "public/models"


def freq(n):
    f = np.fft.fftfreq(n, 1 / n)
    return np.meshgrid(f, f)


def fbm(rng, n, power=1.6, lo=1, hi=1e9, along=1.0, across=1.0):
    """Cloudy noise with a spread of 1. `along` above 1 draws it out along x, `across` along y."""
    fx, fy = freq(n)
    k = np.hypot(fx * along, fy * across)
    k[0, 0] = 1
    band = (k >= lo) & (k <= hi)
    a = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * k**-power * band).real
    return a / a.std()


def cells(rng, n, count, along=1.0, across=1.0, warp=None):
    """Distances to the nearest and second nearest of `count` points, and which is nearest, wrapping at the edges."""
    y, x = np.mgrid[0:n, 0:n] / n
    if warp is not None:
        x, y = x + warp[0], y + warp[1]
    d1, d2, who = np.full((n, n), 9.0), np.full((n, n), 9.0), np.zeros((n, n), int)
    for i, (px, py) in enumerate(rng.random((count, 2))):
        dx, dy = x - px, y - py
        d = np.hypot((dx - np.round(dx)) / along, (dy - np.round(dy)) / across)
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        who = np.where(closer, i, who)
        d1 = np.minimum(d1, d)
    return d1, d2, who


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def line(rng, n, power, lo):
    """Noise along one axis only."""
    f = np.abs(np.fft.fftfreq(n, 1 / n))
    f[0] = 1
    a = np.fft.ifft(np.fft.fft(rng.standard_normal(n)) * f**-power * (f >= lo)).real
    return a / a.std()


def wood(rng, n):
    y, x = np.mgrid[0:n, 0:n] / n
    v = y + 0.012 * fbm(rng, n, 2.2, 1, 12, along=2)
    for _ in range(3):  # knots, which the grain runs around
        px, py = rng.random(2)
        dx, dy = x - px, y - py
        dx, dy = dx - np.round(dx), dy - np.round(dy)
        v = v + 0.03 * np.sign(dy) * np.exp(-((dx / 0.07) ** 2)) * np.exp(-np.abs(dy) / 0.05) * (1 - np.exp(-((dy / 0.006) ** 2)))
    rings = np.interp((v % 1).ravel() * n, np.arange(n + 1), np.append(g := line(rng, n, 0.7, 6), g[0])).reshape(n, n)
    fiber = fbm(rng, n, 0.7, 8, along=22)
    split = step(1.5, 2.5, fbm(rng, n, 1.0, 6, along=16))
    shade = 1 + 0.13 * rings + 0.10 * fiber + 0.07 * fbm(rng, n, 1.8) - 0.62 * split
    height = 0.6 + 0.085 * rings + 0.075 * fiber - 0.5 * split
    return shade, height


def bark(rng, n):
    warp = 0.022 * fbm(rng, n, 2, 2), 0.016 * fbm(rng, n, 2, 2)
    d1, d2, who = cells(rng, n, 85, along=3.4, across=1, warp=warp)
    ridge = step(0.0, 0.035, d2 - d1)
    tone = rng.uniform(-1, 1, 85)[who]
    fiber = fbm(rng, n, 0.9, 5, along=7)
    return 0.5 + 0.55 * ridge + 0.09 * tone * ridge + 0.13 * fiber, 0.12 + 0.6 * ridge + 0.09 * fiber + 0.05 * tone * ridge


def stone(rng, n):
    rough, big = fbm(rng, n, 1.25, 4), fbm(rng, n, 2.0, 1, 10)
    warp = 0.05 * fbm(rng, n, 1.8, 2), 0.05 * fbm(rng, n, 1.8, 2)
    d1, d2, _ = cells(rng, n, 7, warp=warp)
    crack = (1 - step(0.0, 0.010, d2 - d1)) * step(-0.2, 0.9, fbm(rng, n, 2, 1, 6))
    pits = 1 - step(0.004, 0.013, cells(rng, n, 230)[0] * (1 + 0.3 * rough))
    lichen = step(1.0, 1.5, fbm(rng, n, 1.5, 3))
    shade = 1 + 0.12 * rough + 0.10 * big - 0.55 * crack - 0.35 * pits + 0.22 * lichen
    return shade, 0.55 + 0.085 * rough + 0.10 * big - 0.42 * crack - 0.25 * pits


def cloth(rng, n):
    y, x = np.mgrid[0:n, 0:n] / n
    wob = 0.003 * fbm(rng, n, 1.8, 2)
    count = 64
    u, v = (x + wob) * count, (y + np.roll(wob, 99, 0)) * count
    over = (np.floor(u) + np.floor(v)) % 2
    thread = np.where(over > 0, np.abs(np.sin(np.pi * v)), np.abs(np.sin(np.pi * u)))
    slub = 0.5 * fbm(rng, n, 0.8, 4, along=14) + 0.5 * fbm(rng, n, 0.8, 4, across=14)
    fold, stain = fbm(rng, n, 2.4, 1, 14), fbm(rng, n, 1.7, 1)
    return 0.86 + 0.20 * thread + 0.07 * slub + 0.06 * stain, 0.35 + 0.12 * thread + 0.03 * slub + 0.09 * fold


def metal(rng, n):
    dents = cells(rng, n, 150)[0]
    scratch = fbm(rng, n, 0.4, 20, along=40) + fbm(rng, n, 0.4, 20, across=40)
    rust = step(0.4, 1.4, fbm(rng, n, 1.4, 2))
    grit = fbm(rng, n, 0.5, 30)
    return 1.05 + 0.09 * scratch - 0.30 * rust + 0.10 * grit * rust, 0.4 + 2.2 * dents + 0.025 * scratch + 0.05 * grit * rust


def straw(rng, n):
    strands = fbm(rng, n, 0.35, 14, along=26)
    clump = fbm(rng, n, 1.3, 3, along=5)
    return 0.98 + 0.24 * strands + 0.13 * clump, 0.5 + 0.13 * strands + 0.10 * clump


def end(rng, n):
    y, x = np.mgrid[0:n, 0:n] / n - 0.5
    r = np.hypot(x, y) * (1 + 0.05 * fbm(rng, n, 2.4, 1, 6))
    rings = np.interp(r.ravel(), np.arange(n) / n, line(rng, n, 0.6, 10)).reshape(n, n)
    turn = (np.arctan2(y, x) / (2 * np.pi)) % 1
    split = np.zeros((n, n))
    for a, reach in zip(rng.random(9), rng.uniform(0.2, 0.7, 9)):
        off = np.abs((turn - a + 0.5 + 0.004 * fbm(rng, n, 1.8, 2)) % 1 - 0.5) * r * 2 * np.pi
        split = np.maximum(split, (1 - step(0.001, 0.006, off)) * step(0, 0.04, r) * (1 - step(reach * 0.6, reach, r)))
    grit = fbm(rng, n, 0.5, 20)
    return 1 + 0.15 * rings + 0.05 * grit - 0.6 * split, 0.6 + 0.06 * rings + 0.04 * grit - 0.4 * split


def fur(rng, n):
    hair = fbm(rng, n, 0.55, 12, along=9)
    tuft = fbm(rng, n, 1.4, 3, along=2.5)
    return 0.97 + 0.17 * hair + 0.16 * tuft, 0.5 + 0.10 * hair + 0.13 * tuft


def pebbles(rng, n, count, size):
    """Half-sunken stones: how high each stands, and its own tone."""
    warp = 0.004 * fbm(rng, n, 1.8, 4), 0.004 * fbm(rng, n, 1.8, 4)
    d1, _, who = cells(rng, n, count, warp=warp)
    r = (size * rng.uniform(0.35, 1, count) ** 1.5)[who]
    return np.sqrt(np.clip(1 - (d1 / r) ** 2, 0, 1)) * (r / size), rng.uniform(-1, 1, count)[who]


def soil(rng, n):
    clod, lumps = fbm(rng, n, 1.25, 6), fbm(rng, n, 1.9, 2, 20)
    up, tone = pebbles(rng, n, 420, 0.013)
    chips = step(1.9, 2.3, fbm(rng, n, 0.9, 14, along=5)) + step(1.9, 2.3, fbm(rng, n, 0.9, 14, across=5))
    on = step(0, 0.25, up)
    shade = 0.94 + 0.13 * clod + 0.09 * lumps + on * (0.26 + 0.2 * tone) + 0.28 * chips
    return shade, 0.36 + 0.060 * clod + 0.085 * lumps + 0.30 * up + 0.07 * chips


def turf(rng, n):
    """Moss and flattened grass over dark ground: thousands of blades, the later ones on top."""
    lumps, moss = fbm(rng, n, 2.0, 2, 24), fbm(rng, n, 1.0, 10)
    height = 0.25 + 0.07 * lumps + 0.05 * moss
    shade = 0.66 + 0.08 * lumps + 0.11 * moss
    for _ in range(9000):
        px, py, a = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, 2 * np.pi)
        long, curl, tone = rng.uniform(18, 52), rng.uniform(-0.9, 0.9), rng.normal(0, 0.17)
        t = np.linspace(0, 1, int(long * 1.3))
        x = px + np.cumsum(np.cos(a + curl * t)) * long / len(t)
        y = py + np.cumsum(np.sin(a + curl * t)) * long / len(t)
        for w in (-1, 0, 1):
            keep = t < (1.0 if w == 0 else 0.7)
            i, j = (y - w * np.cos(a)).astype(int)[keep] % n, (x + w * np.sin(a)).astype(int)[keep] % n
            shade[i, j] = 0.80 + tone + 0.42 * t[keep] - 0.12 * abs(w)
            height[i, j] = 0.32 + 0.07 * lumps[i, j] + 0.20 * t[keep] - 0.05 * abs(w)
    return shade, height


def write(name, n, layers):
    if sys.argv[1:] and name not in sys.argv[1:]:
        return
    rows = []
    for i, make in enumerate(layers):
        shade, height = make(np.random.default_rng(100 + i), n)
        shade = shade / shade.mean() / 2
        rows.append(np.hstack([shade, height]))
    sheet = (np.clip(np.vstack(rows), 0, 1) * 255).round().astype("u1")
    Image.fromarray(sheet).convert("RGB").save(f"{OUT}/{name}.webp", quality=80, method=6)
    print("ART", name, sheet.shape)


write("surfaces", 512, (wood, bark, stone, cloth, metal, straw, end, fur))
write("ground", 1024, (soil, turf))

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


# --------------------------------------------------------------------------
# Painted by hand, or as near as a script comes to it: a few bold shapes, laid on in strokes that can be seen.


def brushed(rng, n, target, angle, count, long, wide, loose=0.05):
    """Paints over `target` in strokes, each of one tone and with the marks of its bristles. `angle` is their direction."""
    out = target.copy()
    size = int(long) + 4
    gy, gx = np.mgrid[-size:size + 1, -size:size + 1]
    for _ in range(count):
        px, py = rng.integers(0, n, 2)
        a = (angle[py, px] if isinstance(angle, np.ndarray) else angle) + rng.normal(0, 0.16)
        L, W = long * rng.uniform(0.5, 1) / 2, wide * rng.uniform(0.5, 1) / 2
        r = int(L + W) + 2
        r = min(r, size)
        x, y = gx[size - r:size + r + 1, size - r:size + r + 1], gy[size - r:size + r + 1, size - r:size + r + 1]
        u, v = (x * np.cos(a) + y * np.sin(a)) / L, (y * np.cos(a) - x * np.sin(a)) / W
        v = v + 0.25 * u * u * rng.uniform(-1, 1)
        hair = np.interp(v, np.linspace(-1, 1, 9), rng.uniform(0.45, 1, 9))
        on = step(1.0, 0.72, np.abs(v)) * step(1.0, 0.55, np.abs(u) + 0.35 * (1 - hair)) * hair
        i, j = (py + y) % n, (px + x) % n
        out[i, j] += (target[py, px] * (1 + rng.normal(0, loose)) - out[i, j]) * on * 0.85
    return out


def planes(field, count):
    """Flattens soft noise into a few tones, with short blends between them, as if mixed on a palette."""
    q = field * count
    f = np.floor(q)
    return (f + step(0.32, 0.68, q - f)) / count


def painted_wood(rng, n):
    y, x = np.mgrid[0:n, 0:n] / n
    v = y + 0.016 * fbm(rng, n, 2.4, 1, 6, along=1.5)
    knot = np.zeros((n, n))
    for px, py in ((0.23, 0.31), (0.71, 0.78)):
        dx, dy = x - px, y - py
        dx, dy = dx - np.round(dx), dy - np.round(dy)
        v = v + 0.040 * np.sign(dy) * np.exp(-((dx / 0.09) ** 2)) * np.exp(-np.abs(dy) / 0.06) * (1 - np.exp(-((dy / 0.008) ** 2)))
        knot = np.maximum(knot, 1 - step(0.7, 1.0, np.hypot(dx / 0.030, dy / 0.015)))
    dark, light = np.zeros((n, n)), np.zeros((n, n))
    lines = 15
    for i in range(lines):
        at = (i + rng.uniform(-0.3, 0.3)) / lines
        # Each comes and goes along the board
        w = 0.0062 * np.clip(0.35 + 0.75 * np.sin(2 * np.pi * (x * rng.integers(1, 3) + rng.random())) + rng.uniform(-0.2, 0.5), 0, 1.3)
        off = v - at
        off = off - np.round(off)
        dark = np.maximum(dark, step(w + 0.0022, w * 0.4, np.abs(off)) * step(0, 0.0015, w))
        light = np.maximum(light, step(0.007, 0.002, np.abs(off - w - 0.006)) * step(0.0015, 0.004, w))
    tone = 1 + 0.26 * (planes(0.5 + 0.22 * fbm(rng, n, 2.0, 1, 9, along=5), 4) - 0.5)
    shade = brushed(rng, n, tone, 0.0, 1500, 150, 20, 0.055)
    shade = shade * (1 - 0.50 * dark) * (1 + 0.17 * light) * (1 - 0.45 * knot)
    return shade, 0.6 - 0.30 * dark + 0.06 * light - 0.10 * knot


def seam(d1, d2):
    """How far it is to the line between two cells, the same in every direction."""
    gap = d2 - d1
    gy, gx = np.gradient(np.pad(gap, 1, mode="wrap"))
    return gap / (np.hypot(gx, gy)[1:-1, 1:-1] * len(gap) + 0.15)


def painted_bark(rng, n):
    # Long ridges, which split and run together again
    warp = 0.05 * fbm(rng, n, 2.4, 2, 9), 0.007 * fbm(rng, n, 1.9, 2, 14, along=2)
    count = 80
    d1, d2, who = cells(rng, n, count, along=6.5, warp=warp)
    plate = step(0.001, 0.010, seam(d1, d2) - 0.003 * fbm(rng, n, 2.0, 3, 14, along=3))
    tone = 1.04 + 0.15 * rng.uniform(-1, 1, count)[who]
    shade = brushed(rng, n, tone, 0.0, 1800, 90, 15, 0.09)
    # Each plate catches the light along one side, and falls into shadow along the other
    rise = np.roll(plate, 5, 0) - np.roll(plate, -5, 0)
    lit, dim = np.clip(-rise, 0, 1) * plate, np.clip(rise, 0, 1) * plate
    return (0.50 + (shade - 0.50) * plate) * (1 + 0.24 * lit - 0.20 * dim), 0.2 + 0.5 * plate


def painted_stone(rng, n):
    warp = 0.045 * fbm(rng, n, 2.2, 1, 7), 0.045 * fbm(rng, n, 2.2, 1, 7)
    d1, d2, who = cells(rng, n, 9, warp=warp)
    # Bold where it starts, and gone before it has gone all the way round
    wide = 0.0085 * step(-0.5, 0.9, fbm(rng, n, 2.4, 1, 5))
    far = seam(d1, d2)
    crack = step(wide + 0.002, wide * 0.5, far) * step(0, 0.002, wide)
    lip = step(0.020, 0.010, far) * step(0.001, 0.005, wide) * (1 - crack)
    tone = 1 + 0.34 * (planes(0.5 + 0.2 * fbm(rng, n, 2.1, 1, 9), 4) - 0.5) + 0.07 * rng.uniform(-1, 1, 9)[who]
    turn = 0.9 + 0.8 * fbm(rng, n, 2.5, 1, 4)
    shade = brushed(rng, n, tone, turn, 1500, 60, 24, 0.07)
    return shade * (1 - 0.55 * crack) * (1 + 0.16 * lip), 0.6 - 0.35 * crack + 0.10 * (tone - 1)


def painted_end(rng, n):
    y, x = np.mgrid[0:n, 0:n] / n - 0.5
    r = np.hypot(x, y) * (1 + 0.05 * fbm(rng, n, 2.6, 1, 4))
    turn = np.arctan2(y, x)
    ring = np.zeros((n, n))
    for i, at in enumerate((0.045, 0.095, 0.150, 0.205, 0.262, 0.320, 0.385, 0.45)):
        w = 0.0075 * np.clip(0.8 + 0.6 * np.sin(turn * rng.integers(1, 4) + rng.random() * 6), 0.15, 1.4)
        ring = np.maximum(ring, step(w, w * 0.3, np.abs(r - at)))
    split = np.zeros((n, n))
    for a, reach in ((0.5, 0.26), (2.7, 0.20), (4.4, 0.32)):
        off = np.abs((turn - a + np.pi) % (2 * np.pi) - np.pi) * r + 0.004 * fbm(rng, n, 2.4, 2, 9)
        split = np.maximum(split, step(0.011, 0.004, off + 0.010 * r / reach) * step(reach, reach * 0.85, r))
    tone = brushed(rng, n, 1.05 - 0.30 * step(0.12, 0.0, r) + 0.05 * fbm(rng, n, 2.2, 1, 6), turn + np.pi / 2, 900, 46, 16, 0.06)
    return tone * (1 - 0.30 * ring) * (1 - 0.55 * split), 0.6 - 0.10 * ring - 0.3 * split


def painted_metal(rng, n):
    tone = 1 + 0.5 * (planes(0.5 + 0.2 * fbm(rng, n, 2.0, 1, 8), 3) - 0.5)
    return brushed(rng, n, tone, 0.5 + 0.7 * fbm(rng, n, 2.5, 1, 4), 1200, 70, 22, 0.10), 0.5 + 0.12 * tone


def tufts(rng, n, shade, height, count, blades, long, tone):
    """Clumps of broad blades, each dark at the root and light at the tip."""
    for _ in range(count):
        cx, cy, lean = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, 2 * np.pi)
        for _ in range(blades):
            a, L, w = lean + rng.normal(0, 0.75), long * rng.uniform(0.55, 1), long * rng.uniform(0.065, 0.10)
            px, py, curl, own = cx + rng.normal(0, long * 0.28), cy + rng.normal(0, long * 0.28), rng.normal(0, 0.5), rng.normal(0, 0.07)
            for t in np.linspace(0, 1, int(L)):
                a2 = a + curl * t
                px, py = px + np.cos(a2), py + np.sin(a2)
                half = w * (1 - t) ** 0.6 + 0.4
                s = np.arange(-half, half + 0.5, 0.6)
                i, j = np.round(py + s * np.cos(a2)).astype(int) % n, np.round(px - s * np.sin(a2)).astype(int) % n
                shade[i, j] = (tone + own) * (0.72 + 0.36 * t) * (1 + 0.09 * (s > 0))
                height[i, j] = 0.45 + 0.35 * t


def painted_soil(rng, n):
    """Trodden earth in broad patches, with a stone or a straw here and there."""
    patch = planes(0.5 + 0.17 * fbm(rng, n, 2.3, 2, 14), 5)
    tone = 0.70 + 0.60 * patch
    shade = brushed(rng, n, tone, 0.4 + 0.9 * fbm(rng, n, 2.6, 1, 5), 3400, 80, 30, 0.10)
    height = 0.38 + 0.16 * patch
    tufts(rng, n, shade, height, 26, 7, 34, 1.12)  # straws, trodden flat
    height = np.minimum(height, 0.56)  # above this it is stone: see dressGround
    y, x = np.mgrid[0:n, 0:n]
    # In little groups, one large stone and its chips
    stones = []
    for _ in range(13):
        cx, cy, big = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0.010, 0.021)
        stones.append((cx, cy, big))
        stones += [(*(np.array((cx, cy)) + rng.normal(0, n * 0.034, 2)) % n, big * rng.uniform(0.25, 0.6)) for _ in range(rng.integers(1, 6))]
    for px, py, r in stones:
        r, a = n * r, rng.uniform(0, 3.14)
        dx, dy = (x - px + n / 2) % n - n / 2, (y - py + n / 2) % n - n / 2
        near = np.hypot(dx, dy) < r * 3
        dx, dy = dx[near], dy[near]
        u, v = dx * np.cos(a) + dy * np.sin(a), dy * np.cos(a) - dx * np.sin(a)
        turn = np.arctan2(v, u)
        d = np.hypot(u, v * 1.35) / r * (1 + 0.09 * np.sin(turn * 3 + a * 9) + 0.05 * np.sin(turn * 5 + a))
        under = step(1.5, 0.95, np.hypot(dx - r * 0.18, dy - r * 0.22) / r * 1.08)  # the shadow it sits in
        shade[near] *= 1 - 0.38 * under
        on, face = step(1.0, 0.86, d), rng.uniform(1.10, 1.42)
        lit = step(-0.25, 0.25, (-dx * 0.6 - dy * 0.8) / r)
        shade[near] += (face * (0.76 + 0.36 * lit) - shade[near]) * on
        height[near] += (0.80 - height[near]) * on
    return shade, height


def painted_turf(rng, n):
    patch = planes(0.5 + 0.2 * fbm(rng, n, 2.2, 2, 12), 4)
    shade = brushed(rng, n, 0.62 + 0.22 * patch, 0.9 * fbm(rng, n, 2.6, 1, 5), 2500, 60, 24, 0.07)
    height = 0.35 + 0.10 * patch
    tufts(rng, n, shade, height, 420, 15, 58, 0.92)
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


write("surfaces", 512, (wood, bark, stone, cloth, metal, straw, end, fur, painted_wood, painted_bark, painted_stone, painted_metal, painted_end))
write("ground", 1024, (painted_soil, painted_turf))

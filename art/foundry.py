"""Builds the doors of the foundry. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/foundry.py

Writes public/models/foundry/*.glb. Same rules as the mine: meters, vertex colors, seeded. The front is at z = 0 and
everything else is behind it. The gaps round the two leaves are real, so what is lit behind them shows.
"""
import math
import random

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import noise

from kit import Builder, of, out_dir, shade
from mine import G

OUT = out_dir("foundry")
BASALT = of("stone", (0.165, 0.145, 0.130))
IRON = of("metal", (0.125, 0.115, 0.110))
WORN = of("metal", (0.150, 0.128, 0.108))  # where hands and chains have kept it bright
RUST = of("metal", (0.190, 0.090, 0.045))

HALF, TALL = 2.45, 3.9  # the opening
DEEP = 3.0
FACE = -0.62  # the front of the leaves


def stud(b, x, y, z, r=0.055, color=WORN):
    b.log(G(x, y, z - 0.01), G(x, y, z + r * 0.7), r, r * 0.6, color, 6, 0, 1, color)


def plate(b, x0, x1, y0, y1, z, thick, color):
    """Flat iron facing front."""
    b.box(G(x0, (y0 + y1) / 2, z - thick / 2), G(x1, (y0 + y1) / 2, z - thick / 2), thick, y1 - y0, color, max(1, round((x1 - x0) / 0.6)), 0.004)


def chain(b, x, z, y0, y1):
    y, k = y0, 0
    while y < y1:
        ring = [(math.cos(i / 8 * math.tau) * 0.055, math.sin(i / 8 * math.tau) * 0.10) for i in range(9)]
        b.tube([G(x + (c if k % 2 else 0), y + s, z + (0 if k % 2 else c)) for c, s in ring], [0.020] * 9, 5, WORN)
        y, k = y + 0.145, k + 1


def cog(b, x, y, z, r, teeth, thick, color, spokes=6):
    """A wheel facing front, with teeth."""
    n = teeth * 4
    rim = [(r if i % 4 < 2 else r * 0.87) for i in range(n)]
    at = lambda i, k, d: G(x + math.cos(i / n * math.tau) * k, y + math.sin(i / n * math.tau) * k, z - d)
    for i in range(n):
        j = (i + 1) % n
        q = 0.85 + 0.3 * noise.noise(at(i, r, 0) * 3)
        b.add([at(i, r * 0.66, 0), at(i, rim[i], 0), at(j, rim[j], 0), at(j, r * 0.66, 0)], [shade(color, q)] * 4, [G(0, 0, 1)] * 4, [(0, 1, 2, 3)])
        for k0, k1, out in ((rim[i], rim[j], 1), (r * 0.66, r * 0.66, -1)):
            quad = [at(i, k0, 0), at(i, k0, thick), at(j, k1, thick), at(j, k1, 0)]
            nrm = (quad[1] - quad[0]).cross(quad[3] - quad[0])
            want = (quad[0] + quad[3]) / 2 - G(x, y, z)
            flip = nrm.dot(want) * out < 0
            b.add(quad[::-1] if flip else quad, [shade(color, q * 0.75)] * 4, [-nrm if flip else nrm] * 4, [(0, 1, 2, 3)])
    for k in range(spokes):
        a = (k + 0.5) / spokes * math.tau
        d = G(math.cos(a), math.sin(a), 0)
        b.box(G(x, y, z - thick / 2) + d * r * 0.1, G(x, y, z - thick / 2) + d * r * 0.72, thick * 0.7, r * 0.15, color, 1)
    b.log(G(x, y, z - thick), G(x, y, z + 0.10), r * 0.24, r * 0.20, color, 12, 0, 1, WORN)
    for k in range(6):
        a = k / 6 * math.tau
        stud(b, x + math.cos(a) * r * 0.13, y + math.sin(a) * r * 0.13, z + 0.10, 0.03)


def doors():
    b = Builder()
    rnd = random.Random(6)
    top = TALL + 1.55
    # Two piers of cut basalt, bound in iron
    for s in (-1, 1):
        y, k = -0.1, 0
        while y < top - 0.05:
            h = min(0.66, top - y)
            grow = 0.14 if k == 0 or y + h > top - 0.05 else 0
            for z0, z1 in ((-1.25, grow), (-DEEP, -1.27)):
                b.block(G(s * (HALF + 0.86), y + h / 2, (z0 + z1) / 2), (1.66 + grow * 2, z1 - z0, h - 0.02), BASALT, rnd, 0, 0.012)
            y, k = y + h, k + 1
        for y in (1.25, 3.2):
            plate(b, s * (HALF + 0.86) - 0.88, s * (HALF + 0.86) + 0.88, y, y + 0.20, 0.05, 0.1, RUST)
            for i in range(5):
                stud(b, s * (HALF + 0.86) - 0.68 + i * 0.34, y + 0.10, 0.05)
    # Across the top: one great girder, and the stone it carries
    plate(b, -HALF - 1.0, HALF + 1.0, TALL, TALL + 0.78, 0.10, DEEP * 0.5, IRON)
    for y in (TALL, TALL + 0.66):
        plate(b, -HALF - 1.05, HALF + 1.05, y, y + 0.13, 0.20, 0.3, RUST)
    for i in range(15):
        stud(b, -HALF - 0.8 + i * (2 * HALF + 1.6) / 14, TALL + 0.40, 0.10, 0.07)
    x = -HALF - 0.05
    while x < HALF:
        w = min(rnd.uniform(0.9, 1.4), HALF + 0.05 - x)
        b.block(G(x + w / 2, TALL + 1.16, -DEEP / 2 + 0.02), (w - 0.02, DEEP, 0.76), BASALT, rnd, 0, 0.012)
        x += w
    # The sill, and the sides of the opening
    plate(b, -HALF, HALF, -0.12, 0.06, 0.25, 1.1, WORN)
    # Two leaves: plates in a frame, with a hand's breadth of nothing round them
    gap = 0.06
    for s in (-1, 1):
        lo, hi = sorted((s * gap, s * (HALF - 0.07)))
        y0, y1 = 0.17, TALL - 0.07
        plate(b, lo, hi, y0, y1, FACE, 0.16, shade(IRON, 0.85))
        for a, c, p, q in ((lo, hi, y0, y0 + 0.26), (lo, hi, y1 - 0.26, y1), (lo, lo + 0.24, y0, y1), (hi - 0.24, hi, y0, y1), (lo, hi, 1.98, 2.22)):
            plate(b, a, c, p, q, FACE + 0.07, 0.08, IRON)
        for i in range(7):
            x = lo + 0.13 + i * (hi - lo - 0.26) / 6
            for y in (y0 + 0.13, y1 - 0.13):
                stud(b, x, y, FACE + 0.07)
        for i in range(1, 9):
            for x in (lo + 0.12, hi - 0.12):
                stud(b, x, y0 + 0.13 + i * (y1 - y0 - 0.26) / 9, FACE + 0.07)
        for y in (0.75, 3.15):  # hinges
            b.log(G(s * (HALF - 0.06), y - 0.24, FACE + 0.12), G(s * (HALF - 0.06), y + 0.24, FACE + 0.12), 0.10, 0.10, WORN, 8, 0, 1, WORN)
            b.box(G(s * (HALF - 0.1), y, FACE + 0.11), G(s * 1.15, y, FACE + 0.11), 0.06, 0.17, RUST, 3, 0.004, 0.45)
        # The bolt that the lock drives into the pier, in its guides
        b.log(G(s * 0.55, 2.10, FACE + 0.19), G(s * (HALF + 0.05), 2.10, FACE + 0.19), 0.085, 0.085, WORN, 10, 0, 2, WORN)
        for x in (1.25, 2.05):
            plate(b, s * x - 0.09, s * x + 0.09, 1.93, 2.27, FACE + 0.30, 0.22, IRON)
        # A weight on a chain, over a wheel, to help the leaf along
        x = s * (HALF + 0.86)
        cog(b, x, TALL + 0.42, 0.42, 0.36, 12, 0.14, RUST, 5)
        b.log(G(x, TALL + 0.42, 0.0), G(x, TALL + 0.42, 0.44), 0.07, 0.07, IRON, 8, 0, 1)
        hang = 1.75 if s < 0 else 1.55
        chain(b, x + s * 0.30, 0.35, hang + 0.55, TALL + 0.42)
        b.log(G(x + s * 0.30, hang - 0.45, 0.36), G(x + s * 0.30, hang + 0.38, 0.36), 0.25, 0.21, IRON, 8, 0, 1, WORN)
        b.tube([G(x + s * 0.30 + c * 0.09, hang + 0.42 + q * 0.10, 0.36) for c, q in ((-1, -0.5), (-0.7, 0.7), (0, 1.1), (0.7, 0.7), (1, -0.5))], [0.025] * 5, 5, WORN)
    # The lock, and a smaller wheel to turn it by
    cog(b, 0, 2.10, FACE + 0.42, 0.86, 18, 0.14, WORN)
    cog(b, 0.80, 1.26, FACE + 0.40, 0.36, 9, 0.12, RUST, 4)
    b.occlude(floor=0.3)
    b.export(OUT, "doors")


noise.seed_set(1)
if __name__ == "__main__":
    doors()

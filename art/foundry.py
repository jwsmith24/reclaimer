"""Builds the foundry: its doors, its halls and galleries, and the presses. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/foundry.py

Writes public/models/foundry/*.glb. Same rules as the mine: meters, vertex colors, seeded. The halls follow the rooms in
src/config/foundry.json, so run this again after moving one. What moves or glows is drawn by the game (Foundry.tsx, Machines.tsx).
"""
import json
import math
import random
import sys

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import noise

from crypt import face_out
from kit import UP, Builder, compact, mix, of, out_dir, shade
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
    """The front is at z = 0 and everything else is behind it. The gaps round the two leaves are real, so what is lit behind them shows."""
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


# --------------------------------------------------------------------------
# The halls

CFG = json.load(open("src/config/foundry.json"))
SOOT = of("stone", (0.050, 0.044, 0.041))
LID = 8.6  # how high the ceiling of the hall is
TOP = 12.6  # and that of everything after it, which has a crane to clear
OUT_BY = 0.7  # from where feet stop to the wall


def floor_at(r, x, z):
    lo, hi = r["y"]
    t = 0 if "along" not in r else (x - r["minX"]) / (r["maxX"] - r["minX"]) if r["along"] == "x" else (z - r["minZ"]) / (r["maxZ"] - r["minZ"])
    return lo + (hi - lo) * min(1, max(0, t))


# Where the stonework has come away from the rock, and there is ember in it: x, y, z and how far across.
SEAMS = []


def face(b, a, c, y0, y1, out, rnd, tone, far=0.05, wide=2.1, tall=1.05):
    """A wall of cut blocks from `a` to `c` (x, z), from y0 up to y1, seen only from the side `out` points to. Each block stands out a little by itself."""
    L = math.hypot(c[0] - a[0], c[1] - a[1])
    d = ((c[0] - a[0]) / L, (c[1] - a[1]) / L)
    P = lambda s, y, o: G(a[0] + d[0] * s + out[0] * o, y, a[1] + d[1] * s + out[1] * o)
    n = G(out[0], 0, out[1])
    b.add([P(0, y0, -0.06), P(L, y0, -0.06), P(L, y1, -0.06), P(0, y1, -0.06)], [shade(SOOT, 0.3)] * 4, [n] * 4, [(0, 1, 2, 3)])
    gone = []
    for x, h, z, r in SEAMS:
        s, off = (x - a[0]) * d[0] + (z - a[1]) * d[1], (x - a[0]) * out[0] + (z - a[1]) * out[1]
        if abs(off) < 0.3 and -r < s < L + r:
            gone.append((s, h, r))
    y, k = y0, 0
    while y < y1 - 0.05:
        h = min(tall * rnd.uniform(0.9, 1.1), y1 - y)
        if y1 - y - h < 0.3:
            h = y1 - y
        s = -wide * (0.5 if k % 2 else 0) * rnd.uniform(0.8, 1)
        while s < L:
            w = wide * rnd.uniform(0.75, 1.3)
            p, q = max(0, s) + 0.02, min(L, s + w) - 0.02
            s += w
            # Broken off short at either side of a gap
            for at, up, r in gone:
                in_it = r * r - (y + h / 2 - up) ** 2
                if in_it > 0:
                    half = math.sqrt(in_it) * (0.95 + 0.25 * noise.noise(G(at, y * 3, k)))
                    if p < at + half and q > at - half:
                        p, q = (p, at - half) if (p + q) / 2 < at else (at + half, q)
            if q - p < 0.1:
                continue
            o, t = far * rnd.uniform(0, 1.6), 0.05
            col = shade(mix(tone, SOOT, max(0, min(0.8, 0.4 + 0.9 * noise.noise(P(p, y, 0) * 0.13)))), rnd.uniform(0.8, 1.2))
            lo, hi = y + 0.02, y + h - 0.02
            A = [P(p, lo, 0), P(q, lo, 0), P(q, hi, 0), P(p, hi, 0)]
            B = [P(p + t, lo + t, o + 0.03), P(q - t, lo + t, o + 0.03), P(q - t, hi - t, o + 0.03), P(p + t, hi - t, o + 0.03)]
            b.add(B, [shade(col, rnd.uniform(0.92, 1.08)) for _ in B], [n] * 4, [(0, 1, 2, 3)])
            along = G(d[0], 0, d[1])
            for i, m in enumerate((-UP, along, UP, -along)):
                j = (i + 1) % 4
                b.add([A[i], A[j], B[j], B[i]], [shade(col, 1.25 if i == 2 else 0.6)] * 4, [n + m * 1.2] * 4, [(0, 1, 2, 3)])
        y, k = y + h, k + 1


def paving(b, rnd, r, skip):
    """Slabs of basalt, worn hollow down the middle where people walked, or treads where it slopes."""
    lo, hi = r["y"]
    x0, x1, z0, z1 = r["minX"] - OUT_BY, r["maxX"] + OUT_BY, r["minZ"] - OUT_BY, r["maxZ"] + OUT_BY
    if "along" in r:
        # Steps, each with an iron nose
        span = (r["maxX"] - r["minX"]) if r["along"] == "x" else (r["maxZ"] - r["minZ"])
        n = max(4, round(abs(hi - lo) / 0.25))
        for i in range(n):
            a, c = span * i / n, span * (i + 1) / n
            y = lo + (hi - lo) * (i + 0.5) / n
            down = 1 if hi < lo else -1  # which way it goes down, along the axis
            edge = c if down > 0 else a
            if r["along"] == "x":
                box = (r["minX"] + a, r["minX"] + c, z0, z1)
                ends = (G(r["minX"] + edge, y - 0.03, z0), G(r["minX"] + edge, y - 0.03, z1))
            else:
                box = (x0, x1, r["minZ"] + a, r["minZ"] + c)
                ends = (G(x0, y - 0.03, r["minZ"] + edge), G(x1, y - 0.03, r["minZ"] + edge))
            slab(b, rnd, *box, y, 3.2, skip)
            b.box(*ends, 0.10, 0.12, RUST if i % 4 == 1 else WORN, 4)
            h = abs(hi - lo) / n
            out = G(down, 0, 0) if r["along"] == "x" else G(0, 0, down)
            p, q = ends
            b.add([p - UP * h, q - UP * h, q, p], [shade(SOOT, 0.7)] * 4, [out] * 4, [(0, 1, 2, 3)])
        return
    slab(b, rnd, x0, x1, z0, z1, lo, 1.75, skip)


def slab(b, rnd, x0, x1, z0, z1, y, size, skip):
    nx, nz = max(1, round((x1 - x0) / size)), max(1, round((z1 - z0) / size))
    for j in range(nz):
        for i in range(nx):
            a, c = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
            p, q = z0 + (z1 - z0) * j / nz, z0 + (z1 - z0) * (j + 1) / nz
            if skip((a + c) / 2, (p + q) / 2):
                continue
            g, h = 0.025, rnd.uniform(-0.02, 0.015)
            col = shade(mix(BASALT, SOOT, max(0, min(0.9, 0.45 + 1.1 * noise.noise(G((a + c) * 0.08, 0, (p + q) * 0.08))))), rnd.uniform(0.72, 1.05))
            b.add([G(a, y - 0.05, p), G(c, y - 0.05, p), G(c, y - 0.05, q), G(a, y - 0.05, q)], [shade(SOOT, 0.25)] * 4, [UP] * 4, [(0, 1, 2, 3)])
            t = [G(a + g, y + h, p + g), G(c - g, y + h, p + g), G(c - g, y + h, q - g), G(a + g, y + h, q - g)]
            b.add(t, [shade(col, rnd.uniform(0.88, 1.12)) for _ in t], [UP + G(rnd.uniform(-0.05, 0.05), 0, rnd.uniform(-0.05, 0.05))] * 4, [(0, 1, 2, 3)])


def ceiling(b, rnd, x0, x1, z0, z1, y):
    """Slabs laid over iron ribs, black from the fires. Seen only from below, so a camera above it looks straight through."""
    nx, nz = round((x1 - x0) / 2.6), round((z1 - z0) / 1.9)
    b.add([G(x0, y + 0.08, z0), G(x1, y + 0.08, z0), G(x1, y + 0.08, z1), G(x0, y + 0.08, z1)], [shade(SOOT, 0.25)] * 4, [-UP] * 4, [(0, 1, 2, 3)])
    for j in range(nz):
        p, q = z0 + (z1 - z0) * j / nz + 0.03, z0 + (z1 - z0) * (j + 1) / nz - 0.03
        for i in range(-1, nx):
            a = x0 + (x1 - x0) * (i + (0.5 if j % 2 else 0)) / nx + 0.03
            c = min(x1, a + (x1 - x0) / nx - 0.06)
            a = max(x0, a)
            if c - a < 0.1:
                continue
            h, t = rnd.uniform(0, 0.14), 0.06
            col = shade(mix(BASALT, SOOT, max(0.2, min(0.95, 0.6 + 1.1 * noise.noise(G(a * 0.11, 3, p * 0.11))))), rnd.uniform(0.75, 1.1))
            A = [G(a, y + 0.07, p), G(c, y + 0.07, p), G(c, y + 0.07, q), G(a, y + 0.07, q)]
            B = [G(a + t, y - h, p + t), G(c - t, y - h, p + t), G(c - t, y - h, q - t), G(a + t, y - h, q - t)]
            b.add(B, [shade(col, rnd.uniform(0.9, 1.1)) for _ in B], [-UP] * 4, [(0, 1, 2, 3)])
            for k, m in enumerate((G(0, 0, -1), G(1, 0, 0), G(0, 0, 1), G(-1, 0, 0))):
                n = (k + 1) % 4
                b.add([A[k], A[n], B[n], B[k]], [shade(col, 0.6)] * 4, [m - UP * 0.6] * 4, [(0, 1, 2, 3)])
    n = round((z1 - z0) / 6.5)
    for j in range(n + 1):
        z = z0 + 0.3 + (z1 - z0 - 0.6) * j / n
        girder(b, G(x0, y - 0.42, z), G(x1, y - 0.42, z), 0.6, 0.45, RUST if j % 3 == 1 else IRON)


def girder(b, p, q, h=0.5, w=0.36, color=None):
    """An I-beam: two flanges and a web, with studs along it."""
    color = color or IRON
    for y in (h / 2, -h / 2):
        b.box(p + UP * y, q + UP * y, w, 0.09, color, 3)
    b.box(p, q, 0.08, h, shade(color, 0.7), 3)


def pier(b, rnd, x, z, y0, y1, w=1.3):
    """Half sunk in the wall behind it, bound in iron."""
    y = y0 - 0.1
    while y < y1:
        h = min(rnd.uniform(0.85, 1.15), y1 - y + 0.01)
        g = 0.16 if y < y0 + 0.5 else 0
        b.block(G(x, y + h / 2, z), (w + g, w + g, h - 0.03), BASALT, rnd, 0, 0.012)
        y += h
    for y in (y0 + 2.4, y0 + 5.2):
        if y < y1 - 0.5:
            b.box(G(x - w / 2 - 0.05, y, z), G(x + w / 2 + 0.05, y, z), w + 0.1, 0.22, RUST, 2)


def rail(b, p, q):
    """Along the edge of a gallery: posts, two rails and a toe board."""
    L = (q - p).length
    n = max(1, round(L / 2.1))
    for i in range(n + 1):
        o = p.lerp(q, i / n)
        b.box(o - UP * 0.1, o + UP * 1.06, 0.12, 0.12, IRON, 1)
        b.log(o + UP * 1.06, o + UP * 1.18, 0.09, 0.05, WORN, 6, 0, 1, WORN)
    for y, r in ((1.0, 0.05), (0.55, 0.035)):
        b.tube([p.lerp(q, i / (n * 2)) + UP * y for i in range(n * 2 + 1)], [r] * (n * 2 + 1), 6, WORN if y > 0.9 else IRON)
    b.box(p + UP * 0.12, q + UP * 0.12, 0.06, 0.24, RUST, n)


def pipe(b, pts, r, color):
    b.tube(pts, [r] * len(pts), 9, color)
    for p, q in zip(pts, pts[1:]):
        d = (q - p)
        for i in range(int(d.length / 3.2) + 1):
            o = p + d.normalized() * min(d.length, 0.3 + i * 3.2)
            b.tube([o - d.normalized() * 0.07, o + d.normalized() * 0.07], [r * 1.28] * 2, 9, WORN)


def halls():
    b = Builder()
    rnd = random.Random(44)
    R = CFG["rooms"]
    basin = CFG["basin"]
    hall, floor = R[0], R[-1]
    low_at = lambda x, z: next(floor_at(r, x, z) for r in R if r["minX"] <= x <= r["maxX"] and r["minZ"] <= z <= r["maxZ"])
    SEAMS[:] = [(n["x"] - math.sin(n["yaw"]) * 0.75, low_at(n["x"], n["z"]) + 1.2, n["z"] - math.cos(n["yaw"]) * 0.75, 1.5) for n in CFG["nodes"] if n["type"] == "ember"]
    door = CFG["door"]
    M = CFG["machines"]
    # Nothing is paved where something else is sunk into the floor.
    cuts = [c for c in M["channels"]["at"]] + [l[k] for l in M["lines"] for k in ("belt", "press")]
    FL = M["floor"]
    lanes = [{"minX": FL["minX"], "maxX": FL["maxX"], "minZ": FL["minZ"] + i * FL["wide"], "maxZ": FL["minZ"] + (i + 1) * FL["wide"]} for i in range(FL["lanes"])]
    cuts += lanes
    def skip(x, z):
        return any(c["minX"] - 0.2 < x < c["maxX"] + 0.2 and c["minZ"] - 0.2 < z < c["maxZ"] + 0.2 for c in cuts) or math.hypot(x - basin["x"], z - basin["z"]) < basin["r"] - 1.2
    for r in R:
        if r["name"] == "gateway":
            slab(b, rnd, r["minX"], r["maxX"], r["minZ"] - OUT_BY, r["maxZ"] + OUT_BY, r["y"][0], 1.75, skip)
        else:
            paving(b, rnd, r, skip)
    # Round what is sunk: bare iron under it, and a lip
    for c in cuts:
        y = next(floor_at(r, c["minX"] + 1, c["minZ"] + 1) for r in R if r["minX"] <= c["minX"] and r["maxX"] >= c["maxX"] and r["minZ"] <= c["minZ"] and r["maxZ"] >= c["maxZ"])
        x0, x1, z0, z1 = c["minX"], c["maxX"], c["minZ"], c["maxZ"]
        b.add([G(x0 - 1, y - 0.06, z0 - 1), G(x1 + 1, y - 0.06, z0 - 1), G(x1 + 1, y - 0.06, z1 + 1), G(x0 - 1, y - 0.06, z1 + 1)], [shade(SOOT, 0.55)] * 4, [UP] * 4, [(0, 1, 2, 3)])
        for p, q in (((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))):
            b.box(G(p[0], y + 0.0, p[1]), G(q[0], y + 0.0, q[1]), 0.22, 0.10, WORN, 4)

    # ---- The walls round the outside, all the way from the floor of each room to the top
    o = OUT_BY
    def outer(a, c, out, y0, piers=True, top=TOP):
        face(b, a, c, y0 - 0.3, top, out, rnd, BASALT)
        L = math.hypot(c[0] - a[0], c[1] - a[1])
        d = ((c[0] - a[0]) / L, (c[1] - a[1]) / L)
        y = y0 + 6.3
        girder(b, G(a[0] + out[0] * 0.2, y, a[1] + out[1] * 0.2), G(c[0] + out[0] * 0.2, y, c[1] + out[1] * 0.2), 0.6, 0.5)
        if piers:
            n = max(1, round(L / 8.5))
            for i in range(n):
                s = L * (i + 0.5) / n
                at = (a[0] + d[0] * s + out[0] * 0.1, a[1] + d[1] * s + out[1] * 0.1)
                stands.append((at, out, y0, top))

    stands = []
    W, E, N, S = -52 - o, 12 + o, 12 - o, 76 + o
    # The hall
    hx0, hx1, hz0, hz1 = hall["minX"] - o, hall["maxX"] + o, hall["minZ"] - o, hall["maxZ"] + o
    outer((hx0, hz0), (door["x"] - 2.6, hz0), (0, 1), 0, top=LID)
    outer((door["x"] + 2.6, hz0), (hx1, hz0), (0, 1), 0, top=LID)
    face(b, (door["x"] - 2.6, hz0), (door["x"] + 2.6, hz0), 4.5, LID, (0, 1), rnd, BASALT)
    outer((hx0, hz0), (hx0, hz1), (1, 0), 0, top=LID)
    outer((hx1, hz0), (hx1, hz1), (-1, 0), 0, top=LID)
    px0, px1 = R[1]["minX"] - o, R[1]["maxX"] + o
    face(b, (hx0, hz1), (px0, hz1), -0.3, LID, (0, -1), rnd, BASALT)
    face(b, (px1, hz1), (hx1, hz1), -0.3, LID, (0, -1), rnd, BASALT)
    for x, out in ((px0, (1, 0)), (px1, (-1, 0))):
        face(b, (x, hz1), (x, N), -0.3, LID, out, rnd, BASALT)
    face(b, (px0, N), (px1, N), LID, TOP, (0, 1), rnd, BASALT)
    over = random.Random(21)
    ceiling(b, over, hx0, hx1, hz0, hz1, LID)
    ceiling(b, over, px0, px1, hz1, N, LID)
    ceiling(b, over, W, E, N, S, TOP)
    # An iron lintel at either end of the passage
    for z, f in ((hz1, -1), (N, 1)):
        girder(b, G(px0 - 0.6, 4.6, z + f * 0.15), G(px1 + 0.6, 4.6, z + f * 0.15), 0.9, 0.6, RUST)
        for x in (px0 - 0.25, px1 + 0.25):
            pier(b, rnd, x, z + f * 0.1, 0, 4.2, 0.9)
    # Round the galleries
    outer((W, N), (px0, N), (0, 1), 0)
    outer((px1, N), (E, N), (0, 1), 0)
    for r in (R[4], R[5], R[6], R[7]):
        outer((W, max(N, r["minZ"] - (o if r is R[4] else 0))), (W, min(S, r["maxZ"] + (o if r is R[7] else 0))), (1, 0), min(r["y"]), r["name"] != "steps" and r["name"] != "furnaces")
    for r in (R[7], R[8], R[9], R[10]):
        outer((r["minX"] - (o if r is R[7] else 0), S), (r["maxX"] + (o if r is R[10] else 0), S), (0, -1), min(r["y"]), r["name"] != "steps" and r["name"] != "casting")
    for r in (R[10], R[11], R[12]):
        outer((E, r["minZ"] - (o if r is R[12] else 0)), (E, r["maxZ"] + (o if r is R[10] else 0)), (-1, 0), min(r["y"]), r["name"] != "steps")
    outer((E, N), (E, R[2]["maxZ"] + o), (-1, 0), 0)
    outer((E, R[2]["maxZ"] + o), (E, R[12]["minZ"] - o), (-1, 0), 0, piers=False)
    # Piers between the furnaces, and between the spouts over the channels
    F = [f["burns"] for f in M["furnaces"] if not f.get("foreman")]
    for z in [F[0]["minZ"] - 1.7] + [(p["maxZ"] + q["minZ"]) / 2 for p, q in zip(F, F[1:])] + [F[-1]["maxZ"] + 1.7]:
        stands.append(((W + 0.1, z), (1, 0), -4, TOP))
    C = [c for c in M["channels"]["at"] if not c.get("foreman")]
    xs = sorted((c["minX"] + c["maxX"]) / 2 for c in C)
    for x in [xs[0] - 3] + [(p + q) / 2 for p, q in zip(xs, xs[1:])] + [xs[-1] + 3]:
        stands.append(((x, S - 0.1), (0, -1), -8, TOP))
    for (x, z), _, y0, top in stands:
        if any(math.hypot(x - s[0], z - s[2]) < 2 and abs(s[1] - 1.2 - y0) < 1 for s in SEAMS):
            continue
        pier(b, rnd, x, z, y0, top - 0.4, 1.0)

    # What the wheels on the east wall hang on, and what carries the shaft across under the crane
    for w in CFG["wheels"]:
        b.box(G(E - 0.25, w["y"] - 1.3, w["z"]), G(E - 0.25, w["y"] + 1.3, w["z"]), 0.9, 0.5, RUST, 3)
        b.log(G(E, w["y"], w["z"]), G(E - 0.72, w["y"], w["z"]), 0.5, 0.42, IRON, 14, 0, 1, WORN)
        for s in (-1, 1):
            for t in (-1, 1):
                b.log(G(E - 0.5, w["y"] + s * 1.05, w["z"] + t * 0.28), G(E - 0.57, w["y"] + s * 1.05, w["z"] + t * 0.28), 0.09, 0.06, WORN, 6, 0, 1, WORN)
    last = CFG["wheels"][-1]
    for x in [W + 0.3] + [-46 + 11 * i for i in range(6)]:
        b.box(G(x, last["y"] - 0.35, last["z"]), G(x, 10.1, last["z"]), 0.34, 0.5, IRON, 2)
        b.box(G(x - 0.22, last["y"], last["z"]), G(x + 0.22, last["y"], last["z"]), 0.72, 0.72, RUST, 1)

    # ---- The pit: its four walls, from its floor up to the galleries round it
    low = floor["y"][0]
    fx0, fx1, fz0, fz1 = floor["minX"] - o, floor["maxX"] + o, floor["minZ"] - o, floor["maxZ"] + o
    gate = R[13]
    lip = 0.02
    face(b, (fx0, fz0), (fx1, fz0), low - 0.3, lip, (0, 1), rnd, BASALT)
    for r in R[4:8]:  # the west side steps down with the gallery above it
        z0, z1 = max(fz0, r["minZ"]), min(fz1, r["maxZ"])
        if z1 > z0:
            n = 1 if "along" not in r else 16
            for i in range(n):
                p, q = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
                face(b, (fx0, p), (fx0, q), low - 0.3, floor_at(r, 0, (p + q) / 2) + lip, (1, 0), rnd, BASALT, tall=1.05 if n == 1 else 1.3)
    for r in R[7:11]:
        x0, x1 = max(fx0, r["minX"]), min(fx1, r["maxX"])
        if x1 > x0:
            n = 1 if "along" not in r else 16
            for i in range(n):
                p, q = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
                face(b, (p, fz1), (q, fz1), low - 0.3, floor_at(r, (p + q) / 2, 0) + lip, (0, -1), rnd, BASALT, tall=1.05 if n == 1 else 1.3)
    # East: under the long stairs, and the wall with the gate in it, which has a landing behind it
    WALL = 4.6
    for side, out in ((fx1, (-1, 0)), (R[12]["minX"] - o, (1, 0))):
        for z0, z1 in ((fz0 if out[0] < 0 else R[12]["minZ"] - o, gate["minZ"] - o), (gate["maxZ"] + o, R[12]["maxZ"])):
            face(b, (side, z0), (side, z1), low - 0.3, low + WALL, out, rnd, BASALT)
    n = 24
    for i in range(n):
        z0, z1 = R[11]["minZ"] + (fz1 - R[11]["minZ"]) * i / n, R[11]["minZ"] + (fz1 - R[11]["minZ"]) * (i + 1) / n
        y = max(low + 0.2, floor_at(R[11], 0, (z0 + z1) / 2))
        face(b, (fx1, z0), (fx1, z1), low - 0.3, y + lip, (-1, 0), rnd, BASALT, tall=1.2)
    for z in (gate["minZ"] - o, gate["maxZ"] + o):
        f = 1 if z < 36 else -1
        face(b, (fx1, z), (R[12]["minX"] - o, z), low - 0.3, low + WALL, (0, f), rnd, BASALT)
        for x in (fx1 - 0.15, R[12]["minX"] - o + 0.15):
            pier(b, rnd, x, z - f * 0.4, low, low + WALL + 0.9, 1.1)
    for x in (fx1 - 0.2, R[12]["minX"] - o + 0.2):
        girder(b, G(x, low + WALL + 0.5, gate["minZ"] - 1.6), G(x, low + WALL + 0.5, gate["maxZ"] + 1.6), 0.9, 0.5, RUST)
    # The tops of those walls
    for z0, z1 in ((fz0, gate["minZ"] - o), (gate["maxZ"] + o, R[12]["maxZ"])):
        b.box(G((fx1 + R[12]["minX"] - o) / 2, low + WALL - 0.05, z0), G((fx1 + R[12]["minX"] - o) / 2, low + WALL - 0.05, z1), R[12]["minX"] - o - fx1 + 0.3, 0.16, BASALT, 6)
    # Behind the landing at the bottom, up to the one at the top
    face(b, (R[12]["minX"] - o, R[12]["minZ"] - o), (E, R[12]["minZ"] - o), low - 0.3, lip, (0, 1), rnd, BASALT)
    # Girders set into the walls of the pit, and pipes down them
    for y in (-3.2, -8.6):
        girder(b, G(fx0, y, fz0 + 0.15), G(fx1, y, fz0 + 0.15), 0.6, 0.5)
    girder(b, G(fx0 + 0.15, -8.6, fz0), G(fx0 + 0.15, -8.6, fz1), 0.6, 0.5)
    for x in (-36, -14, -6):
        pipe(b, [G(x, 0.6, fz0 - 0.5), G(x, 0.6, fz0 + 0.45), G(x, low + 0.4, fz0 + 0.45)], 0.22, RUST if x == -14 else IRON)

    # ---- The edges of the galleries
    e = 0.55
    zn, xw, zs, xe = 25 + e, -39 + e, 63 - e, -1 - e
    rail(b, G(xw, 0, zn), G(xe, 0, zn))
    rail(b, G(xe, 0, zn + 0.0), G(E - 0.2, 0, zn))
    for r in R[5:7]:
        rail(b, G(xw, floor_at(r, 0, max(zn, r["minZ"])), max(zn, r["minZ"])), G(xw, floor_at(r, 0, min(zs, r["maxZ"])), min(zs, r["maxZ"])))
    for r in R[8:10]:
        x0, x1 = max(xw, r["minX"]), min(xe, r["maxX"])
        rail(b, G(x0, floor_at(r, x0, 0), zs), G(x1, floor_at(r, x1, 0), zs))
    r = R[11]
    rail(b, G(xe, floor_at(r, 0, r["minZ"] + 3), r["minZ"] + 3), G(xe, floor_at(r, 0, zs), zs))

    # ---- The basin: a curb of iron plates round it
    k = 28
    for i in range(k):
        a, c = i / k * math.tau, (i + 1) / k * math.tau
        P = lambda t, r, y: G(basin["x"] + math.cos(t) * r, low + y, basin["z"] + math.sin(t) * r)
        r0, r1 = basin["r"] - 0.75, basin["r"] - 0.1
        col = shade(IRON if i % 2 else RUST, rnd.uniform(0.9, 1.2))
        m = G(math.cos((a + c) / 2), 0, math.sin((a + c) / 2))
        b.add([P(a, r0, 0.95), P(c, r0, 0.95), P(c, r1, 0.9), P(a, r1, 0.9)], [shade(col, 1.15)] * 4, [UP] * 4, [(0, 1, 2, 3)])
        b.add([P(a, r1, 0.9), P(c, r1, 0.9), P(c, r1 + 0.1, -0.1), P(a, r1 + 0.1, -0.1)], [col] * 4, [m] * 4, [(0, 1, 2, 3)])
        b.add([P(a, r0, 0.95), P(c, r0, 0.95), P(c, r0, 0.0), P(a, r0, 0.0)], [shade(col, 0.6)] * 4, [-m] * 4, [(0, 1, 2, 3)])
        o2 = P(a, r1 + 0.06, 0.6)
        b.log(o2, o2 + G(math.cos(a), 0, math.sin(a)) * 0.05, 0.06, 0.04, WORN, 6, 0, 1, WORN)

    # ---- The mouths of the furnaces: an iron collar in the wall, and the hopper that feeds it
    for f in M["furnaces"]:
        q, w = f["burns"], f["way"]
        y = -4
        c = (W, (q["minZ"] + q["maxZ"]) / 2)
        side = (-w[1], w[0])
        P = lambda s, h, o: G(c[0] + side[0] * s + w[0] * o, y + h, c[1] + side[1] * s + w[1] * o)
        for s in (-1, 1):
            b.box(P(s * 2.05, -0.1, 0.35), P(s * 2.05, 3.5, 0.35), 0.75, 0.75, IRON, 3)
            for h in (0.5, 1.5, 2.5):
                b.log(P(s * 2.05, h, 0.72), P(s * 2.05, h, 0.79), 0.08, 0.05, WORN, 6, 0, 1, WORN)
        b.box(P(-2.55, 3.55, 0.4), P(2.55, 3.55, 0.4), 0.95, 0.75, RUST, 4)
        b.box(P(-1.7, 0.12, 0.5), P(1.7, 0.12, 0.5), 1.1, 0.3, WORN, 3)
        b.add([P(-1.7, 0, 0.12), P(1.7, 0, 0.12), P(1.7, 3.2, 0.12), P(-1.7, 3.2, 0.12)], [(0.004, 0.003, 0.003)] * 4, [G(w[0], 0, w[1])] * 4, [(0, 1, 2, 3)])
        for s in (-1.1, -0.37, 0.37, 1.1):  # the grate
            b.box(P(s, 0.2, 0.32), P(s, 1.15, 0.32), 0.09, 0.09, IRON, 1)
        b.box(P(-1.6, 1.15, 0.32), P(1.6, 1.15, 0.32), 0.1, 0.12, IRON, 2)
        pipe(b, [P(1.1, 3.9, 0.35), P(1.1, 7.2, 0.35)], 0.34, RUST)
        pipe(b, [P(-1.1, 3.9, 0.35), P(-1.1, 5.4, 0.35), P(-3.6, 5.4, 0.35)], 0.2, IRON)
    # And at both ends of every belt on the lowest floor, smaller, for it to run into
    for l in lanes:
        z = (l["minZ"] + l["maxZ"]) / 2
        for x, d in ((fx0, 1), (fx1, -1)):
            for s in (-1, 1):
                b.box(G(x + d * 0.3, low - 0.1, z + s * 1.72), G(x + d * 0.3, low + 2.3, z + s * 1.72), 0.6, 0.42, IRON, 2)
                for h in (0.4, 1.2, 2.0):
                    b.log(G(x + d * 0.6, low + h, z + s * 1.72), G(x + d * 0.66, low + h, z + s * 1.72), 0.07, 0.045, WORN, 6, 0, 1, WORN)
            b.box(G(x + d * 0.34, low + 2.4, z - 2.1), G(x + d * 0.34, low + 2.4, z + 2.1), 0.75, 0.5, RUST, 3)
    # ---- The spouts over the channels, each fed by a pot on the wall
    for c in C:
        x = (c["minX"] + c["maxX"]) / 2
        b.box(G(x - 1.5, -8 + 2.6, S - 0.35), G(x + 1.5, -8 + 2.6, S - 0.35), 0.9, 0.35, RUST, 2)
        for s in (-1, 1):
            b.box(G(x + s * 1.25, -8 + 2.95, S - 0.1), G(x + s * 1.0, -8 + 2.75, S - 1.9), 0.18, 0.55, IRON, 2)
            b.box(G(x + s * 1.35, -8, S - 0.3), G(x + s * 1.35, -8 + 2.5, S - 0.3), 0.3, 0.3, IRON, 2)
        b.box(G(x, -8 + 2.72, S - 0.1), G(x, -8 + 2.5, S - 1.9), 2.1, 0.12, shade(IRON, 0.7), 2)
        pipe(b, [G(x, -8 + 5.2, S - 0.5), G(x, TOP, S - 0.5)], 0.5, IRON)
        b.log(G(x, -8 + 3.5, S - 0.6), G(x, -8 + 5.2, S - 0.6), 0.55, 1.15, IRON, 12, 0, 2, RUST)
        # The lip it runs over, out past the edge of the gallery
        for s in (-1, 1):
            b.box(G(x + s * 1.3, -7.95, 63.2), G(x + s * 1.1, -8.05, 61.2), 0.16, 0.5, IRON, 1)
        b.box(G(x, -8.1, 63.3), G(x, -8.2, 61.2), 2.4, 0.12, IRON, 1)

    # ---- What was being made, where it was left
    def bucket(x, y, z, r=0.17, tip=0.0, yaw=0.0):
        up = UP * math.cos(tip) + G(math.cos(yaw), 0, math.sin(yaw)) * math.sin(tip)
        o = G(x, y + (r if tip else 0), z)
        b.tube([o, o + up * r * 2], [r * 0.8, r * 1.1], 12, IRON if rnd.random() < 0.6 else RUST)
        b.tube([o + up * r * 1.95, o + up * r * 2.05], [r * 1.16] * 2, 12, WORN)
        b.tube([o + up * r * 1.9, o + up * 0.03], [r * 1.0, r * 0.7], 12, shade(IRON, 0.3))

    # Buckets, which is what they were making the day they stopped
    for cx, cz, yaw, n in ((-12.6, -3.5, 0, 5), (12.4, -19, 0, 6), (-50.9, 21.4, 0, 4), (10.9, 17.4, 0, 5), (-12, 2.4, 1, 4)):
        for i in range(n):
            x, z = cx + (i * 0.5 if yaw else 0), cz + (0 if yaw else i * 0.5)
            for k in range(rnd.randrange(2, 7)):
                bucket(x + rnd.uniform(-0.02, 0.02), k * 0.13, z + rnd.uniform(-0.02, 0.02))
        bucket(cx + 0.9 * (1 if cx < 0 else -1), 0, cz - 0.5, 0.17, 1.5, rnd.uniform(0, 6))

    # The hall's own columns, and the girders they carry
    for c in CFG["columns"]:
        pier(b, rnd, c["x"], c["z"], 0, 7.6, 1.25)
        for k in range(4):
            a = k * math.pi / 2
            o2 = G(c["x"] + math.cos(a) * 0.5, 6.2, c["z"] + math.sin(a) * 0.5)
            b.box(o2, o2 + G(math.cos(a) * 1.3, 1.5, math.sin(a) * 1.3), 0.25, 0.25, IRON, 2)
    for x in (-8, 8):
        girder(b, G(x, 7.9, hz0), G(x, 7.9, hz1), 0.7, 0.5)
    for z in (-21, -9):
        girder(b, G(hx0, 7.9, z), G(hx1, 7.9, z), 0.7, 0.5)
    # Rails from the doors to the first gallery, let into the floor
    for s in (-0.55, 0.55):
        b.tube([G(4.6 + s, 0.02, -30), G(4.6 + s, 0.02, 4), G(4.6 + s, 0.02, 16)], [0.045] * 3, 5, WORN)
    for i in range(38):
        z = -29.6 + i * 1.2
        b.box(G(4.6 - 0.8, 0.0, z), G(4.6 + 0.8, 0.0, z), 0.2, 0.05, RUST, 1)

    def stack(x, y, z, yaw, n, kind):
        d, s = G(math.cos(yaw), 0, math.sin(yaw)), G(-math.sin(yaw), 0, math.cos(yaw))
        for i in range(n):
            row, k = divmod(i, 4)
            o = G(x, y + 0.12 + row * 0.2, z) + (s if row % 2 else d) * ((k - 1.5) * 0.3)
            e = (d if row % 2 else s) * 0.55
            b.box(o - e, o + e, 0.24, 0.17, WORN if kind else RUST, 1, 0.01)
    for x, y, z, yaw, n, kind in ((-10.5, 0, -14, 0.2, 14, 1), (-11.6, 0, -12.2, 0.5, 9, 0), (10.8, 0, -4, 1.2, 16, 1), (10.6, 0, 22.8, 0.1, 12, 0), (-50.2, 0, 23.2, 0.3, 15, 1), (-41.2, -4, 74, 0.8, 12, 0), (10.4, -8, 65, 0.1, 16, 1), (10.6, -14, 40.8, 0.4, 13, 1), (-5.4, -14, 29, 0.9, 9, 0)):
        stack(x, y, z, yaw, n, kind)
    # Round each gap, the rock that was always there, and under it what came away
    heap = random.Random(9)
    for (x, y, z, r), n in zip(SEAMS, [n for n in CFG["nodes"] if n["type"] == "ember"]):
        out, along = G(math.sin(n["yaw"]), 0, math.cos(n["yaw"])), G(math.cos(n["yaw"]), 0, -math.sin(n["yaw"]))
        for i in range(15):
            a, s = i / 15 * math.tau, heap.uniform(0.35, 0.7)
            b.block(G(x, y, z) + along * math.cos(a) * r * 0.92 + UP * math.sin(a) * r * 0.85 - out * 0.05, (s, s, s * 0.8), mix(BASALT, RUST, heap.uniform(0, 0.25)), heap, heap.uniform(0, 3), 0.2)
        for i in range(9):
            s = heap.uniform(0.15, 0.5) * (1 if i < 5 else 0.5)
            b.block(G(x, y - 1.2 + s * 0.3, z) + along * heap.choice((-1, 1)) * heap.uniform(0.6, 1.6) + out * heap.uniform(0.3, 1.1), (s * 1.3, s, s * 0.7), BASALT, heap, heap.uniform(0, 3), 0.14)
    # A length of track under each cart that isn't on the line from the doors
    for n in CFG["nodes"]:
        if n["type"] == "oreCart" and abs(n["x"] - 4.6) > 0.1:
            y, d, s = low_at(n["x"], n["z"]), G(math.sin(n["yaw"]), 0, math.cos(n["yaw"])), G(math.cos(n["yaw"]), 0, -math.sin(n["yaw"]))
            o = G(n["x"], y, n["z"])
            for k in (-0.55, 0.55):
                b.tube([o + s * k - d * 2 + UP * 0.02, o + s * k + d * 2 + UP * 0.02], [0.045] * 2, 5, WORN)
            for k in range(4):
                b.box(o + d * (k * 1.2 - 1.8) - s * 0.8, o + d * (k * 1.2 - 1.8) + s * 0.8, 0.2, 0.05, RUST, 1)
    for l in M["lines"]:
        frame(b, l, next(r for r in R if r["minX"] <= l["press"]["minX"] and r["maxX"] >= l["press"]["maxX"] and r["minZ"] <= l["press"]["minZ"] and r["maxZ"] >= l["press"]["maxZ"])["y"][0])
    b.occlude(floor=0.28, ground=False, reach=2.0)
    face_out(b)
    b.export(OUT, "halls")
    compact(f"{OUT}/halls.glb")


# --------------------------------------------------------------------------
# The presses

LIFT = 4.4  # how far a head comes down


def sizes(l):
    """Across the belt, and along it."""
    w, d = l["press"]["maxX"] - l["press"]["minX"], l["press"]["maxZ"] - l["press"]["minZ"]
    return (d, w) if l["way"][0] else (w, d)


def frame(b, l, y):
    """What a press slides in: two columns and the crosshead over them, with the cylinders that drive it."""
    across, along = sizes(l)
    c = l["press"]
    cx, cz = (c["minX"] + c["maxX"]) / 2, (c["minZ"] + c["maxZ"]) / 2
    P = (lambda s, h, t: G(cx + t, y + h, cz + s)) if l["way"][0] else (lambda s, h, t: G(cx + s, y + h, cz + t))
    for s in (-1, 1):
        x = s * (across / 2 + 0.15)
        b.box(P(x, -0.1, -0.35), P(x, 8.4, -0.35), 0.5, 0.34, IRON, 6)
        b.box(P(x, -0.1, 0.35), P(x, 8.4, 0.35), 0.5, 0.34, IRON, 6)
        b.box(P(x, 0, 0), P(x, 8.2, 0), 0.2, 0.5, shade(IRON, 0.5), 4)
        b.box(P(x, 0.25, -0.75), P(x, 0.25, 0.75), 0.75, 0.55, RUST, 2)
        for h in (2.2, 4.6, 6.8):
            b.box(P(x, h, -0.6), P(x, h, 0.6), 0.6, 0.2, RUST, 1)
            b.log(P(x, h, 0.6), P(x, h, 0.67), 0.07, 0.05, WORN, 6, 0, 1, WORN)
    for h, w, t in ((8.0, 1.2, 0.18), (8.55, 0.3, 0.95), (9.1, 1.2, 0.18)):
        b.box(P(-across / 2 - 0.5, h, 0), P(across / 2 + 0.5, h, 0), w, t, RUST if w > 1 else IRON, max(3, round(across / 2)))
    n = max(2, round(across / 3.5))
    for i in range(n):
        x = ((i + 0.5) / n - 0.5) * across
        b.tube([P(x, 7.5, 0), P(x, 9.6, 0), P(x, 9.8, 0)], [0.42, 0.42, 0.3], 12, WORN)


def heads():
    """One for each line, on its origin, with its length across the belt along x."""
    for i, l in enumerate(CFG["machines"]["lines"]):
        b = Builder()
        across, along = sizes(l)
        w, d, tall = across - 0.35, along - 0.2, 2.5
        plate = lambda x0, x1, y0, y1, z, out, thick, color: b.box(G(x0, (y0 + y1) / 2, z + out * thick / 2), G(x1, (y0 + y1) / 2, z + out * thick / 2), thick, y1 - y0, color, max(1, round((x1 - x0) / 0.8)), 0.003)
        b.box(G(-w / 2, tall / 2, 0), G(w / 2, tall / 2, 0), d - 0.3, tall, IRON, max(2, round(w)))
        # The sole, which shines from use, and bands round it
        b.box(G(-w / 2, 0.2, 0), G(w / 2, 0.2, 0), d, 0.4, WORN, max(2, round(w)))
        b.box(G(-w / 2, tall - 0.15, 0), G(w / 2, tall - 0.15, 0), d, 0.3, RUST, max(2, round(w)))
        n = max(2, round(w / 1.5))
        for f in (-1, 1):
            for k in range(n + 1):
                x = (k / n - 0.5) * (w - 0.24)
                b.box(G(x, 0.4, f * (d / 2 - 0.09)), G(x, tall - 0.3, f * (d / 2 - 0.09)), 0.24, 0.16, RUST, 2)
                for y in (0.2, 0.75, 1.3, 1.85, tall - 0.15):
                    b.log(G(x, y, f * (d / 2 - 0.02)), G(x, y, f * (d / 2 + 0.05)), 0.07, 0.045, WORN, 6, 0, 1, WORN)
        m = max(2, round(across / 3.5))
        for k in range(m):
            x = ((k + 0.5) / m - 0.5) * across
            b.log(G(x, tall, 0), G(x, tall + 0.3, 0), 0.5, 0.42, IRON, 12, 0, 1, IRON)
            b.log(G(x, tall + 0.2, 0), G(x, tall + LIFT + 1.6, 0), 0.22, 0.22, WORN, 10, 0, 3, WORN)
        b.occlude(floor=0.4, ground=False)
        face_out(b)
        b.export(OUT, f"press_{i}")


def stamp():
    """One of the Foreman's presses: a plate as big as the piece of belt it comes down on, and the two rods it hangs from, which go up through the roof."""
    f = CFG["machines"]["floor"]
    w, d = (f["maxX"] - f["minX"] - f["ends"] * 2) / f["columns"] - 0.3, f["wide"] - 0.35
    b = Builder()
    b.box(G(-w / 2, 0.2, 0), G(w / 2, 0.2, 0), d, 0.4, WORN, 5)
    b.box(G(-w / 2 + 0.15, 0.6, 0), G(w / 2 - 0.15, 0.6, 0), d - 0.3, 0.45, IRON, 5)
    for s in (-1, 1):
        b.box(G(-w / 2 + 0.1, 0.9, s * d * 0.3), G(w / 2 - 0.1, 0.9, s * d * 0.3), 0.34, 0.26, RUST, 4)
        b.box(G(s * w * 0.27, 1.05, -d / 2 + 0.2), G(s * w * 0.27, 1.05, d / 2 - 0.2), 0.5, 0.3, RUST, 4)
        for k in range(6):
            x = (k / 5 - 0.5) * (w - 0.5)
            b.log(G(x, 0.2, s * (d / 2 - 0.02)), G(x, 0.2, s * (d / 2 + 0.05)), 0.09, 0.06, WORN, 6, 0, 1, WORN)
        b.log(G(s * 1.5, 1.1, s * 1.3), G(s * 1.5, 1.6, s * 1.3), 0.4, 0.3, IRON, 12, 0, 1, IRON)
        b.log(G(s * 1.5, 1.5, s * 1.3), G(s * 1.5, 27, s * 1.3), 0.17, 0.17, WORN, 10, 0, 6, WORN)
    b.occlude(floor=0.5, ground=False, reach=0.9)
    face_out(b)
    b.export(OUT, "stamp")


def wheels():
    """The wheels on the east wall. They face +z, turn about it, and have a tooth on +x. The last has the shaft on it, which goes the whole way across."""
    for w, c in enumerate(CFG["wheels"]):
        b, n = Builder(), c["teeth"]
        R, thick = n / 4, 0.42
        root, tip, inner, hub = R - 0.3, R + 0.24, R - 0.8, 0.34 + R * 0.06
        pitch = math.tau / n
        at = lambda a, r, z: G(math.cos(a) * r, math.sin(a) * r, z)
        front = G(0, 0, 1)
        for i in range(n):
            a = i * pitch
            edge = [(a - 0.5 * pitch, root), (a - 0.27 * pitch, root), (a - 0.14 * pitch, tip), (a + 0.14 * pitch, tip), (a + 0.27 * pitch, root), (a + 0.5 * pitch, root)]
            q = 0.9 + 0.25 * noise.noise(at(a, 2, w * 5))
            for (a0, r0), (a1, r1) in zip(edge, edge[1:]):
                P = [at(a0, r0, thick / 2), at(a0, r0, -thick / 2), at(a1, r1, -thick / 2), at(a1, r1, thick / 2)]
                m = (P[3] - P[0]).cross(front).normalized()
                top = r0 == r1 == tip
                b.add(P, [shade(WORN if top else IRON, q * (1.3 if top else 0.8))] * 4, [m] * 4, [(0, 1, 2, 3)])
                b.add([at(a0, inner, thick / 2), at(a0, r0, thick / 2), at(a1, r1, thick / 2), at(a1, inner, thick / 2)], [shade(IRON, q * 0.9), shade(IRON, q * 1.15), shade(IRON, q * 1.15), shade(IRON, q * 0.9)], [front] * 4, [(0, 1, 2, 3)])
            b.add([at(a - pitch / 2, inner, thick / 2), at(a - pitch / 2, inner, -thick / 2), at(a + pitch / 2, inner, -thick / 2), at(a + pitch / 2, inner, thick / 2)], [shade(IRON, 0.6)] * 4, [-at(a, 1, 0)] * 4, [(0, 1, 2, 3)])
        # A raised band round the rim, with a stud to every other tooth
        for r in (inner + 0.06, root - 0.06):
            b.tube([at(k / 48 * math.tau, r, thick / 2) for k in range(49)], [0.045] * 49, 5, RUST)
        for i in range(0, n, 2):
            o = at((i + 0.5) * pitch, (inner + root) / 2, thick / 2)
            b.log(o, o + front * 0.07, 0.085, 0.055, WORN, 6, 0, 1, WORN)
        spokes = 8 if n > 20 else 6 if n > 10 else 4
        for k in range(spokes):
            d = at((k + 0.5) / spokes * math.tau, 1, 0)
            b.box(d * hub * 0.7, d * (inner + 0.05), 0.2, 0.16 + R * 0.06, RUST, 4)
            b.box(d * hub * 0.7 + front * 0.11, d * (inner + 0.05) + front * 0.11, 0.1, 0.1, IRON, 3)
        b.log(front * -0.3, front * 0.34, hub, hub * 0.9, IRON, 18, 0, 1, WORN)
        for k in range(6):
            o = at(k / 6 * math.tau, hub * 0.62, 0.34)
            b.log(o, o + front * 0.06, 0.07, 0.05, WORN, 6, 0, 1, WORN)
        b.occlude(floor=0.45, ground=False, reach=0.9)
        if w == len(CFG["wheels"]) - 1:
            long = 63.4
            b.log(front * 0.3, front * long, 0.17, 0.17, WORN, 10, 0, 24, WORN)
            # Collars, bolted on, by which you can see it turn
            for k in range(21):
                z = 2 + k * 3
                b.box(front * z, front * (z + 0.3), 0.52, 0.52, RUST, 1)
                b.box(G(-0.36, 0, z + 0.15), G(0.36, 0, z + 0.15), 0.12, 0.12, WORN, 1)
        face_out(b)
        b.export(OUT, f"wheel_{w}")


def carts():
    """An iron tub on four wheels, heaped with ore or with the dust of it in the bottom. Its length is along z."""
    for name in ("cart", "cart_empty"):
        b, rnd = Builder(), random.Random(12)
        LOW, HIGH = (0.40, 0.66), (0.60, 0.92)  # half across and half along, at the floor of the tub and at its rim
        y0, y1 = 0.46, 1.16
        ring = lambda k, y, t=0: [G(sx * (k[0] - t), y, sz * (k[1] - t)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for t, c, inside in ((0, IRON, 1), (0.05, shade(IRON, 0.55), -1)):
            lo, hi = ring(LOW, y0 + t, t), ring(HIGH, y1, t)
            for i, m in enumerate((G(0, 0, -1), G(1, 0, 0), G(0, 0, 1), G(-1, 0, 0))):
                j = (i + 1) % 4
                b.add([lo[i], lo[j], hi[j], hi[i]], [shade(c, 0.7), shade(c, 0.75), shade(c, 1.1), c], [m * inside - UP * 0.3 * inside] * 4, [(0, 1, 2, 3)])
            b.add(lo, [shade(c, 0.6)] * 4, [UP * -inside] * 4, [(0, 1, 2, 3)])
        rim, foot = ring(HIGH, y1), ring(LOW, y0)
        for i in range(4):
            j = (i + 1) % 4
            b.box(rim[i], rim[j], 0.09, 0.08, WORN, 3, 0.006)
            b.box(foot[i], rim[i], 0.09, 0.09, RUST, 2)
            b.box(foot[i].lerp(rim[i], 0.5), foot[j].lerp(rim[j], 0.5), 0.05, 0.1, RUST, 3)
            for k in range(1, 6):
                o = foot[i].lerp(rim[i], 0.5).lerp(foot[j].lerp(rim[j], 0.5), k / 6)
                d = G((0, 1, 0, -1)[i], 0, (-1, 0, 1, 0)[i])
                b.log(o, o + d * 0.045, 0.026, 0.016, WORN, 6, 0, 1, WORN)
        # The frame it rides on, with a buffer and a ring at either end
        for s in (-1, 1):
            b.box(G(s * 0.32, 0.38, -0.95), G(s * 0.32, 0.38, 0.95), 0.1, 0.14, IRON, 3)
            b.box(G(-0.4, 0.38, s * 0.95), G(0.4, 0.38, s * 0.95), 0.1, 0.16, RUST, 2)
            b.log(G(0, 0.38, s * 0.98), G(0, 0.38, s * 1.1), 0.05, 0.08, WORN, 8, 0, 1, WORN)
            b.log(G(-0.62, 0.24, s * 0.48), G(0.62, 0.24, s * 0.48), 0.035, 0.035, WORN, 6, 0, 1, WORN)
            for f in (-1, 1):
                b.log(G(f * 0.50, 0.24, s * 0.48), G(f * 0.58, 0.24, s * 0.48), 0.2, 0.2, RUST, 16, 0, 1, IRON)
                b.log(G(f * 0.47, 0.24, s * 0.48), G(f * 0.50, 0.24, s * 0.48), 0.24, 0.24, RUST, 16, 0, 1, IRON)
                b.log(G(f * 0.58, 0.24, s * 0.48), G(f * 0.63, 0.24, s * 0.48), 0.06, 0.05, WORN, 8, 0, 1, WORN)
        ROCK, ORE = of("stone", (0.20, 0.175, 0.16)), of("metal", (0.36, 0.17, 0.085))
        if name == "cart":
            b.add(ring((0.56, 0.88), 1.02), [shade(ROCK, 0.3)] * 4, [UP] * 4, [(0, 1, 2, 3)])
            for i in range(85):
                x, z, s = rnd.uniform(-0.47, 0.47), rnd.uniform(-0.78, 0.78), rnd.uniform(0.13, 0.3)
                up = 0.34 * (1 - (x / 0.6) ** 2) * (1 - (z / 0.95) ** 2)
                b.block(G(x, 1.02 + up * rnd.uniform(0.5, 1), z), (s, s * 0.85, s * 0.8), mix(ROCK, ORE, rnd.choice((0.1, 0.25, 0.7, 1))), rnd, rnd.uniform(0, 3), 0.2)
        else:
            for i in range(16):
                s = rnd.uniform(0.05, 0.12)
                b.block(G(rnd.uniform(-0.32, 0.32), y0 + 0.07, rnd.uniform(-0.55, 0.55)), (s, s, s * 0.7), mix(ROCK, ORE, rnd.random()), rnd, rnd.uniform(0, 3), 0.2)
        b.occlude(floor=0.35)
        face_out(b)
        b.export(OUT, name)


noise.seed_set(1)
if __name__ == "__main__":
    for make in (doors, halls, heads, stamp, wheels, carts):
        if not sys.argv[1:] or make.__name__ in sys.argv[1:]:
            make()

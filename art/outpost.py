"""Builds the town, the camps and the mine in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/outpost.py

Writes public/models/outpost/*.glb. Same rules as the forest: meters, vertex colors, seeded.
Points are written in game axes through G(x, up, front): +front is the side facing the player.
"""
import math
import random
import sys

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Matrix, Vector as V, noise

from kit import BARK, CUT, MOSS, UP, Builder, boulder, mix, of, out_dir, shade

OUT = out_dir("outpost")

WOOD = of("wood", (0.165, 0.128, 0.094))  # weathered, more gray than brown
DARK = of("wood", (0.095, 0.070, 0.050))
SAWN = of("wood", (0.250, 0.180, 0.108))
IRON = of("metal", (0.074, 0.067, 0.060))
STEEL = of("metal", (0.200, 0.205, 0.215))
RUST = (0.130, 0.058, 0.030)
THATCH = (0.185, 0.145, 0.082)
STONE = of("stone", (0.150, 0.140, 0.124))
CANVAS = of("cloth", (0.200, 0.172, 0.122))
ROPE = of("cloth", (0.210, 0.165, 0.095))
RED = of("cloth", (0.170, 0.020, 0.016))
WOLF = of("hair", (0.158, 0.143, 0.126))  # reads as wolf gray once the blue sky light is on it
BONE = of("bone", (0.400, 0.360, 0.270))
PAPER = (0.420, 0.370, 0.265)
CHAR = (0.016, 0.015, 0.014)
GOLD_DARK = of("metal", (0.300, 0.150, 0.030))
SOIL = (0.075, 0.060, 0.044)


def G(x, y, z):
    return V((x, -z, y))


def save(b, name, floor=0.42, **ao):
    b.occlude(floor=floor, **ao)
    b.export(OUT, name)


def wrap(b, c, axis, r, turns=3, color=ROPE, t=0.025):
    """Rope lashed around a round post at c."""
    a = axis.cross(V((0.3, 1, 0.2))).normalized()
    o = axis.cross(a)
    n = turns * 7
    pts = [c + axis * (i / n - 0.5) * turns * t * 2.1 + (a * math.cos(i / 7 * math.tau) + o * math.sin(i / 7 * math.tau)) * r for i in range(n + 1)]
    b.tube(pts, [t] * len(pts), 4, color)


def lump(b, c, sx, sy, sz, color, rnd, rough=0.2, rings=5, sides=8):
    """A soft round shape: sacks, coals, skulls, heaps."""
    P, C, N = [], [], []
    off = V((rnd.uniform(0, 50), 0, 0))
    for i in range(rings + 1):
        th = math.pi * i / rings
        for k in range(sides):
            a = k / sides * math.tau
            d = V((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
            q = 1 + rough * noise.noise(d * 1.6 + off)
            P.append(c + V((d.x * sx, d.y * sy, d.z * sz)) * q)
            C.append(shade(color, 0.9 + 0.5 * noise.noise(d * 3 + off)))
            N.append(V((d.x / sx, d.y / sy, d.z / sz)))
    F = [(i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides) for i in range(rings) for k in range(sides)]
    b.add(P, C, N, F)


def masonry(b, rnd, x0, x1, z0, z1, height, moss=0.35, course=0.3, length=0.55, y0=0.0):
    """Rough stone courses filling a box. `height` may be a function of x, for broken tops."""
    top = height if callable(height) else lambda x: height
    row = 0
    y = y0
    while y < y0 + 8:
        x = x0 - (0.2 if row % 2 else 0)
        laid = False
        while x < x1 - 0.08:
            w = min(length * rnd.uniform(0.7, 1.35), x1 - x)
            lo = max(x, x0)
            w -= lo - x
            mid = lo + w / 2
            if w > 0.08 and y + course * 0.6 < y0 + top(mid):
                last = y + course * 1.6 > y0 + top(mid)
                b.block(G(mid, y + course / 2, (z0 + z1) / 2), (w * 1.03, abs(z1 - z0), course * 1.08), STONE, rnd, wear=0.07, moss=moss if last else 0)
                laid = True
            x = lo + w
        if not laid:
            return
        y += course
        row += 1


def thatch(b, rnd, x0, x1, low, high, rows=6, color=THATCH, lip=0.3):
    """One slope of thatch between two (y, z) edges, laid in shaggy overlapping rows."""
    lo, hi = G(0, *low), G(0, *high)
    up = (hi - lo).normalized()
    nrm = up.cross(V((1, 0, 0)))
    if nrm.z < 0:
        nrm = -nrm
    n = max(6, int((x1 - x0) / 0.12))
    for r in range(rows):
        a = lo.lerp(hi, r / rows)
        z = lo.lerp(hi, min(1, (r + 1.35) / rows))
        for k in range(n):
            xa, xb = x0 + (x1 - x0) * k / n - 0.03, x0 + (x1 - x0) * (k + 1) / n + 0.03
            drop = -up * rnd.uniform(0, lip) * rnd.random()
            thick = nrm * rnd.uniform(0.13, 0.22)
            q = rnd.uniform(0.65, 1.2)
            m = max(0, noise.noise(V((xa * 0.7, r * 0.6, 3)))) * 0.7
            c = mix(shade(color, q), MOSS, min(0.7, m))
            X = V((1, 0, 0))
            P = [a + X * xa + drop + thick * 0.4, a + X * xb + drop * 0.7 + thick * 0.4, z + X * xb + thick * 0.7, z + X * xa + thick * 0.7]
            tilt = X * rnd.uniform(-0.25, 0.25)
            b.add(P, [shade(c, 0.6), shade(c, 0.6), c, c], [nrm + tilt] * 4, [(0, 1, 2, 3)])
            b.add([P[0], P[1], a + X * xb - nrm * 0.05, a + X * xa - nrm * 0.05], [shade(c, 0.5)] * 2 + [shade(c, 0.25)] * 2, [-up] * 4, [(0, 1, 2, 3)])
    under = [lo + V((x0, 0, 0)), lo + V((x1, 0, 0)), hi + V((x1, 0, 0)), hi + V((x0, 0, 0))]
    b.add([p - nrm * 0.05 for p in under], [shade(color, 0.35)] * 4, [-nrm] * 4, [(3, 2, 1, 0)])


def boards(b, rnd, x0, x1, low, high, rows=5, color=WOOD, gone=0.0, wide=0.34):
    """One slope of split shingles: short boards in overlapping rows, some slipped or missing."""
    lo, hi = G(0, *low), G(0, *high)
    up = (hi - lo).normalized()
    nrm = up.cross(V((1, 0, 0)))
    if nrm.z < 0:
        nrm = -nrm
    X = V((1, 0, 0))
    step = (hi - lo).length / rows
    n = max(3, round((x1 - x0) / wide))
    for r in range(rows):
        for k in range(n):
            if rnd.random() < gone:
                continue
            x = x0 + (x1 - x0) * (k + 0.5) / n
            a = lo + up * (r * step - rnd.uniform(0, 0.12)) + X * (x + rnd.uniform(-0.03, 0.03)) + nrm * 0.10
            z = a + up * step * 1.25 - nrm * 0.07 + X * rnd.uniform(-0.05, 0.05)
            c = mix(shade(color, rnd.uniform(0.75, 1.2)), MOSS, max(0, noise.noise(V((x * 0.8, r * 0.5, 7)))) * 1.1)
            b.box(a, z, (x1 - x0) / n * rnd.uniform(0.86, 0.99), 0.045, c, 1, 0.012)
    for f in (0.12, 0.5, 0.88):  # battens the shingles hang on
        p = lo.lerp(hi, f) - nrm * 0.03
        b.box(p + X * x0, p + X * x1, 0.1, 0.08, DARK, 3)


def post(b, x, z, h, r=0.14, color=WOOD):
    b.log(G(x, -0.15, z), G(x + 0.03, h, z), r * 1.1, r, color, 7, 0.16, 3, moss_to=1.0)


def rail(b, p0, p1, r=0.1, color=WOOD):
    b.log(p0, p1, r, r * 0.9, color, 6, 0.12, 3)


# --------------------------------------------------------------------------
# Around the fire


def log_seat(b, rnd, half=1.1, r=0.25):
    """A length of trunk to sit on: ridged bark, a slight bend, ends sawn askew, and a top worn smooth."""
    rings, sides = 12, 26
    P, C, N = [], [], []
    # Every other one is a crack.
    ridges = [rnd.uniform(0.2, 1) * (1 if k % 2 else -1) for k in range(sides)]
    for i in range(rings + 1):
        t = i / rings
        for k in range(sides):
            a = k / sides * math.tau
            out = G(0, math.cos(a), math.sin(a))
            # The saw came through at a slant.
            x = (t * 2 - 1) * half + (0.05 * math.cos(a) if t == 1 else -0.07 * math.sin(a + 0.6) if t == 0 else 0)
            worn = max(0, math.cos(a) - 0.8) / 0.2 * max(0, 1 - (abs(t - 0.5) * 2.3) ** 2)
            ridge = ridges[k] * 0.6 + noise.noise(V((t * 5, k * 1.7, 2))) * 0.9
            knot = max(0, 1 - math.hypot((t - 0.27) * 9, (a - 1.25) * 2.4)) + max(0, 1 - math.hypot((t - 0.78) * 9, (a - 5.2) * 2.4))
            q = r * (1.04 - 0.1 * t) * (1 + 0.12 * ridge * (1 - worn) + 0.2 * knot - 0.1 * worn) + (0.02 if i in (0, rings) else 0)
            P.append(G(x, 0.21, 0.05 * math.sin(t * math.pi)) + out * q)
            c = shade(BARK, max(0.18, 0.62 + 0.75 * ridge + 0.4 * noise.noise(P[-1] * 3)))
            damp = max(0, 0.3 + 1.2 * noise.noise(P[-1] * 1.6 + V((4, 0, 0)))) * max(0, 0.45 - math.cos(a) * 0.55)
            C.append(mix(mix(c, MOSS, min(0.8, damp)), shade(CUT, 0.42), 0.6 * worn))
            N.append(out + G(0, -math.sin(a), math.cos(a)) * (ridges[(k + 1) % sides] - ridges[k - 1]) * -0.22 * (1 - worn))
    F = [(i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides) for i in range(rings) for k in range(sides)]
    b.add(P, C, N, F)
    for at, n in ((0, G(-1, 0, 0)), (rings * sides, G(1, 0, 0))):
        rim = P[at:at + sides]
        mid = sum(rim, V((0, 0, 0))) / sides
        # Bark, sapwood, rings and heart
        P2, C2 = [], []
        for f, tone in ((1, 0.35), (0.9, 1.0), (0.62, 0.72), (0.58, 0.95), (0.3, 0.62)):
            P2 += [mid.lerp(p, f) for p in rim]
            C2 += [shade(CUT, tone * rnd.uniform(0.85, 1.1) * (0.6 if k == 7 else 1)) for k in range(sides)]
        faces = [(j * sides + k, j * sides + (k + 1) % sides, (j + 1) * sides + (k + 1) % sides, (j + 1) * sides + k) for j in range(4) for k in range(sides)]
        faces += [(4 * sides + k, 4 * sides + (k + 1) % sides, 5 * sides) for k in range(sides)]
        b.add(P2 + [mid], C2 + [shade(CUT, 0.4)], [n] * (5 * sides + 1), faces)


def fire_bed(b, rnd, stones, r, log):
    """A ring of field stones around burnt logs."""
    for k in range(stones):
        a = k / stones * math.tau + rnd.uniform(-0.1, 0.1)
        s = rnd.uniform(0.17, 0.25)
        # Bedded in the ash, and black on the side of the fire
        start = len(b.c)
        boulder(b, 60 + k, s, s * rnd.uniform(0.75, 1.1), rnd.uniform(0.2, 0.32), 5, 2, G(math.sin(a) * r, -0.02, math.cos(a) * r))
        for i in range(start, len(b.c)):
            b.c[i] = mix(shade(b.c[i], 0.85), CHAR, max(0, min(0.8, (r + 0.05 - b.v[i].xy.length) * 4)))
    lump(b, G(0, 0, 0), r * 0.83, r * 0.83, 0.1, CHAR, rnd, 0.3)
    for k in range(5):
        a = k * 1.26 + 0.3
        b.log(G(math.sin(a) * r * 0.71, 0.08, math.cos(a) * r * 0.71), G(math.sin(a + 0.3) * -0.06, log, math.cos(a + 0.3) * -0.06), 0.09, 0.06, mix(BARK, CHAR, 0.7), 6, 0.2, 3, CHAR)


def tripod(b, height, spread, thick, turn):
    """Three poles lashed together over the fire. Gives back where they meet."""
    top = G(0, height, 0)
    for k in range(3):
        a = k * math.tau / 3 + turn
        p = G(math.sin(a) * spread, -0.05, math.cos(a) * spread)
        b.tube([p, top + (top - p) * 0.08], [thick, thick * 0.67], 6, DARK)
    wrap(b, top, UP, thick * 1.67, 3)
    return top


def camp_fire():
    b, rnd = Builder(), random.Random(6)
    fire_bed(b, rnd, 10, 0.87, 0.5)
    top = tripod(b, 2.15, 1.15, 0.045, 0.5)
    b.tube([top, G(0, 1.14, 0)], [0.012, 0.012], 4, IRON)
    b.tube([G(0, y, 0) for y in (0.64, 0.67, 0.80, 0.97, 1.05, 1.08)], [0.05, 0.2, 0.3, 0.29, 0.25, 0.28], 10, IRON)
    b.tube([G(math.cos(i / 6 * math.pi) * 0.27, 1.06 + math.sin(i / 6 * math.pi) * 0.12, 0) for i in range(7)], [0.012] * 7, 4, IRON)
    b.add([G(0, 1.03, 0)] + [G(math.cos(k / 8 * math.tau) * 0.25, 1.03, math.sin(k / 8 * math.tau) * 0.25) for k in range(8)], [(0.09, 0.055, 0.025)] * 9, [UP] * 9, [(0, k + 1, (k + 1) % 8 + 1) for k in range(8)])
    save(b, "campfire", floor=0.45)

    # The bigger one it is made into when a cauldron goes over it. Nothing stands on the side toward the gate, where you brew.
    b, rnd = Builder(), random.Random(7)
    fire_bed(b, rnd, 13, 1.12, 0.32)
    tripod(b, 2.75, 1.5, 0.06, 0)
    save(b, "campfire_big", floor=0.45)

    b, rnd = Builder(), random.Random(16)
    log_seat(b, rnd)
    save(b, "log_seat")


def chest():
    b = Builder()
    for y in (0.17, 0.42, 0.67):
        for s in (-1, 1):
            b.box(G(-0.75, y, s * 0.46), G(0.75, y, s * 0.46), 0.07, 0.24, WOOD, 4, 0.01)
            b.box(G(s * 0.72, y, -0.45), G(s * 0.72, y, 0.45), 0.07, 0.24, WOOD, 3, 0.01)
    lid = [(math.cos(i / 6 * math.pi) * 0.53, 0.80 + math.sin(i / 6 * math.pi) * 0.34) for i in range(7)]
    for (z0, y0), (z1, y1) in zip(lid, lid[1:]):
        n = G(0, (y0 + y1) / 2 - 0.8, (z0 + z1) / 2)
        c = shade(WOOD, 0.8)
        b.add([G(-0.8, y0, z0), G(0.8, y0, z0), G(0.8, y1, z1), G(-0.8, y1, z1)], [c, shade(c, 1.2), c, shade(c, 0.8)], [n] * 4, [(0, 1, 2, 3)])
        for x in (-0.79, 0.79):
            b.add([G(x, 0.8, 0), G(x, y0, z0), G(x, y1, z1)], [DARK] * 3, [G(x, 0, 0)] * 3, [(0, 1, 2)])
        for x in (-0.52, 0.52):
            f = 1.035
            b.add([G(x + dx, 0.8 + (y - 0.8) * f, z * f) for dx, y, z in ((-0.06, y0, z0), (0.06, y0, z0), (0.06, y1, z1), (-0.06, y1, z1))], [IRON] * 4, [n] * 4, [(0, 1, 2, 3)])
    for x in (-0.52, 0.52):
        for s in (-1, 1):
            b.box(G(x, 0.05, s * 0.505), G(x, 0.8, s * 0.505), 0.12, 0.03, IRON, 2)
    b.box(G(-0.78, 0.79, 0.5), G(0.78, 0.79, 0.5), 0.04, 0.07, IRON, 3)
    b.box(G(0, 0.55, 0.54), G(0, 0.86, 0.54), 0.24, 0.05, RUST, 1)
    save(b, "chest")


# --------------------------------------------------------------------------
# Loose props


def barrel():
    b = Builder()
    ys = (0.0, 0.2, 0.5, 0.8, 1.0)
    rs = (0.31, 0.365, 0.39, 0.365, 0.31)
    n = 14
    for k in range(n):  # one strip per stave, so each has its own tone
        a0, a1 = k / n * math.tau, (k + 1) / n * math.tau
        c = shade(WOOD, 0.8 + 0.45 * noise.random())
        P = [G(math.cos(a) * r, y, math.sin(a) * r) for y, r in zip(ys, rs) for a in (a0, a1)]
        m = G(math.cos((a0 + a1) / 2), 0, math.sin((a0 + a1) / 2))
        b.add(P, [shade(c, 0.75 + 0.3 * (i // 2 in (1, 2, 3))) for i in range(10)], [m] * 10, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(4)])
    for y, r in ((0.12, 0.372), (0.33, 0.404), (0.67, 0.404), (0.88, 0.372)):
        b.tube([G(0, y - 0.035, 0), G(0, y + 0.035, 0)], [r, r], 14, RUST)
    b.add([G(0, 0.95, 0)] + [G(math.cos(k / 14 * math.tau) * 0.31, 0.96, math.sin(k / 14 * math.tau) * 0.31) for k in range(14)], [shade(WOOD, 0.8)] * 15, [UP] * 15, [(0, k + 1, (k + 1) % 14 + 1) for k in range(14)])
    save(b, "barrel")


def crates():
    for name, broken in (("crate", False), ("crate_open", True)):
        b, rnd = Builder(), random.Random(9)
        s = 0.5
        for side in range(4):
            a = side * math.pi / 2
            X, Z = G(math.cos(a), 0, math.sin(a)), G(-math.sin(a), 0, math.cos(a))
            for k in range(4):
                if broken and rnd.random() < 0.3:
                    continue
                y = 0.13 + k * 0.245
                b.box(X * -s + Z * s + UP * y, X * s * (rnd.uniform(-0.1, 0.6) if broken and k == 3 else 1) + Z * s + UP * y, 0.05, 0.225, WOOD, 2, 0.01)
            for e in (-1, 1):
                b.box(X * s * 0.86 * e + Z * (s + 0.04), X * s * 0.86 * e + Z * (s + 0.04) + UP * 1.0, 0.13, 0.04, DARK, 2)
        for k in range(4):
            if not broken:
                b.box(G(-s, 1.0, -0.375 + k * 0.25), G(s, 1.0, -0.375 + k * 0.25), 0.235, 0.05, WOOD, 2, 0.01)
            else:
                b.box(G(-s, 0.05, -0.375 + k * 0.25), G(s, 0.05, -0.375 + k * 0.25), 0.235, 0.05, DARK, 1)
        if broken:
            b.box(G(0.6, 0.03, 0.9), G(1.2, 0.05, 0.4), 0.2, 0.05, WOOD, 2)
            b.box(G(0.55, 0.0, -0.3), G(0.95, 0.75, -0.2), 0.22, 0.05, WOOD, 2)
        save(b, name)


def sacks():
    b, rnd = Builder(), random.Random(10)
    for x, z, s, y in ((0, 0, 0.34, 0.3), (0.55, 0.15, 0.3, 0.26), (0.25, 0.5, 0.31, 0.2)):
        lump(b, G(x, y, z), s, s * 0.85, y * 1.1, CANVAS, rnd, 0.35, 7, 10)
        if y > 0.25:
            b.tube([G(x, y * 1.9, z), G(x + 0.02, y * 2.15, z), G(x + 0.05, y * 2.5, z)], [0.09, 0.05, 0.1], 7, CANVAS)
            wrap(b, G(x + 0.02, y * 2.15, z), UP, 0.06, 2, ROPE, 0.018)
    save(b, "sacks")


def wheel(b, c, ax, r=0.62, rim=(0, 1), spokes=range(7)):
    """All of it, or the part of the rim and the spokes that are left."""
    a = ax.cross(UP)
    a = a.normalized() if a.length > 0.2 else V((1, 0, 0))
    o = ax.cross(a).normalized()
    at = lambda t, k: c + (a * math.cos(t) + o * math.sin(t)) * k
    n = max(4, round(14 * (rim[1] - rim[0])))
    b.tube([at((rim[0] + (rim[1] - rim[0]) * i / n) * math.tau, r) for i in range(n + 1)], [0.055] * (n + 1), 5, WOOD)
    for k in spokes:
        b.tube([c, at(k / 7 * math.tau, r)], [0.035, 0.03], 4, WOOD)
    b.tube([c - ax * 0.12, c + ax * 0.12], [0.1, 0.1], 7, IRON)


def road_wagon():
    """What the party came in: a covered wagon with everything it owns in it. The wheels are separate, to turn."""
    b, rnd = Builder(), random.Random(41)
    at = lambda x, y, z: G(x, 0.78 + y, z)
    for k in range(5):
        b.box(at(-0.62 + k * 0.31, 0, -1.75), at(-0.62 + k * 0.31, 0, 1.75), 0.29, 0.06, WOOD, 4, 0.01)
    for z in (-1.35, 0, 1.35):
        b.box(at(-0.86, -0.08, z), at(0.86, -0.08, z), 0.10, 0.10, DARK, 2)
    for z in (-1.15, 1.15):
        b.log(at(-0.98, -0.16, z), at(0.98, -0.16, z), 0.055, 0.055, DARK, 7)
    for s in (-1, 1):
        for y in (0.18, 0.44):
            b.box(at(s * 0.80, y, -1.76), at(s * 0.84, y, 0.82), 0.05, 0.24, WOOD, 5, 0.01)
        for z in (-1.6, -0.7, 0.2, 0.78):
            b.box(at(s * 0.84, -0.06, z), at(s * 0.88, 0.62, z), 0.07, 0.07, DARK, 1)
    for y in (0.18, 0.44):
        b.box(at(-0.82, y, -1.77), at(0.82, y, -1.77), 0.05, 0.24, WOOD, 3, 0.01)
    # The driver's bench, and boards to put your feet on
    b.box(at(-0.82, 0.42, 1.02), at(0.82, 0.42, 1.02), 0.38, 0.05, shade(WOOD, 1.1), 3, 0.01)
    for s in (-1, 1):
        b.box(at(s * 0.68, 0.0, 1.02), at(s * 0.68, 0.42, 1.02), 0.30, 0.05, DARK, 1)
    b.box(at(-0.74, 0.10, 1.80), at(0.74, 0.10, 1.80), 0.05, 0.28, WOOD, 3, 0.01)
    # The cover, over four hoops, sagging in between and patched
    hoops = (-1.68, -0.90, -0.12, 0.66)
    arch = lambda u: (0.90 * math.cos(math.pi * u), 0.50 + 1.02 * math.sin(math.pi * u) ** 0.8)
    def cover(u, v, off=0.0):
        z = -1.80 + 2.62 * v
        x, y = arch(u)
        near = min(abs(z - h) for h in hoops)
        sag = 1 - 0.055 * min(1.0, near / 0.35)
        return at(x * (sag + off), 0.50 + (y - 0.50) * (sag + off) + 0.012 * math.sin(u * 40 + v * 7), z + 0.05 * math.sin(u * 9) * (v in (0, 1)))
    cloth = (0.300, 0.275, 0.220)
    b.sheet(lambda u, v: cover(1 - u, v), 30, 26, cloth, 0.7)
    b.sheet(lambda u, v: cover(u, v, -0.015), 24, 20, shade(cloth, 0.45), 0.5)
    b.sheet(lambda u, v: cover(1 - (0.24 + 0.13 * u), 0.52 + 0.16 * v, 0.012), 5, 5, (0.180, 0.105, 0.060), 0.6)
    for z in hoops:
        b.tube([at(*(c * 0.975 for c in arch(k / 12)), z) for k in range(13)], [0.022] * 13, 5, DARK)
    # What shows of the load, and what hangs outside
    b.box(at(-0.35, 0.26, -1.30), at(-0.35, 0.26, -0.70), 0.62, 0.46, shade(WOOD, 0.85), 2, 0.01)
    for x, y, z, r in ((0.35, 0.28, -1.35, 0.27), (0.40, 0.26, -0.80, 0.25), (0.05, 0.62, -1.20, 0.23), (-0.30, 0.25, 0.30, 0.26), (0.32, 0.25, 0.35, 0.24)):
        lump(b, at(x, y, z), r, r * 0.95, r, shade(CANVAS, rnd.uniform(0.6, 1.0)), rnd, 0.12, 7, 10)
    lump(b, at(0.98, 0.22, -0.45), 0.13, 0.17, 0.15, IRON, rnd, 0.03, 7, 10)  # Bess's second-best pot
    b.tube([at(0.90, 0.46, -0.45), at(0.98, 0.42, -0.45)], [0.012, 0.012], 4, ROPE)
    b.log(at(-0.95, 0.12, -1.3), at(-0.95, 0.16, 0.5), 0.022, 0.020, SAWN, 5)
    b.log(at(-0.94, 0.26, -1.4), at(-0.94, 0.24, 0.4), 0.022, 0.020, SAWN, 5)
    # The pole between the mules, and the bar they pull on
    b.log(at(0, -0.18, 1.3), at(0, 0.02, 4.55), 0.055, 0.045, DARK, 7)
    b.log(at(-0.80, -0.10, 2.25), at(0.80, -0.10, 2.25), 0.040, 0.040, DARK, 6)
    save(b, "road_wagon")


def road_wheel():
    """Lies in the plane of the way it rolls, on an axle from side to side."""
    b = Builder()
    wheel(b, G(0, 0, 0), G(1, 0, 0))
    b.tube([G(0, math.cos(k / 24 * math.tau) * 0.672, math.sin(k / 24 * math.tau) * 0.672) for k in range(25)], [0.020] * 25, 5, IRON)
    save(b, "road_wheel")


def road_camp():
    """One man's night by the road, left in a hurry: a cold fire, a blanket thrown back, and his supper."""
    b, rnd = Builder(), random.Random(23)
    for k in range(8):
        a = k / 8 * math.tau
        b.block(G(math.cos(a) * 0.36, 0.05, math.sin(a) * 0.36), (0.19, 0.15, 0.15), STONE, rnd, a, 0.2, 0.2)
    lump(b, G(0, 0, 0), 0.28, 0.05, 0.28, (0.060, 0.058, 0.056), rnd, 0.3)
    for k in range(3):
        a = k * 1.05 + 0.3
        b.log(G(-math.cos(a) * 0.24, 0.05 + k * 0.02, -math.sin(a) * 0.24), G(math.cos(a) * 0.2, 0.07 + k * 0.02, math.sin(a) * 0.2), 0.035, 0.028, CHAR, 6, 0.3, 2, CHAR)
    # The bed, and a blanket that somebody came out of all at once
    bed = lambda u, v: G(-1.15 + 0.78 * (u - 0.5), 0.035 + 0.02 * math.sin(u * 9 + v * 5), 0.15 + 1.75 * (v - 0.5))
    b.sheet(lambda u, v: bed(1 - u, v), 8, 12, CANVAS, 0.6)
    heap = lambda u, v: G(-1.42 + 0.95 * (u - 0.5) + 0.25 * v, 0.07 + 0.13 * math.sin(math.pi * v) * (0.6 + 0.4 * math.sin(u * 8 + v * 3)) + 0.05 * math.sin(u * 15), 0.62 + 0.85 * (v - 0.5) + 0.12 * math.sin(u * 5))
    b.sheet(lambda u, v: heap(1 - u, v), 18, 14, (0.210, 0.085, 0.048), 0.7)
    b.sheet(lambda u, v: heap(u, v) - UP * 0.012, 18, 14, (0.090, 0.042, 0.026), 0.6)
    b.log(G(-1.42, 0.10, -0.62), G(-0.90, 0.10, -0.60), 0.095, 0.095, shade(CANVAS, 1.25), 9, 0.15, 3, shade(CANVAS, 0.8))
    # The pan, with nearly all of the stew still in it, and a spoon
    c = G(0.62, 0.05, 0.42)
    b.tube([c, c + UP * 0.005, c + UP * 0.05, c + UP * 0.075], [0.02, 0.135, 0.165, 0.170], 14, IRON)
    b.tube([c + UP * 0.045, c + UP * 0.052], [0.158, 0.004], 14, (0.170, 0.085, 0.035))
    for k in range(5):
        lump(b, c + G(math.cos(k * 2.4) * 0.08, 0.052, math.sin(k * 2.4) * 0.07), 0.026, 0.014, 0.022, (0.230, 0.130, 0.055), rnd, 0.2, 4, 6)
    b.box(c + G(0.16, 0.065, 0.02), c + G(0.44, 0.075, 0.08), 0.028, 0.014, IRON, 2)
    b.tube([c + G(-0.10, 0.012, 0.30), c + G(0.08, 0.016, 0.36)], [0.008, 0.007], 5, SAWN)
    lump(b, c + G(0.11, 0.018, 0.37), 0.034, 0.010, 0.022, SAWN, rnd, 0.05, 4, 7)
    b.log(G(0.30, 0.11, 0.98), G(1.12, 0.12, 0.72), 0.12, 0.11, DARK, 8, 0.15, 3)
    save(b, "road_camp")


def tents():
    for name, torn in (("tent", False), ("tent_torn", True)):
        b, rnd = Builder(), random.Random(14)
        W, H, L = 1.75, 2.35, 2.1
        sag = 0.55 if torn else 0.14
        back = 0.75 if torn else H  # the torn one has lost its back pole
        ridge = lambda t: H + (back - H) * t
        for z, h in ((L, H), (-L, back)):
            for s in (-1, 1):
                b.log(G(s * W * 1.02, -0.1, z), G(-s * 0.16, h + 0.25, z), 0.055, 0.045, DARK, 5)
            wrap(b, G(0, h, z), G(0, 0, 1), 0.09, 3)
        b.log(G(0, H + 0.03, L + 0.3), G(0, back + 0.03, -L - 0.3), 0.055, 0.05, DARK, 5, 0.1, 5)
        for s in (-1, 1):

            def slope(u, v, s=s):
                t = u if s < 0 else 1 - u
                y = ridge(t) * (1 - v)
                x = s * W * v
                k = math.sin(v * math.pi) * sag * (0.7 + 0.5 * math.sin(t * math.pi * 2.0) ** 2)
                fold = 0.035 * math.sin(t * 24) * v
                return G(x * (1 - k * 0.32) + s * fold, max(0.02, y - k * 0.5), L - t * 2 * L)

            hole = (lambda u, v, s=s: not (abs(u - 0.45 - 0.05 * math.sin(v * 6)) < 0.20 * (v - 0.2) + 0.018 * math.sin(v * 40) and s > 0) and not (v > 0.93 and math.sin(u * 31) > 0.2)) if torn else None
            stain = lambda u, v: mix(CANVAS, (0.07, 0.065, 0.045), min(0.8, max(0, v - 0.45) * 1.5 + 0.25 * abs(math.sin(u * 9 + v * 2))))
            b.sheet(slope, *((36, 24) if torn else (16, 10)), stain, 0.5, hole)
        if not torn:  # a patch, guy ropes, and a door flap folded back
            b.sheet(lambda u, v: G(0.62 + v * 0.42, H * (1 - (0.62 + v * 0.42) / W) + 0.02, 0.8 - u * 0.7), 2, 2, shade(CANVAS, 0.62), 0.3)
            b.sheet(lambda u, v: G(-W * 0.95 * v - (1 - v) * 0.02 + u * 0.5 * v, H * (1 - v), L + 0.03 + 0.08 * math.sin(u * 6)), 4, 8, shade(CANVAS, 0.85), 0.4)
            b.sheet(lambda u, v: G(-W * v * (1 - 2 * u) * 0.97, H * (1 - v), -L), 4, 6, shade(CANVAS, 0.7), 0.4)
            lump(b, G(0.35, 0.1, -0.3), 0.5, 1.2, 0.13, shade(WOLF, 0.6), rnd, 0.3)
            for s in (-1, 1):
                b.tube([G(0, H, s * (L + 0.2)), G(s * 0.4, 0.05, s * (L + 1.5))], [0.014, 0.014], 3, ROPE)
        save(b, name)


# --------------------------------------------------------------------------
# Workshops


def shop_sign(b, kind, x, z, h):
    """A post with a painted board hanging from it, for those who can't read."""
    paint = mix(BONE, WOOD, 0.15)
    top = G(x, h, z)
    b.log(G(x, -0.15, z), top, 0.10, 0.085, WOOD, 7, 0.14, 3, moss_to=0.3)
    b.log(top - UP * 0.16 - V((0.15, 0, 0)), top - UP * 0.16 + V((1.15, 0, 0)), 0.055, 0.05, WOOD, 6)
    b.log(top - UP * 0.65, top - UP * 0.2 + V((0.45, 0, 0)), 0.04, 0.04, WOOD, 5)
    hook = top + V((0.22, 0, -0.22))
    at = lambda u, v, out=0.0: hook + V((u, 0, -v - 0.1)) + G(0, 0, out)
    for u in (0.06, 0.74):
        b.tube([at(u, -0.2), at(u, 0.02)], [0.012, 0.012], 4, IRON)
    for k in range(3):
        b.box(at(0, 0.11 + k * 0.21), at(0.8, 0.11 + k * 0.21), 0.05, 0.205, shade(WOOD, 0.8 + 0.2 * (k % 2)), 3, 0.004)
    shapes = {
        "saw": [[(0.10, 0.22), (0.56, 0.16), (0.56, 0.42), (0.10, 0.34)], [(0.56, 0.18), (0.72, 0.16), (0.72, 0.46), (0.56, 0.42)]]
        + [[(0.12 + k * 0.074, 0.345 + k * 0.012), (0.18 + k * 0.074, 0.355 + k * 0.012), (0.14 + k * 0.074, 0.43 + k * 0.012)] for k in range(6)],
        "anvil": [[(0.26, 0.16), (0.70, 0.16), (0.70, 0.28), (0.26, 0.28)], [(0.08, 0.18), (0.27, 0.16), (0.27, 0.26)], [(0.38, 0.27), (0.58, 0.27), (0.56, 0.42), (0.40, 0.42)], [(0.28, 0.41), (0.68, 0.41), (0.68, 0.50), (0.28, 0.50)]],
        "pick": [[(0.08, 0.30), (0.22, 0.18), (0.42, 0.14), (0.62, 0.18), (0.74, 0.30), (0.60, 0.25), (0.42, 0.23), (0.24, 0.25)], [(0.385, 0.22), (0.455, 0.22), (0.455, 0.56), (0.385, 0.56)]],
        "pot": [[(0.18, 0.28), (0.66, 0.28), (0.70, 0.40), (0.62, 0.53), (0.22, 0.53), (0.14, 0.40)], [(0.13, 0.215), (0.71, 0.215), (0.71, 0.26), (0.13, 0.26)], [(0.37, 0.14), (0.47, 0.14), (0.47, 0.20), (0.37, 0.20)]],
        "book": [[(0.06, 0.20), (0.22, 0.15), (0.385, 0.21), (0.385, 0.53), (0.22, 0.47), (0.06, 0.52)], [(0.415, 0.21), (0.58, 0.15), (0.74, 0.20), (0.74, 0.52), (0.58, 0.47), (0.415, 0.53)]],
    }
    for shape in shapes[kind]:
        n = len(shape)
        for out in (0.032, -0.032):
            b.add([at(u, v, out) for u, v in shape], [paint] * n, [G(0, 0, 1 if out > 0 else -1)] * n, [tuple(range(n))])


def log_stack(b, rnd, x, z, rows, length=2.6, r=0.25, color=BARK, turn=0.0, moss=0.0):
    """Logs in a heap, `rows` wide at the bottom, their ends to the front."""
    for row in range(rows):
        for k in range(rows - row):
            u = (k - (rows - row - 1) / 2) * r * 2.05
            y = r * 0.95 + row * r * 1.75
            j = rnd.uniform(-0.16, 0.16)
            at = lambda t: G(x + u * math.cos(turn) + t * math.sin(turn), y, z - u * math.sin(turn) + t * math.cos(turn))
            b.log(at(-length / 2 + j), at(length / 2 + j), r * rnd.uniform(0.92, 1.05), r * rnd.uniform(0.85, 0.98), mix(color, MOSS, moss * rnd.uniform(0.6, 1.3)), 10, 0.16, 4)


def trestle(b, x, z, color=DARK):
    """Two crossed pairs of legs to lay a log in."""
    for s in (-1, 1):
        b.log(G(x, 0, z + s * 0.65), G(x, 1.35, z - s * 0.25), 0.08, 0.07, color, 6)
    b.log(G(x, 0.75, z - 0.55), G(x, 0.75, z + 0.55), 0.07, 0.07, color, 6)


def pigeonholes(b, rnd, x0, x1, z, color, papers, gone=()):
    """A wall of them, `papers` of every ten with something still in. The columns in `gone` have fallen to bits."""
    W, H, D = 0.36, 0.33, 0.5
    n = int((x1 - x0) / W)
    for i in range(n + 1):
        top = 0.34 + 6 * H if i not in gone else 0.34 + rnd.uniform(0.5, 2.5) * H
        b.box(G(x0 + i * W, 0, z), G(x0 + i * W + (0.06 if i in gone else 0), top, z), D, 0.04, shade(color, rnd.uniform(0.8, 1.1)), 3, 0.004)
    b.box(G(x0, 0.17 + 3 * H, z - D / 2), G(x0 + n * W, 0.17 + 3 * H, z - D / 2), 0.02, 6 * H + 0.34, shade(color, 0.5), 6)
    for j in range(7):
        for i in range(n):
            if i in gone and j > 1:
                continue
            y = 0.34 + j * H
            b.box(G(x0 + i * W, y, z), G(x0 + (i + 1) * W, y - (0.05 if i + 1 in gone else 0), z), D, 0.035, shade(color, rnd.uniform(0.85, 1.15)), 1)
            if j == 6 or rnd.random() * 10 > papers:
                continue
            c = G(x0 + (i + 0.5) * W, y + 0.02, z)
            tone = shade(PAPER, rnd.uniform(0.6, 1.05))
            if rnd.random() < 0.6:  # rolls, their ends to the room
                for dx, dy in ((-0.09, 0.05), (0.02, 0.05), (0.11, 0.045), (-0.03, 0.135))[: rnd.randint(2, 4)]:
                    b.log(c + G(dx, dy, -0.16), c + G(dx, dy, 0.20 + rnd.uniform(0, 0.12)), 0.047, 0.047, tone, 8, 0.02, 1, shade(tone, 0.5))
            else:  # books, on end
                x = -0.13
                while x < 0.12:
                    w = rnd.uniform(0.035, 0.065)
                    cover = shade(rnd.choice([(0.13, 0.035, 0.03), (0.04, 0.06, 0.05), (0.09, 0.058, 0.036), (0.05, 0.055, 0.09)]), rnd.uniform(0.8, 1.3))
                    b.box(c + G(x + w / 2, 0, 0.05), c + G(x + w / 2 + rnd.uniform(-0.01, 0.02), rnd.uniform(0.19, 0.27), 0.05), w * 0.92, 0.22, cover, 1)
                    x += w


def pigeon(b, at, yaw=0.0):
    q = lambda x, y, z: at + G(x * math.cos(yaw) + z * math.sin(yaw), y, z * math.cos(yaw) - x * math.sin(yaw))
    grey = (0.115, 0.120, 0.135)
    b.tube([q(0, 0.09, -0.19), q(0, 0.10, -0.10), q(0, 0.11, 0.0), q(0, 0.15, 0.07), q(0, 0.21, 0.085), q(0, 0.245, 0.095), q(0, 0.26, 0.11)], [0.018, 0.045, 0.068, 0.052, 0.032, 0.034, 0.012], 8, grey)
    b.tube([q(0, 0.175, 0.078), q(0, 0.2, 0.084)], [0.045, 0.036], 8, (0.05, 0.10, 0.07))
    b.tube([q(0, 0.243, 0.12), q(0, 0.238, 0.155)], [0.010, 0.002], 4, DARK)
    for s in (-1, 1):
        b.tube([q(s * 0.02, 0.06, 0), q(s * 0.02, 0, 0.01)], [0.006, 0.006], 4, (0.25, 0.06, 0.04))


def lumber_yard():
    """Out in the open: logs, somewhere to saw them, and a bench to work at."""
    b, rnd = Builder(), random.Random(16)
    log_stack(b, rnd, -2.5, -2.4, 4, 2.8, 0.27)
    log_stack(b, rnd, 0.6, -2.7, 3, 2.4, 0.24, shade(BARK, 1.15), -0.05)
    for x in (-3.75, -1.3, -0.25, 1.45):  # stakes to hold the heaps
        b.log(G(x, -0.1, -1.35), G(x, 0.95, -1.35), 0.06, 0.05, SAWN, 6)
    # Trestles, with the log being sawn
    for x in (-2.3, 1.2):
        trestle(b, x, -0.4)
    b.log(G(-3.1, 1.3, -0.4), G(2.0, 1.27, -0.4), 0.31, 0.27, BARK, 10, 0.25, 6)
    b.box(G(-0.5, 1.56, -0.4), G(2.0, 1.52, -0.4), 0.38, 0.05, SAWN, 4)
    lump(b, G(-0.5, 0, -0.35), 1.0, 0.7, 0.24, (0.27, 0.20, 0.115), rnd, 0.4)
    # The bench, with a vise on the end, and what bows and arrows are made with
    X0, X1, Z = -3.6, -1.2, 2.3
    for k in range(3):
        b.box(G(X0, 0.88, Z - 0.3 + k * 0.3), G(X1, 0.88, Z - 0.3 + k * 0.3), 0.29, 0.1, shade(SAWN, 0.8 + 0.12 * k), 4, 0.006)
    for x in (X0 + 0.2, X1 - 0.2):
        for z in (Z - 0.33, Z + 0.33):
            b.box(G(x, 0, z), G(x, 0.84, z), 0.13, 0.13, WOOD, 2)
        b.box(G(x, 0.3, Z - 0.33), G(x, 0.3, Z + 0.33), 0.08, 0.1, WOOD, 1)
    b.box(G(X0 + 0.2, 0.3, Z), G(X1 - 0.2, 0.3, Z), 0.5, 0.05, WOOD, 3)
    b.box(G(X1 + 0.05, 0.66, Z - 0.2), G(X1 + 0.05, 0.96, Z - 0.2), 0.3, 0.09, DARK, 1)
    b.log(G(X1 - 0.05, 0.76, Z - 0.2), G(X1 + 0.32, 0.76, Z - 0.2), 0.03, 0.03, IRON, 6)
    b.box(G(X0 + 0.35, 0.99, Z - 0.1), G(X0 + 0.75, 0.99, Z + 0.02), 0.11, 0.11, DARK, 1)  # a plane
    b.box(G(X0 + 0.5, 1.04, Z - 0.06), G(X0 + 0.56, 1.14, Z - 0.05), 0.05, 0.02, STEEL, 1)
    b.log(G(X0 + 1.0, 0.95, Z + 0.25), G(X0 + 1.3, 0.95, Z + 0.1), 0.018, 0.02, WOOD, 5)  # a mallet
    b.log(G(X0 + 1.24, 0.98, Z + 0.02), G(X0 + 1.36, 0.98, Z + 0.2), 0.06, 0.06, DARK, 7)
    for k in range(5):  # arrow shafts
        b.log(G(X0 + 1.45, 0.945, Z - 0.32 + k * 0.045), G(X0 + 2.15, 0.945, Z - 0.30 + k * 0.045), 0.010, 0.010, SAWN, 4)
    b.tube([G(X0 + 0.9, 0.95, Z + 0.33), G(X0 + 1.3, 0.96, Z + 0.42), G(X0 + 1.75, 0.96, Z + 0.42), G(X0 + 2.15, 0.95, Z + 0.33)], [0.012, 0.022, 0.022, 0.012], 5, shade(SAWN, 0.7))  # and a stave
    for k in range(7):  # shavings
        lump(b, G(rnd.uniform(X0, X1), 0.02, Z + rnd.uniform(-0.9, 0.9)), 0.16, 0.13, 0.04, (0.27, 0.20, 0.115), rnd, 0.5, 3, 6)
    # A block with an axe in it
    b.log(G(0.4, -0.05, 2.5), G(0.4, 0.5, 2.5), 0.34, 0.31, BARK, 10, 0.2)
    b.box(G(0.28, 0.48, 2.5), G(0.58, 0.60, 2.5), 0.035, 0.18, STEEL, 1)
    b.log(G(0.54, 0.60, 2.5), G(1.2, 0.92, 2.62), 0.026, 0.024, SAWN, 5)
    shop_sign(b, "saw", 3.0, 3.0, 2.4)
    save(b, "lumber_yard")
    # The frame saw; it works up and down in code.
    b = Builder()
    for x in (-0.34, 0.34):
        b.box(G(0, -0.75, x), G(0, 0.75, x), 0.07, 0.07, SAWN, 2)
    for y in (-0.72, 0.72):
        b.box(G(0, y, -0.55), G(0, y, 0.55), 0.08, 0.09, SAWN, 2)
    b.box(G(0, -0.7, 0), G(0, 0.7, 0), 0.012, 0.16, STEEL, 2)
    save(b, "saw", ground=False)


def forge():
    """Knocked together in an afternoon: a ring of fieldstone round a bed of coals, a cloth on poles, and a stump to
    hit things on. What lies on the stump is apart, since it is a lump of iron until home sends something better."""
    b, rnd = Builder(), random.Random(17)
    hx, hz = -1.2, -1.15
    # Clay slapped between the stones, higher at the back to keep the wind out, and open to the front
    for row in range(3):
        for k in range(11):
            a = k / 11 * math.tau + row * 0.3 + rnd.uniform(-0.08, 0.08)
            back = -math.cos(a)
            if row == 2 and back < 0.25 or row == 1 and back < -0.75:
                continue
            size = rnd.uniform(0.32, 0.5)
            r = 0.78 - row * 0.04 + rnd.uniform(-0.05, 0.05)
            b.block(G(hx + math.sin(a) * r, 0.12 + row * 0.25, hz + math.cos(a) * r), (size, size * 0.8, rnd.uniform(0.25, 0.36)), shade(mix(STONE, CHAR, 0.12 + 0.18 * row), rnd.uniform(0.75, 1.15)), rnd, -a + rnd.uniform(-0.3, 0.3), 0.2, 0.25 if row == 0 else 0)
    lump(b, G(hx, 0.12, hz), 0.72, 0.70, 0.34, shade(SOIL, 0.7), rnd, 0.15, 5, 11)
    for _ in range(34):
        a, r = rnd.uniform(0, math.tau), 0.52 * math.sqrt(rnd.random())
        lump(b, G(hx + math.sin(a) * r, 0.5, hz + math.cos(a) * r), 0.10, 0.08, 0.07, CHAR, rnd, 0.4, 3, 5)
    # Bellows of hide between two boards, on a log
    b.log(G(0.05, 0.13, -1.75), G(0.35, 0.12, -1.0), 0.14, 0.13, BARK, 8, 0.2)
    b.box(G(-0.22, 0.34, -1.3), G(0.62, 0.30, -1.55), 0.46, 0.035, WOOD, 2, 0.02)
    b.box(G(-0.18, 0.42, -1.31), G(0.62, 0.62, -1.55), 0.44, 0.035, shade(WOOD, 0.8), 2, 0.02)
    lump(b, G(0.28, 0.43, -1.45), 0.36, 0.2, 0.12, shade(WOLF, 0.6), rnd, 0.3, 5, 9)
    b.tube([G(-0.15, 0.38, -1.32), G(-0.5, 0.44, -1.25)], [0.05, 0.03], 6, RUST)
    b.log(G(0.55, 0.62, -1.53), G(0.95, 0.75, -1.65), 0.022, 0.02, DARK, 5)
    # Crooked poles, no two alike, and a patched cloth tied over them. The fire has the open sky.
    corners = {(-0.25, -2.15): 1.75, (2.65, -2.3): 1.55, (-0.1, 1.75): 2.62, (2.85, 1.5): 2.38}
    for (x, z), h in corners.items():
        lean = rnd.uniform(-0.12, 0.12)
        b.log(G(x + lean, -0.15, z), G(x, h + 0.2, z), 0.065, 0.045, BARK, 6, 0.3, 4)
        wrap(b, G(x, h, z), UP, 0.065, 3)
    def cloth(u, v):
        x = (-0.25 + 2.9 * u) * (1 - v) + (-0.1 + 2.95 * u) * v
        z = (-2.15 - 0.15 * u) * (1 - v) + (1.75 - 0.25 * u) * v
        h = (1.75 - 0.2 * u) * (1 - v) + (2.62 - 0.24 * u) * v
        belly = math.sin(u * math.pi) * math.sin(v * math.pi)
        return G(x, h - 0.26 * belly + 0.03 * math.sin(u * 17 + v * 5), z)
    stain = lambda u, v: mix(CANVAS, CHAR, min(0.75, max(0, 0.75 - u * 1.5) * (1.1 - v) + 0.2 * abs(math.sin(u * 7 + v * 4))))
    frayed = lambda u, v: not (v > 0.95 and math.sin(u * 37) > 0.35) and not ((u - 0.66) ** 2 + ((v - 0.3) * 1.3) ** 2 < 0.004)
    b.sheet(cloth, 24, 24, stain, 0.5, frayed)
    for u0, v0, w, d, c in ((0.55, 0.58, 0.24, 0.2, shade(WOLF, 0.75)), (0.15, 0.34, 0.2, 0.16, shade(CANVAS, 0.6))):
        b.sheet(lambda u, v: cloth(u0 + u * w + 0.02 * v, v0 + v * d) + UP * 0.015, 5, 5, c, 0.4)
        b.sheet(lambda u, v: cloth(u0 + u * w + 0.02 * v, v0 + v * d) - UP * 0.015, 5, 5, c, 0.4)
    for (x, z), (tx, tz) in (((2.65, -2.3), (3.3, -2.9)), ((2.85, 1.5), (3.5, 2.1)), ((-0.1, 1.75), (-0.75, 2.3))):
        b.tube([G(x, corners[(x, z)], z), G(tx, 0.05, tz)], [0.013, 0.013], 3, ROPE)
        b.log(G(tx + 0.04, -0.1, tz), G(tx - 0.05, 0.22, tz), 0.03, 0.025, DARK, 5)
    # The stump, with the hammers and tongs up against it
    b.log(G(0.7, -0.05, 0.1), G(0.7, 0.55, 0.1), 0.38, 0.33, BARK, 10, 0.25)
    for s in (-1, 1):
        b.tube([G(1.12 + s * 0.05, 0.02, 0.32), G(1.03 - s * 0.012, 0.42, 0.22), G(0.99 + s * 0.03, 0.62, 0.17)], [0.012, 0.014, 0.011], 5, RUST)
    # A bucket to quench in
    c = (1.75, 0.35)
    ring = [(c[0] + math.sin(k / 10 * math.tau), c[1] + math.cos(k / 10 * math.tau)) for k in range(10)]
    for k, (x, z) in enumerate(ring):
        at = lambda r, y: G(c[0] + (x - c[0]) * r, y, c[1] + (z - c[1]) * r)
        b.box(at(0.2, 0), at(0.25, 0.4 - 0.03 * (k % 3)), 0.15, 0.025, shade(WOOD, 0.8 + 0.1 * (k % 4)), 1)
    b.tube([G(c[0], 0.12, c[1]), G(c[0], 0.15, c[1])], [0.232, 0.236], 10, ROPE)
    b.add([G(c[0], 0.31, c[1])] + [G(c[0] + (x - c[0]) * 0.23, 0.31, c[1] + (z - c[1]) * 0.23) for x, z in ring], [(0.02, 0.028, 0.032)] * 11, [UP] * 11, [(0, k + 1, (k + 1) % 10 + 1) for k in range(10)])
    # Charcoal in a heap, and wood waiting to be some
    for _ in range(46):
        a, r = rnd.uniform(0, math.tau), 0.62 * rnd.random()
        lump(b, G(-2.55 + math.sin(a) * r, 0.05 + 0.3 * (1 - r / 0.62), -0.2 + math.cos(a) * r * 0.85), 0.11, 0.09, 0.08, CHAR, rnd, 0.45, 3, 5)
    for k, (z, y) in enumerate(((-2.25, 0.1), (-2.02, 0.1), (-2.13, 0.29))):
        b.log(G(-2.9, y, z), G(-1.95, y + 0.01, z + rnd.uniform(-0.08, 0.08)), 0.1, 0.09, BARK, 7, 0.2)
    save(b, "forge")

    b, rnd = Builder(), random.Random(5)  # the best of what lies about: a lump of raw iron, beaten flat on top
    b.block(G(0.7, 0.72, 0.1), (0.62, 0.44, 0.38), mix(IRON, RUST, 0.45), rnd, 0.2, 0.16)
    b.block(G(0.74, 0.895, 0.1), (0.42, 0.30, 0.07), mix(IRON, STEEL, 0.35), rnd, 0.2, 0.1)
    for k in range(3):
        a = k * 2.1 + 0.4
        b.block(G(0.7 + math.sin(a) * 0.3, 0.57, 0.1 + math.cos(a) * 0.24), (0.14, 0.1, 0.08), shade(WOOD, 1.1), rnd, a, 0.1)
    save(b, "lump_anvil")


def hammer():
    """What the mage sends for the heartwood: a smith's hammer that nobody needs to hold. It stands on the end of its haft, with its middle at the origin."""
    b = Builder()
    dark, bright = of("metal", (0.090, 0.082, 0.120)), of("metal", (0.330, 0.200, 0.060))
    b.tube([G(0, y, 0) for y in (-0.42, -0.20, 0.05, 0.20, 0.33)], [0.034, 0.027, 0.024, 0.027, 0.024], 9, of("wood", (0.150, 0.062, 0.030)), 0.05)
    for y in (-0.36, -0.31, -0.26, -0.21):
        b.tube([G(0, y, 0), G(0, y + 0.028, 0)], [0.036, 0.035], 9, of("leather", (0.060, 0.034, 0.022)))
    b.tube([G(0, -0.45, 0), G(0, -0.42, 0)], [0.026, 0.040], 9, bright)
    b.box(G(-0.17, 0.27, 0), G(0.17, 0.27, 0), 0.130, 0.140, dark, 3)
    for s in (-1, 1):
        b.box(G(s * 0.15, 0.27, 0), G(s * 0.215, 0.27, 0), 0.165, 0.175, dark, 1)
        b.box(G(s * 0.135, 0.27, 0), G(s * 0.152, 0.27, 0), 0.150, 0.160, bright, 1)
        b.box(G(s * 0.212, 0.27, 0), G(s * 0.222, 0.27, 0), 0.145, 0.155, STEEL, 1)
    b.tube([G(0, 0.33, 0), G(0, 0.36, 0)], [0.036, 0.020], 9, bright)
    save(b, "hammer", ground=False, floor=0.6)


def pack():
    """And for the dark iron: a pack, with more room in it than there is of it. Its middle is at the origin."""
    b, rnd = Builder(), random.Random(8)
    hide, flap, strap = of("leather", (0.125, 0.066, 0.034)), of("leather", (0.085, 0.043, 0.024)), of("leather", (0.050, 0.029, 0.019))
    lump(b, G(0, -0.05, 0), 0.25, 0.31, 0.155, hide, rnd, 0.06, 10, 18)
    lump(b, G(0, 0.20, 0.03), 0.235, 0.10, 0.165, flap, rnd, 0.05, 8, 18)
    for s in (-1, 1):
        lump(b, G(s * 0.245, -0.14, 0.02), 0.075, 0.13, 0.095, shade(hide, 0.85), rnd, 0.05, 7, 12)
        b.tube([G(s * 0.10, 0.27, 0.10), G(s * 0.105, 0.19, 0.195), G(s * 0.105, 0.06, 0.185), G(s * 0.105, -0.04, 0.165)], [0.018] * 4, 6, strap)
        b.box(G(s * 0.105 - 0.026, 0.05, 0.205), G(s * 0.105 + 0.026, 0.05, 0.205), 0.018, 0.050, GOLD_DARK, 1)
    b.log(G(-0.27, 0.335, -0.01), G(0.27, 0.335, -0.01), 0.075, 0.075, CANVAS, 12, 0.05, 4, shade(CANVAS, 0.55))
    for s in (-1, 1):
        b.tube([G(s * 0.15 + math.sin(0) * 0, 0.335 + 0.079 * math.cos(a), -0.01 + 0.079 * math.sin(a)) for a in [k / 10 * math.tau for k in range(11)]], [0.011] * 11, 5, strap)
    save(b, "pack", ground=False, floor=0.6)


def hide(name, color, spine):
    """A stretched pelt facing +front, about 1.7 by 1.6 around its center."""
    b = Builder()
    n = 40

    def edge(t):
        c, s = math.cos(t), math.sin(t)
        r = 0.60 + 0.17 * math.cos(4 * (t - math.pi / 4)) + 0.05 * math.sin(9 * t) + 0.03 * math.sin(17 * t)
        return c * r * 1.15, s * r * 1.1

    P, C, N, F = [G(0, 0, 0.03)], [spine], [G(0, 0, 1)], []
    for ring in (0.35, 0.7, 1.0):
        for k in range(n):
            x, y = edge(k / n * math.tau)
            x, y = x * ring, y * ring
            P.append(G(x, y, 0.03 * (1 - ring) + 0.02 * math.sin(x * 9)))
            m = max(0, 1 - abs(x) * 3.2)
            c = mix(color, spine, m)
            C.append(shade(c, (0.95 + 0.5 * noise.noise(V((x * 5, y * 2.5, 1)))) * (1.15 if ring == 1 else 1)))
            N.append(G(x * 0.3, y * 0.3, 1))
    for k in range(n):
        F.append((0, 1 + k, 1 + (k + 1) % n))
        for r in (0, 1):
            a, z = 1 + r * n, 1 + (r + 1) * n
            F.append((a + k, z + k, z + (k + 1) % n, a + (k + 1) % n))
    b.add(P, C, N, F)
    for k in range(12):  # lacing out to the frame
        t = (k + 0.5) / 12 * math.tau
        x, y = edge(t)
        m = max(abs(math.cos(t)) / 1.08, abs(math.sin(t)) / 0.93)
        b.tube([G(x * 0.97, y * 0.97, 0.01), G(math.cos(t) / m, math.sin(t) / m, 0)], [0.011, 0.011], 3, ROPE)
    b.export(OUT, name)


def study():
    """A striped awning, a wall of books and rolls, a telescope, and in the middle of it all the table for the map."""
    b, rnd = Builder(), random.Random(18)
    for x in (-3.6, 0, 3.6):
        post(b, x, -3.1, 2.75)
    for x in (-3.6, 3.6):
        post(b, x, 1.0, 3.05)
        rail(b, G(x, 2.7, -3.4), G(x, 3.05, 1.3), 0.08)
    rail(b, G(-3.9, 2.72, -3.1), G(3.9, 2.72, -3.1), 0.1)
    rail(b, G(-3.9, 3.0, 1.0), G(3.9, 3.0, 1.0), 0.09)
    stripe = lambda u, v: (0.045, 0.075, 0.105) if int(u * 16) % 2 else (0.265, 0.235, 0.175)
    def awning(u, v):
        x, z = -4.05 + u * 8.1, -3.7 + v * 5.2
        sag = 0.10 * math.sin(u * math.pi * 2) ** 2 * math.sin(v * math.pi)
        return G(x, 2.86 + v * 0.33 - sag, z)
    b.sheet(lambda u, v: awning(1 - u, v), 64, 12, stripe, 0.35)
    def valance(u, v):  # scalloped, over the front
        p = awning(u, 1.0)
        return p + G(0, -v * (0.20 + 0.10 * abs(math.sin(u * 16 * math.pi))), 0.02 + 0.03 * v * math.sin(u * 31))
    b.sheet(valance, 64, 3, stripe, 0.35)
    pigeonholes(b, rnd, -3.3, 3.35, -2.75, SAWN, 8)
    pigeon(b, G(1.75, 2.36, -2.7), 0.4)
    pigeon(b, G(-2.6, 2.36, -2.72), -0.3)
    # A skull she is fond of
    lump(b, G(0.2, 2.47, -2.7), 0.095, 0.10, 0.115, BONE, rnd, 0.1, 6, 10)
    b.box(G(0.2, 2.38, -2.61), G(0.2, 2.43, -2.61), 0.10, 0.06, shade(BONE, 0.85), 1)
    for s in (-1, 1):
        lump(b, G(0.2 + s * 0.038, 2.475, -2.60), 0.024, 0.024, 0.014, CHAR, rnd, 0)
    # The table. The map lies on it in code, at 0.90
    X, Z = -0.9, 0.55
    for k in range(5):
        b.box(G(X - 1.45, 0.86, Z - 0.64 + k * 0.32), G(X + 1.45, 0.86, Z - 0.64 + k * 0.32), 0.312, 0.07, shade(WOOD, 0.95 + 0.12 * (k % 2)), 4, 0.004)
    for x in (X - 1.25, X + 1.25):
        for z in (Z - 0.6, Z + 0.6):
            b.box(G(x, 0, z), G(x, 0.83, z), 0.12, 0.12, DARK, 2)
        b.box(G(x, 0.25, Z - 0.6), G(x, 0.25, Z + 0.6), 0.07, 0.09, DARK, 1)
    b.box(G(X - 1.25, 0.25, Z), G(X + 1.25, 0.25, Z), 0.07, 0.09, DARK, 2)
    top = lambda x, z: G(X + x, 0.895, Z + z)
    b.log(top(1.22, -0.55), top(1.22, -0.55) + UP * 0.07, 0.045, 0.035, (0.03, 0.035, 0.05), 8)  # ink, and a quill in it
    b.tube([top(1.22, -0.55) + UP * 0.05, top(1.27, -0.58) + UP * 0.20, top(1.36, -0.60) + UP * 0.33], [0.004, 0.010, 0.002], 4, (0.42, 0.40, 0.36))
    for k, (w, c) in enumerate(((0.30, (0.13, 0.035, 0.03)), (0.26, (0.04, 0.06, 0.05)), (0.22, (0.09, 0.058, 0.036)))):
        b.box(top(-1.22, -0.45) + G(-w / 2, 0.03 + k * 0.055, 0.02 * k), top(-1.22, -0.45) + G(w / 2, 0.03 + k * 0.055, -0.03 * k), 0.24 - k * 0.02, 0.05, c, 1)
    b.log(top(-1.2, 0.55), top(-1.2, 0.55) + UP * 0.12, 0.028, 0.026, (0.42, 0.38, 0.28), 7)  # a candle
    b.log(top(-1.2, 0.55), top(-1.2, 0.55) + UP * 0.015, 0.075, 0.07, IRON, 9)
    # Dividers, left open
    for s in (-1, 1):
        b.tube([top(1.12, 0.45) + UP * 0.02, top(1.12 + s * 0.05, 0.62) + UP * 0.012], [0.010, 0.003], 5, GOLD_DARK)
    # The telescope, on its three legs, looking out over the wall
    c = G(2.65, 1.35, 1.9)
    for k in range(3):
        a = k / 3 * math.tau + 0.4
        b.log(G(c.x + math.cos(a) * 0.52, 0, -c.y + math.sin(a) * 0.52), c, 0.028, 0.022, SAWN, 5)
    d = G(0.35, 0.42, 0.85).normalized()
    for t0, t1, r, tone in ((-0.55, 0.05, 0.045, GOLD_DARK), (0.05, 0.60, 0.060, (0.10, 0.045, 0.03)), (0.56, 0.68, 0.070, GOLD_DARK), (-0.62, -0.55, 0.030, IRON)):
        b.log(c + UP * 0.06 + d * t0, c + UP * 0.06 + d * t1, r, r, tone, 10, 0.0, 1, shade(tone, 0.3))
    # A stool, and more books than there is room for
    b.log(G(0.95, 0.40, 1.75), G(0.95, 0.46, 1.75), 0.2, 0.2, SAWN, 10)
    for k in range(3):
        a = k / 3 * math.tau
        b.log(G(0.95 + math.cos(a) * 0.2, 0, 1.75 + math.sin(a) * 0.2), G(0.95 + math.cos(a) * 0.1, 0.41, 1.75 + math.sin(a) * 0.1), 0.024, 0.024, DARK, 5)
    for x, z, n in ((2.6, -1.9, 6), (3.0, -1.55, 3), (-3.1, -1.8, 5)):
        for k in range(n):
            w, a = rnd.uniform(0.26, 0.38), rnd.uniform(-0.3, 0.3)
            cover = shade(rnd.choice([(0.13, 0.035, 0.03), (0.04, 0.06, 0.05), (0.09, 0.058, 0.036), (0.05, 0.055, 0.09)]), rnd.uniform(0.8, 1.3))
            b.box(G(x - w / 2, 0.04 + k * 0.075, z + a * w / 2), G(x + w / 2, 0.04 + k * 0.075, z - a * w / 2), 0.26, 0.07, cover, 1)
    shop_sign(b, "book", 2.9, 3.35, 2.3)
    save(b, "study")


def leather():
    """What stands beside the forge, for working hides."""
    b = Builder()
    for x in (-1.1, 1.1):
        b.log(G(x, -0.1, 0), G(x, 2.5, 0), 0.085, 0.07, WOOD, 7, 0.15, 3)
    for y in (0.33, 2.25):
        b.log(G(-1.3, y, 0), G(1.3, y + 0.03, 0), 0.06, 0.055, DARK, 6)
        for x in (-1.1, 1.1):
            wrap(b, G(x, y, 0), UP, 0.1, 2)
    save(b, "tan_frame")
    hide("hide_scraped", (0.26, 0.20, 0.14), (0.20, 0.14, 0.09))


def workbench():
    """A split log to work at, for hides, bows and arrows, out in the weather like everything else."""
    b, rnd = Builder(), random.Random(83)
    # One trunk split down the middle, flat side up, on crossed branches
    n, half = 9, 7
    P, C, N, F = [], [], [], []
    for i in range(n):
        x = -1.6 + 3.2 * i / (n - 1)
        for k in range(half + 1):
            a = math.pi * k / half
            r = (0.42 - 0.015 * i) * (1 + 0.07 * noise.noise(V((x * 1.3, a * 1.5, 3))))
            P.append(G(x, 0.9 - math.sin(a) * r * 0.62, -0.42 + math.cos(a) * r))
            C.append(shade(BARK, 0.8 + 0.5 * noise.noise(V((x * 2, a * 3, 0)))))
            N.append(G(0, -math.sin(a), math.cos(a)))
    for i in range(n - 1):
        for k in range(half):
            q = i * (half + 1) + k
            F.append((q, q + 1, q + half + 2, q + half + 1))
    b.add(P, C, N, F)
    for i in (0, n - 1):  # its ends
        rim = P[i * (half + 1):(i + 1) * (half + 1)]
        b.add(rim, [shade(CUT, 0.7)] * len(rim), [G(1 if i else -1, 0, 0)] * len(rim), [tuple(range(half + 1))])
    b.sheet(lambda u, v: G(-1.6 + 3.2 * u, 0.905 + 0.008 * math.sin(v * 13 + u * 3), -0.42 + (0.5 - v) * (0.83 - 0.12 * u)), 16, 8, lambda u, v: shade(SAWN, 0.72 + 0.22 * math.sin(v * 21 + math.sin(u * 5))), 0.5)
    for x in (-1.15, 1.2):
        for s in (-1, 1):
            b.log(G(x + s * 0.06, -0.08, -0.42 + s * 0.5), G(x + s * 0.04, 0.98 if s < 0 else 0.8, -0.42 - s * 0.38), 0.06, 0.05, BARK, 6, 0.25, 3)
        wrap(b, G(x, 0.42, -0.42), V((1, 0, 0)), 0.1, 3)
    top = lambda x, z, y=0.0: G(x, 0.91 + y, z)
    # A bow stave being shaped, a drawknife across the shavings, a mallet, and a cord
    b.tube([top(-1.35, -0.62, 0.03), top(-0.6, -0.5, 0.045), top(0.1, -0.52, 0.045), top(0.75, -0.68, 0.03)], [0.012, 0.026, 0.026, 0.012], 6, shade(SAWN, 1.2))
    b.box(top(-0.2, -0.24, 0.02), top(0.2, -0.2, 0.02), 0.05, 0.012, STEEL, 1)
    for x, z in ((-0.25, -0.24), (0.25, -0.2)):
        b.log(top(x, z, 0.02), top(x, z + 0.12, 0.03), 0.018, 0.016, DARK, 6)
    b.log(top(0.72, -0.3, 0.02), top(1.05, -0.2, 0.02), 0.018, 0.018, SAWN, 6)
    b.log(top(1.03, -0.29, 0.06), top(1.10, -0.10, 0.06), 0.06, 0.06, WOOD, 8, 0.03, 1, SAWN)
    for k in range(9):
        lump(b, top(rnd.uniform(-0.7, 0.5), rnd.uniform(-0.4, -0.06), 0.01), 0.05, 0.03, 0.012, shade(SAWN, rnd.uniform(1.0, 1.4)), rnd, 0.4, 3, 5)
    for k in range(3):
        wrap(b, top(-1.2, -0.25, 0.02 + k * 0.018), UP, 0.075 - k * 0.012, 1)
    # Shafts in a crock, hides over the end of it, and a chopping block with offcuts beside it
    b.log(G(-0.75, 0.0, -0.42), G(-0.75, 0.28, -0.42), 0.12, 0.14, STONE, 9, 0.03, 2, CHAR)
    for k in range(7):
        a = k * 0.9
        b.log(G(-0.75 + math.cos(a) * 0.05, 0.08, -0.42 + math.sin(a) * 0.05), G(-0.75 + math.cos(a) * 0.11, 0.5, -0.42 + math.sin(a) * 0.11), 0.009, 0.009, SAWN, 4)
    b.sheet(lambda u, v: G(1.18 + u * 0.36 + 0.03 * math.sin(v * 9), 0.93 - 0.55 * max(0, abs(v - 0.5) * 2 - 0.62) - 0.02 * math.sin(u * 8), -0.42 + (0.5 - v) * 1.02), 6, 20, lambda u, v: shade(WOLF, 0.75 + 0.3 * abs(math.sin(u * 6 + v * 3))), 0.6)
    b.log(G(1.35, -0.1, 0.55), G(1.35, 0.46, 0.55), 0.27, 0.25, BARK, 10, 0.08, 2, CUT)
    for k in range(5):
        a = rnd.uniform(0, math.tau)
        c = G(1.35 + math.cos(a) * 0.5, 0.05, 0.55 + math.sin(a) * 0.4)
        d = V((math.cos(a * 3), math.sin(a * 3), 0)) * 0.18
        b.log(c - d, c + d, 0.045, 0.04, SAWN, 5)
    save(b, "workbench")


def cauldron():
    """A round-bellied pot on chains, to hang over the bigger campfire from its three poles."""
    HANGS = 0.14
    for name, metal in (("cauldron", IRON), ("cauldron_dark", of("metal", (0.036, 0.046, 0.082)))):
        b, rnd = Builder(), random.Random(12)
        n = 18
        outer = [(0.24, 0.10), (0.27, 0.34), (0.36, 0.48), (0.52, 0.555), (0.70, 0.545), (0.84, 0.48), (0.91, 0.465), (0.95, 0.54), (0.985, 0.545), (0.985, 0.47), (0.86, 0.44)]
        P = [G(math.cos(i / n * math.tau) * r, y + HANGS, math.sin(i / n * math.tau) * r) for y, r in outer for i in range(n)]
        # Black with soot at the bottom
        C = [mix(shade(metal, rnd.uniform(0.85, 1.15)), CHAR, max(0, min(0.75, (0.5 - y) * 2.4))) for y, _ in outer for _ in range(n)]
        N = []
        for j, (y, r) in enumerate(outer):
            (y0, r0), (y1, r1) = outer[max(0, j - 1)], outer[min(len(outer) - 1, j + 1)]
            for i in range(n):
                out = G(math.cos(i / n * math.tau), 0, math.sin(i / n * math.tau))
                N.append(out * (y1 - y0) + UP * (r0 - r1))
        F = [(j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n) for j in range(len(outer) - 1) for i in range(n)]
        b.add(P, C, N, F)
        # Three chains from the rim up to a ring
        ring = G(0, 2.2, 0)
        for k in range(3):
            a = k * math.tau / 3 + math.pi / 3
            foot = G(math.sin(a) * 0.53, 0.94 + HANGS, math.cos(a) * 0.53)
            b.block(foot, (0.1, 0.12, 0.1), metal, rnd, a, 0.1)
            links = 9
            for i in range(links):
                p, q = foot.lerp(ring, i / links), foot.lerp(ring, (i + 1.15) / links)
                side = (q - p).cross(UP).normalized() if i % 2 else (q - p).cross((q - p).cross(UP)).normalized()
                m = (p + q) / 2
                b.tube([p, m + side * 0.028, q, m - side * 0.028, p], [0.011] * 5, 4, metal)
        b.tube([ring + G(math.cos(i / 8 * math.tau) * 0.06, math.sin(i / 8 * math.tau) * 0.06, 0) for i in range(9)], [0.016] * 9, 5, metal)
        b.tube([ring + G(0, 0.05, 0), G(0, 2.75, 0)], [0.016, 0.016], 5, metal)
        save(b, name, floor=0.5)
    b = Builder()
    b.tube([G(0, 0, 0), G(0.008, 0.7, 0), G(0, 1.38, 0)], [0.036, 0.028, 0.032], 6, SAWN)
    b.box(G(0, -0.24, 0), G(0, 0.08, 0), 0.17, 0.035, DARK, 3)
    save(b, "paddle", floor=0.8)


def map_table():
    """A trestle table in the open, with a lantern to read by. The map lies on it in code, at 0.90."""
    b, rnd = Builder(), random.Random(84)
    for k in range(5):
        b.box(G(-1.15, 0.86, -0.64 + k * 0.32), G(1.15, 0.86, -0.64 + k * 0.32), 0.312, 0.07, shade(WOOD, 0.95 + 0.12 * (k % 2)), 4, 0.004)
    for x in (-0.85, 0.85):
        for s in (-1, 1):
            b.log(G(x, -0.05, s * 0.68), G(x, 0.84, -s * 0.12), 0.055, 0.05, DARK, 6, 0.06, 2)
        wrap(b, G(x, 0.52, 0), V((1, 0, 0)), 0.1, 2)
    b.log(G(-0.95, 0.46, 0), G(0.95, 0.46, 0), 0.045, 0.045, DARK, 6)
    top = lambda x, z, y=0.0: G(x, 0.895 + y, z)
    # Stones to hold the corners down, a stub of charcoal, and a candle
    for x, z in ((-0.86, -0.62), (0.88, -0.6), (0.84, 0.62)):
        lump(b, top(x, z, 0.035), 0.075, 0.045, 0.06, STONE, rnd, 0.25, 4, 7)
    b.log(top(0.94, 0.1, 0.014), top(1.02, 0.24, 0.014), 0.013, 0.010, CHAR, 5)
    b.log(top(-0.98, 0.55), top(-0.98, 0.55, 0.11), 0.028, 0.026, (0.42, 0.38, 0.28), 7)
    b.log(top(-0.98, 0.55), top(-0.98, 0.55, 0.015), 0.075, 0.07, IRON, 9)
    # A round to sit on
    b.log(G(0.35, -0.05, 1.35), G(0.35, 0.44, 1.35), 0.21, 0.2, BARK, 10, 0.08, 2, CUT)
    save(b, "map_table")


# --------------------------------------------------------------------------
# The old ore camp


def mine():
    """The adit: a timbered mouth between boulders, half boarded up, with rails running out."""
    b, rnd = Builder(), random.Random(20)
    for i, (x, z, sx, sy, h) in enumerate((
        (-3.6, -1.0, 2.3, 2.2, 4.6), (3.7, -1.2, 2.4, 2.3, 4.2), (-6.3, -1.8, 2.2, 2.0, 2.9), (6.6, -2.2, 2.3, 2.2, 3.1),
        (-2.9, 0.9, 1.0, 0.9, 1.5), (3.2, 0.9, 1.1, 0.9, 1.2), (-5.0, 0.7, 1.3, 1.1, 1.4), (5.3, 0.4, 1.4, 1.2, 1.7),
    )):
        boulder(b, 70 + i, sx, sy, h, 12, 3 if h > 2 else 2, G(x, -0.3, z))
    boulder(b, 90, 4.6, 2.4, 3.6, 13, 3, G(0.2, 3.1, -2.6))
    boulder(b, 91, 1.9, 1.3, 1.5, 9, 2, G(-1.4, 3.35, -0.9))
    boulder(b, 92, 1.6, 1.2, 1.2, 9, 2, G(1.5, 3.4, -0.8))
    # The dark inside
    k = (0.003, 0.003, 0.004)
    w, h, d = 1.6, 3.2, -4.2
    for q, n in (
        ([(-w, 0, 0), (-w, h, 0), (-w, h, d), (-w, 0, d)], (1, 0, 0)), ([(w, 0, 0), (w, h, 0), (w, h, d), (w, 0, d)], (-1, 0, 0)),
        ([(-w, h, 0), (w, h, 0), (w, h, d), (-w, h, d)], (0, -1, 0)), ([(-w, 0, d), (w, 0, d), (w, h, d), (-w, h, d)], (0, 0, 1)),
        ([(-w, 0.04, 0), (w, 0.04, 0), (w, 0.04, d), (-w, 0.04, d)], (0, 1, 0)),
    ):
        b.add([G(*p) for p in q], [SOIL if p[2] == 0 and n[1] >= 0 else k for p in q] if n != (0, 0, 1) else [k] * 4, [G(*n)] * 4, [(0, 1, 2, 3)])
    for z in (0.15, -1.3):
        for s in (-1, 1):
            b.log(G(s * 1.62, -0.2, z), G(s * 1.45, 3.15, z), 0.23, 0.2, WOOD, 8, 0.2, 4, moss_to=1.6)
        b.log(G(-2.2, 3.2, z), G(2.2, 3.12, z), 0.24, 0.22, WOOD, 8, 0.2, 5)
    for s in (-1, 1):
        b.log(G(s * 1.5, 2.3, 0.2), G(s * 0.75, 3.05, 0.2), 0.1, 0.09, DARK, 6)
    b.box(G(-0.75, 3.35, 0.42), G(0.75, 3.75, 0.40), 0.06, 0.5, SAWN, 3, 0.015)  # name board, one nail left
    # Rails and sleepers, out into the camp
    for i in range(9):
        z = -1.4 + i * 0.85
        b.box(G(-0.85, 0.05, z), G(0.85, 0.05, z + rnd.uniform(-0.08, 0.08)), 0.2, 0.12, DARK, 2, 0.02)
    for s in (-1, 1):
        b.box(G(s * 0.5, 0.15, -3), G(s * 0.5, 0.15, 5.2), 0.06, 0.09, RUST, 8)
    for _ in range(18):
        s = rnd.uniform(0.15, 0.4)
        b.block(G(rnd.choice((-1, 1)) * rnd.uniform(1.0, 3.0), s * 0.3, rnd.uniform(1.0, 4.0)), (s, s, s * 0.7), STONE, rnd, rnd.uniform(0, 3), 0.17, 0.2)
    save(b, "mine")
    b = Builder()  # What was nailed across it, until the miners come back
    b.box(G(-1.9, 1.5, 0.42), G(1.75, 2.15, 0.42), 0.05, 0.3, WOOD, 4, 0.02)
    b.box(G(-1.8, 2.5, 0.45), G(1.8, 2.2, 0.45), 0.05, 0.28, WOOD, 4, 0.02)
    b.box(G(-1.75, 0.85, 0.42), G(-0.35, 0.7, 0.5), 0.05, 0.28, WOOD, 3, 0.02)  # snapped off by something large
    b.box(G(0.4, 0.05, 1.5), G(1.7, 0.1, 1.0), 0.28, 0.05, WOOD, 3, 0.02)
    save(b, "mine_boards")


def web(b, at, across, up, r, rnd, spokes=9, rings=5):
    """A cobweb hung in a frame of two directions, sagging, with a strand or two gone."""
    SILK = (0.420, 0.430, 0.420)
    at = V(at)
    ends = []
    for k in range(spokes):
        a = k / spokes * math.tau + rnd.uniform(-0.15, 0.15)
        ends.append((across * math.cos(a) + up * math.sin(a)) * r * rnd.uniform(0.8, 1.15))
        b.tube([at, at + ends[-1]], [0.007, 0.010], 3, SILK)
    for j in range(1, rings + 1):
        for k in range(spokes):
            if rnd.random() < 0.12:
                continue
            p, q = ends[k] * j / rings * 0.9, ends[(k + 1) % spokes] * j / rings * 0.9
            b.tube([at + p, at + (p + q) * 0.46, at + q], [0.006] * 3, 3, SILK)


def digging():
    """An open cut in a rock face, given up: ledges with a ladder to them, props, a way in that has fallen in and been spun over, and a track with a cart tipped off the end. It faces +z, and is 24 across."""
    b, rnd = Builder(), random.Random(41)
    # The face, in ledges, and lower round the sides
    for i, (x, z, sx, sy, h) in enumerate((
        (-10.4, -0.6, 2.6, 2.2, 3.4), (-6.8, -1.4, 2.6, 2.2, 5.2), (-4.4, -2.6, 2.4, 2.0, 6.6), (3.0, -2.4, 2.9, 2.2, 6.0), (6.6, -1.5, 2.7, 2.2, 4.6), (10.2, -0.6, 2.7, 2.2, 3.6),
        (-11.6, 2.6, 1.9, 2.0, 2.3), (11.4, 2.6, 2.0, 2.0, 2.5), (-12.2, 5.2, 1.2, 1.3, 1.2), (12.0, 5.2, 1.3, 1.2, 1.3), (-4.1, -0.2, 1.1, 1.0, 1.9), (1.4, -0.2, 1.0, 0.9, 1.7),
    )):
        boulder(b, 300 + i, sx, sy, h, 13, 3 if h > 2 else 2, G(x, -0.6, z))
    boulder(b, 330, 4.0, 2.3, 3.0, 13, 3, G(-1.4, 3.1, -2.7))
    # Cut square where the ore came out, with the marks still red
    for x, y, z, sx, sy, sz in ((5.0, 0.55, 0.3, 2.9, 1.3, 1.6), (7.6, 0.4, 0.8, 2.3, 1.0, 1.5), (5.6, 1.7, -0.5, 2.6, 1.3, 1.4), (-8.0, 0.5, 0.7, 2.6, 1.2, 1.6), (-8.6, 1.6, -0.1, 2.0, 1.1, 1.3)):
        b.block(G(x, y, z), (sx, sy, sz), mix(STONE, RUST, 0.12), rnd, rnd.uniform(-0.08, 0.08), 0.07, 0.12)
        for _ in range(4):
            b.block(G(x + rnd.uniform(-0.4, 0.4) * sx, y + rnd.uniform(-0.3, 0.35) * sy, z + sz * 0.49), (rnd.uniform(0.15, 0.45), rnd.uniform(0.08, 0.2), 0.1), mix(RUST, IRON, 0.3), rnd, 0, 0.2, 0.2)
    # The way in
    X = -1.5
    k = (0.003, 0.003, 0.004)
    b.add([G(X - 1.5, 0, -1.2), G(X + 1.5, 0, -1.2), G(X + 1.5, 3.2, -1.2), G(X - 1.5, 3.2, -1.2)], [k] * 4, [G(0, 0, 1)] * 4, [(0, 1, 2, 3)])
    for z in (0.35, -0.9):
        b.log(G(X - 1.65, -0.2, z), G(X - 1.45, 3.1, z), 0.22, 0.19, WOOD, 8, 0.2, 4, moss_to=1.4)
        b.log(G(X + 1.65, -0.2, z), G(X + 1.5, 3.0 if z < 0 else 1.7, z), 0.22, 0.19, WOOD, 8, 0.2, 4, moss_to=1.4)
    b.log(G(X - 2.0, 3.15, -0.9), G(X + 2.0, 3.1, -0.9), 0.22, 0.2, WOOD, 8, 0.2, 4)
    b.log(G(X - 1.9, 3.15, 0.35), G(X + 1.5, 0.5, 0.95), 0.22, 0.2, WOOD, 8, 0.2, 5)  # the one that broke
    for _ in range(26):
        s = rnd.uniform(0.3, 0.85)
        x = rnd.uniform(-1.3, 1.5)
        b.block(G(X + x, s * 0.3 + max(0, rnd.uniform(0, 0.75) * (1 + x * 0.6)), rnd.uniform(-1.0, 0.5)), (s, s * 0.8, s), STONE, rnd, rnd.uniform(0, 3), 0.17, 0.2)
    web(b, G(X - 0.35, 2.0, 0.42), G(1, 0, 0), G(-0.1, 1, 0), 1.15, rnd, 11, 6)
    web(b, G(3.4, 2.6, 0.3), G(0.9, 0, 0.35), G(0, 1, 0.15), 1.0, rnd)
    web(b, G(-5.9, 1.9, 0.95), G(0.9, 0.2, -0.2), G(0, 1, 0.2), 0.95, rnd)
    # A ladder up to a ledge, and props along the face
    for s in (-1, 1):
        b.log(G(5.5 + s * 0.27, 0, 1.75), G(5.6 + s * 0.25, 3.3, 0.5), 0.05, 0.045, SAWN, 6, 0.05, 3)
    for j in range(8):
        if j != 5:
            y = 0.3 + j * 0.37
            b.log(G(5.2, y, 1.75 - y * 0.38), G(5.85, y + 0.02, 1.75 - y * 0.38), 0.032, 0.03, SAWN, 5)
    for x, z, y in ((-6.0, 1.3, 2.9), (-9.9, 1.9, 2.3), (8.9, 1.9, 2.5)):
        b.log(G(x, -0.2, z), G(x + 0.15, y, z - 0.8), 0.15, 0.13, WOOD, 7, 0.15, 3)
        b.box(G(x - 0.5, y, z - 0.85), G(x + 0.8, y + 0.06, z - 0.85), 0.35, 0.1, DARK, 2, 0.01)
    # The track, which has parted, and what ran off the end of it
    for i in range(12):
        z = 0.9 + i * 0.8
        if i not in (6, 9):
            b.box(G(X - 0.85, 0.05, z), G(X + 0.85, 0.05, z + rnd.uniform(-0.15, 0.15)), 0.2, 0.12, DARK, 2, 0.02)
    b.box(G(X - 0.5, 0.16, 0.3), G(X - 0.5, 0.15, 9.6), 0.06, 0.09, RUST, 8)
    b.box(G(X + 0.5, 0.16, 0.3), G(X + 0.5, 0.15, 6.6), 0.06, 0.09, RUST, 6)
    b.box(G(X + 0.55, 0.15, 6.8), G(X + 1.15, 0.32, 9.0), 0.06, 0.09, RUST, 3)
    # On its side, wheels toward the track
    c = G(X + 1.2, 0.62, 10.0)
    turn = lambda p: c + G(0.94 * p[0] + 0.34 * p[2], p[1], -0.34 * p[0] + 0.94 * p[2])
    for z in (-0.75, 0.75):
        b.box(turn((-0.48, 0.02, z)), turn((0.55, 0.02, z)), 0.07, 1.05, WOOD, 3, 0.02)
    for y in (-0.5, 0.52):
        for q in range(3):
            b.box(turn((-0.36 + q * 0.34, y, -0.78)), turn((-0.36 + q * 0.34, y, 0.78)), 0.32, 0.07, shade(WOOD, 0.8 + 0.2 * q), 3, 0.02)
    for q in range(3):
        b.box(turn((-0.52, -0.34 + q * 0.34, -0.78)), turn((-0.52, -0.34 + q * 0.34, 0.78)), 0.07, 0.32, DARK, 3, 0.02)
    for z in (-0.5, 0.5):
        b.log(turn((-0.72, -0.6, z)), turn((-0.72, 0.62, z)), 0.04, 0.04, IRON, 6)
        for y in (-0.5, 0.5):
            b.log(turn((-0.72, y - 0.045, z)), turn((-0.72, y + 0.045, z)), 0.23, 0.23, RUST, 12, 0, 1, shade(RUST, 0.7))
    for _ in range(22):
        s = rnd.uniform(0.14, 0.34)
        b.block(turn((rnd.uniform(0.3, 1.9), s * 0.35 - 0.6, rnd.uniform(-0.8, 0.8))), (s, s * 0.8, s), mix(STONE, RUST, rnd.uniform(0.1, 0.6)), rnd, rnd.uniform(0, 3), 0.2, 0.2)
    for _ in range(40):
        s = rnd.uniform(0.15, 0.45)
        x = rnd.uniform(-10, 10)
        if abs(x - X) > 1.2:
            b.block(G(x, s * 0.3, rnd.uniform(1.0, 5.0)), (s, s, s * 0.75), STONE, rnd, rnd.uniform(0, 3), 0.17, 0.2)
    save(b, "digging")


def mill():
    """The mill on the stream: a roof on posts, the saw under it, and the wheel that drives it."""
    # Built round the foot of the ladder.
    b, rnd = Builder(), random.Random(61)
    for x in (-3.9, 0, 3.9):
        post(b, x, -2.5, 3.0, 0.16)
        if x:
            post(b, x, 2.5, 4.1, 0.17)
        rail(b, G(x, 2.9, -2.9), G(x, 4.25, 3.0), 0.1)
    rail(b, G(-4.2, 2.95, -2.5), G(4.2, 2.95, -2.5), 0.12)
    rail(b, G(-4.2, 4.05, 2.5), G(4.2, 4.05, 2.5), 0.15)
    for s in (-1, 1):
        rail(b, G(s * 3.9, 2.9, 2.5), G(s * 2.9, 3.95, 2.5), 0.08, DARK)
    for k in range(9):
        y = 0.2 + k * 0.30
        b.box(G(-4.05, y, -2.68), G(4.05 - rnd.uniform(0, 0.12), y, -2.68), 0.05, 0.28, SAWN if k in (4, 7) else WOOD, 6, 0.015)
    lo, hi = (3.0, -3.1), (4.4, 3.3)
    boards(b, rnd, -4.4, 4.4, lo, hi, 9, WOOD, 0.0, 0.42)
    for x in (2.32, 2.88):
        b.log(G(x, 0, 3.75), G(x, 4.75, 3.0), 0.045, 0.04, SAWN, 6, 0.05, 3)
    for k in range(11):
        y = 0.35 + k * 0.4
        z = 3.75 - 0.75 * y / 4.75
        b.log(G(2.28, y, z), G(2.92, y, z), 0.026, 0.026, SAWN, 5, 0.05, 1)
    for i in range(len(b.v)):
        b.v[i] = b.v[i] - G(2.6, 0, 3.1)
    save(b, "mill_sound")

    # A frame saw taller than a man, on a bed to carry the log
    b, rnd = Builder(), random.Random(62)
    for s in (-1, 1):
        b.box(G(-3.2, 0.62, s * 0.38), G(3.2, 0.62, s * 0.38), 0.13, 0.2, DARK, 5, 0.01)
    for x in (-2.9, -1.2, 1.2, 2.9):
        for s in (-1, 1):
            b.box(G(x, 0, s * 0.5), G(x, 0.6, s * 0.36), 0.13, 0.13, DARK, 2, 0.01)
        b.box(G(x, 0.3, -0.46), G(x, 0.3, 0.46), 0.09, 0.1, DARK, 2)
    for s in (-1, 1):
        b.box(G(0, 0, s * 0.72), G(0, 2.75, s * 0.72), 0.2, 0.18, WOOD, 5, 0.012)
        b.box(G(-0.8, 0.05, s * 0.72), G(0, 1.2, s * 0.72), 0.12, 0.12, DARK, 2)
        b.box(G(0.8, 0.05, s * 0.72), G(0, 1.2, s * 0.72), 0.12, 0.12, DARK, 2)
    b.box(G(0, 2.72, -0.95), G(0, 2.72, 0.95), 0.2, 0.2, WOOD, 3, 0.012)
    for s in (-1, 1):
        b.box(G(0, 0.75, s * 0.52), G(0, 2.3, s * 0.52), 0.09, 0.09, SAWN, 3, 0.01)
    for y in (0.78, 2.27):
        b.box(G(0, y, -0.6), G(0, y, 0.6), 0.1, 0.12, SAWN, 3, 0.01)
    for s in (-0.17, 0.17):
        b.box(G(0, 0.8, s), G(0, 2.25, s), 0.16, 0.014, STEEL, 2)
    # The crank and its wheel
    hub = G(0.0, 1.0, 1.12)
    wheel(b, hub, G(0, 0, 1), 0.72)
    b.log(G(0, 1.0, 0.72), G(0, 1.0, 1.3), 0.05, 0.05, IRON, 7, 0, 1, IRON)
    b.box(G(0.0, 1.0, 1.27), G(0.38, 1.22, 1.27), 0.07, 0.06, IRON, 1)
    b.log(G(0.38, 1.22, 1.27), G(0.38, 1.22, 1.62), 0.03, 0.03, SAWN, 6, 0, 1)
    b.log(G(-3.0, 1.0, 0), G(-0.05, 1.0, 0), 0.30, 0.29, BARK, 10, 0.2, 4)
    for z, y in ((-0.19, 0.95), (0.0, 0.98), (0.19, 0.95)):
        b.box(G(0.05, y, z), G(2.7, y - 0.02, z), 0.16, 0.46 - abs(z), SAWN, 4, 0.006)
    lump(b, G(0.2, 0, 0), 0.9, 0.5, 0.30, (0.27, 0.20, 0.115), rnd, 0.4)
    for k in range(4):
        b.box(G(-3.3, 0.06 + k * 0.09, -1.75 + rnd.uniform(-0.05, 0.05)), G(-0.4, 0.06 + k * 0.09, -1.75), 0.75, 0.07, SAWN, 4, 0.008)
    save(b, "mill_saw")

    # The wheel that drives it, about its own middle, axle toward the mill; and what holds that up
    b, rnd = Builder(), random.Random(66)
    R, wide, n = 1.55, 0.95, 12
    ring = lambda a, r, z: G(math.cos(a) * r, math.sin(a) * r, z)
    old = mix(WOOD, MOSS, 0.12)
    for z in (-wide / 2, wide / 2):
        for r, t in ((R * 0.98, 0.17), (R * 0.72, 0.1)):
            for k in range(24):
                p, q = ring(k / 24 * math.tau, r, z), ring((k + 1) / 24 * math.tau, r, z)
                b.box(p, q, 0.07, t, shade(old, rnd.uniform(0.75, 1.1)), 1, 0.006)
        for k in range(6):
            b.box(ring(k / 6 * math.tau, 0.1, z), ring(k / 6 * math.tau, R * 0.95, z), 0.08, 0.11, shade(DARK, 1.1), 3, 0.01)
    for k in range(n):
        if k == 7:  # one has gone
            continue
        a = (k + 0.5) / n * math.tau
        d = ring(a, 1, 0)
        side = ring(a + math.pi / 2, 1, 0)
        c = mix(shade(WOOD, rnd.uniform(0.7, 1.1)), MOSS, rnd.uniform(0, 0.45))
        P = [d * r + side * w + G(0, 0, z) for z in (-wide / 2, wide / 2) for w in (-0.028, 0.028) for r in (R * 0.72, R * 1.12)]
        for f in ((0, 1, 5, 4), (2, 3, 7, 6), (1, 3, 7, 5), (0, 2, 6, 4), (0, 1, 3, 2), (4, 5, 7, 6)):
            q = [P[i] for i in f]
            nrm = (q[1] - q[0]).cross(q[2] - q[0]).normalized()
            mid = sum(q, V((0, 0, 0))) / 4 - d * R * 0.92
            if nrm.dot(mid) < 0:
                nrm, q = -nrm, q[::-1]
            b.add(q, [c] * 4, [nrm] * 4, [(0, 1, 2, 3)])
    b.log(G(0, 0, -0.85), G(0, 0, 2.2), 0.13, 0.13, DARK, 9, 0.05, 3)
    for z in (-0.5, 0.5):
        b.tube([G(0, 0, z - 0.05), G(0, 0, z + 0.05)], [0.17, 0.17], 9, RUST)
    save(b, "mill_wheel", ground=False)
    b, rnd = Builder(), random.Random(67)
    for z in (-0.78, 0.82):
        for s in (-1, 1):
            b.log(G(s * 0.75, -2.0, z), G(s * 0.06, 0.02, z), 0.11, 0.09, WOOD, 7, 0.12, 3)
        b.box(G(-0.22, -0.19, z), G(0.22, -0.19, z), 0.2, 0.13, DARK, 1)
    save(b, "mill_wheel_frame", ground=False)

    # A pole of skulls, to say whose clearing it is
    b, rnd = Builder(), random.Random(65)
    b.log(G(0, -0.1, 0), G(0.05, 2.9, 0.02), 0.13, 0.10, DARK, 8, 0.3, 5, DARK)
    for k in range(9):
        a = k * 0.7
        b.block(G(math.cos(a) * 0.42, 0.10, math.sin(a) * 0.42), (0.3, 0.24, 0.24), STONE, rnd, a, 0.2)
    b.log(G(-0.75, 2.25, 0.06), G(0.75, 2.38, 0.06), 0.05, 0.045, DARK, 6, 0.2, 3)
    for x, y, s in ((0.03, 2.95, 1.35), (-0.62, 2.12, 0.8), (0.60, 2.22, 0.8), (0.02, 1.62, 1.0)):
        z = 0.02 if y > 2.9 else 0.14
        lump(b, G(x, y, z), 0.12 * s, 0.14 * s, 0.13 * s, BONE, rnd, 0.06, 8, 11)
        b.box(G(x, y - 0.10 * s, z + 0.05 * s), G(x, y - 0.12 * s, z + 0.19 * s), 0.12 * s, 0.09 * s, shade(BONE, 0.9), 2, 0.01, 0.7)
        for e in (-1, 1):
            lump(b, G(x + e * 0.045 * s, y + 0.01 * s, z + 0.115 * s), 0.028 * s, 0.022 * s, 0.03 * s, CHAR, rnd, 0.0, 4, 7)
    for s in (-1, 1):
        b.tube([G(s * 0.10, 3.05, 0), G(s * 0.34, 3.22, -0.03), G(s * 0.42, 3.52, 0.02)], [0.035, 0.028, 0.006], 6, shade(BONE, 0.6))
        b.tube([G(s * 0.34, 3.22, -0.03), G(s * 0.55, 3.34, 0.05)], [0.022, 0.005], 5, shade(BONE, 0.6))
        x0 = s * 0.42
        b.sheet(lambda u, v: G(x0 + (u - 0.5) * 0.24 * (1 - 0.3 * v), 2.28 - 0.85 * v, 0.13 + 0.03 * math.sin(v * 7 + u * 4)), 4, 7, RED, 0.6)
        b.sheet(lambda u, v: G(x0 - (u - 0.5) * 0.24 * (1 - 0.3 * v), 2.28 - 0.85 * v, 0.12 + 0.03 * math.sin(v * 7 + (1 - u) * 4)), 4, 7, RED, 0.6)
    wrap(b, G(0.03, 2.3, 0.04), UP, 0.11, 3)
    save(b, "totem")


def spoil():
    b, rnd = Builder(), random.Random(22)
    lump(b, G(0, -0.1, 0), 1.9, 1.5, 0.95, mix(STONE, SOIL, 0.55), rnd, 0.35, 8, 16)
    for _ in range(46):
        a, r = rnd.uniform(0, 6.28), rnd.uniform(0.1, 1)
        s = rnd.uniform(0.14, 0.4)
        y = 0.8 * math.sqrt(max(0, 1 - r * r))
        b.block(G(math.cos(a) * r * 1.95, y, math.sin(a) * r * 1.55), (s, s, s * 0.75), STONE, rnd, a, 0.18, 0.25)
    b.log(G(0.5, 0.55, 0.5), G(0.9, 1.75, 0.95), 0.03, 0.025, WOOD, 5)  # a shovel left standing
    b.box(G(0.5, 0.6, 0.5), G(0.38, 0.25, 0.37), 0.24, 0.02, RUST, 1)
    save(b, "spoil")


def bones():
    """What the ogre has been eating."""
    b, rnd = Builder(), random.Random(23)

    def bone(p, q, r=0.035):
        b.tube([p, p.lerp(q, 0.12), p.lerp(q, 0.5), p.lerp(q, 0.88), q], [r * 1.7, r, r * 0.8, r, r * 1.6], 6, BONE)

    spine = [G(-0.9 + i * 0.2, 0.16 + 0.05 * math.sin(i), 0.1 * math.sin(i * 0.5)) for i in range(9)]
    for p in spine:
        b.block(p, (0.13, 0.13, 0.13), BONE, rnd, 0, 0.15)
    for i in range(1, 8):
        for s in (-1, 1):
            if rnd.random() < 0.2:
                continue
            L = 0.62 - abs(i - 4) * 0.07
            P = [spine[i] + G(0.03 * k, (1 - math.cos(k / 5 * 2.5)) * L * 0.42, s * math.sin(k / 5 * 2.5) * L * 0.5) for k in range(6)]
            b.tube(P, [0.032, 0.03, 0.028, 0.024, 0.018, 0.008], 5, BONE)
    lump(b, G(-1.35, 0.17, 0.25), 0.25, 0.15, 0.15, BONE, rnd, 0.15, 7, 10)
    lump(b, G(-1.62, 0.12, 0.3), 0.18, 0.09, 0.08, BONE, rnd, 0.1, 5, 8)
    for s in (-1, 1):
        lump(b, G(-1.45, 0.2, 0.26 + s * 0.12), 0.05, 0.035, 0.05, CHAR, rnd, 0, 4, 6)
    for _ in range(9):
        a = rnd.uniform(0, 6.28)
        p = G(rnd.uniform(-1.5, 1.4), 0.05, rnd.uniform(-1.1, 1.2))
        bone(p, p + G(math.cos(a), rnd.uniform(0, 0.1), math.sin(a)) * rnd.uniform(0.35, 0.65))
    save(b, "bones", floor=0.45)


def signpost():
    b = Builder()
    b.log(G(0, -0.2, 0), G(0.05, 2.4, 0), 0.1, 0.075, WOOD, 7, 0.2, 3, moss_to=1)
    b.box(G(-0.75, 1.95, 0.1), G(0.8, 2.05, 0.1), 0.05, 0.32, SAWN, 4, 0.01)
    b.box(G(0.6, 1.5, 0.1), G(-0.55, 1.55, 0.1), 0.05, 0.24, WOOD, 3, 0.01)
    b.log(G(0, 2.2, 0.05), G(0.1, 2.25, 0.6), 0.03, 0.025, IRON, 5)
    save(b, "signpost")


def strongbox():
    """The miners' locked chest: more iron than wood. The lid is a separate model, hinged on its own origin."""
    b = Builder()
    for y in (0.13, 0.36, 0.59):
        for s in (-1, 1):
            b.box(G(-0.68, y, s * 0.42), G(0.68, y, s * 0.42), 0.08, 0.235, DARK, 4, 0.01)
            b.box(G(s * 0.65, y, -0.4), G(s * 0.65, y, 0.4), 0.08, 0.235, DARK, 3, 0.01)
    b.box(G(-0.62, 0.2, 0), G(0.62, 0.2, 0), 0.8, 0.05, DARK, 2)
    for x in (-0.66, -0.24, 0.24, 0.66):  # straps
        for s in (-1, 1):
            b.box(G(x, 0.02, s * 0.465), G(x, 0.72, s * 0.465), 0.1, 0.03, IRON, 2)
    for s in (-1, 1):
        for y in (0.06, 0.68):
            b.box(G(-0.71, y, s * 0.47), G(0.71, y, s * 0.47), 0.045, 0.09, IRON, 3)
            b.box(G(s * 0.7, y, -0.46), G(s * 0.7, y, 0.46), 0.045, 0.09, IRON, 3)
        b.box(G(s * 0.73, 0.42, -0.14), G(s * 0.73, 0.42, 0.14), 0.05, 0.05, RUST, 2)  # handles
    b.box(G(0, 0.36, 0.49), G(0, 0.66, 0.49), 0.26, 0.05, RUST, 1)
    b.box(G(0, 0.44, 0.518), G(0, 0.54, 0.518), 0.035, 0.01, DARK, 1)
    # The notes: a stack of sheets and two rolls
    paper = (0.42, 0.35, 0.24)
    for i, (x, turn) in enumerate(((-0.24, 0.05), (-0.21, -0.04), (-0.25, 0.02))):
        y = 0.42 + i * 0.03
        b.box(G(x - 0.2, y, -0.02 + turn), G(x + 0.2, y, -0.02 - turn), 0.5, 0.02, shade(paper, 0.85 + 0.1 * i), 1)
    for z, y in ((-0.16, 0.44), (0.02, 0.44), (-0.07, 0.56)):
        b.log(G(0.1, y, z), G(0.54, y, z + 0.05), 0.065, 0.065, paper, 9, 0.02, 2, shade(paper, 0.6))
    save(b, "strongbox", floor=0.6)

    b = Builder()
    arc = [(0.46 + math.cos(i / 6 * math.pi) * 0.49, math.sin(i / 6 * math.pi) * 0.26) for i in range(7)]
    for (z0, y0), (z1, y1) in zip(arc, arc[1:]):
        n = G(0, (y0 + y1) / 2 + 0.05, (z0 + z1) / 2 - 0.46)
        c = shade(DARK, 1.1)
        quad = [G(-0.71, y0, z0), G(0.71, y0, z0), G(0.71, y1, z1), G(-0.71, y1, z1)]
        b.add(quad, [c, shade(c, 1.2), c, shade(c, 0.8)], [n] * 4, [(0, 1, 2, 3)])
        # The inside, a board's width further in: both sides of every face are drawn, so two in one place would flicker.
        within = [G(sx * 0.67, y * 0.88, 0.46 + (z - 0.46) * 0.92) for sx, y, z in ((-1, y0, z0), (1, y0, z0), (1, y1, z1), (-1, y1, z1))]
        b.add(within, [shade(c, 0.6)] * 4, [-n] * 4, [(3, 2, 1, 0)])
        for x in (-0.71, 0.71):
            ends = [G(x, 0, 0.46), G(x, y0, z0), G(x, y1, z1)]
            b.add(ends, [DARK] * 3, [G(x, 0, 0)] * 3, [(0, 1, 2)])
        for x in (-0.66, -0.24, 0.24, 0.66):
            f = 1.045
            b.add([G(x + dx, y * f, 0.46 + (z - 0.46) * f) for dx, y, z in ((-0.055, y0, z0), (0.055, y0, z0), (0.055, y1, z1), (-0.055, y1, z1))], [IRON] * 4, [n] * 4, [(0, 1, 2, 3)])
    b.box(G(-0.72, 0.03, 0.95), G(0.72, 0.03, 0.95), 0.04, 0.07, IRON, 3)
    b.box(G(0, -0.12, 0.99), G(0, 0.08, 0.99), 0.14, 0.03, RUST, 1)  # hasp
    save(b, "strongbox_lid", floor=0.6, ground=False)


# --------------------------------------------------------------------------
# The town

DAUB = (0.265, 0.232, 0.172)
GLOW = (0.560, 0.270, 0.070)  # a lamp behind a small pane


def window(b, x, y, z, s, lit=True):
    """A small paned window with its shutters open, in a wall that faces out along z by the sign of s."""
    out = lambda dx, dy, dz: G(x + dx, y + dy, z + s * dz)
    b.box(out(-0.34, 0, 0.01), out(0.34, 0, 0.01), 0.06, 0.72, GLOW if lit else (0.03, 0.035, 0.04), 2)
    for dy in (-0.39, 0.39):
        b.box(out(-0.46, dy, 0.04), out(0.46, dy, 0.04), 0.12, 0.09, DARK, 2)
    for dx in (-0.39, 0, 0.39):
        b.box(out(dx, -0.36, 0.04), out(dx, 0.36, 0.04), 0.1 if dx else 0.05, 0.09 if dx else 0.05, DARK, 1)
    b.box(out(-0.36, 0.02, 0.04), out(0.36, 0.02, 0.04), 0.05, 0.05, DARK, 1)
    for e in (-1, 1):
        for k in range(2):
            b.box(out(e * (0.56 + k * 0.19), -0.38, 0.06), out(e * (0.56 + k * 0.19), 0.38, 0.06), 0.18, 0.04, shade(WOOD, 0.8 + 0.2 * k), 1, 0.004)
        b.box(out(e * 0.48, 0.22, 0.10), out(e * 0.83, 0.22, 0.10), 0.03, 0.07, DARK, 1)


def door(b, x, z, s=1):
    for k in range(4):
        b.box(G(x - 0.36 + k * 0.24, 0.12, z + s * 0.02), G(x - 0.36 + k * 0.24, 1.98, z + s * 0.02), 0.23, 0.08, shade(WOOD, 0.75 + 0.12 * (k % 2)), 2, 0.004)
    for y in (0.5, 1.6):
        b.box(G(x - 0.46, y, z + s * 0.08), G(x + 0.30, y, z + s * 0.08), 0.03, 0.08, IRON, 1)
    for e in (-1, 1):
        b.box(G(x + e * 0.56, 0, z + s * 0.04), G(x + e * 0.56, 2.12, z + s * 0.04), 0.15, 0.16, DARK, 2)
    b.box(G(x - 0.72, 2.12, z + s * 0.05), G(x + 0.72, 2.12, z + s * 0.05), 0.2, 0.18, DARK, 2)
    b.log(G(x + 0.34, 1.02, z + s * 0.06), G(x + 0.34, 1.02, z + s * 0.14), 0.035, 0.035, IRON, 6)
    b.block(G(x, 0.05, z + s * 0.5), (1.3, 0.7, 0.16), STONE, random.Random(int(x * 10) + 3), 0.0, 0.06)


def shell(b, rnd, x0, x1, z0, z1, eave, ridge, wall="daub"):
    """Four walls on a stone footing, and the gables at the ends. The ridge runs along x."""
    mid = (z0 + z1) / 2
    for z in (z0, z1):
        masonry(b, rnd, x0 - 0.08, x1 + 0.08, z - 0.12, z + 0.12, 0.42, 0.5)
    for x in (x0, x1):
        n = round((z1 - z0) / 0.5)
        for k in range(n):
            b.block(G(x, 0.2, z0 + (k + 0.5) / n * (z1 - z0)), (0.3, (z1 - z0) / n * 1.02, 0.42), STONE, rnd, 0.0, 0.07, 0.4)
    top = lambda z: eave + (ridge - eave) * (1 - abs(z - mid) / ((z1 - z0) / 2))
    if wall == "daub":
        for z in (z0, z1):
            b.box(G(x0, (0.4 + eave) / 2, z), G(x1, (0.4 + eave) / 2, z), 0.12, eave - 0.4, DAUB, 10)
        for x, n in ((x0, -1), (x1, 1)):
            steps = 12
            zs = [z0 + (z1 - z0) * k / steps for k in range(steps + 1)]
            P = [G(x, 0.4, z) for z in zs] + [G(x, top(z), z) for z in zs]
            C = [shade(DAUB, 0.95 + 0.4 * noise.noise(p * 1.3)) for p in P]
            b.add(P, C, [V((n, 0, 0))] * len(P), [(k, k + 1, steps + k + 2, steps + k + 1) for k in range(steps)])
        # The frame, standing a little proud of the daub
        for z, s in ((z0, -1), (z1, 1)):
            for x in (x0, x0 + (x1 - x0) / 3, x0 + (x1 - x0) * 2 / 3, x1):
                b.box(G(x, 0.4, z + s * 0.05), G(x, eave, z + s * 0.05), 0.2, 0.14, DARK, 3, 0.012)
            for y in (0.48, eave - 0.05):
                b.box(G(x0 - 0.08, y, z + s * 0.06), G(x1 + 0.08, y, z + s * 0.06), 0.15, 0.2, DARK, 5, 0.012)
            for e in (-1, 1):
                c = (x0 + x1) / 2 + e * (x1 - x0) / 2
                b.box(G(c - e * 0.1, eave - 0.75, z + s * 0.055), G(c - e * 0.75, eave - 0.1, z + s * 0.055), 0.12, 0.13, DARK, 2, 0.01)
        for x, s in ((x0, -1), (x1, 1)):
            for z in (z0 + 0.02, mid, z1 - 0.02):
                b.box(G(x + s * 0.05, 0.4, z), G(x + s * 0.05, top(z) - 0.05, z), 0.18, 0.14, DARK, 3, 0.012)
            for y in (0.48, eave - 0.05):
                b.box(G(x + s * 0.06, y, z0), G(x + s * 0.06, y, z1), 0.15, 0.2, DARK, 4, 0.012)
            for e in (-1, 1):
                b.box(G(x + s * 0.055, 0.6, mid + e * 0.15), G(x + s * 0.055, eave - 0.2, mid + e * ((z1 - z0) / 2 - 0.2)), 0.12, 0.13, DARK, 3, 0.01)
    else:
        n = round((eave - 0.4) / 0.27)
        for k in range(n):
            y = 0.4 + (k + 0.5) * (eave - 0.4) / n
            for z, s in ((z0, -1), (z1, 1)):
                b.box(G(x0, y, z + s * (0.02 - 0.02 * (k % 2))), G(x1, y, z + s * (0.02 - 0.02 * (k % 2))), 0.09, 0.28, shade(WOOD, rnd.uniform(0.75, 1.15)), 6, 0.012)
        m = round((z1 - z0) / 0.3)
        for x in (x0, x1):
            for k in range(m):
                z = z0 + (k + 0.5) * (z1 - z0) / m
                b.box(G(x, 0.4, z), G(x, top(z) + 0.05, z), 0.09, (z1 - z0) / m, shade(WOOD, rnd.uniform(0.75, 1.15)), 4, 0.008, roll=math.pi)
        for x in (x0, x1):
            for z in (z0, z1):
                b.box(G(x, 0.2, z), G(x, eave, z), 0.24, 0.24, DARK, 3, 0.012)


def gable_roof(b, rnd, x0, x1, z0, z1, eave, ridge, cover, over=0.55):
    mid = (z0 + z1) / 2
    drop = (ridge - eave) / ((z1 - z0) / 2) * over
    for low in ((eave - drop, z1 + over), (eave - drop, z0 - over)):
        cover(b, rnd, x0 - 0.45, x1 + 0.45, (low[0] + 0.12, low[1]), (ridge + 0.12, mid))
        for x in (x0 - 0.42, x1 + 0.42):
            b.box(G(x, low[0] + 0.02, low[1]), G(x, ridge + 0.05, mid), 0.1, 0.17, DARK, 4, 0.012)
    b.box(G(x0 - 0.5, ridge + 0.24, mid), G(x1 + 0.5, ridge + 0.24, mid), 0.3, 0.13, DARK, 6, 0.02)


def chimney(b, rnd, x, z, y0, y1):
    masonry(b, rnd, x - 0.42, x + 0.42, z - 0.4, z + 0.4, y1 - y0, 0.3, y0=y0)
    b.box(G(x - 0.5, y1 + 0.02, z), G(x + 0.5, y1 + 0.02, z), 0.95, 0.12, shade(STONE, 0.8), 2, 0.03)
    b.box(G(x - 0.24, y1 + 0.09, z), G(x + 0.24, y1 + 0.09, z), 0.44, 0.02, CHAR, 1)


def houses():
    """Two houses, each on 6.6 by 5.2 meters with the door in front, and the company's office."""
    straw = lambda b, rnd, x0, x1, low, high: thatch(b, rnd, x0, x1, low, high, 8)
    shingle = lambda b, rnd, x0, x1, low, high: boards(b, rnd, x0, x1, low, high, 7, shade(WOOD, 0.8), 0.0, 0.42)

    b, rnd = Builder(), random.Random(71)
    shell(b, rnd, -2.95, 2.95, -2.2, 2.2, 2.6, 5.1)
    gable_roof(b, rnd, -2.95, 2.95, -2.2, 2.2, 2.6, 5.1, straw, 0.6)
    chimney(b, rnd, 1.9, -0.75, 3.9, 6.0)
    door(b, 0, 2.28)
    window(b, -1.95, 1.55, 2.28, 1)
    window(b, 1.95, 1.55, 2.28, 1, False)
    window(b, -1.2, 1.55, -2.28, -1, False)
    b.box(G(1.3, 0.42, 2.6), G(2.6, 0.42, 2.6), 0.34, 0.07, SAWN, 2, 0.006)  # a bench
    for x in (1.45, 2.45):
        b.box(G(x, 0, 2.6), G(x, 0.4, 2.6), 0.28, 0.08, DARK, 1)
    save(b, "house_a")

    b, rnd = Builder(), random.Random(72)
    shell(b, rnd, -2.1, 2.95, -2.2, 2.2, 2.45, 4.5, "planks")
    gable_roof(b, rnd, -2.1, 2.95, -2.2, 2.2, 2.45, 4.5, shingle, 0.5)
    chimney(b, rnd, -1.2, -0.6, 3.6, 5.5)
    door(b, 1.5, 2.26)
    window(b, -0.5, 1.5, 2.26, 1)
    window(b, 0.6, 1.5, -2.26, -1, False)
    # Firewood along the end wall, under the overhang
    for row in range(5):
        for k in range(12):
            z = -1.8 + k * 0.30 + rnd.uniform(-0.03, 0.03)
            b.log(G(-3.1, 0.15 + row * 0.25, z), G(-2.25 - rnd.uniform(0, 0.12), 0.15 + row * 0.25, z), 0.13, 0.12, BARK, 6, 0.15, 1)
    for z in (-2.1, 2.0):
        b.log(G(-2.7, -0.1, z), G(-2.7, 1.6, z), 0.07, 0.06, DARK, 6)
    save(b, "house_b")

    # The office: the only building in Harrow's Watch with a slate roof, and lamps on both sides of the door
    b, rnd = Builder(), random.Random(73)
    shell(b, rnd, -3.0, 3.0, -2.2, 2.0, 2.9, 4.9)
    gable_roof(b, rnd, -3.0, 3.0, -2.2, 2.0, 2.9, 4.9, lambda b, rnd, x0, x1, low, high: boards(b, rnd, x0, x1, low, high, 9, (0.075, 0.082, 0.092), 0.0, 0.36), 0.5)
    chimney(b, rnd, 2.1, -0.8, 3.9, 5.8)
    door(b, 0, 2.08)
    for x in (-1.9, 1.9):
        window(b, x, 1.6, 2.08, 1)
    window(b, 0.0, 1.6, -2.28, -1)
    for x in (-0.86, 0.86):
        b.box(G(x, 2.05, 2.08), G(x, 2.05, 2.42), 0.04, 0.04, IRON, 1)
        b.box(G(x, 1.70, 2.40), G(x, 1.98, 2.40), 0.16, 0.16, GLOW, 1)
        for y in (1.69, 2.0):
            b.box(G(x - 0.1, y, 2.40), G(x + 0.1, y, 2.40), 0.2, 0.04, IRON, 1)
    # Its name over the door, as good as written: a pick in a shield of boards
    for k in range(3):
        b.box(G(-1.15, 2.45 + k * 0.2, 2.16), G(1.15, 2.45 + k * 0.2, 2.16), 0.05, 0.19, shade(WOOD, 0.8 + 0.15 * (k % 2)), 3, 0.004)
    paint = mix(BONE, WOOD, 0.1)
    b.tube([G(-0.42, 2.60, 2.21), G(-0.2, 2.76, 2.22), G(0, 2.80, 2.22), G(0.2, 2.76, 2.22), G(0.42, 2.60, 2.21)], [0.012, 0.04, 0.05, 0.04, 0.012], 5, paint)
    b.box(G(0, 2.40, 2.21), G(0, 2.80, 2.21), 0.055, 0.03, paint, 1)
    for s in (-1, 1):
        for k in range(3):
            b.box(G(s * 0.62, 2.50 + k * 0.13, 2.20), G(s * 1.02, 2.50 + k * 0.13, 2.20), 0.02, 0.05, paint, 1)
    save(b, "office")


def store():
    """The general store. Its front, 0.7 behind the middle, has a hatch in it with a counter, and an awning over that."""
    b, rnd = Builder(), random.Random(74)
    F = -1.2
    shell(b, rnd, -3.3, 3.3, -5.7, F, 2.8, 5.0, "planks")
    gable_roof(b, rnd, -3.3, 3.3, -5.7, F, 2.8, 5.0, lambda b, rnd, x0, x1, low, high: thatch(b, rnd, x0, x1, low, high, 8), 0.5)
    chimney(b, rnd, 2.3, -4.2, 3.9, 6.0)
    door(b, 2.1, F + 0.06)
    # The hatch
    b.box(G(-2.7, 1.6, F + 0.05), G(0.9, 1.6, F + 0.05), 0.05, 1.2, (0.035, 0.026, 0.020), 3)
    for y in (0.98, 2.24):
        b.box(G(-2.85, y, F + 0.1), G(1.05, y, F + 0.1), 0.16, 0.12, DARK, 3, 0.008)
    for x in (-2.75, 0.95):
        b.box(G(x, 1.0, F + 0.1), G(x, 2.2, F + 0.1), 0.14, 0.12, DARK, 2)
    for k in range(3):
        b.box(G(-2.85, 1.02, F + 0.22 + k * 0.2), G(1.05, 1.02, F + 0.22 + k * 0.2), 0.195, 0.07, shade(SAWN, 0.85 + 0.12 * k), 4, 0.004)
    for x in (-2.6, -0.9, 0.8):
        b.box(G(x, 0.45, F + 0.08), G(x, 0.96, F + 0.6), 0.08, 0.09, DARK, 1)
    # What can be seen inside it: shelves, with jars and cheeses
    b.box(G(-2.6, 1.62, F + 0.12), G(0.8, 1.62, F + 0.12), 0.16, 0.04, WOOD, 2)
    for k in range(9):
        x = -2.4 + k * 0.38
        c = rnd.choice([(0.10, 0.045, 0.03), (0.06, 0.075, 0.05), (0.22, 0.16, 0.07), (0.13, 0.12, 0.11)])
        b.log(G(x, 1.64, F + 0.13), G(x, 1.64 + rnd.uniform(0.16, 0.3), F + 0.13), 0.09, 0.07, c, 8, 0.03, 1, shade(c, 0.6))
    for x, c in ((-2.3, (0.30, 0.20, 0.06)), (-1.75, (0.16, 0.05, 0.03)), (-0.2, (0.07, 0.09, 0.035)), (0.45, (0.28, 0.19, 0.08))):
        lump(b, G(x, 1.10, F + 0.42), 0.17, 0.14, 0.10, c, rnd, 0.15, 5, 9)
    # Sausages, onions and a ham, hung where a customer walks into them
    for k in range(5):
        x = -2.4 + k * 0.72
        L = rnd.uniform(0.2, 0.4)
        b.tube([G(x, 2.2, F + 0.3), G(x, 2.2 - L, F + 0.3)], [0.008, 0.008], 4, ROPE)
        lump(b, G(x, 2.1 - L, F + 0.3), 0.07 + 0.05 * (k % 2), 0.07 + 0.04 * (k % 2), 0.14, rnd.choice([(0.15, 0.05, 0.035), (0.24, 0.15, 0.06)]), rnd, 0.15, 5, 7)
    # The awning, on two posts
    for x in (-3.0, 1.2):
        b.log(G(x, -0.1, 0.55), G(x, 2.3, 0.55), 0.075, 0.065, DARK, 7, 0.1, 3)
    b.log(G(-3.15, 2.3, 0.55), G(1.35, 2.3, 0.55), 0.055, 0.055, DARK, 6)
    stripe = lambda u, v: (0.120, 0.030, 0.024) if int(u * 12) % 2 else (0.265, 0.235, 0.175)
    def awning(u, v):
        return G(-3.2 + u * 4.6, 2.86 - v * 0.5 - 0.07 * math.sin(v * math.pi) - 0.02 * abs(math.sin(u * 6 * math.pi)), F + 0.05 + v * 1.95)
    b.sheet(lambda u, v: awning(1 - u, v), 36, 6, stripe, 0.35)
    b.sheet(lambda u, v: awning(1 - u, 1.0) + G(0, -v * (0.16 + 0.08 * abs(math.sin(u * 12 * math.pi))), 0.02), 48, 2, stripe, 0.35)
    shop_sign(b, "pot", 2.9, 0.6, 2.5)
    save(b, "store")


def bridge():
    """Planks on three trunks, over 6.8 meters, and low enough for a wagon to take at a walk. The deck is where World.heightAt says."""
    b, rnd = Builder(), random.Random(76)
    deck = lambda x: 0.1 + 0.16 * (1 - (x / 3.4) ** 2)
    for z in (-1.7, 0, 1.7):
        b.tube([G(x, deck(x) - 0.27, z) for x in (-3.6, -1.8, 0, 1.8, 3.6)], [0.2] * 5, 8, DARK, 0.15)
    n = 23
    for k in range(n):
        x = -3.4 + 6.8 * (k + 0.5) / n
        j = rnd.uniform(-0.09, 0.09)
        b.box(G(x, deck(x) - 0.035, -2.3 + j), G(x, deck(x) - 0.035, 2.3 + j), 0.285, 0.075, mix(shade(WOOD, rnd.uniform(0.8, 1.2)), SAWN, 0.8 if k in (6, 15) else 0.1), 6, 0.006)
    for s in (-1, 1):
        for x in (-3.0, 0, 3.0):
            b.log(G(x, -0.8, s * 2.2), G(x, deck(x) + 0.95, s * 2.2), 0.095, 0.08, WOOD, 7, 0.14, 3)
        for y in (0.45, 0.88):
            b.tube([G(x, deck(x) + y, s * 2.2 + 0.02) for x in (-3.3, 0, 3.3)], [0.065, 0.06, 0.055], 6, WOOD, 0.12)
        for x in (-3.4, 3.4):  # stones the trunks rest on
            for k in range(3):
                b.block(G(x + rnd.uniform(-0.1, 0.1), -0.32, s * (0.5 + k * 0.8)), (0.75, 0.7, 0.5), STONE, rnd, rnd.uniform(-0.2, 0.2), 0.12, 0.6)
    save(b, "bridge", ground=False)


def gate():
    """A ring of old cut stone, half swallowed by the ground, that a person can walk through. Its runes are drawn by the client."""
    b, rnd = Builder(), random.Random(91)
    n, r, y0 = 15, 2.12, 1.5
    for k in range(n):
        a = (k + 0.5) / n * math.tau
        if math.sin(a) * r + y0 < -0.5:
            continue
        out = rnd.uniform(-0.05, 0.07) + (0.1 if k == 4 else 0)
        c = G(math.cos(a) * (r + out), y0 + math.sin(a) * (r + out), rnd.uniform(-0.04, 0.04))
        start = len(b.v)
        size = (math.tau * r / n * 1.02, rnd.uniform(0.62, 0.74), rnd.uniform(0.56, 0.68))
        b.block(V((0, 0, 0)), size, STONE, rnd, wear=0.05, moss=0.5 if math.sin(a) > 0.2 else 0.15)
        turn = Matrix.Rotation(math.pi / 2 - a + rnd.uniform(-0.03, 0.03), 3, "Y")
        for i in range(start, len(b.v)):
            b.v[i] = c + turn @ b.v[i]
            b.n[i] = turn @ b.n[i]
    # What holds it up, and what has fallen off
    for s in (-1, 1):
        for x, y, z, w, h, d in ((2.35, 0.25, 0, 1.0, 0.9, 1.15), (2.75, 0.05, 0.25, 0.7, 0.55, 0.8), (2.3, 0.95, -0.02, 0.62, 0.5, 0.8)):
            b.block(G(s * x, y, z * s), (w, d, h), STONE, rnd, rnd.uniform(-0.12, 0.12), 0.08, 0.6)
    for x, z, q in ((-1.75, 1.15, 0.42), (2.1, -1.2, 0.5), (3.3, 0.9, 0.3)):
        b.block(G(x, 0.08, z), (q * 1.3, q, q * 0.8), STONE, rnd, rnd.uniform(0, 3), 0.1, 0.5)
    # A worn step to come down on
    b.block(G(0, -0.09, 0), (2.5, 1.5, 0.24), STONE, rnd, 0.0, 0.05, 0.2)
    save(b, "gate", ground=False)


ALL = (gate, camp_fire, chest, barrel, crates, sacks, road_wagon, road_wheel, road_camp, tents, lumber_yard, forge, study, leather, hammer, pack, workbench, cauldron, map_table, mine, digging, mill, spoil, bones, signpost, strongbox, houses, store, bridge)
# Every one starts from its own seed, so any can be made alone: name them after the script.
for make in ALL:
    if not sys.argv[1:] or make.__name__ in sys.argv[1:]:
        noise.seed_set(1)
        make()

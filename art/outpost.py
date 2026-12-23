"""Builds the outpost and mine camp in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/outpost.py

Writes public/models/outpost/*.glb. Same rules as the forest: meters, vertex colors, seeded.
Points are written in game axes through G(x, up, front): +front is the side facing the player.
"""
import math
import random
import sys

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from kit import BARK, CUT, MOSS, UP, Builder, boulder, mix, out_dir, shade

OUT = out_dir("outpost")

WOOD = (0.165, 0.128, 0.094)  # weathered, more gray than brown
DARK = (0.095, 0.070, 0.050)
SAWN = (0.250, 0.180, 0.108)
IRON = (0.074, 0.067, 0.060)
STEEL = (0.200, 0.205, 0.215)
RUST = (0.130, 0.058, 0.030)
THATCH = (0.185, 0.145, 0.082)
STONE = (0.150, 0.140, 0.124)
CANVAS = (0.200, 0.172, 0.122)
ROPE = (0.210, 0.165, 0.095)
RED = (0.170, 0.020, 0.016)
WOLF = (0.158, 0.143, 0.126)  # reads as wolf gray once the blue sky light is on it
BONE = (0.400, 0.360, 0.270)
PAPER = (0.420, 0.370, 0.265)
CHAR = (0.016, 0.015, 0.014)
GOLD = (0.620, 0.370, 0.070)
GOLD_DARK = (0.300, 0.150, 0.030)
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


def lashing(b, c, axis, r, width, color=ROPE, coils=2, sides=6):
    """The same from a distance, for things there are many of: a ridged sleeve, dark between the coils."""
    a = axis.cross(V((0.3, 1, 0.2))).normalized()
    o = axis.cross(a)
    P, C, N = [], [], []
    for i in range(2 * coils + 1):
        for k in range(sides):
            t = k / sides * math.tau
            n = a * math.cos(t) + o * math.sin(t)
            P.append(c + axis * width * (i / (2 * coils) - 0.5) + n * (r if i % 2 else r * 0.8))
            C.append(shade(color, 1.1 if i % 2 else 0.35))
            N.append(n)
    b.add(P, C, N, [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(2 * coils) for k in range(sides)])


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
# Palisade and gate


def palisade():
    for name, seed, h in (("stake_a", 1, 3.5), ("stake_b", 2, 3.35), ("stake_c", 3, 3.7)):
        rnd = random.Random(seed)
        b = Builder()
        lean = G(rnd.uniform(-0.06, 0.06), 0, rnd.uniform(-0.05, 0.05))
        pts = [G(0, -0.3, 0), G(0, h * 0.35, 0) + lean, G(0, h * 0.7, 0) - lean * 0.5, G(0, h - 0.55, 0)]
        b.tube(pts, [0.31, 0.30, 0.285, 0.27], 8, WOOD, 0.22, 1.9)
        b.tube([pts[-1], G(0.02, h - 0.2, 0.01), G(0.03, h, 0.02)], [0.27, 0.14, 0.015], 8, mix(WOOD, SAWN, 0.35), 0.1)
        save(b, name)
    b, rnd = Builder(), random.Random(4)
    b.tube([G(0, -0.3, 0), G(0, 0.7, 0), G(0.05, 1.35, 0)], [0.31, 0.3, 0.27], 8, shade(WOOD, 0.75), 0.25, 1.9)
    for k in range(6):  # snapped, not sawn
        a = k * 1.05
        o = G(math.cos(a) * 0.17, 0, math.sin(a) * 0.17)
        b.tube([G(0.05, 1.15, 0) + o, G(0.05, 1.45 + rnd.uniform(0, 0.55), 0) + o * 1.1], [0.1, 0.008], 4, mix(WOOD, SAWN, 0.5))
    save(b, "stake_broken")
    # Four meters of cross rail, lashed to the stakes behind it.
    b = Builder()
    b.log(G(-2.05, 0, 0), G(2.05, 0.05, 0), 0.115, 0.095, DARK, 7, 0.18, 4)
    for x in (-1.4, 0.1, 1.5):
        lashing(b, G(x, 0.02, 0), V((1, 0, 0)), 0.17, 0.2)
    save(b, "stake_rail", ground=False)


def ivy():
    """Ivy to hang on the palisade: vines feeling their way up from the ground, thick with leaves low down."""
    b, rnd = Builder(), random.Random(77)
    tones = [(0.055, 0.085, 0.03), (0.075, 0.11, 0.04), (0.045, 0.065, 0.028), (0.1, 0.12, 0.05)]
    for x0, top in ((-0.95, 1.7), (-0.45, 2.9), (0.05, 2.2), (0.5, 3.15), (1.0, 1.9)):
        pts, x, y = [], x0, -0.05
        while y < top:
            pts.append(G(x, y, 0.03 + 0.05 * math.sin(y * 3 + x0)))
            x += rnd.uniform(-0.17, 0.17)
            y += rnd.uniform(0.2, 0.32)
        b.tube(pts, [0.02 * (1 - 0.7 * i / len(pts)) for i in range(len(pts))], 3, DARK)
        for i, p in enumerate(pts):
            up = i / len(pts)
            for _ in range(round(9 * (1 - 0.75 * up))):
                c = p + G(rnd.gauss(0, 0.17), rnd.uniform(-0.16, 0.16), rnd.uniform(0.0, 0.13))
                s = rnd.uniform(0.055, 0.1)
                turn = rnd.uniform(-0.9, 0.9)
                across, down = G(math.cos(turn), math.sin(turn), rnd.uniform(-0.4, 0.4)) * s, G(math.sin(turn) * 0.6, -1, rnd.uniform(0.1, 0.7)) * s
                tone = shade(rnd.choice(tones), rnd.uniform(0.8, 1.25))
                n = (G(0, 0.45, 1) + G(rnd.uniform(-0.4, 0.4), 0, 0)).normalized()
                b.add([c - down * 0.6, c + across, c + down * 1.2, c - across], [shade(tone, 0.75), tone, shade(tone, 1.15), tone], [n] * 4, [(0, 1, 2, 3)])
    save(b, "ivy", ground=False)


def gate():
    g = 4.3
    b, rnd = Builder(), random.Random(5)
    for s in (-1, 1):
        b.log(G(s * g, -0.3, 0), G(s * g, 5.5, 0), 0.44, 0.34, WOOD, 10, 0.2, 5, moss_to=2.4)
        for y in (1.1, 3.5):
            b.tube([G(s * g, y - 0.09, 0), G(s * g, y + 0.09, 0)], [0.45, 0.445], 10, IRON)
        b.log(G(s * (g + 0.1), 3.1, 0.1), G(s * (g - 1.5), 4.55, 0.1), 0.13, 0.11, DARK, 6, 0.1)
        b.box(G(s * g, 5.45, -0.55), G(s * g, 5.45, 0.55), 0.95, 0.12, DARK)
    b.box(G(-g - 0.9, 4.75, 0), G(g + 0.9, 4.68, 0), 0.42, 0.44, WOOD, 7, 0.04)
    b.box(G(-g - 0.5, 5.25, 0), G(g + 0.6, 5.3, 0), 0.26, 0.26, DARK, 7, 0.03)
    for x in (-2.6, -0.9, 0.9, 2.5):
        b.log(G(x, 4.85, 0), G(x + 0.05, 5.95 + rnd.uniform(-0.2, 0.25), 0), 0.13, 0.03, WOOD, 6)

    # The charter banner, weather-torn, with a pale tower sewn on both sides.
    def cloth(u, v):
        return G((u - 0.5) * 1.7, 4.5 - v * 2.0 * (1 + 0.10 * math.sin(u * 19)), 0.34 + 0.10 * math.sin(u * 5 + v * 3) * v)

    def dye(u, v):
        tower = abs(u - 0.5) < 0.13 and 0.30 < v < 0.68 or abs(u - 0.5) < 0.21 and 0.22 < v < 0.34
        return (0.30, 0.25, 0.16) if tower else shade(RED, 1.1 - v * 0.45)

    b.sheet(cloth, 14, 14, dye, 0.35, lambda u, v: v < 0.80 + 0.17 * math.sin(u * 23) and not (0.12 < u < 0.22 and 0.62 < v < 0.7))
    b.log(G(-1.0, 4.5, 0.34), G(1.0, 4.5, 0.34), 0.045, 0.045, DARK, 5)

    # One leaf still hangs, swung open against the wall outside. The other is long gone.
    for k in range(7):
        x = g + 0.35 + k * 0.5
        b.box(G(x, 0.15, 0.62), G(x + 0.02, 3.2 - (0.5 if k == 5 else 0) + rnd.uniform(-0.12, 0.1), 0.66), 0.47, 0.09, WOOD, 4, 0.02)
    for y in (0.7, 2.6):
        b.box(G(g + 0.1, y, 0.73), G(g + 3.6, y, 0.75), 0.07, 0.22, DARK, 4)
        b.box(G(g - 0.1, y, 0.80), G(g + 1.3, y, 0.80), 0.02, 0.10, IRON, 1)
    b.box(G(g + 0.3, 0.75, 0.72), G(g + 3.5, 2.55, 0.74), 0.07, 0.2, DARK, 4)
    save(b, "gate")


# --------------------------------------------------------------------------
# Around the fire


def camp_fire():
    b, rnd = Builder(), random.Random(6)
    for k in range(10):
        a = k / 10 * math.tau + rnd.uniform(-0.1, 0.1)
        s = rnd.uniform(0.3, 0.46)
        b.block(G(math.sin(a) * 0.85, 0.12, math.cos(a) * 0.85), (s, s * 0.8, rnd.uniform(0.26, 0.4)), shade(STONE, 0.7), rnd, -a, 0.17)
    lump(b, G(0, 0, 0), 0.72, 0.72, 0.1, CHAR, rnd, 0.3)
    for k in range(5):
        a = k * 1.26 + 0.3
        b.log(G(math.sin(a) * 0.62, 0.08, math.cos(a) * 0.62), G(math.sin(a + 0.3) * -0.06, 0.5, math.cos(a + 0.3) * -0.06), 0.09, 0.06, mix(BARK, CHAR, 0.7), 6, 0.2, 3, CHAR)
    top = G(0, 2.15, 0)
    for k in range(3):  # tripod and pot
        a = k * math.tau / 3 + 0.5
        p = G(math.sin(a) * 1.15, -0.05, math.cos(a) * 1.15)
        b.tube([p, top + (top - p) * 0.08], [0.045, 0.03], 5, DARK)
    wrap(b, top, UP, 0.075, 3)
    b.tube([top, G(0, 1.14, 0)], [0.012, 0.012], 4, IRON)
    b.tube([G(0, y, 0) for y in (0.64, 0.67, 0.80, 0.97, 1.05, 1.08)], [0.05, 0.2, 0.3, 0.29, 0.25, 0.28], 10, IRON)
    b.tube([G(math.cos(i / 6 * math.pi) * 0.27, 1.06 + math.sin(i / 6 * math.pi) * 0.12, 0) for i in range(7)], [0.012] * 7, 4, IRON)
    b.add([G(0, 1.03, 0)] + [G(math.cos(k / 8 * math.tau) * 0.25, 1.03, math.sin(k / 8 * math.tau) * 0.25) for k in range(8)], [(0.09, 0.055, 0.025)] * 9, [UP] * 9, [(0, k + 1, (k + 1) % 8 + 1) for k in range(8)])
    save(b, "campfire", floor=0.45)

    b = Builder()
    b.log(G(-1.1, 0.24, 0), G(1.1, 0.22, 0.05), 0.26, 0.23, BARK, 9, 0.25, 4, moss_to=0.6)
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


def board():
    """The rumor board. Notices are pinned in code, on the side facing away from +front."""
    b, rnd = Builder(), random.Random(8)
    for x in (-1.0, 1.0):
        b.log(G(x, -0.2, 0), G(x * 1.02, 2.75, 0), 0.12, 0.1, WOOD, 7, 0.2, 4, moss_to=1.2)
    for k in range(5):
        y = 1.05 + k * 0.245
        b.box(G(-1.12, y, 0), G(1.12 - (0.18 if k == 3 else 0), y + rnd.uniform(-0.015, 0.015), 0), 0.07, 0.235, shade(WOOD, 1.15), 5, 0.008)
    boards(b, rnd, -1.35, 1.35, (2.35, -0.55), (2.8, 0.0), 2)
    boards(b, rnd, -1.35, 1.35, (2.35, 0.55), (2.8, 0.0), 2)
    b.box(G(-1.4, 2.86, 0), G(1.4, 2.86, 0), 0.12, 0.08, DARK, 3)
    save(b, "board", floor=0.45)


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


def goods_table():
    """A plank table with a cloth over it, for what is finished."""
    b, rnd = Builder(), random.Random(11)
    for x in (-0.72, 0.72):
        for s in (-1, 1):
            b.box(G(x, 0, s * 0.36), G(x, 0.74, s * 0.14), 0.09, 0.08, DARK, 2)
        b.box(G(x, 0.3, -0.28), G(x, 0.3, 0.28), 0.06, 0.08, DARK, 1)
        b.box(G(x, 0.73, -0.36), G(x, 0.73, 0.36), 0.09, 0.07, WOOD, 1)
    b.box(G(-0.72, 0.3, 0), G(0.72, 0.3, 0), 0.06, 0.08, WOOD, 2)
    for k in range(3):
        b.box(G(-1.02 - rnd.uniform(0, 0.05), 0.79, -0.27 + k * 0.27), G(1.02, 0.79, -0.27 + k * 0.27), 0.265, 0.055, shade(WOOD, 0.9 + 0.12 * k), 4, 0.004)
    # The cloth hangs down in front and behind
    def fall(u, v):
        x = -0.62 + u * 1.24
        d = -0.78 + v * 1.56
        over = max(0.0, abs(d) - 0.43)
        z = math.copysign(min(abs(d), 0.43) + over * 0.12 + over * 0.12 * math.sin(u * 17), d)
        return G(x, 0.828 - over - 0.02 * (over > 0) * math.sin(u * 11), z)
    b.sheet(lambda u, v: fall(1 - u, v), 14, 14, (0.15, 0.035, 0.026), 0.6)
    save(b, "goods_table")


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


def wagon():
    b, rnd = Builder(), random.Random(13)

    tip = lambda x, y, z: G(x, y + (x + 1.4) * 0.17, z)  # front axle gone, nose in the mud
    for k in range(5):
        b.box(tip(-1.5, 0.35, -0.6 + k * 0.3), tip(1.5, 0.35, -0.6 + k * 0.3), 0.28, 0.06, WOOD, 4, 0.01)
    for s in (-1, 1):
        for y in (0.55, 0.85):
            if s == 1 and y > 0.8:
                b.box(tip(-1.5, y, s * 0.74), tip(0.1, y - 0.15, s * 0.78), 0.05, 0.24, WOOD, 3)
            else:
                b.box(tip(-1.5, y, s * 0.74), tip(1.5, y, s * 0.74), 0.05, 0.25, WOOD, 4)
        for x in (-1.4, 0, 1.4):
            b.box(tip(x, 0.3, s * 0.79), tip(x, 1.0, s * 0.8), 0.1, 0.07, DARK, 1)
        wheel(b, tip(0.95, 0.14, s * 0.95), G(0, 0, 1))
    wheel(b, G(-1.9, 0.1, 1.0), (UP + G(0.12, 0, 0.1)).normalized())
    b.log(tip(-1.5, 0.3, 0), G(-3.2, 0.05, 0.3), 0.07, 0.05, DARK, 6)
    save(b, "wagon")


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


def sound_cart():
    smith_cart(True)


def smith_cart(sound=False):
    """A two-wheeled cart in the woods: one wheel gone to pieces, and a smith's whole trade slid down to that side."""
    b, rnd = Builder(), random.Random(19)
    slope = 0.0 if sound else 0.30
    # It lies over on its left, with the shafts in the mud.
    tip = lambda x, y, z: G(x, 0.80 + y - z * 0.02, z) if sound else G(x, 0.62 + y + x * slope - z * 0.10, z)
    for k in range(5):
        b.box(tip(-0.6 + k * 0.3, 0, -1.15), tip(-0.6 + k * 0.3, 0, 1.15), 0.28, 0.06, WOOD, 4, 0.012)
    for z in (-1.0, 0.0, 1.0):
        b.box(tip(-0.78, -0.07, z), tip(0.78, -0.07, z), 0.09, 0.09, DARK, 2)
    for s in (-1, 1):
        for y in (0.20, 0.46):
            if s < 0 and y > 0.4 and not sound:
                b.box(tip(s * 0.76, y, -1.15), tip(s * 0.86, y - 0.22, 0.35), 0.05, 0.22, WOOD, 3)
            else:
                b.box(tip(s * 0.76, y, -1.15), tip(s * 0.76, y, 1.15), 0.05, 0.23, WOOD, 4, 0.01)
        for z in (-1.08, 0.0, 1.08):
            b.box(tip(s * 0.81, -0.05, z), tip(s * 0.82, 0.62, z), 0.07, 0.08, DARK, 1)
        b.log(tip(s * 0.55, -0.05, 1.0), G(s * 0.42, 0.72 if sound else 0.10, 3.1), 0.055, 0.04, DARK, 7, 0.1, 3)
    for y in (0.20, 0.46):
        b.box(tip(-0.76, y, -1.17), tip(0.76, y, -1.17), 0.05, 0.23, WOOD, 3, 0.01)
    # The axle, snapped short on the left; the sound wheel; and the other one in pieces
    if sound:
        b.log(tip(-1.0, -0.16, -0.1), tip(1.0, -0.16, -0.1), 0.06, 0.06, DARK, 7)
    else:
        b.log(tip(-0.35, -0.16, -0.1), tip(1.12, -0.16, -0.1), 0.06, 0.06, DARK, 7)
        wheel(b, tip(1.02, -0.16, -0.1), G(1, slope, 0).normalized(), 0.72)
        b.log(tip(-0.42, -0.18, -0.1), G(-1.25, 0.06, 0.25), 0.055, 0.045, DARK, 6)
        wheel(b, G(-1.55, 0.09, 0.45), (UP + G(0.10, 0, 0.06)).normalized(), 0.70, (0.10, 0.72), (1, 2, 4))
        for x, z, a in ((-1.2, 1.35, 0.4), (-2.2, -0.35, 1.9), (-1.7, 1.55, 2.6)):
            b.log(G(x, 0.04, z), G(x + math.cos(a) * 0.55, 0.05, z + math.sin(a) * 0.55), 0.032, 0.026, WOOD, 5)
    # The load
    def anvil(p, f, u):
        r = f.cross(u).normalized()
        q = lambda x, y: p + f * x + u * y
        slab = lambda x0, x1, y, w, h, c: b.add(
            [q(x, y + sy * h / 2) + r * sz * w / 2 for x in (x0, x1) for sy in (-1, 1) for sz in (-1, 1)], [c] * 8,
            [(f * (1 if x else -1) + u * sy + r * sz).normalized() for x in (0, 1) for sy in (-1, 1) for sz in (-1, 1)],
            [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        slab(-0.20, 0.20, 0.05, 0.32, 0.10, IRON)
        slab(-0.10, 0.10, 0.18, 0.18, 0.16, IRON)
        slab(-0.30, 0.32, 0.33, 0.26, 0.15, mix(IRON, STEEL, 0.4))
        b.tube([q(-0.28, 0.35), q(-0.50, 0.37), q(-0.68, 0.39)], [0.10, 0.07, 0.012], 7, mix(IRON, STEEL, 0.4))
    anvil(tip(-0.45, 0.03, 0.30), G(0.15, 0, 1).normalized(), G(-slope, 1, 0).normalized())
    for x, z, r in ((-0.42, -0.70, 0.27), (0.02, -0.85, 0.24), (-0.05, -0.35, 0.22)):  # charcoal
        lump(b, tip(x, r * 0.75, z), r, r * 0.95, r * 1.05, (0.105, 0.088, 0.062), rnd, 0.10, 7, 10)
        lump(b, tip(x + 0.02, r * 1.65, z), 0.07, 0.07, 0.07, ROPE, rnd, 0.2, 4, 7)
    for k in range(5):  # bar iron
        b.box(tip(0.30 + k * 0.05, 0.06 + (k % 2) * 0.04, -1.05), tip(0.26 + k * 0.06, 0.06 + (k % 2) * 0.04, 1.35), 0.035, 0.035, RUST if k % 2 else IRON, 1)
    b.box(tip(0.05, 0.16, 0.62), tip(0.05, 0.16, 1.08), 0.34, 0.24, shade(WOOD, 0.8), 2, 0.01)  # tool box
    for k in range(3):
        b.log(tip(-0.05 + k * 0.10, 0.22, 0.85), tip(-0.16 + k * 0.14, 0.66, 0.70 + k * 0.10), 0.018, 0.018, SAWN, 5)
        b.box(tip(-0.23 + k * 0.14, 0.66, 0.70 + k * 0.10), tip(-0.08 + k * 0.14, 0.68, 0.70 + k * 0.10), 0.06, 0.06, IRON, 1)
    save(b, "sound_cart" if sound else "smith_cart")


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


def tongs():
    """Smith's tongs, two horseshoes and a few nails, where they fell off the cart."""
    b, rnd = Builder(), random.Random(29)
    pin = G(0.02, 0.035, 0.06)
    for s in (-1, 1):
        b.tube([pin + G(s * 0.10, -0.012, -0.52), pin + G(s * 0.055, 0, -0.25), pin, pin + G(-s * 0.045, 0.004, 0.09), pin + G(-s * 0.040, 0.004, 0.15), pin + G(-s * 0.010, 0, 0.22)], [0.013, 0.014, 0.018, 0.015, 0.013, 0.011], 6, mix(IRON, STEEL, 0.35))
    b.tube([pin - UP * 0.02, pin + UP * 0.028], [0.020, 0.017], 7, STEEL)
    for x, z, turn, lift in ((0.42, 0.22, 0.6, 0.0), (0.30, -0.24, 2.7, 0.05)):
        shoe = []
        for k in range(11):
            a = -0.95 + (math.pi + 1.9) * k / 10
            px, pz = math.cos(a) * 0.066, math.sin(a) * 0.078
            shoe.append(G(x + px * math.cos(turn) - pz * math.sin(turn), 0.022 + lift * (px + 0.066) * 6, z + px * math.sin(turn) + pz * math.cos(turn)))
        b.tube(shoe, [0.015] * 11, 5, mix(IRON, STEEL, 0.5))
    for k in range(16):
        x, z, a = rnd.uniform(-0.55, 0.65), rnd.uniform(-0.5, 0.55), rnd.uniform(0, 6)
        p = G(x, 0.012, z)
        b.tube([p, p + G(math.cos(a) * 0.075, 0.004, math.sin(a) * 0.075)], [0.007, 0.002], 4, mix(IRON, STEEL, 0.4))
    # The bag that they were in
    lump(b, G(-0.38, 0.06, 0.24), 0.17, 0.085, 0.13, (0.155, 0.115, 0.070), rnd, 0.22, 8, 12)
    b.tube([G(-0.25, 0.07, 0.17), G(-0.18, 0.055, 0.13), G(-0.11, 0.05, 0.10)], [0.045, 0.030, 0.055], 9, (0.175, 0.130, 0.080), 0.2)
    save(b, "tongs")


def anvil_block():
    """The oak block an anvil stands on, on its side, with the bark still on it and an iron band about each end."""
    b, rnd = Builder(), random.Random(31)
    a, z = G(-0.36, 0.30, 0.03), G(0.36, 0.29, -0.03)
    b.log(a, z, 0.30, 0.31, (0.120, 0.088, 0.060), 18, 0.10, 5, (0.260, 0.180, 0.105))
    d = (z - a).normalized()
    for t in (0.12, 0.86):
        p = a.lerp(z, t)
        b.tube([p - d * 0.035, p - d * 0.03, p + d * 0.03, p + d * 0.035], [0.30, 0.330, 0.330, 0.30], 20, RUST)
    # The spikes that held the anvil down, one of them bent
    for x, y, bend in ((-0.13, 0.12, 0), (0.14, 0.10, 0.05), (-0.12, -0.13, 0), (0.12, -0.14, -0.07)):
        q = z + G(0, y, x)
        b.tube([q, q + d * 0.06, q + d * 0.12 + UP * bend], [0.013, 0.012, 0.010], 5, IRON)
    for k in range(5):  # turf that it tore up as it rolled
        lump(b, G(rnd.uniform(-0.4, 0.4), 0.0, 0.34 + rnd.uniform(0, 0.22)), 0.11, 0.05, 0.08, SOIL, rnd, 0.3, 4, 7)
    save(b, "anvil_block")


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
# Building plots


GRAY = (0.120, 0.106, 0.088)  # wood nobody has oiled in sixty years


def broken_post(b, x, z, h, lean=(0.0, 0.0), r=0.14):
    """A post that has rotted through or been knocked askew, splintered at the top."""
    top = G(x + lean[0], h, z + lean[1])
    b.log(G(x, -0.15, z), top, r * 1.1, r * 0.9, GRAY, 7, 0.2, 3, moss_to=1.3)
    for k in range(4):
        a = k * 1.7 + x
        q = top + G(math.cos(a) * r * 0.5, 0, math.sin(a) * r * 0.5)
        b.tube([q - UP * 0.1, q + UP * (0.10 + 0.07 * (k % 3))], [r * 0.4, 0.008], 4, shade(CUT, 0.6))


def rubble(b, rnd, x, z, spread, n, big=0.36):
    for _ in range(n):
        s = rnd.uniform(0.14, big)
        b.block(G(x + rnd.gauss(0, spread), s * 0.28, z + rnd.gauss(0, spread)), (s * 1.3, s, s * 0.75), STONE, rnd, rnd.uniform(0, 3), 0.14, 0.6)


def litter(b, rnd, x0, x1, z0, z1, n, color=GRAY):
    """Boards lying where they came down."""
    for _ in range(n):
        x, z, a, L = rnd.uniform(x0, x1), rnd.uniform(z0, z1), rnd.uniform(0, 3.1), rnd.uniform(0.35, 0.8)
        d = G(math.cos(a) * L, rnd.uniform(-0.03, 0.16), math.sin(a) * L)
        c = G(x, 0.09, z)
        b.box(c - d, c + d, rnd.uniform(0.18, 0.3), 0.035, shade(color, rnd.uniform(0.7, 1.2)), 2, 0.02)


def shop_sign(b, kind, x, z, h, old=False):
    """A post with a painted board hanging from it: a saw, an anvil or a book, for those who can't read. An old one hangs by a corner."""
    wood = GRAY if old else WOOD
    paint = mix(BONE, wood, 0.55) if old else mix(BONE, wood, 0.15)
    top = G(x + (0.12 if old else 0.0), h, z)
    b.log(G(x, -0.15, z), top, 0.10, 0.085, wood, 7, 0.14, 3, moss_to=1.0 if old else 0.3)
    b.log(top - UP * 0.16 - V((0.15, 0, 0)), top - UP * 0.16 + V((1.15, 0, 0)), 0.055, 0.05, wood, 6)
    b.log(top - UP * 0.65, top - UP * 0.2 + V((0.45, 0, 0)), 0.04, 0.04, wood, 5)
    tilt = 0.5 if old else 0.0
    hook = top + V((0.22, 0, -0.22))
    right, down = V((math.cos(tilt), 0, -math.sin(tilt))), V((-math.sin(tilt), 0, -math.cos(tilt)))
    at = lambda u, v, out=0.0: hook + right * u + down * (v + 0.1) + G(0, 0, out)
    for u in ((0.06,) if old else (0.06, 0.74)):
        b.tube([at(u, -0.2) if not old else hook + UP * 0.1, at(u, 0.02)], [0.012, 0.012], 4, IRON)
    for k in range(3):
        b.box(at(0, 0.11 + k * 0.21), at(0.8, 0.11 + k * 0.21), 0.05, 0.205, shade(wood, 0.8 + 0.2 * (k % 2)), 3, 0.004)
    shapes = {
        "saw": [[(0.10, 0.22), (0.56, 0.16), (0.56, 0.42), (0.10, 0.34)], [(0.56, 0.18), (0.72, 0.16), (0.72, 0.46), (0.56, 0.42)]]
        + [[(0.12 + k * 0.074, 0.345 + k * 0.012), (0.18 + k * 0.074, 0.355 + k * 0.012), (0.14 + k * 0.074, 0.43 + k * 0.012)] for k in range(6)],
        "anvil": [[(0.26, 0.16), (0.70, 0.16), (0.70, 0.28), (0.26, 0.28)], [(0.08, 0.18), (0.27, 0.16), (0.27, 0.26)], [(0.38, 0.27), (0.58, 0.27), (0.56, 0.42), (0.40, 0.42)], [(0.28, 0.41), (0.68, 0.41), (0.68, 0.50), (0.28, 0.50)]],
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


def lumber_yard_ruin():
    """Logs that nobody came back for, and what is left of the bench."""
    b, rnd = Builder(), random.Random(41)
    log_stack(b, rnd, -2.6, -2.3, 4, 2.8, 0.27, BARK, 0.06, 0.55)
    # Some have rolled off
    b.log(G(0.2, 0.22, -3.1), G(1.0, 0.2, -1.0), 0.26, 0.22, mix(BARK, MOSS, 0.5), 10, 0.25, 5)
    b.log(G(-3.6, 0.22, 0.3), G(-1.4, 0.2, 1.2), 0.25, 0.22, mix(BARK, MOSS, 0.35), 10, 0.25, 5)
    # A log still waiting on one trestle, down off the other
    trestle(b, -1.6, -0.1, GRAY)
    b.log(G(-2.2, 1.28, -0.1), G(1.2, 0.24, 0.35), 0.30, 0.26, mix(BARK, MOSS, 0.4), 10, 0.25, 6)
    b.log(G(1.1, 0.08, -0.5), G(1.4, 0.1, 0.8), 0.08, 0.07, GRAY, 6)
    b.log(G(1.7, 0.08, -0.3), G(1.0, 0.12, 0.6), 0.08, 0.07, GRAY, 6)
    # The bench: one end has gone down on its knees
    for k in range(3):
        b.box(G(1.5, 0.86 - k * 0.02, 1.75 + k * 0.3), G(3.7 - 0.25 * (k == 1), 0.3 - k * 0.02, 1.8 + k * 0.3), 0.28, 0.09, shade(GRAY, 0.8 + 0.15 * k), 4, 0.02)
    for z in (1.75, 2.35):
        b.log(G(1.65, 0, z), G(1.7, 0.8, z), 0.08, 0.075, GRAY, 6)
    b.log(G(3.2, 0.08, 1.5), G(3.7, 0.1, 2.4), 0.08, 0.075, GRAY, 6)
    b.box(G(1.7, 0.90, 2.0), G(2.2, 0.79, 2.15), 0.09, 0.07, RUST, 2)
    # The saw, red with rust, leaning on the heap
    for x in (-1.15, -0.5):
        b.box(G(x, 0.0, -1.1), G(x - 0.05, 1.42, -1.55), 0.07, 0.07, GRAY, 2)
    for y, z in ((0.05, -1.11), (1.36, -1.54)):
        b.box(G(-1.27, y, z), G(-0.4, y, z), 0.09, 0.08, GRAY, 2)
    b.box(G(-0.83, 0.05, -1.11), G(-0.85, 1.36, -1.54), 0.16, 0.014, RUST, 2)
    # A stump with the axe still in it, all handle
    b.log(G(-0.3, -0.05, 2.5), G(-0.3, 0.5, 2.5), 0.34, 0.31, mix(BARK, MOSS, 0.5), 10, 0.25)
    b.box(G(-0.42, 0.48, 2.5), G(-0.12, 0.60, 2.5), 0.04, 0.17, RUST, 1)
    b.log(G(-0.16, 0.60, 2.5), G(0.5, 0.92, 2.62), 0.026, 0.022, GRAY, 5)
    litter(b, rnd, 0.2, 3.4, -2.6, 1.2, 9)
    shop_sign(b, "saw", 3.0, 3.0, 2.3, old=True)
    save(b, "lumber_yard_ruin")


def forge_ruin():
    """The hearth would outlast anything. What was over it has not."""
    b, rnd = Builder(), random.Random(42)
    post(b, -3.1, -2.7, 2.75, 0.17, GRAY)
    broken_post(b, 3.1, -2.7, 2.6, (-0.2, 0.1), 0.17)
    broken_post(b, -3.1, 1.5, 2.6, (0.5, -0.25), 0.17)
    broken_post(b, 3.1, 1.5, 1.05, (0.05, 0.05), 0.17)
    rail(b, G(-3.5, 2.75, -2.7), G(3.2, 2.6, -2.65), 0.12, GRAY)
    rail(b, G(-3.1, 2.7, -3.1), G(-2.65, 2.6, 1.6), 0.12, GRAY)
    for x, y in ((-3.1, 4.25), (-2.35, 4.1), (0.6, 3.75)):
        rail(b, G(x, 2.75, -3.1), G(x + 0.1, y, -0.75), 0.09, GRAY)
    rail(b, G(-3.6, 4.35, -0.65), G(0.9, 3.8, -0.75), 0.11, GRAY)
    boards(b, rnd, -3.7, -2.2, (2.7, -3.3), (4.25, -0.75), 5, shade(GRAY, 0.9), 0.25)
    boards(b, rnd, -0.3, 1.1, (2.7, -3.3), (3.5, -1.5), 3, shade(GRAY, 0.9), 0.4)
    # Stone on three sides, where fire was kept: the back and one end still stand, the other has slid into the yard.
    masonry(b, rnd, 0.1, 3.3, -3.0, -2.6, lambda x: 2.3 - 0.5 * abs(x - 1.2) + 0.5 * noise.noise(V((x * 1.3, 2, 0))), 0.6)
    for z in range(9):
        z0 = -2.6 + z * 0.45
        masonry(b, rnd, 2.95, 3.35, z0, z0 + 0.46, max(0.3, 1.9 - z * 0.2 + 0.4 * noise.noise(V((z * 0.8, 5, 0)))), 0.6)
        if z < 6:
            masonry(b, rnd, -3.4, -3.0, z0, z0 + 0.46, max(0.3, 1.1 - z * 0.12 + 0.6 * noise.noise(V((z * 0.9, 9, 0)))), 0.7)
    # The ridge beam, burned through the middle
    b.log(G(-2.6, 2.5, 1.2), G(0.3, 0.9, 1.9), 0.13, 0.11, CHAR, 7, 0.3, 5, CHAR)
    b.log(G(0.9, 0.12, 1.2), G(2.4, 0.9, -0.6), 0.13, 0.1, CHAR, 7, 0.3, 4, CHAR)
    # The hearth, cold, with its chimney broken off short
    hx = -1.2
    masonry(b, rnd, hx - 1.15, hx + 1.15, -2.5, -0.95, 0.9, 0.5)
    masonry(b, rnd, hx - 1.15, hx + 1.15, -2.55, -2.2, 1.5, 0.2, y0=0.9)
    masonry(b, rnd, hx - 1.16, hx - 0.8, -2.2, -1.1, 0.9, 0.3, y0=0.9)
    masonry(b, rnd, hx + 0.8, hx + 1.16, -2.2, -1.1, 0.4, 0.6, y0=0.9)
    for k in range(4):
        w, z1 = 2.2 - k * 0.36, -1.35 - k * 0.12
        masonry(b, rnd, hx - w / 2, hx + w / 2 - 0.3, -2.55, z1, 0.3, 0.3, y0=1.8 + k * 0.3)
    masonry(b, rnd, hx - 0.52, hx + 0.52, -2.5, -1.6, lambda x: 1.75 - 0.9 * (x - hx), 0.8, y0=3.0)
    for _ in range(14):
        lump(b, G(hx + rnd.uniform(-0.62, 0.62), 0.93, rnd.uniform(-2.0, -1.15)), 0.14, 0.12, 0.06, mix(CHAR, SOIL, 0.6), rnd, 0.4, 3, 5)
    rubble(b, rnd, 0.35, -1.3, 0.5, 16, 0.42)
    rubble(b, rnd, -1.0, -0.2, 0.45, 9)
    # Slag, and tools nobody came back for
    for _ in range(9):
        lump(b, G(-2.4 + rnd.gauss(0, 0.4), 0.05, 0.6 + rnd.gauss(0, 0.35)), 0.24, 0.2, 0.13, shade(IRON, 0.6), rnd, 0.5, 4, 6)
    for x, z, a in ((0.2, 0.8, 0.4), (1.5, 0.7, 2.2), (0.9, 1.4, 1.2)):
        d = G(math.cos(a) * 0.4, 0, math.sin(a) * 0.4)
        b.tube([G(x, 0.06, z) - d, G(x, 0.07, z) + d], [0.022, 0.02], 5, RUST)
        b.box(G(x, 0.08, z) + d * 0.85, G(x, 0.08, z) + d * 1.25, 0.24, 0.11, RUST, 1)
    # The stump the anvil stood on, and the trough with a side gone
    b.log(G(0.7, -0.05, 0.1), G(0.7, 0.5, 0.1), 0.36, 0.33, mix(BARK, MOSS, 0.4), 10, 0.25)
    b.box(G(2.0, 0.32, -1.6), G(2.0, 0.3, 0.1), 0.08, 0.5, GRAY, 3)
    b.box(G(2.5, 0.05, -1.5), G(2.75, 0.07, 0.15), 0.5, 0.07, GRAY, 3)
    b.box(G(2.0, 0.32, -1.6), G(2.6, 0.32, -1.6), 0.08, 0.5, GRAY, 1)
    for k in (0, 1, 3):  # a few boards of the back wall
        b.box(G(0.6, 1.2 + k * 0.28, -2.85), G(3.1 - rnd.uniform(0, 0.8), 1.2 + k * 0.28 - (0.3 if k == 3 else 0), -2.85), 0.05, 0.26, GRAY, 4, 0.02)
    litter(b, rnd, -3.0, 0.4, 0.8, 2.8, 8)
    shop_sign(b, "anvil", -3.8, 3.1, 2.35, old=True)
    save(b, "forge_ruin")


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


def study_ruin():
    """Where the outpost kept its papers. Half the roof, a wall of pigeonholes, and pigeons."""
    b, rnd = Builder(), random.Random(43)
    old = mix(shade(WOOD, 0.8), MOSS, 0.25)
    for x, y in ((-3.6, 2.7), (0, 2.65)):
        post(b, x, -3.1, y, color=GRAY)
    broken_post(b, 3.6, -3.1, 1.5, (0.15, 0))
    broken_post(b, -3.6, 0.2, 2.5, (0.12, 0.1))
    broken_post(b, 3.6, 0.2, 0.8)
    rail(b, G(-3.9, 2.65, -3.1), G(0.4, 2.6, -3.1), 0.1, GRAY)
    rail(b, G(0.2, 2.5, -3.0), G(3.9, 0.7, -2.4), 0.1, GRAY)
    boards(b, rnd, -4.0, -0.4, (2.45, -3.6), (2.75, -1.2), 4, old, 0.35)
    boards(b, rnd, 0.9, 4.0, (0.14, 0.3), (0.95, -2.4), 5, mix(old, MOSS, 0.4), 0.25)
    pigeonholes(b, rnd, -3.3, 0.8, -2.75, GRAY, 3, (9, 10, 11))
    for at, yaw in ((G(-2.4, 2.36, -2.7), 0.5), (G(-1.95, 2.36, -2.72), -0.6), (G(-0.42, 1.36, -2.62), 0.2)):
        pigeon(b, at, yaw)
    # What was the table, with its back broken
    for k in range(3):
        b.box(G(-2.5, 0.72, 0.5 + k * 0.32), G(-0.9, 0.22, 0.52 + k * 0.32), 0.3, 0.07, shade(GRAY, 0.9 + 0.1 * k), 4, 0.02)
        b.box(G(-0.75, 0.2, 0.5 + k * 0.32), G(0.5, 0.62 - 0.1 * k, 0.45 + k * 0.33), 0.3, 0.07, shade(GRAY, 0.9 + 0.1 * k), 3, 0.02)
    for x, z in ((-2.3, 0.55), (-2.3, 1.1), (0.3, 0.55)):
        b.box(G(x, 0, z), G(x, 0.62, z), 0.11, 0.11, GRAY, 2, 0.02)
    # Paper, everywhere, long past reading
    for _ in range(26):
        x, z, a = rnd.uniform(-3, 2.2), rnd.uniform(-2.2, 2.6), rnd.uniform(0, math.pi)
        d, e = G(math.cos(a), 0, math.sin(a)) * 0.15, G(-math.sin(a), 0, math.cos(a)) * 0.2
        b.sheet(lambda u, v: G(x, 0.035 + 0.03 * math.sin(u * 5 + x) * v, z) + d * (1 - u * 2) + e * (v * 2 - 1), 3, 3, shade(mix(PAPER, SOIL, 0.55), rnd.uniform(0.6, 1.1)), 0.6)
    shop_sign(b, "book", 2.7, 3.3, 2.2, old=True)
    save(b, "study_ruin")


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
    # The frame saw; it works up and down in code while planks are being cut.
    b = Builder()
    for x in (-0.34, 0.34):
        b.box(G(0, -0.75, x), G(0, 0.75, x), 0.07, 0.07, SAWN, 2)
    for y in (-0.72, 0.72):
        b.box(G(0, y, -0.55), G(0, y, 0.55), 0.08, 0.09, SAWN, 2)
    b.box(G(0, -0.7, 0), G(0, 0.7, 0), 0.012, 0.16, STEEL, 2)
    save(b, "saw", ground=False)
    b = Builder()
    b.box(G(0, 0, -1.05), G(0, 0, 1.05), 0.5, 0.085, SAWN, 3, 0.008)
    save(b, "plank", ground=False)


def forge():
    b, rnd = Builder(), random.Random(17)
    for x in (-3.1, 3.1):
        for z in (-2.7, 1.5):
            post(b, x, z, 2.75, 0.17)
        rail(b, G(x, 2.7, -3.1), G(x, 2.7, 1.9), 0.12)
        for z0, z1 in ((-3.1, -0.6), (1.9, -0.6)):
            rail(b, G(x, 2.75, z0), G(x, 4.35, z1), 0.09)
        rail(b, G(x, 2.7, -0.6), G(x, 4.3, -0.6), 0.09, DARK)
        for z, s in ((-2.7, 1), (1.5, -1)):
            rail(b, G(x, 1.9, z), G(x, 2.65, z + s * 0.75), 0.06, DARK)
    for z in (-2.7, 1.5):
        rail(b, G(-3.5, 2.75, z), G(3.5, 2.75, z), 0.12)
    boards(b, rnd, -3.7, 3.7, (2.65, -3.35), (4.4, -0.6), 5, shade(WOOD, 0.85), 0.02)
    boards(b, rnd, -3.7, 3.7, (2.65, 2.15), (4.4, -0.6), 5, shade(WOOD, 0.85), 0.05)
    b.box(G(-3.8, 4.5, -0.6), G(3.8, 4.5, -0.6), 0.22, 0.12, DARK, 5, 0.02)
    # Hearth: a stone bed open to the front, a hood, and a chimney through the roof.
    hx = -1.2
    soot = lambda y: shade(STONE, 0.75)
    masonry(b, rnd, hx - 1.15, hx + 1.15, -2.5, -0.95, 0.9, 0)
    masonry(b, rnd, hx - 1.15, hx + 1.15, -2.55, -2.2, 1.5, 0, y0=0.9)
    for s in (-1, 1):
        masonry(b, rnd, hx + s * 0.98 - 0.18, hx + s * 0.98 + 0.18, -2.2, -1.1, 0.9, 0, y0=0.9)
    for k in range(4):  # the hood steps in as it rises
        w = 2.2 - k * 0.36
        z1 = -1.0 - k * 0.24
        masonry(b, rnd, hx - w / 2, hx + w / 2, -2.55, z1, 0.3, 0, y0=1.8 + k * 0.3)
    masonry(b, rnd, hx - 0.52, hx + 0.52, -2.5, -1.6, 2.6, 0.3, y0=3.0)
    b.box(G(hx - 0.62, 5.65, -2.05), G(hx + 0.62, 5.65, -2.05), 1.1, 0.12, shade(STONE, 0.8), 2, 0.03)
    for _ in range(26):
        lump(b, G(hx + rnd.uniform(-0.62, 0.62), 0.93, rnd.uniform(-2.0, -1.15)), 0.12, 0.1, 0.08, CHAR, rnd, 0.4, 3, 5)
    # Bellows
    b.box(G(0.3, 0.95, -1.75), G(1.55, 1.15, -1.75), 0.75, 0.06, WOOD, 2, taper=1.0)
    b.box(G(0.3, 0.88, -1.75), G(1.55, 0.62, -1.75), 0.75, 0.06, WOOD, 2)
    for k in range(3):
        b.box(G(0.55 + k * 0.32, 0.9, -1.75), G(0.8 + k * 0.32, 0.9, -1.75), 0.66, 0.16 + k * 0.11, (0.09, 0.05, 0.03), 1)
    b.tube([G(0.35, 0.92, -1.75), G(-0.1, 0.95, -1.7)], [0.09, 0.04], 6, IRON)
    for x in (0.6, 1.4):
        b.log(G(x, 0, -1.75), G(x, 0.68, -1.75), 0.08, 0.08, DARK, 6)
    # Anvil on its stump
    b.log(G(0.7, -0.05, 0.1), G(0.7, 0.55, 0.1), 0.36, 0.33, BARK, 10, 0.2)
    b.box(G(0.5, 0.6, 0.1), G(0.9, 0.6, 0.1), 0.32, 0.1, IRON, 1)
    b.box(G(0.6, 0.7, 0.1), G(0.8, 0.7, 0.1), 0.18, 0.16, IRON, 1)
    b.box(G(0.36, 0.84, 0.1), G(1.0, 0.84, 0.1), 0.26, 0.15, mix(IRON, STEEL, 0.4), 2)
    b.tube([G(0.38, 0.86, 0.1), G(0.16, 0.88, 0.1), G(-0.02, 0.9, 0.1)], [0.1, 0.07, 0.012], 7, mix(IRON, STEEL, 0.4))
    b.log(G(0.62, 0.95, 0.0), G(0.98, 0.96, 0.25), 0.02, 0.02, SAWN, 5)
    b.box(G(0.92, 0.96, 0.32), G(1.05, 0.96, 0.14), 0.09, 0.09, IRON, 1)
    # Quenching trough
    for s in (-1, 1):
        b.box(G(2.3 + s * 0.3, 0.32, -1.6), G(2.3 + s * 0.3, 0.32, 0.1), 0.08, 0.5, WOOD, 3)
        b.box(G(2.0, 0.32, -0.75 + s * 0.85), G(2.6, 0.32, -0.75 + s * 0.85), 0.08, 0.5, WOOD, 1)
    b.box(G(2.3, 0.46, -1.55), G(2.3, 0.46, 0.05), 0.54, 0.02, (0.02, 0.028, 0.032), 2)
    # Tools on the back wall
    for k in range(6):
        b.box(G(0.4, 1.2 + k * 0.28, -2.85), G(3.2, 1.2 + k * 0.28, -2.85), 0.05, 0.26, WOOD, 4, 0.012)
    for k, h in enumerate((0.7, 0.55, 0.8, 0.6)):
        x = 1.0 + k * 0.45
        b.box(G(x, 2.3 - h, -2.76), G(x, 2.3, -2.76), 0.04, 0.03, IRON, 1)
        b.box(G(x - 0.1, 2.3 - h, -2.75), G(x + 0.1, 2.3 - h, -2.75), 0.06, 0.09, IRON, 1)
    shop_sign(b, "anvil", -3.8, 3.1, 2.45)
    save(b, "forge")

    b = Builder()  # weapon rack
    for x in (-0.95, 0.95):
        b.log(G(x, -0.1, -0.15), G(x, 1.5, -0.2), 0.07, 0.06, DARK, 6)
        b.log(G(x, 0, 0.35), G(x, 0.75, -0.15), 0.05, 0.05, DARK, 5)
    for y, z in ((1.3, -0.12), (0.25, 0.12)):
        b.box(G(-1.05, y, z), G(1.05, y, z), 0.1, 0.09, WOOD, 3)
    for k, L in enumerate((1.35, 1.2, 1.4)):
        x = -0.65 + k * 0.5
        lo, hi = G(x, 0.32, 0.17), G(x, 0.32 + L, 0.17 - L * 0.24)
        d = (hi - lo).normalized()
        b.box(lo, lo + d * L * 0.76, 0.075, 0.016, STEEL, 2, taper=1.1)
        b.box(lo + d * L * 0.77 + V((-0.14, 0, 0)), lo + d * L * 0.77 + V((0.14, 0, 0)), 0.04, 0.05, IRON, 1)
        b.tube([lo + d * L * 0.77, hi], [0.022, 0.022], 5, RUST)
    b.log(G(0.75, 0.05, 0.25), G(0.78, 2.15, -0.25), 0.028, 0.025, WOOD, 5)
    b.box(G(0.78, 2.13, -0.245), G(0.785, 2.5, -0.33), 0.11, 0.02, STEEL, 1, taper=0.1)
    save(b, "weapon_rack")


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
    """What goes up beside the forge once hides are worked there."""
    b = Builder()
    for x in (-1.1, 1.1):
        b.log(G(x, -0.1, 0), G(x, 2.5, 0), 0.085, 0.07, WOOD, 7, 0.15, 3)
    for y in (0.33, 2.25):
        b.log(G(-1.3, y, 0), G(1.3, y + 0.03, 0), 0.06, 0.055, DARK, 6)
        for x in (-1.1, 1.1):
            wrap(b, G(x, y, 0), UP, 0.1, 2)
    save(b, "tan_frame")
    hide("hide_wolf", WOLF, shade(WOLF, 0.5))
    hide("hide_scraped", (0.26, 0.20, 0.14), (0.20, 0.14, 0.09))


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


def mine_cart():
    """Tipped on its side with its load spilled, and as it was meant to be."""
    ore_cart("mine_cart", 1.25)
    ore_cart("mine_cart_mended", 0.0)


def ore_cart(name, a):
    b, rnd = Builder(), random.Random(21)
    T = lambda x, y, z: G(x, (0.62 if a else 0.75) + y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a))
    for s in (-1, 1):
        for k in range(3):
            y = -0.2 + k * 0.27
            f = 0.44 + k * 0.05
            b.box(T(-0.8, y, s * f), T(0.8, y, s * f), 0.06, 0.26, WOOD, 3, 0.01, roll=a)
            b.box(T(s * (0.76 + k * 0.03), y, -f), T(s * (0.76 + k * 0.03), y, f), 0.06, 0.26, WOOD, 2, 0.01)
        for x in (-0.55, 0.55):
            c = T(x, -0.52, s * 0.46)
            ax = (T(0, 0, 1) - T(0, 0, 0)).normalized()
            b.log(c - ax * 0.045, c + ax * 0.045, 0.21, 0.21, RUST, 12, 0, 1, IRON)
    for x in (-0.55, 0.55):
        p, q = T(x, -0.52, -0.5), T(x, -0.52, 0.5)
        b.tube([p, q], [0.04, 0.04], 5, IRON)
    for z in (-0.3, 0, 0.3):
        b.box(T(-0.8, -0.34, z), T(0.8, -0.34, z), 0.28, 0.06, DARK, 2)
    for i in range(26 if a else 34):
        s = rnd.uniform(0.14, 0.36)
        if not a:  # heaped up inside
            x, z = rnd.uniform(-0.62, 0.62), rnd.uniform(-0.36, 0.36)
            b.block(T(x, 0.22 + 0.22 * (1 - abs(x)) * (i % 3) / 2, z), (s, s, s * 0.8), mix(shade(STONE, 0.85), RUST, 0.5 * (i % 2)), rnd, rnd.uniform(0, 3), 0.18)
            continue
        x, z = rnd.gauss(0, 0.5), 1.0 + abs(rnd.gauss(0, 0.5))
        b.block(G(x, s * 0.35 + max(0, 0.25 - abs(x) * 0.3) * (z < 1.4), z), (s, s, s * 0.8), shade(STONE, 0.85), rnd, rnd.uniform(0, 3), 0.18)
    save(b, name)


def mill():
    """The mill in the woods, as found and as mended: its roof, the saw under it, the trunks across the
    road to it, and what the goblins put up in front."""
    # Built round the foot of the ladder, which is where it is mended from.
    for name, mended in (("mill_holed", False), ("mill_sound", True)):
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
            if not mended and k in (4, 7):
                continue
            b.box(G(-4.05, y, -2.68), G((4.05 if mended or k % 3 else 1.6) - rnd.uniform(0, 0.12), y + (0 if mended else rnd.uniform(-0.03, 0.03)), -2.68), 0.05, 0.28, SAWN if mended and k in (4, 7) else WOOD, 6, 0.015)
        lo, hi = (3.0, -3.1), (4.4, 3.3)
        boards(b, rnd, -4.4, 4.4, lo, hi, 9, WOOD, 0.36, 0.42)
        if mended:  # new boards over all of the holes
            up = (G(0, *hi) - G(0, *lo)).normalized()
            nrm = V((0, up.z, -up.y)) if up.y < 0 else V((0, -up.z, up.y))
            nrm = nrm if nrm.z > 0 else -nrm
            for r in range(9):
                for k in range(21):
                    p = G(-4.4 + 8.8 * (k + 0.5) / 21, *lo) + up * (r * 0.728) + nrm * 0.055
                    b.box(p, p + up * 0.88 - nrm * 0.05, 0.40, 0.035, shade(SAWN, rnd.uniform(0.7, 1.05)), 1, 0.01)
        else:
            rail(b, G(1.7, 4.0, 2.2), G(2.3, 0.1, 0.9), 0.09, DARK)
            for k in range(9):
                x, z, a = rnd.uniform(-3, 3), rnd.uniform(0.9, 2.4), rnd.uniform(0, 3.1)
                d = G(math.cos(a), 0, math.sin(a)) * 0.4
                b.box(G(x, 0.05, z) - d, G(x, 0.08, z) + d, 0.36, 0.04, WOOD, 1, 0.012)
        # The ladder, and the new boards beside it once there are any left over
        for x in (2.32, 2.88):
            b.log(G(x, 0, 3.75), G(x, 4.75, 3.0), 0.045, 0.04, SAWN, 6, 0.05, 3)
        for k in range(11):
            y = 0.35 + k * 0.4
            z = 3.75 - 0.75 * y / 4.75
            b.log(G(2.28, y, z), G(2.92, y, z), 0.026, 0.026, SAWN, 5, 0.05, 1)
        for i in range(len(b.v)):
            b.v[i] = b.v[i] - G(2.6, 0, 3.1)
        save(b, name)

    # A frame saw taller than a man, on a bed to carry the log
    for name, mended in (("mill_saw_broken", False), ("mill_saw", True)):
        b, rnd = Builder(), random.Random(62)
        for s in (-1, 1):
            b.box(G(-3.2, 0.62, s * 0.38), G(3.2 if mended or s > 0 else 0.5, 0.62, s * 0.38), 0.13, 0.2, DARK, 5, 0.01)
        for x in (-2.9, -1.2, 1.2, 2.9):
            if not mended and x == 2.9:
                b.box(G(x - 0.7, 0.08, -0.5), G(x + 0.5, 0.1, 0.4), 0.13, 0.13, DARK, 2, 0.01)
                continue
            for s in (-1, 1):
                b.box(G(x, 0, s * 0.5), G(x, 0.6, s * 0.36), 0.13, 0.13, DARK, 2, 0.01)
            b.box(G(x, 0.3, -0.46), G(x, 0.3, 0.46), 0.09, 0.1, DARK, 2)
        for s in (-1, 1):
            b.box(G(0, 0, s * 0.72), G(0, 2.75, s * 0.72), 0.2, 0.18, WOOD, 5, 0.012)
            b.box(G(-0.8, 0.05, s * 0.72), G(0, 1.2, s * 0.72), 0.12, 0.12, DARK, 2)
            b.box(G(0.8, 0.05, s * 0.72), G(0, 1.2, s * 0.72), 0.12, 0.12, DARK, 2)
        b.box(G(0, 2.72, -0.95), G(0, 2.72, 0.95), 0.2, 0.2, WOOD, 3, 0.012)
        lean = 0 if mended else 0.42
        F = lambda y, z: G(0.06 * lean, 1.45 + (y - 1.45) * math.cos(lean) - z * math.sin(lean) - 0.3 * lean, z * math.cos(lean) + (y - 1.45) * math.sin(lean) * 0.6)
        wood = SAWN if mended else WOOD
        for s in (-1, 1):
            b.box(F(0.75, s * 0.52), F(2.3, s * 0.52), 0.09, 0.09, wood, 3, 0.01)
        for y in (0.78, 2.27):
            b.box(F(y, -0.6), F(y, 0.6), 0.1, 0.12, wood, 3, 0.01)
        for s in (-0.17, 0.17):
            if mended:
                b.box(F(0.8, s), F(2.25, s), 0.16, 0.014, STEEL, 2)
            elif s > 0:
                b.box(F(1.65, s), F(2.25, s), 0.16, 0.014, RUST, 2)
        # The crank and its wheel
        hub = G(0.0, 1.0, 1.12)
        wheel(b, hub, G(0, 0, 1), 0.72)
        b.log(G(0, 1.0, 0.72), G(0, 1.0, 1.3), 0.05, 0.05, IRON, 7, 0, 1, IRON)
        if mended:
            b.box(G(0.0, 1.0, 1.27), G(0.38, 1.22, 1.27), 0.07, 0.06, IRON, 1)
            b.log(G(0.38, 1.22, 1.27), G(0.38, 1.22, 1.62), 0.03, 0.03, SAWN, 6, 0, 1)
            b.log(G(-3.0, 1.0, 0), G(-0.05, 1.0, 0), 0.30, 0.29, BARK, 10, 0.2, 4)
            for z, y in ((-0.19, 0.95), (0.0, 0.98), (0.19, 0.95)):
                b.box(G(0.05, y, z), G(2.7, y - 0.02, z), 0.16, 0.46 - abs(z), SAWN, 4, 0.006)
            lump(b, G(0.2, 0, 0), 0.9, 0.5, 0.30, (0.27, 0.20, 0.115), rnd, 0.4)
            for k in range(4):
                b.box(G(-3.3, 0.06 + k * 0.09, -1.75 + rnd.uniform(-0.05, 0.05)), G(-0.4, 0.06 + k * 0.09, -1.75), 0.75, 0.07, SAWN, 4, 0.008)
        else:
            b.log(G(-2.2, 0.98, 0.02), G(0.0, 0.95, 0), 0.30, 0.29, mix(BARK, MOSS, 0.5), 10, 0.25, 4, moss_to=1.0)
            b.log(G(0.9, 0.95, -0.1), G(3.0, 0.25, -0.55), 0.29, 0.27, mix(BARK, MOSS, 0.5), 10, 0.25, 4, moss_to=1.0)
        save(b, name)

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

    # A pine blown across the road; and the same pine cut up and stacked
    b, rnd = Builder(), random.Random(63)
    b.log(G(-2.6, 0.34, 0.0), G(2.7, 0.30, 0.15), 0.34, 0.23, BARK, 11, 0.22, 8, moss_to=0.8)
    for k in range(13):
        x = rnd.uniform(-1.7, 2.6)
        a = rnd.uniform(-1.5, 1.5)
        l = rnd.uniform(0.35, 1.25)
        p = G(x, 0.32 + 0.2 * math.cos(a), 0.05 + 0.2 * math.sin(a))
        b.log(p, p + G(rnd.uniform(0.15, 0.5) * l, math.cos(a) * l * 0.9, math.sin(a) * l), 0.055, 0.02, BARK, 5, 0.2, 3)
    for k in range(9):  # roots, torn up
        a = k * 0.7
        p = G(-2.6, 0.36, 0)
        q = p + G(rnd.uniform(-0.5, -0.15), math.cos(a) * rnd.uniform(0.35, 0.8), math.sin(a) * rnd.uniform(0.4, 0.85))
        q.z = max(q.z, 0.03)
        b.log(p, q, 0.12, 0.03, shade(BARK, 0.8), 5, 0.3, 3)
    save(b, "windfall")
    b, rnd = Builder(), random.Random(64)
    for row, n in enumerate((4, 3, 2)):
        for k in range(n):
            z = (k - (n - 1) / 2) * 0.54
            j = rnd.uniform(-0.12, 0.12)
            b.log(G(-1.1 + j, 0.26 + row * 0.46, z), G(1.1 + j, 0.26 + row * 0.46, z), rnd.uniform(0.24, 0.28), rnd.uniform(0.22, 0.26), BARK, 10, 0.15, 3)
    for s in (-1, 1):
        for x in (-0.8, 0.8):
            b.log(G(x, 0, s * 1.12), G(x, 0.85, s * 1.06), 0.05, 0.04, DARK, 5, 0.1, 2)
    save(b, "windfall_cut")

    # A pole of skulls, to say whose mill it is
    for name, burnt in (("totem", False), ("totem_burnt", True)):
        b, rnd = Builder(), random.Random(65)
        wood = CHAR if burnt else DARK
        b.log(G(0, -0.1, 0), G(0.05, 0.75 if burnt else 2.9, 0.02), 0.13, 0.06 if burnt else 0.10, wood, 8, 0.3, 5, wood)
        for k in range(9):
            a = k * 0.7
            b.block(G(math.cos(a) * 0.42, 0.10, math.sin(a) * 0.42), (0.3, 0.24, 0.24), mix(STONE, CHAR, 0.7 if burnt else 0), rnd, a, 0.2)
        if burnt:
            for k in range(6):
                a = rnd.uniform(0, 6.28)
                b.log(G(math.cos(a) * 0.2, 0.06, math.sin(a) * 0.2), G(math.cos(a) * 0.9, 0.05, math.sin(a) * 0.9), 0.05, 0.03, CHAR, 5, 0.3, 2, CHAR)
            lump(b, G(0, 0, 0), 0.55, 0.55, 0.12, (0.05, 0.048, 0.045), rnd, 0.5)
        else:
            b.log(G(-0.75, 2.25, 0.06), G(0.75, 2.38, 0.06), 0.05, 0.045, wood, 6, 0.2, 3)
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
        save(b, name)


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


def hammer():
    """The marker over an unbuilt plot, centered on the origin so it can hover."""
    b = Builder()
    b.log(G(0, -0.78, 0), G(0, 0.62, 0), 0.062, 0.05, GOLD_DARK, 10, 0.03, 4, GOLD_DARK)
    for y in (-0.72, -0.62, -0.52, -0.42):  # grip
        b.log(G(0, y, 0), G(0, y + 0.05, 0), 0.075, 0.075, GOLD, 10, 0, 1, GOLD)
    b.box(G(-0.3, 0.45, 0), G(0.3, 0.45, 0), 0.25, 0.27, GOLD, 2)
    for s in (-1, 1):  # a collar, then a wider striking face
        b.box(G(s * 0.29, 0.45, 0), G(s * 0.34, 0.45, 0), 0.2, 0.22, GOLD_DARK, 1)
        b.box(G(s * 0.34, 0.45, 0), G(s * 0.5, 0.45, 0), 0.33, 0.35, GOLD, 1)
    b.box(G(0, 0.56, 0), G(0, 0.66, 0), 0.17, 0.17, GOLD_DARK, 1)
    save(b, "hammer", floor=0.7, ground=False)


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


ALL = (palisade, gate, camp_fire, chest, board, barrel, crates, sacks, goods_table, wagon, road_wagon, road_wheel, smith_cart, sound_cart, road_camp, tongs, anvil_block, tents, lumber_yard_ruin, forge_ruin, study_ruin, lumber_yard, forge, study, leather, mine, mine_cart, mill, spoil, bones, signpost, hammer, strongbox, ivy)
# Every one starts from its own seed, so any can be made alone: name them after the script.
for make in ALL:
    if not sys.argv[1:] or make.__name__ in sys.argv[1:]:
        noise.seed_set(1)
        make()

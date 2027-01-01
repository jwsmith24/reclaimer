"""Builds the back room of the mage's shop, which is home. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/shop.py

Writes public/models/shop/*.glb: the room, and apart from it what shines by itself, the forge that is built in it, and what a flask has
besides glass. src/client/scene/Shop.tsx puts the rest of the furniture in it (art/outpost.py), and the gate. Points are in the room's own axes: the counter and
the gate are toward +front. Same rules as the rest: meters, vertex colors, seeded.
"""
import math
import random

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from kit import CUT, UP, Builder, mix, of, out_dir, shade

OUT = out_dir("shop")
WOOD, DARK, SAWN = of("wood", (0.150, 0.100, 0.062)), of("wood", (0.078, 0.052, 0.034)), of("wood", (0.215, 0.145, 0.082))
STONE = of("stone", (0.125, 0.118, 0.110))
BRASS, IRON = of("metal", (0.260, 0.170, 0.055)), of("metal", (0.060, 0.057, 0.055))
PAPER, BONE = (0.400, 0.350, 0.250), of("bone", (0.380, 0.340, 0.260))
ROPE = of("cloth", (0.180, 0.140, 0.085))
CANVAS = of("cloth", (0.260, 0.225, 0.165))
BOOKS = [of("leather", c) for c in ((0.150, 0.035, 0.030), (0.035, 0.070, 0.060), (0.105, 0.065, 0.036), (0.045, 0.050, 0.105), (0.120, 0.090, 0.030))]
GLOWS = ((0.10, 0.85, 0.75), (0.95, 0.45, 0.08), (0.55, 0.20, 0.95), (0.35, 0.90, 0.20))
X, Z0, Z1, H = 5.6, -4.4, 4.6, 4.5
# Where his two best things stand. The game has them too (src/client/scene/Wonders.tsx), and keeps people out of them (zone-forest.json).
STANDS = ((-3.75, -0.35), (-2.9, -3.55))


def G(x, y, z):
    return V((x, -z, y))


def ball(b, c, r, color, rnd, squash=1.0, rough=0.0, rings=6, sides=10):
    P, C, N = [], [], []
    for i in range(rings + 1):
        th = math.pi * i / rings
        for k in range(sides):
            a = k / sides * math.tau
            d = V((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
            P.append(c + V((d.x * r, d.y * r, d.z * r * squash)) * (1 + rough * noise.noise(d * 2 + c)))
            N.append(d)
            C.append(color)
    b.add(P, C, N, [(i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides) for i in range(rings) for k in range(sides)])


def jar(b, glow, rnd, at, big=1.0):
    """Of something. One in six shines."""
    r, h = rnd.uniform(0.065, 0.095) * big, rnd.uniform(0.17, 0.29) * big
    if rnd.random() < 0.17:
        tone = rnd.choice(GLOWS)
        glow.log(at + UP * 0.015, at + UP * h * 0.8, r * 0.95, r * 0.95, tone, 10, 0, 2, shade(tone, 1.3))
    else:
        tone = of("gloss", rnd.choice([(0.07, 0.10, 0.09), (0.14, 0.06, 0.03), (0.10, 0.10, 0.05), (0.16, 0.13, 0.09), (0.05, 0.05, 0.09)]))
        b.log(at, at + UP * h * 0.86, r, r * 0.96, tone, 10, 0, 2, shade(tone, 0.8))
    b.log(at + UP * h * 0.82, at + UP * h, r * 0.80, r * 0.84, WOOD, 9, 0, 1)


def books(b, rnd, x0, x1, y, z):
    x = x0
    while x < x1 - 0.04:
        w = rnd.uniform(0.035, 0.075)
        lean = rnd.uniform(-0.01, 0.03)
        b.box(G(x + w / 2, y, z), G(x + w / 2 + lean, y + rnd.uniform(0.22, 0.34), z), w * 0.93, 0.22, shade(rnd.choice(BOOKS), rnd.uniform(0.8, 1.3)), 1)
        x += w


def room():
    b, glow, rnd = Builder(), Builder(), random.Random(12)
    # Floor, walls and roof, of boards
    for k in range(27):
        z = Z0 + 0.17 + k * 0.335
        cut = rnd.uniform(-3, 3)
        for x0, x1 in ((-X, cut), (cut, X)):
            b.box(G(x0, -0.03, z), G(x1 - 0.008, -0.03, z), 0.327, 0.06, shade(WOOD, rnd.uniform(0.65, 0.95)), 7, 0.004)
    for z, s in ((Z1, 1), (Z0, -1)):
        for k in range(33):
            x = -X + 0.17 + k * 0.34
            b.box(G(x, 0, z), G(x, H, z), 0.332, 0.06, shade(DARK, rnd.uniform(0.95, 1.5)), 8, 0.005)
    for x in (-X, X):
        for k in range(27):
            z = Z0 + 0.17 + k * 0.335
            b.box(G(x, 0, z), G(x, H, z), 0.06, 0.327, shade(DARK, rnd.uniform(0.95, 1.5)), 8, 0.005)
    for k in range(27):
        z = Z0 + 0.17 + k * 0.335
        b.box(G(-X, H, z), G(X, H, z), 0.33, 0.05, shade(DARK, rnd.uniform(0.6, 0.9)), 6)
    for x in (-3.9, -1.2, 1.4, 4.2):
        b.box(G(x, H - 0.17, Z0), G(x, H - 0.17, Z1), 0.22, 0.28, WOOD, 8, 0.012)
    for x in (-X + 0.1, -0.35, X - 0.1):
        b.box(G(x, 0, Z1 - 0.12), G(x, H, Z1 - 0.12), 0.22, 0.22, WOOD, 6, 0.012)
    # Flagstones where the gate stands: the floor was wood here too, once
    for i in range(6):
        for j in range(5):
            b.block(G(0.15 + i * 0.93 + rnd.uniform(-0.05, 0.05), 0.0, 0.75 + j * 0.80), (0.88, 0.76, 0.10), STONE, rnd, rnd.uniform(-0.05, 0.05), 0.04)

    # Shelves behind the counter, and what is on them
    a0, a1, z = -5.3, -0.55, Z1 - 0.24
    for x in (a0, (a0 + a1) / 2, a1):
        b.box(G(x, 0, z), G(x, 3.25, z), 0.06, 0.36, WOOD, 5, 0.004)
    for y in (0.42, 0.98, 1.52, 2.06, 2.60, 3.14):
        b.box(G(a0, y, z), G(a1, y, z), 0.36, 0.045, SAWN if y > 1 else WOOD, 10, 0.004)
        x = a0 + 0.10
        while x < a1 - 0.25:
            kind, w = rnd.random(), 0
            at = G(x, y + 0.025, z)
            if kind < 0.24:
                w = rnd.uniform(0.21, 0.27)
                jar(b, glow, rnd, at + G(0.1, 0, rnd.uniform(-0.05, 0.06)), 1.0 + 0.3 * (y < 1))
            elif kind < 0.66:
                w = min(rnd.uniform(0.3, 0.7), a1 - x - 0.05)
                books(b, rnd, x, x + w, y + 0.025, z)
                w += 0.05
            elif kind < 0.80:
                w = 0.32
                for dx, dy in ((0.05, 0.05), (0.15, 0.05), (0.25, 0.05), (0.10, 0.135), (0.20, 0.135)):
                    b.log(at + G(dx, dy, -0.15), at + G(dx, dy, rnd.uniform(0.14, 0.20)), 0.046, 0.046, shade(PAPER, rnd.uniform(0.6, 1)), 8, 0.02, 1, shade(PAPER, 0.5))
            elif kind < 0.90:
                w = 0.28
                ball(b, at + G(0.12, 0.11, 0.02), 0.095, BONE, rnd, 1.1, 0.12)
                b.box(at + G(0.12, 0.0, 0.08), at + G(0.12, 0.05, 0.08), 0.10, 0.08, shade(BONE, 0.85), 1)
                for s in (-1, 1):
                    ball(b, at + G(0.12 + s * 0.038, 0.115, 0.103), 0.024, (0.015, 0.013, 0.012), rnd)
            else:
                w = 0.34
                b.box(at + G(0.0, 0.10, 0), at + G(0.28, 0.10, 0), 0.24, 0.19, shade(WOOD, 1.2), 2, 0.004)
                b.box(at + G(0.13, 0.05, 0.125), at + G(0.13, 0.15, 0.125), 0.04, 0.02, BRASS, 1)
            x += w + rnd.uniform(0.01, 0.05)

    # The counter
    c0, c1, cz = -4.5, -0.75, 1.32
    for k in range(3):
        b.box(G(c0, 1.02, cz - 0.27 + k * 0.27), G(c1, 1.02, cz - 0.27 + k * 0.27), 0.262, 0.07, shade(SAWN, 0.85 + 0.12 * k), 12, 0.005)
    for k in range(12):
        x = c0 + 0.17 + k * 0.31
        b.box(G(x, 0.0, cz - 0.28), G(x, 0.985, cz - 0.28), 0.30, 0.05, shade(WOOD, rnd.uniform(0.75, 1.15)), 4, 0.004)
    for x in (c0 + 0.05, c1 - 0.05):
        b.box(G(x, 0.5, cz - 0.28), G(x, 0.5, cz + 0.28), 0.06, 0.97, WOOD, 3)
    b.box(G(c0, 0.10, cz - 0.32), G(c1, 0.10, cz - 0.32), 0.05, 0.18, DARK, 8, 0.004)
    top = lambda x, y, z: G(x, 1.055 + y, cz + z)
    # Behind it he has the order book open; and on it are candles, scales and more books
    for s in (-1, 1):
        b.box(top(-1.85 + s * 0.15, 0.02, 0.02), top(-1.85 + s * 0.15, 0.02, 0.36), 0.29, 0.035, PAPER, 2, 0.004)
        for k in range(7):
            b.box(top(-1.85 + s * 0.15 - 0.10, 0.039, 0.06 + k * 0.045), top(-1.85 + s * 0.15 + rnd.uniform(0.02, 0.11), 0.039, 0.06 + k * 0.045), 0.006, 0.001, (0.05, 0.04, 0.04), 1)
    for x in (-1.12, -4.15):
        b.log(top(x, 0, 0.05), top(x, 0.02, 0.05), 0.085, 0.08, BRASS, 11, 0, 1)
        b.log(top(x, 0.02, 0.05), top(x, 0.17, 0.05), 0.026, 0.022, (0.45, 0.40, 0.30), 8, 0.05, 2)
        glow.tube([top(x, 0.175, 0.05), top(x, 0.205, 0.05), top(x, 0.255, 0.05)], [0.007, 0.015, 0.001], 7, (1.6, 0.85, 0.25))
    s0 = top(-3.55, 0, 0.0)
    b.log(s0, s0 + UP * 0.03, 0.09, 0.075, BRASS, 11, 0, 1)
    b.tube([s0, s0 + UP * 0.40], [0.012, 0.009], 7, BRASS)
    b.tube([s0 + G(-0.21, 0.36, 0), s0 + UP * 0.40, s0 + G(0.21, 0.42, 0)], [0.008, 0.010, 0.008], 6, BRASS)
    for s, y in ((-1, 0.36), (1, 0.42)):
        for a in (0, 2.1, 4.2):
            b.tube([s0 + G(s * 0.21, y, 0), s0 + G(s * 0.21 + math.cos(a) * 0.075, y - 0.24, math.sin(a) * 0.075)], [0.002, 0.002], 3, BRASS)
        b.log(s0 + G(s * 0.21, y - 0.25, 0), s0 + G(s * 0.21, y - 0.235, 0), 0.055, 0.085, BRASS, 11, 0, 1)
    for k in range(4):
        b.box(top(-4.0, 0.035 + k * 0.066, -0.20), top(-4.0 + 0.03 * (k % 2), 0.035 + k * 0.066, 0.12), 0.24 - 0.02 * k, 0.06, rnd.choice(BOOKS), 1)

    # Hung from the beams: herbs, a lantern, and a ship with wings that somebody spent years on
    for x, zz in ((-3.9, 0.2), (-3.9, 0.9), (-1.2, 0.0), (-3.9, -1.2), (4.2, -1.6)):
        y = H - 0.32
        b.tube([G(x, y, zz), G(x, y - 0.35, zz)], [0.006, 0.006], 4, ROPE)
        for k in range(9):
            a = k * 2.4
            tone = rnd.choice([(0.080, 0.105, 0.045), (0.130, 0.115, 0.050), (0.110, 0.060, 0.070)])
            b.tube([G(x, y - 0.33, zz), G(x + math.cos(a) * 0.06, y - 0.55, zz + math.sin(a) * 0.06), G(x + math.cos(a) * 0.11, y - rnd.uniform(0.7, 0.85), zz + math.sin(a) * 0.11)], [0.012, 0.026, 0.004], 5, tone)
    for x, y, zz in ((-2.5, 2.72, 0.35), (0.55, 2.95, 0.2)):
        b.tube([G(x, H - 0.3, zz), G(x, y + 0.22, zz)], [0.008, 0.008], 4, IRON)
        b.log(G(x, y + 0.13, zz), G(x, y + 0.23, zz), 0.105, 0.02, IRON, 8, 0, 1)
        b.log(G(x, y - 0.15, zz), G(x, y - 0.12, zz), 0.105, 0.105, IRON, 8, 0, 1)
        for k in range(4):
            a = k * math.pi / 2 + 0.4
            b.tube([G(x + math.cos(a) * 0.092, y - 0.13, zz + math.sin(a) * 0.092), G(x + math.cos(a) * 0.092, y + 0.14, zz + math.sin(a) * 0.092)], [0.008, 0.008], 4, IRON)
        glow.log(G(x, y - 0.11, zz), G(x, y + 0.11, zz), 0.070, 0.070, (1.35, 0.72, 0.24), 9, 0, 2, (1.5, 0.9, 0.35))
    ship(b, G(3.4, 3.35, 0.2))

    wonders(b, glow, random.Random(17))
    hearth(b, rnd)
    b.occlude(floor=0.40, reach=1.7)
    b.export(OUT, "room")
    glow.export(OUT, "glow")


def wonders(b, glow, rnd):
    """What makes it his shop and not just a room. What moves by itself is the game's (src/client/scene/Wonders.tsx)."""
    GOLD, WINE, NIGHT = (0.330, 0.215, 0.070), (0.150, 0.022, 0.030), (0.022, 0.042, 0.110)
    # A round carpet, with a compass of eight points and a border of moons
    def carpet(u, v):
        a = u * math.tau
        ray = abs(((a / math.tau * 8 + 0.5) % 1) - 0.5) * 2
        if v > 0.93: return of("cloth", GOLD)
        if v > 0.74: return of("cloth", GOLD if abs(v - 0.835) < 0.045 and (a / math.tau * 16) % 1 < 0.45 else WINE)
        if v > 0.70: return of("cloth", GOLD)
        if v < 0.10: return of("cloth", GOLD)
        long = 0.66 if int(a / math.tau * 8 + 0.5) % 2 == 0 else 0.46
        return of("cloth", mix(GOLD, WINE, 0.35) if v < long and ray < 0.62 * (1 - v / long) else NIGHT)
    b.sheet(lambda u, v: G(math.cos(u * math.tau) * 1.75 * v - 0.1, 0.014, math.sin(u * math.tau) * 1.75 * v - 1.3), 256, 48, carpet, 0.06)

    # By the fire: the rack for the tools. The axe and the pickaxe on it are the hero's own, so the game hangs them there.
    for y in (1.02, 1.62):
        b.box(G(X - 0.09, y, -1.72), G(X - 0.09, y, -0.12), 0.07, 0.13, SAWN, 6, 0.006)
    for z in (-1.66, -0.18):
        b.box(G(X - 0.05, 0.85, z), G(X - 0.05, 1.86, z), 0.10, 0.05, WOOD, 4, 0.006)
    for z in (-1.38, -1.18, -0.74, -0.54):
        b.tube([G(X - 0.12, 1.62, z), G(X - 0.30, 1.66, z)], [0.014, 0.012], 6, IRON)
    for k in range(5):  # a coil of rope on the end peg
        b.tube([G(X - 0.16 - 0.012 * k, 1.40 + math.sin(q / 14 * math.tau) * 0.17, -0.30 + math.cos(q / 14 * math.tau) * 0.09) for q in range(15)], [0.013] * 15, 5, ROPE)

    # Along the other wall, a cabinet of things not for sale
    x0, z0, z1 = -X + 0.02, -4.0, -1.0
    for z in (z0, (z0 + z1) / 2, z1):
        b.box(G(x0 + 0.22, 0, z), G(x0 + 0.22, 2.62, z), 0.44, 0.06, WOOD, 6, 0.005)
    for y in (0.06, 0.62, 1.16, 1.70, 2.22, 2.64):
        b.box(G(x0 + 0.22, y, z0), G(x0 + 0.22, y, z1), 0.46, 0.045, WOOD, 8, 0.005)
    b.box(G(x0 + 0.02, 1.3, z0), G(x0 + 0.02, 1.3, z1), 0.02, 2.6, shade(DARK, 0.8), 6)
    for y in (0.64, 1.18, 1.72, 2.24):
        z = z0 + 0.22
        while z < z1 - 0.18:
            if abs(z - (z0 + z1) / 2) < 0.14:
                z += 0.2
                continue
            at, what = G(x0 + 0.24, y + 0.02, z), rnd.random()
            if what < 0.38:  # something shining in a jar
                tone, h = rnd.choice(GLOWS), rnd.uniform(0.16, 0.26)
                glow.log(at + UP * 0.012, at + UP * h * 0.8, 0.062, 0.058, tone, 10, 0, 2, shade(tone, 1.4))
                b.log(at + UP * h * 0.8, at + UP * h, 0.05, 0.054, CUT, 9, 0, 1)
            elif what < 0.56:  # crystals
                tone = rnd.choice([(0.10, 0.42, 0.60), (0.42, 0.12, 0.52), (0.55, 0.30, 0.06)])
                for k in range(5):
                    a, t = k * 1.3, rnd.uniform(0.10, 0.24)
                    foot = at + V((math.cos(a) * 0.04, math.sin(a) * 0.04, 0))
                    tip = foot + V((math.cos(a) * t * 0.35, math.sin(a) * t * 0.35, t))
                    glow.tube([foot, foot.lerp(tip, 0.75), tip], [0.022, 0.020, 0.001], 6, shade(tone, 1.1))
            elif what < 0.70:  # a skull, which has heard it all
                ball(b, at + UP * 0.085, 0.075, BONE, rnd, 0.95, 0.06, 7, 11)
                b.box(at + G(0.055, 0.02, 0), at + G(0.055, 0.05, 0), 0.05, 0.07, BONE, 1)
                for s in (-1, 1):
                    ball(b, at + G(0.064, 0.088, s * 0.028), 0.018, (0.012, 0.010, 0.010), rnd, 1, 0, 4, 7)
            elif what < 0.84:  # a globe of nowhere you know
                b.log(at, at + UP * 0.02, 0.06, 0.05, BRASS, 10, 0, 1)
                ball(b, at + UP * 0.125, 0.082, of("gloss", (0.030, 0.090, 0.120)), rnd, 1, 0.0, 9, 14)
                b.tube([at + V((0, math.cos(q / 12 * math.pi - 0.3) * 0.096, 0.125 + math.sin(q / 12 * math.pi - 0.3) * 0.096)) for q in range(13)], [0.005] * 13, 5, BRASS)
            else:
                books(b, rnd, at.x - 0.02, at.x + 0.10, at.z, -at.y)
            z += rnd.uniform(0.20, 0.30)

    # Further along it a hanging, with a tower on it and a moon that is the wrong color
    def hanging(u, v):
        x, y = u - 0.5, v
        if min(u, 1 - u) < 0.06 or v < 0.035 or v > 0.965: return of("cloth", GOLD)
        if (x - 0.17) ** 2 + ((y - 0.80) * 1.5) ** 2 < 0.0075: return of("cloth", (0.10, 0.42, 0.36))
        if abs(x) < 0.10 - 0.03 * y and y < 0.66 or (abs(x) < 0.13 and 0.60 < y < 0.68 and (u * 22) % 1 < 0.6): return of("cloth", GOLD)
        if y < 0.20 + 0.05 * math.sin(u * 15): return of("cloth", (0.030, 0.080, 0.052))
        return of("cloth", mix(WINE, NIGHT, y))
    for z, wide in ((0.15, 1.15),):
        place = lambda u, v: G(-X + 0.05 + 0.018 * math.sin(u * 19), 0.75 + 1.95 * v, z - wide / 2 + wide * u)
        b.sheet(place, 44, 60, hanging, 0.2)
        b.sheet(lambda u, v: place(1 - u, v), 44, 60, lambda u, v: hanging(1 - u, v), 0.2)
        b.log(G(-X + 0.07, 2.72, z - wide / 2 - 0.1), G(-X + 0.07, 2.72, z + wide / 2 + 0.1), 0.022, 0.022, BRASS, 8, 0, 1)

    # Across from it, a clock with more hands than it needs, and maps of places the gate has been
    cz = 1.05
    b.box(G(X - 0.20, 0.0, cz), G(X - 0.20, 0.34, cz), 0.40, 0.56, WOOD, 3, 0.006)
    b.box(G(X - 0.19, 0.34, cz), G(X - 0.19, 1.62, cz), 0.30, 0.42, shade(WOOD, 1.15), 5, 0.006)
    b.box(G(X - 0.20, 1.62, cz), G(X - 0.20, 2.20, cz), 0.38, 0.56, WOOD, 3, 0.006)
    b.box(G(X - 0.20, 2.20, cz), G(X - 0.20, 2.27, cz), 0.46, 0.66, BRASS, 2, 0.004)
    face = lambda a, q, out=0.0: G(X - 0.40 - out, 1.91 + math.sin(a) * q, cz + math.cos(a) * q)
    glow.log(face(0, 0), face(0, 0, 0.012), 0.215, 0.215, (0.62, 0.50, 0.28), 24, 0, 1)
    for k in range(13):
        b.tube([face(k * math.tau / 13, 0.17, 0.018), face(k * math.tau / 13, 0.20, 0.018)], [0.006, 0.006], 4, DARK)
    for a, q in ((0.9, 0.16), (2.5, 0.11), (4.4, 0.14)):
        b.tube([face(0, 0, 0.022), face(a, q, 0.022)], [0.008, 0.004], 4, DARK)
    glow.log(G(X - 0.345, 0.78, cz), G(X - 0.365, 0.78, cz), 0.085, 0.085, (0.75, 0.42, 0.10), 16, 0, 1)
    b.tube([G(X - 0.35, 1.50, cz), G(X - 0.35, 0.80, cz)], [0.007, 0.007], 5, BRASS)
    for z, y, w, h, tone in ((2.05, 1.75, 0.78, 0.56, PAPER), (2.95, 1.95, 0.62, 0.80, (0.20, 0.25, 0.25)), (2.10, 2.42, 0.50, 0.36, (0.30, 0.20, 0.13))):
        b.box(G(X - 0.06, y - h / 2, z), G(X - 0.06, y + h / 2, z), 0.05, w, BRASS, 2, 0.004)
        b.box(G(X - 0.09, y - h / 2 + 0.05, z), G(X - 0.09, y + h / 2 - 0.05, z), 0.012, w - 0.10, tone, 2)
        for k in range(4):  # coasts
            zz, yy = z - w * 0.3 + k * w * 0.19, y + rnd.uniform(-0.12, 0.12) * h
            b.tube([G(X - 0.10, yy + math.sin(q * 1.7 + k) * 0.035, zz + q * w * 0.035) for q in range(6)], [0.004] * 6, 4, (0.05, 0.035, 0.025))

    # Two stands for what has a place of its own
    for x, z in STANDS:
        b.box(G(x, 0.0, z), G(x, 0.10, z), 0.56, 0.56, STONE, 2, 0.006)
        b.box(G(x, 0.10, z), G(x, 0.92, z), 0.34, 0.34, shade(STONE, 0.85), 4, 0.006, 0.9)
        b.box(G(x, 0.92, z), G(x, 1.00, z), 0.50, 0.50, STONE, 2, 0.006)
        b.tube([G(x + math.cos(q / 20 * math.tau) * 0.20, 1.01, z + math.sin(q / 20 * math.tau) * 0.20) for q in range(21)], [0.012] * 21, 6, BRASS)


def camp_jar():
    """A camp in a jar, the size of two fists. The glass is drawn by the game (src/client/scene/Jar.tsx), which also lights the fire. Its foot is at the origin."""
    b, rnd = Builder(), random.Random(3)
    turf, cloth = (0.060, 0.090, 0.030), of("cloth", (0.300, 0.255, 0.180))
    ball(b, G(0, 0.062, 0), 0.104, turf, rnd, 0.24, 0.25, 6, 18)
    ball(b, G(0, 0.050, 0), 0.098, (0.075, 0.055, 0.038), rnd, 0.42, 0.15, 6, 16)
    # The tent, open at the front, and the fire laid before it
    x0, z0 = -0.030, -0.018
    for s in (-1, 1):
        q = [G(x0 + s * 0.042, 0.080, z0 + 0.036), G(x0 + s * 0.042, 0.080, z0 - 0.044), G(x0, 0.146, z0 - 0.040), G(x0, 0.146, z0 + 0.040)]
        n = (q[1] - q[0]).cross(q[2] - q[0]) * -s
        b.add(q, [cloth, cloth, shade(cloth, 1.2), shade(cloth, 1.2)], [n] * 4, [(0, 1, 2, 3)])
    b.add([G(x0 - 0.042, 0.080, z0 - 0.043), G(x0 + 0.042, 0.080, z0 - 0.043), G(x0, 0.146, z0 - 0.040)], [shade(cloth, 0.6)] * 3, [G(0, 0, -1)] * 3, [(0, 1, 2)])
    for s in (-1, 1):
        b.tube([G(x0 + s * 0.048, 0.076, z0 + 0.038), G(x0 - s * 0.006, 0.154, z0 + 0.041)], [0.0020, 0.0016], 5, WOOD)
    for k in range(5):
        a = k * 1.26
        b.tube([G(0.040 + math.cos(a) * 0.016, 0.082, 0.032 + math.sin(a) * 0.016), G(0.040, 0.092, 0.032)], [0.0035, 0.0030], 5, WOOD)
    # A chest, and three pines
    b.box(G(0.012, 0.090, -0.042), G(0.038, 0.090, -0.036), 0.016, 0.016, SAWN, 1)
    for x, z, h in ((0.060, -0.024, 0.084), (-0.076, 0.030, 0.056), (0.030, -0.072, 0.066)):
        b.tube([G(x, 0.072, z), G(x, 0.090, z)], [0.004, 0.003], 5, WOOD)
        for k in range(3):
            b.tube([G(x, 0.084 + k * h * 0.26, z), G(x, 0.084 + k * h * 0.26 + h * 0.42, z)], [0.020 - 0.005 * k, 0.001], 8, (0.030, 0.062, 0.030))
    # A broad cork, tied down, with a tag on the string
    b.log(G(0, 0.206, 0), G(0, 0.252, 0), 0.080, 0.090, CUT, 20, 0.03, 2)
    for k in range(2):
        b.tube([G(math.cos(a) * 0.091, 0.196 + k * 0.008, math.sin(a) * 0.091) for a in [q / 24 * math.tau for q in range(25)]], [0.0042] * 25, 5, ROPE)
    b.tube([G(0.030, 0.196, 0.087), G(0.036, 0.172, 0.112), G(0.040, 0.150, 0.120)], [0.0018] * 3, 4, ROPE)
    b.box(G(0.040, 0.152, 0.121), G(0.044, 0.104, 0.124), 0.034, 0.002, PAPER, 1)
    b.export(OUT, "camp_jar")


def courses(b, rnd, at, w, d, y0, y1, color, taper=0.0):
    """Stones laid in rows, each row breaking the joints of the last. `at` takes how far along, how high and how far out."""
    row, y = 0, y0
    while y < y1 - 0.05:
        h = min(rnd.uniform(0.17, 0.23), y1 - y)
        k = (y - y0) / max(0.01, y1 - y0)
        half, deep = w / 2 * (1 - taper * k), d * (1 - taper * k)
        x = -half
        first = True
        while x < half - 0.02:
            long = rnd.uniform(0.24, 0.40) * (0.55 if first and row % 2 else 1)
            long = long if half - x - long > 0.12 else half - x
            c = at(x + long / 2, y + h / 2, deep / 2)
            e = at(x + long / 2 + 1, y + h / 2, deep / 2) - c
            b.block(c, (long * 0.97, deep, h * 0.96), shade(color(y), rnd.uniform(0.75, 1.2)), rnd, math.atan2(e.y, e.x) + rnd.uniform(-0.03, 0.03), 0.05)
            x += long
            first = False
        y += h
        row += 1


def hearth(b, rnd):
    """A fireplace with a pot over it, in the corner by the tools. The fire is the game's."""
    zc, soot = -3.3, (0.016, 0.014, 0.013)
    at = lambda w, y, out: G(X - 0.03 - out, y, zc + w)
    smoked = lambda y: mix(STONE, soot, 0.45 * max(0, 1 - y / 1.4))
    for s in (-1, 1):
        courses(b, rnd, lambda w, y, out, s=s: at(s * 0.68 + w, y, out), 0.34, 0.80, 0, 1.24, smoked)
    courses(b, rnd, at, 1.04, 0.14, 0, 1.3, lambda y: mix(STONE, soot, 0.8))
    b.box(at(-0.95, 1.33, 0.44), at(0.95, 1.33, 0.44), 0.94, 0.20, shade(WOOD, 0.8), 8, 0.014)
    courses(b, rnd, at, 1.60, 0.72, 1.43, H - 0.05, lambda y: STONE, 0.28)
    # What it stands on, and out into the room so that no spark gets to the boards
    for k in range(4):
        b.block(at(-0.66 + k * 0.44, 0.02, 0.62), (1.10, 0.43, 0.09), shade(STONE, rnd.uniform(0.7, 1)), rnd, rnd.uniform(-0.03, 0.03), 0.04)
    # Three logs burning down, in their ash
    ball(b, at(0, 0.06, 0.42), 0.34, (0.060, 0.056, 0.052), rnd, 0.16, 0.2, 5, 12)
    for a, y in ((0.3, 0.13), (2.2, 0.14), (1.25, 0.23)):
        dx, dz = math.cos(a) * 0.30, math.sin(a) * 0.22
        b.log(at(-dx, y, 0.42 - dz), at(dx, y + 0.03, 0.42 + dz), 0.062, 0.055, soot, 7, 0.25, 3, (0.30, 0.075, 0.014))
    # The pot, on a hook from an iron arm
    b.tube([at(0.46, 0.15, 0.40), at(0.46, 1.10, 0.40), at(0.40, 1.15, 0.40), at(-0.05, 1.15, 0.42)], [0.016] * 4, 6, IRON)
    b.tube([at(0, 1.16, 0.42), at(0, 0.95, 0.42)], [0.008, 0.008], 5, IRON)
    b.tube([at(math.cos(a) * 0.19, 0.74 + math.sin(a) * 0.22, 0.42) for a in [q / 10 * math.pi for q in range(11)]], [0.008] * 11, 5, IRON)
    b.tube([at(0, y, 0.42) for y in (0.44, 0.47, 0.56, 0.68, 0.74, 0.76)], [0.06, 0.14, 0.20, 0.205, 0.175, 0.195], 14, IRON)
    b.log(at(0, 0.70, 0.42), at(0, 0.72, 0.42), 0.172, 0.172, (0.105, 0.060, 0.028), 14, 0, 1)
    b.log(at(0.05, 0.72, 0.44), at(0.16, 1.02, 0.52), 0.011, 0.015, SAWN, 6, 0, 1)
    # On the mantel: a mug, a candle end, and a row of pans nobody has washed
    b.log(at(-0.66, 1.43, 0.82), at(-0.66, 1.56, 0.82), 0.05, 0.055, BRASS, 10, 0, 1)
    jar(b, Builder(), random.Random(4), at(0.60, 1.43, 0.82))
    jar(b, Builder(), random.Random(9), at(0.42, 1.43, 0.83), 0.8)
    # And wood for it, up against the side
    for k, (w, y) in enumerate(((1.02, 0.08), (1.20, 0.08), (1.11, 0.23))):
        b.log(at(w, y, 0.10), at(w + rnd.uniform(-0.02, 0.02), y, 0.66), 0.082, 0.078, shade(WOOD, 0.8), 8, 0.2, 2)


def forge():
    """What is built of ore and wood: a hearth of stone as high as the hip, with a hood over it, and an anvil on a stump before it. The wall is behind it, and the front is toward +front."""
    b, rnd = Builder(), random.Random(21)
    soot, steel = (0.018, 0.016, 0.015), of("metal", (0.150, 0.145, 0.140))
    at = lambda w, y, out: G(w, y, -0.97 + out)
    courses(b, rnd, at, 1.50, 0.98, 0, 0.74, lambda y: STONE)
    # A rim of stones round the coals
    for s in (-1, 1):
        for k in range(3):
            b.block(at(s * 0.66, 0.80, 0.17 + k * 0.32), (0.18, 0.31, 0.16), shade(mix(STONE, soot, 0.35), rnd.uniform(0.8, 1.15)), rnd, rnd.uniform(-0.05, 0.05), 0.06)
    for k in range(4):
        b.block(at(-0.49 + k * 0.325, 0.78, 0.90), (0.31, 0.16, 0.12), shade(mix(STONE, soot, 0.3), rnd.uniform(0.8, 1.15)), rnd, rnd.uniform(-0.05, 0.05), 0.06)
    b.block(at(0, 0.76, 0.48), (1.20, 0.72, 0.08), soot, rnd, 0, 0.05)
    for _ in range(60):
        a, r = rnd.uniform(0, math.tau), math.sqrt(rnd.random())
        hot = max(0, 0.75 - r) * rnd.random()
        ball(b, at(math.cos(a) * r * 0.50, 0.825 + 0.05 * (1 - r), 0.46 + math.sin(a) * r * 0.30), rnd.uniform(0.035, 0.06), mix(soot, (0.42, 0.085, 0.012), hot), rnd, 0.8, 0.5, 3, 5)
    # The hood, of sheet iron gone brown, on two posts and up into a flue
    rust = of("metal", (0.120, 0.078, 0.054))
    def hood(u, v):
        t = u * 3
        half, deep = 0.80 - 0.50 * v, 0.92 - 0.50 * v
        w, out = (-half, deep * t) if t < 1 else (-half + 2 * half * (t - 1), deep) if t < 2 else (half, deep * (3 - t))
        return at(w, 1.72 + 0.86 * v, out)
    b.sheet(hood, 24, 5, lambda u, v: shade(mix(rust, soot, 0.5 * (1 - v)), 0.85 + 0.3 * abs(math.sin(u * 19))), 0.3)
    b.tube([at(w, 1.72, out) for w, out in ((-0.80, 0.02), (-0.80, 0.92), (0.80, 0.92), (0.80, 0.02))], [0.022] * 4, 5, IRON)
    b.box(at(0, 2.55, 0.21), at(0, 4.45, 0.21), 0.56, 0.38, rust, 6, 0.004)
    for s in (-1, 1):
        b.tube([at(s * 0.72, 0.85, 0.88), at(s * 0.74, 1.73, 0.90)], [0.018, 0.018], 6, IRON)
    # Tongs and a poker on the rail
    for w, long in ((-0.34, 0.50), (-0.18, 0.44), (0.30, 0.56)):
        b.tube([at(w, 1.73, 0.945), at(w, 1.73 - long, 0.95)], [0.011, 0.009], 5, IRON)
        b.tube([at(w + 0.03, 1.73, 0.945), at(w + 0.012, 1.73 - long, 0.96)], [0.010, 0.008], 5, IRON)
    # Bellows at its side
    b.box(at(0.88, 0.62, 0.26), at(0.88, 0.62, 0.84), 0.20, 0.035, WOOD, 3, 0.01)
    b.box(at(0.88, 0.80, 0.24), at(0.88, 0.92, 0.84), 0.20, 0.035, WOOD, 3, 0.01)
    for k in range(3):
        b.box(at(0.88, 0.66 + k * 0.05, 0.28), at(0.88, 0.68 + k * 0.07, 0.82), 0.17 + 0.03 * (k == 1), 0.045, of("leather", (0.075, 0.042, 0.026)), 3, 0.01)
    b.tube([at(0.88, 0.70, 0.26), at(0.80, 0.78, 0.20), at(0.55, 0.82, 0.30)], [0.03, 0.026, 0.02], 7, IRON)
    b.box(at(0.88, 0.0, 0.55), at(0.88, 0.61, 0.55), 0.10, 0.12, WOOD, 3, 0.01)
    # The anvil, on a stump with a hoop round it. Its horn points the way the smith's left hand does.
    ax, az = -0.35, 0.95
    b.log(G(ax, 0, az), G(ax, 0.56, az), 0.29, 0.26, shade(WOOD, 0.9), 12, 0.12, 4)
    b.tube([G(ax + math.cos(q / 14 * math.tau) * 0.282, 0.44, az + math.sin(q / 14 * math.tau) * 0.282) for q in range(15)], [0.016] * 15, 5, IRON)
    b.box(G(ax - 0.17, 0.60, az), G(ax + 0.17, 0.60, az), 0.26, 0.08, IRON, 2, 0.004)
    b.box(G(ax, 0.63, az), G(ax, 0.80, az), 0.20, 0.13, IRON, 2, 0.004)
    b.box(G(ax - 0.20, 0.865, az), G(ax + 0.24, 0.865, az), 0.17, 0.15, mix(IRON, steel, 0.4), 3, 0.004)
    b.box(G(ax - 0.19, 0.943, az), G(ax + 0.23, 0.943, az), 0.15, 0.014, steel, 2)
    b.tube([G(ax - 0.19, 0.875, az), G(ax - 0.30, 0.895, az), G(ax - 0.42, 0.925, az)], [0.066, 0.046, 0.008], 9, mix(IRON, steel, 0.4))
    b.occlude(floor=0.40, reach=1.0)
    b.export(OUT, "forge")


def flask():
    """What the Thirsty Flask has besides glass, which the game draws (src/client/scene/Flask.tsx): a foot, straps, and its stopper hung on a chain."""
    leather, pewter = of("cloth", (0.110, 0.056, 0.030)), of("metal", (0.120, 0.118, 0.112))
    circle = lambda r, y, n=24: [G(math.cos(q / n * math.tau) * r, y, math.sin(q / n * math.tau) * r) for q in range(n + 1)]
    for name, metal in (("flask", None), ("flask_dark", of("metal", (0.036, 0.046, 0.082)))):
        b, rnd = Builder(), random.Random(5)
        trim = metal or pewter
        b.tube([G(0, 0, 0), G(0, 0.010, 0), G(0, 0.018, 0)], [0.064, 0.070, 0.058], 20, trim)
        b.tube(circle(0.116, 0.074), [0.0060] * 25, 6, leather)
        for k in range(4):
            a = k * math.tau / 4 + 0.5
            b.tube([G(math.cos(a) * r, y, math.sin(a) * r) for r, y in ((0.070, 0.012), (0.109, 0.040), (0.118, 0.075), (0.104, 0.113), (0.070, 0.144), (0.040, 0.168))], [0.0046] * 6, 5, leather)
        for y in (0.166, 0.176):
            b.tube(circle(0.038, y, 16), [0.0055] * 17, 6, leather)
        b.tube(circle(0.050, 0.250), [0.0046] * 25, 6, trim)
        # The stopper hangs down its side
        links = [G(0.036, 0.170, 0.016), G(0.070, 0.176, 0.030), G(0.106, 0.150, 0.046), G(0.122, 0.118, 0.053)]
        b.tube(links, [0.0024] * 4, 4, trim)
        top = links[-1]
        if metal:
            b.tube([top, top - UP * 0.012, top - UP * 0.016, top - UP * 0.050], [0.010, 0.026, 0.019, 0.015], 12, metal)
        else:
            b.log(top, top - UP * 0.046, 0.022, 0.016, CUT, 10, 0.05, 1)
        b.export(OUT, name)
    # What it stands on in the camp: an iron ring on three legs, over a flat stone, with a tin to catch what it spills
    b, rnd = Builder(), random.Random(9)
    ball(b, G(0, 0.0, 0), 0.62, of("stone", (0.120, 0.112, 0.102)), rnd, 0.07, 0.12, 6, 22)
    b.tube(circle(0.37, 0.335, 28), [0.026] * 29, 8, IRON)
    b.tube(circle(0.30, 0.19, 28), [0.014] * 29, 6, IRON)
    for k in range(3):
        a = k * math.tau / 3 + math.pi / 2
        b.tube([G(math.cos(a) * r, y, math.sin(a) * r) for r, y in ((0.37, 0.36), (0.40, 0.25), (0.37, 0.14), (0.44, 0.05), (0.50, 0.035))], [0.026, 0.026, 0.024, 0.026, 0.034], 8, IRON)
    b.tube([G(0, 0.05, 0), G(0, 0.055, 0), G(0, 0.11, 0)], [0.17, 0.19, 0.21], 20, pewter)
    b.export(OUT, "flask_stand")


def ship(b, at):
    """A model of one that sails between the worlds."""
    def hull(u, v):
        t = u * 2 - 1
        a = v * math.pi
        wide = 0.17 * max(0, 1 - abs(t) ** 2.6) + 0.004
        return at + G(-math.cos(a) * wide, 0.10 * abs(t) ** 2 - math.sin(a) * 0.17 * (1 - 0.5 * abs(t) ** 3), t * 0.62)
    b.sheet(hull, 22, 12, WOOD, 0.5)
    b.sheet(lambda u, v: hull(1 - u, v) + UP * 0.006, 22, 12, SAWN, 0.4)
    for z in (-0.18, 0.22):
        b.tube([at + G(0, -0.10, z), at + G(0, 0.62, z)], [0.011, 0.007], 6, SAWN)
        def sail(u, v, z=z, back=1):
            return at + G((u - 0.5) * back * (0.46 - 0.12 * v), 0.16 + v * 0.40, z + 0.09 * math.sin(u * math.pi) * (1 - 0.4 * v))
        b.sheet(sail, 10, 8, CANVAS, 0.3)
        b.sheet(lambda u, v: sail(1 - u, v), 10, 8, CANVAS, 0.3)
    for s in (-1, 1):  # the wings
        def wing(u, v, flip=False):
            w = 1 - v if flip else v
            return at + G(s * (0.13 + 0.62 * u), 0.02 + 0.24 * u - 0.10 * u * u + 0.02 * math.sin(w * 14), -0.24 + w * (0.42 - 0.28 * u) + 0.16 * u)
        b.sheet(wing, 10, 12, CANVAS, 0.4)
        b.sheet(lambda u, v: wing(u, v, True), 10, 12, CANVAS, 0.4)
        for k in range(3):
            q = k / 2
            b.tube([at + G(s * (0.13 + 0.62 * u), 0.028 + 0.24 * u - 0.10 * u * u, -0.24 + q * (0.42 - 0.28 * u) + 0.16 * u) for u in (0, 0.5, 1)], [0.010, 0.008, 0.004], 5, WOOD)
    for z in (-0.4, 0.4):
        b.tube([at + G(0, 0.03, z), G(at.x, H - 0.05, -at.y + z * 0.4)], [0.003, 0.003], 3, ROPE)


noise.seed_set(1)
room()
noise.seed_set(1)
forge()
noise.seed_set(1)
flask()
noise.seed_set(1)
camp_jar()

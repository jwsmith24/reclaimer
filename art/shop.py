"""Builds the back room of the mage's shop, where a new game begins. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/shop.py

Writes public/models/shop/*.glb: the room, and apart from it what shines by itself, and the bottle he gives you. The gate in the room is the one at
camp (art/outpost.py), and src/client/scene/Shop.tsx puts it there. Points are in the room's own axes: the counter and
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

    # Against the wall across from the counter: a rack of tools for the job
    for y in (0.7, 1.6):
        b.box(G(X - 0.12, y, -3.4), G(X - 0.12, y, -0.6), 0.08, 0.10, WOOD, 5)
    for k in range(6):
        zz = -3.2 + k * 0.46
        b.log(G(X - 0.36, 0.05, zz), G(X - 0.17, 1.72, zz), 0.022, 0.019, SAWN, 6, 0.05, 2)
        if k % 2:
            b.box(G(X - 0.18, 1.66, zz - 0.26), G(X - 0.18, 1.66, zz + 0.26), 0.04, 0.05, IRON, 4)
        else:
            b.box(G(X - 0.18, 1.62, zz), G(X - 0.18, 1.62, zz + 0.20), 0.03, 0.17, IRON, 2, 0, 1.25)
    b.occlude(floor=0.40, reach=1.7)
    b.export(OUT, "room")
    glow.export(OUT, "glow")


def bottle():
    """A camp in a bottle, the size of a big apple. The glass is drawn by the game (src/client/scene/Bottle.tsx), which also lights the fire. Its foot is at the origin."""
    b, rnd = Builder(), random.Random(3)
    turf, cloth = (0.060, 0.090, 0.030), of("cloth", (0.300, 0.255, 0.180))
    ball(b, G(0, 0.062, 0), 0.098, turf, rnd, 0.24, 0.25, 6, 18)
    ball(b, G(0, 0.050, 0), 0.090, (0.075, 0.055, 0.038), rnd, 0.42, 0.15, 6, 16)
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
    # A chest, and two pines
    b.box(G(0.012, 0.090, -0.042), G(0.038, 0.090, -0.036), 0.016, 0.016, SAWN, 1)
    for x, z, h in ((0.056, -0.024, 0.070), (-0.068, 0.030, 0.052)):
        b.tube([G(x, 0.075, z), G(x, 0.090, z)], [0.004, 0.003], 5, WOOD)
        for k in range(3):
            b.tube([G(x, 0.084 + k * h * 0.26, z), G(x, 0.084 + k * h * 0.26 + h * 0.42, z)], [0.020 - 0.005 * k, 0.001], 8, (0.030, 0.062, 0.030))
    b.log(G(0, 0.232, 0), G(0, 0.282, 0), 0.026, 0.031, CUT, 12, 0.06, 2)
    for k in range(2):
        b.tube([G(math.cos(a) * 0.037, 0.224 + k * 0.007, math.sin(a) * 0.037) for a in [q / 16 * math.tau for q in range(17)]], [0.0042] * 17, 5, ROPE)
    b.export(OUT, "bottle")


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
bottle()
noise.seed_set(1)
flask()

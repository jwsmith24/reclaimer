"""Builds the goblins' lair: a cave off the side of the mine, and what stands in it. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/lair.py

Writes public/models/lair/*.glb. The cave follows the rooms in src/config/lair.json, so run this again
after moving a wall there. The rock is the mine's (art/mine.py).
"""
import json
import math
import random
import sys

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from crypt import BONE, ROOT, bone, face_out, skull
from kit import UP, Builder, compact, out_dir, shade
from mine import ROCK, G, facets, hewn, rock_of, trodden

OUT = out_dir("lair")
CFG = json.load(open("src/config/lair.json"))["interior"]


def save(b, name):
    b.occlude(floor=0.3)
    b.export(OUT, name)


def heap(b, rnd, x, z, r, n=26):
    """Rock that has come down, biggest in the middle."""
    for k in range(n):
        a, d = rnd.uniform(0, math.tau), r * rnd.random() ** 0.8
        s = (0.42 - 0.24 * d / r) * rnd.uniform(0.6, 1.25) * min(1.25, r)
        y = max(0, (1 - d / r)) * r * 0.5 * rnd.random()
        b.block(G(x + math.cos(a) * d, y + s * 0.3, z + math.sin(a) * d), (s * 1.9, s * 1.5, s * 1.25), shade(ROCK, rnd.uniform(0.8, 1.2)), rnd, rnd.uniform(0, 3), 0.24)


def leavings(b, rnd, x, z, r):
    """What goblins throw in a corner once there is nothing left to chew."""
    for _ in range(22):
        a, d = rnd.uniform(0, math.tau), r * rnd.random() ** 0.6
        p = G(x + math.cos(a) * d, 0.04 + 0.2 * (1 - d / r) * rnd.random(), z + math.sin(a) * d)
        bone(b, p, p + G(rnd.uniform(-0.3, 0.3), rnd.uniform(-0.01, 0.08), rnd.uniform(-0.3, 0.3)), rnd.uniform(0.012, 0.022), shade(BONE, rnd.uniform(0.5, 0.85)))
    for _ in range(2):
        skull(b, G(x + rnd.uniform(-0.3, 0.3), 0.16, z + rnd.uniform(-0.3, 0.3)), rnd.uniform(0, 6), rnd.uniform(0, 0.8), 0.95, shade(BONE, 0.75))


def interior():
    b = Builder()
    rnd = random.Random(20)
    ox = CFG["entry"]["x"]
    R = [(r["minX"] - ox, r["maxX"] - ox, r["minZ"], r["maxZ"]) for r in CFG["rooms"]]
    foot = R[0][2]
    R[0] = (*R[0][:2], foot - 1.7, R[0][3])  # up toward the mine
    far = lambda x, z: min(math.hypot(max(a - x, 0, x - c), max(p - z, 0, z - q)) for a, c, p, q in R)
    field = lambda x, z: far(x, z) - 0.60 - 0.24 * noise.noise(V((x * 0.55, z * 0.55, 14)))
    box = (min(r[0] for r in R) - 3, max(r[1] for r in R) + 3, foot - 5, max(r[3] for r in R) + 3)
    rock = rock_of(rnd)
    walls = hewn(b, field, box, rock, 3.9)
    # A slope of packed earth, where whoever dug this came in
    climb = lambda x, z: 1.62 * min(1, max(0, foot - 0.25 - z) / 1.7) ** 1.2
    trodden(b, far, box, rise=climb)
    for k in range(5):  # with stones set in it to climb by
        z = foot - 0.35 - k * 0.32
        b.block(G(rnd.uniform(-0.35, 0.35), climb(0, z) + 0.02, z), (rnd.uniform(1.0, 1.5), 0.36, 0.16), ROCK, rnd, rnd.uniform(-0.12, 0.12), 0.14)
    for r in CFG["rubble"]:
        {"slide": heap, "rocks": heap, "bones": leavings}[r["look"]](b, rnd, r["x"] - ox, r["z"], r["r"])
    for _ in range(420):  # gravel
        a, c, p, q = rnd.choice(R[1:])
        r = rnd.uniform(0.02, 0.065)
        b.block(G(rnd.uniform(a - 0.4, c + 0.4), r * 0.4, rnd.uniform(p - 0.3, q + 0.4)), (r * 2.2, r * 1.8, r * 1.3), ROCK, rnd, rnd.uniform(0, 3), 0.22)
    for loop in walls:
        for x, z in loop:
            if z < foot:
                continue
            if rnd.random() < 0.34:
                r = rnd.uniform(0.12, 0.40)
                b.block(G(x + rnd.uniform(-0.1, 0.1), r * 0.25, z + rnd.uniform(-0.1, 0.1)), (r * 1.9, r * 1.5, r * 1.2), shade(ROCK, 0.9), rnd, rnd.uniform(0, 3), 0.24)
            if rnd.random() < 0.10:  # roots that have found their way down
                a = math.atan2(-z + 30, -x)
                inn = lambda d: G(x + math.cos(a) * d, 0, z + math.sin(a) * d)
                pts = [inn(0.35 + 0.05 * i + rnd.uniform(-0.07, 0.07)) + UP * (3.3 - 0.5 * i) for i in range(rnd.randrange(3, 6))]
                b.tube(pts, [0.05 * (1 - 0.15 * i) for i in range(len(pts))], 5, ROOT, 0.35)
    b.occlude(floor=0.25, ground=False, reach=1.6)
    face_out(b)
    b.export(OUT, "interior")
    compact(f"{OUT}/interior.glb")


def drawn(b, rings, seed, rnd):
    """Rough rock through rings of points."""
    n = len(rings[0])
    P = []
    for r in rings:
        mid = sum(r, V((0, 0, 0))) / n
        P += [p + (p - mid) * (0.55 * noise.noise(p * 1.7 + V((seed, 0, 0))) + 0.30 * noise.noise(p * 4.1 + V((0, seed, 0)))) for p in r]
    F = []
    for i in range(len(rings) - 1):
        for k in range(n):
            a, c = i * n + k, i * n + (k + 1) % n
            F += [(a, c, c + n), (a, c + n, a + n)] if (i + k) % 2 else [(a, c, a + n), (c, c + n, a + n)]
    mid = [sum(P[i * n:(i + 1) * n], V((0, 0, 0))) / n for i in range(len(rings))]
    out = sum(((P[f[1]] - P[f[0]]).cross(P[f[2]] - P[f[0]])).dot(P[f[0]] - mid[f[0] // n]) for f in F)
    facets(b, P, F if out > 0 else [f[::-1] for f in F], rock_of(rnd))


def column(name="column", whole=True):
    """Where what dripped from the roof and what grew up under it have met, or not quite."""
    b = Builder()
    rnd = random.Random(31 if whole else 33)
    top = 3.9 if whole else 1.55
    wide = (lambda t: 0.33 + 0.42 * abs(2 * t - 0.9) ** 2.2) if whole else (lambda t: 0.62 * (1 - t) ** 0.75 + 0.03)
    m, n = (13, 11) if whole else (7, 10)
    ring = lambda t: [G(math.cos(k / n * math.tau) * wide(t) + 0.10 * math.sin(t * 5), top * t - 0.1, math.sin(k / n * math.tau) * wide(t)) for k in range(n)]
    drawn(b, [ring(i / m) for i in range(m + 1)], 3 if whole else 8, rnd)
    for k in range(5):  # smaller ones round its foot
        a, d, h = k * 1.3 + rnd.uniform(-0.3, 0.3), rnd.uniform(0.52, 0.72), rnd.uniform(0.18, 0.55)
        o = G(math.cos(a) * d, -0.05, math.sin(a) * d)
        drawn(b, [[o + G(math.cos(j / 6 * math.tau) * r, h * t, math.sin(j / 6 * math.tau) * r) for j in range(6)] for t, r in ((0, 0.17), (0.5, 0.10), (1, 0.01))], k, rnd)
    save(b, name)


def stump():
    column("stump", False)


def mouths():
    """The narrow places between one room and the next, apart from the walls so that they can fade out of the way."""
    for name, w, seed in (("mouth_wide", 1.6, 5), ("mouth", 1.2, 12)):
        b = Builder()
        rnd = random.Random(seed)
        r = w + 0.55
        # Up one side, over, and down the other
        path = [(-r - 0.12, -0.15), (-r - 0.05, 0.6), (-r, 1.3), (-r + 0.06, 2.0), (-r * 0.82, 2.65), (-r * 0.45, 3.08), (0, 3.2), (r * 0.45, 3.05), (r * 0.80, 2.6), (r, 1.95), (r + 0.02, 1.25), (r + 0.08, 0.55), (r + 0.16, -0.15)]
        rings = []
        for i, (x, y) in enumerate(path):
            (u, v), (p, q) = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
            L = math.hypot(p - u, q - v)
            side = G(-(q - v) / L, (p - u) / L, 0)
            thick = 0.36 + 0.14 * abs(i - 6) / 6
            rings.append([G(x, y, 0) + side * math.cos(k / 9 * math.tau) * thick + G(0, 0, 1) * math.sin(k / 9 * math.tau) * thick * 1.15 for k in range(9)])
        drawn(b, rings, seed, rnd)
        for s in (-1, 1):
            for k in range(4):
                h = rnd.uniform(0.12, 0.3)
                b.block(G(s * (r + rnd.uniform(-0.25, 0.3)), h * 0.3, rnd.uniform(-0.6, 0.6)), (h * 1.9, h * 1.5, h * 1.3), ROCK, rnd, rnd.uniform(0, 3), 0.24)
        save(b, name)


def altar():
    """Slabs the goblins have dragged together in front of the seam, and the best of what they had to put on it."""
    b = Builder()
    rnd = random.Random(14)
    for x, z, w, d, h in ((-0.42, -0.85, 0.85, 1.0, 0.78), (0.40, -0.80, 0.9, 1.1, 0.72), (-0.38, 0.35, 0.95, 1.2, 0.76), (0.44, 0.40, 0.8, 1.0, 0.80), (0.0, 1.05, 1.35, 0.7, 0.70)):
        b.block(G(x, h / 2 - 0.03, z), (w, d, h), shade(ROCK, rnd.uniform(0.85, 1.1)), rnd, rnd.uniform(-0.15, 0.15), 0.14)
    b.block(G(0.02, 0.92, -0.05), (1.75, 2.75, 0.30), shade(ROCK, 1.25), rnd, 0.05, 0.10)
    for x, z, yaw in ((-0.55, 0.9, 0.3), (0.0, 1.05, -0.1), (0.52, 0.85, -0.4), (-0.3, -0.9, 2.6)):
        skull(b, G(x, 1.20, z), yaw, 0.0, 1.0, shade(BONE, rnd.uniform(0.7, 1.0)))
    for _ in range(14):
        p = G(rnd.uniform(-0.6, 0.6), 1.10, rnd.uniform(-0.9, 0.6))
        bone(b, p, p + G(rnd.uniform(-0.3, 0.3), 0.02, rnd.uniform(-0.3, 0.3)), 0.017, shade(BONE, rnd.uniform(0.6, 0.9)))
    for s in (-1, 1):  # ribs of something big, stood up on either side
        for k in range(4):
            z = -1.15 + k * 0.72
            b.tube([G(s * 0.98, -0.05, z), G(s * 1.16, 0.75, z), G(s * 1.05, 1.45, z + 0.05), G(s * 0.66, 1.88, z + 0.08)], [0.055, 0.050, 0.038, 0.012], 7, shade(BONE, rnd.uniform(0.7, 0.95)))
    save(b, "altar")


noise.seed_set(1)
if __name__ == "__main__":
    for make in (interior, column, stump, mouths, altar):
        if not sys.argv[1:] or make.__name__ in sys.argv[1:]:
            make()

"""Builds the Morvane crypt, above and below ground, and what its visitors left behind. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/crypt.py

Writes public/models/crypt/*.glb. The rooms come from src/config/crypt.json, so run this again
after moving a wall there. Same rules as the outpost: meters, vertex colors, seeded.
"""
import json
import math
import random

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from kit import MOSS, UP, Builder, boulder, compact, mix, out_dir, shade

OUT = out_dir("crypt")
CFG = json.load(open("src/config/crypt.json"))

STONE = (0.150, 0.150, 0.146)
PALE = (0.225, 0.218, 0.200)
BLACK = (0.006, 0.006, 0.007)
WOOD, DARK_WOOD = (0.150, 0.112, 0.078), (0.080, 0.058, 0.040)
IRON, RUST = (0.060, 0.056, 0.052), (0.130, 0.058, 0.030)
BONE = (0.400, 0.360, 0.270)
LEATHER = (0.090, 0.058, 0.036)
CANVAS = (0.200, 0.172, 0.122)
PAPER = (0.520, 0.470, 0.350)
WINE = (0.110, 0.030, 0.030)
GREEN = (0.045, 0.062, 0.038)
BLUE = (0.040, 0.055, 0.085)
CHAR = (0.016, 0.015, 0.014)
GOLD = (0.420, 0.260, 0.070)
DIRT = (0.046, 0.041, 0.035)
ROOT = (0.085, 0.066, 0.048)
WEB = (0.300, 0.300, 0.290)


def G(x, y, z):
    return V((x, -z, y))


def save(b, name, floor=0.42, **ao):
    b.occlude(floor=floor, **ao)
    b.export(OUT, name)


def lump(b, c, sx, sy, sz, color, rnd, rough=0.2, rings=5, sides=8):
    """A soft round shape. Sizes are half widths: across, up, and deep."""
    P, C, N = [], [], []
    off = V((rnd.uniform(0, 50), 0, 0))
    for i in range(rings + 1):
        th = math.pi * i / rings
        for k in range(sides):
            a = k / sides * math.tau
            d = V((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
            P.append(c + V((d.x * sx, d.y * sz, d.z * sy)) * (1 + rough * noise.noise(d * 1.6 + off)))
            C.append(shade(color, 0.9 + 0.5 * noise.noise(d * 3 + off)))
            N.append(V((d.x / sx, d.y / sz, d.z / sy)))
    F = [(i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides) for i in range(rings) for k in range(sides)]
    b.add(P, C, N, F)


def bone(b, p, q, r=0.022, color=BONE):
    b.tube([p, p.lerp(q, 0.12), p.lerp(q, 0.5), p.lerp(q, 0.88), q], [r * 1.5, r * 0.9, r * 0.75, r * 0.9, r * 1.5], 6, color)


def skull(b, c, yaw=0.0, tilt=0.0, k=1.0, color=BONE):
    """Facing +front at yaw 0. `tilt` tips it forward."""
    rnd = random.Random(3)
    s = Builder()
    lump(s, G(0, 0.02, -0.01), 0.078, 0.088, 0.100, color, rnd, 0.05, 8, 12)
    lump(s, G(0, -0.055, 0.045), 0.050, 0.045, 0.048, color, rnd, 0.05, 6, 9)
    lump(s, G(0, -0.105, 0.040), 0.044, 0.018, 0.048, shade(color, 0.85), rnd, 0.05, 5, 9)
    for x in (-1, 1):
        lump(s, G(x * 0.033, -0.005, 0.080), 0.021, 0.019, 0.016, BLACK, rnd, 0, 5, 8)
    lump(s, G(0, -0.040, 0.092), 0.010, 0.014, 0.008, BLACK, rnd, 0, 4, 6)
    for i in range(7):
        s.box(G(-0.027 + i * 0.009, -0.088, 0.084), G(-0.027 + i * 0.009, -0.070, 0.088), 0.007, 0.006, shade(color, 1.2), 1)
    cy, sy, ct, st = math.cos(yaw), math.sin(yaw), math.cos(tilt), math.sin(tilt)

    def turn(v):
        x, y, z = v.x, v.z, -v.y
        y, z = y * ct - z * st, y * st + z * ct
        return G(x * cy + z * sy, y, z * cy - x * sy)

    b.add([c + turn(p) * k for p in s.v], s.c, [turn(n) for n in s.n], s.f)


def strip(b, pts, width, color, across, sag=0.0, fray=0.0, rnd=None):
    """Cloth laid along points, `across` pointing over its width."""
    def fn(u, v):
        i = min(len(pts) - 2, int(v * (len(pts) - 1)))
        p = pts[i].lerp(pts[i + 1], v * (len(pts) - 1) - i)
        q = p + across * (u - 0.5) * width
        return q + UP * (0.02 * noise.noise(q * 7) - sag * 4 * (u - 0.5) ** 2) + across * (fray * noise.noise(V((v * 9, u * 2, 1))))
    first = len(b.n)
    b.sheet(fn, 6, max(6, len(pts) * 3), color, 0.7)
    for i in range(first, len(b.n)):  # lit from above, even lying flat on the ground
        n = b.n[i]
        b.n[i] = -n if n.dot(UP) < 0 else n


def slab(b, x0, x1, y0, y1, z0, z1, color, rnd, chip=0.02, moss=0.0):
    b.block(G((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, z1 - z0, y1 - y0), color, rnd, wear=chip, moss=moss)


def damp_at(p, seed=0.0):
    """Where moss has taken hold: 0 on bare stone, 1 in the thick of it."""
    q = p + V((seed, 0, 0))
    return max(0.0, min(1.0, 0.42 + 1.1 * noise.noise(q * 0.45) + 0.55 * noise.noise(q * 2.1)))


def weathered(p, tone, wet, seed=0.0):
    """Old stone at a point: blotched, stained dark in places, spotted with lichen, and green where it is `wet`."""
    c = shade(tone, 0.92 + 0.55 * noise.noise(p * 2.7) + 0.35 * noise.noise(p * 9))
    c = mix(c, (0.040, 0.037, 0.030), max(0, noise.noise(p * 1.3 + V((9, 4, 0)))) * 0.9)
    if noise.noise(p * 6 + V((0, 0, 7))) > 0.42:
        c = mix(c, (0.190, 0.195, 0.140), 0.45)
    return mix(c, shade(MOSS, 1.1 + 0.7 * noise.noise(p * 8)), min(0.92, wet * damp_at(p, seed)))


def cushion(b, c, r, rnd, h=0.035):
    """A low pad of moss."""
    k, off = 11, rnd.uniform(0, 40)
    ring = lambda q, y: [c + G(math.cos(a) * q * w, y, math.sin(a) * q * w) for a, w in ((i / k * math.tau, 1 + 0.55 * noise.noise(V((math.cos(i / k * math.tau), math.sin(i / k * math.tau), off)))) for i in range(k))]
    P = [c + UP * h] + ring(r * 0.6, h * 0.85) + ring(r, -0.02)
    tone = shade(MOSS, rnd.uniform(0.85, 1.5))
    N = [UP] + [UP + (p - c) * 1.2 for p in P[1:k + 1]] + [UP * 0.5 + (p - c).normalized() for p in P[k + 1:]]
    F = [(0, 1 + i, 1 + (i + 1) % k) for i in range(k)] + [(1 + i, 1 + k + i, 1 + k + (i + 1) % k, 1 + (i + 1) % k) for i in range(k)]
    b.add(P, [shade(tone, 1.0 + 0.8 * noise.noise(p * 11)) for p in P], N, F)


def flag(b, rnd, corners, tone, cracks=0, wet=1.0, seed=0.0, thick=0.09):
    """A worn paving stone: ragged edges, lost corners, and cracks that have let the pieces settle apart."""
    rim = []
    mid = sum(corners, V()) / 4
    for i in range(4):
        p, q = corners[i], corners[(i + 1) % 4]
        knocked = rnd.uniform(0.12, 0.3) if rnd.random() < 0.3 else 0.03
        rim.append(p.lerp(corners[i - 1], knocked * rnd.uniform(0.6, 1)))
        for t in (knocked, rnd.uniform(0.42, 0.6)):
            rim.append(p.lerp(q, t).lerp(mid, rnd.uniform(0, 0.055)))
    pieces = [rim]
    for _ in range(cracks):
        big = max(pieces, key=lambda s: sum((s[i] - s[i - 1]).length for i in range(len(s))))
        n = len(big)
        i = rnd.randrange(n)
        j = (i + n // 2 + rnd.choice((-1, 0, 1))) % n
        i, j = min(i, j), max(i, j)
        if j - i < 2 or n - (j - i) < 2:
            continue
        a, z = big[i], big[j]
        side = (z - a).cross(UP) * 0.16
        path = [a.lerp(z, t) + side * rnd.uniform(-1, 1) for t in (0.28, 0.55, 0.8)]
        pieces.remove(big)
        pieces += [big[i:j + 1] + path[::-1], big[j:] + big[:i + 1] + path]
    for s in pieces:
        if len(pieces) > 2 and rnd.random() < 0.10:
            continue  # kicked away long ago
        c = sum(s, V()) / len(s)
        tilt = V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)) * (0.035 if len(pieces) > 1 else 0.012)
        drop = rnd.uniform(0, 0.03) if len(pieces) > 1 else 0
        k, t = len(s), shade(tone, rnd.uniform(0.88, 1.12))
        place = lambda p, y: p + UP * (y - drop + (p - c).dot(tilt))
        gap = lambda p, by: p + (c - p).normalized() * by
        worn = UP * -0.010  # hollowed by feet
        P = [place(c, 0) + worn] + [place(gap(p, 0.035), 0) for p in s] + [place(gap(p, 0.011), -0.022) for p in s] + [place(gap(p, 0.011), -thick) for p in s]
        up = [UP + V((noise.noise(p * 3.1), noise.noise(p * 3.1 + V((5, 0, 0))), 0)) * 0.35 for p in P]
        for i in range(k):
            out = (s[i] - c).normalized()
            up[1 + k + i], up[1 + 2 * k + i] = UP * 0.8 + out * 0.8, out
        # Green creeps in from the joints
        near = [0.5] + [1.0] * k + [1.35] * k
        C = [weathered(p, t, wet * w, seed) for p, w in zip(P, near)] + [shade(t, 0.35)] * k
        ring = lambda o, i: 1 + o * k + i % k
        F = [(0, ring(0, i), ring(0, i + 1)) for i in range(k)]
        F += [(ring(o, i), ring(o + 1, i), ring(o + 1, i + 1), ring(o, i + 1)) for o in (0, 1) for i in range(k)]
        if (P[ring(0, 0)] - P[0]).cross(P[ring(0, 1)] - P[0]).z < 0:
            F = [f[::-1] for f in F]
        b.add(P, C, up, F)


def worn(b, c, size, color, rnd, yaw=0.0, wet=1.0, tilt=0.0, n=4):
    """A fallen block with its edges gone, pitted and split, and moss over the top."""
    X = V((math.cos(yaw), math.sin(yaw), tilt)).normalized()
    Y = UP.cross(X).normalized()
    Z = X.cross(Y)
    off = V((rnd.uniform(0, 60), 0, 0))
    split, at = V((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 0.5))).normalized(), rnd.uniform(-0.3, 0.3)
    bite = V((rnd.choice((-1, 1)), rnd.choice((-1, 1)), 1)).normalized()
    small = min(size)

    def put(q):  # q on the unit cube
        d = q.lerp(q.normalized() * 1.25, 0.24) if q.length > 1.25 else q.copy()
        d -= bite * max(0, d.dot(bite) - 1.22 - 0.25 * noise.noise(q * 1.7 + off))
        d *= 1 + 0.16 * noise.noise(q * 1.5 + off) + 0.07 * noise.noise(q * 4.5 + off)
        crack = abs(q.dot(split) - at + 0.22 * noise.noise(q * 2.2 + off))
        d *= 1 - 0.13 * max(0, 1 - crack / 0.14)
        return c + X * d.x * size[0] / 2 + Y * d.y * size[1] / 2 + Z * d.z * size[2] / 2, crack
    for axis in range(3):
        for s in (-1, 1):
            for i in range(n):
                for j in range(n):
                    quad = []
                    for u, v in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        q = [0, 0, 0]
                        q[axis], q[(axis + 1) % 3], q[(axis + 2) % 3] = s, 2 * u / n - 1, 2 * v / n - 1
                        quad.append(put(V(q)))
                    P = [p for p, _ in quad][::s]
                    m = (P[2] - P[0]).cross(P[3] - P[1]).normalized()
                    m = m if m.length else UP
                    if m.z < -0.5:
                        continue
                    deep = min(k for _, k in quad)
                    green = wet * max(0, 0.25 + m.z)
                    b.add(P, [shade(weathered(p, color, green, off.x), 0.35 if deep < 0.05 else 1) for p in P], [m] * 4, [(0, 1, 2, 3)])
    if size[0] > 0.4 and wet:
        for _ in range(2):
            p = c + X * rnd.uniform(-0.3, 0.3) * size[0] + Y * rnd.uniform(-0.3, 0.3) * size[1] + Z * size[2] * 0.47
            cushion(b, p, small * rnd.uniform(0.18, 0.34), rnd, 0.03)


def ashlar(b, rnd, a, z, y0, y1, out, color, course=0.42, length=0.8, gap=0.018, depth=0.05, top=None, moss=0.0, gone=0.0, broken=None):
    """A face of cut stone from a to z (ground points), looking along `out`. Only the side you see is built.
    `broken` gives how high the wall still stands at a point along it."""
    along = z - a
    L = along.length
    along = along.normalized()
    y = y0
    if top:  # a gable
        back = [a + UP * y0, z + UP * y0, a.lerp(z, 0.5) + UP * y1]
    else:
        back = [a + UP * y0, z + UP * y0, z + UP * y1, a + UP * y1]
    if broken:
        n = max(1, round(L / 0.3))
        for i in range(n):
            s, t = a + along * L * i / n - out * depth, a + along * L * (i + 1) / n - out * depth
            b.add([s, t, t + UP * (broken(t) - 0.15), s + UP * (broken(s) - 0.15)], [shade(DIRT, 0.35)] * 4, [out] * 4, [(0, 1, 2, 3)])
    else:
        b.add([p - out * depth for p in back], [shade(color, 0.22)] * len(back), [out] * len(back), [tuple(range(len(back)))])
    while y < y1 - 0.02:
        h = min(course * rnd.uniform(0.9, 1.1), y1 - y)
        if y1 - y - h < 0.12:
            h = y1 - y
        x = -length * rnd.uniform(0.1, 0.9)
        while x < L:
            w = length * rnd.uniform(0.7, 1.35)
            lo, hi = max(0, x), min(L, x + w)
            x += w
            if hi - lo < 0.06 or top and y + h / 2 > top((lo + hi) / 2):
                continue
            mid = a + along * (lo + hi) / 2 + UP * y
            if broken and y + h * 0.6 > broken(mid):
                continue
            if gone and noise.noise(mid * 0.85 + V((2, 7, 0))) > 0.5 - gone:
                continue  # fallen out
            d = rnd.uniform(-0.02, 0.025) if not broken else rnd.uniform(-0.035, 0.035) + max(0, noise.noise(mid * 0.5 + V((0, 9, 4)))) * 0.12
            corner = lambda s, t, k: a + along * s + UP * t + out * (k + rnd.uniform(-0.006, 0.006))
            bev = 0.022
            front = [corner(lo + gap + bev, y + gap + bev, d), corner(hi - gap - bev, y + gap + bev, d), corner(hi - gap - bev, y + h - gap - bev, d), corner(lo + gap + bev, y + h - gap - bev, d)]
            back = [corner(lo + gap, y + gap, d - 0.045), corner(hi - gap, y + gap, d - 0.045), corner(hi - gap, y + h - gap, d - 0.045), corner(lo + gap, y + h - gap, d - 0.045)]
            tone = shade(color, rnd.uniform(0.72, 1.2))
            damp = max(0, noise.noise((front[0] + front[2]) * 0.45)) * moss
            tone = mix(tone, MOSS, min(0.7, damp + max(0, 0.5 - y) * moss))
            C = [shade(tone, rnd.uniform(0.9, 1.1)) for _ in range(4)]
            b.add(front, C, [out] * 4, [(0, 1, 2, 3)])
            for i in range(4):
                j = (i + 1) % 4
                b.add([back[i], back[j], front[j], front[i]], [shade(tone, 0.6)] * 2 + [shade(tone, 1.05)] * 2, [out] * 4, [(0, 1, 2, 3)])
            if broken and (y + h > y1 - 0.05 or y + h * 1.5 > broken(mid)):  # nothing on top of it any more
                b.add([front[3], front[2], front[2] - out * 0.16, front[3] - out * 0.16], [shade(tone, 1.1)] * 2 + [shade(tone, 0.5)] * 2, [UP] * 4, [(0, 1, 2, 3)])
        y += h


def face_out(b):
    """Winds every face to agree with its normals, for models drawn from one side only."""
    for k, f in enumerate(b.f):
        p = [b.v[i] for i in f]
        if (p[1] - p[0]).cross(p[2] - p[0]).dot(sum((b.n[i] for i in f), V((0, 0, 0)))) < 0:
            b.f[k] = f[::-1]


def stag(b, c, k=1.0, color=PALE):
    """The Morvane arms: a stag's head on a shield."""
    P = [c + G(x * k, y * k, 0) for x, y in ((-0.26, 0.32), (0.26, 0.32), (0.26, 0.0), (0.14, -0.24), (0, -0.36), (-0.14, -0.24), (-0.26, 0.0))]
    f = G(0, 0, 1)
    b.add([p + f * 0.05 * k for p in P], [shade(color, 0.7)] * 7, [f] * 7, [tuple(range(7))])
    for i in range(7):
        q = P[i], P[(i + 1) % 7]
        b.tube([q[0] + f * 0.05 * k, q[1] + f * 0.05 * k], [0.028 * k] * 2, 5, color)
    at = lambda x, y, z=0.07: c + G(x * k, y * k, z * k)
    b.tube([at(0, 0.05), at(0, -0.06), at(0, -0.20)], [0.075 * k, 0.062 * k, 0.034 * k], 8, shade(color, 1.25))
    for s in (-1, 1):
        b.tube([at(s * 0.04, 0.08), at(s * 0.11, 0.15), at(s * 0.16, 0.27)], [0.018 * k, 0.015 * k, 0.006 * k], 5, shade(color, 1.25))
        b.tube([at(s * 0.10, 0.14), at(s * 0.17, 0.15)], [0.013 * k, 0.005 * k], 5, shade(color, 1.25))
        b.tube([at(s * 0.13, 0.20), at(s * 0.09, 0.27)], [0.012 * k, 0.005 * k], 5, shade(color, 1.25))
        b.tube([at(s * 0.06, 0.04), at(s * 0.12, 0.03)], [0.020 * k, 0.008 * k], 5, shade(color, 1.1))


# --------------------------------------------------------------------------
# Above ground


# Roof slabs that have fallen in: side, row from the eave, place from the back.
LOST = {(1, 0, 5), (1, 1, 5), (1, 2, 5), (1, 3, 5), (1, 1, 4), (1, 2, 4), (1, 3, 4), (-1, 3, 5), (-1, 0, 2), (1, 0, 3)}


def crypt():
    """The mausoleum. Its door is at the front (it faces east in the game)."""
    b = Builder()
    rnd = random.Random(12)
    hw, hd, H = 3.2, 3.6, 3.3
    # A stepped plinth
    for y, grow in ((0.0, 0.55), (0.18, 0.32)):
        for s in (-1, 1):
            for i in range(9):
                z0 = -hd - grow + (2 * hd + 2 * grow) * i / 9
                slab(b, s * (hw + grow) - 0.35, s * (hw + grow) + 0.35 - 0.35 * (s > 0) + 0.0, y - 0.25, y + 0.18, z0, z0 + (2 * hd + 2 * grow) / 9 * 0.98, STONE, rnd, 0.03, 0.5)
        for i in range(8):
            x0 = -hw - grow + (2 * hw + 2 * grow) * i / 8
            for z in (-hd - grow, hd + grow):
                slab(b, x0, x0 + (2 * hw + 2 * grow) / 8 * 0.98, y - 0.25, y + 0.18, z - 0.35, z + 0.35, STONE, rnd, 0.03, 0.5)
    door = 0.95
    walls = [
        (G(hw, 0, hd), G(hw, 0, -hd), G(1, 0, 0)), (G(-hw, 0, -hd), G(-hw, 0, hd), G(-1, 0, 0)), (G(hw, 0, -hd), G(-hw, 0, -hd), G(0, 0, -1)),
        (G(-hw, 0, hd), G(-door, 0, hd), G(0, 0, 1)), (G(door, 0, hd), G(hw, 0, hd), G(0, 0, 1)),
    ]
    for a, z, out in walls:
        ashlar(b, rnd, a, z, 0.3, H, out, STONE, 0.46, 0.95, moss=1.0, gone=0.22)
    ashlar(b, rnd, G(-door, 0, hd), G(door, 0, hd), 2.45, H, G(0, 0, 1), STONE, 0.42, 0.7, moss=0.6, gone=0.1)
    # Buttresses, and columns by the door
    for x, z in ((hw, hd), (-hw, hd), (hw, -hd), (-hw, -hd), (hw, 0), (-hw, 0)):
        for i in range(6):
            t = 0.30 - 0.02 * i
            slab(b, x - t, x + t, 0.2 + i * 0.52, 0.2 + (i + 1) * 0.51, z - t, z + t, shade(STONE, 1.05), rnd, 0.03, 0.4 if i == 5 else 0)
    for s in (-1, 1):
        if s > 0:
            b.log(G(1.28, 0.3, hd + 0.32), G(1.33, 2.52, hd + 0.34), 0.20, 0.17, PALE, 10, 0.05, 5, PALE, moss_to=2.4)
        else:  # snapped, with its drums where they rolled
            b.log(G(-1.28, 0.3, hd + 0.32), G(-1.31, 1.22, hd + 0.34), 0.20, 0.19, PALE, 10, 0.12, 3, PALE, moss_to=2)
            b.log(G(-2.5, 0.20, hd + 1.35), G(-1.75, 0.16, hd + 2.15), 0.19, 0.18, PALE, 10, 0.12, 3, PALE, moss_to=1)
            b.log(G(-2.9, 0.12, hd + 2.5), G(-2.55, 0.13, hd + 2.75), 0.18, 0.17, PALE, 10, 0.15, 2, PALE, moss_to=1)
        slab(b, s * 1.28 - 0.27, s * 1.28 + 0.27, 0.25, 0.48, hd + 0.05, hd + 0.59, PALE, rnd, 0.02)
        if s > 0:
            slab(b, 1.04, 1.60, 2.48, 2.68, hd + 0.05, hd + 0.61, PALE, rnd, 0.03)
        # Jambs, then a door of old oak, half off
        slab(b, s * door - 0.12, s * door + 0.12, 0.3, 2.45, hd - 0.15, hd + 0.12, PALE, rnd, 0.02)
    # The lintel has cracked across and sagged where the column went
    b.box(G(1.68, 2.86, hd + 0.28), G(-0.35, 2.80, hd + 0.26), 0.74, 0.32, PALE, 4, 0.04)
    b.box(G(-0.40, 2.76, hd + 0.24), G(-1.62, 2.38, hd + 0.18), 0.70, 0.31, PALE, 3, 0.05)
    b.add([G(-door, 0.3, hd - 0.25), G(door, 0.3, hd - 0.25), G(door, 2.5, hd - 0.25), G(-door, 2.5, hd - 0.25)], [BLACK] * 4, [G(0, 0, 1)] * 4, [(0, 1, 2, 3)])
    for s, swing in ((-1, 0.12), (1, 0.75)):
        c, q = math.cos(swing), math.sin(swing)
        for i in range(4):
            r = 0.10 + i * 0.205
            p = G(s * (0.84 - r * c), 0.34, hd - 0.12 + (r * q if s > 0 else -r * q * 0.3))
            b.box(p, p + UP * 2.06, 0.195, 0.06, shade(DARK_WOOD, rnd.uniform(0.8, 1.25)), 4, 0.008)
        for y in (0.75, 1.9):
            p = lambda r: G(s * (0.84 - r * c), y, hd - 0.08 + (r * q if s > 0 else -r * q * 0.3))
            b.box(p(0), p(0.8), 0.035, 0.08, IRON, 2)
    rs = random.Random(31)
    for i in range(3):  # steps up to it
        lo, hi, y, z = -1.5 + i * 0.1, 1.5 - i * 0.1, 0.10 + i * 0.10, hd + 1.65 - i * 0.36
        cuts = [lo, lo + (hi - lo) * rs.uniform(0.25, 0.42), lo + (hi - lo) * rs.uniform(0.6, 0.78), hi]
        for x0, x1 in zip(cuts, cuts[1:]):
            dip = rs.uniform(0, 0.045)
            flag(b, rs, [G(x, y - dip, w) for x, w in ((x0, z), (x1, z), (x1, z + 0.4), (x0, z + 0.4))], shade(STONE, rs.uniform(0.8, 1.1)), rs.choice((0, 1, 2)), 1.0, thick=0.3)
    for x0, x1 in ((-1.35, -0.5), (-0.5, 0.45), (0.45, 1.35)):
        flag(b, rs, [G(x, 0.32 - rs.uniform(0, 0.03), z) for x, z in ((x0, hd + 0.05), (x1, hd + 0.05), (x1, hd + 1.0), (x0, hd + 1.0))], shade(STONE, rs.uniform(0.8, 1.1)), rs.choice((1, 2, 3)), 0.9, thick=0.4)
    # Cornice, gable and a roof of heavy slabs, one slipped
    for a in range(9):
        z0 = -hd - 0.3 + (2 * hd + 0.6) * a / 9
        for s in (-1, 1):
            slab(b, s * hw - 0.35 * (s < 0) - 0.08, s * hw + 0.35 * (s > 0) + 0.08, H, H + 0.24, z0, z0 + (2 * hd + 0.6) / 9 * 0.99, PALE, rnd, 0.02, 0.6)
    peak = 1.75
    for z, f in ((hd, 1), (-hd, -1)):
        ashlar(b, rnd, G(-hw * f, 0, z), G(hw * f, 0, z), H, H + peak, G(0, 0, f), STONE, 0.36, 0.7, moss=0.3, gone=0.16, top=lambda x: min(H + peak * (1 - abs(x - hw) / hw) + 0.05, 99 if x < hw * 1.25 or f < 0 else H + 0.5))
    for s in (-1, 1):
        lo, hi = G(s * (hw + 0.45), H + 0.12, 0), G(0, H + peak + 0.22, 0)
        up = hi - lo
        for r in range(4):
            for i in range(6):
                z0 = -hd - 0.35 + (2 * hd + 0.7) * i / 6
                w = (2 * hd + 0.7) / 6
                if (s, r, i) in LOST:
                    continue
                slip = rnd.uniform(0.1, 0.5) if rnd.random() < 0.25 else 0
                a, z = lo + up * (r / 4 - 0.03) - up.normalized() * slip, lo + up * ((r + 1) / 4) - up.normalized() * slip
                m = max(0, 0.5 + noise.noise(V((r * 0.8, i * 0.7, s * 3)))) * 1.1
                n = up.cross(G(0, 0, 1)).normalized()
                n = n if n.z > 0 else -n
                off = n * (0.05 + rnd.uniform(0, 0.03))
                b.box(a + G(0, 0, z0 + w / 2) + off, z + G(0, 0, z0 + w / 2) + off, w * 0.985, 0.13, mix(shade(STONE, rnd.uniform(0.6, 0.95)), MOSS, min(0.75, m)), 2, 0.02)
    b.box(G(0, H + peak + 0.26, -hd - 0.4), G(0.03, H + peak + 0.18, hd - 1.9), 0.42, 0.22, shade(PALE, 0.8), 5, 0.04)
    # Broken rafters over the hole
    for z, x1, y1 in ((hd - 0.5, 1.2, 1.15), (hd - 1.4, 0.5, 1.5), (hd - 2.1, 2.2, 0.75)):
        b.log(G(-0.1, H + peak - 0.1, z), G(x1, H + y1 - 0.25, z + 0.1), 0.075, 0.05, DARK_WOOD, 6, 0.3, 3, WOOD)
    # Fallen stone below it, and along the front
    for k in range(34):
        x, z = (rnd.uniform(1.6, 4.4), hd + rnd.uniform(0.2, 2.6)) if k < 24 else (rnd.uniform(-3.8, -1.7), hd + rnd.uniform(0.3, 1.8))
        r = rnd.uniform(0.10, 0.42) if k % 3 else rnd.uniform(0.35, 0.55)
        worn(b, G(x, r * 0.3, z), (r * 1.7, r * 1.2, r), shade(PALE if k % 4 == 0 else STONE, 0.95), rs, rnd.uniform(0, 3), 1.1, rs.uniform(-0.3, 0.3), 5 if r > 0.3 else 3)
    # Roots from the trees on top, feeling their way down the front and in
    for k, (x, reach) in enumerate(((-2.9, 9), (-2.2, 7), (-1.0, 5), (0.35, 6), (1.5, 8), (2.4, 9), (3.1, 9), (2.0, 4))):
        roof = H + peak * (1 - abs(x) / hw) + 0.42
        pts = [G(x * 0.7, roof + 0.25, hd - 2.4), G(x * 0.85, roof + 0.12, hd - 1.0), G(x, roof - 0.02, hd + 0.25)]
        px = x
        for i in range(reach):
            px += rnd.uniform(-0.22, 0.22)
            y = roof - 0.45 - i * 0.48
            if y < 0.05:
                pts.append(G(px, 0.06, hd + 0.75 + rnd.uniform(0, 0.4)))
                break
            pts.append(G(px, y, hd + (0.62 if 2.1 < y < 3.1 and abs(px) < 1.7 else 0.16) + rnd.uniform(0, 0.08)))
        n = len(pts)
        b.tube(pts, [0.13 * (1 - 0.82 * i / n) for i in range(n)], 6, (0.085, 0.066, 0.048), 0.35)
        for q in pts[2:-1]:
            if rnd.random() < 0.7:
                e_ = q + G(rnd.uniform(-0.5, 0.5), -rnd.uniform(0.3, 0.7), 0.03)
                b.tube([q, q.lerp(e_, 0.5) + G(0, 0, 0.05), e_], [0.035, 0.022, 0.005], 4, (0.085, 0.066, 0.048), 0.3)
    stag(b, G(0, H + 0.68, hd + 0.03), 1.25)
    # Something green has had two hundred years to climb the west side
    for k in range(16):
        s = rnd.choice((-1, 1, 1))
        z = rnd.uniform(-hd, hd)
        p, pts = G(s * (hw + 0.06), 0.1, z), []
        for i in range(9):
            pts.append(p + G(s * 0.03, i * 0.36, 0.25 * math.sin(i * 0.9 + k)))
        n = rnd.randrange(4, 9)
        b.tube(pts[:n], [0.028 * (1 - i / 10) for i in range(n)], 4, (0.055, 0.045, 0.030))
        for q in pts[1:n]:
            for _ in range(7):
                c = q + G(s * rnd.uniform(0, 0.10), rnd.uniform(-0.2, 0.2), rnd.uniform(-0.28, 0.28))
                r = rnd.uniform(0.06, 0.12)
                a = rnd.uniform(0, 6)
                X, Y = G(0, math.cos(a), math.sin(a)) * r, G(s * 0.5, -math.sin(a), math.cos(a)) * r
                q0 = rnd.uniform(0.6, 1.4)
                b.add([c - X, c - Y * 0.7, c + X, c + Y * 0.7], [shade((0.070, 0.105, 0.040), q0)] * 4, [G(s, 0.6, 0)] * 4, [(0, 1, 2, 3)])
    save(b, "crypt", floor=0.35)


def paving():
    """Stones from the path to the door, laid one by one in the scene so each sits on the ground."""
    for name, seed, w, d, cracks in (("paving_a", 3, 0.95, 0.80, 2), ("paving_b", 8, 0.80, 0.90, 1), ("paving_c", 15, 0.70, 0.62, 4)):
        b, rnd = Builder(), random.Random(seed)
        flag(b, rnd, [G(-w / 2, 0.06, -d / 2), G(w / 2, 0.05, -d / 2), G(w / 2, 0.06, d / 2), G(-w / 2, 0.075, d / 2)], shade(STONE, 0.7), cracks, 1.0, seed, 0.2)
        for _ in range(4):
            cushion(b, G(rnd.choice((-1, 1)) * w * 0.48, 0.03, rnd.uniform(-0.5, 0.5) * d), rnd.uniform(0.06, 0.12), rnd, 0.025)
        for _ in range(3):
            a = rnd.uniform(0, math.tau)
            tuft(b, rnd, G(math.cos(a) * w * 0.55, 0, math.sin(a) * d * 0.55), rnd.uniform(0.12, 0.25))
        b.c = [shade(c, 0.75) for c in b.c]  # bright daylight, next to dark mud
        save(b, name)


def headstones():
    for name, seed, w, h, lean in (("headstone_a", 1, 0.62, 1.05, 0.10), ("headstone_b", 2, 0.50, 0.78, -0.16), ("headstone_c", 3, 0.7, 0.55, 0.05)):
        b = Builder()
        rnd = random.Random(seed)
        n = 14
        rim = [(-w / 2, y) for y in (-0.2, 0.05, 0.2, 0.36)] + [(-w / 2 * math.cos(i / n * math.pi), h - w / 3 + w / 3 * math.sin(i / n * math.pi)) for i in range(n + 1)] + [(w / 2, y) for y in (0.36, 0.2, 0.05, -0.2)]
        if name == "headstone_c":  # snapped off
            rim = [(-w / 2, -0.2), (-w / 2, 0.1), (-w / 2, 0.42), (-0.22, 0.47), (-0.12, 0.60), (-0.03, 0.46), (0.06, 0.40), (0.2, 0.36), (w / 2, 0.30), (w / 2, 0.05), (w / 2, -0.2)]
        # Edges nibbled all round, with one good bite out of the shoulder
        bite = (rnd.choice((-1, 1)) * w * 0.42, h * 0.86)
        nibbled = []
        for x, y in rim:
            k = 1 - rnd.uniform(0, 0.07)
            near = max(0, 1 - math.hypot(x - bite[0], y - bite[1]) / 0.17) if name != "headstone_c" else 0
            nibbled.append((x * (k - 0.32 * near), y if y < 0 else y * (1 - rnd.uniform(0, 0.025)) - 0.06 * near))
        rim = nibbled
        at = lambda x, y, z: G(x + y * lean * 0.6, y, z - y * lean)
        m, cy = len(rim), 0.45 * h if name != "headstone_c" else 0.15
        for f in (1, -1):
            P = [at(0, cy, f * 0.075)]
            for q, z in ((0.45, 0.078), (0.86, 0.082), (1.0, 0.062)):
                P += [at(x * q, cy + (y - cy) * q, f * (z + 0.012 * noise.noise(V((x * 7, y * 7, f * 3 + q))))) for x, y in rim]
            N = [G(0.3 * noise.noise(p * 5), 0.3 * noise.noise(p * 5 + V((3, 0, 0))), f) for p in P]
            wet = lambda p: max(0.25, 1.25 - 1.5 * p.z) + max(0, p.z - h * 0.8) * 2.5
            C = [weathered(p, STONE, wet(p), seed * 7) for p in P]
            F = [(0, 1 + i, 1 + (i + 1) % m) for i in range(m)] + [(1 + o * m + i, 1 + (o + 1) * m + i, 1 + (o + 1) * m + (i + 1) % m, 1 + o * m + (i + 1) % m) for o in (0, 1) for i in range(m)]
            b.add(P, C, N, F if f < 0 else [q[::-1] for q in F])
        for (x0, y0), (x1, y1) in zip(rim, rim[1:]):
            nrm = G(y0 - y1, x1 - x0, 0)
            quad = [at(x0, y0, 0.062), at(x1, y1, 0.062), at(x1, y1, -0.062), at(x0, y0, -0.062)]
            b.add(quad, [weathered(p, STONE, 0.8 + max(0, nrm.normalized().z) * 0.7, seed * 7) for p in quad], [nrm] * 4, [(0, 1, 2, 3)])
        if name != "headstone_c":
            for k in range(3):  # what is left of the name
                y = h * 0.55 - k * 0.11
                x = -w * 0.28
                while x < w * (0.28 - 0.08 * k):
                    L = rnd.uniform(0.03, 0.10)
                    if rnd.random() < 0.7:
                        b.box(at(x, y, 0.082), at(x + L, y, 0.082), 0.010, 0.020, shade(STONE, 0.35), 1)
                    x += L + 0.02
        # Cracks, front and back, forking as they go down
        for f in (1, -1):
            x, y = rnd.uniform(-0.12, 0.12), h * 0.9 if name != "headstone_c" else 0.36
            while y > 0.06:
                u, v = x + rnd.uniform(-0.09, 0.09), y - rnd.uniform(0.07, 0.13)
                b.box(at(x, y, f * 0.082), at(u, v, f * 0.082), 0.010, 0.014, shade(STONE, 0.12), 1)
                if rnd.random() < 0.4:
                    b.box(at(u, v, f * 0.082), at(u + rnd.choice((-1, 1)) * 0.10, v - 0.05, f * 0.082), 0.007, 0.012, shade(STONE, 0.15), 1)
                x, y = max(-w * 0.35, min(w * 0.35, u)), v
        for x, y in rim[4:-4:2]:  # moss along the top
            if rnd.random() < 0.7:
                lump(b, at(x * 0.94, y - 0.005, rnd.uniform(-0.03, 0.03)), rnd.uniform(0.05, 0.09), 0.022, 0.075, shade(MOSS, rnd.uniform(0.8, 1.5)), rnd, 0.4, 4, 7)
        for k in range(8):
            a = k / 8 * math.tau + rnd.uniform(-0.3, 0.3)
            lump(b, G(math.cos(a) * w * 0.58, 0.0, math.sin(a) * 0.20), rnd.uniform(0.07, 0.14), rnd.uniform(0.04, 0.09), 0.10, shade(MOSS, rnd.uniform(0.7, 1.4)), rnd, 0.4)
        for k in range(3):  # pieces that have dropped off
            r = rnd.uniform(0.05, 0.11)
            worn(b, G(rnd.uniform(-0.45, 0.45), r * 0.2, rnd.uniform(0.18, 0.42)), (r * 2, r * 1.5, r), STONE, rnd, rnd.uniform(0, 3), 1.0, 0.2, 3)
        save(b, name)


def fallen_rocks():
    """Boulders that came down with the hillside: split by frost and furred with moss."""
    for name, seed, sx, sy, h in (("rock_mossy_a", 5, 1.05, 0.85, 1.25), ("rock_mossy_b", 11, 1.25, 0.95, 0.95)):
        b = Builder()
        boulder(b, seed, sx, sy, h, 9, 4)
        rnd = random.Random(seed)
        planes = [(V((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 0.4))).normalized(), rnd.uniform(-0.35, 0.35)) for _ in range(3)]
        for i in range(0, len(b.v), 3):
            c, n = (b.v[i] + b.v[i + 1] + b.v[i + 2]) / 3, b.n[i]
            wet = max(0, 0.35 + 1.1 * n.z) + max(0, 0.35 - c.z) * 0.8
            for j in range(i, i + 3):
                p = b.v[j]
                crack = min(abs((p - V((0, 0, h * 0.4))).dot(q) - k + 0.14 * noise.noise(p * 1.9 + q * 9)) for q, k in planes)
                b.c[j] = shade(weathered(p, STONE, wet, seed), 0.3 + 0.7 * min(1, crack / 0.075))
        for _ in range(70):
            k = rnd.randrange(0, len(b.v), 3)
            if b.n[k].z > 0.8:
                cushion(b, b.v[k].copy(), rnd.uniform(0.08, 0.2), rnd, 0.035)
        save(b, name)


def totem():
    """Goblin for 'ours'."""
    b = Builder()
    rnd = random.Random(8)
    b.log(G(0, -0.2, 0), G(0.08, 1.75, 0.03), 0.055, 0.035, WOOD, 7, 0.2, 5)
    b.box(G(-0.36, 1.36, 0.05), G(0.42, 1.44, 0.05), 0.04, 0.05, DARK_WOOD, 3, 0.01)
    skull(b, G(0.08, 1.84, 0.05), 0.2, 0.15)
    for s in (-1, 1):  # antlers, tied on for effect
        b.tube([G(0.08 + s * 0.05, 1.92, 0.02), G(0.08 + s * 0.20, 2.06, 0), G(0.08 + s * 0.24, 2.28, 0.02)], [0.020, 0.017, 0.005], 5, shade(BONE, 0.7))
        b.tube([G(0.08 + s * 0.17, 2.03, 0), G(0.08 + s * 0.34, 2.10, 0.03)], [0.015, 0.004], 5, shade(BONE, 0.7))
        x = s * 0.33 + 0.03
        for k in range(3):
            q = G(x + (k - 1) * 0.05, 1.38, 0.05)
            z = q + G(rnd.uniform(-0.03, 0.03), -rnd.uniform(0.18, 0.36), 0.02)
            b.tube([q, z], [0.005, 0.005], 3, LEATHER)
            bone(b, z, z + G(rnd.uniform(-0.04, 0.04), -0.13, 0), 0.010)
    strip(b, [G(0.05, 1.32, 0.07), G(0.06, 1.05, 0.10), G(0.05, 0.80, 0.08)], 0.22, WINE, G(1, 0, 0), 0, 0.06)
    save(b, "totem")


# --------------------------------------------------------------------------
# Below ground


def creep(b, rnd, p, along, out, stands):
    """A root coming over the top of a wall and down it, sometimes out across the floor."""
    y, side, pts = stands(p), 0.0, [p + UP * stands(p) - out * 0.25]
    end = rnd.uniform(-0.8, y * 0.75)
    while y > max(end, 0.1):
        pts.append(p + along * side + UP * y + out * rnd.uniform(0.04, 0.09))
        side += rnd.uniform(-0.25, 0.25)
        y -= rnd.uniform(0.3, 0.5)
    if end < 0:
        for i in range(3):
            pts.append(p + along * (side + rnd.uniform(-0.2, 0.2)) + UP * (0.05 - 0.03 * i) + out * (0.2 + 0.4 * i))
    n = len(pts)
    r = rnd.uniform(0.03, 0.075)
    b.tube(pts, [r * (1 - 0.85 * i / n) for i in range(n)], 5, ROOT, 0.35)
    for q in pts[1:-1]:
        if rnd.random() < 0.6:
            e = q + along * rnd.uniform(-0.45, 0.45) - UP * min(q.z * 0.8, rnd.uniform(0.2, 0.6)) + out * 0.02
            b.tube([q, q.lerp(e, 0.5) + out * 0.03, e], [r * 0.45, r * 0.3, 0.004], 4, ROOT, 0.3)


def ivy(b, rnd, p, along, out, y0, y1):
    """Ivy on a wall between two heights, thickest at the bottom, with a few runners feeling ahead."""
    for _ in range(rnd.randrange(2, 4)):
        side, y, pts = rnd.uniform(-0.25, 0.25), y0, []
        top = y0 + (y1 - y0) * rnd.uniform(0.5, 1)
        while y < top:
            pts.append(p + along * side + UP * y + out * 0.03)
            side += rnd.uniform(-0.16, 0.16)
            y += 0.24
        if len(pts) < 2:
            continue
        b.tube(pts, [0.018 * (1 - 0.7 * i / len(pts)) for i in range(len(pts))], 3, ROOT)
        for i, q in enumerate(pts):
            t = i / len(pts)
            for _ in range(int(9 - 6 * t)):
                c = q + along * rnd.gauss(0, 0.17 * (1.15 - t)) + UP * rnd.uniform(-0.14, 0.14) + out * rnd.uniform(0.02, 0.09)
                c.z = max(c.z, 0.03)
                r, a = rnd.uniform(0.06, 0.12), rnd.gauss(0, 0.6)
                X, Y = (along * math.cos(a) + UP * math.sin(a)) * r, (UP * math.cos(a) - along * math.sin(a)) * r + out * r * 0.35
                green = shade((0.062, 0.110, 0.036), rnd.uniform(0.6, 1.6))
                b.add([c - Y * 1.1, c + X * 0.75, c + Y * 0.7, c - X * 0.75], [shade(green, k) for k in (1.15, 0.9, 0.7, 0.9)], [out + UP * 0.5 + along * rnd.uniform(-0.4, 0.4)] * 4, [(0, 1, 2, 3)])


def tuft(b, rnd, c, h):
    """Long grass, lit from above."""
    for _ in range(rnd.randrange(9, 16)):
        a, lean = rnd.uniform(0, math.tau), rnd.uniform(0.15, 0.6)
        d, k = G(math.cos(a), 0, math.sin(a)), h * rnd.uniform(0.6, 1.1)
        w = d.cross(UP) * rnd.uniform(0.010, 0.018)
        p = c + d * rnd.uniform(0, 0.07)
        mid, tip = p + UP * k * 0.6 + d * lean * k * 0.35, p + UP * k * 0.95 + d * lean * k
        tone = mix((0.075, 0.105, 0.034), (0.150, 0.135, 0.060), rnd.random() ** 2)
        b.add([p - w, p + w, mid + w * 0.7, mid - w * 0.7, tip], [shade(tone, 0.45)] * 2 + [tone] * 2 + [shade(tone, 1.4)], [UP + d * 0.3] * 5, [(0, 1, 2, 3), (3, 2, 4)])


def slide(b, rnd, x, z, r, inside):
    """Where a wall has given way and the hill has come in. Stops at the wall, so nothing pokes out behind."""
    def rise(px, pz):
        k = math.hypot(px - x, pz - z) / r
        return (0.55 + 0.75 * r) * max(0, 1 - k) ** 1.15 * (1 + 0.45 * noise.noise(V((px * 1.3, pz * 1.3, 4)))) - 0.06
    n = 22
    grid = lambda u, v: (x + (u - 0.5) * 2.3 * r, z + (v - 0.5) * 2.3 * r)
    first = len(b.n)
    b.sheet(lambda u, v: G(grid(u, v)[0], rise(*grid(u, v)), grid(u, v)[1]), n, n, lambda u, v: mix(DIRT, MOSS, 0.5 * max(0, noise.noise(V((u * 5, v * 5, x))))), 0.9,
            keep=lambda u, v: inside(*grid(u, v)))
    for i in range(first, len(b.n)):
        b.n[i] = b.n[i] if b.n[i].z > 0 else -b.n[i]
    for k in range(int(34 * r)):
        a, d = rnd.uniform(0, math.tau), r * 1.25 * rnd.random() ** 0.7
        px, pz = x + math.cos(a) * d, z + math.sin(a) * d
        if not inside(px, pz):
            continue
        s = rnd.uniform(0.06, 0.16) if k % 3 else rnd.uniform(0.2, 0.42)
        worn(b, G(px, max(0, rise(px, pz)) + s * 0.2, pz), (s * 1.9, s * 1.3, s * 1.1), shade((PALE, STONE, STONE)[k % 3], 0.85), rnd, rnd.uniform(0, 3), 0.8, rnd.uniform(-0.3, 0.3), 3 if s > 0.2 else 1)
    for k in range(5):  # roots that came in with it
        a = rnd.uniform(0, math.tau)
        pts = []
        for i in range(6):
            d = r * (0.1 + 0.22 * i)
            a += rnd.uniform(-0.25, 0.25)
            px, pz = x + math.cos(a) * d, z + math.sin(a) * d
            if not inside(px, pz):
                break
            pts.append(G(px, max(0, rise(px, pz)) + 0.05 + 0.12 * (i % 2), pz))
        if len(pts) > 2:
            b.tube(pts, [0.06 * (1 - 0.15 * i) for i in range(len(pts))], 5, ROOT, 0.35)


def drums(b, rnd, x, z, r, inside):
    """The upper half of a pillar, in pieces."""
    a = rnd.uniform(0, 3)
    d, n = G(math.cos(a), 0, math.sin(a)), G(-math.sin(a), 0, math.cos(a))
    c = G(x, 0, z)
    b.log(c - d * 0.5 + UP * 0.33, c + d * 0.1 + UP * 0.31, 0.35, 0.34, STONE, 8, 0.12, 2, PALE, moss_to=0.8)
    b.log(c + d * 0.24 + n * 0.10 + UP * 0.31, c + d * 0.72 + n * 0.28 + UP * 0.30, 0.34, 0.33, STONE, 8, 0.12, 2, PALE, moss_to=0.8)
    b.block(c + n * 0.62 + UP * 0.14, (0.85, 0.8, 0.28), PALE, rnd, a + 0.5, 0.08, 0.4)
    for k in range(14):
        s = rnd.uniform(0.04, 0.14)
        worn(b, c + d * rnd.uniform(-1.1, 1.1) + n * rnd.uniform(-0.8, 0.9) + UP * s * 0.4, (s * 2, s * 1.5, s), STONE, rnd, rnd.uniform(0, 3), 0.8, 0.0, 3 if s > 0.12 else 1)


def coffin(b, rnd, x, z, r, inside):
    """Smashed open, and what was in it."""
    c = G(x, 0, z)
    for s in (-1, 1):
        for y in (0.07, 0.22):
            if s < 0 or y < 0.1:
                b.box(c + G(s * 0.30, y, -0.95), c + G(s * 0.33 + s * 0.02, y + rnd.uniform(-0.03, 0.03), 0.95), 0.035, 0.14, shade(DARK_WOOD, rnd.uniform(0.9, 1.4)), 5, 0.02)
    for k in range(3):
        b.box(c + G(-0.2 + k * 0.2, 0.02, -0.95), c + G(-0.2 + k * 0.2, 0.02, 0.9 - 0.3 * k), 0.19, 0.03, DARK_WOOD, 4, 0.02)
    for k in range(3):  # the lid, in three planks
        u = rnd.uniform(-0.5, 0.5)
        b.box(c + G(-0.35 + 0.35 * k, 0.33 - 0.12 * k, -0.9 + u * 0.3), c + G(-0.05 + 0.40 * k, 0.30 - 0.13 * k, 0.75 + u * 0.3), 0.2, 0.035, shade(WOOD, rnd.uniform(0.7, 1.1)), 4, 0.02)
    skull(b, c + G(0.55, 0.09, 0.55), 1.0, 0.5, 1.0, shade(BONE, 0.8))
    for k in range(7):
        p = c + G(rnd.uniform(-0.3, 0.7), 0.05, rnd.uniform(-0.8, 0.9))
        bone(b, p, p + G(rnd.uniform(-0.3, 0.3), 0.02, rnd.uniform(-0.35, 0.35)), 0.017, shade(BONE, rnd.uniform(0.6, 0.85)))


def web(b, rnd, c, u, v, k):
    """A cobweb across a corner; u and v point along the two walls."""
    spokes = []
    for i in range(7):
        t = i / 6
        d = (u * (1 - t) + v * t).normalized() * k * (0.75 if 0 < i < 6 else 1) + UP * (0.25 - 0.9 * abs(math.sin(i * 1.7))) * k * 0.6
        spokes.append(d)
        b.tube([c, c + d * 0.5 - UP * 0.02, c + d], [0.003] * 3, 3, WEB)
    for q in (0.3, 0.5, 0.7, 0.9):
        for d, e in zip(spokes, spokes[1:]):
            b.tube([c + d * q, c + (d + e) * q * 0.47 - UP * 0.03 * k, c + e * q], [0.0025] * 3, 3, WEB)


def interior():
    """All the rooms in one piece: flagstones, and walls with only their inner faces."""
    b = Builder()
    rnd = random.Random(20)
    rooms = CFG["interior"]["rooms"]
    ox, m, H = CFG["interior"]["entry"]["x"], 0.45, 3.6
    R = [(r["minX"] - m, r["maxX"] + m, r["minZ"] - m, r["maxZ"] + m) for r in rooms]
    foot = R[0][2]
    R[0] = (*R[0][:2], foot - 2.0, R[0][3])  # room for the stairs
    inside = lambda x, z: any(a < x < c and p < z < q for a, c, p, q in R)
    damp = (0.128, 0.130, 0.132)
    rubble = CFG["interior"]["rubble"]
    slides = [r for r in rubble if r["look"] == "slide"]
    hall, last = R[1], R[4]
    niches = [(hall[1], z, -1) for z in (12.4, 21.6)] + [(hall[0], z, 1) for z in (11.4, 22.8)] + [(last[1], z, -1) for z in (38.2, 44.0, 49.8)] + [(last[0], z, 1) for z in (38.2, 44.0, 49.8)]

    def lush(x, z):
        """How green it is: most under the hole in the roof, then wherever else the hill has come in."""
        near = max((1.25 if i == 0 else 0.85) - math.hypot(x - s["x"], z - s["z"]) / (6.0 if i == 0 else 4.4) for i, s in enumerate(slides))
        return max(0.0, min(1.0, near + 0.55 * noise.noise(V((x * 0.5, z * 0.5, 11)))))

    gr = random.Random(57)

    def stands(p):
        """How high the wall still is at a point on it."""
        x, z = p.x + ox, -p.y
        y = H + 0.1 - max(0, noise.noise(V((x * 0.42, z * 0.42, 8.3))) + 0.12) * 2.6
        if any(math.hypot(x - u, z - w) < 1.5 for u, w, _ in niches):
            y = max(y, 2.95)
        for s in slides:
            k = math.hypot(x - s["x"], z - s["z"]) / (s["r"] * 1.05)
            if k < 1.4:
                y = min(y, 0.75 + 0.6 * s["r"] + 2.2 * max(0, k - 0.45) + 0.35 * noise.noise(V((x * 2, z * 2, 1))))
        return max(0.8, y)

    # Walls: walk each room's four sides in short steps and keep the parts that face solid earth
    for a, c, p, q in R:
        for (x0, z0), (x1, z1), (nx, nz) in (((a, p), (c, p), (0, 1)), ((c, q), (a, q), (0, -1)), ((a, q), (a, p), (1, 0)), ((c, p), (c, q), (-1, 0))):
            L = math.hypot(x1 - x0, z1 - z0)
            n = max(1, round(L / 0.05))
            solid = [not inside(x0 + (x1 - x0) * (i + 0.5) / n - nx * 0.02, z0 + (z1 - z0) * (i + 0.5) / n - nz * 0.02) for i in range(n)]
            i = 0
            while i < n:
                if not solid[i]:
                    i += 1
                    continue
                j = i
                while j < n and solid[j]:
                    j += 1
                s, t = i / n, j / n
                A, B = (G(x0 + (x1 - x0) * k - ox, 0, z0 + (z1 - z0) * k) for k in (s, t))
                out = G(nx, 0, nz)
                ashlar(b, rnd, A, B, 0, H, out, damp, 0.5, 0.95, depth=0.14, moss=0.9, gone=0.16, broken=stands)
                # Roots that have found the joints
                for k in range(int((B - A).length / 1.5)):
                    if rnd.random() < 0.6:
                        creep(b, rnd, A.lerp(B, rnd.random()), (B - A).normalized(), out, stands)
                for k in range(int((B - A).length / 0.45)):
                    p = A.lerp(B, (k + gr.random()) * 0.45 / (B - A).length)
                    if gr.random() < lush(p.x + ox, -p.y) * 0.95:
                        ivy(b, gr, p, (B - A).normalized(), out, 0.02, stands(p) * gr.uniform(0.45, 1))
                i = j
    # Flagstones
    fr = random.Random(41)
    xs, zs = [min(r[0] for r in R), max(r[1] for r in R)], [min(r[2] for r in R), max(r[3] for r in R)]
    z = zs[0]
    while z < zs[1]:
        d = rnd.uniform(0.75, 1.05)
        x = xs[0] - rnd.uniform(0, 0.8)
        while x < xs[1]:
            w = rnd.uniform(0.8, 1.35)
            cx, cz = x + w / 2, z + d / 2
            if any(a - w / 2 < cx < c + w / 2 and p - d / 2 < cz < q + d / 2 for a, c, p, q in R):
                lost = noise.noise(V((cx * 0.33, cz * 0.33, 5)))
                near = min(math.hypot(cx - s["x"], cz - s["z"]) / s["r"] for s in slides)
                if lost > 0.30 or near < 1.5 and rnd.random() < 0.5 or rnd.random() < 0.03:
                    for _ in range(gr.randrange(0, 4) if inside(cx, cz) else 0):  # and the forest has seeded itself there
                        if gr.random() < 0.25 + lush(cx, cz):
                            tuft(b, gr, G(cx - ox + gr.uniform(-0.4, 0.4), -0.05, cz + gr.uniform(-0.35, 0.35)), gr.uniform(0.16, 0.42))
                    x += w  # robbed out, or sunk without trace
                    continue
                y = rnd.uniform(-0.03, 0.0)
                g = 0.014
                heave = 0.012 + 0.07 * max(0, lost + 0.15)
                P = [G(px - ox + fr.uniform(-0.03, 0.03), y + rnd.uniform(-heave, heave), pz + fr.uniform(-0.03, 0.03)) for px, pz in ((x + g, z + g), (x + w - g, z + g), (x + w - g, z + d - g), (x + g, z + d - g))]
                tone = shade((0.118, 0.116, 0.112), rnd.uniform(0.7, 1.2))
                flag(b, fr, P, tone, fr.choice((0, 0, 1, 1, 2, 3)) + (1 if near < 2 else 0), 0.95, thick=0.08)
                green = lush(cx, cz)
                wet = max(damp_at(G(cx - ox, 0, cz)), green)
                for _ in range(2):
                    if gr.random() < green * 0.6 and inside(x, z):
                        tuft(b, gr, G(x - ox + gr.uniform(0, w) * (_ == 0), y - 0.03, z + gr.uniform(0, d) * (_ == 1)), gr.uniform(0.12, 0.34))
                for _ in range(3):  # moss in the joints
                    if fr.random() < wet * 0.8 - 0.12:
                        u = fr.random()
                        cushion(b, G(*((x + u * w - ox, y - 0.012, z) if fr.random() < 0.5 else (x - ox, y - 0.012, z + u * d))), fr.uniform(0.06, 0.20), fr, 0.03)
                if fr.random() < 0.22:  # and chips of it lying about
                    for _ in range(fr.randrange(2, 5)):
                        r = fr.uniform(0.018, 0.05)
                        b.block(G(cx - ox + fr.uniform(-0.4, 0.4), y + r * 0.3, cz + fr.uniform(-0.4, 0.4)), (r * 2.2, r * 1.6, r), tone, fr, fr.uniform(0, 3), 0.2, 0.4)
            x += w
        z += d
    for a, c, p, q in R:
        nu, nv = max(2, round((c - a) / 0.45)), max(2, round((q - p) / 0.45))
        b.sheet(lambda u, v: G(a + (c - a) * u - ox, -0.065 + 0.05 * noise.noise(V((u * (c - a) * 0.9 + a, v * (q - p) * 0.9 + p, 3))), p + (q - p) * v), nu, nv, DIRT, 0.6)
        for i in range(len(b.n) - (nu + 1) * (nv + 1), len(b.n)):
            b.n[i] = b.n[i] if b.n[i].z > 0 else -b.n[i]
    # Burial niches in the long walls, each with its tenant
    for x, z, s in niches:
        for y in (0.65, 1.75):
            at = lambda u, v, d: G(x - ox + s * d, y + v, z + u)
            f = G(s, 0, 0)
            b.add([at(-1.0, 0, 0.055), at(1.0, 0, 0.055), at(1.0, 0.72, 0.055), at(-1.0, 0.72, 0.055)], [BLACK] * 4, [f] * 4, [(0, 1, 2, 3)])
            for u0, u1, v0, v1 in ((-1.12, 1.12, -0.12, 0.02), (-1.12, 1.12, 0.70, 0.84), (-1.12, -0.96, 0, 0.72), (0.96, 1.12, 0, 0.72)):
                if rnd.random() < 0.22:
                    continue
                slip = rnd.uniform(-0.07, 0.03)
                v0, v1 = v0 + slip, v1 + slip
                P = [at(u0, v0, 0.12), at(u1, v0, 0.12), at(u1, v1, 0.12), at(u0, v1, 0.12)]
                b.add(P, [shade(PALE, rnd.uniform(0.7, 0.95))] * 4, [f] * 4, [(0, 1, 2, 3)])
                Q = [at(u0, v1, 0.12), at(u1, v1, 0.12), at(u1, v1, 0.0), at(u0, v1, 0.0)]
                b.add(Q, [shade(PALE, 0.8)] * 4, [UP] * 4, [(0, 1, 2, 3)])
            if rnd.random() < 0.75:
                skull(b, at(0.68, 0.13, 0.13), s * math.pi / 2 + rnd.uniform(-0.4, 0.4), 0.1, 0.95, shade(BONE, 0.7))
                for k in range(3):
                    u = rnd.uniform(-0.8, 0.0)
                    bone(b, at(u, 0.05 + k * 0.02, 0.10), at(u + 0.42, 0.05 + k * 0.02, 0.15), 0.018, shade(BONE, rnd.uniform(0.5, 0.75)))
                if rnd.random() < 0.6:  # some of them have been tipped out
                    u = rnd.uniform(-0.8, 0.8)
                    skull(b, at(u, 0.08 - y, rnd.uniform(0.5, 0.9)), rnd.uniform(0, 6), rnd.uniform(0.2, 1.2), 0.95, shade(BONE, 0.7))
                    for k in range(5):
                        p = at(u + rnd.uniform(-0.6, 0.6), 0.03 - y, rnd.uniform(0.35, 1.2))
                        bone(b, p, p + G(rnd.uniform(-0.3, 0.3), 0.01, rnd.uniform(-0.3, 0.3)), 0.016, shade(BONE, rnd.uniform(0.5, 0.8)))
    for r in rubble:
        {"slide": slide, "drums": drums, "coffin": coffin}[r["look"]](b, rnd, r["x"] - ox, r["z"], r["r"], lambda x, z: inside(x + ox, z))
    for a, c, p, q in (R[1], R[2], R[4]):
        for x, sx in ((a, 1), (c, -1)):
            for z, sz in ((p, 1), (q, -1)):
                top = min(stands(G(x - ox, 0, z)), stands(G(x + sx - ox, 0, z)), stands(G(x - ox, 0, z + sz)))
                if top > 2.4 and not inside(x - sx * 0.1, z + sz * 0.1) and not inside(x + sx * 0.1, z - sz * 0.1):
                    web(b, rnd, G(x + sx * 0.05 - ox, top - 0.35, z + sz * 0.05), G(sx, 0, 0), G(0, 0, sz), rnd.uniform(0.8, 1.2))
    # Rubble where the ceiling has come down a little
    for k in range(150):
        a, c, p, q = rnd.choice(R[1:])
        side = rnd.choice((a + 0.25, c - 0.25))
        x, z = side + rnd.uniform(-0.2, 0.2), rnd.uniform(p + 0.3, q - 0.3)
        if inside(side + 0.6, z) != inside(side - 0.6, z):
            r = rnd.uniform(0.04, 0.12) if k % 4 else rnd.uniform(0.12, 0.24)
            worn(b, G(x - ox, r * 0.4, z), (r * 2, r * 1.6, r), shade(STONE, 0.8), fr, rnd.uniform(0, 3), 0.8, 0.2, 3 if r > 0.12 else 1)
    # Stairs going up to the light
    for i in range(7):
        slab(b, -1.95, 1.95, 0, 0.24 * (i + 1), foot + 0.1 - i * 0.28 - 0.34, foot + 0.1 - i * 0.28, shade(PALE, 0.8), rnd, 0.05, 0.5)
    for k in range(16):
        r, i = rnd.uniform(0.05, 0.16), rnd.randrange(7)
        b.block(G(rnd.choice((-1, 1)) * rnd.uniform(1.0, 1.8), 0.24 * (i + 1) + r * 0.4, foot - 0.05 - i * 0.28), (r * 2, r * 1.6, r), STONE, rnd, rnd.uniform(0, 3), 0.2, 0.4)
    b.occlude(floor=0.25, ground=False, reach=1.6)
    face_out(b)
    b.export(OUT, "interior")
    compact(f"{OUT}/interior.glb")


def arches():
    """What stands in the openings between rooms, apart from the walls so it can fade out of the way."""
    for name, w, lost in (("arch_wide", 1.6, (5, 6)), ("arch", 1.2, (3,))):
        b = Builder()
        rnd = random.Random(33)
        r = w + 0.45
        for s in (-1, 1):
            for y in range(5):
                o, f = rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04)
                slab(b, s * r - 0.22 + o, s * r + 0.22 + o, y * 0.5, y * 0.5 + 0.49, -0.3 + f, 0.3 + f, PALE, rnd, 0.05, 0.5)
        for k in range(9):
            if k in lost:
                continue
            drop = rnd.uniform(0, 0.05) + (0.09 if k + 1 in lost or k - 1 in lost else 0)
            t0, t1 = k / 9 * math.pi, (k + 1) / 9 * math.pi
            P = lambda t, q, z: G(math.cos(t) * r * q, 2.45 - drop + math.sin(t) * 0.85 * q, z)
            tone = shade(PALE, rnd.uniform(0.75, 1.1))
            for f in (-1, 1):
                b.add([P(t, q, f * 0.28) for t, q in ((t0, 0.86), (t1, 0.86), (t1, 1.18), (t0, 1.18))], [tone] * 4, [G(0, 0, f)] * 4, [(0, 1, 2, 3)])
            for q, nn in ((0.86, -1), (1.18, 1)):
                mid = G(math.cos((t0 + t1) / 2), math.sin((t0 + t1) / 2), 0) * nn
                b.add([P(t, q, z) for t, z in ((t0, -0.28), (t1, -0.28), (t1, 0.28), (t0, 0.28))], [shade(tone, 0.7)] * 4, [mid] * 4, [(0, 1, 2, 3)])
            for t, f in ((t0, 1), (t1, -1)):
                b.add([P(t, q, z) for q, z in ((0.86, -0.28), (1.18, -0.28), (1.18, 0.28), (0.86, 0.28))], [shade(tone, 0.8)] * 4, [G(math.sin(t), -math.cos(t), 0) * f] * 4, [(0, 1, 2, 3)])
        for s in (-1, 1):
            for y in range(2):  # a root over each shoulder
                x = s * (r - 0.1 * y)
                pts = [G(x, 3.0 - 0.3 * y, -0.30), G(x + s * 0.1, 3.05 - 0.3 * y, 0.1), G(x, 2.6, 0.36)] + [G(x + rnd.uniform(-0.15, 0.15), 2.2 - i * 0.4, 0.36) for i in range(rnd.randrange(2, 5))]
                b.tube(pts, [0.05 * (1 - 0.13 * i) for i in range(len(pts))], 5, ROOT, 0.35)
        save(b, name, floor=0.3)


def pillar(name="pillar", drums=6):
    b = Builder()
    rnd = random.Random(31 + drums)
    slab(b, -0.52, 0.52, -0.05, 0.28, -0.52, 0.52, PALE, rnd, 0.05, 0.6)
    n, P = 8, []
    for i in range(drums):
        y0, y1 = 0.28 + i * 0.5, 0.28 + (i + 1) * 0.5
        r = 0.36 + rnd.uniform(-0.025, 0.01)
        ox, oz = rnd.uniform(-0.035, 0.035), rnd.uniform(-0.035, 0.035)  # knocked out of true
        tone = shade(STONE, rnd.uniform(0.85, 1.2))
        ring = lambda y, k: [G(ox + math.cos((j + 0.5) / n * math.tau) * k, y, oz + math.sin((j + 0.5) / n * math.tau) * k) for j in range(n)]
        for (ya, ra), (yb, rb), q in (((y0, r - 0.03), (y0 + 0.03, r), 0.5), ((y0 + 0.03, r), (y1 - 0.03, r), 1), ((y1 - 0.03, r), (y1, r - 0.03), 0.7)):
            A, B = ring(ya, ra), ring(yb, rb)
            for j in range(n):
                k = (j + 1) % n
                b.add([A[j], A[k], B[k], B[j]], [shade(tone, q * rnd.uniform(0.92, 1.08)) for _ in range(4)], [V((A[j].x + A[k].x, A[j].y + A[k].y, 0))] * 4, [(0, 1, 2, 3)])
    if drums == 6:
        slab(b, -0.5, 0.5, 3.26, 3.56, -0.5, 0.5, PALE, rnd, 0.06, 0.4)
    else:  # snapped off, with a jagged stump
        y = 0.28 + drums * 0.5
        for k in range(7):
            a = k * 0.9
            b.block(G(math.cos(a) * 0.19 * (k > 0), y + 0.02, math.sin(a) * 0.19 * (k > 0)), (0.27, 0.27, rnd.uniform(0.15, 0.65)), STONE, rnd, a, 0.16, 0.5)
    for k in range(3 if drums == 6 else 1):  # a root winding round it
        a, y = k * 2.1 + 0.4, (3.7 if drums == 6 else 2.0)
        pts = [G(math.cos(a) * 0.1, y - 0.1, math.sin(a) * 0.1)]
        for i in range(rnd.randrange(5, 9)):
            pts.append(G(math.cos(a) * (0.55 if y > 3.2 else 0.41), y, math.sin(a) * (0.55 if y > 3.2 else 0.41)))
            a += rnd.uniform(0.1, 0.5)
            y -= rnd.uniform(0.3, 0.5)
            if y < 0.4:
                break
        b.tube(pts, [0.05 * (1 - 0.8 * i / len(pts)) for i in range(len(pts))], 5, ROOT, 0.35)
    save(b, name, floor=0.3)


def pillar_broken():
    pillar("pillar_broken", 2)


def brazier():
    b = Builder()
    rnd = random.Random(4)
    for k in range(3):
        a = k / 3 * math.tau
        b.tube([G(math.cos(a) * 0.32, 0, math.sin(a) * 0.32), G(math.cos(a) * 0.12, 0.5, math.sin(a) * 0.12), G(math.cos(a) * 0.30, 0.98, math.sin(a) * 0.30)], [0.022, 0.020, 0.018], 5, IRON)
    P = [k / 14 * math.tau for k in range(15)]
    b.tube([G(math.cos(t) * 0.14, 0.52, math.sin(t) * 0.14) for t in P], [0.014] * 15, 4, RUST)
    b.tube([G(0, 0.74, 0), G(0, 0.80, 0), G(0, 0.95, 0), G(0, 1.02, 0)], [0.10, 0.24, 0.32, 0.33], 12, IRON)
    b.tube([G(math.cos(t) * 0.33, 1.02, math.sin(t) * 0.33) for t in P], [0.020] * 15, 5, RUST)
    for k in range(18):
        a, r = rnd.uniform(0, 6.3), rnd.uniform(0, 0.24)
        lump(b, G(math.cos(a) * r, 0.96 + rnd.uniform(0, 0.05), math.sin(a) * r), 0.06, 0.045, 0.055, CHAR if k % 3 else (0.35, 0.09, 0.02), rnd, 0.3, 4, 6)
    save(b, "brazier", floor=0.45)


def tomb():
    """Isaude's tomb in two parts, so the lid can slide. Long side along z, her head to the north (-front)."""
    b = Builder()
    rnd = random.Random(14)
    slab(b, -1.0, 1.0, -0.05, 0.16, -1.6, 1.6, PALE, rnd, 0.01)
    slab(b, -0.88, 0.88, 0.16, 0.28, -1.48, 1.48, PALE, rnd, 0.01)
    for x0, x1, z0, z1 in ((-0.76, -0.60, -1.36, 1.36), (0.60, 0.76, -1.36, 1.36), (-0.60, 0.60, -1.36, -1.20), (-0.60, 0.60, 1.20, 1.36)):
        slab(b, x0, x1, 0.28, 0.98, z0, z1, PALE, rnd, 0.004)
    b.add([G(x, 0.40, z) for x, z in ((-0.6, -1.2), (0.6, -1.2), (0.6, 1.2), (-0.6, 1.2))], [shade(STONE, 0.3)] * 4, [UP] * 4, [(0, 1, 2, 3)])
    for s in (-1, 1):  # carved panels down the sides
        for z in (-0.88, 0.0, 0.88):
            c = G(s * 0.765, 0.63, z)
            for (z0, y0), (z1, y1) in (((-0.36, -0.24), (0.36, -0.24)), ((-0.36, 0.24), (0.36, 0.24)), ((-0.36, -0.24), (-0.36, 0.24)), ((0.36, -0.24), (0.36, 0.24))):
                b.box(c + G(0, y0, z0), c + G(0, y1, z1), 0.035, 0.035, shade(PALE, 1.15), 1)
            for k in range(3):
                b.tube([c + G(0, -0.17, (k - 1) * 0.2), c + G(0, 0.02, (k - 1) * 0.2), c + G(0, 0.14, (k - 1) * 0.2)], [0.030, 0.045, 0.024], 6, shade(PALE, 1.1))
    # What is left of her, laid out under a shroud
    skull(b, G(0, 0.52, -0.95), 0, -1.2, 1.0, shade(BONE, 0.95))
    strip(b, [G(0, 0.56, -0.74), G(0, 0.60, -0.45), G(0, 0.55, 0.1), G(0, 0.50, 0.7), G(0, 0.52, 1.0)], 0.62, (0.26, 0.25, 0.22), G(1, 0, 0), 0.10, 0.03)
    save(b, "tomb", floor=0.3)

    b = Builder()
    slab(b, -0.84, 0.84, 0, 0.16, -1.44, 1.44, PALE, rnd, 0.008)
    slab(b, -0.70, 0.70, 0.16, 0.22, -1.30, 1.30, shade(PALE, 0.9), rnd, 0.008)
    # Her likeness on the lid, hands folded over the amulet
    c = shade(PALE, 1.15)
    lump(b, G(0, 0.27, -0.92), 0.25, 0.08, 0.20, shade(c, 0.9), rnd, 0.05)  # pillow
    lump(b, G(0, 0.39, -0.92), 0.105, 0.115, 0.135, c, rnd, 0.02, 9, 14)
    lump(b, G(0, 0.485, -0.905), 0.018, 0.025, 0.030, c, rnd, 0, 5, 7)
    for s in (-1, 1):
        lump(b, G(s * 0.10, 0.34, -0.80), 0.055, 0.07, 0.20, shade(c, 0.85), rnd, 0.1)  # hair
        b.tube([G(s * 0.22, 0.32, -0.60), G(s * 0.27, 0.34, -0.28), G(s * 0.05, 0.42, -0.22)], [0.075, 0.062, 0.045], 8, c)
        lump(b, G(s * 0.08, 0.30, 1.10), 0.055, 0.12, 0.07, c, rnd, 0.05)
    lump(b, G(0, 0.29, -0.40), 0.235, 0.12, 0.32, c, rnd, 0.03, 8, 14)
    lump(b, G(0, 0.28, 0.35), 0.250, 0.10, 0.80, c, rnd, 0.03, 9, 14)
    for k in range(6):  # folds of the gown
        x = -0.17 + k * 0.068
        b.tube([G(x * 0.7, 0.36, -0.05), G(x, 0.37, 0.45), G(x * 1.25, 0.30, 1.05)], [0.012, 0.022, 0.016], 5, shade(c, 0.92))
    lump(b, G(0, 0.455, -0.24), 0.038, 0.018, 0.038, GOLD, rnd, 0, 5, 10)
    save(b, "tomb_lid", floor=0.4, ground=False)


# --------------------------------------------------------------------------
# The three who came for the amulet


def pack(b, rnd, at, yaw=0.0, color=LEATHER):
    q = lambda x, y, z: at + G(x * math.cos(yaw) + z * math.sin(yaw), y, z * math.cos(yaw) - x * math.sin(yaw))
    lump(b, q(0, 0.20, 0), 0.22, 0.24, 0.17, color, rnd, 0.25, 7, 11)
    lump(b, q(0, 0.40, 0.01), 0.20, 0.07, 0.16, shade(color, 0.75), rnd, 0.25)
    b.log(q(-0.24, 0.47, 0), q(0.24, 0.47, 0), 0.075, 0.075, CANVAS, 9, 0.08, 2, shade(CANVAS, 0.6))
    for x in (-0.12, 0.12):
        b.tube([q(x, 0.55, 0), q(x, 0.44, 0.17), q(x, 0.10, 0.20)], [0.014] * 3, 4, shade(color, 0.6))


def journal(b, at, yaw=0.0, k=1.0):
    X, Z = G(math.cos(yaw), 0, -math.sin(yaw)), G(math.sin(yaw), 0, math.cos(yaw))
    for s in (-1, 1):
        b.box(at + X * s * 0.005 * k, at + X * s * 0.15 * k + UP * 0.004, 0.22 * k, 0.012, LEATHER, 1)
        fn = lambda u, v: at + X * s * (0.006 + u * 0.135) * k + Z * (v - 0.5) * 0.20 * k + UP * (0.012 + 0.022 * math.sin(u * 2.6)) * k
        b.sheet(fn, 5, 2, lambda u, v: PAPER, 0.15)
        for j in range(6):
            z = (-0.075 + j * 0.028) * k
            p = lambda u: at + X * s * (0.02 + u * 0.10) * k + Z * z + UP * (0.015 + 0.022 * math.sin((0.1 + u * 0.75) * 2.6)) * k
            b.tube([p(0), p(0.5), p(1)], [0.0022 * k] * 3, 3, shade(PAPER, 0.25))


def sword(b, p, d, up, steel=(0.16, 0.16, 0.165)):
    side = d.cross(up).normalized()
    b.tube([p - d * 0.13, p], [0.014, 0.014], 6, LEATHER)
    b.tube([p - side * 0.09, p + side * 0.09], [0.011, 0.011], 5, IRON)
    lump(b, p - d * 0.145, 0.018, 0.018, 0.018, IRON, random.Random(1), 0)
    for s in (-1, 1):
        A = [p + side * 0.022, p + d * 0.70 + side * 0.016, p + d * 0.80, p + d * 0.70 - side * 0.016, p - side * 0.022]
        b.add([q + up * s * 0.004 for q in A], [steel, shade(steel, 0.8), steel, shade(steel, 0.7), steel], [up * s] * 5, [(0, 1, 2, 3, 4)])


def camp():
    b = Builder()
    rnd = random.Random(6)
    for k in range(9):
        a = k / 9 * math.tau
        p = G(math.cos(a) * 0.46, 0.05, math.sin(a) * 0.46)
        b.block(p, (0.22, 0.18, 0.17), STONE, rnd, a, 0.2, 0.3)
    lump(b, G(0, 0.0, 0), 0.36, 0.06, 0.36, (0.060, 0.058, 0.056), rnd, 0.3)
    for k in range(4):
        a = k * 0.8 + 0.3
        b.log(G(-math.cos(a) * 0.3, 0.06 + k * 0.02, -math.sin(a) * 0.3), G(math.cos(a) * 0.26, 0.08 + k * 0.02, math.sin(a) * 0.26), 0.04, 0.032, CHAR, 6, 0.3, 2, CHAR)
    for (x, z, yaw), col in (((-1.5, 0.5, 0.3), GREEN), ((-0.4, 1.7, 1.5), BLUE), ((1.5, 0.9, 2.7), WINE)):
        d = G(math.sin(yaw), 0, math.cos(yaw))
        n = G(math.cos(yaw), 0, -math.sin(yaw))
        c = G(x, 0.05, z)
        strip(b, [c - d * 0.9, c - d * 0.3 + UP * 0.03, c + d * 0.3 + UP * 0.02, c + d * 0.9], 0.68, shade(CANVAS, 0.7), n, 0.03, 0.05)
        strip(b, [c - d * 0.25 + UP * 0.05, c + d * 0.3 + UP * 0.09, c + d * 0.95 + UP * 0.03], 0.74, shade(col, 1.3), n, 0.08, 0.12)
        b.log(c - d * 0.82 - n * 0.24 + UP * 0.07, c - d * 0.82 + n * 0.24 + UP * 0.07, 0.085, 0.085, shade(col, 1.6), 8, 0.1, 2, shade(col, 0.8))
    pack(b, rnd, G(1.15, 0, -0.55), 0.5)
    journal(b, G(0.62, 0.14, -0.72), 0.25, 1.35)
    b.log(G(0.35, 0.05, -0.75), G(0.95, 0.05, -0.65), 0.07, 0.07, WOOD, 7, 0.2, 2)
    # A pot on its side
    b.tube([G(-0.72, 0.13, -0.60), G(-0.70, 0.13, -0.60), G(-0.52, 0.13, -0.66), G(-0.46, 0.13, -0.68)], [0.03, 0.13, 0.14, 0.12], 11, IRON)
    save(b, "camp")


def remains(b, at, coat, boots=LEATHER, tilt=0.35, slump=0.0, head=(0.0, 0.0), reach=None):
    """Someone who sat down and has been here since autumn: bones and clothes, facing +front."""
    rnd = random.Random(17)
    q = lambda x, y, z: at + G(x, y, z)
    hip, neck = q(0, 0.12, 0), q(slump, 0.68, -0.20)
    b.tube([hip, hip.lerp(neck, 0.5) + G(0, 0, 0.03), neck], [0.030, 0.024, 0.020], 6, BONE)
    lump(b, q(0, 0.13, 0), 0.15, 0.09, 0.11, shade(coat, 0.7), rnd, 0.2)
    lump(b, hip.lerp(neck, 0.62), 0.165, 0.20, 0.115, coat, rnd, 0.18, 8, 12)
    for k in range(4):  # ribs at the open collar
        c = hip.lerp(neck, 0.62 + k * 0.08)
        b.tube([c + G(-0.10, 0, 0.07), c + G(-0.05, 0.0, 0.125), c + G(0.05, 0.0, 0.125), c + G(0.10, 0, 0.07)], [0.009] * 4, 4, BONE)
    skull(b, neck + G(slump * 0.3, 0.12, 0.05), head[0], head[1])
    for s in (-1, 1):
        sh = neck + G(s * 0.17, -0.05, 0.02)
        hand = (reach if reach and s > 0 else q(s * 0.20, 0.17, 0.30))
        el = sh.lerp(hand, 0.5) + G(s * 0.09, -0.04 if reach and s > 0 else -0.10, -0.03)
        lump(b, sh, 0.07, 0.065, 0.07, coat, rnd, 0.15)
        b.tube([sh, sh.lerp(el, 0.6), el], [0.058, 0.050, 0.055], 8, shade(coat, 0.9), 0.15)
        b.tube([el, el.lerp(hand, 0.55)], [0.048, 0.056], 8, shade(coat, 0.8), 0.15)
        bone(b, el.lerp(hand, 0.4), hand, 0.014)
        d = (hand - el).normalized()
        for k in range(4):
            f = hand + d * 0.03 + d.cross(UP).normalized() * (k - 1.5) * 0.018
            b.tube([f, f + d * 0.05, f + d * 0.08 - UP * 0.025], [0.007, 0.006, 0.004], 4, BONE)
        knee = q(s * 0.15, 0.40 if s > 0 else 0.13, 0.46)
        foot = q(s * 0.19, 0.07, 0.78 if s > 0 else 0.92)
        b.tube([q(s * 0.09, 0.12, 0.03), q(s * 0.13, 0.27 if s > 0 else 0.13, 0.26), knee], [0.080, 0.062, 0.055], 8, (0.060, 0.052, 0.042), 0.2)
        b.tube([knee, knee.lerp(foot, 0.5), foot], [0.054, 0.056, 0.050], 8, boots, 0.1)
        lump(b, foot + G(s * 0.01, 0.02, 0.05), 0.048, 0.055, 0.105, boots, rnd, 0.08)
    return neck


def arrow(b, p, d, L=0.5):
    b.tube([p, p + d * L], [0.0075, 0.0075], 4, (0.020, 0.018, 0.017))
    side = d.cross(UP).normalized()
    for n in (side, side.cross(d)):
        for s in (-1, 1):
            e = p + d * L
            b.add([e, e - d * 0.11, e - d * 0.10 + n * s * 0.035, e - d * 0.01 + n * s * 0.035], [(0.045, 0.042, 0.04)] * 4, [n.cross(d)] * 4, [(0, 1, 2, 3)])


def corin():
    """Against a rock, with the arrows that did it and the lantern he borrowed."""
    b = Builder()
    rnd = random.Random(7)
    boulder(b, 3, 0.85, 0.55, 0.95, 9, at=G(0.05, 0, -0.75))
    neck = remains(b, G(0, 0, 0), shade(GREEN, 1.5), slump=0.06, head=(0.45, 0.45))
    for off, d in (((0.04, -0.16, 0.12), (0.35, 0.35, 1)), ((-0.08, -0.26, 0.12), (-0.3, 0.55, 1)), ((0.02, -0.40, 0.13), (-0.65, 0.25, 0.9))):
        arrow(b, neck + G(*off), G(*d).normalized())
    # The good lantern, smashed
    c = G(-0.62, 0.09, 0.45)
    b.tube([c, c + G(0.05, 0.0, 0.03)], [0.085, 0.085], 8, IRON)
    b.tube([c + G(0.20, 0.03, 0.10), c + G(0.24, 0.05, 0.12)], [0.080, 0.05], 8, IRON)
    for k in range(4):
        a = k / 4 * math.tau
        b.tube([c + G(0.05, math.sin(a) * 0.07, math.cos(a) * 0.07), c + G(0.20, 0.02 + math.sin(a) * 0.07, 0.09 + math.cos(a) * 0.06)], [0.007, 0.007], 4, RUST)
    for k in range(9):
        p = c + G(rnd.uniform(-0.15, 0.4), -0.075, rnd.uniform(-0.2, 0.3))
        b.add([p, p + G(0.05, 0.004, 0.01), p + G(0.02, 0.012, 0.05)], [(0.30, 0.36, 0.38)] * 3, [UP] * 3, [(0, 1, 2)])
    journal(b, G(0.52, 0.03, 0.42), -0.5, 1.0)
    save(b, "corin")


def spoils():
    """Other people's luggage, sorted by a goblin."""
    b = Builder()
    rnd = random.Random(9)
    pack(b, rnd, G(-0.5, 0, 0.1), 0.6)
    pack(b, rnd, G(0.05, -0.05, -0.38), -0.7, shade(CANVAS, 0.7))
    for k in range(14):
        a = rnd.uniform(0, 6.3)
        r = rnd.uniform(0.3, 1.0)
        p = G(math.cos(a) * r, 0.03, math.sin(a) * r * 0.8)
        bone(b, p, p + G(rnd.uniform(-0.2, 0.2), 0.02, rnd.uniform(-0.2, 0.2)), 0.012)
    b.tube([G(0.30, 0.35, -0.45), G(0.16, 0.32, 0.0), G(0.30, 0.24, 0.42), G(0.52, 0.14, 0.72), G(0.72, 0.06, 0.85)], [0.007, 0.016, 0.019, 0.015, 0.006], 6, (0.17, 0.10, 0.052))  # Maud's bow
    strip(b, [G(0.75, 0.05, -0.3), G(0.60, 0.10, 0.1), G(0.75, 0.04, 0.5)], 0.6, shade(BLUE, 1.5), G(1, 0, 0.2).normalized(), 0.05, 0.15)
    lump(b, G(-0.10, 0.10, 0.62), 0.11, 0.09, 0.11, IRON, rnd, 0.1)
    # The tally: two tall figures going in, one small one crossed out
    b.log(G(-0.85, -0.1, -0.35), G(-0.78, 1.15, -0.42), 0.045, 0.04, WOOD, 6, 0.2, 2)
    b.box(G(-1.22, 0.92, -0.32), G(-0.36, 0.86, -0.34), 0.05, 0.44, shade(WOOD, 1.3), 4, 0.012)
    ink = CHAR
    fig = lambda x, k: [((x, 0.98), (x, 0.98 - 0.13 * k)), ((x, 0.98 - 0.13 * k), (x - 0.045 * k, 0.98 - 0.24 * k)), ((x, 0.98 - 0.13 * k), (x + 0.045 * k, 0.98 - 0.24 * k)), ((x - 0.05 * k, 0.98 - 0.05 * k), (x + 0.05 * k, 0.98 - 0.05 * k)), ((x - 0.018, 1.012), (x + 0.018, 1.012))]
    marks = fig(-1.08, 1.0) + fig(-0.92, 1.0) + fig(-0.62, 0.62) + [((-0.72, 1.03), (-0.50, 0.77)), ((-0.72, 0.77), (-0.50, 1.03))]
    for (x0, y0), (x1, y1) in marks:
        b.tube([G(x0, y0 - 0.03, -0.302), G(x1, y1 - 0.03, -0.302)], [0.011, 0.011], 4, ink)
    save(b, "spoils")


def hesk():
    b = Builder()
    remains(b, G(0, 0, 0), shade(LEATHER, 1.2), slump=-0.05, head=(-0.35, 0.35))
    sword(b, G(-0.36, 0.30, 0.36), G(1, 0.02, 0.05).normalized(), G(0, 1, 0.1))
    journal(b, G(0.42, 0.02, 0.55), 0.6, 0.9)
    b.tube([G(-0.5, 0.012, 0.65), G(-0.46, 0.012, 0.80)], [0.006, 0.004], 4, (0.3, 0.3, 0.28))
    save(b, "hesk")


def maud():
    """Kneeling where she stopped. The tomb is to her left (+x), one hand on its lid."""
    b = Builder()
    remains(b, G(0, 0, 0), shade(BLUE, 1.7), slump=0.12, head=(0.9, 0.2), reach=G(0.62, 0.98, 0.10))
    b.add([G(-0.28, 0.17, 0.30), G(-0.12, 0.16, 0.36), G(-0.16, 0.19, 0.52), G(-0.32, 0.20, 0.46)], [PAPER] * 4, [UP] * 4, [(0, 1, 2, 3)])
    pack(b, random.Random(2), G(-0.65, 0, -0.25), 0.4)
    save(b, "maud")


noise.seed_set(1)
if __name__ == "__main__":  # mine.py borrows from here
    for make in (crypt, paving, headstones, fallen_rocks, totem, interior, arches, pillar, pillar_broken, brazier, tomb, camp, corin, spoils, hesk, maud):
        make()

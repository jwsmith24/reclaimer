"""Builds the old stonework: mossy rocks, a broken arch, totems and braziers. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/crypt.py

Writes public/models/crypt/*.glb. Same rules as the outpost: meters, vertex colors, seeded.
"""
import math
import random

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from kit import MOSS, UP, Builder, boulder, mix, of, out_dir, shade

OUT = out_dir("crypt")
# The goblins live in the rooms now.

STONE = of("stone", (0.150, 0.150, 0.146))
PALE = of("stone", (0.225, 0.218, 0.200))
BLACK = (0.006, 0.006, 0.007)
WOOD, DARK_WOOD = of("wood", (0.150, 0.112, 0.078)), of("wood", (0.080, 0.058, 0.040))
IRON, RUST = of("metal", (0.060, 0.056, 0.052)), (0.130, 0.058, 0.030)
BONE = of("bone", (0.400, 0.360, 0.270))
LEATHER = of("leather", (0.090, 0.058, 0.036))
WINE = of("cloth", (0.110, 0.030, 0.030))
CHAR = (0.016, 0.015, 0.014)
ROOT = of("bark", (0.085, 0.066, 0.048))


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


def arches():
    """A stone arch with some of it gone, for the foundry."""
    for name, w, lost in (("arch_wide", 1.6, (5, 6)),):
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


if __name__ == "__main__":  # mine.py borrows from here
    for make in (paving, headstones, fallen_rocks, totem, arches, brazier):
        make()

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

from kit import MOSS, UP, Builder, boulder, mix, out_dir, shade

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


def ashlar(b, rnd, a, z, y0, y1, out, color, course=0.42, length=0.8, gap=0.018, depth=0.05, top=None, moss=0.0, gone=0.0):
    """A face of cut stone from a to z (ground points), looking along `out`. Only the side you see is built."""
    along = z - a
    L = along.length
    along = along.normalized()
    y = y0
    if top:  # a gable
        back = [a + UP * y0, z + UP * y0, a.lerp(z, 0.5) + UP * y1]
    else:
        back = [a + UP * y0, z + UP * y0, z + UP * y1, a + UP * y1]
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
            if gone and noise.noise(mid * 0.85 + V((2, 7, 0))) > 0.5 - gone:
                continue  # fallen out
            d = rnd.uniform(-0.02, 0.025)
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
    for i in range(3):  # steps up to it
        slab(b, -1.5 + i * 0.1, 1.5 - i * 0.1, -0.2, 0.10 + i * 0.10, hd + 1.65 - i * 0.36, hd + 2.05 - i * 0.36, STONE, rnd, 0.02, 0.4)
    slab(b, -1.35, 1.35, -0.2, 0.32, hd + 0.05, hd + 1.0, STONE, rnd, 0.015, 0.2)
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
        b.block(G(x, r * 0.3, z), (r * 1.7, r * 1.2, r), shade(PALE if k % 4 == 0 else STONE, 0.95), rnd, rnd.uniform(0, 3), 0.14, 0.7)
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


def headstones():
    for name, seed, w, h, lean in (("headstone_a", 1, 0.62, 1.05, 0.10), ("headstone_b", 2, 0.50, 0.78, -0.16), ("headstone_c", 3, 0.7, 0.55, 0.05)):
        b = Builder()
        rnd = random.Random(seed)
        n = 10
        rim = [(-w / 2, -0.2)] + [(-w / 2 * math.cos(i / n * math.pi), h - w / 3 + w / 3 * math.sin(i / n * math.pi)) for i in range(n + 1)] + [(w / 2, -0.2)]
        if name == "headstone_c":  # snapped off
            rim = [(-w / 2, -0.2), (-w / 2, 0.42), (-0.12, 0.60), (0.06, 0.40), (w / 2, 0.30), (w / 2, -0.2)]
        at = lambda x, y, z: G(x + y * lean * 0.6, y, z - y * lean)
        for f in (1, -1):
            P = [at(x, y, f * 0.08) for x, y in rim]
            b.add(P, [mix(shade(STONE, rnd.uniform(0.85, 1.1)), MOSS, max(0, 0.5 - p.z) * 0.8) for p in P], [G(0, 0, f)] * len(P), [tuple(range(len(P)))])
        for (x0, y0), (x1, y1) in zip(rim, rim[1:]):
            nrm = G(y0 - y1, x1 - x0, 0)
            b.add([at(x0, y0, 0.08), at(x1, y1, 0.08), at(x1, y1, -0.08), at(x0, y0, -0.08)], [mix(STONE, MOSS, 0.5)] * 4, [nrm] * 4, [(0, 1, 2, 3)])
        if name != "headstone_c":
            for k in range(3):
                y = h * 0.55 - k * 0.11
                b.box(at(-w * 0.28, y, 0.082), at(w * (0.28 - 0.08 * k), y, 0.082), 0.012, 0.022, shade(STONE, 0.4), 2)
        for k in range(5):
            a = rnd.uniform(0, 6)
            lump(b, G(math.cos(a) * w * 0.6, 0.0, math.sin(a) * 0.25), 0.12, 0.06, 0.10, mix(STONE, MOSS, 0.7), rnd)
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
                ashlar(b, rnd, A, B, 0, H, out, damp, 0.5, 1.05, moss=0.35)
                # A thin coping. Nothing behind it: the camera looks in from there.
                b.add([A + UP * H, B + UP * H, B + UP * H - out * 0.12, A + UP * H - out * 0.12], [shade(PALE, 0.55)] * 4, [UP] * 4, [(0, 1, 2, 3)])
                i = j
    # Flagstones
    xs, zs = [min(r[0] for r in R), max(r[1] for r in R)], [min(r[2] for r in R), max(r[3] for r in R)]
    z = zs[0]
    while z < zs[1]:
        d = rnd.uniform(0.75, 1.05)
        x = xs[0] - rnd.uniform(0, 0.8)
        while x < xs[1]:
            w = rnd.uniform(0.8, 1.35)
            cx, cz = x + w / 2, z + d / 2
            if any(a - w / 2 < cx < c + w / 2 and p - d / 2 < cz < q + d / 2 for a, c, p, q in R):
                y = rnd.uniform(-0.03, 0.0)
                g = 0.014
                P = [G(px - ox, y + rnd.uniform(-0.012, 0.012), pz) for px, pz in ((x + g, z + g), (x + w - g, z + g), (x + w - g, z + d - g), (x + g, z + d - g))]
                tone = shade((0.118, 0.116, 0.112), rnd.uniform(0.7, 1.2))
                tone = mix(tone, MOSS, max(0, noise.noise(V((cx * 0.25, cz * 0.25, 2)))) * 0.5)
                b.add(P, [shade(tone, rnd.uniform(0.88, 1.12)) for _ in P], [UP] * 4, [(0, 1, 2, 3)])
            x += w
        z += d
    for a, c, p, q in R:
        b.add([G(a - ox, -0.05, p), G(c - ox, -0.05, p), G(c - ox, -0.05, q), G(a - ox, -0.05, q)], [shade(STONE, 0.12)] * 4, [UP] * 4, [(0, 1, 2, 3)])
    # Burial niches in the long walls, each with its tenant
    hall, last = R[1], R[4]
    niches = [(hall[1], z, -1) for z in (12.4, 21.6)] + [(hall[0], z, 1) for z in (11.4, 22.8)] + [(last[1], z, -1) for z in (38.2, 44.0, 49.8)] + [(last[0], z, 1) for z in (38.2, 44.0, 49.8)]
    for x, z, s in niches:
        for y in (0.65, 1.75):
            at = lambda u, v, d: G(x - ox + s * d, y + v, z + u)
            f = G(s, 0, 0)
            b.add([at(-1.0, 0, 0.055), at(1.0, 0, 0.055), at(1.0, 0.72, 0.055), at(-1.0, 0.72, 0.055)], [BLACK] * 4, [f] * 4, [(0, 1, 2, 3)])
            for u0, u1, v0, v1 in ((-1.12, 1.12, -0.12, 0.02), (-1.12, 1.12, 0.70, 0.84), (-1.12, -0.96, 0, 0.72), (0.96, 1.12, 0, 0.72)):
                P = [at(u0, v0, 0.12), at(u1, v0, 0.12), at(u1, v1, 0.12), at(u0, v1, 0.12)]
                b.add(P, [shade(PALE, rnd.uniform(0.7, 0.95))] * 4, [f] * 4, [(0, 1, 2, 3)])
                Q = [at(u0, v1, 0.12), at(u1, v1, 0.12), at(u1, v1, 0.0), at(u0, v1, 0.0)]
                b.add(Q, [shade(PALE, 0.8)] * 4, [UP] * 4, [(0, 1, 2, 3)])
            if rnd.random() < 0.75:
                skull(b, at(0.68, 0.13, 0.13), s * math.pi / 2 + rnd.uniform(-0.4, 0.4), 0.1, 0.95, shade(BONE, 0.7))
                for k in range(3):
                    u = rnd.uniform(-0.8, 0.0)
                    bone(b, at(u, 0.05 + k * 0.02, 0.10), at(u + 0.42, 0.05 + k * 0.02, 0.15), 0.018, shade(BONE, rnd.uniform(0.5, 0.75)))
    # Rubble where the ceiling has come down a little
    for k in range(46):
        a, c, p, q = rnd.choice(R[1:])
        side = rnd.choice((a + 0.25, c - 0.25))
        x, z = side + rnd.uniform(-0.2, 0.2), rnd.uniform(p + 0.3, q - 0.3)
        if inside(side + 0.6, z) != inside(side - 0.6, z):
            r = rnd.uniform(0.05, 0.17)
            b.block(G(x - ox, r * 0.4, z), (r * 2, r * 1.6, r), shade(STONE, 0.8), rnd, rnd.uniform(0, 3), 0.2)
    # Stairs going up to the light
    for i in range(7):
        slab(b, -1.95, 1.95, 0, 0.24 * (i + 1), foot + 0.1 - i * 0.28 - 0.34, foot + 0.1 - i * 0.28, shade(PALE, 0.8), rnd, 0.015)
    b.occlude(floor=0.25, ground=False, reach=1.6)
    face_out(b)
    b.export(OUT, "interior")


def arches():
    """What stands in the openings between rooms, apart from the walls so it can fade out of the way."""
    for name, w in (("arch_wide", 1.6), ("arch", 1.2)):
        b = Builder()
        rnd = random.Random(33)
        r = w + 0.45
        for s in (-1, 1):
            for y in range(5):
                slab(b, s * r - 0.22, s * r + 0.22, y * 0.5, y * 0.5 + 0.49, -0.3, 0.3, PALE, rnd, 0.015)
        for k in range(9):
            t0, t1 = k / 9 * math.pi, (k + 1) / 9 * math.pi
            P = lambda t, q, z: G(math.cos(t) * r * q, 2.45 + math.sin(t) * 0.85 * q, z)
            tone = shade(PALE, rnd.uniform(0.75, 1.1))
            for f in (-1, 1):
                b.add([P(t, q, f * 0.28) for t, q in ((t0, 0.86), (t1, 0.86), (t1, 1.18), (t0, 1.18))], [tone] * 4, [G(0, 0, f)] * 4, [(0, 1, 2, 3)])
            for q, nn in ((0.86, -1), (1.18, 1)):
                mid = G(math.cos((t0 + t1) / 2), math.sin((t0 + t1) / 2), 0) * nn
                b.add([P(t, q, z) for t, z in ((t0, -0.28), (t1, -0.28), (t1, 0.28), (t0, 0.28))], [shade(tone, 0.7)] * 4, [mid] * 4, [(0, 1, 2, 3)])
        save(b, name, floor=0.3)


def pillar():
    b = Builder()
    rnd = random.Random(31)
    slab(b, -0.52, 0.52, -0.05, 0.28, -0.52, 0.52, PALE, rnd, 0.02)
    n, P = 8, []
    for i in range(6):
        y0, y1 = 0.28 + i * 0.5, 0.28 + (i + 1) * 0.5
        r = 0.36 + rnd.uniform(-0.01, 0.01)
        tone = shade(STONE, rnd.uniform(0.85, 1.2))
        ring = lambda y, k: [G(math.cos((j + 0.5) / n * math.tau) * k, y, math.sin((j + 0.5) / n * math.tau) * k) for j in range(n)]
        for (ya, ra), (yb, rb), q in (((y0, r - 0.03), (y0 + 0.03, r), 0.5), ((y0 + 0.03, r), (y1 - 0.03, r), 1), ((y1 - 0.03, r), (y1, r - 0.03), 0.7)):
            A, B = ring(ya, ra), ring(yb, rb)
            for j in range(n):
                k = (j + 1) % n
                b.add([A[j], A[k], B[k], B[j]], [shade(tone, q * rnd.uniform(0.92, 1.08)) for _ in range(4)], [V((A[j].x + A[k].x, A[j].y + A[k].y, 0))] * 4, [(0, 1, 2, 3)])
    slab(b, -0.5, 0.5, 3.26, 3.56, -0.5, 0.5, PALE, rnd, 0.02)
    save(b, "pillar", floor=0.3)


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
for make in (crypt, headstones, totem, interior, arches, pillar, brazier, tomb, camp, corin, spoils, hesk, maud):
    make()

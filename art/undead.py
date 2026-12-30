"""Builds the goblin and the crypt's restless dead in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py

Name some of them after it, such as `goblin brute`, to build only those.

Writes public/models/creatures/goblin.glb, brute.glb, goblinArcher.glb and zombie.glb, made and posed the same way as the
wolf and the ogre (see art/creatures.py). The goblins' skin is worked finer than that, by art/sculpt.py.
"""
import copy
import math
import random
import sys

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

from body import Capsule, Creature, G, Lump, fuse
from kit import mix, of, out_dir, shade
from mathutils.bvhtree import BVHTree
from sculpt import carve

OUT = out_dir("creatures")
DARK, IVORY = (0.012, 0.010, 0.009), of("bone", (0.36, 0.31, 0.20))
LEATHER, RUST = of("leather", (0.075, 0.048, 0.030)), (0.130, 0.062, 0.034)


def limbs(rows):
    """The left side's bones as given, and the right side's mirrored."""
    out = []
    for side, s in (("l", 1), ("r", -1)):
        for name, parent, a, b in rows:
            p = parent if parent in ("hips", "chest") else f"{parent}_{side}"
            out.append((f"{name}_{side}", p, (s * a[0], a[1], a[2]), (s * b[0], b[1], b[2])))
    return out


def quad(o, pts, color, bone, thick=0.0):
    """A flat leaf seen from both sides: ears, rags, blades."""
    n = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
    idx = tuple(range(len(pts)))
    o.b.add([p + n * thick for p in pts], [color] * len(pts), [n] * len(pts), [idx])
    o.b.add([p - n * thick for p in pts], [shade(color, 0.75)] * len(pts), [-n] * len(pts), [idx[::-1]])
    o.tie(bone)


def rag(o, top, drop, color, bone, rnd, n=5):
    """A torn strip hanging from an edge: `top` is its two upper corners, `drop` where it falls to."""
    a, b = top
    P = []
    for j in range(n + 1):
        t = j / n
        w = 1 - 0.35 * t
        mid = a.lerp(b, 0.5) + drop * t
        half = (b - a) * 0.5 * w
        jag = drop.normalized() * rnd.uniform(-0.03, 0.03) * (j == n)
        out = drop.cross(b - a).normalized() * 0.012 * math.sin(t * 5 + a.x * 30)
        P += [mid - half + out + jag, mid + half + out - jag]
    F = [(2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2) for j in range(n)]
    nrm = (b - a).cross(drop).normalized()
    if nrm.dot(V((a.x + b.x, a.y + b.y, 0))) < 0:
        nrm = -nrm
    C = [shade(color, (1.1 - 0.5 * (i // 2) / n) * rnd.uniform(0.85, 1.15)) for i in range(len(P))]
    o.b.add(P, C, [nrm] * len(P), F)
    o.tie(bone)


def shell(o, fn, nu, nv, front, back, thick, bone, edge=1.5):
    """Hide, cloth or an ear, with a thickness to it: `fn(u, v)` gives its outer side for u and v from 0 to 1. Its cut edge is lighter."""
    w = nu + 1
    P = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(w)]
    N = []
    for j in range(nv + 1):
        for i in range(w):
            du = P[j * w + min(i + 1, nu)] - P[j * w + max(i - 1, 0)]
            dv = P[min(j + 1, nv) * w + i] - P[max(j - 1, 0) * w + i]
            N.append(du.cross(dv).normalized())
    paint = lambda c: [c((k % w) / nu, (k // w) / nv, p) if callable(c) else shade(c, 1 + 0.45 * noise.noise(p * 22)) for k, p in enumerate(P)]
    outer, under = paint(front), paint(back)
    Q = [p - n * thick for p, n in zip(P, N)]
    F = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    o.b.add(P, outer, N, F)
    o.b.add(Q, under, [-n for n in N], [f[::-1] for f in F])
    rim = [*range(nu), *(j * w + nu for j in range(nv)), *(nv * w + i for i in range(nu, 0, -1)), *(j * w for j in range(nv, 0, -1))]
    mid = sum(P, V((0, 0, 0))) / len(P)
    pts, cols, nrm = [], [], []
    for k in rim:
        out = P[k] - mid
        out -= N[k] * out.dot(N[k])
        pts += [P[k], Q[k]]
        cols += [shade(outer[k], edge)] * 2
        nrm += [out + N[k] * 0.01] * 2
    n = len(rim)
    o.b.add(pts, cols, nrm, [(2 * k, 2 * k + 1, 2 * ((k + 1) % n) + 1, 2 * ((k + 1) % n)) for k in range(n)])
    o.tie(bone)


def tatter(o, top, drop, color, bone, rnd, nu=7, nv=4):
    """A torn piece of hide hanging in folds: `top` is its two upper corners, `drop` where it falls to."""
    a, b = top
    out = drop.cross(b - a).normalized()
    if out.dot(V((a.x + b.x, a.y + b.y, 0))) < 0:
        out = -out
    turn, folds = rnd.uniform(0, 6), rnd.uniform(7, 10)
    teeth = [rnd.uniform(0.62, 1.12) for _ in range(nu + 1)]
    nicks = [rnd.uniform(-0.03, 0.03) for _ in range(nv + 1)]

    def fn(u, v):
        long = 1 + (teeth[round(u * nu)] - 1) * v**3
        across = 0.5 + (u - 0.5) * (1 - 0.22 * v) + nicks[round(v * nv)]
        return a.lerp(b, across) + drop * v * long + out * (0.010 * math.sin(u * folds + turn) * (0.25 + v) + 0.012 * v)

    dirt = lambda u, v, p: shade(color, (1.15 - 0.55 * v) * (1 + 0.28 * math.sin(u * folds + turn)) * (1 + 0.5 * noise.noise(p * 24)))
    if (fn(1, 0) - fn(0, 0)).cross(fn(0, 1) - fn(0, 0)).dot(out) < 0:
        plain, tone = fn, dirt
        fn, dirt = lambda u, v: plain(1 - u, v), lambda u, v, p: tone(1 - u, v, p)
    shell(o, fn, nu, nv, dirt, lambda u, v, p: shade(dirt(u, v, p), 0.55), 0.005, bone, 1.7)


def flesh_out(clay, brute):
    """Works what is under a goblin's skin, and what age has done to it, into the clay."""
    groove, ridge = clay.groove, clay.ridge
    # Brow: furrows across it, two between the eyes, and wrinkles over the bridge of the nose
    for k, y in enumerate((1.138, 1.153, 1.170)):
        groove([(x, y + 0.010 * math.cos(x * 40) - abs(x) * 0.10, 0.36) for x in (-0.075, -0.045, -0.015, 0.015, 0.045, 0.075)], 0.0052, 0.0029 - k * 0.0007)
    for y in (1.092, 1.078, 1.064):
        groove([(-0.020, y + 0.006, 0.36), (0, y, 0.375), (0.020, y + 0.006, 0.36)], 0.0040, 0.0020)
    for s in (-1, 1):
        S = lambda *pts: [(s * x, y, z) for x, y, z in pts]
        groove(S((0.012, 1.108, 0.36), (0.016, 1.128, 0.36)), 0.0050, 0.0028)
        ridge(S((0.014, 1.104, 0.36), (0.055, 1.121, 0.345), (0.085, 1.110, 0.30)), 0.0110, 0.0095)  # the bone over the eye
        groove(S((0.030, 1.058, 0.35), (0.052, 1.053, 0.345), (0.076, 1.062, 0.32)), 0.0056, 0.0031)  # a bag under it
        for k in range(3):  # crow's feet
            groove(S((0.082, 1.084 - k * 0.010, 0.31), (0.106, 1.094 - k * 0.020, 0.27)), 0.0037, 0.0020)
        groove(S((0.026, 1.038, 0.38), (0.052, 1.016, 0.35), (0.078, 0.992, 0.31)), 0.0077, 0.0052)  # from nose to mouth
        groove(S((0.074, 1.030, 0.33), (0.096, 1.006, 0.29), (0.100, 0.985, 0.26)), 0.0069, 0.0031)  # a hollow cheek
        groove(S((0.012, 1.004, 0.425)), 0.0060, 0.0110, 0.3)  # nostrils, and the wings round them
        ridge(S((0.024, 1.022, 0.405), (0.026, 1.010, 0.400)), 0.0085, 0.005, 0.5)
        # Neck cords, collarbones, and the hollow between
        ridge(S((0.050, 0.985, 0.21), (0.030, 0.930, 0.17), (0.015, 0.890, 0.13)), 0.0075, 0.006)
        ridge(S((0.012, 0.878, 0.13), (0.070, 0.892, 0.11), (0.140, 0.898, 0.07)), 0.0085, 0.0075)
        groove(S((0.020, 0.905, 0.12), (0.080, 0.918, 0.09)), 0.0140, 0.0040, 0.1)
        # Breast, and ribs that show for all the belly
        groove(S((0.012, 0.782, 0.125), (0.060, 0.768, 0.12), (0.108, 0.785, 0.09), (0.135, 0.815, 0.05)), 0.0131, 0.0069)
        ridge(S((0.062, 0.795, 0.12)), 0.0055, 0.004, 1.0)
        for k in range(4):
            y = 0.765 - k * 0.026
            groove(S((0.062 + k * 0.012, y - 0.012, 0.11), (0.112, y, 0.07), (0.140, y + 0.020, 0.01), (0.115, y + 0.040, -0.06)), 0.0109, 0.0047 if not brute else 0.0025, 0.7)
        # Shoulder blade, and the muscle over the shoulder
        ridge(S((0.050, 0.900, -0.10), (0.060, 0.840, -0.10), (0.078, 0.780, -0.09)), 0.012, 0.009)
        groove(S((0.092, 0.905, -0.08), (0.088, 0.830, -0.09), (0.095, 0.770, -0.08)), 0.0140, 0.0056)
        groove(S((0.150, 0.880, 0.09), (0.180, 0.825, 0.085), (0.212, 0.795, 0.05)), 0.0126, 0.0069)
        groove(S((0.160, 0.880, -0.03), (0.195, 0.820, -0.02), (0.215, 0.795, 0.02)), 0.0126, 0.0060)
        # Arm: between the muscles, creases in the elbow, its point behind, then cords and veins to the wrist
        groove(S((0.232, 0.790, 0.035), (0.258, 0.700, 0.025), (0.280, 0.640, 0.015)), 0.0114, 0.0052)
        groove(S((0.185, 0.780, 0.030), (0.215, 0.700, 0.025), (0.240, 0.640, 0.015)), 0.0114, 0.0048)
        for k in range(3):
            y = 0.632 - k * 0.011
            groove(S((0.235, y, 0.030), (0.265, y - 0.003, 0.055), (0.295, y, 0.030)), 0.0032, 0.0022)
        ridge(S((0.272, 0.615, -0.025)), 0.013, 0.010, 0.7)
        for x in (0.255, 0.283):
            ridge(S((x, 0.570, 0.09), (x + 0.004, 0.470, 0.10), (x + 0.006, 0.395, 0.13)), 0.0050, 0.0040)
        groove(S((0.300, 0.590, 0.030), (0.302, 0.500, 0.060), (0.300, 0.420, 0.095)), 0.0109, 0.0048)
        ridge(S((0.300, 0.570, 0.06), (0.292, 0.520, 0.09), (0.301, 0.470, 0.09), (0.293, 0.420, 0.12), (0.306, 0.375, 0.12)), 0.0028, 0.0028)
        for y in (0.383, 0.375):
            groove(S((0.262, y, 0.115), (0.285, y - 0.004, 0.140), (0.308, y, 0.115)), 0.0030, 0.0019)
        for k in range(3):  # knuckles, two to a finger, with cords running back from them
            z = 0.112 + k * 0.030
            ridge(S((0.322, 0.332, z)), 0.0082, 0.0062, 0.9)
            ridge(S((0.314, 0.284, z + 0.006)), 0.0070, 0.0050, 0.7)
            ridge(S((0.318, 0.335, z), (0.308, 0.375, 0.105 + k * 0.012)), 0.0035, 0.0026)
            if k:
                groove(S((0.322, 0.325, z - 0.015), (0.312, 0.280, z - 0.009), (0.275, 0.272, z - 0.009)), 0.0040, 0.0042, 0.2)
        # Leg: the long muscles, a knob of a knee, a calf in two halves, the shin and the ankles
        groove(S((0.080, 0.440, 0.07), (0.108, 0.360, 0.075), (0.118, 0.310, 0.10)), 0.0119, 0.0055)
        groove(S((0.150, 0.430, 0.045), (0.160, 0.350, 0.055), (0.162, 0.300, 0.075)), 0.0119, 0.0052)
        ridge(S((0.135, 0.283, 0.115)), 0.0170, 0.0105, 0.8)
        for k in range(3):
            groove(S((0.108, 0.262 - k * 0.010, 0.090), (0.135, 0.254 - k * 0.010, 0.11), (0.162, 0.262 - k * 0.010, 0.090)), 0.0034, 0.0023 - k * 0.0006)
        groove(S((0.108, 0.312, 0.10), (0.135, 0.318, 0.12), (0.160, 0.312, 0.10)), 0.0040, 0.0024)
        ridge(S((0.133, 0.235, 0.09), (0.130, 0.150, 0.045), (0.127, 0.085, 0.01)), 0.0060, 0.0052)
        groove(S((0.133, 0.250, -0.02), (0.132, 0.180, -0.04), (0.128, 0.120, -0.05)), 0.0119, 0.0056)
        for x in (0.098, 0.155):
            ridge(S((x, 0.076, -0.025)), 0.0095, 0.0085, 0.4)
        ridge(S((0.127, 0.110, -0.065), (0.128, 0.060, -0.065)), 0.0065, 0.0060)
        for k in range(3):  # toes, with a cord to each and a crease between them
            x, tip = 0.105 + k * 0.030, 0.100 + k * 0.040
            ridge(S((x, 0.045, 0.095)), 0.0085, 0.0055, 0.8)
            ridge(S((x, 0.045, 0.095), (0.122 + k * 0.006, 0.068, 0.030)), 0.0045, 0.0036)
            if k:
                groove(S((x - 0.015, 0.045, 0.085), (tip - 0.020, 0.020, 0.135)), 0.0079, 0.0056, 0.2)
        ridge(S((0.120, 0.525, 0.045), (0.100, 0.500, 0.075)), 0.011, 0.007)  # hip bone
    # Down the middle: breastbone, a belly that folds over the rope, and the knobs of the spine
    groove([(0, 0.875, 0.13), (0, 0.820, 0.13), (0, 0.770, 0.13)], 0.0123, 0.0056)
    groove([(0, 0.735, 0.13), (0, 0.680, 0.14), (0, 0.630, 0.14)], 0.0140, 0.0034)
    groove([(0, 0.608, 0.14)], 0.0070, 0.0110, 0.1)
    for y, wide in ((0.718, 0.075), (0.572, 0.095)):
        groove([(x * wide, y + 0.012 * x * x, 0.13 - 0.04 * x * x) for x in (-1, -0.5, 0, 0.5, 1)], 0.0109, 0.0055, 0.7)
    for k in range(9):
        y = 0.930 - k * 0.045
        ridge([(0, y, -0.14)], 0.0125, 0.0095 if not brute else 0.006, 0.35)
    # Warts
    for at in ((0.018, 1.052, 0.40), (-0.052, 1.030, 0.34), (0.088, 1.140, 0.28), (-0.096, 1.120, 0.27), (0.060, 0.850, 0.12), (-0.150, 0.900, 0.03), (-0.100, 0.660, 0.09), (0.075, 0.585, 0.11)):
        ridge([at], 0.0052, 0.0060, 0.6)

    def leathery(p, n):
        # Fine wrinkles where the noise crosses its middle, stretched round the body
        q = V((p.x * 55, p.y * 55, p.z * 120)) + noise.noise_vector(p * 14) * 1.6
        line = max(0, 1 - abs(noise.noise(q)) * 5)
        return 0.0016 * noise.noise(p * 30) - 0.0007 * line - 0.0006 * max(0, noise.noise(p * 190)) + 0.004 * noise.noise(p * 16)

    clay.texture(leathery)


# --------------------------------------------------------------------------
# Thornwood goblin: chest high, hunched, all head and arms. The cleaver is in the right hand (-x).

GOBLIN_BONES = [
    ("hips", None, (0, 0.50, -0.04), (0, 0.60, -0.03)),
    ("spine", "hips", (0, 0.60, -0.03), (0, 0.72, -0.01)),
    ("chest", "spine", (0, 0.72, -0.01), (0, 0.90, 0.07)),
    ("neck", "chest", (0, 0.90, 0.09), (0, 0.96, 0.17)),
    ("head", "neck", (0, 0.96, 0.17), (0, 1.20, 0.24)),
    ("jaw", "head", (0, 0.96, 0.20), (0, 0.91, 0.36)),
] + limbs([
    ("ua", "chest", (0.175, 0.87, 0.04), (0.265, 0.62, 0.01)),
    ("fa", "ua", (0.265, 0.62, 0.01), (0.285, 0.37, 0.12)),
    ("hand", "fa", (0.285, 0.37, 0.12), (0.285, 0.28, 0.16)),
    ("th", "hips", (0.085, 0.49, -0.02), (0.135, 0.28, 0.07)),
    ("sh", "th", (0.135, 0.28, 0.07), (0.125, 0.06, -0.04)),
    ("ft", "sh", (0.125, 0.06, -0.04), (0.14, 0.025, 0.11)),
])


def heavier(p, k):
    """The same lump or limb, so many times as thick."""
    q = copy.copy(p)
    for name in ("r", "ra", "rb"):
        if hasattr(q, name):
            setattr(q, name, getattr(q, name) * k)
    return q


def armed(o, rnd):
    """What a brute wears: somebody's cooking pot, half a door on its shoulder, and a young tree with nails in it."""
    iron = of("metal", (0.070, 0.064, 0.058))
    c = G(0, 1.150, 0.165)
    prof = [(0.165, -0.005), (0.158, 0.010), (0.160, 0.060), (0.145, 0.110), (0.095, 0.142), (0.004, 0.150)]
    tilt = lambda x, y, z: c + G(x, y - z * 0.18 + x * 0.10, z)
    n = 18
    P, C, N = [], [], []
    for r, y in prof:
        for k in range(n):
            a = k / n * math.tau
            p = tilt(math.sin(a) * r, y, math.cos(a) * r * 1.08)
            P.append(p)
            C.append(mix(shade(iron, 1 + 0.7 * noise.noise(p * 14)), RUST, max(0, min(0.8, 1.3 * noise.noise(p * 9)))))
            N.append(G(math.sin(a) * 0.9, max(0.1, y * 6), math.cos(a) * 0.9))
    o.b.add(P, C, N, [(j * n + k, j * n + (k + 1) % n, (j + 1) * n + (k + 1) % n, (j + 1) * n + k) for j in range(len(prof) - 1) for k in range(n)])
    o.b.tube([tilt(math.sin(k / n * math.tau) * 0.168, 0, math.cos(k / n * math.tau) * 0.181) for k in range(n + 1)], [0.011] * (n + 1), 5, shade(iron, 1.4))
    for s in (-1, 1):  # the pot's handles stick out like a second pair of ears
        o.b.tube([tilt(s * 0.158, 0.035, 0.045), tilt(s * 0.205, 0.045, 0.040), tilt(s * 0.205, 0.045, -0.030), tilt(s * 0.158, 0.035, -0.035)], [0.010] * 4, 5, shade(iron, 1.2))
    o.tie("head")
    wood = of("wood", (0.120, 0.088, 0.060))
    for k in range(3):
        a, b = G(0.150 + k * 0.052, 0.985 - k * 0.030, -0.110), G(0.156 + k * 0.052, 0.980 - k * 0.030, 0.150)
        o.b.box(a, b, 0.050, 0.018, shade(wood, 0.8 + 0.25 * k), 3, 0.004)
    for z in (-0.06, 0.10):
        o.b.box(G(0.125, 1.010, z), G(0.285, 0.920, z), 0.022, 0.012, iron, 2)
    o.tie("ua_l")
    # The club, thick end out, with nails through it
    at = lambda t, x=0.0, y=0.0: G(-0.290 + x, 0.300 + y, 0.040 + t)
    o.b.tube([at(-0.10), at(0.05), at(0.28), at(0.50), at(0.62), at(0.65)], [0.022, 0.024, 0.036, 0.056, 0.052, 0.020], 9, wood, 0.25)
    for k in range(11):
        a, t = k * 2.4, 0.34 + k * 0.026
        d = (math.cos(a), math.sin(a))
        o.spike(at(t, d[0] * 0.040, d[1] * 0.040), at(t + 0.01, d[0] * 0.115, d[1] * 0.115), 0.009, shade(RUST, 1.3), "hand_r", 5)
    for t in (0.30, 0.565):
        o.b.tube([at(t), at(t + 0.004), at(t + 0.026), at(t + 0.030)], [0.040, 0.060, 0.060, 0.040] if t > 0.4 else [0.030, 0.044, 0.044, 0.030], 9, iron)
    o.tie("hand_r")
    o.export(OUT, "brute", 0.18, 0.42)


def with_bow(o, rnd):
    """An archer's: a bow of its own making in the left hand, one arrow with it, and more in a skin on its back."""
    wood, gut, shaft = of("wood", (0.110, 0.072, 0.042)), (0.260, 0.235, 0.190), of("wood", (0.200, 0.165, 0.115))
    # It points down along the arm when the arm hangs, so it is upright and aimed ahead once the arm is up.
    at = lambda along, out=0.0, side=0.0: G(0.287 + side, 0.312 - out, 0.145 + along)
    bend = [(-0.50, -0.13), (-0.42, -0.045), (-0.24, 0.022), (-0.06, 0.012), (0.06, 0.012), (0.24, 0.022), (0.42, -0.045), (0.50, -0.13)]
    o.b.tube([at(a, b) for a, b in bend], [0.006, 0.011, 0.015, 0.017, 0.017, 0.015, 0.011, 0.006], 6, wood, 0.2)
    o.b.tube([at(-0.488, -0.12), at(0.488, -0.12)], [0.0035] * 2, 4, gut)
    o.b.tube([at(-0.055, 0.012), at(0.055, 0.012)], [0.021] * 2, 6, LEATHER)
    o.b.tube([at(0.012, -0.12, -0.012), at(0.012, 0.28, -0.012)], [0.0055] * 2, 5, shaft)
    o.spike(at(0.012, 0.27, -0.012), at(0.012, 0.335, -0.012), 0.013, RUST, "hand_l", 4)
    o.tie("hand_l")
    a, z = G(-0.075, 0.99, -0.115), G(0.055, 0.60, -0.135)
    o.b.tube([a, a.lerp(z, 0.5), z, z + G(0.006, -0.02, 0)], [0.046, 0.050, 0.040, 0.012], 8, shade(LEATHER, 1.3), 0.15)
    up = (a - z).normalized()
    for k in range(6):
        t = k * 2.2
        q = a + G(math.cos(t) * 0.024, 0, math.sin(t) * 0.022)
        e = q + up * (0.13 + rnd.uniform(-0.02, 0.03)) + G(math.cos(t) * 0.02, 0, math.sin(t) * 0.02)
        o.b.tube([q - up * 0.05, e], [0.0055] * 2, 4, shaft)
        for s in (0, 1):
            f = G(0.017, 0, 0) if s else G(0, 0, 0.017)
            o.b.box(e - up * 0.06 - f, e - up * 0.055 + f, 0.003, 0.05, (0.23, 0.20, 0.16), 1)
    o.tie("chest")
    o.export(OUT, "goblinArcher", 0.18, 0.42)


CLAW = of("bone", (0.060, 0.050, 0.036))


def ear(o, s, skin, deep, sore):
    """Long, cupped and torn, with a rolled rim."""
    droop = -0.015 if s > 0 else -0.055
    root, mid, tip = V((0.100, 1.086, 0.192)), V((0.205, 1.116 + droop, 0.146)), V((0.312, 1.158 + droop * 2, 0.076))

    def fn(u, v):
        t, w = u, v * 2 - 1
        c = root.lerp(mid, t).lerp(mid.lerp(tip, t), t)
        half = (0.036 + 0.075 * t * (1 - t)) * (1 - t**2.4) + 0.0012
        if w < 0:  # bites out of the lower edge
            for at, deepness in ((0.46, 0.55), (0.70, 0.40)) if s > 0 else ((0.58, 0.60),):
                half *= 1 - deepness * max(0, 1 - abs(t - at) / 0.075)
        cup = 0.022 * (w * w - 0.45) * (1 - t * 0.7) - 0.009 * math.exp(-(((abs(w) - 0.98) / 0.16) ** 2)) + 0.006 * math.exp(-(((w - 0.25 + t * 0.3) / 0.17) ** 2)) * (1 - t)
        return G(s * (c.x + cup * 0.35), c.y + w * half, c.z + cup)

    def inside(u, v, p):
        w = abs(v * 2 - 1)
        vein = max(0, 1 - abs(noise.noise(p * 40)) * 9) * 0.35
        return shade(mix(mix(sore, deep, vein), skin, min(1, max(0, (w - 0.55) * 2.6) + max(0, u - 0.75) * 2)), (0.62 + 0.55 * min(1, w * w + u * 0.6)) * (1 + 0.4 * noise.noise(p * 40)))

    outside = lambda u, v, p: shade(mix(skin, deep, 0.35 * (1 - u)), 1 + 0.5 * noise.noise(p * 30))
    if s > 0:
        shell(o, fn, 14, 10, inside, outside, 0.0055, "head", 1.15)
    else:
        shell(o, lambda u, v: fn(u, 1 - v), 14, 10, lambda u, v, p: inside(u, 1 - v, p), outside, 0.0055, "head", 1.15)


def shoulder_plates(o, rnd):
    """Stolen leather, in three plates one over the other, with studs and bone."""
    c, axis = V((0.176, 0.876, 0.030)), V((0.50, 0.866, 0.0))
    e1, e2 = V((0.866, -0.50, 0.0)), V((0, 0, 1))
    at = lambda a, th, r: c + (axis * math.cos(th) * 0.84 + (e1 * math.cos(a) + e2 * math.sin(a)) * math.sin(th)) * r
    for k, (a0, a1, r) in enumerate(((1.02, 1.72, 0.079), (0.60, 1.20, 0.085), (0.02, 0.78, 0.091))):
        lip = lambda v: 0.0035 * max(0, v - 0.7) / 0.3
        hue = of("leather", (0.092 - k * 0.006, 0.054, 0.031))
        fn = lambda u, v: G(*at(-u * math.tau, a0 + (a1 - a0) * v + 0.035 * math.sin(u * 31 + k) * v, r + lip(v)))
        shell(o, fn, 18, 3, lambda u, v, p: shade(hue, (0.75 + 0.75 * v * v) * (1 + 0.6 * noise.noise(p * 34))), shade(hue, 0.4), 0.006, "ua_l", 1.9)
        for j in range(7):
            q = at(j / 7 * math.tau + k * 0.4, a1 - 0.10, r + 0.003)
            o.lump(tuple(q), (0.0056, 0.0056, 0.0056), of("metal", (0.135, 0.115, 0.080)), "ua_l", 3, 6)
    for k in range(3):
        a = G(0.182 + k * 0.022, 0.936 - k * 0.006, 0.075 - k * 0.042)
        z = a + G(0.022 + k * 0.012, 0.070 - k * 0.006, 0.006 - k * 0.006)
        o.spike(a, z, 0.0125, IVORY, "ua_l", 7, G(0.006, 0, 0))
        o.b.tube([a - (z - a) * 0.05, a + (z - a) * 0.14], [0.0165, 0.0130], 7, shade(LEATHER, 0.8))
        o.tie("ua_l")


def wrappings(o, body, color):
    """Dirty bandage round the right forearm, each turn over the last."""
    a, b = G(-0.268, 0.575, 0.030), G(-0.284, 0.395, 0.108)
    d = (b - a).normalized()
    x = d.cross(V((0, 1, 0))).normalized()
    y = d.cross(x)
    for k in range(5):
        tone = shade(color, 0.62 + 0.12 * ((k * 2) % 3))

        def fn(u, v):
            t = u * math.tau
            r = x * math.cos(t) + y * math.sin(t)
            c = a.lerp(b, 0.10 + k * 0.17 + 0.05 * math.sin(t + k)) + d * v * 0.036
            hit = body.ray_cast(c + r * 0.09, -r, 0.09)
            return (hit[0] if hit[0] else c + r * 0.03) + r * (0.0075 - 0.0035 * v)

        shell(o, fn, 12, 2, tone, shade(tone, 0.5), 0.003, None, 1.5)


def baldric(o, body):
    """A strap from the left shoulder to the right hip and back again, stitched along both edges."""
    rough = [G(*p) for p in ((0.115, 0.945, 0.01), (0.09, 0.90, 0.10), (0.02, 0.81, 0.14), (-0.06, 0.70, 0.14), (-0.13, 0.60, 0.06), (-0.13, 0.57, -0.05), (-0.05, 0.66, -0.13), (0.03, 0.79, -0.13), (0.09, 0.91, -0.10))]
    line = [p.lerp(q, k / 5) for p, q in zip(rough, rough[1:] + rough[:1]) for k in range(5)]
    n = len(line)
    for _ in range(3):  # pulled tight over the skin
        line = [(line[i - 1] + line[i] * 2 + line[(i + 1) % n]) / 4 for i in range(n)]
        line = [body.find_nearest(p)[0] for p in line]
    lean = [body.find_nearest(p)[1] for p in line]
    for _ in range(3):
        lean = [(lean[i - 1] + lean[i] * 2 + lean[(i + 1) % n]).normalized() for i in range(n)]
        line = [(line[i - 1] + line[i] * 2 + line[(i + 1) % n]) / 4 for i in range(n)]

    def at(i, side, up):
        i %= n
        across = (line[(i + 1) % n] - line[i - 1]).cross(lean[i]).normalized()
        return line[i] + lean[i] * up + across * side

    hue = of("leather", (0.088, 0.052, 0.030))
    shell(o, lambda u, v: at(round(u * n), 0.017 - v * 0.034, 0.0125), n, 2, lambda u, v, p: shade(hue, (1.35 - 0.55 * (1 - abs(v * 2 - 1))) * (1 + 0.5 * noise.noise(p * 30))), shade(hue, 0.4), 0.007, None, 1.7)
    for i in range(n):
        for side in (-0.0125, 0.0125):
            p, q = at(i, side, 0.0135), at(i + 1, side, 0.0135)
            o.b.tube([p.lerp(q, 0.2), p.lerp(q, 0.75)], [0.0018] * 2, 3, of("cloth", (0.230, 0.190, 0.125)))
    o.tie()


def goblin(brute=False, archer=False):
    """The brute is on the same bones, with more on them. The game draws it half as big again."""
    parts = [
        Lump("hips", (0, 0.50, -0.03), (0.115, 0.085, 0.095)),
        Lump("spine", (0, 0.62, 0.02), (0.120, 0.120, 0.110)),  # a hungry pot belly
        Lump("chest", (0, 0.80, 0.01), (0.150, 0.125, 0.115)),
        Lump("chest", (0, 0.88, -0.03), (0.125, 0.075, 0.090)),  # hunch
        Capsule("neck", (0, 0.89, 0.06), 0.070, (0, 0.98, 0.17), 0.062),
        Lump("head", (0, 1.09, 0.20), (0.128, 0.115, 0.140)),
        Lump("head", (0, 1.02, 0.25), (0.112, 0.075, 0.110)),
        Lump("head", (0, 1.115, 0.315), (0.100, 0.026, 0.036)),  # brow
        Capsule("head", (0, 1.085, 0.335), 0.022, (0, 1.020, 0.405), 0.030),  # a long drooping nose
        Lump("head", (0, 0.985, 0.325), (0.075, 0.024, 0.045)),
    ]
    for side, s in (("l", 1), ("r", -1)):
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        parts += [
            Lump(ua, (s * 0.180, 0.860, 0.035), (0.062, 0.062, 0.062)),
            Capsule(ua, (s * 0.190, 0.840, 0.035), 0.044, (s * 0.265, 0.62, 0.01), 0.031),
            Capsule(fa, (s * 0.265, 0.62, 0.01), 0.032, (s * 0.285, 0.38, 0.115), 0.024),
            Lump(fa, (s * 0.270, 0.55, 0.045), (0.040, 0.070, 0.040)),
            Lump(hand, (s * 0.286, 0.335, 0.135), (0.030, 0.046, 0.042)),
            Lump("head", (s * 0.070, 1.045, 0.310), (0.036, 0.030, 0.032)),  # cheekbones
            Lump(th, (s * 0.098, 0.44, 0.0), (0.066, 0.085, 0.072)),
            Capsule(th, (s * 0.105, 0.42, 0.01), 0.056, (s * 0.135, 0.28, 0.07), 0.040),
            Capsule(sh, (s * 0.135, 0.28, 0.07), 0.039, (s * 0.125, 0.07, -0.035), 0.024),
            Lump(sh, (s * 0.133, 0.21, 0.02), (0.040, 0.065, 0.044)),
            Lump(ft, (s * 0.132, 0.030, 0.035), (0.045, 0.030, 0.085)),
        ]
        for k in range(3):
            parts.append(Capsule(ft, (s * (0.105 + k * 0.030), 0.024, 0.09), 0.018, (s * (0.100 + k * 0.040), 0.018, 0.145), 0.013))
            z = 0.112 + k * 0.030
            parts.append(Capsule(hand, (s * 0.308, 0.330, z), 0.015, (s * 0.300, 0.285, z + 0.006), 0.014))
            parts.append(Capsule(hand, (s * 0.300, 0.285, z + 0.006), 0.014, (s * 0.268, 0.284, z + 0.006), 0.012))

    fat = 1.26 if brute else 1.0
    if brute:
        parts = [heavier(p, fat if p.bone not in ("head", "neck") else 1.0) for p in parts]
        parts += [Lump("spine", (0, 0.60, 0.065), (0.150, 0.125, 0.125)), Capsule("chest", (-0.13, 0.90, 0.0), 0.080, (0.13, 0.90, 0.0), 0.080)]
    skin, deep, pale, sore = of("skin", (0.112, 0.142, 0.070)), of("skin", (0.042, 0.054, 0.030)), of("skin", (0.215, 0.205, 0.130)), of("skin", (0.17, 0.070, 0.050))

    if brute:
        skin, pale = of("skin", (0.110, 0.112, 0.082)), of("skin", (0.190, 0.165, 0.115))

    def hide(p, n):
        x, y, z = p.x, p.z, -p.y
        c = mix(skin, deep, min(1, max(0, 0.15 + n.z * 0.3 + (0.35 if n.y > 0.3 else 0) + 1.1 * noise.noise(p * 5))))
        if n.y < -0.2 and y < 0.95:
            c = mix(c, pale, min(0.5, -n.y * 0.5))
        if y < 0.12 or abs(x) > 0.25 and y < 0.42:
            c = mix(c, deep, 0.6)
        if y > 0.95 and z > 0.34:  # raw nose and lips
            c = mix(c, sore, 0.45)
        return shade(c, 1 + 0.5 * noise.noise(p * 18) + 0.3 * noise.noise(p * 45))

    o = Creature(GOBLIN_BONES, parts, 0.022)
    P, N, F, uv, red, o.b.relief = carve(parts, 0.0034, 14, 6000, lambda clay: flesh_out(clay, brute))
    o.b.add(P, [mix(hide(p, n), shade(sore, 1.15), 0.55 * r) for p, n, r in zip(P, N, red)], N, F, uv)
    o.tie()
    body = BVHTree.FromPolygons(P, F)
    rnd = random.Random(5)
    # Jaw: a wide mouth with too many teeth
    o.lump((0, 0.962, 0.262), (0.086, 0.034, 0.090), hide, "jaw", 7, 12)
    o.lump((0, 0.986, 0.272), (0.070, 0.010, 0.070), (0.050, 0.014, 0.012), "jaw", 4, 10)
    for s in (-1, 1):
        for k in range(4):
            a = 0.12 + k * 0.30
            x, z = math.sin(a) * 0.073, 0.264 + math.cos(a) * 0.080
            o.spike(G(s * x, 0.978, z), G(s * x * 1.03, 1.008 + rnd.uniform(-0.008, 0.012), z + 0.004), 0.0085, shade(IVORY, 0.85), "jaw", 4)
            if k:
                o.spike(G(s * (x - 0.012), 0.995, z), G(s * (x - 0.012), 0.962, z + 0.002), 0.0075, shade(IVORY, 0.8), "head", 4)
        o.lump((s * 0.050, 1.082, 0.322), (0.026, 0.021, 0.020), DARK, "head", 6, 9)
        o.lump((s * 0.050, 1.081, 0.331), (0.0165, 0.0145, 0.014), of("gloss", (0.66, 0.50, 0.08)), "head", 5, 8)
        o.lump((s * 0.049, 1.081, 0.3445), (0.0045, 0.010, 0.003), DARK, "head", 4, 6)
        # Lids, drawn down toward the nose in a scowl
        lid = lambda ps, r, c: (o.b.tube([G(s * x, y, z) for x, y, z in ps], r, 6, c), o.tie("head"))
        lid(((0.022, 1.083, 0.338), (0.036, 1.0915, 0.3445), (0.052, 1.0985, 0.3440), (0.068, 1.0995, 0.3330), (0.080, 1.0940, 0.3150)), [0.003, 0.0085, 0.0095, 0.0080, 0.003], shade(skin, 0.75))
        lid(((0.026, 1.074, 0.338), (0.040, 1.0675, 0.3430), (0.056, 1.0655, 0.3420), (0.071, 1.0730, 0.3290), (0.080, 1.0820, 0.3150)), [0.002, 0.0045, 0.0050, 0.0045, 0.002], mix(skin, sore, 0.6))
        o.spike(G(s * 0.050, 0.972, 0.330), G(s * 0.057, 1.020, 0.351), 0.0088, IVORY, "jaw", 6, G(s * 0.004, 0, 0.004))  # a tusk
        ear(o, s, skin, deep, sore)
        # Claws
        for k in range(3):
            z = 0.118 + k * 0.030
            o.spike(G(s * 0.272, 0.279, z), G(s * 0.246, 0.290, z + 0.002), 0.0080, CLAW, f"hand_{'l' if s > 0 else 'r'}", 5)
            x = 0.100 + k * 0.040
            o.spike(G(s * x, 0.023, 0.147), G(s * (x + 0.002), 0.010, 0.180), 0.0088, CLAW, f"ft_{'l' if s > 0 else 'r'}", 5, G(0, 0.006, 0))
    for k in range(30):  # greasy tufts down the back of the head
        a, back = rnd.uniform(-1.0, 1.0), rnd.uniform(0.02, 0.09)
        q = G(math.sin(a) * 0.080, 1.200 - abs(a) * 0.028 - back * 0.35, 0.185 - math.cos(a) * back)
        w = rnd.uniform(-0.025, 0.025)
        o.b.tube([q, q + G(math.sin(a) * 0.02 + w, 0.012, -0.035), q + G(math.sin(a) * 0.035 + w * 2, -0.045, -0.062), q + G(math.sin(a) * 0.04 + w, -0.10 - rnd.uniform(0, 0.06), -0.068)], [0.0085, 0.008, 0.005, 0.0008], 3, of("hair", shade((0.034, 0.029, 0.022), rnd.uniform(0.7, 1.5))))
    o.tie("head")
    # A rope for a belt, two strands twisted, with a knot in it
    ring = lambda a, y, r=0.0: G(math.sin(a) * (0.122 * fat + r + 0.02 * (fat > 1)), y, math.cos(a) * (0.105 * fat + r + 0.03 * (fat > 1)) - 0.02 + 0.03 * (fat > 1))
    hemp = of("cloth", (0.200, 0.155, 0.090))
    for strand in (0, math.pi):
        turn = lambda k: k / 60 * math.tau * 13 + strand
        o.b.tube([ring(k / 60 * math.tau, 0.535 + 0.0078 * math.sin(turn(k)), 0.010 + 0.0078 * math.cos(turn(k))) for k in range(61)], [0.0088] * 61, 4, hemp)
    knot = ring(0.5, 0.535, 0.020)
    for k in range(2):
        e = knot + G(0.012 + k * 0.022, -0.060 - k * 0.025, 0.010)
        o.b.tube([knot, knot.lerp(e, 0.5) + G(0, 0, 0.010), e, e - G(0, 0.018, 0)], [0.0085, 0.0075, 0.0080, 0.0125], 5, hemp)
    o.lump((knot.x, knot.z, -knot.y), (0.019, 0.016, 0.013), hemp, "hips", 5, 8)
    o.tie("hips")
    # The loincloth: a ragged under layer, and scraps of other hides over it
    for k in range(13):
        over = k >= 7
        a = (k - 7 + 0.35) / 6 * math.tau if over else k / 7 * math.tau
        side = "th_l" if math.sin(a) > 0.5 else "th_r" if math.sin(a) < -0.5 else None
        L = (rnd.uniform(0.10, 0.15) if over else rnd.uniform(0.16, 0.22)) * (0.8 if abs(math.sin(a)) > 0.8 else 1)
        half, r = (0.40, 0.016) if over else (0.52, 0.008)
        hue = of("leather", ((0.100, 0.060, 0.034), (0.062, 0.050, 0.040), (0.120, 0.088, 0.052))[k % 3])
        tatter(o, (ring(a - half, 0.533, r), ring(a + half, 0.533, r)), G(math.sin(a) * 0.05, -L, math.cos(a) * 0.05), shade(hue, 1.25 if over else 0.8), (lambda _, q=side: {"hips": 0.5, q: 0.5}) if side else "hips", rnd)
    shoulder_plates(o, rnd)
    wrappings(o, body, hemp)
    if brute:
        return armed(o, rnd)
    baldric(o, body)
    o.lump((0.0, 0.775, 0.142), (0.024, 0.027, 0.022), IVORY, "chest", 6, 8)  # a bird skull charm
    o.spike(G(0, 0.768, 0.155), G(0, 0.750, 0.198), 0.011, shade(IVORY, 0.8), "chest", 5)
    if archer:
        return with_bow(o, rnd)
    # The cleaver: somebody's hoe blade, once
    a, z = G(-0.285, 0.302, 0.075), G(-0.292, 0.300, 0.265)
    o.b.tube([a, a.lerp(z, 0.5), z], [0.012, 0.013, 0.012], 6, (0.12, 0.088, 0.06))
    steel = of("metal", (0.105, 0.095, 0.085))
    blade = [G(-0.292, 0.268, 0.255), G(-0.292, 0.232, 0.330), G(-0.292, 0.245, 0.500), G(-0.292, 0.300, 0.560), G(-0.292, 0.335, 0.470), G(-0.292, 0.332, 0.255)]
    o.tie("hand_r")
    quad(o, blade, steel, "hand_r", 0.006)
    n = len(blade)
    for i in range(n):  # rusted edge all round
        p, q = blade[i], blade[(i + 1) % n]
        o.b.tube([p, q], [0.0065, 0.0065], 4, RUST if i > 2 else shade(steel, 2.2))
    o.tie("hand_r")
    o.export(OUT, "goblin", 0.18, 0.42)


# --------------------------------------------------------------------------
# A Morvane who will not stay buried: dried out, in the rags of good clothes.

ZOMBIE_BONES = [
    ("hips", None, (0, 0.95, 0), (0, 1.06, 0)),
    ("spine", "hips", (0, 1.06, 0), (0, 1.24, 0.01)),
    ("chest", "spine", (0, 1.24, 0.01), (0, 1.46, 0.03)),
    ("neck", "chest", (0, 1.46, 0.035), (0, 1.55, 0.08)),
    ("head", "neck", (0, 1.55, 0.08), (0, 1.78, 0.10)),
    ("jaw", "head", (0, 1.60, 0.10), (0, 1.535, 0.19)),
] + limbs([
    ("ua", "chest", (0.175, 1.42, 0.015), (0.225, 1.14, 0.0)),
    ("fa", "ua", (0.225, 1.14, 0.0), (0.250, 0.88, 0.05)),
    ("hand", "fa", (0.250, 0.88, 0.05), (0.255, 0.76, 0.08)),
    ("th", "hips", (0.088, 0.93, 0.0), (0.100, 0.50, 0.02)),
    ("sh", "th", (0.100, 0.50, 0.02), (0.105, 0.09, -0.02)),
    ("ft", "sh", (0.105, 0.09, -0.02), (0.115, 0.025, 0.12)),
])


def zombie():
    parts = [
        Lump("hips", (0, 0.97, 0.0), (0.135, 0.085, 0.085)),
        Capsule("spine", (0, 1.02, -0.012), 0.072, (0, 1.22, -0.012), 0.076),  # belly gone, only the spine's column
        Lump("chest", (0, 1.33, 0.010), (0.142, 0.140, 0.098)),
        Capsule("neck", (0, 1.43, 0.015), 0.060, (0, 1.58, 0.075), 0.050),
        Lump("head", (0, 1.700, 0.090), (0.076, 0.094, 0.098)),
        Lump("head", (0, 1.640, 0.140), (0.052, 0.050, 0.046)),
        Lump("head", (0, 1.712, 0.172), (0.058, 0.013, 0.016)),  # brow
        Capsule("head", (0, 1.690, 0.180), 0.010, (0, 1.655, 0.192), 0.011),  # what is left of the nose
    ]
    for side, s in (("l", 1), ("r", -1)):
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        parts += [
            Capsule("chest", (s * 0.03, 1.445, 0.0), 0.034, (s * 0.165, 1.430, 0.012), 0.038),
            Lump(ua, (s * 0.178, 1.420, 0.012), (0.044, 0.044, 0.044)),
            Capsule(ua, (s * 0.182, 1.40, 0.012), 0.034, (s * 0.225, 1.14, 0.0), 0.026),
            Capsule(fa, (s * 0.225, 1.14, 0.0), 0.028, (s * 0.250, 0.89, 0.048), 0.020),
            Lump(hand, (s * 0.252, 0.845, 0.058), (0.018, 0.045, 0.034)),
            Lump("head", (s * 0.042, 1.668, 0.158), (0.020, 0.016, 0.018)),
            Capsule(th, (s * 0.085, 0.93, 0.0), 0.066, (s * 0.100, 0.50, 0.02), 0.040),
            Capsule(sh, (s * 0.100, 0.50, 0.02), 0.041, (s * 0.105, 0.10, -0.02), 0.027),
            Lump(sh, (s * 0.103, 0.38, -0.012), (0.040, 0.095, 0.042)),
            Capsule(sh, (s * 0.105, 0.12, -0.020), 0.030, (s * 0.107, 0.045, -0.015), 0.034),
            Lump(ft, (s * 0.110, 0.036, 0.045), (0.040, 0.034, 0.100)),
        ]
        for k in range(4):  # long fingers, half curled
            z = 0.028 + k * 0.020
            parts.append(Capsule(hand, (s * 0.254, 0.815, z), 0.0095, (s * 0.256, 0.760, z + 0.012), 0.008))
            parts.append(Capsule(hand, (s * 0.256, 0.760, z + 0.012), 0.008, (s * 0.244, 0.718, z + 0.020), 0.0055))
        parts.append(Capsule(hand, (s * 0.246, 0.850, 0.088), 0.010, (s * 0.238, 0.795, 0.112), 0.007))

    skin, dark, bone = of("skin", (0.155, 0.148, 0.112)), (0.052, 0.045, 0.034), of("bone", (0.330, 0.290, 0.200))
    coat, trim, hose = of("cloth", (0.072, 0.026, 0.026)), of("cloth", (0.150, 0.112, 0.045)), of("cloth", (0.050, 0.046, 0.042))

    def flesh(p, n):
        y, z = p.z, -p.y
        c = mix(skin, dark, min(1, max(0, 0.2 + 1.5 * noise.noise(p * 7) + (0.25 if n.z < -0.2 else 0))))
        if 1.2 < y < 1.42 and z > 0.02 and abs(p.x) < 0.13:  # ribs through the open coat
            c = mix(c, bone, max(0, math.sin(y * 150)) * 0.8) if math.sin(y * 150) > 0 else shade(dark, 0.6)
        if y > 1.55 and noise.noise(p * 13) > 0.12:
            c = mix(c, bone, 0.7)
        if y < 0.94 and y > 0.10:
            worn = noise.noise(p * 6) + 0.4 * noise.noise(p * 17)
            c = mix(hose, dark, 0.3) if worn < 0.22 else c
        return shade(c, 1 + 0.5 * noise.noise(p * 20) + 0.3 * noise.noise(p * 50))

    o = Creature(ZOMBIE_BONES, parts, 0.026)
    P, N, F = fuse(parts, 0.0115, 3, 5200)
    P = [p + n * (0.004 * noise.noise(p * 15) + (0.006 * math.sin(p.z * 150) if 1.2 < p.z < 1.42 and -p.y > 0.02 and abs(p.x) < 0.13 else 0)) for p, n in zip(P, N)]
    o.b.add(P, [flesh(p, n) for p, n in zip(P, N)], N, F)
    o.tie()
    rnd = random.Random(9)
    # A slack jaw, and lights where the eyes were
    o.lump((0, 1.575, 0.128), (0.046, 0.018, 0.052), flesh, "jaw", 6, 10)
    o.lump((0, 1.590, 0.134), (0.036, 0.006, 0.040), DARK, "jaw", 4, 9)
    o.lump((0, 1.612, 0.150), (0.036, 0.018, 0.034), DARK, "head", 5, 9)
    for s in (-1, 1):
        for k in range(4):
            a = 0.12 + k * 0.32
            x, z = math.sin(a) * 0.036, 0.142 + math.cos(a) * 0.036
            o.spike(G(s * x, 1.588, z), G(s * x, 1.604, z + 0.001), 0.0048, bone, "jaw", 4)
            o.spike(G(s * x, 1.622, z + 0.006), G(s * x, 1.604, z + 0.007), 0.0048, bone, "head", 4)
        o.lump((s * 0.031, 1.690, 0.166), (0.020, 0.0165, 0.018), DARK, "head", 6, 9)
        o.lump((s * 0.031, 1.689, 0.1795), (0.0072, 0.0066, 0.005), of("gloss", (0.55, 0.85, 0.62)), "head", 4, 7)
    for k in range(70):  # hair that kept growing
        a = rnd.uniform(-2.5, 2.5)
        q = G(math.sin(a) * 0.066, 1.755 + rnd.uniform(-0.02, 0.02), 0.075 - math.cos(a) * 0.070)
        out = G(math.sin(a) * 0.05, -0.02, -math.cos(a) * 0.05)
        L = rnd.uniform(0.12, 0.26)
        o.b.tube([q, q + out * 0.8 - G(0, 0.05, 0), q + out * 1.2 - G(0, L, 0)], [0.004, 0.0035, 0.001], 3, shade((0.10, 0.092, 0.078), rnd.uniform(0.6, 1.3)))
    o.tie("head")
    # The coat: open at the front, high collar, tarnished edging, hanging in strips below the belt
    front = 0.55
    ringed = lambda a, y, w, d, z0: G(math.sin(a) * w, y, math.cos(a) * d + z0)
    rows = [(1.535, 0.082, 0.078, 0.030), (1.475, 0.088, 0.078, 0.016), (1.450, 0.172, 0.088, 0.008), (1.38, 0.168, 0.118, 0.010), (1.27, 0.160, 0.118, 0.008), (1.14, 0.132, 0.106, 0.0), (1.02, 0.150, 0.110, 0.0), (0.95, 0.162, 0.120, 0.0)]
    n = 22
    PP, CC, NN = [], [], []
    for j, (y, w, d, z0) in enumerate(rows):
        for i in range(n + 1):
            a = front * (0.75 + 0.8 * (y - 0.95)) + (math.tau - 2 * front * (0.75 + 0.8 * (y - 0.95))) * i / n
            p = ringed(a, y, w, d, z0)
            p += (p - G(0, y, z0)).normalized() * 0.008 * noise.noise(p * 14)
            PP.append(p)
            NN.append(p - G(0, y - 0.02, z0))
            edge = i in (0, n)
            CC.append(shade(trim if edge else coat, 0.9 + 0.9 * noise.noise(p * 9) + 0.4 * noise.noise(p * 40)))
    holes = lambda i, j: noise.noise(V((i * 0.9, j * 1.3, 4))) > 0.42
    FF = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(len(rows) - 1) for i in range(n) if not holes(i, j)]
    o.b.add(PP, CC, NN, FF)
    o.tie()
    for k in range(12):
        a = front * 0.8 + (math.tau - 1.6 * front) * (k + 0.5) / 12
        q = lambda da: ringed(a + da, 0.955, 0.162, 0.120, 0)
        L = rnd.uniform(0.18, 0.42)
        side = "th_l" if math.sin(a) > 0 else "th_r"
        rag(o, (q(-0.24), q(0.24)), G(math.sin(a) * 0.05, -L, math.cos(a) * 0.05), shade(coat, rnd.uniform(0.7, 1.4)), lambda p, s=side: {"hips": max(0.35, 1 - (0.955 - p.z) * 2.4), s: min(0.65, (0.955 - p.z) * 2.4)}, rnd, 4)
    rag(o, (G(-0.085, 1.07, 0.118), G(0.085, 1.07, 0.118)), G(0, -0.42, 0.02), shade(trim, 0.45), lambda p: {"hips": 0.7, "th_l": 0.15, "th_r": 0.15}, rnd, 5)
    for s in (-1, 1):  # sleeves in ruins
        A, B = G(s * 0.182, 1.41, 0.012), G(s * 0.225, 1.14, 0.0)
        o.b.tube([A.lerp(B, t) for t in (-0.05, 0.15, 0.5, 0.9)], [0.050, 0.058, 0.052, 0.056], 10, coat)
        o.tie(f"ua_{'l' if s > 0 else 'r'}")
        for k in range(6):
            a = k / 6 * math.tau
            p = lambda t: B.lerp(A, 0.1) + G(math.cos(a + t) * 0.054, 0, math.sin(a + t) * 0.054)
            rag(o, (p(-0.45), p(0.45)), G(0, -rnd.uniform(0.05, 0.16), 0), shade(coat, rnd.uniform(0.7, 1.3)), f"fa_{'l' if s > 0 else 'r'}", rnd, 3)
    o.b.tube([ringed(k / 20 * math.tau, 1.075, 0.146, 0.114, 0) for k in range(21)], [0.016] * 21, 5, LEATHER)
    o.b.box(G(-0.026, 1.075, 0.126), G(0.026, 1.075, 0.126), 0.014, 0.044, shade(trim, 1.4), 1)
    o.tie("hips")
    o.export(OUT, "zombie", 0.24, 0.42)


MAKE = {"goblin": goblin, "brute": lambda: goblin(True), "goblinArcher": lambda: goblin(archer=True), "zombie": zombie}
for name in sys.argv[1:] or MAKE:
    noise.seed_set(1)
    MAKE[name]()

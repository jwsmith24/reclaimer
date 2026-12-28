"""Builds the goblin and the crypt's restless dead in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py

Writes public/models/creatures/goblin.glb, brute.glb, goblinArcher.glb and zombie.glb, made and posed the same way as the
wolf and the ogre (see art/creatures.py).
"""
import copy
import math
import random

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

from body import Capsule, Creature, G, Lump, fuse
from kit import mix, of, out_dir, shade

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
    skin, deep, pale, sore = of("skin", (0.128, 0.142, 0.082)), of("skin", (0.050, 0.056, 0.034)), of("skin", (0.215, 0.205, 0.130)), of("skin", (0.17, 0.070, 0.050))

    if brute:
        skin, pale = of("skin", (0.110, 0.112, 0.082)), of("skin", (0.190, 0.165, 0.115))

    def hide(p, n):
        x, y, z = p.x, p.z, -p.y
        c = mix(skin, deep, min(1, max(0, 0.15 + n.z * 0.3 + (0.35 if n.y > 0.3 else 0) + 1.1 * noise.noise(p * 5))))
        if n.y < -0.2 and y < 0.95:
            c = mix(c, pale, min(0.8, -n.y * 0.8))
        if y < 0.12 or abs(x) > 0.25 and y < 0.42:
            c = mix(c, deep, 0.6)
        if y > 0.95 and z > 0.34:  # raw nose and lips
            c = mix(c, sore, 0.45)
        return shade(c, 1 + 0.5 * noise.noise(p * 18) + 0.3 * noise.noise(p * 45))

    o = Creature(GOBLIN_BONES, parts, 0.022)
    P, N, F = fuse(parts, 0.0125, 4, 4200)
    P = [p + n * (0.005 * noise.noise(p * 16) + 0.004 * noise.noise(p * 38)) for p, n in zip(P, N)]
    o.b.add(P, [hide(p, n) for p, n in zip(P, N)], N, F)
    o.tie()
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
        # Ears: long, thin and torn
        droop = -0.015 if s > 0 else -0.055
        c = shade(skin, 1.05)
        root0, root1 = G(s * 0.112, 1.120, 0.185), G(s * 0.112, 1.050, 0.200)
        quad(o, [root0, root1, G(s * 0.205, 1.070 + droop, 0.150), G(s * 0.300, 1.150 + droop * 2, 0.085), G(s * 0.205, 1.160 + droop, 0.135)], c, "head", 0.006)
        quad(o, [root0.lerp(root1, 0.3), root0.lerp(root1, 0.8), G(s * 0.200, 1.090 + droop, 0.160), G(s * 0.255, 1.128 + droop * 1.6, 0.128)], mix(c, sore, 0.6), "head", 0.0085)
    for k in range(16):  # greasy tufts down the back of the head
        a = rnd.uniform(-0.9, 0.9)
        q = G(math.sin(a) * 0.085, 1.195 - abs(a) * 0.03, 0.17 - math.cos(a) * 0.07)
        o.b.tube([q, q + G(math.sin(a) * 0.03, 0.02, -0.06), q + G(math.sin(a) * 0.05, -0.08 - rnd.uniform(0, 0.05), -0.10)], [0.008, 0.006, 0.001], 3, (0.03, 0.026, 0.02))
    o.tie("head")
    # Belt, loincloth, one shoulder of stolen leather
    ring = lambda a, y, r=0.0: G(math.sin(a) * (0.122 * fat + r + 0.02 * (fat > 1)), y, math.cos(a) * (0.105 * fat + r + 0.03 * (fat > 1)) - 0.02 + 0.03 * (fat > 1))
    o.b.tube([ring(k / 18 * math.tau, 0.535, 0.006) for k in range(19)], [0.014] * 19, 5, (0.17, 0.13, 0.08))
    o.tie("hips")
    for k in range(9):
        a = k / 9 * math.tau
        side = "th_l" if math.sin(a) > 0.5 else "th_r" if math.sin(a) < -0.5 else None
        L = rnd.uniform(0.13, 0.20) if abs(math.sin(a)) < 0.8 else 0.12
        rag(o, (ring(a - 0.36, 0.535, 0.010), ring(a + 0.36, 0.535, 0.010)), G(math.sin(a) * 0.05, -L, math.cos(a) * 0.05), shade(LEATHER, rnd.uniform(0.8, 1.7)), (lambda _, q=side: {"hips": 0.5, q: 0.5}) if side else "hips", rnd, 3)
    o.lump((0.178, 0.880, 0.030), (0.082, 0.060, 0.080), lambda p, n: shade(LEATHER, 1.2 + noise.noise(p * 30)), "ua_l", 6, 10)
    for k in range(3):
        o.spike(G(0.17 + k * 0.02, 0.93, 0.07 - k * 0.04), G(0.19 + k * 0.03, 0.99, 0.075 - k * 0.045), 0.010, IVORY, "ua_l", 5)
    if brute:
        return armed(o, rnd)
    pts = [G(0.15, 0.93, 0.02), G(0.06, 0.86, 0.125), G(-0.07, 0.72, 0.125), G(-0.125, 0.62, 0.05)]
    o.b.tube(pts, [0.012] * 4, 5, LEATHER)
    o.tie()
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


noise.seed_set(1)
for make in (goblin, lambda: goblin(True), lambda: goblin(archer=True), zombie):
    make()

"""Builds those who still guard the dwarves' foundry in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/foundry.py

Writes public/models/creatures/ashenWarrior.glb: bones in what is left of a suit of plate, with a fire where the heart was.
It stands on the hero's bones, so the hero's clips fit it.
"""
import math
import random
import sys

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

from body import Capsule, Creature, G, Lump
from gear import RUST, cloth_shell, lathe, loft, shell, tatter
from kit import mix, of, out_dir, shade
from sculpt import carve

OUT = out_dir("creatures")
DARK = (0.010, 0.008, 0.007)
BONE, CHAR = of("bone", (0.340, 0.262, 0.160)), of("bone", (0.030, 0.024, 0.020))
IRON, EDGE = of("scorched", (0.050, 0.046, 0.045)), of("scorched", (0.105, 0.092, 0.084))
LEATHER = of("leather", (0.050, 0.032, 0.022))
RED, WHITE = of("fire", (0.34, 0.026, 0.002)), of("fire", (0.90, 0.205, 0.018))
SIDES = (("l", 1), ("r", -1))

BONES = [
    ("hips", None, (0, 0.98, 0), (0, 1.10, 0)),
    ("spine", "hips", (0, 1.10, 0), (0, 1.28, 0)),
    ("chest", "spine", (0, 1.28, 0), (0, 1.50, -0.01)),
    ("neck", "chest", (0, 1.50, -0.015), (0, 1.61, 0.0)),
    ("head", "neck", (0, 1.61, 0.0), (0, 1.86, 0.0)),
    ("jaw", "head", (0, 1.675, 0.0), (0, 1.62, 0.08)),
]
for side, s in SIDES:
    BONES += [
        (f"ua_{side}", "chest", (s * 0.195, 1.45, -0.01), (s * 0.27, 1.19, -0.02)),
        (f"fa_{side}", f"ua_{side}", (s * 0.27, 1.19, -0.02), (s * 0.325, 0.95, 0.03)),
        (f"hand_{side}", f"fa_{side}", (s * 0.325, 0.95, 0.03), (s * 0.335, 0.85, 0.05)),
        (f"th_{side}", "hips", (s * 0.095, 0.96, 0), (s * 0.105, 0.52, 0.01)),
        (f"sh_{side}", f"th_{side}", (s * 0.105, 0.52, 0.01), (s * 0.11, 0.09, -0.03)),
        (f"ft_{side}", f"sh_{side}", (s * 0.11, 0.09, -0.03), (s * 0.115, 0.03, 0.11)),
    ]

# Turned to stay upright, whatever the arm it is strapped to does
BONES.append(("shield", "fa_l", (0.345, 1.045, 0.020), (0.345, 1.145, 0.020)))


def ember(p, n=None):
    """Coals: nearly white where it is hottest, and crusted over in places."""
    k = 0.5 + 1.3 * noise.noise(p * 26) + 0.6 * noise.noise(p * 60)
    return mix(RED, WHITE, min(1, max(0, k)))


def forged(p):
    """Plate that has been through the fire: sooty, rusted, and cracked."""
    rust = max(0, min(0.45, -0.05 + 1.3 * noise.noise(p * 9) + 0.8 * noise.noise(p * 34)))
    return shade(mix(IRON, RUST, rust), max(0.35, 1 + 1.1 * noise.noise(p * 14) + 0.5 * noise.noise(p * 48)))


def skeleton():
    parts = [
        Lump("head", (0, 1.752, -0.004), (0.074, 0.078, 0.090)),
        Lump("head", (0, 1.722, 0.052), (0.056, 0.040, 0.036)),
        Lump("head", (0, 1.678, 0.060), (0.034, 0.028, 0.030)),
        Lump("head", (0, 1.752, 0.074), (0.050, 0.011, 0.012)),
        Lump("jaw", (0, 1.620, 0.054), (0.035, 0.014, 0.033)),
        Lump("jaw", (0, 1.630, 0.051), (0.0345, 0.0105, 0.0385)),
        Lump("head", (0, 1.669, 0.053), (0.0355, 0.0100, 0.0390)),
        Lump("hips", (0, 1.000, -0.045), (0.050, 0.060, 0.026)),
    ]
    parts += [Capsule("spine", (0, 1.02, -0.020), 0.022, (0, 1.26, -0.012), 0.022), Capsule("neck", (0, 1.46, -0.022), 0.024, (0, 1.68, -0.004), 0.024)]
    for k in range(5):
        bone, y = "hips" if k < 1 else "spine", 1.070 + k * 0.040
        parts += [Lump(bone, (0, y, -0.008), (0.040, 0.0165, 0.034)), Capsule(bone, (-0.056, y - 0.002, -0.026), 0.0085, (0.056, y - 0.002, -0.026), 0.0085), Capsule(bone, (0, y, -0.030), 0.009, (0, y - 0.012, -0.066), 0.007)]
    for k in range(5):
        parts.append(Lump("neck", (0, 1.530 + k * 0.030, -0.018 + k * 0.003), (0.036, 0.0125, 0.034)))
    for side, s in SIDES:
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        c = lambda bone, a, ra, b, rb: parts.append(Capsule(bone, (s * a[0], *a[1:]), ra, (s * b[0], *b[1:]), rb))
        m = lambda bone, at, r: parts.append(Lump(bone, (s * at[0], *at[1:]), r))
        c("head", (0.050, 1.706, 0.056), 0.0125, (0.074, 1.720, 0.004), 0.009)  # cheekbones
        c("jaw", (0.062, 1.690, 0.002), 0.009, (0.052, 1.632, 0.012), 0.010)
        c("jaw", (0.052, 1.632, 0.012), 0.010, (0.022, 1.618, 0.064), 0.011)
        c("hips", (0.030, 1.030, -0.050), 0.020, (0.112, 1.070, -0.010), 0.019)
        c("hips", (0.112, 1.070, -0.010), 0.019, (0.108, 1.000, 0.030), 0.016)
        c("hips", (0.090, 0.965, 0.012), 0.024, (0.014, 0.940, 0.050), 0.014)
        m(ua, (0.200, 1.446, -0.010), (0.030, 0.030, 0.030))
        c(ua, (0.206, 1.43, -0.011), 0.019, (0.264, 1.215, -0.02), 0.016)
        m(ua, (0.269, 1.196, -0.020), (0.030, 0.021, 0.021))
        c(fa, (0.279, 1.175, -0.022), 0.012, (0.334, 0.970, 0.030), 0.012)
        c(fa, (0.262, 1.180, -0.010), 0.014, (0.314, 0.970, 0.030), 0.010)
        m(hand, (0.326, 0.935, 0.034), (0.017, 0.018, 0.024))
        m(th, (0.110, 0.945, 0.002), (0.034, 0.032, 0.032))
        c(th, (0.114, 0.93, 0.004), 0.021, (0.106, 0.565, 0.012), 0.020)
        m(th, (0.106, 0.542, 0.010), (0.038, 0.027, 0.032))
        m(sh, (0.106, 0.500, 0.008), (0.036, 0.022, 0.030))
        m(ft, (0.111, 0.060, -0.020), (0.030, 0.050, 0.040))
        # Closed round a hilt, and round the bar of a shield
        for k in range(4):
            z = 0.022 + k * 0.021
            c(hand, (0.330, 0.925, 0.028 + k * 0.006), 0.0075, (0.346, 0.868, z), 0.0085)
            c(hand, (0.346, 0.868, z), 0.0085, (0.340, 0.832, z + 0.003), 0.0080)
            c(hand, (0.340, 0.832, z + 0.003), 0.0080, (0.316, 0.830, z + 0.004), 0.0070)
        c(hand, (0.316, 0.915, 0.050), 0.0085, (0.306, 0.872, 0.074), 0.0085)
        c(hand, (0.306, 0.872, 0.074), 0.0080, (0.322, 0.845, 0.090), 0.0065)
    return parts


def weathered(clay):
    """Sockets, sutures, teeth and pits: what makes bone of it."""
    groove, ridge = clay.groove, clay.ridge
    groove([(0.002, 1.702, 0.10), (0, 1.716, 0.10)], 0.0070, 0.0130, 0.1)
    for s in (-1, 1):
        S = lambda *pts: [(s * x, y, z) for x, y, z in pts]
        groove(S((0.024, 1.730, 0.10), (0.037, 1.728, 0.095)), 0.0165, 0.0210, 0.1)
        ridge(S((0.010, 1.750, 0.09), (0.034, 1.756, 0.085), (0.060, 1.742, 0.060)), 0.0060, 0.0060)
        groove(S((0.050, 1.690, 0.060), (0.058, 1.700, 0.030)), 0.0110, 0.0100, 0.1)
        groove(S((0.074, 1.755, 0.040), (0.078, 1.740, 0.010)), 0.0160, 0.0060, 0.1)
        groove(S((0.006, 1.83, 0.04), (0.030, 1.822, 0.00), (0.020, 1.828, -0.04)), 0.0022, 0.0026)
        for k in range(4):  # roots, showing through
            x = 0.0046 + k * 0.0078
            ridge(S((x, 1.690, 0.095 - k * k * 0.002), (x, 1.674, 0.095 - k * k * 0.002)), 0.0026, 0.0018)
        for a, b, w in (((0.118, 0.90, 0.03), (0.106, 0.60, 0.035), 0.004), ((0.21, 1.40, 0.02), (0.26, 1.24, 0.01), 0.0035)):
            ridge(S(a, b), w, 0.0030)
    clay.texture(lambda p, n: 0.0016 * noise.noise(p * 22) + 0.0011 * noise.noise(p * 70) - 0.0022 * max(0, noise.noise(p * 45) - 0.35) * 3)


def ring(rows, at_zero=1.0):
    """A tube through rings of (height, half width, half depth, how far forward), top first: takes an angle, 0 being the front, and how far down it is."""
    def fn(a, v):
        j = min(len(rows) - 2, int(v * (len(rows) - 1)))
        f = v * (len(rows) - 1) - j
        y, w, d, z = (p + (q - p) * f for p, q in zip(rows[j], rows[j + 1]))
        return G(math.sin(a) * w, y, math.cos(a) * d + z)
    return fn


def rim(o, pts, r):
    """A rolled edge, hammered by hand: thicker here than there, and never quite true."""
    off = lambda p: V((noise.noise(p * 31), noise.noise(p * 31 + V((5, 0, 0))), noise.noise(p * 31 + V((0, 7, 0))))) * r * 0.7
    o.b.tube([p + off(p) for p in pts], [r * (1.35 + 0.7 * noise.noise(p * 23)) for p in pts], 4, EDGE)


def plate(o, bone, A, B, rows, arc, nu, nv, thick=0.0045, tip=(0, 0), rolled=True, tone=1.0, flare=0.0):
    """Plate round a limb from A to B. `rows` are (how far along, radius to the side, radius to the front), and `arc` the angles it covers, 0 being the front. `tip` draws the middle of its upper and lower edge out to a point, and `flare` turns the lower edge outward."""
    long = (B - A).length
    d = (B - A).normalized()
    front = (G(0, 0, 1) - d * d.dot(G(0, 0, 1))).normalized()
    left = d.cross(front)
    if left.x < 0:
        left = -left
    mid, half = (arc[0] + arc[1]) / 2, (arc[1] - arc[0]) / 2

    def fn(u, v):
        a = arc[1] + (arc[0] - arc[1]) * u
        j = min(len(rows) - 2, int(v * (len(rows) - 1)))
        f = v * (len(rows) - 1) - j
        t, w, r = (p + (q - p) * f for p, q in zip(rows[j], rows[j + 1]))
        point = max(0, 1 - abs(a - mid) / min(half, 1.3)) ** 1.3
        t += (tip[1] * point * v**2 - tip[0] * point * (1 - v) ** 2) / long
        out = left * math.sin(a) + front * math.cos(a)
        k = 1 + 0.05 * noise.noise(A * 7 + V((a * 1.5, v * 3, 0)))
        return A.lerp(B, t) + (left * math.sin(a) * w + front * math.cos(a) * r) * k + out * (flare * v**3 + (tip[0] * (1 - v) ** 3 + tip[1] * v**3) * point * 0.25)

    shell(o, fn, nu, nv, lambda u, v, p: shade(forged(p), tone * (1.5 if v < 0.06 or v > 0.94 else 1)), lambda u, v, p: shade(IRON, 0.3), thick, bone, 1.9)
    if rolled:
        for v in (0, 1):
            rim(o, [fn(k / nu, v) for k in range(nu + 1)], 0.0045)
            o.tie(bone)


def rivet(o, p, bone, r=0.0052, c=None):
    o.lump((p.x, p.z, -p.y), (r, r, r), c or shade(IRON, 2.0), bone, 3, 6)


def horn(o, a, z, w, bone, bow=V((0, 0, 0)), color=None, flat=0.55):
    """A spike of iron, four-sided and a little curved."""
    d = (z - a).normalized()
    x = d.cross(G(0, 0, 1) if abs(d.y) < 0.8 else G(1, 0, 0)).normalized()
    y = d.cross(x)
    rows = []
    for k in range(5):
        t = k / 4
        c = a.lerp(z, t) + bow * math.sin(t * math.pi)
        r = w * (1 - t) ** 0.8 + 0.0006
        rows.append([c + x * r, c + y * r * flat, c - x * r, c - y * r * flat])
    loft(o, rows, lambda p, i, k: shade(color or forged(p), 0.9 + 0.35 * i), bone)


def warrior():
    parts, rnd = skeleton(), random.Random(11)

    def bone(p, n):
        # Burnt black where it is nearest the fire, and clean on the skull
        y = p.z
        burnt = 0.18 + 1.1 * noise.noise(p * 8) + 0.6 * noise.noise(p * 25) + (0.6 if 1.26 < y < 1.60 else 0) - (0.25 if y > 1.6 else 0)
        return shade(mix(BONE, CHAR, min(0.92, max(0, burnt))), 1 + 0.4 * noise.noise(p * 40))

    o = Creature(BONES, parts, 0.010)
    P, N, F, uv, _, o.b.relief = carve(parts, 0.0034, 6, 4800, weathered)
    o.b.add(P, [bone(p, n) for p, n in zip(P, N)], N, F, uv)
    o.tie()
    # What looks out of the skull: a coal, far back in the dark
    for s in (-1, 1):
        def glare(p, n, s=s):
            d = math.hypot(p.x - s * 0.029, (p.z - 1.728) * 1.15) / 0.0165
            return mix(of("fire", (0.012, 0.002, 0.001)), WHITE, max(0, 1 - d * 1.25) ** 1.6)

        o.lump((s * 0.030, 1.729, 0.066), (0.0185, 0.0155, 0.0120), glare, "head", 10, 14)
    teeth(o, rnd)
    breastplate(o)
    # A yoke over the shoulders, coming to a point on the breast, and a collar standing on it
    yoke = ring([(1.515, 0.082, 0.080, -0.006), (1.490, 0.122, 0.096, -0.004), (1.455, 0.158, 0.116, 0.000)])

    def yoked(u, v):
        a = -(u * math.tau - math.pi)
        p = yoke(a, v)
        return p + G(0, -0.058 * v**2 * math.exp(-((a / 0.30) ** 2)), 0.016 * v * math.exp(-((a / 0.30) ** 2)))

    shell(o, yoked, 36, 5, lambda u, v, p: shade(forged(p), 1.5 if v > 0.9 else 1), lambda u, v, p: shade(IRON, 0.3), 0.005, "chest", 1.8)
    rim(o, [yoked(k / 36, 1) for k in range(37)], 0.0050)
    collar = ring([(1.560, 0.100, 0.094, -0.010), (1.535, 0.084, 0.082, -0.008), (1.508, 0.084, 0.082, -0.006)])
    low = lambda u, v: collar(-u * math.tau, v) - G(0, 0.024 * (1 - v) * (0.5 + 0.5 * math.cos(u * math.tau)), 0)
    shell(o, low, 26, 3, lambda u, v, p: forged(p), lambda u, v, p: shade(IRON, 0.35), 0.005, "chest", 1.9)
    rim(o, [low(k / 26, 0) for k in range(27)], 0.0050)
    o.tie("chest")

    # The belt stands away from a waist that is only spine, with a skull on it
    belt = ring([(1.128, 0.172, 0.140, 0.0), (1.100, 0.148, 0.122, 0.0), (1.060, 0.152, 0.126, 0.0), (1.020, 0.166, 0.138, 0.0)])
    dip = lambda u, v: belt(-u * math.tau, v) - G(0, 0.022 * (1 - v) * math.cos(u * math.tau) ** 2, 0)
    shell(o, dip, 32, 5, lambda u, v, p: shade(forged(p), 1.5 if v < 0.05 or v > 0.9 else 0.6 if 0.38 < v < 0.5 else 1), lambda u, v, p: shade(IRON, 0.3), 0.006, "hips", 1.8)
    rim(o, [dip(k / 32, 0) for k in range(33)], 0.0055)
    o.tie("hips")
    pale = lambda p, n: shade(EDGE, 1.35 + 0.8 * noise.noise(p * 50))
    o.lump((0, 1.078, 0.138), (0.030, 0.032, 0.022), pale, "hips", 7, 12)
    o.lump((0, 1.044, 0.144), (0.019, 0.018, 0.015), pale, "hips", 5, 10)
    horn(o, G(0, 1.098, 0.150), G(0, 1.140, 0.158), 0.012, "hips")
    for s in (-1, 1):
        o.lump((s * 0.0115, 1.074, 0.1555), (0.0080, 0.0070, 0.0050), DARK, "hips", 4, 8)
        o.lump((s * 0.0040, 1.040, 0.1585), (0.0016, 0.0070, 0.0020), DARK, "hips", 3, 5)
    o.lump((0, 1.060, 0.1590), (0.0035, 0.0055, 0.0030), DARK, "hips", 3, 6)

    # Cloth: long behind, and split in front round a strip of plates
    cloth = of("cloth", (0.082, 0.014, 0.011))
    q = lambda a: G(math.sin(a) * 0.156, 1.030, math.cos(a) * 0.128)
    drape = lambda p: {"hips": max(0.15, 1 - (1.03 - p.z) * 2.2), "th_l": min(0.85, (1.03 - p.z) * 2.2) * min(1, max(0, 0.5 + p.x * 5)), "th_r": min(0.85, (1.03 - p.z) * 2.2) * min(1, max(0, 0.5 - p.x * 5))}
    for a, half, long, tone in ((-0.30, 0.30, 0.52, 1.1), (0.30, 0.30, 0.46, 0.9), (math.pi - 0.36, 0.46, 0.50, 0.8), (math.pi + 0.36, 0.46, 0.60, 1.0), (math.pi, 0.40, 0.66, 1.2)):
        tatter(o, (q(a - half), q(a + half)), G(math.sin(a) * 0.05, -long, math.cos(a) * 0.055), shade(cloth, tone), drape, rnd, 7, 9, k=1.3)
    for k in range(5):
        y, w = 1.035 - k * 0.062, 0.034 - 0.003 * k
        z = 0.146 + 0.006 * k
        loft(o, [[G(-w, y, z + e), G(w, y, z + e), G(w, y - 0.050, z + e + 0.004), G(0, y - 0.078, z + e + 0.006), G(-w, y - 0.050, z + e + 0.004)] for e in (0, 0.007)], lambda p, i, c: shade(forged(p), 1.3), drape)

    for side, s in SIDES:
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        turn = lambda a, b: (a, b) if s > 0 else (-b, -a)
        # Scales down the outside of the thigh, each under the one above
        A, B = G(s * 0.100, 1.050, 0.004), G(s * 0.122, 0.700, 0.014)
        for k in range(5):
            r = 0.094 + 0.007 * (4 - k) * 0.5 + 0.004 * k
            plate(o, (lambda p: {"hips": 0.5, th: 0.5}) if k == 0 else th, A, B, [(0.02 + k * 0.17, r, r + 0.012), (0.24 + k * 0.17, r + 0.014, r + 0.024)], turn(0.36, 2.60), 8, 2, tip=(0, 0.046), rolled=False, flare=0.006, tone=1.15)
            for a in (0.75, 1.9):
                d = G(s * math.sin(a), 0, math.cos(a))
                rivet(o, A.lerp(B, 0.11 + k * 0.17) + G(s * math.sin(a) * (r + 0.008), 0, math.cos(a) * (r + 0.020)), "hips" if k == 0 else th)
        # Bare bone to the knee. Then a greave with a peaked top, bands behind it, and a long-toed boot
        knee, ankle = G(s * 0.106, 0.535, 0.010), G(s * 0.110, 0.075, -0.028)
        plate(o, sh, knee, ankle, [(0.02, 0.078, 0.086), (0.14, 0.080, 0.092), (0.28, 0.070, 0.080)], (-2.5, 2.5), 14, 3, tip=(0.062, 0.020), tone=1.2, flare=0.006)
        plate(o, sh, knee, ankle, [(0.22, 0.066, 0.068), (0.45, 0.070, 0.066), (0.72, 0.058, 0.058), (0.97, 0.056, 0.062)], (-math.pi, math.pi), 16, 6)
        plate(o, sh, knee, ankle, [(0.26, 0.074, 0.088), (0.50, 0.074, 0.084), (0.94, 0.058, 0.074)], (-0.75, 0.75), 6, 4, tip=(0, 0.02), tone=1.25)
        for t in (0.42, 0.56, 0.70, 0.84):
            c, r = knee.lerp(ankle, t), 0.078 - 0.014 * t
            o.b.tube([c + G(math.sin(a) * r, 0.012 * math.cos(a), math.cos(a) * r * 0.98) for a in (1.0 + j / 8 * (math.tau - 2.0) for j in range(9))], [0.0052] * 9, 5, shade(EDGE, 0.8))
            o.tie(sh)
        horn(o, G(s * 0.160, 0.50, 0.02), G(s * 0.205, 0.545, 0.0), 0.018, sh)
        toe = [(-0.075, 0.095, 0.042), (-0.035, 0.112, 0.048), (0.015, 0.098, 0.050), (0.060, 0.074, 0.050), (0.100, 0.056, 0.043), (0.150, 0.040, 0.028), (0.232, 0.022, 0.003)]
        for k in range(6):
            (z0, h0, w0), (z1, h1, w1) = toe[k], toe[k + 1]
            z1, big = z1 + 0.012 * (k < 5), 1.06 - 0.012 * k
            arch = lambda u, v: G(s * (0.113 + 0.02 * max(0, z0 - 0.05)) - math.cos(math.pi * u) * (w0 + (w1 - w0) * v) * big, 0.003 + math.sin(math.pi * u) ** 0.8 * (h0 + (h1 - h0) * v) * big, z0 + (z1 - z0) * v + 0.016 * math.sin(math.pi * u) * v * (k < 5))
            shell(o, arch, 10, 2, lambda u, v, p: shade(forged(p), 1.5 if v > 0.9 else 1.1), shade(IRON, 0.3), 0.004, ft, 1.7)

        # Shoulders: four plates from the neck out over the arm, a horn on top, and a burning ring in front
        c = G(s * 0.205, 1.418, -0.006)
        yields = lambda p: {"chest": 0.45, ua: 0.55}
        for k, (f0, f1, r) in enumerate(((-0.60, 0.10, 0.172), (-0.02, 0.62, 0.164), (0.50, 1.12, 0.158), (1.00, 1.70, 0.153))):
            def lame(u, v):
                g = (u * 2 - 1) * 1.38
                f = f0 + (f1 - f0) * v + (0.16 if k == 3 else 0.07) * v**2 * abs(math.sin(u * math.pi * (3 if k == 3 else 2)))
                up = r + 0.013 * v**3 + (0.040 * (1 - v) ** 2 * math.cos(g) if k == 0 else 0) + 0.018 * max(0, abs(g) - 1.0)
                return c + G(s * math.sin(f) * math.cos(g) * up, math.cos(f) * math.cos(g) * up * 0.92 - 0.020 * abs(u * 2 - 1) ** 3, math.sin(g) * up * 0.96)

            cloth_shell(o, lame, 14, 4, lambda u, v, p: shade(forged(p), 1.6 if v > 0.9 or v < 0.05 else 1.1), shade(IRON, 0.3), 0.005, yields, toward=None)
            for v in ((0, 1) if k == 0 else (1,)):
                rim(o, [lame(j / 14, v) for j in range(15)], 0.0052)
                o.tie(yields)
        horn(o, c + G(s * 0.034, 0.142, -0.012), c + G(s * 0.066, 0.300, -0.030), 0.034, yields, G(s * 0.012, 0, 0), flat=0.8)
        for g in (-0.75, 0.75):
            d = G(s * math.cos(g), -0.08, math.sin(g)).normalized()
            horn(o, c + G(0, -0.02, 0) + d * 0.150, c + G(0, -0.02, 0) + d * 0.220, 0.023, yields)
        for z in (1, -1):
            at, ax = c + G(-s * 0.012, -0.022, z * 0.146), G(-s * 0.22, 0.05, z)
            lathe(o, at, ax, [(-0.03, 0.056), (0.014, 0.055), (0.019, 0.050), (0.012, 0.043)], lambda p, i, q: shade(forged(p), 1.4), yields, 14)
            lathe(o, at, ax, [(0.012, 0.044), (0.013, 0.036), (0.012, 0.030)], lambda p, i, q: mix(RED, WHITE, max(0, 0.15 + 1.5 * noise.noise(p * 30))), yields, 14)
            lathe(o, at, ax, [(0.006, 0.035), (0.018, 0.031), (0.032, 0.016), (0.044, 0.0)], lambda p, i, q: shade(forged(p), 1.2), yields, 10)
        top, elbow, wrist = G(s * 0.205, 1.43, -0.011), G(s * 0.270, 1.190, -0.020), G(s * 0.325, 0.950, 0.030)
        plate(o, ua, top, elbow, [(0.30, 0.058, 0.058), (0.60, 0.054, 0.054)], (-math.pi, math.pi), 14, 2, flare=0.004)
        # Bare elbows, and gauntlets that run up to a point behind them
        plate(o, fa, elbow, wrist, [(0.10, 0.076, 0.074), (0.34, 0.062, 0.061), (0.62, 0.053, 0.053), (0.98, 0.044, 0.047)], turn(-1.35, 4.35), 14, 6, tip=(0.075, 0), tone=1.1)
        for t in (0.50, 0.66, 0.82):
            m, r = elbow.lerp(wrist, t), 0.063 - 0.014 * t
            o.b.tube([m + G(math.sin(a) * r, math.sin(a) * r * 0.2 * s, math.cos(a) * r) for a in (j / 12 * math.tau for j in range(13))], [0.0052] * 13, 5, shade(EDGE, 0.8))
            o.tie(fa)
        plate(o, hand, wrist, G(s * 0.343, 0.862, 0.048), [(-0.22, 0.050, 0.055), (0.10, 0.032, 0.043), (0.80, 0.027, 0.047)], turn(0.30, 2.84), 8, 3)

    helmet(o)
    big = ((0, 1.620, 0), (0, 1.602, 0.014), (1.16, 1.14, 1.16))
    o.reshape({"head": big, "jaw": big, **{b[0]: ((0, 0, 0), (0, 0, 0), (1, 1, 1)) for b in BONES if b[0] not in ("head", "jaw")}})
    sword(o)
    shield(o)
    o.export(OUT, "ashenWarrior", 0.16, 0.45)


def breastplate(o):
    """Forged in the shape of ribs: six heavy plates to a side, with the heat of the forge in the seams between them and up the middle."""
    trunk = ring([(1.475, 0.140, 0.108, 0.000), (1.420, 0.166, 0.128, 0.004), (1.350, 0.172, 0.138, 0.007), (1.280, 0.158, 0.130, 0.006), (1.205, 0.128, 0.106, 0.002)])
    ribs, per = 6, 5
    # Across one rib from its top: how far down it, how far out, and whether it is in the seam
    cross = [(0.00, -0.008, 1), (0.12, 0.004, 0), (0.50, 0.013, 0), (0.84, 0.021, 0), (0.92, 0.002, 1)]
    rows = [(k + a, out, hot) for k in range(ribs) for a, out, hot in cross] + [(ribs - 0.05, 0.004, 0)]

    def middle(a):
        """How near the breastbone, or the spine behind."""
        return math.exp(-((a / 0.13) ** 2)), math.exp(-(((abs(a) - math.pi) / 0.16) ** 2))

    def fn(u, v):
        a = -(u * math.tau - math.pi)
        a -= 0.42 * math.sin(a) * 0.5  # finer in front
        at, out, hot = rows[round(v * (len(rows) - 1))]
        front, back = middle(a)
        side = math.sin(a) ** 2
        # They sweep down to the middle, front and back, and the lowest are cut away there
        low = at / ribs
        sweep = 0.17 * (1 - side) * (0.35 + 0.65 * low) - 0.06 * low * side
        p = trunk(a, min(1, max(0, low * 0.92 + sweep * 0.45)))
        p.z -= 0.040 * (1 - side) * (0.3 + 0.7 * low)
        bulge = out * (1 - 0.9 * front) + (-0.006 * front if a and abs(a) < 0.10 else 0) + 0.020 * back
        return p + G(math.sin(a), 0, math.cos(a)) * (bulge + 0.004 * noise.noise(p * 12))

    def tone(u, v, p):
        a = -(u * math.tau - math.pi)
        a -= 0.42 * math.sin(a) * 0.5
        at, out, hot = rows[round(v * (len(rows) - 1))]
        ahead = max(0, math.cos(a))
        if abs(a) < 0.085 and at < ribs - 0.7:
            return ember(p)
        if hot:  # hottest in front, and nearly out behind
            return mix(RED, WHITE, 0.75 * ahead * max(0, 0.6 + noise.noise(p * 17))) if noise.noise(p * 9) + ahead * 1.2 > 0.25 else shade(forged(p), 0.4)
        return shade(forged(p), 1.7 if out < 0.010 else 1.0)

    shell(o, fn, 40, len(rows) - 1, tone, lambda u, v, p: shade(IRON, 0.3), 0, "chest", 1.6)
    rim(o, [fn(k / 40, 1) for k in range(41)], 0.0060)
    o.tie("chest")
    for k in range(5):  # a plate over each joint of the spine
        y = 1.420 - k * 0.045
        horn(o, G(0, y + 0.010, -0.128), G(0, y - 0.020, -0.176 + 0.004 * abs(k - 1)), 0.024, "chest")


def teeth(o, rnd):
    """Set in an arch, each its own size: broad in front, pointed at the corners, square behind. Some are chipped, and one is gone."""
    enamel, root = of("bone", (0.360, 0.275, 0.150)), of("bone", (0.120, 0.072, 0.034))
    for upper in (True, False):
        wide = (0.0092, 0.0072, 0.0078, 0.0080, 0.0086) if upper else (0.0062, 0.0066, 0.0074, 0.0080, 0.0086)
        # Along a half ellipse from the middle of the mouth
        w, d, z0 = (0.0305, 0.034, 0.0530) if upper else (0.0280, 0.0300, 0.0500)
        for s in (-1, 1):
            a = 0.0
            for k, size in enumerate(wide):
                step = size / math.hypot(w * math.cos(a), d * math.sin(a))
                at, a = a + step / 2, a + step
                if (upper, s, k) == (True, -1, 3):
                    continue
                out = G(s * math.sin(at) / w, 0, math.cos(at) / d).normalized()
                side = out.cross(G(0, 1, 0))
                gum, tip = (1.6690, 1.6480) if upper else (1.6300, 1.6485)
                tip += (gum - tip) * rnd.choice((0, 0.04, 0.08, 0.22 if k < 2 else 0.05))
                c = G(s * math.sin(at) * w, 0, z0 + math.cos(at) * d)
                sharp, lean = k == 2, side * rnd.uniform(-0.0012, 0.0012)
                rows = []
                for v, broad, thick in ((0.0, 0.62, 0.8), (0.35, 0.86, 1.0), (0.70, 0.80 if sharp else 0.97, 0.9), (0.92, 0.42 if sharp else 0.88, 0.6), (1.0, 0.08 if sharp else 0.60, 0.2)):
                    m = c + G(0, gum + (tip - gum) * v, 0) + lean * v - out * 0.0015 * v
                    x, y = side * size * 0.49 * broad, out * (0.0034 if k < 3 else 0.0046) * thick
                    rows.append([m + x * math.cos(q) + y * math.sin(q) for q in (n / 8 * math.tau for n in range(8))])
                tone = rnd.uniform(0.75, 1.1)
                loft(o, rows, lambda p, i, q: shade(mix(root, enamel, (0.0, 0.55, 0.9, 1.0, 1.0)[i]), tone), "head" if upper else "jaw", crisp=False)


def helmet(o):
    """Open below the brow, which comes down to a point between the eyes, with a crown of iron horns."""
    rows = [(1.866, 0.003, 0.003, -0.006), (1.857, 0.040, 0.050, -0.006), (1.835, 0.070, 0.082, -0.005), (1.800, 0.092, 0.106, -0.003), (1.755, 0.099, 0.115, -0.001), (1.705, 0.100, 0.118, 0.000), (1.655, 0.102, 0.124, -0.002), (1.610, 0.112, 0.142, -0.006)]

    def on(a, y, out=0.0):
        """On the helm, at an angle from the front and a height."""
        for (y0, *p), (y1, *q) in zip(rows, rows[1:]):
            if y >= y1:
                break
        f = min(1, max(0, (y0 - y) / (y0 - y1)))
        w, d, z = (m + (n - m) * f for m, n in zip(p, q))
        return G(math.sin(a) * (w + out), y, math.cos(a) * (d + out) + z)

    ease = lambda x: x * x * (3 - 2 * x)

    def edge(a):
        a = abs(a)
        if a < 0.46:  # the beak, and up over the eye
            return 1.712 + 0.046 * (a / 0.46) ** 0.8
        if a < 0.95:
            return 1.758 - 0.006 * (a - 0.46) / 0.49
        return 1.752 - 0.110 * ease(min(1, (a - 0.95) / 0.75)) - 0.018 * max(0, (a - 1.9) / 1.24)

    turn = lambda u: -(math.tau * (u - 0.5) - 0.55 * math.sin(math.tau * (u - 0.5)))
    drop = lambda v: 1 - (1 - v) ** 1.6

    def dome(u, v):
        a = turn(u)
        # Even steps along the curve of the crown, not in height
        return on(a, 1.866 - (1.866 - edge(a)) * v**1.7, 0.010 * v**6 * (abs(a) < 0.95))

    shell(o, dome, 44, 12, lambda u, v, p: shade(forged(p), 1.6 if v > 0.95 else 1), lambda u, v, p: shade(IRON, 0.3), 0.005, "head", 1.8)
    o.b.tube([dome(k / 44, 1) for k in range(45)], [0.0056] * 45, 6, EDGE)
    o.tie("head")
    for s in (-1, 1):
        # Cheek plates, swept forward to a point
        def cheek(u, v):
            a0, a1 = 0.86 - 0.16 * v, 1.50 - 0.66 * v
            y = 1.756 - 0.158 * v - 0.030 * u * (1 - v)
            return on(s * (a0 + (a1 - a0) * u), y, 0.006 + 0.004 * v)

        cloth_shell(o, cheek, 5, 7, lambda u, v, p: shade(forged(p), 1.5 if min(u, 1 - u) < 0.05 else 1.1), shade(IRON, 0.3), 0.005, "head", toward=G(s, 0, 0.3))
        for u in (0, 1):
            rim(o, [cheek(u, k / 7) for k in range(8)], 0.0045)
        o.b.tube([cheek(0.5, 0.18 + k * 0.10) + G(s * 0.003, 0, 0.002) for k in range(8)], [0.002, 0.0045, 0.0055, 0.0055, 0.005, 0.004, 0.003, 0.001], 5, mix(RED, WHITE, 0.25))
        o.tie("head")
        # The brow, heavy over each eye
        o.b.tube([on(s * a, edge(a) + 0.007, 0.012) for a in (0.02, 0.14, 0.28, 0.46, 0.70, 0.95)], [0.007, 0.0095, 0.0105, 0.0100, 0.0085, 0.005], 6, shade(EDGE, 0.85))
        o.tie("head")
        for a, y, up, w, lean in ((0.52, 1.762, 0.205, 0.020, 0.012), (1.08, 1.758, 0.150, 0.020, 0.020), (1.75, 1.720, 0.120, 0.018, 0.034)):
            foot = on(s * a, y, 0.002)
            away = G(math.sin(s * a), 0, math.cos(a))
            horn(o, foot, foot + G(0, up, 0) + away * lean, w, "head", away * 0.012, flat=0.45)
    # A ridge from the beak right over the top, toothed, and alight on either side of it
    spine = [on(0, y, 0.004) for y in (1.722, 1.745, 1.775, 1.805, 1.835, 1.857)] + [G(0, 1.868, -0.006)] + [on(math.pi, y, 0.004) for y in (1.857, 1.835, 1.805, 1.770, 1.730)]
    hub = G(0, 1.75, 0)
    teeth = (0.010, 0.016, 0.012, 0.024, 0.014, 0.028, 0.014, 0.026, 0.012, 0.022, 0.010, 0.004)
    loft(o, [[p - G(0.0075, 0, 0), p + (p - hub).normalized() * h, p + G(0.0075, 0, 0), p - (p - hub).normalized() * 0.006] for p, h in zip(spine, teeth)], lambda p, i, k: shade(forged(p), 1.3), "head")
    for s in (-1, 1):
        o.b.tube([on(s * 0.10 * (0.115 / max(0.03, 1.9 - y)) * 0.8, y, 0.001) for y in (1.752, 1.775, 1.800, 1.825, 1.845)], [0.003, 0.0065, 0.0070, 0.0050, 0.001], 5, mix(RED, WHITE, 0.3))
        o.tie("head")


def sword(o):
    """As long as his leg, toothed down both sides, with fire along its edges and down the groove."""
    hub, Y, X, Z = G(-0.330, 0.846, 0.046), G(0, -0.10, 1).normalized(), G(0, -1, -0.10).normalized(), G(-1, 0, 0)
    at = lambda x, y, z=0.0: hub + X * x + Y * y + Z * z
    steps, rnd = 34, random.Random(3)
    rows = []
    for k in range(steps + 1):
        t = k / steps
        y = 0.090 + 0.90 * t
        w = 0.034 + 0.016 * math.sin(min(1, t * 1.25) * math.pi * 0.62) if t < 0.80 else 0.047 * (1 - (t - 0.80) / 0.20) ** 0.8 + 0.0008
        tooth = lambda j: (0.013 if j % 3 == 0 else -0.002) * (0.6 + 0.8 * rnd.random()) * (0.05 < t < 0.84)
        a, b = w + tooth(k), w + tooth(k + 1)
        h = 0.0075 * (1 - 0.4 * t) * (1 if t < 0.95 else 0.4)
        rows.append([at(x, y, z) for x, z in ((a, 0), (w * 0.70, h * 0.8), (w * 0.24, h), (0, h * 0.55), (-w * 0.24, h), (-w * 0.70, h * 0.8), (-b, 0), (-w * 0.70, -h * 0.8), (-w * 0.24, -h), (0, -h * 0.55), (w * 0.24, -h), (w * 0.70, -h * 0.8))])

    def steel(p, i, k):
        if k in (3, 9):
            return shade(ember(p), 0.9)
        if k in (0, 6):
            return mix(RED, WHITE, 0.15 + 0.5 * i / steps) if i > steps * 0.55 or noise.noise(p * 14) > -0.05 else shade(forged(p), 1.6)
        return shade(forged(p), 1.2)

    loft(o, rows, steel, "hand_r")
    for s in (-1, 1):  # wings for a guard, curling toward the point
        horn(o, at(s * 0.010, 0.070), at(s * 0.118, 0.112), 0.022, "hand_r", Y * -0.016)
        horn(o, at(s * 0.060, 0.078), at(s * 0.076, 0.032), 0.012, "hand_r")
    lathe(o, at(0, 0.055), Y, [(0, 0.012), (0.008, 0.022), (0.030, 0.024), (0.040, 0.014)], lambda p, i, k: shade(forged(p), 1.2), "hand_r", 8)
    o.b.tube([at(0, y) for y in (-0.095, -0.03, 0.03, 0.062)], [0.0115, 0.0130, 0.0130, 0.0120], 8, LEATHER)
    o.b.tube([at(math.cos(k * 1.1) * 0.0132, -0.09 + k * 0.0075, math.sin(k * 1.1) * 0.0132) for k in range(20)], [0.0028] * 20, 4, shade(LEATHER, 1.8))
    o.tie("hand_r")
    lathe(o, at(0, -0.092), -Y, [(0, 0.012), (0.004, 0.024), (0.018, 0.020), (0.044, 0.0)], lambda p, i, k: shade(forged(p), 1.4), "hand_r", 6)


def shield(o):
    """Tall and pointed, thorned all round, with a star on it, and split by the heat."""
    hub, Y, X, Z = G(0.392, 1.045, 0.020), G(0.10, 1, 0).normalized(), G(0, 0, 1), G(1, -0.10, 0).normalized()
    half = lambda y: 0.196 - 0.020 * math.sin(min(1, max(0, (0.27 - y) / 0.20)) * math.pi) if y > 0.02 else 0.196 * max(0.0, 1 - ((0.02 - y) / 0.445) ** 1.5)
    face = lambda x, y, up=0.0: hub + X * x + Y * y + Z * (0.062 * (1 - abs(x) / 0.2) - 0.040 - 0.10 * max(0, -y - 0.1) ** 1.5 + up)
    foot = -0.425

    def fn(u, v):
        x = u * 2 - 1
        top = 0.270 + 0.075 * (1 - abs(x)) ** 1.6 - 0.022 * math.sin(abs(x) * math.pi)
        y = top + (foot - top) * v
        return face(x * half(min(y, 0.27)), y, 0.003 * noise.noise(V((u * 6, v * 9, 1))))

    flip = (fn(0.6, 0.5) - fn(0.4, 0.5)).cross(fn(0.5, 0.6) - fn(0.5, 0.4)).dot(Z) < 0
    side = (lambda u: 1 - u) if flip else (lambda u: u)
    shell(o, lambda u, v: fn(side(u), v), 16, 20, lambda u, v, p: forged(p), lambda u, v, p: shade(IRON, 0.35), 0.008, "shield", 1.8)
    rim = [fn(0, k / 18) for k in range(18, -1, -1)] + [fn(k / 12, 0) for k in range(1, 12)] + [fn(1, k / 18) for k in range(19)]
    o.b.tube(rim, [0.0125] * len(rim), 6, shade(EDGE, 0.9))
    o.tie("shield")
    middle = face(0, 0.02)
    for s in (0, 1):
        for v, long in ((0.0, 0.085), (0.17, 0.050), (0.33, 0.058), (0.49, 0.048), (0.64, 0.040), (0.78, 0.030)):
            p = fn(s, v)
            d = p - middle
            d = (d - Z * d.dot(Z)).normalized()
            horn(o, p - d * 0.006, p + d * long, 0.019, "shield", flat=0.7)
    horn(o, fn(0.5, 0), fn(0.5, 0) + Y * 0.050, 0.020, "shield", flat=0.7)
    # The star: long up and down, its arms ridged
    star = [(0, 0.215), (0.030, 0.050), (0.135, 0.020), (0.030, -0.012), (0, -0.300), (-0.030, -0.012), (-0.135, 0.020), (-0.030, 0.050)]
    loft(o, [[face(x, y, -0.004) for x, y in star], [face(x, y, 0.009) for x, y in star], [face(x * 0.10, 0.02 + (y - 0.02) * 0.55, 0.026) for x, y in star]], lambda p, i, k: shade(forged(p), 1.5 if i else 1), "shield")
    for x, y, tx, ty in ((0.03, 0.05, 0.095, 0.115), (0.03, -0.012, 0.095, -0.070)):
        for s in (-1, 1):
            horn(o, face(s * x * 0.6, y, 0.004), face(s * tx, ty, 0.012), 0.016, "shield")
    for y in (0.055, -0.060):  # straps round the arm
        o.b.tube([face(-0.055, y, -0.028), face(-0.052, y, -0.060), face(0, y, -0.110), face(0.052, y, -0.060), face(0.055, y, -0.028)], [0.0075] * 5, 5, LEATHER)
    o.tie("shield")

MAKE = {"ashenWarrior": warrior}
for name in sys.argv[1:] or MAKE:
    noise.seed_set(1)
    MAKE[name]()

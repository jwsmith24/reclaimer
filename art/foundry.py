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
BONE, CHAR = of("bone", (0.260, 0.215, 0.150)), of("bone", (0.030, 0.024, 0.020))
IRON, BRASS = of("metal", (0.070, 0.066, 0.064)), of("metal", (0.170, 0.112, 0.045))
LEATHER = of("leather", (0.050, 0.032, 0.022))
RED, WHITE = of("fire", (0.30, 0.030, 0.003)), of("fire", (0.95, 0.36, 0.055))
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


def ember(p, n=None):
    """Coals: nearly white where it is hottest, and crusted over in places."""
    k = 0.5 + 1.3 * noise.noise(p * 26) + 0.6 * noise.noise(p * 60)
    return mix(RED, WHITE, min(1, max(0, k)))


def forged(p, glow=0.0):
    """Plate that has been through the fire: sooty, rusted, and red-hot by `glow`."""
    rust = max(0, min(0.8, 0.05 + 1.6 * noise.noise(p * 9) + 0.8 * noise.noise(p * 34)))
    c = shade(mix(IRON, RUST, rust), max(0.35, 1 + 1.1 * noise.noise(p * 14) + 0.5 * noise.noise(p * 48)))
    return mix(c, RED, 1.0) if glow > 0.5 else c


def skeleton():
    parts = [
        Lump("head", (0, 1.752, -0.004), (0.074, 0.078, 0.090)),
        Lump("head", (0, 1.722, 0.052), (0.056, 0.040, 0.036)),
        Lump("head", (0, 1.678, 0.060), (0.034, 0.028, 0.030)),
        Lump("head", (0, 1.752, 0.074), (0.050, 0.011, 0.012)),
        Lump("jaw", (0, 1.622, 0.056), (0.034, 0.014, 0.028)),
        Lump("hips", (0, 1.000, -0.045), (0.050, 0.060, 0.026)),
        Capsule("chest", (0, 1.440, 0.088), 0.013, (0, 1.290, 0.112), 0.011),
    ]
    for k in range(5):
        parts.append(Lump("hips" if k < 2 else "spine", (0, 1.045 + k * 0.050, -0.030), (0.027, 0.019, 0.027)))
    for k in range(5):
        parts.append(Lump("chest", (0, 1.300 + k * 0.045, -0.055 + 0.004 * k), (0.024, 0.018, 0.024)))
    for k in range(4):
        parts.append(Lump("neck", (0, 1.515 + k * 0.034, -0.026 + k * 0.004), (0.023, 0.014, 0.024)))
    for side, s in SIDES:
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        c = lambda bone, a, ra, b, rb: parts.append(Capsule(bone, (s * a[0], *a[1:]), ra, (s * b[0], *b[1:]), rb))
        m = lambda bone, at, r: parts.append(Lump(bone, (s * at[0], *at[1:]), r))
        c("head", (0.054, 1.712, 0.050), 0.010, (0.071, 1.722, 0.004), 0.008)  # cheekbones
        c("jaw", (0.062, 1.690, 0.002), 0.009, (0.052, 1.632, 0.012), 0.010)
        c("jaw", (0.052, 1.632, 0.012), 0.010, (0.022, 1.618, 0.064), 0.011)
        c("chest", (0.018, 1.452, 0.082), 0.011, (0.178, 1.468, 0.000), 0.011)  # collarbone
        m("chest", (0.105, 1.390, -0.088), (0.046, 0.066, 0.011))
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
        c(sh, (0.100, 0.49, 0.012), 0.019, (0.106, 0.11, -0.022), 0.015)
        c(sh, (0.132, 0.48, -0.006), 0.009, (0.128, 0.11, -0.034), 0.009)
        m(ft, (0.111, 0.055, -0.010), (0.028, 0.030, 0.045))
        c(ft, (0.111, 0.045, 0.010), 0.024, (0.115, 0.028, 0.100), 0.018)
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
        groove(S((0.030, 1.731, 0.10)), 0.0165, 0.0170, 0.1)
        ridge(S((0.010, 1.750, 0.09), (0.034, 1.756, 0.085), (0.060, 1.742, 0.060)), 0.0060, 0.0060)
        groove(S((0.050, 1.690, 0.060), (0.058, 1.700, 0.030)), 0.0110, 0.0100, 0.1)
        groove(S((0.074, 1.755, 0.040), (0.078, 1.740, 0.010)), 0.0160, 0.0060, 0.1)
        groove(S((0.006, 1.83, 0.04), (0.030, 1.822, 0.00), (0.020, 1.828, -0.04)), 0.0022, 0.0026)
        for k in range(4):
            groove(S((0.005 + k * 0.008, 1.676, 0.095 - k * 0.004), (0.005 + k * 0.008, 1.655, 0.09 - k * 0.004)), 0.0016, 0.0030)
        for a, b, w in (((0.118, 0.90, 0.03), (0.106, 0.60, 0.035), 0.004), ((0.100, 0.45, 0.035), (0.106, 0.16, 0.0), 0.004), ((0.21, 1.40, 0.02), (0.26, 1.24, 0.01), 0.0035)):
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


def plate(o, bone, A, B, rows, arc, nu, nv, thick=0.0045, keep=None, rim=True, lift=lambda a, t: 0):
    """Plate round a limb from A to B. `rows` are (how far along, radius to the side, radius to the front), and `arc` the angles it covers, 0 being the front."""
    d = (B - A).normalized()
    front = (G(0, 0, 1) - d * d.dot(G(0, 0, 1))).normalized()
    left = d.cross(front) * -1
    if left.x < 0:
        left = -left

    def at(a, v):
        j = min(len(rows) - 2, int(v * (len(rows) - 1)))
        f = v * (len(rows) - 1) - j
        t, w, r = (p + (q - p) * f for p, q in zip(rows[j], rows[j + 1]))
        dent = 1 + 0.05 * noise.noise(A * 7 + V((a * 1.5, v * 3, 0)))
        return A.lerp(B, t) + (left * math.sin(a) * w + front * math.cos(a) * r) * dent + (left * math.sin(a) + front * math.cos(a)) * lift(a, v)

    fn = lambda u, v: at(arc[1] + (arc[0] - arc[1]) * u, v)
    shell(o, fn, nu, nv, lambda u, v, p: shade(forged(p), 1.5 if v < 0.06 or v > 0.94 else 1), lambda u, v, p: shade(forged(p), 0.4), thick, bone, 1.9, keep=keep)
    if rim:
        for v in (0, 1):
            pts = [fn(k / nu, v) for k in range(nu + 1)]
            o.b.tube(pts, [0.0042] * len(pts), 5, shade(IRON, 1.5))
            o.tie(bone)
    return at


def rivet(o, p, bone, r=0.0052, c=None):
    o.lump((p.x, p.z, -p.y), (r, r, r), c or shade(IRON, 2.0), bone, 3, 6)


def warrior():
    parts, rnd = skeleton(), random.Random(11)

    def bone(p, n):
        # Burnt black toward the fire, and at the ends of things
        y = p.z
        burnt = 0.45 + 1.2 * noise.noise(p * 8) + 0.7 * noise.noise(p * 25) + (0.35 if y < 0.35 or abs(p.x) > 0.29 else 0) - (0.35 if y > 1.6 else 0)
        c = mix(BONE, CHAR, min(0.92, max(0, burnt)))
        return shade(c, 1 + 0.4 * noise.noise(p * 40))

    o = Creature(BONES, parts, 0.010)
    P, N, F, uv, _, o.b.relief = carve(parts, 0.0034, 6, 7000, weathered)
    o.b.add(P, [bone(p, n) for p, n in zip(P, N)], N, F, uv)
    o.tie()
    # Ribs, with nothing between them but the fire
    for k in range(8):
        y, w, d = 1.440 - k * 0.026, (0.088, 0.116, 0.132, 0.140, 0.143, 0.141, 0.134, 0.122)[k], (0.078, 0.092, 0.101, 0.107, 0.110, 0.110, 0.104, 0.094)[k]
        for s in (-1, 1):
            if (k, s) in ((4, 1),):
                end = 7
            else:
                end = 11 if k < 6 else 9
            pts = [G(s * math.sin(a) * w, y + 0.022 * math.cos(a) * -1 - 0.012 * math.sin(a), -math.cos(a) * d + 0.012) for a in (0.12 + j / 11 * 2.75 for j in range(end + 1))]
            o.b.tube(pts, [0.0062] * (len(pts) - 1) + [0.0045], 5, bone(pts[len(pts) // 2], None))
            o.tie("chest")
    # The fire: a heart of coals in the ribs, more down the spine, and what looks out of the skull
    o.lump((0, 1.345, 0.015), (0.078, 0.092, 0.060), ember, "chest", 12, 16)
    o.lump((0, 1.190, 0.000), (0.036, 0.080, 0.030), ember, "spine", 7, 10)
    o.lump((0, 1.735, 0.012), (0.060, 0.050, 0.058), ember, "head", 6, 10)
    o.lump((0, 1.652, 0.050), (0.026, 0.012, 0.026), ember, "head", 5, 8)
    for s in (-1, 1):
        o.lump((s * 0.030, 1.730, 0.069), (0.0165, 0.0135, 0.014), DARK, "head", 6, 9)
        o.lump((s * 0.030, 1.729, 0.0790), (0.0085, 0.0065, 0.0065), WHITE, "head", 5, 8)
        for k in range(4):
            x, z = 0.005 + k * 0.0085, 0.089 - k * k * 0.0022
            o.b.tube([G(s * x, 1.664, z - 0.003), G(s * x, 1.649, z)], [0.0044, 0.0034], 5, shade(BONE, 0.9))
            o.tie("head")
            o.b.tube([G(s * x, 1.632, z - 0.010), G(s * x, 1.646, z - 0.006)], [0.0042, 0.0032], 5, shade(BONE, 0.8))
            o.tie("jaw")

    # Breastplate: one piece front and back, stove in over the heart
    trunk = ring([(1.512, 0.082, 0.076, -0.006), (1.488, 0.128, 0.094, -0.004), (1.450, 0.170, 0.118, 0.000), (1.390, 0.184, 0.136, 0.004), (1.320, 0.184, 0.144, 0.008), (1.240, 0.170, 0.138, 0.008), (1.160, 0.152, 0.122, 0.004), (1.105, 0.156, 0.122, 0.000)])

    def cuirass(u, v):
        a = -(u * math.tau - math.pi)
        p = trunk(a, v)
        keel = 0.012 * math.exp(-((a / 0.12) ** 2)) * math.sin(math.pi * min(1, v * 1.15))
        return p + G(math.sin(a), 0, math.cos(a)) * (keel + 0.004 * noise.noise(p * 11))

    def hole(p):
        """How far outside of a break in the plate a point is, in meters. Behind him it is whole."""
        if p.y > 0:
            return 1
        far = lambda x, y, r: math.hypot(p.x - x, (p.z - y) * 0.85) - r * (1 + 0.55 * noise.noise(V((math.atan2(p.z - y, p.x - x) * 2.2, x * 9, 3))))
        return min(far(0.075, 1.335, 0.066), far(-0.105, 1.225, 0.026), far(-0.045, 1.180, 0.013))

    def scarred(u, v, p):
        h = hole(p)
        if h < 0.010:
            return mix(RED, WHITE, 0.25 + 0.4 * noise.noise(p * 40))
        c = forged(p)
        return shade(c, 0.45) if h < 0.030 else shade(c, 1.45) if v > 0.96 or v < 0.04 else c

    shell(o, cuirass, 60, 26, scarred, lambda u, v, p: shade(IRON, 0.3), 0.005, "chest", 1.7, keep=lambda u, v: hole(cuirass(u, v)) > 0)
    for v, r, c in ((0.0, 0.0065, BRASS), (1.0, 0.0055, shade(IRON, 1.5))):
        pts = [cuirass(k / 40, v) for k in range(41)]
        o.b.tube(pts, [r] * 41, 6, c)
        o.tie("chest")
    for s in (-1, 1):  # a raised band down each side of the front, riveted
        for k in range(6):
            p = cuirass(0.5 - s * 0.155, 0.30 + k * 0.12)
            if hole(p) > 0.02:
                rivet(o, p, "chest", c=shade(BRASS, 1.3))
    # A collar that stands up round the neck
    neck = ring([(1.572, 0.082, 0.082, -0.004), (1.545, 0.076, 0.076, -0.006), (1.505, 0.094, 0.086, -0.006)])
    shell(o, lambda u, v: neck(-u * math.tau, v), 26, 4, lambda u, v, p: forged(p), lambda u, v, p: shade(IRON, 0.35), 0.0045, "chest", 1.9, keep=lambda u, v: not (0.90 < u < 0.97 and v < 0.6))
    o.b.tube([neck(-k / 26 * math.tau, 0) for k in range(27)], [0.0045] * 27, 5, shade(BRASS, 0.9))
    o.tie("chest")

    # Three hoops round the hips, and a plate over each thigh hung from the lowest
    for k in range(3):
        y, r = 1.112 - k * 0.040, k * 0.009
        hoop = ring([(y, 0.152 + r, 0.120 + r, 0), (y - 0.050, 0.164 + r, 0.131 + r, 0)])
        shell(o, lambda u, v: hoop(-u * math.tau, v), 32, 2, lambda u, v, p: shade(forged(p), 1.5 if v > 0.9 else 1), lambda u, v, p: shade(IRON, 0.3), 0.0045, "spine" if k == 0 else "hips", 1.9)
    strap = ring([(1.090, 0.166, 0.134, 0), (1.052, 0.170, 0.138, 0)])
    shell(o, lambda u, v: strap(-u * math.tau, v), 30, 2, lambda u, v, p: shade(LEATHER, (1.5 if abs(v - 0.5) > 0.4 else 1) * (1 + 0.5 * noise.noise(p * 40))), shade(LEATHER, 0.4), 0.005, "hips", 1.7)
    lathe(o, G(0, 1.071, 0.136), G(0, 0, 1), [(0, 0.034), (0.005, 0.033), (0.007, 0.024), (0.013, 0.018), (0.016, 0.0)], shade(BRASS, 1.1), "hips", 12)
    for side, s in SIDES:
        th = f"th_{side}"
        A, B = G(s * 0.098, 1.030, 0.010), G(s * 0.112, 0.700, 0.018)
        for k, (t0, t1) in enumerate(((0.0, 0.42), (0.34, 0.74), (0.66, 1.0))):
            if (side, k) == ("r", 2):
                continue  # lost
            grow = 0.006 * (2 - k)
            plate(o, th, A, B, [(t0, 0.098 + grow, 0.116 + grow), (t1, 0.092 + grow, 0.106 + grow)], (-0.55 if s > 0 else -1.75, 1.75 if s > 0 else 0.55), 10, 3)
        # Cuisse, knee, greave, and a boot of plates
        hip, knee, ankle = G(s * 0.112, 0.90, 0.004), G(s * 0.105, 0.52, 0.010), G(s * 0.110, 0.09, -0.028)
        plate(o, th, hip, knee, [(0.30, 0.066, 0.066), (0.60, 0.060, 0.062), (0.90, 0.052, 0.054)], (-2.2, 2.2), 14, 5)
        o.lump((s * 0.105, 0.525, 0.036), (0.050, 0.052, 0.040), lambda p, n: shade(forged(p), 1.2), f"sh_{side}", 8, 14)
        fan = [G(s * (0.150 + 0.034 * math.sin(a)), 0.525 + 0.046 * math.cos(a), 0.022) for a in (k / 8 * math.pi for k in range(9))]
        loft(o, [[p + G(s * 0.000, 0, z) for p in fan] for z in (-0.004, 0.004)], shade(IRON, 1.2), f"sh_{side}")
        o.b.tube([G(s * 0.105, 0.568, 0.064), G(s * 0.105, 0.525, 0.080), G(s * 0.105, 0.482, 0.064)], [0.003, 0.0055, 0.003], 5, shade(IRON, 1.7))
        o.tie(f"sh_{side}")
        broken = None if side == "l" else (lambda u, v: v > 0.30 or noise.noise(V((u * 7, v * 4, 2))) < 0.15)
        plate(o, f"sh_{side}", knee, ankle, [(0.10, 0.052, 0.058), (0.30, 0.058, 0.060), (0.60, 0.050, 0.052), (0.94, 0.045, 0.050)], (-2.7, 2.7), 18, 7, keep=broken, rim=side == "l", lift=lambda a, v: 0.006 * math.exp(-((a / 0.15) ** 2)))
        ft = f"ft_{side}"
        for k in range(5):
            z0, h, w = -0.045 + k * 0.040, (0.108, 0.098, 0.078, 0.062, 0.050)[k], (0.044, 0.048, 0.051, 0.050, 0.042)[k]
            z1, h1, w1 = z0 + 0.050, (0.098, 0.078, 0.062, 0.050, 0.018)[k], (0.048, 0.051, 0.050, 0.042, 0.018)[k]
            arch = lambda u, v: G(s * 0.113 - math.cos(math.pi * u) * (w + (w1 - w) * v), 0.004 + math.sin(math.pi * u) ** 0.8 * (h + (h1 - h) * v), z0 + (z1 - z0) * v)
            shell(o, arch, 10, 2, lambda u, v, p: shade(forged(p), 1.5 if v > 0.9 else 1), shade(IRON, 0.3), 0.004, ft, 1.7)

        # Shoulder: three plates, the top one with a flange toward the neck
        ua, fa = f"ua_{side}", f"fa_{side}"
        c, axis = V((s * 0.196, 1.442, -0.008)), V((s * 0.52, 0.854, 0.0))
        e1, e2 = V((0.854 * s, -0.52, 0.0)), V((0, 0, 1))
        dome = lambda a, th, r: G(*(c + (axis * math.cos(th) * 0.86 + (e1 * math.cos(a) + e2 * math.sin(a)) * math.sin(th)) * r))
        for k, (a0, a1, r) in enumerate(((1.02, 1.72, 0.094), (0.62, 1.22, 0.102), (0.02, 0.80, 0.110))):
            fn = lambda u, v: dome(-s * u * math.tau, a0 + (a1 - a0) * v, r + 0.004 * max(0, v - 0.7) / 0.3)
            cloth_shell(o, fn, 22, 4, lambda u, v, p: shade(forged(p), 1.6 if v > 0.9 else 1), shade(IRON, 0.3), 0.0045, ua)
            for j in range(6):
                rivet(o, dome(j / 6 * math.tau + k * 0.5, a1 - 0.10, r + 0.004), ua, 0.0050, shade(BRASS, 1.2))
        if s > 0:  # on the side the shield is on, to turn a blade from the neck
            flange = lambda u, v: G(0.128 + 0.030 * v + 0.020 * math.sin(u * math.pi), 1.500 + 0.068 * v * math.sin(u * math.pi) ** 0.5, -0.075 + 0.150 * u)
            shell(o, lambda u, v: flange(1 - u, 1 - v), 10, 4, lambda u, v, p: forged(p), lambda u, v, p: shade(IRON, 0.4), 0.0045, ua, 1.9)
        else:
            for k in range(3):
                a = dome((k - 1) * 0.9, 0.42, 0.108)
                o.spike(a, a + (a - G(*c)).normalized() * (0.075 - 0.012 * abs(k - 1)), 0.0135, shade(IRON, 1.1), ua, 6, G(0, 0.008, 0))
        # Arms
        top, elbow, wrist = G(s * 0.205, 1.43, -0.011), G(s * 0.270, 1.190, -0.020), G(s * 0.325, 0.950, 0.030)
        plate(o, ua, top, elbow, [(0.38, 0.046, 0.046), (0.62, 0.046, 0.046), (0.86, 0.040, 0.040)], (-math.pi, math.pi), 14, 3)
        o.lump((s * 0.272, 1.190, -0.030), (0.041, 0.042, 0.038), lambda p, n: shade(forged(p), 1.2), fa, 8, 12)
        plate(o, fa, elbow, wrist, [(0.16, 0.040, 0.042), (0.45, 0.046, 0.046), (0.96, 0.036, 0.040)], (-math.pi, math.pi), 16, 5)
        h0, h1 = wrist, G(s * 0.343, 0.862, 0.048)
        plate(o, f"hand_{side}", h0, h1, [(-0.18, 0.045, 0.050), (0.10, 0.030, 0.041), (0.80, 0.026, 0.046)], (0.35 if s > 0 else -2.79, 2.79 if s > 0 else -0.35), 10, 4)

    # Helm: open at the face, split at the crown where the fire gets out
    skull = ring([(1.862, 0.004, 0.004, -0.004), (1.853, 0.046, 0.054, -0.004), (1.822, 0.080, 0.092, -0.002), (1.778, 0.096, 0.110, 0.000), (1.730, 0.101, 0.116, 0.002), (1.680, 0.100, 0.114, 0.004), (1.630, 0.095, 0.108, 0.006), (1.580, 0.098, 0.104, 0.006)])
    turn = lambda u: -(math.tau * (u - 0.5) - 0.62 * math.sin(math.tau * (u - 0.5)))  # finer round the face

    def opening(y):
        if y > 1.752 or y < 1.55:
            return 0
        eyes = 0.064 * min(1, max(0, (1.752 - y) / 0.014)) ** 0.5
        return eyes if y > 1.700 else max(0.030, eyes - (1.700 - y) * 0.75) if y > 1.655 else 0.030 + (1.655 - y) * 0.10

    def helm(u, v):
        p = skull(turn(u), v)
        if p.y < 0:  # points near the edge of the face are brought onto it, so that it is cut clean
            w = opening(p.z)
            if w and abs(abs(p.x) - w) < 0.0065:
                p.x = math.copysign(w, p.x)
        return p

    split = lambda p: abs(p.x + 0.030 + 0.012 * noise.noise(p * 60)) - 0.010 if p.z > 1.80 and p.y < 0.05 else 1
    whole = lambda u, v: not (helm(u, v).y < 0 and abs(helm(u, v).x) < opening(helm(u, v).z)) and split(helm(u, v)) > 0
    shell(o, helm, 60, 26, lambda u, v, p: RED if split(p) < 0.005 else shade(forged(p), 1.0), lambda u, v, p: shade(IRON, 0.3), 0.005, "head", 1.8, keep=whole)

    def face(x, y):
        """On the front of the helm, at a height."""
        lo, hi = 0.0, 1.0
        for _ in range(20):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if skull(0, mid).z > y else (lo, mid)
        w = skull(math.pi / 2, lo).x
        return skull(math.asin(max(-1, min(1, x / w))), lo) + G(0, 0, 0.002)

    ys = [1.752 - k * (1.752 - 1.582) / 16 for k in range(17)]
    for s in (-1, 1):
        o.b.tube([face(0, 1.753)] + [face(s * max(0.012, opening(y)), y) for y in ys], [0.0050] * 18, 6, shade(BRASS, 1.0))
        o.tie("head")
    loft(o, [[face(x, y) + G(0, 0, z) for x, z in ((-w, -0.002), (0, 0.007), (w, -0.002), (0, -0.006))] for y, w in ((1.775, 0.010), (1.750, 0.009), (1.715, 0.007), (1.686, 0.010), (1.676, 0.003))], shade(IRON, 1.3), "head")  # over the nose
    crest = [(-0.095, 1.800, 0.012), (-0.060, 1.850, 0.026), (-0.010, 1.868, 0.034), (0.040, 1.853, 0.030), (0.080, 1.818, 0.018), (0.100, 1.785, 0.004)]
    loft(o, [[G(x, y + h * up - 0.006, z) for x, h in ((-0.006, 0), (-0.0025, 1), (0.0025, 1), (0.006, 0))] for z, y, up in crest], lambda p, i, k: shade(forged(p), 1.3), "head")
    for k in range(9):
        a = 0.95 + k / 8 * (math.tau - 1.9)
        rivet(o, skull(a, 0.94) + G(math.sin(a), 0, math.cos(a)) * 0.002, "head", 0.0046, shade(BRASS, 1.2))

    # What the fire has left of a surcoat
    cloth = of("cloth", (0.062, 0.018, 0.014))
    for k in range(9):
        a = (k - 4) * 0.70
        long = rnd.uniform(0.26, 0.42) + 0.10 * (abs(a) < 0.4 or abs(a) > 2.4)
        side = "th_l" if math.sin(a) > 0.3 else "th_r" if math.sin(a) < -0.3 else None
        q = lambda da: G(math.sin(a + da) * 0.158, 1.010, math.cos(a + da) * 0.126)
        follow = lambda p, s=side: ({"hips": max(0.0, 1 - (1.01 - p.z) * 5), s: min(1.0, (1.01 - p.z) * 5)} if s else {"hips": 0.5, "th_l": 0.25, "th_r": 0.25})
        tatter(o, (q(-0.42), q(0.42)), G(math.sin(a) * 0.03, -long, math.cos(a) * 0.03), shade(cloth, rnd.uniform(0.6, 1.3)), follow, rnd, 6, 6, k=1.1)

    sword(o)
    shield(o, rnd)
    o.export(OUT, "ashenWarrior", 0.16, 0.45)


def sword(o):
    """Broad, notched, and still hot down the middle."""
    hub, Y, X, Z = G(-0.330, 0.846, 0.046), G(0, -0.10, 1).normalized(), G(0, -1, -0.10).normalized(), G(-1, 0, 0)
    at = lambda x, y, z=0.0: hub + X * x + Y * y + Z * z
    nicks = {5: 0.007, 11: 0.012, 12: 0.005, 17: 0.009, 22: 0.006}
    steps = 28
    rows = []
    for k in range(steps + 1):
        t = k / steps
        y = 0.075 + 0.80 * t
        w = 0.036 + 0.010 * math.sin(t * math.pi * 0.9) if t < 0.86 else (0.0385 * (1 - (t - 0.86) / 0.14) + 0.001)
        a, b = w - nicks.get(k, 0), w - nicks.get(k + 6, 0)
        h = 0.0062 * (1 - 0.35 * t) * (1 if t < 0.93 else 0.5)
        rows.append([at(x, y, z) for x, z in ((a, 0), (a * 0.72, h * 0.75), (0.011, h), (0, h * 0.72), (-0.011, h), (-b * 0.72, h * 0.75), (-b, 0), (-b * 0.72, -h * 0.75), (-0.011, -h), (0, -h * 0.72), (0.011, -h), (a * 0.72, -h * 0.75))])

    def steel(p, i, k):
        if k in (3, 9) or (k in (2, 4, 8, 10) and noise.noise(p * 45) > 0.05):  # the groove
            return ember(p) if i < steps * 0.80 else forged(p)
        return shade(forged(p), 2.4 if k in (0, 6) else 1.4)

    loft(o, rows, steel, "hand_r")
    guard = [at(x, 0.066 + 0.020 * abs(x / 0.105) ** 2) for x in (-0.105, -0.06, 0, 0.06, 0.105)]
    o.b.tube(guard, [0.0095, 0.0085, 0.0125, 0.0085, 0.0095], 7, shade(IRON, 1.4))
    o.b.tube([at(0, y) for y in (-0.075, -0.02, 0.03, 0.062)], [0.0115, 0.0130, 0.0130, 0.0120], 8, LEATHER)
    o.tie("hand_r")
    lathe(o, at(0, -0.072), -Y, [(0, 0.012), (0.004, 0.022), (0.018, 0.025), (0.030, 0.018), (0.036, 0.0)], shade(BRASS, 0.9), "hand_r", 10)


def shield(o, rnd):
    """Tall and iron, with the foundry's anvil on it, and a corner gone."""
    hub, Y, X, Z = G(0.392, 1.045, 0.020), G(0.10, 1, 0).normalized(), G(0, 0, 1), G(1, -0.10, 0).normalized()
    half = lambda y: 0.200 if y > -0.02 else 0.200 * max(0.0, 1 - ((-0.02 - y) / 0.345) ** 1.7)
    face = lambda x, y, up=0.0: hub + X * x + Y * y + Z * (0.050 * (1 - (x / 0.21) ** 2) - 0.045 + up)
    top, foot = 0.285, -0.355

    def fn(u, v):
        y = top + (foot - top) * v + 0.030 * (1 - (2 * u - 1) ** 2) * (1 - v) ** 4
        return face((1 - 2 * u) * -1 * half(y), y, 0.004 * noise.noise(V((u * 5, v * 7, 1))))

    gone = lambda u, v: (1 - u) + v * 1.25 < 0.30 + 0.06 * noise.noise(V((u * 14, v * 14, 6)))

    def painted(u, v, p):
        edge = (1 - u) + v * 1.25 - 0.30
        if edge < 0.085:
            return shade(forged(p), 0.4)
        c = forged(p)
        flakes = noise.noise(p * 16) + 0.5 * noise.noise(p * 44)
        return mix(c, of("metal", (0.075, 0.020, 0.014)), 0.8) if flakes < 0.10 else c

    flip = (fn(0.6, 0.5) - fn(0.4, 0.5)).cross(fn(0.5, 0.6) - fn(0.5, 0.4)).dot(Z) < 0
    side = (lambda u: 1 - u) if flip else (lambda u: u)
    shell(o, lambda u, v: fn(side(u), v), 26, 24, lambda u, v, p: painted(side(u), v, p), lambda u, v, p: shade(forged(p), 0.45), 0.006, "fa_l", 1.8, keep=lambda u, v: not gone(side(u), v))
    line = [(0, k / 24) for k in range(25)] + [(1, k / 24) for k in range(24, -1, -1)] + [(1 - k / 16, 0) for k in range(17)]
    run = []
    for u, v in line:
        if gone(u, v):
            if len(run) > 1:
                o.b.tube(run, [0.0085] * len(run), 6, shade(IRON, 1.5))
            run = []
        else:
            run.append(fn(u, v))
    if len(run) > 1:
        o.b.tube(run, [0.0085] * len(run), 6, shade(IRON, 1.5))
    # An anvil, raised in brass, and rivets round the edge
    anvil = [(-0.105, 0.075), (0.075, 0.075), (0.075, 0.045), (0.030, 0.020), (0.030, -0.020), (0.065, -0.050), (0.065, -0.070), (-0.065, -0.070), (-0.065, -0.050), (-0.030, -0.020), (-0.030, 0.020), (-0.050, 0.045)]
    o.tie("fa_l")
    loft(o, [[face(x * k, y * k + 0.045, z) for x, y in anvil] for k, z in ((1, -0.002), (1, 0.007), (0.93, 0.010))], lambda p, i, k: shade(BRASS, 1.0 + 0.8 * noise.noise(p * 25)), "fa_l")
    for u, v in [(0.07, 0.1 + k * 0.14) for k in range(6)] + [(0.93, 0.32 + k * 0.14) for k in range(4)]:
        rivet(o, fn(u, v) + Z * 0.003, "fa_l", 0.0065)
    for y in (0.055, -0.060):  # straps round the arm
        o.b.tube([face(-0.055, y, -0.006), face(-0.052, y, -0.050), face(0, y, -0.088), face(0.052, y, -0.050), face(0.055, y, -0.006)], [0.0075] * 5, 5, LEATHER)
    o.tie("fa_l")


MAKE = {"ashenWarrior": warrior}
for name in sys.argv[1:] or MAKE:
    noise.seed_set(1)
    MAKE[name]()

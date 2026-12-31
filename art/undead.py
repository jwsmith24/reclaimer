"""Builds the crypt's restless dead in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py

Writes public/models/creatures/zombie.glb, made and posed the same way as the wolf (see art/creatures.py).
"""
import math
import random

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

from body import Capsule, Creature, G, Lump
from gear import shell, tatter
from kit import mix, of, out_dir, shade
from sculpt import carve

OUT = out_dir("creatures")
DARK, IVORY = (0.012, 0.010, 0.009), of("bone", (0.36, 0.31, 0.20))
LEATHER = of("leather", (0.075, 0.048, 0.030))


def limbs(rows):
    """The left side's bones as given, and the right side's mirrored."""
    out = []
    for side, s in (("l", 1), ("r", -1)):
        for name, parent, a, b in rows:
            p = parent if parent in ("hips", "chest") else f"{parent}_{side}"
            out.append((f"{name}_{side}", p, (s * a[0], a[1], a[2]), (s * b[0], b[1], b[2])))
    return out


# --------------------------------------------------------------------------
# Thornwood goblin: chest high, hunched, all head and arms. The cleaver is in the right hand (-x).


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


def wither(clay):
    """Skin dried onto the bones, and stockings gone slack."""
    groove, ridge = clay.groove, clay.ridge
    for k, y in enumerate((1.730, 1.745)):
        groove([(x, y - abs(x) * 0.15, 0.19) for x in (-0.045, -0.015, 0.015, 0.045)], 0.0035, 0.0018)
    groove([(0.004, 1.655, 0.21), (0, 1.668, 0.21)], 0.0060, 0.0110, 0.2)  # no nose to speak of
    for s in (-1, 1):
        S = lambda *pts: [(s * x, y, z) for x, y, z in pts]
        ridge(S((0.010, 1.706, 0.19), (0.032, 1.716, 0.185), (0.060, 1.704, 0.155)), 0.0065, 0.0065)
        groove(S((0.031, 1.690, 0.19)), 0.0160, 0.0090, 0.1)
        ridge(S((0.024, 1.668, 0.18), (0.048, 1.672, 0.165), (0.072, 1.684, 0.120)), 0.0060, 0.0070)
        groove(S((0.040, 1.645, 0.17), (0.055, 1.632, 0.145), (0.062, 1.655, 0.115)), 0.0120, 0.0110, 0.1)
        groove(S((0.070, 1.720, 0.12), (0.076, 1.705, 0.085)), 0.0140, 0.0050, 0.1)
        for k in range(3):  # lips drawn back in pleats
            groove(S((0.012 + k * 0.012, 1.640, 0.19 - k * 0.006), (0.014 + k * 0.013, 1.618, 0.185 - k * 0.006)), 0.0026, 0.0028)
        for x in (0.016, 0.038):  # cords of the neck
            ridge(S((x + 0.008, 1.585, 0.115), (x, 1.520, 0.095), (x * 0.7, 1.455, 0.070)), 0.0050, 0.0075)
        ridge(S((0.014, 1.440, 0.08), (0.080, 1.446, 0.075), (0.160, 1.440, 0.045)), 0.0075, 0.0095)
        groove(S((0.030, 1.462, 0.07), (0.110, 1.466, 0.05)), 0.0120, 0.0080, 0.1)
        for k in range(6):  # every rib
            y = 1.405 - k * 0.027
            ridge(S((0.014, y - 0.006, 0.12), (0.060, y - 0.014, 0.105), (0.110, y, 0.07), (0.140, y + 0.020, 0.02), (0.110, y + 0.040, -0.07)), 0.0060, 0.0068)
            groove(S((0.018, y - 0.020, 0.12), (0.062, y - 0.028, 0.10), (0.112, y - 0.013, 0.06), (0.138, y + 0.008, 0.01)), 0.0060, 0.0062, 0.0)
        groove(S((0.015, 1.245, 0.10), (0.070, 1.215, 0.08), (0.120, 1.200, 0.02)), 0.0130, 0.0130, 0.2)
        # Arms: two bones with a hollow between, knobs at the joints, long cords to the fingers
        ridge(S((0.192, 1.445, 0.03)), 0.0150, 0.0070)
        ridge(S((0.228, 1.140, -0.025)), 0.0130, 0.0100)
        for x in (-0.018, 0.018):
            ridge(S((0.232 + x, 1.09, 0.02), (0.244 + x, 0.98, 0.04), (0.250 + x * 0.8, 0.90, 0.06)), 0.0055, 0.0050)
        groove(S((0.235, 1.10, 0.05), (0.246, 0.99, 0.07), (0.252, 0.91, 0.08)), 0.0085, 0.0070, 0.0)
        ridge(S((0.272, 0.895, 0.045)), 0.0080, 0.0070)
        for k in range(4):
            z = 0.028 + k * 0.020
            ridge(S((0.273, 0.822, z)), 0.0062, 0.0055)
            ridge(S((0.275, 0.762, z + 0.012)), 0.0050, 0.0042)
            ridge(S((0.273, 0.818, z), (0.268, 0.880, 0.045 + k * 0.008)), 0.0030, 0.0030)
        # Stockings: slack at the knee, wrinkled down to the ankle, over next to no leg
        for k in range(4):
            y = 0.550 - k * 0.026
            groove(S((0.055, y + 0.012 * (k % 2), 0.045), (0.100, y - 0.010, 0.075), (0.142, y + 0.010 * ((k + 1) % 2), 0.040)), 0.0065, 0.0065, 0.8)
        for k in range(6):
            y = 0.235 - k * 0.023
            groove(S((0.070, y + 0.008 * math.sin(k * 2.1), 0.0), (0.104, y - 0.008, 0.030), (0.138, y + 0.008 * math.cos(k * 1.7), 0.0), (0.105, y + 0.010, -0.050)), 0.0055, 0.0055, 0.9)
        for x0, x1 in ((0.060, 0.075), (0.115, 0.125)):
            groove(S((x0, 0.90, 0.065), (x1 - 0.008, 0.75, 0.065), (x1, 0.60, 0.060)), 0.0110, 0.0060, 0.6)
        ridge(S((0.102, 0.495, 0.065)), 0.0190, 0.0080)
        # Shoes: a welt round the sole, a seam over the toes, creases where the foot bends
        rim = [(0.110 + 0.043 * math.sin(a), 0.017, 0.045 + 0.100 * math.cos(a)) for a in (k / 14 * math.tau for k in range(15))]
        groove(S(*rim), 0.0034, 0.0042, 0.6)
        for k in range(3):
            groove(S((0.082, 0.050, 0.080 - k * 0.011), (0.112, 0.070, 0.074 - k * 0.011), (0.140, 0.050, 0.080 - k * 0.011)), 0.0034, 0.0030, 0.7)
    ridge([(0, 1.415, 0.12), (0, 1.330, 0.115), (0, 1.260, 0.105)], 0.0090, 0.0060)
    for k in range(5):  # the spine shows from in front, where there is no belly
        ridge([(0, 1.200 - k * 0.034, 0.07)], 0.0110, 0.0075)
        groove([(-0.05, 1.183 - k * 0.034, 0.05), (0, 1.180 - k * 0.034, 0.07), (0.05, 1.183 - k * 0.034, 0.05)], 0.0060, 0.0045, 0.0)

    def dry(p, n):
        cloth = p.z < 0.94
        q = V((p.x * 60, p.y * 60, p.z * (18 if not cloth else 60))) + noise.noise_vector(p * 12) * 1.4
        line = max(0, 1 - abs(noise.noise(q)) * 5)
        return 0.0035 * noise.noise(p * 15) + 0.0012 * noise.noise(p * 40) - (0.0003 if cloth else 0.0011) * line

    clay.texture(dry)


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
            c = mix(c, bone, 0.45)
        if y > 1.55 and noise.noise(p * 13) > 0.12:
            c = mix(c, bone, 0.7)
        if y < 0.94 and y > 0.10:
            worn = noise.noise(p * 6) + 0.4 * noise.noise(p * 17)
            c = mix(hose, dark, 0.3) if worn < 0.26 else c
        if y < 0.085:
            c = of("leather", (0.040, 0.028, 0.020))
        return shade(c, 1 + 0.5 * noise.noise(p * 20) + 0.3 * noise.noise(p * 50))

    o = Creature(ZOMBIE_BONES, parts, 0.026)
    P, N, F, uv, _, o.b.relief = carve(parts, 0.0034, 12, 6200, wither)
    o.b.add(P, [flesh(p, n) for p, n in zip(P, N)], N, F, uv)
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
    n = 34
    gap = lambda y: front * (0.75 + 0.8 * (y - 0.95))

    # Its front edges are finer than the rest, for the braid
    even = lambda u: u - 0.62 * math.sin(u * math.tau) / math.tau

    def coated(u, v):
        if 0.1 < u < 0.9 and 0.2 < v < 1:  # no thread runs quite straight, nor does a tear
            q = V((u * 31, v * 19, 2))
            u, v = u + 0.012 * noise.noise(q * 1.7), v + 0.020 * noise.noise(q * 1.7 + V((9, 0, 0)))
        u = 1 - even(u)
        j = min(len(rows) - 2, int(v * (len(rows) - 1)))
        f = v * (len(rows) - 1) - j
        y, w, d, z0 = (p + (q - p) * f for p, q in zip(rows[j], rows[j + 1]))
        a = gap(y) + (math.tau - 2 * gap(y)) * u
        # It hangs in folds from the shoulders, and is pulled in by the belt
        fold = (0.009 * math.sin(a * 9 + math.sin(y * 9) * 1.5) + 0.004 * math.sin(a * 23 + y * 20)) * min(1, max(0, (1.45 - y) * 5)) * (0.35 if abs(y - 1.075) < 0.05 else 1)
        flare = 0.010 * max(0, 1 - min(u, 1 - u) * 14)  # the front edges turn outward
        return ringed(a, y, w + 0.004 + fold + flare, d + 0.004 + fold + flare, z0)

    def velvet(u, v, p):
        if min(even(u), 1 - even(u)) < 0.020 or v < 0.035:  # tarnished braid all round
            return shade(trim, (1.5 if round(v * 60) % 2 else 0.9) * (1 + 0.6 * noise.noise(p * 30)))
        bare = max(0, noise.noise(p * 9) + 0.5 * noise.noise(p * 26) - 0.15)
        return shade(mix(coat, of("cloth", (0.110, 0.070, 0.055)), min(0.8, bare * 1.6)), (1.15 - 0.35 * v) * (1 + 0.7 * noise.noise(p * 7)))

    holes = lambda u, v: noise.noise(V((u * 9, v * 5, 4))) + 0.35 * noise.noise(V((u * 30, v * 17, 1))) < 0.46 or min(u, 1 - u) < 0.07 or v < 0.25
    shell(o, coated, n, 21, velvet, lambda u, v, p: shade(velvet(u, v, p), 0.4), 0.0045, None, 1.8, keep=holes)
    for s in (-1, 1):  # buttons, those that are left, and frogging to go with them
        for k, y in enumerate((1.36, 1.29, 1.22, 1.15)):
            if (s, k) in ((1, 1), (-1, 2)):
                continue
            q = coated(0.915 if s > 0 else 0.085, (7 - 7 * (y - 0.95) / 0.585) / 7)
            o.lump((q.x, q.z, -q.y + 0.004), (0.0085, 0.0085, 0.0050), of("metal", (0.210, 0.150, 0.060)), None, 4, 8)
            r = coated(0.845 if s > 0 else 0.155, (7 - 7 * (y - 0.95) / 0.585) / 7)
            o.b.tube([q, q.lerp(r, 0.5) + G(0, 0.004, 0.008), r + (r - G(0, y, 0)).normalized() * 0.004], [0.0034] * 3, 4, shade(trim, 1.3))
            o.tie()
    for k in range(16):
        over = k >= 8
        a = front * 0.8 + (math.tau - 1.6 * front) * ((k % 8) + (0.75 if over else 0.4)) / 8
        q = lambda da: ringed(a + da, 0.965, 0.166 + 0.006 * over, 0.124 + 0.006 * over, 0)
        long = rnd.uniform(0.20, 0.32) if over else rnd.uniform(0.32, 0.46)
        side = "th_l" if math.sin(a) > 0 else "th_r"
        tatter(o, (q(-0.38), q(0.38)), G(math.sin(a) * 0.05, -long, math.cos(a) * 0.05), shade(coat, rnd.uniform(0.75, 1.5)), lambda p, s=side: {"hips": max(0.35, 1 - (0.955 - p.z) * 2.4), s: min(0.65, (0.955 - p.z) * 2.4)}, rnd, 7, 6, k=1.2)
    tatter(o, (G(-0.080, 1.07, 0.122), G(0.080, 1.07, 0.122)), G(0, -0.42, 0.02), shade(trim, 0.55), lambda p: {"hips": 0.7, "th_l": 0.15, "th_r": 0.15}, rnd, 8, 8, k=1.2)
    for s in (-1, 1):  # sleeves in ruins
        A, B = G(s * 0.180, 1.435, 0.012), G(s * 0.227, 1.130, 0.0)
        d = (B - A).normalized()
        e1 = d.cross(G(0, 0, 1)).normalized()
        e2 = d.cross(e1)
        arm, fore = f"ua_{'l' if s > 0 else 'r'}", f"fa_{'l' if s > 0 else 'r'}"

        def sleeve(u, v):
            a = u * math.tau
            r = (0.050 + 0.018 * math.sin(math.pi * min(1, v * 1.8)) + 0.004 * v) * (1 + 0.07 * math.sin(a * 5 + v * 4) + 0.09 * math.sin(v * 22 + math.sin(a) * 2) * v)
            return A.lerp(B, v) + (e1 * math.cos(a) + e2 * math.sin(a)) * r

        shell(o, sleeve, 14, 11, lambda u, v, p: shade(coat, (1 + 0.45 * math.sin(v * 22 + math.sin(u * math.tau) * 2) * v) * (1.05 + 0.7 * noise.noise(p * 12))), lambda u, v, p: shade(coat, 0.4), 0.0045, arm, 1.8, keep=lambda u, v: v < 0.55 or noise.noise(V((u * 6, v * 5, s * 3))) < 0.44)
        for k in range(6):
            a = k / 6 * math.tau
            p = lambda t: B.lerp(A, 0.06) + G(math.cos(a + t) * 0.053, 0, math.sin(a + t) * 0.053)
            tatter(o, (p(-0.6), p(0.6)), G(0, -rnd.uniform(0.07, 0.17), 0), shade(coat, rnd.uniform(0.8, 1.4)), fore, rnd, 4, 4)
    around = lambda y, out: lambda u, v: ringed(-u * math.tau, y + 0.018 - v * 0.036, 0.150 + out, 0.118 + out, 0)
    shell(o, around(1.075, 0.008), 26, 2, lambda u, v, p: shade(LEATHER, (1.5 if abs(v - 0.5) > 0.4 else 0.95) * (1 + 0.5 * noise.noise(p * 40))), shade(LEATHER, 0.4), 0.006, "hips", 1.7)
    brass = of("metal", (0.240, 0.170, 0.065))
    frame = [G(x, 1.075 + y, 0.134) for x, y in ((-0.026, -0.024), (0.026, -0.024), (0.026, 0.024), (-0.026, 0.024), (-0.026, -0.024))]
    o.b.tube(frame, [0.0045] * 5, 5, brass)
    o.b.tube([G(-0.024, 1.075, 0.137), G(0.012, 1.076, 0.139)], [0.0032, 0.0026], 5, brass)
    o.tie("hips")
    for s in (-1, 1):  # and a buckle on each shoe
        o.b.tube([G(s * 0.110 + x, 0.066 + y, 0.078 + z) for x, y, z in ((-0.014, 0, 0.008), (0.014, 0, 0.008), (0.014, 0.008, -0.008), (-0.014, 0.008, -0.008), (-0.014, 0, 0.008))], [0.0030] * 5, 4, brass)
        o.tie(f"ft_{'l' if s > 0 else 'r'}")
    o.export(OUT, "zombie", 0.24, 0.42)


noise.seed_set(1)
zombie()

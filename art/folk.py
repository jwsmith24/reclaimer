"""Builds people: the mage you work for, and townsfolk with no part in the game for now. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/folk.py

Writes public/models/folk/*.glb. They have the hero's skeleton and a face made the same way
(art/hero.py), so the hero's clips fit them. src/client/scene/folk.ts poses them.
"""
import copy
import math
import random
import sys

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

import hero
from body import Capsule, Creature, G, Lump
from hero import BONES, Looks, along, band, head_point, headed, skin_of
from gear import shell
from kit import UP, mix, of, out_dir, shade
from sculpt import carve

OUT = out_dir("folk")
WOODEN, IRON, BRASS = of("wood", (0.135, 0.088, 0.052)), of("metal", (0.046, 0.046, 0.048)), of("metal", (0.200, 0.140, 0.055))
SHOE = of("leather", (0.050, 0.032, 0.021))


def torso(o=0.0, wide=1.0):
    """Narrower in the shoulder and waist than the hero, and fuller in the bust and hip."""
    e = lambda *r: tuple(x * wide + o for x in r)
    parts = [
        Lump("chest", (0, 1.370, -0.006), e(0.150, 0.150, 0.100)),
        Lump("spine", (0, 1.190, 0.000), e(0.122, 0.150, 0.088)),
        Lump("hips", (0, 1.010, -0.010), e(0.160, 0.120, 0.112)),
    ]
    for s in (-1, 1):
        parts += [
            Capsule("chest", (s * 0.035, 1.528, -0.018), 0.042 * wide + o, (s * 0.172, 1.462, -0.012), 0.046 * wide + o),
            Lump("chest", (s * 0.066 * wide, 1.345, 0.068), e(0.066, 0.066, 0.060)),
            Lump("hips", (s * 0.078, 0.960, -0.045), e(0.085, 0.085, 0.076)),
        ]
    return parts


def arms(o=0.0, wide=1.0, upto=1.0):
    """Down to the wrist, or part of the way along the forearm."""
    parts = []
    for side, s in (("l", 1), ("r", -1)):
        A, B = V((s * 0.27, 1.19, -0.02)), V((s * 0.325, 0.95, 0.03))
        parts += [
            Lump(f"ua_{side}", (s * 0.198, 1.438, -0.01), tuple(x * wide + o for x in (0.058, 0.066, 0.058))),
            Capsule(f"ua_{side}", (s * 0.208, 1.40, -0.01), 0.047 * wide + o, (s * 0.27, 1.19, -0.02), 0.036 * wide + o),
            Capsule(f"fa_{side}", tuple(A), 0.037 * wide + o, tuple(A.lerp(B, upto)), (0.037 - 0.012 * upto) * wide + o),
        ]
    return parts


def digits(fist=False):
    """The four fingers of a left hand, from the knuckle to the tip, and then the thumb: how thick, and the way it bends."""
    out = []
    for k in range(4):
        z, L = 0.016 + k * 0.0195, (0.030, 0.035, 0.036, 0.031)[k]
        if fist:
            pts = [(0.350, 0.872, z), (0.349, 0.836, z), (0.318, 0.828, z), (0.312, 0.850, z)]
        else:
            pts = [(0.338, 0.858, z), (0.337, 0.858 - L, z), (0.329, 0.858 - L * 1.75, z), (0.317, 0.858 - L * 2.3, z)]
        out.append((0.0098 - 0.0007 * abs(k - 1.5), pts))
    return out + [(0.0125, [(0.322, 0.905, 0.066), (0.314, 0.868, 0.087), (0.320, 0.832, 0.094) if fist else (0.312, 0.838, 0.098)])]


# The same for a hand that holds a quill between finger and thumb
PEN_DIGITS = [
    (0.0088, [(0.338, 0.858, 0.016), (0.336, 0.828, 0.018), (0.318, 0.818, 0.022), (0.307, 0.834, 0.026)]),
    (0.0094, [(0.338, 0.858, 0.0355), (0.337, 0.826, 0.038), (0.320, 0.811, 0.044), (0.306, 0.822, 0.050)]),
    # Under the quill, then on it, and the thumb against it
    (0.0094, [(0.338, 0.858, 0.055), (0.338, 0.824, 0.060), (0.324, 0.801, 0.069), (0.308, 0.794, 0.077)]),
    (0.0090, [(0.338, 0.858, 0.0745), (0.341, 0.828, 0.0765), (0.334, 0.811, 0.079), (0.3225, 0.803, 0.0808)]),
    (0.0115, [(0.322, 0.905, 0.066), (0.307, 0.868, 0.091), (0.3015, 0.812, 0.0935)]),
]


def hand_parts(bone, s, fingers):
    m = lambda p: (s * p[0], p[1], p[2])
    parts = [Lump(bone, m((0.332, 0.893, 0.045)), (0.021, 0.046, 0.039)), Capsule(bone, m((0.325, 0.965, 0.028)), 0.024, m((0.330, 0.915, 0.040)), 0.024)]
    for r, pts in fingers:
        parts += [Capsule(bone, m(p), r, m(q), r * 0.95) for p, q in zip(pts, pts[1:])]
    return parts


def hands(c, skin, fist=None):
    """Loosely open, with the fingers curling a little. The one named `fist` is closed around something."""
    for side, s in (("l", 1), ("r", -1)):
        skin_of(c, hand_parts(f"hand_{side}", s, digits(side == fist)), 0.0055, 2, 800, lambda p, n: shade(skin, 0.95 + 0.3 * noise.noise(p * 40)), bone=f"hand_{side}")


def work_hand(clay, s, fingers, put):
    """Knuckles, tendons and the creases of the joints. `put` says where on the clay a place on the hand is."""
    at = lambda x, y, z: put(s * x, y, z)
    for k, (r, pts) in enumerate(fingers):
        thumb = k == 4
        for i, (p, q, w) in enumerate(zip(pts, pts[1:], pts[2:])):
            back = [2 * b - a - e for a, b, e in zip(p, q, w)]
            n = max(1e-6, math.hypot(*back))
            x, y, z = (b + 1.3 * r * g / n for b, g in zip(q, back))
            clay.ridge([at(x, y, z)], 0.0090, 0.0016, 0.7)
            for dy in (-0.0022, 0.0022):
                clay.groove([at(x, y + dy, z - 0.006), at(x + 0.001, y + dy, z), at(x, y + dy, z + 0.006)], 0.0018, 0.0014, 0.3)
        if not thumb:
            x, y, z = pts[0]
            clay.ridge([at(x + 0.012, y + 0.004, z)], 0.0130, 0.0044, 0.8)
            clay.ridge([at(x + 0.012, y + 0.012, z), at(x + 0.010, y + 0.040, 0.045 + (z - 0.045) * 0.55), at(x + 0.006, y + 0.075, 0.040 + (z - 0.045) * 0.25)], 0.0045, 0.0022)
            if k < 3:
                clay.groove([at(x + 0.012, y - 0.004, z + 0.0098), at(x + 0.012, y + 0.018, z + 0.0085)], 0.0050, 0.0030, 0)
    clay.ridge([at(0.350, 0.925, 0.020), at(0.354, 0.900, 0.040), at(0.352, 0.878, 0.044)], 0.0034, 0.0018)  # a vein


def nails(c, bone, s, fingers, tone):
    for r, pts in fingers:
        p, q = (V((s * x, -z, y)) for x, y, z in pts[-2:])
        d = (q - p).normalized()
        n = d.cross(G(0, 0, 1)).normalized()
        if n.dot(q - G(s * 0.322, 0.862, q.y * -1)) < 0:
            n = -n
        w = d.cross(n)
        P, N = [], []
        for j in range(5):
            for i in range(5):
                u, v = j / 2 - 1, i / 2 - 1
                round_ = 1 - 0.30 * u * u
                a = v * 0.80 * round_
                N.append((n * math.cos(a) + w * math.sin(a)).normalized())
                P.append(q + d * r * (0.12 + 0.62 * u) * (1 - 0.15 * v * v) + N[-1] * (r * (1.0 - 0.10 * max(0, u) ** 2) + 0.0004 - 0.0012 * (abs(u) == 1 or abs(v) == 1)))
        c.b.add(P, [tone] * 25, N, [(5 * j + i, 5 * j + i + 1, 5 * j + i + 6, 5 * j + i + 5) for j in range(4) for i in range(4)])
        c.tie(bone)


def moved(part, k, up):
    """The same lump, `k` times as big and moved up."""
    q = copy.copy(part)
    if isinstance(part, Capsule):
        q.a, q.b, q.ra, q.rb = part.a * k + UP * up, part.b * k + UP * up, part.ra * k, part.rb * k
    else:
        q.c, q.r = part.c * k + UP * up, part.r * k
    return q


def cloth_shell(c, fn, nu, nv, front, back, thick, bone, toward=None):
    """`shell` with its outer side `toward` a direction, or away from the middle of what it goes round."""
    P = [[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)]
    out = 0
    for a, b in zip(P, P[1:]):
        hub = sum(a, V((0, 0, 0))) / len(a)
        out += sum((a[i + 1] - a[i]).cross(b[i] - a[i]).dot(toward or a[i] - hub) for i in range(nu))
    if out > 0:
        return shell(c, fn, nu, nv, front, back, thick, bone)
    shell(c, lambda u, v: fn(1 - u, v), nu, nv, (lambda u, v, p: front(1 - u, v, p)) if callable(front) else front, back, thick, bone)


def follow(p):
    """Skirts hang from the hips, and give a little to the knees."""
    t = min(0.45, max(0, (1.0 - p.z) * 0.7))
    k = min(1, max(0, 0.5 + p.x * 3))
    return {b: x for b, x in (("hips", 1 - t), ("th_l", t * k), ("th_r", t * (1 - k))) if x > 0.01}


def bell(waist, hem, wide, o=0.0, folds=11, deep=0.022):
    """Points on a gathered skirt: a from the front, v from the waist down."""
    top, low = waist[0], hem

    def at(a, v):
        y = top + (low - top) * v
        out = math.sin(min(1, v * 2.6) * math.pi / 2)
        w = waist[1] + (0.180 * wide - waist[1]) * out + 0.085 * wide * v
        d = waist[2] + (0.150 * wide - waist[2]) * out + 0.105 * wide * v
        fold = deep * min(1, v * 1.6 + 0.12) * (math.sin(a * folds + 1.3 * math.sin(a * 2)) + 0.4 * math.sin(a * folds * 2.3 + 1))
        r = 1 + (fold + o) / 0.2
        return G(math.sin(a) * w * r, y + (0.006 * math.sin(a * folds) if v > 0.95 else 0), math.cos(a) * d * r - 0.006)
    return at


def cloth(color, coarse=0.5, weave=0.0):
    color = of("cloth", color)
    return lambda p, n: shade(color, 1.0 + coarse * noise.noise(p * 7) + 0.28 * noise.noise(p * 26) + weave * math.sin(p.z * 260))


def shoes(c):
    for side, s in (("l", 1), ("r", -1)):
        c.lump((s * 0.112, 0.045, 0.045), (0.045, 0.040, 0.118), SHOE, f"ft_{side}", 7, 12)
        c.lump((s * 0.112, 0.012, 0.045), (0.048, 0.012, 0.122), shade(SHOE, 0.45), f"ft_{side}", 4, 12)
        c.b.tube([G(s * 0.110, y, -0.025) for y in (0.05, 0.12, 0.40)], [0.040, 0.034, 0.048], 10, of("cloth", (0.12, 0.11, 0.095)))
        c.tie(f"sh_{side}")


def sleeve(c, side, t0, t1, r0, r1, color):
    """A turned-back cuff or a gathered wrist, along the forearm."""
    s = 1 if side == "l" else -1
    A, B = G(s * 0.27, 1.19, -0.02), G(s * 0.325, 0.95, 0.03)
    at = lambda t: A.lerp(B, t)
    c.b.tube([at(t0), at(t0 + 0.02), at((t0 + t1) / 2), at(t1 - 0.02), at(t1)], [r0 * 0.8, r0, (r0 + r1) / 2 * 1.06, r1, r1 * 0.75], 14, color, 0.06)
    c.tie(f"fa_{side}")


def strand(c, pts, r, color, sides=5):
    c.b.tube([G(*p) for p in pts], r, sides, color)


def scalp(grow=0.0):
    return [Lump("head", headed((0, 1.762, -0.014)), (0.092 + grow, 0.108 + grow, 0.118 + grow)), Lump("head", headed((0, 1.715, -0.040)), (0.074 + grow, 0.074 + grow, 0.076 + grow))]


def locks(c, tone, rnd, count, toward, front):
    """Hair combed back over the head toward a point, each lock lying along the curve of it."""
    skull = scalp(0.006)
    goal, mid = G(*headed(toward)), G(*headed((0, 1.752, -0.012)))

    def lay(p, lift):
        n = (p - mid).normalized()
        while min(q.distance(p) for q in skull) > lift:
            p = p - n * 0.0015
        while min(q.distance(p) for q in skull) < lift:
            p = p + n * 0.0015
        return p, n
    done = 0
    while done < count:
        a, y = rnd.uniform(-2.6, 2.6), rnd.uniform(1.735, 1.848)
        p = G(*headed(head_point(a, y)))
        if not front(p):
            continue
        L, w0, q = rnd.uniform(0.050, 0.095), rnd.uniform(0.004, 0.0075), shade(tone, rnd.uniform(0.6, 1.7))
        P, N, C = [], [], []
        steps = 4
        for k in range(steps + 1):
            p, n = lay(p, 0.0015 + 0.0035 * math.sin(k / steps * math.pi))
            d = goal - p
            d = (d - n * d.dot(n)).normalized()
            w = d.cross(n).normalized() * w0 * (0.6, 1, 1, 0.75, 0.05)[k]
            P += [p - w, p + n * 0.0015, p + w]
            N += [n - w.normalized() * 0.5, n, n + w.normalized() * 0.5]
            C += [shade(q, 0.8), shade(q, 1.15), shade(q, 0.8)]
            p = p + d * L / steps
        c.b.add(P, C, N, [(3 * k + i, 3 * k + i + 1, 3 * k + i + 4, 3 * k + i + 3) for k in range(steps) for i in (0, 1)])
        done += 1
    c.tie("head")


def neckband(c, parts, w, d, r, color, dip=0.0):
    """A rolled edge where cloth meets the neck, laid on the shoulders."""
    pts = []
    for k in range(33):
        a = k / 32 * math.tau
        x, z, y = math.sin(a) * w, math.cos(a) * d - 0.010 + dip * max(0, math.cos(a)), 1.62
        while y > 1.3 and min(q.distance(G(x, y, z)) for q in parts) > r * 0.4:
            y -= 0.002
        pts.append(G(x, y, z))
    c.b.tube(pts, [r] * 33, 7, color)
    c.tie("chest")


def finish(c, name, sink):
    """The hero's collars hide a long neck. These show it, so their heads sit lower."""
    for k, w in enumerate(c.weights):
        c.b.v[k] = c.b.v[k] - UP * sink * (w.get("head", 0) + sum(x for bone, x in w.items() if bone in hero.FACIAL) + 0.6 * w.get("neck", 0))
    c.export(OUT, name, 0.22, 0.5)


# --------------------------------------------------------------------------


def bess():
    """The cook: sixty or so, broad, sleeves up, hair under a kerchief, and never without the ladle."""
    who = Looks(skin=(0.245, 0.135, 0.092), flush=(0.235, 0.075, 0.054), stubble=None, hair=(0.200, 0.190, 0.178), iris=(0.060, 0.085, 0.110), scar=False, seed=4,
                neck=1.16, jaw=1.10, brow=0.45, nose=0.86, slim=0.92, lips=0.95, chin=0.55, hollows=-0.3, cheeks=0.95, lines=0.7, lids=0.6, mouth=0.88, brows=60)
    wide = 1.22
    dress, linen, kerchief = (0.060, 0.072, 0.088), (0.115, 0.100, 0.076), (0.140, 0.034, 0.026)
    parts = torso(0, wide) + arms(0, 1.22) + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.035, 0.05, 0.05)))
    c = Creature(BONES, parts, 0.018)
    rnd = random.Random(21)
    hero.face(who, c)

    # Dress, with a square neck over a linen shift
    hole = lambda p: max(abs(p.x) / 0.098 - 1, (1.425 - p.z) / 0.1) if -p.y > -0.01 else (math.hypot(p.x / 0.090, (p.y - 0.02) / 0.085) - 1 if p.z > 1.45 else 1)
    skin_of(c, torso(0.006, wide) + [q for q in arms(0.006, 1.22, 0.02) if not q.bone.startswith("fa")], 0.0125, 5, 4200, cloth(dress, 0.6),
            lambda p, n: 0.005 * noise.noise(V((p.x * 18, p.y * 18, p.z * 10))), keep=lambda p: min(p.z - 0.98, hole(p) * 0.09, 0.248 - abs(p.x) + 0.3 * max(0, p.z - 1.30)))
    skin_of(c, torso(0.000, wide), 0.0125, 4, 2400, cloth(linen, 0.3), lambda p, n: 0.003 * math.sin(p.x * 210), keep=lambda p: min(p.z - 1.30, math.hypot(p.x / 0.082, (p.y - 0.010) / 0.080) - 1 if p.z > 1.44 else 1))
    skin_of(c, arms(0.016, 1.24, 0.16), 0.0115, 3, 2400, cloth(linen, 0.35), lambda p, n: 0.006 * math.sin(p.z * 74 + 3 * noise.noise(p * 11)), keep=lambda p: min(1.300 - p.z + 0.03 * noise.noise(p * 9), abs(p.x) - 0.19))
    skin_of(c, arms(0.0, 1.20), 0.0105, 3, 1800, lambda p, n: shade(who.skin, 0.95 + 0.25 * noise.noise(p * 24)), keep=lambda p: 1.175 - p.z)
    neckband(c, torso(0.004, wide), 0.092, 0.088, 0.0045, linen)
    for side in "lr":
        sleeve(c, side, 0.06, 0.26, 0.060, 0.062, shade(linen, 0.92))
    hands(c, who.skin, "r")
    shoes(c)

    skirt = bell((1.090, 0.163, 0.128), 0.085, 1.16)
    c.b.sheet(lambda u, v: skirt((0.5 - u) * math.tau + math.pi, v), 84, 14, lambda u, v: shade(dress, 1.0 - 0.35 * max(0, v - 0.75) * 4 * 0.6), 0.7)
    c.tie(follow)
    # Apron: a bib, a panel wrapping the front, and ties round the waist
    stain = lambda u, v: mix(linen, (0.120, 0.075, 0.045), min(0.55, max(0, 0.9 * noise.noise(V((u * 5, v * 5, 3))) + 0.25 * (1 - abs(v - 0.35) * 3))))
    over = bell((1.100, 0.163, 0.128), 0.085, 1.16, 0.010)
    c.b.sheet(lambda u, v: over((0.5 - u) * 2.5, v * 0.80), 34, 12, stain, 0.35)
    c.tie(follow)
    front = lambda x, y: next(z for z in (0.32 - 0.003 * k for k in range(110)) if min(q.distance(G(x, y, z)) for q in CHEST) < 0.012 or z < 0)
    CHEST = torso(0.006, wide)
    c.b.sheet(lambda u, v: G((0.5 - u) * (0.200 + 0.050 * v), 1.405 - 0.32 * v, front((0.5 - u) * (0.200 + 0.050 * v), 1.405 - 0.32 * v)), 12, 12, linen, 0.35)
    c.tie()
    A = [k / 36 * math.tau for k in range(37)]
    band(c, [skirt(a, 0.0) + G(math.sin(a) * 0.016, 0.004, math.cos(a) * 0.016) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.040, shade(linen, 0.85), "hips", UP)
    for s in (-1, 1):
        strand(c, [(0, 1.092, -0.150), (s * 0.045, 1.115, -0.172), (s * 0.075, 1.085, -0.170), (0, 1.088, -0.156)], [0.008, 0.013, 0.012, 0.007], shade(linen, 0.9))
        strand(c, [(0, 1.090, -0.152), (s * 0.022, 0.99, -0.196), (s * 0.034, 0.87, -0.236)], [0.008, 0.011, 0.005], shade(linen, 0.85))
    c.tie("hips")
    for s in (-1, 1):
        strap = [(s * 0.090, 1.400, front(0.090, 1.400)), (s * 0.105, 1.470, 0.070), (s * 0.105, 1.512, 0.010), (s * 0.090, 1.490, -0.075)]
        c.b.tube([G(*p) for p in strap], [0.010, 0.011, 0.011, 0.009], 6, shade(linen, 0.92))
    c.tie("chest")

    # Grey hair at the brow and nape, and the kerchief over the rest
    edge = lambda p: 0.088 - max(0, 1.800 - (1.61 + (p.z - 1.61) / 1.1)) * 1.30 + p.y / 1.1
    skin_of(c, scalp(0.003), 0.009, 2, 1100, lambda p, n: shade(who.hair, 1 + 0.8 * noise.noise(V((p.x * 60, p.y * 9, p.z * 9)))), keep=lambda p: min(edge(p) - 0.014, p.z - 1.655), bone="head")
    fold = lambda p, n: 0.0035 * math.sin(math.atan2(p.x, -p.y) * 16 + p.z * 40)
    skin_of(c, scalp(0.013) + [Lump("head", headed((0, 1.745, -0.110)), (0.048, 0.050, 0.040))], 0.009, 3, 2600, cloth(kerchief, 0.6), fold, keep=lambda p: min(edge(p), p.z - 1.668 - max(0, -p.y) * 0.5), bone="head")
    rim = []
    for k in range(29):
        a = -1.95 + 3.9 * k / 28
        y = 1.808 - 0.100 * (abs(a) / 1.95) ** 1.6
        x, y, z = head_point(a, y)
        rim.append(G(*headed((x * 1.17, y, z * 1.12))))
    c.b.tube(rim, [0.004] + [0.0085] * 27 + [0.004], 6, shade(kerchief, 0.85))
    for s in (-1, 1):  # knotted at the nape
        strand(c, [(0, 1.690, -0.128), (s * 0.030, 1.665, -0.146), (s * 0.050, 1.610, -0.150)], [0.012, 0.017, 0.004], kerchief)
        strand(c, [headed((s * 0.060, 1.796, 0.056)), headed((s * 0.075, 1.772, 0.036)), headed((s * 0.080, 1.735, 0.022))], [0.005, 0.0055, 0.001], shade(who.hair, 1.3))
    c.tie("head")

    # The ladle, held like a dagger so that it goes down into the pot
    o = G(-0.332, 0.853, 0.045)
    at = lambda d, x=0.0: o - G(0, 0, 1) * d + G(0, x, 0)
    c.b.tube([at(-0.10), at(0.0), at(0.22), at(0.42)], [0.010, 0.0085, 0.0075, 0.0085], 7, WOODEN)
    c.b.tube([at(0.41, 0.006), at(0.435, 0.010), at(0.46, 0.014), at(0.485, 0.016)], [0.010, 0.030, 0.036, 0.018], 10, shade(WOODEN, 0.8))
    c.tie("hand_r")
    finish(c, "bess", 0.052)


def joss():
    """The smith: fifty, bald, bearded, built like a door. Rolled sleeves and a scorched leather apron."""
    who = Looks(skin=(0.300, 0.165, 0.112), flush=(0.300, 0.095, 0.068), stubble=(0.070, 0.048, 0.034), hair=(0.066, 0.044, 0.030), iris=(0.048, 0.042, 0.026), scar=False, seed=12,
                neck=1.28, jaw=1.10, brow=1.15, nose=1.10, slim=1.16, lips=0.8, chin=1.1, hollows=0.2, cheeks=0.45, lines=0.6, brows=130)
    shirt, wool, hide = (0.125, 0.092, 0.064), (0.046, 0.043, 0.040), (0.070, 0.042, 0.026)
    trunk = lambda o=0.0: hero.torso_parts(o) + [Lump("spine", (0, 1.150, 0.045), (0.150 + o, 0.140 + o, 0.105 + o)), Lump("chest", (0, 1.360, 0.005), (0.185 + o, 0.140 + o, 0.118 + o))]
    big = 1.22
    parts = trunk() + arms(0.0, big) + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.042, 0.055, 0.055)))
    c = Creature(BONES, parts, 0.018)
    hero.face(who, c)

    # Bare forearms, then a shirt rolled above the elbow
    skin_of(c, [q for q in arms(0.002, big) if q.bone.startswith("fa")], 0.0105, 3, 1200, lambda p, n: shade(who.skin, 0.95 + 0.25 * noise.noise(p * 30)), keep=lambda p: 1.215 - p.z)
    crease = lambda p, n: (0.005 + 0.008 * math.sin(p.z * 70 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.20 else 0.007 * noise.noise(V((p.x * 15, p.y * 15, p.z * 9))))
    skin_of(c, trunk(0.004) + arms(0.008, big), 0.0125, 3, 4600, cloth(shirt, 0.6), crease, keep=lambda p: min(p.z - 0.98, 1.545 - p.z, p.z - 1.190 if abs(p.x) > 0.235 else 1))
    neckband(c, trunk(0.004), 0.084, 0.076, 0.007, shade(shirt, 0.8))
    for side in "lr":
        sleeve(c, side, -0.14, 0.06, 0.064, 0.058, shade(shirt, 0.9))

    def leg(p, n):
        if p.z < 0.40 + 0.015 * noise.noise(p * 9):
            return shade(mix(hide, (0.120, 0.076, 0.046), 0.3 + 0.5 * noise.noise(p * 12)), 0.85)
        return shade(wool, 1 + 0.6 * noise.noise(p * 9))
    skin_of(c, hero.leg_parts(0.005) + [Lump("hips", (0, 1.000, -0.005), (0.172, 0.125, 0.138))], 0.0125, 3, 3000, leg, lambda p, n: 0.004 + 0.008 * math.sin(p.z * 60) * noise.noise(p * 6), keep=lambda p: 1.06 - p.z)
    for side, s in (("l", 1), ("r", -1)):
        c.lump((s * 0.115, 0.016, 0.045), (0.056, 0.016, 0.135), (0.022, 0.018, 0.015), f"ft_{side}", 4, 14)
    hands(c, who.skin, fist="r")

    # The apron: over the belly and down to the knee, hung from the neck
    solid = trunk(0.014)
    legs = solid + hero.leg_parts(0.022) + [Lump("hips", (0, 1.000, -0.005), (0.190, 0.140, 0.155))]

    def front(x, y, over=solid):
        z = 0.34
        while z > 0 and min(q.distance(G(x, y, z)) for q in over) > 0.004:
            z -= 0.003
        return z

    def apron(u, v):
        y = 1.440 - 0.940 * v
        wide = 0.105 + 0.075 * min(1, v * 2.6) + 0.02 * v
        x = (0.5 - u) * 2 * wide
        if y > 1.0:
            return G(x, y, front(x, y, legs))
        z = max(front(x, h, legs) for h in (1.0, 0.92, 0.84) if h >= y - 0.05 or h == 1.0)
        return G(x, y, z + 0.006 * math.sin(u * 14) * (1.0 - y) * 2 + 0.02 * (1.0 - y))
    burnt = lambda u, v: mix(shade(hide, 1.5), (0.020, 0.016, 0.013), min(0.8, max(0, noise.noise(V((u * 4, v * 8, 7))) * 1.3 + 0.1)))
    n0 = len(c.b.v)
    c.b.sheet(apron, 18, 34, burnt, 0.5)
    c.tie()
    for k in range(n0, len(c.b.v)):
        p = c.b.v[k]
        if p.z < 1.0:
            c.weights[k] = follow(p)
    A = [k / 32 * math.tau for k in range(33)]
    around = lambda a: G(math.sin(a) * 0.186, 1.060, math.cos(a) * 0.150 + 0.012)
    band(c, [around(a) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.036, shade(hide, 0.75), "hips", UP)
    for s in (-1, 1):
        strap = [(s * 0.090, 1.435, front(0.090, 1.435) + 0.004), (s * 0.098, 1.500, 0.085), (s * 0.092, 1.545, 0.010), (s * 0.075, 1.530, -0.075)]
        c.b.tube([G(*p) for p in strap], [0.010] * 4, 6, shade(hide, 0.9))
    c.tie("chest")
    c.b.box(G(-0.15, 1.085, 0.138), G(-0.16, 0.900, 0.150), 0.035, 0.014, IRON, 2)  # tongs in the belt
    c.b.box(G(-0.135, 1.085, 0.142), G(-0.175, 0.905, 0.152), 0.018, 0.014, IRON, 2)
    c.tie("hips")

    # A full beard, and what hair he has left
    jaw = [Lump("head", headed((0, 1.652, 0.052)), (0.052, 0.044, 0.044)), Lump("head", headed((0, 1.622, 0.056)), (0.036, 0.040, 0.030))]
    jaw += [Capsule("head", headed((s * 0.066, 1.725, 0.010)), 0.015, headed((s * 0.044, 1.655, 0.044)), 0.026) for s in (-1, 1)]
    mouth = lambda p: math.hypot(p.x / 0.027, (p.z - headed((0, 1.6775, 0))[1]) / 0.0085) - 1
    curl = lambda p, n: 0.006 * math.sin(p.x * 210 + 5 * noise.noise(p * 26)) * math.sin(p.z * 60 + 9 * p.x) + 0.004 * noise.noise(p * 70)
    beard = lambda p, n: shade(mix(who.hair, (0.190, 0.165, 0.140), 0.55 * max(0, min(1, (1.650 - p.z) * 14 + 0.3 * noise.noise(p * 40)))), 1 + 1.0 * noise.noise(V((p.x * 90, p.y * 90, p.z * 14))))
    skin_of(c, jaw, 0.006, 2, 1500, beard, curl, keep=lambda p: mouth(p) * 0.02 if -p.y > 0.05 else 1, bone="head")
    for s in (-1, 1):  # moustache
        strand(c, [headed((0.002 * s, 1.694, 0.092)), headed((s * 0.018, 1.690, 0.089)), headed((s * 0.034, 1.676, 0.076)), headed((s * 0.040, 1.655, 0.066))], [0.006, 0.0085, 0.007, 0.002], shade(who.hair, 1.2), 7)
    c.tie("head")
    fringe = lambda p: min(1.800 * 1.0 - (1.61 + (p.z - 1.61) / 1.1) - max(0, -p.y) * 0.5, p.z - 1.672, 0.012 + p.y / 1.1 + 0.0)
    skin_of(c, scalp(0.002), 0.0085, 2, 900, lambda p, n: shade(who.hair, 1 + 1.0 * noise.noise(V((p.x * 80, p.y * 80, p.z * 12)))), lambda p, n: 0.004 * noise.noise(V((p.x * 60, p.y * 60, p.z * 20))), keep=fringe, bone="head")

    # The hammer, its head up when the forearm is level
    o = G(-0.332, 0.853, 0.045)
    at = lambda d, y=0.0: o + G(0, y, d)
    c.b.tube([at(-0.09), at(0.05), at(0.20), at(0.31)], [0.014, 0.012, 0.013, 0.014], 7, WOODEN)
    c.b.box(at(0.29, -0.075), at(0.29, 0.075), 0.055, 0.060, IRON, 2, 0.0)
    c.tie("hand_r")
    finish(c, "joss", 0.026)


def anna():
    """The scholar: thirty-odd, plain wool, a shawl for the road, one long braid, a satchel full of paper and a notebook that is never shut."""
    who = Looks(skin=(0.355, 0.215, 0.150), flush=(0.320, 0.120, 0.090), stubble=None, hair=(0.092, 0.036, 0.016), iris=(0.050, 0.085, 0.060), scar=False, seed=6,
                neck=0.90, jaw=0.91, brow=0.25, nose=0.74, slim=0.80, lips=1.25, chin=0.75, hollows=0.4, cheeks=0.20, lids=0.5, mouth=0.80, brows=64)
    dress, shift, shawl = (of("cloth", c) for c in ((0.074, 0.082, 0.050), (0.225, 0.205, 0.170), (0.120, 0.062, 0.036)))
    lace, strap, purse, cover = (of("leather", c) for c in ((0.05, 0.03, 0.02), (0.070, 0.042, 0.026), (0.110, 0.070, 0.042), (0.050, 0.070, 0.095)))
    parts = torso() + arms() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.035, 0.05, 0.05)))
    c = Creature(BONES, parts, 0.018)
    rnd = random.Random(33)
    hero.face(who, c)

    hole = lambda p: math.hypot(p.x / 0.080, (p.y - 0.010) / 0.078) - 1 if p.z > 1.45 else 1
    vee = lambda p: abs(p.x) - (p.z - 1.36) * 0.36 if -p.y > 0 and p.z > 1.36 else 1
    skin_of(c, torso(0.006) + arms(0.006), 0.0115, 4, 5200, cloth(dress, 0.55),
            lambda p, n: (0.004 + 0.006 * math.sin(p.z * 76 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.19 else 0.005 * noise.noise(V((p.x * 18, p.y * 18, p.z * 10)))),
            keep=lambda p: min(p.z - (0.975 if abs(p.x) < 0.2 else 0.90), hole(p) * 0.08, vee(p)))
    skin_of(c, torso(0.001), 0.0115, 4, 2200, cloth(shift, 0.3), lambda p, n: 0.0025 * math.sin(p.x * 230), keep=lambda p: min(p.z - 1.30, (math.hypot(p.x / 0.062, (p.y - 0.008) / 0.066) - 1) * 0.07 if p.z > 1.46 else 1))
    for k in range(4):  # laced over the shift
        y = 1.385 + k * 0.028
        w = 0.010 + (y - 1.36) * 0.36
        z = next(z for z in (0.3 - 0.003 * q for q in range(100)) if min(p.distance(G(w, y, z)) for p in torso(0.006)) < 0.004 or z < 0)
        strand(c, [(-w, y, z), (w, y + 0.018, z)], [0.0028, 0.0028], lace, 4)
        strand(c, [(w, y, z), (-w, y + 0.018, z)], [0.0028, 0.0028], lace, 4)
    c.tie("chest")
    neckband(c, torso(0.003), 0.068, 0.068, 0.004, shift)
    for side in "lr":
        sleeve(c, side, 0.84, 0.99, 0.036, 0.034, shift)
    hands(c, who.skin)
    shoes(c)
    skirt = bell((1.090, 0.132, 0.098), 0.075, 1.0, folds=9, deep=0.020)
    muddy = lambda u, v: mix(dress, (0.055, 0.042, 0.030), max(0, (v - 0.80) * 3.5))
    c.b.sheet(lambda u, v: skirt((0.5 - u) * math.tau + math.pi, v), 80, 14, muddy, 0.7)
    c.tie(follow)
    A = [k / 36 * math.tau for k in range(37)]
    band(c, [skirt(a, 0.0) + G(math.sin(a) * 0.014, 0.004, math.cos(a) * 0.014) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.034, strap, "hips", UP)
    # A purse at the belt
    c.lump((0.150, 1.015, 0.070), (0.034, 0.048, 0.026), purse, "hips", 7, 12)
    strand(c, [(0.135, 1.095, 0.076), (0.150, 1.055, 0.080)], [0.005, 0.007], strap)
    c.tie("hips")
    # A satchel on the other side, with more paper in it than it was made for
    hide, flap = of("leather", (0.105, 0.055, 0.028)), of("leather", (0.080, 0.040, 0.020))
    c.b.box(G(-0.215, 0.800, 0.010), G(-0.200, 1.010, 0.010), 0.075, 0.250, hide, 3, 0.004)
    c.b.box(G(-0.256, 0.880, 0.010), G(-0.238, 1.022, 0.010), 0.012, 0.262, flap, 3, 0.003)
    c.b.box(G(-0.252, 1.020, 0.010), G(-0.165, 1.022, 0.010), 0.012, 0.262, flap, 2, 0.002)
    c.b.box(G(-0.264, 0.868, 0.010), G(-0.260, 0.905, 0.010), 0.008, 0.030, BRASS, 1)
    for z, r, up in ((0.090, 0.022, 0.150), (0.045, 0.019, 0.115), (-0.050, 0.023, 0.135)):
        c.b.tube([G(-0.205, 0.95, z), G(-0.200 - 0.02 * r, 1.02 + up, z - 0.35 * up)], [r, r], 9, (0.360, 0.315, 0.225))
    strand(c, [(-0.190, 1.015, 0.120), (-0.120, 1.110, 0.125), (-0.030, 1.200, 0.140)], [0.013, 0.013, 0.013], flap)
    strand(c, [(-0.190, 1.015, -0.100), (-0.110, 1.110, -0.115), (-0.020, 1.200, -0.125)], [0.013, 0.013, 0.013], flap)
    c.tie("hips")
    # The notebook, held against her
    o = G(0.332, 0.865, 0.045)
    c.b.box(o + G(-0.030, 0, -0.085), o + G(-0.030, 0, 0.085), 0.020, 0.115, (0.360, 0.320, 0.240), 2)
    for s in (-1, 1):
        c.b.box(o + G(-0.030 + s * 0.013, 0, -0.092), o + G(-0.030 + s * 0.013, 0, 0.092), 0.006, 0.124, cover, 2)
    c.tie("hand_l")

    # Shawl: round the shoulders, pinned on the chest, its point down the back
    around = [Lump("chest", (0, 1.370, -0.006), (0.150, 0.150, 0.100))] + torso(0.006) + arms(0.006)

    def shoulder(a, y):
        d = G(math.sin(a), 0, math.cos(a))
        p, r = G(0, y, -0.008), 0.45
        while r > 0.03 and min(q.distance(p + d * r) for q in around) > 0.013:
            r -= 0.004
        return p + d * r

    def wrap(u, v):
        a = (0.5 - u) * (math.tau - 0.36) + math.pi
        back = 0.5 - 0.5 * math.cos((u - 0.0) * math.tau)
        y0 = 1.560 - 0.085 * (1 - back) - 0.012 * math.sin(a) ** 2
        y1 = 1.335 - 0.030 * math.sin(u * math.tau * 2) ** 2 - 0.175 * max(0, back - 0.62) / 0.38 + 0.035 * (1 - back)
        y = y0 + (y1 - y0) * v
        p = shoulder(a, y)
        out = G(math.sin(a), 0, math.cos(a))
        return p + out * (0.012 * v + 0.006 * math.sin(v * 15 + 2.5 * math.sin(a * 2)) * (0.4 + v))
    plaid = lambda u, v: mix(shawl, (0.200, 0.135, 0.075), 0.65 * (abs((u * 26) % 1 - 0.5) > 0.40) + 0.65 * (abs((v * 5) % 1 - 0.5) > 0.38))
    n0 = len(c.b.v)
    c.b.sheet(wrap, 78, 12, plaid, 0.4)
    c.tie()
    # The hem sits off the arms, so it must not swing with them as far as the sleeves do.
    for k in range(n0, len(c.b.v)):
        w = c.weights[k]
        moved = {b: x * (0.45 if b.startswith("ua") else 0 if b.startswith("fa") else 1) for b, x in w.items()}
        moved["chest"] = moved.get("chest", 0) + 1 - sum(moved.values())
        c.weights[k] = {b: x for b, x in moved.items() if x > 0.01}
    hem = [wrap(k / 60, 1.0) for k in range(61)]
    m0 = len(c.b.v)
    for p in hem:  # fringe
        q = p - UP * rnd.uniform(0.022, 0.034)
        c.b.tube([p, q], [0.0035, 0.0012], 3, shade(shawl, rnd.uniform(0.9, 1.5)))
    row = 12 * 79
    for k in range(m0, len(c.b.v)):
        j = min(range(79), key=lambda i: (c.b.v[n0 + row + i] - c.b.v[k]).length_squared)
        c.weights.append(dict(c.weights[n0 + row + j]))
    c.b.tube([wrap(0.0, 0.42) + G(0, 0, 0.012), wrap(1.0, 0.42) + G(0, 0, 0.012)], [0.012, 0.012], 8, BRASS)
    c.lump(tuple((lambda p: (p.x, p.z, -p.y))((wrap(0.0, 0.42) + wrap(1.0, 0.42)) / 2 + G(0, 0, 0.020))), (0.017, 0.017, 0.007), BRASS, "chest", 6, 14)

    # Hair: parted, drawn back over the ears, and one braid brought forward over the shoulder
    tone = who.hair
    line = lambda p: 0.079 - max(0, 1.806 - (1.61 + (p.z - 1.61) / 1.1)) * 1.02 - 0.012 * math.exp(-((p.x / 0.010) ** 2)) + p.y / 1.1
    skin_of(c, scalp(0.006), 0.0085, 2, 1700, lambda p, n: shade(tone, (1 + 0.9 * noise.noise(V((p.x * 14, p.y * 14, p.z * 70)))) * (0.45 if abs(p.x) < 0.004 and p.z > 1.80 and -p.y > -0.03 else 1)), keep=lambda p: min(line(p), p.z - 1.660 - max(0, -p.y) * 0.4), bone="head")
    locks(c, tone, rnd, 420, (0.012, 1.690, -0.105), lambda p: line(p) > 0.006)
    for s in (-1, 1):  # what has come loose
        for k in range(2):
            q = headed((s * (0.067 + 0.004 * k), 1.782 - 0.016 * k, 0.040 - 0.014 * k))
            strand(c, [q, (q[0] + s * 0.008, q[1] - 0.025, q[2] + 0.005), (q[0] + s * 0.010, q[1] - 0.060, q[2] + 0.004), (q[0] + s * 0.002, q[1] - 0.095 - 0.02 * k, q[2] + 0.006)], [0.0025, 0.0032, 0.0026, 0.0005], shade(tone, 1.3), 4)
    c.tie("head")
    path = [(0.010, 1.690, -0.128), (0.050, 1.640, -0.112), (0.092, 1.590, -0.060), (0.104, 1.548, 0.012), (0.098, 1.490, 0.086), (0.090, 1.420, 0.142), (0.086, 1.340, 0.160), (0.084, 1.260, 0.150), (0.082, 1.200, 0.140)]

    def spine(t):
        x = t * (len(path) - 1)
        i = min(len(path) - 2, int(x))
        P = [V(path[max(0, min(len(path) - 1, i + k))]) for k in (-1, 0, 1, 2)]
        u = x - i
        return P[1] + 0.5 * u * (P[2] - P[0] + u * (2 * P[0] - 5 * P[1] + 4 * P[2] - P[3] + u * (3 * (P[1] - P[2]) + P[3] - P[0])))
    hang = lambda p: {"head": (k := min(1, max(0, (p.z - 1.56) / 0.10))), "chest": 1 - k} if p.z > 1.56 else {"chest": 1.0}
    beats = 15
    for k in range(beats):
        t = k / beats * 0.93
        r = 0.0225 * (1 - 0.45 * t)
        for s in (-1, 1):
            a, b = spine(t), spine(min(1, t + 0.085))
            d = (b - a).normalized()
            side = d.cross(V((0, 0.3, 1))).normalized() * s
            q = [a + side * r * 0.95, a.lerp(b, 0.45) + side * r * 0.75, b - side * r * 0.30]
            strand(c, [tuple(p) for p in q], [r * 0.55, r * 0.86, r * 0.35], shade(tone, rnd.uniform(0.9, 1.6)), 8)
    c.tie(hang)
    end = spine(0.95)
    c.b.tube([G(*end), G(*spine(1.0))], [0.0125, 0.0125], 8, shawl)
    for k in range(9):
        a = k / 9 * math.tau
        p = spine(1.0)
        strand(c, [tuple(p), (p.x + math.cos(a) * 0.012, p.y - 0.035, p.z + math.sin(a) * 0.012), (p.x + math.cos(a) * 0.006, p.y - 0.075, p.z + math.sin(a) * 0.006)], [0.006, 0.006, 0.001], shade(tone, rnd.uniform(0.9, 1.6)), 4)
    c.tie("chest")
    finish(c, "anna", 0.046)


def breeches(c, wool, boot, top=0.40, high=1.06):
    """Trousers tucked into boots."""
    def leg(p, n):
        if p.z < top + 0.015 * noise.noise(p * 9):
            return shade(mix(boot, shade(boot, 1.8), 0.3 + 0.5 * noise.noise(p * 12)), 0.9)
        return shade(wool, 1 + 0.6 * noise.noise(p * 9))
    skin_of(c, hero.leg_parts(0.005) + [Lump("hips", (0, 1.000, -0.005), (0.165, 0.120, 0.120))], 0.0125, 3, 3000, leg, lambda p, n: 0.004 + 0.008 * math.sin(p.z * 60) * noise.noise(p * 6), keep=lambda p: high - p.z)
    for side, s in (("l", 1), ("r", -1)):
        c.lump((s * 0.115, 0.016, 0.045), (0.054, 0.016, 0.130), shade(boot, 0.5), f"ft_{side}", 4, 14)


def wick():
    """The crown's corporal: fifty, a kettle hat, a tabard over a quilted coat, a spear to lean on, and his orders."""
    who = Looks(skin=(0.330, 0.190, 0.135), flush=(0.340, 0.110, 0.080), stubble=(0.100, 0.090, 0.080), hair=(0.150, 0.135, 0.115), iris=(0.070, 0.085, 0.095), scar=False, seed=41,
                neck=1.04, jaw=1.04, brow=0.9, nose=1.10, slim=0.98, lips=0.8, chin=0.9, hollows=0.5, cheeks=0.4, lines=0.8, brows=120)
    quilt, crown, wool = (0.150, 0.128, 0.092), (0.150, 0.026, 0.020), (0.062, 0.056, 0.048)
    trunk = lambda o=0.0: hero.torso_parts(o)
    parts = trunk() + arms(0.0, 1.1) + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.042, 0.055, 0.055)))
    c = Creature(BONES, parts, 0.018)
    hero.face(who, c)
    breeches(c, wool, SHOE, 0.42)
    # Stitched up and down, so that it stands in ridges
    ridge = lambda p, n: 0.0045 * abs(math.sin((math.atan2(p.x, -p.y) * 0.15 if abs(p.x) < 0.2 else p.y) * 95)) + (0.005 * math.sin(p.z * 60) if abs(p.x) > 0.2 else 0)
    skin_of(c, trunk(0.012) + arms(0.016, 1.12), 0.0120, 3, 5200, cloth(quilt, 0.5), ridge, keep=lambda p: min(p.z - (0.985 if abs(p.x) < 0.2 else 0.925), 1.552 - p.z))
    kerchief(c, 0.078, 0.074, 0.017, 1.545, shade(quilt, 0.8), 0.12)
    hands(c, who.skin, fist="r")
    skirt = bell((1.050, 0.180, 0.150), 0.70, 0.86, folds=9, deep=0.007)
    c.b.sheet(lambda u, v: skirt((0.5 - u) * math.tau + math.pi, v), 64, 9, lambda u, v: shade(quilt, 1 - 0.3 * v), 0.6)
    c.b.sheet(lambda u, v: skirt((u - 0.5) * math.tau + math.pi, v) + UP * 0.002, 48, 6, shade(quilt, 0.5), 0.4)
    c.tie(follow)

    # The tabard, before and behind, with the crown's mark on it
    solid = trunk(0.026)

    def on(x, y, back=False):
        z = 0.32
        while z > 0 and min(q.distance(G(x, y, -z if back else z)) for q in solid) > 0.003:
            z -= 0.003
        return z

    def panel(back):
        def at(u, v):
            y = 1.500 - 0.740 * v
            x = (0.5 - u) * 2 * (0.108 + 0.035 * v) * (-1 if back else 1)
            z = on(x, max(y, 1.02), back) + 0.095 * max(0, 1.02 - y) / 0.26 + 0.006 * math.sin(u * 13) * v
            return G(x, y, -z if back else z)
        return at
    for back in (False, True):
        n0 = len(c.b.v)
        c.b.sheet(panel(back), 18, 28, lambda u, v: mix(crown, (0.060, 0.045, 0.034), max(0, v - 0.75) * 2.2), 0.7)
        c.tie()
        for k in range(n0, len(c.b.v)):
            if c.b.v[k].z < 1.0:
                c.weights[k] = follow(c.b.v[k])
    for s in (-1, 1):
        c.b.sheet(lambda u, v: G(s * (0.055 + 0.052 * (u if s < 0 else 1 - u)), 1.500 + 0.062 * math.sin(v * math.pi), (on(0.08, 1.500) + 0.002) * (1 - v) - (on(0.08, 1.500, True) + 0.002) * v), 3, 10, crown, 0.6)
    c.tie("chest")
    mark = (0.330, 0.235, 0.070)
    z = on(0, 1.33) + 0.006
    c.b.box(G(-0.042, 1.300, z), G(0.042, 1.300, z), 0.016, 0.006, mark, 2)
    for x, h in ((-0.036, 0.046), (0.0, 0.060), (0.036, 0.046)):
        c.b.tube([G(x, 1.303, z), G(x, 1.303 + h, z)], [0.011, 0.002], 5, mark)
    c.tie("chest")
    A = [k / 32 * math.tau for k in range(33)]
    around = lambda a: G(math.sin(a) * 0.196, 1.050, math.cos(a) * 0.166 + 0.006)
    band(c, [around(a) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.042, shade(SHOE, 1.4), "hips", UP)
    c.b.box(G(-0.024, 1.050, 0.178), G(0.024, 1.050, 0.178), 0.048, 0.010, BRASS, 1)
    c.tie("hips")

    # Hair under the hat, and a moustache that has seen service
    low = lambda p: min(1.780 - (1.61 + (p.z - 1.61) / 1.1), p.z - 1.668, 0.012 + p.y / 1.1)
    skin_of(c, scalp(0.004), 0.0085, 2, 900, lambda p, n: shade(who.hair, 1 + 1.0 * noise.noise(V((p.x * 80, p.y * 80, p.z * 12)))), keep=low, bone="head")
    for s in (-1, 1):
        for k in range(3):
            strand(c, [headed((0.001 * s, 1.696 - 0.004 * k, 0.093)), headed((s * 0.020, 1.692 - 0.004 * k, 0.091)), headed((s * 0.040, 1.678 - 0.004 * k, 0.078)), headed((s * 0.050, 1.660 - 0.006 * k, 0.068))], [0.007, 0.0095, 0.007, 0.0015], shade(who.hair, 1.1 + 0.15 * k), 6)
    c.tie("head")
    steel = (0.120, 0.122, 0.126)
    dome = lambda p: (1.61 + (p.z - 1.61) / 1.1) - 1.782
    skin_of(c, scalp(0.018), 0.0085, 3, 1500, lambda p, n: mix(shade(steel, 1 + 0.5 * noise.noise(p * 30)), (0.110, 0.060, 0.035), max(0, noise.noise(p * 12)) * 0.6), lambda p, n: 0.010 * max(0, 1 - abs(p.x) / 0.012) , keep=dome, bone="head")
    rim = []
    for k in range(37):
        a = k / 36 * math.tau
        rim.append((headed((math.sin(a) * 0.092, 1.786, math.cos(a) * 0.112 - 0.006)), headed((math.sin(a) * 0.142, 1.760, math.cos(a) * 0.162 - 0.006))))
    for lift, k in ((0.0, 1.15), (-0.004, 0.55)):
        flip = lift < 0
        c.b.sheet(lambda u, v: G(*rim[round((1 - u if flip else u) * 36)][round(v)]) + UP * lift, 36, 1, lambda u, v: shade(steel, k), 0.4)
    c.b.tube([G(*r[1]) for r in rim], [0.0045] * 37, 5, shade(steel, 1.3))
    c.tie("head")

    # The spear, upright in his right hand, and the crown's paper in his left
    o = G(-0.332, 0.853, 0.045)
    c.b.tube([o - UP * 1.01, o, o + UP * 0.62, o + UP * 1.12], [0.016, 0.0155, 0.0150, 0.0135], 7, WOODEN)
    c.b.tube([o + UP * 1.08, o + UP * 1.17], [0.0185, 0.0150], 7, IRON)
    for s in (-1, 1):
        edge = lambda u, v: o + UP * (1.15 + 0.27 * v) + G((u - 0.5) * 2 * s * 0.036 * math.sin(min(1, v * 1.5 + 0.18) * math.pi * 0.5) * (1 - v) ** 0.55, 0, s * 0.008 * (1 - abs(2 * u - 1)) * (1 - v))
        c.b.sheet(edge, 4, 8, (0.210, 0.215, 0.225), 0.2)
    c.tie("hand_r")
    o = G(0.332, 0.865, 0.045)
    paper = (0.330, 0.290, 0.205)
    for s in (-1, 1):
        c.b.sheet(lambda u, v: o + G(-0.030 - 0.010 * math.sin(v * math.pi) - 0.0008 * s, (0.5 - u) * 0.170 * s, -0.110 + 0.230 * v), 4, 8, paper, 0.4)
    for z in (-0.112, 0.122):
        c.b.tube([o + G(-0.032, -0.088, z), o + G(-0.032, 0.088, z)], [0.010, 0.010], 8, shade(paper, 0.9))
    c.lump((0.332 - 0.034, 0.865 - 0.055, 0.045 + 0.090), (0.006, 0.015, 0.015), (0.190, 0.020, 0.016), "hand_l", 5, 9)
    c.tie("hand_l")
    finish(c, "wick", 0.036)


def edda():
    """The carpenter: forty, strong in the arm, a leather apron full of tools, her hair tied up out of the saw."""
    who = Looks(skin=(0.310, 0.180, 0.122), flush=(0.300, 0.110, 0.080), stubble=None, hair=(0.170, 0.112, 0.056), iris=(0.066, 0.070, 0.050), scar=False, seed=22,
                neck=0.98, jaw=0.98, brow=0.45, nose=0.86, slim=0.86, lips=1.05, chin=0.85, hollows=0.3, cheeks=0.35, lines=0.35, lids=0.5, mouth=0.84, brows=80)
    shirt, wool, hide = (0.128, 0.120, 0.092), (0.064, 0.050, 0.036), (0.105, 0.062, 0.034)
    big = 1.12
    parts = torso() + arms(0.0, big) + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.037, 0.05, 0.05)))
    c = Creature(BONES, parts, 0.018)
    rnd = random.Random(51)
    hero.face(who, c)
    breeches(c, wool, (0.058, 0.036, 0.022), 0.38)
    skin_of(c, torso(0.004), 0.0125, 3, 1200, cloth(wool, 0.6), keep=lambda p: min(1.02 - p.z, p.z - 0.90))
    skin_of(c, [q for q in arms(0.002, big) if q.bone.startswith("fa")], 0.0105, 3, 1200, lambda p, n: shade(who.skin, 0.95 + 0.25 * noise.noise(p * 26)), keep=lambda p: 1.215 - p.z)
    vee = lambda p: abs(p.x) - (p.z - 1.41) * 0.42 if -p.y > 0 and p.z > 1.41 else 1
    crease = lambda p, n: (0.005 + 0.008 * math.sin(p.z * 70 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.19 else 0.006 * noise.noise(V((p.x * 16, p.y * 16, p.z * 9))))
    skin_of(c, torso(0.005) + arms(0.009, big), 0.0120, 3, 4600, cloth(shirt, 0.5), crease, keep=lambda p: min(p.z - 0.985, 1.550 - p.z, vee(p), p.z - 1.180 if abs(p.x) > 0.235 else 1))
    skin_of(c, torso(-0.001), 0.0115, 4, 900, lambda p, n: shade(who.skin, 1.0 + 0.2 * noise.noise(p * 20)), keep=lambda p: min(p.z - 1.38, 1.560 - p.z, -p.y))
    for side in "lr":
        sleeve(c, side, -0.12, 0.08, 0.060, 0.055, shade(shirt, 0.9))
    kerchief(c, 0.074, 0.070, 0.014, 1.535, (0.060, 0.082, 0.086), 0.12)
    hands(c, who.skin)

    # The apron, from the breast to the knee, with pockets across it
    solid = torso(0.015) + hero.leg_parts(0.020) + [Lump("hips", (0, 1.000, -0.005), (0.180, 0.135, 0.135))]

    def front(x, y):
        z = 0.34
        while z > 0 and min(q.distance(G(x, y, z)) for q in solid) > 0.004:
            z -= 0.003
        return z

    def apron(u, v):
        y = 1.400 - 0.830 * v
        wide = 0.092 + 0.085 * min(1, v * 2.6) + 0.015 * v
        x = (0.5 - u) * 2 * wide
        if y > 1.0:
            return G(x, y, front(x, y))
        z = max(front(x, h) for h in (1.0, 0.92, 0.84) if h >= y - 0.05 or h == 1.0)
        return G(x, y, z + 0.006 * math.sin(u * 14) * (1.0 - y) * 2 + 0.02 * (1.0 - y))
    worn = lambda u, v: mix(shade(hide, 1.4), (0.170, 0.125, 0.075), min(0.7, max(0, noise.noise(V((u * 4, v * 7, 3))) * 1.1 + 0.1)))
    n0 = len(c.b.v)
    c.b.sheet(apron, 18, 32, worn, 0.5)
    c.tie()
    for k in range(n0, len(c.b.v)):
        if c.b.v[k].z < 1.0:
            c.weights[k] = follow(c.b.v[k])
    A = [k / 32 * math.tau for k in range(33)]
    around = lambda a: G(math.sin(a) * 0.178, 1.060, math.cos(a) * 0.140 + 0.004)
    band(c, [around(a) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.036, shade(hide, 0.7), "hips", UP)
    for s in (-1, 1):
        strap = [(s * 0.080, 1.395, front(0.080, 1.395) + 0.003), (s * 0.094, 1.470, 0.070), (s * 0.094, 1.522, 0.010), (s * 0.076, 1.500, -0.080)]
        c.b.tube([G(*p) for p in strap], [0.009] * 4, 6, shade(hide, 0.85))
    c.tie("chest")
    for x, tool in ((-0.095, "chisel"), (-0.055, "chisel"), (0.050, "rule"), (0.100, "mallet")):
        z = front(x, 1.02) + 0.014
        c.b.box(G(x, 0.945, z + 0.004), G(x, 1.035, z + 0.002), 0.036, 0.018, shade(hide, 0.9), 1)
        if tool == "chisel":
            c.b.tube([G(x, 1.030, z), G(x, 1.050, z), G(x, 1.095, z + 0.003)], [0.007, 0.0125, 0.010], 7, WOODEN)
        elif tool == "rule":
            c.b.box(G(x, 0.96, z), G(x, 1.125, z + 0.004), 0.018, 0.006, (0.260, 0.180, 0.090), 1)
        else:
            c.b.tube([G(x, 0.80, z + 0.012), G(x, 1.075, z)], [0.011, 0.011], 7, WOODEN)
            c.b.box(G(x - 0.052, 1.100, z), G(x + 0.052, 1.100, z), 0.062, 0.060, (0.150, 0.092, 0.048), 1)
    c.tie("hips")

    # Hair drawn up into a knot, a rolled scarf round it, and a pencil behind the ear
    tone = who.hair
    line = lambda p: 0.080 - max(0, 1.804 - (1.61 + (p.z - 1.61) / 1.1)) * 1.05 + p.y / 1.1
    skin_of(c, scalp(0.006), 0.0085, 2, 1700, lambda p, n: shade(tone, 1 + 0.9 * noise.noise(V((p.x * 60, p.y * 12, p.z * 16)))), keep=lambda p: min(line(p), p.z - 1.675 - max(0, -p.y) * 0.4), bone="head")
    locks(c, tone, rnd, 420, (0.0, 1.830, -0.090), lambda p: line(p) > 0.006)
    knot = headed((0, 1.822, -0.112))
    for k in range(5):
        a = k * 1.3
        ring = [(knot[0] + math.cos(a + t / 8 * 4.6) * 0.030, knot[1] + math.sin(a + t / 8 * 4.6) * 0.030, knot[2] - 0.010 - 0.010 * math.sin(t / 8 * 3.1) * (k % 2)) for t in range(9)]
        strand(c, ring, [0.006] + [0.0165] * 7 + [0.004], shade(tone, rnd.uniform(0.85, 1.4)), 7)
    rim = []
    for k in range(33):
        a = -math.pi + k / 32 * math.tau
        x, y, z = head_point(a, 1.812 - 0.026 * (1 - math.cos(a)) / 2 * 2)
        rim.append(G(*headed((x * 1.10, y, z * 1.10))))
    c.b.tube(rim, [0.0125 * (1 + 0.15 * math.sin(k * 1.9)) for k in range(33)], 7, (0.060, 0.082, 0.086), 0.1)
    for s in (-1, 1):
        q = headed((s * 0.066, 1.775, 0.036))
        strand(c, [q, (q[0] + s * 0.009, q[1] - 0.03, q[2] + 0.004), (q[0] + s * 0.008, q[1] - 0.075, q[2] + 0.002)], [0.003, 0.0034, 0.0006], shade(tone, 1.3), 4)
    p, d = G(*headed((-0.083, 1.765, 0.012))), G(-0.08, 0.10, 1).normalized()
    c.b.tube([p - d * 0.075, p + d * 0.055, p + d * 0.072], [0.0042, 0.0042, 0.0008], 6, (0.200, 0.090, 0.034))
    c.tie("head")
    finish(c, "edda", 0.044)


def kerchief(c, w, d, r, y, color, folds=0.0):
    """Cloth wound round the neck, lower in front."""
    A = [k / 26 * math.tau for k in range(27)]
    for turn in (0, 1):
        ring = [G(math.sin(a) * (w + 0.006 * turn), y - 0.024 * math.cos(a) - 0.020 * turn + 0.004 * math.sin(a * 5 + turn), math.cos(a) * (d + 0.006 * turn) - 0.008) for a in A]
        c.b.tube(ring, [r * (1 + folds * math.sin(a * 7 + 2 * turn)) for a in A], 8, shade(color, 1 - 0.15 * turn), 0.1)
    c.tie("chest")


def pell():
    """The clerk: sixty, narrow, a long town coat, spectacles, and a ledger that he is never without."""
    who = Looks(skin=(0.345, 0.215, 0.160), flush=(0.330, 0.130, 0.105), stubble=None, hair=(0.250, 0.240, 0.225), iris=(0.090, 0.105, 0.115), scar=False, seed=9,
                neck=0.88, jaw=0.92, brow=0.75, nose=1.12, slim=0.90, lips=0.7, chin=0.9, hollows=0.9, cheeks=0.15, lines=0.9, brows=90)
    coat, waist, linen = (0.040, 0.046, 0.058), (0.105, 0.052, 0.040), (0.330, 0.315, 0.280)
    trunk = lambda o=0.0: [Lump("chest", (0, 1.370, -0.006), (0.150 + o, 0.150 + o, 0.098 + o)), Lump("spine", (0, 1.180, 0.004), (0.128 + o, 0.160 + o, 0.094 + o)), Lump("hips", (0, 1.010, -0.006), (0.146 + o, 0.120 + o, 0.106 + o))] + [
        Capsule("chest", (s * 0.035, 1.528, -0.018), 0.042 + o, (s * 0.178, 1.462, -0.012), 0.050 + o) for s in (-1, 1)]
    parts = trunk() + arms() + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.038, 0.05, 0.05)))
    c = Creature(BONES, parts, 0.018)
    hero.face(who, c)
    breeches(c, (0.060, 0.056, 0.052), (0.030, 0.022, 0.018), 0.44)

    # A waistcoat and a stock at the neck, seen where the coat stands open
    skin_of(c, trunk(0.002), 0.0115, 4, 2200, cloth(waist, 0.4), lambda p, n: 0.002 * math.sin(p.x * 160), keep=lambda p: min(p.z - 1.02, 1.545 - p.z, -p.y))
    gap = lambda p: abs(p.x) - 0.030 - max(0, p.z - 1.24) * 0.22 if -p.y > 0.0 else 1
    crease = lambda p, n: (0.004 + 0.006 * math.sin(p.z * 72 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.20 else 0.004 * noise.noise(V((p.x * 15, p.y * 15, p.z * 9))))
    skin_of(c, trunk(0.014) + arms(0.012), 0.0120, 4, 5200, cloth(coat, 0.45), crease, keep=lambda p: min(p.z - (1.03 if abs(p.x) < 0.2 else 0.915), 1.560 - p.z, gap(p)))
    for side in "lr":
        sleeve(c, side, 0.80, 0.97, 0.046, 0.048, shade(coat, 1.35))
        sleeve(c, side, 0.93, 1.01, 0.034, 0.033, linen)
    kerchief(c, 0.062, 0.062, 0.017, 1.535, linen, 0.12)
    for k in range(3):
        c.lump((0.004 - 0.006 * k, 1.490 - 0.027 * k, 0.070 + 0.013 * k), (0.026 - 0.003 * k, 0.024, 0.013), linen, "chest", 6, 12)
    for k in range(5):
        y = 1.36 - k * 0.062
        z = next(z for z in (0.3 - 0.003 * q for q in range(100)) if min(p.distance(G(0, y, z)) for p in trunk(0.002)) < 0.003 or z < 0)
        c.lump((0, y, z), (0.007, 0.007, 0.005), BRASS, "chest" if y > 1.25 else "spine", 4, 8)

    # The coat's skirts, open in front, and its collar turned up against the weather
    hang = bell((1.075, 0.172, 0.146), 0.46, 0.80, folds=7, deep=0.012)
    skirt = lambda u, v: hang((0.5 - u) * (math.tau - 0.36 - 0.10 * v) + math.pi, v)
    muddy = lambda u, v: mix(coat, (0.055, 0.042, 0.030), max(0, (v - 0.80) * 3.0))
    c.b.sheet(skirt, 64, 14, muddy, 0.6)
    c.b.sheet(lambda u, v: skirt(1 - u, v) - G(0, 0, 0.006), 64, 14, lambda u, v: shade(coat, 0.6), 0.6)
    c.tie(follow)

    def collar(u, v):
        a = (0.5 - u) * (math.tau - 1.5) + math.pi
        r = 0.074 + 0.020 * v
        return G(math.sin(a) * r * 1.05, 1.520 + 0.070 * v, math.cos(a) * r - 0.010)
    c.b.sheet(collar, 30, 4, lambda u, v: shade(coat, 1.2), 0.5)
    c.b.sheet(lambda u, v: collar(1 - u, v) * 1.0 + G(0, 0, 0.003), 30, 4, lambda u, v: shade(coat, 0.8), 0.5)
    c.tie("chest")
    hands(c, who.skin)

    # Hair at the sides and back only, side whiskers, and wire spectacles
    fringe = lambda p: min(1.792 + 0.012 * noise.noise(p * 40) - (1.61 + (p.z - 1.61) / 1.1) - max(0, -p.y) * 0.45, p.z - 1.655, 0.022 + p.y / 1.1)
    skin_of(c, scalp(0.005), 0.0085, 2, 1100, lambda p, n: shade(who.hair, 1 + 0.9 * noise.noise(V((p.x * 80, p.y * 80, p.z * 14)))), lambda p, n: 0.006 * noise.noise(V((p.x * 50, p.y * 50, p.z * 18))), keep=fringe, bone="head")
    for s in (-1, 1):
        for k in range(4):
            strand(c, [headed((s * 0.066, 1.735 - 0.010 * k, 0.012 + 0.004 * k)), headed((s * 0.0625, 1.708 - 0.010 * k, 0.022 + 0.005 * k)), headed((s * 0.054, 1.682 - 0.008 * k, 0.034 + 0.005 * k))], [0.006, 0.0075, 0.002], shade(who.hair, 0.9 + 0.1 * k), 5)
        eye = headed((s * 0.031, 1.734, 0.098))
        ring = [G(eye[0] + math.cos(t / 14 * math.tau) * 0.0185, eye[1] + math.sin(t / 14 * math.tau) * 0.0165, eye[2] - 0.10 * abs(math.cos(t / 14 * math.tau) * 0.0185 * s)) for t in range(15)]
        c.b.tube(ring, [0.0014] * 15, 4, BRASS)
        strand(c, [(eye[0] + s * 0.0185, eye[1], eye[2] - 0.002), headed((s * 0.071, 1.738, 0.050)), headed((s * 0.076, 1.742, -0.002))], [0.0013] * 3, BRASS, 4)
    a, b = headed((-0.0125, 1.736, 0.099)), headed((0.0125, 1.736, 0.099))
    strand(c, [a, (0, a[1] + 0.004, a[2] + 0.004), b], [0.0013] * 3, BRASS, 4)
    c.tie("head")

    # The ledger lies open along his left hand, and the pencil is in his right
    o = G(0.332, 0.865, 0.045)
    for s in (-1, 1):
        c.b.box(o + G(-0.030, s * 0.004, 0) + G(0, s * 0.055, -0.100), o + G(-0.030, s * 0.004, 0) + G(0, s * 0.055, 0.100), 0.012, 0.108, (0.330, 0.300, 0.235), 2)
        c.b.box(o + G(-0.021, 0, 0) + G(0, s * 0.060, -0.108), o + G(-0.021, 0, 0) + G(0, s * 0.060, 0.108), 0.006, 0.120, (0.085, 0.030, 0.024), 2)
        for k in range(7):
            c.b.box(o + G(-0.0365, s * 0.055, -0.080 + k * 0.024), o + G(-0.0365, s * (0.055 + 0.0), -0.0785 + k * 0.024), 0.001, 0.075, (0.120, 0.105, 0.085), 1)
    c.tie("hand_l")
    q = G(-0.345, 0.815, 0.075)
    c.b.tube([q - UP * 0.055 + G(0, 0, 0.02), q + UP * 0.075], [0.0025, 0.0045], 6, (0.150, 0.075, 0.030))
    c.tie("hand_r")
    finish(c, "pell", 0.034)


def miner(name, who, shirt, vest, wool, beard, size):
    """In a felt cap with a candle on it, a leather jerkin and a deal of dust, the pickaxe in both hands."""
    trunk = lambda o=0.0: hero.torso_parts(o)
    parts = trunk() + arms(0.0, size) + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.042, 0.055, 0.055)))
    c = Creature(BONES, parts, 0.018)
    rnd = random.Random(who.seed)
    hero.face(who, c)
    breeches(c, wool, SHOE, 0.36)
    dust = (0.150, 0.095, 0.060)
    dirty = lambda color, k=0.5: lambda p, n: mix(shade(color, 1 + 0.5 * noise.noise(p * 14)), dust, max(0, min(0.7, k * noise.noise(p * 5) + 0.12)))
    skin_of(c, [q for q in arms(0.002, size) if q.bone.startswith("fa")], 0.0105, 3, 1200, dirty(who.skin, 0.8), keep=lambda p: 1.215 - p.z)
    crease = lambda p, n: (0.005 + 0.008 * math.sin(p.z * 70 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.20 else 0.007 * noise.noise(V((p.x * 15, p.y * 15, p.z * 9))))
    skin_of(c, trunk(0.004) + arms(0.008, size), 0.0125, 3, 4200, dirty(shirt), crease, keep=lambda p: min(p.z - 0.98, 1.545 - p.z, p.z - 1.175 if abs(p.x) > 0.235 else 1))
    kerchief(c, 0.076, 0.072, 0.019, 1.542, (0.120, 0.034, 0.026), 0.12)
    c.lump((0.012, 1.480, 0.092), (0.020, 0.018, 0.014), (0.120, 0.034, 0.026), "chest", 6, 10)
    for side in "lr":
        sleeve(c, side, -0.10, 0.09, 0.056 * size, 0.052 * size, shade(shirt, 0.9))
    front = lambda p: abs(p.x) - 0.018 - max(0, p.z - 1.34) * 0.40 if -p.y > 0 else 1
    skin_of(c, trunk(0.016), 0.0125, 4, 3000, dirty(vest, 0.7), lambda p, n: 0.004 * noise.noise(p * 16), keep=lambda p: min(p.z - 0.945, 1.520 - p.z, 0.168 - abs(p.x), front(p)))
    A = [k / 32 * math.tau for k in range(33)]
    around = lambda a: G(math.sin(a) * 0.182, 1.045, math.cos(a) * 0.138 + 0.004)
    band(c, [around(a) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.036, shade(SHOE, 1.3), "hips", UP)
    c.b.box(G(-0.020, 1.045, 0.146), G(0.020, 1.045, 0.146), 0.042, 0.010, BRASS, 1)
    c.lump((0.165, 0.975, 0.040), (0.036, 0.062, 0.050), shade(vest, 1.4), "hips", 7, 12)  # a pouch for candles
    c.tie("hips")
    hands(c, who.skin, fist="r")

    # Hair under the cap, and whatever grows on the chin
    side = lambda p: min(1.780 - (1.61 + (p.z - 1.61) / 1.1), p.z - (1.640 if beard > 1 else 1.670), 0.012 + p.y / 1.1)
    skin_of(c, scalp(0.004), 0.0085, 2, 1000, lambda p, n: shade(who.hair, 1 + 1.0 * noise.noise(V((p.x * 80, p.y * 80, p.z * 12)))), lambda p, n: 0.007 * noise.noise(V((p.x * 45, p.y * 45, p.z * 20))), keep=side, bone="head")
    if beard:
        drop = 0.055 * (beard - 1)
        jaw = [Lump("head", headed((0, 1.652, 0.052)), (0.050, 0.044, 0.044)), Lump("head", headed((0, 1.622 - drop, 0.056)), (0.036, 0.040 + drop, 0.028))]
        jaw += [Capsule("head", headed((s * 0.066, 1.725, 0.010)), 0.014, headed((s * 0.044, 1.655, 0.044)), 0.025) for s in (-1, 1)]
        mouth = lambda p: math.hypot(p.x / 0.027, (p.z - headed((0, 1.6775, 0))[1]) / 0.0085) - 1
        skin_of(c, jaw, 0.006, 2, 1500, lambda p, n: shade(who.hair, 1 + 1.0 * noise.noise(V((p.x * 90, p.y * 90, p.z * 14)))),
                lambda p, n: 0.006 * math.sin(p.x * 210 + 5 * noise.noise(p * 26)) * math.sin(p.z * 60 + 9 * p.x) + 0.004 * noise.noise(p * 70), keep=lambda p: mouth(p) * 0.02 if -p.y > 0.05 else 1, bone="head")
        for s in (-1, 1):
            strand(c, [headed((0.002 * s, 1.694, 0.092)), headed((s * 0.018, 1.690, 0.089)), headed((s * 0.034, 1.676, 0.076)), headed((s * 0.040, 1.655, 0.066))], [0.006, 0.0085, 0.007, 0.002], shade(who.hair, 1.2), 7)
        c.tie("head")
    felt = (0.082, 0.066, 0.048)
    crown = lambda p: (1.61 + (p.z - 1.61) / 1.1) - 1.768 - 0.10 * max(0, -p.y)
    skin_of(c, scalp(0.014), 0.0090, 3, 1300, dirty(felt, 0.7), lambda p, n: 0.005 * noise.noise(p * 22), keep=crown, bone="head")
    rim = []
    for k in range(29):
        a = k / 28 * math.tau
        rim.append((headed((math.sin(a) * 0.084, 1.772 + 0.008 * math.cos(a), math.cos(a) * 0.104 - 0.008)), headed((math.sin(a) * 0.112, 1.762 + 0.004 * math.sin(a * 3) - 0.006 * math.cos(a), math.cos(a) * 0.134 - 0.006))))
    for lift, k in ((0.0, 1.0), (-0.006, 0.6)):
        flip = lift < 0
        c.b.sheet(lambda u, v: G(*rim[round((1 - u if flip else u) * 28)][round(v)]) + UP * lift, 28, 1, lambda u, v: shade(felt, k), 0.5)
    at = G(*headed((0, 1.815, 0.098)))
    c.b.tube([at - UP * 0.012, at + UP * 0.050], [0.0095, 0.0085], 8, (0.420, 0.370, 0.250))
    c.b.tube([at - UP * 0.018, at + UP * 0.004], [0.016, 0.019], 8, (0.300, 0.250, 0.160))
    c.tie("head")

    # The pickaxe: the haft along the forearm's front, its head up
    o = G(-0.332, 0.853, 0.045)
    along_ = lambda d, y=0.0: o + G(0, y, d)
    c.b.tube([along_(-0.26), along_(0.0), along_(0.30), along_(0.55)], [0.017, 0.015, 0.015, 0.018], 7, WOODEN)
    c.b.tube([along_(0.415, 0.33), along_(0.505, 0.17), along_(0.530, 0.0), along_(0.505, -0.17), along_(0.415, -0.33)], [0.004, 0.018, 0.026, 0.018, 0.004], 6, IRON)
    c.tie("hand_r")
    finish(c, name, 0.026)


def woodcutter(name, who, checks, wool, size, woman=False):
    """A heavy checked shirt, braces, and an axe that is never put down."""
    trunk = lambda o=0.0: (torso(o) if woman else hero.torso_parts(o))
    parts = trunk() + arms(0.0, size) + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        parts.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.040, 0.053, 0.053)))
    c = Creature(BONES, parts, 0.018)
    rnd = random.Random(who.seed)
    hero.face(who, c)
    breeches(c, wool, SHOE, 0.40)
    light, deep = checks

    def woven(p, n):
        turn = math.atan2(p.x, -p.y) * 0.15 if abs(p.x) < 0.2 else p.y
        a, b = math.sin(turn * 105) > 0.15, math.sin(p.z * 82) > 0.15
        return shade(light if not (a or b) else mix(light, deep, 0.5) if a != b else deep, 1 + 0.35 * noise.noise(p * 13))
    skin_of(c, [q for q in arms(0.002, size) if q.bone.startswith("fa")], 0.0105, 3, 1200, lambda p, n: shade(who.skin, 0.95 + 0.25 * noise.noise(p * 26)), keep=lambda p: 1.215 - p.z)
    crease = lambda p, n: (0.005 + 0.008 * math.sin(p.z * 70 + 3 * noise.noise(p * 11)) * (0.4 + noise.noise(p * 8)) if abs(p.x) > 0.20 else 0.007 * noise.noise(V((p.x * 15, p.y * 15, p.z * 9))))
    skin_of(c, trunk(0.007) + arms(0.010, size), 0.0115, 2, 7000, woven, crease, keep=lambda p: min(p.z - 0.98, 1.548 - p.z, p.z - 1.175 if abs(p.x) > 0.235 else 1))
    for side in "lr":
        sleeve(c, side, -0.10, 0.09, 0.056 * size, 0.052 * size, mix(light, deep, 0.4))
    neckband(c, trunk(0.007), 0.080, 0.076, 0.010, mix(light, deep, 0.6))
    A = [k / 32 * math.tau for k in range(33)]
    around = lambda a: G(math.sin(a) * 0.182, 1.040, math.cos(a) * 0.140 + 0.004)
    band(c, [around(a) for a in A], [G(math.sin(a), 0, math.cos(a)) for a in A], 0.042, shade(SHOE, 1.3), "hips", UP)
    c.b.box(G(-0.022, 1.040, 0.148), G(0.022, 1.040, 0.148), 0.046, 0.010, BRASS, 1)
    c.tie("hips")
    solid = trunk(0.012)

    def on(x, y, back=False):  # out from the middle to the face of the shirt
        z = 0.30
        while z > 0 and min(q.distance(G(x, y, -z if back else z)) for q in solid) > 0.004:
            z -= 0.003
        return G(x, y, -z if back else z)
    for s in (-1, 1):  # the braces cross behind
        rear = [on(s * (0.095 - 0.17 * k / 6), 1.44 - 0.38 * k / 6, True) for k in range(7)]
        line = [on(s * (0.090 + 0.012 * k / 6), 1.06 + 0.38 * k / 6) for k in range(7)] + [G(s * 0.104, 1.530, 0.008)] + rear
        c.b.tube(line, [0.0115] * len(line), 6, shade(SHOE, 1.7))
    c.tie("chest")
    hands(c, who.skin, fist="r")

    tone = who.hair
    if woman:  # drawn back, and plaited over the shoulder
        edge = lambda p: 0.080 - max(0, 1.804 - (1.61 + (p.z - 1.61) / 1.1)) * 1.05 + p.y / 1.1
        skin_of(c, scalp(0.006), 0.0085, 2, 1700, lambda p, n: shade(tone, 1 + 0.9 * noise.noise(V((p.x * 60, p.y * 12, p.z * 16)))), keep=lambda p: min(edge(p), p.z - 1.675 - max(0, -p.y) * 0.4), bone="head")
        locks(c, tone, rnd, 420, (0.02, 1.735, -0.110), lambda p: edge(p) > 0.006)
        c.tie("head")
        path = [(0.020, 1.705, -0.108), (0.070, 1.620, -0.098), (0.112, 1.560, -0.040), (0.122, 1.525, 0.040), (0.112, 1.455, 0.118), (0.106, 1.380, 0.142), (0.104, 1.300, 0.140)]
        for ply in (0, 1):
            pts = []
            for k in range(43):
                t = k / 42 * (len(path) - 1)
                i = min(int(t), len(path) - 2)
                p = G(*path[i]).lerp(G(*path[i + 1]), t - i)
                a = k * 0.62 + ply * math.pi
                pts.append(p + G(math.cos(a) * 0.012, math.sin(a) * 0.004, math.sin(a) * 0.009))
            c.b.tube(pts, [0.0155] * 40 + [0.014, 0.010, 0.003], 7, shade(tone, 1.0 + 0.35 * ply), 0.2)
        c.tie("chest")
        for s in (-1, 1):
            q = headed((s * 0.066, 1.775, 0.036))
            strand(c, [q, (q[0] + s * 0.009, q[1] - 0.03, q[2] + 0.004), (q[0] + s * 0.008, q[1] - 0.075, q[2] + 0.002)], [0.003, 0.0034, 0.0006], shade(tone, 1.3), 4)
        c.tie("head")
    else:
        low = lambda p: min(1.790 - (1.61 + (p.z - 1.61) / 1.1), p.z - 1.640, 0.012 + p.y / 1.1)
        skin_of(c, scalp(0.004), 0.0085, 2, 1000, lambda p, n: shade(tone, 1 + 1.0 * noise.noise(V((p.x * 80, p.y * 80, p.z * 12)))), keep=low, bone="head")
        jaw = [Lump("head", headed((0, 1.652, 0.052)), (0.054, 0.046, 0.047)), Lump("head", headed((0, 1.585, 0.062)), (0.044, 0.070, 0.032))]
        jaw += [Capsule("head", headed((s * 0.066, 1.735, 0.010)), 0.015, headed((s * 0.046, 1.655, 0.044)), 0.028) for s in (-1, 1)]
        mouth = lambda p: math.hypot(p.x / 0.027, (p.z - headed((0, 1.6775, 0))[1]) / 0.0085) - 1
        skin_of(c, jaw, 0.006, 2, 1900, lambda p, n: shade(tone, 1 + 1.0 * noise.noise(V((p.x * 90, p.y * 90, p.z * 14)))),
                lambda p, n: 0.006 * math.sin(p.x * 210 + 5 * noise.noise(p * 26)) * math.sin(p.z * 60 + 9 * p.x) + 0.004 * noise.noise(p * 70), keep=lambda p: mouth(p) * 0.02 if -p.y > 0.05 else 1, bone="head")
        for s in (-1, 1):
            strand(c, [headed((0.002 * s, 1.694, 0.092)), headed((s * 0.020, 1.690, 0.090)), headed((s * 0.037, 1.674, 0.077)), headed((s * 0.044, 1.645, 0.066))], [0.007, 0.0100, 0.008, 0.002], shade(tone, 1.2), 7)
        c.tie("head")
        knit = (0.135, 0.040, 0.026)  # a knitted cap, rolled at the brim
        crown = lambda p: (1.61 + (p.z - 1.61) / 1.1) - 1.778 - 0.09 * max(0, -p.y) + 0.10 * max(0, p.y)
        skin_of(c, scalp(0.013), 0.0085, 2, 1700, cloth(knit, 0.6), lambda p, n: 0.003 * math.sin(math.atan2(p.x, -p.y) * 34) + 0.012 * max(0, p.z - headed((0, 1.86, 0))[1]) * 4, keep=crown, bone="head")
        rim = []
        for k in range(33):
            a = -math.pi + k / 32 * math.tau
            x, y, z = head_point(a, 1.786 + 0.016 * math.cos(a))
            rim.append(G(*headed((x * 1.13, y, z * 1.12))))
        c.b.tube(rim, [0.0145] * 33, 8, shade(knit, 0.8), 0.15)
        c.tie("head")

    # The felling axe: the haft as the miners hold theirs, the edge down
    o = G(-0.332, 0.853, 0.045)
    at = lambda d, y=0.0: o + G(0, y, d)
    c.b.tube([at(-0.28, 0.02), at(-0.20), at(0.0), at(0.30), at(0.57)], [0.020, 0.016, 0.0145, 0.0145, 0.017], 7, WOODEN)
    c.b.box(at(0.530, 0.050), at(0.530, -0.050), 0.034, 0.072, IRON, 1)
    for s in (-1, 1):  # the two cheeks of the blade, meeting at the edge
        def cheek(u, v):
            h = 0.036 + 0.036 * v ** 1.6
            return at(0.530 + (u - 0.5) * 2 * h * s, -0.045 - 0.115 * v + 0.020 * (2 * u - 1) ** 2 * v) + G(s * 0.017 * (1 - v) ** 0.8, 0, 0)
        c.b.sheet(cheek, 6, 6, lambda u, v: mix(IRON, (0.230, 0.235, 0.245), max(0, v - 0.45) * 1.8), 0.2)
    c.tie("hand_r")
    finish(c, name, 0.026)


def garrick():
    woodcutter("garrick", Looks(skin=(0.320, 0.185, 0.128), flush=(0.330, 0.110, 0.078), stubble=(0.060, 0.038, 0.022), hair=(0.070, 0.042, 0.022), iris=(0.050, 0.070, 0.095), scar=False, seed=31,
                                neck=1.14, jaw=1.08, brow=1.0, nose=1.05, slim=1.0, lips=0.9, chin=1.05, hollows=0.2, cheeks=0.5, lines=0.4, brows=130), ((0.150, 0.045, 0.028), (0.035, 0.024, 0.022)), (0.060, 0.052, 0.040), 1.16)


def nessa():
    woodcutter("nessa", Looks(skin=(0.325, 0.190, 0.132), flush=(0.320, 0.115, 0.082), stubble=None, hair=(0.085, 0.050, 0.025), iris=(0.050, 0.070, 0.095), scar=False, seed=32,
                              neck=0.98, jaw=0.98, brow=0.5, nose=0.88, slim=0.88, lips=1.0, chin=0.9, hollows=0.2, cheeks=0.45, lines=0.12, lids=0.5, mouth=0.86, brows=90), ((0.105, 0.108, 0.070), (0.028, 0.042, 0.030)), (0.070, 0.055, 0.038), 1.06, True)


def tam():
    miner("tam", Looks(skin=(0.330, 0.190, 0.130), flush=(0.330, 0.115, 0.080), stubble=(0.120, 0.060, 0.026), hair=(0.150, 0.062, 0.022), iris=(0.060, 0.090, 0.070), scar=False, seed=15,
                       neck=1.02, jaw=1.0, brow=0.9, nose=0.95, slim=0.98, lips=0.9, chin=1.0, hollows=0.4, cheeks=0.35, lines=0.2, brows=110), (0.120, 0.112, 0.092), (0.075, 0.046, 0.028), (0.055, 0.050, 0.045), 0, 1.04)


def hob():
    miner("hob", Looks(skin=(0.290, 0.165, 0.118), flush=(0.300, 0.100, 0.075), stubble=(0.150, 0.140, 0.125), hair=(0.230, 0.215, 0.190), iris=(0.070, 0.090, 0.110), scar=False, seed=17,
                       neck=1.05, jaw=1.05, brow=1.2, nose=1.25, slim=1.02, lips=0.7, chin=1.0, hollows=0.8, cheeks=0.3, lines=1.0, brows=140), (0.090, 0.060, 0.044), (0.052, 0.050, 0.044), (0.048, 0.040, 0.032), 1.7, 1.08)


def neckcloth(c, linen, setting):
    """Linen wound round the neck and knotted, its ends falling over the chest, with a stone pinned in the knot."""
    def wound(u, v):
        a = u * math.tau
        ahead = max(0, math.cos(a))
        r = 0.0600 + 0.0085 * math.sin(math.pi * min(1, v * 1.15)) + 0.0022 * math.sin(v * 15 + 1.4 * math.sin(a)) * (0.5 + 0.5 * math.sin(a * 2 + 1))
        return G(math.sin(a) * r, 1.562 - 0.018 * ahead - (0.062 + 0.004 * ahead) * v, math.cos(a) * r - 0.012 + 0.006 * ahead * v)
    pale = lambda u, v, p: shade(linen, 0.94 + 0.25 * noise.noise(p * 18))
    cloth_shell(c, wound, 32, 11, pale, linen, 0.003, "chest")
    for s, long in ((-1, 0.122), (1, 0.104)):
        def fall(u, v, s=s, long=long):
            w = (u - 0.5) * (0.022 + 0.042 * v ** 0.8)
            fold = math.sin(u * 15 + s) * (0.25 + v)
            return G(s * (0.008 + 0.020 * v) + w, 1.494 - long * v - 0.008 * abs(u - 0.5) * v, 0.072 + 0.062 * min(1, v * 1.25) ** 0.75 + 0.0042 * fold + 0.003 * (s > 0))
        cloth_shell(c, fall, 14, 7, lambda u, v, p: shade(linen, (0.92 + 0.13 * math.sin(u * 15 + s)) * (1.08 if v > 0.9 else 1)), shade(linen, 0.7), 0.0025, "chest", G(0, 0, 1))
    c.lump((0, 1.497, 0.070), (0.0175, 0.0140, 0.0120), lambda p, n: shade(linen, 0.95 + 0.4 * math.sin(p.x * 420) * 0.4), "chest", 8, 14)
    c.lump((0, 1.497, 0.0795), (0.0098, 0.0118, 0.0045), setting, "chest", 6, 14)
    c.lump((0, 1.497, 0.0825), (0.0070, 0.0090, 0.0045), of("gloss", (0.020, 0.120, 0.130)), "chest", 7, 12)


def beard(c, who, face, rnd, grey):
    """Trimmed close along the jaw and fuller on the chin, lock by lock, with a moustache. It moves with the mouth."""
    def grow(x_or_a, y, long, wide, aim, high, upper, tone, on_face=False):
        """From a place on the face, falling along `aim` and never into the skin."""
        p = G(*headed(hero.skin_at(x_or_a, y, who) if on_face else head_point(x_or_a, y, who)))
        P, N, C, steps = [], [], [], 4
        d = aim.normalized()
        for k in range(steps + 1):
            t = k / steps
            spot, n, _, _ = face.find_nearest(p)
            n = n if n.dot(spot - G(0, 1.70, 0.0)) > 0 else -n
            lift = 0.0008 + high * math.sin(math.pi * min(1, 0.10 + 0.8 * t)) ** 0.8
            gap = (p - spot).dot(n)
            if gap < lift:
                p = p + n * (lift - gap)
            d = (d - n * min(0, d.dot(n))).normalized()
            across = d.cross(n).normalized()
            w = across * wide * min(1, 0.5 + 2.5 * t) * (1 - t ** 2.5 * 0.94)
            P += [p - w - n * 0.0006, p + n * wide * 0.45, p + w - n * 0.0006]
            N += [n - across * 0.6, n, n + across * 0.6]
            C += [shade(tone, 0.72), shade(tone, 1.15), shade(tone, 0.72)]
            p = p + d * long / steps
            d = (d + (aim.normalized() - d) * 0.30 - UP * 0.10).normalized()
        c.b.add(P, C, N, [(3 * k + e, 3 * k + e + 1, 3 * k + e + 4, 3 * k + e + 3) for k in range(steps) for e in (0, 1)])
        c.tie(lambda p: hero.moves(p, upper))
    count = 0
    while count < 560:
        a, y = rnd.uniform(-1.62, 1.62), rnd.uniform(1.628, 1.735)
        x, _, z = head_point(a, y, who)
        side = abs(x)
        top = 1.6610 if side < 0.012 else 1.6610 + (side - 0.012) * 0.30 if side < 0.034 else 1.6676 + (side - 0.034) * 0.55 if side < 0.058 else 1.735
        if y > top or (side >= 0.058 and y > 1.690 and abs(z - 0.012) > 0.011) or z < -0.012:
            continue
        chin = math.exp(-((side / 0.026) ** 2)) * min(1, max(0, (1.668 - y) / 0.012))
        temple = min(1, max(0, (y - 1.675) / 0.035)) * (side > 0.050)
        streak = max(0, 1 - ((side - 0.016) / 0.008) ** 2)
        tone = shade(mix(who.hair, grey, min(0.85, max(0, 0.80 * streak * chin + 0.70 * temple + rnd.uniform(-0.12, 0.22)))), rnd.uniform(0.75, 1.55))
        aim = G(-x * (1.0 + 6 * chin), -0.10 + 0.045 * (1 - chin), 0.060 + 0.005 * chin - 0.08 * temple)
        grow(a, y, 0.0125 + 0.024 * chin + rnd.uniform(0, 0.004), rnd.uniform(0.0019, 0.0031), aim, 0.0022 + 0.0060 * chin * rnd.uniform(0.3, 1), False, tone)
        count += 1
    for s in (-1, 1):
        for k in range(60):
            t = rnd.random()
            x, y = s * (0.0012 + 0.0235 * t), 1.6855 - 0.0025 * t + rnd.uniform(-0.0022, 0.0026) * (1 - 0.4 * t)
            tone = shade(mix(who.hair, grey, max(0, rnd.uniform(-0.25, 0.40))), rnd.uniform(0.8, 1.6))
            grow(x, y, 0.017 + 0.007 * (1 - t) + rnd.uniform(0, 0.004), rnd.uniform(0.0013, 0.0021), G(s * (0.10 - 0.03 * t), -0.035 - 0.075 * t, -0.01), rnd.uniform(0.0018, 0.0042), True, tone, True)


def spectacles(c, who, wire):
    """Half-moons, a good way down the nose."""
    y = 1.7265
    z = hero.skin_at(0, y, who)[2] + 0.0020
    for s in (-1, 1):
        half = [(s * 0.0285 + math.cos(t) * 0.0165, y - math.sin(t) * 0.0135, z - 0.004 - 0.0030 * (1 + s * math.cos(t))) for t in (k / 14 * math.pi for k in range(15))]
        strand(c, [headed(p) for p in half + half[:1]], [0.0013] * 16, wire, 5)
        strand(c, [headed((s * 0.0450, y, z - 0.010)), headed((s * 0.0660, 1.733, 0.058)), headed((s * 0.0745, 1.739, 0.020)), headed((s * 0.0770, 1.738, -0.008))], [0.0012] * 4, wire, 5)
    strand(c, [headed((-0.0120, y, z - 0.004)), headed((-0.005, y + 0.0035, z)), headed((0.005, y + 0.0035, z)), headed((0.0120, y, z - 0.004))], [0.0013] * 4, wire, 5)
    c.tie("head")


MINE = 5  # how far below him what lies under his coat is carved, and his hands below that


def mage():
    """Who you work for: not yet fifty, more professor than wizard. Dark hair going grey at the temples and tied back, a trimmed beard, half-moon spectacles, and a long coat with a velvet edge over a figured waistcoat."""
    who = Looks(skin=(0.300, 0.182, 0.130), flush=(0.300, 0.115, 0.085), stubble=(0.060, 0.044, 0.036), hair=(0.040, 0.028, 0.021), iris=(0.040, 0.105, 0.140), scar=False, seed=21, fine=True,
                nose=1.10, slim=0.94, brow=1.10, chin=0.85, hollows=1.35, square=0.45, lines=0.9, neck=0.98, brows=230)
    coat, lining, waist, linen = (of("cloth", c) for c in ((0.018, 0.046, 0.058), (0.105, 0.034, 0.040), (0.092, 0.020, 0.030), (0.340, 0.320, 0.280)))
    velvet, gold, thread = of("cloth", (0.050, 0.013, 0.022)), of("metal", (0.260, 0.170, 0.055)), of("cloth", (0.210, 0.135, 0.050))
    grey = of("hair", (0.260, 0.250, 0.235))

    def trunk(o=0.0):
        return [Lump("chest", (0, 1.365, -0.004), (0.152 + o, 0.160 + o, 0.104 + o)), Lump("chest", (0, 1.395, 0.028), (0.128 + o, 0.085 + o, 0.072 + o)), Lump("spine", (0, 1.180, 0.006), (0.136 + o, 0.170 + o, 0.102 + o)),
                Lump("hips", (0, 1.010, -0.002), (0.146 + o, 0.125 + o, 0.112 + o))]

    def sleeves(o=0.0):
        """Shoulders that slope down into the arms."""
        parts = [Capsule("chest", (-0.050, 1.505, -0.040), 0.040 + o, (0.050, 1.505, -0.040), 0.040 + o)]
        for side, s in (("l", 1), ("r", -1)):
            parts += [Capsule("chest", (s * 0.030, 1.528, -0.022), 0.034 + o, (s * 0.138, 1.474, -0.016), 0.044 + o), Lump(f"ua_{side}", (s * 0.192, 1.428, -0.012), (0.056 + o, 0.068 + o, 0.060 + o)),
                      Capsule(f"ua_{side}", (s * 0.205, 1.415, -0.01), 0.050 + o, (s * 0.240, 1.310, -0.014), 0.047 + o), Capsule(f"ua_{side}", (s * 0.240, 1.310, -0.014), 0.047 + o, (s * 0.27, 1.19, -0.02), 0.040 + o),
                      Capsule(f"fa_{side}", (s * 0.27, 1.19, -0.02), 0.040 + o, (s * 0.325, 0.95, 0.03), 0.028 + o)]
        return parts

    body = trunk() + sleeves() + hero.leg_parts() + hero.head_parts()
    for side, s in (("l", 1), ("r", -1)):
        body.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.038, 0.05, 0.05)))
    c = Creature(BONES + hero.FACE_BONES + [("pen_r", "fa_r", (-0.325, 0.95, 0.03), (-0.335, 0.85, 0.05))], body, 0.018)
    rnd = random.Random(77)
    hero.face(who, c)
    face = hero.face_tree(c, who)
    breeches(c, (0.050, 0.046, 0.050), (0.030, 0.022, 0.018), 0.44, 1.0)

    # Coat, waistcoat and hands are carved together, since they share a picture. The hands are twice the size there
    outer, inner = trunk(0.015) + sleeves(0.012), trunk(0.002)
    # The right hand twice, once holding a quill. The game shows one or the other (src/client/scene/Shop.tsx)
    fists = [("hand_l", 1, digits(), 2 * MINE), ("hand_r", -1, digits(), 2 * MINE), ("pen_r", -1, PEN_DIGITS, 3 * MINE)]
    clay_parts = outer + [moved(q, 1, -MINE) for q in inner] + [moved(q, 2, -k) for name, s, fingers, k in fists for q in hand_parts(name, s, fingers)]

    def strokes(clay):
        on = lambda x, y, z: (x, y - MINE, z)  # the waistcoat
        for s in (-1, 1):
            # The coat pulls from the armpit across the chest and back, and hangs from the shoulder blades
            clay.groove([(s * 0.165, 1.350, 0.070), (s * 0.135, 1.385, 0.110), (s * 0.110, 1.440, 0.120)], 0.0075, 0.0055)
            clay.groove([(s * 0.165, 1.310, 0.070), (s * 0.130, 1.325, 0.110), (s * 0.100, 1.350, 0.130)], 0.0075, 0.0050)
            clay.groove([(s * 0.160, 1.270, 0.060), (s * 0.130, 1.255, 0.105), (s * 0.095, 1.260, 0.120)], 0.0080, 0.0045)
            clay.groove([(s * 0.150, 1.190, 0.050), (s * 0.125, 1.165, 0.100), (s * 0.080, 1.160, 0.120)], 0.0090, 0.0045)
            clay.groove([(s * 0.165, 1.350, -0.070), (s * 0.120, 1.330, -0.120), (s * 0.075, 1.260, -0.120)], 0.0090, 0.0060)
            clay.groove([(s * 0.150, 1.420, -0.090), (s * 0.115, 1.400, -0.125), (s * 0.080, 1.330, -0.130)], 0.0080, 0.0045)
            clay.groove([(s * 0.140, 1.240, -0.080), (s * 0.090, 1.170, -0.120), (s * 0.060, 1.080, -0.120)], 0.0100, 0.0055)
            # A seam round the armhole, and creases in the arm
            hole = [(s * (0.158 + 0.020 * math.cos(a) * (math.cos(a) > 0) + 0.004), 1.420 + 0.082 * math.cos(a), -0.012 + 0.085 * math.sin(a)) for a in (k / 12 * math.tau for k in range(13))]
            clay.groove(hole, 0.0030, 0.0040, 0.7)
            for y, deep, lean in ((1.372, 0.0042, 0.020), (1.330, 0.0048, -0.016), (1.290, 0.0046, 0.018), (1.252, 0.0055, -0.014), (1.222, 0.0060, 0.012), (1.192, 0.0062, -0.010), (1.160, 0.0050, 0.012)):
                t = (1.40 - y) / 0.21
                x = 0.215 + 0.055 * t
                for a0, a1 in ((0.2, 2.6), (3.3, 5.7)):
                    a0, a1 = a0 + 9 * lean, a1 + 9 * lean
                    clay.groove([(s * (x - 0.07 * math.sin(a)), y + lean * math.cos(a), -0.014 + 0.07 * math.cos(a)) for a in (a0 + (a1 - a0) * k / 6 for k in range(7))], 0.0070, deep)
            # Pulled a little at each button
            for y in (1.342, 1.284, 1.226, 1.168, 1.110):
                clay.groove([on(s * 0.010, y, 0.13), on(s * 0.040, y + 0.008, 0.13), on(s * 0.075, y + 0.020, 0.12)], 0.0050, 0.0016)
        clay.groove([(0, 1.500, -0.10), (0, 1.300, -0.14), (0, 1.060, -0.13)], 0.0028, 0.0035, 0.7)  # down the back
        clay.groove([on(0.011, 1.545, 0.10), on(0.011, 1.300, 0.14), on(0.011, 1.020, 0.13)], 0.0024, 0.0040, 0.6)
        for _, s, fingers, k in fists:
            work_hand(clay, s, fingers, lambda x, y, z: (x * 2, y * 2 - k, z * 2))

        def woven(p, n):
            """Leaves in a net of curves, raised on the waistcoat."""
            if not -MINE < p.z < 0 or p.z < 1 - MINE:
                return 0.0016 * noise.noise(p * 13) if p.z > 0 else 0
            u, w = p.x / 0.030, (p.z + MINE) / 0.052
            bend = 0.23 * math.sin(math.tau * w)
            net = min(abs((u + k * bend + 0.5) % 1 - 0.5) for k in (-1, 1))
            row = round(w * 2 - 0.5)
            du, dw = (u + 0.5 * (row % 2) + 0.5) % 1 - 0.5, w - (row + 0.5) / 2
            leaf = 1 - math.hypot(du / 0.20, dw / 0.17)
            return 0.0030 * max(0, 1 - (net / 0.085) ** 2) + 0.0036 * min(1, max(0, leaf * 2.2))
        clay.texture(woven)
    P, N, F, uv, red, c.b.relief = carve(clay_parts, 0.0046, 4, 14000, strokes, k=1.3)

    def take(where, back, color, bone, keep=None):
        """One of the things carved, moved to where it goes."""
        mine = [i for i, p in enumerate(P) if where(p)]
        at = {i: k for k, i in enumerate(mine)}
        p, n, t, r = [back(P[i]) for i in mine], [N[i] for i in mine], [uv[i] for i in mine], [red[i] for i in mine]
        f = [tuple(at[i] for i in q) for q in F if q[0] in at]
        if keep:
            p, n, f, t = hero.cut(p, n, f, keep, t)
            r = [0] * len(p)
        c.b.add(p, [color(*q) for q in zip(p, n, r)], n, f, t)
        c.tie(bone)

    edge = lambda y: 0.052 + 0.036 * math.sin(math.pi * min(1, max(0, (y - 1.13) / 0.43))) ** 1.3  # how far from the middle the coat stops
    cloth_ = lambda tone: lambda p, n, r: shade(tone, 1 + 0.40 * noise.noise(p * 7) + 0.22 * noise.noise(p * 26))
    take(lambda p: p.z > 0, lambda p: p, cloth_(coat), None, lambda p: min(p.z - (1.045 if abs(p.x) < 0.2 else 1.080), 1.548 - p.z, abs(p.x) - edge(p.z) if -p.y > 0 else 1))
    take(lambda p: -MINE < p.z < 0, lambda p: p + UP * MINE, lambda p, n, r: shade(waist, 1 + 0.3 * noise.noise(p * 20)), None, lambda p: min(p.z - 0.965 - 0.25 * abs(abs(p.x) - 0.045), 1.540 - p.z, -p.y))
    for name, s, fingers, k in fists:
        take(lambda p: -k < p.z < MINE - k and p.x * s > 0, lambda p: (p + UP * k) / 2, lambda p, n, r: mix(shade(who.skin, 0.95 + 0.3 * noise.noise(p * 40)), who.flush, 0.55 * r), name)
        nails(c, name, s, fingers, mix(shade(who.skin, 1.25), who.flush, 0.2))

    # Down each edge of the coat and its skirts: velvet between two cords, with leaves worked on it
    def front(x, y, over, parts):
        z = 0.30
        while z > 0 and min(q.distance(G(x, y, z)) for q in parts) > over:
            z -= 0.001
        return z
    hang = bell((1.075, 0.170, 0.140), 0.30, 0.86, folds=9, deep=0.016)

    def skirt(a, v):
        """Starts under the coat, close against it, and falls open."""
        p, d = hang(a, v), G(math.sin(a), 0, math.cos(a))
        k, mid = max(0, 1 - v * 7), G(0, p.z, 0)
        p = p.lerp(hero.outside(trunk(0.015), mid, d, 0.001), k * k * (3 - 2 * k)) if k else p
        clear = hero.outside(under, mid, d, 0.012) if v < 0.8 else p
        return clear if (clear - mid).length > (p - mid).length else p
    under = hero.leg_parts(0.012) + [Lump("hips", (0, 1.000, -0.005), (0.168, 0.120, 0.122))]
    gap = lambda v: 0.30 + 0.05 * v
    for s in (-1, 1):
        def facing(u, v, s=s, over=0.0045):
            """u across it from the open edge, v from the neck to the hem"""
            if v < 0.42:
                y = 1.546 - (1.546 - 1.065) * v / 0.42
                x = edge(y) - 0.006 + 0.036 * u
                return G(s * x, y, front(x, y, over + 0.003 * math.sin(math.pi * u), outer))
            w = (v - 0.42) / 0.58
            low, top = skirt(s * (gap(w) - 0.03 + 0.21 * u * (1 - 0.18 * w)), 0.013 + 0.982 * w), facing(u, 0.4199)
            k = max(0, 1 - w * 9)
            return (low + G(0, 0, over)).lerp(top, k * k * (3 - 2 * k))
        cloth_shell(c, facing, 4, 56, lambda u, v, p: shade(velvet, 1 + 0.5 * noise.noise(p * 22)), lining, 0.004, lambda p: c.nearest(p) if p.z > 1.10 else follow(p), G(0, 0, 1))
        for u in (0.0, 1.0):
            c.b.tube([facing(u, k / 70) + G(0, 0, 0.0012) for k in range(71)], [0.0030] * 71, 5, gold)
        c.tie(lambda p: c.nearest(p) if p.z > 1.10 else follow(p))
        for k in range(27):
            v = 0.012 + k * 0.0365
            p, q, across = facing(0.5, v), facing(0.5, v + 0.012), (facing(0.8, v) - facing(0.2, v)).normalized()
            d, out = (p - q).normalized(), None
            out = across.cross(d) * (1 if across.cross(d).y < 0 else -1)
            for turn in (-1, 1):
                t = (d * 0.75 + across * turn * 0.65).normalized()
                w = t.cross(out).normalized()
                m = p + out * 0.0012
                tip = m + t * 0.0165
                P_ = [m, m + t * 0.007 + w * 0.0042, m + t * 0.007 + out * 0.0022, m + t * 0.007 - w * 0.0042, tip]
                c.b.add(P_, [thread, thread, shade(thread, 1.5), thread, shade(thread, 1.2)], [out, (out + w).normalized(), out, (out - w).normalized(), out], [(0, 2, 1), (0, 3, 2), (4, 1, 2), (4, 2, 3)])
        c.tie(lambda p: c.nearest(p) if p.z > 1.10 else follow(p))

    def round_skirt(u, v):
        a = gap(v) + (math.tau - 2 * gap(v)) * u
        return skirt(a, v)
    drape = lambda u, v, p: shade(coat, (1 + 0.40 * noise.noise(p * 7)) * (1 - 0.18 * v))
    cloth_shell(c, round_skirt, 72, 10, drape, lining, 0.005, follow, None)
    c.b.tube([round_skirt(k / 72, 0.995) for k in range(73)], [0.0032] * 73, 5, gold)
    c.tie(follow)

    # A collar that stands up behind
    def collar(u, v):
        a = (0.5 - u) * (math.tau - 1.55) + math.pi
        back = 0.5 - 0.5 * math.cos(a)
        r = 0.076 + (0.016 + 0.014 * (1 - back)) * v ** 1.4
        return G(math.sin(a) * r * 1.08, 1.500 + (0.066 + 0.040 * back) * v + 0.008 * (1 - back), math.cos(a) * r - 0.012)
    cloth_shell(c, collar, 34, 7, lambda u, v, p: shade(coat, 1 + 0.4 * noise.noise(p * 12)), velvet, 0.005, "chest", None)
    c.b.tube([collar(0, 1 - k / 5) for k in range(5)] + [collar(k / 34, 1.0) for k in range(35)] + [collar(1, 1 - k / 5) for k in range(1, 6)], [0.0030] * 45, 6, gold)
    c.tie("chest")

    # Sleeves that open out over linen cuffs
    for side, s in (("l", 1), ("r", -1)):
        M, W = G(s * 0.27, 1.19, -0.02), G(s * 0.325, 0.95, 0.03)
        gathers = [(0.20, 0.036), (0.40, 0.043), (0.62, 0.042), (0.80, 0.040), (0.86, 0.034), (0.89, 0.036), (0.98, 0.037), (1.00, 0.035), (0.99, 0.028)]
        c.b.tube([M.lerp(W, t) for t, _ in gathers], [r for _, r in gathers], 16, linen, 0.05)
        c.tie(f"fa_{side}")
        A, B = G(s * 0.255, 1.235, -0.017), G(s * 0.318, 0.985, 0.026)
        d = (B - A).normalized()
        across = d.cross(UP).normalized()
        back = d.cross(across)

        def cuff(u, v):
            a = u * math.tau
            r = 0.0535 + 0.036 * v ** 1.8 + (0.0045 * math.sin(a * 6 + 1) + 0.0025 * math.sin(a * 11)) * v ** 1.5
            return A.lerp(B, v) + across * math.cos(a) * r * 0.90 + back * math.sin(a) * r * (1.0 + 0.34 * v ** 1.5)
        band = lambda u, v, p: shade(velvet if v > 0.79 else coat, 1 + 0.4 * noise.noise(p * 14))
        cloth_shell(c, cuff, 36, 10, band, lining, 0.0045, f"fa_{side}", None)
        for v in (0.805, 0.995):
            c.b.tube([cuff(k / 36, v) for k in range(37)], [0.0028] * 37, 5, gold)
        c.tie(f"fa_{side}")

    neckcloth(c, linen, gold)
    # Buttons, and a chain to the watch in his pocket
    for k in range(6):
        y = 1.400 - k * 0.058
        z = front(0, y, 0.002, inner)
        c.lump((0, y, z), (0.0078, 0.0078, 0.0058), gold, "chest" if y > 1.25 else "spine", 5, 10)
    sag = [(0.004 + 0.072 * t, 1.226 - 0.012 * t - 0.030 * math.sin(math.pi * t)) for t in (k / 26 for k in range(27))]
    for k, (x, y) in enumerate(sag):
        p, q = G(x, y, front(x, y, 0.006, inner)), G(0.0018 * (k % 2), 0.0018 * (k % 2 == 0), 0.0012)
        c.lump((p.x, p.z, -p.y), (0.0030, 0.0020, 0.0014) if k % 2 else (0.0030, 0.0012, 0.0024), gold, "spine", 4, 6)

    # Hair, swept back over the ears. The grey starts at the temples
    def line(p):
        x, y, z = hero.life(p)
        return 0.079 - max(0, 1.806 - y) * 1.20 - 0.010 * math.exp(-((abs(x) - 0.040) / 0.016) ** 2) - z

    def greying(p):
        x, y, z = hero.life(p)
        return max(0, min(1, (abs(x) - 0.050) / 0.022)) * max(0, min(1, (1.796 - y) / 0.030)) * max(0.25, min(1, (z + 0.07) / 0.06))
    tint = lambda p: mix(who.hair, grey, 0.72 * greying(p) * (0.75 + 0.5 * noise.noise(V((p.x * 90, p.y * 20, p.z * 90)))))
    hero.combed(c, face, rnd, line, tint, velvet)

    beard(c, who, face, rnd, grey)
    spectacles(c, who, gold)
    finish(c, "mage", 0.022)


noise.seed_set(1)
for make in (wick, edda, bess, anna, joss, pell, tam, hob, garrick, nessa, mage):
    if len(sys.argv) < 2 or make.__name__ in sys.argv[1:]:
        make()

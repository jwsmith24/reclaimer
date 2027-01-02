"""Builds the hero, everything they can wear, and everything they can hold. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/hero.py

Writes public/models/hero.glb: many meshes on one skeleton. The game shows the ones that match
the hero's equipment, and src/client/scene/creatures.ts poses the bones by name.
"""
import math
import random
from dataclasses import dataclass

import bpy  # noqa: F401  (must load before mathutils)
import numpy as np
from mathutils import Vector as V, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

from body import Capsule, Creature, G, Lump, fuse, moved
from gear import cloth_shell, lathe, lock, loft, mail, squared
from kit import UP, Builder, export_parts, mix, of, out_dir, shade, stave, sculpted
from sculpt import carve

BONES = [
    ("hips", None, (0, 0.98, 0), (0, 1.10, 0)),
    ("spine", "hips", (0, 1.10, 0), (0, 1.28, 0)),
    ("chest", "spine", (0, 1.28, 0), (0, 1.50, -0.01)),
    ("neck", "chest", (0, 1.50, -0.015), (0, 1.61, 0.0)),
    ("head", "neck", (0, 1.61, 0.0), (0, 1.86, 0.0)),
]
for side, s in (("l", 1), ("r", -1)):
    BONES += [
        (f"ua_{side}", "chest", (s * 0.195, 1.45, -0.01), (s * 0.27, 1.19, -0.02)),
        (f"fa_{side}", f"ua_{side}", (s * 0.27, 1.19, -0.02), (s * 0.325, 0.95, 0.03)),
        (f"hand_{side}", f"fa_{side}", (s * 0.325, 0.95, 0.03), (s * 0.335, 0.85, 0.05)),
        (f"th_{side}", "hips", (s * 0.095, 0.96, 0), (s * 0.105, 0.52, 0.01)),
        (f"sh_{side}", f"th_{side}", (s * 0.105, 0.52, 0.01), (s * 0.11, 0.09, -0.03)),
        (f"ft_{side}", f"sh_{side}", (s * 0.11, 0.09, -0.03), (s * 0.115, 0.03, 0.11)),
    ]

# The limbs of the bow bend as it is drawn
BONES += [("bow_t", "hand_l", (0.336, 0.853, 0.145), (0.366, 0.853, 0.725)), ("bow_b", "hand_l", (0.328, 0.853, -0.055), (0.298, 0.853, -0.635))]

# What moves in the hero's face. Townsfolk do without, so these are not in BONES.
low = lambda x, y, z: (x * 1.1, 1.58 + (y - 1.61) * 1.1, z * 1.1)  # where `headed` and the lowering in `main` put a point
FACE_BONES = [("jaw", "head", low(0, 1.705, -0.005), low(0, 1.650, 0.070))]
for side, s in (("l", 1), ("r", -1)):
    FACE_BONES += [
        (f"eye_{side}", "head", low(s * 0.0315, 1.7425, 0.060), low(s * 0.0315, 1.7425, 0.075)),
        (f"lid_{side}", "head", low(s * 0.0315, 1.7425, 0.060), low(s * 0.0315, 1.7475, 0.075)),
        (f"brow_{side}", "head", low(s * 0.0300, 1.7560, 0.000), low(s * 0.0300, 1.7560, 0.080)),
    ]
FACIAL = {b[0] for b in FACE_BONES}
# The hero's own, for the head in sculpts/hero_face.glb: already where it belongs, so nothing lowers it.
HERO_FACE = [("jaw", "head", (0, 1.675, 0.0), (0, 1.620, 0.075))]
for side, s in (("l", 1), ("r", -1)):
    HERO_FACE += [
        (f"eye_{side}", "head", (s * 0.0337, 1.7225, 0.064), (s * 0.0337, 1.7225, 0.079)),
        (f"lid_{side}", "head", (s * 0.0337, 1.7225, 0.064), (s * 0.0337, 1.7275, 0.079)),
        (f"brow_{side}", "head", (s * 0.0330, 1.7375, 0.000), (s * 0.0330, 1.7375, 0.080)),
    ]

# What the cloak hangs from, below where it lies on the back.
CAPE = [("cape_1", "chest", (0, 1.16, -0.150), (0, 0.82, -0.195)), ("cape_2", "cape_1", (0, 0.82, -0.195), (0, 0.36, -0.245))]

# Linear RGB
SKIN, FLUSH, STUBBLE = (0.330, 0.195, 0.130), (0.300, 0.120, 0.080), (0.130, 0.090, 0.068)
HAIR = of("hair", (0.038, 0.027, 0.020))
LINEN, WOOL = of("cloth", (0.150, 0.132, 0.104)), of("cloth", (0.046, 0.043, 0.040))
LEATHER, OLD_LEATHER = of("leather", (0.070, 0.042, 0.026)), of("leather", (0.120, 0.076, 0.046))
PADDED = of("cloth", (0.062, 0.050, 0.043))
RINGS = of("metal", (0.095, 0.095, 0.098))
STEEL, DARK_STEEL, BRASS = of("metal", (0.108, 0.109, 0.112)), of("metal", (0.046, 0.046, 0.048)), of("metal", (0.200, 0.140, 0.055))
WOOD = (0.135, 0.088, 0.052)
BACK, FLANK, PALE = of("hair", (0.046, 0.046, 0.049)), of("hair", (0.150, 0.150, 0.152)), of("hair", (0.300, 0.290, 0.270))  # as the wolves


def headed(c):
    """Head shapes are drawn at life size, then grown a little so the face reads from the camera."""
    return (c[0] * 1.1, 1.61 + (c[1] - 1.61) * 1.1, c[2] * 1.1)


def torso_parts(o=0.0):
    e = lambda *r: tuple(x + o for x in r)
    parts = [
        Lump("chest", (0, 1.36, 0.0), e(0.170, 0.165, 0.112)),
        Lump("spine", (0, 1.19, 0.005), e(0.142, 0.155, 0.095)),
        Lump("hips", (0, 1.01, -0.005), e(0.156, 0.120, 0.108)),
    ]
    for s in (-1, 1):
        parts += [
            Capsule("chest", (s * 0.040, 1.532, -0.018), 0.050 + o, (s * 0.185, 1.462, -0.012), 0.058 + o),
            Lump("chest", (s * 0.070, 1.390, 0.045), e(0.090, 0.075, 0.056)),
            Lump("hips", (s * 0.075, 0.955, -0.045), e(0.082, 0.085, 0.072)),
        ]
    return parts


def arm_parts(o=0.0, upper=True, lower=True):
    parts = []
    for side, s in (("l", 1), ("r", -1)):
        if upper:
            parts += [
                Lump(f"ua_{side}", (s * 0.208, 1.435, -0.01), (0.068 + o, 0.078 + o, 0.068 + o)),
                Capsule(f"ua_{side}", (s * 0.215, 1.40, -0.01), 0.055 + o, (s * 0.27, 1.19, -0.02), 0.042 + o),
            ]
        if lower:
            parts += [
                Capsule(f"fa_{side}", (s * 0.27, 1.19, -0.02), 0.043 + o, (s * 0.325, 0.95, 0.03), 0.030 + o),
                Lump(f"fa_{side}", (s * 0.285, 1.12, -0.005), (0.047 + o, 0.075 + o, 0.047 + o)),
            ]
    return parts


def leg_parts(o=0.0):
    parts = []
    for side, s in (("l", 1), ("r", -1)):
        parts += [
            Capsule(f"th_{side}", (s * 0.092, 0.93, 0.0), 0.092 + o, (s * 0.105, 0.52, 0.01), 0.060 + o),
            Capsule(f"sh_{side}", (s * 0.105, 0.52, 0.01), 0.060 + o, (s * 0.11, 0.10, -0.03), 0.044 + o),
            Lump(f"sh_{side}", (s * 0.112, 0.37, -0.028), (0.058 + o, 0.115 + o, 0.060 + o)),
            Lump(f"ft_{side}", (s * 0.115, 0.050, 0.045), (0.050 + o, 0.046, 0.128)),
            Lump(f"ft_{side}", (s * 0.112, 0.055, -0.030), (0.044 + o, 0.052, 0.058)),
        ]
    return parts


def head_parts(o=0.0):
    lump = lambda c, r: Lump("head", headed(c), tuple(x * 1.1 + o for x in r))
    parts = [
        lump((0, 1.755, -0.010), (0.076, 0.092, 0.097)),
        lump((0, 1.694, 0.026), (0.064, 0.066, 0.066)),
        lump((0, 1.644, 0.060), (0.034, 0.022, 0.028)),
        lump((0, 1.768, 0.074), (0.058, 0.013, 0.018)),
        lump((0, 1.677, 0.076), (0.027, 0.018, 0.017)),
        Capsule("head", headed((0, 1.755, 0.086)), 0.009 + o, headed((0, 1.713, 0.110)), 0.014 + o),
        Capsule("neck", (0, 1.49, -0.018), 0.066 + o, (0, 1.67, -0.004), 0.060 + o),
    ]
    for s in (-1, 1):
        parts += [
            lump((s * 0.041, 1.718, 0.054), (0.024, 0.017, 0.026)),
            lump((s * 0.036, 1.660, 0.030), (0.024, 0.024, 0.040)),
            lump((s * 0.080, 1.725, -0.008), (0.011, 0.030, 0.018)),
        ]
    return parts


class Hull:
    """Whatever lies between some points, in game axes."""

    def __init__(self, points):
        self.p = [G(*p) for p in points]

    def points(self):
        return self.p


def nape(r):
    """Fills the dip between the shoulders, behind the neck."""
    return Capsule("chest", (-0.050, 1.500, -0.042), r, (0.050, 1.500, -0.042), r)


def shirt_arms():
    """The arms in their sleeves: the shoulder runs down into the arm instead of sitting on it like a ball."""
    parts = arm_parts(upper=False) + [nape(0.042)]
    for side, s in (("l", 1), ("r", -1)):
        parts += [
            Capsule("chest", (s * 0.030, 1.532, -0.026), 0.034, (s * 0.135, 1.478, -0.018), 0.044),
            Lump(f"ua_{side}", (s * 0.200, 1.430, -0.01), (0.059, 0.070, 0.062)),
            Capsule(f"ua_{side}", (s * 0.210, 1.415, -0.01), 0.056, (s * 0.240, 1.310, -0.014), 0.053),
            Capsule(f"ua_{side}", (s * 0.240, 1.310, -0.014), 0.053, (s * 0.27, 1.19, -0.02), 0.043),
        ]
    return parts


# A boot from heel to toe: how far forward, half width, how high the top is, and how far the middle leans outward
LAST = [(-0.086, 0.020, 0.060, 0.000), (-0.070, 0.034, 0.092, 0.000), (-0.030, 0.037, 0.118, 0.000), (0.015, 0.036, 0.108, 0.001), (0.055, 0.041, 0.080, 0.003),
        (0.095, 0.047, 0.062, 0.005), (0.130, 0.043, 0.052, 0.003), (0.157, 0.030, 0.042, -0.001), (0.171, 0.014, 0.032, -0.003)]


def boot_parts():
    parts = []
    for side, s in (("l", 1), ("r", -1)):
        def slice_(z, w, top, lean):
            return [(s * (0.112 + lean) + math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)) * w, 0.018 + (top - 0.018) * max(0, math.sin(a)) ** 0.8, z) for a in [k / 12 * math.pi for k in range(13)]]
        parts += [Hull(slice_(*a) + slice_(*b)) for a, b in zip(LAST, LAST[1:])]
        parts += [
            Capsule(f"th_{side}", (s * 0.092, 0.93, 0.0), 0.096, (s * 0.105, 0.52, 0.01), 0.064),
            Capsule(f"sh_{side}", (s * 0.105, 0.52, 0.01), 0.063, (s * 0.109, 0.38, -0.012), 0.062),
            Capsule(f"sh_{side}", (s * 0.109, 0.38, -0.012), 0.062, (s * 0.111, 0.15, -0.026), 0.043),
            Capsule(f"sh_{side}", (s * 0.111, 0.15, -0.026), 0.043, (s * 0.112, 0.08, -0.028), 0.041),
            Lump(f"sh_{side}", (s * 0.112, 0.360, -0.034), (0.056, 0.105, 0.052)),
        ]
    return parts


def outside(parts, p, d, o):
    """The point `o` clear of the parts, looking from p along d."""
    r = 0.30
    while r > 0.02 and min(q.distance(p + d * r) for q in parts) > o:
        r -= 0.002
    return p + d * r


BODY = torso_parts() + arm_parts() + leg_parts() + head_parts()
for side, s in (("l", 1), ("r", -1)):
    BODY.append(Lump(f"hand_{side}", (s * 0.335, 0.87, 0.045), (0.035, 0.05, 0.05)))
TORSO = torso_parts()

PIECES = {}


def piece(name):
    PIECES[name] = Creature(BONES + FACE_BONES, BODY, 0.016)
    return PIECES[name]


def cut(P, N, F, keep, uv=None):
    """Trims triangles cleanly along the line where `keep` crosses zero, and their places in a picture with them."""
    g = [keep(p) for p in P]
    P, N, T, made, out = list(P), list(N), list(uv or []), {}, []

    def edge(i, j):
        k = (min(i, j), max(i, j))
        if k not in made:
            t = g[k[0]] / (g[k[0]] - g[k[1]])
            made[k] = len(P)
            P.append(P[k[0]].lerp(P[k[1]], t))
            N.append(N[k[0]].lerp(N[k[1]], t))
            if uv:
                T.append(tuple(a + (b - a) * t for a, b in zip(T[k[0]], T[k[1]])))
        return made[k]
    for f in F:
        ring_ = []
        for i, j in zip(f, f[1:] + f[:1]):
            if g[i] > 0:
                ring_.append(i)
            if (g[i] > 0) != (g[j] > 0):
                ring_.append(edge(i, j))
        out += [(ring_[0], ring_[k], ring_[k + 1]) for k in range(1, len(ring_) - 1)]
    used = sorted({i for f in out for i in f})
    at = {i: k for k, i in enumerate(used)}
    return [P[i] for i in used], [N[i] for i in used], [tuple(at[i] for i in f) for f in out], [T[i] for i in used] if uv else None


def neckline(p, low, slope, wide=0.074):
    """Positive outside a round neck hole with a V down the front."""
    hole = math.hypot(p.x / wide, (p.y - 0.012) / 0.072) - 1 if p.z > 1.47 else 1
    vee = (abs(p.x) - (p.z - low) * slope) if -p.y > 0.0 and p.z > low else 1
    return min(hole * 0.07, vee)


def skin_of(c, parts, voxel, smooth, tris, color, dent=None, keep=None, bone=None):
    """Fuses parts into a colored surface on a piece, pushed in or out by `dent` and cut by `keep`."""
    P, N, F = fuse(parts, voxel, smooth, tris)
    if dent:
        P = [p + n * dent(p, n) for p, n in zip(P, N)]
    if keep:
        P, N, F, _ = cut(P, N, F, keep)
    s = len(c.b.v)
    c.b.add(P, [color(p, n) for p, n in zip(P, N)], N, F)
    c.tie(bone)
    return P, N, c.weights[s:]


def lay(c, carved, where, back, color, bone=None, keep=None):
    """Puts a part of what was carved (art/sculpt.py) on a piece: what is `where`, brought `back` to its place, and cut by `keep`. `color` gets the place, the normal and the redness."""
    P, N, F, uv, red, c.b.relief = carved
    mine = [i for i, p in enumerate(P) if where(p)]
    at = {i: k for k, i in enumerate(mine)}
    p, n, t, r = [back(P[i]) for i in mine], [N[i] for i in mine], [uv[i] for i in mine], [red[i] for i in mine]
    f = [tuple(at[i] for i in q) for q in F if q[0] in at]
    if keep:
        p, n, f, t = cut(p, n, f, keep, t)
        r = [0] * len(p)
    c.b.add(p, [color(*q) for q in zip(p, n, r)], n, f, t)
    c.tie(bone)
    return p


def arc(clay, middle, radius, turn, lean, wide, deep):
    """A crease part of the way round a limb, from one angle to another (0 is the front). It leans by as much as it rises in front."""
    (x, y, z), (a0, a1) = middle, turn
    clay.groove([(x + radius * math.sin(a), y + lean * math.cos(a), z + radius * math.cos(a)) for a in (a0 + (a1 - a0) * k / 6 for k in range(7))], wide, deep)


def arm_creases(clay, s):
    """Where a sleeve bunches, above the elbow most of all."""
    for y, deep, lean in ((1.372, 0.0042, 0.020), (1.330, 0.0048, -0.016), (1.290, 0.0046, 0.018), (1.252, 0.0055, -0.014), (1.222, 0.0060, 0.012), (1.192, 0.0062, -0.010), (1.160, 0.0050, 0.012)):
        for a0, a1 in ((0.2, 2.6), (3.3, 5.7)):
            turn = [-s * (a + 9 * lean) for a in (a0, a1)]
            arc(clay, (s * (0.215 + 0.055 * (1.40 - y) / 0.21), y, -0.014), 0.07, turn, lean, 0.0070, deep)


def ring(y, a, o):
    """The point `o` outside the torso at height y, facing angle a (0 is the front, + is the left)."""
    d = G(math.sin(a), 0, math.cos(a))
    p = G(0, y, 0)
    r = 0.45
    while r > 0.02 and min(q.distance(p + d * r) for q in TORSO) > o:
        r -= 0.004
    return p + d * r


def band(c, points, normals, width, color, bone=None, axis=None):
    """A flat strap along points."""
    P, C, N = [], [], []
    for i, (p, n) in enumerate(zip(points, normals)):
        d = points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
        w = (axis or n.cross(d)).normalized() * width / 2
        q, side = shade(color, 0.9 + 0.5 * noise.noise(p * 21)), w.normalized()
        for x, up, light in ((-1, -0.0050, 0.5), (-1, 0.0030, 1.25), (-0.8, 0.0045, 0.8), (0.8, 0.0045, 0.95), (1, 0.0030, 1.25), (1, -0.0050, 0.5)):
            P.append(p + w * x + n * up)
            N.append(n * (0.3 if up < 0 else 1) + side * x * (1 if abs(x) == 1 else 0.1))
            C.append(shade(q, light))
    F = [(6 * i + k, 6 * i + k + 1, 6 * i + k + 7, 6 * i + k + 6) for i in range(len(points) - 1) for k in range(5)]
    c.b.add(P, C, N, F)
    c.tie(bone)


def trunk(c):
    """Weights for what goes round the body: those of the closest skin, but never an arm's. The hands hang right beside the belt."""
    def w(p):
        near = {b: x for b, x in c.nearest(p).items() if b in ("hips", "spine", "chest")}
        return near or {"hips": 1.0}
    return w


def belt(c, y, o, width, color, tilt=0.0):
    A = [k / 32 * math.tau for k in range(33)]
    pts = [ring(y + tilt * math.sin(a), a, o) for a in A]
    band(c, pts, [G(math.sin(a), 0, math.cos(a)) for a in A], width, color, trunk(c), UP)


def worn_over(over):
    """The points, faces and weights of what is worn on the body, as it is in the game."""
    o, weights = sculpted(f"hero_{over}")
    v, f = [o.matrix_world @ q.co for q in o.data.vertices], [tuple(q.vertices) for q in o.data.polygons]
    bpy.data.objects.remove(o)
    return v, f, weights


def girdle(over, y, width, color):
    """A belt lying on what is worn, one width all the way round, with its buckle in front and its end tucked through a loop."""
    c = piece(f"belt_{over}")
    v, f, weights = worn_over(over)
    body = [sum(x for b, x in w.items() if b in ("hips", "spine", "chest", "th_l", "th_r")) > 0.6 for w in weights]
    tree, n, middle = BVHTree.FromPolygons(v, [q for q in f if all(body[i] for i in q)]), 64, G(0, y, 0)
    ways = [G(math.sin(k / n * math.tau), 0, math.cos(k / n * math.tau)) for k in range(n)]
    far = []
    for d in ways:
        hits = [tree.ray_cast(middle + UP * s * width * 0.5 + d * 0.5, -d, 0.45)[0] for s in (-1, 0, 1)]
        far.append(max(((h - middle).dot(d) for h in hits if h), default=0.0))
    pts = [d * r for d, r in zip(ways, far)]
    for _ in range(100):  # pulled tight, it crosses the hollows
        pts = [max(pts[k], (pts[k - 1] + pts[(k + 1) % n]) / 2, key=lambda q: q.dot(ways[k])) for k in range(n)]
    for _ in range(3):
        pts = [(pts[k - 1] + pts[k] * 2 + pts[(k + 1) % n]) / 4 for k in range(n)]
    held = trunk(c)

    def at(a, out):
        """Where the belt runs at an angle, in steps of the ring: 0 is in front, + is to his left."""
        k = math.floor(a)
        return middle + pts[k % n].lerp(pts[(k + 1) % n], a - k) + ways[k % n].lerp(ways[(k + 1) % n], a - k).normalized() * out
    band(c, [at(k, 0.006) for k in range(n + 1)], [ways[k % n] for k in range(n + 1)], width, color, held, UP)
    # its end, over the belt on his left
    end = [k * 0.5 for k in range(12)]
    band(c, [at(a, 0.012) for a in end], [ways[round(a)] for a in end], width * 0.86, shade(color, 1.12), held, UP)
    # the loop that keeps it, and the buckle: a square frame with its pin
    for a in (3.4,):
        out, side = ways[round(a)], UP.cross(ways[round(a)]).normalized()
        p = at(a, 0.0185)
        band(c, [p + UP * width * s for s in (-0.60, -0.55, 0, 0.55, 0.60)], [out] * 5, 0.012, shade(color, 0.8), held, side)
    out, side, p = G(0, 0, 1), UP.cross(G(0, 0, 1)).normalized(), at(0, 0.017)
    w, h, r = 0.029, width * 0.68, 0.008
    frame = []
    for sx, sy, turn in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        for t in (0, 0.5, 1):
            a = (turn + t) * math.pi / 2
            frame.append(p + side * (sx * (w - r) + r * math.cos(a)) + UP * (sy * (h - r) + r * math.sin(a)))
    c.b.tube(frame + frame[:2], [0.0048] * 14, 6, BRASS)
    c.b.tube([p - side * w, p + out * 0.005, p + side * (w + 0.004)], [0.0034, 0.0036, 0.0026], 6, BRASS)
    c.tie(held)


def baldric(name, over, width, color):
    """A strap over the right shoulder to the left hip and up the back, lying on what is worn."""
    c = piece(f"{name}_{over}")
    v, f, weights = worn_over(over)
    girt = PIECES.get(f"belt_{over}")
    if girt:  # it goes over the belt too
        v, f, weights = v + girt.b.v, list(f) + [tuple(i + len(v) for i in q) for q in girt.b.f], list(weights) + girt.weights
    body = [sum(x for b, x in w.items() if b in ("hips", "spine", "chest", "th_l", "th_r")) > 0.6 for w in weights]  # not an arm that hangs beside it
    tree, near = BVHTree.FromPolygons(v, [q for q in f if all(body[i] for i in q)]), KDTree(len(v))
    for i, q in enumerate(v):
        near.insert(q, i)
    near.balance()
    n, middle, down, ahead = 96, G(0.005, 1.29, 0), G(0.170, -0.205, 0).normalized(), G(0, 0, 1)
    ways = [ahead * math.cos(k / n * math.tau) + down * math.sin(k / n * math.tau) for k in range(n)]
    axis = ahead.cross(down).normalized()
    far = []
    for d in ways:
        hits = [tree.ray_cast(middle + axis * s * width * 0.5 + d * 0.5, -d, 0.45)[0] for s in (-1, 0, 1)]
        far.append(max(((h - middle).dot(d) for h in hits if h), default=0.0))
    pts = [d * r for d, r in zip(ways, far)]
    for _ in range(200):  # pulled tight, it crosses the hollows
        pts = [max(pts[k], (pts[k - 1] + pts[(k + 1) % n]) / 2, key=lambda q: q.dot(ways[k])) for k in range(n)]
    pts = [middle + q + d * 0.009 for q, d in zip(pts, ways)]

    def held(p):
        w = {}
        for _, i, _ in near.find_n(p, 8):
            for b, x in weights[i].items():
                if b in ("hips", "spine", "chest"):
                    w[b] = w.get(b, 0) + x
        s = sum(w.values())
        return {b: x / s for b, x in w.items()} if s else {"chest": 1.0}
    band(c, pts + pts[:1], ways + ways[:1], width, color, held, axis)


def buckle(c, p, n, size, color, bone=None):
    side = n.cross(UP).normalized()
    up = side.cross(n)
    r = [p + n * 0.012 + side * sx * size * 0.5 + up * sy * size * 0.62 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
    c.b.tube(r, [size * 0.10] * 5, 5, color)
    c.tie(bone)


def swing(top, bottom, most, split=5):
    """Skirts follow the hips at the belt and the thighs lower down: `most` of the way, or a raised knee comes through. `split` is how sharply one leg's side gives way to the other's."""
    def w(p):
        t = min(most, max(0, (top - p.z) / (top - bottom)) * most)
        k = min(1, max(0, 0.5 + p.x * split))
        return {b: x for b, x in (("hips", 1 - t), ("th_l", t * k), ("th_r", t * (1 - k))) if x > 0.01} or {"hips": 1}
    return w


def skirt(c, y, length, o, flare, color, panels, most=1.0, blotch=0.5, ragged=0.0, rnd=None):
    """Cloth or hide hanging from the belt in panels, split so the legs can move."""
    for k in range(panels):
        a0, wide = k / panels * math.tau + math.pi / panels, math.tau / panels
        cut = (rnd or random).uniform(0, 9) if ragged else 0
        L = length * (rnd.uniform(0.85, 1.1) if ragged else 1)

        def f(u, v):
            a = a0 + (0.5 - u) * wide * 1.06
            p = ring(y, a, o + (0.004 if k % 2 else 0))
            out = G(math.sin(a), 0, math.cos(a))
            fold = (0.010 * math.sin(u * 9 + k * 2) + 0.004 * math.sin(u * 17 + k)) * v
            return p + out * (flare * v + fold) - UP * L * v * (1 - ragged * abs(math.sin(u * 8 + cut)))
        middle = G(math.sin(a0), 0, math.cos(a0))
        cloth_shell(c, f, 8, 7, (lambda u, v, p: shade(color(u, v), 1 + blotch * noise.noise(p * 14))) if callable(color) else color, shade(color(0.5, 0.5) if callable(color) else color, 0.55), 0.006, swing(y - 0.02, y - 0.22, most), middle)


def coat(p, n):
    c = mix(FLANK, BACK, min(1, max(0, 0.25 + 0.4 * n.z + 1.1 * noise.noise(p * 9))))
    return shade(c, 0.95 + 0.6 * noise.noise(p * 26))


def fur(c, P, N, W, count, length, rnd, flow=(0, -1, 0), lift=0.14, color=coat, thick=0.062):
    """Locks lying along `flow`, tied like the skin they grow from."""
    for i in rnd.sample(range(len(P)), min(count, len(P))):
        p, n = P[i], N[i]
        d = G(*flow) if not callable(flow) else flow(p)
        d = d - n * d.dot(n)
        if d.length < 0.15:
            continue
        L, q = length * rnd.uniform(0.75, 1.3), shade(color(p, n), rnd.uniform(0.6, 1.35))
        lock(c, p - n * 0.006, n, (d.normalized() + n * lift).normalized(), L, 0.0036 * thick / 0.062 + thick * length, shade(q, 0.50), shade(mix(q, PALE, 0.22), 1.35), lambda _, k=W[i]: k, rnd, 3 if length > 0.1 else 2)


# --------------------------------------------------------------------------
# The person

# The head from chin to crown, at life size: height, half width, depth in front, depth behind
PROFILE = [
    (1.627, 0.012, 0.058, -0.030), (1.631, 0.027, 0.074, 0.000), (1.640, 0.039, 0.081, 0.030), (1.655, 0.050, 0.083, 0.038),
    (1.677, 0.058, 0.084, 0.058), (1.700, 0.064, 0.084, 0.080), (1.720, 0.068, 0.083, 0.095), (1.742, 0.070, 0.081, 0.100),
    (1.765, 0.072, 0.083, 0.102), (1.790, 0.073, 0.082, 0.101), (1.815, 0.067, 0.071, 0.092), (1.835, 0.052, 0.052, 0.071),
    (1.847, 0.030, 0.029, 0.041), (1.852, 0.002, 0.002, 0.002),
]
EYE = (0.0315, 1.7425, 0.0600)


@dataclass
class Looks:
    """What tells one face from another. As it stands, the hero."""
    skin: tuple = SKIN
    flush: tuple = FLUSH
    stubble: tuple | None = STUBBLE
    hair: tuple = HAIR
    iris: tuple = (0.070, 0.075, 0.050)
    scar: bool = True
    seed: int = 9
    neck: float = 1.0
    jaw: float = 1.0  # width of the face from the cheekbones down
    brow: float = 1.0  # how far each stands out
    nose: float = 1.0
    slim: float = 1.0  # width of the nose
    lips: float = 1.0
    chin: float = 1.0
    hollows: float = 1.0
    cheeks: float = 0.0  # roundness below the cheekbones
    lines: float = 0.0  # age around the eyes and mouth
    lids: float = 1.0  # how dark it is around the eyes
    mouth: float = 1.0  # its width
    brows: int = 90  # hairs in each
    square: float = 1.0  # how much of the hero's broad jaw there is, in a fine face
    fine: bool = False  # sculpted lips, nose and eyelids, for a face seen close up: see `fine_features`

    def __post_init__(self):
        self.skin, self.flush, self.hair, self.iris = of("skin", self.skin), of("skin", self.flush), of("hair", self.hair), of("gloss", self.iris)

    @property
    def grid(self):
        """Columns and rows in the head."""
        return (84, 84) if self.fine else (60, 58)


HERO = Looks(fine=True, brows=210, stubble=(0.078, 0.058, 0.047), iris=(0.150, 0.088, 0.020))


def along(y, k):
    """A smooth curve through one column of the profile."""
    P = PROFILE
    i = max(0, min(len(P) - 2, next((n for n in range(len(P) - 1) if y <= P[n + 1][0]), len(P) - 2)))
    slope = lambda n: (P[min(n + 1, len(P) - 1)][k] - P[max(n - 1, 0)][k]) / (P[min(n + 1, len(P) - 1)][0] - P[max(n - 1, 0)][0])
    d = P[i + 1][0] - P[i][0]
    t = min(1, max(0, (y - P[i][0]) / d))
    return ((2 * t ** 3 - 3 * t * t + 1) * P[i][k] + (t ** 3 - 2 * t * t + t) * d * slope(i)
            + (3 * t * t - 2 * t ** 3) * P[i + 1][k] + (t ** 3 - t * t) * d * slope(i + 1))


def crease(x, y):
    """From the nose to the corner of the mouth, 1 at its deepest."""
    return math.exp(-((abs(x) - 0.020 - (1.702 - y) * 0.42) / 0.0055) ** 2 - ((y - 1.688) / 0.014) ** 4)


def curve(P, y):
    """A smooth curve through (y, value) pairs in rising order, level beyond both ends."""
    if y <= P[0][0] or y >= P[-1][0]:
        return P[0][1] if y <= P[0][0] else P[-1][1]
    i = next(n for n in range(len(P) - 1) if y <= P[n + 1][0])
    slope = lambda n: 0 if n in (0, len(P) - 1) else (P[n + 1][1] - P[n - 1][1]) / (P[n + 1][0] - P[n - 1][0])
    d = P[i + 1][0] - P[i][0]
    t = (y - P[i][0]) / d
    return ((2 * t ** 3 - 3 * t * t + 1) * P[i][1] + (t ** 3 - 2 * t * t + t) * d * slope(i)
            + (3 * t * t - 2 * t ** 3) * P[i + 1][1] + (t ** 3 - t * t) * d * slope(i + 1))


# The nose from below: how far it stands out at each height, and how wide it is. Its place, and that of the mouth
# and eyelids, were checked against the MakeHuman project's base head.
NOSE_OUT = [(1.6850, 0.0), (1.6890, 0.0040), (1.6930, 0.0130), (1.6975, 0.0204), (1.7025, 0.0216), (1.7110, 0.0190), (1.7210, 0.0156), (1.7290, 0.0126), (1.7370, 0.0082), (1.7450, 0.0048), (1.7550, 0.0024), (1.7700, 0.0)]
NOSE_WIDE = [(1.6880, 0.0100), (1.7010, 0.0096), (1.7120, 0.0072), (1.7250, 0.0074), (1.7420, 0.0064), (1.7650, 0.0110)]
MOUTH = 0.0256  # half its width


def lips(x, y):
    """Where a point is on the lips: 0 at the line between them to 1 at the edge, below zero for the lower. And how full they are there."""
    t = min(1, abs(x) / MOUTH)
    middle = 1.6732 - 0.0006 * math.exp(-(x / 0.0050) ** 2) + 0.0005 * math.exp(-((abs(x) - 0.010) / 0.006) ** 2) - 0.0020 * t ** 3
    full = (1 - t * t) ** 0.65
    top = 0.0047 * full - 0.0007 * math.exp(-(x / 0.0034) ** 2) + 0.00005
    low = 0.0068 * (1 - t * t) ** 0.8 + 0.00005
    d = y - middle
    return d, d / (top if d > 0 else low), full


def furrows(side, y):
    """Lines across the forehead, 1 at their deepest."""
    return math.exp(-(side / 0.036) ** 4) * sum(k * math.exp(-((y - at - 0.0016 * math.cos(side * 90)) / 0.0016) ** 2) for at, k in ((1.7790, 1.0), (1.7890, 0.7)))


def crow(side, y):
    """Lines out from the corner of the eye, 1 at their deepest."""
    return max((math.exp(-((y - 1.7425 - (side - 0.0460) * lean) / 0.0009) ** 2 - ((side - 0.0545) / 0.0050) ** 4) for lean in (0.75, 0.10, -0.60)))


def build(y):
    """What the hero's face is wider by at a height: broad at the jaw and lean above it."""
    g = lambda at, wide: math.exp(-((y - at) / wide) ** 2)
    return 0.0066 * g(1.6460, 0.0140) + 0.0010 * g(1.7220, 0.0090) - 0.0022 * g(1.6900, 0.0130) - 0.0024 * g(1.7850, 0.0220)


def fine_features(x, y, who):
    """`features` for a fine face."""
    side = abs(x)
    g = lambda cx, cy, sx, sy: math.exp(-((side - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)
    d, at, full = lips(x, y)
    lip = 0
    if abs(at) < 1.0:
        k = abs(at)
        lip = (0.0022 if d > 0 else 0.0036) * full ** 0.8 * math.sin(math.pi * (0.16 + 0.84 * k ** 0.8)) ** 1.1
    inside = 1 / (1 + math.exp((side - MOUTH) / 0.0012))
    return (
        who.nose * curve(NOSE_OUT, y) * math.exp(-abs(x / curve(NOSE_WIDE, y) / who.slim) ** 2.3)
        + 0.0082 * g(0.0130, 1.6970, 0.0052, 0.0058)  # wings of the nose
        - 0.0022 * g(0.0208, 1.6985, 0.0030, 0.0060)  # and the crease round them
        - 0.0046 * g(0.0066, 1.6915, 0.0036, 0.0022)  # nostrils
        + 0.0036 * g(0.0000, 1.6740, 0.0270, 0.0170)  # the teeth behind it all
        - 0.0014 * g(0.0000, 1.6838, 0.0026, 0.0045) + 0.0006 * g(0.0050, 1.6835, 0.0020, 0.0045)  # from the nose to the lip
        + lip
        - 0.0030 * inside * math.exp(-(d / 0.0011) ** 2)  # between the lips
        - 0.0024 * g(MOUTH + 0.0015, 1.6725, 0.0040, 0.0050)  # corners
        - 0.0040 * g(0.0000, 1.6605, 0.0160, 0.0042)  # under the lower one
        + 0.0078 * who.chin * g(0.0000, 1.6430, 0.0195, 0.0100)  # chin
        - 0.0011 * g(0.0000, 1.6410, 0.0028, 0.0060)
        - 0.0065 * g(0.0290, 1.7440, 0.0190, 0.0110)  # sockets
        - 0.0030 * g(0.0150, 1.7450, 0.0060, 0.0090)  # deepest beside the nose
        + 0.0074 * who.brow * g(0.0280, 1.7600, 0.0240, 0.0062)  # brow
        - 0.0012 * g(0.0055, 1.7600, 0.0018, 0.0060)  # the two lines of a frown
        + 0.0060 * g(0.0500, 1.7220, 0.0155, 0.0105)  # cheekbones
        - 0.0048 * who.hollows * g(0.0460, 1.6910, 0.0140, 0.0170)  # hollows below them
        - 0.0030 * g(0.0600, 1.7780, 0.0110, 0.0150)  # temples
        - 0.0024 * (1 + 0.5 * who.lines) * crease(max(0, side - 0.0030), y + 0.0050)
        - 0.0007 * (1 + who.lines) * furrows(side, y)
        - 0.0012 * who.lines * g(0.0300, 1.7265, 0.0130, 0.0016)  # bags under the eyes
        - 0.0008 * who.lines * crow(side, y)
    )


def features(x, y, who=HERO):
    """How far the face stands out from the plain head at a point, in meters."""
    if who.fine:
        return fine_features(x, y, who)
    x = abs(x)
    g = lambda cx, cy, sx, sy: math.exp(-((x - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)
    ease = lambda a, b, t: (k := min(1, max(0, (t - a) / (b - a)))) * k * (3 - 2 * k)
    bridge = ease(1.770, 1.713, y) * ease(1.694, 1.709, y)
    nose = who.nose * (0.004 + 0.019 * bridge) * bridge ** 0.5 * math.exp(-(x / (0.0075 + 0.0045 * bridge) / who.slim) ** 2) if bridge > 0 else 0
    return (
        nose
        + 0.0060 * who.nose * g(0.0125 * who.slim, 1.7055, 0.0055, 0.0055)  # nostrils
        - 0.0110 * g(0.0310, 1.7430, 0.0170, 0.0105)  # sockets
        + 0.0035 * who.brow * g(0.0270, 1.7630, 0.0220, 0.0060)  # brow
        + 0.0040 * g(0.0460, 1.7190, 0.0150, 0.0120)  # cheekbones
        - 0.0030 * who.hollows * g(0.0420, 1.6880, 0.0130, 0.0150)  # hollows below them
        + 0.0042 * who.lips * g(0.0000, 1.6815, 0.0190 * who.mouth, 0.0050)  # lips
        + 0.0046 * who.lips * g(0.0000, 1.6715, 0.0160 * who.mouth, 0.0048)
        - 0.0036 * g(0.0000, 1.6765, 0.0220, 0.0017)
        - 0.0040 * g(0.0000, 1.6620, 0.0200, 0.0045)
        + 0.0060 * who.chin * g(0.0000, 1.6460, 0.0150, 0.0100)  # chin
        + 0.0070 * who.cheeks * g(0.0400, 1.6900, 0.0200, 0.0200)
        - 0.0016 * who.lines * crease(x, y)
    )


def head_point(a, y, who=HERO):
    """A point on the head: angle a (0 is the nose, + the left) and height y, at life size."""
    w = along(y, 1) * (1 + (who.jaw - 1) * min(1, max(0, (1.735 - y) / 0.050)))
    if who.fine:
        w += who.square * build(y)
    sx, cz = math.sin(a), math.cos(a)
    n = 2 / 2.25
    x = math.copysign(abs(sx) ** n, sx) * w
    z = math.copysign(abs(cz) ** n, cz) * (along(y, 2) if cz > 0 else along(y, 3))
    if cz > 0:
        z += features(x, y, who) * min(1, cz * 2.2)
    return x, y, z


def skin_at(x, y, who=HERO):
    """The point of the face straight behind x and y."""
    w = along(y, 1) * (1 + (who.jaw - 1) * min(1, max(0, (1.735 - y) / 0.050)))
    if who.fine:
        w += who.square * build(y)
    return head_point(math.copysign(math.asin(min(1, (abs(x) / w) ** (2.25 / 2))), x), y, who)


def skin_normal(x, y, who=HERO):
    """Which way the face looks there."""
    e = 0.0010
    return G(skin_at(x - e, y, who)[2] - skin_at(x + e, y, who)[2], skin_at(x, y - e, who)[2] - skin_at(x, y + e, who)[2], 2 * e).normalized()


def fine_color(x, y, z, who):
    """The skin, lips and stubble of a fine face."""
    SKIN, FLUSH = who.skin, who.flush
    side = abs(x)
    g = lambda cx, cy, sx, sy: math.exp(-((side - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)
    q = shade(SKIN, 1 + 0.10 * noise.noise(V((x * 30, y * 30, z * 30))) + 0.05 * noise.noise(V((x * 140, y * 140, z * 140))))
    if z < 0.02:
        lip = 0
    else:
        q = mix(q, FLUSH, 0.20 * g(0.044, 1.712, 0.016, 0.013) + 0.26 * g(0, 1.700, 0.016, 0.008) + 0.10 * g(0.030, 1.732, 0.014, 0.004))
        q = shade(q, 1 - 0.16 * g(0.026, 1.745, 0.016, 0.010))
        d, at, full = lips(x, y)
        edge = min(1, max(0, (1.06 - abs(at)) / 0.16)) if side < MOUTH else 0
        lip = edge * min(1, full * 1.6)
        q = mix(q, of("skin", (0.200, 0.092, 0.068) if d > 0 else (0.250, 0.128, 0.094)), 0.55 * lip)
        q = shade(q, 1 - 0.72 * math.exp(-(d / 0.0010) ** 2) / (1 + math.exp((side - MOUTH) / 0.0010)))
        q = shade(q, 1 - 0.75 * g(0.0068, 1.6912, 0.0034, 0.0017))
        q = shade(q, 1 - 0.24 * crease(max(0, side - 0.0030), y + 0.0050))
        q = shade(q, 1 - who.lines * (0.16 * crow(side, y) + 0.16 * g(0.0300, 1.7265, 0.0130, 0.0018)))
        q = shade(q, 1 - 0.13 * (1 + who.lines) * furrows(side, y) - 0.20 * g(0.0055, 1.7600, 0.0016, 0.0055))
        q = shade(q, 1 - 0.07 * g(0.0450, 1.6930, 0.0150, 0.0160))
    cheek = 1.683 - 0.008 * max(0, 1 - side / 0.05) + 0.6 * max(0, 0.02 - z) * (side > 0.05)
    beard = min(1, max(0, (cheek + 0.012 - y) / 0.024)) * (z > -0.02)
    lip_hair = math.exp(-(x / 0.024) ** 4 - ((y - 1.6835) / 0.0045) ** 2) * (1 - 0.5 * math.exp(-(x / 0.003) ** 2))
    patchy = 0.86 + 0.35 * noise.noise(V((x * 90, y * 90, z * 90)))
    return mix(q, who.stubble, (1 - lip) * min(0.92, patchy * max(0.88 * beard, 0.84 * lip_hair)))


BALL = 0.0136
SHUT = 0.50  # how far a lid turns to close, in radians: also in src/client/scene/hero.ts
# Around the eye, from its middle: the opening between the lids, and where they have become the rest of the face
OPENING, AROUND = (0.0131, 0.0029, 0.0031), (0.0215, 0.0130, 0.0125)


def split(side, d, z, y, upper):
    """The jaw's share and the brow's. The lips part at the line between them, and are held together at the corners."""
    ease = lambda t: (k := min(1, max(0, t))) * k * (3 - 2 * k)
    held = min(1, side / MOUTH) ** 4
    reach = 0.0030 + 0.0120 * held + 0.5 * max(0, side - MOUTH)
    near = 0.5 * held * (1 - ease(abs(d) / reach))
    jaw = (near if upper else 1 - near) * ease((z + 0.030) / 0.040)
    brow = math.exp(-((side - 0.030) / 0.024) ** 4 - ((y - 1.7580) / 0.0130) ** 2) * (z > 0.02)
    return jaw, brow


def moves(p, upper=None):
    """Which bones carry a point on the hero's face: for `Creature.tie`."""
    x, y, z = p.x / 1.1, 1.61 + (p.z - 1.61) / 1.1, -p.y / 1.1
    d = lips(x, y)[0]
    jaw, brow = split(abs(x), d, z, y, d > 0 if upper is None else upper)
    w = {"jaw": jaw, "brow_l" if x > 0 else "brow_r": brow}
    w = {k: q for k, q in w.items() if q > 0.004}
    return {**w, "head": 1 - sum(w.values())}


def eye_dent(x, y):
    """How far the head draws back behind the eyelids and lips, which are made on their own."""
    dx, dy = (abs(x) - EYE[0]) / AROUND[0], (y - EYE[1]) / (AROUND[1] if y > EYE[1] else AROUND[2])
    _, at, full = lips(x, y)
    mouth = 0.0130 * min(1, max(0, (0.92 - abs(at)) / 0.3)) * min(1, full * 2) if abs(x) < MOUTH else 0
    return mouth + 0.016 * min(1, max(0, (0.90 - math.hypot(dx, dy)) / 0.25))


def fine_lips(c, who):
    """Made on their own, so that their edges are clean lines and the mouth can open. Teeth stand behind them."""
    across, w = 36, 37
    for upper, rows in ((False, (-1.25, -1.0, -0.88, -0.65, -0.40, -0.20, -0.07, 0.0)), (True, (0.0, 0.09, 0.28, 0.55, 0.82, 1.0, 1.30))):
        P, C, N = [], [], []
        sign = 1 if upper else -1
        inside = [(0.0008, 0.0030), (0.0016, 0.0090)]  # each lip turns in behind the line between them: how far from it, and how deep
        rows = [(v, None) for v in rows]
        rows = [(0.0, i) for i in reversed(inside)] + rows if upper else rows + [(0.0, i) for i in inside]
        for v, turned in rows:
            for k in range(across + 1):
                x = MOUTH * math.sin((k / across - 0.5) * math.pi) * 0.995
                d0, at0, _ = lips(x, 1.6732 + 0.004 * sign)
                y = 1.6732 + 0.004 * sign - d0 + v * abs(d0 / at0)
                px, py, pz = skin_at(x, y, who)
                q = fine_color(px, py, pz, who)
                if turned:
                    open_ = 1 - (x / MOUTH) ** 2
                    py, pz, q = py + sign * turned[0] * open_, pz - turned[1] * open_, of("skin", (0.090, 0.030, 0.024))
                P.append(G(*headed((px, py, pz + 0.0003))))
                C.append(q)
                N.append(skin_normal(x, y, who))
        c.b.add(P, C, N, [(j * w + k, j * w + k + 1, (j + 1) * w + k + 1, (j + 1) * w + k) for j in range(len(rows) - 1) for k in range(across)])
        c.tie(lambda p, upper=upper: moves(p, upper))
    for bone, top, bottom, back in (("head", 1.6785, 1.6712, 0.0068), ("jaw", 1.6712, 1.6645, 0.0085)):
        P, C, N = [], [], []
        for y in (top, (top + bottom) / 2, bottom):
            for k in range(49):
                x = (k / 48 - 0.5) * 0.038
                z = 0.0845 - 9 * x * x - back + 0.0030
                P.append(G(*headed((x, y, z))))
                C.append(of("gloss", shade((0.270, 0.235, 0.170), 0.45 if k % 6 == 0 else 1.0)))
                N.append(G(18 * x, 0, 1).normalized())
        c.b.add(P, C, N, [(j * 49 + k, j * 49 + k + 1, (j + 1) * 49 + k + 1, (j + 1) * 49 + k) for j in range(2) for k in range(48)])
        c.tie(bone)


def fine_ear(c, s, who):
    """Rim, inner fold, hollow, the flap before it, and a lobe."""
    around, rings = 32, 12

    def spot(r, a):
        f, h = math.cos(a), math.sin(a)  # forward and up
        f *= 0.0150 if f > 0 else 0.0185
        h *= 0.0300 if h > 0 else 0.0290
        f *= 1 - 0.28 * max(0, -h / 0.029) ** 1.5
        lobe = min(1, max(0, (-h * r - 0.012) / 0.010))
        front = min(1, max(0, f / 0.015)) ** 2
        g = lambda at, wide: math.exp(-((r - at) / wide) ** 2)
        out = 0.0034 * g(0.93, 0.085) * (1 - lobe) * (1 - 0.8 * front) - 0.0022 * g(0.76, 0.09) * (1 - lobe) * (1 - front)
        out += 0.0024 * g(0.57, 0.10) * (1 - lobe) * (1 - front) - 0.0085 * max(0, 1 - (r / 0.50) ** 2) + 0.0010 * lobe
        f, h = f * r, h * r
        out += 0.0050 * math.exp(-((f - 0.0095) / 0.0038) ** 2 - ((h + 0.0030) / 0.0055) ** 2)
        return f - 0.18 * h, h, out + 0.0035 + 0.42 * (0.0150 - f)

    def place(f, h, out):
        return G(*headed((s * (0.0665 + out), 1.7215 + h, -0.0120 + f)))
    P, C = [], []
    for j in range(rings + 3):
        r = min(1, (j / rings) ** 0.85)
        for k in range(around):
            f, h, out = spot(r, k / around * math.tau)
            if j > rings:  # round the back, and into the head
                f, h, out = f * (0.99, 0.72)[j - rings - 1], h * (0.99, 0.80)[j - rings - 1], out - (0.0030, 0.0200)[j - rings - 1]
            P.append(place(f, h, out))
            q = mix(who.skin, who.flush, 0.22 + 0.15 * (r > 0.85))
            C.append(shade(q, 0.55 + 0.45 * min(1, r / 0.55) ** 1.5 if j <= rings else 0.75))
    F = [(j * around + k, j * around + (k + 1) % around, (j + 1) * around + (k + 1) % around, (j + 1) * around + k) for j in range(rings + 2) for k in range(around)]
    N = [V((0, 0, 0)) for _ in P]
    for q in F:
        n = (P[q[2]] - P[q[0]]).cross(P[q[3]] - P[q[1]]) * s
        for i in q:
            N[i] += n
    if sum(n.x * s for n in N[:around * rings]) < 0:
        N = [-n for n in N]
    middle = sum((N[k].normalized() for k in range(around)), V((0, 0, 0)))
    N[:around] = [middle] * around
    c.b.add(P, C, N, F)
    c.tie("head")


def fine_eye(c, s, who):
    """An eyeball with a proper iris, and lids that close round it and run out into the skin."""
    (ex, ey, ez), iris = EYE, who.iris
    at = lambda dx, dy, z: G(*headed((s * (ex + dx), ey + dy, z)))
    white, dark, lash = of("gloss", (0.300, 0.275, 0.245)), of("gloss", (0.006, 0.005, 0.005)), of("hair", (0.016, 0.011, 0.009))
    mid = at(0, 0, ez)
    eye, lid_bone = ("eye_l", "lid_l") if s > 0 else ("eye_r", "lid_r")
    c.lump(headed((s * ex, ey, ez)), (BALL * 1.1,) * 3, lambda p, n: mix(white, of("gloss", (0.30, 0.13, 0.10)), min(0.6, max(0, (abs(p.x - mid.x) - 0.0085) / 0.006))), eye, 14, 22)
    P, C, F, turn = [at(0, 0, ez + BALL + 0.0009)], [dark], [], 24
    for r, tone in ((0.0022, dark), (0.0024, shade(iris, 0.7)), (0.0036, shade(iris, 2.1)), (0.0048, shade(iris, 1.5)), (0.0055, shade(iris, 0.45)), (0.0059, shade(iris, 0.35))):
        for k in range(turn):
            a = k / turn * math.tau
            P.append(at(math.cos(a) * r, math.sin(a) * r, ez + math.sqrt(BALL ** 2 - r * r) + 0.0004 + 0.0005 * (1 - (r / 0.0062) ** 4)))
            C.append(shade(tone, 1 + 0.35 * noise.noise(V((math.cos(a) * 5, math.sin(a) * 5, s)))))
    F += [(0, k + 1, (k + 1) % turn + 1) for k in range(turn)]
    F += [(j * turn + k + 1, (j + 1) * turn + k + 1, (j + 1) * turn + (k + 1) % turn + 1, j * turn + (k + 1) % turn + 1) for j in range(5) for k in range(turn)]
    c.b.add(P, C, [p - mid for p in P], F)
    c.tie(eye)

    def opening(a):
        t, up = math.cos(a), math.sin(a)
        w, high, low = OPENING
        lean = 0.0009 * t
        return t * w, (high * (1 - t * t) ** 0.62 * (1 - 0.12 * t) if up > 0 else -low * (1 - t * t) ** 0.72 * (1 + 0.15 * t)) + lean

    def ball(dx, dy, over):
        return ez + math.sqrt(max(0.00001, (BALL + over) ** 2 - dx * dx - dy * dy))

    def follows(a):
        """How much of the lid's turn its edge takes here, to come down just onto the lower lid when it is SHUT."""
        x, y = opening(a)
        fall = (ball(x, y, 0.0018) - ez) * math.sin(SHUT) + y * (1 - math.cos(SHUT))
        return min(1, max(0, (y - opening(-a)[1] + 0.0004 * math.sin(a)) / fall)) if math.sin(a) > 0 else 0

    around, rows = 40, 11
    P, C, N, W = [], [], [], []
    for j in range(-1, rows + 1):
        v = max(0, j) / rows
        for k in range(around):
            a = k / around * math.tau
            up = math.sin(a)
            ix, iy = opening(a)
            ox, oy = math.cos(a) * AROUND[0], up * (AROUND[1] if up > 0 else AROUND[2])
            x, y = ix + (ox - ix) * v, iy + (oy - iy) * v
            skin = skin_at(ex + x, ey + y, who)[2] + 0.0004
            lid = ball(x, y, 0.0018 + 0.0011 * math.exp(-((v - 0.36) / 0.16) ** 2) if j >= 0 else -0.0002)
            if j <= 0:
                z = lid
            else:
                blend = 0.0040 * (1 - v)  # the higher of the two, with the join between them eased
                h = min(1, max(0, 0.5 + 0.5 * (lid - skin) / blend)) if blend > 1e-6 else 0
                z = skin + (lid - skin) * h + blend * h * (1 - h)
                near = max(0, 1 - v / 0.2)
                z = z + (lid - z) * near
                # At the corners it runs straight out into the skin, with no ball under it to show
                run = min(1, v / 0.7)
                z += (skin + (ball(ix, iy, 0.0018) - skin) * (1 - run * run * (3 - 2 * run)) - z) * abs(math.cos(a)) ** 4
                fold = max(0, up) ** 1.6
                z += fold * (-0.0013 * math.exp(-((v - 0.46) / 0.09) ** 2) + 0.0008 * math.exp(-((v - 0.64) / 0.11) ** 2)) * min(1, (1 - v) * 4)
            q = fine_color(s * (ex + x), ey + y, z, who)
            if up > 0:
                q = shade(q, 1 - 0.26 * up ** 1.6 * math.exp(-((v - 0.46) / 0.08) ** 2))
            rim = math.exp(-(v / 0.09) ** 2)
            q = mix(q, who.flush, 0.45 * rim)
            q = shade(q, 1 - (0.72 if up > 0 else 0.30) * rim * abs(up) ** 0.4)
            P.append(at(x, y, z))
            C.append(q)
            far = min(1, max(0, (v - 0.28) / 0.50))
            w = follows(a) * (1 - far * far * (3 - 2 * far))
            W.append({**{b: q * (1 - w) for b, q in moves(P[-1]).items()}, lid_bone: w})
    at_ = lambda j, k: P[(j + 1) * around + k % around]
    for j in range(-1, rows + 1):
        for k in range(around):
            n = (at_(j, k + 1) - at_(j, k - 1)).cross(at_(min(rows, j + 1), k) - at_(max(-1, j - 1), k))
            n = n.normalized() * -s
            if j > rows - 3:  # the last of it is lit as the skin beside it is
                a = k / around * math.tau
                flat = skin_normal(s * (ex + math.cos(a) * AROUND[0]), ey + math.sin(a) * (AROUND[1] if math.sin(a) > 0 else AROUND[2]), who)
                n = n.lerp(flat, (1 / 3, 2 / 3, 1)[j - rows + 2])
            N.append(n)
    # A skirt behind the edge, so that no gap shows where the head under it has begun to draw back
    P += [p - G(0, 0, 0.004) for p in P[-around:]]
    C += C[-around:]
    N += N[-around:]
    W += W[-around:]
    c.b.add(P, C, N, [(j * around + k, j * around + (k + 1) % around, (j + 1) * around + (k + 1) % around, (j + 1) * around + k) for j in range(rows + 2) for k in range(around)])
    c.weights += W
    # Upper lashes: one dark fringe, longest toward the outside
    P, N = [], []
    for k in range(17):
        a = math.pi * (0.84 - 0.80 * k / 16)
        x, y = opening(a)
        z = ball(x, y, 0.0019)
        thin = math.sin(math.pi * (0.04 + 0.92 * (k / 16) ** 1.3)) ** 0.6
        P += [at(x, y + 0.0005 * thin, z), at(x + 0.0006 * k / 16, y - 0.0002 * thin, z + (0.0008 + 0.0012 * k / 16) * thin)]
        N += [G(0, 0.6, 1)] * 2
        c.weights += [{lid_bone: follows(a), "head": 1 - follows(a)}] * 2
    c.b.add(P, [lash] * len(P), N, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(16)])


def fine_brow(c, s, rnd, who):
    """Fine hairs that rise from the nose and lie down along the bone."""
    for _ in range(who.brows):
        t = rnd.random() ** 0.9
        thick = 0.0033 * min(1, 0.55 + t * 2) * (1 - 0.75 * max(0, t - 0.45) / 0.55)
        x = 0.0125 + 0.0370 * t
        y = 1.7535 + 0.0066 * math.sin(min(1, t * 1.10) * 1.75) - 0.0040 * max(0, t - 0.62) / 0.38 + rnd.uniform(-1, 1) * thick
        rise = 1.0 - 1.35 * min(1, t * 1.5)
        L = rnd.uniform(0.0050, 0.0080)
        d = (L * math.cos(rise * 0.9), L * math.sin(rise * 0.9) * 0.8)
        w = 0.00045
        spot = lambda dx, dy, out: G(*headed((lambda p: (s * p[0], p[1], p[2] + out))(skin_at(x + dx, y + dy, who))))
        n = G(s * 0.35, 0.15, 1)
        q = shade(who.hair, rnd.uniform(0.7, 1.5))
        c.b.add([spot(-d[1] / L * w, d[0] / L * w, 0.0003), spot(d[1] / L * w, -d[0] / L * w, 0.0003), spot(d[0] * 0.6 + d[1] / L * w, d[1] * 0.6 - d[0] / L * w, 0.0012), spot(d[0] * 0.6 - d[1] / L * w, d[1] * 0.6 + d[0] / L * w, 0.0012), spot(d[0], d[1], 0.0008)], [q] * 5, [n] * 5, [(0, 1, 2, 3), (3, 2, 4)])
    c.tie(moves)


def rows_for(n):
    """Heights from the crown to the chin, closest together over the eyes, nose and mouth."""
    crowd = lambda y: 1 + 1.3 * math.exp(-((y - 1.743) / 0.016) ** 2) + 1.6 * math.exp(-((y - 1.699) / 0.013) ** 2) + 1.6 * math.exp(-((y - 1.673) / 0.012) ** 2)
    Y = [1.852 - 0.225 * k / 2000 for k in range(2001)]
    total = [0.0]
    for y in Y[1:]:
        total.append(total[-1] + crowd(y))
    out, i = [], 0
    for k in range(n + 1):
        while i < 2000 and total[i] < total[-1] * k / n:
            i += 1
        out.append(Y[i])
    return out


def ear(c, s, skin):
    """A rim, a lobe and the hollow inside."""
    rim = [(0.0700, 1.733, 0.004), (0.0775, 1.747, 0.000), (0.0830, 1.752, -0.010), (0.0850, 1.742, -0.021), (0.0820, 1.724, -0.019), (0.0755, 1.710, -0.009), (0.0700, 1.708, 0.000)]
    c.b.tube([G(*headed((s * x, y, z))) for x, y, z in rim], [0.0030, 0.0038, 0.0040, 0.0040, 0.0042, 0.0052, 0.0030], 7, shade(skin, 0.95))
    c.tie("head")
    c.lump(headed((s * 0.0755, 1.729, -0.009)), (0.0055, 0.0200, 0.0125), shade(skin, 0.62), "head", 6, 10)


def face(who=HERO, c=None):
    """Sculpted from contours rather than fused lumps, so the features stay crisp."""
    c = c or piece("face")
    SKIN, FLUSH, HAIR, iris = who.skin, who.flush, who.hair, who.iris

    def color(x, y, z):
        if who.fine:
            return fine_color(x, y, z, who)
        q = shade(SKIN, 1 + 0.10 * noise.noise(V((x * 30, y * 30, z * 30))))
        g = lambda cx, cy, sx, sy: math.exp(-((abs(x) - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)
        if z > 0.02:
            q = mix(q, FLUSH, 0.16 * g(0.044, 1.710, 0.016, 0.014) + 0.20 * g(0, 1.711, 0.012, 0.010))
            q = shade(q, 1 - 0.38 * who.lids * g(0.031, 1.744, 0.017, 0.010))
            lip = min(1, g(0, 1.6765, 0.0230 * who.mouth, 0.0085) * 1.5) * (abs(x) < 0.027 * who.mouth)
            q = mix(q, shade(FLUSH, 0.85), 0.6 * lip)
            q = shade(q, 1 - 0.65 * g(0, 1.6765, 0.0230 * who.mouth, 0.0020))
            if who.lines:
                q = shade(q, 1 - 0.30 * who.lines * crease(x, y))
                q = shade(q, 1 - 0.25 * who.lines * g(0.031, 1.7285, 0.013, 0.0022))
        else:
            lip = 0
        if not who.stubble:
            return q
        cheek = 1.690 - 0.012 * max(0, 1 - abs(x) / 0.05) + 0.6 * max(0, 0.02 - z) * (abs(x) > 0.05)
        beard = min(1, max(0, (cheek + 0.010 - y) / 0.018)) * (z > -0.02)
        under_nose = math.exp(-(x / 0.026) ** 2 - ((y - 1.6900) / 0.006) ** 2)
        return mix(q, who.stubble, (1 - lip) * max(0.74 * beard, 0.66 * under_nose))

    nu, nv = who.grid
    rows = rows_for(nv) if who.fine else None

    def at(u, v):
        t = (0.5 - u) * 2  # crowd the columns toward the front
        if who.fine:
            return head_point(math.pi * (0.30 * t + 0.70 * abs(t) ** 2.6 * math.copysign(1, t)), rows[round(v * nv)], who)
        a = math.pi * (0.55 * t + 0.45 * t ** 3)
        # and the rows toward the eyes, nose and mouth
        y = 1.852 - 0.225 * (v + 0.16 * math.sin(v * math.tau) / math.tau * 2.4)
        return head_point(a, min(1.852, max(1.627, y)), who)
    s0 = len(c.b.v)
    c.b.sheet(lambda u, v: G(*headed(at(u, v))), nu, nv, SKIN, 0)
    for k in range((nu + 1) * (nv + 1)):
        c.b.c[s0 + k] = color(*at((k % (nu + 1)) / nu, (k // (nu + 1)) / nv))
        if who.fine and -c.b.v[s0 + k].y > 0.02:  # after its normal was worked out, so the edge of this is not seen
            x, y, _ = at((k % (nu + 1)) / nu, (k // (nu + 1)) / nv)
            if abs(x) < 0.86 * MOUTH and abs(lips(x, y)[1]) < 0.8:
                c.b.c[s0 + k] = of("skin", (0.014, 0.005, 0.004))
            c.b.v[s0 + k] = c.b.v[s0 + k] - G(0, 0, eye_dent(x, y))
    c.tie(moves if who.fine else "head")
    neck = [((0, 1.49, -0.022), 0.066), ((0, 1.54, -0.018), 0.060), ((0, 1.60, -0.010), 0.056), ((0, 1.69, -0.006), 0.056)]
    c.b.tube([G(*p) for p, _ in neck], [r * who.neck for _, r in neck], 18, shade(SKIN, 0.88))
    c.tie()

    dark, white = of("gloss", (0.010, 0.008, 0.008)), of("gloss", (0.300, 0.280, 0.250))
    rnd = random.Random(who.seed)
    ex, ey, ez = EYE
    for s in (-1, 1):
        if who.fine:
            fine_eye(c, s, who)
            fine_brow(c, s, rnd, who)
            fine_ear(c, s, who)
            continue
        o = (s * ex, ey, ez)
        ball = lambda d, r: headed((o[0] + d[0] * r, o[1] + d[1] * r, o[2] + d[2] * r))
        look = lambda az, el: (math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el))
        c.lump(headed(o), (0.0136,) * 3, white, "head", 8, 12)
        for r, size, tone in ((0.0103, 0.0060, iris), (0.0116, 0.0031, dark)):
            c.lump(ball(look(0, 0), r), (size, size, 0.0024), tone, "head", 6, 10)
        # Lids: shells over the eyeball, leaving an almond open
        for up in (1, -1):
            def lid(u, v, up=up):
                az = (0.5 - u) * 2.9
                arch = (0.21 if up > 0 else 0.27) * math.cos(az * 1.05) - 0.03 + 0.05 * az * s * up
                el = arch + (1.25 - arch) * v
                return G(*ball(look(az, up * el), 0.0135))
            n0 = len(c.b.v)
            c.b.sheet(lid, 12, 4, lambda u, v: mix(shade(SKIN, 0.30 if up > 0 else 0.55), shade(SKIN, 0.72), min(1, v * 4)), 0)
            for k in range(n0, len(c.b.v)):
                c.b.n[k] = (c.b.v[k] - G(*headed(o))).normalized()
        c.tie("head")
        for k in range(who.brows):  # brows, hair by hair
            t = rnd.random()
            x, y = 0.012 + 0.040 * t, 1.7580 + 0.0075 * math.sin(min(1, t * 1.25) * 2.2) - 0.004 * t + rnd.uniform(-0.0022, 0.0022) * (1.2 - t)
            here = lambda dx, dy: (lambda a: G(*headed(head_point(a, y + dy, who))))(s * math.asin(min(1, ((x + dx) / along(y, 1)) ** (2.25 / 2))))
            p, q = here(0, 0), here(0.0085, 0.0022 - 0.004 * t)
            n = G(s * 0.3, 0.1, 1).normalized()
            w = UP * 0.0016
            c.b.add([p + n * 0.0006 - w, p + n * 0.0006 + w, q + n * 0.0022], [shade(HAIR, 1.1)] * 3, [n] * 3, [(0, 1, 2)])
        ear(c, s, SKIN)
    if who.fine:
        fine_lips(c, who)
    if not who.scar:
        return
    # An old scar through the left brow and down the cheek, laid on the skin as it came out
    skin = BVHTree.FromPolygons(c.b.v[s0:s0 + (nu + 1) * (nv + 1)], [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)])
    for line, wide in (([(0.0330, 1.790), (0.0352, 1.778), (0.0378, 1.764), (0.0382, 1.7615) if who.fine else (0.0388, 1.757)], 0.0017), ([(0.0418, 1.7285) if who.fine else (0.0415, 1.7300), (0.0428, 1.720), (0.0440, 1.708), (0.0452, 1.694), (0.0448, 1.684)], 0.0021)):
        P, N, C = [], [], []
        steps = 6 * (len(line) - 1)
        for k in range(steps + 1):
            i = min(len(line) - 2, k // 6)
            t = k / 6 - i
            x, y = (line[i][j] + (line[i + 1][j] - line[i][j]) * t for j in (0, 1))
            w = wide * math.sin(math.pi * (0.06 + 0.88 * k / steps)) ** 0.7
            for e in (-1, 0, 1):
                p, n = skin.ray_cast(G(*headed((x + e * w, y, 0.3))), G(0, 0, -1))[:2]
                n = n if n.dot(G(0, 0, 1)) > 0 else -n
                P.append(p + n * (0.0009 if e == 0 else 0.0002))
                N.append(n + G(e * 0.35, 0, 0))
                C.append(mix(SKIN, FLUSH, 0.55) if e else shade(mix(SKIN, FLUSH, 0.35), 1.25))
        c.b.add(P, C, N, [(3 * k + e, 3 * k + e + 1, 3 * k + e + 4, 3 * k + e + 3) for k in range(steps) for e in (0, 1)])
    c.tie(moves if who.fine else "head")


def life(p):
    """A place on the head at life size: how `headed` is undone."""
    return p.x / 1.1, 1.61 + (p.z - 1.61) / 1.1, -p.y / 1.1


def face_tree(c, who):
    """The surface of a face, which is the first thing on its piece."""
    return BVHTree.FromPolygons(c.b.v, c.b.f[:who.grid[0] * who.grid[1]])


def combed(c, head, rnd, line, tint, band, counts=(150, 130)):
    """Hair combed back in locks that follow the skull to a tie. `head` is what it must clear, `line` is positive behind the hairline, and `tint` is its color at a place."""
    tone = lambda p, n: shade(tint(p), 0.75 + 0.5 * noise.noise(V((p.x * 60, p.y * 8, p.z * 8))))
    keep = lambda p: min(line(p), p.z - 1.655 - max(0, -p.y) * 0.4)
    skull = [Lump("head", headed((0, 1.762, -0.014)), (0.094, 0.110, 0.120)), Lump("head", headed((0, 1.712, -0.042)), (0.077, 0.077, 0.078))]
    tie, mid = G(*headed((0, 1.738, -0.122))), G(*headed((0, 1.752, -0.012)))

    def short(p, by):
        """How far p has to move out to clear the head, which is squarer than those."""
        hit = head.ray_cast(mid, (p - mid).normalized())[0]
        return max(0, (hit - mid).length + by - (p - mid).length) if hit else 0
    P, N, _ = skin_of(c, skull, 0.0085, 2, 1500, tone, lambda p, n: short(p, 0.004), keep, "head")

    def lay(p, lift):
        n = (p - mid).normalized()
        for _ in range(12):
            p = p - n * (min(q.distance(p) for q in skull) - lift)
        return p + n * short(p, 0.006 + lift), n

    def lock(p, length, wide, high, q):
        """One lock: ridged along the middle, narrow where it grows and where it ends."""
        steps, sway, turn = 8, rnd.uniform(-0.16, 0.16), rnd.uniform(0, 6)
        pts, nrm, col = [], [], []
        for k in range(steps + 1):
            t = k / steps
            p, n = lay(p, -0.003 + high * math.sin(math.pi * min(1, 0.12 + t)) ** 0.7)
            d = tie - p
            left = d.length
            d = (d - n * d.dot(n)).normalized()
            across = d.cross(n).normalized()
            w = across * wide * min(1, 0.45 + 3 * t) * (1 - t ** 3 * 0.92)
            pts += [p - w - n * 0.0015, p - w * 0.45 + n * 0.0008, p + w * 0.45 + n * 0.0008, p + w - n * 0.0015]
            nrm += [n - across * 0.45, n - across * 0.15, n + across * 0.15, n + across * 0.45]
            g = 0.8 + 0.3 * math.sin(math.pi * t)
            col += [shade(q, g * x) for x in (0.72, 1.12, 0.98, 0.72)]
            p = p + (d + across * sway * math.sin(t * 4 + turn)).normalized() * min(length / steps, max(0.0005, left - 0.012))
        c.b.add(pts, col, nrm, [(4 * k + i, 4 * k + i + 1, 4 * k + i + 5, 4 * k + i + 4) for k in range(steps) for i in range(3)])

    grown = [p for p in P if keep(p) > 0.004]
    edge = [p for p in P if 0 <= line(p) < 0.012 and p.z > 1.70]
    for k in range(counts[0]):  # an even coat underneath
        p = rnd.choice(grown)
        lock(p, rnd.uniform(0.07, 0.12), rnd.uniform(0.006, 0.010), 0.004, shade(tint(p), rnd.uniform(0.7, 1.5)))
    edge.sort(key=lambda p: math.atan2(p.x, p.z - 1.70))
    for k in range(counts[1]):  # and longer ones over it, from the hairline all the way back
        p = edge[int((k + rnd.random()) / counts[1] * len(edge))]
        lock(p, rnd.uniform(0.14, 0.24), rnd.uniform(0.0045, 0.0085), rnd.uniform(0.005, 0.009), shade(tint(p), rnd.uniform(0.9, 1.9)))
    c.b.tube([tie + G(0, 0.004, 0.014), tie + G(0, 0.003, 0.006), tie + G(0, -0.002, -0.012), tie + G(0, -0.004, -0.018), tie + G(0, -0.004, -0.019)], [0.017, 0.021, 0.020, 0.015, 0.001], 10, band)
    for k in range(20):  # the tail, gathered at the tie, fuller below it and thin at the end
        a, r = k * 2.4, math.sqrt((k + 0.5) / 20)
        o = lambda w: G(math.cos(a) * r * w, 0, math.sin(a) * r * w)
        end, bend = rnd.uniform(0.115, 0.190), rnd.uniform(-0.006, 0.006)
        path = [tie + o(0.011) + G(0, 0, -0.008), tie + o(0.017) + G(0, -0.010, -0.030), tie + o(0.023) + G(bend, -0.045, -0.042), tie + o(0.022) + G(bend * 2, -end * 0.62, -0.041), tie + o(0.014) + G(bend, -end * 0.86, -0.036), tie + o(0.013) + G(-bend, -end, -0.033)]
        c.b.tube(path, [0.0055, 0.0075, 0.0085, 0.0075, 0.0045, 0.0006], 6, shade(tint(tie), rnd.uniform(0.8, 1.7)))
    c.tie("head")


def hair():
    """The tail his hair is tied back in. The rest of it is part of his head. Hidden under any headgear."""
    c, rnd = piece("hair"), random.Random(3)
    tie = G(0, 1.752, -0.121)  # 3 cm above where `main` lowers it to
    c.b.tube([tie + G(0, 0.004, 0.024), tie + G(0, 0.003, 0.008), tie + G(0, -0.002, -0.010), tie + G(0, -0.004, -0.016), tie + G(0, -0.004, -0.017)], [0.013, 0.0155, 0.015, 0.012, 0.001], 12, LEATHER)
    for k in range(26):  # gathered at the tie, fuller below it and thin at the end
        a, r = k * 2.4, math.sqrt((k + 0.5) / 26)
        o = lambda w: G(math.cos(a) * r * w, 0, math.sin(a) * r * w)
        end, bend = rnd.uniform(0.110, 0.175), rnd.uniform(-0.006, 0.006)
        path = [tie + o(0.009) + G(0, 0, -0.006), tie + o(0.014) + G(0, -0.010, -0.024), tie + o(0.019) + G(bend, -0.040, -0.034), tie + o(0.018) + G(bend * 2, -end * 0.62, -0.032), tie + o(0.012) + G(bend, -end * 0.86, -0.027), tie + o(0.010) + G(-bend, -end, -0.024)]
        c.b.tube(path, [0.0045, 0.0062, 0.0070, 0.0062, 0.0038, 0.0005], 6, shade(HAIR, rnd.uniform(0.8, 1.6)))
    # Loose locks over the top and sides, so it does not end in one smooth line. Each runs back to the tie.
    head, _ = sculpted("hero_face")
    tree = BVHTree.FromPolygons([head.matrix_world @ v.co for v in head.data.vertices], [tuple(p.vertices) for p in head.data.polygons])
    bpy.data.objects.remove(head)
    for k in range(430):
        turn = rnd.uniform(-1.32, 1.32)
        first = 0.074 - 0.050 * min(1, abs(turn) / 0.95) ** 1.5
        start = first - (0 if k % 3 == 0 else rnd.uniform(0, 0.09))
        end, lift, wide, drift = max(-0.108, start - rnd.uniform(0.07, 0.15)), rnd.uniform(0.0008, 0.0042), rnd.uniform(0.0012, 0.0030), rnd.uniform(-0.05, 0.05)
        pts, nrm = [], []
        for i in range(9):
            t = i / 8
            z, a = start + (end - start) * t, turn + drift * t
            hit, n, *_ = tree.ray_cast(G(0, 1.722, z), G(math.sin(a), math.cos(a), 0))
            if hit is None:
                break
            out = G(math.sin(a), math.cos(a), 0)
            side = G(math.cos(a), -math.sin(a), 0) * wide * math.sin(math.pi * (0.06 + 0.92 * t)) ** 0.6
            mid = hit + out * (0.0004 + lift * math.sin(math.pi * t) ** 0.8) + G(0, 0.030, 0)
            n = n if n.dot(out) > 0 else -n
            pts += [mid - side, mid + out * wide * 0.35, mid + side]
            nrm += [(n - side.normalized() * 0.5).normalized(), n, (n + side.normalized() * 0.5).normalized()]
        rows = len(pts) // 3
        if rows > 3:
            c.b.add(pts, [shade(HAIR, rnd.uniform(0.75, 1.9))] * len(pts), nrm, [(3 * i + j, 3 * i + j + 1, 3 * i + j + 4, 3 * i + j + 3) for i in range(rows - 1) for j in (0, 1)])
    c.tie("head")


def fist_parts(side, s):
    """A gloved hand, closed on whatever it holds."""
    hand = f"hand_{side}"
    parts = [Lump(hand, (s * 0.332, 0.893, 0.045), (0.030, 0.050, 0.046)), Capsule(hand, (s * 0.325, 0.955, 0.03), 0.030, (s * 0.33, 0.91, 0.042), 0.032)]
    for k in range(4):
        z = 0.010 + k * 0.0235
        r = 0.0125 - 0.001 * abs(k - 1.5)
        parts += [Capsule(hand, (s * 0.356, 0.880, z), r, (s * 0.355, 0.838, z), r), Capsule(hand, (s * 0.355, 0.838, z), r, (s * 0.318, 0.828, z), r), Capsule(hand, (s * 0.318, 0.828, z), r, (s * 0.310, 0.852, z), r)]
    return parts + [Capsule(hand, (s * 0.312, 0.90, 0.070), 0.016, (s * 0.303, 0.862, 0.088), 0.013), Capsule(hand, (s * 0.303, 0.862, 0.088), 0.013, (s * 0.322, 0.826, 0.092), 0.011)]


def clothes():
    """Linen shirt, wool trousers, tall boots and gloves: always worn. The belt goes with what is over them."""
    c = piece("clothes")

    def color(p, n):
        x, y = abs(p.x), p.z
        if y < 0.47 + 0.02 * noise.noise(p * 9):
            q = mix(LEATHER, OLD_LEATHER, min(1, max(0, 0.3 + noise.noise(p * 13))))
            return mix(q, (0.05, 0.042, 0.032), min(0.8, max(0, (0.20 - y) * 5)))
        if y < 1.06 and x < 0.215:
            return shade(WOOL, 1.0 + 0.6 * noise.noise(p * 8) + (0.3 if y < 0.60 else 0))
        return shade(LINEN, 0.95 + 0.55 * noise.noise(p * 7) + 0.35 * noise.noise(p * 24))

    # The gloves are carved with it, twice the size and well below
    low = 5
    fists = [q for side, s in (("l", 1), ("r", -1)) for q in fist_parts(side, s)]

    def work(clay):
        for s in (-1, 1):
            arm_creases(clay, s)
            clay.groove([(s * 0.165, 1.350, 0.070), (s * 0.135, 1.385, 0.110), (s * 0.110, 1.440, 0.120)], 0.0075, 0.0055)
            clay.groove([(s * 0.165, 1.350, -0.070), (s * 0.120, 1.330, -0.120), (s * 0.075, 1.260, -0.120)], 0.0090, 0.0060)
            # Trousers: pulled at the crotch and under the seat, bunched at the knee and over the boot
            for line, wide, deep in (
                ([(s * 0.020, 0.930, 0.07), (s * 0.070, 0.905, 0.10), (s * 0.140, 0.915, 0.08)], 0.0085, 0.0060), ([(s * 0.030, 0.885, 0.07), (s * 0.080, 0.845, 0.10), (s * 0.145, 0.860, 0.06)], 0.0085, 0.0050),
                ([(s * 0.040, 0.830, 0.07), (s * 0.085, 0.785, 0.09), (s * 0.140, 0.790, 0.05)], 0.0095, 0.0040), ([(s * 0.030, 0.880, -0.10), (s * 0.090, 0.868, -0.12), (s * 0.155, 0.895, -0.07)], 0.0080, 0.0070),
                ([(s * 0.045, 0.820, -0.08), (s * 0.095, 0.770, -0.10), (s * 0.150, 0.760, -0.05)], 0.0100, 0.0045), ([(s * 0.120, 0.740, 0.09), (s * 0.105, 0.660, 0.09)], 0.0110, 0.0040),
                ([(s * 0.190, 0.980, 0.0), (s * 0.180, 0.700, 0.0), (s * 0.170, 0.500, 0.0)], 0.0028, 0.0035),
            ):
                clay.groove(line, wide, deep)
            for y, deep, lean, turn in ((0.655, 0.0040, 0.014, (0.6, 2.9)), (0.625, 0.0050, -0.012, (2.2, 5.0)), (0.596, 0.0055, 0.012, (-1.0, 1.4)), (0.572, 0.0062, -0.010, (1.6, 4.6)), (0.548, 0.0060, 0.012, (-1.6, 1.0)), (0.522, 0.0065, -0.010, (0.2, 3.0)), (0.505, 0.0060, 0.008, (2.6, 5.6))):
                arc(clay, (s * 0.103, y, 0.005), 0.08, [a * s for a in turn], lean, 0.0080, deep)
            # Boots: slack at the ankle, creased across the foot, with a seam up the back and round the toe
            for y, deep, lean, turn in ((0.300, 0.0030, 0.012, (1.0, 3.2)), (0.262, 0.0036, -0.010, (3.0, 5.4)), (0.222, 0.0048, 0.012, (-1.4, 1.3)), (0.198, 0.0056, -0.010, (1.2, 4.2)), (0.176, 0.0060, 0.010, (-1.8, 1.0)), (0.156, 0.0060, -0.008, (0.4, 3.2)), (0.138, 0.0052, 0.008, (-1.2, 1.2))):
                arc(clay, (s * 0.111, y, -0.026), 0.06, [a * s for a in turn], lean, 0.0062, deep)
            clay.groove([(s * 0.110, 0.440, -0.08), (s * 0.111, 0.250, -0.09), (s * 0.112, 0.060, -0.09)], 0.0026, 0.0030, 0.8)
            for z, deep in ((0.078, 0.0034), (0.092, 0.0040), (0.104, 0.0030)):
                clay.groove([(s * 0.070, 0.045, z - 0.006), (s * 0.112, 0.080, z), (s * 0.158, 0.045, z - 0.006)], 0.0040, deep)
            clay.groove([(s * 0.072, 0.035, 0.112), (s * 0.114, 0.070, 0.130), (s * 0.158, 0.035, 0.112)], 0.0022, 0.0028, 0.8)
            # Gloves: three lines of stitching down the back, and creases where the fingers bend
            on = lambda x, y, z: (s * x * 2, y * 2 - low, z * 2)
            for k in range(3):
                z = 0.0215 + k * 0.0235
                clay.groove([on(0.372, 0.872, z), on(0.368, 0.900, 0.045 + (z - 0.045) * 0.8), on(0.362, 0.935, 0.042 + (z - 0.045) * 0.5)], 0.0050, 0.0040, 0.8)
            for k in range(4):
                z = 0.010 + k * 0.0235
                clay.ridge([on(0.370, 0.884, z)], 0.0150, 0.0040)
                for x, y in ((0.370, 0.862), (0.369, 0.842), (0.366, 0.832), (0.335, 0.812)):
                    clay.groove([on(x, y, z - 0.008), on(x, y, z + 0.008)], 0.0042, 0.0028)
            arc(clay, (s * 0.655, 1.892 - low, 0.066), 0.09, (0, math.tau), 0, 0.0050, 0.0040)
        clay.texture(lambda p, n: (0.0055 if p.z > 0.5 else 0.003 if p.z > 0 else 0) + 0.0010 * noise.noise(p * 24) + 0.0014 * noise.noise(p * 9))
    carved = carve(torso_parts() + shirt_arms() + boot_parts() + [moved(q, 2, -low) for q in fists], 0.0046, 4, 12500, work, k=1.3)
    lay(c, carved, lambda p: p.z > -0.5, lambda p: p, lambda p, n, r: color(p, n), None, lambda p: 1.535 - p.z)
    for side, s in (("l", 1), ("r", -1)):
        lay(c, carved, lambda p: p.z < -0.5 and p.x * s > 0, lambda p: (p + UP * low) / 2, lambda p, n, r: shade(LEATHER, 1.15 + 0.6 * noise.noise(p * 40)), f"hand_{side}")
    for side, s in (("l", 1), ("r", -1)):
        # Boot cuff, straps and sole
        A = [k / 20 * math.tau for k in range(21)]
        out = [G(math.sin(a), 0, math.cos(a)) for a in A]
        leg = [q for q in boot_parts() if getattr(q, "bone", None) == f"sh_{side}"]
        round_ = lambda y, x, z, o: [outside(leg, G(s * x, y, z), d, o) for d in out]
        hem = [(0.452, 0.004), (0.440, 0.013), (0.446, 0.018), (0.478, 0.017), (0.492, 0.013), (0.488, 0.004)]
        c.b.sheet(lambda u, v: outside(leg, G(s * 0.107, (h := hem[round(v * 5)])[0] + 0.006 * math.cos(u * math.tau) * (h[0] < 0.47), 0.0), G(math.sin(u * math.tau), 0, math.cos(u * math.tau)), h[1]), 20, 5, OLD_LEATHER, 0.5)
        c.tie(f"sh_{side}")
        for y, x, z in ((0.385, 0.110, -0.014), (0.150, 0.111, -0.026)):
            band(c, round_(y, x, z, 0.006), out, 0.020, shade(LEATHER, 0.7), f"sh_{side}", UP)
        q = outside(leg, G(s * 0.110, 0.385, -0.014), G(s * 0.55, 0, -0.83), 0.008)
        buckle(c, q, G(s * 0.55, 0, -0.83), 0.024, BRASS, f"sh_{side}")
        # The sole stands out a little all round, on a heel of its own
        edge = [(s * (0.112 + lean) + (w + 0.006), z) for z, w, _, lean in LAST] + [(s * (0.112 + lean) - (w + 0.006), z) for z, w, _, lean in reversed(LAST)]

        def slab(rim, low, high, tone):
            n = len(rim)
            m = [sum(p[k] for p in rim) / n for k in (0, 1)]
            side_ = [G(x - m[0], 0, (z - m[1]) * 0.5).normalized() for x, z in rim]
            for y, up in ((high, 1), (low, -1)):
                c.b.add([G(m[0], y, m[1])] + [G(x, y, z) for x, z in rim], [tone] * (n + 1), [UP * up] * (n + 1), [(0, k + 1, (k + 1) % n + 1)[::up] for k in range(n)])
            c.b.add([G(x, y, z) for y in (low, high) for x, z in rim], [tone] * n + [shade(tone, 1.5)] * n, side_ * 2, [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)])
        sole = of("leather", (0.026, 0.020, 0.016))
        slab(edge, 0.010, 0.024, sole)
        heel = [(x, z) for x, z in edge if z < 0.0]
        slab(heel, 0.0, 0.012, shade(sole, 0.8))
        slab([(x, z) for x, z in edge if z > 0.04], 0.002, 0.012, shade(sole, 0.8))
        c.tie(f"ft_{side}")
        # Bracers and gloves
        A, B = G(s * 0.27, 1.19, -0.02), G(s * 0.325, 0.95, 0.03)
        at = lambda t: A.lerp(B, t)
        c.b.tube([at(0.34), at(0.36), at(0.65), at(0.97), at(1.0)], [0.046, 0.054, 0.049, 0.042, 0.036], 12, LEATHER, 0.05)
        for t in (0.46, 0.66, 0.86):
            c.b.tube([at(t - 0.03), at(t), at(t + 0.03)], [0.050, 0.055 - t * 0.008, 0.047], 12, OLD_LEATHER)
        c.tie(f"fa_{side}")
    # Shirt collar, open at the throat: it stands against the neck, then turns over and lies on the shoulders
    under = torso_parts() + shirt_arms()

    def collar(u, v):
        a = (0.5 - u) * 5.90 + math.pi
        front = max(0, math.cos(a))
        d = G(math.sin(a), 0, math.cos(a) * 0.96)
        top = 1.590 - 0.068 * front ** 1.4
        stand, fall = min(1, v / 0.4), max(0, (v - 0.4) / 0.6)
        if not fall:
            return G(0, 1.490 - 0.014 * front + (top - 1.490 + 0.014 * front) * stand, -0.014) + d * (0.071 + 0.002 * stand + 0.006 * front)
        y = top + 0.007 * math.sin(fall * math.pi) - (0.040 + 0.034 * front ** 2) * fall
        p = G(0, y, -0.014) + d * (0.074 + 0.006 * front + 0.040 * fall ** 0.8 + 0.0022 * math.sin(a * 7) * fall)
        while min(q.distance(p) for q in under) < 0.030 * min(1, fall * 2):
            p += (d + UP * 0.8) * 0.001
        return p
    cloth_shell(c, collar, 34, 10, shade(LINEN, 1.1), shade(LINEN, 1.1), 0.0035, "chest")


def pouches(c, start, y, hang):
    """On the belt at height y, over whatever has been added to the piece since `start`, however far that stands out. They hang with it, by the weights of `hang`."""
    under = Builder()
    under.add(c.b.v[start:], c.b.c[start:], c.b.n[start:], [tuple(i - start for i in f) for f in c.b.f if min(f) >= start])
    tree = BVHTree.FromPolygons(under.v, under.f)
    for a, w, tall, deep in ((-0.98, 0.042, 0.100, 0.044), (-0.47, 0.027, 0.066, 0.034), (2.08, 0.036, 0.086, 0.040)):
        out = G(math.sin(a), 0, math.cos(a))
        side = UP.cross(out)

        def clear(h):
            """How far out the back has to be, at this height, to touch nothing."""
            far = []
            for k in range(-3, 4):
                from_ = out * 0.5 + side * (w * 1.15 * k / 3) + UP * h
                hit = tree.ray_cast(from_, -out)[0]
                far.append((hit - UP * h).dot(out) if hit else 0)
            return max(far) + 0.003
        top, low = y + 0.012, y + 0.012 - tall
        hi, lo = clear(top), max(clear(low + tall * k / 5) for k in range(4))
        lo = max(lo, hi - 0.01)
        at = lambda x, u, d: UP * (low + tall * u) + out * (lo + (hi - lo) * max(0, min(1, u)) + d) + side * x
        soft = lambda q, e: math.copysign(abs(q) ** e, q)
        full = lambda u: (w * (0.90 + 0.14 * math.sin(math.pi * min(1, 1.15 * u) ** 0.8)), deep * (0.72 + 0.42 * math.sin(math.pi * min(1, 1.05 * u) ** 0.7) - 0.22 * u))
        rows = []
        for u, k in ((0.0, 0.02), (0.0, 0.62), (0.025, 0.86), (0.08, 0.98), (0.22, 1), (0.42, 1), (0.62, 1), (0.80, 1), (0.95, 0.98), (1.0, 0.90), (1.0, 0.02)):
            x, d = full(u)
            rows.append([at(x * k * soft(math.cos(q), 0.5), u, d * (0.5 + 0.5 * k * soft(math.sin(q), 0.5))) for q in (m / 12 * math.tau for m in range(12))])
        hide = lambda tone, k: lambda p, *_: shade(tone, k + 0.5 * noise.noise(p * 26) + 0.25 * noise.noise(p * 80))
        loft(c, rows, hide(OLD_LEATHER, 0.85), hang, False, False)
        d1 = full(0.9)[1]
        path = [(1.02, 0.001), (1.05, d1 * 0.45), (1.02, d1 + 0.001), (0.86, full(0.86)[1] + 0.004), (0.66, full(0.66)[1] + 0.005), (0.44, full(0.44)[1] + 0.005)]

        def flap(u, v):
            """Over the top and most of the way down the front, to a rounded end."""
            i = min(4, int(v * 5))
            f = v * 5 - i
            h, d = (m + (n - m) * f for m, n in zip(path[i], path[i + 1]))
            x = 2 * u - 1
            h += 0.11 * abs(x) ** 3 * max(0, v - 0.6) / 0.4
            return at(-x * (w * 1.09), h, d - (0.006 + 0.10 * deep) * abs(x) ** 5 * min(1, v * 3))
        cloth_shell(c, flap, 6, 5, lambda u, v, p: hide(LEATHER, 1.35 if v > 0.95 or u in (0, 1) else 1.0)(p), shade(LEATHER, 0.6), 0.003, hang, out)
        strap = [at(0, h, d + 0.0045) for h, d in ((0.80, full(0.80)[1] + 0.004), (0.62, full(0.62)[1] + 0.005), (0.44, full(0.44)[1] + 0.006), (0.36, full(0.36)[1] + 0.003), (0.24, full(0.24)[1] + 0.001))]
        band(c, strap, [out] * 5, w * 0.36, OLD_LEATHER, hang, side)
        q = at(0, 0.44, full(0.44)[1] + 0.006)
        ring_ = [q + out * 0.0075 + side * (x * w * 0.29) + UP * (z * w * 0.26) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
        c.b.tube(ring_, [0.0021] * 5, 5, BRASS)
        c.tie(hang)
        for s in (-1, 1):  # what it hangs by
            band(c, [at(s * w * 0.55, h, d) for h, d in ((0.72, -0.001), (1.0, 0.002), (1.0 + 0.030 / tall, 0.001), (1.0 + 0.040 / tall, -0.010))], [out, out, (out + UP * 0.6).normalized(), UP], 0.015, LEATHER, hang, side)


def filled(o):
    """What evens out the front and the waist of `torso_parts`, under anything stiffer than a shirt."""
    return [Lump("spine", (0, 1.225, 0.002), (0.149 + o, 0.165 + o, 0.096 + o)), Lump("chest", (0, 1.375, 0.036), (0.110 + o, 0.090 + o, 0.070 + o))]


def ahead(parts, x, y, over):
    """The point `over` clear of the front of the parts."""
    z = 0.30
    while z > 0 and min(q.distance(G(x, y, z)) for q in parts) > over:
        z -= 0.001
    return G(x, y, z)


def bound(c, P, s, edge, r, color):
    """A roll round an armhole, along the cut `edge(height)` from the middle."""
    turn = lambda p: math.atan2(-p.y + 0.01, p.z - 1.425)
    rim = [p for p in P if p.x * s > 0 and abs(edge(p.z) - abs(p.x)) < 1e-4]
    near = lambda a: sorted(rim, key=lambda p: abs(math.remainder(turn(p) - a, math.tau)))[:4]
    hole = [sum(near(k / 28 * math.tau), V((0, 0, 0))) / 4 for k in range(29)]
    c.b.tube(hole, [r] * 29, 7, color)


def vest():
    """The padded vest everyone starts in."""
    c = piece("vest")
    parts = torso_parts(0.017) + [nape(0.054)]
    for k, s in (("l", 1), ("r", -1)):
        parts += [Capsule("chest", (s * 0.030, 1.532, -0.026), 0.048, (s * 0.135, 1.478, -0.018), 0.060), Lump(f"ua_{k}", (s * 0.197, 1.436, -0.01), (0.074, 0.082, 0.079))]
    parts += filled(0.017)
    armhole = lambda z: 0.222 + 0.12 * (1.42 - z)
    turn = lambda p: math.atan2(p.x, -p.y)

    keep = lambda p: min(p.z - 1.03, armhole(p.z) - abs(p.x), max(neckline(p, 1.40, 0.42), 1.560 - p.z if p.y > 0 else -1))

    def quilted(clay):
        """Stuffed channels up to a yoke over the shoulders, puckered along the stitching."""
        def puffed(p, n):
            a, low = turn(p), min(1, max(0, (1.446 - p.z) / 0.012))
            return low * (0.0080 * abs(math.sin(a * 9)) ** 0.55 + 0.0022 * noise.noise(V((a * 11, p.z * 48, 2)))) + (1 - low) * 0.0050 + 0.0014 * noise.noise(p * 16)
        clay.texture(puffed)
        for s in (-1, 1):
            clay.groove([(s * 0.050, 1.448, 0.14), (s * 0.110, 1.446, 0.13), (s * 0.180, 1.440, 0.09)], 0.0030, 0.0035)
            clay.groove([(0, 1.446, -0.14), (s * 0.100, 1.446, -0.13), (s * 0.180, 1.440, -0.09)], 0.0030, 0.0035)
            clay.groove([(s * 0.130, 1.500, 0.05), (s * 0.140, 1.530, -0.02), (s * 0.130, 1.500, -0.09)], 0.0028, 0.0030)
        for k in range(5):  # each toggle pulls at the cloth
            for s in (-1, 1):
                clay.groove([(s * 0.022, 1.15 + k * 0.055, 0.15), (s * 0.055, 1.153 + k * 0.055, 0.14)], 0.0045, 0.0025)
    P = lay(c, carve(parts, 0.0046, 5, 8000, quilted, k=1.3), lambda p: True, lambda p: p, lambda p, n, r: shade(PADDED, 0.95 + 0.5 * noise.noise(p * 10) + 0.2 * noise.noise(p * 31)), None, keep)
    for s in (-1, 1):  # bound in leather where the arms come out
        bound(c, P, s, armhole, 0.0065, LEATHER)
    c.tie()
    start = len(c.b.v)
    skirt(c, 1.075, 0.30, 0.020, 0.055, PADDED, 6)
    for k in range(5):  # toggles down the front
        y = 1.15 + k * 0.055
        q = ahead(parts, 0, y, 0.013)
        c.b.tube([q + G(x, 0, 0) for x in (0.029, 0.027, 0, -0.027, -0.029)], [0.003, 0.0055, 0.0068, 0.0055, 0.003], 7, WOOD)
        for s in (-1, 1):  # in a loop of cord
            c.b.tube([ahead(parts, s * 0.052, y + 0.004, 0.006), ahead(parts, s * 0.030, y + 0.005, 0.009), q + G(s * 0.008, 0.001, 0.007), q + G(s * 0.006, -0.006, 0.004), ahead(parts, s * 0.030, y - 0.005, 0.009), ahead(parts, s * 0.052, y - 0.004, 0.006)], [0.0026] * 6, 5, OLD_LEATHER)
    c.tie()
    belt(c, 1.075, 0.027, 0.050, LEATHER)
    buckle(c, ring(1.075, 0, 0.031), G(0, 0, 1), 0.052, BRASS, "hips")
    pouches(c, start, 1.045, swing(1.075, 0.775, 0.75))


def capped(c, at, way, r, color, bone, wide):
    """A cup over an elbow or a knee, facing `way`: ridged across the middle, with a rolled edge and a rosette on the outside of the joint."""
    way = way.normalized()
    over = (UP - way * UP.dot(way)).normalized()
    side = over.cross(way)

    def cup(u, v):
        a, b = u * math.tau, 0.02 + v * wide
        keel = 1 + 0.10 * math.exp(-(math.sin(a) * math.sin(b) / 0.16) ** 2) * math.sin(min(1, b) * math.pi / 2)
        return at + (way * math.cos(b) + (side * math.cos(a) + over * math.sin(a) * 0.96) * math.sin(b)) * r * keel
    cloth_shell(c, cup, 18, 5, color, DARK_STEEL, 0.0035, bone, None if way.z > 0.9 else way)
    c.b.tube([cup(k / 20, 1) for k in range(21)], [0.0040] * 21, 5, shade(STEEL, 1.2))
    c.tie(bone)
    out = G(math.copysign(1, at.x), 0, 0)
    hub = at + (out + way * 0.15).normalized() * (r - 0.001)
    a, b = UP.cross(out), UP
    petal = lambda t: 0.029 * (1 + 0.16 * abs(math.cos(t * 2.5)))
    P = [hub + out * 0.007] + [hub + (a * math.cos(t) + b * math.sin(t)) * petal(t) * q + out * h for q, h in ((0.45, 0.004), (0.8, 0.0045), (1, -0.004)) for t in (k / 20 * math.tau for k in range(20))]
    N = [out] + [out + (a * math.cos(t) + b * math.sin(t)) * q for q in (0.3, -0.2, 0.9) for t in (k / 20 * math.tau for k in range(20))]
    F = [(0, k + 1, (k + 1) % 20 + 1) for k in range(20)] + [(1 + 20 * j + k, 21 + 20 * j + k, 21 + 20 * j + (k + 1) % 20, 1 + 20 * j + (k + 1) % 20) for j in range(2) for k in range(20)]
    c.b.add(P, [shade(STEEL, (0.8 if 0 < i < 21 else 1.25) + 0.4 * noise.noise(p * 40)) for i, p in enumerate(P)], N, F)
    c.tie(bone)
    rivet(c, hub + out * 0.008, 0.0075, BRASS, bone)


def forearm(c, s, steel, worn):
    """A bracer in two halves, strapped shut on the inside, and plates over the back of the hand."""
    side = "l" if s > 0 else "r"
    P0, P1 = G(s * 0.27, 1.19, -0.02), G(s * 0.325, 0.95, 0.03)
    way = (P1 - P0).normalized()
    out = (G(s, 0, 0) - way * way.x * s).normalized()
    fore = way.cross(out)
    bone = f"fa_{side}"

    def shape(t):
        return 0.0645 - 0.0130 * t + 0.0090 * max(0, 0.36 - t) / 0.12 * (t < 0.36) * 0.6 + 0.010 * max(0, (t - 0.86) / 0.12) ** 1.5

    def tube(u, v):
        a = (0.5 - u) * math.tau
        t = 0.24 + 0.75 * v
        keel = 0.0055 * max(0, 1 - abs(a) / 0.30)
        return P0.lerp(P1, t) + (out * math.cos(a) + fore * math.sin(a)) * (shape(t) + keel)
    cloth_shell(c, tube, 22, 7, worn(1.0), DARK_STEEL, 0.0035, bone)
    for v in (0.0, 1.0):
        c.b.tube([tube(k / 24, v) for k in range(25)], [0.0038] * 25, 5, shade(STEEL, 1.2))
    c.tie(bone)
    for v in (0.30, 0.66):
        A = [math.pi + (k / 8 - 0.5) * 2.4 for k in range(9)]
        at = lambda a, o: P0.lerp(P1, 0.24 + 0.75 * v) + (out * math.cos(a) + fore * math.sin(a)) * (shape(0.24 + 0.75 * v) + o)
        band(c, [at(a, 0.003) for a in A], [out * math.cos(a) + fore * math.sin(a) for a in A], 0.016, LEATHER, bone, way)
        for a in (A[0], A[-1]):
            rivet(c, at(a, 0.007), 0.0050, BRASS, bone)
    hand, fist = f"hand_{side}", fist_parts(side, s)
    over = lambda y, z, o: outside(fist, G(s * 0.326, y, z), G(s, 0, 0), o)

    def back_(u, v):
        """From the wrist to the knuckles, following the hand, and turned down over its edges."""
        z = 0.045 + (u - 0.5) * (0.078 + 0.024 * v)
        o = 0.0065 - 0.012 * max(0, abs(u - 0.5) - 0.40) / 0.10
        p = over(0.952 - 0.074 * v, z, 0.004)
        return p + G(s * (o + 0.004 * math.cos((u - 0.5) * math.pi) - 0.003), 0, 0)
    cloth_shell(c, back_, 12, 6, worn(1.05), DARK_STEEL, 0.003, hand, G(s, 0, 0))
    for k in range(3):  # lames over the knuckles, and the first joint of the fingers
        def lame(u, v):
            z = 0.045 + (u - 0.5) * 0.102
            p = over(0.886 - 0.017 * k - 0.021 * v, z, 0.0040 - 0.0010 * k)
            return p + G(s * (0.0024 * abs(math.sin(u * math.pi * 4)) + 0.002 * (1 - v)), 0, 0)
        cloth_shell(c, lame, 16, 2, worn(1.0 + 0.1 * (k == 0)), DARK_STEEL, 0.0026, hand, G(s, 0, 0))
    for u in (0.12, 0.88):
        rivet(c, back_(u, 0.16), 0.0040, BRASS, hand)


def shod(c, s, worn):
    """Plates over the top of the boot, each over the next, down to the toe."""
    side = "l" if s > 0 else "r"
    spots = [(0.006, 0.052), (0.040, 0.050), (0.072, 0.048), (0.102, 0.046), (0.130, 0.046)]
    for k, (z, long) in enumerate(spots):
        def lame(u, v):
            a = (0.5 - u) * 2.9
            f = z + long * v
            at, o = min(f, 0.1705), 0.0095 - 0.0045 * v + (0.004 * v if k == 4 else 0)
            shut = max(0, (v - 0.7) / 0.3) ** 2 if k == 4 else 0  # over the toe
            i = next(i for i in range(len(LAST) - 1) if LAST[i + 1][0] >= at)
            q = (at - LAST[i][0]) / (LAST[i + 1][0] - LAST[i][0])
            _, w, top, lean = (m + (n - m) * q for m, n in zip(LAST[i], LAST[i + 1]))
            across, up = math.sin(a), max(0.0, math.cos(a))
            return G(s * (0.112 + lean) + math.copysign(abs(across) ** 0.8, across) * (w + o) * (1 - 0.4 * shut), 0.018 + (top + o - 0.018) * up ** 0.8 * (1 - 0.8 * shut), f + 0.004 * shut)
        cloth_shell(c, lame, 10, 5 if k == 4 else 2, worn(1.05 - 0.05 * (k % 2)), DARK_STEEL, 0.003, f"ft_{side}", UP)
        if k == 4:
            continue
        c.b.tube([lame(i / 10, 1.0) for i in range(11)], [0.0024] * 11, 4, shade(STEEL, 1.2))
        c.tie(f"ft_{side}")


def plate():
    """Iron armor: a dented breastplate, lames over the hips and shoulders, bracers and greaves."""
    c = piece("plate")

    def steel(p, n):
        q = shade(STEEL, 0.85 + 0.55 * noise.noise(p * 6) + 0.35 * noise.noise(p * 27) + 0.25 * max(0, n.z))
        return mix(q, (0.075, 0.045, 0.028), min(0.55, max(0, noise.noise(p * 8 + V((3, 0, 0))) - 0.22) * 2.2))

    worn = lambda k: lambda u, v, p: shade(steel(p, UP * 0), k * (1.35 if v > 0.95 else 1))
    keep = lambda p: min(p.z - 1.09, 0.196 - abs(p.x), neckline(p, 1.46, 0.9, 0.092))
    # One even barrel over the shirt, from below the belt to the collarbones: height, half width, depth in front and behind
    barrel = [(1.055, 0.170, 0.120, 0.114), (1.110, 0.164, 0.122, 0.113), (1.170, 0.166, 0.129, 0.116), (1.230, 0.173, 0.138, 0.121), (1.290, 0.182, 0.145, 0.127),
              (1.350, 0.190, 0.147, 0.131), (1.410, 0.194, 0.140, 0.132), (1.460, 0.190, 0.124, 0.126), (1.505, 0.172, 0.098, 0.112), (1.535, 0.130, 0.066, 0.092)]
    slice_ = lambda y, w, front, back: [(math.sin(a) * w, y, math.copysign(abs(math.cos(a)) ** 0.9, math.cos(a)) * (front if math.cos(a) > 0 else back)) for a in (k / 48 * math.tau for k in range(48))]
    parts = [Hull(slice_(*a) + slice_(*b)) for a, b in zip(barrel, barrel[1:])] + [nape(0.062)]
    parts += [Capsule("chest", (s * 0.040, 1.532, -0.018), 0.074, (s * 0.185, 1.462, -0.012), 0.080) for s in (-1, 1)]
    rnd = random.Random(12)

    def beaten(clay):
        """A keel down the front, flutes and an engraved border, and what has been done to it since."""
        clay.ridge([(0, 1.440, 0.15), (0, 1.300, 0.17), (0, 1.080, 0.15)], 0.0170, 0.0120)
        clay.groove([(0, 1.500, -0.15), (0, 1.300, -0.16), (0, 1.100, -0.15)], 0.0100, 0.0060)
        for s in (-1, 1):
            # Two lines that follow the armhole and the neck, front and back
            for z in (0.15, -0.15):
                for k in (0, 1):
                    clay.groove([(s * (0.150 - 0.011 * k), 1.115, z * 0.7), (s * (0.152 - 0.011 * k), 1.250, z * 0.8), (s * (0.150 - 0.011 * k), 1.360, z * 0.8), (s * (0.156 - 0.011 * k), 1.440, z * 0.6)], 0.0026, 0.0034, 0.7)
            clay.groove([(s * 0.004, 1.418, 0.16), (s * 0.050, 1.448, 0.14), (s * 0.094, 1.492, 0.08)], 0.0026, 0.0034, 0.7)
            clay.groove([(s * 0.172, 1.110, 0.0), (s * 0.178, 1.330, 0.0)], 0.0030, 0.0050, 0.4)  # where front and back meet
        for x, y, z, r in ((0.085, 1.395, 0.13, 0.017), (-0.110, 1.270, 0.11, 0.014), (-0.055, 1.170, 0.13, 0.012), (0.060, 1.330, -0.14, 0.018), (-0.095, 1.200, -0.12, 0.014)):
            clay.groove([(x, y, z)], r, 0.0055, 0.25)
        for _ in range(16):
            x, y, a = rnd.uniform(-0.14, 0.14), rnd.uniform(1.13, 1.46), rnd.uniform(-0.9, 0.9)
            L = rnd.uniform(0.012, 0.040)
            clay.groove([(x - math.cos(a) * L, y - math.sin(a) * L, 0.16), (x + math.cos(a) * L, y + math.sin(a) * L, 0.16)], 0.0020, 0.0018, 0.5)
        clay.texture(lambda p, n: 0.0010 * noise.noise(p * 34) + 0.0018 * noise.noise(p * 12))
    P = lay(c, carve(parts, 0.0046, 14, 4400, beaten, k=1.3), lambda p: True, lambda p: p, lambda p, n, r: steel(p, n), None, keep)
    for s in (-1, 1):
        bound(c, P, s, lambda z: 0.196, 0.0070, shade(STEEL, 1.15))
    c.tie()
    A = [k / 32 * math.tau for k in range(33)]
    rolled = lambda y, o, r: c.b.tube([ring(y, a, o) for a in A], [r] * 33, 6, shade(STEEL, 1.15))
    rolled(1.095, 0.030, 0.008)
    c.tie(trunk(c))
    collar = [G(math.sin(a) * 0.096, 1.515 - 0.030 * math.cos(a), math.cos(a) * 0.088 - 0.008) for a in A]
    c.b.tube(collar, [0.010] * 33, 6, shade(STEEL, 1.15))
    c.tie("chest")
    start = len(c.b.v)
    for k in range(3):  # fauld
        y = 1.095 - k * 0.050
        hoop = lambda u, v: ring(max(0.93, y), -u * math.tau, 0.026 + k * 0.015 + v * 0.012 + 0.004 * (v > 0.9)) - UP * (0.062 * v + max(0, 0.93 - y))
        cloth_shell(c, hoop, 36, 4, worn(0.9 + 0.12 * k), DARK_STEEL, 0.004, swing(1.10, 0.90, 0.30))
        for a in range(8):
            q = hoop((a + 0.5) / 8, 0.25)
            c.lump((q.x, q.z, -q.y), (0.0055, 0.0055, 0.0055), BRASS, swing(1.10, 0.90, 0.30), 4, 6)

    def hung(u, v):
        """Mail below it, in deep folds."""
        a = (0.5 - u) * math.tau
        return ring(1.0, a, 0.020) + G(math.sin(a), 0, math.cos(a)) * (0.042 * v + (0.009 * math.sin(a * 9) + 0.004 * math.sin(a * 16 + 1)) * v) - UP * 0.240 * v
    mail(c, hung, 72, 8, RINGS, swing(1.02, 0.88, 1.0, 10), 2)
    stud = lambda q, bone: rivet(c, q, 0.007, BRASS, bone)
    for a in (-0.75, 0.75, 2.4, -2.4):
        stud(ring(1.46, a * 0.55 if abs(a) < 1 else a, 0.034), None)
    for side, s in (("l", 1), ("r", -1)):
        bone = f"ua_{side}"
        for k in range(4):  # shoulder lames, biggest on top
            y, r = 1.462 - k * 0.040, 0.105 - k * 0.007
            lift = 0.0 if k else 0.20  # the top one closes over the shoulder
            x = 0.205 + k * 0.011
            lame = lambda u, v: G(s * (x - 0.012) + s * math.sin(v * (1.35 + lift) + 0.22 - lift) * math.sin(math.pi * (0.04 + 0.92 * u)) * r * 1.02, y + math.cos(v * (1.35 + lift) + 0.22 - lift) * r * 0.78 - 0.010, -s * math.cos(math.pi * (0.04 + 0.92 * u)) * math.sin(v * 0.95 + 0.62) * r - 0.01)
            cloth_shell(c, lame, 16, 6, worn(1.10 - 0.08 * k), DARK_STEEL, 0.004, bone, G(s, 0.4, 0))
            c.b.tube([lame(i / 16, 1.0) for i in range(17)], [0.0038] * 17, 5, shade(STEEL, 1.2))
            c.tie(bone)
            for u in (0.14, 0.86):
                stud(lame(u, 0.72), bone)
        forearm(c, s, steel, worn)
        capped(c, G(s * 0.274, 1.195, -0.030), G(s * 0.62, -0.05, -0.78), 0.060, worn(1.05), f"fa_{side}", 1.62)
        capped(c, G(s * 0.106, 0.528, 0.026), G(s * 0.10, 0.05, 1), 0.071, worn(1.05), f"sh_{side}", 1.40)
        shod(c, s, worn)
        turn = lambda u: (0.5 - u) * 4.0
        greave = lambda u, v: G(s * 0.110 + math.sin(turn(u)) * (0.089 - 0.026 * v), 0.485 - 0.345 * v, 0.004 - 0.030 * v + math.cos(turn(u)) * (0.090 - 0.022 * v) + 0.012 * max(0, math.cos(turn(u) * 2)) + 0.007 * max(0, 1 - abs(turn(u)) / 0.35))
        cloth_shell(c, greave, 18, 8, worn(1.0), DARK_STEEL, 0.004, f"sh_{side}", G(0, 0, 1))
        for v in (0.0, 1.0):
            c.b.tube([greave(i / 18, v) for i in range(19)], [0.0040] * 19, 5, shade(STEEL, 1.2))
        c.tie(f"sh_{side}")
        cuisse = lambda u, v: G(s * 0.100 + math.sin(turn(u)) * (0.104 - 0.021 * v), 0.785 - 0.215 * v, 0.004 + math.cos(turn(u)) * (0.104 - 0.018 * v))
        cloth_shell(c, cuisse, 16, 5, worn(0.92), DARK_STEEL, 0.004, f"th_{side}", G(0, 0, 1))
        c.b.tube([cuisse(i / 16, 1.0) for i in range(17)], [0.0040] * 17, 5, shade(STEEL, 1.2))
        c.tie(f"th_{side}")
    belt(c, 1.080, 0.040, 0.044, LEATHER)
    buckle(c, ring(1.080, 0, 0.050), G(0, 0, 1), 0.048, BRASS, "hips")
    pouches(c, start, 1.050, swing(1.10, 0.90, 0.30))


# --------------------------------------------------------------------------
# Headgear

def pelt(p, n):
    """The color of the sculpted wolfhide, for the locks that grow from it."""
    return shade(mix((0.095, 0.086, 0.075), (0.225, 0.208, 0.184), min(1, max(0, 0.45 + 1.3 * noise.noise(p * 11)))), 0.95 + 0.6 * noise.noise(p * 26))


def tufts():
    """What stands out from the sculpted wolfhide: locks of fur on the shoulders and along the hems, and the cord that laces it."""
    c, rnd = piece("fur_jerkin"), random.Random(8)
    v, f, weights = worn_over("jerkin")
    tree, n = BVHTree.FromPolygons(v, f), [G(0, 0, 0) for _ in v]
    for q in f:
        k = (v[q[1]] - v[q[0]]).cross(v[q[2]] - v[q[0]])
        for i in q:
            n[i] = n[i] + k
    spots = {"mantle": [], "chest": [], "skirt": []}
    for i, p in enumerate(v):
        n[i] = n[i].normalized()
        out = (p - G(0, min(p.z, 1.46), 0)).normalized()
        if n[i].dot(out) < 0.25 or (p.y < 0 and abs(p.x) < 0.045 and p.z < 1.48):
            continue
        hit = tree.ray_cast(p + n[i] * 0.004, n[i], 0.05)[0]
        if hit:  # under a fold
            continue
        where = "mantle" if p.z > 1.42 else "chest" if p.z > 1.275 else "skirt" if p.z < 1.035 else None
        if where == "chest" and abs(p.x) > 0.150:  # it would only stick out into the armhole
            continue
        if where:
            spots[where].append(i)
    for where, count, length, flow in (
        ("mantle", 620, 0.080, lambda p: G(p.x * 3, -0.9, -p.y * 2)), ("chest", 170, 0.058, lambda p: G(0, -1, 0)), ("skirt", 300, 0.062, lambda p: G(p.x * 0.4, -1, -p.y * 0.4))):
        s = spots[where]
        fur(c, [v[i] for i in s], [n[i] for i in s], [weights[i] for i in s], count, length, rnd, flow, 0.05, pelt, 0.036)

    near = KDTree(len(v))
    for i, p in enumerate(v):
        near.insert(p, i)
    near.balance()

    def on(x, y):
        hit = tree.ray_cast(G(x, y, 1), G(0, 0, -1))[0]
        return G(x, y, (-hit.y if hit else 0.12) + 0.004)
    cord, rows = shade(OLD_LEATHER, 2.6), [1.125 + 0.044 * k for k in range(8)]
    for a, b in zip(rows, rows[1:]):
        for s in (-1, 1):
            path = [on(s * 0.024 * (1 - 2 * t), a + (b - a) * t) + G(0, 0, 0.003 * (1 + s) * math.sin(t * math.pi)) for t in (k / 6 for k in range(7))]
            c.b.tube(path, [0.0030] * 7, 5, cord)
    for y in rows:
        for s in (-1, 1):
            c.b.tube([on(s * 0.024, y) + G(math.cos(k / 8 * math.tau) * 0.006, math.sin(k / 8 * math.tau) * 0.006, 0) for k in range(9)], [0.0018] * 9, 4, BRASS)
    c.tie(lambda p: weights[near.find(p)[1]])


def helm():
    """An iron helm with a nose guard, cheek plates and a mail curtain."""
    c = piece("helm")
    cz = -0.014
    A = [k / 24 * math.tau for k in range(25)]
    dome = lambda u, v: G(math.sin(-u * math.tau) * 0.099 * math.sin(v * math.pi / 2), 1.800 + 0.117 * math.cos(v * math.pi / 2) ** 0.92, cz + math.cos(-u * math.tau) * 0.119 * math.sin(v * math.pi / 2))
    c.b.sheet(dome, 24, 8, STEEL, 0.55)
    rim = lambda y, o: [G(math.sin(a) * (0.099 + o), y, cz + math.cos(a) * (0.119 + o)) for a in A]
    out = [G(math.sin(a), 0, math.cos(a)) for a in A]
    band(c, rim(1.800, 0.004), out, 0.034, shade(STEEL, 0.75), "head", UP)
    for turn in (0, math.pi / 2):  # straps over the crown
        arc = [G(math.sin(t) * 0.102 * math.sin(turn), 1.800 + 0.120 * math.cos(t), cz + math.sin(t) * 0.122 * math.cos(turn)) for t in [(-0.5 + k / 14) * math.pi for k in range(15)]]
        nr = [(p - G(0, 1.79, cz)).normalized() for p in arc]
        band(c, arc, nr, 0.026, shade(STEEL, 0.75), "head")
    for k in range(12):
        a = k / 12 * math.tau
        c.lump((math.sin(a) * 0.106, 1.800, cz + math.cos(a) * 0.126), (0.0055, 0.0055, 0.0055), BRASS, "head", 4, 6)
    cloth_shell(c, lambda u, v: G((u - 0.5) * (0.034 - 0.014 * v + 0.010 * max(0, v - 0.75) * 4), 1.815 - 0.092 * v, 0.113 + 0.017 * v + 0.006 * (1 - abs(u - 0.5) * 2)), 4, 6, STEEL, DARK_STEEL, 0.005, "head", G(0, 0, 1))
    for s in (-1, 1):
        def cheek(u, v, s=s):
            """Hangs from the rim over the ear, and is cut away in front for the mouth."""
            a = s * (0.74 + 0.20 * v + (0.60 - 0.18 * v * v) * u)
            return G(math.sin(a) * (0.106 - 0.012 * v), 1.795 - (0.122 - 0.035 * abs(u - 0.35)) * v, cz + math.cos(a) * (0.125 - 0.012 * v))
        cloth_shell(c, cheek, 7, 7, lambda u, v, p: shade(STEEL, (0.95 + 0.5 * noise.noise(p * 20)) * (1.3 if v > 0.95 or u in (0, 1) else 1)), DARK_STEEL, 0.004, "head", G(s, 0, 0.3))
        for u in (0.2, 0.8):
            q = cheek(u, 0.16)
            c.lump((q.x, q.z, -q.y), (0.0050, 0.0050, 0.0050), BRASS, "head", 4, 6)
    c.tie("head")

    def curtain(u, v):
        a = (0.5 - u) * 3.5 + math.pi
        fold = 0.0045 * math.sin(a * 11) * v
        return G(math.sin(a) * (0.098 + 0.056 * v * v + fold), 1.790 - 0.235 * v, cz + math.cos(a) * (0.113 + 0.017 * v + fold))
    mail(c, curtain, 44, 12, RINGS, lambda p: {"head": 1 - (t := max(0.0, min(0.7, (1.68 - p.z) * 7))), "chest": t})


# --------------------------------------------------------------------------
# Things to hold. Each is drawn once along its own axes, then placed in the fist and on the back.

class Held:
    """x: the edge or striking side; y: along the grip toward the head; z: the flat."""

    def __init__(self, name, bone, at, along, edge):
        self.c, self.bone, self.o = piece(name), bone, G(*at)
        self.Y = G(*along).normalized()
        self.X = (G(*edge) - self.Y * G(*edge).dot(self.Y)).normalized()
        self.Z = self.X.cross(self.Y)

    def P(self, x, y, z=0.0):
        return self.o + self.X * x + self.Y * y + self.Z * z

    def rod(self, pts, rads, color, sides=8, rough=0.0):
        self.c.b.tube([self.P(*p) for p in pts], rads, sides, color, rough)

    def solid(self, outline, thick, color, bevel=0.0, light=1.0):
        """A flat shape from (x, y) points, `thick` in the middle and thinner by `bevel` at the rim."""
        n = len(outline)
        mx, my = (sum(p[k] for p in outline) / n for k in (0, 1))
        for s in (-1, 1):
            pts = [self.P(x, y, s * thick * (1 - bevel)) for x, y in outline] + [self.P(mx, my, s * thick)]
            nrm = [self.Z * s + (self.P(x, y) - self.P(mx, my)).normalized() * 0.5 * bevel for x, y in outline] + [self.Z * s]
            col = [shade(color, light * (1.0 + 0.5 * noise.noise(p * 30))) for p in pts[:-1]] + [shade(color, 0.8)]
            self.c.b.add(pts, col, nrm, [(k, (k + 1) % n, n) for k in range(n)])
        for k in range(n):
            a, b = outline[k], outline[(k + 1) % n]
            q = [self.P(*a, -thick * (1 - bevel)), self.P(*b, -thick * (1 - bevel)), self.P(*b, thick * (1 - bevel)), self.P(*a, thick * (1 - bevel))]
            m = self.P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) - self.P(mx, my)
            e = (q[1] - q[0]).cross(q[3] - q[0])
            self.c.b.add(q, [shade(color, 1.25 * light)] * 4, [e if e.dot(m) > 0 else -e] * 4, [(0, 1, 2, 3)])

    def done(self):
        self.c.tie(self.bone)


FIST = dict(bone="hand_r", at=(-0.332, 0.853, 0.045), along=(0, 0, 1), edge=(0, -1, 0))
# At the left hip, to leave the back to the bow. An axe hangs by its head.
HIP = dict(bone="hips", at=(0.185, 1.035, 0.155), along=(0.10, -0.70, -0.70), edge=(0, 0.70, -0.70))
HUNG = dict(bone="hips", at=(0.235, 0.555, -0.035), along=(-0.06, 0.99, 0.10), edge=(0.1, 0, -1))
SLUNG = dict(bone="chest", at=(-0.150, 1.575, -0.172), along=(0.42, -0.90, -0.02), edge=(0.9, 0.42, 0))


STEEL_EDGE = of("metal", (0.300, 0.305, 0.312))


def whittled(h, pts, sides=10, color=WOOD, oval=0.8, crisp=False):
    """A haft: (x, y, radius) up its length, a little thinner than it is wide. The ends are rounded off."""
    x0, y0, r0 = pts[0]
    x1, y1, r1 = pts[-1]
    pts = [(x0, y0 - r0 * 0.25, r0 * 0.70), *pts, (x1, y1 + r1 * 0.15, r1 * 0.80)]
    row = lambda x, y, r: [h.P(x + math.cos(t) * r, y, math.sin(t) * r * oval) for t in (k / sides * math.tau for k in range(sides))]
    seed = noise.noise(h.o * 31) * 9
    grain = lambda p, i, k: shade(color, 0.90 + 0.55 * noise.noise(V((k * 1.7 % 5, seed, (p - h.o).dot(h.Y) * 5))) + 0.35 * noise.noise(V((k * 2.9 % 7, seed + 3, (p - h.o).dot(h.Y) * 17))))
    loft(h.c, [row(*p) for p in pts], grain, h.bone, crisp)


def wound(h, y0, y1, r, color, turns, sides=8, at=lambda y: 1.0, oval=0.8, lean=0.0):
    """A thong or cord wound tightly round a grip, `at` saying how thick it is along the way."""
    n = turns * 3
    row = lambda y, i: [h.P(lean + math.cos(t) * q, y, math.sin(t) * q * oval) for t in (k / sides * math.tau for k in range(sides))
                        for q in (r * at((y - y0) / (y1 - y0)) * (0.88 if i in (0, n) else 1 + 0.085 * math.sin(i / 3 * math.tau + t)),)]
    loft(h.c, [row(y0 + (y1 - y0) * i / n, i) for i in range(n + 1)], lambda p, i, k: shade(color, 0.95 + 0.35 * math.sin(i / 3 * math.tau + k / sides * math.tau) + 0.35 * noise.noise(p * 40)), h.bone, False)


def forged(h, spots, color, cut=0.3, ends=True):
    """A bar through (x, y, half its width across the way it runs, half its thickness), bent as they lie."""
    rows = []
    for i, (x, y, w, t) in enumerate(spots):
        a, b = spots[max(i - 1, 0)], spots[min(i + 1, len(spots) - 1)]
        run = (h.X * (b[0] - a[0]) + h.Y * (b[1] - a[1])).normalized()
        rows.append(squared(h.P(x, y), h.Z.cross(run), h.Z, w, t, cut))
    loft(h.c, rows, lambda p, i, k: shade(color, (1.0 if k % 2 else 1.45) + 0.45 * noise.noise(p * 30)), h.bone, True, ends)


def blade(h, length, wide, thick, color, spots=None, nicks=0, seed=1, wave=0.0):
    """A ground edge, flat cheeks, and a fuller two thirds of the way to the point."""
    rnd = random.Random(seed)
    rust = lambda p: min(0.85, max(0, noise.noise(p * 17 + V((seed, 0, 0))) - 0.10) * 3) * (spots or 0)
    n = 26 if not wave else 52
    bad = {rnd.randrange(3, n - 5): rnd.uniform(0.86, 0.94) for _ in range(nicks)}
    left, right, rows = {}, dict(bad), []
    for i in range(nicks):
        left[rnd.randrange(3, n - 5)] = rnd.uniform(0.86, 0.94)
    for i in range(n + 1):
        t = 1 - (1 - i / n) ** 1.25
        point = max(0, (t - 0.84) / 0.16)
        w = wide * (1 - 0.24 * t) * max(0.02, 1 - point ** 2.0)
        th = thick * (1 - 0.35 * t) * (1 - 0.75 * point)
        full = min(1, max(0, (0.68 - t) * 9))  # the fuller runs out
        floor = th * (1 - 0.62 * full)
        half = [(-0.66, th * 0.82), (-0.26, th), (0, floor), (0.26, th), (0.66, th * 0.82)]
        a, b = left.get(i, 1), right.get(i, 1)
        y = 0.10 + length * t
        o = wave * math.sin(t * math.tau * 3.5) * (1 - 0.35 * t) * (1 - point)  # both edges go the same way, as a flame does
        rows.append([h.P(o - w * a, y, 0)] + [h.P(o + x * w, y, z) for x, z in half] + [h.P(o + w * b, y, 0)] + [h.P(o + x * w, y, -z) for x, z in reversed(half)])
    lights = (1.55, 0.95, 0.50, 0.62, 1.05, 1.55) * 2
    loft(h.c, rows, lambda p, i, k: mix(shade(color, lights[k] * (1 + 0.35 * noise.noise(p * 26))), (0.120, 0.058, 0.032), rust(p) * (0.6 if k % 6 in (0, 5) else 1)), h.bone)


def worn_blade(place, name):
    """Good steel once: gone dark, spotted with rust and nicked, and tied up where the grip has split."""
    h = Held(name, **place)
    old = of("metal", (0.105, 0.078, 0.060))
    blade(h, 0.75, 0.029, 0.0062, of("metal", (0.150, 0.140, 0.128)), 1, 5, 3)
    swell = lambda t: 0.90 + 0.22 * math.sin(math.pi * min(1, t * 1.15))
    wound(h, -0.112, 0.084, 0.0165, OLD_LEATHER, 9, at=swell)
    for y in (-0.074, -0.030, 0.044):  # rag, where the leather has gone
        wound(h, y - 0.010, y + 0.011, 0.0195, of("cloth", (0.21, 0.165, 0.095)), 2)
    # One side of the guard has been bent, and nobody has bent it back.
    forged(h, [(-0.100, 0.081, 0.0085, 0.0085), (-0.086, 0.083, 0.0070, 0.0070), (-0.022, 0.091, 0.0090, 0.0100), (0.022, 0.094, 0.0090, 0.0100), (0.072, 0.100, 0.0070, 0.0070), (0.092, 0.114, 0.0070, 0.0070), (0.101, 0.128, 0.0080, 0.0080)], old)
    lathe(h.c, h.P(0, -0.131), h.Y, [(-0.022, 0.0), (-0.022, 0.007), (-0.018, 0.009), (-0.015, 0.018), (0.000, 0.0235), (0.011, 0.019), (0.018, 0.011), (0.021, 0.011)], old, h.bone, 8, True)


def iron_blade(place, name):
    h = Held(name, **place)
    blade(h, 0.80, 0.027, 0.0060, of("metal", (0.240, 0.247, 0.258)))
    wound(h, -0.112, 0.082, 0.0165, LEATHER, 11, at=lambda t: 0.90 + 0.22 * math.sin(math.pi * min(1, t * 1.15)))
    for y in (-0.108, -0.012, 0.078):  # risers of brass wire
        wound(h, y - 0.004, y + 0.004, 0.0195, BRASS, 1)
    forged(h, [(-0.112, 0.116, 0.0110, 0.0105), (-0.104, 0.111, 0.0085, 0.0080), (-0.060, 0.097, 0.0068, 0.0070), (-0.020, 0.091, 0.0095, 0.0105), (0.020, 0.091, 0.0095, 0.0105), (0.060, 0.097, 0.0068, 0.0070), (0.104, 0.111, 0.0085, 0.0080), (0.112, 0.116, 0.0110, 0.0105)], DARK_STEEL)
    for s in (-1, 1):  # a tongue of the guard holds the mouth of the scabbard
        loft(h.c, [[h.P(x * w, y, s * (0.0065 + z)) for x, z in ((-1, 0), (-0.6, 0.0030), (0.6, 0.0030), (1, 0))] for y, w in ((0.094, 0.0130), (0.112, 0.0110), (0.128, 0.0010))], DARK_STEEL, h.bone)
    # A wheel, with a button where the tang comes through and a brass boss on each face
    lathe(h.c, h.P(0, -0.135), h.Z, [(-0.0135, 0.0), (-0.0135, 0.015), (-0.0115, 0.017), (-0.0085, 0.024), (-0.003, 0.0262), (0.003, 0.0262), (0.0085, 0.024), (0.0115, 0.017), (0.0135, 0.015), (0.0135, 0.0)], DARK_STEEL, h.bone, 16)
    lathe(h.c, h.P(0, -0.135), h.Z, [(-0.0160, 0.0), (-0.0155, 0.006), (-0.0130, 0.0085), (0.0130, 0.0085), (0.0155, 0.006), (0.0160, 0.0)], BRASS, h.bone, 10)
    lathe(h.c, h.P(0, -0.162), h.Y, [(-0.005, 0.0), (-0.004, 0.005), (0.004, 0.007)], STEEL, h.bone, 8)


CINDER, SCORCHED = of("metal", (0.070, 0.060, 0.058)), of("metal", (0.040, 0.033, 0.031))


def ember_blade(place, name):
    """Worked from ember: it ripples, and the guard has grown claws. The game puts the fire in it."""
    h = Held(name, **place)
    blade(h, 0.84, 0.0275, 0.0068, of("metal", (0.110, 0.092, 0.086)), wave=0.0075)
    wound(h, -0.112, 0.082, 0.0168, SCORCHED[:3] + ("leather",), 10, at=lambda t: 0.90 + 0.22 * math.sin(math.pi * min(1, t * 1.15)))
    for s in (-1, 1):  # claws that reach for the blade
        forged(h, [(0, 0.090, 0.0125, 0.0120), (s * 0.040, 0.088, 0.0105, 0.0100), (s * 0.078, 0.096, 0.0090, 0.0085), (s * 0.098, 0.122, 0.0070, 0.0065), (s * 0.092, 0.152, 0.0045, 0.0045), (s * 0.078, 0.172, 0.0012, 0.0012)], CINDER)
        forged(h, [(s * 0.030, 0.092, 0.0070, 0.0070), (s * 0.042, 0.112, 0.0055, 0.0055), (s * 0.038, 0.134, 0.0010, 0.0010)], CINDER)
    lathe(h.c, h.P(0, -0.135), h.Y, [(-0.030, 0.0), (-0.024, 0.006), (-0.012, 0.0195), (0.002, 0.0235), (0.014, 0.0180), (0.022, 0.0125)], CINDER, h.bone, 6, True)


def spine(c, pts, r, color, bone, flat=0.55):
    """A plate drawn out to a point along `pts`."""
    way = [(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(len(pts))]
    rows = []
    for i, (p, d) in enumerate(zip(pts, way)):
        side = d.cross(G(0, 0, 1)).normalized()
        up, w = side.cross(d), r * max(0.03, (1 - i / (len(pts) - 1)) ** 0.8)
        rows.append([p + side * w * flat, p + up * w, p - side * w * flat, p - up * w])
    loft(c, rows, lambda p, i, k: shade(color, (1.0 if k % 2 else 1.5) + 0.5 * noise.noise(p * 30)), bone)


def curl(a, b, c, n=7):
    """From a to c, bending toward b."""
    return [a * (1 - t) ** 2 + b * 2 * t * (1 - t) + c * t * t for t in (k / n for k in range(n + 1))]


def ember_spines():
    """What the ember armor has that the iron doesn't: plates that sweep off the shoulders, and a raised collar."""
    c = piece("ember_spines")
    for side, s in (("l", 1), ("r", -1)):
        for z, y, x, long, r in ((-0.005, 1.500, 0.235, 0.100, 0.052), (-0.010, 1.440, 0.285, 0.062, 0.042)):
            a = G(s * x, y, z)
            spine(c, curl(a - G(s * 0.05, 0.035, 0), a + G(s * long * 0.55, 0.005, -0.005), a + G(s * long * 0.95, long * 0.75, -0.035)), r, CINDER, f"ua_{side}", 0.22)

    def collar(u, v):
        """Higher behind than in front, and open at the throat."""
        a = math.pi + (0.5 - u) * 4.3
        back = 0.5 - 0.5 * math.cos(a)
        o = 0.108 + 0.022 * v
        return G(math.sin(a) * o, 1.512 - 0.028 * math.cos(a) + (0.030 + 0.045 * back) * v, math.cos(a) * (o - 0.006) - 0.010)
    cloth_shell(c, collar, 26, 4, lambda u, v, p: shade(CINDER, (1.0 + 0.5 * noise.noise(p * 24)) * (1.7 if v > 0.95 else 1)), SCORCHED, 0.005, "chest")


def ember_crest():
    """Flames off the crown of the helm, raked back."""
    c = piece("ember_crest")
    cz = -0.014
    for k in range(5):
        t = -0.50 + 0.40 * k  # from over the brow to behind
        root = G(0, 1.800 + 0.118 * math.cos(t), cz - math.sin(t) * 0.120)
        out, back = (root - G(0, 1.79, cz)).normalized(), G(0, 0, -1)
        long = (0.034, 0.052, 0.064, 0.060, 0.044)[k]
        spine(c, curl(root - out * 0.02, root + out * long * 0.7, root + out * long * 0.75 + (back * 0.9 + UP * 0.15).normalized() * long * 1.0), 0.036, CINDER, "head", 0.22)


CHARRED, LINING = of("cloth", (0.044, 0.027, 0.025)), of("cloth", (0.150, 0.030, 0.014))


def cloak():
    """The Emberward Cloak: a mantle over the shoulders, and what hangs from under it down the back. It goes under whatever is carried there."""
    c, rnd = piece("cloak"), random.Random(21)
    v, f, weights = worn_over("plate")
    body = [sum(x for b, x in w.items() if b in ("hips", "spine", "chest", "th_l", "th_r")) > 0.6 for w in weights]
    tree = BVHTree.FromPolygons(v, [q for q in f if all(body[i] for i in q)])
    # Flames have been at the hem, and left it uneven.
    teeth = [rnd.uniform(-1, 1) for _ in range(60)]
    tooth = lambda u: (lambda i, k: teeth[i] * (1 - k) + teeth[i + 1] * k)(int(u * 50), u * 50 % 1)
    wide = lambda y: 0.165 + 0.045 * min(1, max(0, (1.46 - y) / 0.3)) + 0.125 * max(0, (1.10 - y) / 0.75) ** 1.2
    swell = lambda u, t: math.sin(u * 17.0 + 0.6) * 0.65 + math.sin(u * 29 + 2 + t) * 0.35

    def rest(x, y):
        """Where the back is."""
        hit = tree.ray_cast(G(x, y, -1), G(0, 0, 1))[0]
        return -hit.y if hit else -0.09

    def hangs(u, t):
        x = (u - 0.5) * 2
        y = 1.480 - 1.135 * t - (0.045 * tooth(u) + 0.030 * abs(x)) * max(0, (t - 0.75) / 0.25) ** 2
        down = max(0, (1.15 - y) / 0.8)
        z = -0.150 - 0.100 * down - 0.045 * x * x * (down - 0.55) + 0.012 * x * x
        z += swell(u, t) * (0.005 + 0.027 * down)
        across = x * wide(y)
        if y > 0.66:  # clear of the mail, which swings a little too
            z = min(z, min(rest(across * q, h) for q in (0.5, 0.8, 1.0) for h in (y, y + 0.05)) - 0.011 - 0.020 * min(1, down * 2.5))
        return G(across, y, z)

    def carried(p):
        y = p.z
        one = min(1, max(0, (1.24 - y) / 0.20))
        two = min(1, max(0, (0.90 - y) / 0.22))
        return {b: w for b, w in (("chest", 1 - one), ("cape_1", one * (1 - two)), ("cape_2", one * two)) if w > 0.001}

    def worn(u, t, p):
        burnt = max(0, (t - 0.72) / 0.28)
        fold = 0.85 + 0.30 * swell(u, t)
        return shade(mix(CHARRED, (0.016, 0.010, 0.009, "cloth"), burnt), fold * (1 + 0.45 * noise.noise(p * 13)))
    cloth_shell(c, hangs, 50, 34, worn, lambda u, t, p: shade(LINING, (1 - 0.6 * t) * (0.9 + 0.3 * swell(u, t))), 0.005, carried, G(0, 0, -1))

    middle = G(0, 1.37, -0.01)

    def far(a, e):
        d = G(-math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e))
        hit = tree.ray_cast(middle + d * 0.6, -d, 0.58)[0]
        return d, (hit - middle).dot(d) if hit else 0.16

    nu, nv, most = 46, 9, 2.25  # how far round it comes: to the collarbones
    ways = [[far((0.5 - i / nu) * 2 * most, 1.10 - (0.62 + 0.50 * max(0, math.cos((0.5 - i / nu) * 2 * most)) + 0.16 * abs(i / nu - 0.5)) * j / nv) for i in range(nu + 1)] for j in range(nv + 1)]
    R = [[r for _, r in row] for row in ways]
    for _ in range(14):  # cloth lies across the hollows
        R = [[max(R[j][i], (R[j][max(i - 1, 0)] + R[j][min(i + 1, nu)] + R[max(j - 1, 0)][i] + R[min(j + 1, nv)][i]) / 4) for i in range(nu + 1)] for j in range(nv + 1)]

    def mantle(u, t):
        i, j = round(u * nu), round(t * nv)
        d, _ = ways[j][i]
        return middle + d * (R[j][i] + 0.014 + (0.007 * math.sin(u * 41) + 0.006) * t) - UP * 0.020 * teeth[i] * (t > 0.95)

    def over(p):
        k = min(0.45, max(0, (abs(p.x) - 0.150) / 0.09))
        return {"chest": 1 - k, "ua_l" if p.x > 0 else "ua_r": k} if k > 0 else {"chest": 1.0}
    cloth_shell(c, mantle, nu, nv, lambda u, t, p: shade(CHARRED, (1.25 + 0.3 * math.sin(u * 41)) * (1 + 0.45 * noise.noise(p * 15)) * (1 - 0.45 * (t > 0.95))), LINING, 0.006, over)
    # A collar that stands up behind the neck, higher than the armor's own
    top = [mantle(i / nu, 0) for i in range(nu + 1)]

    def collar(u, t):
        p = top[round(u * nu)]
        out = G(p.x, 0, -p.y).normalized()
        behind = max(0, 1 - abs(u - 0.5) * 2) ** 0.6
        return p - out * 0.006 + UP * (0.012 + 0.062 * behind) * t + out * 0.016 * t * t
    cloth_shell(c, collar, nu, 4, lambda u, t, p: shade(CHARRED, (1.5 if t > 0.9 else 1.15) * (1 + 0.4 * noise.noise(p * 18))), LINING, 0.006, "chest")
    # Two clasps with a live coal in each, and a chain between them
    ends = [mantle(u, 0.45) for u in (0.022, 0.978)]
    for p in ends:
        n = (p - middle).normalized()
        at = p + n * 0.006
        lathe(c, at, n, [(-0.006, 0.0), (-0.006, 0.025), (0.001, 0.0285), (0.006, 0.026), (0.006, 0.019), (0.003, 0.018)], shade(BRASS, 0.85), "chest", 16)
        side = n.cross(UP).normalized()
        q = at + n * 0.004
        c.lump((q.x, q.z, -q.y), (0.0175, 0.0175, 0.0115), of("gloss", (1.0, 0.30, 0.05)), "chest", 7, 12)
    a, b = ends
    for k in range(17):
        t = (k + 0.5) / 17
        on = lambda t: a.lerp(b, t) - UP * 0.034 * math.sin(t * math.pi) + G(0, 0, 0.040 * math.sin(t * math.pi) + 0.006)
        p, way = on(t), (on(t + 0.02) - on(t - 0.02)).normalized()
        flat = (way.cross(G(0, 0, 1)) + G(0, 0, 1) * (1 if k % 2 else -1)).normalized()
        c.b.tube([p + way * math.cos(q / 7 * math.tau) * 0.0095 + flat * math.sin(q / 7 * math.tau) * 0.0055 for q in range(8)], [0.0022] * 8, 4, BRASS)
    c.tie("chest")


def axe(place, name):
    """A bearded head on an ash haft, held by a wedge and two straps."""
    h = Held(name, **place)
    whittled(h, [(-0.016, -0.172, 0.0215), (-0.010, -0.150, 0.0205), (-0.002, -0.105, 0.0165), (0.003, 0.0, 0.0165), (0.005, 0.12, 0.0170), (0.004, 0.30, 0.0180), (0.0, 0.42, 0.0185), (0, 0.548, 0.0175)])
    wound(h, -0.080, 0.060, 0.0190, OLD_LEATHER, 7)
    J = 6

    def slab(x, low, high, t, curve=0.0, tip=1.0):
        """The head cut across at x: how high it stands there, and how thick it is."""
        ys = [low + (high - low) * j / J for j in range(J + 1)]
        bow = lambda j: x - curve * (2 * j / J - 1) ** 2
        side = lambda j: t * (1 if 0 < j < J else 0.6)
        return [h.P(bow(j), ys[j], side(j)) for j in range(J + 1)] + [h.P(bow(j), ys[j], -side(j)) for j in range(J, -1, -1)]
    iron = lambda p, i, k: shade(STEEL, (0.95 if k not in (J, 2 * J + 1) else 1.5) + 0.55 * noise.noise(p * 21) + 0.25 * noise.noise(p * 70))
    loft(h.c, [slab(-0.052, 0.447, 0.517, 0.0165), slab(-0.047, 0.445, 0.519, 0.0190), slab(-0.026, 0.446, 0.520, 0.0215), slab(0.000, 0.440, 0.526, 0.0255), slab(0.022, 0.446, 0.520, 0.0205),
               slab(0.045, 0.450, 0.520, 0.0140), slab(0.072, 0.440, 0.530, 0.0105), slab(0.102, 0.412, 0.553, 0.0085, 0.004), slab(0.134, 0.374, 0.583, 0.0070, 0.012)], iron, h.bone)
    loft(h.c, [slab(0.134, 0.374, 0.583, 0.0070, 0.012), slab(0.158, 0.366, 0.592, 0.0004, 0.018)], lambda p, i, k: shade(STEEL_EDGE, (1.25 if i else 0.75) + 0.35 * noise.noise(p * 40)), h.bone, True, False)
    for s in (-1, 1):  # straps down the haft
        loft(h.c, [[h.P(x * w, y, s * z) for x, z in ((-1, 0.0125), (-0.7, 0.0185), (0.7, 0.0185), (1, 0.0125))] for y, w in ((0.455, 0.011), (0.375, 0.0095), (0.352, 0.0085), (0.342, 0.003))], DARK_STEEL, h.bone)
        for y in (0.420, 0.368):
            rivet(h.c, h.P(0, y, s * 0.0190), 0.0042, STEEL, h.bone)
    forged(h, [(-0.010, 0.553, 0.0035, 0.009), (0.010, 0.553, 0.0035, 0.009)], DARK_STEEL)


def rivet(c, at, r, color, bone=None):
    q = (at.x, at.z, -at.y)
    c.lump(q, (r, r, r), color, bone, 4, 6)


def pickaxe():
    """One end drawn to a point, the other to a chisel."""
    h = Held("pickaxe", **FIST)
    whittled(h, [(0, -0.200, 0.0215), (0, -0.180, 0.0205), (0, -0.120, 0.0165), (0.002, 0.05, 0.0165), (0.003, 0.25, 0.0175), (0, 0.44, 0.0190), (0, 0.52, 0.0225), (0, 0.592, 0.0255)])
    wound(h, -0.090, 0.050, 0.0190, OLD_LEATHER, 7)
    iron = lambda p, i, k: shade(STEEL, (0.90 if k % 2 else 1.35) + 0.55 * noise.noise(p * 21) + 0.25 * noise.noise(p * 60))
    spots = [(-0.304, 0.462, 0.0025, 0.0235), (-0.285, 0.477, 0.0065, 0.0225), (-0.235, 0.510, 0.0120, 0.0165), (-0.160, 0.541, 0.0165, 0.0150), (-0.080, 0.556, 0.0205, 0.0165), (-0.040, 0.558, 0.0270, 0.0250), (0, 0.558, 0.0300, 0.0330),
             (0.040, 0.558, 0.0270, 0.0250), (0.080, 0.556, 0.0205, 0.0165), (0.160, 0.541, 0.0165, 0.0145), (0.235, 0.508, 0.0120, 0.0110), (0.285, 0.470, 0.0070, 0.0068), (0.312, 0.443, 0.0010, 0.0010)]
    rows = []
    for i, (x, y, w, t) in enumerate(spots):
        a, b = spots[max(i - 1, 0)], spots[min(i + 1, len(spots) - 1)]
        rows.append(squared(h.P(x, y), h.Z.cross((h.X * (b[0] - a[0]) + h.Y * (b[1] - a[1])).normalized()), h.Z, w, t, 0.45))
    loft(h.c, rows, lambda p, i, k: mix(iron(p, i, k), STEEL_EDGE, 0.75 if i in (0, 1, len(spots) - 1, len(spots) - 2) else 0), h.bone)
    for s in (-1, 1):
        loft(h.c, [[h.P(x * w, y, s * z) for x, z in ((-1, 0.0125), (-0.7, 0.0185), (0.7, 0.0185), (1, 0.0125))] for y, w in ((0.535, 0.012), (0.450, 0.0100), (0.425, 0.0090), (0.414, 0.003))], DARK_STEEL, h.bone)
        for y in (0.505, 0.445):
            rivet(h.c, h.P(0, y, s * 0.0195), 0.0044, STEEL, h.bone)


def hammer():
    """For the forge and for putting up the camp: a flat face, and a wedge behind it."""
    h = Held("hammer", **FIST)
    whittled(h, [(0, -0.110, 0.0205), (0, -0.092, 0.0195), (0, -0.045, 0.0160), (0, 0.06, 0.0165), (0, 0.20, 0.0150), (0, 0.33, 0.0165), (0, 0.440, 0.0175)])
    wound(h, -0.070, 0.055, 0.0185, OLD_LEATHER, 6)
    spots = [(-0.098, 0.0040, 0.0300), (-0.090, 0.0085, 0.0310), (-0.048, 0.0240, 0.0290), (-0.030, 0.0300, 0.0290), (0.030, 0.0300, 0.0290), (0.044, 0.0250, 0.0250), (0.056, 0.0260, 0.0260), (0.064, 0.0310, 0.0310), (0.086, 0.0310, 0.0310), (0.091, 0.0270, 0.0270)]
    worn = lambda p, i, k: mix(shade(STEEL, (0.80 if k % 2 else 1.30) + 0.55 * noise.noise(p * 21) + 0.3 * noise.noise(p * 70)), STEEL_EDGE, 0.7 if i in (0, len(spots) - 1) else 0.25 if i > 6 else 0)
    loft(h.c, [squared(h.P(x, 0.405), h.Y, h.Z, w, t, 0.5) for x, w, t in spots], worn, h.bone)
    for y in (0.369, 0.436):  # collars where the haft goes through
        lathe(h.c, h.P(0, y), h.Y, [(-0.007, 0.0185), (-0.004, 0.0225), (0.004, 0.0225), (0.007, 0.0185)], DARK_STEEL, h.bone, 10)
    forged(h, [(-0.010, 0.445, 0.0035, 0.009), (0.010, 0.445, 0.0035, 0.009)], DARK_STEEL)


def fishing_rod():
    """A peeled sapling, whipped with cord where the line runs, and a reel to wind it on. Its far end is found in code by being the farthest out."""
    h = Held("rod", **FIST)
    knots = [(0.35, 1.16), (0.71, 1.18), (1.12, 1.20), (1.52, 1.25)]
    reach = [-0.30, -0.12, 0.15, *(y + d for y, _ in knots for d in (-0.02, 0, 0.02)), 1.75, 1.95]
    thin = lambda y: 0.0165 - 0.0125 * ((y + 0.3) / 2.25) ** 0.9
    whittled(h, [(0.006 * math.sin(y * 2.6) - 0.004 * y, y, thin(y) * next((k for at, k in knots if at == y), 1)) for y in reach], 8, WOOD, 1.0)
    wound(h, -0.285, -0.265, 0.0195, HEMP, 3, oval=1.0)
    wound(h, -0.10, 0.09, 0.0190, OLD_LEATHER, 9, oval=1.0)
    lean = lambda y: 0.006 * math.sin(y * 2.6) - 0.004 * y
    for y in (0.50, 0.92, 1.33, 1.70):
        wound(h, y - 0.012, y + 0.012, thin(y) + 0.0022, HEMP, 3, 7, oval=1.0, lean=lean(y))
        r = 0.011 - 0.003 * y
        h.rod([(lean(y) + thin(y) + r + math.cos(t) * r, y + math.sin(t) * 0.002, math.sin(t) * r) for t in (k / 10 * math.tau for k in range(11))], [0.0016] * 11, DARK_STEEL, 4)
    # The reel, on a foot bound to the rod
    at = h.P(0.046, 0.150)
    forged(h, [(0.014, 0.120, 0.004, 0.006), (0.018, 0.150, 0.010, 0.006), (0.044, 0.150, 0.009, 0.005)], DARK_STEEL)
    lathe(h.c, at, h.Z, [(-0.020, 0.0), (-0.020, 0.030), (-0.016, 0.031), (-0.015, 0.017), (0.015, 0.017), (0.016, 0.031), (0.020, 0.030), (0.020, 0.0)], WOOD, h.bone, 14)
    lathe(h.c, at, h.Z, [(-0.0145, 0.016), (-0.0135, 0.023), (-0.005, 0.0245), (0.005, 0.0235), (0.0135, 0.024), (0.0145, 0.016)], HEMP, h.bone, 12)
    h.rod([(0.046, 0.150, 0.018), (0.046, 0.150, 0.028), (0.054, 0.168, 0.030), (0.060, 0.178, 0.030)], [0.004, 0.004, 0.0032, 0.0032], DARK_STEEL, 6)
    lathe(h.c, h.P(0.059, 0.177, 0.040), h.Z, [(-0.011, 0.0), (-0.010, 0.0045), (0.0, 0.0062), (0.010, 0.0050), (0.012, 0.0)], OLD_LEATHER, h.bone, 8)
    for y in (0.118, 0.182):
        wound(h, y - 0.010, y + 0.010, 0.0175, HEMP, 3, oval=1.0)
    h.done()


def scabbard(place, name):
    """Wherever the sword is carried, with what holds it there: a strap on the back, a loop on the belt."""
    h = Held(name, **place)
    n = 14

    def row(y, w, t, keel=0.0):
        """Rounder in the middle, where the wood under the leather is thickest."""
        return [h.P(math.cos(a) * w, y, math.sin(a) * t * (1 + keel * abs(math.sin(a)) ** 6)) for a in (k / n * math.tau for k in range(n))]
    wide = lambda y: 0.0360 - 0.0090 * (y - 0.13) / 0.72
    leather = lambda p, i, k: shade(LEATHER, 0.82 + 0.5 * noise.noise(p * 19) + 0.3 * noise.noise(p * 60) + (0.35 if k in (0, n // 2) else 0))
    loft(h.c, [row(y, wide(y), wide(y) * 0.44, 0.22) for y in (0.120, 0.20, 0.30, 0.42, 0.54, 0.66, 0.78, 0.86)], leather, h.bone, False, False)
    iron = lambda y0, y1, more, color=DARK_STEEL: loft(h.c, [row(y, wide(y) + m, (wide(y) + m) * 0.48, 0.2) for y, m in ((y0, more * 0.2), (y0 + 0.003, more), (y1 - 0.003, more), (y1, more * 0.2))], color, h.bone, False, False)
    loft(h.c, [row(0.116, 0.029, 0.010), row(0.114, 0.036, 0.0165), row(0.117, 0.0405, 0.0195), row(0.124, 0.0405, 0.0195), row(0.127, 0.0380, 0.0175), row(0.158, 0.0375, 0.0172), row(0.162, 0.0385, 0.0185), row(0.167, 0.0385, 0.0185), row(0.169, 0.0350, 0.0160)], DARK_STEEL, h.bone, False)
    loft(h.c, [row(0.790, 0.0270, 0.0125), row(0.793, 0.0315, 0.0155), row(0.800, 0.0315, 0.0155), row(0.803, 0.0298, 0.0142), row(0.870, 0.0275, 0.0130), row(0.900, 0.0190, 0.0110), row(0.912, 0.0095, 0.0085), row(0.916, 0.0100, 0.0095), row(0.924, 0.0090, 0.0085), row(0.929, 0.0020, 0.0020)], DARK_STEEL, h.bone, False)
    for y in (0.235, 0.590):
        iron(y - 0.015, y + 0.015, 0.0052, OLD_LEATHER)
        iron(y - 0.004, y + 0.004, 0.0068, LEATHER)
    if h.bone != "chest":
        for y in (0.15, 0.24):
            h.rod([(0, y), (0.05, y - 0.02), (0.075, y - 0.035)], [0.012, 0.012, 0.012], LEATHER, 6)
        h.done()


def shield(place, name, held):
    """Planks, an iron rim and boss, and a good many cuts. When `held`, a strap for the arm and a bar for the hand are behind it."""
    h = Held(name, **place)
    R, rnd = 0.285, random.Random(4)
    bulge = lambda x, y: 0.045 * (1 - (x * x + y * y) / (R * R))
    for k in range(7):
        x0, x1 = (-R + k * 2 * R / 7 + 0.0015, -R + (k + 1) * 2 * R / 7 - 0.0015)
        tone, seed = shade(of("wood", (0.092, 0.060, 0.038)), rnd.uniform(0.75, 1.3)), rnd.uniform(0, 9)
        for s, off in ((1, 0), (-1, -0.016)):
            P, C, N = [], [], []
            for j in range(13):
                for q in range(4):  # the long edges are worn round
                    x = x0 + (x1 - x0) * (0, 0.10, 0.90, 1)[q]
                    y = math.sqrt(max(0, R * R - min(R, abs(x)) ** 2)) * (j / 6 - 1)
                    P.append(h.P(x, y, bulge(x, y) + off - s * (0.0035 if q in (0, 3) else 0)))
                    N.append(h.Z * s + h.X * (-0.7, -0.15, 0.15, 0.7)[q])
                    grain = 0.5 * noise.noise(V((x * 75, y * 5, seed))) + 0.35 * noise.noise(V((x * 190, y * 9, seed)))
                    C.append(shade(tone, (1 if s > 0 else 0.6) * (0.55 if q in (0, 3) else 1) * (0.95 + grain) * (1 - 0.35 * (j in (0, 12)))))
            h.c.b.add(P, C, N, [(4 * j + q, 4 * j + q + 1, 4 * j + q + 5, 4 * j + q + 4) for j in range(12) for q in range(3)])
    T = [k / 40 * math.tau for k in range(41)]
    out = lambda t, r, z: h.P(math.cos(t) * r, math.sin(t) * r, z)
    iron = shade(STEEL, 0.75)
    # The rim, folded over the ends of the planks
    fold = [(R - 0.020, 0.0085), (R - 0.004, 0.0085), (R + 0.006, 0.003), (R + 0.007, -0.006), (R + 0.006, -0.015), (R - 0.004, -0.0205), (R - 0.018, -0.0205)]
    P = [out(t, r, z + (0.006 if r < R - 0.01 and z > 0 else 0)) for r, z in fold for t in T]
    N = [h.Z * z + (out(t, 1, 0) - h.o) * r for r, z in ((0, 1), (0.4, 1), (1, 0.6), (1, 0), (1, -0.6), (0.4, -1), (0, -1)) for t in T]
    h.c.b.add(P, [shade(iron, 0.95 + 0.5 * noise.noise(p * 16) + 0.25 * noise.noise(p * 50)) for p in P], N, [(j * 41 + k, j * 41 + k + 1, (j + 1) * 41 + k + 1, (j + 1) * 41 + k) for j in range(6) for k in range(40)])
    for k in range(12):
        rivet(h.c, out((k + 0.5) / 12 * math.tau, R - 0.011, 0.0145), 0.0048, STEEL, h.bone)
    for t in (0, math.pi / 2):
        L = [-R + 0.01 + k * (R - 0.01) / 6 for k in range(13)]
        pts = [(math.cos(t) * r, math.sin(t) * r) for r in L]
        band(h.c, [h.P(x, y, bulge(x, y) + 0.004) for x, y in pts], [h.Z] * 13, 0.034, shade(STEEL, 0.7), h.bone)
        for r in (-0.205, -0.125, 0.125, 0.205):
            x, y = math.cos(t) * r, math.sin(t) * r
            rivet(h.c, h.P(x, y, bulge(x, y) + 0.0085), 0.0052, STEEL, h.bone)
    lathe(h.c, h.P(0, 0, 0.044), h.Z, [(0.0, 0.098), (0.004, 0.097), (0.005, 0.076), (0.007, 0.071), (0.020, 0.069), (0.034, 0.060), (0.046, 0.043), (0.053, 0.022), (0.055, 0.010), (0.062, 0.008), (0.064, 0.0)], lambda p, i, k: shade(STEEL, (0.75 if i < 3 else 1.1) + 0.5 * noise.noise(p * 24)), h.bone, 20)
    for k in range(8):
        rivet(h.c, out((k + 0.5) / 8 * math.tau, 0.087, 0.050), 0.0050, STEEL, h.bone)
    for k in range(9):  # sword cuts
        x, y, a = rnd.uniform(-0.18, 0.18), rnd.uniform(-0.18, 0.18), rnd.uniform(0, 3)
        d = (math.cos(a) * 0.045, math.sin(a) * 0.045)
        h.rod([(x - d[0], y - d[1], bulge(x, y) + 0.000), (x, y, bulge(x, y) + 0.001), (x + d[0], y + d[1], bulge(x, y))], [0.0005, 0.004, 0.0005], (0.24, 0.17, 0.11), 4)
    h.done()
    if not held:
        return
    for y in (0.130, -0.095):  # battens across the planks
        L = math.sqrt(R * R - y * y) - 0.03
        rows = [squared(h.P(x, y, bulge(x, y) - 0.021), h.Y, h.Z, 0.016, 0.007, 0.5) for x in (L * (k / 4 - 1) for k in range(9))]
        loft(h.c, rows, shade(of("wood", WOOD), 0.7), h.bone)
        for x in (-0.16, -0.07, 0.07, 0.16):
            rivet(h.c, h.P(x, y, bulge(x, y) - 0.0285), 0.0045, DARK_STEEL, h.bone)
    turn = [(k / 14 - 0.5) * 3.5 for k in range(15)]
    loop = lambda t: (math.sin(t) * 0.072, 0.040 - 0.090 * max(-0.2, math.cos(t)) - 0.016)
    band(h.c, [h.P(loop(t)[0], 0.055, loop(t)[1]) for t in turn], [h.X * math.sin(t) - h.Z * math.cos(t) for t in turn], 0.042, OLD_LEATHER, h.bone, h.Y)
    h.rod([(-0.085, -0.150, 0.018), (-0.075, -0.153, -0.020), (-0.045, -0.155, -0.036), (0.045, -0.155, -0.036), (0.075, -0.153, -0.020), (0.085, -0.150, 0.018)], [0.007, 0.008, 0.011, 0.011, 0.008, 0.007], LEATHER, 8)
    h.done()


def satchel():
    """The wolfhide satchel from the forge, low on the back."""
    c = piece("satchel")
    rnd = random.Random(6)
    P, N, W = skin_of(c, [Lump("hips", (0.0, 1.03, -0.205), (0.150, 0.092, 0.068)), Lump("hips", (0.0, 0.995, -0.195), (0.140, 0.075, 0.075))], 0.012, 3, 800, coat, bone="hips")
    flap = [i for i in range(len(P)) if P[i].z > 1.0 or P[i].y > 0.24]
    fur(c, [P[i] for i in flap], [N[i] for i in flap], [W[i] for i in flap], 330, 0.072, rnd)
    for s in (-1, 1):
        x = s * 0.075
        pts = [G(x, 1.075, -0.120), G(x, 1.130, -0.190), G(x, 1.085, -0.268), G(x, 0.99, -0.284), G(x, 0.94, -0.262)]
        band(c, pts, [G(0, 0.6, 1), G(0, 1, -0.2), G(0, 0.6, -1), G(0, 0, -1), G(0, -0.5, -1)], 0.026, LEATHER, "hips")
        buckle(c, G(x, 0.995, -0.287), G(0, 0, -1), 0.030, BRASS, "hips")


NIGHT = of("leather", (0.030, 0.046, 0.092))


def bottomless():
    """The artificer's pack, where the satchel would be. Neater than anything from a forge, and the flap has never quite shut: there is more in it than it holds."""
    c = piece("bottomless")
    mid = -0.214
    hide = lambda p, i, k: shade(NIGHT, 0.85 + 0.45 * noise.noise(p * 11) + 0.3 * noise.noise(p * 43))
    row = lambda y, w, d: squared(G(0, y, mid), G(1, 0, 0), G(0, 0, -1), w, d, 0.45)
    # Full at the bottom, and drawn in under the mouth
    loft(c, [row(y, w, d) for y, w, d in ((0.897, 0.002, 0.001), (0.898, 0.085, 0.040), (0.902, 0.118, 0.058), (0.916, 0.140, 0.072), (0.950, 0.150, 0.079), (1.010, 0.152, 0.081), (1.070, 0.147, 0.077), (1.120, 0.138, 0.070), (1.146, 0.134, 0.067), (1.150, 0.129, 0.062), (1.120, 0.126, 0.059))], hide, "hips", False, False)
    edge = shade(BRASS, 1.25)
    loft(c, [row(y, w, d) for y, w, d in ((1.138, 0.1350, 0.0680), (1.139, 0.1390, 0.0720), (1.149, 0.1385, 0.0715), (1.151, 0.1330, 0.0660))], edge, "hips", False, False)
    # The flap, hinged by the spine and standing off the mouth
    path = [(1.085, -0.139), (1.140, -0.139), (1.172, -0.150), (1.190, -0.185), (1.190, -0.232), (1.172, -0.278), (1.135, -0.303), (1.085, -0.308), (1.040, -0.305)]
    pts = [G(0, y, z) for y, z in path]
    way = [(pts[min(i + 1, 8)] - pts[max(i - 1, 0)]).normalized() for i in range(9)]
    out = [d.cross(G(1, 0, 0)).normalized() for d in way]
    out = [n if (p - G(0, 1.08, mid)).dot(n) > 0 else -n for p, n in zip(pts, out)]
    wide = (0.120, 0.134, 0.142, 0.146, 0.147, 0.146, 0.142, 0.132, 0.104)
    loft(c, [squared(p, G(1, 0, 0), n, w, 0.0065, 0.5) for p, n, w in zip(pts, out, wide)], lambda p, i, k: shade(hide(p, i, k), 1.25), "hips")
    for s in (-1, 1):
        # Piping down both sides of the flap, straps, and a brass corner at each foot
        c.b.tube([p + G(s * w, 0, 0) for p, w in zip(pts, wide)], [0.0048] * 9, 6, edge)
        c.tie("hips")
        x = s * 0.078
        band(c, [G(x, p.z, -p.y) + n * 0.011 for p, n in zip(pts[1:], out[1:])] + [G(x, 0.985, -0.302), G(x, 0.935, -0.297)], out[1:] + [G(0, 0, -1)] * 2, 0.024, OLD_LEATHER, "hips")
        buckle(c, G(x, 1.000, -0.305), G(0, 0, -1), 0.032, edge, "hips")
        c.lump((s * 0.128, 0.922, -0.272), (0.022, 0.024, 0.020), edge, "hips", 8, 12)
    # A star of eight points, the mark on everything he makes
    at = G(0, 1.088, -0.3175)
    for k in range(8):
        a, r = k * math.pi / 4, 0.030 if k % 2 == 0 else 0.017
        c.b.tube([at, at + G(math.sin(a) * r * 0.45, math.cos(a) * r * 0.45, 0), at + G(math.sin(a) * r, math.cos(a) * r, 0.002)], [0.0050, 0.0034, 0.0006], 5, edge)
    c.tie("hips")
    # What gets out. The game lights this one by itself.
    c = piece("bottomless_light")
    loft(c, [row(y, w, d) for y, w, d in ((1.128, 0.127, 0.060), (1.140, 0.100, 0.046), (1.146, 0.050, 0.022), (1.147, 0.002, 0.001))], (0.55, 0.80, 1.0), "hips", False, False)
    for name in ("bottomless", "bottomless_light"):  # up against the back
        b = PIECES[name].b
        b.v[:] = [p + G(0, 0, 0.024) for p in b.v]


def amulet(over):
    """The Morvane Amulet on its chain, lying on top of whatever is worn on the chest."""
    c = piece(f"amulet_{over}")
    v, f, _ = worn_over(over)
    tree = BVHTree.FromPolygons(v, f)

    def on(x, y, off=0.006):
        hit = tree.ray_cast(G(x, y, 1), G(0, 0, -1))[0]
        return G(x, y, (-hit.y if hit else 0.08) + off)

    gold = of("metal", (0.300, 0.205, 0.070))
    face = [on(0, 1.352 + d, 0.010) for d in (-0.03, 0, 0.03)]
    m = max(face, key=lambda p: -p.y) * 1.0
    m = G(0, 1.352, -m.y)
    for s in (-1, 1):
        path = [on(s * 0.062 * (1 - t) ** 0.8, 1.505 - 0.118 * t, 0.008) for t in (k / 24 for k in range(25))]
        for _ in range(6):  # a chain hangs taut over the hollows
            path = [path[0]] + [max((path[k - 1] + path[k + 1]) / 2, path[k], key=lambda p: -p.y) * 0.5 + (path[k - 1] + path[k + 1]) / 4 for k in range(1, 24)] + [m + G(s * 0.004, 0.036, 0)]
        run = [0.0]
        for a, b in zip(path, path[1:]):
            run.append(run[-1] + (b - a).length)
        links = round(run[-1] / 0.0105)
        for k in range(links):
            d = (k + 0.5) / links * run[-1]
            i = next(i for i in range(24) if run[i + 1] >= d)
            p, way = path[i].lerp(path[i + 1], (d - run[i]) / (run[i + 1] - run[i])), (path[i + 1] - path[i]).normalized()
            flat = way.cross(G(0, 0, 1)).normalized()
            wide = (flat + way.cross(flat) * (1 if k % 2 else -1)).normalized()  # each is turned from the last
            c.b.tube([p + way * math.cos(t) * 0.0070 + wide * math.sin(t) * 0.0040 for t in (q / 6 * math.tau for q in range(7))], [0.0015] * 7, 3, gold)
    out = G(0, 0, 1)
    c.b.tube([m + G(math.cos(t) * 0.006, 0.037 + math.sin(t) * 0.006, 0) for t in (q / 10 * math.tau for q in range(11))], [0.0022] * 11, 5, gold)
    lathe(c, m, out, [(-0.010, 0.0), (-0.010, 0.029), (-0.006, 0.0335), (0.000, 0.0345), (0.004, 0.0330), (0.0055, 0.0305), (0.0035, 0.0285), (0.0035, 0.0245), (0.0065, 0.0230), (0.0080, 0.0205), (0.0070, 0.0)], lambda p, i, k: shade(gold, (0.55 if i in (6, 7) else 1.1) + 0.3 * noise.noise(p * 60)), "chest", 24)
    for k in range(16):  # beads round the edge
        a = k / 16 * math.tau
        c.lump((m.x + math.cos(a) * 0.0265, m.z + math.sin(a) * 0.0265, -m.y + 0.0040), (0.0024, 0.0024, 0.0024), shade(gold, 1.3), "chest", 4, 5)
    for k in range(4):  # and claws that hold the stone
        a = (k + 0.5) / 4 * math.tau
        d = G(math.cos(a), math.sin(a), 0)
        c.b.tube([m + d * 0.0215 + out * 0.006, m + d * 0.0200 + out * 0.013, m + d * 0.0145 + out * 0.0175], [0.0026, 0.0024, 0.0012], 5, gold)
    c.tie("chest")
    c.lump((m.x, m.z, -m.y + 0.008), (0.0185, 0.0200, 0.0120), of("gloss", (0.10, 0.62, 0.40)), "chest", 8, 14)


# The bow. In hand it stands upright, aimed ahead, when the arm is where a full draw puts it.
AIMED = dict(at=(0.332, 0.853, 0.045), along=(0.05, 0, 1), edge=(0.53, -0.85, 0))
# On the back the limbs curve in around the shoulders, and the string lies next to the body.
WORN = dict(at=(0.02, 1.30, -0.335), along=(-0.42, 0.91, 0.0), edge=(0, 0, -1))
NEW_YEW, HEMP = (0.190, 0.112, 0.058), of("cloth", (0.330, 0.310, 0.260))


def horn(b, e, way, back):
    """The tip of a limb, with a notch the string sits in."""
    way = (way.normalized() * 0.75 + back * 0.65).normalized()
    pale = of("bone", (0.36, 0.33, 0.26))
    b.tube([e + way * d for d in (-0.024, -0.020, -0.004, 0.000, 0.004, 0.016, 0.026)], [0.0085, 0.0110, 0.0105, 0.0078, 0.0100, 0.0070, 0.0025], 8, pale)
    b.tube([e + way * d for d in (-0.0022, 0.0022)], [0.0096, 0.0096], 8, HEMP)


def bow():
    """The bow with and without its string, which is either straight or held back by the right hand."""
    h = Held("bow", None, **AIMED)
    lo, hi = stave(h.c.b, h.o, h.Y, h.X, NEW_YEW, LEATHER)
    for e in (lo, hi):
        horn(h.c.b, e, (e - h.o).dot(h.Y) * h.Y, h.X)
    limb = lambda p: "bow_t" if (p - h.o).dot(h.Y) > 0 else "bow_b"

    def bends(p):
        k = max(0.0, min(1.0, (abs((p - h.o).dot(h.Y)) - 0.08) / 0.16))
        return {"hand_l": 1 - k, limb(p): k}

    h.c.tie(bends)
    for name, mid, held in (("bow_string", (lo + hi) / 2, "hand_l"), ("bow_drawn", G(-0.332, 0.853, 0.045), "hand_r")):
        c = piece(name)
        for tip in (lo, hi):
            c.b.tube([tip, mid], [0.0035, 0.0035], 4, HEMP)
        c.tie(lambda p: {held if (p - mid).length < 0.02 else limb(p): 1.0})
    w = Held("bow_back", "chest", **WORN)
    lo, hi = stave(w.c.b, w.o, w.Y, w.X, NEW_YEW, LEATHER)
    w.c.b.tube([lo, hi], [0.0035, 0.0035], 4, HEMP)
    for e in (lo, hi):
        horn(w.c.b, e, (e - w.o).dot(w.Y) * w.Y, w.X)
    w.done()


def quiver(name, bone, at, along, edge):
    """Stiff leather, laced up one side, with a cap on the bottom. On the back it hangs from a strap of its own."""
    h = Held(name, bone, at, along, edge)
    rnd = random.Random(14)
    n = 14
    row = lambda y, r, flat=0.86: [h.P(math.cos(a) * r, y, math.sin(a) * r * flat) for a in (k / n * math.tau for k in range(n))]
    hide = lambda p, i, k: shade(OLD_LEATHER, 0.80 + 0.55 * noise.noise(p * 13) + 0.3 * noise.noise(p * 47))
    loft(h.c, [row(y, r) for y, r in ((0.0, 0.040), (0.05, 0.0445), (0.13, 0.0475), (0.24, 0.0500), (0.34, 0.0525), (0.42, 0.0550), (0.447, 0.0575))], hide, h.bone, False)
    dark = shade(LEATHER, 0.7)
    loft(h.c, [row(y, r) for y, r in ((-0.012, 0.0), (-0.012, 0.030), (-0.007, 0.0420), (0.004, 0.0465), (0.046, 0.0490), (0.050, 0.0460))], dark, h.bone, False)
    loft(h.c, [row(y, r) for y, r in ((0.425, 0.0560), (0.427, 0.0600), (0.436, 0.0625), (0.448, 0.0625), (0.455, 0.0600), (0.452, 0.0540), (0.440, 0.0500))], dark, h.bone, False, False)
    loft(h.c, [row(0.441, 0.0520), row(0.30, 0.03)], of("leather", (0.012, 0.010, 0.009)), h.bone, False)
    for y in (0.110, 0.355):
        o = 0.0465 + 0.02 * y
        loft(h.c, [row(y + d, o + e) for d, e in ((-0.013, 0.001), (-0.012, 0.0050), (0.012, 0.0055), (0.013, 0.001))], LEATHER, h.bone, False, False)
        buckle(h.c, h.P(0, y, -0.86 * o + 0.006) if bone == "chest" else h.P(-o + 0.006, y), -h.Z if bone == "chest" else -h.X, 0.024, BRASS, h.bone)
    side = 0.45 if bone == "chest" else 0.9
    for k in range(9):  # the lacing
        y = 0.140 + k * 0.022
        q = lambda a, y: h.P(-math.cos(a) * (0.0495 + 0.02 * (y - 0.13)), y, -math.sin(a) * (0.0495 + 0.02 * (y - 0.13)) * 0.86)
        a = side + (0.09 if k % 2 else -0.09)
        h.c.b.tube([q(a, y), q(side, y + 0.011) - (h.o + h.Y * (y + 0.011) - q(side, y + 0.011)).normalized() * 0.002, q(2 * side - a, y + 0.022)], [0.0022] * 3, 4, HEMP)
    for k in range(8):
        a, r = k * 2.4, 0.0125 * math.sqrt(k + 0.5)
        x, z, top = math.cos(a) * r, math.sin(a) * r, rnd.uniform(0.59, 0.66)
        h.rod([(x, 0.35, z), (x * 1.6, top, z * 1.6)], [0.0042, 0.0042], WOOD, 5)
        at_ = lambda y: (x * (1 + 0.6 * (y - 0.35) / (top - 0.35)), z * (1 + 0.6 * (y - 0.35) / (top - 0.35)))
        for y in (top - 0.118, top - 0.022):  # bound with thread at both ends of the feathers
            u, v = at_(y)
            h.rod([(u, y - 0.005, v), (u, y + 0.005, v)], [0.0054, 0.0054], HEMP, 5)
        tip = at_(top)
        h.rod([(tip[0], top - 0.004, tip[1]), (tip[0], top + 0.004, tip[1]), (tip[0], top + 0.007, tip[1])], [0.0052, 0.0058, 0.0030], (0.36, 0.33, 0.26), 5)
        odd = shade((0.27, 0.255, 0.225), rnd.uniform(0.6, 1.1))
        for q in range(3):
            t = q * math.tau / 3 + k
            pts = []
            for y, w in ((-0.114, 0.003), (-0.098, 0.014), (-0.070, 0.021), (-0.036, 0.024), (-0.024, 0.017)):
                u, v = at_(top + y)
                pts += [h.P(u, top + y, v), h.P(u + math.cos(t) * w, top + y - w * 0.35, v + math.sin(t) * w)]
            out = (pts[1] - pts[0]).cross(pts[3] - pts[1])
            tone = [shade((0.10, 0.09, 0.08) if q == 0 else odd, 0.75 if i % 2 == 0 else 1.0 + 0.4 * noise.noise(p * 90)) for i, p in enumerate(pts)]
            for s in (1, -1):
                h.c.b.add(pts, tone, [out * s] * 10, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2)[::s] for i in range(4)])
    h.done()


# How far the back of the sculpted neck comes in, by height: it was as thick as the skull is deep, all the way down.
NAPE = [(1.495, 0.004), (1.540, 0.008), (1.570, 0.012), (1.600, 0.018), (1.620, 0.0175), (1.645, 0.0085), (1.660, 0.0025), (1.672, 0.0)]
# And the collar after it.
COLLAR = [(1.490, 0.0), (1.520, 0.010), (1.570, 0.014)]


def slender(p, by=NAPE):
    """Hollows the nape under the hair, and leaves the throat as it is."""
    t = max(0.0, min(1.0, p.y / 0.075))
    return p - V((0, float(np.interp(p.z, *zip(*by))) * t * t * (3 - 2 * t), 0))


def main():
    noise.seed_set(1)
    for make in (hair, clothes, vest, plate, helm):
        make()
    for make, name in ((worn_blade, "worn_blade"), (iron_blade, "iron_blade"), (ember_blade, "ember_blade"), (axe, "axe")):
        make(FIST, name)
        make(SLUNG, f"{name}_back")
        make(HUNG if make is axe else HIP, f"{name}_hip")
    pickaxe()
    hammer()
    fishing_rod()
    scabbard(SLUNG, "scabbard")
    scabbard(HIP, "scabbard_hip")
    shield(dict(bone="fa_l", at=(0.365, 1.055, 0.015), along=(0.0, 1, 0), edge=(0, 0, -1)), "shield", True)
    shield(dict(bone="chest", at=(0.0, 1.345, -0.232), along=(0, 1, 0), edge=(-1, 0, 0)), "shield_back", False)
    satchel()
    bottomless()
    bow()
    quiver("quiver", "chest", (0.105, 1.135, -0.262), (-0.32, 0.95, 0.03), (1, 0, 0))
    quiver("quiver_hip", "hips", (-0.205, 0.79, -0.02), (0.10, 0.90, -0.38), (1, 0, 0))
    girdle("plate", 1.072, 0.046, LEATHER)
    girdle("jerkin", 1.072, 0.050, LEATHER)
    for worn in ("vest", "jerkin", "plate"):
        amulet(worn)
        baldric("strap", worn, 0.036, LEATHER)
        baldric("cord", worn, 0.026, OLD_LEATHER)
    tufts()
    ember_spines()
    ember_crest()
    cloak()
    for c in PIECES.values():  # the neck is drawn long, so the head comes down onto the shoulders
        for k, w in enumerate(c.weights):
            c.b.v[k] = c.b.v[k] - UP * 0.030 * (w.get("head", 0) + sum(x for bone, x in w.items() if bone in FACIAL) + 0.6 * w.get("neck", 0))
    for name, c in PIECES.items():
        assert len(c.weights) == len(c.b.v), name
        c.b.occlude(ground=False, reach=0.22, floor=0.5)
    # The clothes, vest and plate drawn here are only what the other pieces are fitted to: the ones he wears are sculpted.
    worn = {k: (c.b, c.weights) for k, c in PIECES.items() if k not in ("clothes", "vest", "plate")}
    export_parts(out_dir(""), "hero", worn, BONES + CAPE + HERO_FACE, made=["hero_face", "hero_clothes", "hero_vest", "hero_jerkin", "hero_plate"], mend={"hero_face": slender, "hero_clothes": lambda p: slender(p, COLLAR)})


if __name__ == "__main__":
    main()

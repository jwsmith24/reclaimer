"""Builds the wolf and the Mine Ogre in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/creatures.py

Writes public/models/creatures/*.glb: one skinned mesh each, colored per vertex. Bodies start
as overlapping lumps tied to bones, which are fused into one skin. There are no baked
animations: src/client/scene/creatures.ts poses the bones by name.
"""
import math
import random

import bpy
from mathutils import Vector as V, noise

from kit import UP, Builder, mix, out_dir, shade

OUT = out_dir("creatures")


def G(x, y, z):
    """Game axes: x to the creature's left, y up, z the way it faces."""
    return V((x, -z, y))


def both(name, *points):
    """A left (+x) and right (-x) copy of a bone or lump."""
    flip = lambda p: (-p[0], *p[1:]) if isinstance(p, tuple) else p
    return [(f"{name}_l", *points), (f"{name}_r", *map(flip, points))]


class Capsule:
    def __init__(self, bone, p0, r0, p1, r1):
        self.bone, self.a, self.ra, self.b, self.rb = bone, G(*p0), r0, G(*p1), r1

    def distance(self, p):
        d = self.b - self.a
        t = min(1, max(0, (p - self.a).dot(d) / max(1e-9, d.length_squared)))
        return (p - self.a - d * t).length - (self.ra + (self.rb - self.ra) * t)

    def points(self):
        return [self.a + n * self.ra for n in SPHERE] + [self.b + n * self.rb for n in SPHERE]


class Lump:
    """An ellipsoid; radii in game axes."""

    def __init__(self, bone, c, r):
        self.bone, self.c, self.r = bone, G(*c), V((r[0], r[2], r[1]))

    def distance(self, p):
        q = p - self.c
        k = V((q.x / self.r.x, q.y / self.r.y, q.z / self.r.z)).length
        return (k - 1) * min(self.r)

    def points(self):
        return [self.c + V((n.x * self.r.x, n.y * self.r.y, n.z * self.r.z)) for n in SPHERE]


def sphere_points(n=90):
    out = []
    for k in range(n):
        z = 1 - (2 * k + 1) / n
        r = math.sqrt(1 - z * z)
        out.append(V((r * math.cos(k * 2.39996), r * math.sin(k * 2.39996), z)))
    return out


SPHERE = sphere_points()


def fuse(parts, voxel, smooth, tris):
    """Melts the parts into one skin: points, normals and faces."""
    import bmesh

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm = bmesh.new()
    for part in parts:
        verts = [bm.verts.new(p) for p in part.points()]
        hull = bmesh.ops.convex_hull(bm, input=verts)
        loose = [v for v in {*hull["geom_interior"], *hull["geom_unused"]} if isinstance(v, bmesh.types.BMVert)]
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    me = bpy.data.meshes.new("body")
    bm.to_mesh(me)
    ob = bpy.data.objects.new("body", me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new("fuse", "REMESH")
    m.mode, m.voxel_size = "VOXEL", voxel
    m = ob.modifiers.new("soften", "SMOOTH")
    m.factor, m.iterations = 0.5, smooth
    ob.modifiers.new("triangles", "TRIANGULATE")
    done = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    ratio = min(1, tris / len(done.polygons))
    m = ob.modifiers.new("thin", "DECIMATE")
    m.ratio = ratio
    done = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    return [v.co.copy() for v in done.vertices], [v.normal.copy() for v in done.vertices], [tuple(p.vertices) for p in done.polygons]


class Creature:
    def __init__(self, bones, parts, blend):
        self.b, self.weights = Builder(), []
        self.bones, self.parts, self.blend = bones, parts, blend

    def nearest(self, p):
        """Weights for a point on the skin: the closest lumps win, and neighbors blend."""
        d = {}
        for part in self.parts:
            d[part.bone] = min(d.get(part.bone, 1e9), part.distance(p))
        low = min(d.values())
        w = sorted(((math.exp(-(x - low) / self.blend), k) for k, x in d.items()), reverse=True)[:4]
        total = sum(x for x, _ in w)
        return {k: x / total for x, k in w if x / total > 0.02}

    def tie(self, bone=None):
        """Ties everything added since the last call to one bone, or to whatever skin is closest."""
        for p in self.b.v[len(self.weights):]:
            self.weights.append({bone: 1.0} if isinstance(bone, str) else bone(p) if bone else self.nearest(p))

    def spike(self, p, q, r, color, bone, sides=5, bend=None):
        mid = p.lerp(q, 0.5) + (bend or V((0, 0, 0)))
        self.b.tube([p, mid, q], [r, r * 0.68, r * 0.05], sides, color)
        self.tie(bone)

    def lump(self, c, r, color, bone, rings=6, sides=9):
        P, N, C = [], [], []
        c = G(*c)
        for i in range(rings + 1):
            th = math.pi * i / rings
            for k in range(sides):
                a = k / sides * math.tau
                d = V((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
                P.append(c + V((d.x * r[0], d.y * r[2], d.z * r[1])))
                N.append(V((d.x / r[0], d.y / r[2], d.z / r[1])))
                C.append(color(P[-1], N[-1].normalized()) if callable(color) else color)
        F = [(i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides) for i in range(rings) for k in range(sides)]
        self.b.add(P, C, N, F)
        self.tie(bone)

    def export(self, name, reach, floor):
        assert len(self.weights) == len(self.b.v)
        self.b.occlude(ground=False, reach=reach, floor=floor)
        self.b.export(OUT, name, (self.bones, self.weights))


# --------------------------------------------------------------------------
# Grey Wolf: lean, high-shouldered, with a heavy ruff. About 1.1 m at the shoulder.

WOLF_BONES = [
    ("hips", None, (0, 0.90, -0.50), (0, 0.93, -0.12)),
    ("chest", "hips", (0, 0.93, -0.12), (0, 0.98, 0.36)),
    ("neck", "chest", (0, 1.00, 0.36), (0, 1.17, 0.68)),
    ("head", "neck", (0, 1.17, 0.68), (0, 1.12, 1.15)),
    ("jaw", "head", (0, 1.10, 0.80), (0, 1.04, 1.12)),
    ("tail1", "hips", (0, 0.96, -0.66), (0, 0.76, -0.94)),
    ("tail2", "tail1", (0, 0.76, -0.94), (0, 0.46, -1.10)),
]
for side, s in (("l", 1), ("r", -1)):
    WOLF_BONES += [
        (f"fu_{side}", "chest", (s * 0.16, 0.84, 0.36), (s * 0.165, 0.48, 0.27)),
        (f"fl_{side}", f"fu_{side}", (s * 0.165, 0.48, 0.27), (s * 0.16, 0.11, 0.31)),
        (f"ff_{side}", f"fl_{side}", (s * 0.16, 0.11, 0.31), (s * 0.16, 0.04, 0.44)),
        (f"hu_{side}", "hips", (s * 0.14, 0.86, -0.48), (s * 0.17, 0.53, -0.36)),
        (f"hl_{side}", f"hu_{side}", (s * 0.17, 0.53, -0.36), (s * 0.16, 0.30, -0.66)),
        (f"hf_{side}", f"hl_{side}", (s * 0.16, 0.30, -0.66), (s * 0.16, 0.05, -0.56)),
    ]


def wolf():
    parts = [
        Lump("chest", (0, 0.86, 0.26), (0.215, 0.30, 0.33)),
        Lump("chest", (0, 0.87, 0.0), (0.20, 0.255, 0.34)),
        Lump("hips", (0, 0.91, -0.28), (0.16, 0.19, 0.28)),
        Lump("hips", (0, 0.91, -0.50), (0.185, 0.21, 0.23)),
        Lump("chest", (0, 1.07, 0.27), (0.13, 0.13, 0.22)),  # withers
        Capsule("neck", (0, 0.98, 0.38), 0.21, (0, 1.16, 0.68), 0.145),
        Lump("neck", (0, 0.92, 0.52), (0.15, 0.19, 0.14)),  # ruff under the throat
        Lump("head", (0, 1.20, 0.80), (0.125, 0.115, 0.15)),
        Lump("head", (0, 1.13, 0.80), (0.135, 0.085, 0.12)),
        Capsule("head", (0, 1.165, 0.92), 0.075, (0, 1.125, 1.16), 0.045),
        Capsule("tail1", (0, 0.95, -0.66), 0.06, (0, 0.76, -0.94), 0.085),
        Capsule("tail2", (0, 0.76, -0.94), 0.085, (0, 0.46, -1.10), 0.025),
    ]
    for side, s in (("l", 1), ("r", -1)):
        parts += [
            Lump(f"fu_{side}", (s * 0.155, 0.80, 0.33), (0.085, 0.20, 0.13)),
            Capsule(f"fu_{side}", (s * 0.165, 0.72, 0.32), 0.088, (s * 0.165, 0.48, 0.27), 0.056),
            Capsule(f"fl_{side}", (s * 0.165, 0.48, 0.27), 0.054, (s * 0.16, 0.11, 0.31), 0.034),
            Lump(f"ff_{side}", (s * 0.16, 0.045, 0.37), (0.058, 0.045, 0.09)),
            Lump(f"hu_{side}", (s * 0.13, 0.76, -0.46), (0.10, 0.22, 0.17)),
            Capsule(f"hu_{side}", (s * 0.155, 0.70, -0.44), 0.115, (s * 0.17, 0.53, -0.37), 0.075),
            Capsule(f"hl_{side}", (s * 0.17, 0.53, -0.37), 0.074, (s * 0.16, 0.30, -0.65), 0.036),
            Capsule(f"hf_{side}", (s * 0.16, 0.30, -0.65), 0.036, (s * 0.16, 0.07, -0.60), 0.031),
            Lump(f"hf_{side}", (s * 0.16, 0.045, -0.54), (0.055, 0.045, 0.085)),
        ]
    rnd = random.Random(1)
    back, flank, pale = (0.046, 0.046, 0.049), (0.150, 0.150, 0.152), (0.300, 0.290, 0.270)

    def coat(p, n):
        x, y, z = p.x, p.z, -p.y
        up = n.z + 0.5 * noise.noise(p * 7)
        c = mix(flank, back, min(1, max(0, up * 1.1 - 0.05))) if up > 0 else mix(flank, pale, min(1, -up * 1.2))
        if y < 0.5 and z > -0.8:  # legs pale toward the paws
            c = mix(c, shade(pale, 0.8), min(0.75, (0.5 - y) * 2.2))
        if z > 0.72:  # dark brow and bridge, pale cheeks and lips
            c = mix(mix(flank, back, 0.55), pale, min(1, max(0, (1.165 - y) * 13)))
            if abs(x) < 0.03 and y > 1.1:
                c = shade(back, 1.3)
        if z < -0.95 and y < 0.62:
            c = back
        return shade(c, 0.95 + 0.7 * noise.noise(p * 14) + 0.35 * noise.noise(p * 31))

    w = Creature(WOLF_BONES, parts, 0.028)
    P, N, F = fuse(parts, 0.017, 6, 3400)
    w.b.add(P, [coat(p, n) for p, n in zip(P, N)], N, F)
    w.tie()

    # Shaggy guard hairs lying back along the body: long at the ruff, spine and tail.
    order = list(range(len(P)))
    rnd.shuffle(order)
    made = 0
    for i in order:
        p, n = P[i], N[i]
        y, z = p.z, -p.y
        if z > 0.66 or y < 0.52 and z > -0.85:
            continue
        tail, ruff, spine = z < -0.72, z > 0.28 and y > 0.7, n.z > 0.75
        flow = G(0, -0.9, -0.6) if tail else G(0, -0.45, -1) if ruff else G(0, -0.35, -1)
        flow = flow - n * flow.dot(n)
        if flow.length < 0.2:
            continue
        flow = (flow.normalized() + n * (0.42 if ruff or spine or tail else 0.2)).normalized()
        L = rnd.uniform(0.7, 1.25) * (0.17 if ruff else 0.15 if tail else 0.12 if spine else 0.085)
        side = flow.cross(n).normalized() * L * 0.15
        o = p - n * 0.012
        c = coat(p, n)
        tip = shade(c, rnd.uniform(1.05, 1.45))
        w.b.add([o - side, o + side, o + flow * L], [shade(c, 0.85)] * 2 + [tip], [n + flow * 0.2] * 3, [(0, 1, 2)])
        w.tie(lambda _, k=w.weights[i]: k)
        made += 1
        if made >= 1700:
            break

    dark, gum = (0.012, 0.011, 0.011), (0.055, 0.018, 0.016)
    ivory = (0.42, 0.38, 0.28)
    # Lower jaw, separate so it can open
    w.b.tube([G(0, 1.075, 0.82), G(0, 1.066, 0.98), G(0, 1.062, 1.10), G(0, 1.066, 1.135)], [0.058, 0.045, 0.034, 0.008], 8, shade(pale, 0.75))
    w.tie("jaw")
    w.lump((0, 1.096, 0.96), (0.036, 0.012, 0.14), gum, "jaw", 4, 8)
    w.lump((0, 1.142, 1.192), (0.028, 0.022, 0.022), dark, "head", 5, 8)
    for s in (-1, 1):
        w.spike(G(s * 0.026, 1.105, 1.135), G(s * 0.030, 1.050, 1.145), 0.0105, ivory, "head")
        w.spike(G(s * 0.021, 1.080, 1.105), G(s * 0.024, 1.128, 1.112), 0.009, ivory, "jaw")
        for k in range(4):
            z = 1.09 - k * 0.045
            w.spike(G(s * 0.036, 1.108, z), G(s * 0.038, 1.082, z), 0.009, ivory, "head", 4)
        w.lump((s * 0.072, 1.205, 0.905), (0.019, 0.015, 0.013), dark, "head", 5, 8)
        w.lump((s * 0.076, 1.206, 0.914), (0.012, 0.010, 0.009), (0.62, 0.40, 0.05), "head", 4, 7)
        w.b.box(G(s * 0.045, 1.225, 0.925), G(s * 0.105, 1.232, 0.872), 0.035, 0.017, shade(back, 1.2), 1)  # brow
        w.tie("head")
        # Ears: a folded leaf, dark inside
        base = [G(s * 0.035, 1.285, 0.79), G(s * 0.118, 1.245, 0.775), G(s * 0.075, 1.262, 0.725)]
        tip = G(s * 0.098, 1.415, 0.755)
        for tri, c in (((0, 1), shade(gum, 1.2)), ((1, 2), shade(back, 2)), ((2, 0), shade(back, 2))):
            a, b = base[tri[0]], base[tri[1]]
            n = (b - a).cross(tip - a)
            if n.dot(a + b + tip - sum(base, V()) - tip) < 0:
                n = -n
            w.b.add([a, b, tip], [c, c, shade(c, 1.5)], [n] * 3, [(0, 1, 2)])
        w.tie("head")
        for bone, z in ((f"ff_{'l' if s > 0 else 'r'}", 0.445), (f"hf_{'l' if s > 0 else 'r'}", -0.465)):
            for k in (-1, 0, 1):
                w.spike(G(s * 0.16 + k * 0.028, 0.045, z), G(s * 0.16 + k * 0.031, 0.008, z + 0.035), 0.009, dark, bone, 4)
    w.export("wolf", 0.45, 0.5)


# --------------------------------------------------------------------------
# The Mine Ogre: about four meters of belly and bad temper. The club is in his right hand (-x).

OGRE_BONES = [
    ("hips", None, (0, 1.55, -0.05), (0, 1.95, -0.05)),
    ("spine", "hips", (0, 1.95, -0.05), (0, 2.55, 0.0)),
    ("chest", "spine", (0, 2.55, 0.0), (0, 3.15, 0.15)),
    ("neck", "chest", (0, 3.12, 0.30), (0, 3.32, 0.55)),
    ("head", "neck", (0, 3.32, 0.55), (0, 3.90, 0.72)),
    ("jaw", "head", (0, 3.40, 0.62), (0, 3.26, 1.05)),
]
for side, s in (("l", 1), ("r", -1)):
    OGRE_BONES += [
        (f"ua_{side}", "chest", (s * 0.98, 3.02, 0.08), (s * 1.38, 2.18, 0.02)),
        (f"fa_{side}", f"ua_{side}", (s * 1.38, 2.18, 0.02), (s * 1.48, 1.28, 0.36)),
        (f"hand_{side}", f"fa_{side}", (s * 1.48, 1.28, 0.36), (s * 1.46, 0.92, 0.50)),
        (f"th_{side}", "hips", (s * 0.46, 1.55, 0.0), (s * 0.58, 0.85, 0.12)),
        (f"sh_{side}", f"th_{side}", (s * 0.58, 0.85, 0.12), (s * 0.60, 0.20, -0.04)),
        (f"ft_{side}", f"sh_{side}", (s * 0.60, 0.20, -0.04), (s * 0.64, 0.08, 0.45)),
    ]


def ogre():
    parts = [
        Lump("hips", (0, 1.62, -0.08), (0.76, 0.46, 0.58)),
        Lump("spine", (0, 2.02, 0.26), (0.86, 0.74, 0.80)),  # the belly
        Lump("spine", (0, 1.78, 0.42), (0.70, 0.46, 0.68)),
        Lump("chest", (0, 2.72, 0.02), (0.98, 0.58, 0.62)),
        Lump("chest", (0, 3.02, -0.26), (0.80, 0.42, 0.46)),  # hunch
        Lump("neck", (0, 3.20, 0.28), (0.46, 0.34, 0.44)),
        Lump("head", (0, 3.58, 0.60), (0.33, 0.36, 0.38)),
        Lump("head", (0, 3.44, 0.70), (0.38, 0.22, 0.34)),
        Lump("head", (0, 3.69, 0.90), (0.32, 0.075, 0.12)),  # brow
        Lump("head", (0, 3.52, 1.05), (0.115, 0.13, 0.13)),  # nose
        Capsule("head", (0, 3.66, 0.95), 0.06, (0, 3.54, 1.08), 0.085),
        Lump("head", (0, 3.40, 0.96), (0.25, 0.08, 0.13)),  # upper lip
    ]
    for side, s in (("l", 1), ("r", -1)):
        ua, fa, hand, th, sh, ft = (f"{k}_{side}" for k in ("ua", "fa", "hand", "th", "sh", "ft"))
        parts += [
            Lump("chest", (s * 0.42, 2.70, 0.48), (0.44, 0.30, 0.24)),
            Capsule("chest", (s * 0.30, 3.24, -0.02), 0.26, (s * 0.88, 3.12, -0.02), 0.27),
            Lump(ua, (s * 1.04, 3.00, 0.06), (0.40, 0.42, 0.40)),
            Capsule(ua, (s * 1.12, 2.80, 0.05), 0.33, (s * 1.38, 2.18, 0.02), 0.22),
            Lump(ua, (s * 1.27, 2.55, 0.12), (0.26, 0.32, 0.25)),
            Capsule(fa, (s * 1.38, 2.18, 0.02), 0.23, (s * 1.48, 1.32, 0.34), 0.17),
            Lump(fa, (s * 1.43, 1.90, 0.12), (0.27, 0.34, 0.27)),
            Lump(hand, (s * 1.47, 1.10, 0.43), (0.17, 0.21, 0.23)),
            Lump("head", (s * 0.24, 3.52, 0.86), (0.13, 0.10, 0.12)),  # cheekbones
            Lump("hips", (s * 0.34, 1.60, -0.42), (0.36, 0.36, 0.28)),
            Lump(th, (s * 0.50, 1.32, 0.03), (0.40, 0.46, 0.42)),
            Capsule(th, (s * 0.52, 1.20, 0.06), 0.36, (s * 0.58, 0.86, 0.12), 0.26),
            Capsule(sh, (s * 0.58, 0.85, 0.12), 0.25, (s * 0.60, 0.22, -0.02), 0.19),
            Lump(sh, (s * 0.60, 0.62, -0.04), (0.25, 0.28, 0.25)),
            Lump(ft, (s * 0.62, 0.13, 0.16), (0.25, 0.15, 0.40)),
        ]
        for k in range(4):  # toes, and fingers curled around whatever he is holding
            parts.append(Lump(ft, (s * (0.45 + k * 0.125), 0.085, 0.53 - k * 0.03), (0.072 - k * 0.005, 0.075, 0.11)))
            z = 0.26 + k * 0.11
            parts.append(Capsule(hand, (s * 1.60, 1.10 - k * 0.02, z), 0.062, (s * 1.54, 0.90 - k * 0.02, z + 0.02), 0.058))
            parts.append(Capsule(hand, (s * 1.54, 0.90 - k * 0.02, z + 0.02), 0.058, (s * 1.38, 0.90 - k * 0.02, z + 0.02), 0.05))
        parts.append(Capsule(hand, (s * 1.33, 1.12, 0.36), 0.075, (s * 1.33, 0.94, 0.58), 0.06))

    skin, deep, pale = (0.185, 0.180, 0.118), (0.085, 0.080, 0.052), (0.285, 0.255, 0.180)
    sore = (0.20, 0.080, 0.055)

    def hide(p, n):
        x, y, z = p.x, p.z, -p.y
        c = mix(skin, deep, min(1, max(0, 0.25 + n.z * 0.35 + (0.35 if n.y > 0.3 else 0) + 0.9 * noise.noise(p * 1.6))))
        if z > 0.3 and 1.4 < y < 2.75 and abs(x) < 0.85:
            c = mix(c, pale, min(0.85, max(0, -n.y) * 0.95))
        if abs(x) > 1.2 and y < 1.5 or y < 0.35:
            c = mix(c, deep, 0.55)
        blotch = noise.noise(p * 2.9 + V((7, 0, 0)))
        if blotch > 0.34:
            c = mix(c, sore, min(0.6, (blotch - 0.34) * 3))
        if y > 3.3 and z > 0.85 and y < 3.62:
            c = mix(c, sore, 0.28)
        return shade(c, 1 + 0.5 * noise.noise(p * 6) + 0.3 * noise.noise(p * 17))

    o = Creature(OGRE_BONES, parts, 0.07)
    P, N, F = fuse(parts, 0.045, 5, 6500)
    # Folds, veins and lumps pushed into the skin
    P = [p + n * (0.022 * noise.noise(p * 4.5) + 0.016 * noise.noise(p * 11) - 0.03 * max(0, math.sin(p.z * 15 + 2 * noise.noise(p * 2)) - 0.6) * (1.6 < p.z < 2.4)) for p, n in zip(P, N)]
    o.b.add(P, [hide(p, n) for p, n in zip(P, N)], N, F)
    o.tie()

    rnd = random.Random(2)
    ivory, dark, leather = (0.36, 0.31, 0.20), (0.012, 0.010, 0.009), (0.075, 0.048, 0.030)
    iron, rust, rope = (0.070, 0.066, 0.062), (0.130, 0.058, 0.030), (0.20, 0.155, 0.09)
    # Head: jutting jaw with tusks, sunken eyes, torn ears
    o.lump((0, 3.29, 0.82), (0.345, 0.155, 0.30), hide, "jaw", 8, 14)
    o.lump((0, 3.385, 0.90), (0.25, 0.035, 0.20), (0.05, 0.014, 0.012), "jaw", 4, 12)
    for s in (-1, 1):
        o.spike(G(s * 0.20, 3.33, 1.06), G(s * 0.25, 3.62 - (0.10 if s < 0 else 0), 1.13), 0.05, ivory, "jaw", 7, G(s * 0.03, 0, 0.03))
        for k in range(3):
            o.spike(G(s * (0.03 + k * 0.055), 3.36, 1.10 - k * 0.012), G(s * (0.03 + k * 0.055), 3.42 + rnd.uniform(0, 0.03), 1.11 - k * 0.012), 0.024, shade(ivory, 0.8), "jaw", 5)
        o.lump((s * 0.135, 3.615, 0.945), (0.062, 0.045, 0.05), dark, "head", 6, 9)
        o.lump((s * 0.135, 3.612, 0.970), (0.034, 0.027, 0.030), (0.60, 0.42, 0.10), "head", 5, 8)
        o.lump((s * 0.045, 3.47, 1.165), (0.022, 0.02, 0.02), dark, "head", 4, 6)
        ear = [G(s * 0.30, 3.66, 0.58), G(s * 0.31, 3.46, 0.60), G(s * 0.50, 3.50, 0.50), G(s * (0.62 if s > 0 else 0.5), 3.70, 0.42)]
        n = (ear[1] - ear[0]).cross(ear[3] - ear[0])
        n = n if n.dot(G(0, 0, 1)) > 0 else -n
        c = shade(skin, 0.9)
        o.b.add(ear, [c, c, c, mix(c, sore, 0.6)], [n] * 4, [(0, 1, 2, 3)])
        o.b.add([q - n.normalized() * 0.05 * (i < 2) for i, q in enumerate(ear)], [shade(c, 0.7)] * 4, [-n] * 4, [(3, 2, 1, 0)])
        o.tie("head")
    for k in range(26):  # a few greasy strands
        a = rnd.uniform(-1.3, 1.3)
        q = G(math.sin(a) * 0.29, 3.86 - abs(a) * 0.07, 0.52 - math.cos(a) * 0.14)
        o.b.tube([q, q + G(math.sin(a) * 0.12, -0.10, -0.17), q + G(math.sin(a) * 0.17, -0.42 - rnd.uniform(0, 0.2), -0.24)], [0.018, 0.014, 0.003], 3, (0.03, 0.026, 0.02))
    o.tie("head")
    for k in range(34):  # warts and boils
        i = rnd.randrange(len(P))
        if P[i].z > 2.3 and P[i].z < 3.3:
            r = rnd.uniform(0.02, 0.045)
            q = P[i]
            o.lump((q.x, q.z, -q.y), (r, r, r), mix(skin, sore, 0.6), lambda _, k=o.weights[i]: k, 4, 6)
    for s, x0, y0, L in ((1, 0.25, 2.45, 0.5), (-1, 0.45, 2.85, 0.45), (1, 0.05, 1.95, 0.4)):  # old scars across the front
        pts = []
        for k in range(6):
            x, y = s * (x0 + L * k / 5), y0 - 0.32 * k / 5
            near = min(range(len(P)), key=lambda i: (P[i].x - x) ** 2 + (P[i].z - y) ** 2 + (0 if -P[i].y > 0.2 else 9))
            pts.append(G(x, y, -P[near].y + 0.004))
        o.b.tube(pts, [0.008, 0.02, 0.024, 0.022, 0.016, 0.006], 5, mix(pale, sore, 0.45))
        o.tie()

    # Rope belt with trophies, and a kilt of raw hides
    ring = lambda a, y, out=0.0: G(math.sin(a) * (0.86 + out), y - 0.10 * max(0, math.cos(a)), math.cos(a) * (0.80 + out) + 0.08 + 0.10 * max(0, math.cos(a)))
    for dy in (0, 0.075):
        o.b.tube([ring(k / 28 * math.tau, 1.56 + dy) for k in range(29)], [0.05] * 29, 6, rope)
    o.tie("hips")

    def swing(p):  # the kilt follows the hips at the belt, the thighs lower down
        t = min(0.6, max(0, (1.45 - p.z) * 0.8))
        k = min(1, max(0, 0.5 + p.x * 1.4))
        return {"hips": 1 - t, "th_l": t * k, "th_r": t * (1 - k)}

    for k in range(13):
        a = k / 13 * math.tau + 0.1
        L = rnd.uniform(0.55, 0.85)
        c = shade(leather if k % 3 else (0.13, 0.125, 0.12), rnd.uniform(0.7, 1.3))
        wide = rnd.uniform(0.28, 0.36)
        cut = rnd.uniform(0, 9)
        o.b.sheet(lambda u, v: ring(a + (0.5 - u) * wide * 2 * (1 - 0.35 * v), 1.57 - v * L * (1 - 0.35 * abs(math.sin(u * 7 + cut))), 0.02 + v * 0.10 + 0.02 * math.sin(u * 9 + v * 4) + 0.012 * (k % 2)), 5, 6, c, 0.8)
    o.tie(swing)
    for a, y in ((0.55, 1.36), (-0.35, 1.32), (1.0, 1.38)):  # skulls of people who also had charters
        q = ring(a, y, 0.10)
        x, up, z = q.x, q.z, -q.y
        o.lump((x, up, z), (0.095, 0.105, 0.105), ivory, "hips", 7, 10)
        o.lump((x, up - 0.09, z + 0.035), (0.06, 0.055, 0.06), shade(ivory, 0.9), "hips", 5, 8)
        for s in (-1, 1):
            o.lump((x + s * 0.038, up + 0.005, z + 0.088), (0.024, 0.024, 0.02), dark, "hips", 4, 6)
        o.b.tube([ring(a, 1.55, 0.05), G(x, up + 0.09, z)], [0.012, 0.012], 4, rope)
        o.tie("hips")
    # A miner's shackle on the left wrist, chain snapped; hide wraps on the right
    A, B = G(1.38, 2.18, 0.02), G(1.48, 1.32, 0.34)
    ax = (B - A).normalized()
    c = A.lerp(B, 0.84)
    o.b.tube([c - ax * 0.09, c - ax * 0.085, c + ax * 0.085, c + ax * 0.09], [0.20, 0.235, 0.235, 0.20], 12, rust)
    link = c + G(0.18, -0.10, 0.08)
    for k in range(4):
        q = link + G(0.02 * k, -0.115 * k, 0.01 * k)
        X = G(1, 0, 0) if k % 2 else G(0, 0, 1)
        o.b.tube([q + X * math.cos(t) * 0.042 + UP * math.sin(t) * 0.075 for t in [i / 8 * math.tau for i in range(9)]], [0.015] * 9, 4, iron)
    o.tie("fa_l")
    A, B = G(-1.38, 2.18, 0.02), G(-1.48, 1.32, 0.34)
    for k in range(5):
        c = A.lerp(B, 0.52 + k * 0.095)
        o.b.tube([c - ax * 0.055, c, c + ax * 0.05], [0.225 - k * 0.006, 0.245 - k * 0.008, 0.215 - k * 0.006], 10, shade(leather, rnd.uniform(0.8, 1.5)))
    o.tie("fa_r")

    # The club: most of a tree, with mine spikes driven through it
    a, z = G(-1.47, 1.06, -0.10), G(-1.52, 0.62, 2.15)
    d = (z - a).normalized()
    wood = (0.120, 0.088, 0.060)
    at = lambda t: a.lerp(z, t)
    o.b.tube([at(t) for t in (0, 0.03, 0.2, 0.4, 0.6, 0.78, 0.92, 1.0)], [0.08, 0.105, 0.095, 0.115, 0.18, 0.25, 0.27, 0.20], 10, wood, 0.22)
    s0 = len(o.b.v) - 10
    o.b.add([at(1.01)] + o.b.v[s0:], [shade(wood, 2.2)] + [shade(wood, 1.6)] * 10, [d] * 11, [(0, k + 1, (k + 1) % 10 + 1) for k in range(10)])
    side = d.cross(UP).normalized()
    up = side.cross(d)
    for t, r in ((0.62, 0.20), (0.86, 0.285)):
        o.b.tube([at(t) - d * 0.045, at(t) + d * 0.045], [r, r * 1.04], 12, rust)
    for k in range(11):
        t, g = rnd.uniform(0.68, 0.98), k * 2.4
        out = side * math.cos(g) + up * math.sin(g)
        o.b.tube([at(t) + out * 0.18, at(t) + out * 0.42], [0.028, 0.004], 5, iron)
    for t in (0.06, 0.12, 0.18, 0.24):
        o.b.tube([at(t) - d * 0.03, at(t) + d * 0.03], [0.125, 0.125], 8, leather)
    o.tie("hand_r")
    o.export("ogre", 0.9, 0.42)


noise.seed_set(1)
wolf()
ogre()

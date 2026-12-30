"""Shared parts for building bodies: lumps tied to bones, fused into one skin."""
import copy
import math

import bpy
from mathutils import Vector as V

from kit import UP, Builder


def G(x, y, z):
    """Game axes: x to the creature's left, y up, z the way it faces."""
    return V((x, -z, y))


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


def moved(part, k, up):
    """The same lump, `k` times as big and moved up."""
    q = copy.copy(part)
    if isinstance(part, Capsule):
        q.a, q.b, q.ra, q.rb = part.a * k + UP * up, part.b * k + UP * up, part.ra * k, part.rb * k
    else:
        q.c, q.r = part.c * k + UP * up, part.r * k
    return q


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
    def __init__(self, bones, parts, blend, soft={}):
        """`blend` is how far bones share the skin between them, and `soft` how far those that reach further do."""
        self.b, self.weights = Builder(), []
        self.bones, self.parts, self.blend, self.soft = bones, parts, blend, soft

    def nearest(self, p):
        """Weights for a point on the skin: the closest lumps win, and neighbors blend."""
        d = {}
        for part in self.parts:
            d[part.bone] = min(d.get(part.bone, 1e9), part.distance(p))
        low = min(d.values())
        w = sorted(((math.exp(-(x - low) / self.soft.get(k, self.blend)), k) for k, x in d.items()), reverse=True)[:4]
        total = sum(x for x, _ in w)
        return {k: x / total for x, k in w if x / total > 0.02}

    def tie(self, bone=None):
        """Ties everything added since the last call to one bone, or to whatever skin is closest."""
        for p in self.b.v[len(self.weights):]:
            self.weights.append({bone: 1.0} if isinstance(bone, str) else bone(p) if bone else self.nearest(p))

    def reshape(self, changes):
        """Changes the build of the finished body, bones and all: for each bone where a place on it goes, and how much bigger it gets around there each way, in game axes."""
        fit = {bone: (G(*a), G(*b), V((k[0], k[2], k[1]))) for bone, (a, b, k) in changes.items()}
        go = lambda bone, p: fit[bone][1] + (p - fit[bone][0]) * fit[bone][2]
        for i, w in enumerate(self.weights):
            total = sum(w.values())
            p = V(self.b.v[i])
            self.b.v[i] = sum((go(bone, p) * (k / total) for bone, k in w.items()), V((0, 0, 0)))
            grown = sum((fit[bone][2] * (k / total) for bone, k in w.items()), V((0, 0, 0)))
            n = self.b.n[i]
            self.b.n[i] = V((n[0] / grown.x, n[1] / grown.y, n[2] / grown.z)).normalized()
        back = lambda p: (p.x, p.z, -p.y)
        self.bones = [(name, parent, back(go(name, G(*a))), back(go(name, G(*b)))) for name, parent, a, b in self.bones]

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

    def export(self, out, name, reach, floor):
        assert len(self.weights) == len(self.b.v)
        self.b.occlude(ground=False, reach=reach, floor=floor)
        self.b.export(out, name, (self.bones, self.weights))

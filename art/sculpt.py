"""Finer skin for bodies: strokes carved into a dense copy, which a light one then wears as a texture.

`carve` fuses lumps as `fuse` in art/body.py does, but at a few millimeters, so that a groove or a knuckle
survives. It thins the result to what the game can draw, and bakes what was lost into a relief: a picture with
the lean of the surface in red and green, and in blue how far into a crease it is. src/client/scene/surfaces.ts reads it.
"""
import math

import bpy
import numpy as np
from mathutils import Vector as V, noise
from mathutils.bvhtree import BVHTree

from body import G, fuse

# The top rows of the picture are flat, for whatever has no relief of its own. `Builder` points there by default.
FLAT = 0.02


class Clay:
    """A dense skin, and strokes to work it with. Places are in game axes, and are moved onto the skin, so they can be rough. `k` is how big it all is, a goblin being 1."""

    def __init__(self, P, N, F, k=1.0):
        self.k = k
        self.v, self.f = P, F
        self.tree = BVHTree.FromPolygons(P, F)
        self.p, self.n = np.array([tuple(p) for p in P]), np.array([tuple(n) for n in N])
        self.up = np.zeros(len(P))
        self.redness = np.zeros(len(P))

    def onto(self, at):
        return np.array(self.tree.find_nearest(G(*at))[0])

    def far(self, points, reach):
        """Which points of the skin are within reach of a line of places, how far they are from it, and how strong the stroke is there: it fades toward its ends."""
        line = np.array([self.onto(q) for q in dense(points, 0.012 * self.k)])
        near = np.flatnonzero(((self.p > line.min(0) - reach) & (self.p < line.max(0) + reach)).all(1))
        q, best, along = self.p[near], np.full(len(near), 1e9), np.zeros(len(near))
        steps = list(zip(line, line[1:])) or [(line[0], line[0])]
        for i, (a, b) in enumerate(steps):
            d = b - a
            t = np.clip(((q - a) @ d) / max(1e-12, d @ d), 0, 1)
            here = np.linalg.norm(q - a - t[:, None] * d, axis=1)
            along = np.where(here < best, (i + t) / len(steps), along)
            best = np.minimum(best, here)
        return near, best, np.sin(np.pi * np.clip(along, 0.04, 0.96)) ** 0.6 if len(line) > 1 else np.ones(len(near))

    def groove(self, points, width, depth, lips=0.4):
        """A crease, with the skin bulging a little on both sides of it."""
        near, d, strong = self.far(points, width * 4)
        self.up[near] += depth * strong * (lips * np.exp(-(((d - width * 2) / width) ** 2)) - np.exp(-((d / width) ** 2)))

    def ridge(self, points, width, height, red=0.0):
        """A bone, tendon or vein under the skin. One place makes a bump."""
        near, d, strong = self.far(points, width * 3)
        self.up[near] += height * strong * np.exp(-((d / width) ** 2))
        self.redness[near] = np.maximum(self.redness[near], red * np.exp(-((d / width / 1.4) ** 2)))

    def texture(self, fn):
        """Height from a function of the place and which way it faces."""
        self.up += [fn(p, V(n)) for p, n in zip(self.v, self.n)]

    def settle(self):
        """Moves the skin to where the strokes put it."""
        self.p = self.p + self.n * self.up[:, None]
        tri = np.array(self.f)
        self.n = normals(self.p, tri)
        # How far each point lies below those around it, close by and further off
        ends = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
        count = np.maximum(1, np.bincount(ends[:, 0], minlength=len(self.p)))[:, None]

        def spread(x):
            return np.stack([np.bincount(ends[:, 0], x[ends[:, 1], k], len(x)) for k in range(x.shape[1])], 1) / count

        q, below = self.p, np.zeros(len(self.p))
        for step in range(1, 25):
            q = spread(q)
            if step in (4, 24):
                below += np.einsum("ij,ij->i", q - self.p, self.n) / ((0.0022 if step == 4 else 0.0075) * self.k)
        self.crease = np.clip(spread(below[:, None])[:, 0], -1, 1)


def dense(points, step=0.012):
    """The same line, with places close enough together to follow a curved skin."""
    if len(points) == 1:
        return points
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        n = max(1, math.ceil(math.dist(a, b) / step))
        out += [tuple(x + (y - x) * k / n for x, y in zip(a, b)) for k in range(1, n + 1)]
    return out


def normals(p, tri):
    n = np.cross(p[tri[:, 1]] - p[tri[:, 0]], p[tri[:, 2]] - p[tri[:, 0]])
    out = np.stack([sum(np.bincount(tri[:, k], n[:, i], len(p)) for k in range(3)) for i in range(3)], 1)
    return out / np.maximum(1e-12, np.linalg.norm(out, axis=1))[:, None]


def carve(parts, voxel, smooth, tris, strokes, size=1024, k=1.0):
    """The parts as one skin, worked with `strokes(clay)`: points, normals, faces, where each point is in the picture, its redness, and the picture."""
    clay = Clay(*fuse(parts, voxel, smooth, 10**9), k)
    strokes(clay)
    clay.settle()
    P, F, UV = unwrap(clay, tris)
    p, uv, tri = np.array(P), np.array(UV), np.array(F)
    # Points on a seam are there twice, and have to lean the same way.
    _, one = np.unique(np.round(p, 6), axis=0, return_inverse=True)
    one = one.ravel()
    n = normals(np.array([p[i] for i in np.unique(one, return_index=True)[1]]), one[tri])[one]
    picture = bake(clay, p, n, uv, tri, size)
    red = [clay.redness[i] for i in nearest(clay, p)]
    return [V(x) for x in p], [V(x) for x in n], [tuple(f) for f in F], UV, red, picture


def nearest(clay, p):
    from mathutils.kdtree import KDTree

    tree = KDTree(len(clay.p))
    for i, q in enumerate(clay.p):
        tree.insert(q, i)
    tree.balance()
    return [tree.find(q)[1] for q in p]


def unwrap(clay, tris):
    """Thins the skin and lays it out flat. Points on a seam come out twice."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new("skin")
    me.from_pydata([tuple(p) for p in clay.p], [], clay.f)
    ob = bpy.data.objects.new("skin", me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    m = ob.modifiers.new("thin", "DECIMATE")
    m.ratio = min(1, tris / len(clay.f))
    bpy.ops.object.modifier_apply(modifier="thin")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")
    me = ob.data
    layer = me.uv_layers.active.data
    seen, P, UV, F = {}, [], [], []
    for face in me.polygons:
        row = []
        for loop in face.loop_indices:
            i, (u, v) = me.loops[loop].vertex_index, layer[loop].uv
            key = (i, round(u, 5), round(v, 5))
            if key not in seen:
                seen[key] = len(P)
                P.append(tuple(me.vertices[i].co))
                UV.append((u, FLAT + (1 - v) * (1 - FLAT)))  # as glTF has it: down from the top
            row.append(seen[key])
        F.append(tuple(row))
    return P, F, UV


def bake(clay, p, n, uv, tri, size):
    """What the dense skin has that the thin one lost."""
    high = BVHTree.FromPolygons([V(q) for q in clay.p], clay.f)
    faces = np.array(clay.f)
    out = np.full((size, size, 3), 0.5)
    done = np.zeros((size, size), bool)
    for f in tri:
        a, b, c = uv[f] * size - 0.5
        lo, hi = np.floor(np.minimum(np.minimum(a, b), c)).astype(int), np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        lo, hi = np.maximum(lo, 0), np.minimum(hi, size - 1)
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9:
            continue
        x, y = (g.ravel() for g in np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)))
        s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det
        t = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det
        inside = (s >= -0.02) & (t >= -0.02) & (s + t <= 1.02)
        x, y, s, t = x[inside], y[inside], s[inside], t[inside]
        if not len(x):
            continue
        w = np.stack([1 - s - t, s, t], 1)
        at, face_n = w @ p[f], w @ n[f]
        face_n /= np.linalg.norm(face_n, axis=1)[:, None]
        hits = []
        for q, m in zip(at, face_n):
            q, m = V(q), V(m)
            hit = high.ray_cast(q + m * 0.006 * clay.k, -m, 0.014 * clay.k)
            hits.append(hit if hit[0] is not None else high.find_nearest(q))
        spots, which = np.array([tuple(h[0]) for h in hits]), np.array([h[2] for h in hits])
        k = corners(spots, clay.p[faces[which]])
        fine = np.einsum("ij,ijk->ik", k, clay.n[faces[which]])
        fine /= np.linalg.norm(fine, axis=1)[:, None]
        # The same frame as the shader makes: which way u and v grow, at right angles to the normal
        e1, e2 = p[f[1]] - p[f[0]], p[f[2]] - p[f[0]]
        d1, d2 = uv[f[1]] - uv[f[0]], uv[f[2]] - uv[f[0]]
        turn = np.sign(np.cross(e1, e2) @ n[f].sum(0)) or 1
        r1, r2 = np.cross(e2, face_n) * turn, np.cross(face_n, e1) * turn
        T, B = r1 * d1[0] + r2 * d2[0], r1 * d1[1] + r2 * d2[1]
        big = np.sqrt(np.maximum((T * T).sum(1), (B * B).sum(1)))[:, None]
        # Solved rather than projected, since the two are not quite square to each other
        T, B = T / big, B / big
        M = np.stack([T, B, face_n], 2)
        lean = np.linalg.solve(M, fine[:, :, None])[:, :, 0]
        lean /= np.maximum(1e-6, np.linalg.norm(lean, axis=1))[:, None]
        out[y, x, :2] = lean[:, :2] * 0.5 + 0.5
        out[y, x, 2] = 0.5 - 0.5 * np.einsum("ij,ij->i", k, clay.crease[faces[which]])
        done[y, x] = True
    # Past the edges of each patch, more of the same, so that nothing shows along the seams
    for _ in range(8):
        total, count = np.zeros_like(out), np.zeros((size, size))
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            there = np.roll(done, (dy, dx), (0, 1))
            total += np.roll(out, (dy, dx), (0, 1)) * there[:, :, None]
            count += there
        grow = ~done & (count > 0)
        out[grow] = total[grow] / count[grow][:, None]
        done |= grow
    out[: int(size * FLAT * 0.5)] = 0.5
    return out


def corners(q, tri):
    """How much of each corner of a triangle there is at a point in it."""
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    v0, v1, v2 = b - a, c - a, q - a
    dot = lambda x, y: np.einsum("ij,ij->i", x, y)
    d00, d01, d11, d20, d21 = dot(v0, v0), dot(v0, v1), dot(v1, v1), dot(v2, v0), dot(v2, v1)
    low = np.maximum(1e-18, d00 * d11 - d01 * d01)
    s, t = np.clip((d11 * d20 - d01 * d21) / low, 0, 1), np.clip((d00 * d21 - d01 * d20) / low, 0, 1)
    return np.stack([np.clip(1 - s - t, 0, 1), s, t], 1)

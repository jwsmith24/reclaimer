"""Shared parts for the Blender art scripts: colors, and a mesh builder that exports glTF."""
import json
import math
import os
import random
import struct

import bpy
import numpy as np
from mathutils import Vector as V, noise
from mathutils.bvhtree import BVHTree

UP = V((0, 0, 1))


def out_dir(name):
    path = os.path.abspath(f"public/models/{name}")
    os.makedirs(path, exist_ok=True)
    return path


class Paint(tuple):
    """A color that also says what it is painted on, which picks the texture. It survives `mix` and `shade`."""

    surface = ""

    def __new__(cls, color, surface=""):
        c = super().__new__(cls, color)
        c.surface = surface
        return c


def surface_of(c):
    return getattr(c, "surface", "")


# The layers of public/models/surfaces.webp from 1 up (see art/surfaces.py), and how many meters one tile covers.
SURFACES = ("wood", "bark", "stone", "cloth", "metal", "straw", "end", "fur", "painted wood", "painted bark", "painted stone", "painted metal", "painted end")
TILE = {"wood": 1.0, "bark": 1.3, "stone": 1.3, "cloth": 0.9, "metal": 0.7, "straw": 0.8, "end": 0.75, "fur": 0.6}
# These have a grain, which runs along u
GRAINED = ("wood", "bark", "straw", "fur")


# Linear RGB. Everything stays dark and desaturated: the light does the rest.
BARK = Paint((0.100, 0.080, 0.064), "bark")
DEAD = (0.150, 0.135, 0.118)
CUT = Paint((0.300, 0.215, 0.130), "end")
MOSS = (0.070, 0.092, 0.028)
OLD_NEEDLE = ((0.032, 0.050, 0.034), (0.090, 0.118, 0.072))
YOUNG_NEEDLE = ((0.045, 0.080, 0.030), (0.150, 0.195, 0.070))
STONE = Paint((0.150, 0.150, 0.148), "stone")


def mix(a, b, t):
    return Paint((x + (y - x) * t for x, y in zip(a, b)), surface_of(a) or surface_of(b))


def shade(c, q):
    return Paint((x * q for x in c), surface_of(c))


def attach_skeleton(objects, bones):
    rig = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, parent, head, tail in bones:
        e = rig.data.edit_bones.new(name)
        e.head, e.tail = (V((x, -z, y)) for x, y, z in (head, tail))
        if parent:
            e.parent = rig.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for o, weights in objects:
        groups = {b[0]: o.vertex_groups.new(name=b[0]) for b in bones}
        for i, w in enumerate(weights):
            for bone, x in w.items():
                groups[bone].add([i], x, "REPLACE")
        o.parent = rig
        o.modifiers.new("rig", "ARMATURE").object = rig


class Builder:
    """Collects triangles and quads with a color and a normal per vertex.

    With `detailed` set, shapes also get rounded edges, and texture coordinates for the surface their color names.
    With `painted` as well, the surface is the hand-painted one, and the edges of timbers and stones are marked for wear.
    """

    detailed = False
    painted = False

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []
        self.uv, self.layer, self.edge = [], [], []

    def add(self, points, colors, normals, faces, uv=None, edge=None):
        """`uv` is in meters, along the grain first. Without it, the texture is laid on flat. `edge` is 1 where it is worn."""
        s = len(self.v)
        if self.detailed:
            uv = uv or lay_flat(points, normals, faces[0], surface_of(colors[0]))
            for (x, y), c in zip(uv, colors):
                tile = TILE.get(surface_of(c), 1)
                self.uv.append((x / tile, y / tile))
                kind = surface_of(c)
                if self.painted and f"painted {kind}" in SURFACES:
                    kind = f"painted {kind}"
                self.layer.append(SURFACES.index(kind) + 1 if kind else 0)
            self.edge += edge or [0] * len(points)
        self.v += points
        self.c += colors
        self.n += [n.normalized() for n in normals]
        self.f += [tuple(s + i for i in f) for f in faces]

    def tube(self, pts, rads, sides, color, rough=0.0, moss_to=0.0):
        P, C, N, T = [], [], [], []
        color = as_side(color)
        seam = 0
        if self.detailed:
            seam = 1  # the first column again, where the texture meets itself
            if max(rads) > 0.1:
                sides = round(sides * (2 if self.painted else 1.5))
            tile = TILE.get(surface_of(color), 1)
            around = max(1, round(max(rads) * math.tau / tile)) * tile
            start = scatter(pts[0] + pts[-1])
        cols = sides + seam
        gone = 0.0
        for i, (p, r) in enumerate(zip(pts, rads)):
            gone += (p - pts[i - 1]).length if i else 0
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = d.cross(V((0.3, 1, 0.2))).normalized()
            b = d.cross(a)
            for k in range(cols):
                t = k % sides / sides * math.tau
                if self.detailed:
                    T.append((start[0] + gone, start[1] + k / sides * around))
                o = a * math.cos(t) + b * math.sin(t)
                ridge = noise.noise(V((math.cos(t) * 2.5, math.sin(t) * 2.5, p.z * 0.6)))
                q = p + o * r * (1 + rough * ridge * 1.6)
                c = shade(color, 0.8 + 0.55 * noise.noise(q * 2.5) + rough * ridge)
                if moss_to:
                    m = max(0, 0.25 + noise.noise(q * 0.9 + V((5, 0, 0)))) * max(0, 1 - q.z / moss_to)
                    c = mix(c, MOSS, min(1, m * 1.6))
                P.append(q)
                C.append(c)
                N.append(o)
        F = [
            (i * cols + k, i * cols + (k + 1) % cols, (i + 1) * cols + (k + 1) % cols, (i + 1) * cols + k)
            for i in range(len(pts) - 1)
            for k in range(sides)
        ]
        self.add(P, C, N, F, T)
        return sides, cols

    def bough(self, p, d, size, pairs, tones, rnd, axis):
        """A drooping spray of needles. Normals point up and out, so crowns light softly."""
        side = d.cross(UP)
        side = side.normalized() if side.length > 0.1 else V((1, 0, 0))
        out = V((p.x - axis.x, p.y - axis.y, 0))
        nrm = UP * 0.9 + (out.normalized() * 0.6 if out.length > 0.05 else V((0, 0, 0)))
        width = 0.62 / pairs
        for j in range(pairs):
            f = j / max(1, pairs - 1)
            c = p + d * size * f * 0.85
            for sg in (-1, 1):
                reach = side * sg * rnd.uniform(0.6, 1.0) * (1 - 0.55 * f) + d * rnd.uniform(0.3, 0.6)
                tip = c + reach * size * 0.6 - UP * rnd.uniform(0.12, 0.42) * size
                w = d * size * width
                q = rnd.uniform(0.65, 1.25)
                dark, light = shade(tones[0], q), shade(tones[1], q)
                self.add([c - w, c + w, tip], [dark, dark, light], [nrm, nrm, nrm + side * sg * 0.4], [(0, 1, 2)])

    def box(self, p0, p1, w, h, color, segs=2, wear=0.0, taper=1.0, roll=0.0):
        """A squared timber, plank or bar from p0 to p1, `w` wide and `h` thick, with flat sides."""
        d = p1 - p0
        L = d.length
        d = d.normalized()
        side = d.cross(UP) if abs(d.z) < 0.95 else V((1, 0, 0))
        side = side.normalized()
        up = side.cross(d).normalized()
        if roll:
            side, up = side * math.cos(roll) + up * math.sin(roll), up * math.cos(roll) - side * math.sin(roll)
        tone = 0.82 + 0.4 * noise.random()
        color = as_side(color)
        if self.detailed and min(w, h) > 0.03:
            return self.rounded_box(p0, d, L, side, up, w, h, shade(color, tone), segs, wear, taper)
        rings, cols = [], []
        for i in range(segs + 1):
            t = i / segs
            k = 1 + (taper - 1) * t
            ring = []
            for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                q = p0 + d * L * t + side * sx * w / 2 * k + up * sz * h / 2 * k
                q += (side * noise.noise(q * 3.1) + up * noise.noise(q * 3.1 + V((9, 0, 0)))) * wear
                ring.append(q)
            rings.append(ring)
            cols.append([shade(color, tone * (0.88 + 0.5 * noise.noise(q * 2.3))) for q in ring])
        for e in range(4):
            f = (e + 1) % 4
            nrm = (-up, side, up, -side)[e]
            P, C = [], []
            for ring, col in zip(rings, cols):
                P += [ring[e], ring[f]]
                C += [col[e], col[f]]
            self.add(P, C, [nrm] * len(P), [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(segs)])
        self.add(rings[0], [shade(c, 0.8) for c in cols[0]], [-d] * 4, [(3, 2, 1, 0)])
        self.add(rings[-1], [shade(c, 1.1) for c in cols[-1]], [d] * 4, [(0, 1, 2, 3)])

    def rounded_box(self, p0, d, L, side, up, w, h, color, segs, wear, taper):
        """The same with its edges worn off. Each face keeps its own normals, and the strips between them blend."""
        c = min(0.022, min(w, h) * 0.2)
        at = scatter(p0 + d * L)
        faces = [((-1, -1), (1, -1), -up, w), ((1, -1), (1, 1), side, h), ((1, 1), (-1, 1), up, w), ((-1, 1), (-1, -1), -side, h)]
        P, C, N, T, E = [], [], [], [], []
        # Painted, each side has two more columns, between which the wear has faded out
        wide = 0.032 if self.painted else 0
        row = 16 if self.painted else 8

        def ring(along, k, shrink, dim, flat=None, end=False):
            # Where the board has been knocked about, by how far along it is
            mid = p0 + d * along
            around = 0.0
            for a, b, n, size in faces:
                run = (side * (b[0] - a[0]) + up * (b[1] - a[1])).normalized()
                marks = [(a, 1, 0.0, 0), (b, -1, size, 0)]
                if self.painted:
                    marks[1:1] = [(a, 1, 0.0, min(wide, size * 0.3)), (b, -1, size, min(wide, size * 0.3))]
                for (sx, sz), sign, edge, inside in marks:
                    corner = mid + side * sx * w / 2 * k + up * sz * h / 2 * k
                    corner += (side * noise.noise(corner * 3.1) + up * noise.noise(corner * 3.1 + V((9, 0, 0)))) * wear
                    chip = c * (1 + 0.9 * noise.noise(corner * 6 + V((0, 5, 0))))
                    q = corner + run * sign * (chip + inside)
                    E.append(0 if inside and not end else 1)
                    if shrink:
                        q -= (side * sx * w + up * sz * h).normalized() * shrink
                    P.append(q)
                    base = Paint(color, "end") if flat and surface_of(color) == "wood" else color
                    C.append(shade(base, dim * (0.88 + 0.5 * noise.noise(corner * 2.3))))
                    N.append(flat or n)
                    T.append((at[0] + (q - mid).dot(side), at[1] + (q - mid).dot(up)) if flat else (at[0] + along, at[1] + around + edge + sign * inside))
                around += size

        inset = min(c, L * 0.2)
        stops = [i / segs for i in range(segs + 1)]
        if self.painted:
            near = min(wide / L, 0.3 / segs)
            stops[1:1], stops[-1:-1] = [near], [1 - near]
            segs = len(stops) - 1
        for i, t in enumerate(stops):
            ring(inset + (L - 2 * inset) * t, 1 + (taper - 1) * t, 0, 1, end=i in (0, segs))
        ring(0, 1, c * 0.7, 0.8, -d)
        ring(L, taper, c * 0.7, 1.1, d)
        F = [(i * row + k, i * row + (k + 1) % row, (i + 1) * row + (k + 1) % row, (i + 1) * row + k) for i in range(segs) for k in range(row)]
        first, last, near, far = 0, segs * row, (segs + 1) * row, (segs + 2) * row
        F += [(near + k, near + (k + 1) % row, first + (k + 1) % row, first + k) for k in range(row)]
        F += [(last + k, last + (k + 1) % row, far + (k + 1) % row, far + k) for k in range(row)]
        F += [tuple(near + k for k in reversed(range(row))), tuple(far + k for k in range(row))]
        self.add(P, C, N, F, T, E if self.painted else None)

    def log(self, p0, p1, r0, r1, color, sides=8, rough=0.12, segs=3, ends=CUT, moss_to=0.0):
        """A round timber with sawn ends."""
        pts = [p0.lerp(p1, i / segs) for i in range(segs + 1)]
        s = len(self.v)
        sides, cols = self.tube(pts, [r0 + (r1 - r0) * i / segs for i in range(segs + 1)], sides, color, rough, moss_to)
        d = (p1 - p0).normalized()
        a = d.cross(V((0.3, 1, 0.2))).normalized()
        o = d.cross(a)
        half = TILE["end"] / 2  # the middle of the tile is the middle of the tree
        for first, n in ((s, -d), (s + segs * cols, d)):
            rim = self.v[first:first + sides]
            mid = sum(rim, V((0, 0, 0))) / sides
            flat = [(half + (p - mid).dot(a), half + (p - mid).dot(o)) for p in [mid] + rim]
            self.add([mid] + rim, [shade(ends, 0.6)] + [ends] * sides, [n] * (sides + 1), [(0, k + 1, (k + 1) % sides + 1) for k in range(sides)], flat)

    def block(self, c, size, color, rnd, yaw=0.0, wear=0.12, moss=0.0):
        """A rough stone (or lump): a box with every corner knocked about."""
        X = V((math.cos(yaw), math.sin(yaw), 0))
        Y = V((-math.sin(yaw), math.cos(yaw), 0))
        P = [
            c + X * sx * size[0] / 2 * rnd.uniform(1 - wear * 2, 1) + Y * sy * size[1] / 2 * rnd.uniform(1 - wear * 2, 1)
            + UP * sz * size[2] / 2 * rnd.uniform(1 - wear * 2, 1)
            for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
        ]
        tone = shade(color, rnd.uniform(0.7, 1.2))
        bevel = min(size) * 0.13
        Q, C, N, F, T, E, spot = [], [], [], [], [], [], {}
        for side, f in enumerate(((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0))):
            q = [P[i] for i in f]
            n = (q[1] - q[0]).cross(q[2] - q[0])
            col = mix(tone, MOSS, moss * rnd.uniform(0.3, 1)) if f[0] == 4 else tone
            tones = [shade(col, rnd.uniform(0.9, 1.1)) for _ in q]
            if not self.detailed:
                self.add(q, tones, [n] * 4, [(0, 1, 2, 3)])
                continue
            n = n.normalized()
            for i in range(4):
                to = (q[(i + 1) % 4] - q[i]).normalized() + (q[i - 1] - q[i]).normalized()
                spot[side, f[i]] = len(Q)
                Q.append(q[i] + to * bevel * (1 + 0.6 * noise.noise(q[i] * 4)))
                N.append((n + (q[i] - c).normalized() * 0.22).normalized())
            C += tones
            T += lay_flat(q, [n] * 4, (0, 1, 2, 3), surface_of(color))
            E += [1] * 4
            if self.painted:  # a smaller face inside the face, which the wear does not reach
                outer = [spot[side, k] for k in f]
                mid = sum((Q[i] for i in outer), V((0, 0, 0))) / 4
                inner = list(range(len(Q), len(Q) + 4))
                for i in outer:
                    Q.append(Q[i].lerp(mid, 0.34))
                    N.append((n * 2 + N[i]).normalized())
                C += [shade(t, 0.92) for t in tones]
                T += lay_flat([Q[i] for i in inner], [n] * 4, (0, 1, 2, 3), surface_of(color))
                E += [0] * 4
                F.append(tuple(inner))
                F += [(outer[i], outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]) for i in range(4)]
            else:
                F.append(tuple(spot[side, k] for k in f))
            for i in range(4):  # the edge shared with each face already made
                a, b = f[i], f[(i + 1) % 4]
                for other in range(side):
                    if (other, a) in spot and (other, b) in spot:
                        F.append((spot[side, b], spot[side, a], spot[other, a], spot[other, b]))
        if self.detailed:
            for k, p in enumerate(P):
                x, y, z = (i for (_, corner), i in spot.items() if corner == k)
                F.append((x, y, z) if (Q[y] - Q[x]).cross(Q[z] - Q[x]).dot(p - c) > 0 else (x, z, y))
            self.add(Q, C, N, F, T, E if self.painted else None)

    def sheet(self, fn, nu, nv, color, blotch=0.5, keep=None):
        """A cloth or hide: `fn(u, v)` gives points for u and v from 0 to 1. `keep` can cut holes."""
        P = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
        w = nu + 1
        N = []
        for j in range(nv + 1):
            for i in range(nu + 1):
                du = P[j * w + min(i + 1, nu)] - P[j * w + max(i - 1, 0)]
                dv = P[min(j + 1, nv) * w + i] - P[max(j - 1, 0) * w + i]
                N.append(du.cross(dv))
        C = []
        for k, p in enumerate(P):
            base = color((k % w) / nu, (k // w) / nv) if callable(color) else color
            C.append(shade(base, 0.9 + blotch * noise.noise(p * 1.7) + blotch * 0.5 * noise.noise(p * 5)))
        F = [
            (j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i)
            for j in range(nv) for i in range(nu)
            if keep is None or keep((i + 0.5) / nu, (j + 0.5) / nv)
        ]
        # As if it had been cut flat: as wide and as long as it is on average
        wide = sum((P[j * w + i + 1] - P[j * w + i]).length for j in range(nv + 1) for i in range(nu)) / (nv + 1) / nu
        long = sum((P[(j + 1) * w + i] - P[j * w + i]).length for j in range(nv) for i in range(w)) / w / nv
        self.add(P, C, N, F, [(i * wide, j * long) for j in range(nv + 1) for i in range(w)])

    def occlude(self, ground=True, reach=2.2, floor=0.3):
        """Bakes soft shadowing into the colors: corners, undersides and gaps go dark."""
        verts, faces = list(self.v), list(self.f)
        if ground:
            s = len(verts)
            verts += [V((-40, -40, 0)), V((40, -40, 0)), V((40, 40, 0)), V((-40, 40, 0))]
            faces.append((s, s + 1, s + 2, s + 3))
        tree = BVHTree.FromPolygons(verts, faces)
        dirs = []
        for k in range(28):  # evenly spread over the sphere
            z = 1 - (2 * k + 1) / 28
            r = math.sqrt(1 - z * z)
            dirs.append(V((r * math.cos(k * 2.39996), r * math.sin(k * 2.39996), z)))
        for i, (p, n) in enumerate(zip(self.v, self.n)):
            o = p + n * 0.03
            open_, total = 0.0, 0.0
            for d in dirs:
                w = d.dot(n)
                if w <= 0.05:
                    continue
                total += w
                hit = tree.ray_cast(o, d, reach)
                open_ += w if hit[0] is None else w * (hit[3] / reach) ** 1.5
            self.c[i] = shade(self.c[i], floor + (1 - floor) * (open_ / total if total else 1))

    def hand_paint(self):
        """Paints light and shadow into the colors: ridges light and warm, creases dark and cool, and all of it from above."""
        key = V((-0.45, -0.60, 0.66)).normalized()  # from the front, high up on one side
        joined, near = {}, {}
        spots = [joined.setdefault(tuple(round(x, 4) for x in p), len(joined)) for p in self.v]
        for f in self.f:
            for i, j in zip(f, f[1:] + f[:1]):
                near.setdefault(spots[i], set()).add(j)
                near.setdefault(spots[j], set()).add(i)
        bend = []
        for i, (p, n) in enumerate(zip(self.v, self.n)):
            ways = [d.normalized() for d in (self.v[j] - p for j in near.get(spots[i], ())) if d.length > 1e-5]
            bend.append(sum(-d.dot(n) for d in ways) / len(ways) if ways else 0)
        # A stroke is wider than one point
        soft = [(bend[i] + sum(bend[j] for j in near.get(spots[i], ()))) / (1 + len(near.get(spots[i], ()))) for i in range(len(bend))]
        low, high = min(p.z for p in self.v), max(p.z for p in self.v)
        ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
        for i, (p, n) in enumerate(zip(self.v, self.n)):
            dab = noise.noise(V((p.x * 34, p.y * 34, p.z * 9)))
            facing = n.dot(key) + 0.22 * dab
            tone = 0.70 + 0.26 * ease(-0.35, 0.10, facing) + 0.30 * ease(0.45, 0.80, facing)
            tone *= 1 + max(-0.42, min(0.50, soft[i] * 2.4)) + 0.07 * dab
            tone *= 0.82 + 0.30 * (p.z - low) / (high - low)  # the eye goes to the face
            warm = ease(0.55, 1.25, tone)
            self.c[i] = tuple(x * tone * (a + (b - a) * warm) for x, a, b in zip(self.c[i], (0.84, 0.90, 1.16), (1.12, 1.01, 0.88)))

    def mesh_object(self, name):
        """The collected mesh as an object in the scene, colored per vertex."""
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.array([(*(max(0, x) for x in c), 1) for c in self.c], "f").ravel())
        me.color_attributes.active_color = ca
        if self.layer:
            corners = np.empty(len(me.loops), "i4")
            me.loops.foreach_get("vertex_index", corners)
            # glTF counts v from the other end
            which = np.array([(i, 1 - e) for i, e in zip(self.layer, self.edge)], "f")
            for uvs, values in (("Grain", np.array(self.uv, "f")), ("Surface", which)):
                me.uv_layers.new(name=uvs).data.foreach_set("uv", values[corners].ravel())
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices(self.n)
        me.materials.append(painted())
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.select_set(True)
        return o

    def export(self, out, name, skin=None):
        """Writes a glb. `skin` is (bones, weights): see `export_parts`."""
        bones, weights = skin or (None, None)
        export_parts(out, name, {name: (self, weights)}, bones)


def as_side(color):
    """What shows along a timber whose sawn end has this color."""
    return Paint(color, "wood") if surface_of(color) == "end" else color


def scatter(p):
    """Somewhere on the texture to start from, so that no two boards are cut from the same one."""
    return (noise.noise(p * 7.3 + V((3, 0, 0))) * 9, noise.noise(p * 7.3 + V((0, 8, 0))) * 9)


def lay_flat(points, normals, face, surface):
    """Texture coordinates for something more or less flat: along its longest side if it has a grain."""
    n = sum(normals, V((0, 0, 0)))
    if surface in GRAINED:
        n = n.normalized() if n.length > 1e-6 else UP
        edges = [points[face[i]] - points[face[i - 1]] for i in range(len(face))]
        u = max(edges, key=lambda e: e.length)
        u = u - n * u.dot(n)
        u = u.normalized() if u.length > 1e-6 else n.orthogonal().normalized()
        v = n.cross(u)
        x, y = scatter(points[0])
        return [(x + (p - points[0]).dot(u), y + (p - points[0]).dot(v)) for p in points]
    k = max(range(3), key=lambda i: abs(n[i]))
    return [((p.y, p.z), (p.x, p.z), (p.x, p.y))[k] for p in points]


def painted():
    """The one material: it shows the vertex colors."""
    m = bpy.data.materials.get("forest")
    if m:
        return m
    m = bpy.data.materials.new("forest")
    m.use_nodes = True
    nodes = m.node_tree.nodes
    bsdf = next(x for x in nodes if x.type == "BSDF_PRINCIPLED")
    vc = nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    m.node_tree.links.new(vc.outputs[0], bsdf.inputs["Base Color"])
    return m


def export_parts(out, name, parts, bones=None):
    """Writes one glb of named meshes: {name: (builder, weights)}.

    With `bones`, (name, parent, head, tail) in game axes, the meshes share one skeleton;
    weights are a {bone: weight} per vertex.
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objects = [(b.mesh_object(part), weights) for part, (b, weights) in parts.items()]
    if bones:
        attach_skeleton(objects, bones)
    path = f"{out}/{name}.glb"
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True)
    tris = 0
    for o, _ in objects:
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
    print(f"ART {name}: {tris} tris, {os.path.getsize(path) // 1024} KB")


def compact(path):
    """Shrinks a big one-mesh glb by a third: normals in 4 bytes and colors in 8, which every loader reads."""
    raw = open(path, "rb").read()
    n = struct.unpack("<I", raw[12:16])[0]
    doc, blob = json.loads(raw[20:20 + n]), raw[28 + n:]
    out, views = b"", []
    kinds = {v: k for m in doc["meshes"] for p in m["primitives"] for k, v in p["attributes"].items()}
    for i, a in enumerate(doc["accessors"]):
        view = doc["bufferViews"][a["bufferView"]]
        data = blob[view.get("byteOffset", 0):][:view["byteLength"]]
        extra = {k: view[k] for k in ("target",) if k in view}
        kind = kinds.get(i, "")
        if kind in ("NORMAL", "COLOR_0") and a["componentType"] == 5126:
            v = np.frombuffer(data, "<f4").reshape(a["count"], -1)[:, :3]
            if kind == "NORMAL":
                data = np.pad(np.round(v * 127).astype("i1"), ((0, 0), (0, 1))).tobytes()
                a["componentType"], extra["byteStride"] = 5120, 4
            else:
                full = np.pad(v.clip(0, 1), ((0, 0), (0, 1)), constant_values=1)
                data = np.round(full * 65535).astype("<u2").tobytes()
                a["componentType"], a["type"] = 5123, "VEC4"
            a["normalized"] = True
            a.pop("min", None), a.pop("max", None)
        a["bufferView"] = len(views)
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": len(data), **extra})
        out += data + b"\0" * (-len(data) % 4)
    doc["bufferViews"], doc["buffers"] = views, [{"byteLength": len(out)}]
    doc["extensionsUsed"] = doc["extensionsRequired"] = ["KHR_mesh_quantization"]
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(out)))
        f.write(struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(out), b"BIN\0") + out)
    print(f"ART compacted {os.path.basename(path)}: {os.path.getsize(path) // 1024} KB")


def boulder(b, seed, sx, sy, h, cuts, sub=3, at=(0, 0, 0)):
    """Adds a boulder split along random planes, mossy on top."""
    rnd = random.Random(seed)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1)
    me = bpy.context.object.data
    pts = [v.co.copy() for v in me.vertices]
    faces = [tuple(p.vertices) for p in me.polygons]
    for _ in range(cuts):
        n = V((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.15, 0.7))).normalized()
        k = rnd.uniform(0.5, 0.8)
        pts = [p - n * max(0, p.dot(n) - k) for p in pts]
    off = V((seed, 0, 0))
    pts = [p * (1 + 0.10 * noise.noise(p * 2.2 + off) + 0.05 * noise.noise(p * 5 + off)) for p in pts]
    top = max(p.z for p in pts)
    pts = [V((p.x * sx, p.y * sy, (p.z + 0.35) / (top + 0.35) * h)) for p in pts]
    at = V(at)
    for f in faces:
        tri = [pts[i] for i in f]
        n = (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalized()
        c = (tri[0] + tri[1] + tri[2]) / 3
        if max(p.z for p in tri) < -0.05:
            continue
        tone = shade(STONE, 0.95 + 0.6 * noise.noise(c * 1.7 + off) + rnd.uniform(-0.07, 0.07))
        moss = max(0, n.z - 0.45) * max(0, 0.45 + 1.3 * noise.noise(c * 1.3 - off)) * 2.2
        tone = mix(mix(tone, MOSS, min(0.85, moss)), (0.05, 0.045, 0.035), max(0, 0.45 - c.z / h))
        b.add([p + at for p in tri], [tone] * 3, [n] * 3, [(0, 1, 2)])


def stave(b, at, along, back, color, wrap, half=0.68, wear=0.0):
    """A yew bow without its string: `along` is up the bow, `back` faces what it is aimed at."""
    n = 16
    pts, rads = [], []
    for i in range(n + 1):
        t = i / n * 2 - 1
        bend = -0.17 * abs(t) ** 1.8 + 0.055 * max(0, abs(t) - 0.86) / 0.14
        pts.append(at + along * t * half + back * bend)
        rads.append(0.019 * (1 - 0.55 * abs(t) ** 1.5))
    b.tube(pts, rads, 7, color, wear)
    g = [at + along * y for y in (-0.075, -0.06, 0.06, 0.075)]
    b.tube(g, [0.019, 0.024, 0.024, 0.019], 8, wrap)
    return pts[0], pts[-1]

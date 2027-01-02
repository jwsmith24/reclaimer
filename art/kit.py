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


# What a color can be the color of. src/client/scene/surfaces.ts gives each its shine and grain, in this order.
SURFACES = ("plain", "skin", "cloth", "leather", "metal", "hair", "gloss", "wood", "bark", "stone", "bone")


def of(surface, c):
    """A color that knows what it is the color of. `mix` and `shade` keep that."""
    assert surface in SURFACES, surface
    return (*c[:3], surface)


# Linear RGB. Everything stays dark and desaturated: the light does the rest.
BARK = of("bark", (0.100, 0.080, 0.064))
DEAD = of("bark", (0.150, 0.135, 0.118))
CUT = of("wood", (0.300, 0.215, 0.130))
MOSS = (0.070, 0.092, 0.028)
OLD_NEEDLE = ((0.032, 0.050, 0.034), (0.090, 0.118, 0.072))
YOUNG_NEEDLE = ((0.045, 0.080, 0.030), (0.150, 0.195, 0.070))
STONE = of("stone", (0.150, 0.150, 0.148))


def mix(a, b, t):
    """Of two surfaces the stronger one wins. A color without one, such as mud or rust, only tints."""
    kept = (a[3:] if t < 0.5 else b[3:]) or a[3:] or b[3:]
    return tuple(x + (y - x) * t for x, y in zip(a[:3], b[:3])) + kept


def shade(c, q):
    return tuple(x * q for x in c[:3]) + c[3:]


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
    """Collects triangles and quads with a color and a normal per vertex."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []
        # Where each point is in the relief, if there is one (see art/sculpt.py). (0, 0) is flat.
        self.uv, self.relief = [], None

    def add(self, points, colors, normals, faces, uv=None):
        s = len(self.v)
        self.uv += uv or [(0.0, 0.0)] * len(points)
        self.v += points
        self.c += colors
        self.n += [n.normalized() for n in normals]
        self.f += [tuple(s + i for i in f) for f in faces]

    def tube(self, pts, rads, sides, color, rough=0.0, moss_to=0.0):
        P, C, N = [], [], []
        for i, (p, r) in enumerate(zip(pts, rads)):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            a = d.cross(V((0.3, 1, 0.2))).normalized()
            b = d.cross(a)
            for k in range(sides):
                t = k / sides * math.tau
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
            (i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
            for i in range(len(pts) - 1)
            for k in range(sides)
        ]
        self.add(P, C, N, F)

    def bough(self, p, d, size, pairs, tones, rnd, axis, broad=1.0):
        """A drooping spray of needles. Normals point up and out, so crowns light softly. `broad` widens each needle spray."""
        side = d.cross(UP)
        side = side.normalized() if side.length > 0.1 else V((1, 0, 0))
        out = V((p.x - axis.x, p.y - axis.y, 0))
        nrm = UP * 0.9 + (out.normalized() * 0.6 if out.length > 0.05 else V((0, 0, 0)))
        width = 0.62 / pairs * broad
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

    def log(self, p0, p1, r0, r1, color, sides=8, rough=0.12, segs=3, ends=CUT, moss_to=0.0):
        """A round timber with sawn ends."""
        pts = [p0.lerp(p1, i / segs) for i in range(segs + 1)]
        s = len(self.v)
        self.tube(pts, [r0 + (r1 - r0) * i / segs for i in range(segs + 1)], sides, color, rough, moss_to)
        d = (p1 - p0).normalized()
        for first, n in ((s, -d), (s + segs * sides, d)):
            rim = self.v[first:first + sides]
            mid = sum(rim, V((0, 0, 0))) / sides
            self.add([mid] + rim, [shade(ends, 0.6)] + [ends] * sides, [n] * (sides + 1), [(0, k + 1, (k + 1) % sides + 1) for k in range(sides)])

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
        for f in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0)):
            q = [P[i] for i in f]
            n = (q[1] - q[0]).cross(q[2] - q[0])
            col = mix(tone, MOSS, moss * rnd.uniform(0.3, 1)) if f[0] == 4 else tone
            self.add(q, [shade(col, rnd.uniform(0.9, 1.1)) for _ in q], [n] * 4, [(0, 1, 2, 3)])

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
        self.add(P, C, N, F)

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

    def along(self, kinds):
        """Which way the grain runs at each point, in game axes: the long way of the plank, pole or trunk it belongs to."""
        P = np.array([tuple(p) for p in self.v])
        part = np.arange(len(P))

        def root(i):
            while part[i] != i:
                part[i] = part[part[i]]
                i = part[i]
            return i

        for f in self.f:
            a = root(f[0])
            for i in f[1:]:
                part[root(i)] = a
        roots = np.array([root(i) for i in range(len(P))])
        out = np.zeros((len(P), 3))
        fibrous = np.isin(kinds, [SURFACES.index("wood"), SURFACES.index("bark")])
        order = np.argsort(roots, kind="stable")
        for own in np.split(order, np.flatnonzero(np.diff(roots[order])) + 1):
            if not fibrous[own].any():
                continue
            size, ways = np.linalg.eigh(np.cov(P[own].T) if len(own) > 1 else np.eye(3))
            if size[1] > 0.8 * size[2]:
                continue  # as wide as it is long, such as the end of a log
            x, y, z = ways[:, 2]
            out[own] = np.array((x, z, -y)) * (1 if x + 1.1 * z - 1.2 * y > 0 else -1)
        return out

    def mesh_object(self, name, surfaces=False, grain=False):
        """The collected mesh as an object in the scene, colored per vertex. `surfaces` also writes what each color is of, and `grain` which way wood runs."""
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.array([(*(max(0, x) for x in c[:3]), 1) for c in self.c], "f").ravel())
        me.color_attributes.active_color = ca
        if surfaces:
            kinds = np.array([SURFACES.index(c[3]) if len(c) > 3 else 0 for c in self.c], "f")
            me.attributes.new("_SURFACE", "FLOAT", "POINT").data.foreach_set("value", kinds)
            if grain and np.isin(kinds, [SURFACES.index("wood"), SURFACES.index("bark")]).any():
                me.attributes.new("_ALONG", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", self.along(kinds).astype("f").ravel())
        if self.relief is not None:
            layer = me.uv_layers.new(name="UVMap")
            corner = np.zeros(len(me.loops), "i")
            me.loops.foreach_get("vertex_index", corner)
            uv = np.array(self.uv, "f")[corner]
            uv[:, 1] = 1 - uv[:, 1]
            layer.data.foreach_set("uv", uv.ravel())
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices(self.n)
        me.materials.append(painted() if self.relief is None else embossed(self.relief))
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.select_set(True)
        return o

    def export(self, out, name, skin=None):
        """Writes a glb. `skin` is (bones, weights): see `export_parts`."""
        bones, weights = skin or (None, None)
        export_parts(out, name, {name: (self, weights)}, bones)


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


def embossed(relief):
    """The same with a relief, which goes where a normal map would."""
    m = painted().copy()
    tall, wide = relief.shape[:2]
    im = bpy.data.images.new("relief", wide, tall, float_buffer=False, is_data=True)
    im.pixels.foreach_set(np.dstack([relief[::-1], np.ones((tall, wide))]).astype("f").ravel())
    im.pack()
    nodes, links = m.node_tree.nodes, m.node_tree.links
    picture, lean = nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeNormalMap")
    picture.image = im
    links.new(picture.outputs[0], lean.inputs["Color"])
    links.new(lean.outputs[0], next(x for x in nodes if x.type == "BSDF_PRINCIPLED").inputs["Normal"])
    return m


def sculpted(name):
    """A piece that was sculpted elsewhere (docs/models.md), and which bones carry each of its points."""
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), "sculpts", f"{name}.glb"), bone_heuristic="BLENDER")
    new = [o for o in bpy.data.objects if o not in old]
    piece = next(o for o in new if o.type == "MESH" and o.vertex_groups)
    names = [g.name for g in piece.vertex_groups]
    weights = [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in piece.data.vertices]
    piece.modifiers.clear()
    piece.vertex_groups.clear()
    place = piece.matrix_world.copy()
    piece.parent = None
    piece.matrix_world = place
    for o in new:
        if o != piece:
            bpy.data.objects.remove(o)
    return piece, weights


def export_parts(out, name, parts, bones=None, made=(), mend={}):
    """Writes one glb of named meshes: {name: (builder, weights)}.

    With `bones`, (name, parent, head, tail) in game axes, the meshes share one skeleton;
    weights are a {bone: weight} per vertex. `made` are finished pieces in sculpts/, which bring their own pictures and weights,
    and `mend` says of some of them where each of their points should be instead.
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    surfaces = any(len(c) > 3 for b, _ in parts.values() for c in b.c)
    objects = [(b.mesh_object(part, surfaces, not bones), weights) for part, (b, weights) in parts.items()]
    for m in made:
        o, weights = sculpted(m)
        if m in mend:
            back = o.matrix_world.inverted()
            for v in o.data.vertices:
                v.co = back @ mend[m](o.matrix_world @ v.co)
        objects.append((o, weights))
    for o, _ in objects:
        o.select_set(True)
    if bones:
        attach_skeleton(objects, bones)
    path = f"{out}/{name}.glb"
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_attributes=surfaces, export_image_format="WEBP", export_image_quality=92)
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
    n = 28
    pts, rads = [], []
    for i in range(n + 1):
        t = i / n * 2 - 1
        bend = -0.17 * abs(t) ** 1.8 + 0.055 * max(0, abs(t) - 0.86) / 0.14
        pts.append(at + along * t * half + back * bend)
        rads.append(0.0195 * (1 - 0.60 * abs(t) ** 1.4) * (1 + (0.10 if i in (6, 19) else 0)))
    b.tube(pts, rads, 9, color, wear)
    # A thong wound round the grip, thickest where the arrow rests
    g = [-0.078 + 0.156 * i / 26 for i in range(27)]
    b.tube([at + along * y for y in g], [(0.0205 if i in (0, 26) else 0.0235 + 0.0016 * (i % 2)) + 0.003 * max(0, y / 0.078) ** 6 for i, y in enumerate(g)], 9, wrap)
    for y in (-0.42, -0.24, 0.24, 0.42):  # bindings along the limbs
        t = y / half
        q = at + along * y - back * 0.17 * abs(t) ** 1.8
        r = 0.0195 * (1 - 0.60 * abs(t) ** 1.4)
        b.tube([q + along * d for d in (-0.012, -0.010, -0.004, 0.004, 0.010, 0.012)], [r, r + 0.0022, r + 0.0030, r + 0.0022, r + 0.0030, r], 9, shade(wrap, 1.3))
    return pts[0], pts[-1]

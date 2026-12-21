"""Builds the Thornwood models in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/forest.py

Writes public/models/forest/*.glb and ground.png. Models are in meters, colored per
vertex (no textures), and seeded, so a rerun gives the same forest. Old pines come in
two levels of detail: `<name>.glb` up close and `<name>_far.glb` in the distance.
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Vector as V, noise

OUT = os.path.abspath("public/models/forest")
os.makedirs(OUT, exist_ok=True)
UP = V((0, 0, 1))

# Linear RGB. Everything stays dark and desaturated: the light does the rest.
BARK = (0.100, 0.080, 0.064)
DEAD = (0.150, 0.135, 0.118)
CUT = (0.300, 0.215, 0.130)
MOSS = (0.070, 0.092, 0.028)
OLD_NEEDLE = ((0.032, 0.050, 0.034), (0.090, 0.118, 0.072))
YOUNG_NEEDLE = ((0.045, 0.080, 0.030), (0.150, 0.195, 0.070))
STONE = (0.150, 0.150, 0.148)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def shade(c, q):
    return tuple(x * q for x in c)


class Builder:
    """Collects triangles and quads with a color and a normal per vertex."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []

    def add(self, points, colors, normals, faces):
        s = len(self.v)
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

    def export(self, name):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.array([(*(max(0, x) for x in c), 1) for c in self.c], "f").ravel())
        me.color_attributes.active_color = ca
        me.shade_smooth()
        me.normals_split_custom_set_from_vertices(self.n)
        m = bpy.data.materials.new("forest")
        m.use_nodes = True
        nodes = m.node_tree.nodes
        bsdf = next(x for x in nodes if x.type == "BSDF_PRINCIPLED")
        vc = nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        m.node_tree.links.new(vc.outputs[0], bsdf.inputs["Base Color"])
        me.materials.append(m)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        o.select_set(True)
        path = f"{OUT}/{name}.glb"
        bpy.ops.export_scene.gltf(filepath=path, use_selection=True)
        me.calc_loop_triangles()
        print(f"ART {name}: {len(me.loop_triangles)} tris, {os.path.getsize(path) // 1024} KB")


def roots(b, rnd, r, sides, color):
    for k in range(5):
        a = k * math.tau / 5 + rnd.uniform(-0.3, 0.3)
        d = V((math.cos(a), math.sin(a), 0))
        far = rnd.uniform(2.3, 3.8) * r
        b.tube(
            [d * r * 0.4 + UP * r * 1.7, d * r * 1.4 + UP * r * 0.6, d * far - UP * 0.1],
            [r * 0.5, r * 0.36, r * 0.1], sides, color, 0.2, 1.5,
        )


def pine(name, seed, height, girth, lean, bare, reach, tones, boughs, far, dead=False, droop=0.5):
    """`bare` is the share of trunk with only broken dead branches; `reach` the crown's half width."""
    rnd = random.Random(seed)
    phase = rnd.uniform(0, 6)
    H = height * (rnd.uniform(0.7, 0.8) if dead else 1)

    def axis(z):
        t = z / height
        return V((lean * t * t * height * 0.16 + 0.22 * lean * math.sin(z * 0.5 + phase) - 0.22 * lean * math.sin(phase),
                  0.2 * lean * (math.sin(z * 0.62 + phase * 2) - math.sin(phase * 2)), z))

    b = Builder()
    n = 6 if far else 14
    color = DEAD if dead else BARK
    b.tube(
        [axis(H * i / n) for i in range(n + 1)],
        [girth * ((1 - 0.72 * i / n) if dead else (1 - i / n) ** 0.85) + 0.02 + girth * 0.8 * math.exp(-i * 14 / n * 0.8) for i in range(n + 1)],
        5 if far else 10, color, 0.12 if far else 0.34, 3.5,
    )
    if dead:  # a splintered top
        for k in range(1 if far else 4):
            a = rnd.uniform(0, 6.28)
            d = V((math.cos(a), math.sin(a), 0)) * girth * 0.2
            b.tube([axis(H) + d - UP * 0.2, axis(H) + d * 1.3 + UP * rnd.uniform(0.3, 0.9)], [girth * 0.17, 0.01], 3, DEAD)
    if not far:
        roots(b, rnd, girth, 5, color)

    for k in range(boughs):
        # Every branch draws from its own stream, so both levels of detail agree on shape.
        r = random.Random(seed * 1000 + k)
        t = 0.13 + 0.85 * ((k + r.uniform(0, 0.9)) / boughs)
        z = t * H
        a = k * 2.4 + r.uniform(-0.6, 0.6)
        snag = dead or t < bare or r.random() < 0.07
        crown = max(0.0, (t - bare) / (1 - bare)) if bare < 1 else 0.0
        L = r.uniform(0.35, 1.0) * reach * (0.75 if dead else 0.5) if snag else reach * (1.05 - crown) ** 0.8 * r.uniform(0.65, 1.1) + 0.25
        if far and snag and not dead and k % 2:
            continue
        d = V((math.cos(a), math.sin(a), 0))
        P = [axis(z)]
        segs = 3
        for i in range(segs):
            P.append(P[-1] + (d + V((r.uniform(-0.2, 0.2), r.uniform(-0.2, 0.2), 0.22 - (i + 1) * droop * 0.36))) * L / segs)
        if snag or not far:
            b.tube(P, [girth * 0.2 * (1 - t * 0.6) * (1 - i / segs) + 0.006 for i in range(segs + 1)], 3, DEAD if snag else BARK)
        if not snag:
            for i in range(1, segs + 1):
                size = L * 0.5 + 0.22
                b.bough(P[i - 1].lerp(P[i], 0.4), (P[i] - P[i - 1]).normalized(), size, 2 if far else 9, tones, r, axis(z))
    if not dead:
        r = random.Random(seed)
        for k in range(3):
            a = k * 2.1
            b.bough(axis(H * 0.955), (UP + V((math.cos(a), math.sin(a), 0)) * 0.25).normalized(), 0.6, 2 if far else 5, tones, r, axis(H))
    b.export(name + ("_far" if far else ""))


def stump(name, seed, r, h):
    rnd = random.Random(seed)
    b = Builder()
    b.tube([V((0, 0, -0.1)), V((0, 0, h * 0.4)), V((0, 0, h))], [r * 1.5, r * 1.1, r], 11, BARK, 0.3, h * 2.5)
    roots(b, rnd, r, 5, BARK)
    ring = [V((math.cos(k / 11 * math.tau) * r * 0.98, math.sin(k / 11 * math.tau) * r * 0.98, h + rnd.uniform(-0.03, 0.05))) for k in range(11)]
    b.add([V((0, 0, h + 0.03))] + ring, [shade(CUT, 0.6)] + [shade(CUT, rnd.uniform(0.75, 1.1)) for _ in ring], [UP] * 12,
          [(0, k + 1, (k + 1) % 11 + 1) for k in range(11)])
    for _ in range(5):  # torn splinters where the trunk gave way
        a = rnd.uniform(0, 1.6)
        p = V((math.cos(a) * r * 0.75, math.sin(a) * r * 0.75, h - 0.05))
        b.tube([p, p + V((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), rnd.uniform(0.12, 0.32)))], [r * 0.14, 0.005], 3, CUT)
    b.export(name)


def rock(name, seed, sx, sy, h, cuts, sub=3):
    """A boulder split along random planes, mossy on top."""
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
    b = Builder()
    for f in faces:
        tri = [pts[i] for i in f]
        n = (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalized()
        c = (tri[0] + tri[1] + tri[2]) / 3
        if max(p.z for p in tri) < -0.05:
            continue
        tone = shade(STONE, 0.95 + 0.6 * noise.noise(c * 1.7 + off) + rnd.uniform(-0.07, 0.07))
        moss = max(0, n.z - 0.45) * max(0, 0.45 + 1.3 * noise.noise(c * 1.3 - off)) * 2.2
        tone = mix(mix(tone, MOSS, min(0.85, moss)), (0.05, 0.045, 0.035), max(0, 0.45 - c.z / h))
        b.add(tri, [tone] * 3, [n] * 3, [(0, 1, 2)])
    b.export(name)


def blades(b, rnd, n, spread, h, w, tones, bend):
    for _ in range(n):
        a = rnd.uniform(0, 6.28)
        p = V((math.cos(a), math.sin(a), 0)) * rnd.uniform(0, spread)
        d = V((math.cos(a + rnd.uniform(-0.7, 0.7)), math.sin(a + rnd.uniform(-0.7, 0.7)), 0))
        s = d.cross(UP) * w
        hh = h * rnd.uniform(0.55, 1.1)
        mid = p + d * hh * bend * 0.35 + UP * hh * 0.6
        q = rnd.uniform(0.7, 1.2)
        lo, hi = shade(tones[0], q), shade(tones[1], q)
        b.add([p - s - UP * 0.05, p + s - UP * 0.05, mid + s * 0.7, mid - s * 0.7, p + d * hh * bend + UP * hh * 0.95],
              [lo, lo, mix(lo, hi, 0.5), mix(lo, hi, 0.5), hi], [UP + d * 0.3] * 5, [(0, 1, 2, 3), (3, 2, 4)])


def undergrowth():
    b = Builder()
    blades(b, random.Random(1), 9, 0.28, 0.5, 0.022, ((0.030, 0.036, 0.014), (0.165, 0.150, 0.070)), 0.7)
    b.export("grass")

    b, rnd = Builder(), random.Random(2)
    for k in range(7):
        a = k * math.tau / 7 + rnd.uniform(-0.3, 0.3)
        d = V((math.cos(a), math.sin(a), 0))
        L = rnd.uniform(0.5, 0.8)
        P = [V((0, 0, 0)), d * L * 0.4 + UP * L * 0.6, d * L + UP * L * 0.45]
        for i in (0, 1):
            b.bough(P[i], (P[i + 1] - P[i]).normalized(), L * 0.55, 4, ((0.026, 0.042, 0.016), (0.085, 0.105, 0.035)), rnd, V((0, 0, 0)))
    b.export("fern")

    b, rnd = Builder(), random.Random(3)
    for k in range(9):
        a = rnd.uniform(0, 6.28)
        d = V((math.cos(a), math.sin(a), 0)) * rnd.uniform(0.3, 0.9)
        p1 = d * 0.45 + UP * rnd.uniform(0.3, 0.55)
        p2 = d + UP * rnd.uniform(0.55, 1.1)
        b.tube([V((0, 0, -0.05)), p1, p2], [0.028, 0.017, 0.003], 3, DEAD)
        for s in (-1, 1):
            e = p1 + (d.cross(UP) * s * 0.4 + d * 0.3 + UP * rnd.uniform(0.15, 0.4)) * 0.8
            b.tube([p1, e], [0.012, 0.002], 3, DEAD)
    b.export("bramble")

    b, rnd = Builder(), random.Random(4)
    b.tube([V((-1.3, 0, 0.05)), V((-0.4, 0.08, 0.1)), V((0.5, 0.02, 0.09)), V((1.4, -0.12, 0.05))], [0.13, 0.14, 0.11, 0.05], 7, DEAD, 0.3, 0.45)
    for x, s in ((-0.5, 1), (0.2, -1), (0.8, 1)):
        b.tube([V((x, 0, 0.12)), V((x + 0.3, s * 0.4, 0.28)), V((x + 0.45, s * 0.7, 0.2))], [0.04, 0.025, 0.004], 4, DEAD)
    b.export("deadwood")


def ground():
    """A seamless grayscale soil texture: filtered noise plus grit. It multiplies the terrain colors."""
    n = 512
    rng = np.random.default_rng(5)
    fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
    k = np.hypot(fx, fy) * n
    k[0, 0] = 1

    def layer(power, lo):
        a = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * k**-power * (k > lo)).real
        return a / a.std()

    a = 0.76 + 0.085 * layer(1.3, 3) + 0.05 * layer(0.6, 20)
    a -= 0.16 * (layer(0.9, 12) > 1.7)  # dark specks: needles, wet hollows
    a += 0.13 * (layer(0.9, 16) > 2.2)  # pale grit
    a = np.clip(a, 0.25, 1)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    img = bpy.data.images.new("ground", n, n)
    img.pixels.foreach_set(np.dstack([a, a * 0.985, a * 0.96, np.ones_like(a)]).astype("f").ravel())
    img.filepath_raw = f"{OUT}/ground.png"
    img.file_format = "PNG"
    img.save()
    print("ART ground.png", os.path.getsize(f"{OUT}/ground.png") // 1024, "KB")


for far in (False, True):
    pine("old_pine_a", 11, 11.5, 0.36, 0.8, 0.36, 2.5, OLD_NEEDLE, 58, far)
    pine("old_pine_b", 23, 13.0, 0.40, -1.3, 0.42, 2.2, OLD_NEEDLE, 54, far, droop=0.75)
    pine("old_pine_c", 37, 9.8, 0.38, 1.9, 0.40, 2.7, OLD_NEEDLE, 54, far, droop=0.6)
    pine("dead_pine", 41, 10.0, 0.34, 1.2, 1.0, 1.9, OLD_NEEDLE, 26, far, dead=True)
pine("young_pine", 53, 4.6, 0.13, 0.35, 0.05, 1.25, YOUNG_NEEDLE, 44, False, droop=0.3)
stump("old_stump", 3, 0.38, 0.75)
stump("young_stump", 4, 0.15, 0.4)
rock("rock_a", 5, 1.45, 1.15, 1.5, 11)
rock("rock_b", 9, 0.85, 0.7, 1.05, 9, 2)
rock("rock_c", 14, 1.0, 0.8, 0.6, 9, 2)
undergrowth()
ground()

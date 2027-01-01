"""The artificer's machines, from sculpts generated out of paintings (docs/models.md, "Generated models").

    uv run -q --python 3.13 --with bpy==5.3.1 --with numpy art/machines.py <folder of sculpts> [names]

Each has a `_shape.glb`, with all the detail, and a `_textured.glb`, with the colors. What comes out is light, stands on the
ground with its front to +z, and has three pictures: color, the detail as normals, and what glows by itself.
"""
import math
import os
import sys

import bpy
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../public/models/machines")
SIZE = 1024
# The sculpt, how tall it is to be in meters, triangles, quarter turns, and the part of it that glows: from and to, in
# parts of its width, depth (0 is the front) and height.
MACHINES = {
    "cookpot": ("cookpot_v2_picture_0", 1.42, 7000, 0, ((0, 1), (0, 1), (0, 0.24))),
    "stitcher": ("stitcher_v2_picture_2", 1.6, 8000, 0, None),
    "lathe": ("lathe_v2_picture_2", 1.55, 7000, -1, None),
    "smelter": ("smelter_v2_picture_1", 2.2, 7000, 0, ((0.3, 0.8), (0, 0.4), (0.15, 0.5))),
    "autoforge": ("autoforge_v2_picture_0", 1.02, 6500, 0, ((0.1, 0.9), (0, 1), (0.2, 0.62))),
}


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    o = next(o for o in bpy.data.objects if o not in before and o.type == "MESH")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    o.parent = None
    bpy.ops.object.transform_apply()
    return o


def image(name, data=None, color=True):
    i = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    i.colorspace_settings.name = "sRGB" if color else "Non-Color"
    if data is not None:
        i.pixels.foreach_set(np.ascontiguousarray(data, dtype=np.float32).ravel())
        i.update()
    return i


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def inside(mesh, box):
    """Which pixels belong to faces in the box."""
    at = np.array([v.co[:] for v in mesh.vertices])
    lo, hi = at.min(0), at.max(0)
    uv = mesh.uv_layers.active.data
    mask = np.zeros((SIZE, SIZE), dtype=bool)
    for f in mesh.polygons:
        c = (np.array(f.center) - lo) / (hi - lo)
        if not all(a <= k <= b for k, (a, b) in zip(c, box)):
            continue
        t = np.array([uv[i].uv[:] for i in f.loop_indices]) * SIZE
        x0, y0 = np.maximum(np.floor(t.min(0)).astype(int) - 1, 0)
        x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int) + 2, SIZE)
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        side = [(t[(k + 1) % 3][0] - t[k][0]) * (gy - t[k][1]) - (t[(k + 1) % 3][1] - t[k][1]) * (gx - t[k][0]) for k in range(3)]
        long = [max(1e-6, float(np.hypot(*(t[(k + 1) % 3] - t[k])))) for k in range(3)]
        d = np.array([s / l for s, l in zip(side, long)])
        mask[y0:y1, x0:x1] |= (d > -1).all(0) | (d < 1).all(0)
    return mask


def finish(name, folder):
    sculpt, tall, triangles, turns, hot = MACHINES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fine = load(f"{folder}/{sculpt}_shape.glb")
    low = load(f"{folder}/{sculpt}_textured.glb")
    gap = max(abs(a - b) for a, b in zip(fine.dimensions, low.dimensions))
    assert gap < 0.05, f"{name}: the two sculpts are not the same size"

    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.object.mode_set(mode="OBJECT")
    m = low.modifiers.new("less", "DECIMATE")
    m.ratio = triangles / len(low.data.polygons)
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="less")
    low.data.shade_smooth()

    shader = next(n for n in low.data.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    painted = shader.inputs["Base Color"].links[0].from_node.image
    painted.scale(SIZE, SIZE)
    color = pixels(painted)

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    b = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.9
    low.data.materials.clear()
    low.data.materials.append(mat)

    relief = image("normal", color=False)
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = relief
    tree.nodes.active = node
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 4
    fine.select_set(True)
    bpy.ops.object.bake(type="NORMAL", use_selected_to_active=True, cage_extrusion=0.03, max_ray_distance=0.08, margin=6)
    bend = tree.nodes.new("ShaderNodeNormalMap")
    tree.links.new(node.outputs["Color"], bend.inputs["Color"])
    tree.links.new(bend.outputs["Normal"], b.inputs["Normal"])

    def wear(data, label, socket):
        n = tree.nodes.new("ShaderNodeTexImage")
        n.image = image(label, data)
        tree.links.new(n.outputs["Color"], b.inputs[socket])

    # They are painted to be lit with a shine, which the game doesn't have: without it the darks are black and the rest gaudy.
    plain = color.copy()
    plain[..., :3] = 0.05 + 0.9 * plain[..., :3] ** 0.72
    grey = plain[..., :3].mean(-1, keepdims=True)
    plain[..., :3] = grey + 0.78 * (plain[..., :3] - grey)
    wear(plain, "color", "Base Color")
    if hot:
        r, g, bl = color[..., 0], color[..., 1], color[..., 2]
        heat = np.clip((r - 0.42) / 0.25, 0, 1) * np.clip((r - bl - 0.2) / 0.2, 0, 1) * inside(low.data, hot)
        glow = color.copy()
        glow[..., :3] *= heat[..., None]
        wear(glow, "glow", "Emission Color")
        b.inputs["Emission Strength"].default_value = 1
        print(f"{name}: {100 * (heat > 0.5).mean():.1f}% of it glows")

    low.rotation_mode = "XYZ"
    low.rotation_euler = (0, 0, turns * math.pi / 2)
    low.scale = [tall / low.dimensions.z] * 3
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.ops.object.transform_apply()
    at = np.array([v.co[:] for v in low.data.vertices])
    lo, hi = at.min(0), at.max(0)
    low.location = (-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2] - 0.02)
    bpy.ops.object.transform_apply()
    low.name = low.data.name = name
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", use_selection=True, export_image_format="WEBP", export_image_quality=82, export_animations=False)
    print(f"{name}: {len(low.data.polygons)} triangles, {' x '.join(f'{v:.2f}' for v in hi - lo)} m, {os.path.getsize(f'{OUT}/{name}.glb') / 1e6:.2f} MB")


folder, *names = sys.argv[1:]
for n in names or MACHINES:
    finish(n, folder)

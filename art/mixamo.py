"""Bakes a recorded clip onto the hero's bones, as the angles src/client/scene/hero.ts plays: one from Mixamo, or from Quaternius' Universal Animation Library.

Download the clip from Mixamo as FBX ("without skin" is enough), then from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mixamo.py path/to/clip.fbx run

A number after the name keeps only every so many frames, enough for slow clips: `idle.fbx idle 4`.
The word `once` keeps a clip from being treated as a loop even if it ends as it began: attacks, say.
That writes src/client/scene/clips/run.json. Keep the FBX itself out of the repo: Mixamo's terms
let a game ship its animations, but not hand out the original files.

The Universal Animation Library (CC0, https://opengameart.org/content/universal-animation-library) is one file
of many clips. Give the .glb made for Godot, and then the name of the clip in it after an `@`:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mixamo.py library.glb@Idle_Talking_Loop talk 2
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector as V

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
source, name, *more = sys.argv[1:]
source, _, chosen = source.partition("@")
ONCE = "once" in more
STEP = next((int(m) for m in more if m.isdigit()), 1)

# Our bone, Mixamo's, and the parent whose turn it builds on
BONES = [("hips", "Hips", None), ("spine", "Spine1", "hips"), ("chest", "Spine2", "spine"), ("neck", "Neck", "chest"), ("head", "Head", "neck")]
for s, side in (("l", "Left"), ("r", "Right")):
    BONES += [(f"ua_{s}", f"{side}Arm", "chest"), (f"fa_{s}", f"{side}ForeArm", f"ua_{s}"), (f"hand_{s}", f"{side}Hand", f"fa_{s}")]
    BONES += [(f"th_{s}", f"{side}UpLeg", "hips"), (f"sh_{s}", f"{side}Leg", f"th_{s}"), (f"ft_{s}", f"{side}Foot", f"sh_{s}")]

if chosen:
    # The first library names its bones one way, and the second as Unreal does
    NAMES = {"Hips": ("DEF-hips", "pelvis"), "Spine1": ("DEF-spine.002", "spine_02"), "Spine2": ("DEF-spine.003", "spine_03"), "Neck": ("DEF-neck", "neck_01"), "Head": ("DEF-head", "Head"),
             "Arm": ("DEF-upper_arm", "upperarm"), "ForeArm": ("DEF-forearm", "lowerarm"), "Hand": ("DEF-hand", "hand"), "UpLeg": ("DEF-thigh", "thigh"), "Leg": ("DEF-shin", "calf"), "Foot": ("DEF-foot", "foot")}

    def theirs(m, second):
        side = next((k for k in ("Left", "Right") if m.startswith(k)), "")
        return NAMES[m[len(side):]][second] + (side and (f"_{side[0].lower()}" if second else f".{side[0]}"))

# Both rest with their arms straight out; ours hang. Which way each of our arm bones points at rest:
HANG = {"ua": (0.075, -0.26, -0.01), "fa": (0.055, -0.24, 0.05), "hand": (0.055, -0.24, 0.05)}
HIPS = 0.98  # height of the hero's hips

# Blender's axes to the game's
AXES = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))

bpy.ops.wm.read_factory_settings(use_empty=True)
if chosen:
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=source)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    rig.animation_data.action = next(a for a in bpy.data.actions if a.name.split(".")[0].removesuffix("_Rig") == chosen)
    rig.animation_data.action_slot = rig.animation_data.action.slots[0]
    second = "pelvis" in rig.data.bones
    BONES = [(b, theirs(m, second), parent) for b, m, parent in BONES]
    prefix, HIPS_BONE = "", theirs("Hips", second)
else:
    bpy.ops.import_scene.fbx(filepath=source)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    HIPS_BONE = next(b.name for b in rig.data.bones if b.name.endswith("Hips"))
    prefix = HIPS_BONE[: -len("Hips")]
first, last = (round(f) for f in rig.animation_data.action.frame_range)
frames = range(first, last + 1)


def turned(m):
    return (AXES @ m.to_3x3().normalized() @ AXES.transposed())


rest = {b: turned(rig.matrix_world @ rig.data.bones[prefix + m].matrix_local) for b, m, _ in BONES}
fix = {}
for b, _, _ in BONES:
    fix[b] = Matrix.Identity(3)
    if b[:-2] in HANG:
        s = 1 if b.endswith("l") else -1
        x, y, z = HANG[b[:-2]]
        fix[b] = V((s * x, y, z)).rotation_difference(V((s, 0, 0))).to_matrix()

tall = (rig.matrix_world @ rig.data.bones[HIPS_BONE].head_local).z
out = {b: [] for b, _, _ in BONES}
seam = {}
rise, travel = [], []
for f in frames:
    bpy.context.scene.frame_set(f)
    world = {b: turned(rig.matrix_world @ rig.pose.bones[prefix + m].matrix) @ rest[b].transposed() @ fix[b] for b, m, _ in BONES}
    for b, _, parent in BONES:
        r = (world[parent].transposed() @ world[b]) if parent else world[b]
        seam.setdefault(b, [r.to_quaternion()] * 2)[1:] = [r.to_quaternion()]
        # three.js reads these as Euler XYZ
        a = [math.atan2(-r[1][2], r[2][2]), math.asin(max(-1, min(1, r[0][2]))), math.atan2(-r[0][1], r[0][0])]
        if out[b]:  # never jump a whole turn between frames
            a = [x + math.tau * round((p - x) / math.tau) for x, p in zip(a, out[b][-1])]
        out[b].append(a)
    at = rig.matrix_world @ rig.pose.bones[HIPS_BONE].head
    rise.append((at.z / tall - 1) * HIPS)
    travel.append((at.x, -at.y))

# A loop ends where it began, and that last frame would only repeat the first.
loops = not ONCE and max(a.rotation_difference(z).angle % math.tau for a, z in seam.values()) < 0.15
if loops:
    for a in (rise, travel, *out.values()):
        a.pop()

# A gait starts as the left foot lands, as our own strides do: the thigh well forward and the knee at its straightest.
n = len(rise)
forward = min(a[0] for a in out["th_l"])
going = math.dist(travel[0], travel[-1]) > 0.5
start = 0 if not (going and loops) else min((i for i in range(n) if out["th_l"][i][0] < forward * 0.6), key=lambda i: out["sh_l"][i][0])
spin = lambda a: (a[start:] + a[:start])[::STEP]
clip = {
    # How far forward a clip that plays once has gone, frame by frame
    **({} if loops else {"travel": [round(y - travel[0][1], 3) for _, y in travel][::STEP]}),
    "rise": [round(x, 4) for x in spin(rise)],
    "bones": {b: [[round(x, 3) for x in a] for a in spin(v)] for b, v in out.items()},
}
path = os.path.join(ROOT, "src/client/scene/clips", f"{name}.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w") as f:
    f.write("{\n" + "".join(f'  "{k}": {json.dumps(clip[k])},\n' for k in clip if k != "bones") + '  "bones": {\n')
    f.write(",\n".join(f'    "{b}": {json.dumps(v)}' for b, v in clip["bones"].items()))
    f.write("\n  }\n}\n")
fps = bpy.context.scene.render.fps
print(f"CLIP {name}: {"loop" if loops else "once"}, {n} frames, {n / fps:.2f} s, moving {(travel[-1][0] - travel[0][0]) * n / (n - 1):.2f} m to its left and {(travel[-1][1] - travel[0][1]) * n / (n - 1):.2f} m forward")

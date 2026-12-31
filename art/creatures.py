"""Builds the wolf, the mine spider and the wagon's mule in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/creatures.py

Name some of them after it, such as `wolf spider`, to build only those.

Writes public/models/creatures/*.glb: one skinned mesh each, colored per vertex. Bodies start
as overlapping lumps tied to bones, which are fused into one skin. All but the mule's are
worked finer than that, by art/sculpt.py. There are no baked
animations: src/client/scene/creatures.ts poses the bones by name.
"""
import math
import random
import sys

import bpy  # noqa: F401  (must load before mathutils)
from mathutils import Vector as V, noise

from body import Capsule, Creature, G, Lump, fuse
from gear import ear, lock, shell
from kit import UP, mix, of, out_dir, shade
from sculpt import carve

OUT = out_dir("creatures")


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


def wolf_flesh(clay):
    """What shows of the wolf where the fur lies short: the face, the legs, and the way the coat runs."""
    groove, ridge = clay.groove, clay.ridge
    for s in (-1, 1):
        S = lambda *pts: [(s * x, y, z) for x, y, z in pts]
        ridge(S((0.022, 1.222, 0.96), (0.060, 1.240, 0.90), (0.105, 1.235, 0.84)), 0.0150, 0.0130)  # brow
        groove(S((0.070, 1.205, 0.92)), 0.0170, 0.0120, 0.2)
        ridge(S((0.060, 1.170, 0.93), (0.105, 1.165, 0.86), (0.130, 1.190, 0.78)), 0.0200, 0.0120)  # cheekbone
        groove(S((0.014, 1.225, 0.93), (0.012, 1.260, 0.86)), 0.0090, 0.0070)
        for k in range(4):  # a snarl, all the way up the muzzle
            z = 1.13 - k * 0.032
            groove(S((0.012, 1.178 + k * 0.004, z), (0.038, 1.164 + k * 0.003, z + 0.004 + 0.006 * (k % 2)), (0.056, 1.138 + 0.006 * (k % 3), z - 0.014)), 0.0066, 0.0036, 0.8)
        ridge(S((0.034, 1.108, 1.14), (0.052, 1.104, 1.06), (0.064, 1.108, 0.96), (0.082, 1.128, 0.88)), 0.0085, 0.0085)  # lip
        groove(S((0.012, 1.128, 1.20), (0.022, 1.118, 1.18)), 0.0060, 0.0070, 0.2)
        # Shoulder and haunch
        groove(S((0.22, 1.02, 0.18), (0.24, 0.86, 0.20), (0.24, 0.70, 0.22)), 0.0320, 0.0200)
        groove(S((0.20, 0.98, -0.30), (0.22, 0.80, -0.28), (0.22, 0.62, -0.26)), 0.0320, 0.0200)
        # Forelegs: bone and tendon, the wrist, and a dewclaw's knob
        groove(S((0.215, 0.44, 0.27), (0.205, 0.30, 0.28), (0.195, 0.18, 0.30)), 0.0130, 0.0090)
        groove(S((0.115, 0.44, 0.27), (0.120, 0.30, 0.28), (0.125, 0.18, 0.30)), 0.0130, 0.0080)
        ridge(S((0.165, 0.48, 0.21)), 0.0260, 0.0160)
        ridge(S((0.160, 0.145, 0.35)), 0.0220, 0.0100)
        ridge(S((0.160, 0.120, 0.265)), 0.0140, 0.0110)
        # Hind legs: thigh, the great tendon, the hock
        groove(S((0.255, 0.72, -0.38), (0.250, 0.58, -0.34), (0.230, 0.46, -0.42)), 0.0220, 0.0150)
        groove(S((0.200, 0.46, -0.52), (0.190, 0.38, -0.60)), 0.0130, 0.0110)
        groove(S((0.120, 0.46, -0.52), (0.130, 0.38, -0.60)), 0.0130, 0.0100)
        ridge(S((0.160, 0.320, -0.70)), 0.0200, 0.0160)
        ridge(S((0.160, 0.28, -0.60), (0.160, 0.16, -0.575), (0.160, 0.09, -0.56)), 0.0110, 0.0060)
        for z in (0.0, -0.91):  # four toes to a paw
            for k in (-0.5, 0.5, -1.5, 1.5):
                ridge(S((0.16 + k * 0.026, 0.052, 0.435 + z - abs(k) * 0.012)), 0.0135, 0.0125)
            for k in (-1, 0, 1):
                groove(S((0.16 + k * 0.026, 0.085, 0.385 + z), (0.16 + k * 0.027, 0.050, 0.455 + z), (0.16 + k * 0.027, 0.020, 0.460 + z)), 0.0060, 0.0140, 0.1)

    def lie(p, n):
        """Hair by hair: long streaks the way the coat runs, back along the body and down the legs."""
        x, y, z = p.x, p.z, -p.y
        wave = noise.noise_vector(p * 9) * 1.1
        leg = y < 0.60
        q = (V((x * 75, z * 75, y * 13)) if leg else V((x * 70, y * 70 + z * 12, z * 13))) + wave
        fine = noise.noise(q) + 0.6 * noise.noise(q * 2.1)
        face = z > 0.90 and y > 1.0
        return (0.0011 if face else 0.0024) * fine + 0.0030 * noise.noise(p * 13)

    clay.texture(lie)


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
    back, flank, pale = of("hair", (0.046, 0.046, 0.049)), of("hair", (0.150, 0.150, 0.152)), of("hair", (0.300, 0.290, 0.270))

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
    P, N, F, uv, _, w.b.relief = carve(parts, 0.0046, 14, 5200, wolf_flesh, k=1.35)
    w.b.add(P, [coat(p, n) for p, n in zip(P, N)], N, F, uv)
    w.tie()

    # The coat in locks, lying back along the body, longest at the ruff, spine and tail. They keep their distance from each other.
    order = list(range(len(P)))
    rnd.shuffle(order)
    taken = {}
    for i in order:
        p, n = P[i], N[i]
        x, y, z = p.x, p.z, -p.y
        cheek = 0.66 < z < 0.84 and abs(x) > 0.085 and y < 1.23
        if z > 0.66 and not cheek or y < 0.50 and z > -0.85:
            continue
        tail, ruff, spine = z < -0.72, z > 0.22 and y > 0.66, n.z > 0.72
        apart = 0.039 if ruff else 0.035 if tail or spine else 0.043
        cell = tuple(math.floor(c / apart) for c in p)
        if any((p - q).length < apart for d in range(27) for q in taken.get((cell[0] + d % 3 - 1, cell[1] + d // 3 % 3 - 1, cell[2] + d // 9 - 1), ())):
            continue
        taken.setdefault(cell, []).append(p)
        flow = G(0, -0.9, -0.6) if tail else G(0, -0.60, -1) if ruff else G(0, -0.30, -1) if y > 0.7 else G(0, -1, -0.5)
        flow = flow - n * flow.dot(n)
        if flow.length < 0.2:
            continue
        flow = (flow.normalized() + n * (0.30 if ruff or tail else 0.24 if spine else 0.10)).normalized()
        long = rnd.uniform(0.8, 1.25) * (0.185 if ruff else 0.16 if tail else 0.150 if spine else 0.120)
        c = shade(coat(p, n), rnd.uniform(0.75, 1.3))
        lock(w, p - n * 0.010, n, flow, long, 0.0195 if ruff else 0.0170, shade(c, 0.45), shade(mix(c, pale, 0.25), 1.35), lambda _, k=w.weights[i]: k, rnd)

    dark, gum = (0.012, 0.011, 0.011), (0.055, 0.018, 0.016)
    ivory = of("bone", (0.42, 0.38, 0.28))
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
        w.lump((s * 0.076, 1.206, 0.914), (0.012, 0.010, 0.009), of("gloss", (0.62, 0.40, 0.05)), "head", 4, 7)
        lid = lambda ps, r, c: (w.b.tube([G(s * a, b, c_) for a, b, c_ in ps], r, 6, c), w.tie("head"))
        lid(((0.050, 1.200, 0.938), (0.062, 1.214, 0.930), (0.078, 1.222, 0.916), (0.094, 1.220, 0.895)), [0.004, 0.0078, 0.0085, 0.004], shade(back, 0.9))
        lid(((0.052, 1.198, 0.936), (0.068, 1.193, 0.928), (0.084, 1.198, 0.910), (0.095, 1.212, 0.892)), [0.003, 0.0048, 0.0048, 0.003], dark)

        def cup(u, v):  # an ear, pricked and turned a little out
            t, a = v, (u - 0.5) * 2
            wide = 0.058 * (1 - t**1.7) * (1 + 0.35 * t) + 0.0015
            mid = V((0.080 + 0.022 * t, 1.245 + 0.150 * t, 0.775 - 0.012 * t))
            return G(s * (mid.x + a * wide * 0.86), mid.y - 0.018 * abs(a) * (1 - t), mid.z + 0.030 * a * a * (1 - 0.5 * t) + 0.020 * a * (1 - t))

        fur = lambda u, v, p: shade(back, (1.9 + 0.9 * noise.noise(V((u * 14, v * 3, 1)))) * (1.25 - 0.6 * v))
        lining = lambda u, v, p: shade(mix(shade(gum, 1.6), flank, min(1, abs(u - 0.5) * 2.2)), 0.7 + 0.5 * v)
        shell(w, (lambda u, v: cup(1 - u, 1 - v)) if s < 0 else (lambda u, v: cup(u, 1 - v)), 8, 7, lambda u, v, p: lining(u, 1 - v, p), lambda u, v, p: fur(u, 1 - v, p), 0.007, "head", 1.3)
        for k in range(5):  # tufts inside
            q = cup(0.3 + k * 0.1, 0.10)
            lock(w, q, G(0, 0.2, 1), G(s * (k - 2) * 0.12, 1, 0.12).normalized(), 0.065, 0.007, shade(flank, 0.9), pale, "head", rnd)
        for bone, z in ((f"ff_{'l' if s > 0 else 'r'}", 0.445), (f"hf_{'l' if s > 0 else 'r'}", -0.465)):
            for k in (-1.5, -0.5, 0.5, 1.5):
                y, front = 0.036, z + 0.008 - abs(k) * 0.012
                w.spike(G(s * 0.16 + k * 0.026, y, front), G(s * 0.16 + k * 0.028, 0.006, front + 0.036), 0.0075, of("bone", (0.045, 0.040, 0.036)), bone, 5, G(0, 0.006, 0.004))
    w.export(OUT, "wolf", 0.45, 0.5)


# --------------------------------------------------------------------------
# A mule, for the wagon: 1.35 m at the shoulder, long in the ear, in a harness.

MULE_BONES = [
    ("hips", None, (0, 1.10, -0.62), (0, 1.14, -0.10)),
    ("chest", "hips", (0, 1.14, -0.10), (0, 1.16, 0.46)),
    ("neck", "chest", (0, 1.20, 0.46), (0, 1.58, 0.86)),
    ("head", "neck", (0, 1.58, 0.86), (0, 1.34, 1.26)),
    ("tail1", "hips", (0, 1.20, -0.86), (0, 0.55, -0.98)),
]
for side, s in (("l", 1), ("r", -1)):
    MULE_BONES += [
        (f"fu_{side}", "chest", (s * 0.15, 0.92, 0.46), (s * 0.15, 0.52, 0.46)),
        (f"fl_{side}", f"fu_{side}", (s * 0.15, 0.52, 0.46), (s * 0.15, 0.10, 0.45)),
        (f"hu_{side}", "hips", (s * 0.15, 1.02, -0.62), (s * 0.15, 0.56, -0.70)),
        (f"hl_{side}", f"hu_{side}", (s * 0.15, 0.56, -0.70), (s * 0.15, 0.10, -0.64)),
        (f"ear_{side}", "head", (s * 0.06, 1.66, 0.86), (s * 0.10, 1.95, 0.84)),
    ]


def mule():
    parts = [
        Lump("chest", (0, 1.06, 0.34), (0.225, 0.30, 0.30)),
        Lump("chest", (0, 1.03, 0.0), (0.265, 0.30, 0.42)),
        Lump("hips", (0, 1.04, -0.30), (0.255, 0.27, 0.36)),
        Lump("hips", (0, 1.10, -0.62), (0.235, 0.255, 0.29)),
        Lump("chest", (0, 1.27, 0.34), (0.09, 0.10, 0.22)),
        Capsule("neck", (0, 1.14, 0.46), 0.205, (0, 1.56, 0.84), 0.125),
        Capsule("head", (0, 1.57, 0.88), 0.118, (0, 1.42, 1.12), 0.088),
        Capsule("head", (0, 1.42, 1.12), 0.082, (0, 1.32, 1.28), 0.072),
        Capsule("tail1", (0, 1.22, -0.86), 0.035, (0, 0.98, -0.97), 0.030),
        Lump("tail1", (0, 0.72, -0.98), (0.05, 0.24, 0.05)),
    ]
    for side, s in (("l", 1), ("r", -1)):
        parts += [
            Lump(f"fu_{side}", (s * 0.145, 0.92, 0.42), (0.10, 0.24, 0.15)),
            Capsule(f"fu_{side}", (s * 0.15, 0.80, 0.45), 0.090, (s * 0.15, 0.52, 0.46), 0.060),
            Capsule(f"fl_{side}", (s * 0.15, 0.52, 0.46), 0.058, (s * 0.15, 0.12, 0.45), 0.038),
            Lump(f"fl_{side}", (s * 0.15, 0.05, 0.47), (0.058, 0.055, 0.072)),
            Lump(f"hu_{side}", (s * 0.135, 0.92, -0.62), (0.12, 0.27, 0.21)),
            Capsule(f"hu_{side}", (s * 0.15, 0.78, -0.64), 0.115, (s * 0.15, 0.56, -0.70), 0.064),
            Capsule(f"hl_{side}", (s * 0.15, 0.56, -0.70), 0.060, (s * 0.15, 0.12, -0.64), 0.040),
            Lump(f"hl_{side}", (s * 0.15, 0.05, -0.62), (0.056, 0.055, 0.070)),
        ]
    brown, dark, pale = of("hair", (0.090, 0.062, 0.044)), (0.022, 0.018, 0.016), of("hair", (0.260, 0.215, 0.165))

    def coat(p, n):
        x, y, z = p.x, p.z, -p.y
        c = mix(brown, shade(brown, 0.6), min(1, max(0, n.z * 0.7)))
        if n.z < -0.2 and y > 0.6:
            c = mix(c, pale, min(0.7, -n.z * 0.7))
        if y < 0.5:
            c = mix(c, dark, min(0.8, (0.5 - y) * 2.4))
        if y < 0.10:
            c = shade(dark, 1.6)
        if z > 1.16 and y > 1.2:  # mealy nose
            c = mix(c, pale, min(0.9, (z - 1.16) * 9))
        if z < -0.95 and y < 0.95:
            c = dark
        return shade(c, 1 + 0.35 * noise.noise(p * 11) + 0.2 * noise.noise(p * 34))

    m = Creature(MULE_BONES, parts, 0.030)
    P, N, F = fuse(parts, 0.022, 6, 2600)
    m.b.add(P, [coat(p, n) for p, n in zip(P, N)], N, F)
    m.tie()
    rnd = random.Random(3)
    for s in (-1, 1):
        m.lump((s * 0.088, 1.545, 0.985), (0.018, 0.020, 0.024), dark, "head", 5, 8)
        m.lump((s * 0.042, 1.335, 1.345), (0.014, 0.018, 0.012), dark, "head", 4, 7)
        side = "l" if s > 0 else "r"
        m.b.tube([G(s * 0.055, 1.64, 0.86), G(s * 0.075, 1.75, 0.85), G(s * 0.098, 1.87, 0.845), G(s * 0.105, 1.96, 0.85)], [0.026, 0.042, 0.032, 0.004], 7, shade(brown, 0.9))
        m.tie(f"ear_{side}")
        m.b.tube([G(s * 0.062, 1.67, 0.885), G(s * 0.078, 1.76, 0.885), G(s * 0.098, 1.87, 0.872)], [0.008, 0.022, 0.006], 5, pale)
        m.tie(f"ear_{side}")
    for k in range(26):  # a mane that stands up by itself
        t = k / 25
        q = G(rnd.uniform(-0.015, 0.015), 1.34 + 0.33 * t, 0.36 + 0.42 * t)
        m.b.tube([q, q + G(rnd.uniform(-0.03, 0.03), 0.085, -0.045)], [0.016, 0.003], 4, dark)
        m.tie("neck" if t > 0.15 else "chest")
    # Collar, straps and bridle
    strap = of("leather", (0.050, 0.030, 0.018))
    ring = lambda c, rx, ry, tilt, r, bone, n=20: (m.b.tube([c + G(math.sin(k / n * math.tau) * rx, math.cos(k / n * math.tau) * ry, -math.cos(k / n * math.tau) * tilt) for k in range(n + 1)], [r] * (n + 1), 6, strap), m.tie(bone))
    ring(G(0, 1.13, 0.53), 0.235, 0.325, 0.12, 0.042, "chest")
    ring(G(0, 1.03, 0.10), 0.278, 0.312, 0.0, 0.014, "chest")
    ring(G(0, 1.39, 1.165), 0.094, 0.094, -0.05, 0.010, "head", 14)
    ring(G(0, 1.545, 0.93), 0.122, 0.135, -0.05, 0.010, "head", 14)
    for s in (-1, 1):
        m.b.tube([G(s * 0.24, 1.05, 0.50), G(s * 0.285, 1.02, 0.05), G(s * 0.275, 1.0, -0.55), G(s * 0.28, 0.92, -1.05)], [0.012] * 4, 5, strap)
        m.tie()
    m.export(OUT, "mule", 0.3, 0.5)


# --------------------------------------------------------------------------
# Mine Spider: pale and hairy, about as big as a wolf, and most of that is leg.

SPIDER_BONES = [
    ("body", None, (0, 0.62, 0.0), (0, 0.62, 0.40)),
    ("belly", "body", (0, 0.66, -0.12), (0, 0.80, -0.95)),
    ("jaw_l", "body", (0.075, 0.58, 0.40), (0.075, 0.36, 0.50)),
    ("jaw_r", "body", (-0.075, 0.58, 0.40), (-0.075, 0.36, 0.50)),
]
# Each leg's direction from straight ahead, and how far out its knee, ankle and toe are
SPIDER_LEGS = [(math.radians(a), knee, ankle, toe) for a, knee, ankle, toe in ((28, 0.66, 1.12, 1.42), (66, 0.58, 0.98, 1.24), (108, 0.56, 0.96, 1.22), (150, 0.70, 1.16, 1.50))]


# Where one side's eyes are, and how big
SPIDER_EYES = ((0.040, 0.715, 0.418, 0.030), (0.092, 0.735, 0.375, 0.022), (0.052, 0.770, 0.375, 0.017), (0.125, 0.700, 0.330, 0.016))


def spider_leg(s, i):
    a, *out = SPIDER_LEGS[i]
    hip = (s * 0.17, 0.60, 0.20 - i * 0.11)
    at = lambda r, y: (hip[0] + s * math.sin(a) * r, y, hip[2] + math.cos(a) * r)
    return hip, at(out[0] - 0.12, 1.08), at(out[1] - 0.12, 0.46), at(out[2] - 0.12, 0.0)


for side, s in (("l", 1), ("r", -1)):
    for i in range(4):
        hip, knee, ankle, toe = spider_leg(s, i)
        SPIDER_BONES += [(f"a{i}_{side}", "body", hip, knee), (f"b{i}_{side}", f"a{i}_{side}", knee, ankle), (f"c{i}_{side}", f"b{i}_{side}", ankle, toe)]


def spider_shell(clay):
    """Plates and joints in front, and behind them a bag of skin drawn tight."""
    groove, ridge = clay.groove, clay.ridge
    # The hard back: a dent in the middle, furrows from it to every leg, and the head set off by a deeper one
    groove([(0, 0.78, 0.06), (0, 0.78, 0.01)], 0.0140, 0.0200, 0.3)
    ridge([(0, 0.79, 0.34), (0, 0.80, 0.24), (0, 0.79, 0.14)], 0.0240, 0.0070)
    for s in (-1, 1):
        S = lambda *pts: [(s * x, y, z) for x, y, z in pts]
        groove(S((0.020, 0.78, 0.10), (0.085, 0.77, 0.19), (0.140, 0.70, 0.25)), 0.0130, 0.0130)
        for i in range(4):
            x, y, z = spider_leg(1, i)[0]
            groove(S((0.030, 0.77, 0.045 + (z - 0.04) * 0.2), (0.110, 0.75, 0.04 + (z - 0.04) * 0.75), (0.190, 0.67, z)), 0.0100, 0.0095)
        groove(S((0.150, 0.66, 0.30), (0.212, 0.63, 0.10), (0.140, 0.65, -0.12)), 0.0090, 0.0095, 0.8)  # the rim of it
        for x, y, z, r in SPIDER_EYES:
            groove(S((x, y, z)), r * 1.05, 0.0065, 0.6)
        ridge(S((0.020, 0.752, 0.40), (0.075, 0.768, 0.385), (0.125, 0.748, 0.340)), 0.0085, 0.0085)
        # Jaws: a boss at the root, a seam where the fang folds
        ridge(S((0.080, 0.605, 0.47)), 0.0260, 0.0100)
        groove(S((0.060, 0.600, 0.485), (0.066, 0.520, 0.490), (0.072, 0.440, 0.470)), 0.0070, 0.0070)
        groove(S((0.040, 0.460, 0.48), (0.080, 0.450, 0.49), (0.120, 0.465, 0.46)), 0.0070, 0.0080)
        for i in range(4):
            hip, knee, ankle, toe = spider_leg(s, i)
            on = lambda a, b, f: tuple(p + (q - p) * f for p, q in zip(a, b))
            out = V((knee[0] - hip[0], 0, knee[2] - hip[2])).normalized()
            wide = V((-out.z, 0, out.x))
            up = lambda q, d: tuple(V(q) + d)
            # Two collars by the body, a knee in two pieces, and a joint above the foot. A groove right round each
            for a, b, f, r, deep in ((hip, knee, 0.16, 0.070, 0.0085), (hip, knee, 0.30, 0.068, 0.0085), (hip, knee, 0.93, 0.055, 0.0090), (knee, ankle, 0.13, 0.052, 0.0090), (knee, ankle, 0.95, 0.032, 0.0055)):
                q, d = V(on(a, b, f)), (V(b) - V(a)).normalized()
                e = d.cross(wide)
                groove([tuple(q + (wide * math.cos(g) + e * math.sin(g)) * r) for g in (k / 8 * math.tau for k in range(9))], 0.0075, deep, 0.7)
            for side in (-1, 1):  # furrows down the sides of the thigh and the shin
                w = wide * side * 0.06
                groove([up(on(hip, knee, 0.36), w), up(on(hip, knee, 0.62), w), up(on(hip, knee, 0.88), w)], 0.0095, 0.0060)
                groove([up(on(knee, ankle, 0.22), w), up(on(knee, ankle, 0.85), w)], 0.0075, 0.0045)
        # The belly: dents where the muscles hold the skin from inside, and slack folds low on the flanks
        for k, z in enumerate((-0.36, -0.50, -0.64, -0.77)):
            x = 0.085 + 0.020 * math.sin(k * 1.1)
            groove(S((x, 1.10, z)), 0.0180, 0.0170, 0.35)
            groove(S((x + 0.02, 1.09, z), (0.200, 1.03, z - 0.045), (0.290, 0.93, z - 0.075)), 0.0170, 0.0060, 0.3)
        for k in range(4):
            z = -0.44 - k * 0.11
            groove(S((0.350, 0.80, z), (0.310, 0.66, z - 0.03), (0.200, 0.54, z - 0.02)), 0.0130, 0.0085, 0.6)
        ridge(S((0.050, 0.75, -1.05)), 0.0280, 0.0120)
    ridge([(0, 1.12, -0.26), (0, 1.14, -0.44), (0, 1.13, -0.62)], 0.0320, 0.0080)
    for k in range(3):  # drawn together round the spinnerets
        r = 0.095 + k * 0.034
        z = -1.045 + k * 0.045
        groove([(math.sin(g) * r, 0.75 + math.cos(g) * r, z + 0.012 * math.sin(g * 3 + k * 2)) for g in (j / 14 * math.tau for j in range(15))], 0.0110, 0.0060 - k * 0.0015, 0.5)

    def grain(p, n):
        """Pores and dimples on the plates, and fine wrinkles across the belly."""
        x, y, z = p.x, p.z, -p.y
        belly = z < -0.2 and math.hypot(x, y - 0.8) < 0.45
        if belly:
            return 0.0050 * noise.noise(p * 9) + 0.0020 * noise.noise(V((x * 28, y * 28, z * 80)) + noise.noise_vector(p * 10)) + 0.0009 * noise.noise(p * 60)
        return 0.0022 * noise.noise(p * 26) + 0.0013 * noise.noise(p * 60)

    clay.texture(grain)


def spider():
    parts = [
        Lump("body", (0, 0.63, 0.10), (0.215, 0.135, 0.27)),
        Lump("body", (0, 0.68, 0.26), (0.13, 0.11, 0.17)),
        Capsule("body", (0, 0.64, -0.10), 0.075, (0, 0.67, -0.22), 0.07),
        Lump("belly", (0, 0.80, -0.58), (0.36, 0.33, 0.45)),
        Lump("belly", (0, 0.74, -0.92), (0.16, 0.15, 0.16)),
        Lump("jaw_l", (0.075, 0.53, 0.41), (0.066, 0.12, 0.075)),
        Lump("jaw_r", (-0.075, 0.53, 0.41), (0.066, 0.12, 0.075)),
    ]
    for side, s in (("l", 1), ("r", -1)):
        for i in range(4):
            hip, knee, ankle, toe = spider_leg(s, i)
            mid = tuple(p + (q - p) * 0.5 for p, q in zip(hip, knee))
            thick = 0.062 if i in (0, 3) else 0.055
            parts += [
                Lump("body", (hip[0] * 0.98, hip[1] - 0.012, hip[2]), (0.062, 0.058, 0.052)),
                Lump(f"a{i}_{side}", (knee[0], knee[1] + 0.004, knee[2]), (0.052, 0.050, 0.052)),
                Capsule(f"a{i}_{side}", hip, 0.054, mid, thick),
                Capsule(f"a{i}_{side}", mid, thick, knee, 0.042),
                Capsule(f"b{i}_{side}", knee, 0.044, ankle, 0.028),
                Capsule(f"c{i}_{side}", ankle, 0.027, toe, 0.012),
            ]
        # Feelers, like legs that never reach the ground
        parts += [
            Capsule("body", (s * 0.13, 0.58, 0.33), 0.030, (s * 0.175, 0.665, 0.46), 0.031),
            Capsule("body", (s * 0.175, 0.665, 0.46), 0.031, (s * 0.20, 0.62, 0.56), 0.028),
            Capsule("body", (s * 0.20, 0.62, 0.56), 0.028, (s * 0.185, 0.43, 0.665), 0.025),
            Capsule("body", (s * 0.185, 0.43, 0.665), 0.026, (s * 0.17, 0.30, 0.68), 0.017),
        ]
    rnd = random.Random(9)
    hide_, dark, pale = (of("leather", c) for c in ((0.100, 0.082, 0.066), (0.030, 0.025, 0.022), (0.230, 0.205, 0.165)))

    def hide(p, n):
        x, y, z = p.x, p.z, -p.y
        c = mix(hide_, dark, min(1, max(0, 0.35 + 1.4 * noise.noise(p * 4))))
        if z < -0.2 and math.hypot(x, y - 0.8) < 0.42:  # a pale, broken pattern down the back of the belly
            # Chevrons pointing at its head. The skin has few points here, so they can't be any finer.
            c = mix(c, dark, 0.65 * max(0, n.z) ** 0.5)
            band = math.sin((z + abs(x) * 0.8) * 25 + 0.6 * noise.noise(p * 5))
            c = mix(c, shade(pale, 0.95), max(0, n.z) ** 0.5 * min(0.95, max(0, 0.35 + 1.3 * band)) * min(1, max(0, 2.1 - abs(x) * 8.5)))
            c = mix(c, pale, 0.35 * max(0, -n.z))
        else:
            r = math.hypot(x, z)
            if r > 0.42:  # banded legs
                c = mix(c, pale, 0.55 * max(0, math.sin(r * 21)) ** 2)
            elif n.z > 0.3 and abs(x) > 0.05:
                c = mix(c, pale, 0.3)
        return shade(c, 0.95 + 0.6 * noise.noise(p * 15))

    o = Creature(SPIDER_BONES, parts, 0.018)
    P, N, F, uv, _, o.b.relief = carve(parts, 0.0046, 7, 7600, spider_shell, k=1.2)
    o.b.add(P, [hide(p, n) for p, n in zip(P, N)], N, F, uv)
    o.tie()
    # Hair: in tufts over the belly and round the edge of the back, and short and stiff on the legs
    order = list(range(len(P)))
    rnd.shuffle(order)
    taken = {}
    for i in order:
        p, n = P[i], N[i]
        x, y, z = p.x, p.z, -p.y
        belly = z < -0.24 and math.hypot(x, y - 0.8) < 0.45
        reach = math.hypot(x, z)
        plate = not belly and reach < 0.34 and y > 0.5
        if plate and (n.z > 0.55 or z > 0.28) or not belly and not plate and y < 0.10:
            continue
        apart = 0.037 if belly else 0.032 if plate else 0.030
        cell = tuple(math.floor(c / apart) for c in p)
        if any((p - q).length < apart for d in range(27) for q in taken.get((cell[0] + d % 3 - 1, cell[1] + d // 3 % 3 - 1, cell[2] + d // 9 - 1), ())):
            continue
        taken.setdefault(cell, []).append(p)
        away = G(0, -0.25, -1) if belly else V((p.x, p.y, 0)).normalized() + G(0, 0.25 if reach < 0.6 else -0.5, 0)
        flow = away + G(rnd.uniform(-0.25, 0.25), rnd.uniform(-0.15, 0.15), rnd.uniform(-0.25, 0.25))
        flow = flow - n * flow.dot(n)
        if flow.length < 0.15:
            continue
        flow = (flow.normalized() + n * (0.13 if belly else 0.30 if plate else 0.55)).normalized()
        c = shade(hide(p, n), rnd.uniform(0.75, 1.3))
        tie = lambda _, k=o.weights[i]: k
        if belly or plate:
            lock(o, p - n * 0.006, n, flow, rnd.uniform(0.8, 1.3) * (0.120 if belly else 0.075), 0.0080 if belly else 0.0065, shade(c, 0.6), shade(c, 1.55), tie, rnd, 2, 0.4)
        else:
            L = rnd.uniform(0.6, 1.3) * 0.058
            across = flow.cross(n).normalized() * L * 0.085
            o.b.add([p - across - n * 0.004, p + across - n * 0.004, p + flow * L], [shade(c, 0.8)] * 2 + [shade(c, 1.9)], [n] * 3, [(0, 1, 2)])
            o.tie(tie)
    # Spines down the shins, and two hooks to a foot
    for side, s in (("l", 1), ("r", -1)):
        for i in range(4):
            hip, knee, ankle, toe = (G(*q) for q in spider_leg(s, i))
            d = (ankle - knee).normalized()
            wide = d.cross(UP).normalized()
            for k in range(6):
                q = knee.lerp(ankle, 0.25 + k * 0.125)
                out = (wide * (1 if k % 2 else -1) + d * 0.7 - d.cross(wide) * 0.2).normalized()
                r = 0.040 - 0.012 * (0.25 + k * 0.125)
                o.spike(q + out * r * 0.6, q + out * (r + 0.055), 0.0055, dark, f"b{i}_{side}", 4)
            for turn in (-1, 1):
                way = G(toe.x - ankle.x, 0, 0) + V((0, toe.y - ankle.y, 0))
                way = way.normalized()
                a = toe + UP * 0.018
                o.spike(a, toe + way * 0.045 + way.cross(UP) * turn * 0.016 + UP * 0.002, 0.0070, of("gloss", (0.016, 0.012, 0.011)), f"c{i}_{side}", 5, UP * 0.012)
    # Eight eyes that catch whatever light there is
    eye = of("gloss", (0.62, 0.70, 0.60))
    for s in (-1, 1):
        for x, y, z, r in SPIDER_EYES:
            o.lump((s * x, y, z), (r, r, r), of("gloss", (0.010, 0.010, 0.011)), "body", 6, 9)
            o.lump((s * x + r * 0.25, y + r * 0.35, z + r * 0.75), (r * 0.34, r * 0.34, r * 0.3), eye, "body", 4, 6)
        jaw = "jaw_l" if s > 0 else "jaw_r"
        # Fangs, folded in under it, black and wet
        fang = [G(s * 0.076, 0.500, 0.440), G(s * 0.078, 0.450, 0.465), G(s * 0.082, 0.385, 0.492), G(s * 0.066, 0.315, 0.482), G(s * 0.042, 0.255, 0.440)]
        o.b.tube(fang, [0.030, 0.026, 0.021, 0.013, 0.0012], 9, of("gloss", (0.020, 0.010, 0.009)))
        o.tie(jaw)
    for s in (-1, 1):  # spinnerets
        for x, y, z, r in ((0.045, 0.735, -1.18, 0.026), (0.080, 0.775, -1.14, 0.018)):
            a, b = G(s * x * 0.8, y, -1.03), G(s * x * 1.2, y + 0.02, z)
            o.b.tube([a, a.lerp(b, 0.45), a.lerp(b, 0.52), b], [r, r * 0.9, r * 0.7, r * 0.25], 8, shade(hide_, 0.7))
            o.tie("belly")
    o.export(OUT, "spider", 0.5, 0.45)


MAKE = {"wolf": wolf, "spider": spider, "mule": mule}
for name in sys.argv[1:] or MAKE:
    noise.seed_set(1)
    MAKE[name]()

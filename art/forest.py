"""Builds the Thornwood models in Blender, headless. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/forest.py

Writes public/models/forest/*.glb. Models are in meters, colored per
vertex (no textures), and seeded, so a rerun gives the same forest. Old pines come in
two levels of detail: `<name>.glb` up close and `<name>_far.glb` in the distance.
"""
import math
import os
import random

import bpy
import numpy as np
from mathutils import Vector as V

from kit import BARK, CUT, DEAD, MOSS, OLD_NEEDLE, UP, YOUNG_NEEDLE, Builder, boulder, mix, of, out_dir, shade

OUT = out_dir("forest")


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
        # No shadows fall on the far ones, so the dark inside the crown is painted on.
        shaded = [shade(c, 0.5 + 0.4 * crown) for c in tones] if far else tones
        if not snag:
            for i in range(1, segs + 1):
                size = L * 0.5 + 0.22
                if far and i == 1:
                    continue  # hidden by the two further out
                b.bough(P[i - 1].lerp(P[i], 0.4 if not far or i > 2 else 0), (P[i] - P[i - 1]).normalized(), size, 5 if far else 9, shaded, r, axis(z), 0.8 if far else 1)
    if not dead:
        r = random.Random(seed)
        for k in range(3):
            a = k * 2.1
            b.bough(axis(H * 0.955), (UP + V((math.cos(a), math.sin(a), 0)) * 0.25).normalized(), 0.6, 3 if far else 5, tones, r, axis(H))
    b.export(OUT, name + ("_far" if far else ""))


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
    b.occlude(floor=0.45, reach=0.6)
    b.export(OUT, name)


def rock(name, *shape):
    b = Builder()
    boulder(b, *shape)
    b.occlude(floor=0.45, reach=0.9)
    b.export(OUT, name)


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
    b.export(OUT, "grass")

    b, rnd = Builder(), random.Random(2)
    for k in range(7):
        a = k * math.tau / 7 + rnd.uniform(-0.3, 0.3)
        d = V((math.cos(a), math.sin(a), 0))
        L = rnd.uniform(0.5, 0.8)
        P = [V((0, 0, 0)), d * L * 0.4 + UP * L * 0.6, d * L + UP * L * 0.45]
        for i in (0, 1):
            b.bough(P[i], (P[i + 1] - P[i]).normalized(), L * 0.55, 4, ((0.026, 0.042, 0.016), (0.085, 0.105, 0.035)), rnd, V((0, 0, 0)))
    b.export(OUT, "fern")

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
    b.export(OUT, "bramble")

    b, rnd = Builder(), random.Random(4)
    b.tube([V((-1.3, 0, 0.05)), V((-0.4, 0.08, 0.1)), V((0.5, 0.02, 0.09)), V((1.4, -0.12, 0.05))], [0.13, 0.14, 0.11, 0.05], 7, DEAD, 0.3, 0.45)
    for x, s in ((-0.5, 1), (0.2, -1), (0.8, 1)):
        b.tube([V((x, 0, 0.12)), V((x + 0.3, s * 0.4, 0.28)), V((x + 0.45, s * 0.7, 0.2))], [0.04, 0.025, 0.004], 4, DEAD)
    b.export(OUT, "deadwood")

    b, rnd = Builder(), random.Random(5)
    for k in range(6):  # small stones, sunk halfway in, each a lopsided gem
        a, far = k * 1.1 + rnd.uniform(-0.4, 0.4), rnd.uniform(0.05, 0.42)
        p = V((math.cos(a), math.sin(a), 0)) * far
        r = rnd.uniform(0.025, 0.07)
        tone = shade((0.095, 0.09, 0.078), rnd.uniform(0.6, 1.3))
        o = [V((math.cos(i * math.tau / 5 + a), math.sin(i * math.tau / 5 + a), 0)) * rnd.uniform(0.75, 1.25) for i in range(5)]
        top = p + UP * r * 0.75 + o[0] * r * 0.2
        b.add([top] + [p + q * r - UP * 0.01 for q in o], [tone] + [shade(tone, 0.45)] * 5, [UP] + [q + UP * 0.5 for q in o], [(0, i + 1, (i + 1) % 5 + 1) for i in range(5)])
    b.export(OUT, "pebbles")

    b, rnd = Builder(), random.Random(6)
    for k in range(3):  # twigs
        a, t = rnd.uniform(0, 6.28), rnd.uniform(0, 6.28)
        p = V((math.cos(a), math.sin(a), 0)) * rnd.uniform(0, 0.4) + UP * 0.012
        d = V((math.cos(t), math.sin(t), 0)) * rnd.uniform(0.08, 0.2)
        b.tube([p - d, p + d + UP * 0.012], [0.009, 0.003], 3, shade(DEAD, rnd.uniform(0.5, 0.9)))
    for k in range(2):  # pine cones
        a, t = rnd.uniform(0, 6.28), rnd.uniform(0, 6.28)
        p = V((math.cos(a), math.sin(a), 0)) * rnd.uniform(0.1, 0.45) + UP * 0.025
        d = V((math.cos(t), math.sin(t), 0)) * 0.055
        b.tube([p - d, p - d * 0.3, p + d], [0.012, 0.034, 0.004], 4, (0.10, 0.062, 0.035))
    b.export(OUT, "litter")


def silverleaf():
    """The healing herb: felted silver leaves around pale flower spikes, easy to pick out of the grass."""
    leaf, rib = (0.300, 0.345, 0.300), (0.120, 0.155, 0.105)
    b, rnd = Builder(), random.Random(6)
    for ring, (count, size, rise) in enumerate(((8, 0.52, 0.35), (7, 0.44, 0.75), (5, 0.32, 1.25))):
        for k in range(count):
            a = k * math.tau / count + ring * 0.5 + rnd.uniform(-0.15, 0.15)
            d = V((math.cos(a), math.sin(a), 0))
            side = d.cross(UP)
            L = size * rnd.uniform(0.85, 1.15)
            q = rnd.uniform(0.8, 1.15)
            P, C, N = [], [], []
            for t, w in ((0, 0.03), (0.3, 0.17), (0.62, 0.15), (0.86, 0.07), (1, 0)):
                mid = d * L * (0.08 + t * 0.9) + UP * L * (rise * t - 0.75 * t * t + 0.06)
                for s in (-1, 0, 1):  # a keel down the middle, edges lifted
                    P.append(mid + side * s * w * L + UP * abs(s) * w * L * 0.45)
                    C.append(shade(rib if s == 0 and t < 0.9 else mix(rib, leaf, 0.35 + 0.65 * t), q))
                    N.append(UP + d * 0.25 - side * s * 0.4)
            b.add(P, C, N, [(3 * i + s, 3 * i + s + 1, 3 * i + s + 4, 3 * i + s + 3) for i in range(4) for s in (0, 1)])
    for k in range(3):
        a = k * 2.2 + 0.4
        lean = V((math.cos(a), math.sin(a), 0))
        h = 0.92 - k * 0.13
        stem = lambda t: lean * (0.05 + 0.17 * t * t) + UP * h * t
        b.tube([stem(0), stem(0.5), stem(1)], [0.014, 0.011, 0.005], 4, rib)
        for i in range(13):  # small bells up the stalk
            t = 0.5 + i / 24
            c = i * 2.4
            o = V((math.cos(c), math.sin(c), 0.25))
            r = 0.055 * (1.35 - t) + 0.012
            p = stem(t) + o * r
            tone = shade((0.50, 0.50, 0.56), rnd.uniform(0.8, 1.1))
            x = o.cross(UP).normalized() * r
            b.add([p - x, p + x, p + UP * r * 1.3, p + o * r * 1.4 - UP * r * 0.4], [tone] * 3 + [shade(tone, 0.7)], [o + UP * 0.4] * 4, [(0, 1, 2), (0, 3, 1)])
    b.export(OUT, "silverleaf")

    b, rnd = Builder(), random.Random(7)  # picked: cut stems and a few bruised leaves
    for k in range(5):
        a = k * 1.3
        p = V((math.cos(a), math.sin(a), 0)) * 0.06
        b.tube([p, p * 1.6 + UP * rnd.uniform(0.07, 0.15)], [0.014, 0.011], 4, rib)
    for k in range(5):
        a = k * 1.26 + 0.4
        d = V((math.cos(a), math.sin(a), 0))
        x = d.cross(UP) * 0.05
        b.add([d * 0.05 + UP * 0.03, d * 0.18 + x + UP * 0.05, d * 0.32 + UP * 0.015, d * 0.18 - x + UP * 0.05], [shade(rib, 0.7), shade(leaf, 0.45), shade(leaf, 0.35), shade(leaf, 0.45)], [UP] * 4, [(0, 1, 2, 3)])
    b.export(OUT, "silverleaf_cut")


def redcap():
    """A ring of red mushrooms for the foot of a tree, pale spots on the caps."""
    stalk, red, spot = (0.34, 0.29, 0.20), (0.24, 0.024, 0.014), (0.42, 0.36, 0.26)
    for name, picked in (("redcap", False), ("redcap_cut", True)):
        b, rnd = Builder(), random.Random(8)
        for k in range(9):
            a, r = k * 2.4, 0.13 * math.sqrt(k)
            foot = V((math.cos(a) * r, math.sin(a) * r, 0))
            h, w = rnd.uniform(0.13, 0.36) * (1.2 - r), rnd.uniform(0.09, 0.17)
            lean = foot * 0.35
            if picked:
                b.tube([foot - UP * 0.03, foot + lean * 0.2 + UP * h * 0.3], [w * 0.24, w * 0.18], 6, stalk)
                continue
            top = foot + lean + UP * h
            b.tube([foot - UP * 0.03, foot + lean * 0.4 + UP * h * 0.5, top], [w * 0.26, w * 0.18, w * 0.17], 6, stalk)
            rings, n = [(0.0, 1.0), (0.3, 0.92), (0.58, 0.68), (0.76, 0.36), (0.82, 0.0)], 11
            P = [top + V((math.cos(i / n * math.tau) * w * q, math.sin(i / n * math.tau) * w * q, y * w - 0.01)) for y, q in rings for i in range(n)]
            C = [shade(red, 0.75 + 0.5 * y) for y, _ in rings for _ in range(n)]
            F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rings) - 1) for i in range(n)]
            b.add(P, C, [p - top + UP * 0.03 for p in P], F)
            b.add([top + UP * w * 0.12] + P[:n], [shade(stalk, 0.55)] + [shade(stalk, 0.8)] * n, [-UP] * (n + 1), [(0, i + 1, (i + 1) % n + 1) for i in range(n)])
            for m in range(7):
                t, y = m * 2.4 + k, 0.2 + 0.085 * m
                q = math.sqrt(max(0.0, 1 - (y / 0.82) ** 2)) * 0.97
                o = V((math.cos(t) * q, math.sin(t) * q, y))
                out = V((math.cos(t) * q, math.sin(t) * q, y + 0.25)).normalized()
                side = out.cross(UP).normalized()
                up = side.cross(out)
                c, s = top + o * w + out * 0.008, w * rnd.uniform(0.09, 0.15)
                b.add([c + side * math.cos(i / 6 * math.tau) * s + up * math.sin(i / 6 * math.tau) * s for i in range(6)], [spot] * 6, [out] * 6, [tuple(range(6))])
        b.export(OUT, name)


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
silverleaf()
redcap()

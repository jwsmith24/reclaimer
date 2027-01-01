"""Builds the tunnels of the old mine, and the arrow. Run from the repo root:

    uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mine.py

Writes public/models/mine/*.glb. The tunnels follow the rooms in src/config/mine.json, so run this
again after moving a wall there. Same rules as the crypt: meters, vertex colors, seeded.
"""
import json
import math
import random
import sys

import bpy  # noqa: F401  (mathutils only exists once bpy is loaded)
from mathutils import Vector as V, noise

from crypt import BONE, DARK_WOOD, IRON, LEATHER, RUST, WOOD, bone, face_out, lump, skull
from kit import UP, Builder, compact, mix, of, out_dir, shade

OUT = out_dir("mine")
CFG = json.load(open("src/config/mine.json"))["interior"]
ROCK, SEAM, DIRT = of("stone", (0.098, 0.092, 0.088)), of("stone", (0.140, 0.112, 0.088)), (0.062, 0.050, 0.040)
YEW = of("wood", (0.150, 0.125, 0.100))
SILK = (0.340, 0.335, 0.310)
FLETCH = (0.200, 0.190, 0.170)


def G(x, y, z):
    return V((x, -z, y))


# --------------------------------------------------------------------------
# The tunnels

def loops_of(field, x0, x1, z0, z1, step):
    """The outlines where `field` crosses zero, as closed loops of (x, z), by marching squares."""
    nx, nz = round((x1 - x0) / step), round((z1 - z0) / step)
    F = [[field(x0 + i * step, z0 + j * step) for i in range(nx + 1)] for j in range(nz + 1)]

    def cut(i0, j0, i1, j1):
        a, b = F[j0][i0], F[j1][i1]
        t = a / (a - b)
        return (x0 + (i0 + (i1 - i0) * t) * step, z0 + (j0 + (j1 - j0) * t) * step)

    links = {}
    for j in range(nz):
        for i in range(nx):
            c = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
            s = [F[q][p] < 0 for p, q in c]
            outs, ins = [], []
            for k in range(4):
                a, b = c[k], c[(k + 1) % 4]
                if s[k] != s[(k + 1) % 4]:
                    key = tuple(sorted((a, b)))
                    (outs if s[k] else ins).append((key, cut(*key[0], *key[1])))
            for o, n in zip(outs, ins):
                links[o[0]] = (n[0], o[1])
    loops = []
    while links:
        first = key = next(iter(links))
        loop = []
        while key in links:
            key, p = links.pop(key)
            loop.append(p)
        if key == first and len(loop) > 8:
            loops.append(loop)
    return loops


def even(loop, step):
    """The same loop with points every `step`, softened a little."""
    n = len(loop)
    at, pts = [0.0], loop + loop[:1]
    for (a, b), (c, d) in zip(pts, pts[1:]):
        at.append(at[-1] + math.hypot(c - a, d - b))
    m = max(8, round(at[-1] / step))
    out, k = [], 0
    for i in range(m):
        s = at[-1] * i / m
        while at[k + 1] < s:
            k += 1
        t = (s - at[k]) / max(1e-6, at[k + 1] - at[k])
        out.append((pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t))
    return out


def facets(b, P, F, color):
    """Hewn rock: every triangle its own flat face."""
    for f in F:
        q = [P[i] for i in f]
        n = (q[1] - q[0]).cross(q[2] - q[0])
        if n.length < 1e-6:
            continue
        b.add(q, [color((q[0] + q[1] + q[2]) / 3, n.normalized())] * 3, [n] * 3, [(0, 1, 2)])


def rock_of(rnd):
    """The color of bare rock: seams running through it, and earth up to the knee."""
    def rock(p, n):
        seam = noise.noise(V((p.x * 0.25, p.y * 0.25, p.z * 1.6)))
        c = mix(ROCK, SEAM, max(0, min(1, seam * 2.6 - 0.25)))
        c = mix(c, DIRT, max(0, 0.55 - p.z * 0.9))
        return shade(c, 0.85 + 0.6 * noise.noise(p * 1.8) + rnd.uniform(-0.10, 0.10) + 0.25 * max(0, n.z))

    return rock


def hewn(b, field, box, rock, H=3.7, rows=9):
    """Walls of rough rock along the line where `field` is nothing, facing the side where it is less. Gives back where they stand."""
    x0, x1, z0, z1 = box
    walls = [even(l, 0.42) for l in loops_of(field, x0, x1, z0, z1, 0.3)]
    for loop in walls:
        m = len(loop)
        P = []
        for i, (x, z) in enumerate(loop):
            (ax, az), (bx, bz) = loop[i - 1], loop[(i + 1) % m]
            t = math.hypot(bx - ax, bz - az)
            nx, nz = (bz - az) / t, -(bx - ax) / t  # one of the two sides; checked below
            if field(x + nx * 0.2, z + nz * 0.2) < field(x - nx * 0.2, z - nz * 0.2):
                nx, nz = -nx, -nz
            top = H * (0.86 + 0.34 * noise.noise(V((x * 0.5, z * 0.5, 9))))
            for j in range(rows + 1):
                y = top * j / rows
                # Undercut at the foot, leaning in overhead, and knocked about by picks
                lean = 0.10 - 0.55 * (j / rows) ** 2.2
                rough = 0.42 * noise.noise(V((x * 0.9, z * 0.9, y * 0.9))) + 0.20 * noise.noise(V((x * 2.6, z * 2.6, y * 2.6 + 7)))
                off = lean + rough * min(1, 0.4 + j * 0.2)
                if y < 2.1:
                    off = max(off, -0.12)
                P.append(G(x + nx * off, y - 0.12, z + nz * off))
        F = []
        for i in range(m):
            for j in range(rows):
                a, c = i * (rows + 1) + j, ((i + 1) % m) * (rows + 1) + j
                quad = (a, c, c + 1, a + 1)
                F += [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])] if (i + j) % 2 else [(quad[0], quad[1], quad[3]), (quad[1], quad[2], quad[3])]
        # Faces turn toward the open floor
        x, z = loop[0]
        q = [P[i] for i in F[0]]
        n = (q[1] - q[0]).cross(q[2] - q[0])
        mid = (q[0] + q[1] + q[2]) / 3
        if field(mid.x + n.x * 9, -mid.y - n.y * 9) > field(mid.x - n.x * 9, -mid.y + n.y * 9):
            F = [f[::-1] for f in F]
        facets(b, P, F, rock)
    return walls


def trodden(b, far, box, gone=lambda x, z: False, rise=lambda x, z: 0.0):
    """A floor of trodden earth, damp in the hollows, wherever it is not `far` from where feet can go. It is `gone` in places, and can `rise`."""
    x0, x1, z0, z1 = box
    step = 0.4
    nx, nz = round((x1 - x0) / step), round((z1 - z0) / step)
    ids, P, C, N, F = {}, [], [], [], []
    high = lambda x, z: 0.035 * noise.noise(V((x * 0.8, z * 0.8, 2))) - 0.02 + 0.10 * max(0, min(1, far(x, z) / 0.7)) + rise(x, z)

    def vert(i, j):
        if (i, j) not in ids:
            x, z = x0 + i * step, z0 + j * step
            ids[i, j] = len(P)
            P.append(G(x, high(x, z), z))
            N.append(G(-(high(x + 0.1, z) - high(x - 0.1, z)) * 5, 1, -(high(x, z + 0.1) - high(x, z - 0.1)) * 5))
            C.append(shade(mix(DIRT, ROCK, max(0, min(1, 0.4 + noise.noise(V((x * 0.6, z * 0.6, 6))) * 1.5))), 0.95 + 0.7 * noise.noise(V((x * 1.9, z * 1.9, 1)))))
        return ids[i, j]

    for j in range(nz):
        for i in range(nx):
            x, z = x0 + (i + 0.5) * step, z0 + (j + 0.5) * step
            if far(x, z) < 1.7 and not gone(x, z):
                F.append((vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)))
    q = [P[i] for i in F[0]]
    if (q[1] - q[0]).cross(q[2] - q[0]).z < 0:
        F = [f[::-1] for f in F]
    b.add(P, C, N, F)


def orb_web(b, rnd, c, u, v, k, spokes=11, rings=6, hole=0.0):
    """A whole web in the plane of u and v, sagging, with some of it gone."""
    D = []
    for i in range(spokes):
        a = (i + rnd.uniform(-0.25, 0.25)) / spokes * math.tau
        d = (u * math.cos(a) + v * math.sin(a)) * k * rnd.uniform(0.8, 1.12)
        D.append(d)
        b.tube([c, c + d * 0.5, c + d], [0.004] * 3, 3, SILK)
    for r in range(rings):
        q = (r + 1.2) / (rings + 0.6)
        for d, e in zip(D, D[1:] + D[:1]):
            if rnd.random() < 0.13 + hole:
                continue
            mid = c + (d + e) * q * 0.47 - UP * 0.04 * k
            b.tube([c + d * q, mid, c + e * q], [0.003] * 3, 3, SILK)


def strand(b, p, q, sag=0.25, r=0.006):
    n = 6
    b.tube([p.lerp(q, i / n) - UP * sag * math.sin(math.pi * i / n) for i in range(n + 1)], [r] * (n + 1), 3, SILK)


def cocoon(b, rnd, at, r, stands):
    """Something wound up in silk: a bulging bundle with threads round it."""
    H = 1.75 if stands else 1.5
    lean = G(rnd.uniform(-0.12, 0.12), 0, rnd.uniform(-0.12, 0.12))
    along = (UP + lean).normalized() if stands else G(math.cos(at.x), 0.04, math.sin(at.x)).normalized()
    side = along.cross(G(0.3, 0.1, 1)).normalized()
    out = side.cross(along)
    base = at + (UP * 0.02 if stands else UP * 0.3 - along * H / 2)
    wide = lambda t: r * 0.62 * math.sin(math.pi * min(1, 0.10 + t * 0.86)) ** 0.7 * (1 + 0.16 * math.sin(t * 9 + at.x))
    n, m = 14, 14
    P = [base + along * H * i / n + (side * math.cos(k / m * math.tau) + out * math.sin(k / m * math.tau)) * wide(i / n) * (1 + 0.14 * noise.noise(V((k * 0.7, i * 0.6, at.x)))) for i in range(n + 1) for k in range(m)]
    N = [(p - (base + along * H * (j // m) / n)) for j, p in enumerate(P)]
    C = [shade((0.205, 0.198, 0.176), 0.85 + 0.9 * noise.noise(V((j // m * 1.9, j % m * 0.35, at.x)))) for j in range(len(P))]
    b.add(P, C, N, [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for i in range(n) for k in range(m)])
    for _ in range(16):  # windings
        t, tilt, a0 = rnd.uniform(0.06, 0.92), rnd.uniform(-0.16, 0.16), rnd.uniform(0, 6)
        ring = []
        for k in range(13):
            a = a0 + k / 12 * math.tau
            s = min(0.97, max(0.03, t + tilt * math.cos(a)))
            ring.append(base + along * H * s + (side * math.cos(a) + out * math.sin(a)) * wide(s) * 1.05)
        b.tube(ring, [0.008] * 13, 3, SILK)
    for _ in range(9):  # guy lines
        a, t = rnd.uniform(0, 6.28), rnd.uniform(0.3, 0.95)
        p = base + along * H * t + (side * math.cos(a) + out * math.sin(a)) * wide(t) * 0.9
        q = p + (side * math.cos(a) + out * math.sin(a)) * rnd.uniform(0.5, 1.0)
        q.z = 0.02 if not stands or rnd.random() < 0.6 else p.z + 0.9
        strand(b, p, q, 0.05)
    return base, along, wide, H, side, out


def interior():
    b = Builder()
    rnd = random.Random(31)
    ox = CFG["entry"]["x"]
    R = [(r["minX"] - ox, r["maxX"] - ox, r["minZ"], r["maxZ"]) for r in CFG["rooms"]]
    R[0] = (*R[0][:2], -5.0, R[0][3])  # on toward the daylight
    H = 3.7
    # The chasm has the same walls as the cavern it splits, and no floor.
    gap = CFG["chasm"]
    pit = (gap["minX"] - ox, gap["maxX"] - ox, gap["minZ"], gap["maxZ"])
    edge = 0.45  # from where feet stop to where the ground does

    def far(x, z):
        return min(math.hypot(max(a - x, 0, x - c), max(p - z, 0, z - q)) for a, c, p, q in R + [pit])

    def lip(x, side):
        """How far along the floor breaks off, on the near side (0) or the far one (1)."""
        rough = 0.28 * noise.noise(V((x * 0.7, side * 9, 3))) + 0.14 * noise.noise(V((x * 2.3, side * 9, 5)))
        return pit[2] + edge + rough if side == 0 else pit[3] - edge + rough

    def over_pit(x, z):
        return lip(x, 0) < z < lip(x, 1) and pit[0] - 2 < x < pit[1] + 2

    # The walls stand just clear of where feet can go, and wander.
    field = lambda x, z: far(x, z) - 0.72 - 0.26 * noise.noise(V((x * 0.55, z * 0.55, 4)))
    x0, x1 = min(r[0] for r in R) - 3, max(r[1] for r in R) + 3
    z0, z1 = -8, max(r[3] for r in R) + 3
    rock = rock_of(rnd)
    box = (x0, x1, z0, z1)
    walls = hewn(b, field, box, rock, H)
    trodden(b, far, box, over_pit)

    # Down both sides of the chasm, and across its ends, until the light gives out
    DEEP, down = 11.0, 14

    def cliff(points, out):
        P, F = [], []
        for k, (x, z) in enumerate(points):
            for j in range(down + 1):
                t = j / down
                rough = 0.55 * noise.noise(V((x * 0.8 + z * 0.8, t * 5, 21))) + 0.3 * noise.noise(V((x * 2.1 + z * 2.1, t * 13, 4)))
                off = (0.5 * t + rough * min(1, t * 6)) if j else 0.0
                P.append(G(x + out[0] * off, 0.02 - DEEP * t, z + out[1] * off))
        n = down + 1
        for k in range(len(points) - 1):
            for j in range(down):
                a, c = k * n + j, (k + 1) * n + j
                F += [(a, c, c + 1), (a, c + 1, a + 1)]
        p, q, r = (P[i] for i in F[0])
        want = G(out[0], 0, out[1])
        if (q - p).cross(r - p).dot(want) < 0:
            F = [f[::-1] for f in F]
        facets(b, P, F, lambda p, n: shade(rock(p, n), max(0.02, 1 + p.z / DEEP * 1.15)))

    xs = [pit[0] - 2 + i * 0.4 for i in range(round((pit[1] - pit[0] + 4) / 0.4) + 1)]
    cliff([(x, lip(x, 0) - 0.1) for x in xs], (0, 1))
    cliff([(x, lip(x, 1) + 0.1) for x in xs], (0, -1))
    zs = [pit[2] + i * 0.5 for i in range(round((pit[3] - pit[2]) / 0.5) + 1)]
    cliff([(pit[0] - 1.1, z) for z in zs], (1, 0))
    cliff([(pit[1] + 1.1, z) for z in zs], (-1, 0))

    # Spoil: gravel everywhere, and bigger lumps along the foot of the walls
    for _ in range(620):
        a, c, p, q = rnd.choice(R)
        x, z = rnd.uniform(a - 0.5, c + 0.5), rnd.uniform(p, q + 0.5)
        r = rnd.uniform(0.02, 0.065)
        b.block(G(x, r * 0.4, z), (r * 2.2, r * 1.8, r * 1.3), ROCK, rnd, rnd.uniform(0, 3), 0.22)
    for loop in walls:
        for x, z in loop:
            if rnd.random() < 0.34 and not over_pit(x, z):
                r = rnd.uniform(0.12, 0.42)
                b.block(G(x + rnd.uniform(-0.1, 0.1), r * 0.25, z + rnd.uniform(-0.1, 0.1)), (r * 1.9, r * 1.5, r * 1.2), shade(ROCK, 0.9), rnd, rnd.uniform(0, 3), 0.24)

    # Timber sets along the tunnels: two posts and a cap, no two square
    def frame(p, q, h=3.0):
        tops = []
        for w in (p, q):
            foot = G(w[0], -0.1, w[1])
            top = G(w[0] + rnd.uniform(-0.08, 0.08), h + rnd.uniform(-0.06, 0.06), w[1] + rnd.uniform(-0.1, 0.1))
            b.log(foot, top, 0.15, 0.13, WOOD, 8, 0.16, 5, moss_to=0.6)
            tops.append(top)
        d = (tops[1] - tops[0]).normalized()
        b.log(tops[0] - d * 0.35 + UP * 0.12, tops[1] + d * 0.35 + UP * 0.12, 0.15, 0.14, WOOD, 8, 0.16, 6)
        for t, s in ((tops[0], 1), (tops[1], -1)):
            b.log(t + d * s * 0.02 - UP * 0.75, t + d * s * 0.62 - UP * 0.02, 0.07, 0.065, DARK_WOOD, 6)
        return tops

    a, c = R[0][0] - 0.42, R[0][1] + 0.42
    caps = [frame((a, z), (c, z)) for z in (-3.6, 1.2, 5.6, 10.0, 14.2)]
    a, c = R[3][0] - 0.42, R[3][1] + 0.42
    caps += [frame((a, z), (c, z)) for z in (29.2, 33.2, 37.4)]
    p, q = R[2][2] - 0.42, R[2][3] + 0.42
    caps += [frame((x, p), (x, q), 2.9) for x in (R[2][1] - 1.0, R[2][1] - 6.2)]
    # One of them has let go
    b.log(G(R[2][0] + 1.0, 0.1, q - 0.5), G(R[2][0] + 3.8, 2.4, q - 0.1), 0.15, 0.14, WOOD, 8, 0.16, 5)

    # Single props in the open galleries, each with a head board
    posts = [(k["x"] - ox, k["z"]) for k in CFG["props"]]
    for x, z in posts:
        top = G(x + rnd.uniform(-0.1, 0.1), 3.25, z + rnd.uniform(-0.1, 0.1))
        b.log(G(x, -0.1, z), top, 0.19, 0.16, WOOD, 9, 0.18, 6, moss_to=0.7)
        b.box(top + G(-0.65, 0.08, 0), top + G(0.65, 0.08, 0), 0.30, 0.16, DARK_WOOD, 3, 0.02)
        for k in range(3):  # wedges driven in at the foot
            t = rnd.uniform(0, 6.28)
            b.box(G(x + math.cos(t) * 0.36, 0.0, z + math.sin(t) * 0.36), G(x + math.cos(t) * 0.17, 0.2, z + math.sin(t) * 0.17), 0.10, 0.07, DARK_WOOD, 1)

    # Rails into the big cavern, where they stop
    line = [(0, -5), (0, 8), (0, 18), (0.2, 24), (1.0, 29), (1.2, 35), (0.8, 39), (0.0, 43), (-0.8, 46)]

    def track(s):
        s *= len(line) - 1
        i = min(len(line) - 2, int(s))
        P = [line[max(0, min(len(line) - 1, i + k))] for k in (-1, 0, 1, 2)]
        t = s - i
        return tuple(0.5 * (2 * P[1][k] + (P[2][k] - P[0][k]) * t + (2 * P[0][k] - 5 * P[1][k] + 4 * P[2][k] - P[3][k]) * t * t + (3 * P[1][k] - P[0][k] - 3 * P[2][k] + P[3][k]) * t ** 3) for k in (0, 1))

    n = 150
    path = [track(i / n) for i in range(n + 1)]
    rails = {-1: [], 1: []}
    run = 0.0
    for i, (x, z) in enumerate(path):
        (u, v), (w, y) = path[max(0, i - 1)], path[min(n, i + 1)]
        L = math.hypot(w - u, y - v)
        side = ((y - v) / L, -(w - u) / L)
        for s in rails:
            rails[s].append(G(x + side[0] * 0.42 * s, 0.105, z + side[1] * 0.42 * s))
        run += math.hypot(x - u, z - v)
        if run > 0.78:
            run = 0
            if rnd.random() < 0.9:
                j = rnd.uniform(-0.05, 0.05)
                b.box(G(x - side[0] * 0.72, 0.03, z - side[1] * 0.72 + j), G(x + side[0] * 0.72, 0.03, z + side[1] * 0.72 - j), 0.18, 0.08, DARK_WOOD, 2, 0.02)
    for s, pts in rails.items():
        b.tube(pts, [0.034] * len(pts), 4, RUST)
    ex, ez = path[-1]
    b.box(G(ex - 0.75, 0.42, ez + 0.3), G(ex + 0.75, 0.42, ez + 0.3), 0.2, 0.22, WOOD, 2, 0.02)
    for s in (-1, 1):
        b.log(G(ex + s * 0.55, -0.1, ez + 0.3), G(ex + s * 0.55, 0.62, ez + 0.3), 0.09, 0.09, WOOD, 6)

    # What the miners dropped when they ran
    def pick(x, z, yaw):
        d = G(math.cos(yaw), 0, math.sin(yaw))
        s = G(-math.sin(yaw), 0, math.cos(yaw))
        o = G(x, 0.05, z)
        b.tube([o, o + d * 0.85], [0.02, 0.022], 6, WOOD)
        e = o + d * 0.80
        b.tube([e - s * 0.3 - d * 0.08, e, e + s * 0.3 - d * 0.08], [0.006, 0.03, 0.006], 6, RUST)

    pick(-5.4, 17.6, 0.7), pick(6.5, 24.5, 2.4), pick(-20.4, 21.8, 4.0), pick(8.6, 46.4, 1.2)
    for x, z in ((-6.9, 26.6), (7.2, 16.4)):  # buckets
        o = G(x, 0.02, z)
        b.tube([o, o + UP * 0.30], [0.13, 0.17], 10, IRON)
        b.tube([o + UP * 0.30, o + UP * 0.04], [0.155, 0.12], 10, shade(IRON, 0.4))

    # Webs: across the corners overhead
    for k, (l, r) in enumerate(caps):
        d = (r - l).normalized()
        if k not in (0,):
            s = rnd.choice((0.18, 0.82))
            orb_web(b, rnd, l.lerp(r, s) - UP * 0.35, d, UP, rnd.uniform(0.42, 0.62), 9, 5, 0.1)
    for x, z in posts:  # and one under each head board, but nothing spins on the ogre's side
        if z < pit[3]:
            s = rnd.choice((-1, 1))
            orb_web(b, rnd, G(x + s * 0.38, 2.92, z), G(s, 0, 0), UP, 0.34, 9, 5, 0.1)
    # Silk laid like dirty snow along the foot of the cavern's walls
    for loop in walls:
        for x, z in loop[::2]:
            if z > 41 and rnd.random() < 0.75 or z > 15 and rnd.random() < 0.12:
                w, tall = rnd.uniform(0.6, 1.3), rnd.uniform(0.6, 2.2)
                if z > lip(x, 0) - 1:  # nothing spins on the ogre's side
                    continue
                room = R[4] if z > 40.5 else R[1]
                (ax, az) = (max(room[0], min(room[1], x)), max(room[2], min(room[3], z)))
                L = math.hypot(ax - x, az - z) or 1
                inn = ((ax - x) / L, (az - z) / L)
                for _ in range(5):
                    a, t = rnd.uniform(-w, w), rnd.uniform(0.3, 1)
                    foot = G(x + inn[0] * t - inn[1] * a, 0.03, z + inn[1] * t + inn[0] * a)
                    strand(b, G(x + inn[0] * 0.05, tall, z + inn[1] * 0.05), foot, -0.05)
    crng = random.Random(8)
    for i, k in enumerate(CFG["cocoons"]):
        at = G(k["x"] - ox, 0, k["z"])
        base, along, wide, L, side, out = cocoon(b, crng, at, k["r"] * 1.25, k.get("stands", False))
        if i in (0, 2):  # you can tell who this was
            head = base + along * L * 0.93
            toward = math.atan2(-at.x, 50 - k["z"])
            skull(b, head + UP * 0.10, toward, 0.35, 1.0, shade(BONE, 0.8))
        if i == 1:
            hand = base + along * L * 0.55 + (G(0, 0, 0) - at).normalized() * 0.42
            for f in range(4):
                bone(b, hand + side * f * 0.022, hand + side * f * 0.03 - UP * 0.10, 0.008)
        if i == 3:
            for s in (-1, 1):
                lump(b, base - along * 0.05 + side * s * 0.10, 0.06, 0.12, 0.07, LEATHER, crng, 0.1)
    b.occlude(floor=0.25, ground=False, reach=1.6)
    face_out(b)
    b.export(OUT, "interior")
    compact(f"{OUT}/interior.glb")


def glowcap():
    """A clump of fungus. The scene gives the caps their light, so there are only caps and stalks here."""
    for name, picked in (("glowcap", False), ("glowcap_cut", True)):
      b, rnd = Builder(), random.Random(5)
      for k in range(15):
          a, r = k * 2.4, 0.09 * math.sqrt(k)
          x, z = math.cos(a) * r, math.sin(a) * r
          h, w = rnd.uniform(0.10, 0.40) * (1.15 - r), rnd.uniform(0.05, 0.12)
          if picked and k % 5:  # stalks, and the few too small to bother with
              b.tube([G(x, -0.05, z), G(x * 1.1, h * 0.35, z * 1.1)], [0.018, 0.013], 5, (0.10, 0.34, 0.28))
              continue
          if picked:
              h, w = h * 0.45, w * 0.5
          top = G(x * 1.3, h, z * 1.3)
          b.tube([G(x, -0.05, z), G(x * 1.1, h * 0.5, z * 1.1), top], [0.018, 0.013, 0.015], 5, (0.16, 0.30, 0.26))
          rings = [(0.0, 1.0), (0.35, 0.86), (0.7, 0.55), (1.0, 0.0)]
          P = [top + G(math.cos(i / 9 * math.tau) * w * q, y * w * 0.7 - 0.01, math.sin(i / 9 * math.tau) * w * q) for y, q in rings for i in range(9)]
          C = [shade((0.10, 0.62, 0.48), 0.55 + 0.55 * y) for y, _ in rings for _ in range(9)]
          F = [(j * 9 + i, j * 9 + (i + 1) % 9, (j + 1) * 9 + (i + 1) % 9, (j + 1) * 9 + i) for j in range(3) for i in range(9)]
          b.add(P, C, [p - top + UP * 0.02 for p in P], F)
          b.add([top - UP * 0.01] + P[:9], [(0.20, 0.85, 0.66)] * 10, [-UP] * 10, [(0, i + 1, (i + 1) % 9 + 1) for i in range(9)])
      b.export(OUT, name)


# --------------------------------------------------------------------------
# The arrow

def shaft(b, p, d, L, color=YEW, head=False, feathers=False):
    """Part of an arrow, from p along d."""
    q = p + d * L
    b.tube([p, q], [0.0085, 0.0085], 5, color)
    side = d.cross(UP).normalized()
    if head:
        b.tube([q, q + d * 0.012, q + d * 0.075], [0.008, 0.019, 0.001], 4, RUST)
    if feathers:
        for a in (0.5, 2.6, 4.7):
            n = side * math.cos(a) + side.cross(d) * math.sin(a)
            b.add([p + d * 0.02, p + d * 0.15, p + d * 0.12 + n * 0.028, p + d * 0.02 + n * 0.034], [shade(FLETCH, 0.9)] * 4, [n.cross(d)] * 4, [(0, 1, 2, 3)])
            b.add([p + d * 0.02, p + d * 0.15, p + d * 0.12 + n * 0.028, p + d * 0.02 + n * 0.034], [shade(FLETCH, 0.9)] * 4, [d.cross(n)] * 4, [(3, 2, 1, 0)])


def whole_arrow():
    """One arrow along +front, its nock at the origin: on the string, and in the air."""
    b = Builder()
    shaft(b, G(0, 0, 0), G(0, 0, 1), 0.76, (0.19, 0.145, 0.095), head=True, feathers=True)
    b.export(OUT, "arrow")


def nest():
    """Egg sacs in a heap against the rock, webbed over; and what fire leaves of them."""
    for name, burnt in (("nest", False), ("nest_burnt", True)):
        b, rnd = Builder(), random.Random(41)
        silk, dark = (0.300, 0.290, 0.250), (0.018, 0.016, 0.015)
        for i in range(17):
            a, d = rnd.uniform(0, 6.28), abs(rnd.gauss(0, 0.42))
            r = rnd.uniform(0.15, 0.29) * (0.7 if burnt else 1)
            y = r * 0.8 + max(0, 0.62 - d) * rnd.uniform(0.2, 1.1) * (0.25 if burnt else 1)
            tone = dark if burnt else mix(silk, (0.240, 0.200, 0.120), rnd.uniform(0, 0.7))
            lump(b, G(math.cos(a) * d, y, math.sin(a) * d), r, r * 1.15 * (0.6 if burnt else 1), r, tone, rnd, 0.55 if burnt else 0.10, 9, 13)
        for i in range(8 if burnt else 34):
            a = rnd.uniform(0, 6.28)
            p = G(math.cos(a) * 0.35, rnd.uniform(0.3, 0.95) * (0.4 if burnt else 1), math.sin(a) * 0.35)
            q = G(math.cos(a) * rnd.uniform(0.7, 1.15), 0.02, math.sin(a) * rnd.uniform(0.7, 1.15))
            if burnt:
                b.tube([p, p.lerp(q, 0.5) - UP * 0.08, q], [0.006] * 3, 3, dark)
            else:
                strand(b, p, q, 0.06, rnd.uniform(0.005, 0.011))
        if not burnt:
            k = G(0.52, 0.10, 0.45)  # it was fed well
            bone(b, k, k + G(0.34, 0.02, 0.14), 0.022)
            skull(b, G(-0.55, 0.12, 0.42), 0.6, 0.2, 1.0, shade(BONE, 0.85))
        b.occlude(floor=0.45)
        b.export(OUT, name)


def bundle():
    """A cocoon lying in the open, by the spider rocks."""
    b = Builder()
    cocoon(b, random.Random(7), G(0, 0, 0), 0.75, False)
    b.occlude(floor=0.45)
    b.export(OUT, "cocoon")


noise.seed_set(1)
if __name__ == "__main__":
    for make in (interior, glowcap, whole_arrow, nest, bundle):
        if not sys.argv[1:] or make.__name__ in sys.argv[1:]:
            make()

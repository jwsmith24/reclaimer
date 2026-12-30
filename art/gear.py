"""What bodies wear, carry and grow, with a thickness to it: cloth, rope, ears, clubs and locks of fur. `k` is how big, a goblin being 1."""
import math

from mathutils import Vector as V, noise

from body import G
from kit import mix, of, shade

RUST = (0.130, 0.062, 0.034)


def shell(o, fn, nu, nv, front, back, thick, bone, edge=1.5, keep=None, k=1.0):
    """Hide, cloth or an ear: `fn(u, v)` gives its outer side for u and v from 0 to 1. Its cut edges are lighter. `keep` can cut holes. With no thickness there is only the outer side."""
    w = nu + 1
    P = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(w)]
    round_ = all((P[j * w] - P[j * w + nu]).length < 1e-4 for j in range(nv + 1))  # goes all the way round
    N = []
    for j in range(nv + 1):
        for i in range(w):
            a, b = (i + 1, i - 1) if 0 < i < nu else (1, nu - 1) if round_ else (min(i + 1, nu), max(i - 1, 0))
            du = P[j * w + a] - P[j * w + b]
            dv = P[min(j + 1, nv) * w + i] - P[max(j - 1, 0) * w + i]
            N.append(du.cross(dv).normalized())
    if round_:  # or it would be lit as the inside is
        hub = [sum(P[j * w:j * w + nu], V((0, 0, 0))) / nu for j in range(nv + 1)]
        assert sum(n.dot((p - hub[i // w]).normalized()) for i, (p, n) in enumerate(zip(P, N))) > 0, "inside out: turn u round"
    paint = lambda c: [c((n % w) / nu, (n // w) / nv, p) if callable(c) else shade(c, 1 + 0.45 * noise.noise(p * 22 / k)) for n, p in enumerate(P)]
    outer, under = paint(front), paint(back)
    Q = [p - n * thick for p, n in zip(P, N)]
    cells = [(i, j) for j in range(nv) for i in range(nu) if keep is None or keep((i + 0.5) / nu, (j + 0.5) / nv)]
    F = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for i, j in cells]
    o.b.add(P, outer, N, F)
    if not thick:
        return o.tie(bone)
    o.b.add(Q, under, [-n for n in N], [f[::-1] for f in F])
    there = set(cells)
    for i, j in cells:
        f = (j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i)
        for side, (di, dj) in enumerate(((0, -1), (1, 0), (0, 1), (-1, 0))):
            if ((i + di) % nu if round_ else i + di, j + dj) in there:
                continue
            a, b = f[side], f[(side + 1) % 4]
            out = (P[a] + P[b]) / 2 - sum((P[n] for n in f), V((0, 0, 0))) / 4 + N[a] * 1e-4
            o.b.add([P[a], P[b], Q[b], Q[a]], [shade(outer[a], edge), shade(outer[b], edge)] * 2, [out] * 4, [(0, 3, 2, 1)])
    o.tie(bone)


def cloth_shell(o, fn, nu, nv, front, back, thick, bone, toward=None):
    """`shell` with its outer side `toward` a direction, or away from the middle of what it goes round."""
    P = [[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)]
    out = 0
    for a, b in zip(P, P[1:]):
        hub = sum(a, V((0, 0, 0))) / len(a)
        out += sum((a[i + 1] - a[i]).cross(b[i] - a[i]).dot(toward or a[i] - hub) for i in range(nu))
    if out > 0:
        return shell(o, fn, nu, nv, front, back, thick, bone)
    shell(o, lambda u, v: fn(1 - u, v), nu, nv, (lambda u, v, p: front(1 - u, v, p)) if callable(front) else front, back, thick, bone)


def tatter(o, top, drop, color, bone, rnd, nu=7, nv=4, k=1.0):
    """A torn piece of hide or cloth hanging in folds: `top` is its two upper corners, `drop` where it falls to."""
    a, b = top
    out = drop.cross(b - a).normalized()
    if out.dot(V((a.x + b.x, a.y + b.y, 0))) < 0:
        out = -out
    turn, folds = rnd.uniform(0, 6), rnd.uniform(7, 10)
    teeth = [rnd.uniform(0.62, 1.12) for _ in range(nu + 1)]
    nicks = [rnd.uniform(-0.03, 0.03) for _ in range(nv + 1)]

    def fn(u, v):
        long = 1 + (teeth[round(u * nu)] - 1) * v**3
        across = 0.5 + (u - 0.5) * (1 - 0.22 * v) + nicks[round(v * nv)]
        return a.lerp(b, across) + drop * v * long + out * k * (0.010 * math.sin(u * folds + turn) * (0.25 + v) + 0.012 * v)

    tone = lambda u, v, p: shade(color, (1.15 - 0.55 * v) * (1 + 0.28 * math.sin(u * folds + turn)) * (1 + 0.5 * noise.noise(p * 24 / k)))
    turned = (fn(1, 0) - fn(0, 0)).cross(fn(0, 1) - fn(0, 0)).dot(out) < 0
    side = (lambda u: 1 - u) if turned else (lambda u: u)
    dirt = lambda u, v, p: tone(side(u), v, p)
    shell(o, lambda u, v: fn(side(u), v), nu, nv, dirt, lambda u, v, p: shade(dirt(u, v, p), 0.55), 0.005 * k, bone, 1.7, k=k)


def rope(o, ring, color, bone, turns=13, segs=60, sides=4, k=1.0):
    """Two strands twisted: `ring(angle, up, out)` gives the way round."""
    for strand in (0, math.pi):
        turn = lambda i: i / segs * math.tau * turns + strand
        o.b.tube([ring(i / segs * math.tau, 0.0078 * k * math.sin(turn(i)), 0.0078 * k * math.cos(turn(i))) for i in range(segs + 1)], [0.0088 * k] * (segs + 1), sides, color)
    o.tie(bone)


def ear(o, s, root, mid, tip, half, skin, deep, sore, bites=(), k=1.0):
    """Long, cupped and torn, with a rolled rim. `half` is half its height at the root and how much more in the middle; `bites` are out of its lower edge."""
    root, mid, tip = V(root), V(mid), V(tip)

    def fn(u, v):
        t, w = u, v * 2 - 1
        c = root.lerp(mid, t).lerp(mid.lerp(tip, t), t)
        tall = (half[0] + half[1] * t * (1 - t)) * (1 - t**2.4) + 0.0012 * k
        if w < 0:
            for at, deepness in bites:
                tall *= 1 - deepness * max(0, 1 - abs(t - at) / 0.075)
        cup = k * (0.022 * (w * w - 0.45) * (1 - t * 0.7) - 0.009 * math.exp(-(((abs(w) - 0.98) / 0.16) ** 2)) + 0.006 * math.exp(-(((w - 0.25 + t * 0.3) / 0.17) ** 2)) * (1 - t))
        return G(s * (c.x + cup * 0.35), c.y + w * tall, c.z + cup)

    def inside(u, v, p):
        w = abs(v * 2 - 1)
        vein = max(0, 1 - abs(noise.noise(p * 40 / k)) * 9) * 0.35
        return shade(mix(mix(sore, deep, vein), skin, min(1, max(0, (w - 0.55) * 2.6) + max(0, u - 0.75) * 2)), (0.62 + 0.55 * min(1, w * w + u * 0.6)) * (1 + 0.4 * noise.noise(p * 40 / k)))

    outside = lambda u, v, p: shade(mix(skin, deep, 0.35 * (1 - u)), 1 + 0.5 * noise.noise(p * 30 / k))
    way = (lambda v: v) if s > 0 else (lambda v: 1 - v)
    shell(o, lambda u, v: fn(u, way(v)), 14, 10, lambda u, v, p: inside(u, way(v), p), outside, 0.0055 * k, "head", 1.15, k=k)


def cudgel(o, a, z, rads, color, bone, rnd, sides=14, segs=26, knots=7):
    """A young tree, roughly trimmed: ridged bark worn off in places, stubs of branches, and a splintered end."""
    d = (z - a).normalized()
    x = d.cross(V((0.2, 0.1, 1))).normalized()
    y = d.cross(x)
    long, big = (z - a).length, max(rads)
    lumps = [(rnd.uniform(0.35, 0.95), rnd.uniform(0, math.tau)) for _ in range(knots)]
    girth = lambda t: rads[min(len(rads) - 2, int(t * (len(rads) - 1)))] * (1 - t * (len(rads) - 1) % 1) + rads[min(len(rads) - 1, int(t * (len(rads) - 1)) + 1)] * (t * (len(rads) - 1) % 1)
    pale = shade(color, 2.3)
    P, C, N = [], [], []
    for j in range(segs + 1):
        t = j / segs
        bend = (x * math.sin(t * 7) + y * math.cos(t * 5)) * big * 0.13 * math.sin(math.pi * t)
        for i in range(sides):
            g = i / sides * math.tau
            r, out = girth(min(0.9999, t)), x * math.cos(g) + y * math.sin(g)
            ridge = noise.noise(V((math.cos(g) * 2.6, math.sin(g) * 2.6, t * 5)))
            bare = noise.noise(V((math.cos(g) * 1.3, math.sin(g) * 1.3, t * 4 + 9)))
            up = 0.22 * ridge + 0.10 * noise.noise(V((math.cos(g) * 6, math.sin(g) * 6, t * 9)))
            for at, way in lumps:
                up += 0.34 * math.exp(-((((t - at) * long / big) ** 2) * 5 + (2 * math.sin((g - way) / 2)) ** 2 * 5))
            split = d * long * 0.05 * noise.noise(V((g * 3, 2, 1))) if j == segs else V((0, 0, 0))
            P.append(a.lerp(z, t) + bend + out * r * (1 + up) + split)
            C.append(shade(mix(color, pale, min(0.75, max(0, bare * 2.2))), 1 + 1.1 * ridge))
            N.append(out)
    F = [(j * sides + i, j * sides + (i + 1) % sides, (j + 1) * sides + (i + 1) % sides, (j + 1) * sides + i) for j in range(segs) for i in range(sides)]
    o.b.add(P, C, N, F)
    for ring, way in ((P[:sides], -d), (P[-sides:], d)):
        o.b.add([sum(ring, V((0, 0, 0))) / sides - way * big * 0.12, *ring], [shade(pale, 0.55)] + [shade(pale, 1.1)] * sides, [way] * (sides + 1), [(0, i + 1, (i + 1) % sides + 1) for i in range(sides)])
    for at, way in lumps[:4]:
        r = girth(at)
        p = a.lerp(z, at) + (x * math.cos(way) + y * math.sin(way)) * r * 1.1
        q = p + (x * math.cos(way) + y * math.sin(way) + d * 0.35) * r * 0.45
        o.b.tube([p, q], [r * 0.30, r * 0.22], 6, shade(color, 1.1))
        o.b.tube([q, q + (q - p) * 0.06], [r * 0.22, r * 0.02], 6, pale)
    o.tie(bone)

    def on(t, g, lift=1.0):
        """A place on the bark, `g` round from the side."""
        bend = (x * math.sin(t * 7) + y * math.cos(t * 5)) * big * 0.13 * math.sin(math.pi * t)
        return a.lerp(z, t) + bend + (x * math.cos(g) + y * math.sin(g)) * girth(t) * lift

    return on


def hoop(o, on, t, wide, color, bone, sides=14, lift=1.12, studs=5, k=1.0):
    """An iron band hammered round it, with nails."""
    fn = lambda u, v: on(t + (v - 0.5) * wide, u * math.tau, lift + 0.03 * math.sin(u * 40))
    rusty = lambda u, v, p: mix(shade(color, 1 + 0.6 * noise.noise(p * 30 / k)), RUST, max(0, min(0.85, 0.3 + 1.6 * noise.noise(p * 14 / k))))
    shell(o, fn, sides, 2, rusty, color, 0.004 * k, bone, 1.9, k=k)
    for i in range(studs):
        q = on(t, i / studs * math.tau, lift + 0.06)
        r = 0.0065 * k
        o.lump((q.x, q.z, -q.y), (r, r, r), shade(color, 1.6), bone, 3, 6)


def grip(o, on, t0, t1, turns, color, bone, lift=1.15, sides=9, k=1.0):
    """A thong wound round the handle."""
    n = turns * sides
    path = [on(t0 + (t1 - t0) * i / n, i / sides * math.tau, lift) for i in range(n + 1)]
    r = (path[0] - path[-1]).length / turns * 0.5
    o.b.tube(path, [r] * (n + 1), 4, color)
    o.tie(bone)


def nail(o, p, out, long, r, bone):
    """A square iron nail, a little bent, rusty at the root and bright at the point."""
    tip = p + out * long
    side = out.cross(V((0.3, 0.2, 1))).normalized() * long * 0.06
    s = len(o.b.v)
    o.b.tube([p - out * r, p + out * long * 0.5 + side, tip], [r, r * 0.75, r * 0.08], 4, of("metal", (0.120, 0.112, 0.105)))
    for i in range(4):
        o.b.c[s + i] = shade(RUST, 1.2)
    o.tie(bone)


def lock(o, p, n, flow, long, wide, root, tip, bone, rnd, segs=3, wavy=1.0):
    """A lock of fur: thick in the middle, curling to a point, or nearly straight if less `wavy`. It has a ridge down its back, so that it catches the light along one side."""
    side = flow.cross(n).normalized()
    curl = rnd.uniform(-0.3, 0.3) * wavy
    P, C, N = [], [], []
    for i in range(segs + 1):
        t = i / segs
        c = p + flow * long * t + n * long * wavy * (0.16 * math.sin(t * math.pi * 0.8) - 0.10 * t * t) + side * long * curl * t * t
        w = wide * (0.9 + 0.75 * t - 1.65 * t**1.7)
        tone = mix(root, tip, t)
        for x, up, light in ((-1, 0, 0.82), (0, 0.42, 1.16), (1, 0, 0.82)):
            P.append(c + side * w * x + n * w * up)
            C.append(shade(tone, light))
            N.append(n + side * x * 0.75 + flow * 0.15)
    F = [(i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3) for i in range(segs) for j in range(2)]
    o.b.add(P, C, N, F)
    o.tie(bone)

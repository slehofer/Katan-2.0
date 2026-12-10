# Hexhold land tiles, modelled low-poly in Blender.
#
#   Blender -b -P tools/tiles.py
#
# Each tile is a little diorama in flat, faceted colours: a low-poly ground (rolling meadow, ploughed
# soil, dunes, terracotta hills, grey scree) with its landmarks built in (rock spires with snow on
# top, a volcano with lava running down it), and props scattered over it (ears of wheat, bushes,
# flowers, toadstools, stumps, cacti, stones). Rocks and spires are Blender icospheres pushed about
# by a Displace modifier and cut down by a Decimate modifier, which is what gives them their facets.
#
# Writes tiles.js:
#   TILE_MODELS[name] = { ground: mesh, lava?: mesh, props: {kind: [[x, y, z, turn, size, colour]]},
#                         spots: [[x, y, z]] (for sheep, kilns, cacti), trees: [[x, y, z]],
#                         pad: height under the number token, vent?: [x, y, z] }
#   PROP_MODELS[kind] = mesh
# where a mesh is { p: positions, i: triangles, c: one colour per triangle (0xrrggbb) }.
#
# Axes: x right, y up, z towards the viewer (three.js); Blender gets (x, -z, y).
# A tile is a pointy-topped hexagon of corner radius 0.935 centred on the origin. Its ground is
# kept low round the number token (r < 0.3), along the rim where roads go, and at the corners
# where villages stand.

import json, math, os
import numpy as np
import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RT = 0.935                   # corner radius of a tile
INR = RT * math.cos(math.pi / 6)


# ------------------------------------------------------------------ noise and shapes
class Noise:
    def __init__(self, seed):
        r = np.random.default_rng(seed)
        self.p = np.concatenate([r.permutation(256)] * 2)
        a = r.random(256) * 2 * np.pi
        self.gx, self.gy = np.cos(a), np.sin(a)

    def __call__(self, x, y):
        x = np.asarray(x, float); y = np.asarray(y, float)
        xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64)
        xf = x - xi; yf = y - yi
        u = xf * xf * xf * (xf * (xf * 6 - 15) + 10); v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
        p = self.p

        def g(ix, iy, dx, dy):
            h = p[p[ix & 255] + (iy & 255)]
            return self.gx[h] * dx + self.gy[h] * dy
        a = g(xi, yi, xf, yf); b = g(xi + 1, yi, xf - 1, yf)
        c = g(xi, yi + 1, xf, yf - 1); d = g(xi + 1, yi + 1, xf - 1, yf - 1)
        return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.41


def smooth(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


CORNERS = np.array([[math.cos(math.radians(30 + 60 * k)), math.sin(math.radians(30 + 60 * k))] for k in range(6)])


def hexd(x, z):
    """0 at the centre, 1 on the tile's edge."""
    x = np.asarray(x, float); z = np.asarray(z, float)
    return np.maximum.reduce([np.abs(x), np.abs(x * 0.5 + z * 0.866), np.abs(x * 0.5 - z * 0.866)]) / INR


def frame(x, z):
    """Where a tile may rise: 0 under the token, on the rim and at the corners; 1 elsewhere."""
    x = np.asarray(x, float); z = np.asarray(z, float)
    dc = np.min([np.hypot(x - cx, z - cz) for cx, cz in CORNERS], axis=0)
    return smooth(0.3, 0.42, np.hypot(x, z)) * (1 - smooth(0.82, 0.95, hexd(x, z))) * smooth(0.16, 0.3, dc)


# ------------------------------------------------------------------ meshes with a colour per face
class Mesh:
    def __init__(self): self.V = np.zeros((0, 3)); self.F = np.zeros((0, 3), int); self.C = np.zeros((0, 3))

    def add(self, V, F, C):
        V = np.asarray(V, float); F = np.asarray(F, int).reshape(-1, 3); C = np.asarray(C, float)
        if C.ndim == 1: C = np.repeat(C[None], len(F), 0)
        self.F = np.concatenate([self.F, F + len(self.V)]); self.V = np.concatenate([self.V, V]); self.C = np.concatenate([self.C, C])
        return self

    def normals(self):
        a, b, c = self.V[self.F[:, 0]], self.V[self.F[:, 1]], self.V[self.F[:, 2]]
        n = np.cross(b - a, c - a)
        return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12), (a + b + c) / 3

    def data(self):
        cols = np.clip(np.round(self.C * 255), 0, 255).astype(int)
        return {'p': [round(float(v), 4) for v in self.V.ravel()], 'i': [int(i) for i in self.F.ravel()],
                'c': [int(r) << 16 | int(g) << 8 | int(b) for r, g, b in cols]}


def vary(rng, base, n, amount=0.06):
    """A colour per face, each a touch lighter or darker, so the facets read."""
    return np.clip(np.asarray(base)[None] * (1 + (rng.random((n, 1)) - 0.5) * 2 * amount), 0, 1)


def lattice(L, height, rng, wobble=0.28):
    """The ground: a triangle lattice clipped to the hexagon, raised by height(x, z). Inner points are
    nudged about a little, so the facets aren't a regular grid."""
    s = RT / L; c30 = math.cos(math.pi / 6)
    idx = {}; V = []
    for a in range(-L, L + 1):
        for b in range(-L, L + 1):
            if abs(a + b) > L: continue
            x = a * s * c30; z = (a * 0.5 + b) * s
            if max(abs(a), abs(b), abs(a + b)) < L:
                x += (rng.random() - 0.5) * wobble * s; z += (rng.random() - 0.5) * wobble * s
            idx[(a, b)] = len(V); V.append([x, 0, z])
    V = np.array(V)
    V[:, 1] = height(V[:, 0], V[:, 2])
    F = []
    for a in range(-L, L):
        for b in range(-L, L):
            p0, p1, p2, p3 = idx.get((a, b)), idx.get((a + 1, b)), idx.get((a, b + 1)), idx.get((a + 1, b + 1))
            if None not in (p0, p1, p2): F.append([p0, p2, p1])
            if None not in (p1, p2, p3): F.append([p1, p2, p3])
    C = [(L, 0), (0, L), (-L, L), (-L, 0), (0, -L), (L, -L)]      # the rim, corner to corner
    ring = [idx[(C[k][0] + (C[(k + 1) % 6][0] - C[k][0]) * t // L, C[k][1] + (C[(k + 1) % 6][1] - C[k][1]) * t // L)] for k in range(6) for t in range(L)]
    return V, np.array(F), V[ring]


# ------------------------------------------------------------------ Blender: faceted rocks
def blender_rock(seed, sub=3, strength=0.5, scale=0.9, ratio=0.06, kind='CLOUDS', peak=0.0):
    """An icosphere knocked about by a Displace modifier, then cut to chunky facets by Decimate.
    Returns vertices (game axes, about unit size, flat underneath) and triangles."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1.0)
    ob = bpy.context.active_object
    r = np.random.default_rng(seed)
    ob.location = tuple(r.random(3) * 40 - 20)           # where it sits in the noise: a different stone each time
    tex = bpy.data.textures.new(f'rock{seed}', kind)
    tex.noise_scale = scale
    if kind == 'CLOUDS': tex.noise_depth = 2
    d = ob.modifiers.new('displace', 'DISPLACE'); d.texture = tex; d.strength = strength; d.texture_coords = 'GLOBAL'
    dec = ob.modifiers.new('decimate', 'DECIMATE'); dec.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    V = np.array([[v.co.x, v.co.z, -v.co.y] for v in me.vertices])
    F = []
    for p in me.polygons:
        vs = list(p.vertices)
        for k in range(1, len(vs) - 1): F.append([vs[0], vs[k], vs[k + 1]])
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    V -= (V.max(0) + V.min(0)) / 2
    V /= np.abs(V).max()
    V[:, 1] = np.maximum(V[:, 1], -0.35)                  # flat underneath, so it sits
    if peak:                                              # narrowed towards the top: a mountain
        t = np.clip((V[:, 1] + 0.35) / 1.35, 0, 1)
        V[:, [0, 2]] *= (1 - peak * t ** 1.2)[:, None]
    return V, outward(V, np.array(F))


def outward(V, F):
    """Turn every triangle to face away from the middle (decimation can leave a few the wrong way)."""
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    n = np.cross(b - a, c - a); cen = (a + b + c) / 3 - V.mean(0)
    flip = (n * cen).sum(1) < 0
    F = F.copy(); F[flip] = F[flip][:, [0, 2, 1]]
    return F


def place(V, at, size, turn=0.0):
    c, s = math.cos(turn), math.sin(turn)
    V = V * np.asarray(size, float)
    return np.stack([V[:, 0] * c - V[:, 2] * s, V[:, 1], V[:, 0] * s + V[:, 2] * c], -1) + np.asarray(at, float)


# ------------------------------------------------------------------ props: small things used many times
def prism(r, h, seg, y0=0.0, top=None, x=0.0, z=0.0):
    top = r if top is None else top
    V = []; F = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        V += [[x + math.cos(a) * r, y0, z + math.sin(a) * r], [x + math.cos(a) * top, y0 + h, z + math.sin(a) * top]]
    V += [[x, y0, z], [x, y0 + h, z]]
    for k in range(seg):
        a0, a1 = 2 * k, 2 * ((k + 1) % seg)
        F += [[a0, a0 + 1, a1], [a1, a0 + 1, a1 + 1], [2 * seg + 1, a1 + 1, a0 + 1], [2 * seg, a0, a1]]
    V = np.array(V)
    return V, outward(V, np.array(F))


def octa(rx, ry, rz):
    V = np.array([[rx, 0, 0], [-rx, 0, 0], [0, ry, 0], [0, -ry, 0], [0, 0, rz], [0, 0, -rz]], float)
    F = np.array([[2, 4, 0], [2, 1, 4], [2, 5, 1], [2, 0, 5], [3, 0, 4], [3, 4, 1], [3, 1, 5], [3, 5, 0]])
    return V, outward(V, F)


def ico(sub=1):
    t = (1 + 5 ** 0.5) / 2
    V = [np.array(v, float) / np.linalg.norm(v) for v in [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]]
    F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
         [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    for _ in range(sub):
        cache = {}; NF = []
        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                m = V[a] + V[b]; V.append(m / np.linalg.norm(m)); cache[k] = len(V) - 1
            return cache[k]
        for a, b, c in F:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            NF += [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]
        F = NF
    V = np.array(V)
    return V, outward(V, np.array(F))


def props():
    rng = np.random.default_rng(1)
    P = {}
    # an ear of wheat on its stalk: a chunky faceted spindle
    m = Mesh()
    V, F = prism(0.003, 0.05, 3); m.add(V, F, rgb('#e0a83a'))
    ring = [[math.cos(2 * math.pi * k / 5) * 0.0105, 0.072 + (k % 2) * 0.006, math.sin(2 * math.pi * k / 5) * 0.0105] for k in range(5)]
    V = np.array([[0, 0.046, 0]] + ring + [[0, 0.112, 0]])
    F = [[0, 1 + k, 1 + (k + 1) % 5] for k in range(5)] + [[6, 1 + (k + 1) % 5, 1 + k] for k in range(5)]
    m.add(V, outward(V, np.array(F)), vary(rng, rgb('#ffc83a'), 10, 0.1))
    P['wheat'] = m
    # a bush: a squashed faceted ball (the game colours it)
    V, F = ico(1); P['bush'] = Mesh().add(place(V, [0, 0.022, 0], [0.04, 0.03, 0.04]), F, vary(rng, rgb('#ffffff'), len(F), 0.1))
    # a flower: a stalk and a five-petalled head (the head takes the flower's colour)
    m = Mesh()
    V, F = prism(0.0018, 0.026, 3); m.add(V, F, rgb('#4f8a2e'))
    head = [[0, 0.03, 0]] + [[math.cos(2 * math.pi * k / 5) * 0.011, 0.027, math.sin(2 * math.pi * k / 5) * 0.011] for k in range(5)]
    m.add(head, [[0, 1 + (k + 1) % 5, 1 + k] for k in range(5)], rgb('#ffffff'))
    V, F = octa(0.0035, 0.003, 0.0035); m.add(V + [0, 0.031, 0], F, rgb('#ffe27a'))
    P['flower'] = m
    # a toadstool: red cap with white spots
    m = Mesh()
    V, F = prism(0.006, 0.02, 6, 0, 0.005); m.add(V, F, rgb('#f2ece0'))
    V, F = prism(0.018, 0.016, 7, 0.018, 0.002); m.add(V, F, vary(rng, rgb('#d8352a'), len(F), 0.05))
    for k in range(4):
        a = k * 1.7; V, F = octa(0.003, 0.0015, 0.003); m.add(V + [math.cos(a) * 0.009, 0.029, math.sin(a) * 0.009], F, rgb('#ffffff'))
    P['mushroom'] = m
    # a tree stump with its cut face
    V, F = prism(0.022, 0.03, 7, 0, 0.019)
    C = vary(rng, rgb('#7a5232'), len(F), 0.08); C[2::4] = rgb('#d8b07a')
    P['stump'] = Mesh().add(V, F, C)
    # a fallen log
    V, F = prism(0.016, 0.14, 7)
    V = np.stack([V[:, 1] - 0.07, V[:, 0] + 0.016, V[:, 2]], -1)
    C = vary(rng, rgb('#7a5232'), len(F), 0.08); C[2::4] = rgb('#d8b07a'); C[3::4] = rgb('#d8b07a')
    P['log'] = Mesh().add(V, outward(V, F), C)
    # a tuft of grass: three leaning blades (the game colours it)
    m = Mesh()
    for k in range(3):
        a = k * 2.1 + 0.3; d = np.array([math.cos(a), 0, math.sin(a)]); w = np.array([-math.sin(a), 0, math.cos(a)])
        tip = list(d * 0.012 + [0, 0.035, 0])
        m.add([list(-w * 0.004), list(w * 0.004), tip], [[0, 2, 1]], rgb('#ffffff'))
        m.add([list(w * 0.004), list(-w * 0.004), tip], [[0, 2, 1]], rgb('#ffffff'))
    P['tuft'] = m
    # a cactus with two arms and a pink flower
    m = Mesh()
    V, F = prism(0.014, 0.1, 6, 0, 0.012); m.add(V, F, vary(rng, rgb('#4f9a48'), len(F), 0.08))
    for side, y, h in [(1, 0.035, 0.04), (-1, 0.05, 0.03)]:
        V, F = prism(0.008, 0.012, 5, y, 0.008, side * 0.016); m.add(V, F, rgb('#4a9244'))
        V, F = prism(0.008, h, 5, y + 0.008, 0.007, side * 0.024); m.add(V, F, vary(rng, rgb('#56a24e'), len(F), 0.08))
    V, F = octa(0.004, 0.004, 0.004); m.add(V + [0, 0.102, 0], F, rgb('#ff6fa8'))
    P['cactus'] = m
    # stones: three Blender rocks (the game colours them)
    for k in range(3):
        V, F = blender_rock(100 + k, 3, 0.45, 0.8, 0.15)
        P[f'stone{k}'] = Mesh().add(place(V, [0, 0.01, 0], [0.035, 0.03, 0.035]), F, vary(rng, rgb('#ffffff'), len(F), 0.07))
    return P


# ------------------------------------------------------------------ laying a tile out
def scatter(rng, n, ok, rmin=0.33, rmax=0.82, gap=0.0, tries=20000):
    out = []
    for _ in range(tries):
        if len(out) >= n: break
        a = rng.random() * 6.283; r = math.sqrt(rmin * rmin + rng.random() * (rmax * rmax - rmin * rmin))
        x, z = math.cos(a) * r, math.sin(a) * r
        if hexd(x, z) > 0.9 or np.min(np.hypot(CORNERS[:, 0] - x, CORNERS[:, 1] - z)) < 0.16 or not ok(x, z): continue
        if gap and any((x - p[0]) ** 2 + (z - p[1]) ** 2 < gap * gap for p in out): continue
        out.append((x, z))
    return out


def shade_by(cen, nrm, rng, base, amount=0.06):
    """Base colour, every face a little different, faces turned from the light a touch darker."""
    return vary(rng, rgb(base), len(cen), amount) * (0.92 + 0.08 * nrm[:, 1:2])


class Tile:
    def __init__(self, seed, L, height, colour):
        self.rng = np.random.default_rng(seed)
        self.height = height
        V, F, self.rim = lattice(L, height, self.rng)
        a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
        nrm = np.cross(b - a, c - a); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
        self.ground = Mesh().add(V, F, colour((a + b + c) / 3, nrm, self.rng))
        self.lava = Mesh()
        self.props = {}; self.spots = []; self.trees = []; self.vent = None; self.solid = False

    def y(self, x, z): return float(self.height(np.array([x]), np.array([z]))[0])

    def prop(self, kind, x, z, size=1.0, colour='#ffffff', turn=None, dy=0.0):
        c = int(colour[1:], 16)
        t = self.rng.random() * 6.283 if turn is None else turn
        self.props.setdefault(kind, []).append([round(x, 4), round(self.y(x, z) + dy, 4), round(z, 4), round(t, 3), round(size, 3), c])

    def build(self, V, F, colour, amount=0.06):
        """Something made (a fence, a scarecrow, bricks): part of the ground mesh, casting shadows."""
        self.solid = True
        self.ground.add(V, F, vary(self.rng, rgb(colour), len(F), amount) if isinstance(colour, str) else colour)

    def box(self, at, size, colour, turn=0.0, y=None):
        """A box standing on the ground at at = (x, z) (or with its foot at height y): size is
        (half its width, its height, half its depth)."""
        sx, sy, sz = size
        V = np.array([[-sx, 0, -sz], [sx, 0, -sz], [sx, 0, sz], [-sx, 0, sz], [-sx, sy, -sz], [sx, sy, -sz], [sx, sy, sz], [-sx, sy, sz]], float)
        F = np.array([[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]])
        foot = self.y(*at) if y is None else y
        V = place(V, [at[0], foot, at[1]], [1, 1, 1], turn)
        self.build(V, outward(V, F), colour)

    def fence(self, pts, colour='#a77a4c'):
        """Posts along a line of points, two rails from each post to the next (place() turns a box's
        length, its x, to point along the angle it is given)."""
        for (x0, z0), (x1, z1) in zip(pts[:-1], pts[1:]):
            L = math.hypot(x1 - x0, z1 - z0); a = math.atan2(z1 - z0, x1 - x0)
            y = min(self.y(x0, z0), self.y(x1, z1))
            for ry in (0.02, 0.04): self.box(((x0 + x1) / 2, (z0 + z1) / 2), (L / 2 + 0.006, 0.006, 0.0035), colour, turn=a, y=y + ry)
        for k, (x, z) in enumerate(pts):
            a = math.atan2(pts[min(k + 1, len(pts) - 1)][1] - pts[max(k - 1, 0)][1], pts[min(k + 1, len(pts) - 1)][0] - pts[max(k - 1, 0)][0])
            self.box((x, z), (0.0075, 0.058, 0.0075), '#7a5634', turn=a)

    def shed(self, x, z, turn):
        """A small wooden shed with a pitched red roof and a door, its front (local +z) at turn."""
        m = Mesh(); hx, hz, h, o, ridge = 0.05, 0.038, 0.058, 0.008, 0.036
        def box(cx, y0, cz, bx, by, bz, colour):
            V = np.array([[-bx, 0, -bz], [bx, 0, -bz], [bx, 0, bz], [-bx, 0, bz], [-bx, by, -bz], [bx, by, -bz], [bx, by, bz], [-bx, by, bz]], float) + [cx, y0, cz]
            F = np.array([[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]])
            m.add(V, outward(V, F), vary(self.rng, rgb(colour), 12, 0.05))
        box(0, -0.01, 0, hx, h + 0.01, hz, '#b07a44')                        # plank walls
        for side in (-1, 1):                                                  # the gable ends, in the wall's wood
            V = np.array([[side * hx, h, -hz], [side * hx, h, hz], [side * hx, h + ridge * (hz / (hz + o)), 0]])
            m.add(V, [[0, 1, 2] if side > 0 else [0, 2, 1]], rgb('#a8733f'))
        V = np.array([[-hx - o, h - 0.004, -hz - o], [hx + o, h - 0.004, -hz - o], [hx + o, h - 0.004, hz + o], [-hx - o, h - 0.004, hz + o],
                      [-hx - o, h + ridge, 0], [hx + o, h + ridge, 0]])
        roof = np.array([[3, 2, 5], [3, 5, 4], [0, 4, 5], [0, 5, 1], [0, 1, 2], [0, 2, 3]])
        m.add(V, outward(V, roof), np.array([rgb('#c0432f'), rgb('#c0432f'), rgb('#a8392a'), rgb('#a8392a'), rgb('#6e2a20'), rgb('#6e2a20')]))
        box(0.012, 0, hz, 0.014, 0.042, 0.003, '#5a3b22')                     # the door
        box(-0.03, 0.026, hz, 0.009, 0.014, 0.002, '#f3e2a8')                 # a lit little window
        V = place(m.V, [x, self.y(x, z) - 0.002, z], [1.8, 1.8, 1.8], turn)
        self.build(V, m.F, m.C)

    def scarecrow(self, x, z, turn=0.0, shirt='#c8392b'):
        """A scarecrow well above the wheat: a post, a shirt with its arms held out, straw at the
        cuffs, a sacking head and a brown hat. Built in its own space, then turned and set down."""
        m = Mesh()
        def box(cx, y0, cz, hx, h, hz, colour):
            V = np.array([[-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz], [-hx, h, -hz], [hx, h, -hz], [hx, h, hz], [-hx, h, hz]], float) + [cx, y0, cz]
            F = np.array([[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]])
            m.add(V, outward(V, F), vary(self.rng, rgb(colour), 12, 0.06))
        dark = '#' + ''.join(f'{int(c * 255 * 0.85):02x}' for c in rgb(shirt))
        box(0, 0, 0, 0.006, 0.2, 0.006, '#7a5634')                      # the post
        box(0, 0.085, 0, 0.026, 0.075, 0.016, shirt)                    # the shirt
        box(0, 0.138, 0, 0.078, 0.022, 0.012, dark)                     # arms out along the crossbar
        for side in (-1, 1):                                            # straw poking out of the cuffs
            V, F = octa(0.013, 0.011, 0.011); m.add(V + [side * 0.088, 0.149, 0], F, rgb('#ecc95e'))
        V, F = octa(0.016, 0.012, 0.016); m.add(V + [0, 0.083, 0], F, rgb('#ecc95e'))        # and out of the hem
        V, F = octa(0.022, 0.025, 0.022); m.add(V + [0, 0.19, 0], F, vary(self.rng, rgb('#e6d3a2'), 8, 0.05))   # sacking head
        V, F = prism(0.038, 0.005, 8, 0.205); m.add(V, F, rgb('#5a3b22'))                    # hat brim
        V, F = prism(0.02, 0.03, 8, 0.209, 0.012); m.add(V, F, vary(self.rng, rgb('#6a4628'), 32, 0.05))
        V = place(m.V, [x, self.y(x, z) - 0.004, z], [1.5, 1.5, 1.5], turn)
        self.build(V, m.F, m.C)

    def haybale(self, x, z, turn):
        V, F = prism(0.028, 0.055, 8)
        V = np.stack([V[:, 1] - 0.0275, V[:, 0] + 0.026, V[:, 2]], -1)
        V = place(V, [x, self.y(x, z), z], [1, 1, 1], turn)
        C = vary(self.rng, rgb('#e6bb4a'), len(F), 0.06); C[2::4] = rgb('#d4a43a'); C[3::4] = rgb('#d4a43a')
        self.build(V, outward(V, F), C)

    def bricks(self, x, z, turn):
        for layer in range(3):
            for k in range(3 - layer):
                off = (k - (2 - layer) / 2) * 0.034
                c, s_ = math.cos(turn), math.sin(turn)
                self.box((x + off * c, z + off * s_), (0.016, 0.014, 0.01), ['#b4472c', '#c4552f', '#a83f27'][(k + layer) % 3], turn=turn, y=self.y(x, z) + layer * 0.014)

    def rock(self, at, size, seed, colour, snow=None, sink=0.15, turn=0.0, peak=0.0):
        V, F = blender_rock(seed, 4, 0.55, 0.9, 0.07, peak=peak)
        V = place(V, [at[0], 0, at[1]], size, turn)
        V[:, 1] += self.y(*at) - size[1] * sink
        m = Mesh().add(V, F, np.zeros(3))
        nrm, cen = m.normals()
        C = vary(self.rng, rgb(colour), len(F), 0.07)
        if snow is not None:
            cap = (nrm[:, 1] > 0.2) & (cen[:, 1] > snow * V[:, 1].max())
            C[cap] = vary(self.rng, rgb('#f4f7fa'), int(cap.sum()), 0.03)
        self.ground.add(V, F, C)

    def data(self):
        d = {'ground': self.ground.data(), 'props': self.props, 'pad': round(self.y(0.0, 0.0), 4),
             'rim': [round(float(v), 4) for v in self.rim.ravel()], 'tall': bool(self.solid or self.ground.V[:, 1].max() > 0.1)}
        G = np.linspace(-0.94, 0.94, 25); X, Z = np.meshgrid(G, G)       # the ground's heights, for things that walk on it
        d['hg'] = [int(round(v * 1000)) for v in self.height(X, Z).ravel()]
        if len(self.lava.F): d['lava'] = self.lava.data()
        if self.spots: d['spots'] = [[round(x, 4), round(self.y(x, z), 4), round(z, 4)] for x, z in self.spots]
        if self.trees: d['trees'] = [[round(x, 4), round(self.y(x, z), 4), round(z, 4)] for x, z in self.trees]
        if self.vent: d['vent'] = self.vent
        return d


# ------------------------------------------------------------------ the tiles
def fields(seed):
    """Grain: rows of ripe wheat on red-brown soil, in three blocks that run different ways, a path in."""
    n = Noise(seed)
    h = lambda x, z: 0.004 + 0.012 * frame(x, z) * (0.5 + 0.5 * n(x * 2.5, z * 2.5))
    t = Tile(seed, 9, h, lambda cen, nrm, rng: shade_by(cen, nrm, rng, '#dcab3e', 0.07))
    rng = t.rng
    a0 = rng.random() * 6.283
    track = a0 + 0.5
    sa = a0 + 1.0; sc = (math.cos(sa) * 0.54, math.sin(sa) * 0.54)
    t.scarecrow(*sc, turn=rng.random() * 3, shirt=['#c8392b', '#3f6fb5'][(seed // 12) % 2])
    bales = [(math.cos(a) * 0.62, math.sin(a) * 0.62) for a in (track + 0.18, track - 0.2)]
    for (x, z), k in zip(bales, (0.4, 1.9)): t.haybale(x, z, k)
    clear = [sc] + bales
    for blk in range(3):
        lo = a0 + blk * 2.094; ang = lo + 1.047 + (0 if blk % 2 else 1.571)
        dx, dz = math.cos(ang), math.sin(ang); px, pz = -dz, dx
        for i in range(-27, 28):
            for j in range(-36, 37):
                x = dx * j * 0.03 + px * i * 0.04 + (rng.random() - 0.5) * 0.01
                z = dz * j * 0.03 + pz * i * 0.04 + (rng.random() - 0.5) * 0.01
                r = math.hypot(x, z); a = (math.atan2(z, x) - lo) % 6.283
                if not (0.09 < a < 2.0) or r < 0.36 or hexd(x, z) > 0.9: continue
                if np.min(np.hypot(CORNERS[:, 0] - x, CORNERS[:, 1] - z)) < 0.2: continue
                if abs(((math.atan2(z, x) - track + 3.1416) % 6.283) - 3.1416) * r < 0.03: continue
                if any(math.hypot(x - a, z - b) < (0.1 if (a, b) == sc else 0.045) for a, b in clear): continue
                if rng.random() < 0.025:
                    t.prop('flower', x, z, 1.3, '#e23b2e')                     # a poppy
                    continue
                t.prop('wheat', x, z, 0.9 + rng.random() * 0.4, ['#ffffff', '#fff0c8', '#ffe6a8'][blk])
    return t


def pasture(seed):
    """A bright meadow: gentle hummocks, a pond, bushes, flowers in every colour, sheep."""
    n = Noise(seed)
    rng0 = np.random.default_rng(seed + 1)
    pa = rng0.random() * 6.283; pc = (math.cos(pa) * 0.6, math.sin(pa) * 0.6)
    pond = lambda x, z: np.hypot(np.asarray(x) - pc[0], np.asarray(z) - pc[1]) < 0.13
    h = lambda x, z: np.where(pond(x, z), 0.006, 0.005 + 0.04 * frame(x, z) * (0.5 + 0.5 * n(x * 3, z * 3)))

    def col(cen, nrm, rng):
        C = shade_by(cen, nrm, rng, '#7cc24e', 0.07)
        w = pond(cen[:, 0], cen[:, 2])
        C[w] = vary(rng, rgb('#5fb6dc'), int(w.sum()), 0.04)
        return C
    t = Tile(seed, 10, h, col)
    rng = t.rng
    fa = round((pa + math.pi) / (math.pi / 3)) * math.pi / 3          # the side across from the pond
    posts = [(math.cos(fa + d) * 0.64, math.sin(fa + d) * 0.64) for d in np.linspace(-0.42, 0.42, 7)]
    t.fence(posts)
    near_fence = lambda x, z: min(math.hypot(x - a, z - b) for a, b in posts) < 0.09
    # the shed: inside the fence's arc, facing the middle of the tile
    sa = fa + (0.75 if rng.random() < 0.5 else -0.75); sx, sz = math.cos(sa) * 0.52, math.sin(sa) * 0.52
    if math.hypot(sx - pc[0], sz - pc[1]) < 0.3: sa = 2 * fa - sa; sx, sz = math.cos(sa) * 0.52, math.sin(sa) * 0.52
    t.shed(sx, sz, math.atan2(sx, -sz))
    away = lambda x, z: math.hypot(x - pc[0], z - pc[1]) > 0.17 and not near_fence(x, z) and math.hypot(x - sx, z - sz) > 0.17
    for x, z in scatter(rng, 7, away, gap=0.12): t.prop('bush', x, z, 0.8 + rng.random() * 0.6, ['#8fd060', '#6fb848', '#a4d86a'][int(rng.integers(0, 3))])
    for x, z in scatter(rng, 70, away, rmin=0.3): t.prop('tuft', x, z, 0.8 + rng.random() * 0.5, ['#5ea23a', '#4f9632'][int(rng.integers(0, 2))])
    colours = ['#ffffff', '#ffd23a', '#ff7eb6', '#b48cf0', '#ff5a3c']
    for k in range(6):                                     # flowers grow in little patches
        cx, cz = scatter(rng, 1, away)[0]; c = colours[k % len(colours)]
        for _ in range(7):
            x, z = cx + rng.normal(0, 0.035), cz + rng.normal(0, 0.035)
            if hexd(x, z) < 0.88 and math.hypot(x, z) > 0.3: t.prop('flower', x, z, 0.9 + rng.random() * 0.4, c)
    for k in range(3): t.prop(f'stone{k}', *scatter(rng, 1, away)[0], 0.8, '#b9b4aa')
    # where sheep graze: they wander up to 0.09 from here, so well clear of the shed and the pond
    t.spots = scatter(rng, 8, lambda x, z: away(x, z) and math.hypot(x, z) < 0.7 and math.hypot(x - sx, z - sz) > 0.27, rmin=0.4, gap=0.14)
    return t


def forest(seed):
    """Forest floor in deep green with mossy patches; the trees come from trees.js. Toadstools, stumps, a log."""
    n = Noise(seed)
    h = lambda x, z: 0.005 + 0.025 * frame(x, z) * (0.5 + 0.5 * n(x * 3.5, z * 3.5))

    def col(cen, nrm, rng):
        C = shade_by(cen, nrm, rng, '#3f8a32', 0.08)
        earth = n(cen[:, 0] * 4 + 9, cen[:, 2] * 4) > 0.35
        C[earth] = vary(rng, rgb('#6b5a34'), int(earth.sum()), 0.06)
        return C
    t = Tile(seed, 10, h, col)
    rng = t.rng
    t.trees = scatter(rng, 30, lambda x, z: True, rmin=0.33, rmax=0.85, gap=0.09)
    free = lambda x, z: all(math.hypot(x - a, z - b) > 0.06 for a, b in t.trees)
    for x, z in scatter(rng, 7, free, gap=0.05): t.prop('mushroom', x, z, 0.8 + rng.random() * 0.5)
    for x, z in scatter(rng, 3, free, gap=0.2): t.prop('stump', x, z, 0.9 + rng.random() * 0.3)
    x, z = scatter(rng, 1, free)[0]; t.prop('log', x, z, 1.0)
    for x, z in scatter(rng, 40, free): t.prop('tuft', x, z, 0.9, '#3f8a2e')
    for k in range(3):
        for x, z in scatter(rng, 2, free): t.prop(f'stone{k}', x, z, 0.7 + rng.random() * 0.5, '#9a9c92')
    return t


def hills(seed):
    """Brick country: big terraced mounds of orange clay, as if dug in steps, and piles of bricks."""
    n = Noise(seed)
    rng0 = np.random.default_rng(seed + 5)
    k0 = int(rng0.integers(0, 6))
    humps = [(math.cos(a) * 0.52, math.sin(a) * 0.52, hh) for a, hh in
             [((k0 + j) * math.pi / 3 + rng0.normal(0, 0.12), 0.25 + rng0.random() * 0.05 - 0.05 * j) for j in (0, 2)]]
    step = 0.042

    def h(x, z):
        v = 0.006 + 0.014 * (0.5 + 0.5 * n(x * 3, z * 3))
        for hx, hz, hh in humps:
            d = np.hypot(x - hx, z - hz) * (1 + 0.12 * n(x * 4 + hx * 9, z * 4))
            v = np.maximum(v, hh * np.clip(1 - (d / 0.3) ** 1.6, 0, 1))
        s_ = v / step; fl = np.floor(s_)
        v = (fl + smooth(0.62, 1.0, s_ - fl)) * step           # steps: flat benches, steep risers
        return 0.004 + v * frame(x, z) ** 0.6

    def col(cen, nrm, rng):
        lvl = np.floor(cen[:, 1] / step + 0.02).astype(int)
        C = np.where((lvl % 2 == 0)[:, None], rgb('#d8662e')[None], rgb('#e47c3c')[None]) * vary(rng, np.ones(3), len(cen), 0.05)
        riser = nrm[:, 1] < 0.85
        C[riser] = vary(rng, rgb('#b4512a'), int(riser.sum()), 0.06)
        return C
    t = Tile(seed, 16, h, col)
    rng = t.rng
    for k in range(3):
        for x, z in scatter(rng, 3, lambda x, z: True): t.prop(f'stone{k}', x, z, 0.6 + rng.random() * 0.5, '#c96f45')
    for x, z in scatter(rng, 10, lambda x, z: True): t.prop('tuft', x, z, 0.9, '#7a9a3a')
    flat = lambda x, z: all(math.hypot(x - a, z - b) > 0.33 for a, b, _ in humps)
    piles = scatter(rng, 2, flat, rmin=0.4, rmax=0.7, gap=0.2)
    for x, z in piles: t.bricks(x, z, rng.random() * 3)
    t.spots = scatter(rng, 3, lambda x, z: flat(x, z) and all(math.hypot(x - a, z - b) > 0.14 for a, b in piles), rmin=0.4, rmax=0.72, gap=0.2)
    return t


def mountains(seed):
    """Big grey peaks of faceted rock with snow on their heads, boulders round their feet."""
    n = Noise(seed)
    h = lambda x, z: 0.005 + 0.03 * frame(x, z) * (0.5 + 0.5 * n(x * 3, z * 3))
    t = Tile(seed, 10, h, lambda cen, nrm, rng: shade_by(cen, nrm, rng, '#8e9297', 0.07))
    rng = t.rng
    k0 = int(rng.integers(0, 6))
    for j, (dk, r, size) in enumerate([(0, 0.5, [0.34, 0.85, 0.31]), (1, 0.53, [0.28, 0.66, 0.26]), (-1, 0.55, [0.23, 0.5, 0.21])]):
        a = (k0 + dk) * math.pi / 3 + rng.normal(0, 0.08)
        t.rock((math.cos(a) * r, math.sin(a) * r), size, seed * 10 + j, '#8f949b', snow=0.74, sink=0.12, turn=rng.random() * 6, peak=0.62)
    for j in range(3):                                     # lower rocks in front
        a = (k0 + 3 + (j - 1) * 1.1) * math.pi / 3; r = 0.6
        t.rock((math.cos(a) * r, math.sin(a) * r), [0.07, 0.09, 0.06], seed * 10 + 20 + j, '#8f9399', sink=0.2, turn=rng.random() * 6)
    for k in range(3):
        for x, z in scatter(rng, 4, lambda x, z: True): t.prop(f'stone{k}', x, z, 0.6 + rng.random() * 0.6, '#a8abb0')
    for x, z in scatter(rng, 4, lambda x, z: True): t.prop('flower', x, z, 1.0, '#b48cf0')     # alpine flowers
    return t


def volcano(seed):
    """A cone of black rock with a crater; lava fills it and runs down in faceted streams."""
    rng0 = np.random.default_rng(seed + 9)
    a0 = rng0.random() * 6.283
    vx, vz = math.cos(a0) * 0.5, math.sin(a0) * 0.5
    R, H, RC = 0.46, 0.46, 0.09
    n = Noise(seed)
    h = lambda x, z: 0.005 + 0.02 * frame(x, z) * (0.5 + 0.5 * n(x * 3, z * 3))
    t = Tile(seed, 10, h, lambda cen, nrm, rng: shade_by(cen, nrm, rng, '#3d3a3a', 0.08))
    rng = t.rng
    # the cone, ring by ring, every vertex nudged
    seg = 14
    rings = [(0.0, H - 0.1), (RC * 0.9, H - 0.08), (RC, H), (RC * 1.6, H - 0.05), (0.2, H * 0.62), (0.3, H * 0.36), (0.4, H * 0.14), (R, -0.02)]
    V = []
    for k, (r, y) in enumerate(rings):
        for s in range(seg):
            a = 2 * math.pi * (s + 0.5 * (k % 2)) / seg
            rr = r * (1 + (rng.random() - 0.5) * 0.18)
            V.append([vx + math.cos(a) * rr, y + (rng.random() - 0.5) * 0.03 * (r > 0), vz + math.sin(a) * rr])
    V = np.array(V)
    V[:, 1] = np.maximum(V[:, 1] * frame(V[:, 0], V[:, 2]) ** 0.5, t.height(V[:, 0], V[:, 2]) - 0.01)
    F = []
    for k in range(len(rings) - 1):
        for s in range(seg):
            a, b = k * seg + s, k * seg + (s + 1) % seg
            c, d = (k + 1) * seg + (s + (k % 2)) % seg, (k + 1) * seg + (s + 1 + (k % 2)) % seg
            F += [[a, c, b], [b, c, d]]
    F = np.array(F)
    nrm = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    F[nrm[:, 1] < 0] = F[nrm[:, 1] < 0][:, [0, 2, 1]]
    cen = (V[F[:, 0]] + V[F[:, 1]] + V[F[:, 2]]) / 3
    ring = F.min(1) // seg
    ang = (np.arctan2(cen[:, 2] - vz, cen[:, 0] - vx) - a0) % 6.283
    hot = ring < 2                                        # the lava lake in the crater
    for fa in (3.14 + 0.9, 3.14 - 0.9, 0.0):              # streams down the sides and the outer slope
        hot |= (np.abs(((ang - fa + 3.1416) % 6.283) - 3.1416) < 0.22) & (ring >= 2) & (ring <= 5) & (rng.random(len(F)) < 0.85)
    C = vary(rng, rgb('#2e2b2b'), len(F), 0.1)
    rim = ((ring == 2) | (ring == 3)) & ~hot
    C[rim] = vary(rng, rgb('#5a3e36'), int(rim.sum()), 0.08)
    t.ground.add(V, F[~hot], C[~hot])
    t.lava.add(V + [0, 0.002, 0], F[hot], vary(rng, rgb('#ff7a1a'), int(hot.sum()), 0.12))
    t.vent = [round(vx, 4), round(H - 0.08, 4), round(vz, 4)]
    b = a0 + 2.6                                          # a smaller dark peak, and black boulders
    t.rock((math.cos(b) * 0.6, math.sin(b) * 0.6), [0.12, 0.2, 0.1], seed + 3, '#4a4545', turn=1.0)
    for k in range(3):
        for x, z in scatter(rng, 4, lambda x, z: math.hypot(x - vx, z - vz) > R): t.prop(f'stone{k}', x, z, 0.6 + rng.random() * 0.6, '#5a5454')
    return t


def desert(seed):
    """Sand dunes with sharp crests, red sandstone stacks, cacti."""
    n = Noise(seed)
    wd = np.random.default_rng(seed + 3).random() * 6.283

    def h(x, z):
        u = x * math.cos(wd) + z * math.sin(wd) + 0.08 * n(x * 2, z * 2)
        p = (u / 0.34) % 1.0
        dune = np.where(p < 0.75, p / 0.75, (1 - p) / 0.25)
        return 0.005 + 0.04 * frame(x, z) * dune * (0.6 + 0.4 * n(x * 2 + 5, z * 2))

    def col(cen, nrm, rng):
        C = vary(rng, rgb('#ecd08c'), len(cen), 0.05)
        lee = nrm[:, 0] * math.cos(wd) + nrm[:, 2] * math.sin(wd) > 0.15      # the steep slip faces, a shade deeper
        C[lee] *= 0.9
        return C
    t = Tile(seed, 12, h, col)
    rng = t.rng
    b = wd + 1.8
    t.rock((math.cos(b) * 0.6, math.sin(b) * 0.6), [0.12, 0.16, 0.1], seed + 1, '#c9714a', turn=0.5)
    t.rock((math.cos(b + 0.4) * 0.66, math.sin(b + 0.4) * 0.66), [0.07, 0.09, 0.06], seed + 2, '#d68558', turn=1.5)
    for k in range(3):
        for x, z in scatter(rng, 3, lambda x, z: True): t.prop(f'stone{k}', x, z, 0.6 + rng.random() * 0.5, '#d89a6a')
    for x, z in scatter(rng, 10, lambda x, z: True): t.prop('tuft', x, z, 0.9, '#b5a55a')
    for x, z in scatter(rng, 2, lambda x, z: True, gap=0.3): t.prop('stump', x, z, 0.9, '#a08a6a')   # bleached old trunks
    t.spots = scatter(rng, 5, lambda x, z: math.hypot(x - math.cos(b) * 0.6, z - math.sin(b) * 0.6) > 0.2, rmin=0.4, rmax=0.75, gap=0.16)
    return t


TILES = {'fields_a': lambda: fields(11), 'fields_b': lambda: fields(23), 'pasture_a': lambda: pasture(5), 'pasture_b': lambda: pasture(17),
         'forest_a': lambda: forest(7), 'forest_b': lambda: forest(29), 'hills_a': lambda: hills(3), 'hills_b': lambda: hills(13),
         'mountains_a': lambda: mountains(4), 'mountains_b': lambda: mountains(19), 'volcano_a': lambda: volcano(8), 'volcano_b': lambda: volcano(31),
         'desert_a': lambda: desert(9), 'desert_b': lambda: desert(27)}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out = {}
    for name, make in TILES.items():
        t = make(); out[name] = t.data()
        print(name, len(t.ground.F) + len(t.lava.F), 'ground tris,', {k: len(v) for k, v in t.props.items()}, flush=True)
    P = {k: m.data() for k, m in props().items()}
    for k, m in P.items(): print('prop', k, len(m['i']) // 3, 'tris')
    js = ('// Land tiles for Hexhold, modelled low-poly in Blender by tools/tiles.py: do not edit by hand.\n'
          '// A mesh is {p: positions, i: triangles, c: a colour per triangle}. See tools/tiles.py for the rest.\n'
          'const TILE_MODELS = ' + json.dumps(out, separators=(',', ':')) + ';\n'
          'const PROP_MODELS = ' + json.dumps(P, separators=(',', ':')) + ';\n')
    open(os.path.join(ROOT, 'tiles.js'), 'w').write(js)
    print('tiles.js', len(js), 'bytes')


main()

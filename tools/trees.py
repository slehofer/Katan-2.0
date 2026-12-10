# Hexhold trees, modelled low-poly in Blender.
#
#   Blender -b -P tools/trees.py
#
# Spruces (stacked faceted cones), tall northern pines, broad-leaved trees (crowns of icospheres
# knocked about by Blender's Displace modifier and cut to big facets by its Decimate modifier) and
# palms with flat fronds, a few of each. Every tree is a trunk and a crown; each vertex carries a
# shade (darker low down and inside), which the game multiplies by the leaf colour of the season.
# Writes trees.js: TREE_MODELS[kind] = [{trunk: {p, i, c}, leaf: {p, i, c}}, ...] in three.js axes
# (x, y up, z), board units, the trunk's foot at the origin.

import json, math, os
import numpy as np
import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Geo:
    def __init__(self): self.V = []; self.F = []

    def add(self, V, F):
        o = len(self.V); self.V += [list(map(float, v)) for v in V]; self.F += [[int(a) + o, int(b) + o, int(c) + o] for a, b, c in F]


def cone(g, y0, h, r, seg, rng, top=0.0, jit=0.12, twist=0.0):
    """A faceted cone (or, with top, a frustum): its ring nudged about, a bottom underneath."""
    V = []
    for k in range(seg):
        a = twist + 2 * math.pi * k / seg
        rr = r * (1 + (rng.random() - 0.5) * 2 * jit)
        V.append([math.cos(a) * rr, y0 + (rng.random() - 0.5) * h * 0.08, math.sin(a) * rr])
    if top:
        for k in range(seg):
            a = twist + 2 * math.pi * k / seg
            V.append([math.cos(a) * top, y0 + h, math.sin(a) * top])
    else:
        V.append([(rng.random() - 0.5) * r * 0.15, y0 + h, (rng.random() - 0.5) * r * 0.15])
    V.append([0, y0, 0])
    b = len(V) - 1; F = []
    for k in range(seg):
        k1 = (k + 1) % seg
        if top: F += [[k, seg + k, k1], [k1, seg + k, seg + k1]]
        else: F.append([k, seg, k1])
        F.append([b, k, k1])
    if top:
        c = len(V); V.append([0, y0 + h, 0])
        F += [[c, seg + (k + 1) % seg, seg + k] for k in range(seg)]
    g.add(V, F)


def facet_ball(seed, sub=2, ratio=0.3, strength=0.35):
    """A Blender icosphere, displaced and decimated to big facets. Unit size, game axes."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1.0)
    ob = bpy.context.active_object
    r = np.random.default_rng(seed); ob.location = tuple(r.random(3) * 40 - 20)
    tex = bpy.data.textures.new(f'leaf{seed}', 'CLOUDS'); tex.noise_scale = 0.9
    d = ob.modifiers.new('d', 'DISPLACE'); d.texture = tex; d.strength = strength; d.texture_coords = 'GLOBAL'
    dec = ob.modifiers.new('x', 'DECIMATE'); dec.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh()
    V = np.array([[v.co.x, v.co.z, -v.co.y] for v in me.vertices]); F = []
    for p in me.polygons:
        vs = list(p.vertices)
        for k in range(1, len(vs) - 1): F.append([vs[0], vs[k], vs[k + 1]])
    ev.to_mesh_clear(); bpy.data.objects.remove(ob)
    V -= (V.max(0) + V.min(0)) / 2; V /= np.abs(V).max()
    F = np.array(F)
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    flip = (np.cross(b - a, c - a) * ((a + b + c) / 3)).sum(1) < 0     # every face outwards
    F[flip] = F[flip][:, [0, 2, 1]]
    return V, F


def spruce(rng, tall=1.0, slim=1.0, tiers=3):
    trunk, leaf = Geo(), Geo()
    cone(trunk, 0, 0.07, 0.018, 5, rng, top=0.014, jit=0.05)
    H = 0.3 * tall; y = 0.045
    for t in range(tiers):
        f = t / tiers
        h = H * (0.52 - 0.1 * f)
        cone(leaf, y, h, (0.105 - 0.075 * f) * slim, 7, rng, twist=rng.random() * 6)
        y += h * 0.5
    return trunk, leaf


def broadleaf(rng, seed):
    trunk, leaf = Geo(), Geo()
    H = 0.12 + rng.random() * 0.03
    cone(trunk, 0, H + 0.03, 0.02, 5, rng, top=0.012, jit=0.05)
    blobs = [((0, H + 0.07, 0), 0.085)]
    for k in range(int(rng.integers(1, 3))):
        a = rng.random() * 6.28
        blobs.append(((math.cos(a) * 0.06, H + 0.035 + rng.random() * 0.04, math.sin(a) * 0.06), 0.055 + rng.random() * 0.015))
    for k, (c, r) in enumerate(blobs):
        V, F = facet_ball(seed * 10 + k, 2, 0.28, 0.3)
        leaf.add(V * [r, r * 0.9, r] + c, F)
    return trunk, leaf


def palm(rng):
    trunk, leaf = Geo(), Geo()
    lean = 0.25 + rng.random() * 0.2
    y = 0.0; x = 0.0
    for k in range(5):                               # a ringed trunk: leaning frustums
        g = Geo(); cone(g, 0, 0.056, 0.017 - k * 0.002, 5, rng, top=0.014 - k * 0.002, jit=0.04)
        V = np.array(g.V); V[:, 0] += V[:, 1] * math.tan(lean) + x; V[:, 1] += y
        trunk.add(V, g.F); x += 0.056 * math.tan(lean); y += 0.052
    top = np.array([x, y, 0])
    for f in range(7):                               # fronds: bent flat leaves with a fold down the middle
        a = 2 * math.pi * f / 7 + rng.normal(0, 0.15); L = 0.14 + rng.random() * 0.03
        d = np.array([math.cos(a), 0, math.sin(a)]); s = np.array([-math.sin(a), 0, math.cos(a)])
        mid = top + d * L * 0.45 + [0, 0.03, 0]; tip = top + d * L + [0, -0.035, 0]
        V = [top, mid - s * 0.03 + [0, -0.01, 0], mid, mid + s * 0.03 + [0, -0.01, 0], tip]
        leaf.add(V, [[0, 2, 1], [0, 3, 2], [1, 2, 4], [2, 3, 4]])
    for k in range(3):                               # coconuts
        g = Geo(); cone(g, -0.01, 0.016, 0.01, 4, rng, top=0.006)
        a = k * 2.1; leaf.add(np.array(g.V) + top + [math.cos(a) * 0.014, -0.012, math.sin(a) * 0.014], g.F)
    return trunk, leaf


def shade(g, inside=True):
    """A shade per vertex: a little darker low down and towards the middle of the crown."""
    V = np.asarray(g.V); y = V[:, 1]
    s = 0.72 + 0.28 * (y - y.min()) / (np.ptp(y) + 1e-9)
    if inside:
        r = np.hypot(V[:, 0] - V[:, 0].mean(), V[:, 2] - V[:, 2].mean())
        s *= 0.85 + 0.15 * np.clip(r / (r.max() + 1e-9) * 1.4, 0, 1)
    return [int(round(v * 255)) for v in np.clip(s, 0, 1)]


def export(g, inside=True):
    return {'p': [round(v, 4) for v in np.asarray(g.V).ravel().tolist()], 'i': np.asarray(g.F, int).ravel().tolist(), 'c': shade(g, inside)}


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = np.random.default_rng(5)
    kinds = {'spruce': [lambda i: spruce(rng, 1.0 + rng.random() * 0.2, 1.0) for _ in range(3)],
             'pine': [lambda i: spruce(rng, 1.4 + rng.random() * 0.2, 0.7, 4) for _ in range(3)],
             'broad': [lambda i: broadleaf(rng, i) for _ in range(3)],
             'palm': [lambda i: palm(rng) for _ in range(3)]}
    out = {}
    for kind, makers in kinds.items():
        out[kind] = []
        for i, make in enumerate(makers):
            trunk, leaf = make(i + 1)
            out[kind].append({'trunk': export(trunk, False), 'leaf': export(leaf, kind != 'palm')})
            print(kind, len(trunk.F) + len(leaf.F), 'tris')
    js = ('// Trees for Hexhold, modelled low-poly in Blender by tools/trees.py: do not edit by hand.\n'
          '// p: positions (x, y, z), i: triangles, c: a shade per vertex (0-255).\n'
          'const TREE_MODELS = ' + json.dumps(out, separators=(',', ':')) + ';\n')
    open(os.path.join(ROOT, 'trees.js'), 'w').write(js)
    print('trees.js', len(js), 'bytes')


main()

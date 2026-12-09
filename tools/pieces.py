# Hexhold board pieces, built in Blender.
#
#   Blender -b -P tools/pieces.py -- [--render]
#
# Builds the road, village, town and bandit, then writes
#   pieces.js            the meshes as plain data that board3d.js reads (no loader needed)
#   models/<piece>.glb   the same models for other tools
#   models/preview*.png  renders (with --render)
#
# Sizes are in board units, written in three.js axes (x right, y up, z towards the viewer),
# before PIECE_SCALE in board3d.js. Materials are named by slot (body, roof, trim, dark, shade):
# the game paints body/roof/trim in the player's colour, so the colours here are only for previews.

import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDER = '--render' in sys.argv

COLORS = {'body': '#c8402f', 'roof': '#8c2d21', 'trim': '#641f17', 'dark': '#2b2724', 'shade': '#141110'}


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb(COLORS[name])
    b.inputs['Roughness'].default_value = 0.55
    return m


# three.js axes -> Blender axes
def tb(x, y, z): return Vector((x, -z, y))


class Piece:
    def __init__(self, name):
        self.name = name
        self.coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(self.coll)
        self.objs = []

    def add(self, bm, mat, bevel=0.0, smooth=False, segs=1):
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me); bm.free()
        me.materials.append(material(mat))
        ob = bpy.data.objects.new(self.name + '_' + mat, me)
        self.coll.objects.link(ob)
        if smooth:
            for p in me.polygons: p.use_smooth = True
        if bevel:
            md = ob.modifiers.new('bevel', 'BEVEL')
            md.width = bevel; md.segments = segs; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(50)
            md.harden_normals = False
        self.objs.append(ob)
        return ob

    # a box: size and centre in three.js axes, optional turn about three's x / y axes
    def box(self, size, at, mat, bevel=0.0, rx=0.0, ry=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        sx, sy, sz = size
        M = Matrix.Translation(tb(*at)) @ Matrix.Rotation(ry, 4, 'Z') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Diagonal((sx, sz, sy, 1))
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        return self.add(bm, mat, bevel)

    # a prism from a 2D outline in three's z/y plane (a gable), extruded along x
    def gable(self, width, depth, height, at, mat):
        bm = bmesh.new()
        x0, y0, z0 = at
        pts = [(-depth / 2, 0), (depth / 2, 0), (0, height)]
        vs = []
        for x in (-width / 2, width / 2):
            vs.append([bm.verts.new(tb(x0 + x, y0 + y, z0 + z)) for z, y in pts])
        bm.faces.new(vs[0][::-1]); bm.faces.new(vs[1])
        for i in range(3):
            j = (i + 1) % 3
            bm.faces.new([vs[0][i], vs[0][j], vs[1][j], vs[1][i]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add(bm, mat)

    def cyl(self, r1, r2, h, at, mat, n=8, rot=0.0, bevel=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r1, radius2=r2, depth=h)
        M = Matrix.Translation(tb(*at)) @ Matrix.Rotation(rot, 4, 'Z')
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        return self.add(bm, mat, bevel)

    # a solid of revolution from (radius, height) points, three's y up
    def lathe(self, pts, mat, n=24, at=(0, 0, 0)):
        bm = bmesh.new()
        rings = []
        for k in range(n):
            a = 2 * math.pi * k / n
            rings.append([bm.verts.new(tb(at[0] + r * math.cos(a), at[1] + y, at[2] + r * math.sin(a))) if r > 1e-6 else None for r, y in pts])
        tips = {i: bm.verts.new(tb(at[0], at[1] + y, at[2])) for i, (r, y) in enumerate(pts) if r <= 1e-6}
        for k in range(n):
            A, B = rings[k], rings[(k + 1) % n]
            for i in range(len(pts) - 1):
                a0, a1, b0, b1 = A[i], A[i + 1], B[i], B[i + 1]
                if a0 is None: bm.faces.new([tips[i], b1, a1])
                elif a1 is None: bm.faces.new([a0, b0, tips[i + 1]])
                else: bm.faces.new([a0, b0, b1, a1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add(bm, mat, smooth=True)

    def sphere(self, r, at, mat, scale=(1, 1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=r)
        sx, sy, sz = scale
        bmesh.ops.transform(bm, matrix=Matrix.Translation(tb(*at)) @ Matrix.Diagonal((sx, sz, sy, 1)), verts=bm.verts)
        return self.add(bm, mat, smooth=True)


def roof(p, length, half, rise, wall_top, at_x, mat='roof', thick=0.018):
    """Two roof slabs meeting at a ridge along x; `half` is the eave reach from the centre."""
    ang = math.atan2(rise, half)
    slope = math.hypot(half, rise)
    for s in (1, -1):
        cz = s * half / 2 + s * math.sin(ang) * thick / 2
        cy = wall_top + rise / 2 + math.cos(ang) * thick / 2
        p.box((length, thick, slope + 0.006), (at_x, cy, cz), mat, bevel=0.003, rx=s * ang)
    # ridge cap
    p.box((length + 0.004, 0.014, 0.022), (at_x, wall_top + rise + thick * 0.75, 0), 'trim', bevel=0.003)


# ------------------------------------------------------------------ the pieces
def village():
    p = Piece('village')
    p.box((0.19, 0.026, 0.17), (0, 0.013, 0), 'trim', bevel=0.004)                    # stone footing
    p.box((0.17, 0.11, 0.15), (0, 0.081, 0), 'body', bevel=0.003)                       # walls
    top = 0.136
    p.gable(0.168, 0.15, 0.07, (0, top, 0), 'body')                                    # gable ends
    roof(p, 0.205, 0.092, 0.077, top, 0)
    p.box((0.034, 0.088, 0.034), (0.05, 0.192, 0.035), 'trim', bevel=0.003)            # chimney
    p.box((0.044, 0.012, 0.044), (0.05, 0.236, 0.035), 'trim', bevel=0.002)
    p.box((0.042, 0.066, 0.01), (0, 0.059, 0.076), 'trim', bevel=0.003)                # door
    for x in (-0.055, 0.055):                                                          # windows
        p.box((0.032, 0.032, 0.008), (x, 0.092, 0.075), 'roof', bevel=0.002)
        p.box((0.04, 0.007, 0.014), (x, 0.073, 0.079), 'trim')                         # sills
    for z in (-0.03, 0.03):
        p.box((0.008, 0.03, 0.026), (0.086, 0.094, z), 'roof', bevel=0.002)
    p.box((0.008, 0.03, 0.03), (-0.086, 0.094, 0), 'roof', bevel=0.002)
    return p


def town():
    p = Piece('town')
    p.box((0.42, 0.026, 0.2), (0.0, 0.013, 0), 'trim', bevel=0.004)                    # footing
    # the hall
    p.box((0.26, 0.11, 0.16), (-0.05, 0.081, 0), 'body', bevel=0.003)
    top = 0.136
    p.gable(0.258, 0.16, 0.075, (-0.05, top, 0), 'body')
    roof(p, 0.29, 0.097, 0.082, top, -0.055)
    p.box((0.034, 0.09, 0.034), (-0.13, 0.205, 0.04), 'trim', bevel=0.003)             # chimney
    p.box((0.044, 0.012, 0.044), (-0.13, 0.25, 0.04), 'trim', bevel=0.002)
    p.box((0.05, 0.075, 0.01), (-0.07, 0.063, 0.081), 'trim', bevel=0.003)             # double door
    for x in (-0.15, 0.01):
        p.box((0.03, 0.036, 0.008), (x, 0.095, 0.08), 'roof', bevel=0.002)
    for x in (-0.15, -0.07, 0.01):
        p.box((0.03, 0.036, 0.008), (x, 0.095, -0.08), 'roof', bevel=0.002)
    # the tower
    tx = 0.13
    p.box((0.13, 0.31, 0.13), (tx, 0.18, 0), 'body', bevel=0.003)
    p.box((0.152, 0.03, 0.152), (tx, 0.338, 0), 'trim', bevel=0.004)                   # parapet
    for dx in (-0.058, 0.058):                                                         # merlons
        for dz in (-0.058, 0.058):
            p.box((0.034, 0.03, 0.034), (tx + dx, 0.368, dz), 'trim', bevel=0.003)
    p.cyl(0.098, 0.0, 0.17, (tx, 0.438, 0), 'roof', n=4, rot=math.pi / 4)               # spire
    p.cyl(0.004, 0.004, 0.1, (tx, 0.57, 0), 'trim', n=6)                                # flag pole
    p.box((0.06, 0.034, 0.005), (tx + 0.032, 0.6, 0), 'body')                           # flag
    p.cyl(0.009, 0.009, 0.01, (tx, 0.623, 0), 'trim', n=8)
    for z in (-0.066, 0.066):                                                          # tower windows
        p.box((0.026, 0.05, 0.006), (tx, 0.25, z), 'roof', bevel=0.002)
        p.box((0.026, 0.036, 0.006), (tx, 0.14, z), 'roof', bevel=0.002)
    p.box((0.006, 0.05, 0.026), (tx + 0.066, 0.25, 0), 'roof', bevel=0.002)
    return p


def road():
    p = Piece('road')
    p.box((0.6, 0.032, 0.14), (0, 0.016, 0), 'trim', bevel=0.006)                      # bed
    n, gap = 5, 0.01                                                                   # paving slabs
    w = (0.58 - gap * (n - 1)) / n
    for i in range(n):
        x = -0.29 + w / 2 + i * (w + gap)
        p.box((w, 0.05, 0.118), (x, 0.058, 0), 'body', bevel=0.008)
    return p


def bandit():
    p = Piece('bandit')
    cloak = [(0, 0), (0.125, 0), (0.128, 0.018), (0.112, 0.04), (0.098, 0.1), (0.086, 0.2),
             (0.078, 0.27), (0.092, 0.31), (0.098, 0.335), (0.07, 0.36), (0, 0.365)]
    p.lathe(cloak, 'dark', n=28)
    p.lathe([(0, 0.12), (0.096, 0.12), (0.1, 0.135), (0.094, 0.15), (0, 0.15)], 'shade', n=28)   # belt
    hood = [(0, 0.35), (0.07, 0.355), (0.082, 0.39), (0.08, 0.44), (0.066, 0.48), (0.04, 0.505), (0.012, 0.52), (0, 0.523)]
    p.lathe(hood, 'dark', n=24)
    p.sphere(0.05, (0, 0.425, 0.064), 'shade', scale=(1, 1.1, 0.5))                     # face in shadow
    for x in (-0.018, 0.018):                                                           # glowing eyes
        p.sphere(0.009, (x, 0.432, 0.087), 'eye', scale=(1.3, 0.75, 0.6))
    return p


COLORS['eye'] = '#ffcf6a'

# ------------------------------------------------------------------ export
def evaluated_parts(p):
    deps = bpy.context.evaluated_depsgraph_get()
    parts = []
    for ob in p.objs:
        ev = ob.evaluated_get(deps)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        mat = ob.material_slots[0].material.name
        smooth = any(poly.use_smooth for poly in me.polygons)
        remap, pos, idx = {}, [], []
        for tri in me.loop_triangles:
            for vi in tri.vertices:
                if vi not in remap:
                    v = me.vertices[vi].co
                    remap[vi] = len(remap)
                    pos += [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]   # back to three's axes
                idx.append(remap[vi])
        parts.append({'m': mat, 's': 1 if smooth else 0, 'p': pos, 'i': idx})
        ev.to_mesh_clear()
    # merge parts that share a material and shading
    merged = {}
    for pt in parts:
        k = (pt['m'], pt['s'])
        if k not in merged: merged[k] = {'m': pt['m'], 's': pt['s'], 'p': [], 'i': []}
        g = merged[k]; off = len(g['p']) // 3
        g['p'] += pt['p']; g['i'] += [i + off for i in pt['i']]
    return list(merged.values())


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pieces = [road(), village(), town(), bandit()]

    data, tris = {}, {}
    for p in pieces:
        data[p.name] = evaluated_parts(p)
        tris[p.name] = sum(len(pt['i']) // 3 for pt in data[p.name])
    js = ('// Board piece models for Hexhold, made in Blender by tools/pieces.py: do not edit by hand.\n'
          '// Each piece is a list of parts: m = material slot, s = smooth shading, p = positions, i = triangles.\n'
          'const PIECE_MODELS = ' + json.dumps(data, separators=(',', ':')) + ';\n')
    with open(os.path.join(ROOT, 'pieces.js'), 'w') as f: f.write(js)
    print('triangles:', tris, 'pieces.js bytes:', len(js))

    os.makedirs(os.path.join(ROOT, 'models'), exist_ok=True)
    for p in pieces:
        bpy.ops.object.select_all(action='DESELECT')
        for ob in p.objs: ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'models', p.name + '.glb'), use_selection=True,
                                  export_apply=True, export_yup=True)

    if RENDER: render(pieces)


def render(pieces):
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: sc.render.engine = eng; break
        except TypeError: pass
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = 1400, 700
    sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
    world = bpy.data.worlds.new('w'); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.35, 0.3, 0.26, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6

    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5; sun.data.color = (1, 0.86, 0.68); sun.data.angle = math.radians(6)
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
    sc.collection.objects.link(sun)

    # the pieces in a row on a tile-coloured plinth, at their in-game scale
    scale = {'road': 1, 'village': 1.6, 'town': 1.55, 'bandit': 1.25}
    xs = {'road': -0.95, 'village': -0.35, 'town': 0.25, 'bandit': 0.85}
    for p in pieces:
        for ob in p.objs:
            ob.matrix_world = Matrix.Translation((xs[p.name], 0, 0)) @ Matrix.Rotation(0.5 if p.name != 'bandit' else -0.3, 4, 'Z') @ Matrix.Scale(scale[p.name], 4)
    ground = bpy.data.meshes.new('ground')
    bm = bmesh.new(); bmesh.ops.create_grid(bm, size=4, x_segments=1, y_segments=1); bm.to_mesh(ground); bm.free()
    gm = bpy.data.materials.new('ground'); gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = srgb('#7e9a4c')
    ground.materials.append(gm)
    g = bpy.data.objects.new('ground', ground); sc.collection.objects.link(g)

    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 50
    sc.collection.objects.link(cam); sc.camera = cam
    cam.location = (0, -3.6, 1.9)
    cam.rotation_euler = (Vector((0, 0, 0.28)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(ROOT, 'models', 'preview.png')
    bpy.ops.render.render(write_still=True)


main()

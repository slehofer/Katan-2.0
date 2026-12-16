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
# before PIECE_SCALE in board3d.js. Materials are named by slot. The game paints body, roof, trim,
# accent and wall from the player's colour (wall is cream plaster with a hint of it); wood, stone,
# door, window, flower and leaf keep their own colours, as do the Bandit's dark, shade and eye.
# The colours here are only for previews.
#
# The village and town are low-poly like the tiles: crisp facets, a roof in the player's colour,
# timber-framed plaster walls on a stone footing, lit windows with flower boxes.

import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDER = '--render' in sys.argv

COLORS = {'body': '#c8402f', 'roof': '#c8402f', 'trim': '#641f17', 'accent': '#8c2d21', 'wall': '#efd9c6', 'dark': '#2b2724', 'shade': '#141110',
          'wood': '#5e3f26', 'stone': '#a7a196', 'door': '#7a4a28', 'window': '#ffd77a', 'flower': '#e2493b', 'leaf': '#4f8f34'}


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


def roof(p, length, half, rise, wall_top, at_x, mat='roof', thick=0.018, ridge='trim', bevel=0.003):
    """Two roof slabs meeting at a ridge along x; `half` is the eave reach from the centre."""
    ang = math.atan2(rise, half)
    slope = math.hypot(half, rise)
    for s in (1, -1):
        cz = s * half / 2 + s * math.sin(ang) * thick / 2
        cy = wall_top + rise / 2 + math.cos(ang) * thick / 2
        p.box((length, thick, slope + 0.006), (at_x, cy, cz), mat, bevel=bevel, rx=s * ang)
    # ridge cap
    p.box((length + 0.004, 0.014, 0.022), (at_x, wall_top + rise + thick * 0.75, 0), ridge, bevel=bevel)


def window(p, x, y, z, face='z', w=0.03, h=0.032, box=True):
    """A lit window with a wooden frame and, under it, a flower box (on a +z / -z / +x / -x face)."""
    s = 1 if face[0] != '-' else -1
    if face[-1] == 'z':
        p.box((w + 0.012, h + 0.012, 0.006), (x, y, z + s * 0.002), 'wood')
        p.box((w, h, 0.006), (x, y, z + s * 0.005), 'window')
        p.box((0.005, h, 0.007), (x, y, z + s * 0.006), 'wood')                         # the cross bar
        if box:
            p.box((w + 0.014, 0.012, 0.016), (x, y - h / 2 - 0.01, z + s * 0.008), 'wood')
            for k in range(3):
                p.box((0.01, 0.01, 0.01), (x - 0.013 + k * 0.013, y - h / 2 - 0.001, z + s * 0.009), 'flower' if k != 1 else 'leaf')
    else:
        p.box((0.006, h + 0.012, w + 0.012), (x + s * 0.002, y, z), 'wood')
        p.box((0.006, h, w), (x + s * 0.005, y, z), 'window')
        p.box((0.007, h, 0.005), (x + s * 0.006, y, z), 'wood')


def frame_posts(p, cx, cz, sx, sz, y0, h):
    """Dark timber at the corners of a wall block and a beam along its top."""
    for dx in (-1, 1):
        for dz in (-1, 1):
            p.box((0.014, h, 0.014), (cx + dx * (sx / 2 - 0.004), y0 + h / 2, cz + dz * (sz / 2 - 0.004)), 'wood')
    p.box((sx + 0.006, 0.012, sz + 0.006), (cx, y0 + h - 0.006, cz), 'wood')


# ------------------------------------------------------------------ the pieces
def village():
    """A cottage: stone footing, timber-framed plaster walls, a steep roof in the player's colour
    with deep eaves, a stone chimney, a door with a step, lit windows with flower boxes."""
    p = Piece('village')
    p.box((0.2, 0.026, 0.172), (0, 0.013, 0), 'stone', bevel=0.004)                   # stone footing
    y0, h, W, D = 0.026, 0.104, 0.168, 0.138
    p.box((W, h, D), (0, y0 + h / 2, 0), 'wall')                                       # plaster walls
    frame_posts(p, 0, 0, W, D, y0, h)
    top = y0 + h
    p.gable(W - 0.004, D, 0.09, (0, top, 0), 'wall')                                    # gable ends
    for x in (-W / 2 + 0.001, W / 2 - 0.001):                                           # timber in the gables
        p.box((0.006, 0.07, 0.012), (x, top + 0.035, 0), 'wood')
    roof(p, 0.222, 0.096, 0.1, top, 0, thick=0.026, ridge='accent', bevel=0.0)
    p.box((0.036, 0.11, 0.036), (0.05, 0.2, -0.036), 'stone')                         # chimney
    p.box((0.046, 0.014, 0.046), (0.05, 0.259, -0.036), 'stone')
    p.box((0.04, 0.066, 0.008), (-0.028, y0 + 0.033, D / 2 + 0.003), 'door')          # door, frame, step
    p.box((0.05, 0.008, 0.01), (-0.028, y0 + 0.07, D / 2 + 0.004), 'wood')
    p.box((0.052, 0.01, 0.026), (-0.028, 0.005, D / 2 + 0.012), 'stone')
    window(p, 0.04, y0 + 0.062, D / 2, 'z')
    window(p, 0.0, y0 + 0.062, -D / 2, '-z')
    window(p, W / 2, y0 + 0.062, 0, 'x', box=False)
    window(p, -W / 2, y0 + 0.062, 0, '-x', box=False)
    return p


def town():
    """A little town: a two-storey timber-framed hall (the upper floor jutting out over a stone
    ground floor) beside a round stone tower with a cone roof and the player's flag."""
    p = Piece('town')
    p.box((0.42, 0.028, 0.2), (0.0, 0.014, 0), 'stone', bevel=0.004)                  # footing
    hx, y0 = -0.06, 0.028
    p.box((0.22, 0.074, 0.15), (hx, y0 + 0.037, 0), 'stone')                          # ground floor, stone
    up, h2, W, D = y0 + 0.074, 0.08, 0.236, 0.166
    p.box((W, h2, D), (hx, up + h2 / 2, 0), 'wall')                                    # upper floor, jutting out
    frame_posts(p, hx, 0, W, D, up, h2)
    p.box((W + 0.006, 0.012, D + 0.006), (hx, up + 0.006, 0), 'wood')                 # the beam it rests on
    for x in (hx - 0.06, hx + 0.06):                                                   # braces in the front wall
        p.box((0.01, 0.06, 0.008), (x, up + h2 / 2, D / 2 + 0.002), 'wood', rx=0, ry=0)
    top = up + h2
    p.gable(W - 0.004, D, 0.105, (hx, top, 0), 'wall')
    roof(p, 0.27, 0.112, 0.115, top, hx, thick=0.028, ridge='accent', bevel=0.0)
    p.box((0.036, 0.12, 0.036), (hx - 0.075, 0.29, -0.045), 'stone')                  # chimney
    p.box((0.046, 0.014, 0.046), (hx - 0.075, 0.354, -0.045), 'stone')
    p.box((0.05, 0.064, 0.008), (hx - 0.04, y0 + 0.032, 0.079), 'door')               # a wide door, with its step
    p.box((0.06, 0.008, 0.01), (hx - 0.04, y0 + 0.068, 0.08), 'wood')
    p.box((0.064, 0.01, 0.024), (hx - 0.04, 0.005, 0.094), 'stone')
    window(p, hx + 0.03, y0 + 0.04, 0.075, 'z', box=False)
    for x in (hx - 0.06, hx + 0.03):
        window(p, x, up + 0.042, D / 2, 'z')
        window(p, x, up + 0.042, -D / 2, '-z')
    window(p, hx - W / 2, up + 0.042, 0, '-x', box=False)
    # the round tower
    tx = 0.12
    p.cyl(0.07, 0.064, 0.3, (tx, 0.028 + 0.15, 0), 'stone', n=8)
    p.cyl(0.08, 0.08, 0.026, (tx, 0.328 + 0.013, 0), 'stone', n=8)                   # a ledge under the roof
    p.cyl(0.098, 0.0, 0.18, (tx, 0.354 + 0.09, 0), 'roof', n=8, rot=math.pi / 8)       # cone roof
    p.cyl(0.004, 0.004, 0.08, (tx, 0.57, 0), 'wood', n=6)                              # flag pole
    p.box((0.056, 0.034, 0.005), (tx + 0.03, 0.592, 0), 'accent')                       # flag
    for y in (0.13, 0.25):                                                             # tower windows
        p.box((0.022, 0.04, 0.008), (tx, y, 0.066), 'wood')
        p.box((0.016, 0.034, 0.008), (tx, y, 0.069), 'window')
    p.box((0.008, 0.04, 0.022), (tx + 0.066, 0.25, 0), 'wood')
    p.box((0.008, 0.034, 0.016), (tx + 0.069, 0.25, 0), 'window')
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

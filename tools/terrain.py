# Hexhold terrain textures, made with Blender's Python (numpy).
#
#   Blender -b -P tools/terrain.py
#
# Writes textures/terrain_*.webp and terrain.js (the same images as data URIs, read by board3d.js,
# so index.html still works opened straight from disk). Every texture tiles and covers one board
# unit (a tile is about 1.9 units across). Each has a colour map and a normal map; lava has a
# colour map only (it glows), and the sea a normal map only (its colour comes from the theme).

import base64, os
import numpy as np
import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'textures')
S = 512


# ------------------------------------------------------------------ helpers
def vnoise(py, px, seed, octaves=1, gain=0.5, h=S, w=S):
    """Value noise that tiles: py x px lattice cells over the image, wrapping at the edges."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w)); amp = 1.0; tot = 0.0
    for o in range(octaves):
        cy, cx = py * 2 ** o, px * 2 ** o
        g = r.random((cy, cx))
        y = np.arange(h) / h * cy; x = np.arange(w) / w * cx
        y0 = np.floor(y).astype(int); x0 = np.floor(x).astype(int)
        fy = y - y0; fx = x - x0
        sy = fy * fy * (3 - 2 * fy); sx = fx * fx * (3 - 2 * fx)
        y1 = (y0 + 1) % cy; x1 = (x0 + 1) % cx
        y0 %= cy; x0 %= cx
        a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]; c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
        top = a + (b - a) * sx[None, :]; bot = c + (d - c) * sx[None, :]
        out += amp * (top + (bot - top) * sy[:, None]); tot += amp; amp *= gain
    return out / tot


def ridged(py, px, seed, octaves=4):
    """Sharp creases where value noise crosses its middle: cracks, ridges."""
    n = vnoise(py, px, seed, octaves)
    return 1 - np.abs(n * 2 - 1)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def mix(a, b, t):
    t = np.asarray(t)
    return a + (b - a) * (t[..., None] if t.ndim else t)


def blur(a, n=1):
    for _ in range(n):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a


def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength   # rows go down; three's v goes up
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


YY, XX = np.mgrid[0:S, 0:S]


def dots(col, height, n, rmin, rmax, colours, seed, mask=None, lift=0.6, soft=True):
    """Small round spots (flowers, pebbles, grains), wrapping round the edges."""
    r = np.random.default_rng(seed)
    placed = 0
    while placed < n:
        x, y = r.random() * S, r.random() * S
        if mask is not None and r.random() > mask[int(y) % S, int(x) % S]:
            continue
        placed += 1
        rad = rmin + r.random() * (rmax - rmin)
        c = rgb(colours[r.integers(len(colours))]) * (0.9 + 0.2 * r.random())
        R = int(np.ceil(rad)) + 1
        ys = (np.arange(int(y) - R, int(y) + R + 1)) % S
        xs = (np.arange(int(x) - R, int(x) + R + 1)) % S
        dy = np.arange(int(y) - R, int(y) + R + 1)[:, None] + 0.5 - y
        dx = np.arange(int(x) - R, int(x) + R + 1)[None, :] + 0.5 - x
        d = np.sqrt(dx * dx + dy * dy) / rad
        a = np.clip(1.5 - d * 1.5, 0, 1) if soft else (d < 1).astype(float)
        sub = col[np.ix_(ys, xs)]
        col[np.ix_(ys, xs)] = sub + (c - sub) * a[..., None]
        height[np.ix_(ys, xs)] += a * lift * (1 - d.clip(0, 1) ** 2)


# ------------------------------------------------------------------ the terrains
def grass():
    """A meadow: tufty grass in several greens, drier patches, clover and wildflowers."""
    big = vnoise(3, 3, 1, 3); mid = vnoise(12, 12, 2, 3); fine = vnoise(96, 96, 3, 2)
    blades = vnoise(256, 64, 4, 1) * 0.5 + vnoise(64, 256, 5, 1) * 0.5
    col = mix(rgb('#3f7a26'), rgb('#7fb847'), np.clip(big * 0.55 + mid * 0.45 + (fine - .5) * .5, 0, 1))
    col = mix(col, rgb('#a8b452'), smooth(0.62, 0.8, vnoise(5, 5, 6, 3)) * 0.55)              # sun-dried patches
    col = mix(col, rgb('#2f5e1f'), smooth(0.6, 0.78, vnoise(20, 20, 7, 2)) * 0.45)             # clover clumps
    col *= (0.82 + 0.36 * blades)[..., None]
    h = mid * 0.6 + fine * 0.9 + blades * 1.2
    flowers = smooth(0.45, 0.75, vnoise(6, 6, 8, 2))                                          # they grow in drifts
    dots(col, h, 520, 1.6, 3.0, ['#f6f3ea', '#f6f3ea', '#f3d23a', '#c28ee0', '#f39ac0'], 9, mask=flowers, lift=1.2)
    return col, h, 2.2


def forest_floor():
    """Under the trees: moss, fallen leaves and needles, a little bare earth."""
    big = vnoise(4, 4, 11, 3); fine = vnoise(80, 80, 12, 2)
    col = mix(rgb('#2c4d22'), rgb('#4e7232'), np.clip(big * 0.7 + fine * 0.3, 0, 1))
    litter = smooth(0.5, 0.7, vnoise(10, 10, 13, 3))
    col = mix(col, rgb('#5b4429'), litter * 0.75)
    col = mix(col, rgb('#3a2c1e'), smooth(0.74, 0.88, vnoise(7, 7, 14, 3)) * 0.4)
    h = big * 0.5 + fine * 1.2
    dots(col, h, 1400, 0.8, 1.8, ['#6b4f2c', '#7d5a30', '#4f3a22', '#8a6a35'], 15, mask=litter * .8 + .2, lift=0.5)
    dots(col, h, 500, 1.2, 2.6, ['#3e6b2b', '#4f7d33'], 16, lift=1.0)                         # moss cushions
    return col, h, 2.0


def wheat():
    """Ripe wheat seen from above: dense stalks in rows, heads catching the light."""
    rows = 0.5 + 0.5 * np.sin(YY / S * 2 * np.pi * 22 + vnoise(4, 4, 21, 2) * 3)
    stalks = vnoise(160, 24, 22, 2)
    heads = vnoise(140, 140, 23, 1)
    col = mix(rgb('#b9862c'), rgb('#e8c562'), np.clip(stalks * 0.6 + heads * 0.5 - 0.05, 0, 1))
    col = mix(col, rgb('#c99a3a'), smooth(0.55, 0.8, vnoise(3, 3, 24, 3)) * 0.4)
    col *= (0.84 + 0.2 * rows)[..., None]
    h = rows * 0.8 + stalks * 1.2 + heads * 0.8
    return col, h, 2.4


def sprouts():
    """A young crop: green rows on brown soil."""
    wob = vnoise(2, 6, 31, 2) * 2.5
    rows = 0.5 + 0.5 * np.cos(YY / S * 2 * np.pi * 16 + wob)
    leaf = smooth(0.35, 0.75, rows * 0.75 + vnoise(90, 90, 32, 2) * 0.45)
    soil = mix(rgb('#5a3d26'), rgb('#7a5534'), vnoise(40, 40, 33, 3))
    col = mix(soil, mix(rgb('#4c8a2c'), rgb('#86c04a'), vnoise(60, 60, 34, 2)), leaf)
    h = rows * 0.9 + leaf * 0.8
    return col, h, 2.4


def ploughed():
    """Freshly ploughed earth: deep furrows and clods."""
    wob = vnoise(2, 5, 41, 2) * 2
    fur = 0.5 + 0.5 * np.cos(YY / S * 2 * np.pi * 20 + wob)
    clods = vnoise(70, 70, 42, 3)
    col = mix(rgb('#3e2a19'), rgb('#7b5636'), np.clip(fur * 0.65 + clods * 0.45 - 0.1, 0, 1))
    col = mix(col, rgb('#8f6e4a'), smooth(0.7, 0.9, vnoise(9, 9, 43, 2)) * 0.35)              # dry crust
    h = fur * 1.6 + clods * 0.8
    dots(col, h, 260, 0.8, 1.6, ['#8c8070', '#6f665a'], 44, lift=0.8)                         # stones turned up
    return col, h, 2.8


def clay():
    """The brick hills: red-brown clay, worn paths, tufts of grass and stones."""
    big = vnoise(4, 4, 51, 3); fine = vnoise(70, 70, 52, 3)
    col = mix(rgb('#8f4628'), rgb('#c9774a'), np.clip(big * 0.6 + fine * 0.5 - 0.05, 0, 1))
    strata = 0.5 + 0.5 * np.sin(YY / S * 2 * np.pi * 7 + big * 6)
    col *= (0.9 + 0.14 * strata)[..., None]
    tufts = smooth(0.58, 0.75, vnoise(9, 9, 53, 3))
    col = mix(col, mix(rgb('#5e7a30'), rgb('#7d943c'), fine), tufts * 0.85)
    h = big * 0.6 + fine * 1.0 + strata * 0.4 + tufts * 0.6
    dots(col, h, 320, 1.0, 2.4, ['#9a8f84', '#7d746b', '#b0a596'], 54, lift=1.2)
    return col, h, 2.0


def rock(dark=False):
    """Mountain rock: layered stone, cracks, scree and lichen. dark: volcanic basalt with ash."""
    big = vnoise(3, 3, 61, 4); mid = vnoise(14, 14, 62, 4)
    cracks = smooth(0.93, 0.99, ridged(10, 10, 63, 3)) * 0.8 + smooth(0.9, 0.98, ridged(24, 24, 68, 2)) * 0.4
    strata = 0.5 + 0.5 * np.sin(YY / S * 2 * np.pi * 11 + big * 7 + mid * 2) * (0.6 + 0.4 * vnoise(40, 6, 69, 2))
    if not dark:
        col = mix(rgb('#5f5c58'), rgb('#9c9891'), np.clip(big * 0.5 + mid * 0.5 + (strata - .5) * .3, 0, 1))
        col = mix(col, rgb('#7d7356'), smooth(0.66, 0.82, vnoise(18, 18, 64, 2)) * 0.5)        # lichen
    else:
        col = mix(rgb('#25211f'), rgb('#4b4541'), np.clip(big * 0.5 + mid * 0.5 + (strata - .5) * .25, 0, 1))
        col = mix(col, rgb('#5a3526'), smooth(0.6, 0.8, vnoise(6, 6, 65, 3)) * 0.6)            # rusty oxidised rock
        col = mix(col, rgb('#7a746d'), smooth(0.62, 0.85, vnoise(11, 11, 66, 3)) * 0.45)       # ash drifts
    col = mix(col, rgb('#3a3633') if not dark else rgb('#141110'), np.clip(cracks, 0, 1) * 0.6)
    h = big * 0.8 + mid * 1.0 + strata * 0.35 - cracks * 1.2
    dots(col, h, 380, 0.8, 2.2, ['#8a8680', '#6c6864', '#a29e96'] if not dark else ['#3a3532', '#55504b', '#2a2624'], 67, lift=1.0)
    return col, h, 2.6


def sand():
    """Desert sand: wind ripples and grains."""
    warp = vnoise(3, 3, 71, 3) * 5
    rip = 0.5 + 0.5 * np.sin(YY / S * 2 * np.pi * 26 + warp + XX / S * 2 * np.pi * 2)
    col = mix(rgb('#cfae72'), rgb('#ecd8a6'), np.clip(vnoise(5, 5, 72, 3) * 0.6 + rip * 0.35, 0, 1))
    col *= (0.93 + 0.07 * vnoise(150, 150, 73, 1))[..., None]
    h = rip * 1.0 + vnoise(150, 150, 74, 1) * 0.3
    return col, h, 2.0


def lava():
    """Molten rock under a cracked dark crust: the bright parts glow."""
    cells = ridged(6, 6, 81, 3)
    hot = smooth(0.72, 0.97, cells) * (0.6 + 0.6 * vnoise(4, 4, 82, 2))
    crust = mix(rgb('#1c1210'), rgb('#3a2219'), vnoise(30, 30, 83, 2))
    glow = mix(rgb('#d2380c'), rgb('#ffd35a'), smooth(0.5, 1.0, hot))
    return np.clip(mix(crust, glow, np.clip(hot * 1.3, 0, 1)), 0, 1)


def sea():
    """Ripples on the water: only a normal map; the sea's colour comes from the island theme."""
    h = vnoise(6, 9, 91, 3) * 1.0 + vnoise(16, 11, 92, 2) * 0.6 + vnoise(28, 40, 93, 2) * 0.3
    return blur(h, 1)


# ------------------------------------------------------------------ writing
def save(name, arr, colour=True, quality=82):
    h, w = arr.shape[:2]
    if arr.ndim == 2: arr = np.repeat(arr[..., None], 3, -1)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    px = np.concatenate([np.clip(arr, 0, 1), np.ones((h, w, 1))], -1)
    img.pixels.foreach_set(np.ascontiguousarray(px[::-1]).astype(np.float32).ravel())   # Blender's rows go up
    path = os.path.join(OUT, name + '.webp')
    sc = bpy.context.scene
    st = sc.render.image_settings
    st.file_format = 'WEBP'; st.quality = quality; st.color_mode = 'RGB'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    img.save_render(path, scene=sc)
    return path


def main():
    os.makedirs(OUT, exist_ok=True)
    files = {}
    for name, make in [('grass', grass), ('forest', forest_floor), ('wheat', wheat), ('sprouts', sprouts),
                       ('ploughed', ploughed), ('clay', clay), ('rock', rock), ('basalt', lambda: rock(True)), ('sand', sand)]:
        col, h, strength = make()
        files[name] = save('terrain_' + name, col)
        files[name + 'N'] = save('terrain_' + name + '_n', normal_map(blur(h, 1), strength), colour=False, quality=80)
    files['lava'] = save('terrain_lava', lava())
    files['seaN'] = save('terrain_sea_n', normal_map(sea(), 3.0), colour=False, quality=80)
    parts = []
    for k, p in files.items():
        parts.append(f"  {k}: 'data:image/webp;base64,{base64.b64encode(open(p, 'rb').read()).decode()}'")
        print(k, os.path.getsize(p))
    js = ('// Terrain textures for Hexhold, made in Blender by tools/terrain.py: do not edit by hand.\n'
          '// Each tiles and covers one board unit; <name>N is its normal map.\n'
          'const TERRAIN_TEXTURES = {\n' + ',\n'.join(parts) + '\n};\n')
    open(os.path.join(ROOT, 'terrain.js'), 'w').write(js)
    print('terrain.js bytes:', len(js))


main()

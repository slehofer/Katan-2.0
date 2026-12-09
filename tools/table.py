# Hexhold table textures, made with Blender's Python (numpy).
#
#   Blender -b -P tools/table.py
#
# Writes
#   textures/wood.webp, wood_normal.webp, wood_rough.webp   tileable varnished planks (12 board units square)
#   textures/stains.webp                                    a lived-in overlay (32 units square, centred on the board)
#   textures.js                                             the same images as data URIs, read by board3d.js
#
# The images are embedded in textures.js so index.html still works opened straight from disk.

import base64, json, math, os
import numpy as np
import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'textures')
WOOD_PX, WOOD_UNITS, PLANKS = 2048, 12.0, 4
MAP_PX = 1024                       # normal and roughness maps
STAIN_PX, STAIN_UNITS = 2048, 32.0
rng = np.random.default_rng(7)


# ------------------------------------------------------------------ noise
def vnoise(h, w, py, px, seed, octaves=1, gain=0.5):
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


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def hexrgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def blur(a, n=1):
    for _ in range(n):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a


# ------------------------------------------------------------------ the planks
def wood():
    S = WOOD_PX
    v = (np.arange(S) + 0.5) / S                       # rows: across the planks
    u = (np.arange(S) + 0.5) / S                       # columns: along the planks
    U, V = np.meshgrid(u, v)
    ph = S // PLANKS
    plank = np.minimum((V * PLANKS).astype(int), PLANKS - 1)
    loc = V * PLANKS - plank                            # 0..1 across each plank

    light, dark = hexrgb('#8c5a31'), hexrgb('#4a2912')
    col = np.zeros((S, S, 3)); height = np.zeros((S, S)); rough = np.full((S, S), 0.42)

    warp_big = vnoise(S, S, PLANKS, 5, 11, octaves=2)   # gentle meander of the grain, mostly along the boards
    warp_fine = vnoise(S, S, 48, 16, 12, octaves=2)
    fibres = vnoise(S, S, 600, 6, 13, octaves=2)        # long thin streaks along the boards
    pores = vnoise(S, S, 900, 24, 14, octaves=1)
    grime = vnoise(S, S, 3, 3, 15, octaves=4)
    figure = vnoise(S, S, 6, 2, 16, octaves=2)          # broad light/dark figure in each board

    rings = np.zeros((S, S)); tint = np.zeros((S, S)); knotdark = np.zeros((S, S))
    for p in range(PLANKS):
        m = plank == p
        r = np.random.default_rng(100 + p)
        # flat-sawn "cathedral" grain: rings around a centre line that wanders along the board
        c = 0.5 + 0.2 * np.sin(2 * np.pi * (U * r.integers(1, 3) + r.random())) + 0.1 * (warp_big - 0.5)
        d = np.abs(loc - c)
        arch = 0.16 * (0.5 + 0.5 * np.cos(2 * np.pi * (U * r.integers(1, 3) + r.random())))
        rr = np.sqrt(d * d + arch * arch) * r.uniform(16, 22) + 0.25 * warp_fine + 1.0 * warp_big + r.random() * 10
        # knots: rings bend round them, dark heart
        if r.random() < 0.6:
            kx, ky = r.random(), r.uniform(0.3, 0.7)
            du = (U - kx + 0.5) % 1 - 0.5
            dist = np.sqrt((du * WOOD_UNITS / 0.5) ** 2 + ((loc - ky) * WOOD_UNITS / PLANKS / 0.22) ** 2)
            rr = rr + 2.5 * np.exp(-dist * dist * 0.6) + 0.8 * np.exp(-dist * 0.8) * np.sin(dist * 6)
            knotdark = np.where(m, np.maximum(knotdark, np.exp(-dist * dist * 2.2)), knotdark)
        rings = np.where(m, rr, rings)
        tint = np.where(m, r.uniform(-0.09, 0.09), tint)

    t = rings % 1.0
    late = smooth(0.68, 0.93, t) * (1 - smooth(0.95, 1.0, t))      # dark latewood band in each ring
    tone = 0.42 * late + 0.3 * (fibres - 0.5) + 0.35 * (figure - 0.5) + 0.25 * (grime - 0.5)
    tone = np.clip(0.38 + tone - tint, 0, 1)
    col = light[None, None] * (1 - tone[..., None]) + dark[None, None] * tone[..., None]
    col *= (1 - 0.55 * knotdark)[..., None]
    col *= (1 - 0.18 * smooth(0.6, 0.9, pores))[..., None]           # open pores
    height += -0.25 * smooth(0.6, 0.9, pores) - 0.08 * late

    # seams between boards: a dark gap with slightly rounded edges
    seam_px = np.minimum(loc, 1 - loc) * ph
    gap = 1 - smooth(1.0, 3.5, seam_px)
    edge = 1 - smooth(3.5, 14, seam_px)
    col *= (1 - 0.8 * gap)[..., None]; col *= (1 - 0.12 * edge)[..., None]
    height += -3.0 * gap - 0.8 * edge
    rough = np.maximum(rough, 0.85 * gap)

    # one butt joint per board, with two nails beside it
    for p in range(PLANKS):
        r = np.random.default_rng(200 + p)
        jx = r.random()
        m = plank == p
        du_px = np.abs(((U - jx + 0.5) % 1 - 0.5) * S)
        j = np.where(m, 1 - smooth(0.8, 2.5, du_px), 0)
        col *= (1 - 0.75 * j)[..., None]; height += -2.5 * j; rough = np.maximum(rough, 0.8 * j)
        for side in (-1, 1):
            for yy in (0.25, 0.75):
                nx, ny = (jx + side * 9 / S) % 1, (p + yy) / PLANKS
                dn = np.sqrt((((U - nx + 0.5) % 1 - 0.5) * S) ** 2 + ((V - ny) * S) ** 2)
                nail = 1 - smooth(2.5, 4.5, dn)
                col = col * (1 - 0.6 * nail[..., None]) + hexrgb('#2a2522') * 0.6 * nail[..., None]
                rough = np.where(nail > 0.5, 0.35, rough); height += 0.4 * nail

    # varnish: glossier along the grain, duller where it's worn
    wear = vnoise(S, S, 4, 4, 17, octaves=4)
    rough += 0.22 * smooth(0.5, 0.8, wear) + 0.06 * (fibres - 0.5) + 0.05 * late
    col *= (1 + 0.07 * smooth(0.5, 0.8, wear))[..., None]
    return np.clip(col, 0, 1), height, np.clip(rough, 0.25, 0.95)


def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength   # rows go down; three's v goes up
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def down(a, f):
    if f == 1: return a
    s = a.shape
    return a.reshape(s[0] // f, f, s[1] // f, f, *s[2:]).mean(axis=(1, 3))


# ------------------------------------------------------------------ the lived-in overlay
def stains():
    S = STAIN_PX
    k = S / STAIN_UNITS                                 # pixels per board unit
    xs = (np.arange(S) + 0.5) / k - STAIN_UNITS / 2     # world x
    zs = (np.arange(S) + 0.5) / k - STAIN_UNITS / 2     # world z (rows go towards the viewer)
    X, Z = np.meshgrid(xs, zs)
    R = np.hypot(X, Z)
    rgb = np.zeros((S, S, 3)); a = np.zeros((S, S))
    n_low = vnoise(S, S, 24, 24, 31, octaves=3)
    n_hi = vnoise(S, S, 160, 160, 32, octaves=2)

    def paint(colour, alpha):
        nonlocal rgb, a
        alpha = np.clip(alpha, 0, 1)
        out = alpha + a * (1 - alpha)
        rgb = (hexrgb(colour) * alpha[..., None] + rgb * (a * (1 - alpha))[..., None]) / np.maximum(out, 1e-6)[..., None]
        a = out

    def angle_noise(th, seed, n=6):
        r = np.random.default_rng(seed); s = np.zeros_like(th)
        for i in range(1, n + 1): s += r.normal() / i * np.cos(i * th + r.random() * 6.28)
        return s / 1.5

    def mug_ring(cx, cz, rad, seed, strength=1.0, partial=False, colour='#2c1507'):
        r = np.random.default_rng(seed)
        dx, dz = X - cx, Z - cz
        d = np.hypot(dx, dz); th = np.arctan2(dz, dx)
        rr = rad * (1 + 0.025 * angle_noise(th, seed))
        w = 0.065 * (1 + 0.4 * angle_noise(th, seed + 1))
        edge = np.exp(-((d - rr) / np.maximum(w, 0.01)) ** 2)
        fade = np.clip(0.7 + 0.5 * angle_noise(th, seed + 2), 0, 1)        # the ring breaks up
        if partial: fade *= smooth(-0.2, 0.4, np.cos(th - r.random() * 6.28))
        inner = smooth(rr + 0.02, rr - 0.08, d) * (0.28 + 0.12 * (n_hi - 0.5))
        tide = np.exp(-((d - rr * 0.8) / 0.035) ** 2) * 0.2 * fade           # a fainter inner tide line
        paint(colour, (0.95 * edge * fade + inner + tide) * strength)
        for _ in range(r.integers(2, 6)):                                   # splash drops
            ang = r.random() * 6.28; dist = rad + r.uniform(0.1, 0.6)
            sx, sz, sr = cx + np.cos(ang) * dist, cz + np.sin(ang) * dist, r.uniform(0.02, 0.07)
            dd = np.hypot(X - sx, Z - sz)
            paint(colour, (smooth(sr, sr * 0.5, dd) * 0.25 + np.exp(-((dd - sr) / 0.012) ** 2) * 0.4) * strength)

    # coffee: a double ring where the mug was put down twice, a single one, and a faint old one
    mug_ring(-9.4, 2.6, 0.72, 41); mug_ring(-8.85, 3.15, 0.72, 42, 0.7, partial=True)
    mug_ring(9.6, -2.2, 0.7, 43)
    mug_ring(3.6, 8.7, 0.74, 44, 0.5)
    # a hazy whitish water ring from a cold glass
    d = np.hypot(X - 8.6, Z - 5.6); th = np.arctan2(Z - 5.6, X - 8.6)
    rr = 0.62 * (1 + 0.03 * angle_noise(th, 51))
    paint('#efe6d8', np.exp(-((d - rr) / 0.07) ** 2) * 0.28 * np.clip(0.6 + angle_noise(th, 52), 0, 1) + smooth(rr, rr - 0.1, d) * 0.06)
    # a tea blot with a darker rim
    d = np.hypot(X + 7.2, Z - 7.6) * (1 + 0.25 * (n_low - 0.5) * 2)
    paint('#6b3a16', smooth(0.55, 0.45, d) * 0.22 + np.exp(-((d - 0.52) / 0.03) ** 2) * 0.35)
    # more evenings of coffee, some of them long ago
    mug_ring(-3.2, -9.6, 0.72, 45, 0.85)
    mug_ring(8.3, -6.6, 0.7, 46, 0.65, partial=True)
    mug_ring(-10.1, -3.3, 0.73, 47, 0.5)
    mug_ring(10.5, 3.1, 0.71, 48, 0.35)
    mug_ring(-1.4, 10.2, 0.72, 49, 0.6, partial=True)
    # a red-wine glass ring, smaller and darker, with a drip that ran down the glass
    mug_ring(-6.1, 8.5, 0.5, 53, 0.9, colour='#3e0c16')
    d = np.hypot(X + 5.45, Z - 8.95)
    paint('#3e0c16', smooth(0.13, 0.08, d * (1 + 0.3 * (n_hi - 0.5))) * 0.45)
    # a trail of coffee drops from a mug carried to the board
    r = np.random.default_rng(61)
    for i in range(9):
        f = i / 8
        cx, cz = 9.6 + (8.3 - 9.6) * f + r.normal(0, 0.06), -2.2 + (-0.4 + 2.2) * f + r.normal(0, 0.06)
        sr = r.uniform(0.025, 0.06) * (1.3 - 0.6 * f)
        dd = np.hypot(X - cx, Z - cz)
        paint('#2c1507', smooth(sr, sr * 0.5, dd) * 0.45 + np.exp(-((dd - sr) / 0.01) ** 2) * 0.4)
    # a second hazy water ring, and a faint one where a glass sweated
    for cx, cz, rad, s, seed in ((-8.2, -6.5, 0.6, 0.28, 55), (6.4, -9.0, 0.58, 0.18, 57)):
        d = np.hypot(X - cx, Z - cz); th = np.arctan2(Z - cz, X - cx)
        rr = rad * (1 + 0.03 * angle_noise(th, seed))
        paint('#efe6d8', np.exp(-((d - rr) / 0.07) ** 2) * s * np.clip(0.6 + angle_noise(th, seed + 1), 0, 1) + smooth(rr, rr - 0.1, d) * 0.05)
    # a little ink spot from someone keeping score
    d = np.hypot(X - 0.6, Z + 10.4) * (1 + 0.4 * (n_hi - 0.5))
    paint('#1c1a24', smooth(0.09, 0.06, d) * 0.7 + smooth(0.16, 0.1, d) * 0.15)
    # a darker patina of hands and years round the board, in patches
    patina = np.exp(-((R - 9.4) / 2.4) ** 2) * smooth(0.45, 0.8, vnoise(S, S, 40, 40, 33, octaves=3)) * 0.24
    paint('#1c0d04', patina)
    # scratches: thin pale lines, more of them close to the board where pieces get slid about
    for i in range(170):
        while True:
            ang = r.random() * 6.28; rad = r.uniform(7.6, 13.0)
            if r.random() < np.exp(-(rad - 7.6) / 2.5): break
        cx, cz = np.cos(ang) * rad, np.sin(ang) * rad
        L = r.uniform(0.25, 1.4); dirn = r.random() * 6.28
        ex, ez = np.cos(dirn), np.sin(dirn)
        i0, i1 = int((cz + STAIN_UNITS / 2 - L) * k), int((cz + STAIN_UNITS / 2 + L) * k)
        j0, j1 = int((cx + STAIN_UNITS / 2 - L) * k), int((cx + STAIN_UNITS / 2 + L) * k)
        sl = (slice(max(i0, 0), min(i1, S)), slice(max(j0, 0), min(j1, S)))
        px, pz = X[sl] - cx, Z[sl] - cz
        t = px * ex + pz * ez; q = -px * ez + pz * ex
        q = q - 0.04 * L * np.sin(t / L * 3)                                 # a slight curve
        line = np.exp(-(q * k / 0.7) ** 2) * smooth(L / 2, L / 2 - 0.1, np.abs(t))
        sa = np.zeros((S, S)); sa[sl] = line * r.uniform(0.12, 0.3)
        paint('#e2c49a', sa)
    # worn, lighter varnish in a band round the board where hands rest
    worn = np.exp(-((R - 8.8) / 1.8) ** 2) * smooth(0.4, 0.75, n_low) * 0.12
    paint('#c8a070', worn)
    # fade out well before the edge of the overlay
    a *= smooth(STAIN_UNITS / 2, STAIN_UNITS / 2 - 1.5, np.maximum(np.abs(X), np.abs(Z)))
    return rgb, a


# ------------------------------------------------------------------ saving
def save(name, arr, alpha=None, colour=True, quality=88):
    h, w = arr.shape[:2]
    if arr.ndim == 2: arr = np.repeat(arr[..., None], 3, -1)
    img = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    img.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    px = np.concatenate([arr, (alpha if alpha is not None else np.ones((h, w)))[..., None]], -1)
    img.pixels.foreach_set(np.ascontiguousarray(px[::-1]).astype(np.float32).ravel())   # Blender's rows go up
    path = os.path.join(OUT, name + '.webp')
    sc = bpy.context.scene
    st = sc.render.image_settings
    st.file_format = 'WEBP'; st.quality = quality; st.color_mode = 'RGBA' if alpha is not None else 'RGB'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    img.save_render(path, scene=sc)
    return path


def main():
    os.makedirs(OUT, exist_ok=True)
    col, height, rough = wood()
    files = {'wood': save('wood', col, quality=86)}
    f = WOOD_PX // MAP_PX
    files['woodNormal'] = save('wood_normal', normal_map(blur(down(height, f), 1), 1.4), colour=False, quality=90)
    files['woodRough'] = save('wood_rough', down(rough, f), colour=False, quality=85)
    rgb, a = stains()
    files['stains'] = save('stains', rgb, alpha=a, quality=88)
    parts = []
    for k, p in files.items():
        b = base64.b64encode(open(p, 'rb').read()).decode()
        parts.append(f"  {k}: 'data:image/webp;base64,{b}'")
        print(k, os.path.getsize(p))
    js = ('// Table textures for Hexhold, made in Blender by tools/table.py: do not edit by hand.\n'
          f'// wood*: tileable planks, {WOOD_UNITS:g} board units square. stains: overlay, {STAIN_UNITS:g} units square, centred on the board.\n'
          'const TABLE_TEXTURES = {\n' + ',\n'.join(parts) + '\n};\n'
          f'TABLE_TEXTURES.woodUnits = {WOOD_UNITS:g}; TABLE_TEXTURES.stainUnits = {STAIN_UNITS:g};\n'
          '// where each board\'s butt joint is (0..1 along the texture, top board first): the frame keeps clear of them\n'
          f'TABLE_TEXTURES.joints = {json.dumps([round(float(np.random.default_rng(200 + p).random()), 4) for p in range(PLANKS)])};\n')
    open(os.path.join(ROOT, 'textures.js'), 'w').write(js)
    print('textures.js bytes:', len(js))


main()

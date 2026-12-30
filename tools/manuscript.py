"""Draws the panels' manuscript art as SVG, in flat facets like the tiles.

    python3 tools/manuscript.py        (no packages needed)

textures/ms_border.svg   vine border, cut into nine by CSS border-image: 80 px corners with a
                         miniature each (forest, sheep, wheat, mountains), 320 px edges that repeat
textures/ms_rule.svg     the slim ruled frame of the panels in a game: 14 px corners, 60 px edges
textures/ms_initial.svg  the illuminated H of the title
textures/ms_parchment.svg  mottled parchment, tiles in both directions. The page uses ms_parchment.webp, this
                         drawn at 1024 x 1024 in a browser: its noise is too slow to repaint live
"""
import math, os, random

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'textures')
INK, GOLD, GOLD_HI, GOLD_LO = '#4a2f16', '#dba52a', '#f6d36b', '#a8741a'
RED, RED_LO, BLUE, BLUE_LO = '#c2402f', '#8f2a20', '#2f57a5', '#1f3b78'
GREEN, GREEN_LO, CREAM = '#6d9a45', '#466d2e', '#f7ecd2'


def poly(pts, fill, extra=''):
    return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="{fill}" {extra}/>'


def line(pts, col, w):
    d = 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in pts)
    return f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>'


def leaf(x, y, a, size, hi, lo):
    """An ivy leaf pointing along angle a: one light half, one dark half."""
    half = [(0, 0), (.18, .42), (.42, .34), (.5, .62), (.72, .3), (1.15, 0)]
    def side(s):
        return [(x + size * (u * math.cos(a) - s * v * math.sin(a)), y + size * (u * math.sin(a) + s * v * math.cos(a))) for u, v in half]
    edge = f'stroke="{INK}" stroke-width=".7" stroke-linejoin="round"'
    return poly(side(1), hi, edge) + poly(side(-1), lo, edge)


def bezant(x, y, r):
    """A gold-leaf dot with the little ink rays scribes gave them."""
    rays = ''.join(line([(x + math.cos(t) * r, y + math.sin(t) * r), (x + math.cos(t) * r * 1.75, y + math.sin(t) * r * 1.75)], INK, .6)
                   for t in [k * math.pi / 4 for k in range(8)])
    return rays + f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{GOLD}" stroke="{INK}" stroke-width=".7"/><circle cx="{x - r * .3:.1f}" cy="{y - r * .3:.1f}" r="{r * .35:.1f}" fill="{GOLD_HI}"/>'


def flower(x, y, r, hi, lo):
    out = ''
    for k in range(5):
        a = k * math.tau / 5 - math.pi / 2
        c = lambda d, t: (x + r * d * math.cos(a + t), y + r * d * math.sin(a + t))
        edge = f'stroke="{INK}" stroke-width=".7" stroke-linejoin="round"'
        out += poly([(x, y), c(.75, -.55), c(1.05, -.2), c(1, 0)], hi, edge) + poly([(x, y), c(1, 0), c(1.05, .2), c(.75, .55)], lo, edge)
    return out + f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * .3:.1f}" fill="{GOLD_HI}" stroke="{INK}" stroke-width=".7"/>'


def vine():
    """One 320 x 80 edge, drawn as the top one (outside up). It joins up with itself."""
    mid, amp, per = 35, 13, 160
    wave = lambda x: mid + amp * math.sin(math.tau * x / per)
    out = line([(x, wave(x)) for x in range(0, 321, 4)], GREEN_LO, 2.6)
    blooms = [(RED, RED_LO), (BLUE, BLUE_LO), ('#e08a3a', '#b5601f'), (BLUE, BLUE_LO)]
    for k in range(4):                              # a curl in every bend of the stem
        x0, up = k * 80 + 40, -1 if k % 2 else 1    # up = +1: the stem is low here, the curl goes above it
        cx, cy = x0 + 4, wave(x0) - up * 17
        start = x0 - 26
        curl = [(start, wave(start))]
        for i in range(25):
            t = i / 24
            r, a = 14 - 6 * t, math.pi * .93 + t * math.tau * .78
            curl.append((cx + r * math.cos(a), cy + up * r * math.sin(a)))
        out += line(curl, GREEN_LO, 1.7)
        out += flower(cx, cy, 8, *blooms[k])
        for dx, a, col in ((-31, -1.9, (GREEN, GREEN_LO)), (24, -1.0, (GOLD_HI, GOLD)), (36, -2.2, (GREEN, GREEN_LO))):
            lx = x0 + dx
            out += leaf(lx, wave(lx), up * a, 13, *col)
        out += leaf(x0 + 6, wave(x0 + 6), up * 1.1, 11, *((RED, RED_LO) if k % 2 else (BLUE, BLUE_LO)))
        out += bezant(x0 - 13, wave(x0) + up * 10, 2.8)
        out += bezant(x0 + 33, mid - up * 19, 2.8)
    # the ruled bar between the border and the text: gold, with red and blue lengths
    out += f'<rect x="0" y="67" width="320" height="7" fill="{GOLD}"/><rect x="0" y="67" width="320" height="2" fill="{GOLD_HI}"/>'
    for x, c in ((20, RED), (100, BLUE), (180, RED), (260, BLUE)):
        out += f'<rect x="{x}" y="68.6" width="40" height="3.8" fill="{c}"/>'
    return out + line([(0, 67), (320, 67)], INK, .8) + line([(0, 74), (320, 74)], INK, .8)


def tree(x, y, h):
    w = h * .36
    out = poly([(x - h * .06, y), (x + h * .06, y), (x + h * .06, y - h * .2), (x - h * .06, y - h * .2)], '#7a4a25')
    for k in range(3):
        b, t, ww = y - h * (.15 + .24 * k), y - h * (.55 + .225 * k), w * (1 - .24 * k)
        out += poly([(x - ww, b), (x, b + 2), (x, t)], '#5d9148') + poly([(x, b + 2), (x + ww, b), (x, t)], '#35642f')
    return out


def miniature(kind):
    """A 56 x 56 picture with its origin top left."""
    if kind == 'forest':
        art = poly([(0, 0), (56, 0), (56, 56), (0, 56)], '#e9b949') + poly([(0, 42), (30, 36), (56, 42), (56, 56), (0, 56)], '#86ab4c')
        return art + tree(15, 47, 30) + tree(42, 47, 32) + tree(28, 51, 41)
    if kind == 'mountain':
        art = poly([(0, 0), (56, 0), (56, 56), (0, 56)], BLUE)
        for x, y, r in ((9, 9, 1.5), (22, 15, 1.1), (46, 8, 1.6), (36, 13, 1)):
            art += f'<circle cx="{x}" cy="{y}" r="{r}" fill="{GOLD_HI}"/>'
        for x, h, w in ((14, 26, 15), (43, 29, 16), (28, 39, 18)):
            t = 50 - h
            art += poly([(x - w, 50), (x - 2, 50), (x, t)], '#a9adb2') + poly([(x - 2, 50), (x + w, 50), (x, t)], '#70767e')
            f = .32
            art += poly([(x - w * f, t + h * f), (x - w * .1, t + h * .25), (x - .6, t + h * .38), (x, t)], '#ffffff') + poly([(x - .6, t + h * .38), (x + w * .14, t + h * .24), (x + w * f, t + h * f), (x, t)], '#d5dfec')
        return art + poly([(0, 50), (56, 49), (56, 56), (0, 56)], '#86ab4c')
    if kind == 'wheat':
        art = poly([(0, 0), (56, 0), (56, 56), (0, 56)], RED) + poly([(0, 48), (56, 46), (56, 56), (0, 56)], RED_LO)
        for k in range(-3, 4):
            a = k * .17
            x0, y0 = 28 + k * 1.3, 38
            x1, y1 = 28 + math.sin(a) * 30, 38 - math.cos(a) * 20
            art += line([(28 - k * 2.6, 52), (x0, y0), (x1, y1)], GOLD, 1.7)
            for j in range(5):
                px, py = x1 + math.sin(a) * (j * 3.3 - 4), y1 - math.cos(a) * (j * 3.3 - 4)
                for s in (-1, 1):
                    b = a + s * .55
                    tip = (px + math.sin(b) * 5.5, py - math.cos(b) * 5.5)
                    art += poly([(px, py), (px + s * math.cos(a) * 2.6, py + s * math.sin(a) * 2.6 - 2), tip], GOLD_HI if s < 0 else GOLD)
        return art + poly([(22, 36), (34, 36), (33, 41), (23, 41)], CREAM, f'stroke="{INK}" stroke-width=".6"')
    art = poly([(0, 0), (56, 0), (56, 56), (0, 56)], '#8fc0d8') + poly([(0, 40), (24, 34), (56, 39), (56, 56), (0, 56)], '#7fae4a') + poly([(0, 48), (56, 45), (56, 56), (0, 56)], '#5f8f3a')
    for x in (18, 23, 35, 40):
        art += poly([(x, 38), (x + 3, 38), (x + 2.6, 49), (x + .4, 49)], '#4a3a30')
    c, ring = (29, 30), []
    for k in range(12):
        a = k * math.tau / 12
        r = 1 if k % 2 else .88
        ring.append((c[0] + 16 * r * math.cos(a), c[1] + 11.5 * r * math.sin(a)))
    shades = ['#e4ddcc', '#cfc6b2', '#c4baa5', '#cfc6b2', '#ddd5c2', '#ebe5d6', '#f7f3e8', '#fffdf6', '#ffffff', '#fffdf6', '#f7f3e8', '#efe9db']
    for k in range(12):
        art += poly([c, ring[k], ring[(k + 1) % 12]], shades[k], f'stroke="{shades[k]}" stroke-width=".4"')
    return art + poly([(9, 24), (15, 20), (20, 24), (18, 32), (12, 34)], '#4a3a30') + poly([(17, 21), (23, 20), (20, 25)], '#362a22') + '<circle cx="13.6" cy="25.6" r="1.1" fill="#fff"/>'


def corner(kind):
    edge = f'stroke="{INK}" stroke-width="1"'
    out = f'<rect x="6" y="6" width="68" height="68" fill="{GOLD}" {edge}/>'
    out += poly([(6, 6), (74, 6), (68, 12), (12, 12)], GOLD_HI) + poly([(6, 74), (74, 74), (68, 68), (12, 68)], GOLD_LO)
    return out + f'<svg x="12" y="12" width="56" height="56" viewBox="0 0 56 56">{miniature(kind)}</svg><rect x="12" y="12" width="56" height="56" fill="none" {edge}/>'


def border():
    v = vine()
    # the same strip turned to each side, always with the ruled bar towards the page
    sides = ['translate(80 0)', 'translate(480 80) rotate(90)', 'translate(400 480) rotate(180)', 'translate(0 400) rotate(-90)']
    out = ''.join(f'<g transform="{t}">{v}</g>' for t in sides)
    for (x, y), kind in zip(((0, 0), (400, 0), (400, 400), (0, 400)), ('forest', 'sheep', 'wheat', 'mountain')):
        out += f'<g transform="translate({x} {y})">{corner(kind)}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">{out}</svg>'


def rule():
    """The gold bar of the big border on its own, with a jewelled boss in each corner."""
    bar = f'<rect x="0" y="1" width="60" height="8" fill="{GOLD}"/><rect x="0" y="1" width="60" height="2.2" fill="{GOLD_HI}"/>'
    bar += f'<rect x="6" y="3.6" width="18" height="3.4" fill="{RED}"/><rect x="36" y="3.6" width="18" height="3.4" fill="{BLUE}"/>'
    bar += line([(0, 1), (60, 1)], INK, 1.2) + line([(0, 9), (60, 9)], INK, 1.2)
    out = ''.join(f'<g transform="{t}">{bar}</g>' for t in ('translate(14 0)', 'translate(88 14) rotate(90)', 'translate(74 88) rotate(180)', 'translate(0 74) rotate(-90)'))
    for (x, y), c in zip(((0, 0), (74, 0), (74, 74), (0, 74)), (RED, BLUE, RED, BLUE)):
        out += f'<g transform="translate({x} {y})"><rect x="1" y="1" width="12" height="12" fill="{GOLD}" stroke="{INK}" stroke-width="1.2"/>' + poly([(1.6, 1.6), (12.4, 1.6), (1.6, 12.4)], GOLD_HI)
        out += poly([(7, 2.8), (11.2, 7), (7, 11.2), (2.8, 7)], c, f'stroke="{INK}" stroke-width=".9"') + '</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="88" height="88" viewBox="0 0 88 88">{out}</svg>'


def initial():
    """A gold H on quartered blue and red, white vine work, a tower between its legs."""
    edge = f'stroke="{INK}" stroke-width="1.6" stroke-linejoin="round"'
    out = f'<rect x="3" y="3" width="154" height="154" fill="{GOLD}" {edge}/>' + poly([(3, 3), (157, 3), (147, 13), (13, 13)], GOLD_HI) + poly([(3, 157), (157, 157), (147, 147), (13, 147)], GOLD_LO)
    out += f'<rect x="13" y="13" width="67" height="67" fill="{BLUE}"/><rect x="80" y="13" width="67" height="67" fill="{RED}"/><rect x="13" y="80" width="67" height="67" fill="{RED}"/><rect x="80" y="80" width="67" height="67" fill="{BLUE}"/>'
    for gx in range(9):                             # small dots in the ground, as if punched
        for gy in range(9):
            out += f'<circle cx="{20 + gx * 15}" cy="{20 + gy * 15}" r="1.1" fill="{CREAM}" opacity=".5"/>'
    for sx in (0, 1):                               # white vines up both outer sides
        m = lambda x: 160 - x if sx else x
        out += line([(m(22 + 4.5 * math.sin(y / 11)), y) for y in range(20, 142, 3)], CREAM, 2)
        for y in range(30, 140, 18):
            a = (-.7 if (y // 18) % 2 else -2.4)
            out += leaf(m(22 + 4.5 * math.sin(y / 11)), y, math.pi - a if sx else a, 9, CREAM, '#d9cba8')
    # tower on a hill between the legs
    out += poly([(56, 147), (56, 134), (80, 126), (104, 134), (104, 147)], '#6d9a45')
    out += poly([(68, 134), (80, 134), (80, 104), (68, 104)], '#d9d3c4') + poly([(80, 134), (92, 134), (92, 104), (80, 104)], '#a8a294')
    out += poly([(64, 105), (80, 105), (80, 88)], '#e2664f') + poly([(80, 105), (96, 105), (80, 88)], '#a5382a')
    out += poly([(76, 134), (84, 134), (84, 124), (80, 120), (76, 124)], INK) + f'<rect x="78.4" y="109" width="3.2" height="6" fill="{GOLD_HI}"/>'
    # a sun above the bar
    for k in range(12):
        a = k * math.tau / 12
        out += poly([(80 + 11 * math.cos(a - .2), 38 + 11 * math.sin(a - .2)), (80 + 11 * math.cos(a + .2), 38 + 11 * math.sin(a + .2)), (80 + 19 * math.cos(a), 38 + 19 * math.sin(a))], GOLD_HI)
    out += f'<circle cx="80" cy="38" r="10" fill="{GOLD}" stroke="{INK}" stroke-width="1"/>'
    # the letter: two flared legs and a bar, lit from the left
    for x in (44, 116):
        w = 10
        L = [(x - w - 7, 20), (x, 24), (x, 136), (x - w - 7, 140), (x - w, 122), (x - w + 2, 80), (x - w, 38)]
        R = [(2 * x - a, b) for a, b in L]
        out += poly(L, GOLD_HI, edge) + poly(R, GOLD, edge)
    bar = [(52, 72), (74, 72), (80, 64), (86, 72), (108, 72), (108, 86), (86, 86), (80, 80), (74, 86), (52, 86)]
    out += poly(bar, GOLD, edge) + poly([(53, 73), (74, 73), (80, 65.5), (86, 73), (107, 73), (107, 78), (52, 78)], GOLD_HI)
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">{out}<rect x="13" y="13" width="134" height="134" fill="none" {edge}/></svg>'


def parchment():
    """Fine grain and larger stains; stitchTiles makes it repeat without a seam."""
    return '''<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
<filter id="a" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="4" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .55  0 0 0 0 .36  0 0 0 0 .14  1.15 0 0 0 -.5"/></filter>
<filter id="b" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".35 .5" numOctaves="2" seed="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .4  0 0 0 0 .26  0 0 0 0 .1  .7 0 0 0 -.3"/></filter>
<rect width="512" height="512" fill="#f0e0ba"/><rect width="512" height="512" filter="url(#a)"/><rect width="512" height="512" filter="url(#b)" opacity=".55"/></svg>'''


for name, art in (('ms_border', border()), ('ms_rule', rule()), ('ms_initial', initial()), ('ms_parchment', parchment())):
    with open(os.path.join(OUT, name + '.svg'), 'w') as f:
        f.write(art)
    print(name + '.svg', len(art) // 1024, 'KB')

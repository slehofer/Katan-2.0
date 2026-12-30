"""Draws the illuminated H of the title as SVG, in flat facets like the tiles.

    python3 tools/manuscript.py        (no packages needed)

Writes textures/ms_initial.svg.
"""
import math, os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'textures')
INK, GOLD, GOLD_HI, GOLD_LO = '#4a2f16', '#dba52a', '#f6d36b', '#a8741a'
RED, BLUE, CREAM = '#c2402f', '#2f57a5', '#f7ecd2'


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


with open(os.path.join(OUT, 'ms_initial.svg'), 'w') as f:
    f.write(initial())

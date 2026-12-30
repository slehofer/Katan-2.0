'use strict';
// Hexhold — the painted icons: little pictures as a scribe would put them in a margin, in flat
// facets with an ink outline, like the start panel's corners (tools/manuscript.py). Every icon is
// 64 x 64, written into one hidden sprite and used by name: icon('wool'). The outline takes its
// colour from --io in style.css: dark ink on the cards, a soft tan on the dark panels.
//
// The rules and texts still write emoji (they also travel in saved games, the log and online
// rooms). pict() turns those into icons just before HTML goes on the page, and into plain words
// inside attributes such as tooltips.

const { icon, pict } = (() => {
  const INK = 'var(--io)', GOLD = '#dba52a', GOLD_HI = '#f8dc7c', GOLD_LO = '#a8741a';
  const RED = '#c2402f', RED_LO = '#8f2a20', BLUE = '#3a66b8', BLUE_LO = '#1f3b78';
  const GREEN = '#6d9a45', GREEN_LO = '#466d2e', CREAM = '#fbf1d8', CREAM_LO = '#ddcba0';
  const STEEL = '#d3d9de', STEEL_LO = '#8b949d', WOOD = '#a86f3d', WOOD_LO = '#74461f';

  // f: a flat facet. o: an ink outline (or a filled shape with one). l: a line. c: a circle.
  const f = (pts, col) => `<polygon points="${pts}" fill="${col}" stroke="${col}" stroke-width=".5"/>`;
  const o = (pts, col = 'none', w = 2.6) => `<polygon points="${pts}" fill="${col}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const d = (path, col = 'none', stroke = INK, w = 2.6) => `<path d="${path}" fill="${col}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const l = (path, col = INK, w = 2.6) => d(path, 'none', col, w);
  const c = (x, y, r, col, w = 2.6) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"${w ? ` stroke="${INK}" stroke-width="${w}"` : ''}/>`;
  const turn = (a, art) => `<g transform="rotate(${a} 32 32)">${art}</g>`;

  const log = (x, y, r = 11) => {                // a felled trunk, its cut end towards you
    const nx = .6 * r, ny = .8 * r, X = x + 20, Y = y - 15;
    return d(`M${x - nx} ${y - ny}L${X - nx} ${Y - ny}A${r} ${r} 0 0 1 ${X + nx} ${Y + ny}L${x + nx} ${y + ny}Z`, WOOD_LO)
      + d(`M${x - nx} ${y - ny}L${X - nx} ${Y - ny}L${X + 2} ${Y - 2}L${x} ${y}Z`, WOOD, WOOD, .5) + l(`M${x - nx} ${y - ny}L${X - nx} ${Y - ny}`)
      + c(x, y, r, '#f3d49a') + c(x, y, r * .55, 'none', 1.6) + c(x, y, 1.6, INK, 0);
  };
  const block = (x, y, w, h) => {                // a brick
    const s = 8;
    return f(`${x},${y} ${x + s},${y - s} ${x + w + s},${y - s} ${x + w},${y}`, '#ee9468') + f(`${x + w},${y} ${x + w + s},${y - s} ${x + w + s},${y + h - s} ${x + w},${y + h}`, '#8f3418')
      + f(`${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`, '#cc5a33')
      + o(`${x},${y} ${x + s},${y - s} ${x + w + s},${y - s} ${x + w + s},${y + h - s} ${x + w},${y + h} ${x},${y + h}`) + l(`M${x} ${y}H${x + w}V${y + h}M${x + w} ${y}l${s} ${-s}`, INK, 1.8);
  };
  const sheep = () => {
    const ring = [];
    for (let k = 0; k < 14; k++) { const a = k * Math.PI / 7, r = k % 2 ? 1 : .87; ring.push([36 + 23 * r * Math.cos(a), 31 + 17 * r * Math.sin(a)].map(v => +v.toFixed(1))); }
    const shade = ['#e4ddcc', '#cfc6b2', '#c4baa5', '#c4baa5', '#cfc6b2', '#ddd5c2', '#efe9db', '#fffdf6', '#fff', '#fff', '#fff', '#fffdf6', '#f7f3e8', '#efe9db'];
    const leg = x => o(`${x},42 ${x + 6},42 ${x + 5},58 ${x + 1},58`, '#4a3a30', 2);
    return leg(22) + leg(30) + leg(41) + leg(48) + ring.map((p, k) => f(`36,31 ${p} ${ring[(k + 1) % 14]}`, shade[k])).join('') + o(ring.join(' '))
      + o('5,25 13,18 22,22 20,35 11,38', '#4a3a30') + o('17,20 26,17 23,26', '#362a22', 2) + c(12.5, 26.5, 2, '#fff', 0);
  };
  const sheaf = () => {
    let back = '', front = '';
    for (const k of [-2, 2, -1, 1, 0]) {
      const a = k * .33, X = 32 + Math.sin(a) * 34, Y = 42 - Math.cos(a) * 24, sx = Math.sin(a), cy = Math.cos(a);
      const P = (u, v) => `${(X + sx * u + cy * v).toFixed(1)},${(Y - cy * u + sx * v).toFixed(1)}`;
      const stalk = `M${32 - k * 6} 59L${32 + k * 1.6} 42L${X.toFixed(1)} ${Y.toFixed(1)}`;
      back += l(stalk, INK, 6.4); front += l(stalk, GOLD, 3);
      front += o(`${P(-6, 0)} ${P(-1, 5.4)} ${P(8, 5)} ${P(17, 0)} ${P(8, -5)} ${P(-1, -5.4)}`, GOLD) + f(`${P(-5, 0)} ${P(-1, -4)} ${P(8, -3.8)} ${P(15, 0)}`, GOLD_HI)
        + l(`M${P(1, 4)}L${P(-2, 0)}L${P(1, -4)}M${P(7, 3.6)}L${P(4, 0)}L${P(7, -3.6)}`, GOLD_LO, 1.4);
    }
    return back + front + o('24,38 40,38 41,46 23,46', RED) + f('25,39 32,39 32,45 24.5,45', '#dd6a55');
  };
  const sword = `${o('29.5,2 32,-3 34.5,2 34.5,40 29.5,40', STEEL)}${f('32,0 34,3 34,39 32,39', STEEL_LO)}${o('21,40 43,40 43,45 21,45', GOLD)}${o('29.5,45 34.5,45 34.5,56 29.5,56', RED_LO, 2)}${c(32, 59, 4, GOLD, 2.2)}`;
  const cloud = (hi = CREAM, lo = '#c3ccd6', y = 0) => d(`M14 ${40 + y}a9 9 0 0 1 1-18a13 13 0 0 1 24-5a11 11 0 0 1 12 23Z`, lo) + d(`M15 ${36 + y}a6 6 0 0 1 2-11a11 11 0 0 1 20-5a16 16 0 0 0-9 16Z`, hi, hi, .5);
  const rays = (x, y, r0, r1, n, col) => Array.from({ length: n }, (_, k) => { const a = k * 2 * Math.PI / n, q = (r, t) => `${(x + r * Math.cos(a + t)).toFixed(1)},${(y + r * Math.sin(a + t)).toFixed(1)}`; return o(`${q(r0, -.24)} ${q(r1, 0)} ${q(r0, .24)}`, col, 2); }).join('');
  const bell = o('32,6 38,12 45,20 47,40 54,48 10,48 17,40 19,20 26,12', GOLD) + f('31,9 27,14 21,21 19,41 14,46.5 25,46.5', GOLD_HI) + d('M26 49a6 6 0 0 0 12 0Z', GOLD_LO) + c(32, 7, 3.5, GOLD, 2.2) + l('M19 38H45', GOLD_LO, 2);
  const house = (x, y, w, h, roof) => f(`${x},${y} ${x + w * .5},${y} ${x + w * .5},${y + h} ${x},${y + h}`, CREAM) + f(`${x + w * .5},${y} ${x + w},${y} ${x + w},${y + h} ${x + w * .5},${y + h}`, CREAM_LO)
    + o(`${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`) + f(`${x - 5},${y} ${x + w * .5},${y} ${x + w * .5},${y - roof}`, 'var(--pc)')
    + f(`${x + w * .5},${y} ${x + w + 5},${y} ${x + w * .5},${y - roof}`, 'var(--pc)') + `<polygon points="${x + w * .5},${y} ${x + w + 5},${y} ${x + w * .5},${y - roof}" fill="#000" opacity=".28"/>` + o(`${x - 5},${y} ${x + w + 5},${y} ${x + w * .5},${y - roof}`);
  const door = (x, y) => d(`M${x} ${y}v-9a4.5 4.5 0 0 1 9 0v9Z`, WOOD_LO, INK, 2);
  const window_ = (x, y) => o(`${x},${y} ${x + 6},${y} ${x + 6},${y + 7} ${x},${y + 7}`, BLUE_LO, 1.8);

  const ART = {
    // what the land gives
    timber: log(15, 47) + log(37, 48) + log(26, 29),
    brick: block(4, 42, 24, 14) + block(30, 42, 24, 14) + block(17, 26, 24, 14),
    wool: sheep(),
    grain: sheaf(),
    ore: f('6,48 14,27 26,33 22,55', '#a7adb4') + f('14,27 29,11 34,26 26,33', '#d9dde1') + f('29,11 45,17 47,31 34,26', '#bfc5cb') + f('26,33 34,26 47,31 42,50 22,55', '#8d949c')
      + f('45,17 59,38 54,53 42,50 47,31', '#646b74') + o('6,48 14,27 29,11 45,17 59,38 54,53 22,55') + l('M14 27L26 33L34 26L47 31M34 26L29 11M26 33L22 55M47 31L42 50M47 31L45 17', INK, 1.4)
      + o('29,40 34,35 39,40 34,46', GOLD, 1.8) + o('17,38 20,35 23,40 19,43', GOLD_HI, 1.6) + o('48,37 52,38 51,44 47,43', GOLD, 1.6),
    // development cards
    helm: d('M32 13C35 3 48 -1 58 6C52 7 53 12 56 15C48 13 42 15 36 18Z', RED) + l('M35 14C41 8 47 6 53 7', '#e98572', 2)
      + f('14,24 32,14 32,61 14,50', STEEL) + f('32,14 50,24 50,50 32,61', STEEL_LO) + o('14,24 32,14 50,24 50,50 32,61 14,50')
      + o('14,27 50,27 50,38 14,38', GOLD, 2) + o('29,16 35,16 35,58 29,58', GOLD, 2) + f('30,28 34,28 34,37 30,37', GOLD_HI) + o('17,30.5 27,30.5 27,34.5 17,34.5', INK, 1) + o('37,30.5 47,30.5 47,34.5 37,34.5', INK, 1)
      + [[20, 44], [25, 44], [20, 50], [25, 50], [39, 44], [44, 44], [39, 50], [44, 50]].map(p => c(...p, 1.5, INK, 0)).join(''),
    crown: f('8,48 7,20 21,32 32,11 32,48', GOLD_HI) + f('32,11 43,32 57,20 56,48 32,48', GOLD) + o('8,48 7,20 21,32 32,11 43,32 57,20 56,48') + o('8,45 56,45 56,56 8,56', GOLD)
      + o('32,45.5 37,50.5 32,55.5 27,50.5', RED, 1.8) + c(17, 50.5, 3, BLUE, 1.8) + c(47, 50.5, 3, BLUE, 1.8) + c(7, 18, 4, CREAM, 2.2) + c(32, 9, 4.6, RED, 2.2) + c(57, 18, 4, CREAM, 2.2),
    road: f('3,30 20,20 44,20 61,30 61,59 3,59', GREEN) + f('3,42 30,32 61,40 61,59 3,59', '#86ab4c') + d('M12 59C16 46 40 46 36 37C33 31 26 32 28 20L35 20C34 29 50 31 50 40C50 50 38 50 38 59Z', '#ecd9ab') + l('M25 55C30 48 42 47 43 41M32 30C33 25 31 25 31.5 21', '#b08a50', 2)
      + o('3,30 20,20 44,20 61,30 61,59 3,59') + o('9,44 9,22 15,16 21,22 21,44', STEEL, 2.2) + f('15.5,18 20,22.5 20,43 15.5,43', STEEL_LO) + l('M12 27h6M12 32h6', INK, 1.8) + o('46,10 58,10 63,15 58,20 46,20', RED, 2.2) + l('M50 20V40', INK, 3),
    basket: l('M12 36C12 4 52 4 52 36', INK, 7) + l('M12 36C12 4 52 4 52 36', WOOD, 3) + c(21, 30, 8, RED) + c(43, 30, 8, GOLD) + c(32, 26, 8.5, GREEN) + l('M32 18l3-5', INK, 2.4) + c(18.5, 27.5, 2, '#f0a090', 0) + c(29.5, 23.5, 2, '#c5e08f', 0) + c(40.5, 27.5, 2, GOLD_HI, 0)
      + o('6,34 58,34 52,58 12,58', WOOD) + f('32,36 56,36 51,57 32,57', '#8c5629') + l('M9 42H55M11 50H53M20 35L22 57M32 35V57M44 35L42 57', INK, 1.6) + o('5,32 59,32 58,38 6,38', '#c98f55'),
    chest: d('M8 26C8 6 56 6 56 26Z', WOOD_LO) + d('M12 24C14 11 50 11 52 24Z', '#4b2a10', '#4b2a10', .5) + [[17, 31], [47, 31], [26, 27], [38, 27], [32, 31], [32, 23]].map(p => c(...p, 6, GOLD, 2)).join('') + c(30, 21, 1.8, GOLD_HI, 0) + c(24, 25, 1.8, GOLD_HI, 0) + c(36, 25, 1.8, GOLD_HI, 0)
      + o('7,33 57,33 57,57 7,57', WOOD) + f('32,34.5 55.5,34.5 55.5,55.5 32,55.5', '#8c5629') + o('12,33 18,33 18,57 12,57', GOLD, 2) + o('46,33 52,33 52,57 46,57', GOLD, 2) + o('26,33 38,33 38,45 32,49 26,45', GOLD_HI, 2) + c(32, 39, 2, INK, 0) + l('M32 39v4', INK, 2),
    scroll: o('15,10 49,10 49,54 15,54', CREAM) + f('40,11.5 47.5,11.5 47.5,52.5 40,52.5', CREAM_LO) + o('10,5 54,5 54,13 10,13', '#eed9a6') + o('10,51 54,51 54,59 10,59', '#d9bf84') + l('M21 20h9', RED, 3) + l('M33 20h9M21 26h21M21 32h21M21 38h12', '#8a6a44', 2.2)
      + o('38,42 35,58 41,54 46,59 46,42', RED_LO, 2) + c(42, 41, 7.5, RED) + o('42,36.5 46,41 42,45.5 38,41', '#e2705c', 1.4),
    // the game table
    dice: f('32,5 56,18 32,31 8,18', '#fffaf0') + f('8,18 32,31 32,59 8,46', '#eadfc4') + f('56,18 32,31 32,59 56,46', '#c4b189') + o('32,5 56,18 56,46 32,59 8,46 8,18') + l('M8 18L32 31L56 18M32 31V59', INK, 2)
      + '<ellipse cx="32" cy="18" rx="5" ry="3" fill="#a62e20"/>' + [[14, 28], [26, 48], [20, 38], [38, 36], [50, 30], [38, 50], [50, 44]].map(p => c(...p, 2.7, INK, 0)).join(''),
    cards: turn(-12, o('12,12 38,12 38,52 12,52', BLUE) + o('16,16 34,16 34,48 16,48', 'none', 1.4)) + turn(8, o('26,10 53,10 53,53 26,53', RED) + o('30,14 49,14 49,49 30,49', GOLD, 1.6) + o('39.5,19 46,31.5 39.5,44 33,31.5', RED, 1.6)),
    book: o('3,16 32,20 61,16 61,54 32,59 3,54', RED_LO) + f('6,13 20,11 32,17 32,54 20,48 6,50', CREAM) + f('58,13 44,11 32,17 32,54 44,48 58,50', '#efe0b8') + d('M32 17C26 11 14 10 6 13V50C14 47 26 48 32 54C38 48 50 47 58 50V13C50 10 38 11 32 17Z') + l('M32 17V54', INK, 2)
      + o('11,18 19,18 19,27 11,27', BLUE, 1.6) + l('M23 20l5 2M23 25l5 2M11 33l17 2M11 39l17 2M37 22l16-3M37 28l16-3M37 34l16-3M37 40l10-2', '#8a6a44', 2),
    bell: bell + l('M7 14C3 20 3 27 6 32M57 14C61 20 61 27 58 32', RED, 3),
    belloff: `<g opacity=".55">${bell}</g>` + l('M8 8L56 56', INK, 8) + l('M8 8L56 56', RED, 4),
    hammer: turn(-38, o('28,24 36,24 37,62 27,62', WOOD) + f('32,25 35,25 36,61 32,61', WOOD_LO) + o('12,8 46,8 54,14 54,20 46,25 12,25', STEEL) + f('13,17 53,17 46,24 13,24', STEEL_LO)),
    hourglass: d('M16 10H48C48 24 37 26 37 32C37 38 48 40 48 54H16C16 40 27 38 27 32C27 26 16 24 16 10Z', '#e6eef0') + d('M21 20H43C40 26 35 28 32 31C29 28 24 26 21 20Z', GOLD, GOLD, 1) + d('M19 53C20 45 27 43 32 40C37 43 44 45 45 53Z', GOLD, GOLD, 1) + l('M32 31V42', GOLD, 2) + o('11,4 53,4 53,11 11,11', WOOD) + o('11,53 53,53 53,60 11,60', WOOD),
    scales: o('29,10 35,10 35,54 29,54', GOLD) + o('18,54 46,54 50,60 14,60', GOLD_LO) + l('M8 18C20 10 44 10 56 18', INK, 6) + l('M8 18C20 10 44 10 56 18', GOLD_HI, 2.4) + c(32, 9, 4.5, RED, 2.2) + l('M10 18L3 38M10 18L18 38M54 18L46 38M54 18L61 38', INK, 1.8) + d('M1 38H20C19 47 2 47 1 38Z', GOLD) + d('M44 38H63C62 47 45 47 44 38Z', GOLD),
    anchor: l('M32 18V56M20 24H44', INK, 8) + l('M10 38C12 62 52 62 54 38', INK, 8) + l('M32 18V56M20 24H44', STEEL_LO, 3.6) + l('M10 38C12 62 52 62 54 38', STEEL_LO, 3.6) + o('3,43 10,31 17,43', STEEL_LO) + o('47,43 54,31 61,43', STEEL_LO) + c(32, 11, 6, 'none', 7) + `<circle cx="32" cy="11" r="6" fill="none" stroke="${GOLD}" stroke-width="3"/>`,
    gear: turn(11, Array.from({ length: 8 }, (_, k) => turn(k * 45, o('26,3 38,3 40,14 24,14', GOLD_LO))).join('')) + c(32, 32, 21, GOLD) + d('M32 11A21 21 0 0 0 17 47Z', GOLD_HI, GOLD_HI, .5) + c(32, 32, 21, 'none') + c(32, 32, 8, CREAM) + l('M32 24V13M32 40V51M24 32H13M40 32H51', INK, 2.4),
    swords: turn(45, sword) + turn(-45, sword),
    cup: l('M14 14C2 14 4 34 20 33M50 14C62 14 60 34 44 33', INK, 6) + l('M14 14C2 14 4 34 20 33M50 14C62 14 60 34 44 33', GOLD, 2.4) + d('M13 7H51C51 28 44 38 36 40V50H28V40C20 38 13 28 13 7Z', GOLD) + d('M15 9H31V38C22 36 16 27 15 9Z', GOLD_HI, GOLD_HI, .5) + o('18,50 46,50 50,59 14,59', GOLD) + o('32,14 38,21 32,28 26,21', RED, 2) + l('M13 9H51'),
    quill: d('M58 4C34 6 18 24 16 46L22 48C44 46 58 28 58 4Z', CREAM) + d('M58 4C40 14 26 30 19 47L22 48C44 46 58 28 58 4Z', '#b9cbe4', '#b9cbe4', .5) + d('M58 4C34 6 18 24 16 46L22 48C44 46 58 28 58 4Z') + l('M54 9C38 18 24 34 8 60', INK, 2.6) + l('M36 13l-2 12M27 22l-1 11M46 33l-14-3M38 41l-12-2', INK, 1.5),
    candle: d('M32 2C42 12 42 22 32 24C22 22 22 12 32 2Z', '#f0a030') + d('M32 10C36 16 36 21 32 22C28 21 28 16 32 10Z', '#fff0b0', '#fff0b0', .5) + l('M32 21V28') + o('24,28 40,28 40,50 24,50', CREAM) + f('33,29.5 38.5,29.5 38.5,49 33,49', CREAM_LO) + d('M24 28C24 38 29 38 29 32C29 29 32 29 33 33', '#fffaf0', INK, 2) + d('M10 49H54C52 60 12 60 10 49Z', GOLD),
    map: f('4,14 23,8 23,52 4,58', CREAM) + f('23,8 42,14 42,58 23,52', CREAM_LO) + f('42,14 60,8 60,52 42,58', CREAM) + o('4,14 23,8 42,14 60,8 60,52 42,58 23,52 4,58') + l('M23 8V52M42 14V58', INK, 1.8) + l('M10 46L18 36L30 40L36 28', RED, 3) + l('M45 20l9 9M54 20l-9 9', RED, 4),
    // seasons and weather
    sprout: d('M6 56C14 48 50 48 58 56Z', WOOD_LO) + l('M32 52C32 40 31 34 32 24', INK, 7) + l('M32 52C32 40 31 34 32 24', GREEN, 3) + d('M32 30C30 14 18 8 5 10C6 26 18 33 32 30Z', GREEN) + d('M32 26C34 8 46 3 59 6C58 21 46 29 32 26Z', '#93c05c') + l('M12 15C20 18 26 23 31 29M52 11C44 13 38 18 33 25', GREEN_LO, 2),
    sun: rays(32, 32, 17, 31, 12, GOLD_HI) + c(32, 32, 16, GOLD) + d('M32 17A15 15 0 0 0 22 43Z', GOLD_HI, GOLD_HI, .5) + c(26.5, 30, 2, INK, 0) + c(37.5, 30, 2, INK, 0) + l('M26 37C29 41 35 41 38 37', INK, 2.2),
    leaf: d('M12 54C16 46 18 44 22 40L10 38L14 30L6 20L19 21L22 10L31 19L42 5L44 19L58 16L52 28L58 36L45 38L42 48L28 43C22 47 18 52 16 57Z', '#d9772f') + d('M22 40L10 38L14 30L6 20L19 21L22 10L31 19L42 5L40 20Z', '#efa24d', '#efa24d', .5) + d('M12 54C16 46 18 44 22 40L10 38L14 30L6 20L19 21L22 10L31 19L42 5L44 19L58 16L52 28L58 36L45 38L42 48L28 43C22 47 18 52 16 57Z') + l('M22 41L46 16M29 34L24 22M33 30L48 32', RED_LO, 2),
    flake: [0, 60, 120].map(a => turn(a, l('M32 4V60M24 9l8 8l8-8M24 55l8-8l8 8', INK, 7))).join('') + [0, 60, 120].map(a => turn(a, l('M32 4V60M24 9l8 8l8-8M24 55l8-8l8 8', '#bfe0f4', 3))).join(''),
    suncloud: rays(40, 22, 12, 21, 10, GOLD_HI) + c(40, 22, 11, GOLD) + `<g transform="translate(-2 14)">${cloud()}</g>`,
    rain: cloud('#dfe5ea', '#8e9cab', -6) + [[16, 42], [30, 44], [44, 42]].map(([x, y]) => d(`M${x} ${y}C${x + 7} ${y + 9} ${x + 5} ${y + 16} ${x} ${y + 16}C${x - 5} ${y + 16} ${x - 7} ${y + 9} ${x} ${y}Z`, BLUE, INK, 2)).join(''),
    fog: cloud('#f2f2ee', '#c2c4c2', -6) + l('M8 44H50M16 52H58M6 60H42', INK, 6.4) + l('M8 44H50M16 52H58M6 60H42', '#d9dbd8', 2.8),
    storm: cloud('#aab4c2', '#5f6b7c', -6) + o('34,30 20,46 30,46 24,62 45,41 34,41 41,30', GOLD_HI),
    snow: cloud('#fff', '#c3d3e2', -6) + [[16, 48], [32, 55], [48, 48]].map(([x, y]) => l(`M${x} ${y - 6}v12M${x - 5} ${y - 3}l10 6M${x - 5} ${y + 3}l10-6`, INK, 5) + l(`M${x} ${y - 6}v12M${x - 5} ${y - 3}l10 6M${x - 5} ${y + 3}l10-6`, '#d9effc', 2.2)).join(''),
    // the land itself (map editor)
    tree: o('27,48 37,48 37,61 27,61', WOOD_LO) + [[50, 22, 30], [36, 18, 26], [22, 14, 20]].map(([y, w, h]) => f(`${32 - w},${y} 32,${y} 32,${y - h}`, '#6da352') + f(`32,${y} ${32 + w},${y} 32,${y - h}`, '#35642f') + o(`${32 - w},${y} ${32 + w},${y} 32,${y - h}`)).join(''),
    peak: f('2,56 24,56 24,14', '#c0c5ca') + f('24,14 24,56 44,56', '#7c838b') + o('2,56 24,14 44,56') + f('28,56 45,56 45,26', '#a9adb2') + f('45,26 45,56 62,56', '#646b74') + o('28,56 45,26 62,56') + o('16.5,28 24,14 31,28 26,25 23,30 20,26', '#fff', 2) + o('40,35 45,26 50,35 46,33 43,37', '#fff', 2),
    dune: rays(46, 16, 8, 14, 8, GOLD_HI) + c(46, 16, 7, GOLD, 2.2) + d('M2 56C12 34 24 30 32 40C40 46 52 40 62 56Z', '#efd9a0') + d('M32 40C28 46 30 52 36 55H60C52 42 40 46 32 40Z', '#cfae69', '#cfae69', .5) + l('M12 50C16 44 20 42 24 42', GOLD_LO, 2),
    // your pieces, in your colour (--pc)
    pRoad: f('4,46 46,16 60,24 18,54', 'var(--pc)') + '<polygon points="18,54 60,24 60,32 18,62" fill="var(--pc)"/><polygon points="18,54 60,24 60,32 18,62" fill="#000" opacity=".42"/><polygon points="4,46 18,54 18,62 4,54" fill="var(--pc)"/><polygon points="4,46 18,54 18,62 4,54" fill="#000" opacity=".22"/>'
      + o('4,46 46,16 60,24 60,32 18,62 4,54') + l('M4 46L18 54L60 24M18 54V62', INK, 2) + l('M15 39L29 47M26 31L40 39M36 24L50 32', INK, 1.6),
    pVillage: house(14, 34, 36, 25, 26) + door(28, 59) + window_(18, 40) + window_(40, 40),
    pTown: house(6, 40, 32, 20, 18) + house(36, 26, 20, 34, 22) + door(17, 60) + window_(43, 33) + window_(43, 46) + l('M46 4V-1', INK, 2),
    pBandit: d('M32 3C45 3 49 14 47 25C56 32 59 46 59 60H5C5 46 8 32 17 25C15 14 19 3 32 3Z', '#4d4038') + d('M32 3C19 3 15 14 17 25C8 32 5 46 5 60H26C20 44 22 22 32 3Z', '#6d5d50', '#6d5d50', .5) + d('M32 3C45 3 49 14 47 25C56 32 59 46 59 60H5C5 46 8 32 17 25C15 14 19 3 32 3Z')
      + d('M22 17C26 11 38 11 42 17C43 27 38 32 32 34C26 32 21 27 22 17Z', '#1d1511') + c(27.5, 21, 2.2, GOLD_HI, 0) + c(36.5, 21, 2.2, GOLD_HI, 0) + o('17,33 47,33 43,40 21,40', RED, 2) + o('40,40 46,38 50,58 45,58', STEEL, 1.8),
  };

  // emoji in the texts: [icon, the word for it in a tooltip]
  const EMOJI = {
    '🪵': ['timber', 'Timber'], '🧱': ['brick', 'Brick'], '🐑': ['wool', 'Wool'], '🌾': ['grain', 'Grain'], '🪨': ['ore', 'Ore'],
    '🎲': ['dice'], '🂠': ['cards'], '📜': ['scroll'], '📖': ['book'], '🔊': ['bell'], '🔇': ['belloff'], '🔨': ['hammer'], '⏳': ['hourglass'],
    '🤝': ['scales'], '⚓': ['anchor'], '🤖': ['gear'], '⚔': ['swords'], '🛤': ['road'], '⭐': ['crown'], '🏆': ['cup'], '🎓': ['quill'], '💡': ['candle'], '🗺': ['map'],
    '🌱': ['sprout'], '☀': ['sun'], '🍂': ['leaf'], '❄': ['flake'], '🌤': ['suncloud'], '🌧': ['rain'], '🌫': ['fog'], '⛈': ['storm'], '🌨': ['snow'],
  };
  const one = `(?:${Object.keys(EMOJI).join('|')})\\uFE0F?`;
  const inHtml = new RegExp(`<[^>]*>|${one}`, 'gu'), inTag = new RegExp(`(\\d?)(${one}) ?`, 'gu');
  const find = e => EMOJI[e.replace('\uFE0F', '')];

  // An icon by name. With a label it stands for a word; without one it only decorates.
  const icon = (name, label = '', cls = '') => `<svg class="mi ${cls}" viewBox="0 0 64 64" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><use href="#mi-${name}"/></svg>`;
  const words = text => text.replace(inTag, (m, n, e) => { const w = find(e)[1]; return n + (w ? `${n ? ' ' : ''}${w} ` : ''); });
  const inWords = /\b(?:title|aria-label|data-reason)="[^"]*"/g;     // never in a value someone typed
  const pict = html => html.replace(inHtml, m => (m[0] === '<' ? m.replace(inWords, words) : icon(...find(m))));

  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${
    Object.entries(ART).map(([k, art]) => `<symbol id="mi-${k}" viewBox="0 0 64 64" overflow="visible">${art}</symbol>`).join('')}</svg>`);
  return { icon, pict };
})();

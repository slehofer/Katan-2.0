'use strict';
/* Hexhold — a hot-seat hex strategy game for 2–4 players on one PC. */

// ================================================================ constants
const RES = ['timber', 'stone', 'food', 'crystal'];
const RES_INFO = {
  timber:  { name: 'Timber',  icon: '🪵' },
  stone:   { name: 'Stone',   icon: '🪨' },
  food:    { name: 'Food',    icon: '🌾' },
  crystal: { name: 'Crystal', icon: '💎' },
};
const TERRAIN = {
  forest: { name: 'Forest',       res: 'timber',  top: '#4f7f3b', wall: '#5a4630', h: 14 },
  quarry: { name: 'Quarry Hills', res: 'stone',   top: '#8f8b80', wall: '#5c564c', h: 20 },
  field:  { name: 'Fields',       res: 'food',    top: '#c8a447', wall: '#6a5233', h: 12 },
  cave:   { name: 'Crystal Cave', res: 'crystal', top: '#6c6372', wall: '#463e4c', h: 16 },
  lake:   { name: 'Lake',         res: null,      top: '#3f84bd', wall: '#295a86', h: 5 },
  ruins:  { name: 'Ruins',        res: null,      top: '#bca27a', wall: '#6c5940', h: 13 },
};
const OCEAN = { name: 'Sea', top: '#1f5687', wall: '#173f63', h: 2 };
const TERRAIN_COUNTS = { forest: 8, quarry: 8, field: 8, cave: 6, lake: 4, ruins: 3 }; // 37 tiles
const PIECES = {
  road:     { name: 'Road',     vp: 0, supply: 14, cost: { timber: 1, food: 1 } },
  village:  { name: 'Village',  vp: 1, supply: 8,  cost: { timber: 1, stone: 1, food: 1 } },
  keep:     { name: 'Keep',     vp: 2, supply: 4,  cost: { stone: 2, crystal: 1, food: 2 } },
  monument: { name: 'Monument', vp: 3, supply: 2,  cost: { stone: 3, crystal: 2, timber: 2 } },
};
const PIECE_ORDER = ['road', 'village', 'keep', 'monument'];
const RAID_COST = { food: 1, timber: 1 };
const WIN_VP = 15, REALM_BONUS = 2, REALM_MIN = 5;
const START_RES = { timber: 2, stone: 2, food: 2, crystal: 1 };
const COLORS = ['#e4572e', '#2e86de', '#f2c14e', '#43b05c'];
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const PIPS = {
  1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};
const EVENTS = [
  { id: 'harvest',   name: 'Bumper Harvest',    text: 'Fields produce double this round.', double: 'field' },
  { id: 'storm',     name: 'Windstorm',         text: 'Forests produce nothing this round.', none: 'forest' },
  { id: 'rockslide', name: 'Rockslide',         text: 'Quarry Hills produce nothing this round.', none: 'quarry' },
  { id: 'bloom',     name: 'Crystal Bloom',     text: 'Crystal Caves produce +1 this round.', bonus: 'cave' },
  { id: 'market',    name: 'Market Day',        text: 'Bank trades are 2 : 1 this round.', bankRate: 2 },
  { id: 'guild',     name: "Builders' Guild",   text: 'Villages cost no Stone this round.', freeStone: true },
  { id: 'tax',       name: 'Tax Collectors',    text: 'Anyone holding 8+ resources loses half of them (rounded down).', tax: true },
  { id: 'wanderers', name: 'Wandering Traders', text: 'Every player gains 1 Food.', gift: 'food' },
  { id: 'calm1',     name: 'Calm Skies',        text: 'Nothing unusual happens.' },
  { id: 'calm2',     name: 'Calm Skies',        text: 'Nothing unusual happens.' },
];
const SAVE_KEY = 'hexhold-save-v2';

// ================================================================ state
let S = null;          // saved game state
let IDX = new Map();   // "q,r" -> hex
let EDGES = [];        // [hexA, hexB] pairs of neighbouring tiles
const ui = { selected: null, modal: null, names: ['', '', '', ''], count: 2, rolling: false, flash: null };

// ================================================================ helpers
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const emptyRes = () => ({ timber: 0, stone: 0, food: 0, crystal: 0 });
const rand = n => Math.floor(Math.random() * n);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const fmtRes = o => RES.filter(r => o[r]).map(r => `${o[r]} ${RES_INFO[r].icon}`).join('  ');
const hk = h => h.q + ',' + h.r;
const cur = () => S.players[S.current];
const hexAt = (q, r) => IDX.get(q + ',' + r);
const neighbors = h => DIRS.map(([dq, dr]) => hexAt(h.q + dq, h.r + dr)).filter(Boolean);
const canPay = (p, c) => RES.every(r => p.res[r] >= (c[r] || 0));
const pay = (p, c) => RES.forEach(r => { p.res[r] -= (c[r] || 0); });
const resTotal = p => RES.reduce((s, r) => s + p.res[r], 0);
const hexCount = i => S.hexes.filter(h => h.owner === i).length;
const bankRate = () => (S.event && S.event.bankRate) || 3;
function costOf(kind) {
  const c = { ...PIECES[kind].cost };
  if (kind === 'village' && S.event && S.event.freeStone) delete c.stone;
  return c;
}
function vpOf(i) {
  let v = 0;
  for (const h of S.hexes) if (h.owner === i) v += PIECES[h.building].vp;
  if (S.greatest === i) v += REALM_BONUS;
  return v;
}
function log(msg) { S.log.unshift(msg); if (S.log.length > 100) S.log.length = 100; }
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ } }
function loadSave() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { return null; } }
function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h; }
function shade(c, p) {
  const n = parseInt(c.slice(1), 16);
  let r = n >> 16, g = n >> 8 & 255, b = n & 255;
  const t = p < 0 ? 0 : 255, f = Math.abs(p);
  r = Math.round((t - r) * f + r); g = Math.round((t - g) * f + g); b = Math.round((t - b) * f + b);
  return `rgb(${r},${g},${b})`;
}

function reindex() {
  IDX = new Map(S.hexes.map(h => [hk(h), h]));
  EDGES = [];
  for (const h of S.hexes) for (let k = 0; k < 3; k++) {
    const n = hexAt(h.q + DIRS[k][0], h.r + DIRS[k][1]);
    if (n) EDGES.push([h, n]);
  }
}

// ================================================================ map generation
function genMap() {
  const R = 3, coords = [];
  for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) if (Math.abs(q + r) <= R) coords.push([q, r]);
  for (;;) {
    const bag = [];
    for (const t in TERRAIN_COUNTS) for (let i = 0; i < TERRAIN_COUNTS[t]; i++) bag.push(t);
    shuffle(bag);
    const hexes = coords.map(([q, r], i) => ({ q, r, terrain: bag[i], rich: false, num: 0, owner: null, building: null }));
    const byKey = new Map(hexes.map(h => [hk(h), h]));
    // all land must be connected so no one gets walled off by lakes
    const land = hexes.filter(h => h.terrain !== 'lake');
    const seen = new Set([land[0]]), stack = [land[0]];
    while (stack.length) {
      const h = stack.pop();
      for (const [dq, dr] of DIRS) {
        const n = byKey.get((h.q + dq) + ',' + (h.r + dr));
        if (n && n.terrain !== 'lake' && !seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    if (seen.size !== land.length) continue;
    const producers = shuffle(hexes.filter(h => TERRAIN[h.terrain].res));
    // dice numbers 1–6, spread evenly, avoiding equal numbers on neighbouring tiles where possible
    const nums = shuffle(producers.map((_, i) => (i % 6) + 1));
    producers.forEach((h, i) => { h.num = nums[i]; });
    for (let pass = 0; pass < 200; pass++) {
      const clash = producers.find(h => DIRS.some(([dq, dr]) => { const n = byKey.get((h.q + dq) + ',' + (h.r + dr)); return n && n.num === h.num; }));
      if (!clash) break;
      const other = producers[rand(producers.length)];
      [clash.num, other.num] = [other.num, clash.num];
    }
    shuffle(producers).slice(0, Math.round(producers.length / 4)).forEach(h => { h.rich = true; });
    return hexes;
  }
}

// ================================================================ rules
function roadAt(a, b) {
  const ka = hk(a), kb = hk(b);
  return S.roads.find(rd => (rd.a === ka && rd.b === kb) || (rd.a === kb && rd.b === ka));
}
function roadEnds(i) {
  const s = new Set();
  for (const rd of S.roads) if (rd.owner === i) { s.add(rd.a); s.add(rd.b); }
  return s;
}
function roadOK(a, b, i) {
  return a.terrain !== 'lake' && b.terrain !== 'lake' && !roadAt(a, b)
    && (a.owner === null || a.owner === i) && (b.owner === null || b.owner === i);
}
const lakeside = h => (h.building === 'village' || h.building === 'keep') && neighbors(h).some(n => n.terrain === 'lake');

function setupValid(h) {
  if (h.owner !== null || !TERRAIN[h.terrain].res) return false;
  const spaced = x => !neighbors(x).some(n => n.owner !== null && n.owner !== S.current);
  if (spaced(h)) return true;
  // fallback if the board is so crowded that no spaced tile is left
  return !S.hexes.some(o => o.owner === null && TERRAIN[o.terrain].res && spaced(o));
}

function validTargets(kind) {
  if (!S || S.awaitingHandoff) return [];
  const i = S.current;
  if (S.phase === 'setup') {
    if (kind !== S.setupPiece) return [];
    if (kind === 'village') return S.hexes.filter(setupValid).map(h => ({ type: 'hex', h }));
    const home = IDX.get(S.setupHex);
    return neighbors(home).filter(n => roadOK(home, n, i)).map(n => ({ type: 'edge', a: home, b: n }));
  }
  if (S.phase !== 'play' || !S.rolled || ui.rolling) return [];
  const ends = roadEnds(i);
  const inNet = h => h.owner === i || ends.has(hk(h));
  switch (kind) {
    case 'road':
      return EDGES.filter(([a, b]) => roadOK(a, b, i) && (inNet(a) || inNet(b))).map(([a, b]) => ({ type: 'edge', a, b }));
    case 'village':
      return S.hexes.filter(h => h.owner === null && TERRAIN[h.terrain].res && ends.has(hk(h))).map(h => ({ type: 'hex', h }));
    case 'monument':
      return S.hexes.filter(h => h.owner === null && h.terrain === 'ruins' && ends.has(hk(h))).map(h => ({ type: 'hex', h }));
    case 'keep':
      return S.hexes.filter(h => h.owner === i && h.building === 'village').map(h => ({ type: 'hex', h }));
  }
  return [];
}

function pieceState(kind) {
  // returns { ok, reason } for the supply tray
  if (!S || S.phase === 'over' || S.awaitingHandoff) return { ok: false, reason: '' };
  const p = cur();
  if (p.supply[kind] <= 0) return { ok: false, reason: 'None left in your supply' };
  if (S.phase === 'setup') return kind === S.setupPiece ? { ok: true, reason: 'Free during setup' } : { ok: false, reason: 'Not used in this setup step' };
  if (!S.rolled || ui.rolling) return { ok: false, reason: 'Roll the dice first' };
  if (!canPay(p, costOf(kind))) return { ok: false, reason: 'Not enough resources' };
  if (!validTargets(kind).length) return { ok: false, reason: kind === 'village' || kind === 'monument' ? 'Build a road to an empty tile first' : 'Nowhere to place it' };
  return { ok: true, reason: '' };
}

const sameTarget = (x, y) => x.type === y.type && (x.type === 'hex'
  ? x.h === y.h
  : (x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a));

function yieldOf(h) {
  const t = TERRAIN[h.terrain];
  if (!t.res || (h.building !== 'village' && h.building !== 'keep')) return null;
  let n = (h.building === 'keep' ? 2 : 1) + (h.rich ? 1 : 0);
  const e = S.event || {};
  if (e.none === h.terrain) n = 0;
  if (e.double === h.terrain) n *= 2;
  if (e.bonus === h.terrain) n += 1;
  return { res: t.res, n };
}

function raidTargets() {
  const i = S.current, set = new Set(), ends = roadEnds(i);
  for (const h of S.hexes) {
    if (h.owner !== i && !ends.has(hk(h))) continue;
    for (const n of neighbors(h)) if (n.owner !== null && n.owner !== i) set.add(n.owner);
  }
  return [...set].filter(j => resTotal(S.players[j]) > 0);
}

// ================================================================ game flow
function newGame(names) {
  S = {
    seed: rand(2 ** 31),
    players: names.map((name, i) => ({
      name, color: COLORS[i], res: { ...START_RES }, raidUsed: false,
      supply: Object.fromEntries(PIECE_ORDER.map(k => [k, PIECES[k].supply])),
    })),
    hexes: genMap(), roads: [],
    phase: 'setup', setupOrder: [], setupStep: 0, setupPiece: 'village', setupHex: null,
    current: 0, round: 1, event: null, eventDeck: [],
    dice: [1, 1], rolled: false, lastGain: null,
    greatest: null, winner: null, awaitingHandoff: false, log: [],
  };
  const order = [...names.keys()];
  S.setupOrder = [...order, ...order.slice().reverse()];
  S.current = S.setupOrder[0];
  reindex();
  log('A new island rises from the sea. Each player places two Villages, each with a Road.');
  ui.selected = null; ui.modal = null;
  save(); render();
}

function place(kind, t) {
  if (!validTargets(kind).some(v => sameTarget(v, t))) return false;
  const p = cur(), setup = S.phase === 'setup';
  if (p.supply[kind] <= 0) return false;
  if (!setup) { const c = costOf(kind); if (!canPay(p, c)) return false; pay(p, c); }
  p.supply[kind]--;
  if (kind === 'road') {
    S.roads.push({ a: hk(t.a), b: hk(t.b), owner: S.current });
    log(`${p.name} built a Road.`);
  } else if (kind === 'keep') {
    t.h.building = 'keep'; p.supply.village++;
    log(`${p.name} upgraded a Village to a Keep on ${TERRAIN[t.h.terrain].name}.`);
  } else {
    t.h.owner = S.current; t.h.building = kind;
    log(`${p.name} ${kind === 'monument' ? 'raised a Monument on' : 'founded a Village on'} ${TERRAIN[t.h.terrain].name}.`);
  }
  if (setup) advanceSetup(kind, t);
  else { updateRealm(); checkWin(); }
  save(); render();
  return true;
}

function advanceSetup(kind, t) {
  if (kind === 'village') { S.setupHex = hk(t.h); S.setupPiece = 'road'; return; }
  S.setupStep++; S.setupPiece = 'village'; S.setupHex = null;
  if (S.setupStep >= S.setupOrder.length) {
    S.phase = 'play'; S.current = 0; S.awaitingHandoff = true;
    log('Setup complete. Round 1 begins!');
  } else {
    S.current = S.setupOrder[S.setupStep];
  }
}

function drawEvent() {
  if (!S.eventDeck.length) S.eventDeck = shuffle(EVENTS.map(e => e.id));
  const id = S.eventDeck.pop();
  S.event = EVENTS.find(e => e.id === id);
  log(`Round ${S.round} — ${S.event.name}: ${S.event.text}`);
  if (S.event.tax) {
    for (const p of S.players) {
      const total = resTotal(p);
      if (total < 8) continue;
      const lost = emptyRes();
      for (let k = Math.floor(total / 2); k > 0; k--) {
        const pool = RES.flatMap(r => Array(p.res[r]).fill(r));
        const r = pool[rand(pool.length)];
        p.res[r]--; lost[r]++;
      }
      log(`${p.name} paid the tax collectors ${fmtRes(lost)}.`);
    }
  }
  if (S.event.gift) S.players.forEach(p => { p.res[S.event.gift]++; });
}

function beginTurn() {
  S.awaitingHandoff = false;
  const p = cur();
  p.raidUsed = false; S.rolled = false; S.lastGain = null;
  if (S.current === 0) drawEvent();
  const fish = S.hexes.filter(h => h.owner === S.current && lakeside(h)).length;
  if (fish) { p.res.food += fish; log(`${p.name}'s lakeside villages caught ${fish} 🌾.`); }
  ui.selected = null;
  save(); render();
}

function rollDice(instant) {
  if (S.phase !== 'play' || S.awaitingHandoff || S.rolled || ui.rolling) return;
  const d = [1 + rand(6), 1 + rand(6)];
  S.dice = d;
  if (instant) { applyRoll(d); return; }
  ui.rolling = true;
  animateDice(d);
  render();
  setTimeout(() => { ui.rolling = false; applyRoll(d); }, 1200);
}

function applyRoll(d) {
  S.rolled = true;
  const doubles = d[0] === d[1];
  const gains = S.players.map(() => emptyRes());
  for (const h of S.hexes) {
    if (h.owner === null || !d.includes(h.num)) continue;
    const y = yieldOf(h);
    if (y) gains[h.owner][y.res] += y.n * (doubles ? 2 : 1);
  }
  S.players.forEach((p, i) => RES.forEach(r => { p.res[r] += gains[i][r]; }));
  S.lastGain = gains;
  log(`${cur().name} rolled ${d[0]} and ${d[1]}${doubles ? ' — doubles! Matching tiles produce double.' : '.'}`);
  S.players.forEach((p, i) => { const s = fmtRes(gains[i]); if (s) log(`  ${p.name} gains ${s}`); });
  ui.flash = { nums: [...new Set(d)], t0: performance.now() };
  save(); render();
}

function endTurn() {
  if (!S.rolled) return;
  ui.selected = null; ui.modal = null;
  S.current = (S.current + 1) % S.players.length;
  if (S.current === 0) S.round++;
  S.awaitingHandoff = true; S.rolled = false;
  save(); render();
}

function updateRealm() {
  const i = S.current, mine = hexCount(i), holder = S.greatest;
  if (mine < REALM_MIN || holder === i) return;
  if (holder === null || mine > hexCount(holder)) {
    S.greatest = i;
    log(`${cur().name} now holds the Greatest Realm (+${REALM_BONUS} VP).`);
  }
}

function checkWin() {
  const v = vpOf(S.current);
  if (v >= WIN_VP) {
    S.phase = 'over'; S.winner = S.current;
    log(`🏆 ${cur().name} wins with ${v} VP!`);
  }
}

function raid(j) {
  const p = cur(), t = S.players[j];
  if (!S.rolled || p.raidUsed || !canPay(p, RAID_COST) || !raidTargets().includes(j)) return;
  pay(p, RAID_COST);
  p.raidUsed = true;
  const pool = RES.flatMap(r => Array(t.res[r]).fill(r));
  const r = pool[rand(pool.length)];
  t.res[r]--; p.res[r]++;
  log(`${p.name} raided ${t.name} and took 1 ${RES_INFO[r].icon} ${RES_INFO[r].name}.`);
  ui.modal = null;
  save(); render();
}

function bankTrade(give, get) {
  const p = cur(), rate = bankRate();
  if (!S.rolled || give === get || p.res[give] < rate) return;
  p.res[give] -= rate; p.res[get] += 1;
  log(`${p.name} traded ${rate} ${RES_INFO[give].icon} to the bank for 1 ${RES_INFO[get].icon}.`);
  save(); render();
}

function playerTrade() {
  const m = ui.modal, p = cur(), q = S.players[m.partner];
  if (!RES.every(r => p.res[r] >= m.give[r] && q.res[r] >= m.get[r])) return;
  RES.forEach(r => { p.res[r] += m.get[r] - m.give[r]; q.res[r] += m.give[r] - m.get[r]; });
  log(`${p.name} traded ${fmtRes(m.give)} to ${q.name} for ${fmtRes(m.get)}.`);
  ui.modal = null;
  save(); render();
}

// ================================================================ 3D map renderer
const HS = 60, SQ3 = Math.sqrt(3), TILT = 0.58;
const cv = $('board'), ctx = cv.getContext('2d');
let layoutFor = null, view = null, geo = new Map(), tileList = [], cache = null, cacheKey = '', W = 0, H = 0, DPR = 1, rafOn = false;

function proj(wx, wy, z) { return [view.ox + wx * view.scale, view.oy + (wy * TILT - z) * view.scale]; }
function cornersAt(wx, wy, s, z) {
  const out = [];
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 180 * (60 * k - 30);
    out.push(proj(wx + s * Math.cos(a), wy + s * Math.sin(a), z));
  }
  return out;
}

function layout() {
  const wrap = $('boardWrap');
  layoutFor = S;
  W = wrap.clientWidth; H = wrap.clientHeight; DPR = window.devicePixelRatio || 1;
  cv.width = Math.max(1, Math.round(W * DPR)); cv.height = Math.max(1, Math.round(H * DPR));
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const halfW = HS * SQ3 * 3.62, halfH = (HS * 1.5 * 3 + HS) * TILT + 12;
  const scale = Math.min(W / (2 * halfW), (H - 30) / (2 * halfH));
  view = { scale, ox: W / 2, oy: H / 2 + 6 * scale };
  // tiles: the island plus two rings of sea
  tileList = S.hexes.map(h => ({ q: h.q, r: h.r, t: TERRAIN[h.terrain], hex: h, key: hk(h) }));
  for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
    const d = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    if (d >= 4 && d <= 6) tileList.push({ q, r, t: OCEAN, hex: null, key: 'o' + q + ',' + r });
  }
  geo = new Map();
  for (const tl of tileList) {
    const wx = HS * SQ3 * (tl.q + tl.r / 2), wy = HS * 1.5 * tl.r, z = tl.t.h;
    geo.set(tl.key, {
      wx, wy, z,
      top: cornersAt(wx, wy, HS - 0.5, z),
      inset: cornersAt(wx, wy, HS * 0.86, z),
      base: cornersAt(wx, wy, HS - 0.5, 0),
      c: proj(wx, wy, z),
    });
  }
  tileList.sort((a, b) => geo.get(a.key).wy - geo.get(b.key).wy || geo.get(a.key).wx - geo.get(b.key).wx);
  cacheKey = '';
}

function polyPath(c, pts) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); }
function ellipse(c, x, y, rx, ry, fill) { c.beginPath(); c.ellipse(x, y, Math.max(rx, 0.1), Math.max(ry, 0.1), 0, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); }
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function spot(g, rng, rMin, rMax) {
  const a = rng() * Math.PI * 2, d = (rMin + Math.sqrt(rng()) * (rMax - rMin)) * HS;
  return proj(g.wx + Math.cos(a) * d, g.wy + Math.sin(a) * d, g.z);
}

function buildCache() {
  const key = S.seed + ':' + W + 'x' + H + ':' + DPR;
  if (key === cacheKey && cache) return;
  cacheKey = key;
  cache = document.createElement('canvas');
  cache.width = cv.width; cache.height = cv.height;
  const c = cache.getContext('2d');
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  // deep sea background
  const bg = c.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, Math.max(W, H) * 0.75);
  bg.addColorStop(0, '#24639a'); bg.addColorStop(0.6, '#173f66'); bg.addColorStop(1, '#0b1b2e');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const wrng = mulberry(S.seed ^ 0x5eed);
  c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1.2;
  for (let i = 0; i < 160; i++) {
    const x = wrng() * W, y = wrng() * H, w = 6 + wrng() * 14;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y - 3, x + w, y); c.stroke();
  }
  // shallow water and surf around the island's cliffs
  const land = tileList.filter(tl => tl.hex);
  for (const [scale, fill] of [[1.32, 'rgba(70,150,200,.35)'], [1.14, 'rgba(120,195,225,.45)']]) {
    c.fillStyle = fill;
    for (const tl of land) { const g = geo.get(tl.key); polyPath(c, cornersAt(g.wx, g.wy, HS * scale, 0)); c.fill(); }
  }
  c.strokeStyle = 'rgba(235,248,255,.55)'; c.lineWidth = 2;
  for (const tl of land) { const g = geo.get(tl.key); polyPath(c, cornersAt(g.wx, g.wy, HS * 1.04, 0)); c.stroke(); }
  for (const tl of land) drawTile(c, tl);
}

function drawTile(c, tl) {
  const g = geo.get(tl.key), t = tl.t, s = view.scale;
  const rng = mulberry((S.seed ^ hashStr(tl.key)) >>> 0);
  // side walls facing the viewer (edges 1 and 2 of a pointy-top hex)
  for (const k of [1, 2]) {
    const a = g.top[k], b = g.top[(k + 1) % 6], bb = g.base[(k + 1) % 6], ba = g.base[k];
    polyPath(c, [a, b, bb, ba]);
    const grd = c.createLinearGradient(0, a[1], 0, ba[1]);
    grd.addColorStop(0, shade(t.wall, k === 2 ? 0.1 : -0.12));
    grd.addColorStop(1, shade(t.wall, k === 2 ? -0.25 : -0.45));
    c.fillStyle = grd; c.fill();
    if (t !== OCEAN && t !== TERRAIN.lake) {
      polyPath(c, [a, b, [b[0], b[1] + 3 * s], [a[0], a[1] + 3 * s]]);
      c.fillStyle = shade(t.top, -0.25); c.fill();
    }
  }
  // top face
  polyPath(c, g.top);
  c.fillStyle = t.top; c.fill();
  c.save(); polyPath(c, g.top); c.clip();
  // ground texture
  for (let i = 0; i < 110; i++) {
    const [x, y] = spot(g, rng, 0, 1.05);
    ellipse(c, x, y, (0.6 + rng() * 1.6) * s, (0.4 + rng() * 1.1) * s, shade(t.top, (rng() - 0.5) * 0.28));
  }
  if (tl.hex && tl.hex.terrain === 'field') drawFieldRows(c, g, s, rng);
  if (tl.hex && tl.hex.terrain === 'lake' || t === OCEAN) drawWater(c, g, s, rng, t === OCEAN);
  // light from the upper left
  const [x0, y0] = g.top[3], [x1, y1] = g.top[0];
  const lg = c.createLinearGradient(x0, y0 - 30 * s, x1, y1 + 30 * s);
  lg.addColorStop(0, 'rgba(255,255,240,.16)'); lg.addColorStop(1, 'rgba(0,0,0,.16)');
  c.fillStyle = lg; c.fillRect(g.c[0] - HS * s, g.c[1] - HS * s, HS * 2 * s, HS * 2 * s);
  c.restore();
  polyPath(c, g.top); c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 1; c.stroke();
  if (!tl.hex) return;
  // terrain scenery
  const h = tl.hex;
  if (h.terrain === 'forest') drawForest(c, g, s, rng);
  else if (h.terrain === 'quarry') drawHills(c, g, s, rng);
  else if (h.terrain === 'field') drawStooks(c, g, s, rng);
  else if (h.terrain === 'cave') drawCave(c, g, s, rng);
  else if (h.terrain === 'lake') drawReeds(c, g, s, rng);
  else if (h.terrain === 'ruins') drawRuins(c, g, s, rng);
  if (h.num) drawToken(c, g, s, h.num, h.rich);
}

// ---------------------------------------------------------------- scenery
function drawTree(c, x, y, k, rng) {
  ellipse(c, x + 3 * k, y + 1, 8 * k, 3 * k, 'rgba(0,0,0,.28)');
  c.fillStyle = '#5a3d22'; c.fillRect(x - 1.3 * k, y - 6 * k, 2.6 * k, 6 * k);
  const base = ['#2f6b2f', '#3a7a34', '#2c5e2a', '#467f37'][Math.floor(rng() * 4)];
  if (rng() < 0.3) {
    const r = 7 * k;
    const gr = c.createRadialGradient(x - r * 0.4, y - 10 * k - r * 0.4, 1, x, y - 10 * k, r);
    gr.addColorStop(0, shade(base, 0.3)); gr.addColorStop(1, shade(base, -0.3));
    ellipse(c, x, y - 10 * k, r, r * 0.9, gr);
    return;
  }
  for (let i = 0; i < 3; i++) {
    const by = y - 4 * k - i * 6 * k, w = (12 - i * 3) * k, hgt = 10 * k;
    polyPath(c, [[x - w / 2, by], [x, by - hgt], [x, by]]); c.fillStyle = shade(base, 0.12); c.fill();
    polyPath(c, [[x, by], [x, by - hgt], [x + w / 2, by]]); c.fillStyle = shade(base, -0.28); c.fill();
  }
}
function drawForest(c, g, s, rng) {
  const pts = [];
  for (let i = 0; i < 11; i++) pts.push(spot(g, rng, 0.15, 0.78));
  pts.sort((a, b) => a[1] - b[1]).forEach(([x, y]) => drawTree(c, x, y, s * (0.8 + rng() * 0.45), rng));
}
function drawPeak(c, x, y, w, hgt, rng) {
  ellipse(c, x + w * 0.15, y + 1, w * 0.62, w * 0.18, 'rgba(0,0,0,.3)');
  const ax = x + w * (rng() * 0.2 - 0.1), ay = y - hgt, mid = x + w * 0.06;
  polyPath(c, [[x - w / 2, y], [ax, ay], [mid, y]]); c.fillStyle = '#aaa69b'; c.fill();
  polyPath(c, [[mid, y], [ax, ay], [x + w / 2, y]]); c.fillStyle = '#6d695f'; c.fill();
  const f = 0.28;
  polyPath(c, [[ax, ay], [ax + (x - w / 2 - ax) * f, ay + hgt * f], [ax - w * 0.04, ay + hgt * f * 0.75],
    [ax + (mid - ax) * f, ay + hgt * f * 1.05], [ax + (x + w / 2 - ax) * f, ay + hgt * f]]);
  c.fillStyle = '#eef1f3'; c.fill();
  c.strokeStyle = 'rgba(40,36,30,.35)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(ax, ay); c.lineTo(mid, y); c.stroke();
}
function drawHills(c, g, s, rng) {
  const peaks = [];
  const n = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < n; i++) { const [x, y] = spot(g, rng, 0.2, 0.55); peaks.push([x, y - 4 * s]); }
  peaks.sort((a, b) => a[1] - b[1]).forEach(([x, y], i) => {
    const w = (30 + rng() * 14) * s * (i === 0 ? 1.1 : 0.9);
    drawPeak(c, x, y, w, w * (0.75 + rng() * 0.3), rng);
  });
  for (let i = 0; i < 5; i++) {
    const [x, y] = spot(g, rng, 0.45, 0.85), r = (2 + rng() * 2.5) * s;
    ellipse(c, x, y, r, r * 0.7, '#7d786c'); ellipse(c, x - r * 0.25, y - r * 0.25, r * 0.5, r * 0.35, '#a9a499');
  }
}
function drawFieldRows(c, g, s, rng) {
  const tones = ['#d8b851', '#b8963b', '#cfae46', '#a88a3a'];
  c.lineWidth = 6 * s;
  for (let i = -12; i <= 12; i++) {
    c.strokeStyle = tones[(i + 12) % tones.length];
    const ox = g.c[0] + i * 7 * s, oy = g.c[1];
    c.beginPath(); c.moveTo(ox - 60 * s, oy + 30 * s); c.lineTo(ox + 60 * s, oy - 30 * s); c.stroke();
  }
  c.strokeStyle = 'rgba(80,60,20,.25)'; c.lineWidth = 1;
  for (let i = -12; i <= 12; i++) {
    const ox = g.c[0] + i * 7 * s + 3 * s, oy = g.c[1];
    c.beginPath(); c.moveTo(ox - 60 * s, oy + 30 * s); c.lineTo(ox + 60 * s, oy - 30 * s); c.stroke();
  }
}
function drawStooks(c, g, s, rng) {
  const pts = [];
  for (let i = 0; i < 4; i++) pts.push(spot(g, rng, 0.35, 0.75));
  pts.sort((a, b) => a[1] - b[1]).forEach(([x, y]) => {
    const k = s * (0.9 + rng() * 0.3);
    ellipse(c, x + 2 * k, y + 1, 5 * k, 2 * k, 'rgba(0,0,0,.25)');
    polyPath(c, [[x - 4 * k, y], [x, y - 9 * k], [x, y]]); c.fillStyle = '#ecd27a'; c.fill();
    polyPath(c, [[x, y], [x, y - 9 * k], [x + 4 * k, y]]); c.fillStyle = '#b9973f'; c.fill();
    c.strokeStyle = '#8a6d2a'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x - 2.5 * k, y - 4 * k); c.lineTo(x + 2.5 * k, y - 4 * k); c.stroke();
  });
}
function drawCrystal(c, x, y, w, hgt, tilt) {
  c.save(); c.translate(x, y); c.rotate(tilt);
  c.shadowColor = 'rgba(190,140,255,.8)'; c.shadowBlur = 8;
  polyPath(c, [[-w / 2, 0], [-w / 2, -hgt * 0.78], [0, -hgt], [0, 0]]); c.fillStyle = '#cfb0ff'; c.fill();
  c.shadowBlur = 0;
  polyPath(c, [[0, 0], [0, -hgt], [w / 2, -hgt * 0.78], [w / 2, 0]]); c.fillStyle = '#7a4bd0'; c.fill();
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 0.8;
  c.beginPath(); c.moveTo(-w / 4, -2); c.lineTo(-w / 4, -hgt * 0.7); c.stroke();
  c.restore();
}
function drawCave(c, g, s, rng) {
  const [x, y] = proj(g.wx - HS * 0.05, g.wy - HS * 0.18, g.z);
  // rock mound with a dark cave mouth
  ellipse(c, x + 4 * s, y + 2 * s, 30 * s, 9 * s, 'rgba(0,0,0,.3)');
  polyPath(c, [[x - 28 * s, y], [x - 20 * s, y - 16 * s], [x - 6 * s, y - 24 * s], [x + 10 * s, y - 21 * s], [x + 24 * s, y - 10 * s], [x + 28 * s, y]]);
  const gr = c.createLinearGradient(x - 28 * s, y - 24 * s, x + 28 * s, y);
  gr.addColorStop(0, '#8a8290'); gr.addColorStop(1, '#3d3742');
  c.fillStyle = gr; c.fill();
  c.beginPath(); c.ellipse(x, y, 9 * s, 11 * s, 0, Math.PI, 0); c.closePath(); c.fillStyle = '#120e16'; c.fill();
  const pts = [];
  for (let i = 0; i < 6; i++) pts.push(spot(g, rng, 0.3, 0.72));
  pts.sort((a, b) => a[1] - b[1]).forEach(([cx, cy]) => {
    const n = 2 + Math.floor(rng() * 2);
    for (let j = 0; j < n; j++) drawCrystal(c, cx + (j - 1) * 3 * s, cy, (3 + rng() * 2) * s, (9 + rng() * 9) * s, (rng() - 0.5) * 0.7);
  });
}
function drawWater(c, g, s, rng, ocean) {
  const gr = c.createRadialGradient(g.c[0], g.c[1], 2, g.c[0], g.c[1], HS * s);
  gr.addColorStop(0, ocean ? '#1b4d7c' : '#2c6ea6'); gr.addColorStop(1, ocean ? '#2a68a0' : '#5aa2d6');
  c.fillStyle = gr; c.fillRect(g.c[0] - HS * s, g.c[1] - HS * s, HS * 2 * s, HS * 2 * s);
  c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1;
  for (let i = 0; i < (ocean ? 5 : 7); i++) {
    const [x, y] = spot(g, rng, 0, 0.85), w = (6 + rng() * 9) * s;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y - 2.5 * s, x + w, y); c.stroke();
  }
}
function drawReeds(c, g, s, rng) {
  for (let i = 0; i < 5; i++) {
    const [x, y] = spot(g, rng, 0.62, 0.85);
    c.strokeStyle = '#3f6e2c'; c.lineWidth = 1.2;
    for (let j = 0; j < 4; j++) { c.beginPath(); c.moveTo(x + j * 1.5 * s, y); c.lineTo(x + j * 1.5 * s + (rng() - 0.5) * 3 * s, y - (6 + rng() * 5) * s); c.stroke(); }
  }
  for (let i = 0; i < 3; i++) { const [x, y] = spot(g, rng, 0.2, 0.6); ellipse(c, x, y, 3.5 * s, 1.8 * s, '#4f8a3a'); }
}
function drawColumn(c, x, y, w, hgt, rng) {
  ellipse(c, x + w * 0.6, y + 1, w, w * 0.35, 'rgba(0,0,0,.28)');
  const gr = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  gr.addColorStop(0, '#efe4cc'); gr.addColorStop(1, '#a8977a');
  c.fillStyle = gr; c.fillRect(x - w / 2, y - hgt, w, hgt);
  polyPath(c, [[x - w / 2, y - hgt], [x - w / 4, y - hgt - 2 - rng() * 3], [x, y - hgt + 1], [x + w / 4, y - hgt - 3], [x + w / 2, y - hgt]]);
  c.fillStyle = '#d8ccb2'; c.fill();
}
function drawRuins(c, g, s, rng) {
  const items = [];
  for (let i = 0; i < 6; i++) items.push(spot(g, rng, 0.2, 0.75));
  items.sort((a, b) => a[1] - b[1]).forEach(([x, y], i) => {
    if (i % 3 === 2) {
      polyPath(c, [[x - 5 * s, y], [x + 4 * s, y], [x + 7 * s, y - 2 * s], [x - 2 * s, y - 2 * s]]); c.fillStyle = '#8f7d60'; c.fill();
      c.fillStyle = '#cdbf9f'; c.fillRect(x - 5 * s, y - 4 * s, 9 * s, 4 * s);
    } else drawColumn(c, x, y, 5 * s, (8 + rng() * 14) * s, rng);
  });
}
function drawPips(c, x, y, n, r, gap, color) {
  c.fillStyle = color;
  for (const [cx, cy] of PIPS[n]) { c.beginPath(); c.arc(x + (cx - 1) * gap, y + (cy - 1) * gap * 0.62, r, 0, Math.PI * 2); c.fill(); }
}
function drawToken(c, g, s, num, rich) {
  const [x, y] = proj(g.wx, g.wy + HS * 0.5, g.z);
  ellipse(c, x + 1.5 * s, y + 3 * s, 12 * s, 7.5 * s, 'rgba(0,0,0,.35)');
  ellipse(c, x, y + 2 * s, 12 * s, 7.5 * s, '#8a6a3e');
  const gr = c.createRadialGradient(x - 4 * s, y - 3 * s, 1, x, y, 12 * s);
  gr.addColorStop(0, rich ? '#fff3c4' : '#f4ead2'); gr.addColorStop(1, rich ? '#e2bd55' : '#cdb88c');
  ellipse(c, x, y, 12 * s, 7.5 * s, gr);
  drawPips(c, x, y, num, 1.6 * s, 5 * s, '#3a2614');
  if (rich) {
    c.fillStyle = '#ffd34d'; c.strokeStyle = '#6b4a00'; c.lineWidth = 0.8;
    c.font = `${Math.round(10 * s)}px sans-serif`; c.textAlign = 'center';
    c.strokeText('★', x + 12 * s, y - 4 * s); c.fillText('★', x + 12 * s, y - 4 * s);
  }
}

// ---------------------------------------------------------------- pieces
function drawHouse(c, x, y, w, hgt, color) {
  const d = w * 0.5;
  ellipse(c, x + d * 0.6, y + 1, w * 0.85, w * 0.28, 'rgba(0,0,0,.32)');
  c.lineWidth = 0.8; c.strokeStyle = 'rgba(0,0,0,.55)';
  polyPath(c, [[x + w / 2, y], [x + w / 2 + d, y - d * 0.5], [x + w / 2 + d, y - hgt - d * 0.5], [x + w / 2, y - hgt]]);
  c.fillStyle = shade(color, -0.35); c.fill(); c.stroke();
  polyPath(c, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - hgt], [x - w / 2, y - hgt]]);
  c.fillStyle = color; c.fill(); c.stroke();
  const rh = w * 0.55;
  polyPath(c, [[x, y - hgt - rh], [x + w / 2 + 1, y - hgt], [x + w / 2 + d + 1, y - hgt - d * 0.5], [x + d, y - hgt - rh - d * 0.5]]);
  c.fillStyle = '#6b3a24'; c.fill(); c.stroke();
  polyPath(c, [[x - w / 2 - 1, y - hgt], [x + w / 2 + 1, y - hgt], [x, y - hgt - rh]]);
  c.fillStyle = shade(color, -0.15); c.fill(); c.stroke();
  c.fillStyle = '#2b1d12'; c.fillRect(x - w * 0.12, y - hgt * 0.6, w * 0.24, hgt * 0.6);
  c.fillStyle = '#ffe9a6'; c.fillRect(x + w / 2 + d * 0.3, y - hgt * 0.75 - d * 0.15, d * 0.3, hgt * 0.25);
}
function drawVillage(c, x, y, s, color) {
  drawHouse(c, x - 8 * s, y - 4 * s, 11 * s, 8 * s, color);
  drawHouse(c, x + 5 * s, y + 3 * s, 14 * s, 10 * s, color);
}
function drawFlag(c, x, y, len, color) {
  c.strokeStyle = '#3a2a1a'; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - len); c.stroke();
  polyPath(c, [[x, y - len], [x + len * 0.55, y - len * 0.85], [x, y - len * 0.68]]);
  c.fillStyle = color; c.fill(); c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 0.7; c.stroke();
}
function drawKeep(c, x, y, s, color) {
  const w = 16 * s, hgt = 28 * s, d = 7 * s;
  ellipse(c, x + d, y + 1, w * 1.1, w * 0.35, 'rgba(0,0,0,.35)');
  c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 0.8;
  polyPath(c, [[x + w / 2, y], [x + w / 2 + d, y - d * 0.5], [x + w / 2 + d, y - hgt - d * 0.5], [x + w / 2, y - hgt]]);
  c.fillStyle = '#6f6a62'; c.fill(); c.stroke();
  const gr = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  gr.addColorStop(0, '#d6d0c4'); gr.addColorStop(1, '#a39c90');
  polyPath(c, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - hgt], [x - w / 2, y - hgt]]);
  c.fillStyle = gr; c.fill(); c.stroke();
  // stone courses
  c.strokeStyle = 'rgba(60,55,48,.35)';
  for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(x - w / 2, y - i * hgt / 6); c.lineTo(x + w / 2, y - i * hgt / 6); c.stroke(); }
  // coloured band and battlements
  c.fillStyle = color; c.fillRect(x - w / 2, y - hgt, w, 5 * s);
  polyPath(c, [[x + w / 2, y - hgt + 5 * s], [x + w / 2 + d, y - hgt + 5 * s - d * 0.5], [x + w / 2 + d, y - hgt - d * 0.5], [x + w / 2, y - hgt]]);
  c.fillStyle = shade(color, -0.35); c.fill();
  c.fillStyle = shade(color, 0.1);
  for (let i = 0; i < 3; i++) c.fillRect(x - w / 2 + i * w * 0.4, y - hgt - 4 * s, w * 0.22, 4 * s);
  c.fillStyle = '#2b1d12';
  c.beginPath(); c.moveTo(x - 3 * s, y); c.lineTo(x - 3 * s, y - 7 * s); c.arc(x, y - 7 * s, 3 * s, Math.PI, 0); c.lineTo(x + 3 * s, y); c.fill();
  drawFlag(c, x, y - hgt - 4 * s, 13 * s, color);
}
function drawMonument(c, x, y, s, color) {
  ellipse(c, x + 6 * s, y + 1, 16 * s, 5 * s, 'rgba(0,0,0,.35)');
  c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 0.8;
  polyPath(c, [[x - 12 * s, y], [x + 12 * s, y], [x + 16 * s, y - 3 * s], [x + 16 * s, y - 7 * s], [x + 12 * s, y - 4 * s], [x - 12 * s, y - 4 * s]]);
  c.fillStyle = shade(color, -0.25); c.fill(); c.stroke();
  c.fillStyle = color; c.fillRect(x - 12 * s, y - 4 * s, 24 * s, 4 * s);
  polyPath(c, [[x - 5 * s, y - 4 * s], [x - 3.5 * s, y - 36 * s], [x, y - 42 * s], [x, y - 4 * s]]); c.fillStyle = '#e7e1d4'; c.fill(); c.stroke();
  polyPath(c, [[x, y - 4 * s], [x, y - 42 * s], [x + 3.5 * s, y - 36 * s], [x + 5 * s, y - 4 * s]]); c.fillStyle = '#9d968a'; c.fill(); c.stroke();
  c.shadowColor = color; c.shadowBlur = 10;
  ellipse(c, x, y - 44 * s, 2.6 * s, 2.6 * s, color);
  c.shadowBlur = 0;
}
function drawRoad(c, a, b, s, color, alpha) {
  const t0 = 0.24, t1 = 0.76;
  const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], q = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
  c.save(); c.globalAlpha = alpha; c.lineCap = 'round';
  const seg = (lw, col, dy = 0, dash) => {
    c.setLineDash(dash || []); c.strokeStyle = col; c.lineWidth = lw;
    c.beginPath(); c.moveTo(p[0], p[1] + dy); c.lineTo(q[0], q[1] + dy); c.stroke();
  };
  seg(11 * s, 'rgba(0,0,0,.35)', 2.5 * s);
  seg(11 * s, color);
  seg(7.5 * s, '#6b4b2e');
  seg(4.5 * s, '#a07b52');
  seg(1.6 * s, '#cdb48d', 0, [2 * s, 4 * s]);
  c.setLineDash([]);
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  drawFlag(c, m[0] + 5 * s, m[1] - 1 * s, 11 * s, color);
  c.restore();
}

// ---------------------------------------------------------------- frame
function targetPoint(t) {
  if (t.type === 'hex') return geo.get(hk(t.h)).c;
  const a = geo.get(hk(t.a)).c, b = geo.get(hk(t.b)).c;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
function shownTargets() {
  if (drag) return drag.targets;
  if (S && S.phase === 'setup' && !S.awaitingHandoff && !ui.modal) return validTargets(S.setupPiece);
  return [];
}

function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!S || !view) return;
  buildCache();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(cache, 0, 0);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const s = view.scale, now = performance.now(), pulse = 0.5 + 0.5 * Math.sin(now / 260);
  let animate = false;

  // owned land
  for (const h of S.hexes) {
    if (h.owner === null) continue;
    const g = geo.get(hk(h)), col = S.players[h.owner].color;
    polyPath(ctx, g.inset);
    ctx.globalAlpha = 0.16; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.setLineDash([]); ctx.stroke();
  }
  // selected tile
  if (ui.selected) {
    const g = geo.get(ui.selected);
    if (g) { polyPath(ctx, g.top); ctx.lineWidth = 3.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }
  }
  // tiles that just produced
  if (ui.flash) {
    const age = now - ui.flash.t0;
    if (age < 2600) {
      animate = true;
      const a = 1 - age / 2600;
      for (const h of S.hexes) {
        if (!ui.flash.nums.includes(h.num)) continue;
        const g = geo.get(hk(h));
        polyPath(ctx, g.top);
        ctx.fillStyle = `rgba(255,230,140,${0.3 * a})`; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = `rgba(255,220,110,${a})`; ctx.stroke();
      }
    } else ui.flash = null;
  }
  // valid drop targets
  const targets = shownTargets();
  const color = S.players[S.current].color;
  if (targets.length) {
    animate = true;
    for (const t of targets) {
      const hover = drag && drag.hover && sameTarget(drag.hover, t);
      if (t.type === 'hex') {
        const g = geo.get(hk(t.h));
        polyPath(ctx, g.inset);
        ctx.fillStyle = hover ? 'rgba(255,255,255,.35)' : `rgba(255,255,255,${0.08 + 0.12 * pulse})`; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = hover ? color : 'rgba(255,255,255,.9)';
        ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      } else {
        const [x, y] = targetPoint(t);
        ctx.beginPath(); ctx.arc(x, y, (hover ? 9 : 6 + 2 * pulse) * s, 0, Math.PI * 2);
        ctx.fillStyle = hover ? color : 'rgba(255,255,255,.75)'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke();
      }
    }
  }
  // roads, then buildings from back to front
  const roads = S.roads.map(rd => ({ rd, a: geo.get(rd.a).c, b: geo.get(rd.b).c }))
    .sort((x, y) => (x.a[1] + x.b[1]) - (y.a[1] + y.b[1]));
  for (const { rd, a, b } of roads) drawRoad(ctx, a, b, s, S.players[rd.owner].color, 1);
  if (drag && drag.hover && drag.kind === 'road') {
    const t = drag.hover; drawRoad(ctx, geo.get(hk(t.a)).c, geo.get(hk(t.b)).c, s, color, 0.75);
  }
  const blds = S.hexes.filter(h => h.building).sort((a, b) => geo.get(hk(a)).wy - geo.get(hk(b)).wy);
  for (const h of blds) drawBuilding(ctx, h.building, geo.get(hk(h)).c, s, S.players[h.owner].color);
  if (drag && drag.hover && drag.kind !== 'road') {
    ctx.globalAlpha = 0.75; drawBuilding(ctx, drag.kind, geo.get(hk(drag.hover.h)).c, s, color); ctx.globalAlpha = 1;
  }
  if (animate) loop();
}
function drawBuilding(c, kind, [x, y], s, color) {
  const by = y - 2 * s;
  if (kind === 'village') drawVillage(c, x, by, s, color);
  else if (kind === 'keep') drawKeep(c, x, by + 4 * s, s, color);
  else if (kind === 'monument') drawMonument(c, x, by + 4 * s, s, color);
}
function loop() {
  if (rafOn) return;
  rafOn = true;
  requestAnimationFrame(() => { rafOn = false; draw(); });
}

function hexAtScreen(x, y) {
  if (!S || !view) return null;
  const sorted = S.hexes.slice().sort((a, b) => geo.get(hk(b)).wy - geo.get(hk(a)).wy);
  return sorted.find(h => inPoly(x, y, geo.get(hk(h)).top)) || null;
}

// ---------------------------------------------------------------- piece icons (supply tray & drag ghost)
function drawPieceIcon(canvas, kind, color, size) {
  const c = canvas.getContext("2d"), dpr = window.devicePixelRatio || 1;
  const w = size || canvas.clientWidth || 60, h = size || canvas.clientHeight || 48;
  canvas.width = w * dpr; canvas.height = h * dpr;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  const s = Math.min(w, h) / 34;
  if (kind === 'road') drawRoad(c, [w * 0.5 - 30 * s, h * 0.5 + 13 * s], [w * 0.5 + 30 * s, h * 0.5 - 9 * s], s * 1.1, color, 1);
  else drawBuilding(c, kind, [w / 2, h * (kind === 'village' ? 0.78 : 0.9)], s * (kind === 'monument' ? 0.62 : 0.9), color);
}

// ================================================================ dice (CSS 3D)
const FACE_ROT = { 1: [0, 0], 6: [0, 180], 2: [0, -90], 5: [0, 90], 3: [-90, 0], 4: [90, 0] };
const FACE_POS = { 1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 2: 'rotateY(90deg)', 5: 'rotateY(-90deg)', 3: 'rotateX(90deg)', 4: 'rotateX(-90deg)' };
const dieRot = [{ x: -20, y: 20 }, { x: -20, y: 20 }];
function initDice() {
  for (const i of [0, 1]) {
    const die = $('die' + i);
    die.innerHTML = [1, 2, 3, 4, 5, 6].map(n => `<div class="face" style="transform:${FACE_POS[n]} translateZ(27px)">${
      PIPS[n].map(([cx, cy]) => `<span class="pip" style="grid-column:${cx + 1};grid-row:${cy + 1}"></span>`).join('')}</div>`).join('');
  }
}
function setDie(i, n, spin) {
  const [bx, by] = FACE_ROT[n], r = dieRot[i];
  const tx = bx - 20, ty = by + 20;
  const nx = tx + 360 * Math.ceil((r.x - tx) / 360 + (spin ? 2 + rand(2) : 0));
  const ny = ty + 360 * Math.ceil((r.y - ty) / 360 + (spin ? 2 + rand(2) : 0));
  r.x = nx; r.y = ny;
  const die = $('die' + i);
  die.style.transition = spin ? '' : 'none';
  die.style.transform = `rotateX(${nx}deg) rotateY(${ny}deg)`;
}
function animateDice(d) {
  const tray = $('diceTray');
  tray.classList.remove('rolling'); void tray.offsetWidth; tray.classList.add('rolling');
  setDie(0, d[0], true); setDie(1, d[1], true);
}
function renderDice() {
  const tray = $('diceTray'), btn = $('rollBtn');
  const show = S && S.phase === 'play';
  tray.classList.toggle('hidden', !show);
  if (!show) return;
  const canRoll = !S.awaitingHandoff && !S.rolled && !ui.rolling && !ui.modal;
  btn.classList.toggle('hidden', !canRoll);
  if (!ui.rolling && tray.dataset.shown !== S.dice.join()) { setDie(0, S.dice[0], false); setDie(1, S.dice[1], false); }
  tray.dataset.shown = S.dice.join();
}

// ================================================================ panels
function renderTop() {
  const top = $('topbar');
  if (!S) { top.innerHTML = '<h1>⬢ Hexhold</h1>'; return; }
  const ev = S.phase === 'play' && S.event
    ? `<span class="eventPill"><b>${esc(S.event.name)}</b> — ${esc(S.event.text)}</span>` : '';
  top.innerHTML = `
    <h1>⬢ Hexhold</h1>
    <span class="round">${S.phase === 'setup' ? 'Setup' : S.phase === 'over' ? 'Game over' : 'Round ' + S.round}</span>
    ${ev}
    <div class="topBtns">
      <button class="small" data-act="rules">Rules</button>
      <button class="small" data-act="menu">New game</button>
    </div>`;
}

function renderPlayers() {
  const el = $('players');
  if (!S) { el.innerHTML = ''; return; }
  el.innerHTML = S.players.map((p, i) => {
    const vp = vpOf(i), active = i === S.current && S.phase !== 'over';
    const gain = S.lastGain && S.lastGain[i] ? S.lastGain[i] : null;
    return `<div class="pcard ${active ? 'active' : ''}" style="--pc:${p.color}">
      <div class="pname"><span class="dot"></span>${esc(p.name)}${S.greatest === i ? ' <span title="Greatest Realm">👑</span>' : ''}
        <span class="pvp"><b>${vp}</b>/${WIN_VP} VP</span></div>
      <div class="bar"><div style="width:${Math.min(100, vp / WIN_VP * 100)}%"></div></div>
      <div class="pres">${RES.map(r => `<span title="${RES_INFO[r].name}">${RES_INFO[r].icon} ${p.res[r]}${gain && gain[r] ? `<em>+${gain[r]}</em>` : ''}</span>`).join('')}</div>
      <div class="pmeta">⬢ ${hexCount(i)} tiles · 🛤 ${PIECES.road.supply - p.supply.road} roads</div>
    </div>`;
  }).join('');
}

function renderLeft() {
  const el = $('left');
  if (!S) { el.innerHTML = ''; return; }
  if (S.phase === 'over') {
    const w = S.players[S.winner];
    el.innerHTML = `<div class="card"><div class="winner" style="--pc:${w.color}">🏆 ${esc(w.name)} wins!</div>
      <p class="hint" style="text-align:center">${vpOf(S.winner)} victory points in ${S.round} rounds.</p>
      <button class="primary" style="width:100%" data-act="menu">Play again</button></div>`;
    return;
  }
  const p = cur();
  const status = S.phase === 'setup'
    ? `Setup: place a <b>${S.setupPiece === 'village' ? 'Village' : 'Road'}</b> (${S.setupStep < S.players.length ? 'first' : 'second'} of two).`
    : !S.rolled ? 'Roll the dice to start your turn.' : 'Build, trade or raid — then end your turn.';
  const tray = PIECE_ORDER.map(k => {
    const st = pieceState(k), P = PIECES[k];
    const cost = S.phase === 'setup' ? 'free' : (fmtRes(costOf(k)) || 'free');
    return `<div class="piece ${st.ok ? '' : 'disabled'}" data-piece="${k}" title="${esc(st.reason)}">
      <canvas class="picon" data-icon="${k}"></canvas>
      <div class="pinfo"><div class="ptitle">${P.name}${P.vp ? ` <span class="vpTag">${P.vp} VP</span>` : ''}</div>
        <div class="pcost">${cost}</div>
        <div class="pleft">${p.supply[k]} left${!st.ok && st.reason ? ` · ${esc(st.reason)}` : ''}</div></div>
    </div>`;
  }).join('');
  el.innerHTML = `
    <div class="card"><div class="who" style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}</div>
      <p class="hint">${status}</p>
      <div class="resRow">${RES.map(r => `<div class="res"><div class="ic">${RES_INFO[r].icon}</div><div class="n">${p.res[r]}</div><div class="lbl">${RES_INFO[r].name}</div></div>`).join('')}</div>
    </div>
    <div class="card"><h3>Your supply</h3>
      <p class="hint">Drag a piece onto a glowing spot on the map (or click it, then click the map).</p>
      <div class="tray">${tray}</div>
    </div>`;
  el.querySelectorAll('canvas[data-icon]').forEach(cnv => drawPieceIcon(cnv, cnv.dataset.icon, p.color));
}

function renderRight() {
  const el = $('right');
  if (!S) { el.innerHTML = ''; return; }
  const logHtml = `<div class="card grow"><h3>Chronicle</h3><div class="log">${S.log.map(l => `<div>${esc(l)}</div>`).join('')}</div></div>`;
  if (S.phase !== 'play') { el.innerHTML = selectedCard() + logHtml; return; }
  const p = cur(), rolled = S.rolled && !ui.rolling;
  const targets = rolled ? raidTargets() : [];
  const canRaid = rolled && !p.raidUsed && canPay(p, RAID_COST) && targets.length > 0;
  const raidTip = !rolled ? 'Roll first' : p.raidUsed ? 'Already raided this turn' : !targets.length ? 'No neighbor with resources' : '';
  el.innerHTML = `
    <div class="card"><h3>Actions</h3>
      <div class="btnGrid">
        <button data-act="openTrade" ${rolled ? '' : 'disabled'}>🤝 Trade with player</button>
        <button data-act="openBank" ${rolled ? '' : 'disabled'}>🏦 Bank ${bankRate()} : 1</button>
        <button class="wide" data-act="openRaid" ${canRaid ? '' : 'disabled'} title="${raidTip}">⚔️ Raid a neighbor (${fmtRes(RAID_COST)})</button>
        <button class="primary wide" data-act="endTurn" ${rolled ? '' : 'disabled'}>End turn ➜</button>
      </div>
    </div>
    ${selectedCard()}
    ${logHtml}`;
}

function selectedCard() {
  let body = '<p class="hint">Click a tile to inspect it.</p>';
  if (ui.selected) {
    const h = IDX.get(ui.selected), t = TERRAIN[h.terrain];
    const owner = h.owner !== null ? S.players[h.owner] : null;
    const y = yieldOf(h);
    body = `<b>${t.name}</b>${h.rich ? ' <span class="rich">★ rich</span>' : ''}
      <div class="hint">${t.res ? `Produces ${RES_INFO[t.res].icon} ${RES_INFO[t.res].name} when a <b>${h.num}</b> is rolled.` : h.terrain === 'lake' ? 'Villages next to a lake catch +1 🌾 at the start of each of your turns.' : 'Only a Monument can be raised here.'}</div>
      ${owner ? `<div class="hint" style="margin-top:6px"><span class="dot" style="--pc:${owner.color}"></span> ${esc(owner.name)}'s ${PIECES[h.building].name}${y ? ` · yields ${y.n} ${RES_INFO[y.res].icon} per match` : ''}</div>` : ''}`;
  }
  return `<div class="card"><h3>Selected tile</h3>${body}</div>`;
}

function renderHint() {
  const el = $('boardHint');
  let txt = '';
  if (S && !ui.modal && !S.awaitingHandoff) {
    const p = cur();
    if (S.phase === 'setup') txt = `<b style="color:${p.color}">${esc(p.name)}</b> — drag a <b>${S.setupPiece === 'village' ? 'Village' : 'Road'}</b> from your supply onto a glowing ${S.setupPiece === 'village' ? 'tile' : 'marker next to your new village'}.`;
    else if (S.phase === 'play' && !S.rolled && !ui.rolling) txt = `<b style="color:${p.color}">${esc(p.name)}</b> — roll the dice.`;
    else if (drag) txt = `Drop the ${PIECES[drag.kind].name} on a glowing ${drag.kind === 'road' ? 'marker' : 'tile'} · Esc to cancel`;
  }
  el.innerHTML = txt;
  el.classList.toggle('hidden', !txt);
}

function rulesHtml() {
  const c = k => fmtRes(PIECES[k].cost);
  return `<h2>How to play Hexhold</h2>
  <p><b>Goal:</b> be the first to reach <b>${WIN_VP} victory points</b> by settling the island.</p>
  <ul>
    <li><b>Setup:</b> in snake order (1→4, then 4→1) each player drags a <b>Village</b> onto a free tile, then a <b>Road</b> leading out of it. Everyone starts with ${fmtRes(START_RES)}.</li>
    <li><b>Each round</b> opens with an event (harvests, storms, markets, tax collectors…) that lasts the whole round.</li>
    <li><b>Start of your turn:</b> roll the two dice. Every tile whose number (shown as pips on its token) matches <i>either</i> die produces for its owner — Village 1, Keep 2, ★ rich tile +1. <b>Doubles</b> make matching tiles produce double. Villages beside a Lake also catch +1 🌾 at the start of your turn.</li>
    <li><b>Then, in any order:</b>
      <ul>
        <li><b>Road</b> (${c('road')}): links two neighbouring tiles. It must start from your land or the end of one of your roads, can't cross lakes and can't enter another player's tile.</li>
        <li><b>Village</b> (${c('village')}): on an empty tile reached by one of your roads — 1 VP.</li>
        <li><b>Keep</b> (${c('keep')}): replaces one of your Villages — 2 VP, produces double.</li>
        <li><b>Monument</b> (${c('monument')}): on Ruins reached by your road — 3 VP.</li>
        <li><b>Trade</b> with another player (both agree on screen) or with the bank at 3 : 1.</li>
        <li><b>Raid</b> once per turn (${fmtRes(RAID_COST)}): steal 1 random resource from a player next to your land or roads.</li>
      </ul></li>
    <li><b>Greatest Realm:</b> the first player with ${REALM_MIN}+ tiles gets +${REALM_BONUS} VP; another player takes it by owning strictly more.</li>
    <li>Click <b>End turn</b> and pass the PC on. The game saves automatically.</li>
  </ul>
  <div class="footer"><button class="primary" data-act="closeModal">Got it</button></div>`;
}

function renderOverlay() {
  const ov = $('overlay');
  let html = '';
  const m = ui.modal;
  if (!S || m === 'menu') {
    const saved = loadSave();
    const canContinue = saved && saved.phase !== 'over';
    const inputs = [];
    for (let i = 0; i < ui.count; i++) {
      inputs.push(`<div class="row"><span class="dot" style="--pc:${COLORS[i]}"></span>
        <input data-name="${i}" maxlength="16" placeholder="Player ${i + 1}" value="${esc(ui.names[i])}"></div>`);
    }
    html = `<div class="modal">
      <h2>⬢ Hexhold</h2>
      <p>Settle a wild island: roll for resources, lay roads, found villages, trade and raid. 2–4 players share one PC and take turns.</p>
      <div class="row">Players:
        ${[2, 3, 4].map(n => `<button class="small ${n === ui.count ? 'primary' : ''}" data-act="setCount" data-n="${n}">${n}</button>`).join('')}
      </div>
      <div class="playerInputs">${inputs.join('')}</div>
      <div class="footer">
        ${S && m === 'menu' ? '<button data-act="closeModal">Cancel</button>' : ''}
        ${canContinue && !S ? '<button data-act="continue">Continue saved game</button>' : ''}
        <button data-act="rules">Rules</button>
        <button class="primary" data-act="start">Start new game</button>
      </div></div>`;
  } else if (m === 'rules') {
    html = `<div class="modal">${rulesHtml()}</div>`;
  } else if (S.phase === 'play' && S.awaitingHandoff) {
    const p = cur();
    html = `<div class="modal handoff" style="--pc:${p.color}">
      <div class="round">Round ${S.round}</div>
      <div class="big">${esc(p.name)}'s turn</div>
      <p>Pass the PC to <b>${esc(p.name)}</b>.</p>
      <button class="primary" data-act="beginTurn">Start my turn</button></div>`;
  } else if (m && m.type === 'bank') {
    const p = cur(), rate = bankRate();
    const opt = sel => RES.map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${RES_INFO[r].icon} ${RES_INFO[r].name}</option>`).join('');
    html = `<div class="modal"><h2>🏦 Trade with the bank</h2>
      <p>Give ${rate} of one resource, get 1 of another. You have ${fmtRes(p.res) || 'nothing'}.</p>
      <div class="row">Give ${rate} <select data-field="give">${opt(m.give)}</select> for 1 <select data-field="get">${opt(m.get)}</select>
        <button class="primary" data-act="doBank" ${m.give !== m.get && p.res[m.give] >= rate ? '' : 'disabled'}>Trade</button></div>
      <div class="footer"><button data-act="closeModal">Done</button></div></div>`;
  } else if (m && m.type === 'trade') {
    const p = cur(), q = S.players[m.partner];
    const others = S.players.map((o, i) => i).filter(i => i !== S.current);
    const stepRow = (side, label, owner) => `<div class="stepper"><span>${label}</span>${RES.map(r => `
      <div class="cell"><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="-1" ${m[side][r] > 0 ? '' : 'disabled'}>−</button>
      <b>${m[side][r]}</b><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="1" ${m[side][r] < owner.res[r] ? '' : 'disabled'}>+</button></div>`).join('')}</div>`;
    const valid = RES.some(r => m.give[r]) || RES.some(r => m.get[r]);
    if (m.confirming) {
      html = `<div class="modal handoff" style="--pc:${q.color}"><h2>Trade offer</h2>
        <p><b>${esc(p.name)}</b> offers <b>${fmtRes(m.give) || 'nothing'}</b><br>for your <b>${fmtRes(m.get) || 'nothing'}</b>.</p>
        <div class="big" style="font-size:24px">${esc(q.name)}, do you accept?</div>
        <div class="footer" style="justify-content:center">
          <button data-act="declineTrade">Decline</button><button class="primary" data-act="acceptTrade">Accept</button></div></div>`;
    } else {
      html = `<div class="modal"><h2>🤝 Trade with a player</h2>
        <div class="row">Trade with <select data-field="partner">${others.map(i => `<option value="${i}" ${i === m.partner ? 'selected' : ''}>${esc(S.players[i].name)}</option>`).join('')}</select></div>
        <div class="stepper"><span></span>${RES.map(r => `<div class="head">${RES_INFO[r].icon} ${RES_INFO[r].name}</div>`).join('')}</div>
        ${stepRow('give', 'You give', p)}
        ${stepRow('get', 'You get', q)}
        <div class="footer"><button data-act="closeModal">Cancel</button>
          <button class="primary" data-act="proposeTrade" ${valid ? '' : 'disabled'}>Offer to ${esc(q.name)}</button></div></div>`;
    }
  } else if (m && m.type === 'raid') {
    const targets = raidTargets();
    html = `<div class="modal"><h2>⚔️ Raid a neighbor</h2>
      <p>Pay ${fmtRes(RAID_COST)} to steal 1 random resource from a player whose land touches your land or roads.</p>
      <div class="row">${targets.map(j => `<button data-act="raid" data-j="${j}" style="border-color:${S.players[j].color}">${esc(S.players[j].name)} (${resTotal(S.players[j])} cards)</button>`).join('')}</div>
      <div class="footer"><button data-act="closeModal">Cancel</button></div></div>`;
  }
  ov.innerHTML = html;
  ov.classList.toggle('hidden', !html);
}

function render() {
  if (S && (!view || layoutFor !== S)) layout();
  renderTop(); renderPlayers(); renderLeft(); renderRight(); renderOverlay(); renderHint(); renderDice();
  draw();
}

// ================================================================ drag & drop
let drag = null; // { kind, targets, hover, sx, sy, moved, sticky }
const ghost = $('ghost');

function startDrag(kind, e) {
  drag = { kind, targets: validTargets(kind), hover: null, sx: e.clientX, sy: e.clientY, moved: false, sticky: false };
  ghost.style.width = '86px'; ghost.style.height = '86px';
  drawPieceIcon(ghost, kind, cur().color, 86);
  ghost.classList.remove('hidden');
  moveGhost(e);
  document.body.classList.add('dragging');
  renderHint(); draw();
}
function moveGhost(e) { ghost.style.left = (e.clientX - 43) + 'px'; ghost.style.top = (e.clientY - 60) + 'px'; }
function endDrag() {
  drag = null;
  ghost.classList.add('hidden');
  document.body.classList.remove('dragging');
  renderHint(); draw();
}
function updateHover(e) {
  const rect = cv.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  let best = null, bestD = Infinity;
  if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
    const lim = (drag.kind === 'road' ? 0.55 : 0.85) * HS * view.scale;
    for (const t of drag.targets) {
      const [tx, ty] = targetPoint(t), d = Math.hypot(tx - x, (ty - y) * 1.3);
      if (d < lim && d < bestD) { best = t; bestD = d; }
    }
  }
  const changed = (best === null) !== (drag.hover === null) || (best && drag.hover && !sameTarget(best, drag.hover));
  drag.hover = best;
  if (changed) draw();
}

document.addEventListener('pointerdown', e => {
  const pc = e.target.closest('.piece');
  if (!pc) return;
  e.preventDefault();
  if (pc.classList.contains('disabled') || ui.modal) return;
  if (drag && drag.kind === pc.dataset.piece) { endDrag(); return; }
  startDrag(pc.dataset.piece, e);
});
window.addEventListener('pointermove', e => {
  if (!drag) return;
  moveGhost(e);
  if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
  updateHover(e);
});
window.addEventListener('pointerup', e => {
  if (!drag) return;
  if (!drag.moved && !drag.sticky) { drag.sticky = true; return; } // a click: piece follows the cursor until the next click
  updateHover(e);
  const { kind, hover } = drag;
  const overBoard = e.target === cv;
  endDrag();
  if (overBoard) ui.suppressClick = true;
  if (hover) place(kind, hover);
});

// ================================================================ input
const ACTIONS = {
  rules: () => { ui.prevModal = ui.modal; ui.modal = 'rules'; render(); },
  menu: () => { ui.modal = 'menu'; render(); },
  closeModal: () => { ui.modal = ui.modal === 'rules' && ui.prevModal === 'menu' ? 'menu' : null; ui.prevModal = null; render(); },
  setCount: d => { ui.count = +d.n; render(); },
  start: () => {
    const names = [];
    for (let i = 0; i < ui.count; i++) names.push(ui.names[i].trim() || `Player ${i + 1}`);
    newGame(names);
  },
  continue: () => { S = loadSave(); reindex(); ui.modal = null; render(); },
  beginTurn: () => beginTurn(),
  roll: () => rollDice(false),
  endTurn: () => endTurn(),
  openBank: () => { const p = cur(); ui.modal = { type: 'bank', give: RES.reduce((a, r) => p.res[r] > p.res[a] ? r : a, 'timber'), get: 'crystal' }; render(); },
  doBank: () => bankTrade(ui.modal.give, ui.modal.get),
  openTrade: () => {
    const partner = S.players.findIndex((_, i) => i !== S.current);
    ui.modal = { type: 'trade', partner, give: emptyRes(), get: emptyRes(), confirming: false }; render();
  },
  step: d => { ui.modal[d.side][d.res] += +d.d; render(); },
  proposeTrade: () => { ui.modal.confirming = true; render(); },
  acceptTrade: () => playerTrade(),
  declineTrade: () => { log(`${S.players[ui.modal.partner].name} declined ${cur().name}'s trade offer.`); ui.modal.confirming = false; save(); render(); },
  openRaid: () => { ui.modal = { type: 'raid' }; render(); },
  raid: d => raid(+d.j),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) { ACTIONS[b.dataset.act](b.dataset); return; }
  if (e.target === cv) {
    if (ui.suppressClick) { ui.suppressClick = false; return; }
    if (!S || ui.modal || S.awaitingHandoff) return;
    const rect = cv.getBoundingClientRect();
    const h = hexAtScreen(e.clientX - rect.left, e.clientY - rect.top);
    ui.selected = h ? hk(h) : null;
    renderRight(); draw();
  }
});

document.addEventListener('change', e => {
  const f = e.target.dataset.field;
  if (!f || !ui.modal) return;
  if (f === 'partner') { ui.modal.partner = +e.target.value; ui.modal.get = emptyRes(); }
  else ui.modal[f] = e.target.value;
  render();
});

document.addEventListener('input', e => {
  if (e.target.dataset.name !== undefined) ui.names[+e.target.dataset.name] = e.target.value;
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (drag) { endDrag(); return; }
    if (ui.modal && S && !(S.phase === 'play' && S.awaitingHandoff)) ACTIONS.closeModal();
  }
  if ((e.key === ' ' || e.key === 'Enter') && S && S.phase === 'play' && !S.awaitingHandoff && !S.rolled && !ui.modal && e.target.tagName !== 'INPUT') {
    e.preventDefault(); rollDice(false);
  }
});

new ResizeObserver(() => { if (S) { layout(); draw(); } }).observe($('boardWrap'));

initDice();
render();

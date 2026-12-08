'use strict';
// Hexhold — game rules and state. No drawing or page code lives here.

// ================================================================ constants
const RES = ['timber', 'brick', 'wool', 'grain', 'ore'];
const RES_INFO = {
  timber: { name: 'Timber', icon: '🪵' },
  brick:  { name: 'Brick',  icon: '🧱' },
  wool:   { name: 'Wool',   icon: '🐑' },
  grain:  { name: 'Grain',  icon: '🌾' },
  ore:    { name: 'Ore',    icon: '🪨' },
};
const TERRAIN = {
  forest:    { name: 'Forest',    res: 'timber' },
  hills:     { name: 'Hills',     res: 'brick' },
  pasture:   { name: 'Pasture',   res: 'wool' },
  fields:    { name: 'Fields',    res: 'grain' },
  mountains: { name: 'Mountains', res: 'ore' },
  desert:    { name: 'Desert',    res: null },
};
const TERRAIN_BAG = { forest: 4, pasture: 4, fields: 4, hills: 3, mountains: 3, desert: 1 }; // 19 tiles
const NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
// the big island for 5–6 players: 30 tiles, more numbers, harbours, cards and a bigger bank
const BIG = {
  terrain: { forest: 6, pasture: 6, fields: 6, hills: 5, mountains: 5, desert: 2 },
  numbers: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
  harbors: ['any', 'any', 'any', 'any', 'any', 'timber', 'brick', 'wool', 'wool', 'grain', 'ore'],
  bank: 24,
  extraDev: { knight: 6, roads: 1, harvest: 1, monopoly: 1 },
};
const MAX_PLAYERS = 6;

// ---------------------------------------------------------------- seasons and weather
// A season lasts a few rounds. Each round brings new weather. With "Affects play" switched on
// some of them change the rules a little; otherwise they only change how the island looks.
const ROUNDS_PER_SEASON = 3;
const SEASONS = [
  { key: 'spring', name: 'Spring', icon: '🌱', effect: 'Lambing: each Pasture gives 1 extra Wool to every Village or Town on it.' },
  { key: 'summer', name: 'Summer', icon: '☀️', effect: 'Fair weather: no change.' },
  { key: 'autumn', name: 'Autumn', icon: '🍂', effect: 'Harvest: each Fields tile gives 1 extra Grain to every Village or Town on it.' },
  { key: 'winter', name: 'Winter', icon: '❄️', effect: 'Frozen fields: Fields produce nothing.' },
];
const WEATHER = {
  clear: { name: 'Clear skies', icon: '🌤️', effect: '' },
  rain:  { name: 'Rain', icon: '🌧', effect: '' },
  fog:   { name: 'Fog', icon: '🌫️', effect: 'The Bandit gets lost in the fog: moving it steals nothing.' },
  storm: { name: 'Storm', icon: '⛈️', effect: 'Harbours are closed: every bank trade is 4:1.' },
  snow:  { name: 'Snow', icon: '🌨️', effect: '' },
};
const WEATHER_ODDS = {       // per season: how likely each kind of weather is
  spring: { clear: 4, rain: 4, fog: 2, storm: 1 },
  summer: { clear: 7, rain: 1, storm: 2 },
  autumn: { clear: 3, rain: 3, fog: 3, storm: 2 },
  winter: { clear: 3, snow: 5, fog: 2, storm: 1 },
};
const THEMES = {
  classic:  { name: 'Green isle' },
  tropical: { name: 'Tropical' },
  northern: { name: 'Northern' },
  volcanic: { name: 'Volcanic' },
};
// weather: off | look | play. between: with 5–6 players, everyone may build after each turn.
// map: 'random' or 'mine' (the island made in the map editor, carried in mapData)
const DEFAULT_OPTS = { fair: false, weather: 'look', theme: 'classic', between: true, map: 'random' };
const COSTS = {
  road:    { timber: 1, brick: 1 },
  village: { timber: 1, brick: 1, wool: 1, grain: 1 },
  town:    { grain: 2, ore: 3 },
  dev:     { wool: 1, grain: 1, ore: 1 },
};
const PIECES = {
  road:    { name: 'Road',    vp: 0, supply: 15 },
  village: { name: 'Village', vp: 1, supply: 5 },
  town:    { name: 'Town',    vp: 2, supply: 4 },
};
const PIECE_ORDER = ['road', 'village', 'town'];
const DEV = {
  knight:   { name: 'Knight',          count: 14, text: 'Move the Bandit and steal 1 card from a player next to its new tile. Counts toward Largest Army.' },
  vp:       { name: 'Victory Point',   count: 5,  text: 'Worth 1 victory point. Kept hidden until it wins you the game.' },
  roads:    { name: 'Road Building',   count: 2,  text: 'Place 2 roads for free.' },
  harvest:  { name: 'Harvest Festival', count: 2, text: 'Take any 2 resources from the bank.' },
  monopoly: { name: 'Monopoly',        count: 2,  text: 'Name a resource. Every other player gives you all they have of it.' },
};
const BANK_START = 19, WIN_VP = 10, ROAD_MIN = 5, ARMY_MIN = 3, HAND_LIMIT = 7;
// player colours: the first six are the defaults for seats 1–6, the rest can be picked instead
const COLORS = ['#d8443a', '#3b78d8', '#ece3cf', '#3c9a4c', '#e8892b', '#8a5bd0', '#8b5a3c', '#e070a8'];
const COLOR_NAMES = ['Red', 'Blue', 'White', 'Green', 'Orange', 'Purple', 'Brown', 'Pink'];
const SAVE_KEY = 'hexhold-save-v3';
const SQ3 = Math.sqrt(3);
const AXIAL = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

// ================================================================ helpers
const rand = n => Math.floor(Math.random() * n);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const emptyRes = () => ({ timber: 0, brick: 0, wool: 0, grain: 0, ore: 0 });
const fmtRes = o => RES.filter(r => o[r]).map(r => `${o[r]} ${RES_INFO[r].icon}`).join('  ');
const canPay = (p, c) => RES.every(r => p.res[r] >= (c[r] || 0));
const resTotal = p => RES.reduce((s, r) => s + p.res[r], 0);
const sumRes = o => RES.reduce((s, r) => s + (o[r] || 0), 0);
const pips = n => (n ? 6 - Math.abs(7 - n) : 0);

let S = null;          // the saved game state
let onChange = () => {};  // set by the UI
let quiet = false;          // true while a move is computed for the network: no saving, no redrawing
let localSave = true;       // false in an online game: the room is the save

// ================================================================ board geometry
// The normal island: 19 land tiles in rows of 3-4-5-4-3. The big island (5–6 players): 30 tiles
// in rows of 3-4-5-6-5-4-3. Tiles are pointy-topped, radius 1.
// Corners ("spots") hold villages and towns; sides ("edges") hold roads.
// GEO is rebuilt when a game on the other island is loaded (see useBoard).
function makeGeo(big) {
  const hexes = [];
  const widths = big ? [3, 4, 5, 6, 5, 4, 3] : [3, 4, 5, 4, 3], mid = (widths.length - 1) / 2;
  widths.forEach((w, row) => {
    const r = row - mid;
    // the first q of the row, chosen so every row is centred on the same line
    const q0 = Math.round(-(w - 1) / 2 - r / 2 + (big ? -0.5 : 0));
    for (let k = 0; k < w; k++) hexes.push({ q: q0 + k, r });
  });
  const shift = big ? SQ3 / 2 : 0;
  hexes.forEach((h, i) => { h.id = i; h.x = SQ3 * (h.q + h.r / 2) + shift; h.z = 1.5 * h.r; h.verts = []; h.edges = []; h.nbrs = []; });
  const verts = [], edges = [], vmap = new Map(), emap = new Map();
  const vid = (x, z) => {
    const k = Math.round(x * 1000) + ',' + Math.round(z * 1000);
    if (!vmap.has(k)) { vmap.set(k, verts.length); verts.push({ id: verts.length, x, z, hexes: [], adj: [], edges: [], harbor: null }); }
    return vmap.get(k);
  };
  for (const h of hexes) {
    for (let i = 0; i < 6; i++) {
      const a = (60 * i - 30) * Math.PI / 180;
      const v = vid(h.x + Math.cos(a), h.z + Math.sin(a));
      h.verts.push(v); verts[v].hexes.push(h.id);
    }
    for (let i = 0; i < 6; i++) {
      const a = h.verts[i], b = h.verts[(i + 1) % 6], k = Math.min(a, b) + '-' + Math.max(a, b);
      if (!emap.has(k)) {
        const e = edges.length;
        emap.set(k, e);
        edges.push({ id: e, a, b, hexes: [], x: (verts[a].x + verts[b].x) / 2, z: (verts[a].z + verts[b].z) / 2 });
        verts[a].edges.push(e); verts[b].edges.push(e); verts[a].adj.push(b); verts[b].adj.push(a);
      }
      const e = emap.get(k);
      edges[e].hexes.push(h.id); h.edges.push(e);
    }
  }
  const hidx = new Map(hexes.map(h => [h.q + ',' + h.r, h.id]));
  for (const h of hexes) h.nbrs = AXIAL.map(([dq, dr]) => hidx.get((h.q + dq) + ',' + (h.r + dr))).filter(x => x !== undefined);
  const coast = edges.filter(e => e.hexes.length === 1).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  return { big: !!big, hexes, verts, edges, coast };
}
let GEO = makeGeo(false);
function useBoard(big) { if (GEO.big !== !!big) GEO = makeGeo(big); }
const otherEnd = (e, v) => (GEO.edges[e].a === v ? GEO.edges[e].b : GEO.edges[e].a);

// ================================================================ map generation
// Always: a red 6 or 8 never touches another, and equal numbers don't touch.
// A fair map also spreads things out: no two tiles of one kind side by side, no corner richer than
// 12 dots, and every resource gets a share of the dots that matches how many tiles it has.
// fixed: a terrain list to keep (the map editor's "Shuffle numbers"): only the numbers are placed.
function genMap(fair, fixed) {
  const H = GEO.hexes, pairs = [];
  H.forEach(h => h.nbrs.forEach(n => { if (n > h.id) pairs.push([h.id, n]); }));
  const corners = GEO.verts.filter(v => v.hexes.length === 3).map(v => v.hexes);
  const bag = [];
  for (const [t, n] of Object.entries(GEO.big ? BIG.terrain : TERRAIN_BAG)) for (let i = 0; i < n; i++) bag.push(t);
  let numbers = GEO.big ? BIG.numbers : NUMBER_BAG;
  if (fixed) {                 // as many numbers as there are land tiles, from the usual set
    const L = fixed.filter(t => t !== 'desert').length, base = numbers;
    numbers = Array.from({ length: L }, (_, k) => base[k % base.length]);
  }
  const red = n => n === 6 || n === 8;
  const avgPips = numbers.reduce((s, n) => s + pips(n), 0) / numbers.length;

  // swap two places at random and keep the swap unless it makes things worse
  function settle(arr, cost, steps) {
    let c = cost(arr);
    for (let s = 0; s < steps && c > 0; s++) {
      const i = rand(arr.length), j = rand(arr.length);
      if (i === j || arr[i] === arr[j]) continue;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      const c2 = cost(arr);
      if (c2 <= c) c = c2; else [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return c;
  }
  const terrainCost = t => pairs.reduce((s, [a, b]) => s + (t[a] === t[b] ? 1 : 0), 0);
  for (let tries = 0; ; tries++) {
    const terrain = fixed ? fixed.slice() : shuffle(bag.slice());
    if (fair && !fixed) settle(terrain, terrainCost, 4000);
    const land = H.filter(h => terrain[h.id] !== 'desert').map(h => h.id);
    const nums = shuffle(numbers.slice());
    const numAt = arr => { const m = new Array(H.length).fill(0); land.forEach((id, k) => { m[id] = arr[k]; }); return m; };
    const numberCost = arr => {
      const m = numAt(arr);
      let c = 0;
      for (const [a, b] of pairs) {
        if (red(m[a]) && red(m[b])) c += 10;
        else if (m[a] && m[a] === m[b]) c += 4;
      }
      if (fair) {
        for (const hx of corners) { const p = hx.reduce((s, id) => s + pips(m[id]), 0); if (p > 12) c += (p - 12) * 2; }
        const per = {};
        land.forEach(id => { const r = terrain[id]; per[r] = per[r] || [0, 0]; per[r][0] += pips(m[id]); per[r][1]++; });
        for (const [p, n] of Object.values(per)) { const off = Math.abs(p - n * avgPips) - n * 0.55; if (off > 0) c += off * 2; }
      }
      return c;
    };
    const c = settle(nums, numberCost, 12000);
    if (c === 0 || tries > 30) {
      const m = numAt(nums);
      return H.map(h => ({ terrain: terrain[h.id], num: m[h.id] }));
    }
  }
}
function genHarbors() {
  const types = shuffle((GEO.big ? BIG.harbors : ['any', 'any', 'any', 'any', ...RES]).slice());
  // spread evenly round the coast, never two harbours on one corner
  const L = GEO.coast.length, n = types.length, base = Math.floor(L / n);
  const gaps = shuffle(types.map((_, i) => base + (i < L - base * n ? 1 : 0)));
  let at = rand(L);
  return types.map((type, i) => { const e = GEO.coast[at % L].id; at += gaps[i]; return { edge: e, type }; });
}
// Get the board ready for the game in S: the right island, and its harbours on the corners.
function applyHarbors() {
  if (S) useBoard(S.big);
  GEO.verts.forEach(v => { v.harbor = null; });
  if (!S) return;
  for (const h of S.harbors) { const e = GEO.edges[h.edge]; GEO.verts[e.a].harbor = h.type; GEO.verts[e.b].harbor = h.type; }
}

// ================================================================ state queries
const cur = () => S.players[S.current];
const buildingAt = v => S.buildings[v] || null;
const roadOwner = e => (S.roads[e] === undefined ? null : S.roads[e]);
const countPieces = (i, kind) => Object.values(S.buildings).filter(b => b.owner === i && b.kind === kind).length;
const roadCount = i => Object.values(S.roads).filter(o => o === i).length;
const hiddenVP = i => S.players[i].dev.filter(c => c.type === 'vp').length;
function publicVP(i) {
  return countPieces(i, 'village') + 2 * countPieces(i, 'town') + (S.longest === i ? 2 : 0) + (S.army === i ? 2 : 0);
}
const totalVP = i => publicVP(i) + hiddenVP(i);
function log(msg) { S.log.unshift(msg); if (S.log.length > 150) S.log.length = 150; }
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ } }
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.v === 3 ? s : null; } catch (e) { return null; }
}
function changed() { if (quiet) return; if (localSave) save(); onChange(); }

// distance rule: a spot is free when it and every neighbouring spot are empty
const spotFree = v => !buildingAt(v) && GEO.verts[v].adj.every(a => !buildingAt(a));
function roadOK(e, i) {
  if (roadOwner(e) !== null) return false;
  const E = GEO.edges[e];
  return [E.a, E.b].some(v => {
    const b = buildingAt(v);
    if (b) return b.owner === i;                         // own building: yes; someone else's blocks
    return GEO.verts[v].edges.some(x => x !== e && roadOwner(x) === i);
  });
}
const villageOK = (v, i) => spotFree(v) && GEO.verts[v].edges.some(e => roadOwner(e) === i);

// ---------------------------------------------------------------- seasons and weather
const opts = () => ({ ...DEFAULT_OPTS, ...((S && S.opts) || {}) });
const weatherOn = () => !!S && opts().weather !== 'off';
const weatherRules = () => !!S && opts().weather === 'play';
function seasonOf(round) { return SEASONS[Math.floor(Math.max(0, round - 1) / ROUNDS_PER_SEASON) % SEASONS.length]; }
const season = () => (S && S.phase !== 'setup' ? seasonOf(S.round) : SEASONS[0]);
const weather = () => (weatherOn() && S.weather) || 'clear';
const ruleNow = (kind, key) => weatherRules() && (kind === 'season' ? season().key === key : weather() === key);
function rollWeather() {
  if (!weatherOn()) { S.weather = 'clear'; return; }
  const odds = WEATHER_ODDS[season().key];
  let x = Math.random() * Object.values(odds).reduce((a, b) => a + b, 0);
  let w = 'clear';
  for (const [k, n] of Object.entries(odds)) { if ((x -= n) < 0) { w = k; break; } }
  if (w === 'snow' && opts().theme === 'tropical') w = 'rain';      // no snow in the tropics
  S.weather = w;
}
// a new round: maybe a new season, and new weather. Both are announced in the log.
function newRound() {
  if (!weatherOn()) return;
  const was = S.round > 1 ? seasonOf(S.round - 1) : null, now = season();
  if (was !== now) log(`${now.icon} ${now.name} comes to the island.${weatherRules() && now.key !== 'summer' ? ' ' + now.effect : ''}`);
  const before = S.weather;
  rollWeather();
  const w = WEATHER[S.weather];
  if (S.weather !== before || was !== now) log(`${w.icon} ${w.name}.${weatherRules() && w.effect ? ' ' + w.effect : ''}`);
}

function rateFor(i, r) {
  if (ruleNow('weather', 'storm')) return 4;
  let rate = 4;
  for (const [v, b] of Object.entries(S.buildings)) {
    if (b.owner !== i) continue;
    const h = GEO.verts[v].harbor;
    if (h === 'any') rate = Math.min(rate, 3);
    else if (h === r) rate = 2;
  }
  return rate;
}

// The spots a piece can go on right now. A target is { type: 'v' | 'e' | 'h', id }.
function validTargets(kind) {
  if (!S || S.phase === 'over' || S.awaitingHandoff) return [];
  const i = S.current, V = GEO.verts, E = GEO.edges;
  if (S.phase === 'setup') {
    if (kind !== S.setupPiece) return [];
    if (kind === 'village') return V.filter(v => spotFree(v.id)).map(v => ({ type: 'v', id: v.id }));
    return V[S.setupVertex].edges.filter(e => roadOwner(e) === null).map(id => ({ type: 'e', id }));
  }
  const pend = S.pending;
  if (pend) {
    if (pend.type === 'roads' && kind === 'road') return E.filter(e => roadOK(e.id, i)).map(e => ({ type: 'e', id: e.id }));
    if (pend.type === 'bandit' && kind === 'bandit') return GEO.hexes.filter(h => h.id !== S.bandit).map(h => ({ type: 'h', id: h.id }));
    return [];
  }
  if (!S.rolled) return [];
  if (kind === 'road') return E.filter(e => roadOK(e.id, i)).map(e => ({ type: 'e', id: e.id }));
  if (kind === 'village') return V.filter(v => villageOK(v.id, i)).map(v => ({ type: 'v', id: v.id }));
  if (kind === 'town') return V.filter(v => { const b = buildingAt(v.id); return b && b.owner === i && b.kind === 'village'; }).map(v => ({ type: 'v', id: v.id }));
  return [];
}

// Whether a piece in the supply tray can be picked up, and why not.
function pieceState(kind) {
  const p = cur();
  if (kind === 'bandit') return { ok: !!(S.pending && S.pending.type === 'bandit'), reason: '' };
  if (S.awaitingHandoff) return { ok: false, reason: '' };
  if (S.phase === 'setup') return { ok: kind === S.setupPiece, reason: kind === S.setupPiece ? '' : 'Not this step' };
  if (p.supply[kind] <= 0) return { ok: false, reason: 'None left' };
  const free = S.pending && S.pending.type === 'roads' && kind === 'road';
  if (S.pending && !free) return { ok: false, reason: '' };
  if (!S.rolled && !free) return { ok: false, reason: 'Roll first' };
  if (!free && !canPay(p, COSTS[kind])) {
    const need = RES.filter(r => p.res[r] < (COSTS[kind][r] || 0)).map(r => `${COSTS[kind][r] - p.res[r]}${RES_INFO[r].icon}`).join(' ');
    return { ok: false, reason: 'Still need ' + need };
  }
  if (!validTargets(kind).length) return { ok: false, reason: 'No free spot' };
  return { ok: true, reason: '' };
}
const sameTarget = (a, b) => !!a && !!b && a.type === b.type && a.id === b.id;

// ================================================================ new game
// names: one per player. colors: their colours (default: seat order). o: options (see DEFAULT_OPTS).
// bots: per player '' for a person, or a computer level ('normal', 'easy'; see bot.js).
// More than 4 players play on the big island.
function newGame(names, colors, o, bots) {
  const big = names.length > 4;
  useBoard(big);
  o = { ...DEFAULT_OPTS, ...(o || {}) };
  const { mapData, ...keep } = o;            // a custom island is used here, not stored in the options
  o = keep;
  const custom = o.map === 'mine' && mapOK(mapData, big);
  const tiles = custom ? mapData.map(t => ({ terrain: t.terrain, num: t.terrain === 'desert' ? 0 : t.num })) : genMap(o.fair);
  if (!custom) o.map = 'random';
  // the Bandit starts on a Desert, or on the tile that produces least if there is none
  let desert = tiles.findIndex(t => t.terrain === 'desert');
  if (desert < 0) desert = tiles.reduce((b, t, k) => (pips(t.num) < pips(tiles[b].num) ? k : b), 0);
  const deck = [];
  for (const [t, d] of Object.entries(DEV)) for (let k = 0; k < d.count + (big ? BIG.extraDev[t] || 0 : 0); k++) deck.push(t);
  const bank = big ? BIG.bank : BANK_START;
  S = {
    v: 3, seed: rand(1e9), big, opts: o, weather: 'clear',
    players: names.map((name, i) => ({
      name, color: (colors && colors[i]) || COLORS[i], res: emptyRes(),
      supply: { road: PIECES.road.supply, village: PIECES.village.supply, town: PIECES.town.supply },
      dev: [], knights: 0,
      ...(bots && bots[i] ? { bot: bots[i] } : {}),     // (no undefined values: the online database refuses them)
    })),
    tiles, harbors: genHarbors(), bandit: desert,
    buildings: {}, roads: {},
    bank: { timber: bank, brick: bank, wool: bank, grain: bank, ore: bank },
    deck: shuffle(deck),
    phase: 'setup', setupStep: 0, setupPiece: 'village', setupVertex: null,
    current: 0, turn: 0, round: 0, rolled: false, dice: [3, 4], devPlayed: false,
    pending: null, awaitingHandoff: false,
    longest: null, army: null, roadLens: names.map(() => 0),
    log: [], winner: null, lastRoll: null,
  };
  applyHarbors();
  if (big) log('Five or six players: the big island, with more tiles, harbours and cards.');
  log('A new island rises from the sea. In turn, each player places a Village on a corner and a Road beside it — then a second pair in reverse order.');
  changed();
}
// Is this a playable island of the right size? Every land tile needs a number from 2 to 12 (not 7).
function mapOK(m, big) {
  return Array.isArray(m) && m.length === (big ? 30 : 19) && m.every(t => t && TERRAIN[t.terrain]
    && (t.terrain === 'desert' || (Number.isInteger(t.num) && t.num >= 2 && t.num <= 12 && t.num !== 7)));
}
function setupOrder() { const n = S.players.length, f = [...Array(n).keys()]; return f.concat(f.slice().reverse()); }

// ================================================================ placing pieces
function place(kind, t) {
  if (!validTargets(kind).some(x => sameTarget(x, t))) return false;
  if (kind !== 'bandit' && S.phase !== 'setup' && !pieceState(kind).ok) return false;
  const i = S.current, p = cur();
  if (kind === 'bandit') { moveBandit(t.id); return true; }
  if (S.phase === 'setup') { setupPlace(kind, t); return true; }
  const free = S.pending && S.pending.type === 'roads' && kind === 'road';
  if (!free) payBank(p, COSTS[kind]);
  if (kind === 'road') {
    S.roads[t.id] = i; p.supply.road--;
    log(`${p.name} built a Road${free ? ' (free)' : ''}.`);
    if (free) {
      S.pending.left--;
      if (S.pending.left <= 0 || p.supply.road <= 0 || !validTargets('road').length) S.pending = null;
    }
  } else if (kind === 'village') {
    S.buildings[t.id] = { owner: i, kind: 'village' }; p.supply.village--;
    log(`${p.name} founded a Village.`);
  } else if (kind === 'town') {
    S.buildings[t.id] = { owner: i, kind: 'town' }; p.supply.town--; p.supply.village++;
    log(`${p.name} grew a Village into a Town.`);
  }
  updateLongest();
  checkWin();
  changed();
  return true;
}
function payBank(p, cost) { for (const r of RES) { const n = cost[r] || 0; p.res[r] -= n; S.bank[r] += n; } }
function takeBank(p, r, n) { const k = Math.min(n, S.bank[r]); S.bank[r] -= k; p.res[r] += k; return k; }

function setupPlace(kind, t) {
  const i = S.current, p = cur(), order = setupOrder();
  if (kind === 'village') {
    S.buildings[t.id] = { owner: i, kind: 'village' }; p.supply.village--;
    S.setupVertex = t.id; S.setupPiece = 'road';
    if (S.setupStep >= S.players.length) {           // second village: collect from every tile around it
      const got = emptyRes();
      for (const h of GEO.verts[t.id].hexes) { const r = TERRAIN[S.tiles[h].terrain].res; if (r) got[r] += takeBank(p, r, 1); }
      log(`${p.name} placed a second Village and collected ${fmtRes(got) || 'nothing'}.`);
    } else log(`${p.name} placed a Village.`);
  } else {
    S.roads[t.id] = i; p.supply.road--;
    log(`${p.name} placed a Road.`);
    S.setupStep++; S.setupPiece = 'village'; S.setupVertex = null;
    if (S.setupStep >= order.length) {
      S.phase = 'play'; S.current = 0; S.turn = 1; S.round = 1;
      S.awaitingHandoff = true; S.rolled = false;
      log('Setup is done. Let the game begin!');
      newRound();
    } else S.current = order[S.setupStep];
  }
  updateLongest();
  changed();
}

// ================================================================ turns and dice
function beginTurn() {
  S.awaitingHandoff = false;
  log(`— Round ${S.round}: ${cur().name}'s turn —`);
  checkWin();
  changed();
}

// Apply a dice roll. The UI animates the dice first, then calls this.
function doRoll(d) {
  if (S.rolled || S.pending || S.awaitingHandoff || S.phase !== 'play') return;
  S.dice = d; S.rolled = true;
  const sum = d[0] + d[1], p = cur();
  S.lastRoll = { sum, gains: null, blocked: null, turn: S.turn };
  if (sum === 7) {
    log(`${p.name} rolled 7 — the Bandit strikes!`);
    const queue = [], need = {};
    S.players.forEach((q, j) => { const n = resTotal(q); if (n > HAND_LIMIT) { queue.push(j); need[j] = Math.floor(n / 2); } });
    if (queue.length) {
      S.pending = { type: 'discard', queue, need };
      log(`Too many cards: ${queue.map(j => `${S.players[j].name} must return ${need[j]}`).join(', ')}.`);
    } else S.pending = { type: 'bandit', from: 'seven' };
  } else {
    produce(sum);
  }
  changed();
}

function produce(sum) {
  const demand = {}; // res -> { player: n }
  let blocked = null, frozen = false;
  // the season: frozen fields in winter, an extra card per building at harvest and lambing time
  const extra = ruleNow('season', 'autumn') ? 'grain' : ruleNow('season', 'spring') ? 'wool' : null;
  GEO.hexes.forEach(h => {
    const t = S.tiles[h.id], r = TERRAIN[t.terrain].res;
    if (t.num !== sum || !r) return;
    const owed = {};
    for (const v of h.verts) { const b = buildingAt(v); if (b) owed[b.owner] = (owed[b.owner] || 0) + (b.kind === 'town' ? 2 : 1) + (r === extra ? 1 : 0); }
    if (h.id === S.bandit) { if (Object.keys(owed).length) blocked = h.id; return; }
    if (r === 'grain' && ruleNow('season', 'winter')) { if (Object.keys(owed).length) frozen = true; return; }
    demand[r] = demand[r] || {};
    for (const [j, n] of Object.entries(owed)) demand[r][j] = (demand[r][j] || 0) + n;
  });
  const gains = {};
  const notes = [];
  for (const [r, who] of Object.entries(demand)) {
    const players = Object.keys(who), total = players.reduce((s, j) => s + who[j], 0);
    if (total <= S.bank[r]) players.forEach(j => give(j, r, who[j]));
    else if (players.length === 1) give(players[0], r, S.bank[r]);
    else notes.push(`The bank is short of ${RES_INFO[r].name}, so nobody gets any.`);
  }
  function give(j, r, n) {
    if (n <= 0) return;
    const got = takeBank(S.players[j], r, n);
    gains[j] = gains[j] || emptyRes(); gains[j][r] += got;
  }
  S.lastRoll.gains = gains; S.lastRoll.blocked = blocked;
  const parts = Object.entries(gains).map(([j, g]) => `${S.players[j].name} +${fmtRes(g)}`);
  log(`${cur().name} rolled ${sum}. ${parts.length ? parts.join(' · ') : 'Nobody produces.'}`);
  if (blocked !== null) log(`The Bandit blocks the ${TERRAIN[S.tiles[blocked].terrain].name} (${sum}).`);
  if (frozen) log(`❄️ The Fields (${sum}) are frozen: no Grain in winter.`);
  notes.forEach(log);
}

function discard(j, sel) {
  const pend = S.pending;
  if (!pend || pend.type !== 'discard' || !pend.queue.includes(j)) return false;   // any order: online everyone discards at once
  const q = S.players[j];
  if (sumRes(sel) !== pend.need[j] || RES.some(r => (sel[r] || 0) > q.res[r] || (sel[r] || 0) < 0)) return false;
  payBank(q, sel);
  log(`${q.name} returned ${pend.need[j]} cards to the bank.`);
  pend.queue = pend.queue.filter(x => x !== j);
  if (!pend.queue.length) S.pending = { type: 'bandit', from: 'seven' };
  changed();
  return true;
}

function banditVictims(h) {
  const set = new Set();
  for (const v of GEO.hexes[h].verts) { const b = buildingAt(v); if (b && b.owner !== S.current && resTotal(S.players[b.owner]) > 0) set.add(b.owner); }
  return [...set];
}
function moveBandit(h) {
  S.bandit = h;
  const t = S.tiles[h];
  log(`${cur().name} moved the Bandit to the ${TERRAIN[t.terrain].name}${t.num ? ` (${t.num})` : ''}.`);
  const victims = banditVictims(h);
  if (victims.length && ruleNow('weather', 'fog')) { S.pending = null; log('🌫️ The Bandit is lost in the fog and steals nothing.'); }
  else if (victims.length === 0) S.pending = null;
  else if (victims.length === 1) { S.pending = null; steal(victims[0], true); }
  else S.pending = { type: 'steal', victims };
  changed();
}
function steal(j, auto) {
  if (!auto && (!S.pending || S.pending.type !== 'steal' || !S.pending.victims.includes(j))) return null;
  const q = S.players[j], p = cur();
  const cards = RES.flatMap(r => Array(q.res[r]).fill(r));
  let got = null;
  if (cards.length) { got = cards[rand(cards.length)]; q.res[got]--; p.res[got]++; }
  log(`${p.name} stole a card from ${q.name}.`);
  S.lastSteal = { by: S.current, from: j, res: got, turn: S.turn };
  if (!auto) { S.pending = null; changed(); }
  return got;
}

// ---------------------------------------------------------------- building between turns
// With 5–6 players a turn comes round slowly, so after each turn the other players, in order,
// may build and buy development cards (no trading, no cards played, no dice). A player only
// gets a go if they can afford something; a win counts at the start of their own turn.
const canBuildNow = () => PIECE_ORDER.some(k => pieceState(k).ok) || canBuyDev();
function canBuildBetween(j) {
  const was = S.current;
  S.current = j;
  try { return canBuildNow(); } finally { S.current = was; }
}
function startBetween() {
  const n = S.players.length, from = S.current;
  const queue = [];
  for (let k = 1; k < n; k++) queue.push((from + k) % n);
  S.between = { from, queue };
  S.rolled = true; S.devPlayed = true; S.offer = null;
  return nextBuilder();
}
// hand the build phase to the next queued player who can afford something; false when none is left
function nextBuilder() {
  const b = S.between;
  while (b.queue.length && !canBuildBetween(b.queue[0])) b.queue.shift();
  if (!b.queue.length) { S.between = null; S.current = b.from; return false; }
  S.current = b.queue[0];
  log(`🔨 Between turns: ${cur().name} may build.`);
  return true;
}
// the player building between turns is done
function passBuild() {
  if (!S.between || S.pending || S.phase !== 'play') return;
  S.between.queue.shift();
  if (!nextBuilder()) nextTurn();
  else changed();
}

function endTurn() {
  if (S.between) { passBuild(); return; }
  if (!S.rolled || S.pending || S.phase !== 'play') return;
  if (S.big && opts().between && S.phase === 'play' && startBetween()) { changed(); return; }
  nextTurn();
}
function nextTurn() {
  S.current = (S.current + 1) % S.players.length;
  S.turn++;
  if (S.current === 0) { S.round++; newRound(); }
  S.rolled = false; S.devPlayed = false; S.awaitingHandoff = true; S.lastRoll = null;
  S.offer = null;
  changed();
}

function checkWin() {
  if (S.phase !== 'play' || S.between) return;      // building between turns: the win counts on their own turn
  const i = S.current;
  if (totalVP(i) >= WIN_VP) {
    S.phase = 'over'; S.winner = i; S.pending = null;
    const h = hiddenVP(i);
    log(`🏆 ${cur().name} reaches ${totalVP(i)} victory points${h ? ` (revealing ${h} Victory Point card${h > 1 ? 's' : ''})` : ''} and wins!`);
  }
}

// ================================================================ longest road & largest army
function longestRoad(i) {
  const mine = Object.keys(S.roads).filter(e => S.roads[e] === i).map(Number);
  if (!mine.length) return 0;
  const used = new Set();
  let best = 0;
  const blocked = v => { const b = buildingAt(v); return b && b.owner !== i; };
  function walk(v, len) {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;               // someone else's building cuts the road here
    for (const e of GEO.verts[v].edges) {
      if (used.has(e) || S.roads[e] !== i) continue;
      used.add(e); walk(otherEnd(e, v), len + 1); used.delete(e);
    }
  }
  const starts = new Set();
  mine.forEach(e => { starts.add(GEO.edges[e].a); starts.add(GEO.edges[e].b); });
  starts.forEach(v => walk(v, 0));
  return best;
}
function updateLongest() {
  const lens = S.players.map((_, i) => longestRoad(i));
  S.roadLens = lens;
  const max = Math.max(...lens), top = lens.map((l, i) => i).filter(i => lens[i] === max);
  const was = S.longest;
  if (was !== null && lens[was] >= ROAD_MIN && lens[was] === max) return;   // holder keeps it on a tie
  S.longest = max >= ROAD_MIN && top.length === 1 ? top[0] : null;
  if (S.longest !== was) {
    if (S.longest !== null) log(`🛤 ${S.players[S.longest].name} now has the Longest Road (${max}).`);
    else log('🛤 Nobody holds the Longest Road now.');
  }
}
function updateArmy() {
  const p = cur(), i = S.current;
  if (S.army === i || p.knights < ARMY_MIN) return;
  if (S.army === null || p.knights > S.players[S.army].knights) {
    S.army = i;
    log(`⚔️ ${p.name} now has the Largest Army (${p.knights} knights).`);
  }
}

// ================================================================ development cards
function canBuyDev() {
  return S.phase === 'play' && S.rolled && !S.pending && !S.awaitingHandoff && S.deck.length > 0 && canPay(cur(), COSTS.dev);
}
function buyDev() {
  if (!canBuyDev()) return null;
  const p = cur();
  payBank(p, COSTS.dev);
  const type = S.deck.pop();
  p.dev.push({ type, turn: S.turn });
  log(`${p.name} bought a Development card.`);
  checkWin();
  changed();
  return type;
}
// Why a card can't be played right now ('' means it can).
function devBlock(card) {
  if (card.type === 'vp') return 'Counts automatically';
  if (S.phase !== 'play' || S.awaitingHandoff) return 'Not now';
  if (S.pending) return 'Finish the current step first';
  if (S.between) return 'Not between turns';
  if (S.devPlayed) return 'One card per turn';
  if (card.turn === S.turn) return 'Bought this turn';
  if (card.type === 'roads' && (cur().supply.road <= 0 || !GEO.edges.some(e => roadOK(e.id, S.current)))) return 'No room for a road';
  return '';
}
function playDev(type, arg) {
  const p = cur(), idx = p.dev.findIndex(c => c.type === type && !devBlock(c));
  if (idx < 0) return false;
  if (type === 'harvest' && (!arg || !RES.includes(arg.a) || !RES.includes(arg.b))) return false;
  if (type === 'monopoly' && (!arg || !RES.includes(arg.res))) return false;
  p.dev.splice(idx, 1);
  S.devPlayed = true;
  if (type === 'knight') {
    p.knights++;
    log(`${p.name} played a Knight.`);
    updateArmy();
    S.pending = { type: 'bandit', from: 'knight' };
  } else if (type === 'roads') {
    log(`${p.name} played Road Building.`);
    S.pending = { type: 'roads', left: Math.min(2, p.supply.road) };
    if (!validTargets('road').length) S.pending = null;
  } else if (type === 'harvest') {
    const got = emptyRes();
    got[arg.a] += takeBank(p, arg.a, 1); got[arg.b] += takeBank(p, arg.b, 1);
    log(`${p.name} played Harvest Festival and took ${fmtRes(got) || 'nothing (the bank is empty)'}.`);
  } else if (type === 'monopoly') {
    let n = 0;
    S.players.forEach((q, j) => { if (j !== S.current) { n += q.res[arg.res]; p.res[arg.res] += q.res[arg.res]; q.res[arg.res] = 0; } });
    log(`${p.name} played Monopoly on ${RES_INFO[arg.res].name} and collected ${n}.`);
  }
  checkWin();
  changed();
  return true;
}

// ================================================================ trading
function bankTrade(give, get) {
  const p = cur(), rate = rateFor(S.current, give);
  if (!S.rolled || S.pending || S.between || give === get || p.res[give] < rate || S.bank[get] < 1) return false;
  p.res[give] -= rate; S.bank[give] += rate;
  p.res[get]++; S.bank[get]--;
  log(`${p.name} traded ${rate} ${RES_INFO[give].icon} with the bank for 1 ${RES_INFO[get].icon}.`);
  changed();
  return true;
}
function tradeValid(j, give, get) {
  const p = cur(), q = S.players[j];
  if (!S.rolled || S.pending || S.between || j === S.current) return false;
  if (!sumRes(give) || !sumRes(get)) return false;                  // no gifts
  if (RES.some(r => give[r] && get[r])) return false;               // no swapping like for like
  return RES.every(r => p.res[r] >= (give[r] || 0) && q.res[r] >= (get[r] || 0));
}
function playerTrade(j, give, get) {
  if (!tradeValid(j, give, get)) return false;
  const p = cur(), q = S.players[j];
  for (const r of RES) { p.res[r] += (get[r] || 0) - (give[r] || 0); q.res[r] += (give[r] || 0) - (get[r] || 0); }
  log(`${p.name} traded ${fmtRes(give)} to ${q.name} for ${fmtRes(get)}.`);
  changed();
  return true;
}

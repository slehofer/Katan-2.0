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
const COLORS = ['#d8443a', '#3b78d8', '#ece3cf', '#3c9a4c'];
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

// ================================================================ fixed board geometry
// 19 land tiles (axial radius 2) and a ring of 18 sea tiles. Tiles are pointy-topped, radius 1.
// Corners ("spots") hold villages and towns; sides ("edges") hold roads.
const GEO = (() => {
  const hexes = [], sea = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 3; q++) {
    const d = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    const h = { q, r, x: SQ3 * (q + r / 2), z: 1.5 * r };
    if (d <= 2) hexes.push(h); else if (d === 3) sea.push(h);
  }
  hexes.forEach((h, i) => { h.id = i; h.verts = []; h.edges = []; h.nbrs = []; });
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
  return { hexes, sea, verts, edges, coast };
})();
const otherEnd = (e, v) => (GEO.edges[e].a === v ? GEO.edges[e].b : GEO.edges[e].a);

// ================================================================ map generation
function genMap() {
  for (;;) {
    const bag = [];
    for (const [t, n] of Object.entries(TERRAIN_BAG)) for (let i = 0; i < n; i++) bag.push(t);
    shuffle(bag);
    for (let attempt = 0; attempt < 3000; attempt++) {
      const nums = shuffle(NUMBER_BAG.slice());
      let k = 0;
      const tiles = GEO.hexes.map(h => ({ terrain: bag[h.id], num: bag[h.id] === 'desert' ? 0 : nums[k++] }));
      const strictSame = attempt < 1500;
      const bad = GEO.hexes.some(h => h.nbrs.some(n => {
        const a = tiles[h.id].num, b = tiles[n].num;
        return ((a === 6 || a === 8) && (b === 6 || b === 8)) || (strictSame && a && a === b);
      }));
      if (!bad) return tiles;
    }
  }
}
function genHarbors() {
  const types = shuffle(['any', 'any', 'any', 'any', ...RES]);
  const gaps = shuffle([3, 3, 4, 3, 3, 4, 3, 3, 4]);   // 30 coast edges, never two harbours on one corner
  let at = rand(GEO.coast.length);
  return types.map((type, i) => { const e = GEO.coast[at % GEO.coast.length].id; at += gaps[i]; return { edge: e, type }; });
}
function applyHarbors() {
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

function rateFor(i, r) {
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
function newGame(names) {
  const tiles = genMap();
  const desert = tiles.findIndex(t => t.terrain === 'desert');
  const deck = [];
  for (const [t, d] of Object.entries(DEV)) for (let k = 0; k < d.count; k++) deck.push(t);
  S = {
    v: 3, seed: rand(1e9),
    players: names.map((name, i) => ({
      name, color: COLORS[i], res: emptyRes(),
      supply: { road: PIECES.road.supply, village: PIECES.village.supply, town: PIECES.town.supply },
      dev: [], knights: 0,
    })),
    tiles, harbors: genHarbors(), bandit: desert,
    buildings: {}, roads: {},
    bank: { timber: BANK_START, brick: BANK_START, wool: BANK_START, grain: BANK_START, ore: BANK_START },
    deck: shuffle(deck),
    phase: 'setup', setupStep: 0, setupPiece: 'village', setupVertex: null,
    current: 0, turn: 0, round: 0, rolled: false, dice: [3, 4], devPlayed: false,
    pending: null, awaitingHandoff: false,
    longest: null, army: null, roadLens: names.map(() => 0),
    log: [], winner: null, lastRoll: null,
  };
  applyHarbors();
  log('A new island rises from the sea. In turn, each player places a Village on a corner and a Road beside it — then a second pair in reverse order.');
  changed();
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
  let blocked = null;
  GEO.hexes.forEach(h => {
    const t = S.tiles[h.id], r = TERRAIN[t.terrain].res;
    if (t.num !== sum || !r) return;
    const owed = {};
    for (const v of h.verts) { const b = buildingAt(v); if (b) owed[b.owner] = (owed[b.owner] || 0) + (b.kind === 'town' ? 2 : 1); }
    if (h.id === S.bandit) { if (Object.keys(owed).length) blocked = h.id; return; }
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
  if (victims.length === 0) S.pending = null;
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

function endTurn() {
  if (!S.rolled || S.pending || S.phase !== 'play') return;
  S.current = (S.current + 1) % S.players.length;
  S.turn++;
  if (S.current === 0) S.round++;
  S.rolled = false; S.devPlayed = false; S.awaitingHandoff = true; S.lastRoll = null;
  S.offer = null;
  changed();
}

function checkWin() {
  if (S.phase !== 'play') return;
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
  if (!S.rolled || S.pending || give === get || p.res[give] < rate || S.bank[get] < 1) return false;
  p.res[give] -= rate; S.bank[give] += rate;
  p.res[get]++; S.bank[get]--;
  log(`${p.name} traded ${rate} ${RES_INFO[give].icon} with the bank for 1 ${RES_INFO[get].icon}.`);
  changed();
  return true;
}
function tradeValid(j, give, get) {
  const p = cur(), q = S.players[j];
  if (!S.rolled || S.pending || j === S.current) return false;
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

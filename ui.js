'use strict';
// Hexhold — screen layout, dialogs, drag & drop, input and online rooms.
// The 3D map fills the window, with the dice lying on the table. Floating on top: the player
// strip (top), the left panel (dice, buying, trading), the bottom bar (this player's cards,
// what they can buy, End turn), the points counter (right), a side drawer (cards / log / bank)
// and a small card for the selected tile.
//
// Two ways to play:
//   on one PC   every player uses this screen in turn; "me" is whoever's turn it is
//   online      every device is one player ("me" is this device's seat) and the game state
//               lives in a shared room (see net.js). Every move goes through act().

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const OPTS_KEY = 'hexhold-opts';
function loadBots() {
  try { const b = JSON.parse(localStorage.getItem('hexhold-bots')); if (Array.isArray(b) && b.length === 6) return b; } catch (e) { /* none saved */ }
  return ['', '', '', '', '', ''];
}
function loadOpts() { try { return { ...DEFAULT_OPTS, ...JSON.parse(localStorage.getItem(OPTS_KEY)) }; } catch (e) { return { ...DEFAULT_OPTS }; } }
const ui = {
  modal: null, names: ['', '', '', '', '', ''], colors: [0, 1, 2, 3, 4, 5], opts: loadOpts(),
  bots: loadBots(),                   // per menu row: '' = a person, else a computer level (bot.js)
  viewer: null, botTimer: 0, botBusy: false,   // on one PC: whose hand shows while computers play
  count: 3, rolling: false, selected: null, drag: null, discard: null,
  seenSteal: null, toastTimer: 0, drawer: null, winnerClosed: false, prevHand: null, seenGain: null,
  seenTurn: null, seenRoll: null,
  online: null,                       // { code, room, seat, unwatch } while in an online room
  oname: '', ocode: '', notice: '', connected: true,
  menuTab: null,                      // start panel: 'local' or 'online' (null = whichever fits)
};
const resIcon = r => icon(r, RES_INFO[r].name);
const costHtml = c => RES.filter(r => c[r]).map(r => `<span class="cost">${c[r] > 1 ? c[r] : ''}${resIcon(r)}</span>`).join('');
// a piece to buy, drawn in its owner's colour
const pieceIcon = (k, color = '') => `<span class="pic" style="--pc:${color}">${icon({ road: 'pRoad', village: 'pVillage', town: 'pTown', bandit: 'pBandit' }[k])}</span>`;
const isWide = () => window.innerWidth > 860;

// ---------------------------------------------------------------- who is looking at this screen
const isOnline = () => !!(S && ui.online && ui.online.room && ui.online.room.status === 'playing');
// On one PC "me" is whoever's turn it is, or, while a computer plays, the person who played last.
const meIdx = () => (isOnline() ? ui.online.seat : S ? (S.players[S.current].bot ? viewerIdx() : S.current) : 0);
function viewerIdx() {
  if (ui.viewer !== null && S.players[ui.viewer] && !S.players[ui.viewer].bot) return ui.viewer;
  const h = S.players.findIndex(p => !p.bot);
  return h < 0 ? 0 : h;
}
const me = () => S.players[meIdx()];
const myTurn = () => (isOnline() ? S.current === ui.online.seat : !S.players[S.current].bot);
// "Your" online or for a player called You (the tutorial), else "Name’s"
const whose = p => (isOnline() || p.name === 'You' ? 'Your' : esc(p.name) + '’s');
const dot = p => `<span class="dot" style="--pc:${p.color}"></span>`;
const whoHtml = p => `<span class="who">${dot(p)}<b>${esc(p.name)}</b></span>`;

function canAct() { return S && S.phase === 'play' && myTurn() && S.rolled && !S.pending && !ui.rolling && !S.awaitingHandoff; }
function myPieceState(k) {
  if (!myTurn()) return { ok: false, reason: `Wait for your turn: ${cur().name} is playing` };
  return pieceState(k);
}

// ---------------------------------------------------------------- making a move
// After a move: if the turn passed on, the next player starts straight away.
function settle() { if (S && S.phase === 'play' && S.awaitingHandoff) beginTurn(); }

// Run a move. On one PC it simply happens. Online it runs inside a room transaction on the
// latest shared state, so it can't clash with a move from another device; every device then
// sees the new state through its room watcher. Returns a promise of fn's result.
function act(fn) {
  if (!S) return Promise.resolve();
  if (!isOnline()) {
    let r;
    quiet = true;
    try { r = fn(); settle(); } finally { quiet = false; }
    changed();
    return Promise.resolve(r);
  }
  let r;
  return Net.update(ui.online.code, room => {
    if (!room || room.status !== 'playing' || !room.S) return;   // abort
    S = room.S;
    quiet = true;
    try { r = fn(); settle(); if (S.log.length > 60) S.log.length = 60; } finally { quiet = false; }
    room.S = S;
    return room;
  }).then(res => { if (res.room) adoptRoom(res.room); return r; })
    .catch(e => { toast('Connection problem: ' + esc(e.message || e)); render(); });
}

// ================================================================ top strip
function renderTop() {
  const phase = !S ? '' : S.phase === 'setup' ? 'Setup' : S.phase === 'over' ? 'Game over' : 'Round ' + S.round;
  let chips = '';
  if (S) {
    const over = S.phase === 'over';
    const gk = S.lastRoll && S.lastRoll.gains ? S.lastRoll.turn + ':' + S.lastRoll.sum : null;
    const fresh = gk && gk !== ui.seenGain;
    chips = S.players.map((p, i) => {
      const vp = over ? totalVP(i) : publicVP(i), active = i === S.current && !over;
      const g = S.lastRoll && S.lastRoll.gains && S.lastRoll.gains[i];
      const you = isOnline() && i === ui.online.seat;
      const tip = `${p.name}${you ? ' (you)' : ''}: ${vp} of ${WIN_VP} points shown · ${resTotal(p)} resource cards · ${p.dev.length} development cards · ${p.knights} knights played · longest road ${S.roadLens[i]}`;
      return `<div class="chip ${active ? 'active' : ''} ${you ? 'you' : ''}" style="--pc:${p.color}" title="${esc(tip)}">
        <span class="dot"></span><span class="nm">${esc(p.name)}${you ? ' <small>you</small>' : ''}${p.bot ? ' <span title="Computer player">🤖</span>' : ''}</span>
        <span class="vp">${vp}</span>
        <span class="mini">🂠 ${resTotal(p)} · 📜 ${p.dev.length}</span>
        ${S.longest === i ? '<span class="badge" title="Longest Road: +2 points">🛤</span>' : ''}
        ${S.army === i ? '<span class="badge" title="Largest Army: +2 points">⚔️</span>' : ''}
        ${g ? `<span class="gain ${fresh ? 'fresh' : ''}">+${fmtRes(g)}</span>` : ''}
      </div>`;
    }).join('');
    if (gk) ui.seenGain = gk;
  }
  const room = ui.online ? `<span class="net ${ui.connected ? '' : 'off'}" title="${ui.connected ? 'Online room' : 'Connection lost: trying again…'}">● ${ui.online.code}</span>` : '';
  $('topbar').innerHTML = pict(`
    <div class="brand"><span class="name" role="img" aria-label="Hexhold"><span class="msH"></span>exhold</span><small>${phase}</small>${weatherChip()}${room}</div>
    <div class="chips ${S && S.players.length > 4 ? 'many' : ''}">${chips}</div>
    <div class="topBtns">
      ${S ? `<button class="iconBtn ${ui.drawer === 'log' ? 'primary' : ''}" data-act="drawer" data-tab="log" title="Game log">📖 <span class="lbl">Log</span></button>` : ''}
      <button class="iconBtn musicBtn ${Music.on ? "" : "off"}" data-act="music" title="${Music.on ? "Sound on: click to mute" : "Sound off: click to turn on"}">${Music.on ? "🔊" : "🔇"}</button>
      <button class="iconBtn" data-act="rules" title="Rules">? <span class="lbl">Rules</span></button>
      <button class="iconBtn" data-act="menu" title="Menu">☰ <span class="lbl">Menu</span></button>
    </div>`);
}

// The season and weather, next to the round. The tooltip says what they do to the rules.
function weatherChip() {
  if (!S || !weatherOn() || S.phase === 'setup') return '';
  const s = season(), w = WEATHER[weather()], rules = weatherRules();
  const tip = [`${s.name}, round ${(S.round - 1) % ROUNDS_PER_SEASON + 1} of ${ROUNDS_PER_SEASON}. ${w.name}.`];
  if (rules) {
    if (s.key !== 'summer') tip.push(s.effect);
    if (w.effect) tip.push(w.effect);
    if (tip.length === 1) tip.push('No effect on the rules right now.');
  } else tip.push('Weather only changes the look in this game.');
  const live = rules && (s.key !== 'summer' || w.effect);
  return `<span class="wx ${live ? 'live' : ''}" data-act="weatherInfo" title="${esc(tip.join(' '))}">${s.icon}<span class="lbl"> ${s.name}</span> · ${w.icon}</span>`;
}
function weatherText() {
  const s = season(), w = WEATHER[weather()];
  const parts = [`<b>${s.icon} ${s.name}</b> (round ${(S.round - 1) % ROUNDS_PER_SEASON + 1} of ${ROUNDS_PER_SEASON}) · <b>${w.icon} ${w.name}</b>`];
  if (weatherRules()) {
    if (s.key !== 'summer') parts.push(s.effect);
    if (w.effect) parts.push(w.effect);
    if (parts.length === 1) parts.push('Nothing changes the rules right now.');
  } else parts.push('In this game the weather only changes how the island looks.');
  return parts.join('<br>');
}

// ================================================================ what to do now
function waitingText() {
  const pend = S.pending, who = whoHtml(cur());
  if (pend && pend.type === 'discard') {
    const names = pend.queue.filter(j => j !== meIdx()).map(j => whoHtml(S.players[j])).join(', ');
    return names ? `Waiting for ${names} to return cards…` : '';
  }
  if (S.phase === 'setup') return `${who} is placing a ${S.setupPiece === 'village' ? 'Village' : 'Road'}…`;
  if (ui.rolling) return `${who} is rolling…`;
  if (pend && pend.type === 'bandit') return `${who} is moving the Bandit…`;
  if (pend && pend.type === 'steal') return `${who} is choosing who to rob…`;
  if (pend && pend.type === 'roads') return `${who} is building free roads…`;
  if (S.between) return `🔨 ${who} may build between turns…`;
  if (!S.rolled) return `${who} is about to roll…`;
  return `${who} is building and trading…`;
}

// What to do now, at the right end of the bottom bar: End turn, or the Bandit to move.
// (On a phone, with no side panel, the Roll button lives here too.)
function ctxHtml() {
  const pend = S.pending, wide = isWide();
  if (!myTurn()) return `<div class="ctxText">⏳ ${waitingText()}</div>`;
  if (S.phase === 'setup') {
    const second = S.setupStep >= S.players.length;
    return S.setupPiece === 'village'
      ? `<div class="ctxText">Place your ${second ? 'second' : 'first'} <b>Village</b> on a glowing corner.<small>${second ? 'It collects 1 card from every tile it touches.' : 'Villages can never stand right next to each other.'}</small></div>`
      : `<div class="ctxText">Now place a <b>Road</b> on a side touching that Village.</div>`;
  }
  if (pend && pend.type === 'bandit') {
    return `<div class="banditSlot"><div class="ccard piece bandit ready" data-piece="bandit" title="Drag the Bandit to a new tile">
        ${pieceIcon('bandit')}<div class="nm">Bandit</div></div>
      <div class="ctxText">Move the <b>Bandit</b> to another tile.<small>Drag it, or click a glowing tile.</small></div></div>`;
  }
  if (pend && pend.type === 'roads') return `<div class="ctxText">Road Building: place <b>${pend.left}</b> free road${pend.left > 1 ? 's' : ''}.<small>Drag the Road onto a glowing side.</small></div>`;
  if (pend && pend.type === 'discard') return `<div class="ctxText">⏳ ${waitingText() || 'Returning cards…'}</div>`;
  if (pend) return `<div class="ctxText">Waiting…</div>`;
  if (ui.rolling) return wide ? `<button class="bigBtn endBtn" disabled>End turn ➜</button><div class="ctxText tip"><small>🎲 Rolling…</small></div>`
    : `<button class="bigBtn" disabled>🎲 Rolling…</button>`;
  if (!S.rolled) return wide
    ? `<button class="bigBtn endBtn" disabled title="Roll the dice first">End turn ➜</button><div class="ctxText tip"><small>← Roll the dice first (left).</small></div>`
    : `<button class="bigBtn primary pulse" data-act="roll">🎲 Roll dice</button>`;
  if (S.between) return `<button class="bigBtn primary endBtn" data-act="endTurn" title="Let the next player build, or start the next turn">Done building ➜</button>
    <div class="ctxText tip"><small>🔨 Between turns: build or buy cards. No trading.</small></div>`;
  const offer = S.offer && S.offer.from === meIdx()
    ? `<div class="ctxText"><small>🤝 Waiting for ${whoHtml(S.players[S.offer.to])}… <button class="small" data-act="withdrawOffer">Withdraw</button></small></div>`
    : '<div class="ctxText tip"><small>Build, trade or buy cards first.</small></div>';
  return `<button class="bigBtn primary endBtn" data-act="endTurn">End turn ➜</button>${offer}`;
}

// ================================================================ building costs
// One row per thing you can buy: its cost as resource tokens (lit = you hold that card),
// and whether that player can pay for it right now. Click or drag a row to build it.

// Is there anywhere on the map player i could put this piece (cards and dice aside)?
function hasSpot(kind, i) {
  if (kind === 'road') return GEO.edges.some(e => roadOK(e.id, i));
  if (kind === 'village') return GEO.verts.some(v => villageOK(v.id, i));
  return GEO.verts.some(v => { const b = buildingAt(v.id); return b && b.owner === i && b.kind === 'village'; });
}
function costRows(i) {
  const p = S.players[i];
  const items = [['road', 'Road', 0], ['village', 'Village', 1], ['town', 'Town', 2], ['dev', 'Dev. card', 0]];
  return items.map(([k, name, vp]) => {
    const cost = COSTS[k], need = RES.filter(r => cost[r]);
    const afford = Math.min(...need.map(r => Math.floor(p.res[r] / cost[r])));
    const left = k === 'dev' ? S.deck.length : p.supply[k];
    const can = Math.min(afford, left);
    const toks = need.map(r => Array.from({ length: cost[r] }, (_, n) => `<span class="tok ${p.res[r] > n ? 'on' : ''}">${resIcon(r)}</span>`).join('')).join('');
    const missing = need.filter(r => p.res[r] < cost[r]).map(r => `${cost[r] - p.res[r]}${resIcon(r)}`).join(' ');
    // enough cards, but nowhere on the map to put it yet?
    const noSpot = can > 0 && k !== 'dev' && S.phase === 'play' && !hasSpot(k, i);
    const spotNote = { road: 'no free side next to your roads', village: 'build roads to a free corner first', town: 'no Village left to upgrade' }[k];
    const mark = can > 0 ? `<span class="ok">✓${can > 1 ? ' ×' + can : ''}</span>` : '';
    const note = noSpot ? `<div class="note">Cards ready · ${spotNote}</div>`
      : can > 0 ? '' : left <= 0 ? `<div class="note">${k === 'dev' ? 'Deck is empty' : 'None left'}</div>`
      : `<div class="note">Need ${missing}</div>`;
    const tip = `${name}: ${need.map(r => `${cost[r]} ${RES_INFO[r].name}`).join(' + ')}${k === 'town' ? ' (upgrades one of your Villages)' : ''}`;
    const icon = k === 'dev' ? '<span class="devIc">📜</span>' : pieceIcon(k, p.color);
    // what a click does: pick the piece up, or buy the card
    let use = '', live = false;
    if (i === meIdx()) {
      if (k === 'dev') { live = myTurn() && canBuyDev(); use = live ? 'data-act="buyDev"' : ''; }
      else { const st = myPieceState(k); live = st.ok; use = `data-piece="${k}" data-reason="${esc(st.reason || '')}"${st.ok ? '' : ' data-off="1"'}`; }
    }
    return `<div class="costRow ${noSpot ? 'cards' : can > 0 ? 'can' : ''} ${live ? 'go' : ''}" ${use} title="${esc(tip)}">${icon}
      <div class="cn"><div><b>${name}</b>${vp ? ` <span class="vpTag">${vp} VP</span>` : ''}</div><div class="toks">${toks}</div>${note}</div>
      <div class="st">${mark}</div></div>`;
  }).join('');
}

// two dice faces drawn with pips, for the result in the side panel
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieFace = (n, red) => `<span class="die ${red ? 'red' : ''}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<i class="${PIPS[n].includes(k) ? 'on' : ''}"></i>`).join('')}</span>`;
function diceHtml() {
  if (S.phase === 'setup') return '<div class="ctxText"><small>The dice come out once everyone has placed their first pieces.</small></div>';
  const mine = myTurn();
  if (ui.rolling) return `<button class="bigBtn rollBtn" disabled>🎲 Rolling…</button>`;
  if (!S.rolled) {
    if (!mine) return `<div class="ctxText">⏳ ${whoHtml(cur())} is about to roll…</div>`;
    const blocked = S.pending || S.awaitingHandoff;
    return `<button class="bigBtn primary pulse rollBtn" data-act="roll" ${blocked ? 'disabled' : ''} title="Space bar">🎲 Roll dice</button>
      <div class="ctxText"><small>Space bar works too. You may play a Knight first.</small></div>`;
  }
  const [a, b] = S.dice, sum = a + b;
  return `<div class="rolled ${sum === 7 ? 'seven' : ''}">${dieFace(a)}${dieFace(b, true)}<span class="eq">=</span><b>${sum}</b></div>
    <div class="ctxText"><small>${sum === 7 ? 'A 7: the Bandit moves, and big hands lose half.' : `Every tile showing ${sum} produced.`}</small></div>`;
}
// The panel on the left: roll the dice, buy things, trade.
function renderLeft() {
  const el = $('leftPanel');
  if (!S || S.phase === 'over' || !isWide()) { el.classList.add('hidden'); return; }
  const i = meIdx(), ready = canAct() && !S.between, why = !myTurn() ? 'Not your turn' : S.between ? 'No trading between turns' : 'Roll the dice first';
  const best = S.phase === 'play' ? Math.min(...RES.map(r => rateFor(i, r))) : 4;
  const who = isOnline() || me().name === 'You' ? 'you' : esc(me().name);
  el.innerHTML = pict(`
    <div class="lpSec diceSec"><div class="costHead">🎲 Dice</div>${diceHtml()}</div>
    <div class="lpSec"><div class="costHead">What ${who} can buy${S.phase === 'setup' ? '<small>Setup pieces are free</small>' : '<small>Click or drag to build</small>'}</div>${costRows(i)}</div>
    ${S.phase === 'play' ? `<div class="lpSec tradeSec"><div class="costHead">Trade</div>
      <button data-act="openTrade" ${ready ? '' : 'disabled'} title="${ready ? 'Trade with another player' : why}">🤝 With players</button>
      <button data-act="openBank" ${ready ? '' : 'disabled'} title="${ready ? 'Trade with the bank' : why}">⚓ Bank <span class="count">${best}:1</span></button></div>` : ''}`);
  el.classList.remove('hidden');
}

// ================================================================ the bottom bar
// One row of same-size cards: your resources and development cards, then what you can buy,
// then End turn (or the Bandit to move).
const DEV_ICON = { knight: 'helm', vp: 'crown', roads: 'road', harvest: 'basket', monopoly: 'chest' };
function renderDock() {
  const dock = $('dock');
  if (!S || S.phase === 'over') { dock.classList.add('hidden'); ui.prevHand = null; return; }
  const i = meIdx(), p = me(), mine = myTurn(), wide = isWide();
  // which resource counts went up since the last look at this player's hand
  const prev = ui.prevHand && ui.prevHand.who === i ? ui.prevHand.res : null;
  ui.prevHand = { who: i, res: { ...p.res } };
  const hand = RES.map(r => `<div class="ccard rcard r-${r} ${p.res[r] ? '' : 'zero'} ${prev && p.res[r] > prev[r] ? 'up' : ''}" title="${RES_INFO[r].name}: ${p.res[r]}">
      <span class="ic">${resIcon(r)}</span><span class="lbl">${RES_INFO[r].name}</span><span class="n">${p.res[r]}</span></div>`).join('');

  // development cards in hand, one card per kind
  const groups = {};
  p.dev.forEach(c => { (groups[c.type] = groups[c.type] || []).push(c); });
  const devs = Object.keys(DEV).filter(t => groups[t]).map(t => {
    const cards = groups[t], playable = mine && t !== 'vp' && cards.find(c => !devBlock(c));
    const block = t === 'vp' ? 'Counts toward your score automatically' : playable ? '' : mine ? devBlock(cards[0]) : 'Only on your turn';
    const tip = `${DEV[t].name}: ${DEV[t].text}${block ? ` (${block})` : ' Click to play it.'}`;
    return `<button class="ccard devCard d-${t} ${playable ? 'play' : ''} ${t === 'vp' ? 'vp' : ''}" ${playable ? `data-act="playDev" data-type="${t}"` : ''} title="${esc(tip)}">
      <span class="ic">${icon(DEV_ICON[t])}</span><span class="lbl">${DEV[t].name}</span>
      ${cards.length > 1 ? `<span class="n">${cards.length}</span>` : ''}
      <span class="tag">${t === 'vp' ? '+1 VP' : playable ? 'Play' : esc(block.replace('Bought this turn', 'New'))}</span></button>`;
  }).join('') || `<div class="ccard devCard none" title="Development cards you buy show up here">
      <span class="ic">📜</span><span class="lbl">No development cards</span></div>`;

  const pend = S.pending;
  const readyKind = S.phase === 'setup' ? S.setupPiece : pend && pend.type === 'roads' ? 'road' : null;
  const pieces = PIECE_ORDER.map(k => {
    const st = myPieceState(k);
    const free = S.phase === 'setup' || (pend && pend.type === 'roads' && k === 'road');
    const tip = st.ok ? `${PIECES[k].name}: drag it onto the map, or click it and then click a glowing spot` : st.reason;
    return `<div class="ccard piece ${st.ok ? '' : 'disabled'} ${st.ok && readyKind === k ? 'ready' : ''}" data-piece="${k}" data-reason="${esc(st.reason || '')}" title="${esc(tip)}">
      <span class="left">${p.supply[k]} left</span>
      ${pieceIcon(k, p.color)}
      <div class="nm">${PIECES[k].name}</div>
      <div class="cost">${free ? 'free' : costHtml(COSTS[k])}</div>
    </div>`;
  }).join('');
  const canDev = mine && canBuyDev();
  const devWhy = !mine ? 'Not your turn' : S.phase !== 'play' ? 'After setup' : !S.rolled ? 'Roll the dice first' : S.deck.length ? `Needs ${fmtRes(COSTS.dev)}` : 'The deck is empty';
  const buyDevCard = `<button class="ccard piece devBuy ${canDev ? '' : 'disabled'}" ${canDev ? 'data-act="buyDev"' : ''} title="${esc(canDev ? 'Buy a development card' : devWhy)}">
      <span class="left">${S.deck.length} left</span><span class="ic">📜</span>
      <div class="nm">Dev. card</div><div class="cost">${costHtml(COSTS.dev)}</div></button>`;

  // on a phone there's no side panel: trading and the costs come along in the bar
  const ready = canAct(), best = S.phase === 'play' ? Math.min(...RES.map(r => rateFor(i, r))) : 4;
  const mroll = S.rolled && !ui.rolling ? `<span class="mroll ${S.dice[0] + S.dice[1] === 7 ? 'seven' : ''}" title="Last roll">${dieFace(S.dice[0])}${dieFace(S.dice[1], true)}<b>${S.dice[0] + S.dice[1]}</b></span>` : '';
  const mtools = !wide && S.phase === 'play' ? `<div class="mtools">${mroll}
      <button data-act="openTrade" ${ready ? '' : 'disabled'} title="Trade with another player">🤝<span class="lbl"> Trade</span></button>
      <button data-act="openBank" ${ready ? '' : 'disabled'} title="Trade with the bank">⚓ ${best}:1</button></div>` : '';

  dock.innerHTML = pict(`
    <div class="sec handSec"><div class="secLbl"><span class="dot" style="--pc:${p.color}"></span><b>${whose(p)} cards</b></div>
      <div class="row cards">${hand}<span class="gap"></span>${devs}</div></div>
    <div class="divider"></div>
    <div class="sec buySec"><div class="secLbl">Buy</div><div class="row cards">${pieces}${buyDevCard}</div></div>
    <div class="divider"></div>
    <div class="sec ctx"><div class="secLbl">${S.phase === 'setup' ? 'Setup' : mine ? 'Your turn' : 'Turn'}</div><div class="ctxBody">${ctxHtml()}${mtools}</div></div>`);
  dock.classList.remove('hidden');
}

// ================================================================ the score, large, on the right
function renderScore() {
  const el = $('scoreCard');
  if (!S) { el.classList.add('hidden'); return; }
  const over = S.phase === 'over', i = meIdx(), p = S.players[i];
  const vp = totalVP(i), hid = hiddenVP(i);
  const bar = (n, c) => `<div class="scBar">${Array.from({ length: WIN_VP }, (_, k) => `<i class="${k < n ? 'on' : ''}" style="--pc:${c}"></i>`).join('')}</div>`;
  const parts = [];
  const nv = countPieces(i, 'village'), nt = countPieces(i, 'town');
  if (nv) parts.push(`${nv} village${nv > 1 ? 's' : ''}`);
  if (nt) parts.push(`${nt} town${nt > 1 ? 's' : ''} ×2`);
  if (S.longest === i) parts.push('🛤 +2');
  if (S.army === i) parts.push('⚔️ +2');
  if (hid) parts.push(`⭐ ${hid} secret`);
  const list = S.players.map((q, j) => {
    const n = over || j === i ? totalVP(j) : publicVP(j);
    return `<div class="scRow ${j === S.current && !over ? 'active' : ''}" style="--pc:${q.color}" title="${esc(q.name)}: ${n} points${j === i || over ? '' : ' shown (secret cards not counted)'}">
      <span class="dot"></span><span class="nm">${esc(q.name)}${q.bot ? ' 🤖' : ''}</span><b>${n}</b>${bar(n, q.color)}</div>`;
  }).join('');
  el.innerHTML = pict(`
    <div class="costHead">${whose(p)} points</div>
    <div class="scBig" style="--pc:${p.color}"><span class="n">${vp}</span><span class="of">/ ${WIN_VP}</span></div>
    ${bar(vp, p.color)}
    <div class="scParts">${parts.map(x => `<span>${x}</span>`).join(' · ') || 'Build villages to score'}${vp < WIN_VP && !over ? `<br><b>${WIN_VP - vp}</b> more to win` : ''}</div>
    <div class="scList">${list}</div>`);
  el.style.setProperty('--pc', p.color);
  el.classList.remove('hidden');
}

// ================================================================ side drawer
function renderDrawer() {
  const dr = $('drawer');
  const open = S && ui.drawer && !(ui.drawer === 'cards' && S.phase === 'over');
  document.body.classList.toggle('drawerOpen', !!open);
  if (!open) { dr.classList.add('hidden'); return; }
  const tabs = [['cards', '📜 Cards'], ['log', '📖 Log'], ['info', '⚓ Bank']].filter(t => t[0] !== 'cards' || S.phase !== 'over');
  let body = '';
  if (ui.drawer === 'cards') {
    const i = meIdx(), p = me(), hid = hiddenVP(i), mine = myTurn();
    const groups = {};
    p.dev.forEach(c => { (groups[c.type] = groups[c.type] || []).push(c); });
    const list = Object.keys(DEV).filter(t => groups[t]).map(t => {
      const cards = groups[t], playable = mine && cards.find(c => !devBlock(c));
      const block = playable ? '' : mine ? devBlock(cards[0]) : 'Only on your turn';
      return `<div class="devcard"><div><b>${DEV[t].name}</b>${cards.length > 1 ? ` ×${cards.length}` : ''}<div class="devtext">${esc(DEV[t].text)}</div></div>
        ${t === 'vp' ? '<span class="vpTag">+1 VP</span>' : `<button class="small ${playable ? 'primary' : ''}" data-act="playDev" data-type="${t}" ${playable ? '' : `disabled title="${esc(block)}"`}>Play</button>`}</div>`;
    }).join('');
    body = `<div class="box"><h4>${isOnline() ? 'Your' : esc(p.name) + "'s"} score</h4><b style="font-size:20px">${totalVP(i)}</b> / ${WIN_VP} points
        ${hid ? `<div class="hint">${hid} of them come from secret Victory Point cards that only you can see.</div>` : ''}</div>
      <div class="box"><h4>Development cards</h4>
        ${S.phase === 'play'
          ? `<button style="width:100%" data-act="buyDev" ${mine && canBuyDev() ? '' : 'disabled'}>Buy a card ${costHtml(COSTS.dev)}</button>
             <p class="hint">${S.deck.length} left in the deck. Play one per turn, never on the turn you bought it.</p>`
          : '<p class="hint">You can buy cards once setup is over.</p>'}
        <div style="display:flex;flex-direction:column;gap:6px">${list || '<p class="hint">No cards yet.</p>'}</div></div>`;
  } else if (ui.drawer === 'log') {
    body = `<div class="box log">${S.log.map(l => `<div>${esc(l)}</div>`).join('')}</div>`;
  } else {
    const i = S.phase === 'over' ? null : meIdx();
    body = `<div class="box"><h4>Bank</h4><div class="costs">${RES.map(r => `<div>${resIcon(r)} ${RES_INFO[r].name}</div><div>${S.bank[r]} left</div>`).join('')}
        <div>📜 Cards</div><div>${S.deck.length} left</div></div></div>
      ${i !== null ? `<div class="box"><h4>${isOnline() ? 'Your' : esc(me().name) + "'s"} trade rates</h4><div class="costs">${RES.map(r => `<div>${resIcon(r)} ${RES_INFO[r].name}</div><div>${rateFor(i, r)} : 1</div>`).join('')}</div>
        <p class="hint">4:1 normally. A Village or Town on a harbour lowers it to 3:1, or 2:1 for that harbour's resource.</p></div>` : ''}
      <div class="box"><h4>Special cards</h4><p class="hint" style="margin:0">🛤 Longest Road: ${S.longest !== null && S.longest !== undefined ? esc(S.players[S.longest].name) : 'nobody yet'} (needs ${ROAD_MIN}+)<br>
        ⚔️ Largest Army: ${S.army !== null && S.army !== undefined ? esc(S.players[S.army].name) : 'nobody yet'} (needs ${ARMY_MIN}+ knights)</p></div>`;
  }
  dr.innerHTML = pict(`<div class="drawerHead">${tabs.map(([k, l]) => `<button class="tab ${ui.drawer === k ? 'on' : ''}" data-act="drawer" data-tab="${k}">${l}</button>`).join('')}
      <button class="small" data-act="closeDrawer" title="Close">✕</button></div>
    <div class="drawerBody">${body}</div>`);
  dr.classList.remove('hidden');
}

// ================================================================ floating bits
function renderTileCard() {
  const el = $('tileCard');
  if (!S || ui.selected === null) { el.classList.add('hidden'); return; }
  const h = GEO.hexes[ui.selected], t = S.tiles[h.id], T = TERRAIN[t.terrain];
  const owners = h.verts.map(buildingAt).filter(Boolean);
  const sk = weatherRules() && S.phase === 'play' ? season().key : null;
  const note = T.res === 'grain' && sk === 'winter' ? ' <b>❄️ Frozen in winter: no Grain.</b>'
    : T.res === 'grain' && sk === 'autumn' ? ' <b>🍂 Harvest: +1 Grain per building.</b>'
    : T.res === 'wool' && sk === 'spring' ? ' <b>🌱 Lambing: +1 Wool per building.</b>' : '';
  el.innerHTML = pict(`<button class="small x" data-act="closeTile" title="Close">✕</button>
    <b>${T.name}</b>${t.num ? ` · <b>${t.num}</b> <span class="hint">(${pips(t.num)}/36 per roll)</span>` : ''}
    <div class="hint">${T.res ? `Produces ${resIcon(T.res)} ${RES_INFO[T.res].name}.` : 'Produces nothing.'}${S.bandit === h.id ? ' <b>The Bandit is here: no production.</b>' : note}</div>
    ${owners.length ? `<div class="hint">${owners.map(b => `<span class="dot" style="--pc:${S.players[b.owner].color}"></span> ${esc(S.players[b.owner].name)}'s ${PIECES[b.kind].name}`).join('<br>')}</div>` : ''}`);
  el.classList.remove('hidden');
}

function renderHint() {
  const el = $('boardHint');
  let txt = '';
  if (S && !ui.modal && !S.awaitingHandoff && S.phase !== 'over') {
    const who = isOnline() ? '<b>Your turn</b>' : whoHtml(cur());
    if (ui.drag) txt = `Drop the ${ui.drag.kind === 'bandit' ? 'Bandit' : PIECES[ui.drag.kind].name} on a glowing spot · Esc to cancel`;
    else if (!myTurn()) txt = `${whoHtml(cur())}'s turn`;
    else if (S.phase === 'setup') txt = `${who} — place a <b>${S.setupPiece === 'village' ? 'Village on a corner' : 'Road beside it'}</b>`;
    else if (S.between && !S.pending) txt = `🔨 ${who} — build between turns, or press Done`;
    else if (S.pending && S.pending.type === 'bandit') txt = `${who} — move the <b>Bandit</b> to another tile`;
    else if (S.pending && S.pending.type === 'roads') txt = `${who} — place ${S.pending.left} free road${S.pending.left > 1 ? 's' : ''}`;
    else if (!S.rolled && !ui.rolling) txt = isOnline() ? `${who} — roll the dice` : `${who}'s turn — roll the dice`;
  }
  el.innerHTML = pict(txt);
  el.classList.toggle('hidden', !txt);
}

// The dice lie on the table once play has started; during setup they are put away.
function renderDice() {
  if (!S || ui.rolling) return;
  Board3D.showDice(S.phase === 'setup' ? null : S.dice);
}
// After a roll: the total pops up above the dice on the table.
function rollPop(d) {
  const el = $('rollResult'), at = Board3D.ok && Board3D.diceScreen();
  if (!at) return;
  const sum = d[0] + d[1], r = $('board').getBoundingClientRect();
  el.innerHTML = `<b class="${sum === 7 ? 'seven' : ''}">${sum}</b>`;
  el.style.left = Math.round(r.left + Math.max(40, Math.min(r.width - 40, at[0]))) + 'px';
  el.style.top = Math.round(r.top + Math.max(80, Math.min(r.height - 60, at[1]))) + 'px';
  el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
  clearTimeout(ui.popTimer);
  ui.popTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}

// on a phone the coach card sits at the top: frame the board below it
function coachTop(min) {
  const c = $('coach');
  if (isWide() || c.classList.contains('hidden')) return min;
  return Math.max(min, c.getBoundingClientRect().bottom + 8);
}
// Tell the 3D view how much of the window the floating panels cover, so the
// board is framed in the free space between them.
const SIDE_DOCK = window.matchMedia('(max-width: 860px) and (max-height: 500px) and (orientation: landscape)');
function layout() {
  const rs = document.documentElement.style;
  const top = $('topbar').getBoundingClientRect();
  const dock = $('dock');
  // a phone on its side: the bar stands as a column on the right instead of across the bottom
  const sideDock = !dock.classList.contains('hidden') && SIDE_DOCK.matches;
  const dockH = dock.classList.contains('hidden') || sideDock ? 0 : dock.offsetHeight;
  const dockW = sideDock ? window.innerWidth - dock.getBoundingClientRect().left + 8 : 0;
  rs.setProperty('--top-h', Math.round(top.height) + 'px');
  rs.setProperty('--dock-h', dockH + 'px');
  const drawerOpen = !$('drawer').classList.contains('hidden');
  const lp = $('leftPanel'), left = lp.classList.contains('hidden') ? 0 : lp.getBoundingClientRect().right + 10;
  rs.setProperty('--left-w', left + 'px');
  const sc = $('scoreCard'), right = sc.classList.contains('hidden') || !isWide() ? 0 : window.innerWidth - sc.getBoundingClientRect().left + 10;
  Board3D.setInsets({
    top: coachTop(top.bottom + 50),              // room for the hint line below the strip (and the coach on a phone)
    bottom: dockH ? dockH + 20 : 10,
    left,
    right: isWide() ? Math.max(drawerOpen ? 360 : 0, right) : dockW,
  });
}

// ================================================================ dialogs
function rulesHtml() {
  return `<h2 class="msPlain">How to play Hexhold</h2>
  <p><b>Goal:</b> be the first to reach <b>${WIN_VP} victory points</b> on your own turn.</p>
  <h3>The island</h3>
  <p>19 tiles: Forest 🪵, Hills 🧱, Pasture 🐑, Fields 🌾, Mountains 🪨 and one Desert. Each tile except the Desert has a number from 2 to 12. The dots under a number show how often it comes up. Red 6 and 8 are the most common.</p>
  <p><b>5 or 6 players</b> play on the big island: 30 tiles with two Deserts, 11 harbours, ${Object.values(DEV).reduce((s, d) => s + d.count, 0) + Object.values(BIG.extraDev).reduce((a, b) => a + b, 0)} development cards and ${BIG.bank} of each resource in the bank. With <b>Build between turns</b> on (the default), after each turn every other player in order may build and buy development cards, but not trade or play cards. Victory then counts at the start of your own turn.</p>
  <p>A <b>fair map</b> (an option when starting) keeps tiles of the same kind apart, keeps any corner from getting too rich, and gives every resource a fair share of the good numbers.</p>
  <p><b>Villages and Towns stand on the corners</b> where up to three tiles meet, and produce from every tile they touch. <b>Roads run along the sides</b> between corners.</p>
  <h3>Setup</h3>
  <p>In turn each player places a Village and a Road touching it. Then a second pair goes down in reverse order (last player first). <b>Distance rule:</b> a Village can never stand on a corner next to another Village or Town. Your second Village collects 1 card from each tile around it.</p>
  <h3>Your turn</h3>
  <ol>
    <li><b>Roll</b> two dice. Every tile showing the sum produces: each Village on its corners gets 1 card and each Town gets 2, for every player.</li>
    <li><b>Rolled a 7?</b> Nothing produces. Everyone holding more than 7 cards returns half of them (rounded down) to the bank. Then move the <b>Bandit</b> to another tile and steal 1 random card from a player with a building on it. The tile with the Bandit produces nothing until it moves again.</li>
    <li><b>Trade:</b> with other players (any deal you agree on), or with the bank at 4:1. A harbour lets you trade 3:1 (any resource) or 2:1 (its resource) once you have a Village or Town on one of its two corners.</li>
    <li><b>Build:</b>
      <ul>
        <li>Road ${costHtml(COSTS.road)}: must join your road, Village or Town. You can't build through another player's building.</li>
        <li>Village ${costHtml(COSTS.village)} (1 VP): on a free corner reached by your road, keeping the distance rule.</li>
        <li>Town ${costHtml(COSTS.town)} (2 VP): upgrades one of your Villages and produces double.</li>
        <li>Development card ${costHtml(COSTS.dev)}: drawn face down.</li>
      </ul></li>
    <li><b>End turn</b>: the next player takes over.</li>
  </ol>
  <h3>Development cards</h3>
  <p>Play at most one per turn, any time during your turn (even before rolling), but not on the turn you bought it. ${Object.values(DEV).map(d => `<b>${d.name}</b> (${d.count}): ${d.text}`).join(' ')}</p>
  <h3>Special cards</h3>
  <p><b>Longest Road (2 VP):</b> the first player with an unbroken road of 5 or more. Another player takes it only with a longer road. <b>Largest Army (2 VP):</b> the first player to play 3 Knights. Another player takes it by playing more.</p>
  <p>Pieces per player: 15 roads, 5 villages, 4 towns. The bank holds 19 of each resource (24 on the big island). If the bank can't pay everyone owed a resource, nobody gets that resource (unless only one player is owed it).</p>
  <h3>Seasons and weather</h3>
  <p>Every ${ROUNDS_PER_SEASON} rounds the season changes, starting with spring, and every round brings new weather. Whoever starts the game decides what they do: <b>Off</b>, <b>For looks</b> (the island changes, the rules don't), or <b>Affects play</b>:</p>
  <ul>${SEASONS.map(s => `<li>${s.icon} <b>${s.name}:</b> ${s.effect}</li>`).join('')}
    ${Object.values(WEATHER).filter(w => w.effect).map(w => `<li>${w.icon} <b>${w.name}:</b> ${w.effect}</li>`).join('')}
    <li>Clear skies, rain and snow change nothing.</li></ul>
  <p>The season and weather are shown at the top left, next to the round. Click them for details.</p>
  <div class="footer"><button class="primary" data-act="closeModal">Got it</button></div>`;
}

function stepper(sel, max, side, label) {
  return `<div class="stepper"><span>${label}</span>${RES.map(r => `
    <div class="cell"><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="-1" ${sel[r] > 0 ? '' : 'disabled'}>−</button>
    <b>${sel[r]}</b><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="1" ${sel[r] < max[r] ? '' : 'disabled'}>+</button></div>`).join('')}</div>`;
}
const stepHead = () => `<div class="stepper"><span></span>${RES.map(r => `<div class="head">${resIcon(r)}<br>${RES_INFO[r].name}</div>`).join('')}</div>`;
const resOptions = (sel, filter) => RES.filter(r => !filter || filter(r)).map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${RES_INFO[r].name}</option>`).join('');

// The game options: fair map, seasons and weather, how the island looks. Shown in the menu for a
// game on this PC, and in the lobby of an online room, where only the host can change them.
// Map: random, fair, or the island made in the map editor (Edit… opens it)
const MAP_CHOICES = [['random', 'Random', 'Tiles and numbers fall where they may.'],
  ['fair', 'Fair', 'Good numbers and equal tiles are spread out evenly.'],
  ['mine', 'My own', 'The island you made in the map editor.']];
const WEATHER_CHOICES = [['off', 'Off', 'Always a clear summer.'],
  ['look', 'For looks', 'Seasons change how the island looks, not the rules.'],
  ['play', 'Affects play', 'Winter freezes the Fields, storms close the harbours.']];
const BETWEEN_CHOICES = [[true, 'Build', 'After each turn, everyone else may build and buy cards.'],
  [false, 'Off', 'You only build on your own turn.']];
// One option: its name, the choices, and a line that explains the one that is chosen
// (tooltips alone would not help on a phone).
function optHtml(label, now, choices, attrs, canEdit, extra = '') {
  const chosen = choices.find(c => String(c[0]) === String(now)) || choices[0];
  return `<div class="optRow" role="group" aria-label="${label}"><span class="optLbl">${label}</span>
    <div class="seg ${choices.length === 4 ? 'four' : ''}">${choices.map(([v, name, tip]) => { const on = v === chosen[0];
      return `<button class="small ${on ? 'primary' : ''}" aria-pressed="${on}" ${canEdit ? `${attrs} data-v="${v}"` : 'disabled'} title="${esc(tip || '')}">${name}</button>`; }).join('')}${extra}</div>
    ${chosen[2] ? `<span class="optTip">${chosen[2]}</span>` : ''}</div>`;
}
function optsHtml(o, canEdit, big) {
  const opt = (label, k, choices) => optHtml(label, o[k], choices, `data-act="setOpt" data-k="${k}"`, canEdit);
  return `<div class="opts">
    ${opt('Landscape', 'theme', Object.entries(THEMES).map(([k, t]) => [k, t.name]))}
    ${optHtml('Map', o.map === 'mine' ? 'mine' : o.fair ? 'fair' : 'random', MAP_CHOICES, 'data-act="setMap"', canEdit,
      canEdit ? '<button class="small link" data-act="openEditor" title="Make your own island">Edit…</button>' : '')}
    ${opt('Weather', 'weather', WEATHER_CHOICES)}
    ${big ? opt('Between turns', 'between', BETWEEN_CHOICES) : ''}
  </div>`;
}
// ================================================================ tutorial and tips
// "Learn to play" starts a game against one easy computer player with a coach card that says
// what to do at each step. In other games, short tips show the first time something comes up
// (once per device; they can be switched off in the menu).
const TIPS_KEY = 'hexhold-tips', TIPS_SEEN_KEY = 'hexhold-tips-seen';
const tipsOn = () => { try { return localStorage.getItem(TIPS_KEY) !== 'off'; } catch (e) { return true; } };
function tipsSeen() { try { return JSON.parse(localStorage.getItem(TIPS_SEEN_KEY)) || {}; } catch (e) { return {}; } }
function markTip(k) { const s = tipsSeen(); s[k] = 1; try { localStorage.setItem(TIPS_SEEN_KEY, JSON.stringify(s)); } catch (e) { /* storage unavailable */ } }
const isTutorial = () => !!(S && S.opts && S.opts.tutorial && !isOnline());

// What the coach says right now in a tutorial game: [title, text], or null.
function tutorialStep() {
  const p = S.players[0], bot = esc(S.players[1].name);
  if (S.phase === 'over') return null;
  if (S.phase === 'setup') {
    if (S.current !== 0) return [`${bot} is placing pieces`, `${bot} is your computer opponent. Watch where it builds: it likes corners that touch big numbers.`];
    const second = S.setupStep >= S.players.length;
    if (S.setupPiece === 'road') return ['Now a Road', 'Put a <b>Road</b> on a side next to your new Village. Roads lead to new corners, where you can build more Villages later.'];
    return second
      ? ['Your second Village', 'This one pays out at once: <b>1 card from every tile it touches</b>. Try to reach resources your first Village lacks.']
      : ['Welcome to Hexhold!', `Every tile makes one resource: Forest ${resIcon('timber')}, Hills ${resIcon('brick')}, Pasture ${resIcon('wool')}, Fields ${resIcon('grain')}, Mountains ${resIcon('ore')}. When a tile's number is rolled, each Village on its corners gets a card.<br><b>Place your first Village:</b> drag it from the bar below onto a glowing corner. Corners touching 6, 8, 5 or 9 pay most often: more dots under a number means it comes up more.`];
  }
  const pend = S.pending;
  if (pend && pend.type === 'discard' && pend.queue.includes(0)) return ['Too many cards', 'A 7 was rolled while you held more than 7 cards, so half of them go back to the bank. Keep the ones you need most.'];
  if (S.current !== 0) {
    if (pend && (pend.type === 'bandit' || pend.type === 'steal')) return ['A 7!', `On a 7 nothing produces and ${bot} moves the Bandit. It may steal one of your cards.`];
    return [`${bot}'s turn`, `Every roll pays everyone, so ${bot}'s dice can bring you cards too. Watch your hand in the bar below.`];
  }
  if (pend && pend.type === 'bandit') return ['A 7: move the Bandit', `Nothing produces on a 7. Drag the <b>Bandit</b> onto another tile: it blocks that tile until it moves again, and you steal a card from a player with a building there. One of ${bot}'s best tiles is a good choice.`];
  if (pend && pend.type === 'steal') return ['Steal a card', 'Pick whose card to take.'];
  if (pend && pend.type === 'roads') return ['Road Building', `Place ${pend.left} free Road${pend.left > 1 ? 's' : ''} on glowing sides.`];
  if (pend) return null;
  if (!S.rolled) {
    if (S.round <= 1) return ['Roll the dice', 'Press <b>🎲 Roll dice</b> on the left, or the space bar. Every tile showing the total pays every building on its corners, yours and your opponent\'s.'];
    return ['Your turn', 'Roll the dice to start your turn.'];
  }
  const can = PIECE_ORDER.filter(k => pieceState(k).ok);
  const card = p.dev.find(c => c.type !== 'vp' && !devBlock(c));
  if (card) return [`Play ${DEV[card.type].name}`, `${DEV[card.type].text} Click the card in your bar to play it. One card per turn.`];
  if (can.includes('town')) return ['Build a Town', 'You can grow a Village into a <b>Town</b>: it counts 2 points and produces 2 cards instead of 1. Drag the Town onto one of your Villages, or click its row on the left.'];
  if (can.includes('village')) return ['Build a Village', 'You can afford a <b>Village</b> and you have a free corner on your road. Each Village is 1 point and brings new income. Drag it onto a glowing corner.'];
  if (canBuyDev()) return ['Buy a development card', `You can buy a <b>development card</b> (${costHtml(COSTS.dev)}): click its row on the left. Knights move the Bandit, some cards give resources or roads, and some are worth a point.`];
  if (can.includes('road')) return ['Build a Road', 'You can afford a <b>Road</b>. Roads lead toward free corners; a Village needs a corner with no building on the corners next to it.'];
  if (RES.some(r => p.res[r] >= rateFor(0, r))) return ['Trade with the bank', `You hold ${Math.min(...RES.map(r => rateFor(0, r)))} or more of one resource. Click <b>⚓ Bank</b> on the left to swap them for 1 card you need. Harbours on the coast give better rates.`];
  if (resTotal(p) >= 2 && !S.offer) return ['Trade, or end your turn', `Click <b>🤝 With players</b> to offer ${bot} a swap; it accepts deals that help it. Or press <b>End turn</b> (bottom right) and keep collecting.`];
  return ['End your turn', 'Nothing to build yet. Press <b>End turn</b> (bottom right). Careful: holding more than 7 cards when a 7 is rolled costs you half of them.'];
}

// First-time tips for normal games, in order of priority: [key, when, text]
const TIPS = [
  ['setup', () => S.phase === 'setup' && S.setupPiece === 'village', 'Corners where big numbers meet (6, 8, 5, 9) pay most often. Click a tile to see its number and how often it comes up.'],
  ['roll', () => S.phase === 'play' && !S.rolled && !S.pending, 'Roll with the button on the left, or press the space bar.'],
  ['bandit', () => S.pending && S.pending.type === 'bandit', 'Drag the Bandit onto a tile to block it and steal a card from someone with a building there.'],
  ['between', () => S.between && !S.pending, 'Between turns you may build or buy cards, but not trade. Press <b>Done building</b> when you are finished.'],
  ['dev', () => S.rolled && !S.pending && me().dev.some(c => c.type !== 'vp' && !devBlock(c)), 'You can play a development card: click it in your bar. One per turn, and not on the turn you bought it.'],
  ['build', () => S.phase === 'play' && S.rolled && !S.pending && PIECE_ORDER.some(k => pieceState(k).ok), 'A lit row under "What you can buy" means you can afford it: click it, or drag the piece from the bar onto the map.'],
  ['bank', () => S.phase === 'play' && S.rolled && !S.pending && !S.between && RES.some(r => me().res[r] >= rateFor(meIdx(), r)), 'You have enough of one resource to trade with the bank: try <b>⚓ Bank</b> on the left.'],
];
function currentTip() {
  if (!tipsOn() || isTutorial() || !S || S.phase === 'over' || !myTurn() || ui.modal || ui.rolling) return null;
  if (ui.tip) {                                   // a tip stays while its moment lasts
    const t = TIPS.find(x => x[0] === ui.tip);
    if (t && t[1]()) return t;
    ui.tip = null;
  }
  const key = S.phase + S.turn + ':' + S.setupStep;   // at most one new tip per turn
  if (ui.tipKey === key) return null;
  const seen = tipsSeen(), t = TIPS.find(x => !seen[x[0]] && x[1]());
  if (t) { ui.tip = t[0]; ui.tipKey = key; markTip(t[0]); }
  return t || null;
}

function renderCoach() {
  const el = $('coach');
  let html = '';
  if (S && isTutorial() && !ui.modal) {
    const step = tutorialStep();
    if (ui.coachHidden) html = `<button class="small coachOpen" data-act="coachShow" title="Show the coach">🎓 Coach</button>`;
    else if (step) html = `<div class="coachCard"><div class="coachHead">🎓 <b>${step[0]}</b><button class="small" data-act="coachHide" title="Hide the coach">Hide</button></div>
      <div class="coachBody">${step[1]}</div>
      <div class="coachFoot"><span>You have <b>${totalVP(0)}</b> of ${WIN_VP} points</span><button class="small" data-act="rules">Rules</button></div></div>`;
  } else if (S) {
    const t = currentTip();
    if (t) html = `<div class="coachCard tip"><div class="coachBody">💡 ${t[2]}</div>
      <div class="coachFoot"><button class="small" data-act="tipsOff">No more tips</button><button class="small primary" data-act="tipOk">Got it</button></div></div>`;
  }
  if (el.dataset.html !== html) { el.innerHTML = pict(html); el.dataset.html = html; }
  el.classList.toggle('hidden', !html);
}
const COACH_ACTIONS = {
  tutorial: () => {
    if (ui.online) leaveRoom();
    ui.modal = null; ui.selected = null; ui.discard = null; ui.drawer = null; ui.winnerClosed = false; ui.prevHand = null; ui.notice = '';
    ui.coachHidden = false; ui.viewer = null;
    Board3D.resetView();
    newGame([ui.names[0].trim() || 'You', 'Ada'], [COLORS[ui.colors[0]], COLORS[ui.colors[0] === 1 ? 0 : 1]],
      { fair: true, weather: 'off', theme: ui.opts.theme, map: 'random', tutorial: true }, ['', 'easy']);
  },
  coachHide: () => { ui.coachHidden = true; render(); },
  coachShow: () => { ui.coachHidden = false; render(); },
  tipOk: () => { ui.tip = null; render(); },
  tipsOff: () => { try { localStorage.setItem(TIPS_KEY, 'off'); } catch (e) { /* storage unavailable */ } ui.tip = null; render(); toast('Tips are off. Switch them on again in the menu.'); },
  setTips: d => { try { localStorage.setItem(TIPS_KEY, d.v); } catch (e) { /* storage unavailable */ } if (d.v === 'on') { try { localStorage.removeItem(TIPS_SEEN_KEY); } catch (e) { /* storage unavailable */ } } render(); },
};

// ================================================================ map editor
// Paint your own island in 2D: pick a terrain or a number, then click tiles. One island is kept
// on this device for each size; choose "My own" under Map to play on it (online too, as host).
const MAP_KEY = 'hexhold-map-';
const TERRAIN_COLOR = { forest: '#2f6b35', hills: '#b4562f', pasture: '#8cc35a', fields: '#e2c04a', mountains: '#8a8f98', desert: '#dcc68f' };
const TERRAIN_ICON = { forest: 'tree', hills: 'brick', pasture: 'wool', fields: 'grain', mountains: 'peak', desert: 'dune' };
function loadMap(big) {
  try { const m = JSON.parse(localStorage.getItem(MAP_KEY + (big ? 'big' : 'normal'))); return mapOK(m, big) ? m : null; } catch (e) { return null; }
}
// work on the geometry of the other island for a moment (the editor can show either size)
function withGeo(big, fn) { const keep = GEO; GEO = makeGeo(big); try { return fn(); } finally { GEO = keep; } }
const randomMap = big => withGeo(big, () => genMap(false));
// options for a new game: a "My own" choice brings the saved island of the right size along
function withMap(o, big) {
  if (o.map !== 'mine') return o;
  const m = loadMap(big);
  if (m) return { ...o, mapData: m };
  toast(`No ${big ? 'big ' : ''}island of your own is saved yet, so this one is random.`);
  return { ...o, map: 'random' };
}
function openEditor(big) {
  ui.ed = { big: !!big, tiles: (loadMap(big) || randomMap(big)).map(t => ({ ...t })), brush: 'forest', back: ui.modal };
  ui.modal = 'mapEdit';
  render();
}
// what is wrong (stops saving) and what is merely unusual about the island
function mapProblems(e) {
  const geo = makeGeo(e.big), T = e.tiles, errors = [], warns = [];
  const noNum = T.filter(t => t.terrain !== 'desert' && !t.num).length;
  if (noNum) errors.push(`${noNum} land tile${noNum > 1 ? 's have' : ' has'} no number yet.`);
  let red = 0, same = 0;
  geo.hexes.forEach(h => h.nbrs.forEach(n => {
    if (n < h.id) return;
    const a = T[h.id].num, b = T[n].num;
    if ((a === 6 || a === 8) && (b === 6 || b === 8)) red++;
    else if (a && a === b) same++;
  }));
  if (red) warns.push(`${red} pair${red > 1 ? 's' : ''} of red numbers (6, 8) touch.`);
  if (same) warns.push(`${same} pair${same > 1 ? 's' : ''} of equal numbers touch.`);
  const want = e.big ? BIG.terrain : TERRAIN_BAG, missing = RES.filter(r => !T.some(t => TERRAIN[t.terrain].res === r));
  if (missing.length) warns.push(`Nothing produces ${missing.map(r => RES_INFO[r].name).join(', ')}.`);
  else if (Object.keys(want).some(k => T.filter(t => t.terrain === k).length !== want[k])) warns.push('The mix of tiles differs from the usual one.');
  return { errors, warns };
}
function editorHtml() {
  const e = ui.ed, geo = makeGeo(e.big), H = geo.hexes;
  const xs = H.map(h => h.x), zs = H.map(h => h.z);
  const x0 = Math.min(...xs) - 1.1, z0 = Math.min(...zs) - 1.2, w = Math.max(...xs) + 1.1 - x0, hgt = Math.max(...zs) + 1.2 - z0;
  const corner = (h, i) => { const a = (60 * i - 30) * Math.PI / 180; return `${(h.x + 0.97 * Math.cos(a)).toFixed(3)},${(h.z + 0.97 * Math.sin(a)).toFixed(3)}`; };
  const tiles = H.map(h => {
    const t = e.tiles[h.id], red = t.num === 6 || t.num === 8;
    return `<g class="edHex" data-act="paintHex" data-h="${h.id}">
      <polygon points="${[0, 1, 2, 3, 4, 5].map(i => corner(h, i)).join(' ')}" fill="${TERRAIN_COLOR[t.terrain]}"/>
      <use href="#mi-${TERRAIN_ICON[t.terrain]}" x="${h.x - 0.28}" y="${h.z - 0.76}" width="0.56" height="0.56" class="edIc"/>
      ${t.terrain === 'desert' ? '' : t.num
        ? `<circle cx="${h.x}" cy="${h.z + 0.18}" r="0.36" class="edTok"/><text x="${h.x}" y="${h.z + 0.2}" class="edNum ${red ? 'red' : ''}">${t.num}</text>`
        : `<circle cx="${h.x}" cy="${h.z + 0.18}" r="0.36" class="edTok none"/><text x="${h.x}" y="${h.z + 0.2}" class="edNum none">?</text>`}
    </g>`;
  }).join('');
  const brush = (b, label, tip, extra = '') => `<button class="small edBrush ${e.brush === b ? 'primary' : ''}" data-act="edBrush" data-b="${b}" title="${esc(tip)}" ${extra}>${label}</button>`;
  const counts = Object.keys(TERRAIN).map(k => `${icon(TERRAIN_ICON[k], TERRAIN[k].name)} ${e.tiles.filter(t => t.terrain === k).length}`).join(' · ');
  const { errors, warns } = mapProblems(e);
  return `<div class="modal wide manuscript editor">
    <h2 class="msPlain">🗺 Map editor</h2>
    <div class="row edTop">
      <span class="seg">${[[false, 'Normal (19 tiles)'], [true, 'Big (30 tiles, 5–6 players)']].map(([b, l]) => `<button class="small ${e.big === b ? 'primary' : ''}" data-act="edSize" data-big="${b}">${l}</button>`).join('')}</span>
      <span class="hint">${counts}</span>
    </div>
    <div class="edBody">
      <svg class="edMap" viewBox="${x0.toFixed(2)} ${z0.toFixed(2)} ${w.toFixed(2)} ${hgt.toFixed(2)}">${tiles}</svg>
      <div class="edSide">
        <div class="costHead">Terrain</div>
        <div class="edPal">${Object.keys(TERRAIN).map(k => brush(k, `${icon(TERRAIN_ICON[k])} ${TERRAIN[k].name}`, `Paint ${TERRAIN[k].name}`, `style="--tc:${TERRAIN_COLOR[k]}"`)).join('')}</div>
        <div class="costHead">Number</div>
        <div class="edPal nums">${[2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(n => brush('n' + n, `<b class="${n === 6 || n === 8 ? 'red' : ''}">${n}</b><small>${'•'.repeat(pips(n))}</small>`, `Put a ${n} on a tile (${pips(n)} of 36 rolls)`)).join('')}${brush('n0', '✕', 'Take the number off a tile')}</div>
        <div class="hint">Pick a terrain or a number, then click tiles on the map.</div>
        <div class="row"><button class="small" data-act="edRandom" title="A new random island">🎲 Random island</button>
          <button class="small" data-act="edShuffle" title="Keep the tiles, place the numbers again (red ones apart)">Shuffle numbers</button></div>
        <div class="edWarn">${errors.map(x => `<div class="err">✕ ${x}</div>`).join('')}${warns.map(x => `<div>! ${x}</div>`).join('')}${!errors.length && !warns.length ? '<div class="ok">✓ Ready to play.</div>' : ''}</div>
      </div>
    </div>
    <div class="footer"><button data-act="edClose">Cancel</button>
      <button class="primary" data-act="edSave" ${errors.length ? 'disabled title="Give every land tile a number first"' : ''}>Save and play on it</button></div>
  </div>`;
}
const ED_ACTIONS = {
  openEditor: () => openEditor(ui.count > 4 || (ui.online && ui.online.room && ui.online.room.seats.length > 4)),
  edBrush: d => { ui.ed.brush = d.b; render(); },
  edSize: d => { const back = ui.ed.back; openEditor(d.big === 'true'); ui.ed.back = back; },
  paintHex: d => {
    const t = ui.ed.tiles[+d.h], b = ui.ed.brush;
    if (b[0] === 'n') { if (t.terrain === 'desert') { toast('A Desert has no number.'); return; } t.num = +b.slice(1); }
    else { t.terrain = b; if (b === 'desert') t.num = 0; }
    Music.sfx('pick');
    render();
  },
  edRandom: () => { ui.ed.tiles = randomMap(ui.ed.big); render(); },
  edShuffle: () => { const e = ui.ed; e.tiles = withGeo(e.big, () => genMap(false, e.tiles.map(t => t.terrain))); render(); },
  edClose: () => { ui.modal = ui.ed.back; ui.ed = null; render(); },
  edSave: () => {
    const e = ui.ed;
    if (mapProblems(e).errors.length) return;
    try { localStorage.setItem(MAP_KEY + (e.big ? 'big' : 'normal'), JSON.stringify(e.tiles)); } catch (x) { /* storage unavailable */ }
    ui.modal = e.back; ui.ed = null;
    setOpts({ map: 'mine' });
    toast(`Saved. New ${e.big ? '5–6 player ' : ''}games use your island while “My own” is chosen.`);
  },
};

// the next colour (from c on) that nobody else has taken
function nextColor(c, taken) {
  for (let k = 1; k <= COLORS.length; k++) { const n = (c + k) % COLORS.length; if (!taken.includes(n)) return n; }
  return c;
}
const colorDot = (c, act, i, tip) => act
  ? `<button class="dot pick" style="--pc:${COLORS[c]}" data-act="${act}" data-i="${i}" title="${esc(tip || `${COLOR_NAMES[c]}: click for another colour`)}"></button>`
  : `<span class="dot" style="--pc:${COLORS[c]}" title="${COLOR_NAMES[c]}"></span>`;

// The start panel is a page of a manuscript (drawn by tools/manuscript.py): a title, then either
// "On this device" (players, island, start) or "Online" (your name, open or join a room), and
// the quieter settings at the foot.
const pageTitle = tagline => `<header class="msTitle"><h2 aria-label="Hexhold"><span class="msH" aria-hidden="true"></span><span aria-hidden="true">exhold</span></h2>
    <p>${tagline}</p></header>`;
const secHead = (title, tone = '') => `<h3 class="msHead ${tone}">${title}</h3>`;

function localHtml() {
  const saved = loadSave(), canContinue = saved && saved.phase !== 'over';
  const rows = [];
  for (let i = 0; i < ui.count; i++) {
    const b = ui.bots[i];
    rows.push(`<div class="row">${colorDot(ui.colors[i], 'pickColor', i)}
      <input data-name="${i}" maxlength="16" aria-label="Name of player ${i + 1}" placeholder="${b ? BOT_NAMES[i] : `Player ${i + 1}`}" value="${esc(ui.names[i])}">
      <select data-bot="${i}" aria-label="Who plays seat ${i + 1}">${[['', 'Person'], ['normal', 'Computer'], ['easy', 'Easy computer']].map(([v, l]) => `<option value="${v}" ${v === b ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`);
  }
  return `<div class="msCols">
      <section>${secHead('Players')}
        <div class="optRow" role="group" aria-label="How many players"><span class="optLbl">How many?</span>
          <div class="seg howMany">${[2, 3, 4, 5, 6].map(n => `<button class="small ${n === ui.count ? 'primary' : ''}" aria-pressed="${n === ui.count}" data-act="setCount" data-n="${n}">${n}</button>`).join('')}</div>
          ${ui.count > 4 ? '<span class="optTip">You will play on the big island: 30 tiles, more harbours and cards.</span>' : ''}</div>
        <div class="playerInputs">${rows.join('')}</div>
        <p class="hint">Click a shield to change its colour.</p></section>
      <section>${secHead('The Island', 'blue')}${optsHtml(ui.opts, true, ui.count > 4)}</section>
    </div>
    <div class="msStart">
      <button class="primary seal" data-act="start">Start the game</button>
      ${canContinue ? '<button data-act="continue">Continue saved game</button>' : ''}</div>`;
}
function onlineHtml() {
  if (!Net.available) return `<div class="msCols one"><section>${secHead('Online')}<p>Online play isn't switched on for this copy of the game yet.</p></section></div>`;
  if (ui.online) {
    return `<div class="msCols one"><section>${secHead('Your Room')}<p>You're in room <b class="roomCode small">${ui.online.code}</b>.</p>
      <div class="row"><button class="primary" data-act="closeModal">Back to the room</button><button data-act="leaveRoom">Leave room</button></div></section></div>`;
  }
  return `<div class="msCols one"><section>${secHead('Your Name')}
      <p class="hint">Everyone plays on their own phone, tablet or computer.</p>
      <div class="row"><input data-oname maxlength="16" aria-label="Your name" placeholder="Your name" value="${esc(ui.oname)}"></div></section></div>
    <div class="msCols">
      <section>${secHead('Open a Room', 'blue')}<p class="hint">You choose the island and invite your friends with a link.</p>
        <div class="row"><button class="${ui.ocode ? '' : 'primary'}" data-act="createRoom">Create a room</button></div></section>
      <section>${secHead('Join a Room', 'blue')}<p class="hint">Type the 5-letter code a friend sent you.</p>
        <div class="row"><input class="code" data-ocode maxlength="5" aria-label="Room code" placeholder="Code" value="${esc(ui.ocode)}">
          <button data-act="joinRoom" class="${ui.ocode ? 'primary' : ''}">Join</button></div></section>
    </div>`;
}
function menuHtml() {
  const tab = ui.menuTab || (ui.online || ui.ocode ? 'online' : 'local');
  const tips = tipsOn() ? 'on' : 'off';
  return `<div class="modal wide manuscript">
    ${pageTitle(`Settle an island, trade, build, and be the first to ${WIN_VP} points.`)}
    ${ui.notice ? `<p class="notice">${esc(ui.notice)}</p>` : ''}
    <div class="msLearn"><span>New to the game?</span><button data-act="tutorial" title="A guided first game against one easy computer player">Learn to play</button><button data-act="rules">Read the rules</button></div>
    <div class="msTabs" role="group" aria-label="Where to play">${[['local', 'On this device'], ['online', 'Online']].map(([v, l]) => `<button class="${v === tab ? 'on' : ''}" aria-pressed="${v === tab}" data-act="menuTab" data-v="${v}">${l}</button>`).join('')}</div>
    ${tab === 'online' ? onlineHtml() : localHtml()}
    <div class="msFoot" role="group" aria-label="Sound and tips">
      <span class="optRow"><span class="optLbl">Sound</span><button class="small" data-act="music"></button></span>
      <label class="optRow"><span class="optLbl">Music</span><input type="range" data-volume min="0" max="1" step="0.05" aria-label="Music volume"></label>
      <label class="optRow"><span class="optLbl">Effects</span><input type="range" data-fx min="0" max="1" step="0.05" aria-label="Sound effects volume"></label>
      <span class="optRow"><span class="optLbl">Tips</span><button class="small" data-act="setTips" data-v="${tips === 'on' ? 'off' : 'on'}" aria-pressed="${tips === 'on'}" title="Short tips the first time something comes up">${tips === 'on' ? 'On' : 'Off'}</button></span>
      ${(S || ui.online) && ui.modal === 'menu' ? `<button class="small back" data-act="closeModal">Back to the ${S ? 'game' : 'room'}</button>` : ''}
    </div></div>`;
}

// each seat's colour (an index into COLORS): the one picked, or the seat's default, never two alike
function seatColors(seats) {
  const out = [];
  seats.forEach((s, i) => {
    let c = Number.isInteger(s.color) ? s.color : i;
    if (out.includes(c)) c = nextColor(c, out);
    out.push(c);
  });
  return out;
}

function roomLink(code) {
  const u = new URL(location.href);
  u.search = '';
  u.searchParams.set('room', code);
  if (Net.mode === 'local') u.searchParams.set('net', 'local');
  return u.toString();
}

function lobbyHtml() {
  const o = ui.online, room = o.room;
  if (room === undefined) return `<div class="modal manuscript"><h2 class="msPlain">Connecting…</h2><p>Opening room <b>${o.code}</b>.</p>
    <div class="footer"><button data-act="leaveRoom">Cancel</button></div></div>`;
  const host = room.host === Net.myId;
  const colors = seatColors(room.seats);
  const seats = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const s = room.seats[i];
    if (!s) return host && i === room.seats.length
      ? `<div class="seat empty"><button class="small" data-act="addBot" title="Fill this seat with a computer player">Add a computer</button></div>`
      : `<div class="seat empty"><span class="hint">Free seat</span></div>`;
    if (s.bot) {
      return `<div class="seat bot">${colorDot(colors[i], null, i)}<b>${esc(s.name)}</b><span class="vpTag">${s.bot === 'easy' ? 'Easy computer' : 'Computer'}</span>
        ${host ? `<span class="botCtl"><button class="small" data-act="botLevel" data-i="${i}" title="Switch between normal and easy">Level</button><button class="small" data-act="removeBot" data-i="${i}" title="Remove this computer player">✕</button></span>` : ''}</div>`;
    }
    const mine = s.id === Net.myId;
    return `<div class="seat">${colorDot(colors[i], mine ? 'pickSeatColor' : null, i, 'Your colour: click for another')}<b>${esc(s.name)}</b>
      ${mine ? '<span class="vpTag">you</span>' : ''}${s.id === room.host ? '<span class="hint">host</span>' : ''}</div>`;
  }).join('');
  const ro = { ...DEFAULT_OPTS, ...(room.opts || {}) };
  const hostName = (room.seats.find(s => s.id === room.host) || {}).name || 'the host';
  return `<div class="modal manuscript">
    <h2 class="msPlain">Room <span class="roomCode">${o.code}</span></h2>
    <p>Send your friends this link, or tell them the code:</p>
    <div class="row"><input readonly value="${esc(roomLink(o.code))}" style="flex:1" data-select>
      <button data-act="copyLink">Copy link</button></div>
    ${secHead('Players')}
    <div class="seats">${seats}</div>
    ${room.seats.length > 4 ? '<p class="hint">5–6 players: you will play on the big island.</p>' : ''}
    ${secHead('The Island', 'blue')}
    ${host ? '' : `<p class="hint">${esc(hostName)} chooses these.</p>`}${optsHtml(ro, host, room.seats.length > 4)}
    <div class="footer"><button data-act="leaveRoom">Leave</button>
      ${host
        ? `<span class="hint">${room.seats.length < 2 ? 'Waiting for at least one more player…' : 'Everyone in? Then start.'}</span>
           <button class="primary" data-act="startOnline" ${room.seats.length >= 2 ? '' : 'disabled'}>Start game</button>`
        : `<span class="hint">Waiting for ${esc(hostName)} to start the game…</span>`}
    </div></div>`;
}

// The menu's sound row is filled in here rather than in its HTML: a changed volume would otherwise
// count as a changed menu, and the next redraw would replace the slider under the player's finger.
function syncSound() {
  const row = document.querySelector('.msFoot');
  if (!row) return;
  const b = row.querySelector('[data-act=music]');
  b.textContent = Music.on ? 'On' : 'Off';
  b.setAttribute('aria-pressed', !!Music.on);
  row.querySelector('[data-volume]').value = Music.on ? Music.volume : 0;
  row.querySelector('[data-fx]').value = Music.on ? Music.fxVolume : 0;
}
function renderOverlay() {
  const ov = $('overlay');
  let html = '';
  const m = ui.modal;
  const pend = S && S.pending;
  const lobby = ui.online && (ui.online.room === undefined || (ui.online.room && ui.online.room.status !== 'playing'));
  if (m === 'mapEdit' && ui.ed) {
    html = editorHtml();
  } else if (m === 'rules') {
    html = `<div class="modal wide manuscript rules">${rulesHtml()}</div>`;
  } else if (m === 'menu' || (!S && !ui.online)) {
    html = menuHtml();
  } else if (lobby) {
    html = lobbyHtml();
  } else if (!S) {
    html = '';
  } else if (S.phase === 'over' && !m && !ui.winnerClosed) {
    const w = S.players[S.winner];
    const table = S.players.map((p, i) => ({ p, i, vp: totalVP(i) })).sort((a, b) => b.vp - a.vp)
      .map(o => `<div class="row" style="margin:4px 0"><span class="dot" style="--pc:${o.p.color}"></span><b style="flex:1;text-align:left">${esc(o.p.name)}</b>${o.vp} points${hiddenVP(o.i) ? ` <span class="hint">(${hiddenVP(o.i)} secret)</span>` : ''}</div>`).join('');
    html = `<div class="modal manuscript handoff" style="--pc:${w.color}">
      <div class="round">Game over after ${S.round} rounds</div>
      <div class="winner">🏆 ${dot(w)} ${esc(w.name)} ${isOnline() && S.winner === meIdx() ? '— you' : ''} win${isOnline() && S.winner === meIdx() ? '' : 's'}!</div>
      <div style="max-width:320px;margin:14px auto">${table}</div>
      <div class="footer" style="justify-content:center"><button data-act="closeWinner">Look at the board</button>
        ${isOnline() ? '<button class="primary" data-act="rematch">New game, same players</button>' : '<button class="primary" data-act="menu">Play again</button>'}</div></div>`;
  } else if (isOnline() && S.offer && S.offer.to === meIdx() && !m) {
    const o = S.offer, from = S.players[o.from], mine = me();
    const ok = RES.every(r => mine.res[r] >= (o.get[r] || 0));
    html = `<div class="modal manuscript handoff" style="--pc:${from.color}"><h2 class="msPlain">Trade offer</h2>
      <p>${whoHtml(from)} offers you <b>${fmtRes(o.give)}</b><br>for your <b>${fmtRes(o.get)}</b>.</p>
      <p class="hint">You have ${fmtRes(mine.res) || 'no cards'}.</p>
      <div class="footer" style="justify-content:center">
        <button data-act="declineOffer">Decline</button><button class="primary" data-act="acceptOffer" ${ok ? '' : 'disabled title="You don\'t have those cards"'}>Accept</button></div></div>`;
  } else if (pend && pend.type === 'discard' && (isOnline() ? pend.queue.includes(meIdx()) : pend.queue.some(x => !S.players[x].bot))) {
    const j = isOnline() ? meIdx() : pend.queue.find(x => !S.players[x].bot), q = S.players[j], need = pend.need[j];
    if (!ui.discard || ui.discard.j !== j) ui.discard = { j, sel: emptyRes() };
    const d = ui.discard, chosen = sumRes(d.sel);
    html = `<div class="modal manuscript" style="--pc:${q.color}"><h2 class="msPlain">${esc(q.name)}: return ${need} cards</h2>
          <p>A 7 was rolled and you hold ${resTotal(q)} cards. Choose ${need} to give back to the bank.</p>
          ${stepHead()}
          <div class="stepper"><span>You have</span>${RES.map(r => `<div class="cell"><b>${q.res[r]}</b></div>`).join('')}</div>
          ${stepper(d.sel, q.res, 'discard', 'Return')}
          <div class="footer"><span class="hint">${chosen} / ${need} chosen</span>
            <button class="primary" data-act="doDiscard" ${chosen === need ? '' : 'disabled'}>Return cards</button></div></div>`;
  } else if (pend && pend.type === 'steal' && myTurn()) {
    html = `<div class="modal manuscript"><h2 class="msPlain">Steal a card</h2>
      <p>Pick a player next to the Bandit. You take 1 random card from them.</p>
      <div class="row">${pend.victims.map(j => `<button data-act="steal" data-j="${j}" >${dot(S.players[j])} ${esc(S.players[j].name)} (${resTotal(S.players[j])} cards)</button>`).join('')}</div></div>`;
  } else if (m && m.type === 'bank') {
    const p = cur(), rate = rateFor(S.current, m.give);
    html = `<div class="modal manuscript"><h2 class="msPlain">⚓ Trade with the bank</h2>
      <p>Your rates: ${RES.map(r => `${resIcon(r)} ${rateFor(S.current, r)}:1`).join(' · ')}<br><span class="hint">4:1 normally, 3:1 or 2:1 with a harbour.</span></p>
      <div class="row">Give ${rate} <select data-field="give">${resOptions(m.give)}</select> for 1 <select data-field="get">${resOptions(m.get)}</select>
        <button class="primary" data-act="doBank" ${m.give !== m.get && p.res[m.give] >= rate && S.bank[m.get] > 0 ? '' : 'disabled'}>Trade</button></div>
      <p class="hint">You have ${fmtRes(p.res) || 'no cards'}.</p>
      <div class="footer"><button data-act="closeModal">Done</button></div></div>`;
  } else if (m && m.type === 'trade') {
    const p = cur(), q = S.players[m.partner];
    const others = S.players.map((o, i) => i).filter(i => i !== S.current);
    if (m.confirming) {
      html = `<div class="modal manuscript handoff" style="--pc:${q.color}"><h2 class="msPlain">Trade offer</h2>
        <p><b>${esc(p.name)}</b> offers <b>${fmtRes(m.give)}</b><br>for your <b>${fmtRes(m.get)}</b>.</p>
        <div class="big">${dot(q)} ${esc(q.name)}, do you accept?</div>
        <div class="footer" style="justify-content:center">
          <button data-act="declineTrade">Decline</button><button class="primary" data-act="acceptTrade">Accept</button></div></div>`;
    } else {
      html = `<div class="modal wide manuscript"><h2 class="msPlain">🤝 Trade with a player</h2>
        <div class="row">Trade with <select data-field="partner">${others.map(i => `<option value="${i}" ${i === m.partner ? 'selected' : ''}>${esc(S.players[i].name)} (${resTotal(S.players[i])} cards)</option>`).join('')}</select></div>
        ${stepHead()}
        <div class="stepper"><span>You have</span>${RES.map(r => `<div class="cell"><b>${p.res[r]}</b></div>`).join('')}</div>
        ${stepper(m.give, p.res, 'give', 'You give')}
        <div class="stepper"><span>${esc(q.name)} has</span>${RES.map(r => `<div class="cell"><b>${q.res[r]}</b></div>`).join('')}</div>
        ${stepper(m.get, q.res, 'get', 'You want')}
        <p class="hint">You can only offer cards you have and ask for cards ${esc(q.name)} has. Both sides must offer something, and you can't swap a resource for the same one. ${esc(q.name)} decides ${isOnline() ? 'on their device' : 'on the next screen'}.</p>
        <div class="footer"><button data-act="closeModal">Cancel</button>
          <button class="primary" data-act="proposeTrade" ${sumRes(m.give) && sumRes(m.get) && !RES.some(r => m.give[r] && m.get[r]) ? '' : 'disabled'}>Offer to ${esc(q.name)}</button></div>
        ${m.note ? `<p class="hint">${esc(m.note)}</p>` : ''}</div>`;
    }
  } else if (m && m.type === 'harvest') {
    html = `<div class="modal manuscript"><h2 class="msPlain">Harvest Festival</h2><p>Take any 2 resources from the bank.</p>
      <div class="row"><select data-field="a">${resOptions(m.a, r => S.bank[r] > 0)}</select> and <select data-field="b">${resOptions(m.b, r => S.bank[r] > 0)}</select></div>
      <div class="footer"><button data-act="closeModal">Cancel</button><button class="primary" data-act="doHarvest">Take them</button></div></div>`;
  } else if (m && m.type === 'monopoly') {
    html = `<div class="modal manuscript"><h2 class="msPlain">Monopoly</h2><p>Name a resource. Every other player gives you all of theirs.</p>
      <div class="row">${RES.map(r => `<button data-act="doMonopoly" data-res="${r}">${resIcon(r)} ${RES_INFO[r].name}</button>`).join('')}</div>
      <div class="footer"><button data-act="closeModal">Cancel</button></div></div>`;
  }
  // only redraw a dialog when it changed, and only animate it when a new one opens (no blinking)
  const key = html ? (html.match(/<h2[^>]*>.*?<\/h2>|class="winner">[^<]*/) || [html.slice(0, 60)])[0] : null;
  if (html !== ui.ovHtml) {
    const focused = document.activeElement && ov.contains(document.activeElement) ? document.activeElement : null;
    const keep = focused && focused.matches('input, select') ? [...ov.querySelectorAll('input, select')].indexOf(focused) : -1;
    const top = key === ui.ovKey && ov.firstElementChild ? ov.firstElementChild.scrollTop : 0;
    ov.innerHTML = pict(html); ui.ovHtml = html;
    const md = ov.querySelector('.modal');
    if (md && key !== ui.ovKey) md.classList.add('appear');
    if (md && top) md.scrollTop = top;
    if (keep >= 0 && key === ui.ovKey) { const el = ov.querySelectorAll('input, select')[keep]; if (el) { el.focus({ preventScroll: true }); if (el.type === 'text') el.setSelectionRange(el.value.length, el.value.length); } }
  }
  syncSound();
  ui.ovKey = key;
  ov.classList.toggle('hidden', !html);
}

function toast(msg) {
  const t = $('toast');
  t.innerHTML = pict(msg); t.classList.remove('hidden');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}

// ================================================================ the board
function marksFor() {
  if (!S || !myTurn()) return [];
  if (ui.drag) return ui.drag.targets;
  if (S.phase === 'setup') return validTargets(S.setupPiece);
  if (S.pending && S.pending.type === 'bandit') return validTargets('bandit');
  if (S.pending && S.pending.type === 'roads') return validTargets('road');
  return [];
}
function autoKind() {
  if (!myTurn()) return null;
  if (S.phase === 'setup') return S.setupPiece;
  if (S.pending && S.pending.type === 'bandit') return 'bandit';
  if (S.pending && S.pending.type === 'roads') return 'road';
  return null;
}
// what the island should look like: its theme, the season and the weather
function worldNow() {
  const on = weatherOn();
  return { theme: opts().theme, season: on ? season().key : "summer", weather: on ? weather() : "clear" };
}
function renderBoard() {
  if (!S || !Board3D.ok) return;
  Board3D.setWorld(worldNow());
  Board3D.build();
  Board3D.syncPieces();
  const hidden = ui.modal || S.awaitingHandoff;
  Board3D.setMarks({
    list: hidden ? [] : marksFor(),
    kind: ui.drag ? ui.drag.kind : autoKind(),
    color: cur().color,
    hover: ui.drag ? ui.drag.hover : null,
    selected: ui.selected,
  });
}

function render() {
  noteViewer();
  renderTop(); renderDock(); renderLeft(); renderScore(); renderDrawer(); renderTileCard(); renderOverlay(); renderHint(); renderCoach(); renderDice();
  layout();
  renderBoard();
  Music.ambience(worldNow().weather);
  if (!S) return;
  botTick();
  playSounds();
  // a new turn: say whose it is
  if (S.phase === 'play' && !S.awaitingHandoff && ui.seenTurn !== S.turn) {
    if (ui.seenTurn !== null && (!isOnline() || myTurn())) Music.sfx('turn');
    ui.seenTurn = S.turn;
    if (isOnline()) toast(myTurn() ? '🎲 <b>Your turn!</b>' : `${whoHtml(cur())}'s turn · Round ${S.round}`);
    else toast(`${whoHtml(cur())}'s turn · Round ${S.round}`);
  }
  // building between turns (5–6 players): tell the player whose go it is
  if (S.between && ui.seenBetween !== S.turn + ':' + S.current) {
    ui.seenBetween = S.turn + ':' + S.current;
    if (myTurn()) toast(`🔨 ${isOnline() ? 'You' : whoHtml(cur())} may build between turns.`);
  }
  if (S.lastSteal && JSON.stringify(S.lastSteal) !== ui.seenSteal) {
    ui.seenSteal = JSON.stringify(S.lastSteal);
    const st = S.lastSteal, thief = S.players[st.by], victim = S.players[st.from];
    if (st.res && st.by === meIdx()) toast(`${isOnline() ? 'You' : esc(thief.name) + ', you'} stole ${resIcon(st.res)} ${RES_INFO[st.res].name} from ${esc(victim.name)}.`);
    else if (st.res && isOnline() && st.from === meIdx()) toast(`${whoHtml(thief)} stole your ${resIcon(st.res)} ${RES_INFO[st.res].name}.`);
  }
}
onChange = render;

// Sound effects follow what changed in the game, so moves made on other devices are heard too.
// The first look at a game (loading, joining) is silent.
function soundSnap() {
  const b = Object.values(S.buildings);
  return {
    seed: S.seed, phase: S.phase, bandit: S.bandit, log0: S.log[0],
    villages: b.filter(x => x.kind === 'village').length, towns: b.filter(x => x.kind === 'town').length,
    roads: Object.keys(S.roads).length, deck: S.deck.length, dev: S.players.reduce((n, p) => n + p.dev.length, 0),
  };
}
function playSounds() {
  const now = soundSnap(), was = ui.sound;
  ui.sound = now;
  if (!was || was.seed !== now.seed) { Board3D.celebrate(false); return; }
  if (now.towns > was.towns) Music.sfx('town');
  else if (now.villages > was.villages) Music.sfx('village');
  if (now.roads > was.roads) Music.sfx('road');
  if (now.bandit !== was.bandit) Music.sfx('bandit');
  if (now.deck < was.deck || now.dev < was.dev) Music.sfx('card');
  if (now.log0 !== was.log0) {
    const k = S.log.indexOf(was.log0), fresh = S.log.slice(0, k < 0 ? 3 : k).join('\n');
    if (/ traded /.test(fresh)) Music.sfx('trade');
    if (/ stole /.test(fresh)) Music.sfx('steal');
    if (/ now has the /.test(fresh)) Music.sfx('award');
  }
  if (now.phase === 'over' && was.phase !== 'over') { Music.sfx('win'); celebrate(); }
}

// ================================================================ dice
function flashRoll(d) {
  const sum = d[0] + d[1];
  if (sum === 7 || !S) return;
  const hit = GEO.hexes.filter(h => S.tiles[h.id].num === sum && h.id !== S.bandit).map(h => h.id);
  const blocked = S.tiles[S.bandit].num === sum ? S.bandit : null;
  Board3D.flash(hit, blocked);
  flyGains(sum);
}

// The resource cards a roll paid out fly from their tiles to whoever earned them: into the hand
// shown in the dock, or to the player's chip at the top.
const REDUCE_MOTION = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function flyGains(sum) {
  const lr = S && S.lastRoll;
  if (!lr || !lr.gains || lr.sum !== sum || REDUCE_MOTION || document.hidden || !Board3D.ok) return;
  const handOwner = meIdx();
  let k = 0;
  for (const [js, g] of Object.entries(lr.gains)) {
    const j = +js;
    for (const r of RES) {
      if (!g[r]) continue;
      const from = GEO.hexes.filter(h => h.id !== S.bandit && S.tiles[h.id].num === sum && TERRAIN[S.tiles[h.id].terrain].res === r
        && h.verts.some(v => S.buildings[v] && S.buildings[v].owner === j));
      if (!from.length) continue;
      const dockCard = j === handOwner && document.querySelector(`#dock .rcard.r-${r}`);
      const chip = document.querySelectorAll('#topbar .chip')[j];
      const target = [dockCard, chip].find(el => el && el.getClientRects().length);
      if (!target) continue;
      for (let n = 0; n < g[r]; n++) flyCard(r, Board3D.screenOf({ type: 'h', id: from[n % from.length].id }), target, k++ * 110);
    }
  }
}
function flyCard(r, [x0, y0], target, delay) {
  const el = document.createElement('div');
  el.className = `flyCard r-${r}`;
  el.innerHTML = resIcon(r);
  document.body.appendChild(el);
  const tr = target.getBoundingClientRect(), x1 = tr.left + tr.width / 2, y1 = tr.top + tr.height / 2;
  const mx = (x0 + x1) / 2 + (x1 > x0 ? -1 : 1) * 40, my = Math.min(y0, y1) - 70;   // a curve up and over
  const at = (x, y, s, o) => ({ transform: `translate(${x - 17}px, ${y - 23}px) scale(${s})`, opacity: o });
  const a = el.animate([at(x0, y0, 0.4, 0), at(x0, y0 - 18, 1.05, 1), at(mx, my, 1, 1), at(x1, y1, 0.55, 0.9)],
    { duration: 900, delay, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'both' });
  a.onfinish = () => { el.remove(); target.classList.remove('caught'); void target.offsetWidth; target.classList.add('caught'); };
  a.oncancel = () => el.remove();
}

// A win: confetti in the players' colours, and the camera slowly circles the island.
function celebrate() {
  Board3D.celebrate(true);
  if (REDUCE_MOTION) return;
  const cv = document.createElement('canvas');
  cv.className = 'confetti';
  document.body.appendChild(cv);
  const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  const colors = [...S.players.map(p => p.color), '#ffd54a', '#fff3c4'];
  const bits = Array.from({ length: Math.min(220, Math.round(W * H / 6000)) }, (_, i) => ({
    x: W * (i % 2 ? 0.15 : 0.85) + (Math.random() - 0.5) * 80, y: H * 0.75,
    vx: (i % 2 ? 1 : -1) * (2 + Math.random() * 6), vy: -(9 + Math.random() * 9),
    w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4,
    c: colors[i % colors.length],
  }));
  const t0 = performance.now();
  (function frame(now) {
    const t = now - t0;
    g.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += 0.28; b.vx *= 0.99; b.vy = Math.min(b.vy, 4.5);
      b.x += b.vx + Math.sin((t + b.a * 400) / 300) * 0.6; b.y += b.vy; b.a += b.va;
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.scale(1, Math.cos(t / 120 + b.a));
      g.globalAlpha = Math.max(0, Math.min(1, (5200 - t) / 900));
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
    if (t < 5200) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}
function roll() {
  if (!S || S.phase !== 'play' || !myTurn() || S.awaitingHandoff || S.rolled || S.pending || ui.rolling || ui.modal) return;
  const d = [1 + rand(6), 1 + rand(6)];
  ui.seenRoll = S.turn + ':' + (d[0] + d[1]);     // this device already shows this roll
  if (!Board3D.ok) Music.sfx("dice");             // the 3D dice make their own clatter
  ui.rolling = true; render();
  let done = false;
  const finish = () => {
    if (done) return; done = true;
    ui.rolling = false;
    act(() => doRoll(d)).then(() => { flashRoll(d); rollPop(d); });
  };
  Board3D.roll(d, finish);
  setTimeout(finish, 4500);                        // in case the animation is paused (hidden tab)
}
// Another player rolled: show their dice tumbling here too.
const rollKey = () => (S && S.lastRoll ? S.turn + ':' + S.lastRoll.sum : null);
function remoteDice() {
  const k = rollKey();
  if (!k || k === ui.seenRoll) return;
  ui.seenRoll = k;
  if (ui.rolling) return;
  if (document.hidden) return;                     // nobody is watching: skip the show
  const d = S.dice.slice();
  ui.rolling = true;
  if (!Board3D.ok) Music.sfx("dice");             // the 3D dice make their own clatter
  let done = false;
  const finish = () => { if (done) return; done = true; ui.rolling = false; render(); flashRoll(d); rollPop(d); };
  Board3D.roll(d, finish);
  setTimeout(finish, 4500);
}

// ================================================================ computer players
// Bots move one step at a time with a short pause, so everyone can follow. On one PC this
// screen runs them; online the host's device does, and everyone sees the moves arrive.
const isBot = i => !!(S && S.players[i] && S.players[i].bot);
const runsBots = () => !!S && (!isOnline() || (ui.online.room && ui.online.room.host === Net.myId));
const BOT_PACE = { setup: 650, roll: 900, move: 1000, end: 700, discard: 700, offer: 1300 };

// What a bot has to do right now: { delay, run } or null.
function botTask() {
  if (!S || S.phase === 'over' || ui.rolling) return null;
  const i = S.current, pend = S.pending;
  if (S.phase === 'setup') {
    if (!isBot(i)) return null;
    return { delay: BOT_PACE.setup, run: () => act(() => { if (isBot(S.current) && S.phase === 'setup') { const t = Bot.setupMove(S.current); if (t && t.id !== null) place(S.setupPiece, t); } }) };
  }
  if (S.awaitingHandoff) return null;
  if (pend && pend.type === 'discard') {
    const j = pend.queue.find(isBot);
    if (j === undefined) return null;
    return { delay: BOT_PACE.discard, run: () => act(() => { const p = S.pending; if (p && p.type === 'discard' && p.queue.includes(j)) discard(j, Bot.discardPick(j, p.need[j])); }) };
  }
  // an offer from a person, sent to a bot (online)
  if (S.offer && isBot(S.offer.to)) {
    return { delay: BOT_PACE.offer, run: () => act(() => {
      const o = S.offer;
      if (!o || !isBot(o.to)) return;
      S.offer = null;
      if (Bot.acceptTrade(o.to, o.from, o.give, o.get) && playerTrade(o.to, o.give, o.get)) return;
      log(`${S.players[o.to].name} declined ${S.players[o.from].name}'s offer.`);
    }) };
  }
  if (!isBot(i) || S.offer) return null;
  if (pend && pend.type === 'bandit') return { delay: BOT_PACE.move, run: () => act(() => { if (isBot(S.current) && S.pending && S.pending.type === 'bandit') place('bandit', { type: 'h', id: Bot.banditHex(S.current) }); }) };
  if (pend && pend.type === 'steal') return { delay: BOT_PACE.move, run: () => act(() => { if (isBot(S.current) && S.pending && S.pending.type === 'steal') steal(Bot.victim(S.current, S.pending.victims)); }) };
  if (pend && pend.type === 'roads') return { delay: BOT_PACE.move, run: () => act(() => {
    if (!isBot(S.current) || !S.pending || S.pending.type !== 'roads') return;
    const t = Bot.roadPlan(S.current) || validTargets('road')[0];
    if (!t || !place('road', t)) S.pending = null;
  }) };
  if (pend) return null;
  if (S.between) return { delay: BOT_PACE.move, run: () => act(() => botMain(true)) };
  if (!S.rolled) {
    if (Bot.beforeRoll(i)) return { delay: BOT_PACE.move, run: () => act(() => { if (isBot(S.current) && !S.rolled) botPlay(Bot.beforeRoll(S.current)); }) };
    return { delay: BOT_PACE.roll, run: botRoll };
  }
  return { delay: BOT_PACE.move, run: () => act(() => botMain(false)) };
}
// one move of the bot whose turn it is, worked out on the latest state (inside act)
function botMain(between) {
  const i = S.current;
  if (!isBot(i) || S.pending || S.phase !== 'play' || !S.rolled || !!S.between !== between) return;
  ui.botMoves = (ui.botMoves || 0) + 1;
  const m = ui.botMoves > 30 ? { type: 'end' } : Bot.mainMove(i, { between });   // never loop for ever
  if (m.type === 'play') botPlay(m);
  else if (m.type === 'build') { if (!place(m.kind, m.target)) endOrPass(); }
  else if (m.type === 'dev') { if (!buyDev()) endOrPass(); }
  else if (m.type === 'bank') { if (!bankTrade(m.give, m.get)) endOrPass(); }
  else endOrPass();
}
function endOrPass() { ui.botMoves = 0; if (S.between) passBuild(); else endTurn(); }
function botPlay(m) { if (m && !playDev(m.card, m.arg) && m.card !== 'knight') endOrPass(); }
// a bot throws the dice: the same tumble on the table as for a person
function botRoll() {
  return new Promise(resolve => {
    const d = [1 + rand(6), 1 + rand(6)];
    ui.seenRoll = S.turn + ':' + (d[0] + d[1]);
    ui.rolling = true; render();
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      ui.rolling = false;
      act(() => { if (isBot(S.current) && S.phase === 'play' && !S.rolled && !S.pending) doRoll(d); })
        .then(() => { flashRoll(d); rollPop(d); }).finally(resolve);
    };
    Board3D.roll(d, finish);
    setTimeout(finish, 4500);
  });
}
function botTick() {
  if (ui.botTimer || ui.botBusy || !runsBots() || !botTask()) return;
  ui.botTimer = setTimeout(() => {
    ui.botTimer = 0;
    const t = botTask();
    if (!t || ui.botBusy) return;
    ui.botBusy = true;
    Promise.resolve().then(t.run).catch(() => {}).finally(() => { ui.botBusy = false; botTick(); });
  }, botTask().delay);
}
// a person's turn just started on this screen: theirs is the hand shown while bots play
function noteViewer() {
  if (S && !isOnline() && S.phase !== 'over' && !isBot(S.current)) ui.viewer = S.current;
  if (S && S.phase === 'play' && S.turn !== ui.botTurn) { ui.botTurn = S.turn; ui.botMoves = 0; }
}

// ================================================================ online rooms
const ROOM_KEY = 'hexhold-room', NAME_KEY = 'hexhold-name';
function myName() { return (ui.oname || '').trim().slice(0, 16); }

// A new copy of the room arrived (from this device's own move, or someone else's).
function adoptRoom(room) {
  const o = ui.online;
  if (!o) return;
  o.room = room;
  o.seat = room ? room.seats.findIndex(s => s.id === Net.myId) : -1;
  if (room && room.status === 'playing' && room.S && o.seat >= 0) {
    const prev = S;
    S = room.S;
    if (!prev || prev.seed !== S.seed) {           // a game we hadn't seen yet: set it up
      applyHarbors();
      ui.selected = null; ui.drag = null; ui.winnerClosed = false; ui.modal = ui.modal === 'menu' || ui.modal === 'rules' ? ui.modal : null;
      ui.seenRoll = rollKey(); ui.seenTurn = null; ui.seenSteal = S.lastSteal ? JSON.stringify(S.lastSteal) : null;
      ui.prevHand = null;
      Board3D.resetView();
    } else remoteDice();
    if (ui.modal && ui.modal.type && !myTurn()) ui.modal = null;    // a trade/bank dialog left over from my turn
  } else {
    S = null;
  }
  render();
}

function onRoomValue(code, room) {
  const o = ui.online;
  if (!o || o.code !== code) return;
  if (o.room === undefined) {                    // first look at the room
    if (!room) { leaveRoom(`There is no room called ${code}. Check the code, or create a new room.`); return; }
    const seated = room.seats.some(s => s.id === Net.myId);
    if (!seated) {
      if (room.status !== 'lobby') { leaveRoom(`The game in room ${code} has already started.`); return; }
      if (room.seats.length >= MAX_PLAYERS) { leaveRoom(`Room ${code} is full (${MAX_PLAYERS} players).`); return; }
      const name = myName() || `Player ${room.seats.length + 1}`;
      // show the room first: Firebase may report the joined room while update() is still starting,
      // and drawing the older copy after that would hide the new seat
      adoptRoom(room);
      Net.update(code, r => {
        if (!r || r.status !== 'lobby' || r.seats.length >= MAX_PLAYERS || r.seats.some(s => s.id === Net.myId)) return;
        r.seats.push({ id: Net.myId, name });
        return r;
      }).then(res => { if (ui.online && ui.online.code === code && res.room) adoptRoom(res.room); }).catch(() => {});
      return;
    }
  }
  adoptRoom(room);
}

function enterRoom(code) {
  if (ui.online) stopWatching();
  ui.online = { code, room: undefined, seat: -1, unwatch: null };
  ui.notice = ''; ui.modal = null; ui.drawer = null;
  Net.store.setItem(ROOM_KEY, code);
  localSave = false; S = null;
  history.replaceState(null, '', roomLink(code));
  ui.online.unwatch = Net.watch(code, room => onRoomValue(code, room));
  render();
}
function stopWatching() { if (ui.online && ui.online.unwatch) ui.online.unwatch(); }

function leaveRoom(notice) {
  const o = ui.online;
  if (!o) return;
  // in the lobby, give the seat back (and hand over the host role). Keep watching until that is
  // done: Firebase runs the change on its copy of the room, which it only keeps while watched.
  if (o.room && o.room.status === 'lobby' && o.seat >= 0) {
    const unwatch = o.unwatch;
    Net.update(o.code, r => {
      if (!r || r.status !== 'lobby') return;
      r.seats = r.seats.filter(s => s.id !== Net.myId);
      if (!r.seats.some(s => !s.bot)) return null;   // last person out: the room is removed
      if (r.host === Net.myId) r.host = r.seats.find(s => !s.bot).id;
      return r;
    }).catch(() => {}).then(() => unwatch && unwatch());
    o.unwatch = null;
  } else stopWatching();
  ui.online = null; ui.notice = notice || ''; ui.modal = null; ui.drawer = null;
  Net.store.removeItem(ROOM_KEY);
  localSave = true; S = null;
  const u = new URL(location.href); u.searchParams.delete('room'); history.replaceState(null, '', u.toString());
  render();
}

// a change to the room in the lobby, by the host only
function lobbyEdit(fn) {
  return Net.update(ui.online.code, r => {
    if (!r || r.status !== 'lobby' || r.host !== Net.myId) return;
    fn(r);
    return r;
  }).then(res => res.room && adoptRoom(res.room));
}

function createRoom() {
  const name = myName() || 'Player 1';
  ui.oname = name; Net.store.setItem(NAME_KEY, name);
  ui.notice = 'Creating a room…'; render();
  Net.ready().then(async () => {
    for (let tries = 0; tries < 6; tries++) {
      const code = Net.newCode();
      const res = await Net.update(code, cur => cur ? undefined : {
        v: 1, code, status: 'lobby', host: Net.myId, seats: [{ id: Net.myId, name }], S: null, created: Date.now(),
      });
      if (res.committed) { enterRoom(code); return; }
    }
    throw new Error('no free room code');
  }).catch(e => { ui.notice = 'Could not create a room: ' + (e.message || e); render(); });
}
function joinRoom(code) {
  code = Net.cleanCode(code);
  if (code.length !== 5) { ui.notice = 'A room code has 5 letters or digits.'; render(); return; }
  if (myName()) Net.store.setItem(NAME_KEY, myName());
  Net.ready().then(() => enterRoom(code)).catch(e => { ui.notice = 'Could not connect: ' + (e.message || e); render(); });
}

// ================================================================ drag & drop
const ghost = $('ghost');
function startDrag(kind, e) {
  Music.sfx("pick");
  ui.drag = { kind, targets: validTargets(kind), hover: null, sx: e.clientX, sy: e.clientY, moved: false, sticky: false };
  ghost.src = Board3D.iconFor(kind, kind === 'bandit' ? undefined : cur().color);
  ghost.classList.remove('hidden');
  moveGhost(e);
  document.body.classList.add('dragging');
  renderHint(); renderBoard();
}
function moveGhost(e) { ghost.style.left = (e.clientX - 50) + 'px'; ghost.style.top = (e.clientY - 60) + 'px'; }
function endDrag() {
  ui.drag = null;
  ghost.classList.add('hidden');
  document.body.classList.remove('dragging');
  renderHint(); renderBoard();
}
function overPanel(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  return !!(el && el.closest('#dock, #topbar, #drawer, #tileCard, #leftPanel, #scoreCard, #viewBtns'));
}
function updateHover(e) {
  const rect = $('board').getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height && !overPanel(e);
  const best = inside ? Board3D.nearest(x, y, ui.drag.targets, true) : null;
  ui.drag.hover = best;
  ui.drag.overBoard = inside;
  ghost.style.opacity = best ? '0' : '1';
  renderBoard();
}
function dropHelp(kind) {
  if (kind === 'bandit') return 'Drop the Bandit on one of the glowing tiles.';
  if (kind === 'road') return 'Roads go on the <b>sides</b> of tiles: drop it on a glowing line next to your village or road.';
  if (kind === 'town') return 'A Town replaces one of your Villages: drop it on a glowing village.';
  return 'Villages go on the <b>corners</b> where tiles meet: drop it on a glowing ring.';
}

document.addEventListener('pointerdown', e => {
  const pc = e.target.closest('[data-piece]');
  if (!pc) return;
  e.preventDefault();
  if (ui.modal || !S) return;
  if (pc.classList.contains('disabled') || pc.dataset.off) { if (pc.dataset.reason) toast(esc(pc.dataset.reason)); return; }
  if (ui.drag && ui.drag.kind === pc.dataset.piece) { endDrag(); return; }
  startDrag(pc.dataset.piece, e);
});
window.addEventListener('pointermove', e => {
  if (!ui.drag) return;
  moveGhost(e);
  if (Math.hypot(e.clientX - ui.drag.sx, e.clientY - ui.drag.sy) > 6) ui.drag.moved = true;
  updateHover(e);
});
window.addEventListener('pointerup', e => {
  if (!ui.drag) return;
  if (!ui.drag.moved && !ui.drag.sticky) { ui.drag.sticky = true; return; } // a click: the piece follows the cursor until the next click
  updateHover(e);
  const { kind, hover, overBoard } = ui.drag;
  endDrag();
  if (hover) act(() => place(kind, hover));
  else if (overBoard) toast(dropHelp(kind));
});
window.addEventListener('pointercancel', () => { if (ui.drag) endDrag(); });
// stop the browser's own image dragging from taking over a piece
document.addEventListener('dragstart', e => e.preventDefault());

Board3D.canOrbit = () => !ui.drag;
Board3D.onThunder = () => Music.sfx("thunder");
Board3D.onDiceHit = v => Music.sfx("diceHit", v);
Board3D.onClick = (x, y) => {
  if (!S || ui.modal || S.awaitingHandoff) return;
  const kind = autoKind();
  if (kind) {                                   // click straight on a glowing spot
    const t = Board3D.nearest(x, y, validTargets(kind));
    if (t) { act(() => place(kind, t)); return; }
  }
  const h = Board3D.hexAt(x, y);
  ui.selected = h === null || h === ui.selected ? null : h;
  renderTileCard(); renderBoard();
};

// ================================================================ input
// Change game options: the menu's for a game on this PC, or the room's (host only) in an online lobby.
function setOpts(patch) {
  if (ui.online && ui.online.room && ui.online.room.status === 'lobby') {
    Net.update(ui.online.code, r => {
      if (!r || r.status !== 'lobby' || r.host !== Net.myId) return;
      r.opts = { ...DEFAULT_OPTS, ...(r.opts || {}), ...patch };
      return r;
    }).then(res => res.room && adoptRoom(res.room));
    render();
    return;
  }
  Object.assign(ui.opts, patch);
  try { localStorage.setItem(OPTS_KEY, JSON.stringify(ui.opts)); } catch (e) { /* storage unavailable */ }
  render();
}
const ACTIONS = {
  rules: () => { ui.prevModal = ui.modal; ui.modal = 'rules'; render(); },
  menu: () => { ui.modal = 'menu'; render(); },
  music: () => { Music.toggle(); render(); },
  closeModal: () => { ui.modal = ui.modal === 'rules' && ui.prevModal === 'menu' ? 'menu' : null; ui.prevModal = null; render(); },
  setCount: d => {
    ui.count = +d.n;
    for (let i = 1; i < ui.count; i++) { const before = ui.colors.slice(0, i); if (before.includes(ui.colors[i])) ui.colors[i] = nextColor(ui.colors[i], before); }
    render();
  },
  pickColor: d => {
    const i = +d.i, taken = ui.colors.slice(0, ui.count).filter((_, k) => k !== i);
    ui.colors[i] = nextColor(ui.colors[i], taken);
    render();
  },
  pickSeatColor: () => Net.update(ui.online.code, r => {
    if (!r || r.status !== 'lobby') return;
    const me = r.seats.findIndex(s => s.id === Net.myId);
    if (me < 0) return;
    const cols = seatColors(r.seats);
    cols[me] = nextColor(cols[me], cols.filter((_, k) => k !== me));
    r.seats.forEach((s, k) => { s.color = cols[k]; });
    return r;
  }).then(res => res.room && adoptRoom(res.room)),
  setOpt: d => setOpts({ [d.k]: d.v === 'true' ? true : d.v === 'false' ? false : d.v }),
  setMap: d => setOpts({ fair: d.v === 'fair', map: d.v === 'mine' ? 'mine' : 'random' }),
  ...ED_ACTIONS,
  ...COACH_ACTIONS,
  menuTab: d => { ui.menuTab = d.v; render(); },
  // the host fills empty seats in the lobby with computer players (their moves run on the host's device)
  addBot: () => lobbyEdit(r => {
    if (r.seats.length >= MAX_PLAYERS) return;
    const used = r.seats.map(s => s.name);
    r.seats.push({ id: 'bot-' + Math.random().toString(36).slice(2, 9), name: BOT_NAMES.find(n => !used.includes(n)) || 'Computer', bot: 'normal' });
  }),
  removeBot: d => lobbyEdit(r => { if (r.seats[+d.i] && r.seats[+d.i].bot) r.seats.splice(+d.i, 1); }),
  botLevel: d => lobbyEdit(r => { const s = r.seats[+d.i]; if (s && s.bot) s.bot = s.bot === 'easy' ? 'normal' : 'easy'; }),
  weatherInfo: () => { if (S) toast(weatherText()); },
  start: () => {
    if (ui.online) leaveRoom();
    const names = [];
    for (let i = 0; i < ui.count; i++) names.push(ui.names[i].trim() || (ui.bots[i] ? BOT_NAMES[i] : `Player ${i + 1}`));
    ui.modal = null; ui.selected = null; ui.discard = null; ui.drawer = null; ui.winnerClosed = false; ui.prevHand = null; ui.notice = '';
    Board3D.resetView();                           // before the new island is drawn, so its fly-over can play
    ui.viewer = null;
    newGame(names, ui.colors.slice(0, ui.count).map(c => COLORS[c]), withMap(ui.opts, ui.count > 4), ui.bots.slice(0, ui.count));
  },
  continue: () => {
    if (ui.online) leaveRoom();
    S = loadSave(); applyHarbors(); ui.modal = null; ui.notice = '';
    ui.seenSteal = S.lastSteal ? JSON.stringify(S.lastSteal) : null;
    act(() => {});                                 // an old save may still wait at the hand-over screen
  },
  // online
  createRoom,
  joinRoom: () => joinRoom(ui.ocode),
  leaveRoom: () => leaveRoom(),
  copyLink: () => {
    const link = roomLink(ui.online.code);
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject())
      .then(() => toast('Link copied. Paste it to your friends.'))
      .catch(() => { const el = document.querySelector('[data-select]'); if (el) el.select(); toast('Select the link and copy it.'); });
  },
  startOnline: () => {
    const code = ui.online.code;
    Net.update(code, room => {
      if (!room || room.status !== 'lobby' || room.host !== Net.myId || room.seats.length < 2) return;
      const keep = S;
      quiet = true;
      try { newGame(room.seats.map(s => s.name), seatColors(room.seats).map(c => COLORS[c]), withMap({ ...DEFAULT_OPTS, ...(room.opts || {}) }, room.seats.length > 4), room.seats.map(s => s.bot || '')); room.S = S; } finally { quiet = false; S = keep; }
      room.status = 'playing';
      return room;
    }).then(res => res.room && adoptRoom(res.room));
  },
  rematch: () => {
    Net.update(ui.online.code, room => { if (!room || room.status !== 'playing') return; room.status = 'lobby'; room.S = null; return room; })
      .then(res => res.room && adoptRoom(res.room));
  },
  // playing
  roll,
  endTurn: () => { ui.selected = null; if (ui.drawer === 'cards') ui.drawer = null; act(() => endTurn()); },
  drawer: d => { ui.drawer = ui.drawer === d.tab ? null : d.tab; render(); },
  closeDrawer: () => { ui.drawer = null; render(); },
  closeTile: () => { ui.selected = null; renderTileCard(); renderBoard(); },
  closeWinner: () => { ui.winnerClosed = true; render(); },
  buyDev: () => act(() => buyDev()).then(t => { if (t) toast(`You drew a <b>${DEV[t].name}</b> card.${t === 'vp' ? ' It counts toward your score right away.' : ' You can play it from your next turn.'}`); }),
  playDev: d => {
    if (d.type === 'harvest') { ui.modal = { type: 'harvest', a: 'grain', b: 'ore' }; render(); }
    else if (d.type === 'monopoly') { ui.modal = { type: 'monopoly' }; render(); }
    else { if (d.type === 'knight' || d.type === 'roads') ui.drawer = null; act(() => playDev(d.type)); }
  },
  doHarvest: () => { const { a, b } = ui.modal; ui.modal = null; act(() => playDev('harvest', { a, b })); },
  doMonopoly: d => { ui.modal = null; act(() => playDev('monopoly', { res: d.res })); },
  openBank: () => {
    const p = cur();
    const give = RES.reduce((a, r) => (p.res[r] / rateFor(S.current, r) > p.res[a] / rateFor(S.current, a) ? r : a), 'timber');
    ui.modal = { type: 'bank', give, get: RES.find(r => r !== give) }; render();
  },
  doBank: () => { const { give, get } = ui.modal; act(() => bankTrade(give, get)); },
  openTrade: () => {
    const partner = S.players.findIndex((_, i) => i !== S.current);
    ui.modal = { type: 'trade', partner, give: emptyRes(), get: emptyRes(), confirming: false }; render();
  },
  step: d => {
    const target = d.side === 'discard' ? ui.discard.sel : ui.modal[d.side];
    target[d.res] = Math.max(0, target[d.res] + +d.d);
    render();
  },
  proposeTrade: () => {
    const m = ui.modal;
    if (!tradeValid(m.partner, m.give, m.get)) { m.note = `${S.players[m.partner].name} doesn't have those cards.`; render(); return; }
    if (!isOnline() && S.players[m.partner].bot) {      // a computer answers at once
      const q = S.players[m.partner];
      if (Bot.acceptTrade(m.partner, S.current, m.give, m.get)) {
        ui.modal = null;
        act(() => playerTrade(m.partner, m.give, m.get)).then(() => toast(`${esc(q.name)} accepts your offer.`));
      } else { m.note = `${q.name} declines. Try offering more, or asking for less.`; act(() => log(`${q.name} declined ${cur().name}'s offer.`)); }
      return;
    }
    if (!isOnline()) { m.confirming = true; m.note = ''; render(); return; }
    ui.modal = null;                               // online: the offer goes to the partner's device
    act(() => {
      if (!tradeValid(m.partner, m.give, m.get)) return false;
      S.offer = { from: S.current, to: m.partner, give: m.give, get: m.get };
      log(`${cur().name} offers ${S.players[m.partner].name} ${fmtRes(m.give)} for ${fmtRes(m.get)}.`);
      return true;
    });
  },
  acceptTrade: () => { const m = ui.modal; ui.modal = null; act(() => playerTrade(m.partner, m.give, m.get)); },
  declineTrade: () => { const m = ui.modal; m.confirming = false; act(() => log(`${S.players[m.partner].name} declined ${cur().name}'s offer.`)); },
  acceptOffer: () => act(() => {
    const o = S.offer;
    if (!o || o.to !== meIdx()) return false;
    S.offer = null;
    if (!playerTrade(o.to, o.give, o.get)) log('The trade fell through: the cards are no longer there.');
    return true;
  }),
  declineOffer: () => act(() => {
    const o = S.offer;
    if (!o || o.to !== meIdx()) return;
    S.offer = null;
    log(`${S.players[o.to].name} declined ${S.players[o.from].name}'s offer.`);
  }),
  withdrawOffer: () => act(() => { if (S.offer && S.offer.from === meIdx()) S.offer = null; }),
  doDiscard: () => { const d = ui.discard; ui.discard = null; act(() => discard(d.j, d.sel)); },
  steal: d => act(() => steal(+d.j)),
  resetView: () => Board3D.resetView(),
  zoomIn: () => Board3D.zoomBy(0.8),
  zoomOut: () => Board3D.zoomBy(1.25),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act](b.dataset);
});
document.addEventListener('change', e => {
  if (e.target.dataset.fx !== undefined) { Music.sfx("village"); return; }     // let the player hear the new level
  if (e.target.dataset.bot !== undefined) {                                   // start panel: a person or a computer
    ui.bots[+e.target.dataset.bot] = e.target.value;
    try { localStorage.setItem('hexhold-bots', JSON.stringify(ui.bots)); } catch (x) { /* storage unavailable */ }
    render(); return;
  }
  const f = e.target.dataset.field;
  if (!f || !ui.modal) return;
  if (f === 'partner') { ui.modal.partner = +e.target.value; ui.modal.get = emptyRes(); }
  else ui.modal[f] = e.target.value;
  render();
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.name !== undefined) ui.names[+t.dataset.name] = t.value;
  if (t.dataset.oname !== undefined) ui.oname = t.value;
  if (t.dataset.volume !== undefined) { Music.setVolume(t.value); renderTop(); syncSound(); }
  if (t.dataset.fx !== undefined) { Music.setFxVolume(t.value); renderTop(); syncSound(); }
  if (t.dataset.ocode !== undefined) {
    ui.ocode = Net.cleanCode(t.value);
    const b = document.querySelector('[data-act=joinRoom]');
    if (b) b.classList.toggle('primary', !!ui.ocode);
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (ui.drag) { endDrag(); return; }
    if (ui.modal === 'mapEdit') { ACTIONS.edClose(); return; }
    if (ui.modal && (S || ui.online) && !(ui.modal.confirming)) { ACTIONS.closeModal(); return; }
    if (ui.drawer) { ACTIONS.closeDrawer(); return; }
    if (ui.selected !== null) ACTIONS.closeTile();
  }
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.ocode !== undefined) { ACTIONS.joinRoom(); return; }
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.oname !== undefined) { ui.ocode ? ACTIONS.joinRoom() : createRoom(); return; }
  if ((e.key === ' ' || e.key === 'Enter') && !['INPUT', 'BUTTON', 'SELECT'].includes(e.target.tagName)) { e.preventDefault(); roll(); }
});

// ================================================================ start
if (!Board3D.init($('board'))) {
  $('boardWrap').insertAdjacentHTML('beforeend', '<div class="nogl">The 3D map needs WebGL and an internet connection the first time it loads. Please try a current version of Chrome, Edge, Firefox or Safari.</div>');
}
new ResizeObserver(() => Board3D.resize()).observe($('boardWrap'));
ui.wide = isWide();
window.addEventListener('resize', () => {
  if (isWide() !== ui.wide) { ui.wide = isWide(); render(); }  // the side panel moves into the bottom bar on a phone
  else layout();
});
Board3D.resize();

// Back into an online room? (a room link, or the room this device was last in)
if (Net.available) {
  ui.oname = Net.store.getItem(NAME_KEY) || '';
  const linkRoom = Net.cleanCode(new URLSearchParams(location.search).get('room'));
  const lastRoom = Net.store.getItem(ROOM_KEY);
  if (lastRoom && (!linkRoom || linkRoom === lastRoom)) joinRoom(lastRoom);       // pick up where we left off
  else if (linkRoom) { ui.ocode = linkRoom; ui.modal = 'menu'; ui.notice = `You're invited to room ${linkRoom}. Enter your name and press Join.`; }
  Net.ready().then(() => Net.onConnection(c => { ui.connected = c; if (ui.online) renderTop(); })).catch(() => {});
}
render();

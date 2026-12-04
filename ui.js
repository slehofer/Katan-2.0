'use strict';
// Hexhold — screen layout, dialogs, drag & drop and input.
// The 3D map fills the window. Floating on top: the player strip (top), the dock
// with the current player's hand, pieces and next action (bottom), a side drawer
// (cards / log / costs) and a small card for the selected tile.

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ui = {
  modal: null, names: ['', '', '', ''], count: 3, rolling: false, selected: null, drag: null, discard: null,
  seenSteal: null, toastTimer: 0, drawer: null, winnerClosed: false, prevHand: null, seenGain: null,
};
const resIcon = r => RES_INFO[r].icon;
const costHtml = c => RES.filter(r => c[r]).map(r => `<span class="cost">${c[r] > 1 ? c[r] : ''}${resIcon(r)}</span>`).join('');
const isWide = () => window.innerWidth > 860;

function canAct() { return S && S.phase === 'play' && S.rolled && !S.pending && !ui.rolling && !S.awaitingHandoff; }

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
      const tip = `${p.name}: ${vp} of ${WIN_VP} points shown · ${resTotal(p)} resource cards · ${p.dev.length} development cards · ${p.knights} knights played · longest road ${S.roadLens[i]}`;
      return `<div class="chip ${active ? 'active' : ''}" style="--pc:${p.color}" title="${esc(tip)}">
        <span class="dot"></span><span class="nm">${esc(p.name)}</span>
        <span class="vp">${vp}</span>
        <span class="mini">🂠 ${resTotal(p)} · 📜 ${p.dev.length}</span>
        ${S.longest === i ? '<span class="badge" title="Longest Road: +2 points">🛤</span>' : ''}
        ${S.army === i ? '<span class="badge" title="Largest Army: +2 points">⚔️</span>' : ''}
        ${g ? `<span class="gain ${fresh ? 'fresh' : ''}">+${fmtRes(g)}</span>` : ''}
      </div>`;
    }).join('');
    if (gk) ui.seenGain = gk;
  }
  $('topbar').innerHTML = `
    <div class="brand">⬢ <span class="name">Hexhold</span><small>${phase}</small></div>
    <div class="chips">${chips}</div>
    <div class="topBtns">
      ${S ? `<button class="iconBtn ${ui.drawer === 'log' ? 'primary' : ''}" data-act="drawer" data-tab="log" title="Game log">📖 <span class="lbl">Log</span></button>` : ''}
      <button class="iconBtn" data-act="rules" title="Rules">? <span class="lbl">Rules</span></button>
      <button class="iconBtn" data-act="menu" title="New game">☰ <span class="lbl">Menu</span></button>
    </div>`;
}

// ================================================================ bottom dock
function ctxHtml() {
  const pend = S.pending;
  if (S.phase === 'setup') {
    const second = S.setupStep >= S.players.length;
    return S.setupPiece === 'village'
      ? `<div class="ctxText">Place your ${second ? 'second' : 'first'} <b>Village</b> on a glowing corner.<small>${second ? 'It collects 1 card from every tile it touches.' : 'Villages can never stand right next to each other.'}</small></div>`
      : `<div class="ctxText">Now place a <b>Road</b> on a side touching that Village.</div>`;
  }
  if (pend && pend.type === 'bandit') {
    return `<div class="row" style="align-items:center"><div class="piece ready" data-piece="bandit" title="Drag the Bandit to a new tile">
        <img draggable="false" src="${Board3D.iconFor('bandit')}" alt=""><div class="nm">Bandit</div></div>
      <div class="ctxText">Move the <b>Bandit</b> to another tile.<small>Drag it, or click a glowing tile.</small></div></div>`;
  }
  if (pend && pend.type === 'roads') return `<div class="ctxText">Road Building: place <b>${pend.left}</b> free road${pend.left > 1 ? 's' : ''}.<small>Drag the Road onto a glowing side.</small></div>`;
  if (pend) return `<div class="ctxText">Waiting…</div>`;
  if (ui.rolling) return `<button class="bigBtn" disabled>🎲 Rolling…</button>`;
  if (!S.rolled) return `<button class="bigBtn primary pulse" data-act="roll" title="Space">🎲 Roll dice</button>
    <div class="ctxText"><small>You may play a Knight first.</small></div>`;
  return `<button class="bigBtn primary" data-act="endTurn">End turn ➜</button>
    <div class="ctxText"><small>Build, trade or buy cards first.</small></div>`;
}

// ================================================================ building costs, always on screen
// One row per thing you can build: its cost as resource tokens (lit = you hold that card),
// and whether the current player can pay for it right now.

// Is there anywhere on the map this piece could go right now (cards and dice aside)?
function hasSpot(kind) {
  const i = S.current;
  if (kind === 'road') return GEO.edges.some(e => roadOK(e.id, i));
  if (kind === 'village') return GEO.verts.some(v => villageOK(v.id, i));
  return GEO.verts.some(v => { const b = buildingAt(v.id); return b && b.owner === i && b.kind === 'village'; });
}
function costRows(p) {
  const items = [['road', 'Road', 0], ['village', 'Village', 1], ['town', 'Town', 2], ['dev', 'Dev. card', 0]];
  return items.map(([k, name, vp]) => {
    const cost = COSTS[k], need = RES.filter(r => cost[r]);
    const afford = Math.min(...need.map(r => Math.floor(p.res[r] / cost[r])));
    const left = k === 'dev' ? S.deck.length : p.supply[k];
    const can = Math.min(afford, left);
    const toks = need.map(r => Array.from({ length: cost[r] }, (_, i) => `<span class="tok ${p.res[r] > i ? 'on' : ''}">${resIcon(r)}</span>`).join('')).join('');
    const missing = need.filter(r => p.res[r] < cost[r]).map(r => `${cost[r] - p.res[r]}${resIcon(r)}`).join(' ');
    // enough cards, but nowhere on the map to put it yet?
    const noSpot = can > 0 && k !== 'dev' && S.phase === 'play' && !hasSpot(k);
    const spotNote = { road: 'no free side next to your roads', village: 'build roads to a free corner first', town: 'no Village left to upgrade' }[k];
    const mark = can > 0 ? `<span class="ok">✓${can > 1 ? ' ×' + can : ''}</span>` : '';
    const note = noSpot ? `<div class="note">Cards ready · ${spotNote}</div>`
      : can > 0 ? '' : left <= 0 ? `<div class="note">${k === 'dev' ? 'Deck is empty' : 'None left'}</div>`
      : `<div class="note">Need ${missing}</div>`;
    const tip = `${name}: ${need.map(r => `${cost[r]} ${RES_INFO[r].name}`).join(' + ')}${k === 'town' ? ' (upgrades one of your Villages)' : ''}`;
    const icon = k === 'dev' ? '<span class="devIc">📜</span>' : `<img draggable="false" src="${Board3D.iconFor(k, p.color)}" alt="">`;
    return `<div class="costRow ${noSpot ? 'cards' : can > 0 ? 'can' : ''}" title="${esc(tip)}">${icon}
      <div class="cn"><div><b>${name}</b>${vp ? ` <span class="vpTag">${vp} VP</span>` : ''}</div><div class="toks">${toks}</div>${note}</div>
      <div class="st">${mark}</div></div>`;
  }).join('');
}
function renderCostCard() {
  const el = $('costCard');
  if (!S || S.phase === 'over' || !isWide()) { el.classList.add('hidden'); return; }
  el.innerHTML = `<div class="costHead">What ${esc(cur().name)} can build${S.phase === 'setup' ? '<small>Setup pieces are free</small>' : ''}</div>${costRows(cur())}`;
  el.classList.remove('hidden');
}

function renderDock() {
  const dock = $('dock');
  if (!S || S.phase === 'over') { dock.classList.add('hidden'); ui.prevHand = null; return; }
  const p = cur(), hid = hiddenVP(S.current);
  // which resource counts went up since the last look at this player's hand
  const prev = ui.prevHand && ui.prevHand.who === S.current ? ui.prevHand.res : null;
  ui.prevHand = { who: S.current, res: { ...p.res } };
  const hand = RES.map(r => `<div class="rcard r-${r} ${p.res[r] ? '' : 'zero'} ${prev && p.res[r] > prev[r] ? 'up' : ''}" title="${RES_INFO[r].name}: ${p.res[r]}">
      <span class="ic">${resIcon(r)}</span><span class="lbl">${RES_INFO[r].name}</span><span class="n">${p.res[r]}</span></div>`).join('');

  const pend = S.pending;
  const readyKind = S.phase === 'setup' ? S.setupPiece : pend && pend.type === 'roads' ? 'road' : null;
  const pieces = PIECE_ORDER.map(k => {
    const st = pieceState(k);
    const free = S.phase === 'setup' || (pend && pend.type === 'roads' && k === 'road');
    const tip = st.ok ? `${PIECES[k].name}: drag it onto the map` : st.reason;
    return `<div class="piece ${st.ok ? '' : 'disabled'} ${st.ok && readyKind === k ? 'ready' : ''}" data-piece="${k}" data-reason="${esc(st.reason || '')}" title="${esc(tip)}">
      <span class="left">${p.supply[k]}</span>
      <img draggable="false" src="${Board3D.iconFor(k, p.color)}" alt="">
      <div class="nm">${PIECES[k].name}</div>
      <div class="cost">${free ? 'free' : costHtml(COSTS[k])}</div>
    </div>`;
  }).join('');

  let tools = '';
  if (S.phase === 'play') {
    const ready = canAct();
    const best = Math.min(...RES.map(r => rateFor(S.current, r)));
    tools = `<div class="divider"></div>
      <div class="sec"><div class="secLbl minor">Actions</div><div class="tools">
        <button data-act="drawer" data-tab="cards" class="${ui.drawer === 'cards' ? 'primary' : ''}" title="Development cards">📜 <span class="lbl">Cards</span><span class="count">${p.dev.length}</span></button>
        <button data-act="openTrade" ${ready ? '' : 'disabled'} title="${ready ? 'Trade with another player' : 'Roll the dice first'}">🤝 <span class="lbl">Trade</span></button>
        <button data-act="openBank" ${ready ? '' : 'disabled'} title="${ready ? 'Trade with the bank' : 'Roll the dice first'}">⚓ <span class="lbl">Bank</span><span class="count">${best}:1</span></button>
      </div></div>`;
  }

  dock.innerHTML = `
    ${isWide() ? '' : `<div class="costStrip">${costRows(p)}</div>`}
    <div class="sec"><div class="secLbl"><span class="dot" style="--pc:${p.color}"></span><b>${esc(p.name)}</b> · ${totalVP(S.current)} points${hid ? ` (${hid} secret)` : ''}</div>
      <div class="row">${hand}</div></div>
    <div class="divider"></div>
    <div class="sec"><div class="secLbl minor">Build</div><div class="row">${pieces}</div></div>
    ${tools}
    <div class="divider"></div>
    <div class="ctx">${ctxHtml()}</div>`;
  dock.classList.remove('hidden');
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
    const p = cur(), hid = hiddenVP(S.current);
    const groups = {};
    p.dev.forEach(c => { (groups[c.type] = groups[c.type] || []).push(c); });
    const list = Object.keys(DEV).filter(t => groups[t]).map(t => {
      const cards = groups[t], playable = cards.find(c => !devBlock(c));
      const block = playable ? '' : devBlock(cards[0]);
      return `<div class="devcard"><div><b>${DEV[t].name}</b>${cards.length > 1 ? ` ×${cards.length}` : ''}<div class="devtext">${esc(DEV[t].text)}</div></div>
        ${t === 'vp' ? '<span class="vpTag">+1 VP</span>' : `<button class="small ${playable ? 'primary' : ''}" data-act="playDev" data-type="${t}" ${playable ? '' : `disabled title="${esc(block)}"`}>Play</button>`}</div>`;
    }).join('');
    body = `<div class="box"><h4>${esc(p.name)}'s score</h4><b style="font-size:20px">${totalVP(S.current)}</b> / ${WIN_VP} points
        ${hid ? `<div class="hint">${hid} of them come from secret Victory Point cards that only you can see.</div>` : ''}</div>
      <div class="box"><h4>Development cards</h4>
        ${S.phase === 'play'
          ? `<button style="width:100%" data-act="buyDev" ${canBuyDev() ? '' : 'disabled'}>Buy a card ${costHtml(COSTS.dev)}</button>
             <p class="hint">${S.deck.length} left in the deck. Play one per turn, never on the turn you bought it.</p>`
          : '<p class="hint">You can buy cards once setup is over.</p>'}
        <div style="display:flex;flex-direction:column;gap:6px">${list || '<p class="hint">No cards yet.</p>'}</div></div>`;
  } else if (ui.drawer === 'log') {
    body = `<div class="box log">${S.log.map(l => `<div>${esc(l)}</div>`).join('')}</div>`;
  } else {
    const me = S.phase === 'over' ? null : S.current;
    body = `<div class="box"><h4>Bank</h4><div class="costs">${RES.map(r => `<div>${resIcon(r)} ${RES_INFO[r].name}</div><div>${S.bank[r]} left</div>`).join('')}
        <div>📜 Cards</div><div>${S.deck.length} left</div></div></div>
      ${me !== null ? `<div class="box"><h4>${esc(cur().name)}'s trade rates</h4><div class="costs">${RES.map(r => `<div>${resIcon(r)} ${RES_INFO[r].name}</div><div>${rateFor(me, r)} : 1</div>`).join('')}</div>
        <p class="hint">4:1 normally. A Village or Town on a harbour lowers it to 3:1, or 2:1 for that harbour's resource.</p></div>` : ''}
      <div class="box"><h4>Special cards</h4><p class="hint" style="margin:0">🛤 Longest Road: ${S.longest !== null && S.longest !== undefined ? esc(S.players[S.longest].name) : 'nobody yet'} (needs ${ROAD_MIN}+)<br>
        ⚔️ Largest Army: ${S.army !== null && S.army !== undefined ? esc(S.players[S.army].name) : 'nobody yet'} (needs ${ARMY_MIN}+ knights)</p></div>`;
  }
  dr.innerHTML = `<div class="drawerHead">${tabs.map(([k, l]) => `<button class="tab ${ui.drawer === k ? 'on' : ''}" data-act="drawer" data-tab="${k}">${l}</button>`).join('')}
      <button class="small" data-act="closeDrawer" title="Close">✕</button></div>
    <div class="drawerBody">${body}</div>`;
  dr.classList.remove('hidden');
}

// ================================================================ floating bits
function renderTileCard() {
  const el = $('tileCard');
  if (!S || ui.selected === null) { el.classList.add('hidden'); return; }
  const h = GEO.hexes[ui.selected], t = S.tiles[h.id], T = TERRAIN[t.terrain];
  const owners = h.verts.map(buildingAt).filter(Boolean);
  el.innerHTML = `<button class="small x" data-act="closeTile" title="Close">✕</button>
    <b>${T.name}</b>${t.num ? ` · <b>${t.num}</b> <span class="hint">(${pips(t.num)}/36 per roll)</span>` : ''}
    <div class="hint">${T.res ? `Produces ${resIcon(T.res)} ${RES_INFO[T.res].name}.` : 'Produces nothing.'}${S.bandit === h.id ? ' <b>The Bandit is here: no production.</b>' : ''}</div>
    ${owners.length ? `<div class="hint">${owners.map(b => `<span class="dot" style="--pc:${S.players[b.owner].color}"></span> ${esc(S.players[b.owner].name)}'s ${PIECES[b.kind].name}`).join('<br>')}</div>` : ''}`;
  el.classList.remove('hidden');
}

function renderHint() {
  const el = $('boardHint');
  let txt = '';
  if (S && !ui.modal && !S.awaitingHandoff && S.phase !== 'over') {
    const p = cur(), who = `<b style="color:${p.color}">${esc(p.name)}</b>`;
    if (ui.drag) txt = `Drop the ${ui.drag.kind === 'bandit' ? 'Bandit' : PIECES[ui.drag.kind].name} on a glowing spot · Esc to cancel`;
    else if (S.phase === 'setup') txt = `${who} — place a <b>${S.setupPiece === 'village' ? 'Village on a corner' : 'Road beside it'}</b>`;
    else if (S.pending && S.pending.type === 'bandit') txt = `${who} — move the <b>Bandit</b> to another tile`;
    else if (S.pending && S.pending.type === 'roads') txt = `${who} — place ${S.pending.left} free road${S.pending.left > 1 ? 's' : ''}`;
    else if (!S.rolled && !ui.rolling) txt = `${who}'s turn — roll the dice`;
  }
  el.innerHTML = txt;
  el.classList.toggle('hidden', !txt);
}

function renderDice() {
  const show = S && S.phase === 'play';
  $('diceTray').classList.toggle('hidden', !show);
  const res = $('rollResult');
  if (show && S.rolled && !ui.rolling) {
    const sum = S.dice[0] + S.dice[1];
    res.innerHTML = `Rolled <b class="${sum === 7 ? 'seven' : ''}">${sum}</b>`;
    res.classList.remove('hidden');
  } else res.classList.add('hidden');
  if (show && !ui.rolling) Board3D.showDice(S.dice);
}

// Tell the 3D view how much of the window the floating panels cover, so the
// board is framed in the free space between them.
function layout() {
  const rs = document.documentElement.style;
  const top = $('topbar').getBoundingClientRect();
  const dock = $('dock');
  const dockH = dock.classList.contains('hidden') ? 0 : dock.offsetHeight;
  rs.setProperty('--top-h', Math.round(top.height) + 'px');
  rs.setProperty('--dock-h', dockH + 'px');
  const drawerOpen = !$('drawer').classList.contains('hidden');
  const cc = $('costCard'), costRight = cc.classList.contains('hidden') ? 0 : cc.getBoundingClientRect().right + 10;
  // On a short window the cost card can reach down to the dice tray: then the dice sit beside it.
  const tray = $('diceTray'), rr = $('rollResult');
  tray.style.left = ''; rr.style.left = '';
  if (costRight && !tray.classList.contains('hidden') && cc.getBoundingClientRect().bottom + 8 > tray.getBoundingClientRect().top) {
    tray.style.left = costRight + 'px';
    rr.style.left = (costRight + tray.offsetWidth + 10) + 'px';
  }
  Board3D.setInsets({
    top: top.bottom + 40,                       // room for the hint line below the strip
    bottom: dockH ? dockH + 20 : 10,
    left: costRight,
    right: drawerOpen && isWide() ? 360 : 0,
  });
}

// ================================================================ dialogs
function rulesHtml() {
  return `<h2>How to play Hexhold</h2>
  <p><b>Goal:</b> be the first to reach <b>${WIN_VP} victory points</b> on your own turn.</p>
  <h3>The island</h3>
  <p>19 tiles: Forest 🪵, Hills 🧱, Pasture 🐑, Fields 🌾, Mountains 🪨 and one Desert. Each tile except the Desert has a number from 2 to 12. The dots under a number show how often it comes up. Red 6 and 8 are the most common.</p>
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
    <li><b>End turn</b> and pass the PC to the next player.</li>
  </ol>
  <h3>Development cards</h3>
  <p>Play at most one per turn, any time during your turn (even before rolling), but not on the turn you bought it. ${Object.values(DEV).map(d => `<b>${d.name}</b> (${d.count}): ${d.text}`).join(' ')}</p>
  <h3>Special cards</h3>
  <p><b>Longest Road (2 VP):</b> the first player with an unbroken road of 5 or more. Another player takes it only with a longer road. <b>Largest Army (2 VP):</b> the first player to play 3 Knights. Another player takes it by playing more.</p>
  <p>Pieces per player: 15 roads, 5 villages, 4 towns. The bank holds 19 of each resource. If the bank can't pay everyone owed a resource, nobody gets that resource (unless only one player is owed it).</p>
  <div class="footer"><button class="primary" data-act="closeModal">Got it</button></div>`;
}

function stepper(sel, max, side, label) {
  return `<div class="stepper"><span>${label}</span>${RES.map(r => `
    <div class="cell"><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="-1" ${sel[r] > 0 ? '' : 'disabled'}>−</button>
    <b>${sel[r]}</b><button class="small" data-act="step" data-side="${side}" data-res="${r}" data-d="1" ${sel[r] < max[r] ? '' : 'disabled'}>+</button></div>`).join('')}</div>`;
}
const stepHead = () => `<div class="stepper"><span></span>${RES.map(r => `<div class="head">${resIcon(r)}<br>${RES_INFO[r].name}</div>`).join('')}</div>`;
const resOptions = (sel, filter) => RES.filter(r => !filter || filter(r)).map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${resIcon(r)} ${RES_INFO[r].name}</option>`).join('');

function renderOverlay() {
  const ov = $('overlay');
  let html = '';
  const m = ui.modal;
  const pend = S && S.pending;
  if (!S || m === 'menu') {
    const saved = loadSave(), canContinue = saved && saved.phase !== 'over';
    const inputs = [];
    for (let i = 0; i < ui.count; i++) {
      inputs.push(`<div class="row"><span class="dot" style="--pc:${COLORS[i]}"></span>
        <input data-name="${i}" maxlength="16" placeholder="Player ${i + 1}" value="${esc(ui.names[i])}"></div>`);
    }
    html = `<div class="modal">
      <h2>⬢ Hexhold</h2>
      <p>Settle an island: roll for resources, build roads, villages and towns, trade, and race to ${WIN_VP} victory points. 2–4 players share one PC and take turns.</p>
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
    html = `<div class="modal wide">${rulesHtml()}</div>`;
  } else if (S.phase === 'over' && !m && !ui.winnerClosed) {
    const w = S.players[S.winner];
    const table = S.players.map((p, i) => ({ p, i, vp: totalVP(i) })).sort((a, b) => b.vp - a.vp)
      .map(o => `<div class="row" style="margin:4px 0"><span class="dot" style="--pc:${o.p.color}"></span><b style="flex:1;text-align:left">${esc(o.p.name)}</b>${o.vp} points${hiddenVP(o.i) ? ` <span class="hint">(${hiddenVP(o.i)} secret)</span>` : ''}</div>`).join('');
    html = `<div class="modal handoff" style="--pc:${w.color}">
      <div class="round">Game over after ${S.round} rounds</div>
      <div class="winner">🏆 ${esc(w.name)} wins!</div>
      <div style="max-width:320px;margin:14px auto">${table}</div>
      <div class="footer" style="justify-content:center"><button data-act="closeWinner">Look at the board</button><button class="primary" data-act="menu">Play again</button></div></div>`;
  } else if (pend && pend.type === 'discard') {
    const j = pend.queue[0], q = S.players[j], need = pend.need[j];
    if (!ui.discard || ui.discard.j !== j) ui.discard = { j, sel: emptyRes() };
    const d = ui.discard, chosen = sumRes(d.sel);
    html = `<div class="modal" style="--pc:${q.color}"><h2>${esc(q.name)}: return ${need} cards</h2>
          <p>A 7 was rolled and you hold ${resTotal(q)} cards. Choose ${need} to give back to the bank.</p>
          ${stepHead()}
          <div class="stepper"><span>You have</span>${RES.map(r => `<div class="cell"><b>${q.res[r]}</b></div>`).join('')}</div>
          ${stepper(d.sel, q.res, 'discard', 'Return')}
          <div class="footer"><span class="hint">${chosen} / ${need} chosen</span>
            <button class="primary" data-act="doDiscard" ${chosen === need ? '' : 'disabled'}>Return cards</button></div></div>`;
  } else if (pend && pend.type === 'steal') {
    html = `<div class="modal"><h2>Steal a card</h2>
      <p>Pick a player next to the Bandit. You take 1 random card from them.</p>
      <div class="row">${pend.victims.map(j => `<button data-act="steal" data-j="${j}" style="border-color:${S.players[j].color}">${esc(S.players[j].name)} (${resTotal(S.players[j])} cards)</button>`).join('')}</div></div>`;
  } else if (m && m.type === 'bank') {
    const p = cur(), rate = rateFor(S.current, m.give);
    html = `<div class="modal"><h2>⚓ Trade with the bank</h2>
      <p>Your rates: ${RES.map(r => `${resIcon(r)} ${rateFor(S.current, r)}:1`).join(' · ')}<br><span class="hint">4:1 normally, 3:1 or 2:1 with a harbour.</span></p>
      <div class="row">Give ${rate} <select data-field="give">${resOptions(m.give)}</select> for 1 <select data-field="get">${resOptions(m.get)}</select>
        <button class="primary" data-act="doBank" ${m.give !== m.get && p.res[m.give] >= rate && S.bank[m.get] > 0 ? '' : 'disabled'}>Trade</button></div>
      <p class="hint">You have ${fmtRes(p.res) || 'no cards'}.</p>
      <div class="footer"><button data-act="closeModal">Done</button></div></div>`;
  } else if (m && m.type === 'trade') {
    const p = cur(), q = S.players[m.partner];
    const others = S.players.map((o, i) => i).filter(i => i !== S.current);
    if (m.confirming) {
      html = `<div class="modal handoff" style="--pc:${q.color}"><h2>Trade offer</h2>
        <p><b>${esc(p.name)}</b> offers <b>${fmtRes(m.give)}</b><br>for your <b>${fmtRes(m.get)}</b>.</p>
        <div class="big" style="font-size:24px">${esc(q.name)}, do you accept?</div>
        <div class="footer" style="justify-content:center">
          <button data-act="declineTrade">Decline</button><button class="primary" data-act="acceptTrade">Accept</button></div></div>`;
    } else {
      html = `<div class="modal wide"><h2>🤝 Trade with a player</h2>
        <div class="row">Trade with <select data-field="partner">${others.map(i => `<option value="${i}" ${i === m.partner ? 'selected' : ''}>${esc(S.players[i].name)} (${resTotal(S.players[i])} cards)</option>`).join('')}</select></div>
        ${stepHead()}
        <div class="stepper"><span>You have</span>${RES.map(r => `<div class="cell"><b>${p.res[r]}</b></div>`).join('')}</div>
        ${stepper(m.give, p.res, 'give', 'You give')}
        <div class="stepper"><span>${esc(q.name)} has</span>${RES.map(r => `<div class="cell"><b>${q.res[r]}</b></div>`).join('')}</div>
        ${stepper(m.get, q.res, 'get', 'You want')}
        <p class="hint">You can only offer cards you have and ask for cards ${esc(q.name)} has. Both sides must offer something, and you can't swap a resource for the same one. ${esc(q.name)} decides on the next screen.</p>
        <div class="footer"><button data-act="closeModal">Cancel</button>
          <button class="primary" data-act="proposeTrade" ${sumRes(m.give) && sumRes(m.get) && !RES.some(r => m.give[r] && m.get[r]) ? '' : 'disabled'}>Offer to ${esc(q.name)}</button></div>
        ${m.note ? `<p class="hint">${esc(m.note)}</p>` : ''}</div>`;
    }
  } else if (m && m.type === 'harvest') {
    html = `<div class="modal"><h2>Harvest Festival</h2><p>Take any 2 resources from the bank.</p>
      <div class="row"><select data-field="a">${resOptions(m.a, r => S.bank[r] > 0)}</select> and <select data-field="b">${resOptions(m.b, r => S.bank[r] > 0)}</select></div>
      <div class="footer"><button data-act="closeModal">Cancel</button><button class="primary" data-act="doHarvest">Take them</button></div></div>`;
  } else if (m && m.type === 'monopoly') {
    html = `<div class="modal"><h2>Monopoly</h2><p>Name a resource. Every other player gives you all of theirs.</p>
      <div class="row">${RES.map(r => `<button data-act="doMonopoly" data-res="${r}">${resIcon(r)} ${RES_INFO[r].name}</button>`).join('')}</div>
      <div class="footer"><button data-act="closeModal">Cancel</button></div></div>`;
  }
  const key = html ? (html.match(/<h2>.*?<\/h2>|class="winner">[^<]*/) || [html.slice(0, 60)])[0] : null;
  if (html !== ui.ovHtml) {
    ov.innerHTML = html; ui.ovHtml = html;
    const md = ov.querySelector('.modal');
    if (md && key !== ui.ovKey) md.classList.add('appear');
  }
  ui.ovKey = key;
  ov.classList.toggle('hidden', !html);
}

function toast(msg) {
  const t = $('toast');
  t.innerHTML = msg; t.classList.remove('hidden');
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}

// ================================================================ the board
function marksFor() {
  if (!S) return [];
  if (ui.drag) return ui.drag.targets;
  if (S.phase === 'setup') return validTargets(S.setupPiece);
  if (S.pending && S.pending.type === 'bandit') return validTargets('bandit');
  if (S.pending && S.pending.type === 'roads') return validTargets('road');
  return [];
}
function autoKind() {
  if (S.phase === 'setup') return S.setupPiece;
  if (S.pending && S.pending.type === 'bandit') return 'bandit';
  if (S.pending && S.pending.type === 'roads') return 'road';
  return null;
}
function renderBoard() {
  if (!S || !Board3D.ok) return;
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
  // No hand-over screen: when a turn ends the next player starts straight away.
  if (S && S.phase === 'play' && S.awaitingHandoff) {
    beginTurn();                                 // saves and calls render() again
    const p = cur();
    if (S.phase === 'play') toast(`<b style="color:${p.color}">${esc(p.name)}</b>'s turn · Round ${S.round}`);
    return;
  }
  renderTop(); renderDock(); renderCostCard(); renderDrawer(); renderTileCard(); renderOverlay(); renderHint(); renderDice();
  layout();
  renderBoard();
  if (S && S.lastSteal && S.lastSteal !== ui.seenSteal) {
    ui.seenSteal = S.lastSteal;
    const st = S.lastSteal;
    if (st.res && st.by === S.current) toast(`${esc(S.players[st.by].name)}, you stole ${resIcon(st.res)} ${RES_INFO[st.res].name} from ${esc(S.players[st.from].name)}.`);
  }
}
onChange = render;

// ================================================================ drag & drop
const ghost = $('ghost');
function startDrag(kind, e) {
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
  return !!(el && el.closest('#dock, #topbar, #drawer, #tileCard, #viewBtns'));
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
  const pc = e.target.closest('.piece');
  if (!pc) return;
  e.preventDefault();
  if (ui.modal || !S) return;
  if (pc.classList.contains('disabled')) { if (pc.dataset.reason) toast(esc(pc.dataset.reason)); return; }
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
  if (hover) place(kind, hover);
  else if (overBoard) toast(dropHelp(kind));
});
window.addEventListener('pointercancel', () => { if (ui.drag) endDrag(); });
// stop the browser's own image dragging from taking over a piece
document.addEventListener('dragstart', e => e.preventDefault());

Board3D.canOrbit = () => !ui.drag;
Board3D.onClick = (x, y) => {
  if (!S || ui.modal || S.awaitingHandoff) return;
  const kind = autoKind();
  if (kind) {                                   // click straight on a glowing spot
    const t = Board3D.nearest(x, y, validTargets(kind));
    if (t) { place(kind, t); return; }
  }
  const h = Board3D.hexAt(x, y);
  ui.selected = h === null || h === ui.selected ? null : h;
  renderTileCard(); renderBoard();
};

// ================================================================ input
function roll() {
  if (!S || S.phase !== 'play' || S.awaitingHandoff || S.rolled || S.pending || ui.rolling || ui.modal) return;
  const d = [1 + rand(6), 1 + rand(6)];
  ui.rolling = true; render();
  Board3D.roll(d, () => {
    ui.rolling = false;
    doRoll(d);
    const sum = d[0] + d[1];
    if (sum !== 7) {
      const hit = GEO.hexes.filter(h => S.tiles[h.id].num === sum && h.id !== S.bandit).map(h => h.id);
      const blocked = S.tiles[S.bandit].num === sum ? S.bandit : null;
      Board3D.flash(hit, blocked);
    }
  });
}

const ACTIONS = {
  rules: () => { ui.prevModal = ui.modal; ui.modal = 'rules'; render(); },
  menu: () => { ui.modal = 'menu'; render(); },
  closeModal: () => { ui.modal = ui.modal === 'rules' && ui.prevModal === 'menu' ? 'menu' : null; ui.prevModal = null; render(); },
  setCount: d => { ui.count = +d.n; render(); },
  start: () => {
    const names = [];
    for (let i = 0; i < ui.count; i++) names.push(ui.names[i].trim() || `Player ${i + 1}`);
    ui.modal = null; ui.selected = null; ui.discard = null; ui.drawer = null; ui.winnerClosed = false; ui.prevHand = null;
    newGame(names);
    Board3D.resetView();
  },
  continue: () => { S = loadSave(); applyHarbors(); ui.modal = null; ui.seenSteal = S.lastSteal; render(); },
  roll,
  endTurn: () => { ui.selected = null; if (ui.drawer === 'cards') ui.drawer = null; endTurn(); },
  drawer: d => { ui.drawer = ui.drawer === d.tab ? null : d.tab; render(); },
  closeDrawer: () => { ui.drawer = null; render(); },
  closeTile: () => { ui.selected = null; renderTileCard(); renderBoard(); },
  closeWinner: () => { ui.winnerClosed = true; render(); },
  buyDev: () => { const t = buyDev(); if (t) toast(`You drew a <b>${DEV[t].name}</b> card.${t === 'vp' ? ' It counts toward your score right away.' : ' You can play it from your next turn.'}`); },
  playDev: d => {
    if (d.type === 'harvest') { ui.modal = { type: 'harvest', a: 'grain', b: 'ore' }; render(); }
    else if (d.type === 'monopoly') { ui.modal = { type: 'monopoly' }; render(); }
    else { if (d.type === 'knight' || d.type === 'roads') ui.drawer = null; playDev(d.type); }
  },
  doHarvest: () => { const { a, b } = ui.modal; ui.modal = null; playDev('harvest', { a, b }); },
  doMonopoly: d => { ui.modal = null; playDev('monopoly', { res: d.res }); },
  openBank: () => {
    const p = cur();
    const give = RES.reduce((a, r) => (p.res[r] / rateFor(S.current, r) > p.res[a] / rateFor(S.current, a) ? r : a), 'timber');
    ui.modal = { type: 'bank', give, get: RES.find(r => r !== give) }; render();
  },
  doBank: () => { bankTrade(ui.modal.give, ui.modal.get); },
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
    m.confirming = true; m.note = ''; render();
  },
  acceptTrade: () => { const m = ui.modal; ui.modal = null; playerTrade(m.partner, m.give, m.get); },
  declineTrade: () => { const m = ui.modal; log(`${S.players[m.partner].name} declined ${cur().name}'s offer.`); m.confirming = false; save(); render(); },
  doDiscard: () => { const d = ui.discard; ui.discard = null; discard(d.j, d.sel); },
  steal: d => steal(+d.j),
  resetView: () => Board3D.resetView(),
  zoomIn: () => Board3D.zoomBy(0.8),
  zoomOut: () => Board3D.zoomBy(1.25),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act](b.dataset);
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
    if (ui.drag) { endDrag(); return; }
    if (ui.modal && S && !(S.phase === 'play' && S.awaitingHandoff)) { ACTIONS.closeModal(); return; }
    if (ui.drawer) { ACTIONS.closeDrawer(); return; }
    if (ui.selected !== null) ACTIONS.closeTile();
  }
  if ((e.key === ' ' || e.key === 'Enter') && e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') { e.preventDefault(); roll(); }
});

// ================================================================ start
if (!Board3D.init($('board'), $('diceTray'))) {
  $('boardWrap').insertAdjacentHTML('beforeend', '<div class="nogl">The 3D map needs WebGL and an internet connection the first time it loads. Please try a current version of Chrome, Edge, Firefox or Safari.</div>');
}
new ResizeObserver(() => Board3D.resize()).observe($('boardWrap'));
ui.wide = isWide();
window.addEventListener('resize', () => {
  if (isWide() !== ui.wide) { ui.wide = isWide(); render(); }  // costs move between their own card and the dock
  else layout();
});
Board3D.resize();
render();

'use strict';
// Hexhold — panels, dialogs, drag & drop and input.

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ui = { modal: null, names: ['', '', '', ''], count: 3, rolling: false, selected: null, drag: null, discard: null, seenSteal: null, toastTimer: 0 };
const resIcon = r => RES_INFO[r].icon;
const costHtml = c => RES.filter(r => c[r]).map(r => `<span class="cost">${c[r] > 1 ? c[r] : ''}${resIcon(r)}</span>`).join('');

// ================================================================ panels
function renderTop() {
  const top = $('topbar');
  const phase = !S ? '' : S.phase === 'setup' ? 'Setup' : S.phase === 'over' ? 'Game over' : 'Round ' + S.round;
  top.innerHTML = `
    <h1>⬢ Hexhold</h1>
    <span class="round">${phase}</span>
    ${S ? `<span class="bankInfo" title="Cards left in the bank">Bank: ${RES.map(r => `${resIcon(r)} ${S.bank[r]}`).join(' ')} · 📜 ${S.deck.length}</span>` : ''}
    <div class="topBtns">
      <button class="small" data-act="rules">Rules</button>
      <button class="small" data-act="menu">New game</button>
    </div>`;
}

function renderPlayers() {
  const el = $('players');
  if (!S) { el.innerHTML = ''; return; }
  const over = S.phase === 'over';
  el.innerHTML = S.players.map((p, i) => {
    const vp = over ? totalVP(i) : publicVP(i), active = i === S.current && !over;
    const g = S.lastRoll && S.lastRoll.gains && S.lastRoll.gains[i];
    return `<div class="pcard ${active ? 'active' : ''}" style="--pc:${p.color}">
      <div class="pname"><span class="dot"></span><span class="nm">${esc(p.name)}</span>
        ${S.longest === i ? '<span class="badge" title="Longest Road (+2 VP)">🛤 +2</span>' : ''}
        ${S.army === i ? '<span class="badge" title="Largest Army (+2 VP)">⚔️ +2</span>' : ''}
        <span class="pvp"><b>${vp}</b>/${WIN_VP}</span></div>
      <div class="bar"><div style="width:${Math.min(100, vp / WIN_VP * 100)}%"></div></div>
      <div class="pstats">
        <span title="Resource cards in hand">🂠 ${resTotal(p)}</span>
        <span title="Development cards in hand">📜 ${p.dev.length}</span>
        <span title="Knights played">⚔️ ${p.knights}</span>
        <span title="Longest road">🛤 ${S.roadLens[i]}</span>
        ${g ? `<span class="gain">+${fmtRes(g)}</span>` : ''}
      </div>
    </div>`;
  }).join('');
}

function statusText() {
  const pend = S.pending;
  if (S.phase === 'setup') {
    const second = S.setupStep >= S.players.length;
    return S.setupPiece === 'village'
      ? `Place your ${second ? 'second' : 'first'} <b>Village</b> on a free corner. No village may stand next to another one.${second ? ' You collect 1 card from every tile around it.' : ''}`
      : 'Now place a <b>Road</b> on a side touching that Village.';
  }
  if (pend && pend.type === 'bandit') return 'Move the <b>Bandit</b>: drag it onto another tile, or click a glowing tile.';
  if (pend && pend.type === 'roads') return `Road Building: place <b>${pend.left}</b> more free road${pend.left > 1 ? 's' : ''}.`;
  if (pend && pend.type === 'steal') return 'Choose who to steal from.';
  if (pend && pend.type === 'discard') return 'Waiting for players to return cards…';
  if (!S.rolled) return 'Roll the dice. You may play a Knight first.';
  return 'Build, trade or buy cards — then end your turn.';
}

function renderLeft() {
  const el = $('left');
  if (!S) { el.innerHTML = ''; return; }
  if (S.phase === 'over') {
    const w = S.players[S.winner];
    el.innerHTML = `<div class="card"><div class="winner" style="--pc:${w.color}">🏆 ${esc(w.name)} wins!</div>
      <p class="hint" style="text-align:center">${totalVP(S.winner)} victory points in ${S.round} rounds.</p>
      <button class="primary" style="width:100%" data-act="menu">Play again</button></div>`;
    return;
  }
  const p = cur(), hid = hiddenVP(S.current);
  const kinds = S.pending && S.pending.type === 'bandit' ? ['bandit', ...PIECE_ORDER] : PIECE_ORDER;
  const tray = kinds.map(k => {
    const st = pieceState(k);
    if (k === 'bandit') {
      return `<div class="piece bandit" data-piece="bandit">
        <img class="picon" draggable="false" src="${Board3D.iconFor('bandit')}" alt="">
        <div class="pinfo"><div class="ptitle">Bandit</div><div class="pleft">Drag it to a new tile</div></div></div>`;
    }
    const free = S.phase === 'setup' || (S.pending && S.pending.type === 'roads' && k === 'road');
    return `<div class="piece ${st.ok ? '' : 'disabled'}" data-piece="${k}" title="${esc(st.reason)}">
      <img class="picon" draggable="false" src="${Board3D.iconFor(k, p.color)}" alt="">
      <div class="pinfo"><div class="ptitle">${PIECES[k].name}${PIECES[k].vp ? ` <span class="vpTag">${PIECES[k].vp} VP</span>` : ''}</div>
        <div class="pcost">${free ? 'free' : costHtml(COSTS[k])}</div>
        <div class="pleft">${p.supply[k]} left${!st.ok && st.reason ? ` · ${esc(st.reason)}` : ''}</div></div>
    </div>`;
  }).join('');
  // development cards, grouped by type
  const groups = {};
  p.dev.forEach(c => { (groups[c.type] = groups[c.type] || []).push(c); });
  const devList = Object.keys(DEV).filter(t => groups[t]).map(t => {
    const cards = groups[t], playable = cards.find(c => !devBlock(c));
    const block = playable ? '' : devBlock(cards[0]);
    return `<div class="devcard"><div><b>${DEV[t].name}</b>${cards.length > 1 ? ` ×${cards.length}` : ''}<div class="devtext">${esc(DEV[t].text)}</div></div>
      ${t === 'vp' ? '<span class="pleft">+1 VP</span>' : `<button class="small ${playable ? 'primary' : ''}" data-act="playDev" data-type="${t}" ${playable ? '' : `disabled title="${esc(block)}"`}>Play</button>`}</div>`;
  }).join('');
  el.innerHTML = `
    <div class="card"><div class="who" style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}
        <span class="myvp">${totalVP(S.current)} VP${hid ? ` <small>(${hid} hidden)</small>` : ''}</span></div>
      <p class="hint">${statusText()}</p>
      <div class="resRow">${RES.map(r => `<div class="res"><div class="ic">${resIcon(r)}</div><div class="n">${p.res[r]}</div><div class="lbl">${RES_INFO[r].name}</div></div>`).join('')}</div>
    </div>
    <div class="card"><h3>Your pieces</h3>
      <p class="hint">Drag a piece onto a glowing spot on the map, or click it and then click the map.</p>
      <div class="tray">${tray}</div>
    </div>
    ${S.phase === 'play' ? `<div class="card"><h3>Development cards</h3>
      <button style="width:100%" data-act="buyDev" ${canBuyDev() ? '' : 'disabled'}>Buy a card ${costHtml(COSTS.dev)}</button>
      <div class="devlist">${devList || '<p class="hint">No cards yet.</p>'}</div></div>` : ''}`;
}

function renderRight() {
  const el = $('right');
  if (!S) { el.innerHTML = ''; return; }
  const logHtml = `<div class="card grow"><h3>Chronicle</h3><div class="log">${S.log.map(l => `<div>${esc(l)}</div>`).join('')}</div></div>`;
  const costs = `<div class="card"><h3>Building costs</h3>
    <div class="costs">
      <div>Road</div><div>${costHtml(COSTS.road)}</div>
      <div>Village <span class="vpTag">1</span></div><div>${costHtml(COSTS.village)}</div>
      <div>Town <span class="vpTag">2</span></div><div>${costHtml(COSTS.town)}</div>
      <div>Dev. card</div><div>${costHtml(COSTS.dev)}</div>
    </div></div>`;
  let actions = '';
  if (S.phase === 'play') {
    const ready = S.rolled && !S.pending && !ui.rolling && !S.awaitingHandoff;
    const best = Math.min(...RES.map(r => rateFor(S.current, r)));
    actions = `<div class="card"><h3>Actions</h3>
      <div class="btnGrid">
        <button data-act="openTrade" ${ready ? '' : 'disabled'}>🤝 Trade with player</button>
        <button data-act="openBank" ${ready ? '' : 'disabled'}>⚓ Trade with bank (${best}:1)</button>
        <button class="primary wide" data-act="endTurn" ${ready ? '' : 'disabled'}>End turn ➜</button>
      </div></div>`;
  }
  el.innerHTML = actions + selectedCard() + costs + logHtml;
}

function selectedCard() {
  let body = '<p class="hint">Click a tile to inspect it. Drag the map to turn it, scroll to zoom.</p>';
  if (ui.selected !== null) {
    const h = GEO.hexes[ui.selected], t = S.tiles[h.id], T = TERRAIN[t.terrain];
    const owners = h.verts.map(buildingAt).filter(Boolean);
    body = `<b>${T.name}</b>${t.num ? ` · number <b>${t.num}</b> <span class="hint">(${pips(t.num)}/36 chance per roll)</span>` : ''}
      <div class="hint">${T.res ? `Produces ${resIcon(T.res)} ${RES_INFO[T.res].name}.` : 'Produces nothing.'}${S.bandit === h.id ? ' <b>The Bandit is here: it produces nothing.</b>' : ''}</div>
      ${owners.length ? `<div class="hint">${owners.map(b => `<span class="dot" style="--pc:${S.players[b.owner].color}"></span> ${esc(S.players[b.owner].name)}'s ${PIECES[b.kind].name}`).join('<br>')}</div>` : ''}`;
  }
  return `<div class="card"><h3>Selected tile</h3>${body}</div>`;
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
    else if (!S.rolled && !ui.rolling) txt = `${who} — roll the dice`;
  }
  el.innerHTML = txt;
  el.classList.toggle('hidden', !txt);
}

function renderDice() {
  const show = S && S.phase === 'play';
  $('diceTray').classList.toggle('hidden', !show);
  $('diceCtl').classList.toggle('hidden', !show);
  if (!show) return;
  const canRoll = !S.awaitingHandoff && !S.rolled && !S.pending && !ui.rolling && !ui.modal;
  $('rollBtn').classList.toggle('hidden', !canRoll);
  const res = $('rollResult');
  if (S.rolled && !ui.rolling) {
    const sum = S.dice[0] + S.dice[1];
    res.innerHTML = `Rolled <b class="${sum === 7 ? 'seven' : ''}">${sum}</b>`;
    res.classList.remove('hidden');
  } else res.classList.add('hidden');
  if (!ui.rolling) Board3D.showDice(S.dice);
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
  } else if (S.phase === 'play' && S.awaitingHandoff) {
    const p = cur();
    html = `<div class="modal handoff" style="--pc:${p.color}">
      <div class="round">Round ${S.round}</div>
      <div class="big">${esc(p.name)}'s turn</div>
      <p>Pass the PC to <b>${esc(p.name)}</b>. Your cards stay hidden until you start.</p>
      <button class="primary" data-act="beginTurn">Start my turn</button></div>`;
  } else if (pend && pend.type === 'discard') {
    const j = pend.queue[0], q = S.players[j], need = pend.need[j];
    if (!ui.discard || ui.discard.j !== j) ui.discard = { j, sel: emptyRes(), shown: false };
    const d = ui.discard, chosen = sumRes(d.sel);
    html = d.shown
      ? `<div class="modal" style="--pc:${q.color}"><h2>${esc(q.name)}: return ${need} cards</h2>
          <p>You hold ${resTotal(q)} cards. Choose ${need} to give back to the bank.</p>
          ${stepHead()}
          <div class="stepper"><span>You have</span>${RES.map(r => `<div class="cell"><b>${q.res[r]}</b></div>`).join('')}</div>
          ${stepper(d.sel, q.res, 'discard', 'Return')}
          <div class="footer"><span class="hint">${chosen} / ${need} chosen</span>
            <button class="primary" data-act="doDiscard" ${chosen === need ? '' : 'disabled'}>Return cards</button></div></div>`
      : `<div class="modal handoff" style="--pc:${q.color}"><h2>A 7 was rolled</h2>
          <div class="big">${esc(q.name)}</div>
          <p>has more than ${HAND_LIMIT} cards and must return ${need} to the bank. Pass the PC to ${esc(q.name)}.</p>
          <button class="primary" data-act="showDiscard">Show my cards</button></div>`;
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
    const valid = tradeValid(m.partner, m.give, m.get);
    if (m.confirming) {
      html = `<div class="modal handoff" style="--pc:${q.color}"><h2>Trade offer</h2>
        <p><b>${esc(p.name)}</b> offers <b>${fmtRes(m.give)}</b><br>for your <b>${fmtRes(m.get)}</b>.</p>
        <div class="big" style="font-size:24px">${esc(q.name)}, do you accept?</div>
        <div class="footer" style="justify-content:center">
          <button data-act="declineTrade">Decline</button><button class="primary" data-act="acceptTrade">Accept</button></div></div>`;
    } else {
      const full = { timber: 19, brick: 19, wool: 19, grain: 19, ore: 19 };
      html = `<div class="modal wide"><h2>🤝 Trade with a player</h2>
        <div class="row">Trade with <select data-field="partner">${others.map(i => `<option value="${i}" ${i === m.partner ? 'selected' : ''}>${esc(S.players[i].name)} (${resTotal(S.players[i])} cards)</option>`).join('')}</select></div>
        ${stepHead()}
        ${stepper(m.give, p.res, 'give', 'You give')}
        ${stepper(m.get, full, 'get', 'You want')}
        <p class="hint">Both sides must offer something, and you can't swap a resource for the same one. ${esc(q.name)} decides on the next screen.</p>
        <div class="footer"><button data-act="closeModal">Cancel</button>
          <button class="primary" data-act="proposeTrade" ${sumRes(m.give) && sumRes(m.get) && !RES.some(r => m.give[r] && m.get[r]) ? '' : 'disabled'}>Offer to ${esc(q.name)}</button></div>
        ${m.note ? `<p class="hint">${esc(m.note)}</p>` : ''}</div>`;
      void valid;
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
  ov.innerHTML = html;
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
  renderTop(); renderPlayers(); renderLeft(); renderRight(); renderOverlay(); renderHint(); renderDice(); renderBoard();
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
function updateHover(e) {
  const rect = $('board').getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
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
  if (pc.classList.contains('disabled') || ui.modal || !S) return;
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
  renderRight(); renderBoard();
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
    ui.modal = null; ui.selected = null; ui.discard = null;
    newGame(names);
    Board3D.resetView();
  },
  continue: () => { S = loadSave(); applyHarbors(); ui.modal = null; ui.seenSteal = S.lastSteal; render(); },
  beginTurn: () => beginTurn(),
  roll,
  endTurn: () => { ui.selected = null; endTurn(); },
  buyDev: () => { const t = buyDev(); if (t) toast(`You drew a <b>${DEV[t].name}</b> card.${t === 'vp' ? ' It counts toward your score right away.' : ' You can play it from your next turn.'}`); },
  playDev: d => {
    if (d.type === 'harvest') { ui.modal = { type: 'harvest', a: 'grain', b: 'ore' }; render(); }
    else if (d.type === 'monopoly') { ui.modal = { type: 'monopoly' }; render(); }
    else playDev(d.type);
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
  showDiscard: () => { ui.discard.shown = true; render(); },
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
    if (ui.modal && S && !(S.phase === 'play' && S.awaitingHandoff)) ACTIONS.closeModal();
  }
  if ((e.key === ' ' || e.key === 'Enter') && e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') { e.preventDefault(); roll(); }
});

// ================================================================ start
if (!Board3D.init($('board'), $('diceTray'))) {
  $('boardWrap').insertAdjacentHTML('beforeend', '<div class="nogl">The 3D map needs WebGL and an internet connection the first time it loads. Please try a current version of Chrome, Edge, Firefox or Safari.</div>');
}
new ResizeObserver(() => Board3D.resize()).observe($('boardWrap'));
Board3D.resize();
render();

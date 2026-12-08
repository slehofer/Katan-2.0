'use strict';
// Hexhold — computer players. Pure decisions on the game state in S (rules.js): where to settle,
// what to build, which cards to trade, where the Bandit goes. The page (ui.js) asks for one move
// at a time and plays it with a short pause, so people can follow what the computer does.
//
// Two levels: 'normal' plans toward its next building and trades with the bank to get there;
// 'easy' builds whatever it happens to afford, picks spots and Bandit tiles loosely and never
// trades with the bank unless its hand is very full.

const BOT_NAMES = ['Ada', 'Brann', 'Cora', 'Dario', 'Edda', 'Finn'];
const BOT_LEVELS = { normal: 'Normal', easy: 'Easy' };

const Bot = (() => {
  const level = i => (S.players[i] && S.players[i].bot) || 'normal';
  const easy = i => level(i) === 'easy';
  const BASE = { timber: 1.1, brick: 1.1, wool: 0.85, grain: 1.0, ore: 1.0 };

  // how many dots of each resource player i collects per round (towns count double)
  function income(i) {
    const inc = emptyRes();
    for (const [v, b] of Object.entries(S.buildings)) {
      if (b.owner !== i) continue;
      for (const h of GEO.verts[v].hexes) {
        const t = S.tiles[h], r = TERRAIN[t.terrain].res;
        if (r && h !== S.bandit) inc[r] += pips(t.num) * (b.kind === 'town' ? 2 : 1);
      }
    }
    return inc;
  }

  // what a corner is worth to player i: the dots around it, more for resources it lacks
  function spotValue(v, i, inc = income(i)) {
    const V = GEO.verts[v];
    let val = 0;
    const kinds = new Set();
    for (const h of V.hexes) {
      const t = S.tiles[h], r = TERRAIN[t.terrain].res;
      if (!r) continue;
      let p = pips(t.num);
      if (h === S.bandit) p *= 0.4;
      val += p * BASE[r] * (inc[r] ? 1 : 1.35);
      kinds.add(r);
    }
    val += kinds.size * 0.7;
    if (V.harbor === 'any') val += 1.2;
    else if (V.harbor) val += inc[V.harbor] >= 5 ? 2.2 : 0.7;
    return val;
  }
  function pickBest(list, score, i, loose) {
    if (!list.length) return null;
    const scored = list.map(x => [x, score(x)]).sort((a, b) => b[1] - a[1]);
    if (loose || easy(i)) return scored[rand(Math.min(scored.length, 5))][0];
    return scored[0][0];
  }

  // ---------------------------------------------------------------- setup
  function setupMove(i) {
    if (S.setupPiece === 'village') {
      const free = GEO.verts.filter(v => spotFree(v.id)).map(v => v.id);
      const inc = income(i);
      return { type: 'v', id: pickBest(free, v => spotValue(v, i, inc), i) };
    }
    // the road heads toward the best free corner two steps away
    const from = S.setupVertex;
    const edges = GEO.verts[from].edges.filter(e => roadOwner(e) === null);
    const e = pickBest(edges, e => {
      const u = otherEnd(e, from);
      const next = GEO.verts[u].adj.filter(w => w !== from && spotFree(w));
      return next.length ? Math.max(...next.map(w => spotValue(w, i))) : 0;
    }, i);
    return { type: 'e', id: e };
  }

  // ---------------------------------------------------------------- planning
  // The next thing worth saving up for, and which cards are still missing.
  function goal(i) {
    const p = S.players[i];
    const hasVillage = Object.values(S.buildings).some(b => b.owner === i && b.kind === 'village');
    const spot = GEO.verts.some(v => villageOK(v.id, i));
    const road = !spot && roadPlan(i);
    const inc = income(i);
    const order = [];
    if (spot && p.supply.village > 0) order.push('village');
    if (hasVillage && p.supply.town > 0 && inc.ore + inc.grain >= 5) order.push('town');
    if (!spot && road && p.supply.village > 0) order.push('road');
    if (hasVillage && p.supply.town > 0) order.push('town');
    if (S.deck.length) order.push('dev');
    if (road) order.push('road');
    const g = order[0] || 'dev';
    return { kind: g, cost: COSTS[g], missing: RES.reduce((s, r) => s + Math.max(0, (COSTS[g][r] || 0) - p.res[r]), 0) };
  }
  // the cards missing for a cost with this hand
  const missingFor = (res, cost) => RES.reduce((s, r) => s + Math.max(0, (cost[r] || 0) - res[r]), 0);

  // Where a road should go: toward a free corner one or two sides away from the network.
  function roadPlan(i) {
    const inc = income(i);
    let best = null, bestScore = 0;
    for (const e of GEO.edges) {
      if (!roadOK(e.id, i)) continue;
      let score = 0;
      for (const v of [e.a, e.b]) {
        const b = buildingAt(v);
        if (b) continue;
        if (spotFree(v)) score = Math.max(score, spotValue(v, i, inc));
        else {                                      // one more side after this one
          for (const e2 of GEO.verts[v].edges) {
            if (e2 === e.id || roadOwner(e2) !== null) continue;
            const w = otherEnd(e2, v);
            if (spotFree(w)) score = Math.max(score, spotValue(w, i, inc) * 0.7);
          }
        }
      }
      if (score > bestScore) { bestScore = score; best = e.id; }
    }
    return best === null ? null : { type: 'e', id: best };
  }
  function bestVillageSpot(i) {
    const spots = GEO.verts.filter(v => villageOK(v.id, i)).map(v => v.id);
    const inc = income(i);
    const v = pickBest(spots, v => spotValue(v, i, inc), i);
    return v === null ? null : { type: 'v', id: v };
  }
  function bestTownSpot(i) {
    const mine = GEO.verts.filter(v => { const b = buildingAt(v.id); return b && b.owner === i && b.kind === 'village'; }).map(v => v.id);
    const v = pickBest(mine, v => GEO.verts[v].hexes.reduce((s, h) => s + (h === S.bandit ? 0 : pips(S.tiles[h].num)), 0), i);
    return v === null ? null : { type: 'v', id: v };
  }

  // ---------------------------------------------------------------- the Bandit and stealing
  function banditHex(i) {
    const lead = j => 1 + 0.2 * publicVP(j);
    const options = GEO.hexes.filter(h => h.id !== S.bandit).map(h => {
      let score = 0, mine = false;
      for (const v of h.verts) {
        const b = buildingAt(v);
        if (!b) continue;
        if (b.owner === i) mine = true;
        else score += pips(S.tiles[h.id].num) * (b.kind === 'town' ? 2 : 1) * lead(b.owner) + (resTotal(S.players[b.owner]) ? 0.6 : 0);
      }
      return { id: h.id, score: mine ? -1 - score * 0.1 : score };
    }).sort((a, b) => b.score - a.score);
    if (easy(i)) { const ok = options.filter(o => o.score > 0); return (ok.length ? ok[rand(ok.length)] : options[0]).id; }
    return options[0].id;
  }
  function victim(i, list) {
    if (easy(i)) return list[rand(list.length)];
    return list.slice().sort((a, b) => (resTotal(S.players[b]) + 2 * publicVP(b)) - (resTotal(S.players[a]) + 2 * publicVP(a)))[0];
  }

  // ---------------------------------------------------------------- returning cards on a 7
  function discardPick(j, need) {
    const p = S.players[j], left = { ...p.res }, sel = emptyRes();
    const keep = goal(j).cost;
    for (let n = 0; n < need; n++) {
      const r = RES.filter(x => left[x] > 0).sort((a, b) => (left[b] - (keep[b] || 0)) - (left[a] - (keep[a] || 0)) || left[b] - left[a])[0];
      left[r]--; sel[r]++;
    }
    return sel;
  }

  // ---------------------------------------------------------------- trade offers from people
  // j is offered `recv` (what j would get) for `give` (what j would hand over) by player `from`.
  function acceptTrade(j, from, recv, give) {
    const p = S.players[j];
    if (RES.some(r => p.res[r] < (give[r] || 0))) return false;
    if (publicVP(from) >= WIN_VP - 2) return false;            // no help for someone about to win
    if (easy(j)) return sumRes(recv) >= sumRes(give) && Math.random() < 0.6;
    const g = goal(j), after = { ...p.res };
    for (const r of RES) after[r] += (recv[r] || 0) - (give[r] || 0);
    const before = missingFor(p.res, g.cost), now = missingFor(after, g.cost);
    if (now < before) return sumRes(recv) >= sumRes(give) - 1;
    return now === before && sumRes(recv) > sumRes(give);
  }

  // ---------------------------------------------------------------- one move in a turn
  // Returns { type: 'play', card, arg } | { type: 'knightFirst' } | { type: 'build', kind, target }
  // | { type: 'dev' } | { type: 'bank', give, get } | { type: 'end' }.
  function canPlay(i, type) {
    return S.players[i].dev.some(c => c.type === type && !devBlock(c));
  }
  function banditOnMe(i) {
    return GEO.hexes[S.bandit].verts.some(v => { const b = buildingAt(v); return b && b.owner === i; }) && pips(S.tiles[S.bandit].num) >= 3;
  }
  // before the dice: a Knight when the Bandit sits on one of my tiles
  function beforeRoll(i) {
    if (canPlay(i, 'knight') && banditOnMe(i)) return { type: 'play', card: 'knight' };
    return null;
  }
  function mainMove(i, opts = {}) {
    const p = S.players[i], g = goal(i), between = !!opts.between;
    // development cards (not during the build phase between turns)
    if (!between && !S.devPlayed) {
      if (canPlay(i, 'knight')) {
        const holder = S.army === null || S.army === undefined ? null : S.players[S.army];
        const forArmy = !easy(i) && S.army !== i && p.knights + 1 >= ARMY_MIN && (!holder || p.knights + 1 > holder.knights);
        if (banditOnMe(i) || forArmy) return { type: 'play', card: 'knight' };
      }
      if (!easy(i) && canPlay(i, 'monopoly')) {
        const best = RES.map(r => [r, S.players.reduce((s, q, j) => s + (j === i ? 0 : q.res[r]), 0)]).sort((a, b) => b[1] - a[1])[0];
        if (best[1] >= 4) return { type: 'play', card: 'monopoly', arg: { res: best[0] } };
      }
      if (canPlay(i, 'roads') && p.supply.road >= 2 && roadPlan(i)) return { type: 'play', card: 'roads' };
      if (canPlay(i, 'harvest') && g.missing >= 1 && g.missing <= 2) {
        const want = [];
        for (const r of RES) for (let n = p.res[r]; n < (g.cost[r] || 0); n++) want.push(r);
        while (want.length < 2) want.push(want[0] || 'grain');
        if (want.every(r => S.bank[r] > 0)) return { type: 'play', card: 'harvest', arg: { a: want[0], b: want[1] } };
      }
    }
    // building, the most valuable first
    if (canPay(p, COSTS.town) && p.supply.town > 0) { const t = bestTownSpot(i); if (t) return { type: 'build', kind: 'town', target: t }; }
    if (canPay(p, COSTS.village) && p.supply.village > 0) { const t = bestVillageSpot(i); if (t) return { type: 'build', kind: 'village', target: t }; }
    if (canPay(p, COSTS.road) && p.supply.road > 0) {
      const spotReady = GEO.verts.some(v => villageOK(v.id, i));
      const spare = p.res.timber >= 2 && p.res.brick >= 2;
      const r = roadPlan(i);
      if (r && (!spotReady || spare) && (g.kind === 'road' || g.kind !== 'village' || spare || easy(i))) return { type: 'build', kind: 'road', target: r };
    }
    if (S.deck.length && canPay(p, COSTS.dev) && (easy(i) || g.kind === 'dev' || missingFor({ ...p.res, wool: p.res.wool - 1, grain: p.res.grain - 1, ore: p.res.ore - 1 }, g.cost) <= g.missing)) {
      return { type: 'dev' };
    }
    // trading with the bank, one card at a time toward the goal
    if (!between && (!easy(i) || resTotal(p) > 9)) {
      const t = bankMove(i, g);
      if (t) return t;
    }
    return { type: 'end' };
  }
  function bankMove(i, g) {
    const p = S.players[i];
    if (g.missing < 1 || g.missing > 3) return null;
    const short = RES.filter(r => p.res[r] < (g.cost[r] || 0) && S.bank[r] > 0).sort((a, b) => ((g.cost[b] || 0) - p.res[b]) - ((g.cost[a] || 0) - p.res[a]));
    if (!short.length) return null;
    const give = RES.filter(r => p.res[r] - (g.cost[r] || 0) >= rateFor(i, r)).sort((a, b) => (p.res[b] - rateFor(i, b)) - (p.res[a] - rateFor(i, a)))[0];
    return give ? { type: 'bank', give, get: short[0] } : null;
  }

  return { setupMove, mainMove, beforeRoll, banditHex, victim, discardPick, acceptTrade, roadPlan, goal, income, spotValue };
})();

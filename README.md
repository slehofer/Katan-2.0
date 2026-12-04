# Katan-2.0 — Hexhold

A hot-seat island-settling board game for **2–4 players on one PC**. Roll for resources, build roads, villages and towns, trade, and be the first to **10 victory points**.

The island is a real 3D model on a wooden table: raised tiles with forests, hills, pastures, fields, mountains and a desert, a framed sea with harbour docks, and 3D dice that roll in a tray. Drag the pieces from your supply onto the map. You can turn the map by dragging it and zoom with the mouse wheel.

**Play online:** https://slehofer.github.io/Katan-2.0/

## Play locally

Open `index.html` in a modern browser (Chrome, Edge, Firefox or Safari). The 3D engine ([three.js](https://threejs.org)) loads from the internet, so you need a connection the first time.
The game saves itself in the browser, so you can close it and pick up again with **Continue saved game**.

## Rules

**The island:** 19 tiles: 4 Forest (🪵 Timber), 4 Pasture (🐑 Wool), 4 Fields (🌾 Grain), 3 Hills (🧱 Brick), 3 Mountains (🪨 Ore) and 1 Desert. Every tile except the Desert gets a number from 2 to 12; the red 6 and 8 never touch. Nine harbours sit around the coast: four 3:1 and five 2:1 (one per resource).

**Villages and Towns stand on corners**, where up to three tiles meet, and collect from every tile they touch. **Roads run along the sides** between corners.

**Setup:** each player places a Village and a Road touching it. Then a second pair goes down in reverse order. **Distance rule:** no Village or Town may stand on a corner next to another one. Your second Village collects 1 card from each tile around it.

**Your turn**

1. **Roll** two dice. Every tile showing the sum produces for everyone: 1 card per Village and 2 per Town on its corners.
2. **On a 7** nothing produces. Everyone holding more than 7 cards returns half (rounded down). Then you move the **Bandit** to another tile and steal 1 random card from a player with a building there. The Bandit's tile produces nothing.
3. **Trade** with other players, or with the bank at 4:1. A building on a harbour gives you 3:1 or 2:1.
4. **Build** and buy development cards:

| Piece | Cost | VP |
|---|---|---|
| Road | 🪵 🧱 | 0 |
| Village | 🪵 🧱 🐑 🌾 | 1 |
| Town (upgrades a Village) | 🌾🌾 🪨🪨🪨 | 2 |
| Development card | 🐑 🌾 🪨 | — |

5. **End turn** and pass the PC on.

**Development cards** (25): 14 Knights (move the Bandit and steal), 5 Victory Points (hidden, 1 VP each), 2 Road Building (2 free roads), 2 Harvest Festival (take 2 resources), 2 Monopoly (take everyone's cards of one resource). Play one per turn, at any time during your turn, but not on the turn you bought it.

**Longest Road** (2 VP): the first unbroken road of 5+; taken over only by a longer one. Another player's building cuts a road. **Largest Army** (2 VP): the first to play 3 Knights; taken over by playing more.

**Limits:** 15 roads, 5 villages and 4 towns per player; 19 cards of each resource in the bank. If the bank can't pay everyone owed a resource, nobody gets it (unless only one player is owed it).

**Winning:** the first player to have 10 VP on their own turn, hidden Victory Point cards included.

## Files

- `index.html`: page layout
- `style.css`: styling
- `rules.js`: the board layout, the rules and the game state
- `board3d.js`: the 3D table, island, pieces and dice (three.js)
- `ui.js`: screen layout (player strip, bottom dock, side drawer, tile card), dialogs, drag and drop, and input

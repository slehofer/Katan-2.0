# Katan-2.0 — Hexhold

An island-settling board game for **2–6 players**, either together on one PC or **online, each on their own device**. Roll for resources, build roads, villages and towns, trade, and be the first to **10 victory points**.

The island is a real 3D model on a wooden table: raised tiles with forests, hills, pastures, fields, mountains and a desert, a framed sea with harbour docks, and two dice that you throw onto the table beside the board, where they tumble, bounce off the frame and come to rest. You can turn the map by dragging it and zoom with the mouse wheel.

**The screen:** the **left panel** has the dice (🎲 Roll dice, or the Space bar), what you can buy (click or drag a row to build it) and trading. The **bottom bar** shows your cards, all the same size: your resources, your development cards (glowing when you can play one: click it), the pieces and the development card you can buy, and **End turn** (or the Bandit to move after a 7). On the **right** a large counter shows your points, with everyone else's below it. On a phone the bar holds everything and the points sit at the top right.

**Play in your browser:** https://slehofer.github.io/Katan-2.0/

## Options

When starting a game (in the menu, or in the room lobby for the host of an online game) you choose:

- **Players and colours:** 2 to 6 players. Click a player's colour dot to pick another colour. **5–6 players** play on the big island: 30 tiles (two Deserts), 11 harbours, 34 development cards and 24 of each resource in the bank.
- **Map:** *Random*, or *Fair*: tiles of the same kind never touch, no corner gets more than 12 dots, and every resource gets a fair share of the good numbers. On both, the red 6 and 8 never touch, and neither do equal numbers.
- **Weather:** *Off*, *Looks only* or *Affects play*. The season changes every 3 rounds (spring, summer, autumn, winter), and every round brings new weather: clear, rain, fog, storm or snow, with rain sounds, wind and thunder. With *Affects play*: spring gives +1 Wool per building on Pastures, autumn +1 Grain per building on Fields, winter freezes the Fields (no Grain), fog stops the Bandit from stealing, and a storm closes the harbours (all bank trades 4:1). The season and weather show at the top left; click them for details.
- **Island:** Green isle, Tropical (palms, turquoise sea, no snow), Northern (pine forests, grey shores) or Volcanic (black sand, a smoking volcano).

## Online play

In the menu, enter your name and press **Create a room**. Send the link (or the 5-letter code) to your friends; they enter their name and press **Join**. When everyone is in, the host presses **Start game**. Each device shows only its own hand, and you can only act on your own turn. Trade offers go to the other player's device, and after a 7 everyone with too many cards returns them at the same time. Closing or reloading the page is fine: open the link again and you get your seat back.

Online play runs on a free [Firebase](https://firebase.google.com) Realtime Database. Its settings go in `config.js`; without them the game only offers play on one PC. For testing without Firebase, open the page with `?net=local`: then every tab of the same browser is a separate player.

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
- `rules.js`: the two board layouts, map making (random and fair), seasons and weather, the rules and the game state
- `board3d.js`: the 3D table, island and pieces (three.js), and the dice: a small physics simulation throws them across the table, and the living world: surf, swaying trees, cloud shadows, gulls, boats, chimney smoke, pieces dropping in, the fly-over at the start; island themes, seasonal colours and snow, rain, snowfall, fog and storms with lightning
- `ui.js`: screen layout (player strip, left panel, bottom bar, points counter, side drawer, tile card), dialogs, drag and drop, input and online rooms
- `net.js`: online rooms (Firebase, or a local stand-in for testing)
- `config.js`: the Firebase settings for online play
- `music.js`: the background music and the soft sound effects, played live by the browser (no sound files), plus rain, wind and thunder for the weather; 🔊 in the top bar mutes all sound, the menu has separate Music and Effects volumes

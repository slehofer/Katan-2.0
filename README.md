# Katan-2.0 — Hexhold

A hot-seat island-settling game for **2–4 players on one PC**. Roll the dice for resources, lay roads, found villages, trade and raid, and be the first to **15 victory points**.

The island is drawn in 3D with forests, hills, fields, crystal caves, lakes and ruins. All the pieces (villages, keeps, monuments, roads) are drawn by the game, and you drag them from your supply onto the map.

## Play

Open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari). No install or server is needed.
The game saves automatically in the browser, so you can close it and pick up again with **Continue saved game**.

## Rules

**Setup:** in snake order (1→4, then 4→1) each player drags a **Village** from their supply onto a free tile, then a **Road** leading out of it. Starting villages can't touch another player's land. Everyone starts with 2 Timber, 2 Stone, 2 Food and 1 Crystal.

**Each round** opens with an event that lasts the whole round: Bumper Harvest, Windstorm, Rockslide, Crystal Bloom, Market Day, Builders' Guild, Tax Collectors, Wandering Traders or Calm Skies.

**Your turn**

1. Click **Start my turn** once the PC has been passed to you.
2. **Roll the dice** (button or Space). Each producing tile has a number token from 1 to 6, shown as pips. Every tile whose number matches *either* die produces for its owner, on everyone's turn:
   - Village: 1, Keep: 2, ★ rich tile: +1
   - **Doubles:** matching tiles produce double.
   - Villages and Keeps next to a Lake also catch +1 Food at the start of their owner's turn.
3. Then, in any order, drag pieces onto the glowing spots on the map, or click a piece and then click the map:

| Piece | Cost | Placement | VP |
|---|---|---|---|
| Road | 1 Timber, 1 Food | Links two neighbouring tiles; starts from your land or the end of one of your roads; can't cross lakes or enter another player's tile | 0 |
| Village | 1 Timber, 1 Stone, 1 Food | Empty tile at the end of one of your roads | 1 |
| Keep | 2 Stone, 1 Crystal, 2 Food | Replaces one of your Villages and produces double | 2 |
| Monument | 3 Stone, 2 Crystal, 2 Timber | Ruins tile at the end of one of your roads | 3 |

   You can also **trade** with another player (they accept or decline on screen), trade with the **bank** at 3 : 1 (2 : 1 on Market Day), and **raid** once per turn (1 Food, 1 Timber) to steal one random resource from a player next to your land or roads.
4. Click **End turn** and pass the PC to the next player.

**Greatest Realm:** the first player with 5+ tiles gets +2 VP. Another player takes it by owning strictly more tiles.

**Winning:** the first player to reach 15 VP on their own turn wins.

## Files

- `index.html`: page layout
- `style.css`: styling, including the 3D dice
- `game.js`: rules, island generation, the 3D map renderer, pieces, drag and drop, and input

# Seamless world

**Live for every player since 2026-12-06** (owner, after running it on his local build and on a
phone: "Ship the feature for everyone, on by default, and keep the Settings toggle for everyone").
It is ON unless a player turns it off in Settings, where it is called **"Render large world"**
(string 4150, ten languages). The switch is kept on the device (`World/seamlessWorld.js`:
localStorage `vv:seamlessWorld`, `'0'` = off), never on the player, so a phone can have it off
while a desktop has it on. Nothing else gates it: the developer check is gone. The code name stays
"seamless world". The known cost of having it on for everyone is the grid copies it creates
("Costs and risks to judge it by", with the cleanup that keeps them in check). What follows is how it was built,
as a developer prototype.

Owner, 2026-12-02: "prototype continuous rendering of the world": the 8 grids around the player's
grid in memory, drawn, and walked into without a break; not on a homestead; from a Town, only the
Town and Valley grids around it (homestead cells stay the plain green field); behind a debug toggle
in Settings, developers only. The long-term direction is docs/phase-3-contract.md §3.

**2026-12-05.** The owner ran it on his local build, far zoom included, through the crossing fixes,
the route across grids and the edge fade: "seems to work fine". It was pushed that day, still
behind the developer switch. The passes below are the history.

**Status (2026-12-02, second pass).** The owner ran the first version: "pretty good", but the
crossing was noticeable, the neighbours' water did not shimmer and panels closed. This pass replaces
the crossing with a HAND-OVER (below). What has been checked: the ring's data rules (tests), and the
hand-over itself on the real renderer (the login scene's 4,096 ground sprites, 2,296 resources and
water field taken out of the live layers and put back: 1.7 ms + 0.6 ms, the board unchanged). The
full crossing in a live grid needs a developer sign-in and has not been watched since this pass.

**Third pass, same day.** The owner ran the hand-over at the far zoom: the transitions were not
smooth and every neighbour blinked out at a crossing; a held key and a tap-walk stopped at the border.
Found by reading (it could not be reproduced without a developer sign-in), three faults that fed each
other:
1. At the far zoom all eight ring grids are in view and were built at once, each getting a row a
   frame: none was whole for seconds. Now ONE grid is built at a time, the nearest to the middle of
   the view first, with the whole frame budget.
2. A crossing into a grid not yet whole fell back to re-seeding. Now the grid being stepped into is
   finished on the spot (`WorldRing.finishDisplay`) and handed over as usual.
3. The re-seed path emptied the ring: mid-change the stores describe the next grid while React still
   holds the last grid's id, the ring's effect read that as "no grid" and dropped everything, and all
   eight were fetched and drawn again. The effect now leaves the ring alone when the two disagree.
   (This is also why NPCs "came back" differently: the grid left was redrawn from the server's copy,
   not from how it stood.)

Movement is continuous across a seamless crossing: a held key keeps stepping (the edge step no
longer stops movement when the crossing is seamless), and a tap that pointed into the next grid is
walked on to after the crossing (`PlayerMovement.continueAfterCrossing`).

The dev console says what each crossing did: `🌍 [SEAMLESS] crossed by hand-over: N ms`, or
`no hand-over (...): re-seeding`, and `🌍 [WORLD RING] dropped (...)` if the ring is ever emptied.

**Fourth pass, same day: the flash.** The owner's console showed a clean hand-over (20 ms) and the
board still flashed. The pictures were swapping correctly; the CAMERA was thrown. The avatar's step
animation (`RenderAnimatePosition`) starts from `renderPositions[playerId]` when there is an entry, so
chained steps do not jump, and a landed step's entry lingers one more frame. The world's origin is the
live grid's corner, so at a crossing every position jumps a grid. The crossing step was started
AFTER the swap, over a leftover still in the OLD grid's numbers (row 0, say, for a step north): the
avatar, and the camera that follows it, started at row 0 of the NEW grid, 63 tiles from where they
were seen, and swept back to row 63 in one step's 90 ms. At the far zoom that is the whole screen
showing the next grid up (and the not yet loaded grids beyond it) for a few frames. Whether the
leftover was still there was a race between a 16 ms timer and the frame, so it came and went.
- `animateAcrossGrids` (RenderAnimatePosition.js, with tests that hold the fault): the crossing step
  drops the leftover and starts from where the avatar is SEEN, moved into the next grid's numbers. A
  step still in flight is carried over mid-stride.
- It is started BEFORE React commits, so every draw of the player from then on is in the new numbers.
- The camera is pointed at the seen position, not at the arrival tile (which was a tile ahead of the
  avatar: a one-tile jerk forward and back).
- The player's record and the NPC list are committed in the same synchronous React commit as the
  grid id (they were a render late: one render with the new grid's id and no player in it).

Found by reading and held by a unit test of the animation module; the crossing itself has still not
been watched in a live grid from here. The crossing's console line now ends with where the step ran,
e.g. `the step runs (39, 64) to (39, 63)`: the first number must be one tile from the second.

**2026-12-05: "Location change in progress" at every edge.** Not the crossing: the server. A request
abandoned by its client while it waited in a grid's write queue (every page reload and hot reload
drops the requests in flight) held that grid's queue for 20 s, one after another
(`game-server/utils/gridWriteLock.js`). The reloaded page's NPC saves queued behind them and used up
the browser's six connections, so the crossing's `enter-grid` confirm was never sent and the
grid-change lock stayed held (and the mailbox templates and the boat never loaded). Reproduced with
curl (12 abandoned requests: the next one waited over 100 s) and fixed: an abandoned request is
skipped (0.06 s after the fix). The client's lock (`Utils/LocationChangeManager.js`) also no longer
stays held for ever: a hold older than 20 s is taken over, and the console says what held it and at
which step.

**2026-12-05: one route across the grids.** Owner: "Navigation and routing doesn't work great when I
click into a grid that's not the one I'm technically on. Ideally we would be able to route-plan across
the 9 visible grids." A tap into another grid used to walk to the nearest edge tile, step across
wherever that was, and plan again from there: it stopped at a river whose bridge was three tiles along.
Now the live grid and the ring grids are one board for the search (`World/worldRoute.js`):
- Tiles are in the live grid's numbers, so the grid to the west is x = -64..-1: what the renderer's taps
  already report. `Pathfinding.findPath` takes an `area` (any rectangle of tiles) and a rule a single
  step must pass; one grid is still the default, and its answers are unchanged.
- The route is walked by the same loop. A step that leaves 0..63 is a seamless crossing; the rest of the
  route is held, and `continueAfterCrossing` takes it up again moved into the next grid's numbers. It is
  not planned again at each border.
- A step never goes over the corner where four grids meet (a crossing is by one side): the route goes
  round it in two steps.
- At a border the walk WAITS, where it stands, while the last crossing is still being confirmed by the
  server or the next grid's bundle is being fetched again (a route that dips into a grid and back out).
  Six seconds at most, then the walk ends.
- A plain walk to a tile of THIS grid that cannot be reached inside it now goes round by a neighbour if
  there is a way. A walk up to something (an NPC, an enemy, a building) still stays in its grid.
- A ring grid's NPCs block where they stood when its bundle was fetched; once in the grid they are
  alive, and a blocked step re-plans once, as it always did.
- With no ring (the switch off, a homestead, no Horse) or a tap into a cell that is not in the ring (the
  green of a homestead), the older walk to the edge is used, unchanged.
- Also fixed on the way: the arrival tile of a seamless crossing was checked against the LIVE grid's
  NPCs in the next grid's numbers, so a cow standing at the mirror tile closed the border.

Tests: `World/worldRoute.test.js` (the search over several grids) and `playerWalk.test.js` (the real
walk loop in a pretend world: across a border by a gap, two crossings to a diagonal grid, out and back
in). A search over all nine grids that finds no way takes about 55 ms under jest. Not yet watched in a
live grid.

**2026-12-05: the world fades out at its edge.** Owner: "I'd like the edges of the world to fade out
around the edges of the 8 grids that surround the current one, so I never see a hard edge at the edge
of the world. The exception would be towns and homesteads." Beyond the drawn grids there is only the
board's green (the canvas is clear and the page's background shows through), and the ring stopped
against it in a straight line.
- **What fades** (`WorldRing.fadeSides`, tested): a side of a ring grid that faces nothing drawn. That
  is every side on the outside of the nine, and a side facing a cell the ring does not hold (a
  homestead's green, a reserved cell, beyond the frontier, a cell the server refused).
- **What does not:** a town's sides (in the ring or lived in), and the grid the player is in, whatever
  it is. On a homestead there is no ring, so nothing fades there either.
- **How** (`Render/PixiRenderer/ringFade.js`): a band of the board's green over the grid's own edge,
  clear 10 tiles in and solid at the edge (an S-curve), and solid for 6 tiles past the edge over tall
  art that reaches beyond its tile. It sits over everything else of that grid, so ground, water,
  resources and NPCs fade together. The colour is read from the page (the nearest painted background
  behind the canvas), so it is the green that is really there.
- **Why the lived-in grid never fades:** the band lies over the grid's own tiles. Over a ring grid that
  costs nothing (nothing there can be tapped). Over the live grid it would lie over ground being played
  on. So a valley the player is in still meets a homestead's green, or the end of the frontier, in a
  straight line. Softening that needs a different device (the ground carried on past the edge and faded
  there); not built.
- **Known:** stepping into a ring grid makes it the live grid, so the band on its far side goes at that
  moment and the grids beyond it appear a moment later, as they load. It is 64 tiles from the player;
  it shows only at the far zoom.

Checked: the rule (`WorldRing.test.js`), where each band lies (`ringFade.test.js`), and the look of the
gradient in the page's own green over a picture of the board. The bands themselves have not been
watched in a live ring.

## How to turn it on

Settings (Profile panel) > **Seamless world: is ON**, on a developer account. It is kept in this
browser only (`localStorage` `vv:seamlessWorld`), never on the player. Off, nothing below runs.

## What it does

- **The ring** (`game-client/src/World/WorldRing.js`): when the player is in a Town or a Valley, the
  up-to-8 cells around it that are Town or Valley on the world map are loaded with
  `POST /api/grid-prefetch` (the route the edge prefetch already uses) and kept: what it takes to
  draw each one, and the server's bundle for walking into it. Homestead and reserved cells are not
  loaded. On a homestead or in a dungeon there is no ring.
- **Drawing** (`Render/PixiRenderer/PixiRendererWorldRing.js`): each ring grid is drawn a whole grid
  away from the live one: its ground from the same tile looks, its resources through the live
  grid's own builder (`resourceSprites.js`, extracted from PixiRenderer for this), its NPCs as still
  sprites where they stood. A grid is built only when the view comes near it, hidden while off
  screen and culled sprite by sprite while on it. Hidden at settlement and frontier zoom. Looking
  around (wheel, drag) may now leave the live grid by one grid on every side.
- **Crossing** (`PlayerMovement.js`, `Transit.js`, `Utils/GridManagement.js` `handOver`): a step off
  the edge lands on the tile it points at in the next grid (not at that grid's signpost), if that
  tile can be walked on; a blocked tile stops the step like any obstacle. Nothing fades, and panels
  stay open.

### The hand-over: nothing is rebuilt at a crossing

The first version re-seeded the live grid at every crossing: the renderers threw away ~6,900 sprites
and built the next grid's, the ring built the grid just left a second time, and the board held its
last frame for as long as that took. None of it needs building. The grid walked INTO is already
drawn, as a ring grid; the grid walked OUT OF is already drawn, as the live one. So a crossing only
swaps where those sprites sit (`Render/PixiRenderer/liveDisplay.js`):

1. `takeLive()`: the live grid's ground (one container, moved whole), its resource sprites and its
   water field leave the live layers; the renderers forget them.
2. The ring adopts them as its picture of the grid just left (`WorldRing.adoptLive(..., parts)`),
   and gives up its picture of the grid walked into (`WorldRing.takeDisplay`).
3. `giveLive()`: that picture goes into the live layers, with the very `tileTypes` and `resources`
   arrays the stores are about to hold. When React delivers those arrays, the renderers' effects
   see they are the handed-over ones and keep the sprites (PixiRenderer's tile and resource effects,
   PixiRendererTileFX's fields).
4. The stores are seeded from what the ring already holds, React is told in ONE synchronous commit
   (`flushSync`), the camera and the ring are re-based a grid over, and the step's own tween carries
   the player across. The board holds one frame at most, while React's own lists (NPCs, the player's
   record) land. `enter-grid` is sent after, unawaited, as the prefetched crossing always did.

If the next grid's picture is not whole yet (the player reached the edge before it finished
building), the crossing falls back to the first version's re-seed behind a held frame; if it is not
loaded at all, to the old fade.

Also in this pass:
- **Water shimmers in the ring.** Each ring grid gets the live grid's water shader over its own mask
  (`PixiRendererTileFX.buildFields`, shared). The shader paints in world space, whose origin jumps a
  grid at every crossing, so it adds a running offset (`liveDisplay.fieldShift`) and the pattern
  carries on across the border. Step stones are laid in ring grids too.
- **Ring grids are built a little at a time** (4 ms a frame, starting when the view is 20 tiles
  away) and shown only when whole, so approaching an edge does not hitch. More than four built are
  trimmed, farthest first.
- **Side effects are quieter:** the ambient effect and the music carry on when the next grid uses
  the same ones; the status line speaks only when the kind of place changes (town to valley); the
  atlas pages of the live grid and the whole ring are kept on the GPU, the rest let go.

## What it does not do yet

- Ring grids are still pictures apart from the water: NPCs stand still, buildings show no status
  marks, lava does not bubble, nothing there can be tapped.
- NPCs appear and vanish at the border: the grid entered comes alive, the grid left freezes.
  (Owner: not a worry for now.)
- The one synchronous React commit at a crossing re-renders the app with a new grid. Its cost has
  not been measured in a live grid; if a hitch remains, that is where to look next.
- East and west neighbours sort behind the live grid as a whole, so wide art hanging over that
  border can draw under a figure standing beside it.
- Walking back into the grid just left waits (silently, a moment) until the last crossing is
  confirmed by the server, and fades if its bundle has not been fetched again yet.
- Diagonal steps off a corner cross by the east or west side (a planned route never takes one: it goes
  round the corner in two steps).
- The grid the player is in keeps a hard edge against anything not drawn (see the fade, above).
- On phones the water shader's `mediump` precision may coarsen the pattern after many crossings in
  one direction (the running offset grows by 64 tiles a grid).

## Costs and risks to judge it by

- **It creates grid copies.** `grid-prefetch` creates the player's copy of a cell on first use, so
  standing in a grid creates up to 8 copies around it (a copy is ~70 KB in the database). A player
  ends up owning a border of never-entered copies around wherever they have been: roughly 1.5x to
  3x the copies they would have had (9x for one grid entered and left). Accepted when it went live
  for everyone (2026-12-06), with a cleanup of never-entered copies (BL-33, built the same day:
  below).
  The other remedy, a read-only "peek" that draws from the template until the cell is really
  entered, needs grid creation made repeatable first (wild crops are placed at random).
- **Memory and frame time.** A built ring grid is ~4,100 ground sprites and up to ~2,800 resource
  sprites, and their atlas pages stay on the GPU. Near a corner three are built. If this direction
  holds, the ground should be baked to a few textures per grid and the resources windowed.
- **One process, one writer per grid** is untouched: only the live grid is ever written.

## The cleanup: copies nobody enters (BL-33, 2026-12-06)

`game-server/utils/unenteredCopies.js`. One field on the Grid, `peekedAt`:

- **set** when `/grid-prefetch` (the ring, and the older edge prefetch) CREATES a Town or Valley
  copy: the copy was made to be looked at. The date is the last time a client loaded it, moved on
  at most once a day, so a neighbour a player keeps walking past stays and each look is not a write.
- **cleared** by any real entry: `resolveCellGrid` is called without `peek` by enter-grid, Snug
  travel and the developer's teleport, and that clears it (awaited, before the player is placed).
- **absent** on every copy that was entered, and on every copy that existed before this was built.

The daily purge (`schedulers/purgeScheduler.js`, production only) deletes marked Town / Valley
copies not looked at for 7 days, never one a player's `location.g` points at. By hand:
`node game-server/scripts/purge-unentered.js` lists what would go, per player; `--apply` deletes.
Only a marked copy can ever be deleted, so the rule fails safe: a lost mark means a copy is kept.

What it does not do: the copies made before 2026-12-06 that nobody entered (the owner's from the
prototype, everyone's from the day it was on for all) carry no mark and stay. They are few. If they
ever matter, mark them from `Player.gridsVisited` in a one-off script.

Two things keep a client from walking into a copy deleted under it. The server only deletes a copy
no client has loaded for about six days (a load moves the mark to within a day). And the client
lets go of a neighbour's bundle after an hour (`WorldRing.js` `BUNDLE_MAX_AGE_MS`) and loads it
again before a seamless crossing uses it; if the copy comes back with a different id, the server
made it again, and the ring draws it afresh.

Tests: `node --test utils/unenteredCopies.test.js` (in `game-server/`), and the ring's reload in
`World/WorldRing.test.js`.

## Where things are

| Piece | File |
|---|---|
| The switch | `game-client/src/World/seamlessWorld.js`, button in `Authentication/ProfilePanel.js` |
| Ring data, tests | `game-client/src/World/WorldRing.js`, `WorldRing.test.js` (dev console: `__worldRing`) |
| Ring drawing | `game-client/src/Render/PixiRenderer/PixiRendererWorldRing.js` |
| Shared resource builder | `game-client/src/Render/PixiRenderer/resourceSprites.js` |
| The hand-over | `game-client/src/Render/PixiRenderer/liveDisplay.js` (dev console: `__liveDisplay`) |
| Held frame | `game-client/src/Render/PixiRenderer/renderHold.js` |
| Pan room | `PixiCamera.setBoundsPad` |
| The crossing | `PlayerMovement.js` (edge step), `Transit.js` (`seamlessArrival`), `GridManagement.js` (`handOver`; the held-frame re-seed is its fallback) |
| The fade at the world's edge | `game-client/src/World/WorldRing.js` (`fadeSides`), `Render/PixiRenderer/ringFade.js`, `PixiRendererWorldRing.js` (`setFade`) |
| A route across grids | `game-client/src/World/worldRoute.js`, `Utils/Pathfinding.js` (`area`), `PlayerMovement.js` (`planWorld`, the crossing step in `loopTick`, `continueAfterCrossing`) |

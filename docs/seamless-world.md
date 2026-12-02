# Seamless world: the prototype

Owner, 2026-12-02: "prototype continuous rendering of the world": the 8 grids around the player's
grid in memory, drawn, and walked into without a break; not on a homestead; from a Town, only the
Town and Valley grids around it (homestead cells stay the plain green field); behind a debug toggle
in Settings, developers only. The long-term direction is docs/phase-3-contract.md §3.

**Status: built, not yet seen running.** The data rules are tested and the board still renders with
the switch off, but the ring itself and the crossing have not been watched in a live grid (that takes
a developer sign-in). Expect a round of fixes.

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
- **Crossing** (`PlayerMovement.js`, `Transit.js`, `Utils/GridManagement.js`): a step off the edge
  lands on the tile it points at in the next grid (not at that grid's signpost), if that tile can
  be walked on; a blocked tile stops the step like any obstacle. Nothing fades: the board holds its
  last frame (`renderHold.js`) while the stores are re-seeded, the grid just left is adopted into
  the ring from its live state, the ring is re-laid around the new grid, and the step's own tween
  carries the player across. `enter-grid` is sent after, as the prefetched crossing already did.
  A neighbour that is not loaded yet (or a homestead) still uses the old fade crossing.

## What it does not do yet

- Ring grids are pictures: NPCs do not move, water does not shimmer, step stones are not laid,
  buildings show no status marks, nothing there can be tapped.
- NPCs appear and vanish at the border: the grid entered comes alive, the grid left freezes.
- The crossing is a held frame, not a true continuous scroll: expect a short hitch (the time it
  takes to seed the next grid), and whatever else re-seeding does today (panels close, the status
  line changes, music and ambient effects restart per grid).
- East and west neighbours sort behind the live grid as a whole, so wide art hanging over that
  border can draw under a figure standing beside it.
- Walking back into the grid just left fades until its bundle has been fetched again (a moment).
- Diagonal steps off a corner cross by the east or west side.

## Costs and risks to judge it by

- **It creates grid copies.** `grid-prefetch` creates the player's copy of a cell on first use, so
  standing in a grid creates up to 8 copies around it (a copy is ~70 KB in the database). Fine for a
  developer's account; for everyone it wants a read-only "peek" that draws from the template until
  the cell is really entered.
- **Memory and frame time.** A built ring grid is ~4,100 ground sprites and up to ~2,800 resource
  sprites, and their atlas pages stay on the GPU. Near a corner three are built. If this direction
  holds, the ground should be baked to a few textures per grid and the resources windowed.
- **One process, one writer per grid** is untouched: only the live grid is ever written.

## Where things are

| Piece | File |
|---|---|
| The switch | `game-client/src/World/seamlessWorld.js`, button in `Authentication/ProfilePanel.js` |
| Ring data, tests | `game-client/src/World/WorldRing.js`, `WorldRing.test.js` (dev console: `__worldRing`) |
| Ring drawing | `game-client/src/Render/PixiRenderer/PixiRendererWorldRing.js` |
| Shared resource builder | `game-client/src/Render/PixiRenderer/resourceSprites.js` |
| Held frame | `game-client/src/Render/PixiRenderer/renderHold.js` |
| Pan room | `PixiCamera.setBoundsPad` |
| The crossing | `PlayerMovement.js` (edge step), `Transit.js` (`seamlessArrival`), `GridManagement.js` (`seamless`) |

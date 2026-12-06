# Backlog

Loose list of work that is agreed but not scheduled. One entry per item: what, why, and
where to start. Items move to `refactor-plan.md` (or a feature doc) when they get a slot.
Keep done items out of here; the git log is the record.

## Launch blockers

Flagged by the owner 2026-11-08: these must be done before the launch (the next ad buy). Each
item keeps its full entry below and carries **LAUNCH BLOCKER** in its heading.

- **BL-2.** Real session auth: built 2026-11-11 (signed session tokens); left: switch
  enforcement on (`SESSION_ENFORCE=on` on Render) once the new client is live.

## Open

### EPIC: NPC / Combat System overhaul (opened 2026-10-07)

**What.** The combat loop, NPC movement, the server trust model for fights, enemy brains,
citizen brains and a tuning pass. Parent document with file:line findings:
`docs/audits/combat-and-npc-review-2026-10-07.md`. NPC kinds (owner, 2026-10-08): Enemies
(`attack`), Spawners (`spawn`), Citizens (`quest`/`trade`/`heal`/`worker`) and Farm Animals
(`graze`). Tracks: 1 action loop (built), 2 kill route (built), 3a movement feel (built),
3b Enemies with a movable home + leash (built 2026-10-09), 4 Citizens (shared idle/roam, then motives/habits),
5 tuning (done 2026-10-21).

**Owner's framing.** Casual, timing-game combat with strong board feedback and little UI to
process; the fight simulated on the client with one outcome request after a kill; NPCs that
read as alive (per-NPC cadence, pauses, home anchors, A\*); town "brains" (motives, habits,
little stories, lighter than SimGame) as the even-more-future track; enemies get a simpler
brain.

**Next.** The rest of Track 4 (Citizens: motives, schedules, stories). Track 5 (tuning) is done (owner, 2026-10-21).

### EPIC: Spells (opened 2026-10-09)

Added 2026-10-09.

**What.** A third kind of combat item after Weapons and Armor: Spells, including consumables.
Related to the NPC / Combat epic (combat loop, `GameFeatures/Combat/Combat.js`). Tasks are
numbered SP-n (append-only).

- **SP-1. Spells as a combat function**, alongside weapons and armor, including consumable
  spells.
- **SP-2. The spells themselves** (the set of spells and what each does).
- **SP-3. Spell VFX.**
- **SP-4. Spells for sale at the Magic Shop.**
- **SP-5. The Porter's potions for Scorpions** (added 2026-11-07). The Porter (Macbeth's porter of
  hell-gate, his stone hut behind a Mirror on the Hell's Mouth spit, 1016632) trades 10 Scorpions
  for 75,000 Money today (`traders.json`). Once consumables exist (SP-1), he also gives potions
  for Scorpions: Scorpion Oil, the Renaissance cure for poison, as a one-fight ward against the
  fire and venom of Demons, Cerberus and Dragons. Scorpions only drop from Demons (L28) and have
  few sinks (54 over a whole account, all one-time), so this is a repeatable one.

### EPIC: Onboarding & Early Game ("OB", opened 2026-10-24)

Added 2026-10-24.

**What.** Pull a new player from the first session through the early game (L1 to L15) and into
an open mid game, for strong D1 and D7 retention. The canonical design is `docs/early-game.md`:
the phases by level (FTUE L1-3; early game L3-15 split early-early 3-6, mid-early 6-10,
late-early 10-15; mid game 15-30 with early-mid 15-20; late 30-50; elder 50+), what each phase
teaches, and where the first Quest for Hope artifact lands (the King's Crown, about L10-11, day
5-7). Revised 2026-10-24 for the approved story (`story.md` §0, `narrative-pass.md`): the acts sit on the phases (`early-game.md` §1b); Constable Elbow's story chain (L3-55) carries the WHY, one step at a time in the early game; the Shepherd teaches the homestead; the early game ends when the Queen wakes (L14-15); and no friendship is required before L16. It takes over the "more motivations to explore" half of W-8 (the Quest for Hope slots and
hints were built 2026-10-11). The first session's account / email / FTUE mechanics stay in
`docs/onboarding-plan.md`. Tasks are numbered OB-n (append-only).

- **OB-6. Close the quest gaps** (added 2026-10-24). Built 2026-10-24: the L11 and Kent fixes,
  Elbow's L21 and L27 story steps, the `Discover <region>` goal and the 20 mid-game quests
  (L16-29, drafted in `docs/midgame-quests-draft.md`). Left: play the L16-29 quests through, then
  close. Optional: Elbow's L27 and L30 xp per the draft's reward rule (175 and about 500).

### Closed epics

Build the World (W-n, last W-18), UI Updates (UI-n, last UI-4) and Tuning (T-n, last T-6) hold no
open tasks (closed 2026-11-11). A new task in one of them reopens the epic with the next id.
The tuning rules stay in `docs/tuning.md`; the unbuilt dungeon ideas in `docs/dungeons-plan.md`.

BL-17 (the art pass on the last emoji characters) closed 2026-11-12: the player avatar, the 34
named NPCs and every enemy are painted. Conversation topics with no game art of their own (the
weather, the random and secret topics) STAY emoji by the owner's decision: a bubble shows the
NPC's painted head, the painted doober for a thing, and an emoji for the rest; no more icon art
is to be made for them, so `scripts/build-atlas.js` keeps its Twemoji step.

BL-27 (review the combat animations) closed 2026-11-13 with the enemies' visuals (owner: "close
out any enemy-visual-related items"): every enemy is painted, the Zombie, the Bear and the Ogre
attack with rigged arms (the Ogre swings a club), the Coyote lurches, the Spider crawls, the
fliers hover and flap, and the Ogre's leap crouches from the legs. What was left of BL-27, the
player's own lunge, is part of BL-23 (`docs/equipment-plan.md` §3.4).

BL-23 (avatar equipment: the weapon in the hand) closed 2026-11-15: every weapon category is held
and attacks on the figure (`docs/equipment-plan.md`); shields and armour overlays, if wanted, are
new items.

BL-28 (avatar follow-ups) closed 2026-11-15: the old `icon` emoji is gone (the `PlayerIcons.json`
set, `public/assets/playerIcons/`, the Player and PC `icon` fields, its atlas frames); every
fallback is the smiling face (`AVATAR_FALLBACK`). More hair, faces and skin tones are future
content, not a task.

BL-24 (optimize the sprite sheets, a launch blocker) closed 2026-11-14: the atlas is grouped by use
and loaded per grid (`game-client/scripts/build-atlas.js`, `Render/PixiRenderer/AtlasTextures.js`;
CLAUDE.md, the atlas paragraph). Core sheets 35 MB of GPU memory, always loaded; a grid adds its
pages, median 14 MB, the town 55 MB (was every sheet, ~150 MB, before the first grid). Not done,
by choice: the 0.75x sheet set for small screens (measure on an iPhone first), and releasing a page's
decoded IMAGE (only its GPU copy is released; Pixi uploads it again if it is drawn). The cache rule
for `/assets/atlas/sheets/*` is in `render.yaml`; if the client service is not Blueprint-managed, add
it in the Render dashboard (Headers): `Cache-Control: public, max-age=31536000, immutable`.

BL-30 (season reset redesign, a launch blocker) closed 2026-11-17: built and pushed 2026-11-16
(`docs/season-reset.md`, commit 84c69797) and run live the same night (see BL-25). What it left
for later is BL-31.

BL-25 (test a season reset, a launch blocker) closed 2026-11-17: the redesigned reset (BL-30,
`docs/season-reset.md`) ran live on 2026-11-16 at 21:00 Eastern after a backup and a dry run
(`scripts/season-reset-dry-run.js`). Checked afterwards on production: Fall #39 began two minutes
later and runs 60 days (to 2027-01-16); the season log for #38 shows 7 players sent home, 4 Valley3
copies rebuilt and no winners; no Valley3 copies are left; every player's Quest for Hope artifacts,
Hope, `hopeFound` and `hopeReturned` are cleared while their other completed quests stayed (Oberon
43, moehong 75); player copies catch up to #39 on entry (12 so far).

BL-29 (four Dragons with no room for their 3 x 3 body) closed 2026-11-14: the trees were cleared
round each one in the valley layouts, the Dragons left where they stand (owner: "don't move the
dragons"). In `valleyFixedCoord/1012274.json` (54,59) and `1013320.json` (6,31 / 5,37 / 11,44)
every Oak and Pine on the 3 x 3 body and the ring of tiles round it went, and about half of those
one tile further out, so each clearing has a ragged natural edge (95 trees in all; the doobers in
them stay). New copies and resets of those valleys use the files; copies players already made keep
their trees until their next reset.

### BL-2: Real session auth in place of the bare `x-player-id` header (LAUNCH BLOCKER)

Added 2026-10-30.

**Built 2026-11-11** (the rules are in CLAUDE.md, "Sessions"): sign-in, a new profile and
`/session/resume` answer with an HMAC-signed session token (`game-server/utils/session.js`); the
client sends it on every request, the beacon and the socket (`game-client/src/Authentication/session.js`);
`x-player-id` is rewritten from the session, so every developer check (admin routes, the
maintenance gate, Mayor edits, delete-player) reads it; a developer account must also have a
password; a request whose `playerId` / `voterId` / `linkPlayerId` is not the session's player
is refused (developers excepted); the editor signs in with a developer's name and password
(2026-11-12; it had signed its own token with the local `.env` secret, which production refused). Verified locally with
enforcement on: spoofed header, missing, forged and mismatched tokens refused; a new profile
played, resumed a lost token and recovered from a bad one; the throwaway profile deleted itself.
**Left (owner):** (1) after the push, once the client deploy is live, set `SESSION_ENFORCE=on`
on the Render server (until then refusals are only logged as `🔐` lines; developer rights need a
session from the start).
**Not covered, by design or for later:** a passwordless profile is only as private as its name
(`/login` takes the name alone, so `/session/resume` takes the id alone); a Google-linked
profile without a password can still sign in by name; GETs by player id are not guarded
(they read, never write). Done the same day: the grid NPC write routes are owner-only, and
BL-20 (an NPC save cannot finish a graze early or change hp / maxhp, `utils/npcSaveRules.js`).

**What (as filed).** Every privileged check on the server (`requireDeveloper` in
`game-server/utils/developerHelpers.js`, `requireDeveloperOrSelf` in `routes/playerRoutes.js`,
the maintenance gate in `utils/serviceMode.js`) trusts the `x-player-id` header, which is only
a player's Mongo id, not a secret. Player ids appear in other API responses, so anyone who
finds a developer's id can call the admin routes. Replace it with a signed session token
(issued at login / silent signup, verified server-side), and derive the caller from it rather
than from the header or a `playerId` in the body. Found while closing the open admin routes
(commit 7df2ac65); flagged as a launch-readiness gap before the next ad buy.

### BL-31: Mark what players place, so a Reset for Everyone can keep their builds

Added 2026-11-17 (carried over from BL-30). Not a launch blocker.

**What.** Town and Valley1/2 builds now survive a season, but the editor's Reset grid
(`/reset-grid-all-copies`) still rebuilds every player's copy from the template and deletes
whatever they built there. **Where to start.** Stamp a `placedBy` (the player's id) on every
resource `/action/place` writes (`routes/actionRoutes.js`); then give Reset grid a "keep player
builds" mode that re-applies the template and puts the stamped resources back (skipping any that
now collide), and have the editor show how many copies hold player builds before it runs.

### BL-32: Grid saves rewrite too much, and drive the Atlas backup bill

Added 2026-11-29. Not a launch blocker.

**What.** The Atlas bill has crept up over twelve months, and the growth is all in Backup (about
$20 to about $30 a month; the cluster itself is flat). Backup cost follows how much data changes,
and vvgame's `grids` collection is most of it: measured over 24 hours on 2026-11-29, `test.grids`
updates were 314 MB of the cluster's ~390 MB of changes (about 81%), from about 24,500 updates
averaging 13 KB each, on a collection that only stores 59 MB. **Idea.** Save only what changed
(the tiles or resources touched) rather than large parts of the grid document, or save less
often. **Where to start.** Find what writes `grids` and how often, and which of those updates
carry whole arrays. Check the invoice's Backup lines and the cluster's Backup Policy first:
shortening snapshot retention may cut the charge without touching the game.

**Plan (2026-11-29).** The data is tiny (~150 MB on disk across `test` and `house`), so the bill
is churn and retention, not size. *Step 1, Atlas (owner, done 2026-11-29):* the policy was every
6 h kept 7 days, daily 7 days, weekly 4 weeks, monthly 12 months, yearly 1 year, plus Continuous
Cloud Backup (7-day point-in-time window). Changed to: Continuous Cloud Backup off, 6-hourly kept
2 days, daily 7 days, weekly 2 weeks, monthly 3 months, yearly row deleted. The twelve-month creep
was the monthly row filling up. *Step 2, game (done 2026-11-29):* `GridResourceManager.updateResource`
re-encoded the whole `resources` array on every change (a homestead's is ~22 KB for ~1,300
entries); it now changes the one entry in place on a Mongoose doc, so `save()` sends
`$set resources.<i>` / `$push` / `$pullAll` (~65 bytes). Still whole-array, and fine to leave:
resets and new grids, `move-resource` (pull + push in one save), the corrupt-crop cleanup on load,
and `tiles` (one base64 string). *Step 3, check:* re-run the 24-hour `test.grids` update
measurement after the deploy (expect a large drop from 314 MB), and compare the Backup lines on
the December invoice with November's. Close BL-32 when both are down.

### BL-26: Three gameplay videos for social media

Added 2026-11-10. Not a launch blocker.

**What.** Claude makes three short gameplay videos for promotional social media posts. **Where
to start.** Pick three moments that sell the game (farming and Kent, a town and its characters
talking, exploring a valley or a fight), record them from a clean test account (ftuetester,
never Oberon), and cut them to the platforms' formats (vertical for Reels / TikTok).
**Plan (2026-11-11):** `docs/social-video-plan.md` (eight videos, shot lists, recording and
editing steps); assets go in `ads/` (`ads/README.md`).

### BL-33: Delete grid copies a player never entered (the large world's border)

Added 2026-12-06. Not a launch blocker.

**What.** "Render large world" (the seamless world, on for everyone since 2026-12-06) draws the
Town and Valley grids around the one a player stands in, and loading them CREATES the player's
copy of each (`POST /api/grid-prefetch` -> `resolveCellGrid`). So every player owns a border of
copies they never walked into, about 70 KB each: roughly 1.5x to 3x the copies they would
otherwise have, 9x for a player who enters one valley grid and turns back. **Idea (owner's
pick over a read-only "peek"):** stamp a copy the first time it is really entered, and delete
copies never entered after a week. **Where to start.** `routes/enterGridRoutes.js` (`/enter-grid`
stamps, `/grid-prefetch` does not), a daily job beside `schedulers/purgeScheduler.js`, and a dry
run script like `scripts/purge-abandoned.js`. To settle first: copies that exist today have no
stamp (treat as entered, or backfill from `Player.gridsVisited`); a copy the player is standing
next to right now must not be deleted under them (age from creation, and the ring refetches a
missing one anyway). Related: BL-32 (grid writes and the Atlas backup bill), docs/seamless-world.md
"Costs and risks to judge it by".

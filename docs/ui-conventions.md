# UI conventions

The standing rules for the game client's UI. Read this before any UI/UX change; add a rule
here when a treatment becomes something other surfaces must follow, instead of re-deriving it
per component. Where a rule lives in code, the file is named so you can check the current
value rather than trust this page.

## 1. Where the layout lives

- Desktop chrome is the phone pattern at desktop size, through the `--d-*` tokens in
  `App.css`: the board fills the window under the 60 px header and the full-width 24 px
  status bar (`--d-top`); the zoom pill floats top-left with the map button and the Quest
  (To Do) button under it, the season button top-right, and the nav is a horizontal bar centred along the bottom (the
  phone's portrait pill; `--d-nav-h`); 280 px panels (`UI/Panels/Panel.css`) float right of
  the zoom/map column and stop above the nav bar (`--d-nav-reserve`). The nav bar is the
  panel yellow (`--d-nav-bg`, `--color-bg-panel`) so it stands off the grass; its selected
  button is green (`--color-primary-green`). Same colours on phones. Modals in `UI/Modals/Modal.css`.
- The phone layout is ONE stylesheet, `UI/Styles/mobile.css`, imported last (in `index.js`) so
  it follows every component stylesheet. It re-positions the same elements; it never adds
  phone-only components. Three blocks: shared (both orientations), portrait
  (`max-width: 767px and portrait`), landscape (`max-height: 500px and landscape`). Add phone
  overrides there, never a scattered `@media` in a feature file.
- Geometry flows through the `--m-*` custom properties (header height, pill reserves, panel
  width); derive from them, do not hard-code a second copy of a number.
- Theme colours, fonts and shadows are the `:root` tokens in `UI/Styles/theme.css`
  (`--color-*`, `--font-*`). Reference the token, never the literal.

## 2. Modals

- **Modal widths: size a modal by its columns, not by the screen.** Every modal picks one tier
  (`UI/Modals/Modal.css`); none takes the bare default (80vw, up to 1000 px), which leaves a
  short row stranded in blank space on a desktop.

  | Tier | Width | Content | Phone portrait | Examples |
  |---|---|---|---|---|
  | `modal-small` | 320 px | one message or one fact, plus buttons | the same modal | GameDialog, Spend Gems, Begin, Email ask, Name Deed, Install prompt, ResourceModalSmall, Progress, a hint |
  | `modal-narrow` | 440 px | a list, or 2 to 3 columns (icon, name, mark; name, cost, button) | the same modal: 440 px is the phone's own modal width, so ONE layout serves both | Quest for Hope, Currencies & Keys, Language picker, Share, Snug travel, Level Up / Train complete, Revival, Gold Pass benefits, bulk results |
  | `modal-medium` | up to 600 px | reading text or a wrapping grid | the same modal, reflowed | Privacy policy, Off-season notice |
  | `modal-large` / `-xlarge` (or a feature's own wide box) | 800 to 1000 px | a table of 4+ columns the player compares across | its own portrait layout in `mobile.css` (rows become cards: `res-rows`) | Trading inventory, Inventory manage (backpack / warehouse), Eating, Global Market, Store, Mailbox, bulk select (harvest, animals, crafting), Avatar |

  A new modal starts at the narrowest tier its content fits. Going wide is a commitment: it
  needs a phone portrait version, so prefer fewer columns over a wide modal.

- **Never the browser's dialogs.** No `window.confirm`, `window.alert` or `window.prompt` in
  anything a player sees: they look like the operating system, not the game. Ask with
  `await gameConfirm({ message, confirmLabel, danger })` and tell with `gameAlert({ message })`
  (`UI/Modals/GameDialog.js`; promises, callable from anywhere; one `<GameDialogHost />` at the
  app root, above every panel and modal). A destructive confirm (delete, remove) passes
  `danger: true` and names the action on the button ("Delete", not "Yes"). Gem spends keep their
  own confirm (`GemSpendConfirm.js`). A confirmation that needs no answer ("Copied to
  clipboard") is a quick notice (§4), not an alert. Developer-only tools (`Utils/debug.js`,
  `Utils/WorldGeneration.js`, `Dev/`) may still use the browser's.

- **Story moments: always THE story modal** (`UI/Modals/StoryModal.js`, owner 2026-11-08). Every
  story moment uses it, never a modal of its own: an NPC's milestone dialog (met, friend, ...),
  an FTUE speech, a quest's clue, a found Quest for Hope artifact, and a scene with several
  speakers (the twins' reunion, `Story/violaReunion.js`: one StoryModal per line, `key` per
  line, `okLabel` "Next" until the last). Its shape: the corner X, the speaker's art, the
  speaker's NAME under it (title 3, never the Berkshire display face; from `npcName`, else the
  resource whose art `npcFilename` is, else the player's username for an FTUE speech in their own
  icon, or `speakerName`), then the words, revealed word by word, paged at sentences or at a
  blank line; no title. The corner X calls `onClose('dismiss')`, OK calls `onClose()`. The owner
  iterates on this modal: change it there, and every story moment follows. Its one variant is the
  FIGURE layout (`figureFile`, owner 2026-11-16, the FTUE opening): the speaker's whole board
  figure in a narrow left column (96 px wide, 220 tall; 64 x 150 on phones), the wide column
  beside it holding the speaker's NAME as a centred title over the words, the whole speech on
  ONE page (blank lines become paragraphs, not pages) and a Continue button (string 360). Use it where a speech must land in one read; an FTUE step asks for it with
  `modalFigure`. `figureEffect: 'ghost'` (step field `modalFigureEffect`) tints the figure sepia
  and a little faded, for a spirit or a statue speaking (Gertrude).
- Every modal is `.modal-overlay > .modal-container` with a size class (`modal-small` 320 px,
  `modal-medium` 50vw/600 max, `modal-large` 80vw/800 max, `modal-xlarge` 90vw/1400 max; the
  bare container is 80vw/1000 max). Use `UI/Modals/Modal.js` (`size`, `className`, `title`)
  unless the modal needs its own overlay behaviour.
- Modals render through a portal to `document.body` (`createPortal`). Panels on phones are
  animated with a transform, which would otherwise make the panel the modal's containing
  block and squeeze it to the panel's width. Keep every new modal on that path.
- **On a phone a modal is never wider than 90% of the screen.** The shared rule in
  `mobile.css` sets 84vw with a 440 px cap, centred, with `max-height: 82dvh` (60vh for
  `modal-small`, 80dvh for the story modal), and it is written with `body .modal-overlay`
  specificity so a feature stylesheet's desktop width (Mailbox's 800 px, for example) cannot
  leak onto phones. A feature stylesheet may size its modal for desktop; it must not use
  `!important`, inline widths, or a selector heavier than `body .modal-overlay .x`.
- The NPC greeting, Eat Food, the avatar editor, level-up, revival, share, language,
  service-status, Mailbox, Trade Stall inventory (`.inventory-modal`) and Carnival logic
  modals all follow this. A modal opened FROM a panel (Trade Stall, Inventory, Carnival) is the
  usual offender: it must still portal to `document.body`, never render inline in the panel.
  Custom overlays (`.inventory-modal`, `.carnival-logic-modal-overlay`) are listed in the
  phone width rule in `mobile.css`; add any new one there.
- Resource management modals (Trading Post item picker `UI/Modals/TradingInventoryModal.js`,
  Manage Backpack / Warehouse `GameFeatures/Inventory/ManageContentsModal.js`, Eat Food
  `GameFeatures/Eating/Eating.js`) are tables on desktop and two-line rows on phones: line 1
  the item name with small labelled facts at the right, line 2 the stepper (−, field, +, Max)
  with the action button at the right; the header becomes sort chips. One block in
  `mobile.css` does it from role classes on the cells: `.res-rows` (container),
  `.res-rows-head` / `.res-rows-body`, and per cell `.res-name`, `.res-meta` (with a
  `data-label` that prints before the value), `.res-amount`, `.res-gain`, `.res-action`. A new
  table of this kind adds those classes instead of a phone stylesheet of its own. Row text is
  `--font-text-2-family`: Berkshire Swash (the page default in `App.css`) is for headings only,
  so any table or list that sits outside `.modal-content` must set the body font itself.
- `UI/Modals/ResourceModalSmall.js` is the standard "what is this and where does it come
  from" pop-up (icon, the resource name as the title, a "Grown on / Made at / Collected from /
  Found in the Valley / Dropped by ..." line from `Utils/resourceSource.js`, ingredients for
  crafted goods; strings 17001 to 17013). Open it when a resource icon has no action of its
  own: Kent cards the player cannot trade, Train orders and claimed Carnival offers they
  cannot fill, and trader offers they cannot afford (NPC panel). The tap target is the WHOLE
  card, not just the icon: a card whose requirements are not met opens the modal wherever it
  is tapped, for the first item the player is short of (Kent `itemsWithQty`, trader lines
  carry `data-resource` / `data-short`). Cards that are disabled for another reason (cooldown,
  level, someone else's claim) do nothing. A disabled `<button>` swallows taps on its children,
  so those cards get `pointer-events: none` when disabled and the wrapper around them catches
  the tap; the card's look must not change (no new colour for "cannot afford").
- The bulk selection modals (Farm Hand harvest, Rancher animals, Crafter crafting) share
  `GameFeatures/FarmHands/BulkSelectModals.css`: a toolbar of labelled Select All / Deselect All
  groups, rows of role cells (`.bs-check`, `.bs-name`, `.bs-meta`, `.bs-opt` with a `data-label`,
  `.bs-cost`) and the commit button. On phones (the `bulk-select` block in `mobile.css`) the
  column header goes, each group gets its own full-width row, and a row with a cost wraps to
  two lines (checkbox, name, station; then the labelled second checkbox and the cost); the
  name toggles the row's checkbox. A new bulk modal uses these classes, not inline widths.
- A list row with a checkbox (the Combat panel's gear rows) toggles that checkbox from a tap anywhere
  in the row, except on the row's own buttons (Discard); a row that cannot be checked shows the
  not-allowed cursor and ignores the tap (owner 2026-11-13).
- Full-screen modals with a commit button over scrolling content pin the footer below the
  scroll area; do not float a button over the content.
- Multi-column modal layouts (the Store's paired and tripled offer cards) collapse to a one-
  item-per-row feed on phones; add the phone rule in `mobile.css` next to the Store block
  rather than building a second mobile component.

## 3. Panels (the right-hand slide-ins) and the Map panel

- Desktop: panels float over the board right of the zoom/map column (`--d-panel-width` 280 px,
  rounded, shadowed, z-index 990 under the nav bar's 1000), slide in from the left and back out
  on close (`panelLeftIn/Out` in `App.css`; the exit is the same ghost clone as on phones,
  `UI/Panels/panelExitGhost.js`, which runs on every layout). Closed with `.panel-close-btn`.
  One panel open at a time (`UI/Panels/PanelContext.js`). When panels switch, the new one
  slides in ON TOP of the old one's ghost (ghost z-index 989, panel 990) on every layout. On
  desktop the zoom pill and map button (995) sit above panels; on phones it sits behind them (980).
- Scrolling content fades out over its last 20 px while there is more below, on every
  layout: `UI/Panels/scrollFade.js` (installed once from App.js) finds every vertically
  scrolling box inside a `.panel-container`, including a feature panel's own
  inner list above a footer, and toggles `scroll-fade--more` (a mask in `scrollFade.css`) as
  it scrolls; the fade disappears at the end so the last line is never dimmed. Nothing to
  wire per panel; a new panel gets it as long as its scroller is a real `overflow-y: auto`
  box rather than the window.
- A panel section that sums things up compactly (icon + number) opens its explanation as a whole
  (owner 2026-11-06): the Inventory panel's currency block is one tappable region with a help
  icon at its top-right, centred under the panel's close button (`.currency-info-button`), and
  opens Currencies & Keys (`GameFeatures/Inventory/CurrenciesModal.js`): one compact row per
  item (icon, amount, full name, ?, on one line, two columns), sized to fit a phone without
  scrolling; a row opens ResourceModalSmall with where it comes from. No per-item `title` hover
  tips. The keys row lists `KEY_TYPES` (`Utils/InventoryManagement.js`): the five keys plus
  Hecate's Torch 🔥, which is held like a key (owner 2026-11-07); counts are backpack + warehouse.
- The nav bar does the same at its far edge (owner 2026-11-05): its buttons scroll inside an
  inner `.nav-scroll` (the pill `.nav-column` keeps its rounded ends and clips), and
  scrollFade.js gives that strip `scroll-fade--more-x` (a 56 px fade at the right, wide enough to
  dim the last whole icon, since the next one barely peeks) on a horizontal bar, or
  `scroll-fade--more` at the bottom of the phone-landscape column. Put new nav buttons inside
  `.nav-scroll`.
- Right panels (desktop only): How to Play, Season, Leaders and Town News are `RIGHT_PANELS` in
  `UI/Panels/Panel.js` and get `panel-container--right`: the same box docked at the window's
  right edge, sliding in and out from the right. On phones every panel is a left panel
  (`mobile.css` overrides the class). Add a panel to that set to make it a right panel.
- The desktop header (owner 2026-11-02) is its own block, `.header-desk` in `App.js`, three
  columns with the middle one at the page centre. Left: the avatar in a circle, the size of the
  round HUD buttons and in line with their column (`--d-pill-w`, left at `--d-board-left` +
  `--d-gap`), then the title on one line over "Logged in as: name" (both open the profile). The
  avatar is a profile picture: a full-body figure is cropped to its face (`UI/Icons/PlayerAvatarFace.js`,
  the face box of the figure rig; any other icon shows whole). This button is the only way to the
  profile: the nav bar has no My Profile button (owner 2026-11-09). Centre: Level, Health and Inventory as big icons in rings that
  fill (`UI/HeaderRing.js`; the level number sits in the star, white with a 3 px soft dark-brown stroke all round (`--color-text-outline`) (`-webkit-text-stroke` + `paint-order: stroke fill`, never a drop shadow: it must read over the star on a phone), 22 px desktop, 20 px phone landscape, 16 px phone portrait; a ring
  turns red at <= 10% health or >= 90% inventory; hover shows the numbers). Right: Gems and Money
  (icon and value), a hairline, then the action icons. Two narrower tiers (<= 1180 px,
  <= 960 px) shrink it to fit down to 768 px. Phones use the same block, rearranged (next
  bullet); `App.css` shows it on desktop with `mobile.css`'s query inverted. The action buttons are one list (`headerActions`) used by
  both. A `data-fly-target` may sit on both versions: the flight goes to the one with a size.
- Header hovertips (desktop, owner 2026-11-02): every header button names itself in a parchment
  pill hanging under it, shown instantly on hover (`.header-icon-label` on the action icons,
  `.header-tip` on the rings, whose tips carry the numbers; the avatar has none). No browser
  `title` tooltip on them (it was a second, delayed copy; `aria-label` keeps the name), and no
  hover highlight or growing label, so the header never shifts. Tips near the right edge hang
  leftward.
- The nav bar's buttons get the same pill, floating ABOVE the bar (`UI/NavHoverTip.js`): the bar
  clips its buttons, so one fixed tip is placed from the hovered button. A nav button carries
  its name in `data-tip` (plus `aria-label`), never `title`. Mouse devices only; kept inside the
  window's sides; a click clears it.
- The floating HUD buttons (Map, Quest at the left; Season, Town News at the right) get the same
  pill beside the button, toward the middle of the screen: a left-column button's tip opens to
  its right, a right-column button's to its left (`useHoverTip('side')`, same file). The zoom
  + / − buttons say Zoom in / Zoom out (strings 10222, 10223).
- Phones: the nav is a floating iOS-style pill over the board (horizontal along the bottom
  in portrait, vertical at the left in landscape). Panels (the Map panel
  included) and the chat share one box docked at the left,
  `--m-panel-width` (58vw portrait, 33vw landscape, 400 px cap), z-index 990 so they slide
  BEHIND the pill (1000). They slide in from the left and back out on close in both
  orientations; the exit is a static clone of the removed node (`UI/Panels/panelExitGhost.js`),
  so every close path animates. Keep `--m-anim-in` / `--m-anim-out` and the ghost timer in step.
- Phones: the avatar never moves while a panel is open. A tap on the board with a panel open
  is a DISMISS (`onBoardTap` in `App.js` returns true and `PixiRenderer.handleClick` stops):
  the panel closes and nothing else happens, no walk, no interaction. The one exception is a
  tap that places from a placement cursor: it places; the Farming and Tools panels stay open
  for it (repeated planting / tilling), any other panel that armed the cursor closes. Add to
  that exemption deliberately, not per feature.
- When a panel action needs the avatar visible (relationship actions), call
  `revealPlayerBesidePanels()` so the camera eases the avatar into the uncovered part of the
  board; never move the panel.
- The zoom buttons are their own small pill (portrait: top-left under the status bar, z 980,
  so panels cover them; landscape: the header's first column). They are not children of the
  nav pill: its backdrop-filter would make it their containing block. The right-hand HUD stack
  at the board's top-right is Season, Town News (in phone landscape: Season, Map, Quest, Town
  News). The Quest button (`.map-controls.quest-controls`, 📜) rides with the Map button,
  directly under it (left column on desktop and in portrait, moved there 2026-10-14; under Map
  on the right in landscape), and toggles the To Do list (`QuestPanel`; it left the nav bar
  2026-10-11). It is the fly target `quests`: an accepted quest's 📜 flies into it. Its badge at the lower
  left (`.hud-badge`) is the quest-ready ✅ (`assets/overlays/checkmark.svg`) when a quest can be
  turned in, a yellow "?" when quests are active but none is done
  (`GameFeatures/Quests/questBadge.js`). A nav-bar button's badge sits INSIDE its lower-right
  corner (`.nav-button--badged` + `.nav-badge`, 16 px; the nav pill clips anything outside
  the button): the Trophies button shows the same ✅ while an earned trophy's gems wait to be
  collected (App.js `trophyReady`, cleared optimistically on Collect). The season button (📅, opens the Season panel,
  `.season-controls.season-main`) is the top of the right-hand stack. The map button (`.map-controls`, 🗺️) is its other twin: under the
  zoom pill on desktop and in portrait, under the season button in landscape (zoom lives in
  the header there). It toggles the Map panel (a second tap closes it); on phones it sits
  behind an open panel like the zoom pill, so the panel's × or a board tap closes it there.
  The Town News button (`.season-controls.news-controls`, 📰, toggles `UI/Panels/TownNewsPanel.js`)
  sits right under the season button on desktop and in portrait, and under the map button in
  landscape (BL-11).
  Both timed buttons carry a condensed countdown under them (`UI/HudCountdown.js`): Season the
  season's end, Town News the soonest of Train / Bank / Carnival; white with the crafting-slot
  shadow, red under an hour. A button stacked under a timed one leaves `--hud-countdown-h`.
  Short timers use `formatCompactCountdown` (`UI/Timers.js`): at most two units, "2d 4h" /
  "3h 12m" / "4m 30s" / "45s" (crafting slots too, which stay white).
- The Map panel (`ZoomedOut/MapPanel.js`, formerly the base panel / Home sheet) is an
  ordinary `Panel` whose box ends where its content ends (`height: auto`, capped at the usual
  panel height per layout: `[data-panel-name="MapPanel"]` in `Panel.css` and `mobile.css`): map, range note, plus the keyboard Controls
  text on desktop only (`.map-panel-controls`). How to Play lives in the header icon row (❓) on every layout. The
  "Have Feedback?" block is `UI/Panels/FeedbackLinks.js`, at the bottom of the Settings panel;
  its two buttons (`EmailUsButton`, `DiscordButton`) also open How to Play.
- **A locked card is its own unlock button** (owner 2026-10-30, Trade Stall Sell tab): the card
  ends in a leaf-green CTA line ("Unlock for" / "500 🪵") and a tap anywhere on it unlocks; no
  separate button under the card. Both Trade Stall tabs lay their cards two per row
  (`.trade-stall-slots--grid`), one FIXED card height for every state (`--trade-card-h`), text
  one step down, wrapping inside the card. A card that is sold, collected or cancelled runs the
  Kent / Bank cycle on its own slot (`runCardReturn`): it pops (or leaves), turns into its next
  state while hidden, and slides in; the rest of the panel never re-renders, and the server's
  reply is shaped into the same slots and applied in place (no refetch, no loading state).
- **Panel titles are text only** (owner 2026-10-24): no emoji or symbol before the name.
  `Panel.js` drops a leading emoji from any title it is given (so a string shared with a button,
  "📊 Leaders", keeps its emoji there); never prefix a title with a resource's `symbol`. An
  NPC panel's title is the name alone too: its headshot lives in the panel's first row.
- **Shop and skill cards are text only** (owner 2026-11-02): a `ResourceButton` in a shop
  (`ShopStation.js`) or a skill panel (`SkillsPanel.js`) passes no `symbol`, so the name stands
  alone. A shield's name ends in 🤚 (it takes the free hand). Crafting stations and the Adventure
  Camp keep the emoji, since there it identifies the product.
- **NPC panels: the first row** (owner 2026-11-10; quest givers, traders, healers): two columns
  under the header. Left, 40% of the width: the NPC's headshot (its `iconFile` head crop, filling
  the circle like a profile picture) in the same ring as the player's avatar in the header
  (`.header-desk-avatar`: white 2 px ring, a disc in the ResourceButton green `--color-btn-primary`,
  soft drop shadow; every avatar circle uses that green, owner 2026-11-10). Right, stacked: the
  Clues button, the interests row, then the relationships (love, married, friends, rivals) on as
  many rows as they need (`NPCConnections.js`). The round avatar is one component,
  `UI/Icons/NPCPortrait.js`; the Clues modal shows it too, 120 px, under its title ("{name}'s Clues", string `cluesTitle`) and straight above the list. Everything else (Snug's travel button, the
  relationship card, quests, trades) comes after that row. No citizen status line in this panel:
  with it open the NPC is always "waiting for you" (the Farm Animal panel keeps its line). Enemies have no panel (a tap
  attacks), so this does not apply to them.
- **Offer lists are in level order** (owner 2026-11-10): every shop, training, build, buy, farming
  and NPC-trade list shows its offers by unlock level, lowest first (`Utils/levelOrder.js`
  `sortByLevel`; stable, so one level keeps the data's order). Crafting stations and shops already
  did (scroll-only last at a shop). The deco catalogue is the exception: cheapest first (owner 2026-11-08).
- **Board overlays on buildings** (owner 2026-11-10; `PixiRenderer.js` resource overlays,
  `Utils/ResourceOverlayUtils.js`, `Utils/buildingStatus.js`): the ✅ / clock / "?" sits centred at
  the TOP of the building's footprint, inside it and over the art (NPC overlays instead float above
  the head). Size 0.8 of a tile; crafting stations and pets keep 0.4. A building shows "?" while it
  teaches a skill the player can take now (not owned, level and required skill met, costs aside),
  the GREEN ? (`assets/overlays/question-green.svg`, the checkmark's green) once they can also pay for one.
  Bank, Caravan (Train) and Harvest Festival (Carnival), once the level unlocks them: "?" for open
  offers, ✅ when the player already holds the goods for one. Courthouse: 📣 campaigning, 🗳️ voting,
  the clock between elections (campaign and voting have no painted art yet: emoji).
- **The Player panel mirrors it** (owner 2026-11-10; `GameFeatures/Social/PlayerPanel.js`): the
  title is the greeting "Hi, {username}" (string 4051 + the name, set in `SocialPanel.js`), not
  "Player Character". First row: the player's avatar (their saved look's face, else the figure
  icon) in the same 40% ring, and beside it a stack of Settings, Pitch Tent / Put
  Away Tent, Get in Boat / Get out of Boat. Edit Avatar is a big round pencil button (dark ink pencil) hanging off the avatar's lower right, and tapping the avatar itself opens it too (no separate button). Below: Level and XP, Health with its Eat button, then
  a gap before Inventory / Skills / Combat (Eat belongs with Health).
- **NPC panels** (`GameFeatures/NPCs/NPCsPanel.js`): a quest giver lists only the quests the
  player can take now (`level` at or below the player's); anything above is hidden, not shown
  locked (owner 2026-10-25), so a giver never shows a wall of future quests. The NPC's quest
  marker over its head follows the same rule. A finished quest
  waiting for its reward always shows. A giver who also trades (Constable Elbow) lists the relationship card,
  then the TRADES, then the quests.
- **Sell section.** A panel opened from something placed on the grid (building, station, deco,
  crop plot or tree, pet) or a placed NPC ends in one pinned footer row, `UI/Panels/SellSection.js`,
  passed as `<Panel footer={sellSection({...})}>` (`Panel`'s `footer` renders below the scroll,
  `.panel-footer`). Left 60%: "Sell", only the word (owner 2026-11-08: a long refund wrapped the
  button). Tapping it opens the standard confirm (`gameConfirm`, title "Sell?", strings 2129 /
  2130) whose message lists the refund the server gives back (the recipe at full quantity) as
  rich text, Money first; OK sells, Cancel does nothing. Right: Move, a four-arrow
  icon (there is no four-way arrow emoji). Colour says who it is for, not what it pays:
  **green** = this player may do it; **red** = only because they are a developer; not allowed
  and not a developer = the button is hidden, and with both hidden there is no footer at
  all (`sellSection` returns null). Move follows Sell: where the rules stop a sale (a building in
  town) they stop a move. Each panel passes its own legit rule as `canSell` (homestead; the Mayor
  for a town-built station; always for a crop plot) plus `isDeveloper`; NPCs get no Move.
  A building that is never sold by anyone (the Trading Post, the Warehouse) passes `sellLocked`:
  Sell stays as a gray, untappable button so the row keeps its shape, and Move follows `canMove`
  (own homestead green, a developer elsewhere red). These panels drop their description to make
  room (owner 2026-10-25).

## 4. Header, status bar, notifications

- **Three ways to tell the player something**, by weight: a **quick notice**
  (`showQuickNotice(message)`, `UI/QuickNotice.js`: one short line in a dark pill at the top
  of the board where the toasts land, above every modal, fades away after ~1.6 s, never takes a tap) for a confirmation that
  needs nothing back, e.g. "Copied to clipboard"; a **header toast** (`showNotification`,
  `UI/Notifications`) for news and FTUE instructions (it sits behind modals, z 985); a **game
  alert** (`gameAlert`, §2) only when the player must acknowledge it.

- Phone header (owner 2026-11-03): the desktop `.header-desk` pieces placed per orientation
  (`mobile.css`; the shared block styles the pieces, each orientation places them). Phones show
  the player's name alone under the title (no "Logged in as:", `.header-desk-login-label` is
  hidden); a long name ends in an ellipsis. Portrait, 100 px, a step smaller than landscape:
  the avatar circle (44 px) and the title over the name span rows 1-2 at the left; at the
  right, the Level, Health and Inventory rings (38 px) over Gems and Money (right-aligned);
  the avatar, the title and the rings are top-aligned on one edge (`align-self: start`);
  row 3 the action icons (`.header-secondary`) as one centred cluster, never spread to the
  edges. The title steps up with the phone's width (`--text-lg`; 390 px+ `--text-xl`, 414 px+
  `--text-2xl`). Landscape, 74 px, beside the zoom column: the avatar (48 px) spans both rows;
  row 1 the title | the rings (42 px); row 2 the action cluster centred under the title | Gems
  and Money under the rings. The desktop block's own action icons and hairline are hidden on
  phones; the old label-over-bar grid and the two-line logo are not shown.
- Secondary header commands render icon-only on phones through `headerLabel()` in `App.js`;
  the desktop keeps text labels. Add a new header command to both branches.
- The status bar sits directly under the header and the board under it; nothing else
  scrolls (the document is kept 1 px taller than the viewport so a board tap can nudge
  Safari's bars away).
- Notifications (toasts) drop down from behind the header and status bar, centred, and slide
  back up the same way on dismiss (`toastIn`/`toastOut` in `UI/Notifications/Notifications.css`;
  the component adds `notification-exiting` and unmounts after the exit). The container is
  fixed at the status bar's bottom edge (`--d-top` / `--m-top`) with `overflow: hidden`, so
  the slide is clipped at that edge and the toast appears to come out from behind the chrome;
  z-index 985: above the zoom pill (980 on phones) but below every panel (990), the status
  bar and the header, so a toast never competes with a panel. Tap to dismiss;
  auto-dismiss after 4.6 s unless the type is in the persistent list. Phones only change the
  width (nearly full width, 440 px cap). Dev hook: `window.__showNotification(type, data)`.
- Landscape phones keep `env(safe-area-inset-left)` clear with a black strip (iPhone camera
  housing); `viewport-fit=cover` supplies the inset.

## 5. Buttons and controls

- **Every tappable control is one of these kinds**, and takes its look from it. Feature CSS
  may set layout (width, margin, flex, order) but not the face (font, color, radius, shadow,
  press):

  | Kind | Where | Look |
  |---|---|---|
  | Action button | `.shared-buttons .btn-basic` + role + size (`SharedButtons.css`) | Lora bold 14, leaf face, `--btn-radius` 12, `--btn-shadow`, presses down 3 px |
  | Card button | `ResourceButton` / `QuestButton` (Kent offers, crafting recipes, shop items, quests) | Berkshire title, Philosopher details, radius 12, `--card-shadow`, state color = leaf (ready) / gray (short, inactive) / sell green (collect) |
  | Chrome button | nav bar buttons, zoom / map / season pills, header links (`App.css`) | round or pill, `--d-pill-*` / `--d-nav-*` tokens |
  | Close | `<CloseButton />` (`UI/Buttons/CloseButton.js`, class `.close-btn`; `corner` pins it to a modal's top-right) for every panel, modal and chat window | one drawn ×, 32 px hit area with no visible box, secondary ink; on desktop hover the × only darkens to primary ink and grows slightly (no red, no shape behind it; owner 2026-10-20). A `Modal` given no `onClose` draws no ×: that is how a modal the player must answer is made, and only the update prompt (`UpdatePrompt.js`, mandatory Refresh since 2026-12-06) uses it |
  | Tab | `.tab-button` (`Panel.css`) | Lora, underline when active |
  | Stepper | the `+` / `−` / `Max` beside an amount input | `--btn-radius-sm`, `--btn-shadow-sm` |
  | Dismiss badge | the small round × on a card (Kent offer, notification) | `--radius-round`, berry face |
  | Text link | "Already have a profile?", "Dismiss all" | `--font-body`, `--color-text-link` (or `negative` for destructive), no face |

  Button shape and press are tokens (`--btn-radius`, `--btn-radius-sm`, `--btn-shadow`,
  `--btn-shadow-sm`, `--btn-shadow-pressed`, `--btn-press`, `--card-shadow`); a new kind of
  button is added here and to `theme.css`, not invented in a feature stylesheet.
- Buttons use the shared classes in `UI/Buttons/SharedButtons.css` inside a
  `.shared-buttons` wrapper: `btn-basic` (the foundation every button takes) plus a role:
  `btn-success` (confirm/collect), `btn-neutral` (cancel/secondary), `btn-danger`,
  `btn-gold` (premium/gems), `btn-sell`, `btn-collect`, and a size: `btn-mini`, `btn-modal`,
  `btn-modal-small`, `btn-header`. No ad-hoc button styling in feature CSS.
- Button `:hover` rules live inside `@media (hover: hover) { }`. On touch screens `:hover`
  sticks after a tap, so an unguarded hover colour (the ResourceButton's is near-white) leaves a
  tapped button looking spent until something else is tapped (BL-3). Some phones claim
  `(hover: hover)`, so the ResourceButton, QuestButton and Carnival resource-button hover rules
  also require `:where(html:not(.touch-ui))`: `installTouchClass()` (`Utils/inputMode.js`, run
  from `index.js`) puts `touch-ui` on `<html>` on a touch-first device, and `:where` adds no
  specificity, so `.disabled` and the state colours still win. Those cards also set
  `-webkit-tap-highlight-color: transparent`: on touch, a tap changes nothing but the press
  (owner 2026-10-09, "let's see how that feels"). A transaction-mode button
  stays locked until its handler returns, so do not await follow-up refreshes inside it.
- The game feels like an app, not a page (owner 2026-11-04): no text selection anywhere, no grey
  tap flash and no Copy / Look Up callout (top of `App.css`; inputs and text areas stay
  selectable). Phones also get no `backdrop-filter` glass on the floating pills (`mobile.css`
  shared block): it re-blurs the board on every moving frame, iOS Safari's costliest compositor
  job. Desktop keeps the glass.
- **Collecting with no room: one response everywhere** (owner 2026-11-04; `game-client/src/Utils/noRoom.js`).
  Board doobers, farm animals, crafting-station slots, the Farm House, the Ancient Temple and pets
  all check room BEFORE they show "+N" (`canCollect`), and answer a server refusal the same way
  (`reportRefusal`): status 43 "Not enough room...", floating "You're full" where the thing was (its
  tile, or the panel card that was tapped), and the item stays. No Backpack away from home is status
  19 + "No backpack". A board collect also opens Inventory; a collect made in a panel leaves the
  player in it. Anything new that collects into the holdings uses these two calls.
- The board runs at 60 fps while the player is active and drops to 30 after 8 s with no input
  (`Render/PixiRenderer/frameRate.js`; any touch, pointer, wheel or key wakes it). Something that
  animates without input and must stay smooth calls `wakeFrameRate()`.
- No hovertips on touch screens (BL-4). Every hover tooltip checks `canHover()`
  (`Utils/inputMode.js`) before it opens (false on any touch-first device, even one that
  reports `(hover: hover)`); touch browsers fake mouseenter on a tap, so an
  unguarded tip pops up under the finger and sticks. Whatever a tip says that the player needs
  goes on the control itself: the gem button prints its cost (`💎12`, blue on the pale-blue
  chip, every layout), the crafting station prints the next slot's unlock cost under the slots
  and a gem slot's price on its lock. Secondary details go behind the "?" details badge,
  `UI/Buttons/InfoButton.js` (resource buttons, trophy cards, a crafting station's Output row): hover on desktop, a TAP on touch
  opens it under the badge and the next tap anywhere closes it; the tap never reaches the
  control underneath. Render it outside a `<button>` (a disabled button swallows taps). The
  board's long-press tooltip is a touch gesture, not a hovertip, and stays.
- ONE XP mark everywhere (owner 2026-11-07): the header's level star, `UI/Icons/XpStar.js`
  (`<XpStar />` in JSX, `XP_STAR_HTML` in HTML strings, the `{xpStar}` token in floating text).
  Never the 🔷 emoji, and never an emoji in a string for it: the code draws the star.
- ONE help mark everywhere (owner 2026-11-06): the How to Play "?" disc, `UI/Buttons/HelpBadge.js`.
  Never a plain-text "?", never ℹ️. Sizes: `sm` 16 px (the flat redraw `icon-help-small.svg`, since the
  painted `icon-help.svg` muddies below ~22 px) for resource-button / trophy details (InfoButton)
  and list rows that open an explanation (Currencies & Keys, Quest for Hope); `md` 26 px (or 22 px
  under a panel's close button, the Inventory currency block) and the header's full-size How to
  Play button use the painted disc. The badge is a picture: the tap belongs to what it sits in.
- A resource button's gem chip sits at the LOWER right, the details badge at the top right: the
  two stay apart so a tap meant for one never hits the other (owner 2026-11-06).
- A reward card the player may refuse gets a 🗑️ discard chip in that same lower-right corner
  (ResourceButton `onDiscard`, styled like the Mailbox delete button; a card never has both
  chips). The tap confirms once (danger), then clears the card optimistically. First use: the
  Ancient Temple's revealed find (owner 2026-11-07).
- A resource's picture in the DOM is `UI/Icons/ResourceIcon.js` (2026-11-07): `<ResourceIcon

**Ground in a button is a tile swatch.** A tool that lays ground (the Tools panel) shows a
square of the tile it lays, `UI/Icons/TileSwatch.js`: the tile's own cut art when it has one,
its flat colour from `UI/Styles/tileColors.js` otherwise, step stones as grass with pale stones.
Its placement preview on the board shows the same picture (`cursorMode.src`). Never an emoji square.

**Rich text in strings.** A string that names a thing carries its picture as a token, never an
emoji: `{res:Wheat}` (a resources.json row, drawn through ResourceIcon), `{icon:icon-farming.svg}`
(a UI icon), `{art:item-health-heart.svg}` (a picture in public/assets/resources), `{xpStar}`.
`richText(text)` from `UI/Icons/RichText.js` renders them in JSX (the status bar, floating text,
Notifications, Modal and GameDialog, Mailbox and the How to Play pages already do), and
`richTextHtml(text)` for an innerHTML list. A plain string with no token passes through untouched,
so wrap any new text surface in it. For a `title` attribute use `plainText(text)`.

  type="Wheat" />` renders the row's painted art (`iconFile` / `filename`; every doober has one,
  docs/art/doobers.md) and the emoji `symbol` only for a row without art. Never print
  `row.symbol` in JSX next to a name or count; `resourceIconHtml(type)` is the same for a
  `dangerouslySetInnerHTML` list. Money, Gem, the Hearts and Health are painted everywhere,
  the header included (docs/art/emoji-audit.md).
- Emoji in chrome and copy (owner 2026-11-07): no decorative emoji on titles, headings, buttons
  or the start of a sentence; a thing's picture is its art. Common symbols that DO A JOB and
  render alike on every OS stay: ⚠️ 🚫 ❌ ✅ ⏳ 🔒 ➕, the status bar's ⬥ separator and ◀ ▶
  arrows, the 🎶 song mark. Never ℹ️ (one help mark) and never an emoji where art exists.
- Touch targets on phones are at least 44 px (nav pill buttons are 44 to 52 px); keep that
  for any new tappable control.
- Optimistic UI is a house rule: react on the input (sprite, VFX, SFX, local state), fire the
  server call in parallel, revert only on a real conflict. Doober collection
  (`ResourceClicking.js`) is the reference; never gate the visual on the round trip.
- **Busy (a button waiting on what it started).** A tap answers on the tap (house rule): the
  button stops taking taps and shows that it is working until the result lands, never a dead
  button for a second or two. Action buttons (`.btn-basic`) add `is-busy` + `aria-busy` and put
  the spinner (`<span class="btn-spinner" />`, `SharedButtons.css`, drawn in the button's own
  text color) in place of the label, keeping their face; work that leaves the page (a reload)
  starts after two animation frames so the spinner is painted first (the Refresh button of
  `UI/Modals/UpdatePrompt.js`, 2026-11-11). Card buttons in transaction mode (`ResourceButton`,
  `QuestButton`, `TransactionButton`) and the Sell button (`SellSection`) show the same spinner
  while they wait (it replaced their ⏳, 2026-11-11).

## 6. Board interaction

- A tap is the browser's click, routed by `handleClick` in `Render/PixiRenderer/PixiRenderer.js`:
  avatar opens the Player Character panel; in-range NPC or resource interacts; an out-of-range
  helper NPC is walked up to (stopping beside it) and opened on arrival; an out-of-range
  resource or empty tile is walked to; beyond the grid edge walks to the edge and crosses.
  Long-press shows the tooltip, pinch zooms, one-finger drag and the wheel pan the camera.
- Line of sight is one rule, `isWallBlocking` in `Utils/GridManagement.js`: walls and doors
  block everything; `{ trees: true }` adds impassable trees, and every NPC interaction (talk,
  quest, heal, the citizens' waiting check) and every swing (yours and an enemy's) passes it.
  Resource clicks do not, so a tree behind a tree can still be chopped; an enemy still sees and
  chases you past a tree, it just cannot hit you through one. Multi-tile blockers block their
  whole footprint (shadow tiles resolve to their anchor).
- **Range to a multi-tile resource is to its NEAREST tile** (owner 2026-10-29,
  `nearestFootprintTile` in `Utils/worldHelpers.js`): a building is in reach when any tile of its
  footprint is, never only its anchor (lower-left) corner. Every check uses it (the tap in
  `PixiRenderer.js`, App's `handleTileClick` range and line-of-sight check, `ResourceClicking.js`),
  and too far walks toward that nearest tile, not the anchor (which sits inside the building and
  read as "You can't go that way").
- **Tall art answers for its own pixels** (owner 2026-10-24, `Render/PixiRenderer/artHitTest.js`).
  Art drawn taller than its footprint (trees, `artSpan` buildings and statues) covers the tiles
  north of it, so a tap there resolves to the ART first: the frontmost tagged sprite with an
  opaque pixel within 6 screen px of the tap wins (alpha masks read once per texture), and only
  a miss falls back to the tile. Order: avatar, enemies, NPC on the tile, tall art, then the
  tile. Hover tooltips and the long-press tooltip use the same lookup. Not tagged: walls and
  fences (their posts would swallow taps meant for walking), art that fits its tile (the tile
  already finds it). Placement cursors (plant, build, move) stay on tiles. Watch for: a tap on
  open ground just above a tree now hits the tree; a doober or crop hidden behind a canopy is
  reached by walking, not tapping. Dev hook `window.__artHitAt(sx, sy)`.
- **Placing from a panel is previewed on the board, never on the mouse cursor** (owner,
  2026-11-08; `Render/PixiRenderer/PixiRendererCursor.js`). While a placement is armed
  (`cursorMode`: build, deco, animals, pets, plots, Move, terraform) the cursor stays the board's
  ordinary pointer, and the tile under it shows the footprint plus the thing itself, translucent,
  at exactly the size and place the board will draw it (artSpan, artScale, a wall joined to its
  neighbours; terraform: the ground's swatch on its tile). The footprint is white where it can go
  and RED where it cannot (off the grid, a taken cell, a plot on the wrong ground). Off the board
  (any panel or UI) the preview stops until the mouse is back. Phones have no hover: a tap places.
- Hit-testing uses `PixiCamera.screenToTile`; never read `.pixi-container` offsets. DOM that
  must line up with the world goes inside `.pixi-world-container`.
- Move (the Sell section's Move button, `GameFeatures/Move/`) is a placement mode,
  `cursorMode { type: 'move' }`: the panel closes, the original stays on the board as a ghost
  (low alpha), the placement preview carries the item on desktop, and a banner at the top says what is being
  moved with Cancel (phones have no cursor; Esc also cancels). The next tap on a free spot in range
  puts it down at once (optimistic) and `POST /api/move-resource` confirms; a taken spot says so
  and stays in move mode; a server refusal puts it back.
- Movement cadence is `MOVEMENT_STEP_MS` (90 ms) with `HOLD_REPEAT_DELAY_MS` before a held
  key's second step, so a key tap moves exactly one tile.
- **The login scene** (behind the Begin modal and the sign-in panel, 2026-11-08,
  docs/login-scene-plan.md) is the real board, look-only: `PixiRenderer` with `scene`, so no input,
  no player, no overlays, no pan or zoom, 30 fps. The camera is pinned to the grid's top-left
  corner (`PixiCamera.pinTopLeft`); phones (under 768 px wide) see it at 0.7 zoom. Plain grass
  (`--tile-g`) shows until its first frame, then it fades in; there is no key art any more. What a
  visitor must see sits in the top-left 32 x 32 tiles, clear of the middle where the modal sits.
  The Begin modal dims it lightly (`--color-modal-overlay-scene`, `Modal`'s `overlayClassName`);
  every other modal keeps the normal overlay. The layout is `layouts/gridLayouts/homestead/start-screen.json`
  (generated by `tools/login-scene.js`; edit it in the editor's Layouts tab under homestead), its life is
  `LoginScene/sceneDriver.js` (local only: never a server call).

## 7. Copy and strings

- What the words SAY (voice, how much Shakespeare per surface, quoting, words to avoid, each
  character's voice) is `docs/narrative-style.md`; this section is the mechanics.
- All player-facing text comes from `UI/Strings/strings<LANG>.json` (ten languages); never a
  literal in JSX. Add a new key to every language file; the six files that are still English
  for a key carry the English text rather than nothing.
- No em-dashes. Use commas, colons, or two sentences.
- Any string that tells the player how to move or interact ("click", keys) gets a
  `<key>_touch` sibling with "tap" wording and no keyboard hints. `useStrings()` resolves the
  sibling automatically on coarse-pointer devices (`Utils/inputMode.js`); call sites just read
  `strings[key]`.
- Keep choice and button labels short; icons/emoji carry meaning in the header and nav, with
  the text label available on desktop.
- Combat stats have one name each, everywhere: Health / Max Health (never "Hit Points" or
  "HP" in copy), Armor Class, Attack Bonus, Damage, Attack Speed, Attack Range. The labels are
  the string keys named after the stat (`strings.maxhp`, `strings.attackbonus` ...) and match the
  Combat panel's stat rows (550-555). Any list of a power's stats (Combat panel, shop cards) is
  built by `gearStatLines` in `GameFeatures/Combat/combatGear.js`; don't hand-roll another.

## 8. Motion and feel

- Panel slide: 260 ms in, 220 ms out. Camera: zoom ease 220 ms, pan return 350 ms. Movement
  animation equals the step cadence (90 ms). Match these before inventing a new duration.
- Ambient tile effects (`Render/PixiRenderer/PixiRendererTileFX.js`, layer `tile-fx` right
  above the ground): a tile deep inside a field of its own kind (every tile within `ring`,
  2, is the same type) rolls `chance` (25 %) when its cooldown (4-10 s, random per tile)
  runs out and, when it wins, plays 2 s of effect built from random parts, so a big field
  reads as organic, unpredictable bubbling, never a wave. Stylised, not realistic. Only the
  tiles in view roll, nothing plays below 16 px per tile, and at most 120 effects run at
  once. Lava bubbles are the first; sand follows as an entry in `TILE_FX` with its own
  `build` (owner, 2026-10-21). Water is NOT a tile effect: no bubbles on water, they would
  read as something under the surface (fishing may come later). Water is a FIELD effect
  (`FIELD_FX`): one GPU filter over a per-grid mask of the water tiles whose shader paints
  slow-drifting light reflections (the edges of a voronoi field whose points wander, blown
  one way) and sparse twinkling sparkles, in world space, ALWAYS on, on every water tile
  (the mask is cut by the tiles' own corner rounding and grass lip, so grass stays on top),
  faded out below 10 px per tile; one pass over the water's screen area whatever the lake's
  size, never a sprite per tile (owner's references: the pixel-art RPG water shaders).
  APPROVED by the owner 2026-10-21. The full write-up, decisions and how to test:
  `docs/tile-effects.md`.
- Combat feedback (`Render/PixiRenderer/CombatFX.js`, all on the board, no panels): swing
  lunge 90 ms out / 120 back; enemy hit = 140 ms flash + 0.22-tile knockback + an 18 % pop
  around the sprite's CENTRE (the knockback pivot is computed from the resting scale so the
  pop never grows from a corner); damage numbers rise 0.9 tile over 900 ms; every hit also
  throws seven bright chips off the sprite away from the attacker (`VFX.createImpactEffect`,
  0.13-0.22 tile, ~400 ms, no stars, always smaller than a death burst); on death the body
  flashes and shrinks out of its centre in 220 ms, no rotation, under a dark-red chunk burst
  from 60 ms (`VFX.createNPCDeathEffect`, 11 chunks of 0.22-0.38 tile, keyed by the
  template's `deathVfx`, default `chunks`); the drop falls in at 420 ms and bounces to rest
  with weight (`CombatFX.dropBounce`, 650 ms, the board's own atlas frame so the art never
  changes when the real sprite takes over, which is held hidden meanwhile), and "+XP" rises
  from the drop's tile at 1,050 ms, nothing else (no skull), so a kill reads as one event;
  sounds: the swoosh (`attack_miss`) is the miss, `attack_hit` plays when a blow lands
  (`Sound/SFXMap.json`, one of sfx_plant / sfx_plant2 at random); enemy
  wind-up 300 ms; projectiles only from a `ranged` weapon or a reach > 1 enemy, 70 ms per
  tile (min 140); cooldown ring 0.62-tile radius; enemy hp bar only while engaged, lingers
  2.5 s then fades 400 ms, destroyed on the kill.
- Enemy hover tip (desktop): placed up-and-right of the cursor (`placement: 'up-right'`),
  never centred over the sprite, so the enemy and the swing stay visible mid-fight.
- NPC facing: the sprite flips only on a horizontal step (up/down keeps the last facing),
  relative to the art's native facing in `artFacing` (resources.json: `left` for animals and
  beasts, `front` for people, which never flip); no random turns in place. A row with
  `noFlip: true` is never mirrored, whichever way it walks (owner 2026-11-12: set on every
  enemy except the Zombie, the Ogre, the Coyote and the Dragon, which still flip).
- Grid-change fade (`UI/TransitionContext.js`): 250 ms to black, 400 ms back. A crossing pays
  both back to back, so together they are the floor of every grid change; keep them a short
  breath, not a scene change (they were 600 / 900 until 2026-10-07 and read as "slow"). The
  overlay stops blocking taps the moment the fade-up starts, since the new grid is already in
  place. The fade stays until grid-to-grid travel is seamless (docs/phase-3-contract.md §4.3).
- Rewards fly home (2026-10-13): a reward the player just earned rises as a floating text and
  then flies into the header counter it adds to, which pulses on the hit and only then rolls up
  (`UI/FlyToTarget.js`). Use `FloatingTextManager.addFloatingText(..., { flyTo })` on the board
  or `addFloatingTextAt(text, clientX, clientY, { flyTo })` on the UI; targets are elements with
  `data-fly-target`: `money`, `gems`, `xp` (Level + XP bar), `inventory` (Inventory + capacity
  bar), `skills` (the Skills button on the nav bar: a skill bought in a Skills panel, "+Grower Skill",
  string 10201), `combat` (the Combat button on the nav bar: a power, i.e. a weapon, armor or magic,
  bought in a shop: Warrior's Den, Armory, Magic Shop; `ShopStation.js`). Money goes to `money`, Gems to `gems`, XP to `xp`, any doober to `inventory`; anything
  else (skills, powers) rises and fades. A header number that a flight lands on reads
  `useHeldValue(value, key)`. Timing: rise and hold 0.9 s, flight 620 ms accelerating (cubic
  ease-in along a curve that keeps the upward momentum), hit pulse 520 ms; several rewards
  stagger by ~180-260 ms. In use: Kent sales (from the sold card), Mailbox Collect (from the
  message's reward line), Train orders (from the order card), crafting-station slot collection
  (from the slot; a craft that makes an NPC only rises), the Ancient Temple (from its collect
  card, on collecting the revealed reward only; skills, powers and NPCs only rise).
  Bank sales (from the offer card), quest rewards in a quest giver's panel (from the quest card,
  `data-quest-card`; the reward to its counter / Skills / Combat / Inventory, then its XP to `xp`), pet rewards in the Pet panel (from the Collect card; reward, then XP;
  feeding a pet, like starting a scroll reveal, shows no floating text), Trophy gem rewards
  (from the trophy card, `data-trophy-card`), Trade Stall payments (from the sold slot, with the
  burst), Carnival orders (from the order card, with the burst), Farm House collection (from the
  recipe card; an animal only rises), and the "+XP" of a combat kill (rises from the drop tile, flies to `xp`; the caller
  registers the flight at the kill so the header waits, `options.registered`). Accepting a quest
  in a quest giver's panel sends a 📜 from the card to `quests` (the To Do button). Not used, on
  purpose: farm-animal and other map doobers, bulk harvest/crafting (too noisy), any spending, and
  the Store (its rewards go to the Mailbox and the checkout sits in between; Mailbox Collect flies
  them home). Size: every flying text is 16px, set once in `UI/FloatingText.css`; callers pass no
  `size`.
  A sale whose card stays (Train, Trade Stall, Carnival) also gets the sparkle
  burst (`UI/SaleBurst.js`) and a `.sale-pop` on the card; Kent's sold card bursts away instead. Floating texts and flights sit above
  every modal and the FTUE scrim.
- **Cards that leave a list** (quest givers' panels, `NPCsPanel.js`; Bank offers, `Bank.js`; traders' offers (Falstaff, the Apothecary ...), `NPCsPanel.js`; collected Mailbox messages, `Mailbox.js` (the row pops, then its slot collapses and the server's list is applied only after, so nothing jumps; the Mailbox modal is a fixed height, 640 px / 80vh, 82dvh on phones, with the list scrolling inside); the motion of Kent's slots). Single-card panels that cycle offer → countdown → Collect (the Ancient Temple, `ScrollStation.js`; a Zoo Animal / pet, `PetPanel.js`) use the same cycle on their one card slot (`.card-fx-slot`): collecting pops it with the burst and the next card slides in at 1.5 s; starting a reveal or a feed is a spend, so the card leaves without sparkles (`runCardReturn(..., { out: 'leave', returnMs: 700 })`) and the countdown slides in. Repeatable offers (Bank, traders) run one shared cycle, `runCardReturn` in `UI/SaleBurst.js`: pop with the burst, the slot empty for a beat, the same card slides back in from the left and lands at 1.5 s (the Bank's spam-guard cooldown), untappable while it is gone. Quest cards:
  on the tap the card goes (house rule: the server runs in parallel and a failure brings it
  back). Completed with a reward: `.card-fx-pop` plus `<SaleBurst />`; taken without one (a quest
  accepted): `.card-fx-leave`. If the same card comes straight back (a repeatable quest) it
  slides in fresh (`.card-fx-slidein`); otherwise its slot collapses (Web Animations, 280 ms) so
  the cards below glide up into the gap, never jump. Classes in `UI/SaleBurst.css`.
- Preview the change on a phone viewport (375x812 portrait and a 500 px-tall landscape) as
  well as desktop before calling it done; the two orientations have separate rules.

## 9. Typography (the style guide: fonts)

Every font decision comes from the tokens in `UI/Styles/theme.css`. A component stylesheet
never names a font family, a px size or a text color of its own; it picks a token or a text
class. `node scripts/check-styles.js` (in `game-client/`) reports every line that does not
(§11).

**Three families, one job each** (`--font-display`, `--font-heading`, `--font-body`):

| Family | Token | Used for | Never for |
|---|---|---|---|
| Berkshire Swash | `--font-display` | the logo, modal and panel titles, an NPC speaking (the Story modal), resource-card titles (ResourceButton/QuestButton `.resource-title`) | sentences, numbers, buttons |
| Lora, bold | `--font-heading` | every action button (`btn-basic`), sub-headings, tabs, section labels, real-money prices (`.store-price`) | paragraphs |
| Philosopher | `--font-body` | everything the player reads: sentences, numbers, costs, labels, inputs, tooltips (chosen 2026-10-19 over Arial for a fantasy, literary voice that keeps numbers clear; the trial sheet is `docs/art/font-trial.html`) | titles |

**Berkshire is never bold** (owner 2026-11-08). The display face is drawn heavy already; a bold
weight smears it. Every Berkshire surface sets `font-weight: normal` (a panel's `<h2>`, titles,
`.resource-title`, the Story modal's words), and nothing wraps display text in `<strong>` / `<b>`
or gives it `font-weight: bold` (`Panel.css` neutralises a `<strong>` inside a panel `<h2>` as a
safety net). Emphasis inside a title is the colour token, never weight. The Gov panel's and
Portia's Court's settlement and Mayor names were the last bold ones (2026-11-08).

`--font-mono` is for developer tools only (debug panels, the GridState overlay). The page
`body` defaults to Lora (`App.css`): Berkshire is opt-in (a title role or `--font-display`)
and body text gets Philosopher through its role, so an element that sets nothing reads as a Lora
label, never as a decorative title. **A panel's sub-title or section label is a plain `<h3>`**
in the panel content: title-3 (Lora bold 16, `--color-text-heading`; `.panel-content h3` in
`Panel.css`), with no class. That is "Your Settlement" (Gov panel), Health / Armor / Weapons
(Combat panel), the Farm House's "Hire farm workers..." line. A checkbox or toggle label in a panel
is the same title-3 (family, size, weight AND colour from the `--font-title-3-*` tokens): the
"Place with cursor" toggle (`.cursor-toggle-label`) and a worker's "Automatically work?"
(`.worker-autowork`). One face for every panel label: never a smaller body face or a bespoke
size for one of them. The same goes for labels inside modals (the Clues modal's labels, the
bulk-harvest results' section headers, the bulk-select column labels; phones may step a label
down in `mobile.css` for room). A plain `<h2>` in a panel's content renders in the gold display
face (`.panel-container .panel-content h2`), so an `<h2>` is only for what is a TITLE: the name of
the thing the panel is about (a crop's, animal's, door's or decoration's symbol and name), a
proper name shown as a heading (the settlement, the Mayor), a section header of a reference panel
(What's it about?, Benefits, Have Feedback?), and the big countdowns (`.countdown-timer`). A
sentence, a notice or a label with a colon is an `<h3>`: "This is not your home
settlement.", "Welcome, Mayor.", "It's Spring", "Quest for Hope:", "Top players by net worth:"
(all moved from `<h2>` on 2026-11-05), and the Skills panel's "Acquire more skills at various locations
in town." (was a plain `<p>`): a panel's line of explanation above its buttons is this `<h3>`, not
body text. Never an `<h4>` or a bold `<p>` for a panel label either: the Caravan's
and Harvest Fair's section labels ("Your Caravan Orders", "Next Shipment Preview:", "Rewards for
filling all orders:"), the Healer's "Your Health Unavailable", the gem offers' "No Brainer:" /
"Best Value:" / "Most Popular:" and "Season ends in:" all moved to `<h3>` (2026-11-05). What stays
body text: reading content (the How To pages' paragraphs, the Gov panel's notes, the Gold Pass
list, the Town News articles, which keep their in-world newspaper face), empty states ("No trades
available.", `.text-empty`) and loading lines. A panel label is left-aligned like the panel's text (never centred on
its own: the Quests panel's "Quest for Hope:" was, until 2026-11-05). A label that leads a value ("Output: 2x" at a crafting
station, "Capacity: 512 / 700" in the Warehouse, the count beside the Inventory's Backpack and
Warehouse labels) is the same title-3, and always BOLD: never `font-weight: normal` on a panel
label (the Warehouse's "Capacity:" was, until 2026-11-05). Never give a sub-title, a sentence or a label the title gold: gold
(`--color-text-title`) is for TITLES only, the panel title and the rare `.panel-subheading` (Lora
bold 18, gold; `Panel.css`), which is reserved for a true header that splits a long reference
panel into parts (How to Earn Money / Gems), never a line of explanation or a list label (the
Skills panel's "Skills you have:" moved to `<h3>` the same day)
(owner, 2026-11-05: the Farm House line in gold was wrong);
control labels such as the "Place with cursor" toggle use `.cursor-toggle-label`; a modal that names an action under its title splits them: the place as the Berkshire `.modal-title` ("Trading Post"), the action as a Lora `.modal-subtitle` under it ("Add Items to Sell"), never one "Place: action" string; Google Fonts loads Berkshire Swash, Lora and Philosopher (`public/index.html`); Arial is only the fallback while Philosopher loads. Form controls are the trap: a `<button>`, `<input>`, `<select>` or `<textarea>` ignores the page font and shows the system one (Arial), so `theme.css` sets text fields to the body font and makes buttons inherit, and a component built on a `<button>` (ResourceButton) names `--font-body` itself.

**Six text roles** (family + size + color, `--font-<role>-*`): `title-1` modal title (display,
28), `title-2` panel title (display, 22), `title-3` sub-heading (heading, 16, bold), `title-4`
card title (display, 18), `text-1` body (body, 14), `text-2` caption (body, 12). Reach for the
role first; use the raw scale below only when no role fits.

**The size scale** (`--text-*`, px, never `em`/`rem`): xs 12 · sm 13 · md 14 · lg 16 · xl 18 ·
2xl 20 · 3xl 22 · 4xl 24 · 5xl 28 · 6xl 32.
`--text-panel` (15) is the body size inside panels (`.panel-content`): Philosopher's small x-height
reads a step smaller than Arial did, so panel text and resource-card details (`--text-md`, 14) sit
one step up (2026-10-20).

- **A sentence is 14 px or more** (`--text-md`), on desktop and on phones alike: an
  instruction, a description, a modal's body, a hint, a status line. This is the rule the Email
  and Snug modals broke (13 px and 12 px sentences).
- **Fine print is 13 px** (`--text-sm`, class `.text-fineprint`): legal, privacy, "we never
  share your email", secondary table cells.
- **12 px is the floor** (`--text-xs`, class `.text-caption`) and only for things that are
  not sentences: counts, tags, timestamps, badges, a "Locked" label.
- Nothing below 12 px except the two in-board overlays whose size follows the tile, not the
  scale: timer text drawn over a board object or crafting slot (11 px). The status bar is on
  the scale: 13 px on desktop, 12 px on phones (2026-10-20). Mark them `style-ok`. Decorative glyphs (the butterfly VFX) are not text.
- **Phones use the same scale.** `mobile.css` may move a role up or down one step for room
  (a 22 px panel title can be 20), but never takes a sentence under 14 or fine print under 13.
- **Text inputs are 16 px** (`--text-lg`) on touch, or iOS zooms the page when one gets focus.
- Emoji drawn as icons (a 32 px 🐄 on a card) are icon sizes, not type: a literal px with
  `/* style-ok: icon */` is fine.
- A one-off size outside the scale needs a `style-ok: <reason>` comment; if two places want
  the same off-scale size, add a token instead.

**Weight**: bold (`--weight-bold`) for titles, buttons, sub-headings and the number that
matters on a card; regular for sentences. Line height `--leading-body` (1.4) for paragraphs,
`--leading-tight` (1.2) for titles and cards.

**Italics: three uses only**, each a class in `theme.css`:

| Class | When | Example |
|---|---|---|
| `.text-hint` | an aside that helps but asks nothing of the player | NPC panel "With a better relationship...", a quest's "return to ..." line |
| `.text-empty` | an empty state | "No candidates", "No one ran for mayor this election cycle." |
| `.text-quote` | in-world writing | the Town News, a letter, a sign |

Never italicise an instruction, a number, a button, a title, or anything in Berkshire
(it has no italic and the browser fakes one). Everything else that was italic (flavour lines,
"last updated", rarity notes) is regular text in the secondary color.

**Text colors** (`--color-text-*`): `primary` #333 for every sentence; `secondary` #555 for
labels, captions and hints; `muted` #6b6b6b for fine print and empty states (#888 was too
faint on the parchment panels); `title` (brand gold) for display titles; `heading` for
sub-headings; `positive` (leaf ink) for "you have enough", gains and success in a sentence;
`negative` (berry) for "you are short", losses and errors in a sentence; `warning`; `link`;
`white` on dark faces. A component that needs another text color adds a token here first.

## 10. Color (the brand palette)

- **Brand palette**: the `--brand-*` block at the top of `theme.css`: grass, forest, leaf,
  leaf-ink, gold, parchment, dirt, ink, berry, sky, sun. Every semantic token (`--color-*`,
  `--color-btn-*`, `--color-text-*`, `--d-pill-bg` ...) derives from these, so the game's look
  is tuned in one block.
- **Terrain palette**: `UI/Styles/tileColors.js` holds the tile-type colors (grass `g`, slate
  `s`, dirt `d`, water `w`, pavement `p`, lava `l`, sand `n`, snow `o`, cobblestone `x`,
  dungeon `y`, moss `z`, clay `c`), because the Pixi renderer and the editor need them in JS.
  `index.js` mirrors them onto `:root` as `--tile-<key>` before the first render, so a
  stylesheet that echoes the board (gridlines, the minimap, the dirt behind it) uses
  `var(--tile-g)`, and JS uses `getTileColor('g')`. No other file hard-codes a tile color.
  Grass and `--brand-grass` are the same green on purpose; change both together.
- Component stylesheets use tokens for text, faces, borders and shadows. Literal colors are
  allowed only for art: a gradient on a premium button, a VFX, a rarity glow, a social brand's
  own color (Facebook blue). Mark those `style-ok: art`.
- Surface tints are tokens too: `--color-bg-tint` (a footer or row set off from the panel),
  `--color-bg-row-hover`, `--color-bg-selected`, `--color-bg-positive-tint` /
  `--color-bg-negative-tint` (state chips), and the crafting-slot states
  `--color-slot-unlocked / -affordable / -affordable-hover / -crafting / -ready`. Text over the
  board (not parchment) that must read as urgent uses `--color-text-negative-on-dark`.
- State colors are shared, not re-invented per panel: ready/affordable = `--color-btn-primary`
  (leaf), inactive/short = `--color-btn-disabled` (gray), collect/sell = `--color-btn-sell`,
  danger = `--color-btn-danger`, premium = `--color-btn-gem` / `btn-gold`. Kent's offer cards
  and the crafting stations show the same two states the same way.

## 11. The style check

`node scripts/check-styles.js` (in `game-client/`) lists, per stylesheet, every font family,
px font size, sub-floor size, text or background color literal, italic and radius literal that
is not a token; `--list` prints each line and `--strict` exits 1. A line that genuinely needs a
literal says why on the same line: `/* style-ok: icon */`, `style-ok: art`,
`style-ok: tile overlay`. Run it after any styling change; the count only goes down.

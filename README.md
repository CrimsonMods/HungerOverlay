# HUNGER Overlay

A personal game overlay for HUNGER. It searches wiki data from
[hunger-companion.com](https://hunger-companion.com/), stored locally in `data/`, and it shows
your tracker progress there.

**No injection:** the overlay is an ordinary always-on-top window. It hooks nothing, loads no DLLs and
never reads game memory. Run the game in **borderless windowed** mode, or the overlay can't sit on top
of it.

## Setup

```powershell
npm install
```

## Data

The game data ships in `data/`: `db.json` (items, creatures, NPCs, quests …), the item and map pictures
in `data/images/`, and quest marker positions in `data/maps/`. The overlay shows only these local copies;
it never loads images from the site.

The data is the work of the [hunger-companion.com](https://hunger-companion.com/) author.

## Run the overlay

```powershell
npm start
```

| Hotkey | Action |
| --- | --- |
| `Ctrl+Shift+H` | Show / hide |
| `Ctrl+Shift+L` | Click-through on/off (mouse goes to the game) |
| `Ctrl+Shift+M` | In-game item markers on/off |

**My progress → Import** opens the site in its own window with a saved session. Log in (or stay a
guest), then close the window. Only the site's own `hc*` local-storage keys are copied to
`data/progress.json`.

**Quest markers:** while that window is open, open each map in the site's Quest Tracker. The overlay keeps
a copy of the marker data your page loads (`/api/expedition/v1/<build>/…` and `/api/maps/<id>/points`) in
`data/maps/raw/`, with `data/maps/index.json` mapping map ids to maps. It reads only responses your own browsing already fetched and never sends a
request itself. The My progress
tab lists which maps still need a visit.

## In-game item markers

While an inventory, stash, loot-container or creature-loot screen is open, every item your unfinished
quests need gets a badge in the bottom-left corner of its cell: `★ 3` pinned quest (3 still needed),
`3` story quest, `R 3` repeatable only, `✓` you have enough (counts come from **Items to keep**). Turn it on
in **Settings → In-game markers** or with `Ctrl+Shift+M`; it is off by default.

It only reads pixels of the game window, through the same Windows window-capture path OBS and Discord use,
and draws in its own transparent, click-through window. Nothing is injected and no game memory is read.
Turning markers off stops all capture.

The first time markers start, the overlay builds `data/icon-index.json` (a fingerprint of every item icon
in `data/images/`, about 4 s). It rebuilds it by itself when the files in `data/images/`
change.

Check recognition on screenshots without the game (`data/screens/*.png|jpg`):

```powershell
npm run recognise
```

Writes `data/screens/out/<name>.png` (every cell found, boxed and labelled) and `<name>.matches.png` (each
cell next to the icon it matched), plus `report.json`. Cells it couldn't name also go to the teach inbox
(below); add `--no-collect` to skip that.

### Teaching it icons

Some items have no usable picture on the site (3D renders only), and gear changes with wear. You can teach
those yourself:

1. While markers are on, cells the overlay can't name are saved to `data/icons/inbox/`, each different icon
   once (turn this off with **Keep icons it can't name** in Settings). `npm run recognise` adds the ones in
   your screenshots too.
2. Open **Settings → Teach icons**, type the item for each picture and **Save**. Use **Not an item** for
   empty-slot silhouettes and anything else that isn't an item, so it isn't asked again.
3. A named icon is matched from the next frame on. Named a picture wrongly? Open **Named icons** at the bottom
   of the Teach view and press **Forget**: it goes back to the inbox.

The pictures stay in `data/icons/` (`inbox/`, `learned/` named `<item>--<time>.png`, `ignored/`) and are
added to the icon index on every rebuild. More screenshots of different screens and items help: each one is
a chance to collect an icon it doesn't know yet.

Limits:

- The game window is found by its title (starts with `HUNGER`; `markers.windowTitle` in the settings file).
- Markers sit on the display whose pixel size matches the game window, so run the game borderless
  fullscreen.
- Items whose only picture on the site is a 3D render (most weapons, armour, bags; also Heavy and Exotic
  Ammunition, Robust Ampoule and Sealed Bloodbag) are not recognised until you teach them (above).
- CPU: about 4–5% of one core while you play with no menu open (Windows window capture itself costs
  about 1.6% per captured frame per second), more while you move items in a menu. Start with
  `HO_PERF=1` set to log scan statistics to the console every 10 s.
- Tuned on 3440×1440 screenshots at the default UI scale. Other resolutions should work (sizes scale with
  the window height) but are untested.

## Status

- [x] Overlay window, hotkeys, opacity, click-through
- [x] Progress import (raw view)
- [x] Detail-page parser (items, creatures, characters …) and full quest chain from `/quests/tree`
- [x] Overlay detail view: stats, how to get it, drop rates, vendors, recipes, quest chain, linked entries
- [x] Quest pages: objectives (with best source), hand-in rewards, map; NPC offers; gathering/container stats; drop bands
- [x] Progress view per character: pinned quests with live objective ticks, quests available next, standalone quests, per-giver totals

- [x] Items to keep: what your unfinished quests ask for (All / Pinned / Story ahead / Repeatables), with have/need counters per character

- [x] Quest marker capture from your own Quest Tracker browsing (`data/maps/`)
- [x] Map tab: the site's map picture with numbered markers for pinned/tracked quests (chance filter, zoom, pan).
- [x] In-game map locator (`src/vision/mapLocate.js`, `mapScreen.js`): detects the open map, which map it is, and its
  scale and offset on screen, tested on `data/screens/map-*.jpg`
- [x] Quest markers over the in-game map, live: while in-game markers are on, opening the map shows your pinned and
  tracked quests' markers on it (numbered as in the Map tab; labels from 2× zoom). They hide while you pan or zoom and
  come back once the view is found again (`src/markers/mapScan.js`, `questOverlay.js`, `src/vision/mapTrack.js`)
- [x] In-game item markers: offline recogniser, icon index, menu detection, live window capture, badge window
- [x] Teaching icons the site has no picture for (Settings → Teach icons)
- [x] In-game item markers: checked and tuned in a real session (badges within about half a second)
- [ ] In-game item markers: CPU while moving items in a menu is still above 5% of a core

Re-import from **My progress** after playing to refresh ticks. Pins are kept in the overlay only; quests you
track on the site also appear under Pinned.

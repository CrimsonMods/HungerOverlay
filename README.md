# HUNGER Overlay
`Windows` `No injection` overlay for HUNGER: wiki lookups, quest tracking and in-game item markers on top of your game.

Search every item, creature, NPC and quest without alt-tabbing. See what your unfinished quests still need, where their objectives are on the map, and which items in your inventory or stash are worth keeping.

The overlay is an ordinary always-on-top window. It hooks nothing, loads no DLLs and never reads game memory. Item markers only look at the game window's pixels, the same way OBS or Discord screen share do.

## Features
- **Search**: stats, how to get it, drop rates, vendors, recipes and full quest chains for every entry
- **My progress**: pinned quests with live objective ticks, quests available next, per-character totals
- **Items to keep**: everything your unfinished quests ask for, with have / need counts
- **Map**: numbered markers for your pinned and tracked quests
- **In-game item markers**: badges on inventory, stash and loot cells for items your quests need
- **In-game map markers**: your quest markers drawn right over the in-game map

### Planned Updates:
- Lower CPU use while moving items around in menus

## Screenshots
**In-game item markers**: badges on stash and inventory cells for items your quests need

![In-game item markers on the stash screen](.github/images/stash-example.jpg)

**In-game map markers**: numbered markers for your quests drawn over the in-game map

![Quest markers on the in-game map](.github/images/map-example.jpg)

## Installation
* Download _HungerOverlay-(version)-portable.exe_ from the [latest release](https://github.com/CrimsonMods/HungerOverlay/releases/latest)
* Run it. No installer needed; your data is kept in _%APPDATA%\hunger-overlay_
* It updates itself: new releases download in the background and install when you quit (or click **Restart now**). Turn it off in **Settings → Updates**
* Set HUNGER to **Borderless Windowed** (or borderless fullscreen), otherwise the overlay can't sit on top of it

## Hotkeys
| Hotkey | Action |
| --- | --- |
| `Ctrl+Shift+H` | Show / hide the overlay |
| `Ctrl+Shift+L` | Click-through on / off (mouse goes to the game) |
| `Ctrl+Shift+M` | In-game item markers on / off |

## Tracking Your Progress
* **Journal sync**: open your Journal in game (`J`) and the overlay reads your quest list off the screen. You can also press **Sync** in the **My progress** tab while the Journal is open.
* **Pinned quests**: quests you pin in game are picked up from the game's own save files automatically.

## In-Game Item Markers
Off by default. Turn them on in **Settings → In-game markers** or with `Ctrl+Shift+M`.

While an inventory, stash or loot screen is open, items your unfinished quests need get a badge:

| Badge | Meaning |
| --- | --- |
| `★ 3` | Pinned quest, 3 still needed |
| `3` | Story quest |
| `R 3` | Repeatable quest only |
| `✓` | You already have enough |

### Teaching Icons
Some items (mostly weapons, armour and bags) have no usable picture baked in, so the overlay can't recognise them at first. You can teach it:

1. With markers on, icons it can't name are saved for you.
2. Open **Settings → Teach icons**, type the item name for each picture and **Save**. Use **Not an item** for empty slots and anything else that isn't an item.
3. Named it wrong? Open **Named icons** at the bottom of that view and press **Forget**.

### Notes
- Works at any resolution; best above 900 px tall. Smaller icons are recognised less often.
- Uses roughly 4–5% of one CPU core while you play, a bit more while moving items in menus. Turning markers off stops all screen capture.

## Tech Support

Join my [Modding Discord](https://discord.gg/xzd5U5cNyD) for help with issues or anything modding related!

## Support The Developer

Want to support my development?

<!-- games:start -->
**Buy / Play My Games!**

<p align="center">
    <a href="https://store.steampowered.com/app/1490570/git_gud?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1490570/88fe8479154764080427ee0b703b2b72447740a4/header.jpg?t=1757900982" alt="gitgud" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/2464060/ZYNDECK_VX_Card_Battler?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/2464060/66e793c3ce8a48490a373bb9b9dbe8cd04e90e7c/header.jpg?t=1785855719" alt="ZYNDECK" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/713740/Train_Your_Minibot?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/713740/header.jpg" alt="TrainYourMinibot" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/720190/Wizards?utm_source=HungerOverlay">
        <img src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/720190/71a5b98a76336fd59b936459d72b260e116afd41/header.jpg?t=1791665134" alt="Wizards" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/3819510/DexSweeper?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/3819510/6d92a431630be001667a7da561938d84714264c2/header.jpg?t=1757724028" alt="DexSweeper" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/4078670/Vice_Versa?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/4078670/4c2bc7448fab37d5cb3829eca56992e9d4c2c5c6/header.jpg?t=1774046157" alt="Vice Versa" width="250"/>
    </a>
</p>

**Free to Plays**
<p align="center">
    <a href="https://coinandpike.com">
        <img src="https://coinandpike.com/assets/coin-and-pike-capsule.jpg" alt="Coin & Pike" width="250"/>
    </a>
    <a href="https://store.steampowered.com/app/1792500/Boring_Movies?utm_source=HungerOverlay">
        <img src="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1792500/header.jpg?t=1754577490" alt="BoringMovies" width="250"/>
    </a>
</p>

<!-- games:end -->

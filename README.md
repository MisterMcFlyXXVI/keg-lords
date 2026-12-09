# Keg Lords

A retro 1990s low-poly pirate sailing PWA for a small crew, built for iPhone Safari.
Vite + vanilla JavaScript; Three.js is installed for the Phase 2 deck view.

## Run it

```bash
npm install        # once
npm run dev        # dev server; open the "Network" URL on your iPhone (same Wi-Fi)
npm run build      # production build into dist/
npm run preview    # serve the production build (service worker active)
npm run check      # headless sanity checks of sailing math + voyage engine
```

### Put it on your iPhone home screen
1. Deploy `dist/` anywhere that serves HTTPS (service workers need HTTPS).
2. Open the URL in **Safari** → Share button → **Add to Home Screen**.
3. Launch it from the icon: it opens full-screen (`display: standalone`) with safe-area padding around the notch and home bar.

## Layout

```
src/
  data/
    worldMap.json     # 26x26 grid (A-Z x 1-26, 1000 world units per square), 4 regions, 99 locations
    ships.json        # Sloop / Brigantine / Galleon wind multipliers, cargo, cannons, hull; sail paces; cosmetics
    contracts.json    # factions, loot, Gunpowder Kegs, cursed chests, contract templates, selling rules, 70/30 split
  core/
    state.js          # localStorage store shaped like Supabase tables: guilds, captains, voyages, guild_logs
    weather.js        # pure f(UTC time, x, z): wind field, roaming storm, volcano eruption cycles, world events
    navigation.js     # waypoints, land-crossing checks, hull wind-angle speed, sail paces, timeline + interpolation
    voyageEngine.js   # deck cargo, contract loading, lightning/eruption/aground/cursed hazards, distress grace window, selling
  ui/
    chartCanvas.js    # parchment Sea Chart (Canvas 2D): coastlines, grid, wind, storm, routes, ship, pan/pinch/tap
    hud.js            # bottom tab bar, telemetry drawer, plot sheet, location inspector, port/hideout modal, Ship & Crew
scripts/
  buildWorld.mjs      # regenerates worldMap.json deterministically (npm run world)
  makeIcons.py        # regenerates the PWA icons (npm run icons)
  engineCheck.mjs     # npm run check
```

## How a voyage works
* **Contracts** come from a board that is deterministic per port and per hour, so every crew member sees the same postings.
* **Plot** taps waypoints on the chart; taps near a location snap to it. Legs that cross land are flagged and cost hull if sailed.
* **Weigh Anchor** precomputes the whole voyage into short timeline segments, sampling wind, storm and eruptions where and when the ship will be. Progress afterwards is a pure function of `Date.now()`: close Safari, reopen hours later, and every overdue segment is replayed in order with identical results.
* **Loot is cargo, not gold.** Chests, skulls and kegs load when you reach the contract's target island. Gold and reputation are only paid when you sell while docked at an outpost, seapost or the hideout: 70% to the captain, 30% to the guild treasury.
* **Hazards:** storms damage the hull and can detonate Gunpowder Kegs via lightning. Erupting calderas in the Cinder Reach bombard passing ships. Cursed chests leak, burn or make the helmsman reel.
* **Distress:** at 0 hull the ship freezes and a grace window starts (20 min, longer with Beacon upgrades). Bail & Patch resumes the voyage; if the window expires, the ship sinks, the cargo is lost, and the crew washes up at the hideout.

## Sailing math
Speed = `1000 / pace.minutes_per_square` × hull wind modifier × wind strength × upgrades × storm penalty.
The wind modifier interpolates each hull's `tailwind → crosswind → headwind` multipliers by the angle between heading and wind.
The Sloop holds 92% into a headwind; the Galleon drops to 66% upwind but reaches 118% running downwind.

## Phase hooks
* **Phase 2 (3D):** every location has `blueprint.coastline`, `inner_waters`, `peaks` and `features` in world units relative to `x,z`, so the terrain mesh can be extruded from the same data the chart draws.
* **Phase 3 (Supabase):** `state.toSupabaseRows()` already returns rows per table. Swap `loadState`/`saveState` for Supabase calls; `patchHull(s, now, by)` and `active_voyage.assisted_by` are ready for guildmate assists.

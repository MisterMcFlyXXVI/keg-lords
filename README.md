# Keg Lords

A retro low-poly pirate sailing & trading game for a four-captain crew, built as an
installable iPhone PWA (Vite + vanilla JS, with Three.js ready for Phase 2).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN, so you can open it on your phone)
npm run build      # production build into dist/
npm run preview    # serve the production build locally
```

### Put it on your iPhone home screen
1. Deploy `dist/` to any static host (Vercel's "Vite" preset works with zero config: build command `npm run build`, output directory `dist`).
2. Open the URL in **Safari** on the iPhone.
3. Tap **Share → Add to Home Screen**. It launches full-screen (`display: standalone`), respecting the notch and home indicator.

## Project layout

```
src/
  data/                 ← ALL display names live here (locations, regions, companies, items, events)
    worldMap.json         99 locations on the 26×26 grid (1000 units/square), regions, decorations, world events
    ships.json            Sloop / Brigantine / Galleon, wind multipliers, sail paces, cosmetics
    contracts.json        5 trading companies, contracts, Bilge Rat board, loot/kegs/cursed chests, hideout upgrades
  core/
    state.js              localStorage store shaped like the future Supabase tables (guilds, captains, voyages, guild_logs)
    weather.js            deterministic wind, roaming storm, volcano cycles, world-event schedule (UTC time + x,z)
    navigation.js         multi-waypoint planner, sail paces, hull wind-angle speeds, Date.now() interpolation
    voyageEngine.js       deck cargo, 70/30 payouts, lightning vs. kegs, cursed chests, distress grace window
    islandShape.js        seeded fractal coastlines shared by the 2D chart and the Phase 2 3D mesh
    mathUtil.js           hashing, seeded RNG, noise, grid ⇄ world helpers
  ui/
    chartCanvas.js        parchment Sea Chart (Canvas 2D): pan/zoom, ink islands, compass rose, route plotting
    hud.js                tab bar, telemetry drawer, port modal (sell / contracts / Bilge Rat / hideout), Ship & Crew
  styles/main.css         carved oak, tarnished brass, deckle parchment, safe-area insets
scripts/
  build-world.mjs         regenerates worldMap.json (`npm run world`)
  generate-icons.mjs      renders PWA icons into public/icons (`npm run icons`)
```

## Rules of the sea (Phase 1)
- **Sail paces:** Full Billow ≈ 1.5 min/square, Half Sail ≈ 3.5, Reefed ≈ 7.0, scaled by each hull's
  headwind / crosswind / tailwind multiplier (sloops point best upwind; galleons fly downwind).
- **Offline progress:** a voyage is integrated through the wind field at departure; position is then
  interpolated from `Date.now()`, so closing the app doesn't stop the ship.
- **Loot is physical:** nothing is earned until it's sold at a port. Sales split **70% to the captain, 30% to the guild treasury**.
- **Hazards** are resolved in fixed 30-second UTC windows with hashed rolls, so every crewmate's device
  replays the same outcome: lightning can detonate gunpowder kegs in the storm; the Weeping Chest floods
  the hull, the Wrath Chest starts deck fires, the Sozzled Chest makes the helm wander.
- **Distress:** at 0 hull the ship has a grace window (8 min + 2 per Rescue Beacon level) to Patch & Bail
  (3 planks), or she sinks with all cargo and the crew washes up at the hideout.

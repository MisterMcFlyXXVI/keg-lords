# Keg Lords

A retro low-poly pirate sailing & trading game for a four-captain crew, built as an
installable iPhone PWA (Vite + vanilla JS + Three.js, with optional Supabase crew play).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN, so you can open it on your phone)
npm run build      # production build into dist/
npm run preview    # serve the production build locally
```

### Put it on your iPhone home screen
1. Deploy to any static host (Vercel's "Vite" preset works with zero config: build command `npm run build`, output directory `dist`).
2. Open the URL in **Safari** on the iPhone.
3. Tap **Share → Add to Home Screen**. It launches full-screen (`display: standalone`), respecting the notch and home indicator.

## Crew play setup (Supabase, about 5 minutes)

Without this, the game runs **solo**: everything saves on your phone and the Crew card says
"Sailing solo". With it, up to 4 captains share a guild, treasury, hideout, live chart and logbook.
Supabase's free plan is plenty.

### 1. Create the Supabase project
1. Go to **https://supabase.com**, sign up, and click **New project**.
2. Give it any name (e.g. `keg-lords`), make up a database password (save it in your password
   manager; the game never needs it), pick the region closest to your crew, and click **Create**.
3. Wait about a minute while it says "Setting up project".

### 2. Create the tables (run `schema.sql`)
1. In the left sidebar click **SQL Editor**, then **New query**.
2. Open [`supabase/schema.sql`](supabase/schema.sql) from this repo, copy **all** of it, and paste it into the editor.
3. Click **Run**. You should see "Success. No rows returned".
   (It's safe to run again later. It only creates what's missing and refreshes the functions.)

### 3. Switch on anonymous sign-ins
Each phone gets its own invisible account, with no email or password needed. The database
security rules use it to know which captain is which.
1. Left sidebar → **Authentication** → **Sign In / Providers** (sometimes labelled "Providers").
2. Turn on **Allow anonymous sign-ins** and click **Save**.

### 4. Copy your two keys
1. Left sidebar → **Project Settings** (the cog) → **Data API** (or click **Connect** at the top of
   the dashboard). Copy the **Project URL**. It looks like `https://abcdefghijkl.supabase.co`.
2. **Project Settings → API Keys**: copy the **Publishable key** (`sb_publishable_…`).
   If your project shows the older **anon public** key instead, that one works too.

   Both of these are designed to be public: they end up inside the app on every phone. The
   database is protected by the row-level security rules in `schema.sql`. **Never** use the
   `service_role` / secret key in the app.

### 5a. Add the keys on your computer (for `npm run dev`)
Create a file called **`.env.local`** in the project's top folder (next to `package.json`):

```bash
VITE_SUPABASE_URL=https://abcdefghijkl.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_xxxxxxxxxxxxxxxx
```

Restart `npm run dev`. The file is git-ignored, so it never gets committed. There's a template in
[`.env.example`](.env.example).

### 5b. Add the keys in Vercel (for the live site)
1. Open **https://vercel.com** → your **keg-lords** project → **Settings** → **Environment Variables**.
2. Add two variables, ticking **Production** and **Preview**:
   - Key `VITE_SUPABASE_URL`, with your Project URL as the value
   - Key `VITE_SUPABASE_ANON_KEY`, with your publishable / anon key as the value
3. Click **Save**.
4. **Redeploy.** Vite bakes the keys in at build time, so existing deployments won't see them:
   **Deployments** tab → **⋯** on the latest deployment → **Redeploy**.

### 6. Invite your crew
1. Open the game → **Ship & Crew** (or **Port & Hideout**) → **Crew** card → type a guild name → **Create guild**.
2. Tap **Share** to send the 6-character invite code (e.g. `L4JJLT`).
3. Crewmates open the game, type the code under **Invite code**, and tap **Join crew**. Max 4 captains.

**Troubleshooting**
- *"Can't reach the crew: … anonymous sign-ins"*: step 3 isn't switched on.
- *Crew card still says "Sailing solo"*: the keys weren't there at build time. Check the variable
  names (they must start with `VITE_`) and redeploy.
- *"relation … does not exist" / "function … does not exist"*: re-run `schema.sql` (step 2).

## Project layout

```
src/
  data/                 ← ALL display names live here (locations, regions, companies, items, NPCs, cosmetics)
    worldMap.json         99 locations on the 26×26 grid (1000 units/square), regions, decorations, world events
    ships.json            Sloop / Brigantine / Galleon, wind multipliers, sail paces
    contracts.json        trading companies, contracts, Bilge Rat board, loot/kegs/cursed chests, hideout upgrades
    shipCosmetics.json    cosmetic sets & lantern flames · pets.json · npcs.json
  core/
    state.js              localStorage store shaped like the Supabase tables (the offline cache in crew play)
    supabaseClient.js     reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY; lazy-loads supabase-js only when set
    crewSync.js           guild create/join, heartbeats, Realtime, shared treasury RPCs, boarding, wrecks, logbook
    weather.js            deterministic wind, roaming storm, volcano cycles, world-event schedule (UTC time + x,z)
    navigation.js         multi-waypoint planner, sail paces, hull wind-angle speeds, Date.now() interpolation
    voyageEngine.js       deck cargo, payouts + Savior's Multiplier, hazards, distress, crew assists, salvage
    shipyard.js           cosmetics, lantern flames, pets, emissary flags
  engine/                 Three.js low-poly ship / island / pet meshes, portraits, sound
  views/world3dView.js    the 3D Deck: helm, cannons, below deck, crow's nest; renders boarded crewmates' ships
  ui/
    chartCanvas.js        parchment Sea Chart: islands, your route, guildmates + SOS rings, floating wrecks
    hud.js                tabs, telemetry drawer, port modal, Crew card, Tavern Logbook, crewmate inspect/board
supabase/
  schema.sql              tables, indexes, row-level security and atomic RPCs (run once in the SQL Editor)
scripts/
  build-world.mjs         regenerates worldMap.json (`npm run world`)
  generate-icons.mjs      renders PWA icons into public/icons (`npm run icons`)
```

## Rules of the sea
- **Sail paces:** Full Billow ≈ 1.5 min/square, Half Sail ≈ 3.5, Reefed ≈ 7.0, scaled by each hull's
  headwind / crosswind / tailwind multiplier (sloops point best upwind; galleons fly downwind).
- **Offline progress:** a voyage is integrated through the wind field at departure; position is then
  interpolated from `Date.now()`, so closing the app doesn't stop the ship. Crewmates' phones use the
  same plan to draw your ship exactly where it is.
- **Loot is physical:** nothing is earned until it's sold at a port. Sales split **70% to the captain, 30% to the guild treasury**.
- **Hazards** are resolved in fixed 30-second UTC windows with hashed rolls, so every crewmate's device
  replays the same outcome: lightning can detonate gunpowder kegs in the storm; the Weeping Chest floods
  the hull, the Wrath Chest starts deck fires, the Sozzled Chest makes the helm wander.
- **Distress:** at 0 hull the ship has a grace window (8 min + 2 per Rescue Beacon level) to Patch & Bail
  (3 planks), or she sinks. Her cargo becomes a **floating wreck** on the chart for 2 hours. Anyone in
  the guild can sail over and harpoon it, and the first harpoon wins.

### Crew play
- **Shared treasury & K-11 hideout:** the guild's 30% cut and every hideout upgrade go through atomic
  database functions, so two crewmates can't double-spend the treasury.
- **Live chart:** guildmates' ships show with names and headings. A ship in distress pulses an amber
  **SOS** ring for the whole grace window.
- **Boarding:** tap a guildmate on the chart (or spot them in the Crow's Nest spyglass), then
  **Board Crewmate's Ship**. There is no time limit, and your own ship holds at anchor. Your stations now work
  their ship: steer, trim sails, plank, bail, cook, fire cannons. Patching a ship in distress rescues her.
- **Savior's Multiplier:** every crewmate who helped on a voyage is stamped on her cargo:
  **+25% / +35% / +50%** sale value for 1 / 2 / 3 helpers, and each helper gets an extra
  **20% Savior's Cut** of the helped items' price minted into their own purse.
- **Tavern Logbook:** a live feed of sales, upgrades, sinkings, rescues, boardings and World Event clears.

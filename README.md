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
    encounters.json       ambush odds, enemy ships, megalodon variants, bosses, shore foes & weapons,
                          landmarks, riddles and the tavern's chiptune shanties
  core/
    state.js              localStorage store shaped like the Supabase tables (the offline cache in crew play)
    supabaseClient.js     reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY; lazy-loads supabase-js only when set
    crewSync.js           guild create/join, heartbeats, Realtime, shared treasury RPCs, boarding, wrecks, logbook
    weather.js            deterministic wind, roaming storm, volcano cycles, world-event schedule (UTC time + x,z)
    navigation.js         multi-waypoint planner, sail paces, hull wind-angle speeds, Date.now() interpolation
    voyageEngine.js       deck cargo, payouts + Savior's Multiplier, hazards, distress, crew assists, salvage
    shipyard.js           cosmetics, lantern flames, pets, emissary flags
  engine/                 Three.js low-poly ship / island / pet meshes, portraits, sound
    combatEngine.js       60-second naval battles (pure logic: bearings, volleys, bites, slams, loot drops)
    sfx.js · shanty.js    procedural sound effects and the epoch-synced chiptune shanty player
  views/world3dView.js    the 3D Deck: helm, cannons, below deck, crow's nest; renders boarded crewmates' ships
  views/combatLayer.js    3D enemies: skeleton ships, the green ghost ship, megalodons, the Cinder Colossus
  views/shoreScene.js     3D landfall scenes: aerial island + dig site, first-person beach / sea-fort
                          fights (articulated skeletons, phantoms, weapon viewmodel), underwater shrine
  ui/
    chartCanvas.js        parchment Sea Chart: islands, your route, guildmates + SOS rings, floating wrecks
    hud.js                tabs, telemetry drawer, port modal, Crew card, Tavern Logbook, crewmate inspect/board
    battleBar.js          the battle overlay (timer, enemy hull, broadsides, bail, keg, harpoon loot)
    shoreRaidView.js      Make Landfall rules + overlay (map-X dig, riddle, 4-weapon fights, shrine dive)
    icons.js              every UI pictogram as inline SVG (brass, bone ivory, tarnished steel); no emoji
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

### Battles at sea
- **Ambushes** are rolled in the same 30-second windows (about 1.6% each at Half Sail). **Reefed** sails
  cut the odds by 60%; **Full Billow** draws 55% more aggro. No ambush in the first 3 minutes of a voyage
  or within 6 minutes of the last one.
- **App open:** the battle starts live and lasts 60 seconds. Win to leave loot floating for 2 minutes;
  harpoon it aboard from the Crow's Nest or the battle bar.
- **App closed or in your pocket:** the enemy holes her unattended and she drops straight into
  **Distress SOS**, with the full grace window for you or a guildmate to patch her. A battle abandoned
  mid-fight counts the same way.
- **Stations:** the **Helm** wheel is a live rudder (turn hard to dodge the Colossus's meteors), Keg Drop
  floats a powder keg off the stern. **Cannons:** Cannonball, Chainshot (dismasts and stops a ship),
  Firebomb (sets her burning), Wraithball (heavy and cursed; counts double on ghost ships). **Below Deck:**
  tap the spouting holes to plank them and swipe up to bail before the flood hits 100%. Cooked food heals the
  hull and gives a short reload or armour buff. **Crow's Nest:** spot weak spots (×2.2 damage), snipe the
  powder keg on an enemy deck, harpoon floating loot.
- **Megalodons** circle, then telegraph a charge for 3 seconds. A cannon hit, or a keg dropped over the
  stern, breaks the bite. Five variants: the Gnawing Maw 35%, Coral Empress 28%, Duskjaw 22%,
  Elder Dread 14.5%, and the **albino Pale Wraith 0.5%**. The albino brings a banner, an orchestral sting,
  a legendary logbook entry, a 2-slot trophy and **+6,000 gold to the guild treasury**.
- **World-event bosses:** dock where the event burns and tap **Engage**. Ghostfire Fort gives skeleton
  sloop waves, the Phantom Armada brings the Sky Lord's ghost fleet, the Ashen Reckoning raises the Cinder
  Colossus, and the Leviathan Stirs is a megalodon. At **L-14** six braziers make the **Lantern Circle**:
  light all six with flames you own or your guildmates carry to summon the Siege of the Broken Crown
  (once per hour).

### Making landfall
At a contract's target, **Search Island** shows **Make Landfall** instead of a plain haul:
**X Marks the Spot** (match the torn north-up sketch to the rotated shore, dig, beat the ambush),
**Riddle** (find the landmark in verse one, dig halfway to the one in verse two),
**Skeleton Captain Bounty / Sea Fort Phantom Raid** (Cutlass lunge and Block, Flintlock, Longsight Rifle,
Blunderbuss knockback) and the **Sunken Shrine dive** (turn coral channels before your breath runs out).
Megalodon contracts start a hunt at sea instead. Winning loads the rewards onto the deck, still worth
nothing until sold.

Landfalls are drawn in flat-shaded low-poly 3D in the island's region palette: the real island seen from
a rotated aerial pass (your own ship at anchor offshore), a close-up dig where the sand mound gives way
to a brass-bound chest, first-person fights on a beach with surf, dunes, palms (basalt and lava cracks in
the Cinder Reach), a campfire and the island's own landmarks, or inside a sea fort's courtyard against
translucent phantoms. Skeletons raise their cutlass or level a pistol before they strike, and shatter
into tumbling bones. The Longsight Rifle aims through a brass spyglass. The shrine dive is an underwater
chamber of mossy pillars, coral arches, light shafts and jellyfish where tapping a totem turns it.

### Sound
All audio is generated in the browser (no files). It starts on your first tap and follows the iPhone
silent switch. The K-11 **Tavern** tab plays three chiptune shanties in sync with any crewmate who
picked the same tune.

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
- **Tavern Logbook:** a live feed of sales, upgrades, sinkings, rescues, boardings, World Event clears,
  battles, landfalls and legendary kills.
- **Alerts:** an ambushed ship's SOS ring shows on every guildmate's chart and in the logbook the moment
  their app syncs. This is not a phone push notification (that would need a server), so open the app to see it.

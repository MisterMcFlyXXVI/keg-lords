// LocalStorage state manager.
// The persisted shape mirrors the Phase 3 Supabase tables one-to-one so the
// storage adapter can be swapped without touching game logic:
//   guilds      <- state.guild
//   captains    <- state.captain        (captains.guild_id -> guilds.id)
//   voyages     <- state.active_voyage  (+ state.voyage_history rows; voyages.captain_id -> captains.id)
//   guild_logs  <- state.guild_logs     (guild_logs.guild_id -> guilds.id)

import world from '../data/worldMap.json';
import shipsData from '../data/ships.json';

const STORAGE_PREFIX = 'keglords.';
export const SCHEMA_VERSION = 2;
const STORAGE_KEY = `${STORAGE_PREFIX}state.v${SCHEMA_VERSION}`;
const MAX_LOGS = 200;
const MAX_HISTORY = 50;

export const TABLES = {
  guilds: 'guild',
  captains: 'captain',
  voyages: 'active_voyage',
  guild_logs: 'guild_logs',
};

export const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'KEG-';
  for (let i = 0; i < 5; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

export function homePort() {
  return world.locations.find((l) => l.type === 'guild_hideout');
}

export function createDefaultState() {
  const now = Date.now();
  const guildId = uid('guild');
  const captainId = uid('cap');
  const home = homePort();
  return {
    schema_version: SCHEMA_VERSION,
    // ---- table: guilds ----
    guild: {
      id: guildId,
      name: 'Keg Lords',
      invite_code: inviteCode(),
      home_outpost_id: home.id,
      treasury_gold: 0,
      hideout_upgrades: { tavern: 1, drydock: 1, beacon: 1, armory: 1, menagerie: 0 },
      created_at: now,
    },
    // ---- table: captains ----
    captain: {
      id: captainId,
      guild_id: guildId,
      name: 'Captain',
      gold: 500,
      reputation: {
        coin_keepers: 0,
        skullbound_order: 0,
        tradewind_company: 0,
        anglers_lodge: 0,
        black_tide: 0,
        fabled_compass: 0,
      },
      active_ship_type: 'sloop',
      ship_name: 'The Leaky Tankard',
      ship_upgrades: { hull_plating: 0, sail_trim: 0, keg_lockers: 0 },
      ship_cosmetics: {
        hull: shipsData.cosmetics.hull[0],
        deck_fittings: shipsData.cosmetics.deck_fittings[0],
        sails: shipsData.cosmetics.sails[0],
        figurehead: shipsData.cosmetics.figurehead[0],
      },
      lantern_flame: shipsData.lantern_flames[0],
      emissary_flag: null,
      pet: 'None',
      weapons: ['Cutlass', 'Flintlock Pistol'],
      food_buff: 'none',
      active_contracts: [],
      position: { x: home.x, z: home.z },
      docked_at: home.id,
      at_location: home.id, // any location the ship is moored at (port or island)
      created_at: now,
      updated_at: now,
    },
    // ---- table: voyages (the captain's current row) ----
    active_voyage: {
      id: null,
      captain_id: captainId,
      status: 'docked', // docked | anchored | sailing | distressed
      ship_type: 'sloop',
      waypoints: [], // [{ x, z, location_id|null }]
      sail_pace: 'full_billow',
      departed_at: null,
      eta_at: null,
      timeline: [], // precomputed segments (see navigation.buildTimeline)
      processed_index: 0,
      hull_hp: shipsData.ships.sloop.hull_hp,
      loot_on_board: [], // [{ uid, item_id, name, kind, faction, value, slots, contract_id }]
      kegs_on_board: 0,
      assisted_by: [],
      distress_state: null, // { started_at, grace_until, cause }
      events: [], // per-voyage log shown in the telemetry drawer
    },
    voyage_history: [],
    // ---- table: guild_logs ----
    guild_logs: [{ id: uid('log'), guild_id: guildId, at: now, kind: 'founded', text: 'The Keg Lords raised their colours at Kegholm.' }],
  };
}

// ---------------- store ----------------
let state = null;
const listeners = new Set();

function migrate(raw) {
  if (!raw || raw.schema_version !== SCHEMA_VERSION) return createDefaultState();
  // stale references to locations that no longer exist -> start fresh
  const known = new Set(world.locations.map((l) => l.id));
  if (!known.has(raw.guild?.home_outpost_id) || (raw.captain?.at_location && !known.has(raw.captain.at_location))) return createDefaultState();
  // shallow-fill any new keys added since the save was written
  const def = createDefaultState();
  for (const key of ['guild', 'captain', 'active_voyage']) raw[key] = { ...def[key], ...raw[key] };
  raw.captain.reputation = { ...def.captain.reputation, ...raw.captain.reputation };
  raw.guild.hideout_upgrades = { ...def.guild.hideout_upgrades, ...raw.guild.hideout_upgrades };
  raw.voyage_history ??= [];
  raw.guild_logs ??= [];
  return raw;
}

/** Drop saves from older schema versions so the app starts clean at the home hideout. */
function purgeStaleSaves() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith(STORAGE_PREFIX) && k !== STORAGE_KEY) localStorage.removeItem(k);
  }
}

export function loadState() {
  try {
    purgeStaleSaves();
    const txt = localStorage.getItem(STORAGE_KEY);
    state = migrate(txt ? JSON.parse(txt) : null);
  } catch {
    state = createDefaultState();
  }
  return state;
}

export function saveState() {
  if (!state) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('[state] save failed', e);
  }
}

export function getState() {
  return state ?? loadState();
}

/** Mutate state through a function, then persist and notify. */
export function update(mutator) {
  const s = getState();
  const result = mutator(s);
  s.captain.updated_at = Date.now();
  if (s.guild_logs.length > MAX_LOGS) s.guild_logs.splice(0, s.guild_logs.length - MAX_LOGS);
  if (s.voyage_history.length > MAX_HISTORY) s.voyage_history.splice(0, s.voyage_history.length - MAX_HISTORY);
  saveState();
  listeners.forEach((fn) => fn(s));
  return result;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetState() {
  state = createDefaultState();
  saveState();
  listeners.forEach((fn) => fn(state));
  return state;
}

export function addGuildLog(s, kind, text, at = Date.now()) {
  s.guild_logs.push({ id: uid('log'), guild_id: s.guild.id, at, kind, text, captain_name: s.captain.name });
}

/** Rows as they will be upserted to Supabase in Phase 3. */
export function toSupabaseRows(s = getState()) {
  return {
    guilds: [s.guild],
    captains: [s.captain],
    voyages: [s.active_voyage, ...s.voyage_history].filter((v) => v.id),
    guild_logs: s.guild_logs,
  };
}

// persist when Safari backgrounds the page
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveState());
  window.addEventListener('pagehide', saveState);
}

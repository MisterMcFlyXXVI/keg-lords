// LocalStorage state manager. The persisted shape mirrors the future Supabase tables 1:1:
//
//   guilds      (id, name, home_outpost_id, treasury_gold, hideout_upgrades jsonb, created_at)
//   captains    (id, guild_id, name, gold, reputation jsonb, active_ship_type, ship_name,
//                ship_cosmetics jsonb, lantern_flame, emissary_flag, pet, weapons jsonb,
//                food_buff jsonb, docked_at, position jsonb, active_voyage_id, updated_at)
//   voyages     (id, guild_id, captain_id, ship_type, status, ..., cargo jsonb, created_at)
//   guild_logs  (id, guild_id, captain_id, kind, message, gold_delta, created_at)
//
// Phase 3 swaps the `persist()`/`load()` pair for Supabase upserts + realtime subscriptions;
// everything else keeps calling the same getters and `update()`.

import worldMap from '../data/worldMap.json';
import contractsData from '../data/contracts.json';
import cosmeticsData from '../data/shipCosmetics.json';
import shipsData from '../data/ships.json';

const STORAGE_KEY = 'keglords.v1';
const SCHEMA_VERSION = 1;

export const uid = (prefix = '') =>
  prefix + (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

function homeDock() {
  const home = worldMap.locations.find((l) => l.id === worldMap.home_outpost_id);
  const dock = home.blueprint.features.find((f) => f.type === 'dock');
  if (!dock) return { x: home.x, z: home.z, heading: Math.PI };
  // moored just off the jetty, bow pointing out to sea
  return { x: home.x + dock.dx + Math.sin(dock.heading) * 60, z: home.z + dock.dz - Math.cos(dock.heading) * 60, heading: dock.heading };
}

function seedState() {
  const now = new Date().toISOString();
  const guildId = uid('g_');
  const captainId = uid('c_');
  return {
    schema_version: SCHEMA_VERSION,
    session: { guild_id: guildId, captain_id: captainId },
    guilds: {
      [guildId]: {
        id: guildId,
        name: worldMap.meta.guild_name,
        home_outpost_id: worldMap.home_outpost_id, // "guild_arena_k11"
        treasury_gold: 0,
        hideout_upgrades: { tavern: 1, drydock: 1, beacon: 1, armory: 1, menagerie: 0 },
        created_at: now,
      },
    },
    captains: {
      [captainId]: {
        id: captainId,
        guild_id: guildId,
        name: 'Captain',
        gold: 500,
        reputation: Object.fromEntries(Object.keys(contractsData.trading_companies).map((k) => [k, 0])),
        active_ship_type: 'sloop',
        ship_name: 'Unnamed Sloop',
        ship_cosmetics: { hull: 'deckhand', deck_fittings: 'deckhand', sails: 'deckhand', figurehead: 'deckhand' },
        lantern_flame: 'amber',
        emissary_flag: null,
        pet: null,
        weapons: { primary: 'cutlass', secondary: 'flintlock' },
        food_buff: null,
        docked_at: worldMap.home_outpost_id,
        position: homeDock(),
        hull_hp: null, // null = full hull for the active ship
        deck_cargo: [], // physical items on deck — worth nothing until sold at port
        supplies: { planks: 10, bananas: 6 },
        active_contracts: [],
        active_voyage_id: null,
        updated_at: now,
      },
    },
    voyages: {},
    guild_logs: [],
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.schema_version === SCHEMA_VERSION) return migrate(parsed);
      // An older save can miss tables and fields the current code needs. Drop it and reseed.
      console.warn(`[state] save schema ${parsed.schema_version} != ${SCHEMA_VERSION}, starting fresh`);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (e) {
    console.warn('[state] failed to load, starting fresh', e);
  }
  const fresh = migrate(seedState());
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
  return fresh;
}

/**
 * Fill in fields added after a save was created (Phase 2: cosmetics, pets, ammo, galley).
 * Mirrors what a Supabase column default / migration would do.
 */
function migrate(st) {
  const starterSets = cosmeticsData.sets.filter((x) => x.starter).map((x) => x.id);
  const setIds = new Set(cosmeticsData.sets.map((x) => x.id));
  const ammoStart = Object.fromEntries(Object.entries(shipsData.ammo).map(([k, a]) => [k, a.start]));
  for (const c of Object.values(st.captains)) {
    c.unlocked_cosmetics ??= [...starterSets];
    c.unlocked_flames ??= cosmeticsData.lantern_flames.filter((f) => f.starter).map((f) => f.id);
    c.unlocked_pets ??= [];
    c.ship_cosmetics ??= {};
    for (const slot of cosmeticsData.slots) if (!setIds.has(c.ship_cosmetics[slot])) c.ship_cosmetics[slot] = starterSets[0];
    if (c.pet != null && typeof c.pet !== 'string') c.pet = null; // pet = variant id
    c.supplies ??= {};
    c.supplies.ammo ??= ammoStart;
    delete c.supplies.cannonballs;
    c.supplies.pantry ??= { ...shipsData.galley.pantry_start };
    c.food_buff ??= null;
    c.station ??= 'helm';
  }
  for (const g of Object.values(st.guilds)) g.hideout_upgrades ??= { tavern: 1, drydock: 1, beacon: 1, armory: 1, menagerie: 0 };
  return st;
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('[state] persist failed', e);
  }
}

// ───────────── getters (mirror Supabase row reads) ─────────────

export const getState = () => state;
export const getGuild = () => state.guilds[state.session.guild_id];
export const getCaptain = () => state.captains[state.session.captain_id];
export function getActiveVoyage() {
  const id = getCaptain().active_voyage_id;
  return id ? state.voyages[id] || null : null;
}
export const getGuildLogs = (limit = 50) => state.guild_logs.slice(-limit).reverse();

/** Convenience view shaped like the Phase-1 spec: { guild, captain, active_voyage }. */
export function snapshot() {
  return { guild: getGuild(), captain: getCaptain(), active_voyage: getActiveVoyage() };
}

// ───────────── writes ─────────────

/**
 * Mutate state inside `fn(draft)`; the result is persisted and broadcast.
 * Keep mutations row-shaped so they map onto Supabase upserts later.
 */
export function update(fn, reason = 'update') {
  fn(state);
  getCaptain().updated_at = new Date().toISOString();
  persist();
  for (const l of listeners) l(state, reason);
}

export function upsertVoyage(voyage) {
  update((s) => {
    s.voyages[voyage.id] = voyage;
  }, 'voyage');
}

export function insertLog({ kind, message, gold_delta = 0 }) {
  const row = {
    id: uid('log_'),
    guild_id: state.session.guild_id,
    captain_id: state.session.captain_id,
    kind,
    message,
    gold_delta,
    created_at: new Date().toISOString(),
  };
  update((s) => {
    s.guild_logs.push(row);
    if (s.guild_logs.length > 500) s.guild_logs.splice(0, s.guild_logs.length - 500);
  }, 'log');
  return row;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Dev helper: wipe and reseed. */
export function resetState() {
  localStorage.removeItem(STORAGE_KEY);
  state = load();
  for (const l of listeners) l(state, 'reset');
}

// Keep tabs in sync if the PWA is open twice.
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY && e.newValue) {
    state = JSON.parse(e.newValue);
    for (const l of listeners) l(state, 'storage');
  }
});

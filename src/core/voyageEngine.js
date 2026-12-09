// Voyage engine: physical deck cargo, hazards at sea, distress & sinking, and selling at port.
//
// Rules of the sea:
//  • Loot is physical. It sits in deck slots and is worth ZERO gold until sold at a tradeable port.
//  • A sale splits 70% to the selling captain and 30% to the guild treasury.
//  • Hazards are checked in fixed 30-second windows aligned to the UTC epoch and decided by
//    hashes of (voyage, item, window). Replaying an offline gap always gives the same outcome,
//    which keeps the result identical on every crewmate's phone in Phase 3.

import worldMap from '../data/worldMap.json';
import contractsData from '../data/contracts.json';
import {
  getState, getGuild, getCaptain, getActiveVoyage, update, upsertVoyage, insertLog, uid,
} from './state.js';
import {
  SHIPS, SAIL_PACES, planRoute, positionOnPlan, remainingWaypoints, getLocation, dockPoint,
} from './navigation.js';
import { getStorm, stormIntensityAt, eruptionHazardAt, getVolcanoState, getWorldEvents } from './weather.js';
import { hashString, hash01, hashInts, mulberry32, clamp, CELL } from './mathUtil.js';
import petsData from '../data/pets.json';
import shipsData from '../data/ships.json';

/** Find a pet variant (and its species/breed) by variant id. */
export function findPet(variantId) {
  if (!variantId) return null;
  for (const [speciesId, sp] of Object.entries(petsData.species))
    for (const [breedId, br] of Object.entries(sp.breeds))
      for (const v of br.variants) if (v.id === variantId) return { ...v, species: speciesId, breed: breedId, breedName: br.name, speciesName: sp.name, perk: sp.perk };
  return null;
}
export const petPerk = (captain) => findPet(captain?.pet)?.perk || null;

const CHECK_MS = 30_000;
const MAX_EVENTS = 40;
const BASE_SUPPLIES = { planks: 10, bananas: 6 };
const PATCH_PLANKS = 3;
const MAX_ACTIVE_CONTRACTS = 3;

export const COMPANIES = contractsData.trading_companies;
export const HIDEOUT_UPGRADES = contractsData.hideout_upgrades;
export const ITEM_DEFS = { ...contractsData.loot, ...contractsData.kegs, ...contractsData.cursed_chests };

// ───────────────────────────── Ship & cargo helpers ─────────────────────────────

export const shipSpec = (captain = getCaptain()) => SHIPS[captain.active_ship_type] || SHIPS.sloop;

export function maxHull(captain = getCaptain()) {
  const drydock = getGuild().hideout_upgrades.drydock || 1;
  return Math.round(shipSpec(captain).hull_hp * (1 + 0.05 * (drydock - 1)));
}
export const currentHull = (captain = getCaptain()) => (captain.hull_hp == null ? maxHull(captain) : captain.hull_hp);

export const cargoSlotsUsed = (cargo) => cargo.reduce((n, it) => n + (it.slots || 1), 0);
export const cargoCapacity = (captain = getCaptain()) => shipSpec(captain).cargo_slots;
export const cargoFree = (captain = getCaptain()) => cargoCapacity(captain) - cargoSlotsUsed(captain.deck_cargo);

/** Grace window before a distressed ship sinks: 8 min + 2 min per beacon level. */
export const graceWindowMs = () => (8 + 2 * (getGuild().hideout_upgrades.beacon || 0)) * 60_000;

export function makeItem(defId, rnd = Math.random) {
  const def = ITEM_DEFS[defId];
  if (!def) throw new Error(`Unknown item ${defId}`);
  const [lo, hi] = def.value;
  return {
    uid: uid('it_'),
    def_id: defId,
    name: def.name,
    category: def.category,
    company: def.company,
    slots: def.slots || 1,
    value: Math.round((lo + (hi - lo) * rnd()) / 5) * 5,
    explosive: !!def.explosive,
    curse: def.curse || null,
    picked_at: Date.now(),
  };
}

/** Speed / hull modifiers from what's on deck (cursed chests), the ship's pet and the food buff. */
export function cargoModifiers(cargo, captain = getCaptain(), t = Date.now()) {
  const mods = { speedMultiplier: 1, hullDrainPerMin: 0, hullRegenPerMin: 0, wobbleDeg: 0, wrath: [], kegs: [] };
  const buff = captain?.food_buff;
  if (buff && buff.expires_at > t) {
    mods.speedMultiplier *= buff.speed_multiplier || 1;
    mods.hullRegenPerMin += buff.hull_regen_per_min || 0;
  }
  const perk = petPerk(captain);
  for (const it of cargo) {
    const def = ITEM_DEFS[it.def_id];
    if (it.explosive) mods.kegs.push(it);
    if (!def?.effect) continue;
    if (def.effect.speed_multiplier) mods.speedMultiplier *= def.effect.speed_multiplier;
    if (def.effect.hull_drain_per_min) mods.hullDrainPerMin += def.effect.hull_drain_per_min;
    if (def.effect.helm_wobble_deg) mods.wobbleDeg += def.effect.helm_wobble_deg;
    if (def.curse === 'rage') mods.wrath.push(it);
  }
  if (perk?.type === 'hull_drain_reduction') mods.hullDrainPerMin *= 1 - perk.value;
  return mods;
}

/** Add items to the deck; returns the def ids that didn't fit. */
export function loadCargo(defIds) {
  const leftover = [];
  update((s) => {
    const c = s.captains[s.session.captain_id];
    const cap = SHIPS[c.active_ship_type].cargo_slots;
    for (const id of defIds) {
      const item = makeItem(id);
      if (cargoSlotsUsed(c.deck_cargo) + item.slots <= cap) c.deck_cargo.push(item);
      else leftover.push(id);
    }
  }, 'cargo');
  return leftover;
}

export function jettison(itemUid) {
  const c = getCaptain();
  const item = c.deck_cargo.find((i) => i.uid === itemUid);
  if (!item) return;
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.deck_cargo = cc.deck_cargo.filter((i) => i.uid !== itemUid);
  }, 'cargo');
  insertLog({ kind: 'jettison', message: `${c.name} threw ${item.name} overboard.` });
}

// ───────────────────────────── Voyages ─────────────────────────────

function currentPosition() {
  const v = getActiveVoyage();
  if (v) return voyagePosition(v);
  return { ...getCaptain().position };
}

export function voyagePosition(v, t = Date.now()) {
  if (v.status === 'distressed' && v.frozen) return { ...v.frozen, travelled: v.frozen.travelled, progress: v.frozen.progress };
  return positionOnPlan(v.plan, t);
}

/**
 * Set sail along a list of waypoints [{x,z,location_id?}]. If the last waypoint has a
 * location_id, the ship docks there on arrival.
 */
export function startVoyage({ waypoints, pace = 'half_sail' }) {
  if (!waypoints?.length) throw new Error('No waypoints');
  if (getActiveVoyage()) throw new Error('Already under way');
  const c = getCaptain();
  const now = Date.now();
  const start = { x: c.position.x, z: c.position.z };
  const mods = cargoModifiers(c.deck_cargo);
  const plan = planRoute({ start, waypoints, shipType: c.active_ship_type, pace, departAt: now, modifiers: mods });
  const last = waypoints[waypoints.length - 1];
  const voyage = {
    id: uid('v_'),
    guild_id: c.guild_id,
    captain_id: c.id,
    ship_type: c.active_ship_type,
    ship_name: c.ship_name,
    status: 'sailing',
    pace,
    origin_id: c.docked_at,
    destination_id: last.location_id || null,
    route: [start, ...waypoints],
    waypoints,
    plan,
    distance_offset: 0,
    total_distance: plan.distance,
    last_tick_at: now,
    distressed_at: null,
    grace_until: null,
    frozen: null,
    events: [],
    manifest: c.deck_cargo.map((i) => ({ def_id: i.def_id, value: i.value })),
    storm_peak: 0,
    created_at: new Date(now).toISOString(),
    completed_at: null,
  };
  upsertVoyage(voyage);
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.active_voyage_id = voyage.id;
    cc.docked_at = null;
  }, 'depart');
  const dest = voyage.destination_id ? getLocation(voyage.destination_id) : null;
  insertLog({ kind: 'depart', message: `${c.ship_name} set sail${dest ? ` for ${dest.name} (${dest.grid})` : ''}.` });
  return voyage;
}

/** Change sail pace mid-voyage: re-plan the remaining route from the current position. */
export function setPace(pace) {
  const v = getActiveVoyage();
  if (!v || !SAIL_PACES[pace]) return;
  if (v.status !== 'sailing') {
    upsertVoyage({ ...v, pace });
    return;
  }
  const now = Date.now();
  const pos = positionOnPlan(v.plan, now);
  if (pos.arrived) return;
  replanFrom(v, pos, now, { pace });
}

function replanFrom(v, pos, now, patch = {}) {
  const c = getCaptain();
  const waypoints = remainingWaypoints(v.waypoints, pos.leg);
  const pace = patch.pace || v.pace;
  const plan = planRoute({
    start: { x: pos.x, z: pos.z }, waypoints, shipType: v.ship_type, pace, departAt: now,
    modifiers: cargoModifiers(c.deck_cargo),
  });
  upsertVoyage({
    ...v, ...patch, pace, waypoints, plan,
    distance_offset: v.distance_offset + pos.travelled,
    last_tick_at: now,
  });
}

/** Stop where you are and drop anchor (ends the voyage at sea). */
export function dropAnchor() {
  const v = getActiveVoyage();
  if (!v || v.status !== 'sailing') return;
  const pos = positionOnPlan(v.plan, Date.now());
  finishVoyage(v, pos, 'anchored');
}

function pushEvent(v, kind, message, t) {
  v.events.push({ t, kind, message });
  if (v.events.length > MAX_EVENTS) v.events.splice(0, v.events.length - MAX_EVENTS);
}

/**
 * Advance the active voyage to `now`: run hazard windows, handle distress/sinking and arrival.
 * Safe to call as often as you like (HUD calls it every second, and on app resume).
 */
export function tick(now = Date.now()) {
  let v = getActiveVoyage();
  if (!v) return null;
  v = structuredClone(v);
  const captain = getCaptain();
  let hull = currentHull(captain);
  let cargo = captain.deck_cargo.map((i) => ({ ...i }));
  const voySeed = hashString(v.id);
  const pace = SAIL_PACES[v.pace];
  const log = [];

  if (v.status === 'distressed') {
    if (now >= v.grace_until) return sink(v, v.grace_until);
    return v;
  }
  if (v.status !== 'sailing') return v;

  const end = Math.min(now, v.plan.eta);
  let w = Math.floor(v.last_tick_at / CHECK_MS) + 1;
  const wEnd = Math.floor(end / CHECK_MS);
  let distressedAt = null;
  // Nothing to resolve yet: no new hazard window and not arrived. Avoid rewriting storage every second.
  if (w > wEnd && now < v.plan.eta) return getActiveVoyage();

  for (; w <= wEnd; w++) {
    const tw = w * CHECK_MS;
    const pos = positionOnPlan(v.plan, tw);
    const storm = getStorm(tw);
    const s = stormIntensityAt(pos.x, pos.z, tw, storm);
    v.storm_peak = Math.max(v.storm_peak || 0, s);
    const mods = cargoModifiers(cargo, captain, tw);

    // Storm: hull wear and lightning on gunpowder kegs.
    if (s > 0) {
      hull -= 8 * s * pace.storm_hull_risk;
      for (const keg of mods.kegs) {
        const def = ITEM_DEFS[keg.def_id];
        const p = def.lightning_strike_chance_per_check * s * (0.4 + 0.6 * pace.storm_hull_risk);
        if (hash01(voySeed, hashString(keg.uid), w) < p) {
          cargo = cargo.filter((i) => i.uid !== keg.uid);
          hull -= def.blast_damage;
          pushEvent(v, 'lightning', `Lightning struck the deck — a ${def.name} exploded!`, tw);
          log.push({ kind: 'lightning', message: `${v.ship_name} lost a ${def.name} to lightning.` });
        }
      }
    }
    // Volcanic eruptions rain hot rock.
    const hz = eruptionHazardAt(pos.x, pos.z, tw);
    if (hz > 0) {
      hull -= 40 * hz;
      if (hash01(voySeed, w, 77) < 0.2 * hz) pushEvent(v, 'eruption', 'Volcanic bombs splash around the hull!', tw);
    }
    // Curse of Sorrows: the hull slowly floods. Hearty food slowly mends it.
    if (mods.hullDrainPerMin) hull -= mods.hullDrainPerMin * (CHECK_MS / 60_000);
    if (mods.hullRegenPerMin) hull = Math.min(maxHull(captain), hull + mods.hullRegenPerMin * (CHECK_MS / 60_000));
    // Curse of Rage: deck fires, which may set off powder.
    for (const chest of mods.wrath) {
      const eff = ITEM_DEFS[chest.def_id].effect;
      if (hash01(voySeed, hashString(chest.uid), w, 3) < eff.fire_chance_per_check) {
        hull -= eff.fire_damage;
        pushEvent(v, 'fire', `The ${chest.name} flared up — fire on deck!`, tw);
        const kegs = cargo.filter((i) => i.explosive);
        if (eff.ignites_kegs && kegs.length && hash01(voySeed, w, 5) < 0.3) {
          const keg = kegs[hashInts(voySeed, w) % kegs.length];
          cargo = cargo.filter((i) => i.uid !== keg.uid);
          hull -= ITEM_DEFS[keg.def_id].blast_damage;
          pushEvent(v, 'explosion', `The fire reached a ${keg.name}. BOOM.`, tw);
        }
      }
    }
    if (hull <= 0) {
      hull = 0;
      distressedAt = tw;
      v.frozen = { x: pos.x, z: pos.z, heading: pos.heading, leg: pos.leg, travelled: pos.travelled, progress: pos.progress };
      break;
    }
  }
  v.last_tick_at = distressedAt ?? end;

  // Persist hull & cargo changes.
  update((st) => {
    const cc = st.captains[st.session.captain_id];
    cc.hull_hp = Math.round(hull);
    cc.deck_cargo = cargo;
  }, 'tick');

  if (distressedAt) {
    v.status = 'distressed';
    v.distressed_at = distressedAt;
    v.grace_until = distressedAt + graceWindowMs();
    pushEvent(v, 'distress', 'Hull breached! Patch the holes before she goes under.', distressedAt);
    log.push({ kind: 'distress', message: `${v.ship_name} is taking on water and needs help!` });
    upsertVoyage(v);
    log.forEach(insertLog);
    if (now >= v.grace_until) return sink(v, v.grace_until);
    return v;
  }

  upsertVoyage(v);
  log.forEach(insertLog);
  trackBilgeRat('storm', { intensity: v.storm_peak });

  if (now >= v.plan.eta) {
    const last = v.plan.checkpoints[v.plan.checkpoints.length - 1];
    finishVoyage(v, { x: last.x, z: last.z, heading: last.h, travelled: v.plan.distance }, v.destination_id ? 'arrived' : 'anchored', v.plan.eta);
  }
  return getState().voyages[v.id];
}

/**
 * Look ahead along the current plan and report gunpowder kegs that WILL be struck by lightning
 * in the next `lookaheadMs`. Hazards are hash-deterministic, which is what lets a ship's dog bark
 * a warning before it happens (and gives the crew time to drop the keg off the stern).
 */
export function predictKegStrikes(lookaheadMs = 60_000, now = Date.now()) {
  const v = getActiveVoyage();
  if (!v || v.status !== 'sailing') return [];
  const captain = getCaptain();
  const kegs = captain.deck_cargo.filter((i) => i.explosive);
  if (!kegs.length) return [];
  const pace = SAIL_PACES[v.pace];
  const voySeed = hashString(v.id);
  const out = [];
  const w0 = Math.floor(now / CHECK_MS) + 1;
  const w1 = Math.floor(Math.min(now + lookaheadMs, v.plan.eta) / CHECK_MS);
  for (let w = w0; w <= w1; w++) {
    const tw = w * CHECK_MS;
    const pos = positionOnPlan(v.plan, tw);
    const s = stormIntensityAt(pos.x, pos.z, tw);
    if (s <= 0) continue;
    for (const keg of kegs) {
      const def = ITEM_DEFS[keg.def_id];
      const p = def.lightning_strike_chance_per_check * s * (0.4 + 0.6 * pace.storm_hull_risk);
      if (hash01(voySeed, hashString(keg.uid), w) < p) out.push({ keg, at: tw });
    }
  }
  return out;
}

/** Patch the hull during distress (costs planks) and carry on sailing. */
export function patchHull() {
  const v = getActiveVoyage();
  const c = getCaptain();
  if (!v) return { ok: false, reason: 'Not at sea' };
  if ((c.supplies.planks || 0) < PATCH_PLANKS) return { ok: false, reason: `Need ${PATCH_PLANKS} planks` };
  const now = Date.now();
  if (v.status === 'distressed' && now >= v.grace_until) {
    sink(v, v.grace_until);
    return { ok: false, reason: 'Too late — she sank.' };
  }
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.supplies.planks -= PATCH_PLANKS;
    cc.hull_hp = Math.min(maxHull(cc), Math.max(cc.hull_hp ?? 0, 0) + Math.round(maxHull(cc) * 0.35));
  }, 'patch');
  if (v.status === 'distressed') {
    const resumed = { ...v, status: 'sailing', distressed_at: null, grace_until: null };
    pushEvent(resumed, 'patched', 'Holes patched, water bailed. Back under way!', now);
    replanFrom(resumed, v.frozen, now);
    const fresh = getActiveVoyage();
    upsertVoyage({ ...fresh, frozen: null });
    insertLog({ kind: 'patched', message: `${c.name} saved the ${v.ship_name} from sinking.` });
  }
  return { ok: true };
}

function sink(v, t) {
  const c = getCaptain();
  const lost = c.deck_cargo.length;
  const home = getLocation(getGuild().home_outpost_id);
  const dp = dockPoint(home);
  upsertVoyage({ ...v, status: 'sunk', completed_at: new Date(t).toISOString() });
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.deck_cargo = [];
    cc.hull_hp = null;
    cc.active_voyage_id = null;
    cc.docked_at = home.id;
    cc.position = { x: dp.x, z: dp.z, heading: Math.PI };
    for (const [k, n] of Object.entries(BASE_SUPPLIES)) cc.supplies[k] = n;
    cc.supplies.ammo = Object.fromEntries(Object.entries(shipsData.ammo).map(([k, a]) => [k, a.start]));
  }, 'sunk');
  insertLog({ kind: 'sunk', message: `${v.ship_name} sank with ${lost} item${lost === 1 ? '' : 's'} aboard. The crew washed up at ${home.name}.` });
  return getState().voyages[v.id];
}

function finishVoyage(v, pos, status, t = Date.now()) {
  const dest = v.destination_id ? getLocation(v.destination_id) : null;
  const squares = (v.distance_offset + (pos.travelled || 0)) / CELL;
  upsertVoyage({ ...v, status, completed_at: new Date(t).toISOString(), last_tick_at: t });
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.active_voyage_id = null;
    cc.docked_at = status === 'arrived' && dest ? dest.id : null;
    cc.position = { x: pos.x, z: pos.z, heading: pos.heading ?? 0 };
    if (dest?.tradeable) {
      // Shipwright & chandler at port: hull repaired, supplies restocked.
      cc.hull_hp = null;
      for (const [k, n] of Object.entries(BASE_SUPPLIES)) cc.supplies[k] = Math.max(cc.supplies[k] ?? 0, n);
      cc.supplies.ammo ??= {};
      for (const [k, a] of Object.entries(shipsData.ammo)) cc.supplies.ammo[k] = Math.max(cc.supplies.ammo[k] ?? 0, a.start);
    }
  }, status);
  insertLog({
    kind: status,
    message: dest && status === 'arrived'
      ? `${v.ship_name} docked at ${dest.name} (${dest.grid}) after ${squares.toFixed(1)} squares.`
      : `${v.ship_name} dropped anchor at open sea.`,
  });
  if (status === 'arrived' && dest) {
    trackBilgeRat('arrival', { dest, squares, t });
  }
}

/** Telemetry for the HUD drawer. */
export function getVoyageStatus(now = Date.now()) {
  const v = getActiveVoyage();
  const c = getCaptain();
  if (!v) return null;
  const pos = voyagePosition(v, now);
  const total = v.distance_offset + v.plan.distance;
  const done = v.distance_offset + (pos.travelled || 0);
  const mods = cargoModifiers(c.deck_cargo);
  return {
    voyage: v,
    position: pos,
    progress: total ? done / total : 1,
    distance_done: done,
    distance_total: total,
    eta: v.plan.eta,
    remaining_ms: v.status === 'distressed' ? null : Math.max(0, v.plan.eta - now),
    grace_remaining_ms: v.status === 'distressed' ? Math.max(0, v.grace_until - now) : null,
    hull: currentHull(c),
    hull_max: maxHull(c),
    wobble_deg: mods.wobbleDeg,
    events: v.events.slice(-8).reverse(),
  };
}

// ───────────────────────────── Selling ─────────────────────────────

export function portRules(loc) {
  if (!loc?.tradeable) return null;
  return contractsData.port_rules[loc.type] || null;
}

export function reputationLevel(rep) {
  return Math.floor(Math.sqrt((rep || 0) / 10));
}

/** Price every deck item at a port. Unsellable items come back with accepted=false. */
export function quoteSale(portId, captain = getCaptain()) {
  const loc = getLocation(portId);
  const rules = portRules(loc);
  const guild = getGuild();
  return captain.deck_cargo.map((item) => {
    const accepted = !!rules && (rules.buys === 'all' || rules.buys.includes(item.category));
    let mult = 1 + (rules?.bonus || 0);
    if (loc?.type === 'guild_hideout') mult += 0.02 * ((guild.hideout_upgrades.tavern || 1) - 1);
    mult += Math.min(0.2, 0.01 * reputationLevel(captain.reputation[item.company]));
    if (captain.emissary_flag && captain.emissary_flag === item.company) mult += 0.25;
    return { item, accepted, price: accepted ? Math.round(item.value * mult) : 0 };
  });
}

/**
 * Sell deck cargo at the port the captain is docked at. Splits 70/30 personal/guild.
 * @param itemUids optional subset; defaults to everything the port accepts.
 */
export function sellCargo(itemUids = null) {
  const c = getCaptain();
  if (!c.docked_at) return { ok: false, reason: 'You must be docked at a port to sell.' };
  const loc = getLocation(c.docked_at);
  if (!portRules(loc)) return { ok: false, reason: `${loc.name} has no merchants.` };
  const quote = quoteSale(c.docked_at).filter((q) => q.accepted && (!itemUids || itemUids.includes(q.item.uid)));
  if (!quote.length) return { ok: false, reason: 'Nothing here they will buy.' };
  const total = quote.reduce((n, q) => n + q.price, 0);
  const split = contractsData.payout_split;
  const personal = Math.floor(total * split.personal);
  const guildCut = total - personal;
  const sold = new Set(quote.map((q) => q.item.uid));
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    const g = s.guilds[s.session.guild_id];
    cc.gold += personal;
    g.treasury_gold += guildCut;
    for (const q of quote) cc.reputation[q.item.company] = (cc.reputation[q.item.company] || 0) + Math.round(q.price / 50);
    cc.deck_cargo = cc.deck_cargo.filter((i) => !sold.has(i.uid));
  }, 'sale');
  insertLog({
    kind: 'sale',
    message: `${c.name} sold ${quote.length} item${quote.length === 1 ? '' : 's'} at ${loc.name} for ${total} gold (${personal} personal / ${guildCut} to the treasury).`,
    gold_delta: guildCut,
  });
  for (const q of quote) trackBilgeRat('sell', { category: q.item.category });
  return { ok: true, total, personal, guild: guildCut, count: quote.length };
}

// ───────────────────────────── Hideout ─────────────────────────────

export function upgradeCost(key, level) {
  const def = HIDEOUT_UPGRADES[key];
  return def ? Math.round(def.base_cost * Math.pow(def.cost_growth, level)) : Infinity;
}

export function upgradeHideout(key) {
  const g = getGuild();
  const def = HIDEOUT_UPGRADES[key];
  const level = g.hideout_upgrades[key] ?? 0;
  if (!def || level >= def.max_level) return { ok: false, reason: 'Already at max level.' };
  const cost = upgradeCost(key, level);
  if (g.treasury_gold < cost) return { ok: false, reason: `The treasury needs ${cost} gold.` };
  update((s) => {
    const gg = s.guilds[s.session.guild_id];
    gg.treasury_gold -= cost;
    gg.hideout_upgrades[key] = level + 1;
  }, 'upgrade');
  insertLog({ kind: 'upgrade', message: `${def.label} upgraded to level ${level + 1} for ${cost} treasury gold.`, gold_delta: -cost });
  return { ok: true };
}

// ───────────────────────────── Trading-company contracts ─────────────────────────────

const HOUR = 3_600_000;
const LOCS = worldMap.locations;

/** Three offers per port, rotating hourly, identical for every crewmate. */
export function getContractOffers(portId, t = Date.now()) {
  const slot = Math.floor(t / HOUR);
  const rnd = mulberry32(hashInts(hashString(portId), slot));
  const pool = [...contractsData.contracts];
  const offers = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const tpl = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    const targets = LOCS.filter((l) => tpl.target_types.includes(l.type) && l.id !== portId
      && (!tpl.target_regions || tpl.target_regions.includes(l.region)));
    if (!targets.length) continue;
    const target = targets[Math.floor(rnd() * targets.length)];
    offers.push({ offer_id: `${portId}:${slot}:${tpl.id}`, template: tpl, company: COMPANIES[tpl.company], target });
  }
  return offers;
}

export function acceptContract(offer) {
  const c = getCaptain();
  if (c.active_contracts.length >= MAX_ACTIVE_CONTRACTS) return { ok: false, reason: `You can hold ${MAX_ACTIVE_CONTRACTS} contracts at once.` };
  if (c.active_contracts.some((k) => k.offer_id === offer.offer_id)) return { ok: false, reason: 'Already accepted.' };
  const rewards = Object.entries(offer.template.rewards).flatMap(([id, n]) => Array(n).fill(id));
  update((s) => {
    s.captains[s.session.captain_id].active_contracts.push({
      id: uid('k_'), kind: 'company', offer_id: offer.offer_id, contract_id: offer.template.id,
      company: offer.template.company, target_location_id: offer.target.id, remaining_rewards: rewards,
      accepted_at: new Date().toISOString(),
    });
  }, 'contract');
  insertLog({ kind: 'contract', message: `${c.name} took "${offer.template.title}" — bound for ${offer.target.name} (${offer.target.grid}).` });
  return { ok: true };
}

/** Contracts whose target is where the captain is docked. */
export const contractsHere = (c = getCaptain()) =>
  c.active_contracts.filter((k) => k.kind === 'company' && k.target_location_id === c.docked_at);

/** Search the island you're docked at and haul contract loot onto the deck. */
export function collectContractLoot() {
  const c = getCaptain();
  const here = contractsHere(c);
  if (!here.length) return { ok: false, reason: 'No contract leads here.' };
  let loaded = 0;
  const finished = [];
  for (const k of here) {
    const leftover = loadCargo(k.remaining_rewards);
    loaded += k.remaining_rewards.length - leftover.length;
    update((s) => {
      const cc = s.captains[s.session.captain_id];
      const kk = cc.active_contracts.find((x) => x.id === k.id);
      kk.remaining_rewards = leftover;
      if (!leftover.length) cc.active_contracts = cc.active_contracts.filter((x) => x.id !== k.id);
    }, 'contract');
    if (!leftover.length) finished.push(k);
  }
  const loc = getLocation(c.docked_at);
  if (loaded) insertLog({ kind: 'loot', message: `${c.name} hauled ${loaded} item${loaded === 1 ? '' : 's'} aboard at ${loc.name}. Worth nothing until sold!` });
  return { ok: true, loaded, deckFull: here.some((k) => getCaptain().active_contracts.find((x) => x.id === k.id)) };
}

export function abandonContract(id) {
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.active_contracts = cc.active_contracts.filter((k) => k.id !== id);
  }, 'contract');
}

// ───────────────────────────── Bilge Rat board ─────────────────────────────

export function getBilgeRatOffers(t = Date.now()) {
  const br = contractsData.bilge_rat_contracts;
  const slot = Math.floor(t / (br.rotation_hours * HOUR));
  const rnd = mulberry32(hashInts(0xb1c0, slot));
  const pool = [...br.pool];
  const out = [];
  for (let i = 0; i < br.offers_per_rotation && pool.length; i++) {
    const tpl = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    out.push({ offer_id: `br:${slot}:${tpl.id}`, template: tpl, expires_at: (slot + 1) * br.rotation_hours * HOUR });
  }
  return out;
}

export function acceptBilgeRat(offer) {
  const c = getCaptain();
  if (c.active_contracts.some((k) => k.offer_id === offer.offer_id)) return { ok: false, reason: 'Already accepted.' };
  update((s) => {
    s.captains[s.session.captain_id].active_contracts.push({
      id: uid('k_'), kind: 'bilge_rat', offer_id: offer.offer_id, contract_id: offer.template.id,
      goal: offer.template.goal, progress: 0, expires_at: offer.expires_at, accepted_at: new Date().toISOString(),
    });
  }, 'contract');
  return { ok: true };
}

function completeBilgeRat(k) {
  const tpl = contractsData.bilge_rat_contracts.pool.find((p) => p.id === k.contract_id);
  const c = getCaptain();
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.gold += tpl.reward_gold;
    cc.active_contracts = cc.active_contracts.filter((x) => x.id !== k.id);
  }, 'bilge_rat');
  const items = Object.entries(tpl.reward_items).flatMap(([id, n]) => Array(n).fill(id));
  if (items.length) loadCargo(items);
  insertLog({ kind: 'bilge_rat', message: `${c.name} completed "${tpl.title}" (+${tpl.reward_gold} gold).`, gold_delta: 0 });
}

function trackBilgeRat(kind, data) {
  const now = Date.now();
  const c = getCaptain();
  for (const k of c.active_contracts.filter((x) => x.kind === 'bilge_rat')) {
    if (now > k.expires_at) { abandonContract(k.id); continue; }
    const g = k.goal;
    let done = false;
    if (kind === 'storm' && g.kind === 'enter_storm') done = data.intensity >= g.min_intensity;
    if (kind === 'sell' && g.kind === 'sell_category' && data.category === g.category) {
      const progress = (k.progress || 0) + 1;
      update((s) => { s.captains[s.session.captain_id].active_contracts.find((x) => x.id === k.id).progress = progress; }, 'contract');
      done = progress >= g.count;
    }
    if (kind === 'arrival') {
      if (g.kind === 'voyage_distance') done = data.squares >= g.squares;
      if (g.kind === 'full_hold_arrival') done = data.dest.tradeable && cargoFree() <= 0;
      if (g.kind === 'dock_while_erupting') done = data.dest.volcanic && getVolcanoState(data.dest, data.t).state === 'erupting';
      if (g.kind === 'dock_at_event') done = getWorldEvents(data.t).active.some((e) => e.location_id === data.dest.id);
    }
    if (done) completeBilgeRat(k);
  }
}

// ───────────────────────────── Ship & crew ─────────────────────────────

/** Swap hulls (only while docked at a tradeable port). Cargo that doesn't fit stays ashore (lost). */
export function changeShip(type) {
  const c = getCaptain();
  const spec = SHIPS[type];
  if (!spec) return { ok: false, reason: 'Unknown ship.' };
  if (getActiveVoyage()) return { ok: false, reason: 'Dock first.' };
  const loc = c.docked_at && getLocation(c.docked_at);
  if (!loc?.tradeable) return { ok: false, reason: 'Visit a port shipwright to swap hulls.' };
  if (cargoSlotsUsed(c.deck_cargo) > spec.cargo_slots) return { ok: false, reason: `Too much cargo for a ${spec.name}. Sell first.` };
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.active_ship_type = type;
    cc.hull_hp = null;
  }, 'ship');
  return { ok: true };
}

export function setCaptainField(field, value) {
  update((s) => { s.captains[s.session.captain_id][field] = value; }, 'captain');
}

/** Dev/test helper used by the Ship & Crew tab's "found on the beach" button. */
export function grantTestCargo() {
  return loadCargo(['gunpowder_keg', 'sailors_strongbox', 'weeping_chest']);
}

export { clamp, currentPosition };

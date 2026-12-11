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
import encounters from '../data/encounters.json';
import * as crewSync from './crewSync.js';
import { clipRoute } from './seaLanes.js';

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
  if (!SAIL_PACES[pace]) throw new Error(`Unknown sail pace: ${pace}`);
  const c = getCaptain();
  const now = Date.now();
  const start = { x: c.position.x, z: c.position.z };
  const mods = cargoModifiers(c.deck_cargo);
  const clipped = clipRoute(start, waypoints);
  const blocked = clipped.blocked;
  if (!clipped.waypoints.length) throw new Error(blocked ? `Rocks and shoals off ${blocked.name} block that heading. Plot a course round them.` : 'No waypoints');
  waypoints = clipped.waypoints;
  const plan = planRoute({ start, waypoints, shipType: c.active_ship_type, pace, departAt: now, modifiers: mods });
  const last = blocked ? { ...waypoints[waypoints.length - 1], location_id: null } : waypoints[waypoints.length - 1];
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
    blocked,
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
  if (blocked) insertLog({ kind: 'depart', message: `Rocks and shoals off ${blocked.name} lie across the course. ${c.ship_name} will hold short of them; plot a way round.` });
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
  const clipped = clipRoute({ x: pos.x, z: pos.z }, remainingWaypoints(v.waypoints, pos.leg));
  const waypoints = clipped.waypoints.length ? clipped.waypoints : remainingWaypoints(v.waypoints, pos.leg);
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

// ───────────────────────────── Encounters ─────────────────────────────

/** Combat engine plugs in here (keeps voyageEngine free of a circular import). */
const combatHooks = {};
export function setCombatHooks(h) { Object.assign(combatHooks, h); }

/** Weighted ambush pick from encounters.json (megalodon variants by their own weights). */
export function pickAmbush(seed) {
  const rnd = mulberry32(seed);
  const W = encounters.ambush.weights;
  const total = Object.values(W).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  const arche = Object.keys(W).find((k) => (r -= W[k]) < 0) || Object.keys(W)[0];
  const variant = arche === 'megalodon' ? pickMegVariant(rnd()) : null;
  const name = variant ? variant.name : (encounters.naval[arche]?.name || encounters.megalodon.name);
  return { arche, variant: variant?.id || null, name };
}
export function pickMegVariant(r01) {
  const vs = encounters.megalodon.variants;
  let r = r01 * vs.reduce((a, v) => a + v.weight, 0);
  return vs.find((v) => (r -= v.weight) < 0) || vs[0];
}

/**
 * Put the ship into Distress SOS: frozen in place with a grace window for guildmates to board
 * and patch her. `cause` (optional) names the enemy that holed her.
 */
export function enterDistress(v, t, cause = null, frozen = null) {
  v = structuredClone(v);
  const pos = frozen || positionOnPlan(v.plan, t);
  v.status = 'distressed';
  v.distressed_at = t;
  v.grace_until = t + graceWindowMs();
  v.frozen = { x: pos.x, z: pos.z, heading: pos.heading, leg: pos.leg, travelled: pos.travelled, progress: pos.progress };
  v.last_tick_at = t;
  v.distress_cause = cause;
  delete v.encounter;
  const enemy = cause?.name;
  const A = encounters.ambush;
  const msg = cause?.offline
    ? A.offline_message.replace('{enemy}', enemy).replace('{ship}', v.ship_name)
    : enemy ? `${enemy} holed the hull! Patch the holes before she goes under.` : 'Hull breached! Patch the holes before she goes under.';
  pushEvent(v, 'distress', msg, t);
  upsertVoyage(v);
  update((s) => { s.captains[s.session.captain_id].hull_hp = 0; }, 'distress');
  insertLog({ kind: 'distress', message: enemy ? `${v.ship_name} was holed by ${enemy} and needs help!` : `${v.ship_name} is taking on water and needs help!` });
  return v;
}

/** Combat damage (cannonballs, bites, slams). Food armor soaks part of it. */
export function applyHullDamage(dmg, cause = null, now = Date.now()) {
  const c = getCaptain();
  const cb = c.food_buff?.combat;
  const armor = cb && cb.expires_at > now ? cb.armor || 0 : 0;
  const real = Math.max(0, Math.round(dmg * (1 - armor)));
  const hull = Math.max(0, currentHull(c) - real);
  update((s) => { s.captains[s.session.captain_id].hull_hp = hull; }, 'combat');
  let distressed = false;
  if (hull <= 0) {
    const v = getActiveVoyage();
    if (v?.status === 'sailing') { enterDistress(v, now, cause); distressed = true; }
  }
  return { dmg: real, armor, hull, distressed };
}

/** Restore hull directly (galley heal). */
export function healHull(frac) {
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.hull_hp = Math.min(maxHull(cc), currentHull(cc) + Math.round(maxHull(cc) * frac));
  }, 'heal');
}

/** Mark a live battle on the voyage so an abandoned fight turns into distress on next launch. */
export function markEncounter(enc) {
  const v = getActiveVoyage();
  if (!v || v.status !== 'sailing') return;
  if (enc) upsertVoyage({ ...v, encounter: enc, last_encounter_at: Date.now() });
  else if (v.encounter) { const { encounter, ...rest } = v; upsertVoyage(rest); }
}

/** World-event bosses (from encounters.json event_id) available at a location right now. */
export function eventBattlesAt(locId, t = Date.now(), c = getCaptain()) {
  return getWorldEvents(t).active
    .filter((e) => e.location_id === locId && !(c.cleared_events || []).includes(e.key))
    .map((e) => ({ event: e, boss: bossForEvent(e.type) }))
    .filter((x) => x.boss);
}
export function bossForEvent(type) {
  for (const [id, b] of Object.entries(encounters.bosses)) if (b.event_id === type) return { id, ...b };
  if (encounters.megalodon.event_id === type) return { id: 'megalodon', ...encounters.megalodon };
  return null;
}
export function markEventCleared(key) {
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.cleared_events = [...(cc.cleared_events || []), key].slice(-30);
  }, 'event_clear');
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

  // A battle that was live when the app closed (no in-memory fight any more) counts as an
  // unattended ambush: the ship drops into the Distress SOS grace window.
  if (v.encounter && !combatHooks.isLive?.()) {
    const enc = v.encounter;
    delete v.encounter;
    upsertVoyage(v);
    enterDistress(v, Math.min(now, enc.ends_at || now), { arche: enc.arche, name: enc.name, offline: true });
    return getActiveVoyage();
  }

  const end = Math.min(now, v.plan.eta);
  let w = Math.floor(v.last_tick_at / CHECK_MS) + 1;
  const wEnd = Math.floor(end / CHECK_MS);
  let distressedAt = null;
  let distressCause = null;
  let liveAmbush = null;
  const A = encounters.ambush;
  const startedAt = Date.parse(v.created_at) || v.plan.departed_at || 0;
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
    // Ambush roll (hash-deterministic): Reefed sails slip past, Full Billow draws aggro.
    if (!liveAmbush && tw >= startedAt + A.grace_after_start_min * 60_000
      && tw - (v.last_encounter_at || 0) >= A.min_gap_min * 60_000
      && hash01(voySeed, w, 0xa3b) < A.chance_per_window * (A.pace_multiplier[v.pace] ?? 1)) {
      const pick = pickAmbush(hashInts(voySeed, w, 0xa3c));
      v.last_encounter_at = tw;
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (combatHooks.start && visible && now - tw < 45_000) {
        liveAmbush = { ...pick, seed: hashInts(voySeed, w), at: tw };
      } else {
        // Unattended: the enemy holes her below the waterline and she settles into distress.
        hull = 0;
        distressCause = { arche: pick.arche, name: pick.name, offline: true };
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
    log.forEach(insertLog);
    enterDistress(v, distressedAt, distressCause, v.frozen);
    const after = getActiveVoyage();
    if (after && now >= after.grace_until) return sink(after, after.grace_until);
    return after;
  }

  upsertVoyage(v);
  log.forEach(insertLog);
  if (liveAmbush) combatHooks.start(liveAmbush);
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
    const resumed = { ...v, status: 'sailing', distressed_at: null, grace_until: null, distress_cause: null };
    pushEvent(resumed, 'patched', 'Holes patched, water bailed. Back under way!', now);
    replanFrom(resumed, v.frozen || positionOnPlan(v.plan, now), now);
    const fresh = getActiveVoyage();
    upsertVoyage({ ...fresh, frozen: null });
    insertLog({ kind: 'patched', message: `${c.name} saved the ${v.ship_name} from sinking.` });
  }
  return { ok: true };
}

function sink(v, t) {
  const c = getCaptain();
  const lost = c.deck_cargo.length;
  // The cargo stays afloat as a wreck for 2 hours: any crewmate (or you) can race back and harpoon it.
  if (lost) {
    const at = v.frozen || positionOnPlan(v.plan, t);
    crewSync.addWreck({ x: at.x, z: at.z, name: c.name, loot: c.deck_cargo.map(({ assisted_by, ...i }) => i) });
  }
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
  insertLog({ kind: 'sunk', message: `${v.ship_name} sank with ${lost} item${lost === 1 ? '' : 's'} aboard${lost ? ', leaving a wreck afloat for 2 hours' : ''}. The crew washed up at ${home.name}.` });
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
    clearWorldEvents(dest, t);
  }
}

/** Reaching a location while its world event burns clears it (once per event per captain). */
const EVENT_SPOILS = ['captains_lockbox', 'bosun_skull', 'sailors_strongbox'];
function clearWorldEvents(dest, t) {
  const c = getCaptain();
  for (const e of getWorldEvents(t).active.filter((ev) => ev.location_id === dest.id)) {
    if ((c.cleared_events || []).includes(e.key)) continue;
    if (bossForEvent(e.type)) continue; // fought, not looted: see eventBattlesAt()
    update((s) => {
      const cc = s.captains[s.session.captain_id];
      cc.cleared_events = [...(cc.cleared_events || []), e.key].slice(-30);
    }, 'event_clear');
    const left = loadCargo(EVENT_SPOILS);
    insertLog({ kind: 'event_clear', message: `${c.name} cleared ${e.name} at ${dest.name} (${dest.grid})! ${EVENT_SPOILS.length - left.length} spoils hauled aboard.` });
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
    const helpers = (item.assisted_by || []).slice(0, 3);
    const savior = SAVIOR_MULT[helpers.length] || 0;
    mult += savior;
    return { item, accepted, price: accepted ? Math.round(item.value * mult) : 0, savior, helpers };
  });
}

/** Savior's Multiplier: additive bonus on cargo a crewmate helped bring home (1 / 2 / 3 helpers). */
export const SAVIOR_MULT = { 0: 0, 1: 0.25, 2: 0.35, 3: 0.5 };
/** Each helper is minted this share of the assisted cargo's final sale value. */
export const SAVIOR_CUT = 0.2;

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
  const cuts = {};
  for (const q of quote) for (const h of q.helpers) cuts[h] = (cuts[h] || 0) + q.price * SAVIOR_CUT;
  const saviors = Object.entries(cuts).map(([captain_id, amount]) => ({ captain_id, amount: Math.round(amount) }));
  const assisted = quote.filter((q) => q.helpers.length).length;
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    const g = s.guilds[s.session.guild_id];
    cc.gold += personal;
    g.treasury_gold += guildCut;
    for (const q of quote) cc.reputation[q.item.company] = (cc.reputation[q.item.company] || 0) + Math.round(q.price / 50);
    cc.deck_cargo = cc.deck_cargo.filter((i) => !sold.has(i.uid));
  }, 'sale');
  const saviorTxt = saviors.length
    ? ` Savior's Multiplier on ${assisted} item${assisted === 1 ? '' : 's'}; ${saviors.map((x) => `${crewSync.crewName(x.captain_id)} +${x.amount}`).join(', ')} Savior's Cut.`
    : '';
  const message = `${c.name} sold ${quote.length} item${quote.length === 1 ? '' : 's'} at ${loc.name} for ${total} gold (${personal} personal / ${guildCut} to the treasury).${saviorTxt}`;
  insertLog({ kind: 'sale', message, gold_delta: guildCut });
  for (const q of quote) trackBilgeRat('sell', { category: q.item.category });
  // Shared treasury: the server adds the guild cut atomically, then we adopt its balance.
  const synced = crewSync.inGuild()
    ? crewSync.recordSale({ total, personal, guildCut, message, saviors }).catch((e) => { queuePendingSale({ total, personal, guildCut, message, saviors }); throw e; })
    : null;
  return { ok: true, total, personal, guild: guildCut, count: quote.length, saviors, synced };
}

/** A legendary kill pays straight into the guild treasury (atomic on the server when online). */
export function depositTreasuryBonus(amount, message) {
  update((s) => { s.guilds[s.session.guild_id].treasury_gold += amount; }, 'treasury_bonus');
  insertLog({ kind: 'legendary', message, gold_delta: amount });
  if (!crewSync.inGuild()) return null;
  const sale = { total: amount, personal: 0, guildCut: amount, message, saviors: [] };
  return crewSync.recordSale(sale).catch(() => queuePendingSale(sale));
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
  if (crewSync.inGuild()) {
    // Atomic on the server: a crewmate may have spent the treasury a moment ago.
    return crewSync.upgradeHideoutRemote(key, level, cost, def.max_level)
      .then(() => ({ ok: true }))
      .catch(async (e) => { await crewSync.resyncGuild().catch(() => {}); return { ok: false, reason: e.message }; });
  }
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

/** Haul one contract's rewards aboard (after a won landfall or a contract hunt at sea). */
export function completeContract(kId, how = 'landfall') {
  const c = getCaptain();
  const k = c.active_contracts.find((x) => x.id === kId);
  if (!k) return { ok: false, reason: 'Contract gone' };
  const leftover = loadCargo(k.remaining_rewards);
  const loaded = k.remaining_rewards.length - leftover.length;
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    const kk = cc.active_contracts.find((x) => x.id === kId);
    if (!kk) return;
    kk.remaining_rewards = leftover;
    if (!leftover.length) cc.active_contracts = cc.active_contracts.filter((x) => x.id !== kId);
  }, 'contract');
  const tpl = contractsData.contracts.find((x) => x.id === k.contract_id);
  const loc = getLocation(k.target_location_id);
  insertLog({ kind: 'landfall', message: `${c.name} ${how === 'hunt' ? 'won the hunt for' : 'made landfall for'} "${tpl?.title || 'a contract'}" at ${loc?.name || 'sea'} and hauled ${loaded} item${loaded === 1 ? '' : 's'} aboard.` });
  return { ok: true, loaded, deckFull: leftover.length > 0 };
}
export const contractTemplate = (k) => contractsData.contracts.find((x) => x.id === k.contract_id);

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

// ───────────────────────────── Helm: steer onto a new bearing ─────────────────────────────

/**
 * Put the helm over: sail ~2.2 squares on `heading`, then resume the remaining plotted waypoints.
 * Works from anchor/dock too (sets sail on that bearing).
 */
export function steerVoyage(heading, pace) {
  const v = getActiveVoyage();
  if (v && v.status !== 'sailing') return { ok: false, reason: 'Sort out the hull before steering!' };
  let rest = [];
  const usePace = pace || v?.pace || 'half_sail';
  if (v) {
    const pos = positionOnPlan(v.plan, Date.now());
    rest = remainingWaypoints(v.waypoints, pos.leg || 1);
    dropAnchor();
  }
  const p = getCaptain().position;
  const ahead = { x: clamp(p.x + Math.sin(heading) * 2200, 200, 25800), z: clamp(p.z - Math.cos(heading) * 2200, 200, 25800) };
  try {
    startVoyage({ waypoints: [ahead, ...rest], pace: usePace });
  } catch (e) { return { ok: false, reason: e.message }; }
  return { ok: true, resumed: rest.length > 0 };
}

// ───────────────────────────── Crewmates aboard: assists & Savior's Cut ─────────────────────────────

/** Stamp a helper onto every item on deck (distinct, max 3) -> Savior's Multiplier at sale. */
function stampHelper(helperId) {
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    for (const it of cc.deck_cargo) {
      const list = it.assisted_by || [];
      if (!list.includes(helperId) && list.length < 3) it.assisted_by = [...list, helperId];
    }
    const v = cc.active_voyage_id && s.voyages[cc.active_voyage_id];
    if (v) { const l = v.assisted_by || []; if (!l.includes(helperId) && l.length < 3) v.assisted_by = [...l, helperId]; }
  }, 'assist');
}

/**
 * Apply a crew_action addressed to me (registered with crewSync). Returns a toast message.
 * The helper paid for planks/fish/shot from their own supplies; here only the effect lands.
 */
function applyCrewAction(a) {
  const who = a.actor_name || 'A crewmate';
  const p = a.payload || {};
  const c = getCaptain();
  if (a.kind === 'savior_cut') {
    const amt = Math.max(0, Math.round(p.amount || 0));
    update((s) => { s.captains[s.session.captain_id].gold += amt; }, 'savior_cut');
    insertLog({ kind: 'savior_cut', message: `Savior's Cut: ${who} sold the cargo you helped bring home. +${amt} gold!`, gold_delta: 0 });
    return `Savior's Cut from ${who}: +${amt} gold!`;
  }
  if (a.actor_captain_id) stampHelper(a.actor_captain_id);
  const v = getActiveVoyage();
  switch (a.kind) {
    case 'steer': {
      const r = steerVoyage(p.heading);
      return r.ok ? `${who} took your helm and swung her round.` : `${who} tried to steer: ${r.reason}`;
    }
    case 'trim':
      if (v && SAIL_PACES[p.pace]) setPace(p.pace);
      return `${who} trimmed your sails to ${SAIL_PACES[p.pace]?.label || p.pace}.`;
    case 'plank': {
      if (v?.status === 'distressed') {
        if (Date.now() >= v.grace_until) { sink(v, v.grace_until); return `${who} arrived too late. She sank.`; }
        update((s) => { const cc = s.captains[s.session.captain_id]; cc.hull_hp = Math.round(maxHull(cc) * 0.35); }, 'rescue');
        const now = Date.now();
        const resumed = { ...v, status: 'sailing', distressed_at: null, grace_until: null, distress_cause: null };
        pushEvent(resumed, 'patched', `${who} came aboard and patched the hull!`, now);
        replanFrom(resumed, v.frozen || positionOnPlan(v.plan, now), now);
        upsertVoyage({ ...getActiveVoyage(), frozen: null });
        insertLog({ kind: 'rescue', message: `${who} rescued ${c.ship_name} from sinking! Savior's Multiplier earned.` });
        return `${who} saved your ship from sinking!`;
      }
      update((s) => { const cc = s.captains[s.session.captain_id]; cc.hull_hp = Math.min(maxHull(cc), currentHull(cc) + Math.round(maxHull(cc) * 0.12)); }, 'assist');
      return `${who} nailed a plank over a breach.`;
    }
    case 'bail':
      update((s) => { const cc = s.captains[s.session.captain_id]; cc.hull_hp = Math.min(maxHull(cc), currentHull(cc) + Math.max(1, Math.round(maxHull(cc) * 0.01))); }, 'assist');
      return `${who} is bailing your bilge.`;
    case 'feed': {
      const f = shipsData.galley.foods[p.food_id];
      if (f) update((s) => { s.captains[s.session.captain_id].food_buff = { id: p.food_id, label: f.buff.label, speed_multiplier: f.buff.speed_multiplier, hull_regen_per_min: f.buff.hull_regen_per_min, expires_at: Date.now() + f.buff.duration_min * 60_000 }; }, 'assist');
      return `${who} cooked ${f?.name || 'a meal'} in your galley. ${f?.buff.label || ''}!`;
    }
    case 'keg_drop': {
      const keg = c.deck_cargo.find((i) => i.explosive);
      if (keg) update((s) => { const cc = s.captains[s.session.captain_id]; cc.deck_cargo = cc.deck_cargo.filter((i) => i.uid !== keg.uid); }, 'keg_drop');
      return keg ? `${who} rolled a ${keg.name} off your stern!` : `${who} looked for powder kegs to dump.`;
    }
    case 'cannon': return `${who} is manning your cannons.`;
    default: return null;
  }
}
crewSync.setActionHandler(applyCrewAction);

/**
 * Row over and board a crewmate's ship, for as long as you like. Your own ship drops anchor and
 * holds safely where she is (no voyage -> no hazards) until you return.
 */
export function boardCrewmate(captainId, name = 'a crewmate') {
  const v = getActiveVoyage();
  if (v?.status === 'distressed') return { ok: false, reason: 'Patch your own hull first!' };
  if (v?.status === 'sailing') dropAnchor();
  crewSync.board(captainId);
  insertLog({ kind: 'board', message: `${getCaptain().name} rowed over and boarded ${name}'s ship.` });
  return { ok: true };
}
export function returnToMyShip() { crewSync.disembark(); return { ok: true }; }

/** Retry a sale whose treasury deposit failed to reach the server (e.g. no signal at port). */
function queuePendingSale(sale) {
  update((s) => { s.session.pending_sales = [...(s.session.pending_sales || []), sale]; }, 'pending-sale');
}
export async function flushPendingSales() {
  const list = getState().session.pending_sales || [];
  if (!list.length || !crewSync.inGuild()) return;
  update((s) => { s.session.pending_sales = []; }, 'pending-sale');
  for (const sale of list) await crewSync.recordSale(sale).catch(() => queuePendingSale(sale));
}

/** Salvage a floating wreck (yours or a crewmate's) onto your own deck. */
export async function salvageWreck(wreck) {
  const free = cargoFree();
  if (free <= 0) return { ok: false, reason: 'Deck is full' };
  const r = await crewSync.claimWreck(wreck);
  if (!r.ok) return r;
  const ids = (r.loot || []).map((i) => i.def_id).filter((id) => ITEM_DEFS[id]);
  const left = loadCargo(ids);
  if (!crewSync.inGuild()) insertLog({ kind: 'salvage', message: `${getCaptain().name} salvaged ${ids.length - left.length} item(s) from ${wreck.dropped_by_name}'s wreck.` });
  return { ok: true, loaded: ids.length - left.length, lost: left.length };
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

export { clamp, currentPosition, encounters as ENCOUNTERS };

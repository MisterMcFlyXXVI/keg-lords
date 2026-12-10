// Ship customisation, pets, emissary flags, Keg Legend progress, and every hands-on shipboard
// action used by the 3D Deck stations: galley cooking, planking & bailing, keg drops, cannon fire,
// harpoon flotsam and crew flares. Display names all come from /src/data.

import cosmeticsData from '../data/shipCosmetics.json';
import petsData from '../data/pets.json';
import shipsData from '../data/ships.json';
import npcsData from '../data/npcs.json';
import contractsData from '../data/contracts.json';
import worldMap from '../data/worldMap.json';
import { getCaptain, getGuild, getActiveVoyage, update, insertLog } from './state.js';
import {
  findPet, reputationLevel, maxHull, currentHull, patchHull, loadCargo, ITEM_DEFS, COMPANIES, petPerk, healHull,
} from './voyageEngine.js';
import { hashInts, hash01, hashString, CELL, GRID, dist, worldToGrid } from './mathUtil.js';
import { allCoastlines, heightAt } from './islandShape.js';

export const COSMETIC_SLOTS = cosmeticsData.slots;
export const SETS = Object.fromEntries(cosmeticsData.sets.map((s) => [s.id, s]));
export const FLAMES = Object.fromEntries(cosmeticsData.lantern_flames.map((f) => [f.id, f]));
export const AMMO = shipsData.ammo;
export const FOODS = shipsData.galley.foods;
const capt = () => getCaptain();

// ───────────────────────────── Keg Legend ─────────────────────────────

const LEGEND_CFG = npcsData.npcs.find((n) => n.legend)?.legend || { companies: [], level_required: 10 };

export function legendProgress(c = capt()) {
  const rows = LEGEND_CFG.companies.map((id) => {
    const level = reputationLevel(c.reputation[id]);
    return { id, name: COMPANIES[id]?.name || id, level, required: LEGEND_CFG.level_required, done: level >= LEGEND_CFG.level_required };
  });
  return { rows, isLegend: rows.length > 0 && rows.every((r) => r.done), required: LEGEND_CFG.level_required };
}

// ───────────────────────────── Requirements ─────────────────────────────

/** @returns {{ok:boolean, reason?:string}} */
export function meetsRequirement(req, c = capt(), g = getGuild()) {
  if (!req) return { ok: true };
  if (req.rep) {
    const lvl = reputationLevel(c.reputation[req.rep.company]);
    if (lvl < req.rep.level) return { ok: false, reason: `${COMPANIES[req.rep.company]?.name} Lv ${req.rep.level}` };
  }
  if (req.hideout && (g.hideout_upgrades[req.hideout.wing] ?? 0) < req.hideout.level)
    return { ok: false, reason: `${contractsData.hideout_upgrades[req.hideout.wing]?.label} Lv ${req.hideout.level}` };
  if (req.legend && !legendProgress(c).isLegend) return { ok: false, reason: contractsData.meta.legend_title };
  if (req.emissary_any && !c.emissary_flag) return { ok: false, reason: 'Fly an emissary flag' };
  return { ok: true };
}

function purchase(price, req, onBuy, what) {
  const c = capt();
  const r = meetsRequirement(req);
  if (!r.ok) return { ok: false, reason: `Requires ${r.reason}` };
  if (c.gold < price) return { ok: false, reason: `Need ${price - c.gold} more gold` };
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.gold -= price;
    onBuy(cc);
  }, 'purchase');
  insertLog({ kind: 'purchase', message: `${c.name} bought ${what} for ${price} gold.` });
  return { ok: true };
}

// ───────────────────────────── Cosmetics ─────────────────────────────

export const isSetOwned = (id, c = capt()) => c.unlocked_cosmetics.includes(id);

export function buyCosmeticSet(id) {
  const set = SETS[id];
  if (!set) return { ok: false, reason: 'Unknown set' };
  if (isSetOwned(id)) return { ok: false, reason: 'Already owned' };
  return purchase(set.price_gold, set.requires, (cc) => cc.unlocked_cosmetics.push(id), `the ${set.name} set`);
}

export function equipCosmetic(slot, setId) {
  if (!COSMETIC_SLOTS.includes(slot) || !SETS[setId]) return { ok: false, reason: 'Unknown cosmetic' };
  if (!isSetOwned(setId)) return { ok: false, reason: 'Not owned yet' };
  update((s) => { s.captains[s.session.captain_id].ship_cosmetics[slot] = setId; }, 'cosmetics');
  return { ok: true };
}

export function equipFullSet(setId) {
  if (!isSetOwned(setId)) return { ok: false, reason: 'Not owned yet' };
  update((s) => { for (const slot of COSMETIC_SLOTS) s.captains[s.session.captain_id].ship_cosmetics[slot] = setId; }, 'cosmetics');
  return { ok: true };
}

export function buyFlame(id) {
  const f = FLAMES[id];
  if (!f) return { ok: false, reason: 'Unknown flame' };
  if (capt().unlocked_flames.includes(id)) return { ok: false, reason: 'Already owned' };
  return purchase(f.price_gold, f.requires, (cc) => cc.unlocked_flames.push(id), `${f.name} lantern flames`);
}
export function equipFlame(id) {
  if (!capt().unlocked_flames.includes(id)) return { ok: false, reason: 'Not owned yet' };
  update((s) => { s.captains[s.session.captain_id].lantern_flame = id; }, 'cosmetics');
  return { ok: true };
}
export const flameColor = (c = capt()) => FLAMES[c.lantern_flame]?.color || '#ffb347';

/** Resolved palettes etc. for the 3D ship builder. */
export function equippedLook(c = capt()) {
  const look = {};
  for (const slot of COSMETIC_SLOTS) look[slot] = SETS[c.ship_cosmetics[slot]] || cosmeticsData.sets[0];
  return look;
}

// ───────────────────────────── Pets ─────────────────────────────

export function allPetVariants() {
  const out = [];
  for (const [speciesId, sp] of Object.entries(petsData.species))
    for (const [breedId, br] of Object.entries(sp.breeds))
      for (const v of br.variants) out.push({ ...v, species: speciesId, breed: breedId, speciesName: sp.name, breedName: br.name, perk: sp.perk });
  return out;
}
export function buyPet(variantId) {
  const v = findPet(variantId);
  if (!v) return { ok: false, reason: 'Unknown pet' };
  if (capt().unlocked_pets.includes(variantId)) return { ok: false, reason: 'Already adopted' };
  return purchase(v.price_gold, v.requires, (cc) => { cc.unlocked_pets.push(variantId); cc.pet ??= variantId; }, `a ${v.name}`);
}
export function equipPet(variantId) {
  if (variantId && !capt().unlocked_pets.includes(variantId)) return { ok: false, reason: 'Not adopted yet' };
  update((s) => { s.captains[s.session.captain_id].pet = variantId || null; }, 'pet');
  return { ok: true };
}
export { findPet, petPerk };

// ───────────────────────────── Emissary flags ─────────────────────────────

export function raiseEmissary(companyId) {
  const c = capt();
  if (companyId && !COMPANIES[companyId]) return { ok: false, reason: 'Unknown company' };
  update((s) => { s.captains[s.session.captain_id].emissary_flag = companyId || null; }, 'emissary');
  insertLog({ kind: 'emissary', message: companyId ? `${c.name} raised the ${COMPANIES[companyId].name} emissary flag.` : `${c.name} lowered the emissary flag.` });
  return { ok: true };
}

// ───────────────────────────── Galley stove ─────────────────────────────

/** 'underdone' | 'cooked' | 'burnt' after `seconds` on the stove. */
export function cookState(foodId, seconds) {
  const f = FOODS[foodId];
  if (!f) return 'underdone';
  if (seconds < f.cook_s) return 'underdone';
  if (seconds < f.burn_s) return 'cooked';
  return 'burnt';
}

/** Take one raw item from the pantry and put it on the stove. */
export function startCooking(foodId) {
  const c = capt();
  if (!FOODS[foodId]) return { ok: false, reason: 'Not food' };
  if (!(c.supplies.pantry[foodId] > 0)) return { ok: false, reason: 'None in the pantry' };
  update((s) => { s.captains[s.session.captain_id].supplies.pantry[foodId] -= 1; }, 'galley');
  return { ok: true };
}

/** Eat what came off the stove. Cooked food grants the food buff. */
export function eatFood(foodId, state) {
  const f = FOODS[foodId];
  const c = capt();
  if (state === 'burnt') return { ok: true, message: `Charcoal. The ${f.name} crunches sadly.` };
  if (state === 'underdone') return { ok: true, message: `Raw ${f.name}! Your stomach lurches.` };
  const perk = petPerk(c);
  const mult = perk?.type === 'cooking_bonus' ? 1 + perk.value : 1;
  const buff = {
    id: foodId, label: f.buff.label, speed_multiplier: f.buff.speed_multiplier, hull_regen_per_min: f.buff.hull_regen_per_min,
    expires_at: Date.now() + f.buff.duration_min * 60_000 * mult,
  };
  // Combat edge: an instant hull heal plus a short reload or armor buff.
  if (f.combat) buff.combat = { ...f.combat, expires_at: Date.now() + f.combat.duration_s * 1000 * mult };
  update((s) => { s.captains[s.session.captain_id].food_buff = buff; }, 'galley');
  if (f.heal) healHull(f.heal);
  const extra = [f.heal ? `+${Math.round(f.heal * 100)}% hull` : '', f.combat ? `${f.combat.label} (${Math.round(f.combat.duration_s * mult)} s)` : ''].filter(Boolean).join(', ');
  return { ok: true, message: `Perfectly cooked ${f.name}! ${f.buff.label} for ${Math.round(f.buff.duration_min * mult)} min${extra ? `; ${extra}` : ''}.`, buff };
}

/** Turn fish caught as deck cargo into pantry food. */
export function stowFishInPantry() {
  const c = capt();
  const fish = c.deck_cargo.filter((i) => FOODS[i.def_id]);
  if (!fish.length) return 0;
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    for (const f of fish) cc.supplies.pantry[f.def_id] = (cc.supplies.pantry[f.def_id] || 0) + 1;
    cc.deck_cargo = cc.deck_cargo.filter((i) => !FOODS[i.def_id]);
  }, 'galley');
  return fish.length;
}

// ───────────────────────────── Bilge: planks & buckets ─────────────────────────────

/** Number of open hull breaches implied by current damage (0–5). */
export function breachCount(c = capt()) {
  const frac = 1 - currentHull(c) / maxHull(c);
  return Math.min(5, Math.ceil(frac * 5 - 0.15));
}

/** Nail a plank over one breach: 1 plank -> +12% hull. While distressed this is the full Patch & Bail. */
export function plankBreach() {
  const c = capt();
  const v = getActiveVoyage();
  if (v?.status === 'distressed') return patchHull();
  if ((c.supplies.planks || 0) < 1) return { ok: false, reason: 'Out of planks' };
  if (currentHull(c) >= maxHull(c)) return { ok: false, reason: 'No holes to patch' };
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.supplies.planks -= 1;
    cc.hull_hp = Math.min(maxHull(cc), currentHull(cc) + Math.round(maxHull(cc) * 0.12));
  }, 'plank');
  return { ok: true };
}

/** One bucket of bilge water over the side: +1% hull, but only once breaches are planked. */
export function bailBucket() {
  const c = capt();
  if (currentHull(c) >= maxHull(c)) return { ok: false, reason: 'Bilge is dry' };
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.hull_hp = Math.min(maxHull(cc), currentHull(cc) + Math.max(1, Math.round(maxHull(cc) * 0.01)));
  }, 'bail');
  return { ok: true };
}

/** Spend from your own supplies (e.g. planks you carry aboard a crewmate's ship). */
export function spendSupply(kind, n = 1) {
  const c = capt();
  if ((c.supplies[kind] || 0) < n) return false;
  update((s) => { s.captains[s.session.captain_id].supplies[kind] -= n; }, 'supplies');
  return true;
}

// ───────────────────────────── Helm: keg drop ─────────────────────────────

export function dropKegOverStern() {
  const c = capt();
  const keg = c.deck_cargo.find((i) => i.explosive);
  if (!keg) return { ok: false, reason: 'No powder kegs aboard' };
  update((s) => {
    const cc = s.captains[s.session.captain_id];
    cc.deck_cargo = cc.deck_cargo.filter((i) => i.uid !== keg.uid);
  }, 'keg_drop');
  insertLog({ kind: 'keg_drop', message: `${c.name} rolled a ${keg.name} off the stern. BOOM.` });
  return { ok: true, keg };
}

// ───────────────────────────── Cannons ─────────────────────────────

export function fireCannon(ammoId) {
  const c = capt();
  if (!AMMO[ammoId]) return { ok: false, reason: 'Unknown shot' };
  if (!(c.supplies.ammo[ammoId] > 0)) return { ok: false, reason: `Out of ${AMMO[ammoId].name}` };
  update((s) => { s.captains[s.session.captain_id].supplies.ammo[ammoId] -= 1; }, 'cannon');
  return { ok: true, ammo: AMMO[ammoId] };
}

// ───────────────────────────── Flotsam & harpoon ─────────────────────────────

const FLOT = contractsData.flotsam;
const FLOT_WEIGHT = FLOT.table.reduce((n, e) => n + e.weight, 0);
const collected = new Set(JSON.parse(sessionStorage.getItem('keglords.flotsam') || '[]'));

/** Deterministic floating loot near (x,z) for the current 10-minute slot. */
export function flotsamNear(x, z, radius = 5500, t = Date.now()) {
  const slot = Math.floor(t / (FLOT.slot_minutes * 60_000));
  const out = [];
  const c0 = Math.max(0, Math.floor((x - radius) / CELL)), c1 = Math.min(GRID - 1, Math.floor((x + radius) / CELL));
  const r0 = Math.max(0, Math.floor((z - radius) / CELL)), r1 = Math.min(GRID - 1, Math.floor((z + radius) / CELL));
  for (let col = c0; col <= c1; col++) for (let row = r0; row <= r1; row++) {
    if (hash01(col, row, slot, 0xf107) > FLOT.chance_per_square) continue;
    const fx = col * CELL + 150 + hash01(col, row, slot, 1) * 700;
    const fz = row * CELL + 150 + hash01(col, row, slot, 2) * 700;
    if (worldMap.locations.some((l) => dist(l.x, l.z, fx, fz) < l.blueprint.radius + 120)) continue;
    const key = `${col}:${row}:${slot}`;
    if (collected.has(key)) continue;
    let roll = hash01(col, row, slot, 3) * FLOT_WEIGHT;
    const entry = FLOT.table.find((e) => (roll -= e.weight) < 0) || FLOT.table[0];
    out.push({ key, x: fx, z: fz, entry, wreck: hash01(col, row, slot, 4) < 0.25, d: dist(x, z, fx, fz) });
  }
  return out.sort((a, b) => a.d - b.d);
}

export function harpoonFlotsam(f) {
  if (collected.has(f.key)) return { ok: false, reason: 'Already hauled in' };
  const e = f.entry;
  if (e.kind === 'loot') {
    const left = loadCargo(Array(e.n).fill(e.id));
    if (left.length) return { ok: false, reason: 'Deck is full' };
  } else {
    update((s) => {
      const cc = s.captains[s.session.captain_id];
      if (e.kind === 'supplies') cc.supplies[e.id] = (cc.supplies[e.id] || 0) + e.n;
      if (e.kind === 'ammo') cc.supplies.ammo[e.id] = Math.min(AMMO[e.id].max, (cc.supplies.ammo[e.id] || 0) + e.n);
      if (e.kind === 'pantry') cc.supplies.pantry[e.id] = (cc.supplies.pantry[e.id] || 0) + e.n;
    }, 'flotsam');
  }
  collected.add(f.key);
  sessionStorage.setItem('keglords.flotsam', JSON.stringify([...collected].slice(-200)));
  return { ok: true, message: `Harpooned: ${e.name}${e.n > 1 ? ` ×${e.n}` : ''}` };
}

// ───────────────────────────── Shoreline wash-ups ─────────────────────────────

const WASH = contractsData.washups;
const WASH_WEIGHT = WASH.table.reduce((n, e) => n + e.weight, 0);
const washTaken = new Set(JSON.parse(localStorage.getItem('keglords.washups') || '[]'));

/**
 * Today's glinting find on an island's beach (deterministic per island per visit window), or null.
 * x/z are island-local offsets on the sand just above the surf line.
 */
export function washupAt(loc, t = Date.now()) {
  if (!loc || !WASH.island_types.includes(loc.type)) return null;
  const slot = Math.floor(t / (WASH.window_hours * 3_600_000));
  const h = hashString(loc.id);
  if (hash01(h, slot, 0x3a5) > WASH.chance) return null;
  const key = `${loc.id}:${slot}`;
  if (washTaken.has(key)) return null;
  let roll = hash01(h, slot, 1) * WASH_WEIGHT;
  const entry = WASH.table.find((e) => (roll -= e.weight) < 0) || WASH.table[0];
  const coast = allCoastlines(loc)[0];
  const [cx, cz] = coast[Math.floor(hash01(h, slot, 2) * coast.length) % coast.length];
  const len = Math.hypot(cx, cz) || 1;
  let x = cx, z = cz;
  for (let k = 4; k < 60; k += 2) { x = cx - (cx / len) * k; z = cz - (cz / len) * k; if (heightAt(loc, x, z) >= 6) break; }
  return { key, entry, kind: entry.kind, x, z, loc };
}

/** Pick up a wash-up on foot: loot to the deck, and a bottle's bonus map points at the next glint. */
export function collectWashup(w, t = Date.now()) {
  if (!w || washTaken.has(w.key)) return { ok: false, reason: 'Already picked up' };
  const left = loadCargo([w.entry.loot]);
  if (left.length) return { ok: false, reason: 'Deck is full' };
  washTaken.add(w.key);
  localStorage.setItem('keglords.washups', JSON.stringify([...washTaken].slice(-300)));
  let message = `Picked up: ${w.entry.name}`;
  if (w.entry.bonus_map) {
    const other = worldMap.locations
      .filter((l) => l.id !== w.loc.id && washupAt(l, t))
      .sort((a, b) => dist(a.x, a.z, w.loc.x, w.loc.z) - dist(b.x, b.z, w.loc.x, w.loc.z))[0];
    if (other) message += `. ${w.entry.bonus_text.replace('{island}', other.name).replace('{grid}', other.grid)}`;
  }
  insertLog({ kind: 'washup', message: `${capt().name} found a ${w.entry.name} washed up on ${w.loc.name}.` });
  return { ok: true, message };
}

// ───────────────────────────── Crew flare ─────────────────────────────

/** A flare ping, logged to guild_logs so Phase 3 can broadcast it to crewmates. */
export function sendFlare(x, z) {
  const c = capt();
  insertLog({ kind: 'flare', message: `${c.name} fired a flare at ${worldToGrid(x, z)}!` });
  return { ok: true };
}

export { ITEM_DEFS, hashInts };

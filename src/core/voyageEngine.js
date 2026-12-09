// Voyage engine: physical deck cargo, contract loading, deterministic hazard
// rolls, distress grace window and 70/30 Personal-vs-Guild payouts.
//
// Rules of the sea:
//  * Loot is cargo, not gold. Nothing pays out until it is sold at a port.
//  * Overdue timeline segments are replayed in order whenever the app wakes,
//    so outcomes are identical no matter when (or how often) Safari is opened.

import contracts from '../data/contracts.json';
import shipsData from '../data/ships.json';
import world from '../data/worldMap.json';
import { hash32, rand01 } from './weather.js';
import { buildTimeline, positionAt, shiftTimeline, locationsById, PORT_TYPES, SHIPS, SAIL_PACES } from './navigation.js';
import { addGuildLog, homePort, uid } from './state.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const MAX_ACTIVE_CONTRACTS = 3;
export const ALL_ITEMS = { ...contracts.loot, ...contracts.kegs, ...contracts.cursed_chests };
const KEG = contracts.kegs.gunpowder_keg;

// ---------------- derived stats ----------------
export function maxHull(s, shipType = s.captain.active_ship_type) {
  const base = SHIPS[shipType].hull_hp;
  return Math.round(base * (1 + 0.1 * (s.captain.ship_upgrades.hull_plating || 0)) * (1 + 0.05 * (s.guild.hideout_upgrades.drydock - 1)));
}
export const cargoCapacity = (s) => SHIPS[s.captain.active_ship_type].cargo_slots;
export function cargoUsed(v) {
  return v.loot_on_board.reduce((n, it) => n + it.slots, 0) + v.kegs_on_board * KEG.slots;
}
export const graceWindowMs = (s) => (20 + 10 * (s.guild.hideout_upgrades.beacon - 1)) * MIN;
export function lightningChance(s) {
  const armory = 1 - 0.1 * (s.guild.hideout_upgrades.armory - 1);
  const lockers = 1 - 0.3 * (s.captain.ship_upgrades.keg_lockers || 0);
  return KEG.lightning_strike_chance * Math.max(0.1, armory * lockers);
}
export const isPort = (locId) => !!locId && PORT_TYPES.has(locationsById[locId]?.type);

export function currentPosition(s, now = Date.now()) {
  const v = s.active_voyage;
  if (v.status === 'sailing' || v.status === 'distressed') {
    const p = positionAt(v, now);
    if (p) return p;
  }
  return { x: s.captain.position.x, z: s.captain.position.z, heading: 0, progress: 0, done: true };
}

function logEvent(v, at, kind, text) {
  const ev = { at, kind, text };
  v.events.push(ev);
  if (v.events.length > 60) v.events.shift();
  return ev;
}

// ---------------- contracts ----------------
const repFactions = Object.entries(contracts.factions).filter(([, f]) => f.reputation !== false).map(([k]) => k);
export { repFactions };

/** Deterministic contract board: same port + same hour => same offers on every device. */
export function generateOffers(portId, now, tavernLevel = 1) {
  const port = locationsById[portId];
  const slot = Math.floor(now / HOUR);
  const count = 3 + Math.min(3, tavernLevel);
  const offers = [];
  for (let i = 0; i < count; i++) {
    const tpl = contracts.contract_templates[hash32('tpl', portId, slot, i) % contracts.contract_templates.length];
    const candidates = world.locations
      .filter((l) => tpl.target_types.includes(l.type) && l.id !== portId)
      .map((l) => ({ l, d: Math.hypot(l.x - port.x, l.z - port.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 10);
    if (!candidates.length) continue;
    const target = candidates[hash32('target', portId, slot, i) % candidates.length].l;
    const loot = [];
    tpl.loot.forEach(([item, min, max], k) => {
      const n = min + (hash32('loot', portId, slot, i, k) % (max - min + 1));
      for (let j = 0; j < n; j++) loot.push(item);
    });
    if (rand01('cursed', portId, slot, i) < tpl.cursed_chance) {
      const cursedIds = Object.keys(contracts.cursed_chests);
      loot.push(cursedIds[hash32('cursed-type', portId, slot, i) % cursedIds.length]);
    }
    const kegs = tpl.kegs[0] + (hash32('kegs', portId, slot, i) % (tpl.kegs[1] - tpl.kegs[0] + 1));
    const value = loot.reduce((s, id) => s + ALL_ITEMS[id].value, 0) + kegs * KEG.value + tpl.bonus;
    offers.push({
      id: `${portId}:${slot}:${i}`,
      template_id: tpl.id,
      faction: tpl.faction,
      title: tpl.title,
      issued_at_port: portId,
      target_location_id: target.id,
      loot,
      kegs,
      bonus: tpl.bonus,
      est_value: value,
      expires_at: (slot + 1) * HOUR,
    });
  }
  return offers;
}

export function acceptContract(s, offer, now = Date.now()) {
  const c = s.captain;
  if (c.active_contracts.some((x) => x.id === offer.id)) return { ok: false, reason: 'Already accepted.' };
  if (c.active_contracts.filter((x) => x.status !== 'completed').length >= MAX_ACTIVE_CONTRACTS) return { ok: false, reason: `You can hold ${MAX_ACTIVE_CONTRACTS} contracts at once.` };
  c.active_contracts.push({ ...offer, status: 'accepted', accepted_at: now });
  addGuildLog(s, 'contract', `${c.name} took "${offer.title}" (${contracts.factions[offer.faction].name}) -> ${locationsById[offer.target_location_id].name}.`, now);
  return { ok: true };
}

export function abandonContract(s, contractId) {
  const c = s.captain;
  c.active_contracts = c.active_contracts.filter((x) => x.id !== contractId);
}

// ---------------- departure ----------------
export function startVoyage(s, { waypoints, pace, now = Date.now() }) {
  const v = s.active_voyage;
  if (v.status === 'sailing' || v.status === 'distressed') return { ok: false, reason: 'Already under way.' };
  if (!SAIL_PACES[pace]) return { ok: false, reason: 'Unknown sail pace.' };
  if (waypoints.length < 2) return { ok: false, reason: 'Plot at least one waypoint.' };
  const shipType = s.captain.active_ship_type;
  const tl = buildTimeline({ waypoints, shipType, pace, departedAt: now, upgrades: s.captain.ship_upgrades });
  if (!tl.segments.length) return { ok: false, reason: 'Course is too short.' };
  Object.assign(v, {
    id: uid('voy'),
    status: 'sailing',
    ship_type: shipType,
    waypoints: waypoints.map((w) => ({ x: Math.round(w.x), z: Math.round(w.z), location_id: w.location_id ?? null })),
    sail_pace: pace,
    departed_at: now,
    eta_at: tl.eta,
    timeline: tl.segments,
    processed_index: 0,
    assisted_by: [],
    distress_state: null,
    events: [],
  });
  const from = waypoints[0].location_id ? locationsById[waypoints[0].location_id].name : 'open water';
  logEvent(v, now, 'depart', `Weighed anchor from ${from} at ${SAIL_PACES[pace].label}.`);
  s.captain.docked_at = null;
  s.captain.at_location = null;
  return { ok: true, eta: tl.eta };
}

/** Drop anchor where the ship is right now, abandoning the rest of the course. */
export function dropAnchor(s, now = Date.now()) {
  advanceVoyage(s, now);
  const v = s.active_voyage;
  if (v.status !== 'sailing') return;
  const p = positionAt(v, now);
  s.captain.position = { x: Math.round(p.x), z: Math.round(p.z) };
  finishVoyage(s, now, null);
  logEvent(v, now, 'anchor', 'Dropped anchor in open water.');
}

// ---------------- simulation ----------------
function damage(s, amount) {
  const v = s.active_voyage;
  v.hull_hp = Math.max(0, Math.round(v.hull_hp - amount));
}

function loadContractsAt(s, locId, at, out) {
  const v = s.active_voyage;
  const cap = cargoCapacity(s);
  for (const c of s.captain.active_contracts) {
    if (c.status !== 'accepted' || c.target_location_id !== locId) continue;
    let loaded = 0;
    let left = 0;
    for (const itemId of c.loot) {
      const def = ALL_ITEMS[itemId];
      if (cargoUsed(v) + def.slots > cap) { left++; continue; }
      v.loot_on_board.push({ uid: uid('itm'), item_id: itemId, name: def.name, kind: def.kind, faction: def.faction, value: def.value, slots: def.slots, contract_id: c.id });
      loaded++;
      if (def.kind === 'cursed') out.push(logEvent(v, at, 'cursed', `${def.name} hauled aboard. ${def.description}`));
    }
    let kegs = 0;
    for (let k = 0; k < c.kegs; k++) {
      if (cargoUsed(v) + KEG.slots > cap) { left++; continue; }
      v.kegs_on_board++;
      kegs++;
    }
    c.status = 'loaded';
    c.loaded_at = at;
    out.push(logEvent(v, at, 'loot', `Loaded ${loaded} item${loaded === 1 ? '' : 's'}${kegs ? ` and ${kegs} Gunpowder Keg${kegs === 1 ? '' : 's'}` : ''} at ${locationsById[locId].name}.${left ? ` ${left} left on the beach (hold full).` : ''}`));
  }
}

function finishVoyage(s, at, locId) {
  const v = s.active_voyage;
  const last = v.waypoints[v.waypoints.length - 1];
  if (locId !== null) s.captain.position = { x: last.x, z: last.z };
  const port = isPort(locId);
  v.status = port ? 'docked' : 'anchored';
  s.captain.docked_at = port ? locId : null;
  s.captain.at_location = locId;
  s.voyage_history.push({
    id: v.id, captain_id: s.captain.id, ship_type: v.ship_type, sail_pace: v.sail_pace, departed_at: v.departed_at, arrived_at: at,
    from: v.waypoints[0]?.location_id ?? null, to: locId, waypoints: v.waypoints.length, hull_hp: v.hull_hp, assisted_by: v.assisted_by,
  });
  if (port) {
    const before = v.hull_hp;
    v.hull_hp = maxHull(s);
    if (v.hull_hp > before) logEvent(v, at, 'repair', `Shipwrights patched the hull (+${v.hull_hp - before} HP).`);
  }
  v.timeline = [];
  v.processed_index = 0;
  v.eta_at = at;
}

function processSegment(s, seg, out) {
  const v = s.active_voyage;
  const at = seg.t1;
  const strain = SAIL_PACES[v.sail_pace].hull_strain;
  const regen = shipsData.food_buffs[s.captain.food_buff]?.hull_regen || 0;
  if (regen) v.hull_hp = Math.min(maxHull(s), v.hull_hp + regen);

  if (seg.storm) {
    damage(s, 3 + 3 * strain);
    if (v.kegs_on_board > 0) {
      const p = 1 - Math.pow(1 - lightningChance(s), v.kegs_on_board);
      if (rand01(v.id, seg.i, 'lightning') < p) {
        v.kegs_on_board--;
        damage(s, KEG.explosion_hull_damage);
        out.push(logEvent(v, at, 'lightning', `Lightning struck a Gunpowder Keg! The deck erupts (-${KEG.explosion_hull_damage} hull).`));
      }
    }
  }
  if (seg.eruption) {
    damage(s, 12);
    out.push(logEvent(v, at, 'eruption', `Volcanic bombardment near ${locationsById[seg.eruption].name} (-12 hull).`));
  }
  for (const id of seg.aground) {
    const dmg = Math.round(25 * Math.max(0.4, strain));
    damage(s, dmg);
    out.push(logEvent(v, at, 'aground', `Ran aground on ${locationsById[id].name}! (-${dmg} hull)`));
  }
  // Cursed chests act on the ship every leg they're aboard
  for (const it of v.loot_on_board) {
    if (it.kind !== 'cursed') continue;
    const def = contracts.cursed_chests[it.item_id];
    if (def.effect === 'leak') damage(s, def.hull_damage_per_leg);
    if (def.effect === 'fire' && rand01(v.id, seg.i, it.uid, 'fire') < def.fire_chance) {
      damage(s, def.fire_hull_damage);
      out.push(logEvent(v, at, 'fire', `The ${def.name} set the deck ablaze (-${def.fire_hull_damage} hull).`));
    }
    if (def.effect === 'drunken_helm' && rand01(v.id, seg.i, it.uid, 'stumble') < def.stumble_chance) {
      shiftTimeline(v.timeline, seg.i + 1, def.stumble_delay_sec * 1000);
      out.push(logEvent(v, at, 'stumble', `The ${def.name} has the helmsman reeling off course (+${def.stumble_delay_sec}s).`));
    }
  }

  if (v.hull_hp <= 0) {
    v.status = 'distressed';
    v.distress_state = { started_at: at, grace_until: at + graceWindowMs(s), cause: out[out.length - 1]?.kind ?? 'damage' };
    out.push(logEvent(v, at, 'distress', 'Hull breached! The ship is foundering. Bail and patch before the grace window closes.'));
    return;
  }

  if (seg.reaches_waypoint != null) {
    const wp = v.waypoints[seg.reaches_waypoint];
    if (wp.location_id) {
      out.push(logEvent(v, at, 'arrive', `Made landfall at ${locationsById[wp.location_id].name}.`));
      loadContractsAt(s, wp.location_id, at, out);
    }
    if (seg.reaches_waypoint === v.waypoints.length - 1) {
      finishVoyage(s, at, wp.location_id ?? null);
      out.push(logEvent(v, at, 'complete', isPort(wp.location_id) ? `Docked at ${locationsById[wp.location_id].name}. Cargo ready to sell.` : 'Dropped anchor at journey\'s end.'));
    }
  }
}

function sink(s, at, out) {
  const v = s.active_voyage;
  const lost = v.loot_on_board.length;
  const lostKegs = v.kegs_on_board;
  v.loot_on_board = [];
  v.kegs_on_board = 0;
  s.captain.active_contracts = s.captain.active_contracts.filter((c) => c.status !== 'loaded');
  const home = homePort();
  v.distress_state = null;
  finishVoyage(s, at, null);
  s.captain.position = { x: home.x, z: home.z };
  s.captain.docked_at = home.id;
  s.captain.at_location = home.id;
  v.status = 'docked';
  v.hull_hp = maxHull(s);
  out.push(logEvent(v, at, 'sunk', `The ship went down. ${lost} item${lost === 1 ? '' : 's'} and ${lostKegs} keg${lostKegs === 1 ? '' : 's'} lost to the deep. The crew washed up at ${home.name}.`));
  addGuildLog(s, 'sunk', `${s.captain.name}'s ${SHIPS[v.ship_type].name} "${s.captain.ship_name}" sank with ${lost} items aboard.`, at);
}

/** Replay every overdue segment up to `now`. Returns newly generated events. */
export function advanceVoyage(s, now = Date.now()) {
  const v = s.active_voyage;
  const out = [];
  while (v.status === 'sailing' && v.processed_index < v.timeline.length && v.timeline[v.processed_index].t1 <= now) {
    const seg = v.timeline[v.processed_index];
    v.processed_index++;
    processSegment(s, seg, out);
  }
  if (v.status === 'sailing' && v.timeline.length) v.eta_at = v.timeline[v.timeline.length - 1].t1;
  if (v.status === 'distressed' && v.distress_state && now > v.distress_state.grace_until) sink(s, v.distress_state.grace_until, out);
  return out;
}

/** Bail & patch (self) or a guildmate's assist (Phase 3). Resumes the voyage. */
export function patchHull(s, now = Date.now(), by = s.captain.name) {
  const v = s.active_voyage;
  if (v.status !== 'distressed' || !v.distress_state) return { ok: false };
  const paused = Math.max(0, now - v.distress_state.started_at);
  v.hull_hp = Math.round(maxHull(s) * 0.35);
  shiftTimeline(v.timeline, v.processed_index, paused);
  v.eta_at = v.timeline[v.timeline.length - 1]?.t1 ?? now;
  v.assisted_by.push({ by, at: now });
  v.distress_state = null;
  v.status = 'sailing';
  logEvent(v, now, 'patched', `${by} bailed the bilge and patched the hull. Under way again.`);
  if (v.processed_index >= v.timeline.length) finishVoyage(s, now, v.waypoints[v.waypoints.length - 1].location_id ?? null);
  return { ok: true };
}

// ---------------- port actions ----------------
function acceptsAt(portType, item) {
  const rule = contracts.selling[portType];
  return rule && (rule.accepts === 'all' || rule.accepts.includes(item.kind));
}

export function sellableAt(s, portId) {
  const port = locationsById[portId];
  const v = s.active_voyage;
  const items = v.loot_on_board.filter((it) => acceptsAt(port.type, it));
  const kegs = acceptsAt(port.type, KEG) ? v.kegs_on_board : 0;
  return { items, kegs };
}

/** Sell everything this port buys. Gold only exists from this moment on. */
export function sellCargo(s, portId, now = Date.now()) {
  const v = s.active_voyage;
  const port = locationsById[portId];
  if (s.captain.docked_at !== portId || v.status !== 'docked') return { ok: false, reason: `Dock at ${port.name} to sell.` };
  const { items, kegs } = sellableAt(s, portId);
  if (!items.length && !kegs) return { ok: false, reason: 'Nothing this port will buy.' };
  const mult = contracts.selling[port.type].price_multiplier;
  const rep = {};
  let total = 0;
  const priced = (value, faction) => {
    const emissary = s.captain.emissary_flag && s.captain.emissary_flag === faction ? 1.25 : 1;
    return Math.round(value * mult * emissary);
  };
  for (const it of items) {
    const g = priced(it.value, it.faction);
    total += g;
    rep[it.faction] = (rep[it.faction] || 0) + g * contracts.reputation_per_gold;
  }
  if (kegs) {
    const g = priced(KEG.value, KEG.faction) * kegs;
    total += g;
    rep[KEG.faction] = (rep[KEG.faction] || 0) + g * contracts.reputation_per_gold;
  }
  const soldUids = new Set(items.map((i) => i.uid));
  v.loot_on_board = v.loot_on_board.filter((i) => !soldUids.has(i.uid));
  v.kegs_on_board -= kegs;

  // contract completion bonuses: all of a loaded contract's cargo has been sold
  const completed = [];
  for (const c of s.captain.active_contracts) {
    if (c.status === 'loaded' && !v.loot_on_board.some((i) => i.contract_id === c.id)) {
      c.status = 'completed';
      total += c.bonus;
      rep[c.faction] = (rep[c.faction] || 0) + c.bonus * contracts.reputation_per_gold;
      completed.push(c);
    }
  }
  s.captain.active_contracts = s.captain.active_contracts.filter((c) => c.status !== 'completed');

  const personal = Math.round(total * contracts.split.personal);
  const guild = total - personal;
  s.captain.gold += personal;
  s.guild.treasury_gold += guild;
  for (const [f, r] of Object.entries(rep)) if (f in s.captain.reputation) s.captain.reputation[f] = Math.round(s.captain.reputation[f] + r);
  addGuildLog(s, 'sale', `${s.captain.name} sold ${items.length + kegs} item${items.length + kegs === 1 ? '' : 's'} at ${port.name} for ${total.toLocaleString()} gold (${personal.toLocaleString()} personal / ${guild.toLocaleString()} to the treasury)${completed.length ? `, completing ${completed.map((c) => `"${c.title}"`).join(', ')}` : ''}.`, now);
  return { ok: true, total, personal, guild, count: items.length + kegs, completed, rep };
}

export function jettison(s, itemUid) {
  const v = s.active_voyage;
  if (itemUid === 'keg') { if (v.kegs_on_board > 0) v.kegs_on_board--; return; }
  v.loot_on_board = v.loot_on_board.filter((i) => i.uid !== itemUid);
}

export function changeShip(s, type) {
  const v = s.active_voyage;
  if (!SHIPS[type]) return { ok: false, reason: 'Unknown ship.' };
  if (v.status !== 'docked' || !isPort(s.captain.docked_at)) return { ok: false, reason: 'Dock at a port to change ships.' };
  if (v.loot_on_board.length || v.kegs_on_board) return { ok: false, reason: 'Sell or unload your deck cargo first.' };
  s.captain.active_ship_type = type;
  v.ship_type = type;
  v.hull_hp = maxHull(s, type);
  return { ok: true };
}

export function hideoutUpgradeCost(level) {
  return 2000 * (level + 1) * (level + 1);
}
export const HIDEOUT_MAX = 5;
export const HIDEOUT_INFO = {
  tavern: 'More contracts on every board (+1 per level, up to +3).',
  drydock: '+5% max hull HP per level above 1.',
  beacon: 'Distress grace window +10 min per level above 1.',
  armory: '-10% lightning keg strike chance per level above 1.',
  menagerie: 'Unlocks another ship\'s pet per level.',
};

export function buyHideoutUpgrade(s, key) {
  const lvl = s.guild.hideout_upgrades[key];
  if (lvl >= HIDEOUT_MAX) return { ok: false, reason: 'Fully upgraded.' };
  const cost = hideoutUpgradeCost(lvl);
  if (s.guild.treasury_gold < cost) return { ok: false, reason: `Treasury needs ${cost.toLocaleString()} gold.` };
  s.guild.treasury_gold -= cost;
  s.guild.hideout_upgrades[key] = lvl + 1;
  addGuildLog(s, 'upgrade', `${s.captain.name} upgraded the hideout ${key} to level ${lvl + 1} (${cost.toLocaleString()} gold from the treasury).`);
  return { ok: true };
}

export function buyShipUpgrade(s, key) {
  const def = shipsData.upgrades[key];
  const lvl = s.captain.ship_upgrades[key] || 0;
  if (!def || lvl >= def.max) return { ok: false, reason: 'Fully upgraded.' };
  if (!isPort(s.captain.docked_at)) return { ok: false, reason: 'Visit a shipwright at port.' };
  const cost = def.cost[lvl];
  if (s.captain.gold < cost) return { ok: false, reason: `Costs ${cost.toLocaleString()} gold.` };
  s.captain.gold -= cost;
  s.captain.ship_upgrades[key] = lvl + 1;
  if (key === 'hull_plating') s.active_voyage.hull_hp = maxHull(s);
  return { ok: true };
}
